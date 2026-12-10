'use strict';
/* Mercado Pago no modelo marketplace (split 1:1):
 *   - cada loja conecta a PRÓPRIA conta Mercado Pago ao Partz (OAuth);
 *   - a cobrança é criada com o token da loja: o dinheiro cai na conta da loja;
 *   - a comissão do Partz vai junto no pagamento (PIX: application_fee; cartão/Checkout Pro: marketplace_fee)
 *     e cai na conta Mercado Pago do Partz (dona do app de integração).
 * Docs: mercadopago.com.br/developers → Split de Pagamentos 1:1, Pix (Checkout API), OAuth.
 * Segredos: MP_CLIENT_ID, MP_CLIENT_SECRET (do app criado em "Suas integrações"). */
const API = 'https://api.mercadopago.com';
const AUTH = 'https://auth.mercadopago.com.br/authorization';

class MpError extends Error {
  constructor(status, data) {
    const cause = data && Array.isArray(data.cause) && data.cause.map(c => c.description).filter(Boolean).join('; ');
    super(`Mercado Pago: ${cause || (data && (data.message || data.error)) || (status === 401 ? 'conexão da loja expirou, conecte de novo' : `HTTP ${status}`)}`);
    this.status = status >= 500 ? 502 : (status === 401 ? 409 : status); this.data = data;
  }
}

function mpClient({ clientId, clientSecret, fetchImpl = (...a) => fetch(...a) }) {
  async function call(method, path, { token, body, idem, form } = {}) {
    const headers = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (idem) headers['X-Idempotency-Key'] = idem;
    let payload;
    if (form) { headers['Content-Type'] = 'application/x-www-form-urlencoded'; payload = new URLSearchParams(form).toString(); }
    else if (body) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetchImpl(API + path, { method, headers, body: payload });
    const text = await res.text();
    let data; try { data = text ? JSON.parse(text) : {}; } catch (e) { data = { message: text.slice(0, 200) }; }
    if (!res.ok) throw new MpError(res.status, data);
    return data;
  }
  return {
    enabled: !!(clientId && clientSecret),
    /** Endereço para a loja entrar no Mercado Pago e autorizar o Partz. */
    authorizeUrl: ({ state, redirectUri }) => `${AUTH}?client_id=${encodeURIComponent(clientId)}&response_type=code&platform_id=mp&state=${encodeURIComponent(state)}&redirect_uri=${encodeURIComponent(redirectUri)}`,
    /** Troca o código da volta do login pelos tokens da loja. */
    exchangeCode: ({ code, redirectUri }) => call('POST', '/oauth/token', { form: { client_id: clientId, client_secret: clientSecret, grant_type: 'authorization_code', code, redirect_uri: redirectUri } }),
    refresh: refreshToken => call('POST', '/oauth/token', { form: { client_id: clientId, client_secret: clientSecret, grant_type: 'refresh_token', refresh_token: refreshToken } }),
    /** PIX na conta da loja, com a comissão do Partz. */
    pix: (token, { amount, fee, description, ref, notificationUrl, payer }) => call('POST', '/v1/payments', {
      token, idem: `pix-${ref}-${Math.round(amount * 100)}`,
      body: { transaction_amount: amount, application_fee: fee || undefined, payment_method_id: 'pix', description, external_reference: ref, notification_url: notificationUrl, payer }
    }),
    /** Cartão: página segura do Mercado Pago (Checkout Pro), com a comissão do Partz. */
    preference: (token, { amount, fee, title, ref, notificationUrl, backUrl, maxInstallments }) => call('POST', '/checkout/preferences', {
      token,
      body: {
        items: [{ title, quantity: 1, unit_price: amount, currency_id: 'BRL' }], marketplace_fee: fee || undefined,
        external_reference: ref, notification_url: notificationUrl,
        back_urls: { success: backUrl, pending: backUrl, failure: backUrl }, auto_return: 'approved',
        payment_methods: { excluded_payment_types: [{ id: 'ticket' }], installments: maxInstallments || 3 }
      }
    }),
    getPayment: (token, id) => call('GET', `/v1/payments/${encodeURIComponent(id)}`, { token }),
    refund: (token, id, amount) => call('POST', `/v1/payments/${encodeURIComponent(id)}/refunds`, { token, idem: `refund-${id}-${amount || 'total'}`, body: amount ? { amount } : {} })
  };
}

module.exports = { mpClient, MpError, API };
