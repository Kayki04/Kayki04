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
const platformFee = (subtotal, mode, cfg) => r2(subtotal * feeRate(mode, cfg));
const canSeePartnerPrice = u => !!(u && u.role === 'mecanico' && u.approved && !u.blocked);

module.exports = { km, dist, deliveryFee, platformFee, canSeePartnerPrice };
