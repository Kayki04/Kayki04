'use strict';
/* Ponte com o Firebase (login e banco). Funciona no plano grátis (Spark):
 * o servidor usa a "conta de serviço" do projeto, não precisa de Cloud Functions. */
const { HttpError } = require('./handlers');

function firestoreDb(admin) {
  const fs = admin.firestore();
  const ref = (c, id) => fs.collection(c).doc(String(id));
  return {
    async get(c, id) { const s = await ref(c, id).get(); return s.exists ? s.data() : null; },
    set: (c, id, v) => ref(c, id).set(v),
    update: (c, id, p) => ref(c, id).set(p, { merge: true })
  };
}

function makeAuthUser(admin) {
  return async function authUser(header, db) {
    const m = String(header || '').match(/^Bearer (.+)$/);
    if (!m) throw new HttpError(401, 'Entre na sua conta para continuar.');
    let tok;
    try { tok = await admin.auth().verifyIdToken(m[1]); }
    catch { throw new HttpError(401, 'Sua sessão expirou. Entre de novo.'); }
    const u = (await db.get('users', tok.uid)) || {};
    if (u.blocked) throw new HttpError(403, 'Esta conta está bloqueada.');
    return { uid: tok.uid, role: u.role || 'cliente', approved: !!u.approved, blocked: !!u.blocked };
  };
}

const DEFAULTS = { feeOwn: 0.095, feePartz: 0.135, cardExtra: 0.01, promoDays: 50, deliveryBase: 6.9, deliveryPerKm: 1.5, asaasPixFixed: 1.99, asaasCardPct: 0.0299, asaasCardFixed: 0.49, gatewayFeePayer: 'partz', minWithdraw: 10 };
/* O painel do dono no app salva com os nomes do app (FEE_OWN...). Aqui viram os nomes do servidor. */
const FROM_APP = { ADS_PRODUCT_DAY: 'adsProductDay', ADS_STORE_DAY: 'adsStoreDay', FEE_OWN: 'feeOwn', FEE_PARTZ: 'feePartz', CARD_EXTRA: 'cardExtra', PROMO_DAYS: 'promoDays', CARD_COST_PCT: 'asaasCardPct', CARD_COST_FIXED: 'asaasCardFixed', PIX_COST: 'asaasPixFixed', DELIVERY_BASE: 'deliveryBase', DELIVERY_PER_KM: 'deliveryPerKm', MIN_WITHDRAW: 'minWithdraw' };
/** Taxas: padrão do código, sobrescritas pelo que o dono salvar em config/partz no Firestore. */
async function loadCfg(db, webhookToken) {
  const saved = (await db.get('config', 'partz')) || {};
  const picked = {};
  Object.keys(DEFAULTS).forEach(k => { if (saved[k] !== undefined) picked[k] = saved[k]; });
  Object.entries(FROM_APP).forEach(([a, k]) => { const v = Number(saved[a]); if (saved[a] !== undefined && Number.isFinite(v) && v >= 0) picked[k] = v; });
  return { ...DEFAULTS, ...picked, webhookToken };
}

module.exports = { firestoreDb, makeAuthUser, loadCfg, DEFAULTS };
