'use strict';
/* Versão Firebase Functions do servidor (precisa do plano Blaze).
 * Enquanto o Blaze não estiver ativo, use render.js no Render — as rotas e regras são as mesmas.
 * Segredos: ASAAS_API_KEY, ASAAS_WEBHOOK_TOKEN, PARTZ_SECRET_KEY · Parâmetro: ASAAS_ENV (padrão sandbox) */
const { onRequest } = require('firebase-functions/v2/https');
const { defineSecret, defineString } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const admin = require('firebase-admin');
const { asaasClient } = require('./lib/asaas');
const { makeHandlers } = require('./lib/handlers');
const { makeRouter } = require('./lib/router');
const { firestoreDb, makeAuthUser, loadCfg } = require('./lib/firebase');

admin.initializeApp();
const ASAAS_API_KEY = defineSecret('ASAAS_API_KEY');
const ASAAS_WEBHOOK_TOKEN = defineSecret('ASAAS_WEBHOOK_TOKEN');
const PARTZ_SECRET_KEY = defineSecret('PARTZ_SECRET_KEY');
const ASAAS_ENV = defineString('ASAAS_ENV', { default: 'sandbox' });
const opts = { region: 'southamerica-east1', secrets: [ASAAS_API_KEY, ASAAS_WEBHOOK_TOKEN, PARTZ_SECRET_KEY] };

const router = makeRouter({
  log: { error: (...a) => logger.error(...a) },
  authUser: makeAuthUser(admin),
  async deps() {
    const db = firestoreDb(admin);
    const asaas = asaasClient({ apiKey: ASAAS_API_KEY.value(), env: ASAAS_ENV.value() === 'production' ? 'production' : 'sandbox', userAgent: 'Partz/1.0 (marketplace de autopecas)' });
    return { db, h: makeHandlers({ db, asaas, cfg: await loadCfg(db, ASAAS_WEBHOOK_TOKEN.value()), secret: PARTZ_SECRET_KEY.value() }) };
  }
});

exports.api = onRequest(opts, async (req, res) => {
  const out = await router.api({ method: req.method, path: req.path, headers: req.headers, body: req.body, query: req.query });
  res.status(out.status).json(out.body);
});
exports.asaasWebhook = onRequest(opts, async (req, res) => {
  const out = await router.webhook({ method: req.method, headers: req.headers, body: req.body });
  res.status(out.status).json(out.body);
});
