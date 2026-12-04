/* E2E do modo online: app (navegador) + Firebase emulado (Auth/Firestore com as regras reais)
 * + servidor de pagamentos real (render.js) com Asaas falsa. Nenhum dado sai da máquina.
 * Rodar: npm run test:online   (precisa de Java e do Playwright com Chromium) */
const path = require('path');
const http = require('http');
const SRV = path.join(__dirname, '..');
const WEB = path.join(SRV, '..');
const req = m => require(path.join(SRV, 'node_modules', m));
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
process.env.GCLOUD_PROJECT = 'demo-partz';
const admin = req('firebase-admin');
const { chromium } = require('playwright');
const fs = require('fs');
const { createServer } = require(path.join(SRV, 'render.js'));
const { makeRouter } = require(path.join(SRV, 'lib/router.js'));
const { makeHandlers } = require(path.join(SRV, 'lib/handlers.js'));
const { firestoreDb, makeAuthUser, loadCfg } = require(path.join(SRV, 'lib/firebase.js'));
const { seal } = require(path.join(SRV, 'lib/secret-box.js'));

const SECRET = 'segredo-de-teste-com-32-caracteres!!', WH = 'tok-wh';
const APP = 'http://localhost:8765/index.html', API = 'http://127.0.0.1:8790';
const errors = [];
const log = (...a) => console.log(...a);
const check = (cond, msg) => { log((cond ? 'ok   ' : 'FAIL ') + msg); if (!cond) errors.push(msg); };

admin.initializeApp({ projectId: 'demo-partz' });
const db = firestoreDb(admin);
const calls = [];
const fakeAsaas = {
  createCustomer: async b => { calls.push(['customer', b]); return { id: 'cus_1' }; },
  createPayment: async b => { calls.push(['payment', b]); return { id: 'pay_' + calls.length, status: 'PENDING', invoiceUrl: 'https://sandbox.asaas.com/i/x' }; },
  pixQrCode: async () => ({ payload: '00020126PIXTESTE', encodedImage: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', expirationDate: '2026-12-03' }),
  balance: async () => ({ balance: 120.5 }),
  transferToWallet: async b => { calls.push(['transfer', b]); return { id: 'tra_1', status: 'DONE' }; }
};

async function authUser(email, password) {
  const r = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
  return (await r.json()).localId;
}

(async () => {
  // ---------- dados iniciais (como se o dono já tivesse aprovado loja, mecânico e motoboy)
  const D = 'ipartz-b04f6.firebaseapp.com';
  const loj = await authUser(`11911110001@${D}`, 'loja123');
  const mec = await authUser(`11977772002@${D}`, 'mec123');
  await authUser(`21959240452@${D}`, 'dono123');
  const t = Date.now(), POS = { lat: -23.5629, lng: -46.6544 };
  await db.set('stores', 's1', { id: 's1', ownerUid: loj, hasWallet: true, name: 'Auto Peças Paulista', address: 'Rua Augusta, 1200', whatsapp: '11911110001', approved: true, deliveryMode: 'partz', ratingSum: 48, ratingCount: 10, sponsorUntil: 0, turboLate: 0, turboLost: false, lateLog: [], open: true, createdAt: t, ...POS });
  await db.set('users', loj, { id: loj, role: 'lojista', name: 'Marcos', storeId: 's1', approved: true, createdAt: t });
  await db.set('users', mec, { id: mec, role: 'mecanico', name: 'Carlos', workshop: 'Oficina do Carlão', address: 'Rua Frei Caneca, 900', approved: true, createdAt: t, ...POS });
  await db.set('products', 'p1', { id: 'p1', storeId: 's1', name: 'Pastilha de freio dianteira Cobreq', cat: 'Freios', icon: '🛞', hue: 8, compat: [], universal: true, priceCli: 139, inStock: true, tier: 'turbo', sponsored: false, photo: '', createdAt: t });
  await db.set('partnerPrices', 'p1', { priceMec: 98, storeId: 's1' });
  await db.set('wallets', loj, { walletId: 'wal_loja', apiKeySealed: seal('$key_loja', SECRET) });

  // ---------- site do app (arquivos da pasta partz/)
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
  const web = http.createServer((q, r) => {
    const f = path.join(WEB, decodeURIComponent(new URL(q.url, 'http://x').pathname));
    if (!f.startsWith(WEB) || f.includes('node_modules') || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
  });
  await new Promise(r => web.listen(8765, r));

  // ---------- servidor de pagamentos real, falando com o Firestore emulado
  const router = makeRouter({ deps: async () => ({ db, h: makeHandlers({ db, asaas: fakeAsaas, cfg: await loadCfg(db, WH), secret: SECRET }) }), authUser: makeAuthUser(admin), log: { error: (...a) => console.log('[api]', ...a) } });
  const srv = createServer({ router, allowedOrigins: ['http://localhost:8765'] });
  await new Promise(r => srv.listen(8790, r));

  // ---------- navegador
  const browser = await chromium.launch();
  const FB = path.join(SRV, 'node_modules', 'firebase');
  const ctx = async (api = API) => {
    const c = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
    await c.route('https://www.gstatic.com/firebasejs/10.14.1/*', r => { const f = path.join(FB, path.basename(new URL(r.request().url()).pathname)); r.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(f, 'utf8') }); });
    await c.addInitScript(({ api }) => {
      window.PARTZ_FIREBASE = { apiKey: 'demo-key', authDomain: 'ipartz-b04f6.firebaseapp.com', projectId: 'demo-partz', appId: 'demo' };
      window.PARTZ_API = api;
      window.PARTZ_EMULATOR = { auth: 'http://127.0.0.1:9099', host: '127.0.0.1', firestorePort: 8080 };
    }, { api });
    const p = await c.newPage();
    p.on('pageerror', e => errors.push('pageerror: ' + e.message));
    p.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) log('   [console]', m.text().slice(0, 200)); });
    return p;
  };
  const waitHash = (p, h) => p.waitForFunction(x => location.hash === x, h, { timeout: 15000 }).then(() => true, () => false);

  // 1. cliente se cadastra com senha
  const cli = await ctx();
  await cli.goto(APP + '#cadastro-cliente');
  await cli.waitForSelector('#f-name', { timeout: 20000 });
  check(await cli.locator('#f-senha').count() === 1, '1. cadastro online pede senha');
  await cli.fill('#f-name', 'Ana Souza'); await cli.fill('#f-cpf', '52998224725'); await cli.fill('#f-whatsapp', '11988881001');
  // veículo: escolhe "Moto"? usa o primeiro tipo e marca/modelo pelo combo
  await cli.evaluate(() => { ui.signupCars = [{ type: 'Carro', brand: 'Chevrolet', model: 'Onix', year: 2019 }]; });
  await cli.fill('#f-senha', 'ana123'); await cli.fill('#f-senha2', 'ana123');
  await cli.click('form[data-form=signup] button[type=submit]');
  check(await waitHash(cli, '#inicio'), '1. cadastro leva para o início');
  const cliUid = await cli.evaluate(() => meId);
  let pub = null, priv = null;
  for (let i = 0; i < 40 && !(pub && priv); i++) { pub = await db.get('users', cliUid); priv = await db.get('userPrivate', cliUid); if (!(pub && priv)) await new Promise(r => setTimeout(r, 150)); }
  check(pub && pub.role === 'cliente' && !pub.cpf && !pub.whatsapp, '1. cadastro público sem CPF/telefone');
  check(priv && priv.cpf === '529.982.247-25', '1. CPF guardado na parte privada');

  // 2. cliente vê preço de cliente e o banco não manda preço de mecânico
  await cli.goto(APP + '#produto-p1'); await cli.waitForTimeout(1500);
  const txt = await cli.locator('#app').innerText();
  check(/139,00/.test(txt) && !/98,00/.test(txt), '2. cliente vê R$ 139,00 e não vê R$ 98,00');
  check(await cli.evaluate(() => !JSON.stringify(DB).includes('priceMec')), '2. nenhum priceMec chegou ao celular do cliente');

  // 3. carrinho -> pagamento -> PIX do servidor
  await cli.evaluate(() => { ui.cart = [{ pid: 'p1', qty: 1 }]; saveCart(); ui.address = { label: 'Rua Augusta, 1300', lat: -23.5629, lng: -46.6544 }; });
  await cli.goto(APP + '#pagamento'); await cli.waitForSelector('[data-act=pay-online]');
  await cli.click('[data-act=pay-online]');
  await cli.waitForSelector('img.qr', { timeout: 15000 }).catch(() => {});
  check(await cli.locator('img.qr').count() === 1, '3. QR Code PIX apareceu');
  check(/00020126PIXTESTE/.test(await cli.locator('#app').innerText()), '3. PIX copia e cola apareceu');
  const oid = (await cli.evaluate(() => location.hash)).replace('#pedido-', '');
  const o = await db.get('orders', oid);
  check(o && o.status === 'aguardando_pagamento' && o.subtotal === 139 && o.total === 145.9, `3. pedido no banco aguardando pagamento, recalculado (${o && o.total})`);
  const pay = calls.find(c => c[0] === 'payment');
  check(pay && pay[1].value === 145.9 && pay[1].split[0].walletId === 'wal_loja', '3. cobrança na Asaas com divisão para a loja');

  // 4. cliente não consegue se marcar como pago pelo celular
  const forged = await cli.evaluate(async id => { const o = DB.orders.find(x => x.id === id); o.status = 'novo'; const r = await save(); return r.failed; }, oid);
  check(forged === 1, '4. marcar como pago pelo celular é recusado pelo banco');
  await cli.waitForTimeout(800);
  check(await cli.evaluate(id => DB.orders.find(x => x.id === id).status, oid) === 'aguardando_pagamento', '4. app voltou ao que está no banco');

  // 5. Asaas avisa que o PIX caiu -> pedido anda sozinho; loja recebe o alarme
  const loja = await ctx();
  await loja.goto(APP + '#entrar'); await loja.waitForSelector('#f-senha', { timeout: 20000 });
  await loja.fill('#f-phone', '(11) 91111-0001'); await loja.fill('#f-senha', 'loja123'); await loja.click('form[data-form=login-pw] button[type=submit]');
  check(await waitHash(loja, '#loja'), '5. lojista entra com WhatsApp + senha');
  check(await loja.locator('#alarm').count() === 0, '5. pedido não pago não toca alarme');
  const wh = await fetch(API + '/asaas/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'asaas-access-token': WH }, body: JSON.stringify({ id: 'evt_1', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_x', externalReference: oid, billingType: 'PIX', status: 'RECEIVED' } }) });
  check(wh.status === 200, '5. webhook aceito');
  await loja.waitForSelector('#alarm', { timeout: 15000 }).catch(() => {});
  check(await loja.locator('#alarm').count() === 1, '5. loja recebeu o alarme PEDIDO NOVO');
  await cli.waitForFunction(() => /Pedido novo|Loja|confirma/.test(document.querySelector('#app').innerText) && !document.querySelector('img.qr'), null, { timeout: 15000 }).catch(() => {});
  check(await cli.locator('img.qr').count() === 0, '5. tela do cliente saiu do PIX sozinha');
  await loja.click('#alarm [data-act=order-accept]');
  await loja.waitForTimeout(1200);
  check((await db.get('orders', oid)).status === 'preparando', '5. loja aceitou e o banco gravou');

  // 6. mecânico aprovado vê o preço parceiro
  const m = await ctx();
  await m.goto(APP + '#entrar'); await m.waitForSelector('#f-senha', { timeout: 20000 });
  await m.fill('#f-phone', '(11) 97777-2002'); await m.fill('#f-senha', 'errada'); await m.click('form[data-form=login-pw] button[type=submit]');
  await m.waitForTimeout(1200);
  check(/senha errados/.test(await m.locator('#form-err').innerText()), '6. senha errada avisa');
  await m.fill('#f-senha', 'mec123'); await m.click('form[data-form=login-pw] button[type=submit]');
  check(await waitHash(m, '#inicio'), '6. mecânico entra');
  await m.goto(APP + '#produto-p1'); await m.waitForTimeout(1500);
  check(/98,00/.test(await m.locator('#app').innerText()), '6. mecânico vê o preço parceiro R$ 98,00');

  // 7. dono entra pelo número dele e cai no painel
  const d = await ctx();
  await d.goto(APP + '#entrar'); await d.waitForSelector('#f-senha', { timeout: 20000 });
  await d.fill('#f-phone', '(21) 95924-0452'); await d.fill('#f-senha', 'dono123'); await d.click('form[data-form=login-pw] button[type=submit]');
  check(await waitHash(d, '#admin'), '7. dono entra e cai no painel');
  check(/Painel|dono/i.test(await d.locator('#app').innerText()), '7. painel do dono aberto');

  // 8. sair
  await cli.goto(APP + '#conta'); await cli.waitForTimeout(500);
  await cli.click('[data-act=logout]');
  check(await waitHash(cli, '#boas-vindas'), '8. sair volta para a tela inicial');
  await cli.reload(); await cli.waitForTimeout(2500);
  check(await cli.evaluate(() => meId) === null, '8. depois de sair, recarregar não entra de novo');

  // 9. loja nova se cadastra (loja + perfil, ligados pelo dono da conta)
  const nl = await ctx();
  await nl.route('https://nominatim.openstreetmap.org/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ display_name: 'Rua Teste, 10, Centro, Rio de Janeiro', lat: '-22.9068', lon: '-43.1729' }]) }));
  await nl.goto(APP + '#cadastro-lojista'); await nl.waitForSelector('#f-store', { timeout: 20000 });
  await nl.fill('#f-store', 'Freios Já'); await nl.fill('#f-cnpj', '11222333000181'); await nl.fill('#f-address', 'Rua Teste, 10');
  await nl.fill('#f-whatsapp', '11955550000'); await nl.fill('#f-owner', 'Rita'); await nl.fill('#f-senha', 'rita123'); await nl.fill('#f-senha2', 'rita123');
  await nl.click('form[data-form=signup] button[type=submit]');
  check(await waitHash(nl, '#aguardando'), '9. loja nova vai para "aguardando aprovação"');
  const nlUid = await nl.evaluate(() => meId);
  let nu = null; for (let i = 0; i < 40 && !nu; i++) { nu = await db.get('users', nlUid); if (!nu) await new Promise(r => setTimeout(r, 150)); }
  const ns = nu && await db.get('stores', nu.storeId);
  check(nu && nu.role === 'lojista' && nu.approved === false && ns && ns.ownerUid === nlUid && ns.approved === false, '9. loja e perfil gravados, sem aprovação');

  // 10. dono aprova a loja nova pelo painel
  await d.evaluate(id => ACTIONS.approve({ dataset: { id } }), nlUid); await d.waitForTimeout(1500);
  check((await db.get('users', nlUid)).approved === true && (await db.get('stores', ns.id)).approved === true, '10. dono aprovou e o banco gravou');

  // 11. motoboy pega a entrega e confirma: o servidor paga a corrida
  const motoUid = await authUser(`11966664004@${D}`, 'moto123');
  await db.set('users', motoUid, { id: motoUid, role: 'motoboy', name: 'Rafa', bikePlate: 'MTB4E12', approved: true, online: true, createdAt: t, ...POS });
  await db.set('wallets', motoUid, { walletId: 'wal_moto', apiKeySealed: seal('$key_moto', SECRET) });
  await admin.firestore().collection('orders').doc(oid).update({ status: 'aguardando_motoboy' });
  const mb = await ctx();
  await mb.goto(APP + '#entrar'); await mb.waitForSelector('#f-senha', { timeout: 20000 });
  await mb.fill('#f-phone', '(11) 96666-4004'); await mb.fill('#f-senha', 'moto123'); await mb.click('form[data-form=login-pw] button[type=submit]');
  check(await waitHash(mb, '#motoboy'), '11. motoboy entra');
  await mb.waitForSelector('[data-act=run-accept]', { timeout: 15000 }).catch(() => {});
  check(await mb.locator('[data-act=run-accept]').count() >= 1, '11. motoboy vê a entrega livre');
  await mb.click('[data-act=run-accept]'); await mb.waitForTimeout(1200);
  check((await db.get('orders', oid)).courierId === motoUid, '11. aceite gravado no banco');
  await mb.evaluate(id => { ACTIONS['run-pickup']({ dataset: { id } }); }, oid); await mb.waitForTimeout(800);
  await mb.evaluate(id => finishDelivery(id), oid); await mb.waitForTimeout(4000);
  const od = await db.get('orders', oid);
  check(od.status === 'entregue', '11. entrega registrada');
  check(calls.some(c => c[0] === 'transfer' && c[1].walletId === 'wal_moto' && c[1].value === 6.9) && od.courierTransferId, '11. servidor pagou R$ 6,90 ao motoboy');

  // 12. carteira da loja mostra o saldo da conta de recebimento
  await loja.goto(APP + '#carteira'); await loja.waitForTimeout(2500);
  check(/120,50/.test(await loja.locator('#app').innerText()), '12. carteira mostra o saldo da Asaas (R$ 120,50)');

  // 13. link de orçamento abre sem login
  await db.set('quotes', 'q1', { id: 'q1', mechanicId: mec, workshop: 'Oficina do Carlão', status: 'aberto', clientName: 'Roberto', items: [{ pid: 'p1', qty: 1 }], own: [], labor: 100, delivery: [{ storeId: 's1', fee: 6.9 }], partsCost: 98, total: 204.9, createdAt: t });
  const anon = await ctx();
  await anon.goto(APP + '#pagar-q1'); await anon.waitForTimeout(4000);
  const qt = await anon.locator('#app').innerText();
  check(/Oficina do Carlão/.test(qt) && /204,90/.test(qt), '13. orçamento abre sem conta, com o total');
  check(!/(^|[^0-9])98,00/.test(qt) && /198,00/.test(qt), '13. quem paga não vê o preço parceiro da peça');

  // 14. vídeo do Descobrir: oficina aprovada envia (em pedaços) e o cliente assiste
  const sent = await m.evaluate(async () => {
    const bytes = new Uint8Array(1800000); for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31) % 251;
    const n = await cloud.uploadVideo('vtest', new Blob([bytes], { type: 'video/mp4' }));
    DB.videos.push({ id: 'vtest', authorId: me().id, mechanicId: me().id, authorName: 'Oficina do Carlão', productId: 'p1', hook: 'Teste', caption: '', likes: 0, hue: 40, icon: '🎬', hasFile: true, createdAt: Date.now(), mime: 'video/mp4', chunks: n, size: bytes.length });
    const r = await save(); return { n, failed: r.failed };
  });
  check(sent.n === 3 && sent.failed === 0, `14. vídeo de 1,8 MB enviado em ${sent.n} pedaços`);
  const viewer = await ctx();
  await viewer.goto(APP + '#inicio'); await viewer.waitForTimeout(3000);
  const back = await viewer.evaluate(async () => { const b = await cloud.loadVideo('vtest', 'video/mp4'); const a = new Uint8Array(await b.arrayBuffer()); let ok = a.length === 1800000; for (let i = 0; ok && i < a.length; i += 9973) ok = a[i] === (i * 31) % 251; return { size: a.length, ok, listed: DB.videos.some(v => v.id === 'vtest') }; });
  check(back.ok && back.listed, `14. visitante sem conta vê o vídeo no feed e baixa igualzinho (${back.size} bytes)`);
  const cliUp = await viewer.evaluate(async () => { try { await cloud.uploadVideo('vx', new Blob([new Uint8Array(10)])); return 'enviou'; } catch (e) { return e.code; } });
  check(cliUp !== 'enviou', '14. quem não é loja/oficina aprovada não consegue enviar vídeo');

  // 15. sem servidor de pagamento: cliente paga direto para a loja, a loja confirma, o dono vê a taxa a receber
  const lj = await ctx(''), cl = await ctx('');
  const loginAs = async (pg, phone, pw, hash) => { await pg.goto(APP + '#entrar'); await pg.waitForSelector('#f-senha', { timeout: 20000 }); await pg.fill('#f-phone', phone); await pg.fill('#f-senha', pw); await pg.click('form[data-form=login-pw] button[type=submit]'); return waitHash(pg, hash); };
  check(await loginAs(lj, '(11) 91111-0001', 'loja123', '#loja'), '15. loja entra (sem servidor de pagamento)');
  await lj.evaluate(() => { ui.lojaTab = 'loja'; render(); }); await lj.waitForSelector('#store-pix');
  await lj.fill('#store-pix', '11.222.333/0001-81'); await lj.click('[data-act=store-pix-save]'); await lj.waitForTimeout(1200);
  check((await db.get('stores', 's1')).pixKey === '11.222.333/0001-81', '15. loja salvou a chave PIX');
  check(await loginAs(cl, '(11) 98888-1001', 'ana123', '#inicio'), '15. cliente entra');
  await cl.evaluate(() => { ui.cart = [{ pid: 'p1', qty: 1 }]; saveCart(); ui.address = { label: 'Rua Augusta, 1300', lat: -23.5629, lng: -46.6544 }; });
  await cl.goto(APP + '#pagamento'); await cl.waitForSelector('[data-act=pay-online]'); await cl.click('[data-act=pay-online]');
  await cl.waitForSelector('[data-act=buyer-paid]', { timeout: 15000 }).catch(() => {});
  const ct = await cl.locator('#app').innerText();
  check(/11\.222\.333\/0001-81/.test(ct) && /Pague direto para a loja/i.test(ct), '15. cliente vê a chave PIX da loja');
  const did = (await cl.evaluate(() => location.hash)).replace('#pedido-', '');
  check((await db.get('orders', did)).payDirect === true, '15. pedido marcado como pagamento direto');
  await cl.click('[data-act=buyer-paid]'); await cl.waitForTimeout(1500);
  check(!!(await db.get('orders', did)).buyerSaidPaid, '15. cliente avisou que pagou');
  await lj.evaluate(() => { ui.lojaTab = 'pedidos'; render(); });
  await lj.waitForSelector(`[data-act=store-paid][data-id="${did}"]`, { timeout: 15000 }).catch(() => {});
  check(await lj.locator(`[data-act=store-paid][data-id="${did}"]`).count() === 1, '15. loja vê "Recebi o PIX"');
  await lj.click(`[data-act=store-paid][data-id="${did}"]`); await lj.waitForTimeout(1500);
  const od2 = await db.get('orders', did);
  check(od2.status === 'preparando' && od2.paidManual === true, '15. loja confirmou e o pedido andou');
  await d.goto(APP + '#admin'); await d.waitForTimeout(2500);
  check(/Taxas a receber das lojas/i.test(await d.locator('#app').innerText()), '15. dono vê a taxa a receber da loja');

  // 16. endereço de entrega achado no mapa (OpenStreetMap simulado aqui)
  await cl.route('https://nominatim.openstreetmap.org/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ display_name: 'Rua Conde de Bonfim, 500, Tijuca, Rio de Janeiro, RJ, Brasil', lat: '-22.9235', lon: '-43.2321' }]) }));
  await cl.goto(APP + '#inicio'); await cl.waitForTimeout(800);
  await cl.evaluate(() => addrModal());
  await cl.fill('#addr-input', 'Conde de Bonfim 500');
  await cl.waitForSelector('[data-act=addr-pick]', { timeout: 6000 }).catch(() => {});
  check(await cl.locator('[data-act=addr-pick]').count() === 1, '16. busca mostra o endereço achado');
  await cl.click('[data-act=addr-pick]'); await cl.click('[data-act=addr-save]'); await cl.waitForTimeout(600);
  const ad = await cl.evaluate(() => ui.address);
  check(Math.abs(ad.lat + 22.9235) < 1e-6 && Math.abs(ad.lng + 43.2321) < 1e-6 && /Conde de Bonfim/.test(ad.label), '16. endereço salvo com a localização certa');
  await cl.evaluate(() => addrModal());
  await cl.fill('#addr-input', 'Rua Conde de Bonfim, 500'); await cl.click('[data-act=addr-save]'); await cl.waitForTimeout(1500);
  check(Math.abs((await cl.evaluate(() => ui.address)).lat + 22.9235) < 1e-6, '16. sem escolher na lista, acha sozinho ao salvar');

  await browser.close(); srv.close(); web.close();
  console.log(errors.length ? 'ERRORS: ' + JSON.stringify(errors, null, 1) : 'ERRORS: none');
  process.exit(errors.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
