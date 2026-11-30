// Testa a lógica da busca do "Meu parceiro vet" extraída do gatecao.html.
// Uso: node tools/test_vet_busca.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../gatecao.html', import.meta.url), 'utf8');
const m = html.match(/\/\* === BUSCA PARCEIRO VET \(início\) === \*\/([\s\S]*?)\/\* === BUSCA PARCEIRO VET \(fim\) === \*\//);
assert.ok(m, 'bloco da busca não encontrado no gatecao.html');
const normTxt = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
const vetUid = p => p.uid;
const vetDisplay = p => p.name ? 'Dr(a). ' + p.name : (p.clinica || 'Veterinário parceiro');
const api = new Function('normTxt', 'vetUid', 'vetDisplay', m[1] + '; return { vetSearch, vsIs24h };')(normTxt, vetUid, vetDisplay);

const vets = [
  { uid: 'A', clinica: 'Hospital Vet Barra', bairro: 'Barra da Tijuca', cidade: 'Rio de Janeiro', atende: 'Aberto 24 horas', especialidade: 'Clínica geral' },
  { uid: 'B', name: 'Ana Souza', clinica: '', especialidade: 'Dermatologia', bairro: 'Tijuca', cidade: 'Rio de Janeiro', atende: 'Seg a Sex 8h-18h' },
  { uid: 'C', clinica: 'Clínica Pet Amigo', bairro: 'Copacabana', cidade: 'Rio de Janeiro', atende: 'Seg a Sáb', h24: true },
];
const posts = [
  { id: 'p1', vetUid: 'B', text: 'Coceira e queda de pelo: quando é alergia e como tratar', ts: 2 },
  { id: 'p2', vetUid: 'A', text: 'Vacinação de filhotes: veja o calendário completo', ts: 1 },
];
const S = q => api.vetSearch(q, vets, posts);
const ids = a => a.map(x => x.uid || x.id).sort().join(',');
let n = 0; const t = (name, fn) => { try { fn(); n++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '-', e.message); process.exitCode = 1; } };

t('24h pelo texto ou pela marcação', () => { assert.equal(api.vsIs24h(vets[0]), true); assert.equal(api.vsIs24h(vets[1]), false); assert.equal(api.vsIs24h(vets[2]), true); });
t('bairro', () => { const r = S('hospital veterinário na Tijuca'); assert.equal(ids(r.vets), 'A,B'); assert.equal(r.question, false); assert.equal(r.ai, false); });
t('24 horas', () => { const r = S('hospital veterinário 24 horas'); assert.equal(r.wants24, true); assert.equal(ids(r.vets), 'A,C'); assert.equal(r.ai, false); });
t('24h em bairro', () => { const r = S('vet 24h copacabana'); assert.equal(ids(r.vets), 'C'); });
t('nome da clínica', () => { const r = S('pet amigo'); assert.equal(r.vets[0].uid, 'C'); assert.equal(r.ai, false); });
t('especialidade', () => { const r = S('dermatologia'); assert.equal(r.vets[0].uid, 'B'); });
t('dúvida com publicação: mostra a publicação, sem IA', () => { const r = S('meu cachorro está com coceira, como resolver?'); assert.equal(r.question, true); assert.equal(ids(r.posts), 'p1'); assert.equal(r.ai, false); });
t('dúvida sem publicação: liga a IA', () => { const r = S('minha gata está vomitando o que faço'); assert.equal(r.question, true); assert.equal(r.posts.length, 0); assert.equal(r.ai, true); assert.equal(r.vets.length, 0); });
t('dúvida urgente: IA e parceiros 24h', () => { const r = S('meu cachorro comeu chocolate'); assert.equal(r.urgent, true); assert.equal(r.ai, true); assert.equal(ids(r.urgentVets), 'A,C'); });
t('busca por lugar não liga a IA', () => { const r = S('clínica em Copacabana'); assert.equal(ids(r.vets), 'C'); assert.equal(r.ai, false); });
t('assunto de publicação', () => { const r = S('vacinação filhote'); assert.equal(ids(r.posts), 'p2'); assert.equal(r.ai, false); });
t('nada encontrado e não é dúvida: sem IA automática', () => { const r = S('xyzabc'); assert.equal(r.vets.length + r.posts.length, 0); assert.equal(r.ai, false); });
t('busca vazia', () => { const r = S('   '); assert.equal(r.empty, true); });
console.log(process.exitCode ? 'falhou' : `todos ok (${n})`);
