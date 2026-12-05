'use strict';
/* Preço e entrega calculados no servidor, com as MESMAS fórmulas do app (app.js → RULES e km).
 * O celular manda só "quais peças e quantas"; quanto custa, quem decide é aqui. */
const { r2, feeRate } = require('./split');

function km(a, b) {
  const R = 6371, toR = x => x * Math.PI / 180;
  const dLat = toR(b.lat - a.lat), dLng = toR(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const hasPos = p => p && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng));
const dist = (a, b) => (hasPos(a) && hasPos(b) ? km({ lat: +a.lat, lng: +a.lng }, { lat: +b.lat, lng: +b.lng }) : 0);
const deliveryFee = (mode, d, cfg) => (mode === 'partz' ? r2(cfg.deliveryBase + cfg.deliveryPerKm * d) : 0);
/* Entrega própria da loja: igual a RULES.storeDelivery / deliveryFeeFor do app (faixas de 1,5 km, raio, frete grátis). */
const STEP = 1.5;
function storeDelivery(s) {
  const d = (s && s.delivery) || {};
  const radiusKm = Math.max(STEP, Math.min(30, +d.radiusKm || 6));
  const n = Math.ceil(radiusKm / STEP - 1e-9);
  const bands = Array.from({ length: n }, (_, i) => { const v = d.bands && d.bands[i]; return v === undefined || v === null || v === '' || !isFinite(+v) ? (d.bands && d.bands.length ? +d.bands[d.bands.length - 1] || 0 : 0) : Math.max(0, r2(+v)); });
  return { radiusKm, bands, freeAbove: Math.max(0, +d.freeAbove || 0) };
}
const canDeliver = (s, d) => !s || s.deliveryMode === 'partz' || d <= storeDelivery(s).radiusKm + 1e-9;
function deliveryFeeFor(s, mode, d, subtotal, cfg) {
  if (mode === 'retirada') return 0;
  if (mode === 'partz') return deliveryFee('partz', d, cfg);
  const c = storeDelivery(s);
  if (c.freeAbove && subtotal >= c.freeAbove) return 0;
  return c.bands[Math.min(c.bands.length - 1, Math.floor(d / STEP))] || 0;
}
const DAY = 86400000;
/* Igual a RULES.platformFee do app: loja nos primeiros promoDays dias depois da aprovação paga só o custo do
   pagamento (PIX ou cartão); depois, taxa normal (+ cardExtra no cartão). */
const inPromo = (store, cfg, t = Date.now()) => !!(store && store.approvedAt && t < store.approvedAt + (cfg.promoDays ?? 50) * DAY);
function platformFee(subtotal, mode, cfg, pay = 'pix', store = null, delivery = 0, t = Date.now()) {
  if (inPromo(store, cfg, t)) return pay === 'cartao' ? r2((subtotal + delivery) * cfg.asaasCardPct + cfg.asaasCardFixed) : r2(cfg.asaasPixFixed);
  return r2(subtotal * (feeRate(mode, cfg) + (pay === 'cartao' ? (cfg.cardExtra ?? 0.01) : 0)));
}
/* Patrocinado: mesma conta do app (adPrice em app.js). */
const AD_REACH = { bairro: 1, regiao: 1.6, cidade: 2.5 }, AD_DISC = { 1: 0, 7: 0.1, 15: 0.2, 30: 0.3 };
function adPrice({ kind, reach, cat, days }, cfg) {
  if (!(reach in AD_REACH) || !(String(days) in AD_DISC) || !['loja', 'produto'].includes(kind)) return null;
  const base = kind === 'produto' ? (cfg.adsProductDay ?? 2) : (cfg.adsStoreDay ?? 4);
  const perDay = base * AD_REACH[reach] * (kind === 'loja' && cat ? 0.6 : 1);
  return r2(perDay * Number(days) * (1 - AD_DISC[days]));
}
const canSeePartnerPrice = u => !!(u && u.role === 'mecanico' && u.approved && !u.blocked);

module.exports = { km, dist, deliveryFee, deliveryFeeFor, canDeliver, storeDelivery, platformFee, inPromo, adPrice, canSeePartnerPrice };
