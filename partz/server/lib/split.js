'use strict';
/* Divisão de cada pagamento entre loja, oficina e Partz.
 *
 * Como a Asaas funciona (docs.asaas.com, "Split"):
 * - a cobrança é criada pela conta do Partz;
 * - a taxa da Asaas sai antes da divisão;
 * - cada destinatário recebe um valor fixo (fixedValue) na carteira dele (walletId);
 * - o que sobra fica na conta do Partz;
 * - se a soma da divisão passar do valor líquido, a Asaas bloqueia a divisão.
 *
 * O motoboy não entra aqui: quando o cliente paga ainda não se sabe quem vai entregar.
 * A taxa de entrega fica com o Partz e é transferida ao motoboy quando ele confirma a entrega.
 */
const r2 = v => Math.round((v + Number.EPSILON) * 100) / 100;

/** Taxa estimada da Asaas para a cobrança (configurável: o valor real vem do contrato). */
function gatewayFee(method, total, cfg) {
  if (method === 'cartao') return r2(total * cfg.asaasCardPct + cfg.asaasCardFixed);
  return r2(cfg.asaasPixFixed);
}
const feeRate = (mode, cfg) => (mode === 'partz' ? cfg.feePartz : cfg.feeOwn);

/**
 * Ajusta a divisão para nunca passar do valor líquido.
 * Quem paga a taxa da Asaas é configurável: 'partz' (padrão) desconta da comissão do Partz;
 * 'loja' desconta da parte de quem vende.
 */
function fit(shares, total, fee, cfg) {
  const net = r2(total - fee);
  const out = shares.map(s => ({ ...s }));
  if (cfg.gatewayFeePayer === 'loja') {
    const sum = out.reduce((a, s) => a + s.fixedValue, 0) || 1;
    out.forEach(s => { s.fixedValue = r2(s.fixedValue - fee * (s.fixedValue / sum)); });
  }
  let excess = r2(out.reduce((a, s) => a + s.fixedValue, 0) - net);
  const warnings = [];
  if (excess > 0) {
    warnings.push(`A comissão do Partz não cobre a taxa da Asaas neste pedido; ${excess.toFixed(2)} saem da parte do vendedor.`);
    for (const s of out) { if (excess <= 0) break; const cut = Math.min(s.fixedValue, excess); s.fixedValue = r2(s.fixedValue - cut); excess = r2(excess - cut); }
  }
  const split = out.filter(s => s.fixedValue > 0).map(s => ({ walletId: s.walletId, fixedValue: s.fixedValue }));
  const toSellers = r2(split.reduce((a, s) => a + s.fixedValue, 0));
  return { split, net, partzKeeps: r2(net - toSellers), warnings };
}

/** Pedido comum: uma loja. */
function orderSplit(order, storeWalletId, cfg) {
  const subtotal = r2(order.subtotal), deliveryFee = r2(order.deliveryFee || 0);
  const total = r2(subtotal + deliveryFee);
  const partzFee = order.fee !== undefined ? r2(order.fee) : r2(subtotal * feeRate(order.deliveryMode, cfg));
  const fee = gatewayFee(order.pay, total, cfg);
  const r = fit([{ walletId: storeWalletId, fixedValue: r2(subtotal - partzFee) }], total, fee, cfg);
  return { total, partzFee, gatewayFee: fee, courierOwed: order.deliveryMode === 'partz' ? deliveryFee : 0, ...r };
}

/**
 * Orçamento do mecânico: peças de uma ou mais lojas (preço parceiro) + mão de obra.
 * parts: [{ storeWalletId, amount, deliveryMode, deliveryFee }]
 */
function quoteSplit({ parts, mechanicWalletId, mechanicShare, pay }, cfg) {
  const byWallet = new Map();
  let total = 0, partzFee = 0, courierOwed = 0;
  for (const p of parts) {
    const amount = r2(p.amount), fee = p.fee !== undefined ? r2(p.fee) : r2(amount * feeRate(p.deliveryMode, cfg));
    partzFee = r2(partzFee + fee);
    total = r2(total + amount + (p.deliveryFee || 0));
    if (p.deliveryMode === 'partz') courierOwed = r2(courierOwed + (p.deliveryFee || 0));
    byWallet.set(p.storeWalletId, r2((byWallet.get(p.storeWalletId) || 0) + amount - fee));
  }
  total = r2(total + mechanicShare);
  if (mechanicWalletId) byWallet.set(mechanicWalletId, r2((byWallet.get(mechanicWalletId) || 0) + mechanicShare));
  const fee = gatewayFee(pay, total, cfg);
  const r = fit([...byWallet].map(([walletId, fixedValue]) => ({ walletId, fixedValue })), total, fee, cfg);
  return { total, partzFee, gatewayFee: fee, courierOwed, ...r };
}

module.exports = { r2, gatewayFee, feeRate, orderSplit, quoteSplit };
