'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { orderSplit, quoteSplit, r2 } = require('../lib/split');
const { makeHandlers } = require('../lib/handlers');
const { asaasClient } = require('../lib/asaas');
const { seal, open } = require('../lib/secret-box');

const cfg = { feeOwn: 0.095, feePartz: 0.135, deliveryBase: 6.9, deliveryPerKm: 1.5, asaasPixFixed: 1.99, asaasCardPct: 0.0299, asaasCardFixed: 0.49, gatewayFeePayer: 'partz', minWithdraw: 10, webhookToken: 'tok-webhook-123' };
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
const POS = { lat: -23.5629, lng: -46.6544 };
const seedBase = () => ({
  users: {
    cli: { id: 'cli', role: 'cliente', name: 'Ana Souza', approved: true },
    mec: { id: 'mec', role: 'mecanico', name: 'Carlos', workshop: 'Oficina do Carlão', address: 'Rua Frei Caneca, 900', approved: true, ...POS }
  },
  userPrivate: { cli: { cpf: '529.982.247-25', whatsapp: '(11) 98888-1001' }, mec: { doc: '11.444.777/0001-61' } },
  stores: { s1: { id: 's1', ownerUid: 'loj', approved: true, deliveryMode: 'partz', ...POS }, s2: { id: 's2', ownerUid: 'loj2', approved: true, deliveryMode: 'propria', ...POS } },
  products: {
    p1: { id: 'p1', storeId: 's1', name: 'Pastilha Cobreq', priceCli: 139, tier: 'turbo', inStock: true },
    p2: { id: 'p2', storeId: 's2', name: 'Filtro Mann', priceCli: 33, tier: 'normal', inStock: true }
  },
  partnerPrices: { p1: { priceMec: 98, storeId: 's1' }, p2: { priceMec: 21, storeId: 's2' } },
  quotes: { q1: { id: 'q1', mechanicId: 'mec', status: 'aberto', items: [{ pid: 'p1', qty: 1 }, { pid: 'p2', qty: 2 }], own: [{ name: 'Fluido', price: 20 }], labor: 100, total: 266.9 } },
  wallets: {
    loj: { walletId: 'wal_loja', apiKeySealed: seal('$key_loja', SECRET), pixKey: '11222333000181', pixKeyType: 'CNPJ' },
    loj2: { walletId: 'wal_loja2', apiKeySealed: seal('$key_loja2', SECRET) },
    moto: { walletId: 'wal_moto', apiKeySealed: seal('$key_moto', SECRET), pixKey: 'rafa@email.com', pixKeyType: 'EMAIL' },
    mec: { walletId: 'wal_mec', apiKeySealed: seal('$key_mec', SECRET) }
  },
  orders: { o1: { id: 'o1', buyerId: 'cli', storeId: 's1', items: [{ pid: 'p1', qty: 1, unit: 1 }], subtotal: 1, deliveryFee: 7.24, deliveryMode: 'partz', address: { label: 'Rua Augusta', ...POS }, status: 'aguardando_pagamento', code: '#1042', courierId: 'moto', deliveryCode: '4821', history: [] } }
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
test('cobrança PIX: preço recalculado pelo banco (o celular mandou R$ 1), divisão para a loja, QR devolvido', async () => {
  const { h, asaas, db } = H();
  const r = await h.createOrderCharge(CLI, { orderId: 'o1', method: 'pix' });
  assert.equal(r.pix.payload, '000201PIX');
  assert.equal(r.total, 145.9);
  const pay = asaas.calls.find(c => c.name === 'createPayment').args;
  assert.equal(pay.value, 145.9); // 139 da peça + 6,90 de entrega (loja e cliente no mesmo ponto)
  assert.equal(pay.billingType, 'PIX');
  assert.equal(pay.externalReference, 'o1');
  assert.deepEqual(pay.split, [{ walletId: 'wal_loja', fixedValue: 120.23 }]);
  assert.equal(db.data.userPrivate.cli.asaasCustomerId.startsWith('cus_'), true);
  assert.equal(asaas.calls.find(c => c.name === 'createCustomer').args.cpfCnpj, '52998224725');
  assert.equal(db.data.orders.o1.items[0].unit, 139);
  assert.equal(db.data.orders.o1.subtotal, 139);
  assert.equal(db.data.charges.o1.courierOwed, 6.9);
});
test('mecânico aprovado paga o preço parceiro; peça de outra loja no pedido é recusada', async () => {
  const seed = seedBase();
  seed.orders.o2 = { id: 'o2', buyerId: 'mec', storeId: 's1', items: [{ pid: 'p1', qty: 2, unit: 139 }], deliveryMode: 'retirada', address: POS, status: 'aguardando_pagamento' };
  seed.orders.o3 = { id: 'o3', buyerId: 'cli', storeId: 's1', items: [{ pid: 'p2', qty: 1 }], deliveryMode: 'partz', address: POS, status: 'aguardando_pagamento' };
  const { h, asaas } = H(seed);
  const r = await h.createOrderCharge({ uid: 'mec', role: 'mecanico', approved: true }, { orderId: 'o2', method: 'pix' });
  assert.equal(r.total, 196); // 2 × 98, retirada sem entrega
  assert.equal(asaas.calls.find(c => c.name === 'createPayment').args.value, 196);
  await assert.rejects(h.createOrderCharge(CLI, { orderId: 'o3', method: 'pix' }), /não está mais nessa loja/);
});
test('orçamento: cobrança dividida entre as lojas e a oficina; pago, vira um pedido por loja', async () => {
  const { h, asaas, db } = H();
  const r = await h.createQuoteCharge(null, { quoteId: 'q1', method: 'pix', name: 'Roberto Lima', cpfCnpj: '153.509.460-56' });
  assert.equal(r.total, 266.9); // 98 + 6,90 entrega + 2×21 (entrega própria) + 100 mão de obra + 20 fluido
  const split = asaas.calls.find(c => c.name === 'createPayment').args.split;
  assert.deepEqual(split.find(x => x.walletId === 'wal_mec'), { walletId: 'wal_mec', fixedValue: 120 });
  assert.equal(split.find(x => x.walletId === 'wal_loja').fixedValue, 84.77); // 98 − 13,5%
  assert.equal(split.find(x => x.walletId === 'wal_loja2').fixedValue, 38.01); // 42 − 9,5%
  await h.webhook({ 'asaas-access-token': cfg.webhookToken }, { id: 'evt_q', event: 'PAYMENT_CONFIRMED', payment: { id: 'pay_q', externalReference: 'quote_q1', billingType: 'PIX' } });
  assert.equal(db.data.quotes.q1.status, 'pago');
  const orders = Object.values(db.data.orders).filter(o => o.quoteId === 'q1');
  assert.equal(orders.length, 2);
  assert.ok(orders.every(o => o.status === 'novo' && o.buyerId === 'mec' && o.paidAt));
  assert.equal(orders.find(o => o.storeId === 's1').items[0].unit, 98);
});
test('orçamento com preço desatualizado pede link novo', async () => {
  const seed = seedBase(); seed.partnerPrices.p1.priceMec = 120;
  const { h } = H(seed);
  await assert.rejects(h.createQuoteCharge(null, { quoteId: 'q1', method: 'pix', name: 'Roberto', cpfCnpj: '15350946056' }), /mudaram/);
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
  assert.equal(db.data.orders.o1.history.at(-1).s, 'novo');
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
  const { h, asaas, db } = H(undefined, { '$key_loja': 150.22 });
  const L = { uid: 'loj', role: 'lojista', approved: true };
  assert.equal((await h.balance(L)).balance, 150.22);
  await assert.rejects(h.withdraw(L, { value: 500 }), /disponível/);
  await assert.rejects(h.withdraw(L, { value: 5 }), /mínimo/);
  const r = await h.withdraw(L, { value: 50 });
  assert.equal(r.status, 'PENDING');
  const rec = Object.values(db.data.withdrawals)[0];
  assert.equal(rec.userId, 'loj'); assert.equal(rec.amount, 50); assert.equal(rec.pix, '11222333000181');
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

/* ---------- taxas: cartão +1%, loja nova com 50 dias de taxa zero ---------- */
const { platformFee } = require('../lib/pricing');
const DAYMS = 86400000, T0 = Date.parse('2026-12-02T12:00:00Z');
test('taxa: PIX 9,5%; cartão 10,5%; loja nova nos 50 dias paga só o custo do PIX ou do cartão', () => {
  const c = { ...cfg, cardExtra: 0.01, promoDays: 50 };
  assert.equal(platformFee(100, 'propria', c, 'pix', { approvedAt: T0 - 60 * DAYMS }, 0, T0), 9.5);
  assert.equal(platformFee(100, 'propria', c, 'cartao', { approvedAt: T0 - 60 * DAYMS }, 0, T0), 10.5);
  assert.equal(platformFee(100, 'propria', c, 'pix', { approvedAt: T0 - 10 * DAYMS }, 0, T0), 1.99);
  assert.equal(platformFee(100, 'propria', c, 'cartao', { approvedAt: T0 - 10 * DAYMS }, 0, T0), 3.48); // 2,99% + 0,49
  assert.equal(platformFee(100, 'propria', c, 'pix', {}, 0, T0), 9.5); // loja sem data de aprovação: taxa normal
});
test('promoção no PIX: a loja recebe o valor menos só o custo do PIX; o Partz não fica com nada', async () => {
  const seed = seedBase(); seed.stores.s1.approvedAt = Date.parse('2026-11-20T12:00:00Z'); seed.stores.s1.deliveryMode = 'propria';
  const { h, asaas, db } = H(seed);
  const r = await h.createOrderCharge(CLI, { orderId: 'o1', method: 'pix' });
  assert.equal(r.total, 139);
  assert.equal(db.data.orders.o1.fee, 1.99);
  assert.deepEqual(asaas.calls.find(c => c.name === 'createPayment').args.split, [{ walletId: 'wal_loja', fixedValue: 137.01 }]);
  assert.equal(db.data.charges.o1.topUp, 0);
  await h.webhook({ 'asaas-access-token': cfg.webhookToken }, { id: 'evt_p', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_p', externalReference: 'o1', billingType: 'PIX' } });
  assert.equal(asaas.calls.filter(c => c.name === 'transferToWallet').length, 0);
});
test('fora da promoção, no cartão a loja paga 10,5%', async () => {
  const seed = seedBase(); seed.stores.s1.approvedAt = Date.parse('2026-09-01T12:00:00Z'); seed.stores.s1.deliveryMode = 'propria';
  const { h, db } = H(seed);
  await h.createOrderCharge(CLI, { orderId: 'o1', method: 'cartao' });
  assert.equal(db.data.orders.o1.fee, 14.6); // 139 × 10,5%
  assert.equal(db.data.charges.o1.topUp, 0);
});

/* ---------- Patrocinado ---------- */
const { adPrice } = require('../lib/pricing');
test('preço do Patrocinado: produto no bairro por 7 dias, loja na cidade por 30 dias, loja de uma categoria', () => {
  assert.equal(adPrice({ kind: 'produto', reach: 'bairro', days: 7 }, cfg), 12.6);
  assert.equal(adPrice({ kind: 'loja', reach: 'cidade', days: 30 }, cfg), 210);
  assert.equal(adPrice({ kind: 'loja', reach: 'bairro', cat: 'Freios', days: 1 }, cfg), 2.4);
  assert.equal(adPrice({ kind: 'loja', reach: 'lua', days: 1 }, cfg), null);
});
test('Patrocinado: a loja paga por PIX (preço do servidor, sem divisão) e o aviso da Asaas coloca no ar', async () => {
  const seed = seedBase();
  seed.users.loj = { id: 'loj', role: 'lojista', name: 'Marcos', storeId: 's1', approved: true };
  seed.stores.s1.cnpj = '11.222.333/0001-81'; seed.stores.s1.name = 'Auto Peças Paulista';
  seed.ads = { ad1: { id: 'ad1', storeId: 's1', kind: 'produto', productId: 'p1', reach: 'regiao', days: 7, value: 1, status: 'pendente' } };
  const { h, asaas, db } = H(seed);
  await assert.rejects(h.createAdCharge({ uid: 'loj2', role: 'lojista' }, { adId: 'ad1' }), /não é da sua loja/);
  const r = await h.createAdCharge({ uid: 'loj', role: 'lojista', approved: true }, { adId: 'ad1' });
  assert.equal(r.total, 20.16); // 2 × 1,6 × 7 × 0,9 (o celular tinha mandado R$ 1)
  const pay = asaas.calls.find(c => c.name === 'createPayment').args;
  assert.equal(pay.split, undefined);
  assert.equal(asaas.calls.find(c => c.name === 'createCustomer').args.cpfCnpj, '11222333000181');
  await h.webhook({ 'asaas-access-token': cfg.webhookToken }, { id: 'evt_ad', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_ad', externalReference: 'ad_ad1', billingType: 'PIX' } });
  const a = db.data.ads.ad1;
  assert.equal(a.status, 'ativo');
  assert.equal(a.endAt - a.startAt, 7 * 86400000);
});

/* ---------- entrega própria da loja (faixas de 1,5 km, raio, frete grátis) ---------- */
const { deliveryFeeFor, canDeliver } = require('../lib/pricing');
test('entrega própria: preço por faixa, raio máximo e grátis acima de um valor', () => {
  const st = { deliveryMode: 'propria', delivery: { radiusKm: 4.5, bands: [0, 5, 8], freeAbove: 150 } };
  assert.equal(deliveryFeeFor(st, 'propria', 1.2, 50, cfg), 0);    // 0 a 1,5 km: grátis
  assert.equal(deliveryFeeFor(st, 'propria', 2, 50, cfg), 5);      // 1,5 a 3 km
  assert.equal(deliveryFeeFor(st, 'propria', 4.4, 50, cfg), 8);    // 3 a 4,5 km
  assert.equal(deliveryFeeFor(st, 'propria', 4.4, 150, cfg), 0);   // compra de R$ 150: grátis
  assert.equal(canDeliver(st, 4.5), true);
  assert.equal(canDeliver(st, 4.6), false);
  assert.equal(deliveryFeeFor({ deliveryMode: 'propria' }, 'propria', 3, 10, cfg), 0); // loja sem configuração: grátis até 6 km
});
test('pedido fora da área de entrega da loja é recusado; cobrança usa a faixa certa', async () => {
  const seed = seedBase();
  Object.assign(seed.stores.s1, { deliveryMode: 'propria', delivery: { radiusKm: 3, bands: [4, 7], freeAbove: 0 } });
  seed.orders.o1.address = { lat: POS.lat + 0.018, lng: POS.lng }; // ~2 km
  const { h, db } = H(seed);
  const r = await h.createOrderCharge(CLI, { orderId: 'o1', method: 'pix' });
  assert.equal(db.data.orders.o1.deliveryFee, 7);
  assert.equal(r.total, 146);
  const far = seedBase();
  Object.assign(far.stores.s1, { deliveryMode: 'propria', delivery: { radiusKm: 3, bands: [4, 7] } });
  far.orders.o1.address = { lat: POS.lat + 0.05, lng: POS.lng }; // ~5,5 km
  await assert.rejects(H(far).h.createOrderCharge(CLI, { orderId: 'o1', method: 'pix' }), /fora da área de entrega/);
});

/* ---------- Mercado Pago (loja conecta a conta; comissão do Partz no pagamento) ---------- */
function fakeMp() {
  const calls = [];
  return {
    calls, enabled: true,
    authorizeUrl: ({ state, redirectUri }) => `https://auth.mercadopago.com.br/authorization?state=${encodeURIComponent(state)}&redirect_uri=${encodeURIComponent(redirectUri)}`,
    exchangeCode: async b => { calls.push(['exchange', b]); return { access_token: 'APP_USR-loja', refresh_token: 'TG-loja', user_id: 777, expires_in: 15552000 }; },
    refresh: async t => { calls.push(['refresh', t]); return { access_token: 'APP_USR-novo', refresh_token: 'TG-novo', expires_in: 15552000 }; },
    pix: async (token, b) => { calls.push(['pix', token, b]); return { id: 9001, status: 'pending', point_of_interaction: { transaction_data: { qr_code: '00020126MPPIX', qr_code_base64: 'iVBORmp', ticket_url: 'https://mp/t' } } }; },
    preference: async (token, b) => { calls.push(['pref', token, b]); return { id: 'pref1', init_point: 'https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=pref1' }; },
    getPayment: async (token, id) => { calls.push(['get', token, id]); return mpPayment; },
    refund: async (token, id, amount) => { calls.push(['refund', token, id, amount]); return { status: 'approved' }; }
  };
}
let mpPayment = null;
const HM = (seed = seedBase()) => { const db = memDb(seed), asaas = fakeAsaas(), mp = fakeMp(); return { db, mp, asaas, h: makeHandlers({ db, asaas, mp, cfg: { ...cfg, siteUrl: 'https://ipartz.example' }, secret: SECRET, now: () => Date.parse('2026-12-02T12:00:00Z') }) }; };
const LOJ = { uid: 'loj', role: 'lojista', approved: true };
const withLoj = () => { const s = seedBase(); s.users.loj = { id: 'loj', role: 'lojista', name: 'Marcos', storeId: 's1', approved: true }; return s; };

test('Mercado Pago: loja aprovada conecta a conta; tokens ficam cifrados e a loja fica "conectada"', async () => {
  const { h, db, mp } = HM(withLoj());
  await assert.rejects(h.mpConnectUrl(CLI), /Só loja/);
  const { url } = await h.mpConnectUrl(LOJ);
  const state = decodeURIComponent(url.match(/state=([^&]+)/)[1]);
  assert.match(url, /redirect_uri=https%3A%2F%2Fipartz.example%2Fmp%2Fcallback/);
  await assert.rejects(h.mpCallback({ code: 'x', state: 'falso' }), /expirou/);
  const r = await h.mpCallback({ code: 'TG-code', state });
  assert.equal(r.storeId, 's1');
  const acc = db.data.mpAccounts.s1;
  assert.equal(JSON.stringify(acc).includes('APP_USR-loja'), false);
  assert.equal(open(acc.accessSealed, SECRET), 'APP_USR-loja');
  assert.equal(db.data.stores.s1.mpConnected, true);
  assert.equal(db.data.stores.s1.hasWallet, true);
  assert.equal(mp.calls[0][1].redirectUri, 'https://ipartz.example/mp/callback');
});

test('Mercado Pago: PIX na conta da loja com a comissão do Partz; cartão vai para a página do Mercado Pago', async () => {
  const seed = withLoj();
  seed.mpAccounts = { s1: { userId: 777, accessSealed: seal('APP_USR-loja', SECRET), refreshSealed: seal('TG-loja', SECRET), expiresAt: Date.parse('2027-05-01T00:00:00Z') } };
  const { h, mp, asaas, db } = HM(seed);
  const r = await h.createOrderCharge(CLI, { orderId: 'o1', method: 'pix' });
  assert.equal(r.gateway, 'mp');
  assert.equal(r.pix.payload, '00020126MPPIX');
  const [, token, body] = mp.calls.find(c => c[0] === 'pix');
  assert.equal(token, 'APP_USR-loja');
  assert.equal(body.amount, 145.9);
  assert.equal(body.fee, 25.67);             // 18,77 de taxa (13,5%) + 6,90 da entrega Partz
  assert.equal(body.ref, 'o1');
  assert.equal(body.notificationUrl, 'https://ipartz.example/mp/webhook?s=s1');
  assert.deepEqual(body.payer.identification, { type: 'CPF', number: '52998224725' });
  assert.equal(asaas.calls.length, 0);       // nada passa pela Asaas
  const again = await h.createOrderCharge(CLI, { orderId: 'o1', method: 'pix' });
  assert.equal(again.reused, true);
  assert.equal(mp.calls.filter(c => c[0] === 'pix').length, 1);
  const card = await h.createOrderCharge(CLI, { orderId: 'o1', method: 'cartao' });
  assert.match(card.invoiceUrl, /checkout\/v1\/redirect/);
  assert.equal(mp.calls.find(c => c[0] === 'pref')[2].fee, r2(145.9 * 0 + 139 * 0.145 + 6.9));
  assert.equal(db.data.charges.o1.gateway, 'mp');
});

test('Mercado Pago: aviso de pagamento é conferido no próprio Mercado Pago antes de marcar o pedido como pago', async () => {
  const seed = withLoj();
  seed.mpAccounts = { s1: { userId: 777, accessSealed: seal('APP_USR-loja', SECRET), expiresAt: Date.parse('2027-05-01T00:00:00Z') } };
  const { h, db } = HM(seed);
  await h.createOrderCharge(CLI, { orderId: 'o1', method: 'pix' });
  mpPayment = { id: 9001, status: 'approved', external_reference: 'o1', collector_id: 999, transaction_amount: 145.9, payment_type_id: 'bank_transfer' };
  assert.equal((await h.mpWebhook({ s: 's1' }, { type: 'payment', data: { id: '9001' } })).ignored, true); // pagamento de outra conta
  assert.equal(db.data.orders.o1.status, 'aguardando_pagamento');
  mpPayment = { ...mpPayment, collector_id: 777, transaction_amount: 1 };
  await assert.rejects(h.mpWebhook({ s: 's1' }, { type: 'payment', data: { id: '9001' } }), /Valor pago diferente/);
  mpPayment = { id: 9002, status: 'approved', external_reference: 'o1', collector_id: 777, transaction_amount: 145.9, payment_type_id: 'bank_transfer' };
  const ok = await h.mpWebhook({ s: 's1' }, { type: 'payment', data: { id: '9002' } });
  assert.equal(ok.ok, true);
  assert.equal(db.data.orders.o1.status, 'novo');
  assert.equal(db.data.orders.o1.pay, 'pix');
  assert.equal((await h.mpWebhook({ s: 's1' }, { type: 'payment', data: { id: '9002' } })).duplicate, true);
});

test('Mercado Pago: token perto de vencer é renovado; estorno sai pela conta da loja', async () => {
  const seed = withLoj();
  seed.mpAccounts = { s1: { userId: 777, accessSealed: seal('APP_USR-loja', SECRET), refreshSealed: seal('TG-loja', SECRET), expiresAt: Date.parse('2026-12-04T00:00:00Z') } };
  const { h, mp, db } = HM(seed);
  await h.createOrderCharge(CLI, { orderId: 'o1', method: 'pix' });
  assert.equal(mp.calls.find(c => c[0] === 'pix')[1], 'APP_USR-novo');
  assert.equal(open(db.data.mpAccounts.s1.accessSealed, SECRET), 'APP_USR-novo');
  await h.refund(LOJ, { ref: 'o1', value: 20 });
  assert.deepEqual(mp.calls.find(c => c[0] === 'refund').slice(1), ['APP_USR-novo', '9001', 20]);
});

test('loja sem Mercado Pago conectado continua na Asaas; motoboy sem carteira fica para o dono pagar', async () => {
  const { h, mp, asaas, db } = HM();
  await h.createOrderCharge(CLI, { orderId: 'o1', method: 'pix' });
  assert.equal(mp.calls.length, 0);
  assert.ok(asaas.calls.find(c => c.name === 'createPayment'));
  delete db.data.wallets.moto;
  db.data.orders.o1.status = 'em_rota';
  const r = await h.orderDelivered({ uid: 'moto', role: 'motoboy' }, { orderId: 'o1', code: '4821' });
  assert.equal(r.pending, true);
  assert.equal(db.data.orders.o1.courierPayPending, 6.9);
});
