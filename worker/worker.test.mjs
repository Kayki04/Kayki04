/* Testa o Worker dos avisos sem internet: Google (token, Firestore, FCM) simulado.
 * Rodar: node --test worker/worker.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import worker, { plan, fromDoc, toValue } from './index.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA = JSON.stringify({ project_id: 'demo', client_email: 'x@demo.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
const env = { FIREBASE_SERVICE_ACCOUNT: SA, ASSETS: { fetch: async () => new Response('site') } };

function fakeGoogle(docs) {
  const calls = [];
  const enc = (coll, id, d) => ({ name: `projects/demo/databases/(default)/documents/${coll}/${id}`, fields: Object.fromEntries(Object.entries(d).map(([k, v]) => [k, toValue(v)])) });
  globalThis.fetch = async (url, init = {}) => {
    url = String(url); calls.push({ url, init });
    if (url.startsWith('https://oauth2.googleapis.com/token')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }));
    if (url.startsWith('https://fcm.googleapis.com/')) { const m = JSON.parse(init.body).message; return m.token === 'velho' ? new Response('{"error":{"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}', { status: 404 }) : new Response('{}'); }
    const m = url.match(/documents\/(\w+)\/([\w-]+)/);
    if (url.includes(':runQuery')) {
      const q = JSON.parse(init.body).structuredQuery, coll = q.from[0].collectionId;
      const filters = q.where.compositeFilter ? q.where.compositeFilter.filters : [q.where];
      const rows = Object.entries(docs[coll] || {}).filter(([, d]) => filters.every(f => { const { field, op, value } = f.fieldFilter; const v = d[field.fieldPath]; if (op === 'IN') return value.arrayValue.values.some(x => x.stringValue === v); const want = 'booleanValue' in value ? value.booleanValue : value.stringValue; return v === want; }));
      return new Response(JSON.stringify(rows.map(([id, d]) => ({ document: enc(coll, id, d) }))));
    }
    if (m && (init.method || 'GET') === 'GET') { const d = (docs[m[1]] || {})[m[2]]; return d ? new Response(JSON.stringify(enc(m[1], m[2], d))) : new Response('{}', { status: 404 }); }
    if (m && init.method === 'PATCH') { const f = JSON.parse(init.body).fields; Object.assign(docs[m[1]][m[2]], fromDoc({ name: 'x/y', fields: f })); delete docs[m[1]][m[2]].id; return new Response('{}'); }
    if (m && init.method === 'DELETE') { delete docs[m[1]][m[2]]; return new Response('{}'); }
    return new Response('?', { status: 500 });
  };
  return calls;
}
const call = body => worker.fetch(new Request('https://ipartz.example/api/notify', { method: 'POST', body: JSON.stringify(body) }), env).then(r => r.json());
const seed = () => ({
  orders: { o1: { code: '#123456', buyerId: 'cli', storeId: 's1', status: 'novo', total: 145.9, deliveryFee: 6.9, items: [{ qty: 1, name: 'Pastilha' }] } },
  stores: { s1: { ownerUid: 'loj', lat: -22.9, lng: -43.17 } },
  users: { m1: { role: 'motoboy', approved: true, online: true, lat: -22.91, lng: -43.18 }, m2: { role: 'motoboy', approved: true, online: true, lat: -23.5, lng: -46.6 }, m3: { role: 'motoboy', approved: false, online: true, lat: -22.9, lng: -43.17 } },
  pushTokens: { tLoja: { uid: 'loj' }, velho: { uid: 'loj' }, tCli: { uid: 'cli' }, tM1: { uid: 'm1' }, tM2: { uid: 'm2' }, tM3: { uid: 'm3' } }
});
const sentTo = calls => calls.filter(c => c.url.startsWith('https://fcm')).map(c => JSON.parse(c.init.body).message.token);

test('o que avisar em cada situação do pedido', () => {
  assert.equal(plan({ status: 'novo', code: '#1', items: [] }).to, 'store');
  assert.equal(plan({ status: 'aguardando_pagamento', buyerSaidPaid: 1, code: '#1' }).key, 'pago_cliente');
  assert.equal(plan({ status: 'aguardando_pagamento', code: '#1' }), null);
  assert.equal(plan({ status: 'aguardando_motoboy', code: '#1' }).to, 'couriers');
  assert.equal(plan({ status: 'em_rota', id: 'o1', code: '#1' }).to, 'buyer');
  assert.equal(plan({ status: 'entregue', code: '#1' }), null);
});

test('pedido novo avisa a loja uma vez só; endereço de aviso velho é apagado', async () => {
  const docs = seed(), calls = fakeGoogle(docs);
  const r = await call({ orderId: 'o1' });
  assert.equal(r.sent, 1);
  assert.deepEqual(sentTo(calls).sort(), ['tLoja', 'velho']);
  assert.equal(docs.pushTokens.velho, undefined);
  assert.ok(docs.orders.o1.notified.novo);
  const again = await call({ orderId: 'o1' });
  assert.equal(again.skipped, 'já avisado');
  const msg = JSON.parse(calls.find(c => c.url.startsWith('https://fcm')).init.body).message;
  assert.equal(msg.webpush.notification.title, 'PEDIDO NOVO no Partz');
  assert.equal(msg.webpush.fcm_options.link, 'https://ipartz.example/#loja');
});

test('entrega livre avisa só motoboy aprovado, online e perto da loja', async () => {
  const docs = seed(); docs.orders.o1.status = 'aguardando_motoboy';
  const calls = fakeGoogle(docs);
  await call({ orderId: 'o1' });
  assert.deepEqual(sentTo(calls), ['tM1']);
});

test('saiu para entrega avisa o cliente', async () => {
  const docs = seed(); docs.orders.o1.status = 'em_rota';
  const calls = fakeGoogle(docs);
  await call({ orderId: 'o1' });
  assert.deepEqual(sentTo(calls), ['tCli']);
});

test('pedido que não existe, id estranho e falta de configuração dão erro claro; site continua servido', async () => {
  fakeGoogle(seed());
  assert.match((await call({ orderId: 'nao-existe' })).error, /não encontrado/);
  assert.match((await call({ orderId: '../x' })).error, /inválido/);
  const r = await worker.fetch(new Request('https://ipartz.example/api/notify', { method: 'POST', body: '{"orderId":"o1"}' }), { ASSETS: env.ASSETS });
  assert.equal(r.status, 503);
  assert.equal(await (await worker.fetch(new Request('https://ipartz.example/#inicio'), env)).text(), 'site');
});
