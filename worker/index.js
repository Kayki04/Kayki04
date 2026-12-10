/* Partz · Worker da Cloudflare.
 * Serve o site (pasta partz/) e a rota /api/notify, que manda avisos para o celular mesmo com o app fechado
 * (Firebase Cloud Messaging). Segredo necessário (Cloudflare → Worker → Settings → Variables and Secrets):
 *   FIREBASE_SERVICE_ACCOUNT  conteúdo do arquivo .json da conta de serviço do Firebase
 * Qualquer pessoa pode chamar /api/notify: o Worker lê o pedido no banco, decide quem avisar pela situação
 * real do pedido e avisa uma única vez por situação. Então chamar de novo não faz nada. */

import { makePayments, paymentsEnabled, asaasEnabled, mpEnabled } from './payments.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname === '/api/notify') {
      if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
      try { return json(await notify(req, env, url.origin)); }
      catch (e) { return json({ error: e.message }, e.status || 500); }
    }
    if (url.pathname === '/api/health') return json({ ok: true, asaas: paymentsEnabled(env), payments: paymentsEnabled(env), mp: paymentsEnabled(env) && mpEnabled(env), asaasOn: paymentsEnabled(env) && asaasEnabled(env), env: env.ASAAS_ENV === 'production' ? 'production' : 'sandbox' });
    // Mercado Pago: volta do login da loja e avisos de pagamento
    if (url.pathname === '/mp/callback' || url.pathname === '/mp/webhook') {
      if (!paymentsEnabled(env) || !mpEnabled(env)) return json({ error: 'O Mercado Pago ainda não foi ligado no Partz.' }, 503);
      try {
        const { h } = await makePayments(env, await google(env), url.origin).deps();
        if (url.pathname === '/mp/callback') {
          const q = Object.fromEntries(url.searchParams);
          if (q.error) return Response.redirect(`${url.origin}/#loja-mp-cancelado`, 302);
          await h.mpCallback(q);
          return Response.redirect(`${url.origin}/#loja-mp-ok`, 302);
        }
        const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
        return json(await h.mpWebhook(Object.fromEntries(url.searchParams), body));
      } catch (e) {
        console.log('[mp]', e.message);
        if (url.pathname === '/mp/callback') return Response.redirect(`${url.origin}/#loja-mp-erro`, 302);
        return json({ error: 'erro' }, 500); // o Mercado Pago tenta de novo
      }
    }
    if (url.pathname === '/asaas/webhook' || url.pathname.startsWith('/api/')) {
      if (!paymentsEnabled(env)) return json({ error: 'O pagamento online ainda não foi ativado.' }, 503);
      try {
        const router = makePayments(env, await google(env), url.origin);
        const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
        const out = url.pathname === '/asaas/webhook'
          ? await router.webhook({ method: req.method, headers: Object.fromEntries(req.headers), body })
          : await router.api({ method: req.method, path: url.pathname, headers: { authorization: req.headers.get('authorization') || '' }, body, query: Object.fromEntries(url.searchParams) });
        return json(out.body, out.status);
      } catch (e) { console.log('[pagamentos]', e.message); return json({ error: 'Não deu certo agora. Tente de novo em instantes.', detail: String(e.message || e).slice(0, 300) }, 500); }
    }
    return env.ASSETS.fetch(req);
  }
};

/* ---------------- quem avisar ---------------- */
export function plan(o) {
  const items = (o.items || []).map(i => `${i.qty}× ${i.name}`).join(', ');
  if (o.status === 'aguardando_pagamento' && o.buyerSaidPaid) return { key: 'pago_cliente', to: 'store', title: 'Cliente pagou no Partz', body: `${o.code}: confira o PIX de R$ ${Number(o.total || 0).toFixed(2).replace('.', ',')} e confirme.`, link: '/#loja' };
  if (o.status === 'novo') return { key: 'novo', to: 'store', title: 'PEDIDO NOVO no Partz', body: `${o.code} · ${items}`.slice(0, 180), link: '/#loja' };
  if (o.status === 'aguardando_motoboy') return { key: 'aguardando_motoboy', to: 'couriers', title: 'Entrega disponível', body: `Ganhe R$ ${Number(o.deliveryFee || 0).toFixed(2).replace('.', ',')} · ${o.code}`, link: '/#motoboy' };
  if (o.status === 'preparando') return { key: 'preparando', to: 'buyer', title: 'A loja aceitou seu pedido', body: `${o.code}: a peça está sendo separada.`, link: `/#pedido-${o.id}` };
  if (o.status === 'em_rota') return { key: 'em_rota', to: 'buyer', title: 'Saiu para entrega', body: `${o.code} está a caminho. Tenha o código de entrega em mãos.`, link: `/#pedido-${o.id}` };
  if (o.status === 'pronto_retirada') return { key: 'pronto_retirada', to: 'buyer', title: 'Pronto para retirar', body: `${o.code}: pode buscar na loja.`, link: `/#pedido-${o.id}` };
  return null;
}

function km(a, b) {
  const R = 6371, t = x => x * Math.PI / 180, dLat = t(b.lat - a.lat), dLng = t(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(t(a.lat)) * Math.cos(t(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

async function notify(req, env, origin) {
  if (!env.FIREBASE_SERVICE_ACCOUNT) throw Object.assign(new Error('Avisos ainda não configurados.'), { status: 503 });
  const { orderId } = await req.json().catch(() => ({}));
  if (!orderId || !/^[\w-]{1,80}$/.test(orderId)) throw Object.assign(new Error('Pedido inválido.'), { status: 400 });
  const g = await google(env);
  const o = await g.get(`orders/${orderId}`);
  if (!o) throw Object.assign(new Error('Pedido não encontrado.'), { status: 404 });
  const p = plan(o);
  if (!p) return { skipped: 'nada para avisar' };
  if ((o.notified || {})[p.key]) return { skipped: 'já avisado' };
  // marca antes de mandar: duas chamadas ao mesmo tempo não avisam duas vezes
  await g.patch(`orders/${orderId}`, { notified: { ...(o.notified || {}), [p.key]: Date.now() } }, ['notified']);

  let uids = [];
  if (p.to === 'buyer') uids = [o.buyerId];
  if (p.to === 'store') { const s = await g.get(`stores/${o.storeId}`); if (s && s.ownerUid) uids = [s.ownerUid]; }
  if (p.to === 'couriers') {
    const s = await g.get(`stores/${o.storeId}`);
    const list = await g.query('users', [['role', 'EQUAL', 'motoboy'], ['approved', 'EQUAL', true], ['online', 'EQUAL', true]]);
    uids = list.filter(u => !s || !isFinite(u.lat) || !isFinite(s.lat) || km(u, s) <= 5).map(u => u.id);
  }
  uids = uids.filter(Boolean);
  if (!uids.length) return { sent: 0 };
  const tokens = [];
  for (let i = 0; i < uids.length; i += 30) tokens.push(...await g.query('pushTokens', [['uid', 'IN', uids.slice(i, i + 30)]]));
  let sent = 0;
  for (const t of tokens) {
    const r = await g.push(t.id, { title: p.title, body: p.body, link: origin + p.link, tag: `${orderId}-${p.key}` });
    if (r === 'ok') sent++;
    if (r === 'gone') await g.del(`pushTokens/${t.id}`);
  }
  return { sent, tokens: tokens.length };
}

/* ---------------- Google (Firestore REST + FCM) com a conta de serviço ---------------- */
let cached = null;
export async function google(env) {
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
  const pid = sa.project_id, base = `https://firestore.googleapis.com/v1/projects/${pid}/databases/(default)/documents`;
  if (!cached || cached.exp < Date.now() + 60000 || cached.pid !== pid) cached = { pid, ...(await accessToken(sa)) };
  const H = { Authorization: `Bearer ${cached.token}`, 'Content-Type': 'application/json' };
  const fetchJson = async (url, init) => { const r = await fetch(url, init); if (r.status === 404) return null; if (!r.ok) throw new Error(`Google ${r.status}: ${(await r.text()).slice(0, 200)}`); return r.json(); };
  return {
    async get(path) { const d = await fetchJson(`${base}/${path}`, { headers: H }); return d ? fromDoc(d) : null; },
    async put(path, data) { return fetchJson(`${base}/${path}`, { method: 'PATCH', headers: H, body: JSON.stringify({ fields: toFields(data) }) }); },
    async patch(path, data, fields) { const qs = fields.map(f => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join('&'); return fetchJson(`${base}/${path}?${qs}`, { method: 'PATCH', headers: H, body: JSON.stringify({ fields: toFields(data) }) }); },
    async del(path) { await fetch(`${base}/${path}`, { method: 'DELETE', headers: H }); },
    async query(coll, filters) {
      const f = filters.map(([field, op, value]) => ({ fieldFilter: { field: { fieldPath: field }, op, value: toValue(value) } }));
      const where = f.length === 1 ? f[0] : { compositeFilter: { op: 'AND', filters: f } };
      const rows = await fetchJson(`${base}:runQuery`, { method: 'POST', headers: H, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: coll }], where, limit: 500 } }) });
      return (rows || []).filter(r => r.document).map(r => fromDoc(r.document));
    },
    async push(token, n) {
      const r = await fetch(`https://fcm.googleapis.com/v1/projects/${pid}/messages:send`, { method: 'POST', headers: H, body: JSON.stringify({ message: {
        token,
        data: { title: n.title, body: n.body, link: n.link, tag: n.tag },
        webpush: { headers: { Urgency: 'high', TTL: '3600' }, notification: { title: n.title, body: n.body, icon: '/icon-192.png', badge: '/icon-192.png', tag: n.tag, requireInteraction: true }, fcm_options: { link: n.link } }
      } }) });
      if (r.ok) return 'ok';
      const t = await r.text();
      return r.status === 404 || /UNREGISTERED|INVALID_ARGUMENT/.test(t) ? 'gone' : 'error';
    }
  };
}

async function accessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const b64u = s => btoa(s).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64u(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${head}.${claim}`)));
  const jwt = `${head}.${claim}.${b64u(String.fromCharCode(...sig))}`;
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${jwt}` });
  if (!r.ok) throw new Error('Não deu para entrar no Google com a conta de serviço: ' + (await r.text()).slice(0, 200));
  const d = await r.json();
  return { token: d.access_token, exp: Date.now() + (d.expires_in || 3600) * 1000 };
}

/* ---------------- formato de documento do Firestore REST ---------------- */
export function fromValue(v) {
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue);
  if ('mapValue' in v) return fromFields(v.mapValue.fields || {});
  return null;
}
const fromFields = f => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, fromValue(v)]));
export const fromDoc = d => ({ id: d.name.split('/').pop(), ...fromFields(d.fields || {}) });
export function toValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.filter(x => x !== undefined).map(toValue) } };
  return { mapValue: { fields: toFields(v) } };
}
const toFields = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, toValue(v)]));
