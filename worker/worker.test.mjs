/* Testa o Worker dos avisos sem internet: Google (token, Firestore, FCM) simulado.
 * Rodar: node --test worker/worker.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import worker, { plan, fromDoc, toValue } from './index.js';
import { createSign, createPublicKey } from 'node:crypto';
import { verifyIdToken } from './payments.js';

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
    if (m && init.method === 'PATCH') { const f = JSON.parse(init.body).fields; docs[m[1]] = docs[m[1]] || {}; docs[m[1]][m[2]] = docs[m[1]][m[2]] || {}; Object.assign(docs[m[1]][m[2]], fromDoc({ name: 'x/y', fields: f })); delete docs[m[1]][m[2]].id; return new Response('{}'); }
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

/* ---------------- pagamentos dentro do Worker ---------------- */
const { privateKey: idKey, publicKey: idPub } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const JWK = { ...idPub.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const b64u = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
function idToken(uid, { aud = 'demo', exp = Math.floor(Date.now() / 1000) + 600 } = {}) {
  const h = b64u(JSON.stringify({ alg: 'RS256', kid: 'k1' })), p = b64u(JSON.stringify({ sub: uid, aud, iss: `https://securetoken.google.com/${aud}`, exp }));
  const sig = createSign('RSA-SHA256').update(`${h}.${p}`).sign(idKey);
  return `${h}.${p}.${b64u(sig)}`;
}
const payEnv = { ...env, ASAAS_API_KEY: '$aact_teste', ASAAS_WEBHOOK_TOKEN: 'tok-wh', PARTZ_SECRET_KEY: 'segredo-de-teste-com-32-caracteres!!' };
function withAsaas(docs) {
  const calls = fakeGoogle(docs), googleFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    if (url.includes('securetoken@system.gserviceaccount.com')) return new Response(JSON.stringify({ keys: [JWK] }));
    if (url.startsWith('https://api-sandbox.asaas.com/v3')) {
      calls.push({ url, init });
      if (url.endsWith('/customers')) return new Response(JSON.stringify({ id: 'cus_1' }));
      if (url.endsWith('/payments')) return new Response(JSON.stringify({ id: 'pay_1', status: 'PENDING' }));
      if (url.endsWith('/pixQrCode')) return new Response(JSON.stringify({ payload: 'PIXCOPIA', encodedImage: 'iVBOR' }));
      return new Response('{}', { status: 404 });
    }
    if (init.method === 'PATCH' && !url.includes('updateMask')) { // set completo
      const m = url.match(/documents\/(\w+)\/([\w-]+)/); (docs[m[1]] = docs[m[1]] || {})[m[2]] = fromDoc({ name: 'x/y', fields: JSON.parse(init.body).fields }); delete docs[m[1]][m[2]].id; return new Response('{}');
    }
    return googleFetch(url, init);
  };
  return calls;
}
const api = (path, { body, token, method = 'POST', headers = {} } = {}) => worker.fetch(new Request('https://ipartz.example' + path, { method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined }), payEnv).then(async r => ({ status: r.status, body: await r.json() }));

test('login do Firebase: token válido passa; outro projeto, vencido ou adulterado não', async () => {
  withAsaas(seed());
  assert.equal(await verifyIdToken(idToken('cli'), 'demo'), 'cli');
  await assert.rejects(verifyIdToken(idToken('cli', { aud: 'outro' }), 'demo'), /sessão/);
  await assert.rejects(verifyIdToken(idToken('cli', { exp: 10 }), 'demo'), /sessão/);
  const t = idToken('cli').split('.'); t[1] = b64u(JSON.stringify({ sub: 'dono', aud: 'demo', iss: 'https://securetoken.google.com/demo', exp: 9e9 }));
  await assert.rejects(verifyIdToken(t.join('.'), 'demo'), /sessão/);
});

test('saúde: avisa se o pagamento está ligado; sem as chaves, as rotas de pagamento respondem 503', async () => {
  withAsaas(seed());
  assert.deepEqual((await worker.fetch(new Request('https://x/api/health'), env).then(r => r.json())).asaas, false);
  assert.equal((await worker.fetch(new Request('https://x/api/health'), payEnv).then(r => r.json())).asaas, true);
  assert.equal((await worker.fetch(new Request('https://x/api/pedidos/cobranca', { method: 'POST', body: '{}' }), env)).status, 503);
});

test('Patrocinado pelo Worker: loja paga por PIX, o aviso da Asaas coloca no ar', async () => {
  const docs = seed();
  docs.users.loj = { role: 'lojista', storeId: 's1', approved: true };
  Object.assign(docs.stores.s1, { name: 'Auto Peças', cnpj: '11.222.333/0001-81' });
  docs.ads = { ad1: { storeId: 's1', kind: 'produto', productId: 'p1', reach: 'bairro', days: 7, value: 12.6, status: 'pendente' } };
  const calls = withAsaas(docs);
  assert.equal((await api('/api/patrocinio/cobranca', { body: { adId: 'ad1' } })).status, 401);
  const r = await api('/api/patrocinio/cobranca', { token: idToken('loj'), body: { adId: 'ad1', method: 'pix' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.pix.payload, 'PIXCOPIA');
  const pay = JSON.parse(calls.find(c => c.url.endsWith('/payments')).init.body);
  assert.equal(pay.value, 12.6);
  assert.equal(pay.externalReference, 'ad_ad1');
  assert.equal(calls.find(c => c.url.endsWith('/payments')).init.headers.access_token, '$aact_teste');
  assert.equal((await api('/asaas/webhook', { body: { id: 'e1', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_1', externalReference: 'ad_ad1' } }, headers: { 'asaas-access-token': 'errado' } })).status, 401);
  const w = await api('/asaas/webhook', { body: { id: 'e1', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_1', externalReference: 'ad_ad1', billingType: 'PIX' } }, headers: { 'asaas-access-token': 'tok-wh' } });
  assert.equal(w.status, 200, JSON.stringify(w.body));
  assert.equal(docs.ads.ad1.status, 'ativo');
  assert.equal(docs.ads.ad1.endAt - docs.ads.ad1.startAt, 7 * 86400000);
});

test('Mercado Pago no Worker: saúde mostra o MP ligado; aviso de loja sem conta conectada é ignorado; login cancelado volta para a loja', async () => {
  const mpEnv = { ...env, PARTZ_SECRET_KEY: 'segredo-de-teste-com-32-caracteres!!', MP_CLIENT_ID: '123', MP_CLIENT_SECRET: 'sec' };
  withAsaas(seed());
  const hl = await worker.fetch(new Request('https://x/api/health'), mpEnv).then(r => r.json());
  assert.equal(hl.mp, true); assert.equal(hl.asaasOn, false); assert.equal(hl.payments, true);
  const w = await worker.fetch(new Request('https://x/mp/webhook?s=s1', { method: 'POST', body: JSON.stringify({ type: 'payment', data: { id: '1' } }) }), mpEnv).then(r => r.json());
  assert.equal(w.ignored, true);
  const cb = await worker.fetch(new Request('https://x/mp/callback?error=access_denied'), mpEnv);
  assert.equal(cb.status, 302); assert.equal(cb.headers.get('location'), 'https://x/#loja-mp-cancelado');
});
