'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { orderSplit, quoteSplit } = require('../lib/split');
const { makeHandlers } = require('../lib/handlers');
const { asaasClient } = require('../lib/asaas');
const { seal, open } = require('../lib/secret-box');

const cfg = { feeOwn: 0.095, feePartz: 0.135, asaasPixFixed: 1.99, asaasCardPct: 0.0299, asaasCardFixed: 0.49, gatewayFeePayer: 'partz', minWithdraw: 10, webhookToken: 'tok-webhook-123' };
const SECRET = 'segredo-de-teste-com-32-caracteres!!';

function memDb(seed = {}) {
  const data = JSON.parse(JSON.stringify(seed));
  return {
    data,
    async get(c, id) { return data[c] && data[c][id] ? JSON.parse(JSON.stringify(data[c][id])) : null; },
    async set(c, id, v) { (data[c] = data[c] || {})[id] = JSON.parse(JSON.stringify(v)); },
    async update(c, id, patch) { (data[c] = data[c] || {})[id] = { ...(data[c][id] || {}), ...JSON.parse(JSON.stringify(patch)) }; }
  };
}
function fakeAsaas(balances = {}) {
  const calls = []; let n = 0;
  const rec = (name, args, ret) => { calls.push({ name, args }); return ret; };
  return {
    calls,
    createSubaccount: async b => rec('createSubaccount', b, { id: 'acc_' + (++n), walletId: 'wal_' + n, apiKey: '$aact_sub_' + n }),
    createCustomer: async b => rec('createCustomer', b, { id: 'cus_' + (++n) }),
    createPayment: async b => rec('createPayment', b, { id: 'pay_' + (++n), status: 'PENDING', invoiceUrl: 'https://sandbox.asaas.com/i/x' }),
    pixQrCode: async id => rec('pixQrCode', id, { payload: '000201PIX', encodedImage: 'iVBOR', expirationDate: '2026-12-03' }),
    transferToWallet: async b => rec('transferToWallet', b, { id: 'tra_' + (++n), status: 'DONE' }),
    balance: async key => rec('balance', key, { balance: balances[key] ?? 0 }),
    pixWithdraw: async (key, b) => rec('pixWithdraw', { key, ...b }, { id: 'tra_' + (++n), status: 'PENDING' }),
    refund: async (id, v) => rec('refund', { id, v }, { status: 'REFUNDED' })
  };
}
const seedBase = () => ({
  users: { cli: { name: 'Ana Souza', cpf: '52998224725', whatsapp: '(11) 98888-1001' } },
  stores: { s1: { ownerUid: 'loj', approved: true }, s2: { ownerUid: 'loj2', approved: true } },
  wallets: {
    loj: { walletId: 'wal_loja', apiKeySealed: seal('$key_loja', SECRET), pixKey: '11222333000181', pixKeyType: 'CNPJ' },
    loj2: { walletId: 'wal_loja2', apiKeySealed: seal('$key_loja2', SECRET) },
    moto: { walletId: 'wal_moto', apiKeySealed: seal('$key_moto', SECRET), pixKey: 'rafa@email.com', pixKeyType: 'EMAIL' },
    mec: { walletId: 'wal_mec', apiKeySealed: seal('$key_mec', SECRET) }
  },
  orders: { o1: { buyerUid: 'cli', storeId: 's1', subtotal: 139, deliveryFee: 7.24, deliveryMode: 'partz', status: 'aguardando_pagamento', code: '#1042', courierUid: 'moto', deliveryCode: '4821' } }
});
const H = (seed = seedBase(), balances) => { const db = memDb(seed), asaas = fakeAsaas(balances); return { db, asaas, h: makeHandlers({ db, asaas, cfg, secret: SECRET, now: () => Date.parse('2026-12-02T12:00:00Z') }) }; };
const CLI = { uid: 'cli', role: 'cliente', approved: true };

/* ---------- divisão ---------- */
test('pedido com entrega do Partz: loja recebe 86,5% e o Partz fica com comissão + entrega - taxa Asaas', () => {
  const s = orderSplit({ subtotal: 139, deliveryFee: 7.24, deliveryMode: 'partz', pay: 'pix' }, 'wal_loja', cfg);
  assert.equal(s.total, 146.24);
  assert.equal(s.partzFee, 18.77);
  assert.deepEqual(s.split, [{ walletId: 'wal_loja', fixedValue: 120.23 }]);
  assert.equal(s.partzKeeps, 24.02); // 146,24 - 1,99 - 120,23 (inclui os 7,24 do motoboy)
  assert.equal(s.courierOwed, 7.24);
});
test('entrega própria: taxa de 9,5%', () => {
  const s = orderSplit({ subtotal: 145, deliveryFee: 0, deliveryMode: 'propria', pay: 'pix' }, 'w', cfg);
  assert.equal(s.partzFee, 13.78);
  assert.equal(s.split[0].fixedValue, 131.22);
});
test('pedido pequeno: a divisão nunca passa do valor líquido (senão a Asaas bloqueia)', () => {
  const s = orderSplit({ subtotal: 19, deliveryFee: 0, deliveryMode: 'retirada', pay: 'pix' }, 'w', cfg);
  assert.equal(s.net, 17.01);
  assert.ok(s.split[0].fixedValue <= s.net);
  assert.equal(s.partzKeeps, 0);
  assert.equal(s.warnings.length, 1);
});
test('taxa da Asaas paga pela loja quando configurado', () => {
  const s = orderSplit({ subtotal: 100, deliveryFee: 0, deliveryMode: 'propria', pay: 'pix' }, 'w', { ...cfg, gatewayFeePayer: 'loja' });
  assert.equal(s.split[0].fixedValue, 88.51); // 90,50 - 1,99
  assert.equal(s.partzKeeps, 9.5);
});
test('orçamento: peças de duas lojas + mão de obra do mecânico', () => {
  const s = quoteSplit({ parts: [{ storeWalletId: 'a', amount: 100, deliveryMode: 'partz', deliveryFee: 8 }, { storeWalletId: 'b', amount: 50, deliveryMode: 'propria' }, { storeWalletId: 'a', amount: 20, deliveryMode: 'partz' }], mechanicWalletId: 'mec', mechanicShare: 120, pay: 'pix' }, cfg);
  assert.equal(s.total, 298);
  const a = s.split.find(x => x.walletId === 'a'), b = s.split.find(x => x.walletId === 'b'), m = s.split.find(x => x.walletId === 'mec');
  assert.equal(a.fixedValue, 103.8); // 120 - 13,5%
  assert.equal(b.fixedValue, 45.25);
  assert.equal(m.fixedValue, 120);
  assert.equal(s.courierOwed, 8);
  assert.ok(s.split.reduce((x, y) => x + y.fixedValue, 0) <= s.net);
});

/* ---------- carteira ---------- */
test('criar carteira: só vendedor aprovado; a apiKey fica cifrada e nunca volta', async () => {
  const { h, db, asaas } = H();
  await assert.rejects(h.createWallet({ uid: 'cli', role: 'cliente', approved: true }, {}), /Só loja/);
  await assert.rejects(h.createWallet({ uid: 'x', role: 'lojista', approved: false }, {}), /aprovado/);
  const r = await h.createWallet({ uid: 'nova', role: 'lojista', approved: true }, { name: 'Loja Nova', email: 'a@b.com', cpfCnpj: '11.222.333/0001-81', mobilePhone: '(11) 91111-0009', incomeValue: 20000 });
  assert.equal(r.created, true);
  assert.equal(JSON.stringify(r).includes('$aact'), false);
  const w = db.data.wallets.nova;
  assert.equal(w.apiKey, undefined);
  assert.equal(open(w.apiKeySealed, SECRET).startsWith('$aact_sub_'), true);
  assert.equal(asaas.calls[0].args.cpfCnpj, '11222333000181');
  const again = await h.createWallet({ uid: 'nova', role: 'lojista', approved: true }, {});
  assert.equal(again.created, false);
});
test('CPF exige data de nascimento', async () => {
  const { h } = H();
  await assert.rejects(h.createWallet({ uid: 'm', role: 'motoboy', approved: true }, { name: 'Rafa', email: 'r@e.com', cpfCnpj: '15350946056', mobilePhone: '11966664004', incomeValue: 3000 }), /nascimento/);
});

/* ---------- cobrança ---------- */
test('cobrança PIX: preço vem do banco, divisão para a carteira da loja, QR Code devolvido', async () => {
  const { h, asaas, db } = H();
  const r = await h.createOrderCharge(CLI, { orderId: 'o1', method: 'pix' });
  assert.equal(r.pix.payload, '000201PIX');
  const pay = asaas.calls.find(c => c.name === 'createPayment').args;
  assert.equal(pay.value, 146.24);
  assert.equal(pay.billingType, 'PIX');
  assert.equal(pay.externalReference, 'o1');
  assert.deepEqual(pay.split, [{ walletId: 'wal_loja', fixedValue: 120.23 }]);
  assert.equal(db.data.users.cli.asaasCustomerId.startsWith('cus_'), true);
  assert.equal(db.data.charges.o1.courierOwed, 7.24);
});
test('ninguém paga o pedido de outra pessoa', async () => {
  const { h } = H();
  await assert.rejects(h.createOrderCharge({ uid: 'outro', role: 'cliente' }, { orderId: 'o1', method: 'pix' }), /não é seu/);
});

/* ---------- webhook ---------- */
test('webhook: token errado é recusado; pagamento confirmado marca o pedido; evento repetido é ignorado', async () => {
  const { h, db } = H();
  const body = { id: 'evt_1', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_9', externalReference: 'o1', billingType: 'PIX', status: 'RECEIVED' } };
  await assert.rejects(h.webhook({ 'asaas-access-token': 'errado' }, body), /inválido/);
  const r = await h.webhook({ 'asaas-access-token': cfg.webhookToken }, body);
  assert.equal(r.ok, true);
  assert.equal(db.data.orders.o1.status, 'novo');
  const dup = await h.webhook({ 'asaas-access-token': cfg.webhookToken }, body);
  assert.equal(dup.duplicate, true);
});

/* ---------- entrega ---------- */
test('entrega confirmada com código: motoboy recebe a taxa de entrega uma vez só', async () => {
  const { h, asaas, db } = H();
  db.data.orders.o1.status = 'em_rota';
  await assert.rejects(h.orderDelivered({ uid: 'moto', role: 'motoboy' }, { orderId: 'o1', code: '0000' }), /não confere/);
  await assert.rejects(h.orderDelivered({ uid: 'outro', role: 'motoboy' }, { orderId: 'o1', code: '4821' }), /não pode/);
  const r = await h.orderDelivered({ uid: 'moto', role: 'motoboy' }, { orderId: 'o1', code: '4821' });
  assert.equal(r.courierPaid, 7.24);
  const r2 = await h.orderDelivered({ uid: 'moto', role: 'motoboy' }, { orderId: 'o1', code: '4821' });
  assert.equal(r2.courierPaid, 0);
  assert.equal(asaas.calls.filter(c => c.name === 'transferToWallet').length, 1);
  assert.deepEqual(asaas.calls.find(c => c.name === 'transferToWallet').args, { walletId: 'wal_moto', value: 7.24, description: 'Entrega #1042' });
});

/* ---------- saque ---------- */
test('saque: usa a chave da subconta, respeita saldo e mínimo, e manda para a chave PIX cadastrada', async () => {
  const { h, asaas } = H(undefined, { '$key_loja': 150.22 });
  const L = { uid: 'loj', role: 'lojista', approved: true };
  assert.equal((await h.balance(L)).balance, 150.22);
  await assert.rejects(h.withdraw(L, { value: 500 }), /disponível/);
  await assert.rejects(h.withdraw(L, { value: 5 }), /mínimo/);
  const r = await h.withdraw(L, { value: 50 });
  assert.equal(r.status, 'PENDING');
  const call = asaas.calls.find(c => c.name === 'pixWithdraw').args;
  assert.deepEqual(call, { key: '$key_loja', value: 50, pixAddressKey: '11222333000181', pixAddressKeyType: 'CNPJ', description: 'Saque Partz' });
});
test('saque sem chave PIX cadastrada é recusado', async () => {
  const { h } = H(undefined, { '$key_loja2': 80 });
  await assert.rejects(h.withdraw({ uid: 'loj2', role: 'lojista' }, { value: 20 }), /chave PIX/);
});

/* ---------- estorno ---------- */
test('estorno: só a loja do pedido ou o Partz', async () => {
  const { h, asaas } = H();
  await h.createOrderCharge(CLI, { orderId: 'o1', method: 'pix' });
  await assert.rejects(h.refund({ uid: 'loj2', role: 'lojista' }, { ref: 'o1' }), /Só a loja/);
  await h.refund({ uid: 'loj', role: 'lojista' }, { ref: 'o1', value: 50 });
  assert.deepEqual(asaas.calls.find(c => c.name === 'refund').args.v, 50);
});

/* ---------- cliente HTTP ---------- */
test('cliente Asaas usa access_token, User-Agent e a URL do ambiente de teste', async () => {
  let seen;
  const c = asaasClient({ apiKey: '$aact_root', env: 'sandbox', fetchImpl: async (url, init) => { seen = { url, init }; return { ok: true, status: 200, text: async () => '{"balance":12.5}' }; } });
  const r = await c.balance('$aact_sub');
  assert.equal(r.balance, 12.5);
  assert.equal(seen.url, 'https://api-sandbox.asaas.com/v3/finance/balance');
  assert.equal(seen.init.headers.access_token, '$aact_sub');
  assert.equal(seen.init.headers['User-Agent'], 'Partz/1.0');
});
test('erro da Asaas vira mensagem legível', async () => {
  const c = asaasClient({ apiKey: 'k', fetchImpl: async () => ({ ok: false, status: 400, text: async () => '{"errors":[{"code":"invalid_value","description":"O valor deve ser maior que zero."}]}' }) });
  await assert.rejects(c.createPayment({}), /O valor deve ser maior que zero/);
});
