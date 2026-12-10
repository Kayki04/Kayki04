'use strict';
/* Regras do servidor de pagamentos do Partz.
 * Tudo que mexe com dinheiro é decidido aqui, nunca no celular: preço, divisão, saque.
 * deps: { db, asaas, cfg, secret, now }
 *   db: get(col, id) / set(col, id, data) / update(col, id, patch)   (Firestore em produção, memória nos testes)
 *   asaas: cliente de lib/asaas.js com a chave da conta principal do Partz */
const { orderSplit, quoteSplit, r2 } = require('./split');
const { dist, deliveryFee, deliveryFeeFor, canDeliver, platformFee, adPrice, canSeePartnerPrice } = require('./pricing');
const { seal, open } = require('./secret-box');

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const need = (cond, status, msg) => { if (!cond) throw new HttpError(status, msg); };
const digits = s => String(s || '').replace(/\D/g, '');
const today = now => new Date(now()).toISOString().slice(0, 10);
const PIX_TYPES = ['CPF', 'CNPJ', 'EMAIL', 'PHONE', 'EVP'];
const SELLERS = ['lojista', 'mecanico', 'motoboy'];
const TIER_ORDER = ['turbo', 'rapido', 'normal'];
const TIER_MIN = { turbo: 30, rapido: 45, normal: 90 };
const slowest = tiers => tiers.reduce((a, t) => (TIER_ORDER.indexOf(t) > TIER_ORDER.indexOf(a) ? t : a), 'turbo');
const newId = p => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
const newCode = () => String(Math.floor(1000 + Math.random() * 9000));

function makeHandlers({ db, asaas, cfg, secret, now = Date.now, mp = null }) {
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
    if (user.role === 'lojista') { const u = await db.get('users', user.uid); if (u && u.storeId) await db.update('stores', u.storeId, { hasWallet: true }); }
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
    // mesmo formato que o app usa no extrato da Carteira
    await db.set('withdrawals', t.id, { id: t.id, userId: user.uid, amount: v, pix: w.pixKey, t: now(), status: t.status || 'PENDING', transferId: t.id });
    return { transferId: t.id, status: t.status };
  }

  /* ---------- cobrança ---------- */
  async function customerFor(user) {
    const u = { ...(await db.get('users', user.uid) || {}), ...(await db.get('userPrivate', user.uid) || {}) };
    if (u.asaasCustomerId) return u.asaasCustomerId;
    if (u.role === 'lojista' && u.storeId && !digits(u.cpf || u.doc)) { const st = await db.get('stores', u.storeId) || {}; u.cpfCnpj = st.cnpj; u.name = st.name || u.name; u.whatsapp = u.whatsapp || st.whatsapp; }
    need(u.name && [11, 14].includes(digits(u.cpfCnpj || u.cpf || u.doc).length), 400, 'Complete nome e CPF no cadastro para pagar.');
    const c = await asaas.createCustomer({ name: u.name, cpfCnpj: digits(u.cpfCnpj || u.cpf || u.doc), mobilePhone: digits(u.whatsapp) || undefined, externalReference: user.uid });
    await db.update('userPrivate', user.uid, { asaasCustomerId: c.id });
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
    await db.set('charges', ref, { paymentId: p.id, method, total, split: split || null, status: p.status, invoiceUrl: p.invoiceUrl || null, createdAt: now(), ...extra });
    return out;
  }

  /** Patrocinado: a loja paga o Partz (sem divisão). O preço é recalculado aqui. */
  async function createAdCharge(user, { adId, method = 'pix' } = {}) {
    need(['pix', 'cartao'].includes(method), 400, 'Forma de pagamento inválida.');
    const a = await db.get('ads', adId);
    need(a, 404, 'Patrocínio não encontrado.');
    const st = await db.get('stores', a.storeId);
    need(user.role === 'lojista' && st && st.ownerUid === user.uid, 403, 'Este patrocínio não é da sua loja.');
    need(a.status === 'pendente', 409, 'Este patrocínio já foi pago ou cancelado.');
    const total = adPrice(a, cfg);
    need(total > 0, 400, 'Patrocínio inválido.');
    if (Math.abs(total - Number(a.value)) >= 0.01) await db.update('ads', adId, { value: total });
    const old = await db.get('charges', `ad_${adId}`);
    if (old && old.paymentId && old.method === method) { const again = { paymentId: old.paymentId, reused: true, total: old.total }; if (method === 'pix') again.pix = await pixOf(old.paymentId); return again; }
    return charge({ ref: `ad_${adId}`, method, total, split: undefined, customer: await customerFor(user), description: `Partz Patrocinado (${a.days} dias)`, extra: { kind: 'ad', adId } });
  }

  /** Recalcula o pedido com os preços do banco (o celular pode ter mandado valores errados ou adulterados). */
  async function priceOrder(o, buyer, pay = 'pix') {
    const store = await db.get('stores', o.storeId);
    need(store && store.approved && !store.blocked, 409, 'Loja indisponível.');
    const partner = canSeePartnerPrice(buyer);
    const items = [];
    for (const it of o.items || []) {
      const p = await db.get('products', it.pid);
      need(p && p.storeId === o.storeId, 409, 'Uma peça do pedido não está mais nessa loja. Refaça o carrinho.');
      need(p.inStock !== false, 409, `${p.name} acabou de esgotar. Refaça o carrinho.`);
      const qty = Math.trunc(Number(it.qty));
      need(qty >= 1 && qty <= 99, 400, 'Quantidade inválida.');
      const unit = partner ? Number((await db.get('partnerPrices', it.pid) || {}).priceMec) : Number(p.priceCli);
      need(unit > 0, 409, `${p.name} está sem preço. Fale com a loja.`);
      items.push({ ...it, qty, unit: r2(unit), name: p.name });
    }
    need(items.length, 400, 'O pedido está vazio.');
    const subtotal = r2(items.reduce((a, i) => a + i.unit * i.qty, 0));
    const mode = o.deliveryMode === 'retirada' ? 'retirada' : (store.deliveryMode === 'propria' ? 'propria' : 'partz');
    const d = dist(store, o.address);
    need(mode === 'retirada' || canDeliver(store, d), 409, 'Seu endereço está fora da área de entrega da loja. Escolha retirar na loja.');
    const fee = deliveryFeeFor(store, mode, d, subtotal, cfg);
    return { items, subtotal, deliveryMode: mode, deliveryFee: fee, fee: platformFee(subtotal, mode, cfg, pay, store, fee, now()), total: r2(subtotal + fee) };
  }

  /* ---------- Mercado Pago (loja conecta a conta dela; o Partz recebe a comissão no pagamento) ---------- */
  const mpOn = () => !!(mp && mp.enabled);
  const site = () => String(cfg.siteUrl || '').replace(/\/$/, '');
  async function mpConnectUrl(user) {
    need(mpOn(), 503, 'O Mercado Pago ainda não foi ligado no Partz.');
    need(user.role === 'lojista' && user.approved && !user.blocked, 403, 'Só loja aprovada conecta o Mercado Pago.');
    const u = await db.get('users', user.uid) || {};
    need(u.storeId, 409, 'Loja não encontrada.');
    const state = seal(JSON.stringify({ uid: user.uid, storeId: u.storeId, exp: now() + 15 * 60000 }), secret);
    return { url: mp.authorizeUrl({ state, redirectUri: `${site()}/mp/callback` }) };
  }
  /** Volta do login no Mercado Pago: guarda os tokens da loja (cifrados) e marca a loja como conectada. */
  async function mpCallback({ code, state } = {}) {
    need(mpOn(), 503, 'O Mercado Pago ainda não foi ligado no Partz.');
    let st; try { st = JSON.parse(open(String(state || ''), secret)); } catch (e) { st = null; }
    need(st && st.storeId && st.exp > now(), 400, 'O link de conexão expirou. Toque em "Conectar Mercado Pago" de novo.');
    need(code, 400, 'O Mercado Pago não autorizou a conexão.');
    const t = await mp.exchangeCode({ code, redirectUri: `${site()}/mp/callback` });
    need(t && t.access_token, 502, 'O Mercado Pago não devolveu o acesso da loja.');
    await db.set('mpAccounts', st.storeId, {
      uid: st.uid, userId: t.user_id || null, accessSealed: seal(t.access_token, secret), refreshSealed: t.refresh_token ? seal(t.refresh_token, secret) : null,
      expiresAt: now() + Number(t.expires_in || 15552000) * 1000, connectedAt: now()
    });
    await db.update('stores', st.storeId, { hasWallet: true, mpConnected: true });
    return { storeId: st.storeId };
  }
  /** Token da loja, renovado quando faltar menos de 7 dias para vencer. */
  async function mpTokenFor(storeId) {
    const acc = await db.get('mpAccounts', storeId);
    if (!acc) return null;
    if (acc.expiresAt - now() < 7 * 86400000 && acc.refreshSealed) {
      try {
        const t = await mp.refresh(open(acc.refreshSealed, secret));
        await db.update('mpAccounts', storeId, { accessSealed: seal(t.access_token, secret), refreshSealed: t.refresh_token ? seal(t.refresh_token, secret) : acc.refreshSealed, expiresAt: now() + Number(t.expires_in || 15552000) * 1000 });
        return { token: t.access_token, acc };
      } catch (e) { /* segue com o token atual; se vencer, a loja conecta de novo */ }
    }
    return { token: open(acc.accessSealed, secret), acc };
  }
  async function mpOrderCharge(user, o, orderId, method, priced, tk) {
    const fee = r2(priced.fee + (priced.deliveryMode === 'partz' ? priced.deliveryFee : 0)); // a entrega Partz fica com o Partz (paga o motoboy)
    const notificationUrl = `${site()}/mp/webhook?s=${encodeURIComponent(o.storeId)}`;
    await db.update('orders', orderId, { ...priced, pay: method });
    if (method === 'cartao') {
      const pref = await mp.preference(tk.token, { amount: priced.total, fee, title: `Partz pedido ${o.code || orderId}`, ref: orderId, notificationUrl, backUrl: `${site()}/#pedido-${orderId}`, maxInstallments: cfg.maxInstallments || 3 });
      await db.set('charges', orderId, { gateway: 'mp', kind: 'order', storeId: o.storeId, method, total: priced.total, partzFee: fee, preferenceId: pref.id, invoiceUrl: pref.init_point, status: 'PENDING', createdAt: now() });
      return { gateway: 'mp', total: priced.total, invoiceUrl: pref.init_point };
    }
    const u = { ...(await db.get('users', user.uid) || {}), ...(await db.get('userPrivate', user.uid) || {}) };
    const doc = digits(u.cpf || u.doc), names = String(u.name || 'Cliente Partz').trim().split(/\s+/);
    const payer = { email: `pedido-${orderId}@ipartz.app`, first_name: names[0], last_name: names.slice(1).join(' ') || undefined, identification: [11, 14].includes(doc.length) ? { type: doc.length === 11 ? 'CPF' : 'CNPJ', number: doc } : undefined };
    const p = await mp.pix(tk.token, { amount: priced.total, fee, description: `Partz pedido ${o.code || orderId}`, ref: orderId, notificationUrl, payer });
    const td = (p.point_of_interaction && p.point_of_interaction.transaction_data) || {};
    need(td.qr_code, 502, 'O Mercado Pago não devolveu o PIX.');
    const pix = { payload: td.qr_code, encodedImage: td.qr_code_base64 || '', ticketUrl: td.ticket_url || '' };
    await db.set('charges', orderId, { gateway: 'mp', kind: 'order', storeId: o.storeId, method, total: priced.total, partzFee: fee, paymentId: String(p.id), status: p.status || 'pending', pix, createdAt: now() });
    return { gateway: 'mp', paymentId: String(p.id), total: priced.total, pix };
  }
  /** Aviso do Mercado Pago: confere o pagamento direto no Mercado Pago (com o token da loja) antes de mexer no pedido. */
  async function mpWebhook(query = {}, body = {}) {
    const storeId = query.s, id = (body && body.data && body.data.id) || query['data.id'] || query.id;
    const type = (body && (body.type || body.topic)) || query.type || query.topic;
    if (!storeId || !id || (type && type !== 'payment')) return { ignored: true };
    const tk = await mpTokenFor(storeId);
    if (!tk) return { ignored: true };
    const p = await mp.getPayment(tk.token, id);
    if (tk.acc.userId && p.collector_id && String(p.collector_id) !== String(tk.acc.userId)) return { ignored: true };
    const ref = String(p.external_reference || ''), evId = `mp:${p.id}:${p.status}`;
    if (!ref || await db.get('webhookEvents', evId)) return { duplicate: true };
    await db.set('webhookEvents', evId, { event: p.status, paymentId: String(p.id), at: now() });
    const o = await db.get('orders', ref);
    if (!o || o.storeId !== storeId) return { ignored: true };
    if (p.status === 'approved') {
      const ch = await db.get('charges', ref);
      need(!ch || Math.abs(Number(p.transaction_amount) - Number(ch.total)) < 0.01, 409, 'Valor pago diferente do pedido.');
      await markOrderPaid(ref, o, String(p.id), p.payment_type_id === 'credit_card' ? 'cartao' : 'pix');
      await db.update('charges', ref, { status: 'RECEIVED', paymentId: String(p.id) });
    }
    if (p.status === 'refunded' || p.status === 'charged_back') { await db.update('orders', ref, { refundedAt: now() }); await db.update('charges', ref, { status: 'REFUNDED' }); }
    return { ok: true };
  }
  /** Pedido pago: o relógio da loja e o prazo de entrega começam agora. */
  async function markOrderPaid(id, cur, paymentId, pay) {
    if (!cur || cur.status !== 'aguardando_pagamento') return false;
    const t = now();
    await db.update('orders', id, { status: 'novo', paidAt: t, createdAt: t, orderedAt: cur.createdAt || t, paymentId, pay, history: [...(cur.history || []), { s: 'novo', t }] });
    return true;
  }

  /** O pedido é lido do banco e o preço recalculado aqui: nunca vem do celular. */
  async function createOrderCharge(user, { orderId, method } = {}) {
    need(['pix', 'cartao'].includes(method), 400, 'Forma de pagamento inválida.');
    const o = await db.get('orders', orderId);
    need(o, 404, 'Pedido não encontrado.');
    need((o.buyerId || o.buyerUid) === user.uid, 403, 'Este pedido não é seu.');
    need(o.status === 'aguardando_pagamento', 409, 'Este pedido não está esperando pagamento.');
    const buyer = { ...(await db.get('users', user.uid) || {}), role: user.role, approved: user.approved, blocked: user.blocked };
    const priced = await priceOrder(o, buyer, method);
    if (mpOn()) {
      const tk = await mpTokenFor(o.storeId);
      if (tk) {
        const old = await db.get('charges', orderId);
        if (old && old.gateway === 'mp' && old.method === method && Math.abs(old.total - priced.total) < 0.01 && (old.pix || old.invoiceUrl)) return { gateway: 'mp', reused: true, total: old.total, pix: old.pix || undefined, invoiceUrl: old.invoiceUrl || undefined };
        return mpOrderCharge(user, o, orderId, method, priced, tk);
      }
    }
    const old = await db.get('charges', orderId);
    if (old && old.paymentId && old.method === method && Math.abs(old.total - priced.total) < 0.01) {
      // Mesmo pedido aberto de novo (ex.: recarregou a página): devolve a mesma cobrança, sem criar outra.
      const again = { paymentId: old.paymentId, reused: true, total: old.total, invoiceUrl: old.invoiceUrl || undefined };
      if (method === 'pix') again.pix = await pixOf(old.paymentId);
      return again;
    }
    await db.update('orders', orderId, { ...priced, pay: method });
    const wallet = await storeWallet(o.storeId);
    const s = orderSplit({ subtotal: priced.subtotal, deliveryFee: priced.deliveryFee, deliveryMode: priced.deliveryMode, pay: method, fee: priced.fee }, wallet, cfg);
    // Se a parte do Partz não cobre a taxa da Asaas (ex.: promoção com taxa zero), a divisão corta da loja;
    // o Partz devolve esse valor à loja do próprio saldo quando o pagamento cair (webhook).
    const cut = r2(priced.subtotal - priced.fee - ((s.split[0] || {}).fixedValue || 0));
    const topUp = cfg.gatewayFeePayer !== 'loja' && cut > 0 ? cut : 0;
    return charge({ ref: orderId, method, total: s.total, split: s.split, customer: await customerFor(user), description: `Partz pedido ${o.code || orderId}`, extra: { kind: 'order', partzFee: s.partzFee, courierOwed: s.courierOwed, gatewayFee: s.gatewayFee, warnings: s.warnings, storeWallet: wallet, topUp } });
  }

  /** Orçamento da oficina recalculado com o preço parceiro atual de cada peça. */
  async function priceQuote(q) {
    const mech = { ...(await db.get('users', q.mechanicId) || {}) };
    need(canSeePartnerPrice(mech), 409, 'A oficina não está liberada no Partz.');
    const byStore = new Map();
    for (const it of q.items || []) {
      const p = await db.get('products', it.pid);
      need(p, 409, 'Uma peça do orçamento saiu do catálogo. Peça um link novo à oficina.');
      const unit = Number((await db.get('partnerPrices', it.pid) || {}).priceMec);
      need(unit > 0, 409, `${p.name} está sem preço. Peça um link novo à oficina.`);
      const qty = Math.trunc(Number(it.qty)) || 1;
      if (!byStore.has(p.storeId)) byStore.set(p.storeId, []);
      byStore.get(p.storeId).push({ pid: p.id || it.pid, name: p.name, qty, unit: r2(unit), icon: p.icon || '', hue: p.hue || 0, tier: p.tier || 'normal' });
    }
    const dest = { lat: mech.lat, lng: mech.lng };
    const stores = [];
    for (const [storeId, lines] of byStore) {
      const st = await db.get('stores', storeId);
      need(st && st.approved && !st.blocked, 409, 'Uma loja do orçamento está indisponível. Peça um link novo à oficina.');
      const mode = st.deliveryMode === 'propria' ? 'propria' : 'partz';
      const amount = r2(lines.reduce((a, l) => a + l.unit * l.qty, 0));
      stores.push({ storeId, store: st, lines, amount, deliveryMode: mode, deliveryFee: deliveryFeeFor(st, mode, dist(st, dest), amount, cfg) });
    }
    const mechanicShare = r2((Number(q.labor) || 0) + (q.own || []).reduce((a, i) => a + Number(i.price) * (Number(i.qty) || 1), 0));
    const total = r2(stores.reduce((a, s) => a + s.amount + s.deliveryFee, 0) + mechanicShare);
    return { mech, stores, mechanicShare, total };
  }

  /** Link de orçamento: quem paga é o cliente da oficina, que pode nem ter cadastro. */
  async function createQuoteCharge(payer, { quoteId, method, name, cpfCnpj } = {}) {
    need(['pix', 'cartao'].includes(method), 400, 'Forma de pagamento inválida.');
    const q = await db.get('quotes', quoteId);
    need(q && q.status === 'aberto', 404, 'Orçamento não encontrado ou já pago.');
    need(String(name || '').trim() && [11, 14].includes(digits(cpfCnpj).length), 400, 'Informe nome e CPF para pagar.');
    const pq = await priceQuote(q);
    need(Math.abs(pq.total - Number(q.total)) < 0.01, 409, 'Os preços das peças mudaram. Peça um link novo à oficina.');
    const mechWallet = pq.mechanicShare > 0 ? (await walletOf(q.mechanicId)).walletId : null;
    const parts = [];
    for (const st of pq.stores) parts.push({ storeWalletId: (await walletOf(st.store.ownerUid)).walletId, amount: st.amount, deliveryMode: st.deliveryMode, deliveryFee: st.deliveryFee, fee: platformFee(st.amount, st.deliveryMode, cfg, method, st.store, st.deliveryFee, now()) });
    const s = quoteSplit({ parts, mechanicWalletId: mechWallet, mechanicShare: pq.mechanicShare, pay: method }, cfg);
    const c = await asaas.createCustomer({ name: String(name).trim(), cpfCnpj: digits(cpfCnpj), externalReference: `quote:${quoteId}` });
    return charge({ ref: `quote_${quoteId}`, method, total: s.total, split: s.split, customer: c.id, description: `Orçamento ${pq.mech.workshop || ''}`.trim(), extra: { kind: 'quote', quoteId, partzFee: s.partzFee, courierOwed: s.courierOwed, gatewayFee: s.gatewayFee, warnings: s.warnings } });
  }

  /** Orçamento pago: cria um pedido para cada loja, já pago, entregando na oficina. */
  async function quoteOrders(quoteId, q, pay) {
    const pq = await priceQuote(q);
    const t = now(), mech = pq.mech;
    const address = { label: `${mech.workshop || mech.name || 'Oficina'} · ${mech.address || ''}`, lat: mech.lat, lng: mech.lng };
    const ids = [];
    for (const st of pq.stores) {
      const id = newId('o'), tier = slowest(st.lines.map(l => l.tier));
      const subtotal = r2(st.lines.reduce((a, l) => a + l.unit * l.qty, 0));
      await db.set('orders', id, {
        id, code: '#' + String(t).slice(-6), buyerId: q.mechanicId, buyerName: mech.workshop || mech.name || '', buyerRole: 'mecanico', buyerPhone: '',
        storeId: st.storeId, items: st.lines.map(({ tier: _t, ...l }) => l), subtotal, deliveryMode: st.deliveryMode, deliveryFee: st.deliveryFee,
        dist: r2(dist(st.store, address)), fee: platformFee(subtotal, st.deliveryMode, cfg, pay, st.store, st.deliveryFee, t), pay, status: 'novo', createdAt: t, paidAt: t,
        promisedMin: TIER_MIN[tier], tier, address, courierId: null, history: [{ s: 'novo', t }], late: false, rated: 0, quoteId,
        deliveryCode: newCode(), installments: 1, total: r2(subtotal + st.deliveryFee)
      });
      ids.push(id);
    }
    return ids;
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
    if (ref.startsWith('ad_')) {
      const adId = ref.slice(3), a = await db.get('ads', adId), t = now();
      if ((ev === 'PAYMENT_CONFIRMED' || ev === 'PAYMENT_RECEIVED') && a && a.status === 'pendente') {
        await db.update('ads', adId, { status: 'ativo', startAt: t, endAt: t + Number(a.days) * 86400000, paidAt: t, paymentId: p.id });
        await db.update('charges', ref, { status: p.status || ev });
      }
      return { ok: true };
    }
    const isQuote = ref.startsWith('quote_');
    const col = isQuote ? 'quotes' : 'orders', id = isQuote ? ref.slice(6) : ref;
    if (ev === 'PAYMENT_CONFIRMED' || ev === 'PAYMENT_RECEIVED') {
      const cur = await db.get(col, id), pay = p.billingType === 'CREDIT_CARD' ? 'cartao' : 'pix', t = now();
      if (cur && !isQuote && cur.status === 'aguardando_pagamento') {
        // o relógio da loja (aceitar em X minutos) e o prazo de entrega contam a partir do pagamento
        await markOrderPaid(id, cur, p.id, pay);
        const ch = await db.get('charges', ref);
        if (ch && ch.topUp > 0 && ch.storeWallet && !ch.topUpId) {
          try { const tr = await asaas.transferToWallet({ walletId: ch.storeWallet, value: r2(ch.topUp), description: `Partz paga a taxa do pagamento ${cur.code || id}` }); await db.update('charges', ref, { topUpId: tr.id }); }
          catch (e) { await db.update('charges', ref, { topUpError: String(e.message || e).slice(0, 200) }); }
        }
      }
      if (cur && isQuote && cur.status === 'aberto') {
        const orderIds = await quoteOrders(id, cur, pay);
        await db.update(col, id, { status: 'pago', paidAt: t, paymentId: p.id, pay, orderIds });
      }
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
    const courier = o.courierId || o.courierUid;
    const isCourier = user.role === 'motoboy' && courier === user.uid;
    const store = await db.get('stores', o.storeId);
    const isStore = user.role === 'lojista' && store && store.ownerUid === user.uid;
    need(isCourier || isStore, 403, 'Você não pode confirmar esta entrega.');
    need(o.deliveryCode && String(code) === String(o.deliveryCode), 400, 'O código não confere.');
    if (o.status !== 'entregue') await db.update('orders', orderId, { status: 'entregue', deliveredAt: now() });
    if (o.deliveryMode === 'partz' && courier && !o.courierTransferId && o.deliveryFee > 0) {
      const w = await db.get('wallets', courier);
      if (!w || !w.walletId) { await db.update('orders', orderId, { courierPayPending: r2(o.deliveryFee) }); return { delivered: true, courierPaid: 0, pending: true }; }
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
    if (c.gateway === 'mp') {
      const tk = await mpTokenFor(c.storeId);
      need(tk, 409, 'A loja não está mais conectada ao Mercado Pago.');
      const r = await mp.refund(tk.token, c.paymentId, v);
      await db.update('charges', ref, { refundRequestedAt: now(), refundValue: v || c.total, status: r.status || 'REFUND_REQUESTED' });
      return { ok: true, status: r.status };
    }
    const r = await asaas.refund(c.paymentId, v);
    await db.update('charges', ref, { refundRequestedAt: now(), refundValue: v || c.total, status: r.status || c.status });
    return { ok: true, status: r.status };
  }

  return { createWallet, setPix, balance, withdraw, createOrderCharge, createQuoteCharge, createAdCharge, webhook, orderDelivered, refund, mpConnectUrl, mpCallback, mpWebhook };
}

module.exports = { makeHandlers, HttpError, PIX_TYPES };
