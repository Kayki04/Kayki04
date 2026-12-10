/* Partz · servidor de pagamentos rodando no próprio Worker da Cloudflare (sem Render, sem cartão).
 * Usa as MESMAS regras de partz/server/lib (handlers, divisão, preço). Muda só o "encanamento":
 *   banco  -> Firestore pela API REST, com a conta de serviço (FIREBASE_SERVICE_ACCOUNT)
 *   login  -> confere o token do Firebase do celular (assinatura do Google)
 * Segredos na Cloudflare: ASAAS_API_KEY, ASAAS_WEBHOOK_TOKEN, PARTZ_SECRET_KEY, (opcional) ASAAS_ENV=production */
import handlersMod from '../partz/server/lib/handlers.js';
import routerMod from '../partz/server/lib/router.js';
import asaasMod from '../partz/server/lib/asaas.js';
import fbMod from '../partz/server/lib/firebase.js';
import mpMod from '../partz/server/lib/mercadopago.js';

const { makeHandlers, HttpError } = handlersMod;
const { makeRouter } = routerMod;
const { asaasClient } = asaasMod;
const { loadCfg } = fbMod;
const { mpClient } = mpMod;

const b64uBytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const b64uJson = s => JSON.parse(new TextDecoder().decode(b64uBytes(s)));

let jwks = null;
/** Confere o token de login do Firebase (RS256, chaves públicas do Google). Devolve o uid. */
export async function verifyIdToken(token, projectId, now = Date.now()) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new HttpError(401, 'Entre na sua conta para continuar.');
  const [h, p, s] = parts, head = b64uJson(h), pay = b64uJson(p);
  if (!jwks || jwks.exp < now) {
    const r = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
    jwks = { keys: (await r.json()).keys || [], exp: now + 3600000 };
  }
  const jwk = jwks.keys.find(k => k.kid === head.kid);
  if (!jwk || head.alg !== 'RS256') { jwks = null; throw new HttpError(401, 'Sua sessão expirou. Entre de novo.'); }
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64uBytes(s), new TextEncoder().encode(`${h}.${p}`));
  const t = Math.floor(now / 1000);
  if (!ok || pay.aud !== projectId || pay.iss !== `https://securetoken.google.com/${projectId}` || !(pay.exp > t) || !pay.sub)
    throw new HttpError(401, 'Sua sessão expirou. Entre de novo.');
  return pay.sub;
}

/** Banco no formato que as regras do servidor esperam: get / set / update. */
export function restDb(g) {
  return {
    get: (c, id) => g.get(`${c}/${id}`).then(d => { if (d) delete d.id; return d; }),
    set: (c, id, v) => g.put(`${c}/${id}`, v),
    update: (c, id, patch) => g.patch(`${c}/${id}`, patch, Object.keys(patch))
  };
}

export const asaasEnabled = env => !!(env.ASAAS_API_KEY && env.ASAAS_WEBHOOK_TOKEN);
export const mpEnabled = env => !!(env.MP_CLIENT_ID && env.MP_CLIENT_SECRET);
/** Pagamento online ligado: banco + chave de cifra + pelo menos um meio (Mercado Pago ou Asaas). */
export function paymentsEnabled(env) { return !!(env.PARTZ_SECRET_KEY && env.FIREBASE_SERVICE_ACCOUNT && (asaasEnabled(env) || mpEnabled(env))); }

export function makePayments(env, g, origin = '') {
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
  const db = restDb(g);
  const mp = mpClient({ clientId: env.MP_CLIENT_ID, clientSecret: env.MP_CLIENT_SECRET });
  const asaas = asaasClient({ apiKey: env.ASAAS_API_KEY, env: env.ASAAS_ENV === 'production' ? 'production' : 'sandbox', fetchImpl: (...a) => fetch(...a), userAgent: 'Partz/1.0 (marketplace de autopecas)' });
  const deps = async () => ({ db, h: makeHandlers({ db, asaas, mp, cfg: { ...(await loadCfg(db, env.ASAAS_WEBHOOK_TOKEN)), siteUrl: env.SITE_URL || origin }, secret: env.PARTZ_SECRET_KEY }) });
  const router = makeRouter({
    log: { error: (...a) => console.log('[api]', ...a) },
    deps,
    authUser: async (header, dbx) => {
      const m = String(header || '').match(/^Bearer (.+)$/);
      if (!m) throw new HttpError(401, 'Entre na sua conta para continuar.');
      const uid = await verifyIdToken(m[1], sa.project_id);
      const u = (await dbx.get('users', uid)) || {};
      if (u.blocked) throw new HttpError(403, 'Esta conta está bloqueada.');
      return { uid, role: u.role || 'cliente', approved: !!u.approved, blocked: !!u.blocked };
    }
  });
  return { ...router, deps };
}
