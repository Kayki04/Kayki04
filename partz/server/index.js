'use strict';
/* Servidor de pagamentos do Partz (Firebase Functions, região São Paulo).
 * Segredos (firebase functions:secrets:set ...): ASAAS_API_KEY, ASAAS_WEBHOOK_TOKEN, PARTZ_SECRET_KEY
 * Parâmetro: ASAAS_ENV = sandbox | production (padrão: sandbox)
 * Rotas (o site chama /api/... no mesmo endereço, pelo redirecionamento do Firebase Hosting):
 *   POST /api/carteira            criar a carteira (subconta Asaas) da loja, oficina ou motoboy
 *   POST /api/carteira/pix        cadastrar a chave PIX de saque
 *   GET  /api/carteira/saldo      saldo disponível
 *   POST /api/carteira/saque      sacar por PIX
 *   POST /api/pedidos/cobranca    gerar PIX ou cartão de um pedido (já dividido)
 *   POST /api/orcamentos/cobranca gerar o pagamento do link de orçamento (sem login)
 *   POST /api/pedidos/entregue    confirmar entrega com o código (paga o motoboy)
 *   POST /api/estorno             devolver o dinheiro (loja do pedido ou dono)
 *   POST /asaasWebhook            avisos da Asaas (pagamento confirmado, estorno...)
 */
const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret, defineString } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const admin = require('firebase-admin');
const { asaasClient } = require('./lib/asaas');
const { makeHandlers, HttpError } = require('./lib/handlers');

admin.initializeApp();
const ASAAS_API_KEY = defineSecret('ASAAS_API_KEY');
const ASAAS_WEBHOOK_TOKEN = defineSecret('ASAAS_WEBHOOK_TOKEN');
const PARTZ_SECRET_KEY = defineSecret('PARTZ_SECRET_KEY');
const ASAAS_ENV = defineString('ASAAS_ENV', { default: 'sandbox' });
const REGION = 'southamerica-east1';

const DEFAULTS = { feeOwn: 0.095, feePartz: 0.135, asaasPixFixed: 1.99, asaasCardPct: 0.0299, asaasCardFixed: 0.49, gatewayFeePayer: 'partz', minWithdraw: 10 };

function firestoreDb() {
  const fs = admin.firestore();
  const ref = (c, id) => fs.collection(c).doc(String(id));
  return {
    async get(c, id) { const s = await ref(c, id).get(); return s.exists ? s.data() : null; },
    set: (c, id, v) => ref(c, id).set(v),
    update: (c, id, p) => ref(c, id).set(p, { merge: true })
  };
}
async function deps() {
  const db = firestoreDb();
  const saved = (await db.get('config', 'partz')) || {}; // taxas editadas pelo dono no painel
  const cfg = { ...DEFAULTS, ...pick(saved, Object.keys(DEFAULTS)), webhookToken: ASAAS_WEBHOOK_TOKEN.value() };
  const asaas = asaasClient({ apiKey: ASAAS_API_KEY.value(), env: ASAAS_ENV.value(), userAgent: 'Partz/1.0 (marketplace de autopecas)' });
  return { db, h: makeHandlers({ db, asaas, cfg, secret: PARTZ_SECRET_KEY.value() }) };
}
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));

async function authUser(req, db) {
  const m = String(req.get('authorization') || '').match(/^Bearer (.+)$/);
  if (!m) throw new HttpError(401, 'Entre na sua conta para continuar.');
  const tok = await admin.auth().verifyIdToken(m[1]);
  const u = (await db.get('users', tok.uid)) || {};
  if (u.blocked) throw new HttpError(403, 'Esta conta está bloqueada.');
  return { uid: tok.uid, role: u.role || 'cliente', approved: !!u.approved, blocked: !!u.blocked };
}

const ROUTES = {
  'POST /carteira': ['createWallet', true],
  'POST /carteira/pix': ['setPix', true],
  'GET /carteira/saldo': ['balance', true],
  'POST /carteira/saque': ['withdraw', true],
  'POST /pedidos/cobranca': ['createOrderCharge', true],
  'POST /orcamentos/cobranca': ['createQuoteCharge', false],
  'POST /pedidos/entregue': ['orderDelivered', true],
  'POST /estorno': ['refund', true]
};

exports.api = onRequest({ region: REGION, secrets: [ASAAS_API_KEY, ASAAS_WEBHOOK_TOKEN, PARTZ_SECRET_KEY], cors: false }, async (req, res) => {
  const path = req.path.replace(/^\/api/, '').replace(/\/$/, '') || '/';
  const route = ROUTES[`${req.method} ${path}`];
  if (!route) return res.status(404).json({ error: 'Rota não encontrada.' });
  try {
    const { db, h } = await deps();
    const user = route[1] ? await authUser(req, db) : null;
    const out = await h[route[0]](user, req.method === 'GET' ? req.query : (req.body || {}));
    res.json(out);
  } catch (e) {
    const status = e.status && e.status < 600 ? e.status : 500;
    if (status >= 500) logger.error('api', { path, error: e.message, data: e.data });
    res.status(status).json({ error: status >= 500 && !(e instanceof HttpError) ? 'Não deu certo agora. Tente de novo em instantes.' : e.message });
  }
});

exports.asaasWebhook = onRequest({ region: REGION, secrets: [ASAAS_API_KEY, ASAAS_WEBHOOK_TOKEN, PARTZ_SECRET_KEY] }, async (req, res) => {
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const { h } = await deps();
    res.json(await h.webhook(req.headers, req.body || {}));
  } catch (e) {
    if (e.status === 401) return res.status(401).json({ error: e.message });
    logger.error('webhook', { error: e.message });
    res.status(500).json({ error: 'erro' }); // a Asaas tenta de novo
  }
});
