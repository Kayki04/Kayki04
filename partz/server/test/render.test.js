'use strict';
/* Testa o servidor HTTP do Render de ponta a ponta, sem internet: Asaas e Firebase falsos. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer, fromEnv } = require('../render');
const { makeRouter } = require('../lib/router');
const { makeHandlers, HttpError } = require('../lib/handlers');
const { seal } = require('../lib/secret-box');

const SECRET = 'segredo-de-teste-com-32-caracteres!!';
const cfg = { feeOwn: 0.095, feePartz: 0.135, deliveryBase: 6.9, deliveryPerKm: 1.5, asaasPixFixed: 1.99, asaasCardPct: 0.0299, asaasCardFixed: 0.49, gatewayFeePayer: 'partz', minWithdraw: 10, webhookToken: 'tok-wh' };

function memDb(seed) {
  const data = JSON.parse(JSON.stringify(seed));
  const clone = v => JSON.parse(JSON.stringify(v));
  return {
    data,
    async get(c, id) { return data[c] && data[c][id] ? clone(data[c][id]) : null; },
    async set(c, id, v) { (data[c] = data[c] || {})[id] = clone(v); },
    async update(c, id, p) { (data[c] = data[c] || {})[id] = { ...(data[c][id] || {}), ...clone(p) }; }
  };
}
const fakeAsaas = {
  createCustomer: async () => ({ id: 'cus_1' }),
  createPayment: async () => ({ id: 'pay_1', status: 'PENDING', invoiceUrl: 'https://sandbox.asaas.com/i/x' }),
  pixQrCode: async () => ({ payload: '000201PIX', encodedImage: 'iVBOR', expirationDate: '2026-12-03' }),
  balance: async () => ({ balance: 250 })
};
const TOKENS = { 'tok-cli': 'cli', 'tok-loj': 'loj' };
const ROLES = { cli: 'cliente', loj: 'lojista' };
async function fakeAuth(header) {
  const uid = TOKENS[String(header || '').replace('Bearer ', '')];
  if (!uid) throw new HttpError(401, 'Entre na sua conta para continuar.');
  return { uid, role: ROLES[uid], approved: true };
}

async function start() {
  const db = memDb({
    users: { cli: { name: 'Ana Souza' } },
    userPrivate: { cli: { cpf: '52998224725' } },
    stores: { s1: { ownerUid: 'loj', approved: true, deliveryMode: 'partz', lat: -23.56, lng: -46.65 } },
    products: { p1: { storeId: 's1', name: 'Pastilha', priceCli: 139 } },
    wallets: { loj: { walletId: 'wal_loja', apiKeySealed: seal('$key_loja', SECRET) } },
    orders: { o1: { buyerId: 'cli', storeId: 's1', items: [{ pid: 'p1', qty: 1 }], deliveryMode: 'partz', address: { lat: -23.56, lng: -46.65 }, status: 'aguardando_pagamento', code: '#1042', history: [] } }
  });
  const h = makeHandlers({ db, asaas: fakeAsaas, cfg, secret: SECRET });
  const router = makeRouter({ deps: async () => ({ db, h }), authUser: fakeAuth, log: { error() {} } });
  const srv = createServer({ router, allowedOrigins: ['https://partz.web.app'], info: { asaas: 'sandbox' } });
  await new Promise(r => srv.listen(0, r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (path, { method = 'GET', body, token, headers = {} } = {}) => {
    const r = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers }, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
    const text = await r.text();
    return { status: r.status, headers: r.headers, json: text ? JSON.parse(text) : null };
  };
  return { db, call, close: () => new Promise(r => srv.close(r)) };
}

test('health responde e mostra que está em modo de teste', async () => {
  const s = await start();
  try {
    const r = await s.call('/health');
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { ok: true, servico: 'partz', asaas: 'sandbox' });
  } finally { await s.close(); }
});

test('cobrança de pedido pelo HTTP: precisa de login e devolve o PIX', async () => {
  const s = await start();
  try {
    assert.equal((await s.call('/api/pedidos/cobranca', { method: 'POST', body: { orderId: 'o1', method: 'pix' } })).status, 401);
    const r = await s.call('/api/pedidos/cobranca', { method: 'POST', token: 'tok-cli', body: { orderId: 'o1', method: 'pix' } });
    assert.equal(r.status, 200);
    assert.equal(r.json.pix.payload, '000201PIX');
    assert.equal(r.json.total, 145.9);
  } finally { await s.close(); }
});

test('webhook pelo HTTP: token errado recusado, certo marca o pedido como pago', async () => {
  const s = await start();
  try {
    const ev = { id: 'evt_1', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_1', externalReference: 'o1', status: 'RECEIVED', billingType: 'PIX' } };
    assert.equal((await s.call('/asaas/webhook', { method: 'POST', body: ev, headers: { 'asaas-access-token': 'errado' } })).status, 401);
    const r = await s.call('/asaas/webhook', { method: 'POST', body: ev, headers: { 'asaas-access-token': 'tok-wh' } });
    assert.equal(r.status, 200);
    assert.equal(s.db.data.orders.o1.status, 'novo');
  } finally { await s.close(); }
});

test('CORS só libera o endereço do site; JSON quebrado e rota desconhecida dão erro claro', async () => {
  const s = await start();
  try {
    const ok = await s.call('/api/carteira/saldo', { method: 'OPTIONS', headers: { Origin: 'https://partz.web.app' } });
    assert.equal(ok.status, 204);
    assert.equal(ok.headers.get('access-control-allow-origin'), 'https://partz.web.app');
    const bad = await s.call('/api/carteira/saldo', { method: 'OPTIONS', headers: { Origin: 'https://golpe.com' } });
    assert.equal(bad.status, 403);
    assert.equal(bad.headers.get('access-control-allow-origin'), null);
    assert.equal((await s.call('/api/pedidos/cobranca', { method: 'POST', token: 'tok-cli', body: '{quebrado' })).status, 400);
    assert.equal((await s.call('/api/nada')).status, 404);
    const saldo = await s.call('/api/carteira/saldo', { token: 'tok-loj' });
    assert.equal(saldo.status, 200);
    assert.equal(saldo.json.balance, 250);
  } finally { await s.close(); }
});

test('sem as variáveis do Render, avisa o que falta', () => {
  assert.throws(() => fromEnv({}), /ASAAS_API_KEY, ASAAS_WEBHOOK_TOKEN, PARTZ_SECRET_KEY, FIREBASE_SERVICE_ACCOUNT/);
});
