'use strict';
/* Regras do servidor de pagamentos do Partz.
 * Tudo que mexe com dinheiro é decidido aqui, nunca no celular: preço, divisão, saque.
 * deps: { db, asaas, cfg, secret, now }
 *   db: get(col, id) / set(col, id, data) / update(col, id, patch)   (Firestore em produção, memória nos testes)
 *   asaas: cliente de lib/asaas.js com a chave da conta principal do Partz */
const { orderSplit, quoteSplit, r2 } = require('./split');
const { seal, open } = require('./secret-box');

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const need = (cond, status, msg) => { if (!cond) throw new HttpError(status, msg); };
const digits = s => String(s || '').replace(/\D/g, '');
const today = now => new Date(now()).toISOString().slice(0, 10);
const PIX_TYPES = ['CPF', 'CNPJ', 'EMAIL', 'PHONE', 'EVP'];
const SELLERS = ['lojista', 'mecanico', 'motoboy'];

function makeHandlers({ db, asaas, cfg, secret, now = Date.now }) {
  async function walletOf(uid) {
    const w = await db.get('wallets', uid);
    need(w && w.walletId, 409, 'Esta pessoa ainda não tem carteira no Partz.');
    return w;
  }
  const keyOf = w => open(w.apiKeySealed, secret);

  /* ---------- carteira (subconta na Asaas) ---------- */
  async function createWallet(user, body = {}) {
    need(SELLERS.includes(user.role), 403, 'Só loja, oficina e motoboy têm carteira.');
    need(user.approved && !user.blocked, 403, 'O cadastro precisa estar aprovado.');
    const existing = await db.get('wallets', user.uid);
    if (existing && existing.walletId) return { walletId: existing.walletId, created: false };
    const b = {
      name: String(body.name || '').trim(), email: String(body.email || '').trim(), cpfCnpj: digits(body.cpfCnpj),
      mobilePhone: digits(body.mobilePhone), incomeValue: Number(body.incomeValue),
      birthDate: body.birthDate || undefined, companyType: body.companyType || undefined,
      address: body.address || undefined, addressNumber: body.addressNumber || undefined,
      province: body.province || undefined, postalCode: digits(body.postalCode) || undefined
    };
    need(b.name && b.email && b.mobilePhone.length >= 10, 400, 'Preencha nome, e-mail e celular.');
    need([11, 14].includes(b.cpfCnpj.length), 400, 'CPF ou CNPJ inválido.');
    need(b.incomeValue > 0, 400, 'Informe a renda ou faturamento mensal (exigido pela Asaas).');
    if (b.cpfCnpj.length === 11) need(b.birthDate, 400, 'Para CPF, informe a data de nascimento.');
    const acc = await asaas.createSubaccount(b);
    need(acc && acc.walletId && acc.apiKey, 502, 'A Asaas não devolveu a carteira.');
    await db.set('wallets', user.uid, {
      asaasId: acc.id, walletId: acc.walletId, apiKeySealed: seal(acc.apiKey, secret), // a apiKey só vem agora: guardada cifrada
      pixKey: '', pixKeyType: '', createdAt: now()
    });
    return { walletId: acc.walletId, created: true };
  }

  async function setPix(user, { pixKey, pixKeyType } = {}) {
    await walletOf(user.uid);
    need(PIX_TYPES.includes(pixKeyType), 400, 'Tipo de chave PIX inválido.');
    need(String(pixKey || '').trim().length >= 5, 400, 'Chave PIX inválida.');
    await db.update('wallets', user.uid, { pixKey: String(pixKey).trim(), pixKeyType, pixUpdatedAt: now() });
    return { ok: true };
  }

  async function balance(user) {
    const w = await walletOf(user.uid);
    const b = await asaas.balance(keyOf(w));
    return { balance: r2(Number(b.balance || 0)) };
  }

  async function withdraw(user, { value } = {}) {
    const w = await walletOf(user.uid);
    const v = r2(Number(value));
    need(w.pixKey && w.pixKeyType, 400, 'Cadastre uma chave PIX antes de sacar.');
    need(v > 0, 400, 'Valor inválido.');
    const { balance: available } = await balance(user);
    need(v <= available, 400, `Você tem ${available.toFixed(2)} disponível.`);
    need(v >= cfg.minWithdraw || v === available, 400, `O saque mínimo é ${cfg.minWithdraw.toFixed(2)}.`);
    const t = await asaas.pixWithdraw(keyOf(w), { value: v, pixAddressKey: w.pixKey, pixAddressKeyType: w.pixKeyType, description: 'Saque Partz' });
    await db.set('withdrawals', t.id, { uid: user.uid, value: v, pixKey: w.pixKey, status: t.status || 'PENDING', createdAt: now() });
    return { transferId: t.id, status: t.status };
  }

  /* ---------- cobrança ---------- */
  async function customerFor(user) {
    const u = await db.get('users', user.uid) || {};
    if (u.asaasCustomerId) return u.asaasCustomerId;
    need(u.name && [11, 14].includes(digits(u.cpfCnpj || u.cpf || u.doc).length), 400, 'Complete nome e CPF no cadastro para pagar.');
    const c = await asaas.createCustomer({ name: u.name, cpfCnpj: digits(u.cpfCnpj || u.cpf || u.doc), mobilePhone: digits(u.whatsapp) || undefined, externalReference: user.uid });
    await db.update('users', user.uid, { asaasCustomerId: c.id });
    return c.id;
  }
  async function storeWallet(storeId) {
    const s = await db.get('stores', storeId);
    need(s && s.approved && !s.blocked, 409, 'Loja indisponível.');
    return (await walletOf(s.ownerUid)).walletId;
  }
  async function pixOf(paymentId) {
    const q = await asaas.pixQrCode(paymentId);
    return { payload: q.payload, encodedImage: q.encodedImage, expirationDate: q.expirationDate };
  }
  async function charge({ ref, method, total, split, customer, description, extra }) {
    const p = await asaas.createPayment({
      customer, billingType: method === 'cartao' ? 'CREDIT_CARD' : 'PIX', value: total, dueDate: today(now),
      description, externalReference: ref, split
    });
    const out = { paymentId: p.id, status: p.status, invoiceUrl: p.invoiceUrl, total };
    if (method !== 'cartao') out.pix = await pixOf(p.id);
    await db.set('charges', ref, { paymentId: p.id, method, total, split, status: p.status, invoiceUrl: p.invoiceUrl || null, createdAt: now(), ...extra });
    return out;
  }

  /** O pedido é lido do banco: o preço nunca vem do celular. */
  async function createOrderCharge(user, { orderId, method } = {}) {
    need(['pix', 'cartao'].includes(method), 400, 'Forma de pagamento inválida.');
    const o = await db.get('orders', orderId);
    need(o, 404, 'Pedido não encontrado.');
    need(o.buyerUid === user.uid, 403, 'Este pedido não é seu.');
    need(o.status === 'aguardando_pagamento', 409, 'Este pedido não está esperando pagamento.');
    const old = await db.get('charges', orderId);
    if (old && old.paymentId && old.method === method) {
      // Mesmo pedido aberto de novo (ex.: recarregou a página): devolve a mesma cobrança, sem criar outra.
      const again = { paymentId: old.paymentId, reused: true, total: old.total, invoiceUrl: old.invoiceUrl || undefined };
      if (method === 'pix') again.pix = await pixOf(old.paymentId);
      return again;
    }
    const s = orderSplit({ subtotal: o.subtotal, deliveryFee: o.deliveryFee, deliveryMode: o.deliveryMode, pay: method }, await storeWallet(o.storeId), cfg);
    return charge({ ref: orderId, method, total: s.total, split: s.split, customer: await customerFor(user), description: `Partz pedido ${o.code || orderId}`, extra: { kind: 'order', partzFee: s.partzFee, courierOwed: s.courierOwed, gatewayFee: s.gatewayFee, warnings: s.warnings } });
  }

  /** Link de orçamento: quem paga é o cliente da oficina, que pode nem ter cadastro. */
  async function createQuoteCharge(payer, { quoteId, method, name, cpfCnpj } = {}) {
    need(['pix', 'cartao'].includes(method), 400, 'Forma de pagamento inválida.');
    const q = await db.get('quotes', quoteId);
    need(q && q.status === 'aberto', 404, 'Orçamento não encontrado ou já pago.');
    const mech = await walletOf(q.mechanicUid);
    const parts = [];
    for (const it of q.parts || []) parts.push({ storeWalletId: await storeWallet(it.storeId), amount: it.amount, deliveryMode: it.deliveryMode, deliveryFee: it.deliveryFee || 0 });
    const s = quoteSplit({ parts, mechanicWalletId: mech.walletId, mechanicShare: q.mechanicShare, pay: method }, cfg);
    need(Math.abs(s.total - q.total) < 0.01, 409, 'O orçamento mudou. Peça um link novo à oficina.');
    need(String(name || '').trim() && [11, 14].includes(digits(cpfCnpj).length), 400, 'Informe nome e CPF para pagar.');
    const c = await asaas.createCustomer({ name: String(name).trim(), cpfCnpj: digits(cpfCnpj), externalReference: `quote:${quoteId}` });
    return charge({ ref: `quote_${quoteId}`, method, total: s.total, split: s.split, customer: c.id, description: `Orçamento ${q.workshop || ''}`.trim(), extra: { kind: 'quote', quoteId, partzFee: s.partzFee, courierOwed: s.courierOwed, gatewayFee: s.gatewayFee, warnings: s.warnings } });
  }

  /* ---------- aviso da Asaas (webhook) ---------- */
  async function webhook(headers, body = {}) {
    need(cfg.webhookToken && headers['asaas-access-token'] === cfg.webhookToken, 401, 'Token do webhook inválido.');
    const p = body.payment || {}, ev = body.event;
    if (!p.id || !p.externalReference) return { ignored: true };
    const evId = body.id || `${p.id}:${ev}`;
    if (await db.get('webhookEvents', evId)) return { duplicate: true };
    await db.set('webhookEvents', evId, { event: ev, paymentId: p.id, at: now() });
    const ref = p.externalReference;
    const isQuote = ref.startsWith('quote_');
    const col = isQuote ? 'quotes' : 'orders', id = isQuote ? ref.slice(6) : ref;
    if (ev === 'PAYMENT_CONFIRMED' || ev === 'PAYMENT_RECEIVED') {
      const cur = await db.get(col, id);
      if (cur && (cur.status === 'aguardando_pagamento' || cur.status === 'aberto')) await db.update(col, id, { status: isQuote ? 'pago' : 'novo', paidAt: now(), paymentId: p.id, pay: p.billingType === 'CREDIT_CARD' ? 'cartao' : 'pix' });
      await db.update('charges', ref, { status: p.status || ev });
    }
    if (ev === 'PAYMENT_REFUNDED') { await db.update(col, id, { refundedAt: now() }); await db.update('charges', ref, { status: 'REFUNDED' }); }
    return { ok: true };
  }

  /* ---------- entrega e estorno ---------- */
  /** Motoboy confirma a entrega: o Partz paga a taxa de entrega na carteira dele (uma vez só). */
  async function orderDelivered(user, { orderId, code } = {}) {
    const o = await db.get('orders', orderId);
    need(o, 404, 'Pedido não encontrado.');
    const isCourier = user.role === 'motoboy' && o.courierUid === user.uid;
    const store = await db.get('stores', o.storeId);
    const isStore = user.role === 'lojista' && store && store.ownerUid === user.uid;
    need(isCourier || isStore, 403, 'Você não pode confirmar esta entrega.');
    need(o.deliveryCode && String(code) === String(o.deliveryCode), 400, 'O código não confere.');
    if (o.status !== 'entregue') await db.update('orders', orderId, { status: 'entregue', deliveredAt: now() });
    if (o.deliveryMode === 'partz' && o.courierUid && !o.courierTransferId && o.deliveryFee > 0) {
      const w = await walletOf(o.courierUid);
      const t = await asaas.transferToWallet({ walletId: w.walletId, value: r2(o.deliveryFee), description: `Entrega ${o.code || orderId}` });
      await db.update('orders', orderId, { courierTransferId: t.id });
      return { delivered: true, courierPaid: r2(o.deliveryFee) };
    }
    return { delivered: true, courierPaid: 0 };
  }

  async function refund(user, { ref, value } = {}) {
    const c = await db.get('charges', ref);
    need(c && c.paymentId, 404, 'Cobrança não encontrada.');
    let allowed = user.role === 'admin';
    if (!allowed && user.role === 'lojista' && c.kind === 'order') { const o = await db.get('orders', ref); const s = o && await db.get('stores', o.storeId); allowed = !!(s && s.ownerUid === user.uid); }
    need(allowed, 403, 'Só a loja do pedido ou o Partz podem devolver o dinheiro.');
    const v = value ? r2(Number(value)) : undefined;
    if (v !== undefined) need(v > 0 && v <= c.total, 400, 'Valor de estorno inválido.');
    const r = await asaas.refund(c.paymentId, v);
    await db.update('charges', ref, { refundRequestedAt: now(), refundValue: v || c.total, status: r.status || c.status });
    return { ok: true, status: r.status };
  }

  return { createWallet, setPix, balance, withdraw, createOrderCharge, createQuoteCharge, webhook, orderDelivered, refund };
}

module.exports = { makeHandlers, HttpError, PIX_TYPES };
