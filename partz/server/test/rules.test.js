'use strict';
/* Testa as regras do banco (firestore.rules) no emulador do Firebase.
 * Rodar: npm run test:rules   (sobe o emulador sozinho; precisa de Java) */
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { doc, getDoc, setDoc, updateDoc, getDocs, collection, query, where, deleteDoc } = require('firebase/firestore');

const OWNER = '21959240452@ipartz-b04f6.firebaseapp.com';
let env;

test.before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-partz',
    firestore: { rules: fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8'), host: '127.0.0.1', port: 8080 }
  });
});
test.after(async () => { await env.cleanup(); });
test.beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    const put = (c, id, d) => setDoc(doc(db, c, id), d);
    await put('users', 'cli', { id: 'cli', role: 'cliente', name: 'Ana', approved: true });
    await put('users', 'mec', { id: 'mec', role: 'mecanico', name: 'Carlos', approved: true });
    await put('users', 'mec2', { id: 'mec2', role: 'mecanico', name: 'Novo', approved: false });
    await put('users', 'loj', { id: 'loj', role: 'lojista', name: 'Marcos', storeId: 's1', approved: true });
    await put('users', 'loj2', { id: 'loj2', role: 'lojista', name: 'Paula', storeId: 's2', approved: true });
    await put('users', 'moto', { id: 'moto', role: 'motoboy', name: 'Rafa', approved: true });
    await put('users', 'moto2', { id: 'moto2', role: 'motoboy', name: 'Diego', approved: true });
    await put('userPrivate', 'cli', { cpf: '529.982.247-25', whatsapp: '(11) 98888-1001' });
    await put('stores', 's1', { id: 's1', name: 'Paulista', ownerUid: 'loj', approved: true, ratingSum: 10, ratingCount: 2, turboLate: 1, lateLog: [1] });
    await put('stores', 's2', { id: 's2', name: 'Bela Vista', ownerUid: 'loj2', approved: true });
    await put('products', 'p1', { id: 'p1', storeId: 's1', name: 'Pastilha', priceCli: 139 });
    await put('partnerPrices', 'p1', { priceMec: 98, storeId: 's1' });
    await put('partnerPrices', 'p2', { priceMec: 50, storeId: 's2' });
    await put('orders', 'o1', { id: 'o1', buyerId: 'cli', storeId: 's1', subtotal: 139, total: 146, status: 'aguardando_pagamento', courierId: null, history: [] });
    await put('orders', 'o2', { id: 'o2', buyerId: 'cli', storeId: 's1', subtotal: 139, total: 146, status: 'aguardando_motoboy', courierId: null, history: [] });
    await put('quotes', 'q1', { id: 'q1', mechanicId: 'mec', status: 'aberto', total: 600 });
    await put('config', 'partz', { FEE_OWN: 0.095 });
  });
});

const as = (uid, email) => (uid ? env.authenticatedContext(uid, email ? { email } : {}) : env.unauthenticatedContext()).firestore();
const d = (db, p) => doc(db, ...p.split('/'));

test('visitante vê lojas e produtos, mas não preço de mecânico, pessoas nem pedidos', async () => {
  const db = as(null);
  await assertSucceeds(getDoc(d(db, 'products/p1')));
  await assertSucceeds(getDoc(d(db, 'stores/s1')));
  await assertFails(getDoc(d(db, 'partnerPrices/p1')));
  await assertFails(getDoc(d(db, 'users/cli')));
  await assertFails(getDoc(d(db, 'orders/o1')));
});

test('preço de mecânico: cliente e mecânico não aprovado NÃO leem; mecânico aprovado lê; loja só o dela', async () => {
  await assertFails(getDoc(d(as('cli'), 'partnerPrices/p1')));
  await assertFails(getDocs(collection(as('cli'), 'partnerPrices')));
  await assertFails(getDoc(d(as('mec2'), 'partnerPrices/p1')));
  await assertSucceeds(getDocs(collection(as('mec'), 'partnerPrices')));
  await assertSucceeds(getDocs(query(collection(as('loj'), 'partnerPrices'), where('storeId', '==', 's1'))));
  await assertFails(getDoc(d(as('loj'), 'partnerPrices/p2')));
  await assertSucceeds(getDocs(collection(as('dono', OWNER), 'partnerPrices')));
});

test('dados pessoais: cada um vê só os seus; o dono vê todos', async () => {
  await assertSucceeds(getDoc(d(as('cli'), 'userPrivate/cli')));
  await assertFails(getDoc(d(as('loj'), 'userPrivate/cli')));
  await assertSucceeds(getDoc(d(as('dono', OWNER), 'userPrivate/cli')));
  await assertFails(getDoc(d(as('dono', '21959240452@outro.com'), 'userPrivate/cli')));
});

test('cadastro: cliente nasce liberado; mecânico não pode se aprovar; ninguém vira dono', async () => {
  await assertSucceeds(setDoc(d(as('novo'), 'users/novo'), { id: 'novo', role: 'cliente', name: 'Bia', approved: true }));
  await assertFails(setDoc(d(as('m3'), 'users/m3'), { id: 'm3', role: 'mecanico', name: 'X', approved: true }));
  await assertSucceeds(setDoc(d(as('m3'), 'users/m3'), { id: 'm3', role: 'mecanico', name: 'X', approved: false }));
  await assertFails(setDoc(d(as('x'), 'users/x'), { id: 'x', role: 'admin', name: 'X', approved: true }));
  await assertFails(setDoc(d(as('x'), 'users/outro'), { id: 'outro', role: 'cliente', name: 'X', approved: true }));
  await assertFails(updateDoc(d(as('mec2'), 'users/mec2'), { approved: true }));
  await assertSucceeds(updateDoc(d(as('mec2'), 'users/mec2'), { name: 'Juliano' }));
  await assertSucceeds(setDoc(d(as('dono', OWNER), 'users/dono'), { id: 'dono', role: 'admin', name: 'Dono', approved: true }));
});

test('lojista só se liga a uma loja que é dele', async () => {
  await assertFails(setDoc(d(as('golpe'), 'users/golpe'), { id: 'golpe', role: 'lojista', name: 'G', storeId: 's1', approved: false }));
  const db = as('l3');
  await assertSucceeds(setDoc(d(db, 'stores/s9'), { id: 's9', name: 'Nova', ownerUid: 'l3', approved: false, ratingCount: 0, sponsorUntil: 0 }));
  await assertSucceeds(setDoc(d(db, 'users/l3'), { id: 'l3', role: 'lojista', name: 'L', storeId: 's9', approved: false }));
  await assertFails(setDoc(d(as('l4'), 'stores/s10'), { id: 's10', name: 'X', ownerUid: 'l4', approved: true }));
});

test('loja mexe só nos produtos dela', async () => {
  await assertSucceeds(updateDoc(d(as('loj'), 'products/p1'), { priceCli: 129 }));
  await assertFails(updateDoc(d(as('loj2'), 'products/p1'), { priceCli: 1 }));
  await assertFails(setDoc(d(as('loj2'), 'products/p9'), { id: 'p9', storeId: 's1', name: 'X' }));
  await assertFails(updateDoc(d(as('loj2'), 'partnerPrices/p1'), { priceMec: 1 }));
  await assertFails(deleteDoc(d(as('cli'), 'products/p1')));
});

test('pedido: nasce esperando pagamento e só o servidor/dono marca como pago', async () => {
  const cli = as('cli');
  await assertFails(setDoc(d(cli, 'orders/o9'), { id: 'o9', buyerId: 'cli', storeId: 's1', status: 'novo' }));
  await assertFails(setDoc(d(cli, 'orders/o9'), { id: 'o9', buyerId: 'cli', storeId: 's1', status: 'aguardando_pagamento', paidAt: 1 }));
  await assertSucceeds(setDoc(d(cli, 'orders/o9'), { id: 'o9', buyerId: 'cli', storeId: 's1', status: 'aguardando_pagamento', courierId: null }));
  await assertFails(updateDoc(d(cli, 'orders/o1'), { status: 'novo' }));
  await assertFails(updateDoc(d(as('loj'), 'orders/o1'), { status: 'preparando' }));
  await assertSucceeds(updateDoc(d(cli, 'orders/o1'), { status: 'recusado', reason: 'cancelado_cliente' }));
  await assertSucceeds(updateDoc(d(as('dono', OWNER), 'orders/o2'), { status: 'preparando' }));
  await assertSucceeds(updateDoc(d(as('loj'), 'orders/o2'), { status: 'aguardando_motoboy' }));
  await assertFails(updateDoc(d(as('loj'), 'orders/o2'), { subtotal: 1 }));
  await assertFails(getDoc(d(as('loj2'), 'orders/o2')));
  await assertFails(getDoc(d(as('mec'), 'orders/o2')));
});

test('motoboy: vê entregas livres, pega uma, e outro motoboy não consegue tomar', async () => {
  await assertSucceeds(getDocs(query(collection(as('moto'), 'orders'), where('status', '==', 'aguardando_motoboy'))));
  await assertFails(getDocs(collection(as('moto'), 'orders')));
  await assertSucceeds(updateDoc(d(as('moto'), 'orders/o2'), { courierId: 'moto', status: 'motoboy_a_caminho' }));
  await assertFails(updateDoc(d(as('moto2'), 'orders/o2'), { courierId: 'moto2' }));
  await assertSucceeds(updateDoc(d(as('moto'), 'orders/o2'), { status: 'em_rota' }));
  await assertFails(updateDoc(d(as('moto'), 'orders/o2'), { deliveryFee: 99 }));
});

test('orçamento: quem tem o link abre; ninguém lista os dos outros nem marca como pago', async () => {
  await assertSucceeds(getDoc(d(as(null), 'quotes/q1')));
  await assertFails(getDocs(collection(as(null), 'quotes')));
  await assertSucceeds(getDocs(query(collection(as('mec'), 'quotes'), where('mechanicId', '==', 'mec'))));
  await assertFails(updateDoc(d(as('mec'), 'quotes/q1'), { status: 'pago' }));
  await assertSucceeds(updateDoc(d(as('mec'), 'quotes/q1'), { total: 650 }));
  await assertSucceeds(updateDoc(d(as('cli'), 'quotes/q1'), { viewedAt: 1 }));
});

test('loja: avaliação soma 1 nota; atraso não se apaga; loja não se aprova nem se patrocina', async () => {
  await assertSucceeds(updateDoc(d(as('cli'), 'stores/s1'), { ratingSum: 15, ratingCount: 3 }));
  await assertFails(updateDoc(d(as('cli'), 'stores/s1'), { ratingSum: 30, ratingCount: 4 }));
  await assertFails(updateDoc(d(as('loj'), 'stores/s1'), { turboLate: 0 }));
  await assertFails(updateDoc(d(as('loj'), 'stores/s1'), { sponsorUntil: 9e12 }));
  await assertFails(updateDoc(d(as('loj'), 'stores/s1'), { approved: false }));
  await assertSucceeds(updateDoc(d(as('loj'), 'stores/s1'), { name: 'Auto Peças Paulista', deliveryMode: 'propria' }));
  await assertSucceeds(updateDoc(d(as('moto'), 'stores/s1'), { turboLate: 2, lateLog: [1, 2] }));
});

test('configurações: só o dono muda taxas; catálogo de marcas qualquer pessoa com conta', async () => {
  await assertFails(setDoc(d(as('loj'), 'config/partz'), { FEE_OWN: 0 }));
  await assertSucceeds(setDoc(d(as('dono', OWNER), 'config/partz'), { FEE_OWN: 0.095, FEE_PARTZ: 0.135 }));
  await assertSucceeds(setDoc(d(as('cli'), 'config/catalog'), { vb: { Carro: ['Chery'] } }));
  await assertFails(setDoc(d(as(null), 'config/catalog'), { vb: {} }));
  await assertFails(getDoc(d(as('dono', OWNER), 'wallets/loj')));
});

test('vídeos: todo mundo assiste; só loja/oficina aprovada envia; cliente não envia', async () => {
  const chunk = { vid: 'v1', i: 0, n: 1, data: 'QUJD' };
  await assertSucceeds(setDoc(d(as('loj'), 'videoChunks/v1_0'), { ...chunk, owner: 'loj' }));
  await assertSucceeds(getDoc(d(as(null), 'videoChunks/v1_0')));
  await assertFails(setDoc(d(as('cli'), 'videoChunks/v2_0'), { ...chunk, vid: 'v2', owner: 'cli' }));
  await assertFails(setDoc(d(as('mec2'), 'videoChunks/v3_0'), { ...chunk, vid: 'v3', owner: 'mec2' }));
  await assertFails(setDoc(d(as('mec'), 'videoChunks/v4_0'), { ...chunk, vid: 'v4', owner: 'loj' }));
  await assertFails(deleteDoc(d(as('cli'), 'videoChunks/v1_0')));
  await assertSucceeds(deleteDoc(d(as('loj'), 'videoChunks/v1_0')));
});

test('pagamento direto: cliente avisa que pagou; a loja confirma; loja não confirma pedido que não é dela nem pedido do PIX automático', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    const fdb = ctx.firestore();
    await setDoc(doc(fdb, 'orders', 'od'), { id: 'od', buyerId: 'cli', storeId: 's1', subtotal: 50, total: 50, fee: 4.75, status: 'aguardando_pagamento', payDirect: true, courierId: null, history: [] });
    await setDoc(doc(fdb, 'orders', 'oa'), { id: 'oa', buyerId: 'cli', storeId: 's1', subtotal: 50, total: 50, status: 'aguardando_pagamento', courierId: null, history: [] });
  });
  await assertSucceeds(updateDoc(d(as('cli'), 'orders/od'), { buyerSaidPaid: 1 }));
  await assertFails(updateDoc(d(as('loj2'), 'orders/od'), { status: 'novo', paidAt: 1 }));
  await assertFails(updateDoc(d(as('loj'), 'orders/od'), { status: 'preparando', paidAt: 1, total: 1 }));
  await assertFails(updateDoc(d(as('loj'), 'orders/oa'), { status: 'preparando', paidAt: 1 }));
  await assertSucceeds(updateDoc(d(as('loj'), 'orders/od'), { status: 'preparando', paidAt: 2, createdAt: 2, orderedAt: 1, paidManual: true, history: [] }));
  await assertFails(updateDoc(d(as('loj'), 'orders/od'), { feeSettled: 3 }));
  await assertSucceeds(updateDoc(d(as('dono', OWNER), 'orders/od'), { feeSettled: 3 }));
  await assertSucceeds(updateDoc(d(as('loj'), 'stores/s1'), { pixKey: '11222333000181' }));
});

test('avisos: cada um guarda o endereço de aviso do próprio aparelho; ninguém lê pelo celular', async () => {
  await assertSucceeds(setDoc(d(as('loj'), 'pushTokens/abc'), { uid: 'loj', t: 1 }));
  await assertFails(setDoc(d(as('loj'), 'pushTokens/def'), { uid: 'cli', t: 1 }));
  await assertFails(getDoc(d(as('loj'), 'pushTokens/abc')));
  await assertFails(deleteDoc(d(as('cli'), 'pushTokens/abc')));
  await assertSucceeds(deleteDoc(d(as('loj'), 'pushTokens/abc')));
});

test('promoção: a loja não muda a própria data de aprovação (não estica os dias de taxa zero)', async () => {
  await assertFails(updateDoc(d(as('loj'), 'stores/s1'), { approvedAt: 9e12 }));
  await assertSucceeds(updateDoc(d(as('dono', OWNER), 'stores/s1'), { approvedAt: 1 }));
});

test('Patrocinado: todos leem; loja aprovada pede para a própria loja; só o dono coloca no ar', async () => {
  const ad = { id: 'a1', storeId: 's1', kind: 'loja', reach: 'bairro', days: 7, value: 25.2, status: 'pendente' };
  await assertSucceeds(setDoc(d(as('loj'), 'ads/a1'), ad));
  await assertFails(setDoc(d(as('loj'), 'ads/a2'), { ...ad, id: 'a2', status: 'ativo', startAt: 1 }));
  await assertFails(setDoc(d(as('loj2'), 'ads/a3'), { ...ad, id: 'a3' }));
  await assertSucceeds(getDoc(d(as(null), 'ads/a1')));
  await assertFails(updateDoc(d(as('loj'), 'ads/a1'), { status: 'ativo' }));
  await assertSucceeds(updateDoc(d(as('dono', OWNER), 'ads/a1'), { status: 'ativo', startAt: 1, endAt: 2 }));
  await assertFails(deleteDoc(d(as('loj'), 'ads/a1')));
});
