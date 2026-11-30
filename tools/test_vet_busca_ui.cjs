// Testa a busca do "Meu parceiro vet" no navegador, com um banco falso em memória.
// Uso: node tools/test_vet_busca_ui.cjs
const { chromium } = require('playwright');
const path = require('path');
const assert = require('assert/strict');

const STUB = () => {
  const data = {
    vets: {
      A: { clinica: 'Hospital Vet Barra', bairro: 'Barra da Tijuca', cidade: 'Rio de Janeiro', uf: 'RJ', atende: 'Aberto 24 horas', whats: '21999990000', active: true, ts: 3 },
      B: { name: 'Ana Souza', especialidade: 'Dermatologia', bairro: 'Tijuca', cidade: 'Rio de Janeiro', atende: 'Seg a Sex 8h-18h', active: true, ts: 2 },
      C: { clinica: 'Clínica Pet Amigo', bairro: 'Copacabana', cidade: 'Rio de Janeiro', atende: 'Seg a Sáb', h24: true, active: true, ts: 1 },
    },
    vetposts: {
      p1: { vetUid: 'B', text: 'Coceira e queda de pelo: quando é alergia e como tratar', ts: 2 },
      p2: { vetUid: 'A', text: 'Vacinação de filhotes: veja o calendário completo', ts: 1 },
    },
  };
  const snap = (col) => ({ docs: Object.entries(data[col] || {}).map(([id, v]) => ({ id, data: () => v })) });
  const docSnap = { exists: false, data: () => ({}) };
  const q = (col) => ({ onSnapshot: (ok) => { setTimeout(() => ok(snap(col)), 0); return () => {}; }, where: () => q('__none') });
  const db = { collection: q, doc: () => ({ onSnapshot: (ok) => { setTimeout(() => ok(docSnap), 0); return () => {}; }, set: async () => {}, get: async () => docSnap }) };
  window.__iaCalls = [];
  const sample = async (input, opts) => {
    window.__iaCalls.push(input);
    const txt = '**Vômito em gatos** pode ter várias causas.\n- Ofereça água aos poucos\n- Se repetir, procure o veterinário';
    opts && opts.onText && opts.onText({ text: txt.slice(0, 20) });
    await new Promise(r => setTimeout(r, 200));
    return { text: txt, truncated: false };
  };
  window.claude = { use: async (n) => n === 'db' ? db : n === 'sample' ? sample : n === 'user' ? { id: async () => 'u1', canEdit: async () => false } : null };
};

(async () => {
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const p = await b.newPage({ viewport: { width: 400, height: 860 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(STUB);
  await p.goto('file://' + path.resolve(__dirname, '../gatecao.html') + '#vetdir');
  await p.waitForSelector('#vetQ');
  let n = 0; const t = async (name, fn) => { try { await fn(); n++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '-', e.message.split('\n')[0]); process.exitCode = 1; } };
  const busca = async (txt) => { await p.fill('#vetQ', txt); await p.waitForTimeout(150); };

  await t('24 horas mostra só os 24h', async () => {
    await busca('hospital veterinário 24 horas');
    assert.equal(await p.locator('.vscard').count(), 2);
    assert.ok((await p.innerText('#view')).includes('Atendimento 24 horas'));
    assert.equal(await p.locator('#vsAi').count(), 0);
  });
  await t('bairro', async () => {
    await busca('clínica em Copacabana');
    assert.equal(await p.locator('.vscard').count(), 1);
    assert.ok((await p.locator('.vscard').innerText()).includes('Pet Amigo'));
  });
  await t('dúvida com publicação mostra a publicação e não chama a IA', async () => {
    await busca('meu cachorro está com coceira');
    await p.waitForTimeout(1600);
    assert.ok((await p.innerText('#view')).includes('Coceira e queda de pelo'));
    assert.equal(await p.locator('#vsAi').count(), 0);
    assert.equal((await p.evaluate(() => window.__iaCalls.length)), 0);
  });
  await t('dúvida sem publicação chama a IA sozinha', async () => {
    await busca('minha gata está vomitando o que faço');
    assert.equal(await p.locator('#vsAi').count(), 1);
    await p.waitForFunction(() => document.querySelector('#vsAiTxt') && document.querySelector('#vsAiTxt').innerText.includes('procure o veterinário'), null, { timeout: 4000 });
    assert.equal((await p.evaluate(() => window.__iaCalls.length)), 1);
    assert.ok((await p.evaluate(() => window.__iaCalls[0])).includes('Dúvida do tutor: minha gata está vomitando'));
    assert.equal(await p.locator('#vsAiTxt li').count(), 2);
  });
  await t('mesma dúvida não pergunta de novo', async () => {
    await busca('xx'); await busca('minha gata está vomitando o que faço'); await p.waitForTimeout(1600);
    assert.equal((await p.evaluate(() => window.__iaCalls.length)), 1);
    assert.ok((await p.innerText('#vsAiTxt')).includes('procure o veterinário'));
  });
  await t('urgente mostra aviso e parceiros 24h', async () => {
    await busca('meu cachorro comeu chocolate');
    assert.ok((await p.innerText('#view')).includes('Isso pode ser urgente'));
    assert.equal(await p.locator('.vscard').count(), 2);
  });
  await t('nada encontrado oferece a IA', async () => {
    await busca('xyzabc');
    assert.ok((await p.innerText('#view')).includes('Nada encontrado'));
    assert.equal(await p.getByRole('button', { name: 'Perguntar para a IA' }).count(), 1);
  });
  await t('sem erros na página', async () => { assert.deepEqual(errs, []); });
  await p.fill('#vetQ', 'hospital veterinário 24 horas'); await p.waitForTimeout(200);
  await p.screenshot({ path: process.env.SHOT1 || '/dev/null' });
  await p.fill('#vetQ', 'minha gata está vomitando o que faço'); await p.waitForTimeout(400);
  await p.screenshot({ path: process.env.SHOT2 || '/dev/null' });
  await b.close();
  console.log(process.exitCode ? 'falhou' : `todos ok (${n})`);
})();
