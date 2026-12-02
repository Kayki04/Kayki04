'use strict';
/* Servidor de pagamentos do Partz rodando no Render (ou em qualquer lugar com Node).
 * Variáveis de ambiente (no painel do Render, em Environment):
 *   ASAAS_API_KEY            chave da Asaas (do ambiente de TESTE enquanto ASAAS_ENV=sandbox)
 *   ASAAS_ENV                sandbox (padrão) | production
 *   ASAAS_WEBHOOK_TOKEN      senha que a Asaas manda em cada aviso (o Render gera sozinho)
 *   PARTZ_SECRET_KEY         chave que tranca as chaves das carteiras (o Render gera sozinho)
 *   FIREBASE_SERVICE_ACCOUNT conteúdo do arquivo JSON da conta de serviço do Firebase
 *   ALLOWED_ORIGINS          endereços do site que podem chamar o servidor, separados por vírgula
 * Rotas: GET /health · /api/... (ver lib/router.js) · POST /asaas/webhook */
const http = require('node:http');
const { makeRouter } = require('./lib/router');

const MAX_BODY = 100 * 1024;

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > MAX_BODY) { reject(Object.assign(new Error('Pedido grande demais.'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(Object.assign(new Error('JSON inválido.'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function createServer({ router, allowedOrigins = [], info = {} }) {
  const allow = new Set(allowedOrigins.map(s => s.trim().replace(/\/$/, '')).filter(Boolean));
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const origin = req.headers.origin;
    const send = (status, body) => {
      const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
      if (origin && allow.has(origin)) Object.assign(headers, { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Max-Age': '600' });
      res.writeHead(status, headers);
      res.end(status === 204 ? undefined : JSON.stringify(body));
    };
    try {
      if (req.method === 'OPTIONS') return send(origin && allow.has(origin) ? 204 : 403, {});
      if (url.pathname === '/health' || url.pathname === '/') return send(200, { ok: true, servico: 'partz', ...info });
      if (url.pathname === '/asaas/webhook') {
        const body = req.method === 'POST' ? await readJson(req) : {};
        const out = await router.webhook({ method: req.method, headers: req.headers, body });
        return send(out.status, out.body);
      }
      if (url.pathname.startsWith('/api/')) {
        const body = req.method === 'POST' ? await readJson(req) : {};
        const out = await router.api({ method: req.method, path: url.pathname, headers: req.headers, body, query: Object.fromEntries(url.searchParams) });
        return send(out.status, out.body);
      }
      send(404, { error: 'Rota não encontrada.' });
    } catch (e) {
      send(e.status && e.status < 500 ? e.status : 500, { error: e.status && e.status < 500 ? e.message : 'erro' });
    }
  });
}

function fromEnv(env = process.env) {
  const missing = ['ASAAS_API_KEY', 'ASAAS_WEBHOOK_TOKEN', 'PARTZ_SECRET_KEY', 'FIREBASE_SERVICE_ACCOUNT'].filter(k => !env[k]);
  if (missing.length) throw new Error('Faltam variáveis no Render: ' + missing.join(', '));
  const asaasEnv = env.ASAAS_ENV === 'production' ? 'production' : 'sandbox';

  const admin = require('firebase-admin');
  const { asaasClient } = require('./lib/asaas');
  const { makeHandlers } = require('./lib/handlers');
  const { firestoreDb, makeAuthUser, loadCfg } = require('./lib/firebase');
  let sa;
  try { sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT); } catch { throw new Error('FIREBASE_SERVICE_ACCOUNT precisa ser o conteúdo do arquivo JSON inteiro.'); }
  admin.initializeApp({ credential: admin.credential.cert(sa) });
  const db = firestoreDb(admin);
  const asaas = asaasClient({ apiKey: env.ASAAS_API_KEY, env: asaasEnv, userAgent: 'Partz/1.0 (marketplace de autopecas)' });
  const deps = async () => ({ db, h: makeHandlers({ db, asaas, cfg: await loadCfg(db, env.ASAAS_WEBHOOK_TOKEN), secret: env.PARTZ_SECRET_KEY }) });
  return {
    router: makeRouter({ deps, authUser: makeAuthUser(admin) }),
    allowedOrigins: String(env.ALLOWED_ORIGINS || '').split(','),
    info: { asaas: asaasEnv, firebase: sa.project_id }
  };
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 10000;
  createServer(fromEnv()).listen(port, () => console.log(`Partz no ar na porta ${port}`));
}

module.exports = { createServer, fromEnv };
