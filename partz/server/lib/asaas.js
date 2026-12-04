'use strict';
/* Cliente mínimo da API da Asaas (v3).
 * Autenticação: header "access_token" (não é Bearer) + "User-Agent" obrigatório para contas criadas
 * a partir de 13/06/2024 (docs.asaas.com, "Autenticação").
 * Chamadas em nome de uma subconta usam a apiKey dela, devolvida só na criação da subconta. */
const BASE = { sandbox: 'https://api-sandbox.asaas.com/v3', production: 'https://api.asaas.com/v3' };

class AsaasError extends Error {
  constructor(status, data) {
    const msg = (data && Array.isArray(data.errors) && data.errors.map(e => e.description).join('; '))
      || (status === 401 ? 'chave da Asaas inválida ou desativada'
        : status === 403 ? 'a Asaas não permitiu esta operação nesta conta (para criar a carteira das lojas a conta precisa ser CNPJ, aprovada e com subcontas liberadas pela Asaas)'
        : `HTTP ${status}`);
    super(`Asaas: ${msg}`); this.status = status; this.data = data;
  }
}

function asaasClient({ apiKey, env = 'sandbox', fetchImpl = globalThis.fetch, userAgent = 'Partz/1.0' }) {
  if (!BASE[env]) throw new Error(`Ambiente Asaas inválido: ${env}`);
  const base = BASE[env];
  async function call(method, path, body, key = apiKey) {
    if (!key) throw new Error('Chave da Asaas não configurada.');
    const res = await fetchImpl(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', access_token: key, 'User-Agent': userAgent },
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let data; try { data = text ? JSON.parse(text) : {}; } catch (e) { data = { raw: text }; }
    if (!res.ok) throw new AsaasError(res.status, data);
    return data;
  }
  const qs = o => Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return {
    base,
    /* conta do Partz */
    createSubaccount: body => call('POST', '/accounts', body),
    createCustomer: body => call('POST', '/customers', body),
    createPayment: body => call('POST', '/payments', body),
    getPayment: id => call('GET', `/payments/${encodeURIComponent(id)}`),
    pixQrCode: id => call('GET', `/payments/${encodeURIComponent(id)}/pixQrCode`),
    refund: (id, value) => call('POST', `/payments/${encodeURIComponent(id)}/refund`, value ? { value } : {}),
    /** Transferência do saldo do Partz para a carteira Asaas de alguém (ex.: motoboy). */
    transferToWallet: ({ walletId, value, description }) => call('POST', '/transfers', { walletId, value, description }),
    /* em nome de uma subconta (key = apiKey da subconta) */
    balance: key => call('GET', '/finance/balance', null, key),
    statement: (key, { startDate, finishDate, offset = 0, limit = 50 } = {}) => call('GET', `/financialTransactions?${qs({ startDate, finishDate, offset, limit })}`, null, key),
    /** Saque por PIX da subconta para a chave da própria pessoa. */
    pixWithdraw: (key, { value, pixAddressKey, pixAddressKeyType, description }) =>
      call('POST', '/transfers', { value, pixAddressKey, pixAddressKeyType, operationType: 'PIX', description }, key)
  };
}

module.exports = { asaasClient, AsaasError, BASE };
