'use strict';
/* Rotas do servidor, independentes de onde ele roda (Render, Firebase Functions ou testes).
 * makeRouter({ deps, authUser, log })
 *   deps(): Promise<{ db, h }>   h = makeHandlers(...)
 *   authUser(authorizationHeader, db): Promise<user>   (verifica o login do Firebase)
 * router.api({ method, path, headers, body, query }) -> { status, body }
 * router.webhook({ method, headers, body })         -> { status, body } */
const { HttpError } = require('./handlers');

const ROUTES = {
  'POST /carteira': ['createWallet', true],
  'POST /carteira/pix': ['setPix', true],
  'GET /carteira/saldo': ['balance', true],
  'POST /carteira/saque': ['withdraw', true],
  'POST /pedidos/cobranca': ['createOrderCharge', true],
  'POST /orcamentos/cobranca': ['createQuoteCharge', false],
  'POST /pedidos/entregue': ['orderDelivered', true],
  'POST /estorno': ['refund', true],
  'POST /patrocinio/cobranca': ['createAdCharge', true],
  'POST /mp/conectar': ['mpConnectUrl', true]
};

function makeRouter({ deps, authUser, log = console }) {
  async function api({ method, path, headers = {}, body, query }) {
    const p = String(path || '/').replace(/^\/api/, '').replace(/\/$/, '') || '/';
    const route = ROUTES[`${method} ${p}`];
    if (!route) return { status: 404, body: { error: 'Rota não encontrada.' } };
    if (route[1] && !/^Bearer .+/.test(String(headers.authorization || ''))) return { status: 401, body: { error: 'Entre na sua conta para continuar.' } };
    try {
      const { db, h } = await deps();
      const user = route[1] ? await authUser(headers.authorization, db) : null;
      return { status: 200, body: await h[route[0]](user, method === 'GET' ? (query || {}) : (body || {})) };
    } catch (e) {
      const known = e instanceof HttpError;
      const status = known ? e.status : (e.status >= 400 && e.status < 500 ? e.status : 500);
      if (status >= 500) log.error('[api]', p, e.message, e.data || '');
      // detail: motivo técnico curto (sem segredos) para descobrir o que travou
      return { status, body: { error: known || status < 500 ? e.message : 'Não deu certo agora. Tente de novo em instantes.', ...(status >= 500 && !known ? { detail: String(e.message || e).slice(0, 300) } : {}) } };
    }
  }

  async function webhook({ method, headers = {}, body }) {
    if (method !== 'POST') return { status: 405, body: { error: 'Use POST.' } };
    try {
      const { h } = await deps();
      return { status: 200, body: await h.webhook(headers, body || {}) };
    } catch (e) {
      if (e.status === 401) return { status: 401, body: { error: e.message } };
      log.error('[webhook]', e.message);
      return { status: 500, body: { error: 'erro' } }; // a Asaas tenta de novo
    }
  }

  return { api, webhook };
}

module.exports = { makeRouter, ROUTES };
