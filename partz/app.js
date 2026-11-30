/* Partz · a peça certa, em 30 minutos.
 * PWA de arquivo único. Nesta versão os dados ficam no navegador (localStorage + IndexedDB para vídeos)
 * e o pagamento é simulado. As regras de negócio estão em funções puras logo abaixo (RULES) para
 * serem levadas ao servidor quando houver backend. */
'use strict';

/* ============================ CONFIG E REGRAS ============================ */
const CONFIG = {
  PARTZ_WHATSAPP: '5511900000000',   // número do Partz que recebe os pedidos de aprovação
  FEE_RATE: 0.06,                    // taxa da plataforma sobre a venda
  SPONSOR_DAILY: 5,                  // R$ por dia de Patrocinado
  TURBO_MAX_LATE: 3,                 // atrasos em entregas TURBO até perder o selo
  SPONSOR_MIN_RATING: 4.3,           // abaixo disso o Patrocinado fica suspenso
  SPONSOR_LATE_WINDOW_DAYS: 7,       // atraso nesses dias suspende o Patrocinado
  COURIER_RADIUS_KM: 5,              // raio em que o motoboy vê entregas
  DELIVERY_BASE: 6.9,                // taxa de entrega Partz: base + por km
  DELIVERY_PER_KM: 1.5,
  CENTER: { lat: -23.5614, lng: -46.6559, label: 'Av. Paulista, 1578 · Bela Vista' }
};
const TIERS = {
  turbo:  { label: 'TURBO',  min: 30, eta: '30 min', cls: 't-turbo' },
  rapido: { label: 'RÁPIDO', min: 45, eta: '45 min', cls: 't-rapido' },
  normal: { label: 'NORMAL', min: 90, eta: '1h30',   cls: 't-normal' }
};
const TIER_ORDER = ['turbo', 'rapido', 'normal'];
const CATS = ['Freios', 'Motor', 'Filtros', 'Suspensão', 'Elétrica', 'Iluminação', 'Estética', 'Acessórios'];
const CARS = {
  Chevrolet: ['Onix', 'Prisma', 'Tracker', 'S10', 'Celta'],
  Volkswagen: ['Gol', 'Polo', 'T-Cross', 'Saveiro', 'Fox'],
  Fiat: ['Argo', 'Mobi', 'Strada', 'Toro', 'Uno'],
  Hyundai: ['HB20', 'Creta'],
  Toyota: ['Corolla', 'Hilux', 'Yaris'],
  Honda: ['Civic', 'Fit', 'HR-V', 'City'],
  Renault: ['Kwid', 'Sandero', 'Duster'],
  Ford: ['Ka', 'Ranger', 'EcoSport']
};
/* Consulta de placa de demonstração. Em produção: API de consulta veicular. */
const PLATES = {
  BRA2E19: { brand: 'Chevrolet', model: 'Onix', year: 2019 },
  RIO4A21: { brand: 'Hyundai', model: 'HB20', year: 2021 },
  GOL1B16: { brand: 'Volkswagen', model: 'Gol', year: 2016 },
  FIA9C22: { brand: 'Fiat', model: 'Strada', year: 2022 },
  CRL3D20: { brand: 'Toyota', model: 'Corolla', year: 2020 }
};
const STATUS = {
  novo: 'Pedido novo', preparando: 'Loja separando a peça', aguardando_motoboy: 'Procurando motoboy',
  motoboy_a_caminho: 'Motoboy indo à loja', em_rota: 'Saiu para entrega', entregue: 'Entregue', recusado: 'Recusado pela loja'
};
const DAY = 86400000;

const RULES = {
  /* Cliente final NUNCA vê o preço de mecânico: só mecânico aprovado recebe priceMec. */
  canSeePartnerPrice: u => !!(u && u.role === 'mecanico' && u.approved),
  priceFor: (p, u) => RULES.canSeePartnerPrice(u) ? p.priceMec : p.priceCli,
  platformFee: subtotal => round2(subtotal * CONFIG.FEE_RATE),
  deliveryFee: (mode, distKm) => mode === 'partz' ? round2(CONFIG.DELIVERY_BASE + CONFIG.DELIVERY_PER_KM * distKm) : 0,
  effectiveTier: (p, s) => (p.tier === 'turbo' && s && s.turboLost) ? 'rapido' : p.tier,
  slowestTier: tiers => tiers.reduce((a, t) => TIER_ORDER.indexOf(t) > TIER_ORDER.indexOf(a) ? t : a, 'turbo'),
  rating: s => s.ratingCount ? s.ratingSum / s.ratingCount : 0,
  sponsorStatus(s, t = Date.now()) {
    if (!s.sponsorUntil || s.sponsorUntil < t) return { active: false, eligible: false, reason: 'Sem plano ativo' };
    const r = RULES.rating(s);
    if (r < CONFIG.SPONSOR_MIN_RATING) return { active: true, eligible: false, reason: `Avaliação ${fmtRating(r)} abaixo de ${fmtRating(CONFIG.SPONSOR_MIN_RATING)}` };
    const recentLate = (s.lateLog || []).filter(x => x > t - CONFIG.SPONSOR_LATE_WINDOW_DAYS * DAY).length;
    if (recentLate) return { active: true, eligible: false, reason: `${recentLate} entrega(s) atrasada(s) nos últimos ${CONFIG.SPONSOR_LATE_WINDOW_DAYS} dias` };
    return { active: true, eligible: true, reason: '' };
  },
  /* Registra a entrega e aplica a regra do TURBO (3 atrasos = perde o selo). */
  applyDelivery(order, store, t = Date.now()) {
    order.deliveredAt = t;
    order.late = (t - order.createdAt) > order.promisedMin * 60000;
    if (order.late) {
      store.lateLog = (store.lateLog || []).concat(t);
      if (order.tier === 'turbo') {
        store.turboLate = (store.turboLate || 0) + 1;
        if (store.turboLate >= CONFIG.TURBO_MAX_LATE) store.turboLost = true;
      }
    }
    return order;
  },
  /* Ordem da busca: Patrocinado elegível em 1º, depois loja mais perto, depois avaliação. */
  sortOffers(offers) {
    return offers.sort((a, b) => (b.sponsored - a.sponsored) || (b.inStock - a.inStock) || (a.dist - b.dist) || (b.rating - a.rating));
  },
  compatible(p, car) {
    if (!car) return true;
    if (p.universal) return true;
    return (p.compat || []).some(c => c.brand === car.brand && c.model === car.model && (!car.year || (car.year >= c.from && car.year <= c.to)));
  }
};

/* ============================ UTILITÁRIOS ============================ */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const round2 = v => Math.round(v * 100) / 100;
const brl = v => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtRating = r => r.toFixed(1).replace('.', ',');
const fmtKm = d => d < 1 ? Math.round(d * 1000) + ' m' : d.toFixed(1).replace('.', ',') + ' km';
const now = () => Date.now();
const uid = p => p + Math.random().toString(36).slice(2, 8) + now().toString(36).slice(-3);
const onlyDigits = s => String(s || '').replace(/\D/g, '');
const normPlate = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7);
const validPlate = s => /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(s);
const fmtPlate = s => s.length === 7 && /^[A-Z]{3}[0-9]{4}$/.test(s) ? s.slice(0, 3) + '-' + s.slice(3) : s;
const time = t => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const dateShort = t => new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
function km(a, b) {
  const R = 6371, toR = x => x * Math.PI / 180;
  const dLat = toR(b.lat - a.lat), dLng = toR(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function validCPF(v) {
  const c = onlyDigits(v); if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  for (const n of [9, 10]) { let s = 0; for (let i = 0; i < n; i++) s += +c[i] * (n + 1 - i); if (((s * 10) % 11) % 10 !== +c[n]) return false; }
  return true;
}
function validCNPJ(v) {
  const c = onlyDigits(v); if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false;
  const calc = n => { const w = n === 12 ? [5,4,3,2,9,8,7,6,5,4,3,2] : [6,5,4,3,2,9,8,7,6,5,4,3,2]; let s = 0; for (let i = 0; i < n; i++) s += +c[i] * w[i]; const r = s % 11; return r < 2 ? 0 : 11 - r; };
  return calc(12) === +c[12] && calc(13) === +c[13];
}
const maskCPF = v => onlyDigits(v).slice(0, 11).replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
const maskCNPJ = v => onlyDigits(v).slice(0, 14).replace(/(\d{2})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1/$2').replace(/(\d{4})(\d{1,2})$/, '$1-$2');
const maskDoc = v => onlyDigits(v).length > 11 ? maskCNPJ(v) : maskCPF(v);
const maskPhone = v => { const d = onlyDigits(v).slice(0, 11); return d.length > 10 ? d.replace(/(\d{2})(\d{5})(\d{0,4})/, '($1) $2-$3') : d.replace(/(\d{2})(\d{4})(\d{0,4})/, '($1) $2-$3').replace(/[-( )]+$/, ''); };
const waNumber = v => { const d = onlyDigits(v); return d.startsWith('55') ? d : '55' + d; };
const waLink = (num, text) => `https://wa.me/${num ? waNumber(num) : ''}?text=${encodeURIComponent(text)}`;
const appUrl = hash => location.href.split('#')[0] + '#' + hash;

const safe = {
  get(k, s = localStorage) { try { return s.getItem(k); } catch (e) { return null; } },
  set(k, v, s = localStorage) { try { s.setItem(k, v); return true; } catch (e) { return false; } },
  del(k, s = localStorage) { try { s.removeItem(k); } catch (e) {} }
};
let SS; try { SS = window.sessionStorage; } catch (e) { SS = null; }

/* ============================ ÍCONES ============================ */
const I = {
  bolt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 1L3 14h7.5L9 23l11-14h-7.5z"/></svg>',
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  play: '<rect x="4" y="2.5" width="16" height="19" rx="3"/><path d="M10 8.5v7l6-3.5z"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  store: '<path d="M4 9l1.5-5h13L20 9"/><path d="M4 9h16v1.5a3 3 0 0 1-5.3 2 3 3 0 0 1-5.4 0A3 3 0 0 1 4 10.5z"/><path d="M5 13v8h14v-8M10 21v-4h4v4"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0 5 5L11 20a2.1 2.1 0 0 1-3-3l8.7-8.7a4 4 0 0 0-2-2z"/><path d="M14.7 6.3L17 4"/>',
  bike: '<circle cx="5.5" cy="17" r="3"/><circle cx="18.5" cy="17" r="3"/><path d="M5.5 17l4-7h5.5l3.5 7M9.5 10L8 7H5.5M15 10l1.5-4H19"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  cart: '<path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h9.2a1 1 0 0 0 1-.8L20 8H6.2"/><circle cx="9" cy="20" r="1.5"/><circle cx="17" cy="20" r="1.5"/>',
  pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  chev: '<path d="M9 5l7 7-7 7"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  heart: '<path d="M12 20s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 5.8-8 11-8 11z"/>',
  share: '<path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M12 3v12M7 8l5-5 5 5"/>',
  sound: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  mute: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l5 6M22 9l-5 6"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  warn: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>',
  chat: '<path d="M4 20l1.5-4A8 8 0 1 1 9 19.4z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  pix: '<path d="M12 2l4 4-4 4-4-4zM12 14l4 4-4 4-4-4zM2 12l4-4 4 4-4 4zM14 12l4-4 4 4-4 4z"/>',
  card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>'
};
const ico = (n, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;

/* ============================ DADOS DE DEMONSTRAÇÃO ============================ */
function seed() {
  const t = now();
  const st = (id, name, cnpj, address, wa, lat, lng, rating, count, extra = {}) => ({
    id, name, cnpj, address, whatsapp: wa, lat, lng, ratingSum: rating * count, ratingCount: count, approved: true,
    deliveryMode: 'partz', sponsorUntil: 0, turboLate: 0, turboLost: false, lateLog: [], open: true, createdAt: t - 60 * DAY, ...extra
  });
  const stores = [
    st('s1', 'Auto Peças Paulista', '11.222.333/0001-81', 'Rua Augusta, 1200 · Consolação', '11911110001', -23.5629, -46.6544, 4.8, 312, { sponsorUntil: t + 12 * DAY }),
    st('s2', 'Center Freios Bela Vista', '22.333.444/0001-05', 'Rua Treze de Maio, 410 · Bela Vista', '11911110002', -23.5560, -46.6440, 4.6, 189, { deliveryMode: 'propria' }),
    st('s3', 'Mega Parts Pinheiros', '33.444.555/0001-36', 'Rua dos Pinheiros, 870 · Pinheiros', '11911110003', -23.5660, -46.6870, 4.9, 540, { turboLate: 2 }),
    st('s4', 'Rei do Filtro Vila Mariana', '44.555.666/0001-60', 'Rua Domingos de Morais, 2100 · Vila Mariana', '11911110004', -23.5880, -46.6380, 4.1, 77, { sponsorUntil: t + 5 * DAY }),
    st('s5', 'Brilho Auto Estética', '55.666.777/0001-95', 'Av. Ibirapuera, 2300 · Moema', '11911110005', -23.6010, -46.6650, 4.7, 241),
    st('s6', 'Auto Elétrica Consolação', '66.777.888/0001-20', 'Rua da Consolação, 2550 · Consolação', '11911110006', -23.5530, -46.6600, 4.5, 133, { deliveryMode: 'propria' }),
    st('s7', 'Turbo Peças Liberdade', '77.888.999/0001-54', 'Rua Galvão Bueno, 300 · Liberdade', '11911110007', -23.5580, -46.6350, 0, 0, { approved: false, createdAt: t - 2 * 3600000 })
  ];
  const C = (brand, model, from, to) => ({ brand, model, from, to });
  const pr = (id, storeId, name, cat, icon, hue, compat, priceMec, priceCli, tier, extra = {}) => ({
    id, storeId, name, cat, icon, hue, compat: compat === 'U' ? [] : compat, universal: compat === 'U', priceMec, priceCli,
    inStock: true, tier, sponsored: false, photo: '', createdAt: t - 20 * DAY, ...extra
  });
  const products = [
    pr('p1', 's1', 'Pastilha de freio dianteira Cobreq', 'Freios', '🛞', 8, [C('Chevrolet', 'Onix', 2013, 2025), C('Chevrolet', 'Prisma', 2013, 2020)], 98, 139, 'turbo', { sponsored: true }),
    pr('p2', 's2', 'Pastilha de freio dianteira Fras-le', 'Freios', '🛞', 12, [C('Chevrolet', 'Onix', 2013, 2025), C('Chevrolet', 'Prisma', 2013, 2020)], 105, 145, 'rapido'),
    pr('p3', 's3', 'Pastilha de freio dianteira Bosch', 'Freios', '🛞', 200, [C('Chevrolet', 'Onix', 2016, 2025)], 112, 155, 'turbo'),
    pr('p4', 's1', 'Filtro de óleo Tecfil PSL55', 'Filtros', '🛢️', 40, [C('Chevrolet', 'Onix', 2013, 2025), C('Chevrolet', 'Prisma', 2013, 2020), C('Chevrolet', 'Tracker', 2017, 2025)], 18, 29, 'turbo'),
    pr('p5', 's4', 'Filtro de óleo Mann W712', 'Filtros', '🛢️', 30, [C('Chevrolet', 'Onix', 2013, 2025), C('Volkswagen', 'Gol', 2008, 2023), C('Hyundai', 'HB20', 2013, 2025)], 21, 33, 'normal', { sponsored: true }),
    pr('p6', 's3', 'Kit embreagem LUK', 'Motor', '⚙️', 220, [C('Volkswagen', 'Gol', 2008, 2023), C('Volkswagen', 'Saveiro', 2009, 2023)], 420, 560, 'normal'),
    pr('p7', 's1', 'Amortecedor dianteiro Cofap (par)', 'Suspensão', '🔩', 260, [C('Hyundai', 'HB20', 2013, 2025)], 380, 499, 'rapido'),
    pr('p8', 's2', 'Disco de freio dianteiro Fremax (par)', 'Freios', '💿', 190, [C('Volkswagen', 'Gol', 2008, 2023), C('Volkswagen', 'Polo', 2018, 2025)], 150, 210, 'rapido'),
    pr('p9', 's6', 'Bateria Moura 60Ah', 'Elétrica', '🔋', 130, 'U', 450, 589, 'turbo'),
    pr('p10', 's6', 'Lâmpada LED H4 6000K (par)', 'Iluminação', '💡', 50, 'U', 89, 139, 'turbo'),
    pr('p11', 's5', 'Cera de carnaúba 300 g', 'Estética', '✨', 35, 'U', 38, 59, 'rapido'),
    pr('p12', 's5', 'Aromatizante Carro Novo', 'Acessórios', '🌲', 110, 'U', 9, 19, 'turbo'),
    pr('p13', 's5', 'Kit limpeza de banco (espuma + escova)', 'Estética', '🧽', 280, 'U', 45, 79, 'rapido'),
    pr('p14', 's3', 'Velas de ignição NGK (jogo com 4)', 'Motor', '⚡', 20, [C('Chevrolet', 'Onix', 2013, 2025), C('Hyundai', 'HB20', 2013, 2025), C('Fiat', 'Argo', 2017, 2025)], 76, 112, 'turbo'),
    pr('p15', 's1', 'Óleo 5W30 sintético 1 L', 'Motor', '🛢️', 45, 'U', 32, 46, 'turbo'),
    pr('p16', 's4', 'Correia dentada Gates', 'Motor', '➰', 300, [C('Fiat', 'Strada', 2017, 2025), C('Fiat', 'Argo', 2017, 2025)], 85, 129, 'normal', { inStock: false }),
    pr('p17', 's2', 'Pastilha de freio dianteira Cobreq', 'Freios', '🛞', 15, [C('Toyota', 'Corolla', 2015, 2025)], 130, 179, 'rapido'),
    pr('p18', 's3', 'Filtro de ar do motor Tecfil', 'Filtros', '🌀', 170, [C('Toyota', 'Corolla', 2015, 2025), C('Fiat', 'Strada', 2020, 2025)], 45, 69, 'turbo'),
    pr('p19', 's1', 'Pastilha de freio dianteira Cobreq', 'Freios', '🛞', 8, [C('Fiat', 'Strada', 2020, 2025), C('Fiat', 'Argo', 2017, 2025)], 92, 132, 'turbo'),
    pr('p20', 's6', 'Palheta limpador Bosch Aerofit (par)', 'Acessórios', '🌧️', 210, 'U', 42, 69, 'turbo')
  ];
  const users = [
    { id: 'u_admin', role: 'admin', name: 'Equipe Partz', approved: true, createdAt: t - 90 * DAY },
    { id: 'u_cli', role: 'cliente', name: 'Ana Souza', cpf: '529.982.247-25', whatsapp: '(11) 98888-1001', plate: 'BRA2E19', approved: true, createdAt: t - 30 * DAY },
    { id: 'u_mec', role: 'mecanico', name: 'Carlos Mendes', doc: '11.444.777/0001-61', workshop: 'Oficina do Carlão', address: 'Rua Frei Caneca, 900 · Consolação', lat: -23.5570, lng: -46.6520, whatsapp: '(11) 97777-2002', approved: true, createdAt: t - 40 * DAY },
    { id: 'u_mec2', role: 'mecanico', name: 'Juliano Freitas', doc: '390.533.447-05', workshop: 'JF Motors', address: 'Rua Vergueiro, 1500', whatsapp: '(11) 97777-3003', facade: '', approved: false, createdAt: t - 5 * 3600000 },
    { id: 'u_loj1', role: 'lojista', name: 'Marcos (Auto Peças Paulista)', storeId: 's1', approved: true, createdAt: t - 60 * DAY },
    { id: 'u_loj3', role: 'lojista', name: 'Paula (Mega Parts)', storeId: 's3', approved: true, createdAt: t - 60 * DAY },
    { id: 'u_loj7', role: 'lojista', name: 'Turbo Peças Liberdade', storeId: 's7', approved: false, createdAt: t - 2 * 3600000 },
    { id: 'u_moto', role: 'motoboy', name: 'Rafa Lima', cpf: '153.509.460-56', whatsapp: '(11) 96666-4004', pix: 'rafa.lima@email.com', bikePlate: 'MTB4E12', lat: -23.5600, lng: -46.6520, online: true, approved: true, createdAt: t - 20 * DAY },
    { id: 'u_moto2', role: 'motoboy', name: 'Diego Alves', cpf: '286.255.878-87', whatsapp: '(11) 96666-5005', pix: '11966665005', bikePlate: 'DGA2C33', approved: false, createdAt: t - 3600000 }
  ];
  const addrCli = { label: 'Rua Haddock Lobo, 595 · Cerqueira César', lat: -23.5605, lng: -46.6640 };
  const mk = (seq, buyer, storeId, items, mode, status, ago, extra = {}) => {
    const s = stores.find(x => x.id === storeId);
    const subtotal = items.reduce((a, i) => a + i.unit * i.qty, 0);
    const address = extra.address || addrCli;
    const dist = km(s, address);
    const tier = RULES.slowestTier(items.map(i => products.find(p => p.id === i.pid).tier));
    const created = t - ago * 60000;
    return {
      id: 'o' + seq, code: '#' + seq, buyerId: buyer.id, buyerName: buyer.role === 'mecanico' ? buyer.workshop : buyer.name, buyerRole: buyer.role,
      buyerPhone: buyer.whatsapp, storeId, items, subtotal, deliveryMode: mode, deliveryFee: RULES.deliveryFee(mode, dist), dist,
      fee: RULES.platformFee(subtotal), pay: 'pix', status, createdAt: created, promisedMin: TIERS[tier].min, tier, address,
      courierId: null, history: [{ s: 'novo', t: created }], late: false, rated: 0, ...extra,
      total: round2(subtotal + RULES.deliveryFee(mode, dist))
    };
  };
  const [cli, mec, moto] = [users[1], users[2], users[7]];
  const it = (pid, qty, mecPrice) => { const p = products.find(x => x.id === pid); return { pid, name: p.name, qty, unit: mecPrice ? p.priceMec : p.priceCli, icon: p.icon, hue: p.hue }; };
  const orders = [
    mk(1038, cli, 's1', [it('p4', 1), it('p15', 4)], 'partz', 'entregue', 60 * 26, { deliveredAt: t - 60 * 26 * 60000 + 24 * 60000, courierId: 'u_moto', rated: 5 }),
    mk(1039, mec, 's3', [it('p14', 1, true)], 'partz', 'entregue', 60 * 5, { address: { label: mec.address, lat: mec.lat, lng: mec.lng }, deliveredAt: t - 60 * 5 * 60000 + 27 * 60000, courierId: 'u_moto' }),
    mk(1040, cli, 's6', [it('p10', 1)], 'propria', 'entregue', 60 * 3, { deliveredAt: t - 60 * 3 * 60000 + 22 * 60000 }),
    mk(1041, mec, 's3', [it('p3', 1, true)], 'partz', 'aguardando_motoboy', 9, { address: { label: mec.address, lat: mec.lat, lng: mec.lng } }),
    mk(1042, cli, 's1', [it('p1', 1)], 'partz', 'novo', 1)
  ];
  orders[3].history.push({ s: 'preparando', t: t - 7 * 60000 }, { s: 'aguardando_motoboy', t: t - 2 * 60000 });
  const videos = [
    { id: 'v1', authorId: 'u_loj_s5', storeId: 's5', authorName: 'Brilho Auto Estética', productId: 'p13', hook: 'Banco <em>encardido</em>? 60 segundos.', caption: 'Espuma ativa + escova macia. Sem molhar a espuma do banco. Funciona em tecido e couro.', likes: 1840, hue: 280, icon: '🧽', createdAt: t - 2 * DAY },
    { id: 'v2', authorId: 'u_loj_s6', storeId: 's6', authorName: 'Auto Elétrica Consolação', productId: 'p10', hook: 'Farol <em>amarelado</em> nunca mais', caption: 'LED H4 6000K, encaixe direto, sem mexer na fiação. Antes e depois na rua escura.', likes: 3210, hue: 210, icon: '💡', createdAt: t - DAY },
    { id: 'v3', authorId: 'u_mec', mechanicId: 'u_mec', authorName: 'Oficina do Carlão', productId: 'p11', hook: 'Brilho de <em>espelho</em> com cera', caption: 'Dica do Carlão: aplica na sombra, círculos pequenos, tira com microfibra seca.', likes: 920, hue: 30, icon: '✨', createdAt: t - 3 * DAY },
    { id: 'v4', authorId: 'u_loj_s5', storeId: 's5', authorName: 'Brilho Auto Estética', productId: 'p12', hook: 'Cheirinho de <em>carro novo</em>', caption: 'O mais pedido da loja. Dura 45 dias. Chega em 30 minutos.', likes: 4475, hue: 120, icon: '🌲', createdAt: t - 4 * DAY },
    { id: 'v5', authorId: 'u_loj_s6', storeId: 's6', authorName: 'Auto Elétrica Consolação', productId: 'p9', hook: 'Carro <em>não pega</em>? A gente leva.', caption: 'Bateria Moura 60Ah com troca na hora. Leva a velha pra descarte correto.', likes: 610, hue: 0, icon: '🔋', createdAt: t - 5 * DAY }
  ];
  const quotes = [
    { id: 'q1', mechanicId: 'u_mec', clientName: 'Roberto Lima', clientPhone: '(11) 95555-6006', plate: 'RIO4A21', car: PLATES.RIO4A21, service: 'Troca dos amortecedores dianteiros e alinhamento',
      items: [{ pid: 'p7', qty: 1 }], labor: 220, delivery: [{ storeId: 's1', fee: RULES.deliveryFee('partz', km(stores[0], users[2])) }], status: 'pago', createdAt: t - 2 * DAY, paidAt: t - 2 * DAY + 3600000 }
  ];
  quotes[0].partsCost = 380; quotes[0].total = round2(380 + 220 + quotes[0].delivery[0].fee);
  return { v: 1, seq: 1043, stores, products, users, orders, videos, quotes, sponsorBuys: [{ storeId: 's1', days: 15, value: 75, t: t - 3 * DAY }, { storeId: 's4', days: 7, value: 35, t: t - 2 * DAY }], likes: {}, created: t };
}

/* ============================ CATÁLOGO (fixo + adicionado pelos usuários) ============================ */
const normTxt = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const sortPt = a => a.slice().sort((x, y) => x.localeCompare(y, 'pt-BR'));
const cleanName = s => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s === s.toLowerCase() ? s.replace(/(^|[\s-])\S/g, m => m.toUpperCase()) : s; };
const carBrands = () => sortPt([...new Set([...Object.keys(CARS), ...DB.extra.brands])]);
const carModels = b => b ? sortPt([...new Set([...(CARS[b] || []), ...(DB.extra.models[b] || [])])]) : [];
const allCats = () => [...CATS, ...DB.extra.cats.filter(c => !CATS.includes(c))];
const lookupPlate = p => (p && (PLATES[p] || (DB.plates || {})[p])) || null;

/* ============================ ESTADO ============================ */
const KEY = 'partz:db:v1';
let DB = loadDB();
function loadDB() { let d = null; const raw = safe.get(KEY); if (raw) { try { d = JSON.parse(raw); } catch (e) {} } return migrate(d || seed()); }
function migrate(d) { d.extra = d.extra || {}; d.extra.brands = d.extra.brands || []; d.extra.models = d.extra.models || {}; d.extra.cats = d.extra.cats || []; d.plates = d.plates || {}; return d; }
let bc = null; try { bc = new BroadcastChannel('partz'); } catch (e) {}
function save() { DB.rev = (DB.rev || 0) + 1; safe.set(KEY, JSON.stringify(DB)); try { bc && bc.postMessage({ t: 'db' }); } catch (e) {} checkAlerts(); }

let meId = (SS && safe.get('partz:me', SS)) || safe.get('partz:me');
function setMe(id) { meId = id; if (id) { SS && safe.set('partz:me', id, SS); safe.set('partz:me', id); } else { SS && safe.del('partz:me', SS); safe.del('partz:me'); } }
const me = () => DB.users.find(u => u.id === meId) || null;
const storeById = id => DB.stores.find(s => s.id === id);
const productById = id => DB.products.find(p => p.id === id);
const userById = id => DB.users.find(u => u.id === id);
const myStore = () => { const u = me(); return u && u.role === 'lojista' ? storeById(u.storeId) : null; };

const ui = {
  car: null, q: '', cat: '', lojaTab: 'pedidos', adminTab: 'aprovacoes', payMethod: 'pix', cart: loadCart(),
  address: JSON.parse(safe.get('partz:addr') || 'null') || { ...CONFIG.CENTER },
  quote: null, alerted: new Set(), muted: true, installEvt: null
};
function loadCart() { try { return JSON.parse(safe.get('partz:cart') || '[]'); } catch (e) { return []; } }
function saveCart() { safe.set('partz:cart', JSON.stringify(ui.cart)); }
(function initCar() { const u = me(); if (u && u.plate && lookupPlate(u.plate)) ui.car = { plate: u.plate, ...lookupPlate(u.plate) }; })();

/* ============================ ALERTAS (som de PEDIDO NOVO) ============================ */
let actx = null;
function unlockAudio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) {} }
document.addEventListener('pointerdown', unlockAudio, { once: true });
function ding(strong = true) {
  try {
    unlockAudio(); if (!actx) return;
    const t0 = actx.currentTime, notes = strong ? [880, 1175, 1568, 880, 1175, 1568] : [988, 1319];
    notes.forEach((f, i) => {
      const dt = i * 0.17 + (i >= 3 ? 0.25 : 0), o = actx.createOscillator(), g = actx.createGain();
      o.type = 'square'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + dt); g.gain.exponentialRampToValueAtTime(0.2, t0 + dt + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.15);
      o.connect(g).connect(actx.destination); o.start(t0 + dt); o.stop(t0 + dt + 0.17);
    });
  } catch (e) {}
  try { navigator.vibrate && navigator.vibrate(strong ? [250, 120, 250, 120, 400] : [150]); } catch (e) {}
}
function sysNotify(title, body) {
  try { if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, icon: 'icon-192.png', tag: 'partz' }); } catch (e) {}
}
function checkAlerts() {
  const u = me(); if (!u) return;
  if (u.role === 'lojista') {
    const fresh = DB.orders.filter(o => o.storeId === u.storeId && o.status === 'novo' && !ui.alerted.has(o.id));
    if (fresh.length) {
      fresh.forEach(o => ui.alerted.add(o.id));
      ding(true);
      toast(`${ico('bell')} PEDIDO NOVO · ${fresh[0].code} · ${brl(fresh[0].subtotal)}`, 'alert', 6000);
      sysNotify('PEDIDO NOVO no Partz', `${fresh[0].code} · ${fresh[0].items.map(i => i.name).join(', ')}`);
    }
  }
  if (u.role === 'motoboy' && u.approved && u.online) {
    const fresh = availableRuns(u).filter(o => !ui.alerted.has(o.id));
    if (fresh.length) { fresh.forEach(o => ui.alerted.add(o.id)); ding(false); toast(`${ico('bike')} Entrega disponível: ${brl(fresh[0].deliveryFee)}`, '', 4000); }
  }
}

/* ============================ UI BÁSICA ============================ */
function toast(html, kind = '', ms = 2800) {
  const el = document.createElement('div'); el.className = 'toast ' + kind; el.innerHTML = html;
  $('#toasts').appendChild(el); setTimeout(() => el.remove(), ms);
}
function modal(html) { $('#modal').innerHTML = html ? `<div class="modal-bg" data-act="modal-close"><div class="modal" role="dialog" aria-modal="true" data-stop>${html}</div></div>` : ''; }
function go(hash) { if (location.hash.slice(1) === hash) render(); else location.hash = hash; }
function copyText(text) {
  const done = () => toast(`${ico('check')} Copiado`);
  try { navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text)); } catch (e) { fallbackCopy(text); }
}
function fallbackCopy(text) { modal(`<h3>Copie o texto</h3><textarea class="input" id="copy-fallback" readonly rows="4">${esc(text)}</textarea><button class="btn block" data-act="modal-close">Fechar</button>`); const ta = $('#copy-fallback'); ta && ta.select(); }

const tierBadge = t => `<span class="tier ${TIERS[t].cls}">${t === 'turbo' ? I.bolt : ''}${TIERS[t].label} · ${TIERS[t].eta}</span>`;
const stars = s => s.ratingCount ? `<span class="stars">★ ${fmtRating(RULES.rating(s))}</span>` : '<span class="pill neutral">Nova</span>';
const photo = (p, cls = '') => p.photo ? `<img class="ph ${cls}" src="${esc(p.photo)}" alt="">` : `<div class="ph ph-art ${cls}" style="--h:${p.hue || 40}" aria-hidden="true"><span>${p.icon || '🔧'}</span></div>`;
const plateTag = (p, sm = true) => p ? `<span class="plate ${sm ? 'sm' : ''}"><b>${esc(fmtPlate(p))}</b></span>` : '';
const carName = c => c ? `${c.brand} ${c.model}${c.year ? ' ' + c.year : ''}` : '';
const backBtn = (to, label = 'Voltar') => `<button class="back" data-go="${to}">${ico('back')} ${label}</button>`;
const initials = n => String(n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const demoFlag = '<span class="demo-flag">Modo demonstração</span>';
function priceBlock(p, u) {
  if (RULES.canSeePartnerPrice(u)) return `<div class="price-mec"><span class="who">Preço parceiro</span><span class="price num">${brl(p.priceMec)}</span><span class="tiny muted num">Cliente paga ${brl(p.priceCli)}</span></div>`;
  return `<span class="price num">${brl(p.priceCli)}</span>`;
}

/* ============================ ESCOLHA COM BUSCA + ADICIONAR ============================ */
function productOptions() {
  const u = me();
  const list = u && u.role === 'lojista' ? DB.products.filter(p => p.storeId === u.storeId) : DB.products.filter(p => (storeById(p.storeId) || {}).approved);
  return list.map(p => ({ v: p.id, l: p.name, sub: storeById(p.storeId).name }));
}
const COMBO = {
  brand:   { title: 'Marca do carro', add: 'nova marca', opts: () => carBrands().map(v => ({ v, l: v })) },
  model:   { title: 'Modelo', add: 'novo modelo', needsParent: 'Escolha a marca primeiro.', opts: p => carModels(p).map(v => ({ v, l: v })) },
  cat:     { title: 'Categoria', add: 'nova categoria', opts: () => allCats().map(v => ({ v, l: v })) },
  product: { title: 'Produto', opts: productOptions, link: () => (me() || {}).role === 'lojista' ? ['loja-produto-novo', 'Cadastrar nova peça'] : null }
};
function combo({ id, name = '', value = '', label = '', kind, parent = '', placeholder = 'Escolher', bind = '' }) {
  return `<span class="combo"><input type="hidden" id="${id}" ${name ? `name="${name}"` : ''} value="${esc(value)}" ${bind ? `data-bind="${bind}" data-rerender` : ''}>` +
    `<button type="button" class="input combo-btn" data-act="combo-open" data-for="${id}" data-kind="${kind}" ${parent ? `data-parent="${parent}"` : ''} data-ph="${esc(placeholder)}" aria-haspopup="dialog">` +
    `<span class="${value ? '' : 'ph-txt'}">${esc(label || value || placeholder)}</span>${ico('chev')}</button></span>`;
}
function setComboValue(id, v, l) {
  const h = document.getElementById(id); if (!h) return;
  const changed = h.value !== v; h.value = v;
  const btn = $(`[data-for="${id}"]`);
  if (btn) { const sp = btn.querySelector('span'); sp.textContent = l || v || btn.dataset.ph; sp.className = v ? '' : 'ph-txt'; }
  if (changed) $$(`[data-parent="${id}"]`).forEach(b => setComboValue(b.dataset.for, '', ''));
  h.dispatchEvent(new Event('input', { bubbles: true }));
}
function comboFill(q) {
  const c = ui.combo, k = COMBO[c.kind], nq = normTxt(q), list = $('#combo-list'); if (!list) return;
  const opts = k.opts(c.parent), cur = (document.getElementById(c.forId) || {}).value;
  const shown = nq ? opts.filter(o => normTxt(o.l + ' ' + (o.sub || '')).includes(nq)) : opts;
  const exact = opts.some(o => normTxt(o.l) === nq);
  let h = shown.map(o => `<button type="button" class="opt ${o.v === cur ? 'on' : ''}" role="option" aria-selected="${o.v === cur}" data-act="combo-pick" data-v="${esc(o.v)}" data-l="${esc(o.l)}"><span class="grow">${esc(o.l)}${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</span>${o.v === cur ? ico('check') : ''}</button>`).join('');
  if (!shown.length) h += `<p class="small muted" style="padding:10px 4px">Nada encontrado${q.trim() ? ` para “${esc(q.trim())}”` : ''}.</p>`;
  if (k.add) {
    if (nq && !exact) h += `<button type="button" class="opt add" data-act="combo-add" data-v="${esc(cleanName(q))}">${ico('plus')}<span class="grow">Adicionar “${esc(cleanName(q))}” como ${k.add}${c.parent ? ` da ${esc(c.parent)}` : ''}</span></button>`;
    else if (!nq) h += `<p class="small muted" style="padding:10px 4px">Não achou? Digite o nome na busca para adicionar.</p>`;
  }
  const link = k.link && k.link(); if (link) h += `<a class="opt add" href="#${link[0]}">${ico('plus')}<span class="grow">${link[1]}</span></a>`;
  list.innerHTML = h;
}
function comboAdd(name) {
  const c = ui.combo; name = cleanName(name); if (!name) return;
  if (c.kind === 'brand' && /^[a-z]{2,3}$/i.test(name)) name = name.toUpperCase();
  const exists = arr => arr.find(x => normTxt(x) === normTxt(name));
  if (c.kind === 'brand') { const e = exists(carBrands()); if (e) name = e; else DB.extra.brands.push(name); }
  if (c.kind === 'model') { const e = exists(carModels(c.parent)); if (e) name = e; else (DB.extra.models[c.parent] = DB.extra.models[c.parent] || []).push(name); }
  if (c.kind === 'cat') { const e = exists(allCats()); if (e) name = e; else DB.extra.cats.push(name); }
  save(); modal(''); setComboValue(c.forId, name, name); toast(`${ico('check')} “${esc(name)}” adicionado`);
}

/* ============================ BUSCA ============================ */
function offersFor({ car, q, cat, onlyStore } = {}) {
  const u = me(), qn = (q || '').trim().toLowerCase();
  const out = [];
  for (const p of DB.products) {
    const s = storeById(p.storeId);
    if (!s || !s.approved || (onlyStore && s.id !== onlyStore)) continue;
    if (cat && p.cat !== cat) continue;
    if (qn && !(p.name.toLowerCase().includes(qn) || p.cat.toLowerCase().includes(qn) || s.name.toLowerCase().includes(qn))) continue;
    if (!RULES.compatible(p, car)) continue;
    const sp = RULES.sponsorStatus(s);
    out.push({ p, s, dist: km(ui.address, s), rating: RULES.rating(s), inStock: p.inStock ? 1 : 0, sponsored: (p.sponsored && sp.eligible) ? 1 : 0, tier: RULES.effectiveTier(p, s), price: RULES.priceFor(p, u) });
  }
  return RULES.sortOffers(out);
}
function offerCard(o) {
  const u = me();
  return `<a class="offer ${o.sponsored ? 'sponsored' : ''} ${o.inStock ? '' : 'out'}" href="#produto-${o.p.id}">
    ${photo(o.p)}
    <div class="stack" style="gap:6px;min-width:0">
      <div class="row wrap" style="gap:6px">${tierBadge(o.tier)}${o.sponsored ? '<span class="tag">Patrocinado</span>' : ''}${o.inStock ? '' : '<span class="pill bad">Sem estoque</span>'}</div>
      <div class="name">${esc(o.p.name)}</div>
      <div class="store-line"><b class="ellipsis">${esc(o.s.name)}</b> ${stars(o.s)} <span>· ${fmtKm(o.dist)}</span></div>
      ${priceBlock(o.p, u)}
    </div></a>`;
}

/* ============================ ROTAS ============================ */
const ROUTES = ['boas-vindas', 'entrar', 'cadastro', 'inicio', 'produto', 'carrinho', 'pagamento', 'pedidos', 'pedido', 'descobrir', 'postar-video', 'conta', 'loja-produto', 'loja', 'oficina', 'orcamento-novo', 'orcamento', 'pagar', 'motoboy', 'corrida', 'admin', 'aguardando'];
const SORTED_ROUTES = ROUTES.slice().sort((a, b) => b.length - a.length);
function parseHash() {
  const h = decodeURIComponent(location.hash.slice(1));
  for (const r of SORTED_ROUTES) { if (h === r) return { r, arg: '' }; if (h.startsWith(r + '-')) return { r, arg: h.slice(r.length + 1) }; }
  return { r: '', arg: '' };
}
function homeFor(u) {
  if (!u) return 'boas-vindas';
  return { cliente: 'inicio', mecanico: 'inicio', lojista: 'loja', motoboy: 'motoboy', admin: 'admin' }[u.role] || 'inicio';
}
const PUBLIC = new Set(['boas-vindas', 'entrar', 'cadastro', 'pagar', 'descobrir', 'produto', 'inicio']);
const ROLE_ONLY = { loja: ['lojista'], 'loja-produto': ['lojista'], oficina: ['mecanico'], 'orcamento-novo': ['mecanico'], orcamento: ['mecanico'], motoboy: ['motoboy'], corrida: ['motoboy'], admin: ['admin'], 'postar-video': ['lojista', 'mecanico'] };

function navFor(u, r) {
  if (!u) return '';
  const items = {
    cliente: [['inicio', 'home', 'Início'], ['descobrir', 'play', 'Descobrir'], ['pedidos', 'receipt', 'Pedidos'], ['conta', 'user', 'Conta']],
    mecanico: [['inicio', 'home', 'Início'], ['descobrir', 'play', 'Descobrir'], ['oficina', 'wrench', 'Orçamentos'], ['pedidos', 'receipt', 'Pedidos'], ['conta', 'user', 'Conta']],
    lojista: [['loja', 'store', 'Minha loja'], ['descobrir', 'play', 'Descobrir'], ['conta', 'user', 'Conta']],
    motoboy: [['motoboy', 'bike', 'Entregas'], ['conta', 'user', 'Conta']],
    admin: [['admin', 'shield', 'Admin'], ['inicio', 'home', 'Busca'], ['descobrir', 'play', 'Descobrir'], ['conta', 'user', 'Conta']]
  }[u.role];
  const active = { produto: 'inicio', carrinho: 'inicio', pagamento: 'inicio', pedido: 'pedidos', 'loja-produto': 'loja', 'orcamento-novo': 'oficina', orcamento: 'oficina', corrida: 'motoboy', 'postar-video': 'descobrir' }[r] || r;
  const newOrders = u.role === 'lojista' && DB.orders.some(o => o.storeId === u.storeId && o.status === 'novo');
  return `<nav class="bottomnav" aria-label="Navegação">${items.map(([h, i, l]) => `<a href="#${h}" class="${active === h ? 'on' : ''}" ${active === h ? 'aria-current="page"' : ''}>${ico(i)}${l}${h === 'loja' && newOrders ? '<span class="dot"></span>' : ''}</a>`).join('')}</nav>`;
}
function topbar(u) {
  const cartN = ui.cart.reduce((a, i) => a + i.qty, 0);
  const shop = !u || ['cliente', 'mecanico', 'admin'].includes(u.role);
  return `<header class="topbar">
    <a class="wordmark" href="#${homeFor(u)}" aria-label="Partz, início">PART<span class="z">Z</span>${I.bolt}</a>
    ${shop ? `<button class="addr" data-act="addr"><span class="label">Entregar em</span><span class="val">${esc(ui.address.label)} ▾</span></button>
    <a class="iconbtn" href="#carrinho" aria-label="Carrinho, ${cartN} itens">${ico('cart')}${cartN ? `<span class="badge">${cartN}</span>` : ''}</a>` : `<div class="grow"></div><span class="small" style="color:#AEB4BF">${esc(u.role === 'lojista' ? (myStore() || {}).name || '' : u.name)}</span>`}
  </header>`;
}

let currentRoute = '';
function render() {
  const { r: r0, arg } = parseHash();
  const u = me();
  let r = r0;
  if (!r) { r = homeFor(u); history.replaceState(null, '', '#' + r); }
  if (!u && !PUBLIC.has(r)) r = 'boas-vindas';
  if (u && ROLE_ONLY[r] && !ROLE_ONLY[r].includes(u.role)) r = homeFor(u);
  currentRoute = r;
  const V = VIEWS[r] || VIEWS.inicio;
  let html, opts = {};
  try { const res = V(arg, u); html = typeof res === 'string' ? res : res.html; opts = typeof res === 'string' ? {} : res; }
  catch (e) { console.error(e); html = `<div class="view"><div class="empty"><h3>Algo deu errado nesta tela</h3><p>${esc(e.message)}</p><a class="btn" href="#${homeFor(u)}">Voltar ao início</a></div></div>`; }
  const app = $('#app');
  const showNav = u && !opts.noNav;
  app.className = 'app' + (showNav ? '' : ' nonav') + (opts.noTop && !showNav ? ' bare' : '');
  app.innerHTML = (opts.noTop ? '' : topbar(u)) + html + (showNav ? navFor(u, r) : '');
  if (!opts.keepScroll) window.scrollTo(0, 0);
  opts.after && opts.after();
}
window.addEventListener('hashchange', () => { modal(''); render(); });

/* ============================ TELAS ============================ */
const VIEWS = {};

/* ---------- Boas-vindas ---------- */
VIEWS['boas-vindas'] = () => ({
  noTop: true, noNav: true,
  html: `<section class="welcome">
    <div class="stack" style="gap:14px">
      <div class="mark" aria-label="Partz">PART<span class="z">Z</span></div>
      <div class="speed" aria-hidden="true"></div>
      <p class="tagline">A peça certa,<br><em>em 30 minutos.</em></p>
      <p class="note">Autopeças das lojas perto de você, com entrega por motoboy. Para quem dirige, para quem conserta e para quem vende.</p>
    </div>
    <div class="stack">
      <p class="label" style="color:#AEB4BF">Como você vai usar o Partz?</p>
      <a class="role" href="#cadastro-cliente"><span class="ic">${ico('user')}</span><span class="stack" style="gap:2px"><h3>SOU CLIENTE</h3><p>Compro a peça pelo meu carro. Libera na hora.</p></span><span class="go">${ico('chev')}</span></a>
      <a class="role" href="#cadastro-mecanico"><span class="ic">${ico('wrench')}</span><span class="stack" style="gap:2px"><h3>SOU MECÂNICO / OFICINA</h3><p>Preço Parceiro e orçamento com link de pagamento. Aprovação pelo WhatsApp.</p></span><span class="go">${ico('chev')}</span></a>
      <a class="role" href="#cadastro-lojista"><span class="ic">${ico('store')}</span><span class="stack" style="gap:2px"><h3>SOU LOJISTA</h3><p>Vendo autopeças e recebo pedidos com entrega. Aprovação pelo WhatsApp.</p></span><span class="go">${ico('chev')}</span></a>
    </div>
    <div class="stack" style="gap:8px">
      <p class="note">Faz entregas de moto? <a class="link" href="#cadastro-motoboy">Seja motoboy parceiro</a></p>
      <p class="note">Quer só testar? <a class="link" href="#entrar">Entrar com um perfil de demonstração</a></p>
    </div>
  </section>`
});

VIEWS.entrar = () => {
  const roleName = { cliente: 'Cliente', mecanico: 'Mecânico', lojista: 'Lojista', motoboy: 'Motoboy', admin: 'Admin Partz' };
  const list = DB.users.filter(u => u.role !== 'lojista' || storeById(u.storeId));
  return { noNav: true, html: `<div class="view stack">
    ${backBtn('boas-vindas')}
    <div class="pagehead"><h1>Perfis de demonstração</h1><p class="muted">Sem senha por enquanto. Abra duas abas com perfis diferentes (ex.: cliente e lojista) para ver o pedido chegar com som.</p></div>
    <div class="card list">${list.map(u => `<button class="row" style="width:100%;background:none;border:0;padding:12px 0;text-align:left;cursor:pointer" data-act="login" data-id="${u.id}">
      <span class="avatar">${esc(initials(u.role === 'lojista' ? storeById(u.storeId).name : u.name))}</span>
      <span class="grow"><b>${esc(u.role === 'lojista' ? storeById(u.storeId).name : u.role === 'mecanico' ? u.workshop : u.name)}</b><br><span class="small muted">${roleName[u.role]}${u.role === 'mecanico' ? ' · ' + esc(u.name) : ''}</span></span>
      ${u.approved ? '' : '<span class="pill warn">Aguardando</span>'}</button>`).join('')}</div>
  </div>` };
};

/* ---------- Cadastro ---------- */
const field = (name, label, attrs = '', hint = '') => `<label class="field"><span>${label}</span><input class="input" id="f-${name}" name="${name}" ${attrs}>${hint ? `<small>${hint}</small>` : ''}</label>`;
VIEWS.cadastro = type => {
  const forms = {
    cliente: { t: 'Sou cliente', sub: 'Liberado na hora. Com a placa a gente já mostra só o que serve no seu carro.', body: `
      ${field('name', 'Nome', 'required autocomplete="name"')}
      ${field('cpf', 'CPF', 'required inputmode="numeric" data-mask="cpf" placeholder="000.000.000-00"')}
      ${field('whatsapp', 'WhatsApp', 'required inputmode="tel" data-mask="phone" placeholder="(11) 90000-0000" autocomplete="tel"')}
      <div class="field"><span>Placa do carro</span><label class="plate-input"><input id="f-plate" name="plate" required maxlength="8" placeholder="BRA2E19" autocomplete="off" data-mask="plate" aria-label="Placa do carro"></label><small>Teste com BRA2E19, RIO4A21, GOL1B16, FIA9C22 ou CRL3D20.</small></div>
      <div class="field"><span>Carro</span><div class="grid-car">${combo({ id: 'f-brand', name: 'brand', kind: 'brand', placeholder: 'Marca' })}${combo({ id: 'f-model', name: 'model', kind: 'model', parent: 'f-brand', placeholder: 'Modelo' })}<input class="input" id="f-year" name="year" inputmode="numeric" maxlength="4" placeholder="Ano" aria-label="Ano"></div>
        <small id="car-hint">Preenchemos sozinho pela placa. Não achou o carro? Pesquise e toque em Adicionar.</small></div>` },
    mecanico: { t: 'Sou mecânico / oficina', sub: 'Depois da aprovação no WhatsApp você vê o Preço Parceiro e monta orçamentos com link de pagamento.', body: `
      ${field('name', 'Seu nome', 'required autocomplete="name"')}
      ${field('doc', 'CPF ou CNPJ', 'required inputmode="numeric" data-mask="doc"', 'Com CNPJ a foto da fachada é opcional.')}
      ${field('workshop', 'Nome da oficina', 'required')}
      ${field('address', 'Endereço da oficina', 'autocomplete="street-address"', 'É para onde vão as peças dos seus orçamentos.')}
      ${field('whatsapp', 'WhatsApp', 'required inputmode="tel" data-mask="phone" autocomplete="tel"')}
      <label class="field"><span>Foto da fachada</span><input class="input" type="file" accept="image/*" capture="environment" id="f-facade" name="facade"><small>Obrigatória se você cadastrou com CPF.</small></label>` },
    lojista: { t: 'Sou lojista', sub: 'Cadastre a loja. Liberamos depois da aprovação no WhatsApp; enquanto isso, você já pode montar o catálogo.', body: `
      ${field('store', 'Nome da loja', 'required')}
      ${field('cnpj', 'CNPJ', 'required inputmode="numeric" data-mask="cnpj" placeholder="00.000.000/0000-00"')}
      ${field('address', 'Endereço', 'required autocomplete="street-address"')}
      ${field('whatsapp', 'WhatsApp da loja', 'required inputmode="tel" data-mask="phone"')}
      ${field('owner', 'Seu nome', 'required autocomplete="name"')}
      <button type="button" class="btn ghost sm" data-act="geo-store">${ico('pin')} Usar a localização atual da loja</button><input type="hidden" name="lat" id="f-lat"><input type="hidden" name="lng" id="f-lng"><small class="muted" id="geo-msg">Usamos a localização para mostrar sua loja para quem está perto.</small>` },
    motoboy: { t: 'Motoboy parceiro', sub: 'Veja entregas num raio de 5 km e receba por entrega via PIX no fim do dia.', body: `
      ${field('name', 'Nome', 'required autocomplete="name"')}
      ${field('cpf', 'CPF', 'required inputmode="numeric" data-mask="cpf"')}
      ${field('whatsapp', 'WhatsApp', 'required inputmode="tel" data-mask="phone"')}
      ${field('pix', 'Chave PIX para receber', 'required')}
      <div class="field"><span>Placa da moto</span><label class="plate-input"><input id="f-bikePlate" name="bikePlate" required maxlength="8" data-mask="plate" aria-label="Placa da moto"></label></div>` }
  };
  const f = forms[type] || forms.cliente;
  return { noNav: true, html: `<div class="view">
    ${backBtn('boas-vindas')}
    <div class="pagehead"><h1>${f.t}</h1><p class="muted">${f.sub}</p></div>
    <form class="stack lg" data-form="signup" data-type="${esc(type)}" novalidate>${f.body}<p class="err-msg" id="form-err" role="alert"></p><button class="btn primary block" type="submit">Criar cadastro</button></form>
  </div>` };
};

async function submitSignup(form) {
  const type = form.dataset.type, d = Object.fromEntries(new FormData(form));
  const err = m => { $('#form-err').textContent = m; return false; };
  const t = now();
  if (type === 'cliente') {
    if (!d.name.trim()) return err('Digite seu nome.');
    if (!validCPF(d.cpf)) return err('CPF inválido. Confira os números.');
    if (onlyDigits(d.whatsapp).length < 10) return err('Digite o WhatsApp com DDD.');
    const plate = normPlate(d.plate); if (!validPlate(plate)) return err('Placa inválida. Use o formato ABC1D23 ou ABC1234.');
    const y = +d.year;
    const car = d.brand && d.model ? { brand: d.brand, model: d.model, year: y >= 1950 && y <= 2030 ? y : null } : lookupPlate(plate);
    if (!car) return err('Não achamos essa placa. Escolha a marca e o modelo do carro (ou adicione).');
    const u = { id: uid('u'), role: 'cliente', name: d.name.trim(), cpf: maskCPF(d.cpf), whatsapp: d.whatsapp, plate, approved: true, createdAt: t };
    if (!PLATES[plate]) DB.plates[plate] = car;
    DB.users.push(u); save(); setMe(u.id);
    ui.car = { plate, ...car };
    toast(`${ico('check')} Cadastro liberado. Bem-vindo ao Partz!`);
    return go('inicio');
  }
  if (type === 'mecanico') {
    const doc = onlyDigits(d.doc), isCNPJ = doc.length === 14;
    if (!d.name.trim() || !d.workshop.trim()) return err('Preencha seu nome e o nome da oficina.');
    if (isCNPJ ? !validCNPJ(doc) : !validCPF(doc)) return err('CPF ou CNPJ inválido.');
    if (onlyDigits(d.whatsapp).length < 10) return err('Digite o WhatsApp com DDD.');
    const file = form.facade.files[0];
    if (!isCNPJ && !file) return err('Com CPF, envie a foto da fachada da oficina.');
    const facade = file ? await fileToDataURL(file, 900) : '';
    const u = { id: uid('u'), role: 'mecanico', name: d.name.trim(), doc: maskDoc(doc), workshop: d.workshop.trim(), address: d.address.trim() || CONFIG.CENTER.label, lat: ui.address.lat, lng: ui.address.lng, whatsapp: d.whatsapp, facade, approved: false, createdAt: t };
    DB.users.push(u); save(); setMe(u.id); return go('aguardando');
  }
  if (type === 'lojista') {
    if (!d.store.trim() || !d.address.trim() || !d.owner.trim()) return err('Preencha nome da loja, endereço e seu nome.');
    if (!validCNPJ(d.cnpj)) return err('CNPJ inválido. Confira os números.');
    if (onlyDigits(d.whatsapp).length < 10) return err('Digite o WhatsApp da loja com DDD.');
    const lat = parseFloat(d.lat) || CONFIG.CENTER.lat + (Math.random() - 0.5) * 0.03, lng = parseFloat(d.lng) || CONFIG.CENTER.lng + (Math.random() - 0.5) * 0.03;
    const s = { id: uid('s'), name: d.store.trim(), cnpj: maskCNPJ(d.cnpj), address: d.address.trim(), whatsapp: d.whatsapp, lat, lng, ratingSum: 0, ratingCount: 0, approved: false, deliveryMode: 'partz', sponsorUntil: 0, turboLate: 0, turboLost: false, lateLog: [], open: true, createdAt: t };
    const u = { id: uid('u'), role: 'lojista', name: d.owner.trim(), storeId: s.id, approved: false, createdAt: t };
    DB.stores.push(s); DB.users.push(u); save(); setMe(u.id); return go('aguardando');
  }
  if (type === 'motoboy') {
    if (!d.name.trim()) return err('Digite seu nome.');
    if (!validCPF(d.cpf)) return err('CPF inválido.');
    if (onlyDigits(d.whatsapp).length < 10) return err('Digite o WhatsApp com DDD.');
    if (!d.pix.trim()) return err('Informe a chave PIX para receber.');
    const bp = normPlate(d.bikePlate); if (!validPlate(bp)) return err('Placa da moto inválida.');
    const u = { id: uid('u'), role: 'motoboy', name: d.name.trim(), cpf: maskCPF(d.cpf), whatsapp: d.whatsapp, pix: d.pix.trim(), bikePlate: bp, lat: ui.address.lat, lng: ui.address.lng, online: false, approved: false, createdAt: t };
    DB.users.push(u); save(); setMe(u.id); return go('aguardando');
  }
}
function approvalMessage(u) {
  if (u.role === 'mecanico') return `Olá, Partz! Sou ${u.name}, da oficina ${u.workshop} (${u.doc}). Quero liberar o Preço Parceiro. Cadastro ${u.id}.`;
  if (u.role === 'lojista') { const s = storeById(u.storeId); return `Olá, Partz! Cadastrei a loja ${s.name}, CNPJ ${s.cnpj}, ${s.address}. Quero começar a vender. Cadastro ${u.id}.`; }
  return `Olá, Partz! Sou ${u.name}, motoboy, placa ${u.bikePlate}. Quero fazer entregas. Cadastro ${u.id}.`;
}
VIEWS.aguardando = (_, u) => {
  if (!u || u.approved) return VIEWS[homeFor(u)]('', u);
  const what = { mecanico: 'ver o Preço Parceiro e montar orçamentos', lojista: 'aparecer na busca e receber pedidos', motoboy: 'ver e aceitar entregas' }[u.role];
  return `<div class="view stack lg">
    <div class="pagehead"><span class="pill warn" style="align-self:flex-start">Aguardando aprovação</span><h1>Falta só a aprovação</h1><p class="muted">A equipe Partz confere seus dados pelo WhatsApp. Depois disso você vai ${what}.</p></div>
    <a class="btn good block" href="${waLink(CONFIG.PARTZ_WHATSAPP, approvalMessage(u))}" target="_blank" rel="noopener">${ico('chat')} Pedir aprovação no WhatsApp</a>
    <div class="card flat stack">
      <p class="label">Enquanto isso</p>
      ${u.role === 'mecanico' ? `<p>Você já pode buscar e comprar peças pelo preço de cliente.</p><a class="btn" href="#inicio">Buscar peças</a>` : ''}
      ${u.role === 'lojista' ? `<p>Cadastre seus produtos. Eles aparecem na busca assim que a loja for aprovada.</p><a class="btn" href="#loja">Montar o catálogo</a>` : ''}
      ${u.role === 'motoboy' ? `<p>Deixe a chave PIX conferida: é nela que você recebe no fim do dia.</p>` : ''}
    </div>
  </div>`;
};

/* ---------- Início / busca ---------- */
VIEWS.inicio = (_, u) => {
  const car = ui.car;
  const offers = offersFor({ car, q: ui.q, cat: ui.cat });
  const pendingMec = u && u.role === 'mecanico' && !u.approved;
  return { keepScroll: false, html: `
  <section class="searchhead stack" style="gap:14px">
    <h1>Qual peça <em>pro seu carro?</em></h1>
    ${car ? `<div class="carline">${plateTag(car.plate)}<span class="grow"><b>${esc(carName(car))}</b><br><span class="small" style="color:#AEB4BF">Mostrando só o que serve</span></span><button class="btn sm dark" style="background:rgba(255,255,255,.12)" data-act="car-clear">Trocar</button></div>`
    : `<form class="stack" style="gap:10px" data-form="plate"><label class="plate-input"><input id="plate-search" name="plate" maxlength="8" placeholder="ABC1D23" autocomplete="off" data-mask="plate" aria-label="Digite a placa"></label>
       <button class="btn primary block" type="submit">Buscar pela placa</button>
       <details ${ui.pendingPlate ? 'open' : ''}><summary class="small" style="color:#AEB4BF;cursor:pointer">Prefiro escolher o carro</summary>
        <div class="grid3" style="margin-top:10px">
          ${combo({ id: 'pick-brand', kind: 'brand', placeholder: 'Marca' })}
          ${combo({ id: 'pick-model', kind: 'model', parent: 'pick-brand', placeholder: 'Modelo' })}
          <input class="input" id="pick-year" inputmode="numeric" maxlength="4" placeholder="Ano">
          <button type="button" class="btn primary" data-act="pick-car">OK</button>
        </div></details></form>`}
    <label class="searchbox">${ico('search')}<input id="q" type="search" placeholder="Pastilha, filtro, bateria, lâmpada…" value="${esc(ui.q)}" data-act-input="q" aria-label="Buscar peça"></label>
  </section>
  <div class="view stack">
    ${pendingMec ? `<div class="banner warn">${ico('info')}<div><b>Preço Parceiro em aprovação.</b> Até lá você vê o preço de cliente. <a class="link" href="#aguardando">Ver status</a></div></div>` : ''}
    ${ui.installEvt ? `<div class="banner info">${ico('plus')}<div class="grow"><b>Instale o Partz</b><br><span class="small">Abre como app, direto da tela inicial.</span></div><button class="btn sm" data-act="install">Instalar</button></div>` : ''}
    <div class="chips" role="group" aria-label="Categorias"><button class="chip ${ui.cat ? '' : 'on'}" data-act="cat" data-cat="">Tudo</button>${allCats().map(c => `<button class="chip ${ui.cat === c ? 'on' : ''}" data-act="cat" data-cat="${c}">${c}</button>`).join('')}</div>
    <div class="row between"><p class="label">${offers.length} ofertas · lojas mais perto primeiro</p></div>
    <div class="stack" id="results">${offers.length ? offers.map(offerCard).join('') : `<div class="empty"><h3>Nada por aqui</h3><p>Tente outra categoria, outro termo ou troque o carro.</p></div>`}</div>
  </div>` };
};
function refreshResults() {
  const el = $('#results'); if (!el) return;
  const offers = offersFor({ car: ui.car, q: ui.q, cat: ui.cat });
  el.innerHTML = offers.length ? offers.map(offerCard).join('') : `<div class="empty"><h3>Nada por aqui</h3><p>Tente outra categoria, outro termo ou troque o carro.</p></div>`;
  const lbl = el.previousElementSibling && el.previousElementSibling.querySelector('.label'); if (lbl) lbl.textContent = `${offers.length} ofertas · lojas mais perto primeiro`;
}

/* ---------- Produto ---------- */
VIEWS.produto = (id, u) => {
  const p = productById(id); if (!p) return `<div class="view"><div class="empty"><h3>Peça não encontrada</h3><a class="btn" href="#inicio">Voltar</a></div></div>`;
  const s = storeById(p.storeId), tier = RULES.effectiveTier(p, s), dist = km(ui.address, s);
  const fits = ui.car ? RULES.compatible(p, ui.car) : null;
  const others = offersFor({ car: ui.car }).filter(o => o.p.name === p.name && o.p.id !== p.id).slice(0, 3);
  const sp = RULES.sponsorStatus(s);
  const canBuy = !u || ['cliente', 'mecanico', 'admin'].includes(u.role);
  return `<div class="view stack lg">
    ${backBtn('inicio')}
    ${photo(p, 'big')}
    <div class="stack" style="gap:8px">
      <div class="row wrap" style="gap:6px">${tierBadge(tier)}${p.sponsored && sp.eligible ? '<span class="tag">Patrocinado</span>' : ''}<span class="tag">${esc(p.cat)}</span></div>
      <h1>${esc(p.name)}</h1>
      ${priceBlock(p, u)}
      ${p.inStock ? '<span class="pill good" style="align-self:flex-start">Em estoque</span>' : '<span class="pill bad" style="align-self:flex-start">Sem estoque</span>'}
    </div>
    ${fits === false ? `<div class="banner bad">${ico('warn')}<div>Esta peça <b>não aparece como compatível</b> com ${esc(carName(ui.car))}. Confira antes de comprar.</div></div>` : ''}
    ${fits === true && !p.universal ? `<div class="banner good">${ico('check')}<div>Serve no seu <b>${esc(carName(ui.car))}</b>.</div></div>` : ''}
    <div class="card flat stack" style="gap:6px"><p class="label">Compatibilidade</p>${p.universal ? '<p>Serve em qualquer carro.</p>' : p.compat.map(c => `<p>${esc(c.brand)} ${esc(c.model)} <span class="muted num">${c.from}–${c.to}</span></p>`).join('')}</div>
    <div class="card flat stack" style="gap:6px">
      <p class="label">Vendido e entregue por</p>
      <div class="row between"><b>${esc(s.name)}</b>${stars(s)}</div>
      <p class="small muted">${esc(s.address)} · ${fmtKm(dist)} de você</p>
      <p class="small">${s.deliveryMode === 'partz' ? `Entrega por motoboy Partz · ${brl(RULES.deliveryFee('partz', dist))}` : 'Entrega pelo motoboy da loja · grátis'}</p>
    </div>
    ${canBuy ? `<div class="row"><div class="qty"><button data-act="qty-local" data-d="-1" aria-label="Menos">−</button><span id="qty" class="num">1</span><button data-act="qty-local" data-d="1" aria-label="Mais">+</button></div>
      <button class="btn primary grow" data-act="add-cart" data-id="${p.id}" ${p.inStock && s.open ? '' : 'disabled'}>${p.inStock ? (s.open ? 'Adicionar' : 'Loja fechada') : 'Sem estoque'}</button></div>` : ''}
    ${others.length ? `<div class="stack"><p class="label">A mesma peça em outras lojas</p>${others.map(offerCard).join('')}</div>` : ''}
  </div>`;
};

/* ---------- Carrinho e pagamento ---------- */
function cartInfo() {
  const u = me();
  const lines = ui.cart.map(c => ({ ...c, p: productById(c.pid) })).filter(c => c.p);
  if (!lines.length) return null;
  const s = storeById(lines[0].p.storeId);
  const subtotal = round2(lines.reduce((a, l) => a + RULES.priceFor(l.p, u) * l.qty, 0));
  const dist = km(ui.address, s);
  const deliveryFee = RULES.deliveryFee(s.deliveryMode, dist);
  const tier = RULES.slowestTier(lines.map(l => RULES.effectiveTier(l.p, s)));
  return { lines, s, subtotal, dist, deliveryFee, tier, total: round2(subtotal + deliveryFee) };
}
VIEWS.carrinho = (_, u) => {
  const c = cartInfo();
  if (!c) return `<div class="view"><div class="empty"><h3>Carrinho vazio</h3><p>Busque pela placa e escolha a peça.</p><a class="btn primary" href="#inicio">Buscar peças</a></div></div>`;
  return `<div class="view stack lg">
    <div class="pagehead"><h1>Carrinho</h1><p class="muted">${esc(c.s.name)} · ${fmtKm(c.dist)}</p></div>
    <div class="card list">${c.lines.map(l => `<div class="row" style="padding:10px 0;align-items:flex-start"><div style="width:56px;flex:none">${photo(l.p)}</div>
      <div class="grow stack" style="gap:6px"><b style="line-height:1.25">${esc(l.p.name)}</b><span class="num">${brl(RULES.priceFor(l.p, u))}</span>
      <div class="qty" style="align-self:flex-start"><button data-act="cart-qty" data-id="${l.pid}" data-d="-1" aria-label="Menos">−</button><span class="num">${l.qty}</span><button data-act="cart-qty" data-id="${l.pid}" data-d="1" aria-label="Mais">+</button></div></div></div>`).join('')}</div>
    <div class="card stack" style="gap:8px">
      <div class="row between"><p class="label">Entrega</p>${tierBadge(c.tier)}</div>
      <button class="row" style="background:none;border:0;padding:0;text-align:left;cursor:pointer" data-act="addr">${ico('pin')}<span class="grow">${esc(ui.address.label)}</span><span class="link">Trocar</span></button>
      <p class="small muted">${c.s.deliveryMode === 'partz' ? 'Motoboy parceiro Partz' : 'Motoboy da própria loja'} · chega em até ${TIERS[c.tier].eta}</p>
    </div>
    <div class="card stack" style="gap:10px">
      <p class="label">Pagamento</p>
      <div class="seg" role="radiogroup"><label><input type="radio" name="pay" value="pix" ${ui.payMethod === 'pix' ? 'checked' : ''} data-act-change="pay"><span>${ico('pix')} PIX</span></label><label><input type="radio" name="pay" value="cartao" ${ui.payMethod === 'cartao' ? 'checked' : ''} data-act-change="pay"><span>${ico('card')} Cartão</span></label></div>
      <div class="kv"><span>Peças</span><span class="num">${brl(c.subtotal)}</span></div>
      <div class="kv"><span>Entrega</span><span class="num">${c.deliveryFee ? brl(c.deliveryFee) : 'Grátis'}</span></div>
      <div class="kv total"><span>Total</span><span class="num">${brl(c.total)}</span></div>
    </div>
    ${u ? `<button class="btn primary block" data-act="checkout">Pagar ${brl(c.total)}</button>` : `<a class="btn primary block" href="#boas-vindas">Cadastre-se para pagar</a>`}
  </div>`;
};
function fakePixCode(total, ref) { return `00020126580014BR.GOV.BCB.PIX0136partz-demo-${ref}5204000053039865406${total.toFixed(2)}5802BR5905PARTZ6009SAO PAULO62070503***6304DEMO`; }
function payScreen({ title, total, ref, back }) {
  const pix = ui.payMethod === 'pix';
  return `<div class="view stack lg">
    ${backBtn(back)}
    <div class="pagehead">${demoFlag}<h1>${esc(title)}</h1><p class="eta num">${brl(total)}</p></div>
    ${pix ? `<div class="card stack" style="align-items:center;text-align:center"><canvas class="qr" id="qr" width="29" height="29" aria-label="QR Code PIX de demonstração"></canvas>
      <p class="small muted">QR de teste. Em produção vem do gateway de pagamento.</p>
      <p class="code" style="width:100%">${esc(fakePixCode(total, ref))}</p>
      <button class="btn ghost block" data-act="copy" data-text="${esc(fakePixCode(total, ref))}">${ico('copy')} Copiar PIX copia e cola</button></div>
      <button class="btn primary block" data-act="pay-confirm">Já paguei (simular)</button>`
    : `<form class="card stack" data-form="card"><label class="field"><span>Número do cartão</span><input class="input" id="cc-num" inputmode="numeric" placeholder="0000 0000 0000 0000" autocomplete="cc-number" required></label>
      <label class="field"><span>Nome no cartão</span><input class="input" id="cc-name" autocomplete="cc-name" required></label>
      <div class="grid2"><label class="field"><span>Validade</span><input class="input" id="cc-exp" placeholder="MM/AA" autocomplete="cc-exp" required></label><label class="field"><span>CVV</span><input class="input" id="cc-cvv" inputmode="numeric" maxlength="4" autocomplete="cc-csc" required></label></div>
      <button class="btn primary block" type="submit">Pagar ${brl(total)} (simular)</button></form>`}
  </div>`;
}
let pendingPay = null;
VIEWS.pagamento = () => {
  const c = cartInfo(); if (!c) return VIEWS.carrinho();
  pendingPay = { kind: 'cart' };
  return { html: payScreen({ title: 'Pagamento', total: c.total, ref: 'cart' + DB.seq, back: 'carrinho' }), after: drawQR };
};
function drawQR() {
  const cv = $('#qr'); if (!cv) return; const g = cv.getContext('2d'), n = 29;
  g.fillStyle = '#fff'; g.fillRect(0, 0, n, n); g.fillStyle = '#000';
  let x = 2166136261; const rnd = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (rnd() > 0.52) g.fillRect(i, j, 1, 1);
  for (const [a, b] of [[0, 0], [n - 7, 0], [0, n - 7]]) { g.fillStyle = '#fff'; g.fillRect(a - (a ? 1 : 0), b - (b ? 1 : 0), 8, 8); g.fillStyle = '#000'; g.fillRect(a, b, 7, 7); g.fillStyle = '#fff'; g.fillRect(a + 1, b + 1, 5, 5); g.fillStyle = '#000'; g.fillRect(a + 2, b + 2, 3, 3); }
}
function createOrder({ buyer, store, lines, address, pay, quoteId = null }) {
  const subtotal = round2(lines.reduce((a, l) => a + l.unit * l.qty, 0));
  const dist = km(store, address), deliveryFee = RULES.deliveryFee(store.deliveryMode, dist);
  const tier = RULES.slowestTier(lines.map(l => l.tier));
  const t = now(), seq = DB.seq++;
  const o = {
    id: 'o' + seq, code: '#' + seq, buyerId: buyer.id, buyerName: buyer.role === 'mecanico' ? buyer.workshop : buyer.name, buyerRole: buyer.role, buyerPhone: buyer.whatsapp || '',
    storeId: store.id, items: lines.map(l => ({ pid: l.pid, name: l.name, qty: l.qty, unit: l.unit, icon: l.icon, hue: l.hue })),
    subtotal, deliveryMode: store.deliveryMode, deliveryFee, dist, fee: RULES.platformFee(subtotal), pay, status: 'novo', createdAt: t,
    promisedMin: TIERS[tier].min, tier, address: { ...address }, courierId: null, history: [{ s: 'novo', t }], late: false, rated: 0, quoteId,
    total: round2(subtotal + deliveryFee)
  };
  DB.orders.push(o); return o;
}
function confirmPayment() {
  if (!pendingPay) return;
  const u = me();
  if (pendingPay.kind === 'cart') {
    const c = cartInfo(); if (!c || !u) return;
    const o = createOrder({ buyer: u, store: c.s, address: ui.address, pay: ui.payMethod, lines: c.lines.map(l => ({ pid: l.pid, name: l.p.name, qty: l.qty, unit: RULES.priceFor(l.p, u), icon: l.p.icon, hue: l.p.hue, tier: RULES.effectiveTier(l.p, c.s) })) });
    ui.cart = []; saveCart(); save(); pendingPay = null;
    toast(`${ico('check')} Pagamento aprovado. A loja já foi avisada.`);
    return go('pedido-' + o.id);
  }
  if (pendingPay.kind === 'quote') return payQuote(pendingPay.id);
}

/* ---------- Pedidos (cliente / mecânico) ---------- */
const statusPill = o => {
  const cls = { novo: 'accent', preparando: 'info', aguardando_motoboy: 'warn', motoboy_a_caminho: 'info', em_rota: 'info', entregue: 'good', recusado: 'bad' }[o.status];
  return `<span class="pill ${cls}">${STATUS[o.status]}</span>`;
};
VIEWS.pedidos = (_, u) => {
  const mine = DB.orders.filter(o => o.buyerId === u.id).sort((a, b) => b.createdAt - a.createdAt);
  return `<div class="view stack">
    <div class="pagehead"><h1>Meus pedidos</h1></div>
    ${mine.length ? mine.map(o => `<a class="card row" style="text-decoration:none;color:inherit;align-items:flex-start" href="#pedido-${o.id}">
      <div class="grow stack" style="gap:4px"><div class="row between"><b class="num">${o.code}</b>${statusPill(o)}</div>
      <span class="small">${esc(storeById(o.storeId).name)}</span><span class="small muted ellipsis">${o.items.map(i => `${i.qty}× ${esc(i.name)}`).join(', ')}</span>
      <span class="small muted num">${dateShort(o.createdAt)} ${time(o.createdAt)} · ${brl(o.total)}</span></div></a>`).join('')
    : `<div class="empty"><h3>Nenhum pedido ainda</h3><a class="btn primary" href="#inicio">Buscar peças</a></div>`}
  </div>`;
};
function etaText(o) {
  if (o.status === 'entregue') return o.late ? 'Entregue com atraso' : 'Entregue no prazo';
  if (o.status === 'recusado') return '—';
  const left = Math.round((o.createdAt + o.promisedMin * 60000 - now()) / 60000);
  return left >= 0 ? `${left} min` : `${-left} min de atraso`;
}
VIEWS.pedido = (id, u) => {
  const o = DB.orders.find(x => x.id === id);
  if (!o || (o.buyerId !== u.id && u.role !== 'admin')) return `<div class="view"><div class="empty"><h3>Pedido não encontrado</h3><a class="btn" href="#pedidos">Meus pedidos</a></div></div>`;
  const s = storeById(o.storeId), courier = o.courierId && userById(o.courierId);
  const reached = st => o.history.some(h => h.s === st);
  const steps = [
    ['Pagamento aprovado', true, o.createdAt],
    ['Loja aceitou e separou', reached('preparando'), (o.history.find(h => h.s === 'preparando') || {}).t],
    [o.deliveryMode === 'partz' ? 'Motoboy Partz a caminho' : 'Saiu com o motoboy da loja', reached('em_rota'), (o.history.find(h => h.s === 'em_rota') || {}).t],
    ['Entregue', o.status === 'entregue', o.deliveredAt]
  ];
  const nowIdx = steps.findIndex(s => !s[1]);
  return { html: `<div class="view stack lg">
    ${backBtn('pedidos', 'Pedidos')}
    <div class="pagehead"><div class="row between"><h1 class="num">${o.code}</h1>${statusPill(o)}</div><p class="muted">${esc(s.name)}</p></div>
    ${o.status === 'recusado' ? `<div class="banner bad">${ico('warn')}<div>A loja não conseguiu atender. O valor de ${brl(o.total)} volta para você (estorno simulado).</div></div>` : `
    <div class="card row between"><div><p class="label">Previsão</p><p class="eta num" data-eta="${o.id}">${etaText(o)}</p></div>${tierBadge(o.tier)}</div>
    <div class="card timeline">${steps.map((st, i) => `<div class="step ${st[1] ? 'done' : i === nowIdx ? 'now' : ''}"><span class="dot">${st[1] ? ico('check') : ''}</span><div><b>${st[0]}</b>${st[2] && st[1] ? `<br><span class="small muted num">${time(st[2])}</span>` : ''}</div></div>`).join('')}</div>`}
    ${courier ? `<div class="card row"><span class="avatar">${initials(courier.name)}</span><div class="grow"><b>${esc(courier.name)}</b><br><span class="small muted">Motoboy Partz</span></div>${plateTag(courier.bikePlate)}</div>` : ''}
    <div class="card stack" style="gap:4px">${o.items.map(i => `<div class="kv"><span>${i.qty}× ${esc(i.name)}</span><span class="num">${brl(i.unit * i.qty)}</span></div>`).join('')}
      <div class="kv"><span>Entrega</span><span class="num">${o.deliveryFee ? brl(o.deliveryFee) : 'Grátis'}</span></div><div class="kv total"><span>Total</span><span class="num">${brl(o.total)}</span></div></div>
    ${o.status === 'entregue' && !o.rated ? `<div class="card stack" style="align-items:center;text-align:center"><h3>Como foi com a ${esc(s.name)}?</h3><div class="stars-input">${[1, 2, 3, 4, 5].map(n => `<button data-act="rate" data-id="${o.id}" data-n="${n}" aria-label="${n} estrelas">★</button>`).join('')}</div></div>` : ''}
    ${o.status === 'entregue' && o.rated ? `<p class="muted small" style="text-align:center">Você avaliou com ${o.rated} estrela(s). Obrigado!</p>` : ''}
  </div>` };
};

/* ---------- Painel do lojista ---------- */
VIEWS.loja = (_, u) => {
  const s = myStore(); if (!s) return `<div class="view"><div class="empty"><h3>Loja não encontrada</h3></div></div>`;
  const tab = ui.lojaTab;
  const orders = DB.orders.filter(o => o.storeId === s.id);
  const nNew = orders.filter(o => o.status === 'novo').length;
  const tabs = [['pedidos', 'Pedidos', nNew], ['produtos', 'Produtos'], ['destaque', 'Patrocinado'], ['videos', 'Vídeos'], ['loja', 'Loja e taxas']];
  const body = { pedidos: lojaPedidos, produtos: lojaProdutos, destaque: lojaDestaque, videos: lojaVideos, loja: lojaConfig }[tab](s, orders);
  return { keepScroll: true, html: `<div class="view">
    ${!s.approved ? `<div class="banner warn" style="margin-bottom:14px">${ico('info')}<div><b>Loja em aprovação.</b> Seus produtos aparecem na busca depois da aprovação. <a class="link" href="#aguardando">Pedir no WhatsApp</a></div></div>` : ''}
    <div class="row between" style="margin-bottom:4px"><h1>${esc(s.name)}</h1><button class="btn sm ${s.open ? 'good' : 'ghost'}" data-act="store-open">${s.open ? 'Aberta' : 'Fechada'}</button></div>
    <p class="small muted" style="margin-bottom:6px">${stars(s)} · ${s.ratingCount} avaliações · ${s.deliveryMode === 'partz' ? 'Entrega pelo Partz' : 'Entrega própria'}</p>
    <nav class="tabs" role="tablist">${tabs.map(([k, l, n]) => `<button role="tab" aria-selected="${tab === k}" class="${tab === k ? 'on' : ''}" data-act="loja-tab" data-tab="${k}">${l}${n ? `<span class="count">${n}</span>` : ''}</button>`).join('')}</nav>
    ${body}</div>` };
};
function lojaPedidos(s, orders) {
  const active = orders.filter(o => !['entregue', 'recusado'].includes(o.status)).sort((a, b) => (a.status === 'novo' ? -1 : 0) - (b.status === 'novo' ? -1 : 0) || a.createdAt - b.createdAt);
  const done = orders.filter(o => ['entregue', 'recusado'].includes(o.status)).sort((a, b) => b.createdAt - a.createdAt).slice(0, 10);
  const nNew = active.filter(o => o.status === 'novo').length;
  const notif = ('Notification' in window) && Notification.permission === 'default';
  return `<div class="stack">
    ${nNew ? `<div class="order-new-banner">${ico('bell')}<span>${nNew} PEDIDO${nNew > 1 ? 'S' : ''} NOVO${nNew > 1 ? 'S' : ''}</span></div>` : ''}
    ${notif ? `<div class="banner info">${ico('bell')}<div class="grow">Ative os avisos para ouvir o pedido mesmo com o app em segundo plano.</div><button class="btn sm" data-act="notif">Ativar</button></div>` : ''}
    <button class="btn ghost sm" style="align-self:flex-start" data-act="test-sound">${ico('sound')} Testar som de pedido</button>
    ${active.length ? active.map(o => lojaOrderCard(o, s)).join('') : `<div class="empty"><h3>Sem pedidos em andamento</h3><p>Quando um pedido chegar, você ouve o alerta aqui.</p></div>`}
    ${done.length ? `<p class="label" style="margin-top:8px">Finalizados</p>${done.map(o => `<div class="card flat row between"><div><b class="num">${o.code}</b> <span class="small muted">${esc(o.buyerName)}</span><br><span class="small muted num">${dateShort(o.createdAt)} · ${brl(o.subtotal)}${o.late ? ' · atrasou' : ''}</span></div>${statusPill(o)}</div>`).join('')}` : ''}
  </div>`;
}
function lojaOrderCard(o, s) {
  const courier = o.courierId && userById(o.courierId);
  const actions = {
    novo: `<div class="grid2"><button class="btn danger" data-act="order-refuse" data-id="${o.id}">Recusar</button><button class="btn primary" data-act="order-accept" data-id="${o.id}">Aceitar</button></div>`,
    preparando: o.deliveryMode === 'partz' ? `<button class="btn primary block" data-act="order-ready" data-id="${o.id}">${ico('bike')} Pronto · chamar motoboy Partz</button>` : `<button class="btn primary block" data-act="order-out" data-id="${o.id}">${ico('bike')} Saiu com nosso motoboy</button>`,
    aguardando_motoboy: `<p class="small muted">Procurando motoboy parceiro num raio de ${CONFIG.COURIER_RADIUS_KM} km…</p>`,
    motoboy_a_caminho: `<p class="small">Motoboy <b>${esc(courier ? courier.name : '')}</b> indo buscar. Placa ${plateTag(courier && courier.bikePlate)}</p>`,
    em_rota: o.deliveryMode === 'propria' ? `<button class="btn good block" data-act="order-delivered" data-id="${o.id}">${ico('check')} Confirmar entrega</button>` : `<p class="small">Com o motoboy ${esc(courier ? courier.name : '')}, a caminho do cliente.</p>`
  }[o.status] || '';
  return `<div class="card order st-${o.status} stack" style="gap:8px">
    <div class="row between"><b class="num" style="font-size:1.15rem">${o.code}</b>${statusPill(o)}</div>
    <div class="row between small"><span>${esc(o.buyerName)} ${o.buyerRole === 'mecanico' ? '<span class="pill good">Mecânico</span>' : ''}</span><span class="muted num">${time(o.createdAt)} · prazo <b data-eta="${o.id}">${etaText(o)}</b></span></div>
    <div class="stack" style="gap:2px">${o.items.map(i => `<div class="kv small" style="padding:2px 0"><span>${i.qty}× ${esc(i.name)}</span><span class="num">${brl(i.unit * i.qty)}</span></div>`).join('')}</div>
    <div class="row between small muted"><span>${ico('pin')} ${esc(o.address.label)} · ${fmtKm(o.dist)}</span></div>
    <div class="row between small"><span>${o.deliveryMode === 'partz' ? 'Entrega Partz' : 'Entrega própria'} · ${tierBadge(o.tier)}</span><span class="num">Você recebe <b>${brl(o.subtotal - o.fee)}</b></span></div>
    ${actions}
  </div>`;
}
function lojaProdutos(s) {
  const prods = DB.products.filter(p => p.storeId === s.id);
  const sp = RULES.sponsorStatus(s);
  return `<div class="stack">
    <a class="btn primary block" href="#loja-produto-novo">${ico('plus')} Cadastrar peça</a>
    ${s.turboLost ? `<div class="banner bad">${ico('warn')}<div><b>Selo TURBO perdido.</b> Foram ${s.turboLate} atrasos em entregas de 30 min. Seus produtos TURBO aparecem como RÁPIDO.</div></div>` : ''}
    ${prods.length ? prods.map(p => `<a class="card row" style="text-decoration:none;color:inherit;align-items:flex-start" href="#loja-produto-${p.id}">
      <div style="width:64px;flex:none">${photo(p)}</div>
      <div class="grow stack" style="gap:4px"><b style="line-height:1.25">${esc(p.name)}</b>
        <div class="row wrap" style="gap:6px">${tierBadge(RULES.effectiveTier(p, s))}${p.sponsored ? `<span class="tag">${sp.eligible ? 'Patrocinado' : 'Patrocinado (pausado)'}</span>` : ''}${p.inStock ? '' : '<span class="pill bad">Sem estoque</span>'}</div>
        <span class="small num">Mecânico <b>${brl(p.priceMec)}</b> · Cliente <b>${brl(p.priceCli)}</b></span></div></a>`).join('')
    : `<div class="empty"><h3>Nenhuma peça cadastrada</h3><p>Cadastre a primeira e ela aparece para quem estiver perto.</p></div>`}
  </div>`;
}
function lojaDestaque(s) {
  const sp = RULES.sponsorStatus(s);
  const days = sp.active ? Math.ceil((s.sponsorUntil - now()) / DAY) : 0;
  const nSp = DB.products.filter(p => p.storeId === s.id && p.sponsored).length;
  return `<div class="stack lg">
    <div class="card stack">
      <div class="row between"><h2>Patrocinado</h2>${sp.eligible ? '<span class="pill good">No ar</span>' : sp.active ? '<span class="pill warn">Pausado</span>' : '<span class="pill neutral">Desligado</span>'}</div>
      <p>Seus produtos marcados como Patrocinado aparecem na <b>posição 1</b> da busca com a tag “Patrocinado”.</p>
      <p class="eta num">${brl(CONFIG.SPONSOR_DAILY)}<span class="small muted" style="font-family:var(--f-body);font-weight:500"> / dia</span></p>
      ${sp.active ? `<p class="small">Plano ativo por mais <b>${days} dia(s)</b>, até ${dateShort(s.sponsorUntil)}. ${nSp} produto(s) marcados.</p>` : ''}
      ${sp.active && !sp.eligible ? `<div class="banner warn">${ico('warn')}<div><b>Destaque suspenso:</b> ${esc(sp.reason)}. Os dias continuam contando; volta sozinho quando a regra for atendida.</div></div>` : ''}
      ${nSp ? '' : `<div class="banner info">${ico('info')}<div>Marque “Patrocinado: Sim” nos produtos que você quer destacar.</div></div>`}
    </div>
    <div class="stack"><p class="label">Comprar dias</p>
      <div class="grid2">${[1, 7, 15, 30].map(d => `<button class="btn ghost" style="flex-direction:column;min-height:72px;gap:0" data-act="sponsor-buy" data-days="${d}"><span>${d} dia${d > 1 ? 's' : ''}</span><span class="small muted num" style="font-family:var(--f-body);text-transform:none;letter-spacing:0">${brl(d * CONFIG.SPONSOR_DAILY)}</span></button>`).join('')}</div></div>
    <div class="card flat stack" style="gap:6px"><p class="label">Regras do destaque</p>
      <p class="small">• Avaliação da loja abaixo de ${fmtRating(CONFIG.SPONSOR_MIN_RATING)} pausa o destaque.</p>
      <p class="small">• Qualquer entrega atrasada nos últimos ${CONFIG.SPONSOR_LATE_WINDOW_DAYS} dias pausa o destaque.</p>
      <p class="small">• Cobrado à parte da taxa de ${CONFIG.FEE_RATE * 100}% sobre as vendas.</p></div>
  </div>`;
}
function lojaVideos(s) {
  const vids = DB.videos.filter(v => v.storeId === s.id);
  return `<div class="stack">
    <a class="btn primary block" href="#postar-video">${ico('camera')} Postar vídeo (30 a 60 s)</a>
    <p class="small muted">Limpeza de banco, LED, cera, aromatizante, novidades. Cada vídeo tem o botão COMPRAR AGORA para o seu produto.</p>
    ${vids.length ? vids.map(v => `<div class="card row"><div class="avatar" style="border-radius:10px">${ico('play')}</div><div class="grow"><b>${esc(stripTags(v.hook))}</b><br><span class="small muted">${v.likes} curtidas · ${esc((productById(v.productId) || {}).name || '')}</span></div></div>`).join('') : `<div class="empty"><p>Nenhum vídeo ainda.</p></div>`}
  </div>`;
}
const stripTags = h => String(h || '').replace(/<[^>]+>/g, '');
function lojaConfig(s, orders) {
  const paid = orders.filter(o => o.status !== 'recusado');
  const gross = paid.reduce((a, o) => a + o.subtotal, 0), fees = paid.reduce((a, o) => a + o.fee, 0);
  const spSpent = DB.sponsorBuys.filter(b => b.storeId === s.id).reduce((a, b) => a + b.value, 0);
  const turboLeft = CONFIG.TURBO_MAX_LATE - (s.turboLate || 0);
  return `<div class="stack lg">
    <div class="card stack"><p class="label">Como você entrega?</p>
      <div class="seg" role="radiogroup" style="grid-auto-flow:row">
        <label><input type="radio" name="dmode" value="propria" ${s.deliveryMode === 'propria' ? 'checked' : ''} data-act-change="dmode"><span><b>Entrega própria</b><span class="small muted">Seu motoboy · taxa Partz ${CONFIG.FEE_RATE * 100}%</span></span></label>
        <label><input type="radio" name="dmode" value="partz" ${s.deliveryMode === 'partz' ? 'checked' : ''} data-act-change="dmode"><span><b>Entrega pelo Partz</b><span class="small muted">Motoboy parceiro · ${CONFIG.FEE_RATE * 100}% + entrega paga pelo cliente</span></span></label>
      </div>
      <p class="small muted">Vale para os próximos pedidos. Na entrega pelo Partz o cliente paga ${brl(CONFIG.DELIVERY_BASE)} + ${brl(CONFIG.DELIVERY_PER_KM)} por km.</p></div>
    <div class="card stack"><p class="label">Selo TURBO (30 min)</p>
      ${s.turboLost ? `<p><span class="pill bad">Perdido</span> ${s.turboLate} atrasos em entregas TURBO.</p><p class="small muted">Fale com o Partz para revisar.</p>`
      : `<p><span class="pill good">Ativo</span> ${s.turboLate || 0} de ${CONFIG.TURBO_MAX_LATE} atrasos.</p><p class="small muted">${turboLeft === 1 ? '<b>Atenção:</b> mais 1 atraso e a loja perde o TURBO.' : `Se atrasar ${CONFIG.TURBO_MAX_LATE} vezes uma entrega prometida em 30 min, a loja perde o selo automaticamente.`}</p>`}</div>
    <div class="card stack"><p class="label">Financeiro</p>
      <div class="stats"><div class="stat"><span class="small muted">Vendas</span><b class="num">${brl(gross)}</b></div><div class="stat"><span class="small muted">Taxa Partz (${CONFIG.FEE_RATE * 100}%)</span><b class="num">${brl(fees)}</b></div>
      <div class="stat"><span class="small muted">Você recebe</span><b class="num" style="color:var(--good)">${brl(gross - fees)}</b></div><div class="stat"><span class="small muted">Patrocinado</span><b class="num">${brl(spSpent)}</b></div></div></div>
    <div class="card flat stack" style="gap:4px"><p class="label">Dados da loja</p><p>${esc(s.cnpj)}</p><p>${esc(s.address)}</p><p>${esc(s.whatsapp)}</p></div>
  </div>`;
}

/* ---------- Cadastro de produto ---------- */
const compatRow = (c = {}) => { const r = uid('c'); return `<div class="compat-row">
  ${combo({ id: r + 'b', name: 'c_brand', value: c.brand || '', kind: 'brand', placeholder: 'Marca' })}
  ${combo({ id: r + 'm', name: 'c_model', value: c.model || '', kind: 'model', parent: r + 'b', placeholder: 'Modelo' })}
  <input class="input y" name="c_from" inputmode="numeric" maxlength="4" placeholder="De" value="${c.from || ''}" aria-label="Ano inicial">
  <input class="input y" name="c_to" inputmode="numeric" maxlength="4" placeholder="Até" value="${c.to || ''}" aria-label="Ano final">
  <button type="button" data-act="compat-del" aria-label="Remover">×</button></div>`; };
let productPhoto = null;
VIEWS['loja-produto'] = id => {
  const s = myStore(); const p = id === 'novo' ? null : productById(id);
  if (p && p.storeId !== s.id) return VIEWS.loja('', me());
  productPhoto = p ? p.photo : '';
  const v = p || { name: '', cat: 'Freios', compat: [{}], universal: false, priceMec: '', priceCli: '', inStock: true, tier: s.turboLost ? 'rapido' : 'turbo', sponsored: false };
  const sp = RULES.sponsorStatus(s);
  return `<div class="view">
    ${backBtn('loja', 'Minha loja')}
    <div class="pagehead"><h1>${p ? 'Editar peça' : 'Cadastrar peça'}</h1></div>
    <form class="stack lg" data-form="product" data-id="${p ? p.id : ''}" novalidate>
      ${field('name', 'Nome da peça', `required value="${esc(v.name)}" placeholder="Ex.: Pastilha de freio dianteira Cobreq"`)}
      <div class="field"><span>Foto</span><div class="row"><div style="width:84px;flex:none" id="photo-prev">${photo(v)}</div><label class="btn ghost sm grow">${ico('camera')} ${p && p.photo ? 'Trocar foto' : 'Tirar ou escolher foto'}<input type="file" accept="image/*" id="f-photo" hidden data-act-change="photo"></label></div></div>
      <div class="field"><span>Categoria</span>${combo({ id: 'f-cat', name: 'cat', value: v.cat, kind: 'cat', placeholder: 'Categoria' })}</div>
      <div class="field"><span>Compatibilidade</span>
        <label class="check"><input type="checkbox" name="universal" id="f-universal" ${v.universal ? 'checked' : ''}><span>Serve em qualquer carro (acessório, estética, lâmpada…)</span></label>
        <div class="stack" style="gap:6px" id="compat-list">${(v.compat.length ? v.compat : [{}]).map(compatRow).join('')}</div>
        <div class="row"><button type="button" class="btn ghost sm" data-act="compat-add">${ico('plus')} Carro</button>
          <span class="plate-input" style="flex:1;border-width:2px;border-radius:8px"><input id="compat-plate" maxlength="8" placeholder="PLACA" data-mask="plate" style="font-size:1.05rem;padding:6px" aria-label="Adicionar pela placa"></span>
          <button type="button" class="btn sm" data-act="compat-plate">Pela placa</button></div></div>
      <div class="grid2">
        <label class="field"><span>Preço para mecânico</span><input class="input num" name="priceMec" id="f-priceMec" inputmode="decimal" required value="${v.priceMec !== '' ? String(v.priceMec).replace('.', ',') : ''}" placeholder="150,00"><small>Só mecânico verificado vê.</small></label>
        <label class="field"><span>Preço para cliente</span><input class="input num" name="priceCli" id="f-priceCli" inputmode="decimal" required value="${v.priceCli !== '' ? String(v.priceCli).replace('.', ',') : ''}" placeholder="190,00"><small>Todo mundo vê.</small></label>
      </div>
      <div class="field"><span>Estoque</span><div class="seg"><label><input type="radio" name="inStock" value="1" ${v.inStock ? 'checked' : ''}><span>Sim</span></label><label><input type="radio" name="inStock" value="0" ${v.inStock ? '' : 'checked'}><span>Não</span></label></div></div>
      <div class="field"><span>Tempo de entrega</span><div class="seg">${TIER_ORDER.map(t => `<label><input type="radio" name="tier" value="${t}" ${v.tier === t ? 'checked' : ''} ${t === 'turbo' && s.turboLost ? 'disabled' : ''}><span><b>${TIERS[t].eta}</b><span class="tiny">${TIERS[t].label}</span></span></label>`).join('')}</div>
        ${s.turboLost ? '<small>TURBO bloqueado: a loja atrasou 3 entregas de 30 min.</small>' : '<small>TURBO: se atrasar 3 vezes, a loja perde o selo.</small>'}</div>
      <div class="field"><span>Patrocinado</span><div class="seg"><label><input type="radio" name="sponsored" value="1" ${v.sponsored ? 'checked' : ''}><span>Sim</span></label><label><input type="radio" name="sponsored" value="0" ${v.sponsored ? '' : 'checked'}><span>Não</span></label></div>
        <small>${sp.eligible ? 'Seu plano está ativo: aparece na posição 1.' : sp.active ? 'Plano pausado: ' + esc(sp.reason) + '.' : `Precisa de plano ativo (${brl(CONFIG.SPONSOR_DAILY)}/dia) na aba Patrocinado.`}</small></div>
      <p class="err-msg" id="form-err" role="alert"></p>
      <button class="btn primary block" type="submit">${p ? 'Salvar' : 'Publicar peça'}</button>
      ${p ? `<button type="button" class="btn danger block" data-act="product-del" data-id="${p.id}">Excluir peça</button>` : ''}
    </form></div>`;
};
const parseMoney = v => { const n = parseFloat(String(v || '').replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return isFinite(n) ? round2(n) : NaN; };
function submitProduct(form) {
  const s = myStore(), err = m => { $('#form-err').textContent = m; };
  const name = form.elements['name'].value.trim(); if (!name) return err('Digite o nome da peça.');
  const priceMec = parseMoney(form.priceMec.value), priceCli = parseMoney(form.priceCli.value);
  if (!(priceMec > 0) || !(priceCli > 0)) return err('Preencha os dois preços.');
  if (priceMec > priceCli) return err('O preço para mecânico precisa ser menor ou igual ao preço para cliente.');
  const universal = form.universal.checked;
  const compat = $$('.compat-row', form).map(r => ({ brand: r.querySelector('[name=c_brand]').value, model: r.querySelector('[name=c_model]').value, from: +r.querySelector('[name=c_from]').value || 1990, to: +r.querySelector('[name=c_to]').value || new Date().getFullYear() + 1 })).filter(c => c.brand && c.model);
  if (!universal && !compat.length) return err('Adicione pelo menos um carro compatível, ou marque “serve em qualquer carro”.');
  if (!form.cat.value) return err('Escolha a categoria.');
  const data = { name, cat: form.cat.value, universal, compat: universal ? [] : compat, priceMec, priceCli, inStock: form.inStock.value === '1', tier: form.tier.value || 'rapido', sponsored: form.sponsored.value === '1', photo: productPhoto || '' };
  const id = form.dataset.id;
  if (id) Object.assign(productById(id), data);
  else DB.products.push({ id: uid('p'), storeId: s.id, icon: { Freios: '🛞', Motor: '⚙️', Filtros: '🛢️', Suspensão: '🔩', Elétrica: '🔋', Iluminação: '💡', Estética: '✨', Acessórios: '🧩' }[data.cat] || '🧩', hue: Math.floor(Math.random() * 360), createdAt: now(), ...data });
  save(); ui.lojaTab = 'produtos'; toast(`${ico('check')} ${id ? 'Peça salva' : 'Peça publicada'}`); go('loja');
}

/* ---------- Oficina: orçamento ---------- */
VIEWS.oficina = (_, u) => {
  if (!u.approved) return VIEWS.aguardando('', u);
  const qs = DB.quotes.filter(q => q.mechanicId === u.id).sort((a, b) => b.createdAt - a.createdAt);
  const paid = qs.filter(q => q.status === 'pago');
  const earned = paid.reduce((a, q) => a + q.labor, 0);
  return `<div class="view stack lg">
    <div class="pagehead"><h1>${esc(u.workshop)}</h1><p class="muted">Peça pelo Preço Parceiro + sua mão de obra. O cliente paga por link e não vê quanto você pagou na peça.</p></div>
    <div class="stats"><div class="card stat"><span class="small muted">Mão de obra recebida</span><b class="num" style="color:var(--good)">${brl(earned)}</b></div><div class="card stat"><span class="small muted">Orçamentos pagos</span><b class="num">${paid.length} de ${qs.length}</b></div></div>
    <a class="btn primary block" href="#orcamento-novo" data-act="quote-new">${ico('plus')} Novo orçamento</a>
    ${qs.length ? `<div class="stack">${qs.map(q => `<a class="card row" style="text-decoration:none;color:inherit" href="#orcamento-${q.id}"><div class="grow stack" style="gap:2px"><div class="row between"><b>${esc(q.clientName)}</b>${q.status === 'pago' ? '<span class="pill good">Pago</span>' : '<span class="pill warn">Aguardando pagamento</span>'}</div>
      <span class="small muted ellipsis">${esc(q.service || q.items.map(i => (productById(i.pid) || {}).name).join(', '))}</span><span class="small num">${dateShort(q.createdAt)} · Total ${brl(q.total)} · sua parte ${brl(q.labor)}</span></div></a>`).join('')}</div>`
    : `<div class="empty"><h3>Nenhum orçamento ainda</h3><p>Monte o primeiro e mande o link pelo WhatsApp.</p></div>`}
  </div>`;
};
function quoteCalc(q, mech) {
  const items = q.items.map(i => ({ ...i, p: productById(i.pid) })).filter(i => i.p);
  const partsCost = round2(items.reduce((a, i) => a + i.p.priceMec * i.qty, 0));
  const storeIds = [...new Set(items.map(i => i.p.storeId))];
  const dest = { lat: mech.lat || CONFIG.CENTER.lat, lng: mech.lng || CONFIG.CENTER.lng };
  const delivery = storeIds.map(id => { const s = storeById(id); return { storeId: id, fee: RULES.deliveryFee(s.deliveryMode, km(s, dest)) }; });
  const deliveryTotal = round2(delivery.reduce((a, d) => a + d.fee, 0));
  const labor = round2(+q.labor || 0);
  return { items, partsCost, delivery, deliveryTotal, labor, total: round2(partsCost + labor + deliveryTotal) };
}
VIEWS['orcamento-novo'] = (_, u) => {
  if (!u.approved) return VIEWS.aguardando('', u);
  const q = ui.quote || (ui.quote = { clientName: '', clientPhone: '', plate: '', service: '', labor: '', items: [], search: '' });
  const car = quoteCar(q);
  const calc = quoteCalc(q, u);
  const offers = offersFor({ car, q: q.search }).filter(o => o.inStock).slice(0, 8);
  return { keepScroll: true, html: `<div class="view stack lg">
    ${backBtn('oficina', 'Orçamentos')}
    <div class="pagehead"><h1>Novo orçamento</h1></div>
    <div class="card stack">
      <p class="label">Cliente</p>
      <label class="field"><span>Nome do cliente</span><input class="input" id="q-clientName" data-bind="clientName" value="${esc(q.clientName)}"></label>
      <label class="field"><span>WhatsApp do cliente</span><input class="input" id="q-clientPhone" data-bind="clientPhone" data-mask="phone" inputmode="tel" value="${esc(q.clientPhone)}"></label>
      <div class="field"><span>Placa (opcional)</span><label class="plate-input"><input id="q-plate" data-bind="plate" data-mask="plate" maxlength="8" value="${esc(q.plate)}" data-rerender aria-label="Placa do carro do cliente"></label>${lookupPlate(normPlate(q.plate)) ? `<small>${esc(carName(car))}: mostrando peças compatíveis.</small>` : `<div class="grid-car" style="grid-template-columns:1fr 1fr">${combo({ id: 'q-brand', kind: 'brand', value: q.brand || '', placeholder: 'Marca', bind: 'brand' })}${combo({ id: 'q-model', kind: 'model', parent: 'q-brand', value: q.model || '', placeholder: 'Modelo', bind: 'model' })}</div><small>${normPlate(q.plate).length === 7 ? 'Placa não encontrada. ' : ''}Escolha ou adicione o carro para filtrar as peças.</small>`}</div>
      <label class="field"><span>Serviço</span><input class="input" id="q-service" data-bind="service" value="${esc(q.service)}" placeholder="Ex.: troca das pastilhas dianteiras"></label>
    </div>
    <div class="card stack">
      <p class="label">Peças (Preço Parceiro)</p>
      ${calc.items.length ? `<div class="list">${calc.items.map(i => `<div class="row" style="padding:8px 0"><div class="grow"><b class="small">${esc(i.p.name)}</b><br><span class="tiny muted">${esc(storeById(i.p.storeId).name)}</span></div><span class="num small">${i.qty}× ${brl(i.p.priceMec)}</span><button class="btn sm danger" data-act="quote-rm" data-id="${i.pid}" aria-label="Remover">×</button></div>`).join('')}</div>` : '<p class="small muted">Nenhuma peça ainda.</p>'}
      <label class="searchbox" style="border:1.5px solid var(--line)">${ico('search')}<input id="q-search" type="search" data-bind="search" data-rerender value="${esc(q.search)}" placeholder="Buscar peça para adicionar"></label>
      <div class="stack" style="gap:6px">${offers.map(o => `<button class="row card flat tight" style="text-align:left;cursor:pointer" data-act="quote-add" data-id="${o.p.id}"><div style="width:40px;flex:none">${photo(o.p)}</div><span class="grow small"><b>${esc(o.p.name)}</b><br><span class="muted">${esc(o.s.name)} · ${fmtKm(o.dist)}</span></span><span class="num small"><b>${brl(o.p.priceMec)}</b></span>${ico('plus')}</button>`).join('') || '<p class="small muted">Nada encontrado.</p>'}</div>
    </div>
    <div class="card stack">
      <label class="field"><span>Sua mão de obra</span><input class="input num" id="q-labor" data-bind="labor" data-live inputmode="decimal" value="${esc(q.labor)}" placeholder="0,00"></label>
      <div id="quote-sum">${quoteSummary(calc, true)}</div>
    </div>
    <p class="err-msg" id="form-err" role="alert"></p>
    <button class="btn primary block" data-act="quote-create">Gerar link de pagamento</button>
  </div>` };
};
function quoteCar(q) { return lookupPlate(normPlate(q.plate)) || (q.brand && q.model ? { brand: q.brand, model: q.model, year: null } : null); }
function quoteSummary(calc, mechView) {
  return mechView
    ? `<div class="kv"><span>Peças (você paga)</span><span class="num">${brl(calc.partsCost)}</span></div><div class="kv"><span>Sua mão de obra</span><span class="num">${brl(calc.labor)}</span></div><div class="kv"><span>Entrega das peças</span><span class="num">${calc.deliveryTotal ? brl(calc.deliveryTotal) : 'Grátis'}</span></div><div class="kv total"><span>Cliente paga</span><span class="num">${brl(calc.total)}</span></div><p class="small" style="color:var(--good)">Você recebe ${brl(calc.labor)}. O cliente vê só o total.</p>`
    : `<div class="kv"><span>Peças e serviço</span><span class="num">${brl(calc.partsCost + calc.labor)}</span></div><div class="kv"><span>Entrega das peças</span><span class="num">${calc.deliveryTotal ? brl(calc.deliveryTotal) : 'Grátis'}</span></div><div class="kv total"><span>Total</span><span class="num">${brl(calc.total)}</span></div>`;
}
function createQuote() {
  const u = me(), q = ui.quote, err = m => { $('#form-err').textContent = m; };
  if (!q.clientName.trim()) return err('Digite o nome do cliente.');
  if (!q.items.length) return err('Adicione pelo menos uma peça.');
  const labor = parseMoney(q.labor); if (!(labor >= 0)) return err('Digite o valor da mão de obra.');
  const calc = quoteCalc({ ...q, labor }, u);
  const plate = normPlate(q.plate);
  if (validPlate(plate) && !lookupPlate(plate) && q.brand && q.model) DB.plates[plate] = { brand: q.brand, model: q.model, year: null };
  const rec = { id: uid('q'), mechanicId: u.id, clientName: q.clientName.trim(), clientPhone: q.clientPhone, plate, car: quoteCar(q), service: q.service.trim(), items: q.items.map(i => ({ ...i })), labor, partsCost: calc.partsCost, delivery: calc.delivery, total: calc.total, status: 'aberto', createdAt: now() };
  DB.quotes.push(rec); save(); ui.quote = null; go('orcamento-' + rec.id);
}
VIEWS.orcamento = (id, u) => {
  const q = DB.quotes.find(x => x.id === id && x.mechanicId === u.id); if (!q) return VIEWS.oficina('', u);
  const link = appUrl('pagar-' + q.id);
  const msg = `Olá, ${q.clientName}! Segue o orçamento da ${u.workshop}${q.service ? ` (${q.service})` : ''}: ${brl(q.total)}. Pague por aqui, PIX ou cartão: ${link}`;
  return `<div class="view stack lg">
    ${backBtn('oficina', 'Orçamentos')}
    <div class="pagehead"><div class="row between"><h1>${esc(q.clientName)}</h1>${q.status === 'pago' ? '<span class="pill good">Pago</span>' : '<span class="pill warn">Aguardando</span>'}</div><p class="muted">${esc(q.service)}</p></div>
    <div class="card stack" style="gap:4px">${q.items.map(i => { const p = productById(i.pid); return `<div class="kv small"><span>${i.qty}× ${esc(p ? p.name : '')}</span><span class="num">${brl(p ? p.priceMec * i.qty : 0)}</span></div>`; }).join('')}
      <div class="kv small"><span>Mão de obra</span><span class="num">${brl(q.labor)}</span></div><div class="kv small"><span>Entrega das peças</span><span class="num">${brl(q.delivery.reduce((a, d) => a + d.fee, 0))}</span></div>
      <div class="kv total"><span>Cliente paga</span><span class="num">${brl(q.total)}</span></div></div>
    ${q.status === 'pago' ? `<div class="banner good">${ico('check')}<div>Pago em ${dateShort(q.paidAt)} às ${time(q.paidAt)}. As peças já foram pedidas para a oficina. Sua parte: <b>${brl(q.labor)}</b>.</div></div>`
    : `<div class="card stack"><p class="label">Link de pagamento</p><p class="code">${esc(link)}</p>
      <div class="grid2"><button class="btn ghost" data-act="copy" data-text="${esc(link)}">${ico('copy')} Copiar</button><a class="btn good" href="${waLink(q.clientPhone, msg)}" target="_blank" rel="noopener">${ico('chat')} WhatsApp</a></div>
      <p class="small muted">O cliente vê o total e o nome das peças, nunca o preço que você paga.</p>
      <a class="link small" href="#pagar-${q.id}">Ver como o cliente vê</a></div>`}
  </div>`;
};
VIEWS.pagar = id => {
  const q = DB.quotes.find(x => x.id === id);
  if (!q) return { noNav: true, html: `<div class="view"><div class="empty"><h3>Link de pagamento não encontrado</h3><p>Peça um novo link para a oficina.</p></div></div>` };
  const mech = userById(q.mechanicId);
  if (ui.payStep === id && q.status !== 'pago') { pendingPay = { kind: 'quote', id }; return { noNav: true, html: payScreen({ title: 'Orçamento ' + mech.workshop, total: q.total, ref: q.id, back: 'pagar-' + id }), after: drawQR }; }
  const calc = { partsCost: q.partsCost, labor: q.labor, deliveryTotal: q.delivery.reduce((a, d) => a + d.fee, 0), total: q.total };
  return { noNav: true, html: `<div class="view stack lg">
    <div class="pagehead"><p class="label">Orçamento</p><h1>${esc(mech.workshop)}</h1><p class="muted">Para ${esc(q.clientName)}${q.car ? ' · ' + esc(carName(q.car)) : ''}</p></div>
    ${q.plate ? plateTag(q.plate, false) : ''}
    <div class="card stack" style="gap:6px"><p class="label">Serviço</p><p>${esc(q.service || 'Serviço mecânico')}</p>
      <p class="label" style="margin-top:6px">Peças incluídas</p>${q.items.map(i => `<p>${i.qty}× ${esc((productById(i.pid) || {}).name || '')}</p>`).join('')}</div>
    <div class="card stack" style="gap:0">${quoteSummary(calc, false)}</div>
    ${q.status === 'pago' ? `<div class="banner good">${ico('check')}<div><b>Pago.</b> A oficina já recebeu o aviso e as peças estão a caminho.</div></div>`
    : `<div class="seg"><label><input type="radio" name="pay" value="pix" ${ui.payMethod === 'pix' ? 'checked' : ''} data-act-change="pay"><span>${ico('pix')} PIX</span></label><label><input type="radio" name="pay" value="cartao" ${ui.payMethod === 'cartao' ? 'checked' : ''} data-act-change="pay"><span>${ico('card')} Cartão</span></label></div>
       <button class="btn primary block" data-act="quote-pay" data-id="${q.id}">Pagar ${brl(q.total)}</button>`}
    <p class="small muted" style="text-align:center">Pagamento seguro pelo <b>Partz</b> · a peça certa, em 30 minutos.</p>
  </div>` };
};
function payQuote(id) {
  const q = DB.quotes.find(x => x.id === id); if (!q || q.status === 'pago') return;
  const mech = userById(q.mechanicId);
  const dest = { label: `${mech.workshop} · ${mech.address || ''}`, lat: mech.lat || CONFIG.CENTER.lat, lng: mech.lng || CONFIG.CENTER.lng };
  const byStore = {};
  q.items.forEach(i => { const p = productById(i.pid); if (!p) return; (byStore[p.storeId] = byStore[p.storeId] || []).push({ pid: p.id, name: p.name, qty: i.qty, unit: p.priceMec, icon: p.icon, hue: p.hue, tier: RULES.effectiveTier(p, storeById(p.storeId)) }); });
  Object.entries(byStore).forEach(([sid, lines]) => createOrder({ buyer: mech, store: storeById(sid), lines, address: dest, pay: ui.payMethod, quoteId: q.id }));
  q.status = 'pago'; q.paidAt = now(); ui.payStep = null; pendingPay = null; save();
  toast(`${ico('check')} Pagamento aprovado. Obrigado!`); go('pagar-' + id);
}

/* ---------- Motoboy ---------- */
function availableRuns(u) {
  return DB.orders.filter(o => o.status === 'aguardando_motoboy' && !o.courierId && km(u, storeById(o.storeId)) <= CONFIG.COURIER_RADIUS_KM)
    .sort((a, b) => km(u, storeById(a.storeId)) - km(u, storeById(b.storeId)));
}
VIEWS.motoboy = (_, u) => {
  if (!u.approved) return VIEWS.aguardando('', u);
  const mine = DB.orders.filter(o => o.courierId === u.id);
  const current = mine.find(o => ['motoboy_a_caminho', 'em_rota'].includes(o.status));
  const today = mine.filter(o => o.status === 'entregue' && sameDay(o.deliveredAt, now()));
  const earned = today.reduce((a, o) => a + o.deliveryFee, 0);
  const runs = availableRuns(u);
  return `<div class="view stack lg">
    <div class="row between"><div><h1>Olá, ${esc(u.name.split(' ')[0])}</h1><p class="small muted">Raio de ${CONFIG.COURIER_RADIUS_KM} km · ${plateTag(u.bikePlate)}</p></div>
      <button class="btn ${u.online ? 'good' : 'ghost'}" data-act="courier-online">${u.online ? 'Online' : 'Offline'}</button></div>
    <div class="card row between"><div class="stat"><span class="small muted">Hoje · ${today.length} entrega(s)</span><b class="num" style="color:var(--good)">${brl(earned)}</b></div><div class="small muted" style="text-align:right">PIX às 23h59<br>${esc(u.pix)}</div></div>
    ${current ? `<a class="card stack" style="text-decoration:none;color:inherit;box-shadow:0 0 0 2px var(--accent),var(--shadow)" href="#corrida-${current.id}"><div class="row between"><b>Corrida em andamento ${current.code}</b>${statusPill(current)}</div><span class="small">${esc(storeById(current.storeId).name)} → ${esc(current.address.label)}</span><span class="btn primary block">Abrir corrida</span></a>` : ''}
    <div class="stack"><p class="label">Entregas disponíveis</p>
      ${!u.online ? `<div class="empty"><p>Fique online para ver entregas perto de você.</p></div>`
      : runs.length ? runs.map(o => { const s = storeById(o.storeId); return `<div class="card stack" style="gap:8px">
        <div class="row between"><b class="num" style="font-family:var(--f-display);font-size:1.6rem;color:var(--good)">${brl(o.deliveryFee)}</b>${tierBadge(o.tier)}</div>
        <div class="small"><b>Retirar:</b> ${esc(s.name)} · ${fmtKm(km(u, s))} de você<br><b>Entregar:</b> ${esc(o.address.label)} · ${fmtKm(o.dist)} de percurso</div>
        <button class="btn primary block" data-act="run-accept" data-id="${o.id}" ${current ? 'disabled' : ''}>${current ? 'Termine a corrida atual' : 'Aceitar'}</button></div>`; }).join('')
      : `<div class="empty"><p>Nenhuma entrega no seu raio agora. Você ouve um aviso quando surgir.</p></div>`}
    </div>
  </div>`;
};
function runMap(o, u) {
  const s = storeById(o.storeId), pts = [u, s, o.address];
  const lats = pts.map(p => p.lat), lngs = pts.map(p => p.lng);
  const pad = 0.004, minLa = Math.min(...lats) - pad, maxLa = Math.max(...lats) + pad, minLn = Math.min(...lngs) - pad, maxLn = Math.max(...lngs) + pad;
  const W = 400, H = 300, sc = Math.min(W / (maxLn - minLn), H / (maxLa - minLa));
  const ox = (W - (maxLn - minLn) * sc) / 2, oy = (H - (maxLa - minLa) * sc) / 2;
  const P = p => [ox + (p.lng - minLn) * sc, oy + (maxLa - p.lat) * sc];
  const [m, a, b] = pts.map(P);
  const grid = Array.from({ length: 9 }, (_, i) => `<path d="M${i * 50} 0V${H}M0 ${i * 40}H${W}" stroke="var(--line)" stroke-width="1"/>`).join('');
  const pin = ([x, y], fill, label) => `<g transform="translate(${x},${y})"><circle r="11" fill="${fill}" stroke="var(--surface)" stroke-width="3"/><text y="4.5" text-anchor="middle" font-size="12" font-weight="700" fill="${fill === 'var(--accent)' ? '#1A1400' : '#fff'}" font-family="Barlow,sans-serif">${label}</text></g>`;
  return `<svg class="map" viewBox="0 0 ${W} ${H}" role="img" aria-label="Mapa da corrida: você, a loja e o cliente">
    <rect width="${W}" height="${H}" fill="var(--surface-2)"/>${grid}
    <path d="M${m[0]} ${m[1]}L${a[0]} ${a[1]}" stroke="var(--muted)" stroke-width="3" stroke-dasharray="6 6" fill="none"/>
    <path d="M${a[0]} ${a[1]}L${b[0]} ${b[1]}" stroke="var(--rapido)" stroke-width="4" fill="none" stroke-linecap="round"/>
    ${pin(m, 'var(--ink)', 'M')}${pin(a, 'var(--accent)', 'L')}${pin(b, 'var(--good)', 'C')}</svg>`;
}
VIEWS.corrida = (id, u) => {
  const o = DB.orders.find(x => x.id === id && x.courierId === u.id); if (!o) return VIEWS.motoboy('', u);
  const s = storeById(o.storeId);
  const target = o.status === 'motoboy_a_caminho' ? s : o.address;
  const gmaps = `https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}`;
  return `<div class="view stack lg">
    ${backBtn('motoboy', 'Entregas')}
    <div class="pagehead"><div class="row between"><h1 class="num">${o.code}</h1>${statusPill(o)}</div><p class="muted">Você recebe <b>${brl(o.deliveryFee)}</b> no PIX do fim do dia.</p></div>
    ${runMap(o, u)}
    <p class="small muted"><b>M</b> você · <b>L</b> loja · <b>C</b> cliente</p>
    <div class="card stack" style="gap:6px"><p class="label">${o.status === 'motoboy_a_caminho' ? 'Retirar em' : 'Entregar em'}</p>
      <b>${esc(o.status === 'motoboy_a_caminho' ? s.name : o.buyerName)}</b><p class="small">${esc(o.status === 'motoboy_a_caminho' ? s.address : o.address.label)}</p>
      <a class="btn ghost sm" href="${gmaps}" target="_blank" rel="noopener">${ico('map')} Abrir no Google Maps</a></div>
    <div class="card stack" style="gap:2px"><p class="label">Itens</p>${o.items.map(i => `<p class="small">${i.qty}× ${esc(i.name)}</p>`).join('')}</div>
    ${o.status === 'motoboy_a_caminho' ? `<button class="btn primary block" data-act="run-pickup" data-id="${o.id}">${ico('check')} Confirmar retirada</button>` : ''}
    ${o.status === 'em_rota' ? `<button class="btn good block" data-act="run-deliver" data-id="${o.id}">${ico('check')} Confirmar entrega</button>` : ''}
    ${o.status === 'entregue' ? `<div class="banner good">${ico('check')}<div>Entregue às ${time(o.deliveredAt)}${o.late ? ' (com atraso)' : ''}. ${brl(o.deliveryFee)} somado ao seu PIX de hoje.</div></div>` : ''}
  </div>`;
};

/* ---------- Admin ---------- */
VIEWS.admin = () => {
  const tab = ui.adminTab;
  const pend = DB.users.filter(u => !u.approved && ['mecanico', 'lojista', 'motoboy'].includes(u.role));
  const nExtra = DB.extra.brands.length + Object.values(DB.extra.models).reduce((a, m) => a + m.length, 0) + DB.extra.cats.length;
  const tabs = [['aprovacoes', 'Aprovações', pend.length], ['lojas', 'Lojas'], ['catalogo', 'Catálogo', nExtra], ['numeros', 'Números']];
  let body = '';
  if (tab === 'aprovacoes') body = pend.length ? pend.map(u => {
    const s = u.role === 'lojista' ? storeById(u.storeId) : null;
    const title = s ? s.name : u.role === 'mecanico' ? u.workshop : u.name;
    const lines = s ? [s.cnpj + (validCNPJ(s.cnpj) ? ' ✓' : ''), s.address, s.whatsapp] : u.role === 'mecanico' ? [u.name, u.doc, u.address, u.whatsapp] : [u.cpf, u.whatsapp, 'PIX: ' + u.pix, 'Moto: ' + u.bikePlate];
    const phone = s ? s.whatsapp : u.whatsapp;
    return `<div class="card stack" style="gap:8px"><div class="row between"><b>${esc(title)}</b><span class="pill info">${{ mecanico: 'Mecânico', lojista: 'Lojista', motoboy: 'Motoboy' }[u.role]}</span></div>
      <p class="small">${lines.map(esc).join('<br>')}</p>${u.facade ? `<img src="${esc(u.facade)}" alt="Fachada da oficina" style="border-radius:10px">` : ''}
      <a class="btn ghost sm" href="${waLink(phone, `Olá! Aqui é a equipe Partz sobre o seu cadastro (${title}).`)}" target="_blank" rel="noopener">${ico('chat')} Conversar no WhatsApp</a>
      <div class="grid2"><button class="btn danger" data-act="reject" data-id="${u.id}">Recusar</button><button class="btn good" data-act="approve" data-id="${u.id}">Aprovar</button></div></div>`;
  }).join('') : `<div class="empty"><h3>Nada para aprovar</h3></div>`;
  if (tab === 'lojas') body = DB.stores.filter(s => s.approved).map(s => {
    const sp = RULES.sponsorStatus(s);
    return `<div class="card stack" style="gap:6px"><div class="row between"><b>${esc(s.name)}</b>${stars(s)}</div>
      <div class="row wrap" style="gap:6px">${s.turboLost ? '<span class="pill bad">TURBO perdido</span>' : `<span class="pill good">TURBO ${s.turboLate || 0}/${CONFIG.TURBO_MAX_LATE}</span>`}${sp.active ? `<span class="pill ${sp.eligible ? 'good' : 'warn'}">Patrocinado ${sp.eligible ? 'no ar' : 'pausado'}</span>` : ''}<span class="pill neutral">${s.deliveryMode === 'partz' ? 'Entrega Partz' : 'Entrega própria'}</span></div>
      ${sp.active && !sp.eligible ? `<p class="small muted">${esc(sp.reason)}</p>` : ''}
      <div class="grid2"><button class="btn sm ghost" data-act="sim-late" data-id="${s.id}">Simular atraso TURBO</button><button class="btn sm ghost" data-act="turbo-restore" data-id="${s.id}" ${s.turboLost || s.turboLate ? '' : 'disabled'}>Zerar TURBO</button></div></div>`;
  }).join('');
  if (tab === 'catalogo') {
    const del = (kind, v, p = '') => `<button class="btn sm danger" data-act="extra-del" data-kind="${kind}" data-v="${esc(v)}" data-p="${esc(p)}" aria-label="Remover ${esc(v)}">×</button>`;
    const models = Object.entries(DB.extra.models).flatMap(([b, ms]) => ms.map(m => [b, m]));
    const plates = Object.entries(DB.plates);
    body = `<p class="small muted">Marcas, modelos e categorias que lojistas, mecânicos e clientes adicionaram. Remova o que estiver errado ou duplicado.</p>
      <div class="card stack" style="gap:6px"><p class="label">Marcas adicionadas</p>${DB.extra.brands.map(b => `<div class="row between"><span>${esc(b)}</span>${del('brand', b)}</div>`).join('') || '<p class="small muted">Nenhuma.</p>'}</div>
      <div class="card stack" style="gap:6px"><p class="label">Modelos adicionados</p>${models.map(([b, m]) => `<div class="row between"><span>${esc(b)} <b>${esc(m)}</b></span>${del('model', m, b)}</div>`).join('') || '<p class="small muted">Nenhum.</p>'}</div>
      <div class="card stack" style="gap:6px"><p class="label">Categorias adicionadas</p>${DB.extra.cats.map(c => `<div class="row between"><span>${esc(c)}</span>${del('cat', c)}</div>`).join('') || '<p class="small muted">Nenhuma.</p>'}</div>
      <div class="card stack" style="gap:6px"><p class="label">Placas informadas pelos usuários</p>${plates.map(([p, c]) => `<div class="row between">${plateTag(p)}<span class="small">${esc(carName(c))}</span></div>`).join('') || '<p class="small muted">Nenhuma.</p>'}</div>`;
  }
  if (tab === 'numeros') {
    const paid = DB.orders.filter(o => o.status !== 'recusado');
    const gmv = paid.reduce((a, o) => a + o.subtotal, 0), fees = paid.reduce((a, o) => a + o.fee, 0);
    const spon = DB.sponsorBuys.reduce((a, b) => a + b.value, 0);
    const courierPay = DB.orders.filter(o => o.status === 'entregue' && o.deliveryMode === 'partz').reduce((a, o) => a + o.deliveryFee, 0);
    const delivered = DB.orders.filter(o => o.status === 'entregue'), late = delivered.filter(o => o.late).length;
    body = `<div class="stats">
      <div class="card stat"><span class="small muted">Vendas (GMV)</span><b class="num">${brl(gmv)}</b></div>
      <div class="card stat"><span class="small muted">Receita taxa ${CONFIG.FEE_RATE * 100}%</span><b class="num" style="color:var(--good)">${brl(fees)}</b></div>
      <div class="card stat"><span class="small muted">Receita Patrocinado</span><b class="num" style="color:var(--good)">${brl(spon)}</b></div>
      <div class="card stat"><span class="small muted">A pagar a motoboys</span><b class="num">${brl(courierPay)}</b></div>
      <div class="card stat"><span class="small muted">Pedidos</span><b class="num">${DB.orders.length}</b></div>
      <div class="card stat"><span class="small muted">Entregas no prazo</span><b class="num">${delivered.length ? Math.round(100 * (delivered.length - late) / delivered.length) : 100}%</b></div></div>
      <button class="btn danger block" style="margin-top:16px" data-act="reset">Apagar dados de teste e recomeçar</button>`;
  }
  return { keepScroll: true, html: `<div class="view"><h1 style="margin-bottom:6px">Admin Partz</h1>
    <nav class="tabs" role="tablist">${tabs.map(([k, l, n]) => `<button role="tab" aria-selected="${tab === k}" class="${tab === k ? 'on' : ''}" data-act="admin-tab" data-tab="${k}">${l}${n ? `<span class="count">${n}</span>` : ''}</button>`).join('')}</nav>
    <div class="stack">${body}</div></div>` };
};

/* ---------- Conta ---------- */
VIEWS.conta = (_, u) => {
  const roleName = { cliente: 'Cliente', mecanico: 'Mecânico / Oficina', lojista: 'Lojista', motoboy: 'Motoboy parceiro', admin: 'Equipe Partz' }[u.role];
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.navigator.standalone;
  return `<div class="view stack lg">
    <div class="row"><span class="avatar" style="width:56px;height:56px;font-size:1.4rem">${initials(u.name)}</span><div class="grow"><h2>${esc(u.role === 'mecanico' ? u.workshop : u.name)}</h2><p class="small muted">${roleName} ${u.approved ? '' : '· <span class="pill warn">aguardando aprovação</span>'}</p></div></div>
    ${u.role === 'cliente' ? `<div class="card stack" style="gap:6px"><p class="label">Meu carro</p>${plateTag(u.plate, false)}<p>${lookupPlate(u.plate) ? esc(carName(lookupPlate(u.plate))) : 'Modelo não identificado pela placa'}</p></div>` : ''}
    ${u.role === 'mecanico' ? `<div class="card stack" style="gap:6px"><p class="label">Preço Parceiro</p>${u.approved ? '<p><span class="pill good">Liberado</span> Você vê o preço de mecânico em todas as lojas.</p>' : '<p><span class="pill warn">Em aprovação</span></p><a class="link" href="#aguardando">Pedir aprovação no WhatsApp</a>'}</div>` : ''}
    <div class="card list">
      ${ui.installEvt ? `<button class="row" style="width:100%;background:none;border:0;padding:12px 0;cursor:pointer" data-act="install">${ico('plus')}<span class="grow" style="text-align:left">Instalar o app na tela inicial</span>${ico('chev')}</button>` : ''}
      ${isIOS ? `<div class="row" style="padding:12px 0">${ico('share')}<span class="grow small">No iPhone: toque em Compartilhar e depois em “Adicionar à Tela de Início”.</span></div>` : ''}
      <a class="row" style="padding:12px 0;text-decoration:none" href="#entrar">${ico('user')}<span class="grow">Trocar de perfil (demonstração)</span>${ico('chev')}</a>
      <button class="row" style="width:100%;background:none;border:0;padding:12px 0;cursor:pointer;color:var(--bad)" data-act="logout">${ico('x')}<span class="grow" style="text-align:left">Sair</span></button>
    </div>
    <p class="small muted" style="text-align:center">Partz · protótipo ${demoFlag}<br>Dados salvos só neste aparelho.</p>
  </div>`;
};

/* ---------- Descobrir (feed de vídeos) ---------- */
const vidCache = {};
VIEWS.descobrir = (_, u) => {
  const vids = DB.videos.slice().sort((a, b) => b.createdAt - a.createdAt);
  const canPost = u && ['lojista', 'mecanico'].includes(u.role) && u.approved;
  return { noTop: true, html: `<div class="feed" id="feed">${vids.map(v => {
    const p = productById(v.productId); const s = p && storeById(p.storeId);
    const liked = DB.likes[v.id + ':' + (u ? u.id : 'anon')];
    return `<section class="clip" data-clip="${v.id}">
      ${v.hasFile ? `<video data-vid="${v.id}" muted loop playsinline preload="metadata"></video>` : `<div class="poster" style="--h:${v.hue}"><div class="shine"></div><span class="big" aria-hidden="true">${v.icon}</span><p class="hook">${v.hook}</p></div>`}
      <div class="shade"></div>
      <div class="actions">
        <button data-act="like" data-id="${v.id}" class="${liked ? 'liked' : ''}" aria-label="Curtir"><span class="circ">${ico('heart', liked ? 'fill' : '')}</span>${v.likes + (liked ? 1 : 0)}</button>
        <button data-act="share-video" data-id="${v.id}" aria-label="Compartilhar"><span class="circ">${ico('share')}</span>Enviar</button>
        ${v.hasFile ? `<button data-act="mute" aria-label="Som"><span class="circ">${ico(ui.muted ? 'mute' : 'sound')}</span>Som</button>` : ''}
      </div>
      <div class="meta">
        <span class="author">@${esc(v.authorName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ''))}</span>
        <p class="caption">${esc(v.caption)}</p>
        ${p ? `<a class="prodchip" href="#produto-${p.id}"><div>${photo(p)}</div><div style="min-width:0"><b class="small ellipsis" style="display:block">${esc(p.name)}</b><span class="small num"><b>${brl(RULES.priceFor(p, u))}</b> · ${esc(s.name)}</span></div></a>
        <a class="buynow" href="#produto-${p.id}">${I.bolt.replace('<svg', '<svg width="16" height="20" fill="currentColor"')} Comprar agora</a>` : ''}
      </div></section>`;
  }).join('')}</div>
  <div class="feed-top"><span class="wordmark">DESCOBRIR</span>${canPost ? `<a class="btn sm primary" href="#postar-video">${ico('plus')} Postar</a>` : ''}</div>`,
    after: setupFeed };
};
let feedObs = null;
function setupFeed() {
  const feed = $('#feed'); if (!feed) return;
  $$('video[data-vid]').forEach(async el => { const url = await getVideoURL(el.dataset.vid); if (url) { el.src = url; el.muted = ui.muted; } });
  feedObs && feedObs.disconnect();
  if ('IntersectionObserver' in window) {
    feedObs = new IntersectionObserver(es => es.forEach(e => { const v = e.target.querySelector('video'); if (!v) return; if (e.isIntersecting) { v.play().catch(() => {}); } else v.pause(); }), { root: feed, threshold: 0.6 });
    $$('.clip', feed).forEach(c => feedObs.observe(c));
  }
}
VIEWS['postar-video'] = (_, u) => {
  if (!u.approved) return VIEWS.aguardando('', u);
  return `<div class="view">
    ${backBtn('descobrir', 'Descobrir')}
    <div class="pagehead"><h1>Postar vídeo</h1><p class="muted">De 30 a 60 segundos. Mostre o produto funcionando: limpeza, antes e depois, instalação.</p></div>
    <form class="stack lg" data-form="video" novalidate>
      <label class="field"><span>Vídeo</span><input class="input" type="file" accept="video/*" capture="environment" id="v-file" name="file" required><small id="v-dur">Até 60 segundos.</small></label>
      <label class="field"><span>Chamada (aparece grande no vídeo)</span><input class="input" id="v-hook" name="hook" maxlength="40" required placeholder="Ex.: Farol amarelado nunca mais"></label>
      <label class="field"><span>Legenda</span><textarea class="input" id="v-caption" name="caption" maxlength="200" placeholder="Conte o que o produto faz"></textarea></label>
      <div class="field"><span>Produto do botão COMPRAR AGORA</span>${combo({ id: 'v-product', name: 'productId', kind: 'product', placeholder: 'Pesquisar produto' })}</div>
      <p class="err-msg" id="form-err" role="alert"></p>
      <button class="btn primary block" type="submit">Publicar no Descobrir</button>
    </form></div>`;
};
async function submitVideo(form) {
  const u = me(), err = m => { $('#form-err').textContent = m; };
  const file = form.file.files[0]; if (!file) return err('Escolha um vídeo.');
  if (!form.hook.value.trim()) return err('Escreva a chamada do vídeo.');
  if (!form.productId.value) return err('Escolha o produto.');
  const dur = await videoDuration(file);
  if (dur && dur > 61) return err(`O vídeo tem ${Math.round(dur)} s. O máximo é 60 s.`);
  if (dur && dur < 10) return err(`O vídeo tem ${Math.round(dur)} s. Grave pelo menos 30 s mostrando o produto.`);
  const id = uid('v');
  await putVideo(id, file);
  const s = u.role === 'lojista' ? storeById(u.storeId) : null;
  DB.videos.push({ id, authorId: u.id, storeId: s ? s.id : null, mechanicId: u.role === 'mecanico' ? u.id : null, authorName: s ? s.name : u.workshop, productId: form.productId.value, hook: esc(form.hook.value.trim()), caption: form.caption.value.trim(), likes: 0, hue: 40, icon: '🎬', hasFile: true, createdAt: now() });
  save(); toast(`${ico('check')} Vídeo publicado`); go('descobrir');
}
function videoDuration(file) { return new Promise(res => { try { const v = document.createElement('video'); v.preload = 'metadata'; v.onloadedmetadata = () => { res(v.duration); URL.revokeObjectURL(v.src); }; v.onerror = () => res(0); v.src = URL.createObjectURL(file); } catch (e) { res(0); } }); }
let idb = null;
function openIDB() { return new Promise(res => { if (idb) return res(idb); try { const r = indexedDB.open('partz-media', 1); r.onupgradeneeded = () => r.result.createObjectStore('videos'); r.onsuccess = () => { idb = r.result; res(idb); }; r.onerror = () => res(null); } catch (e) { res(null); } }); }
async function putVideo(id, blob) { vidCache[id] = URL.createObjectURL(blob); const d = await openIDB(); if (!d) return; try { d.transaction('videos', 'readwrite').objectStore('videos').put(blob, id); } catch (e) {} }
async function getVideoURL(id) {
  if (vidCache[id]) return vidCache[id];
  const d = await openIDB(); if (!d) return null;
  return new Promise(res => { try { const r = d.transaction('videos').objectStore('videos').get(id); r.onsuccess = () => { if (r.result) { vidCache[id] = URL.createObjectURL(r.result); res(vidCache[id]); } else res(null); }; r.onerror = () => res(null); } catch (e) { res(null); } });
}
function fileToDataURL(file, max = 640) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.8)); };
    img.onerror = rej; img.src = url;
  });
}

/* ============================ AÇÕES ============================ */
function setStatus(o, st) { o.status = st; o.history.push({ s: st, t: now() }); }
const ACTIONS = {
  'combo-open': el => {
    const k = COMBO[el.dataset.kind], parent = el.dataset.parent ? (document.getElementById(el.dataset.parent) || {}).value : '';
    if (k.needsParent && !parent) return toast(k.needsParent);
    ui.combo = { forId: el.dataset.for, kind: el.dataset.kind, parent };
    modal(`<div class="row between"><h3>${k.title}${parent ? ` · ${esc(parent)}` : ''}</h3><button class="iconbtn" style="background:var(--surface-2);color:var(--ink)" data-act="modal-close" aria-label="Fechar">${ico('x')}</button></div>
      <label class="searchbox" style="border:1.5px solid var(--line)">${ico('search')}<input id="combo-q" type="search" placeholder="${k.add ? 'Pesquisar ou digitar um novo' : 'Pesquisar'}" data-act-input="combo" autocomplete="off" enterkeyhint="done"></label>
      <div id="combo-list" class="combo-list" role="listbox"></div>`);
    comboFill(''); setTimeout(() => { const q = $('#combo-q'); q && q.focus(); }, 60);
  },
  'combo-pick': el => { modal(''); setComboValue(ui.combo.forId, el.dataset.v, el.dataset.l); },
  'combo-add': el => comboAdd(el.dataset.v),
  'extra-del': el => {
    const { kind, v, p } = el.dataset;
    if (kind === 'brand') { DB.extra.brands = DB.extra.brands.filter(x => x !== v); delete DB.extra.models[v]; }
    if (kind === 'model') DB.extra.models[p] = (DB.extra.models[p] || []).filter(x => x !== v);
    if (kind === 'cat') DB.extra.cats = DB.extra.cats.filter(x => x !== v);
    save(); render();
  },
  'modal-close': (el, e) => { if (e.target.closest('[data-stop]') && !el.matches('button')) return; modal(''); },
  login: el => { setMe(el.dataset.id); ui.alerted = new Set(); const u = me(); ui.car = u.plate && lookupPlate(u.plate) ? { plate: u.plate, ...lookupPlate(u.plate) } : null; go(homeFor(u)); setTimeout(checkAlerts, 50); },
  logout: () => { setMe(null); go('boas-vindas'); },
  cat: el => { ui.cat = el.dataset.cat; $$('.chip').forEach(c => c.classList.toggle('on', c === el)); refreshResults(); },
  'car-clear': () => { ui.car = null; render(); },
  'pick-car': () => {
    const b = $('#pick-brand').value, m = $('#pick-model').value, y = +$('#pick-year').value;
    if (!b || !m) return toast('Escolha marca e modelo.');
    const car = { brand: b, model: m, year: y >= 1980 && y <= 2030 ? y : null };
    const plate = ui.pendingPlate || ''; ui.pendingPlate = '';
    if (plate) { DB.plates[plate] = car; save(); }
    ui.car = { ...car, plate }; render();
  },
  addr: () => modal(`<h3>Onde entregar?</h3>
    <button class="btn ghost block" data-act="geo">${ico('pin')} Usar minha localização</button>
    <label class="field"><span>Ou digite o endereço</span><input class="input" id="addr-input" value="${esc(ui.address.label)}"></label>
    <p class="small muted">Sem mapa nesta versão: o endereço digitado usa a localização aproximada atual.</p>
    <button class="btn primary block" data-act="addr-save">Salvar</button>`),
  'addr-save': () => { const v = $('#addr-input').value.trim(); if (v) { ui.address.label = v; safe.set('partz:addr', JSON.stringify(ui.address)); } modal(''); render(); },
  geo: () => {
    if (!navigator.geolocation) return toast('Este aparelho não informa a localização.');
    navigator.geolocation.getCurrentPosition(p => { ui.address = { label: 'Minha localização atual', lat: p.coords.latitude, lng: p.coords.longitude }; safe.set('partz:addr', JSON.stringify(ui.address)); modal(''); render(); },
      () => toast('Não foi possível pegar a localização. Digite o endereço.'), { timeout: 8000 });
  },
  'geo-store': () => {
    const msg = $('#geo-msg');
    if (!navigator.geolocation) { msg.textContent = 'Este aparelho não informa a localização. Vamos usar o endereço.'; return; }
    msg.textContent = 'Pegando a localização…';
    navigator.geolocation.getCurrentPosition(p => { $('#f-lat').value = p.coords.latitude; $('#f-lng').value = p.coords.longitude; msg.textContent = 'Localização da loja salva.'; }, () => { msg.textContent = 'Não foi possível. Vamos usar o endereço.'; }, { timeout: 8000 });
  },
  'qty-local': el => { const q = $('#qty'); q.textContent = Math.max(1, Math.min(20, +q.textContent + +el.dataset.d)); },
  'add-cart': el => {
    const p = productById(el.dataset.id), qty = +($('#qty') || { textContent: 1 }).textContent;
    const cur = ui.cart[0] && productById(ui.cart[0].pid);
    const add = () => { const line = ui.cart.find(c => c.pid === p.id); if (line) line.qty += qty; else ui.cart.push({ pid: p.id, qty }); saveCart(); modal(''); render(); toast(`${ico('check')} No carrinho · <a href="#carrinho" style="color:var(--accent)">ver</a>`); };
    if (cur && cur.storeId !== p.storeId) {
      ACTIONS._pendingAdd = () => { ui.cart = []; add(); };
      return modal(`<h3>Trocar de loja?</h3><p>Seu carrinho tem peças da <b>${esc(storeById(cur.storeId).name)}</b>. Cada pedido sai de uma loja só, para chegar rápido.</p><div class="grid2"><button class="btn ghost" data-act="modal-close">Manter</button><button class="btn primary" data-act="cart-replace">Limpar e adicionar</button></div>`);
    }
    add();
  },
  'cart-replace': () => ACTIONS._pendingAdd && ACTIONS._pendingAdd(),
  'cart-qty': el => { const l = ui.cart.find(c => c.pid === el.dataset.id); if (!l) return; l.qty += +el.dataset.d; if (l.qty <= 0) ui.cart = ui.cart.filter(c => c !== l); saveCart(); render(); },
  checkout: () => go('pagamento'),
  'pay-confirm': () => confirmPayment(),
  copy: el => copyText(el.dataset.text),
  rate: el => {
    const o = DB.orders.find(x => x.id === el.dataset.id), n = +el.dataset.n, s = storeById(o.storeId);
    o.rated = n; s.ratingSum += n; s.ratingCount += 1; save(); toast(`${ico('star')} Obrigado pela avaliação!`); render();
  },
  'loja-tab': el => { ui.lojaTab = el.dataset.tab; render(); },
  'admin-tab': el => { ui.adminTab = el.dataset.tab; render(); },
  'store-open': () => { const s = myStore(); s.open = !s.open; save(); render(); },
  'order-accept': el => { const o = DB.orders.find(x => x.id === el.dataset.id); setStatus(o, 'preparando'); save(); render(); },
  'order-refuse': el => modal(`<h3>Recusar o pedido?</h3><p>O cliente recebe o dinheiro de volta. Recusar muitos pedidos derruba a avaliação.</p><div class="grid2"><button class="btn ghost" data-act="modal-close">Voltar</button><button class="btn danger" data-act="order-refuse-ok" data-id="${el.dataset.id}">Recusar</button></div>`),
  'order-refuse-ok': el => { const o = DB.orders.find(x => x.id === el.dataset.id); setStatus(o, 'recusado'); save(); modal(''); render(); },
  'order-ready': el => { const o = DB.orders.find(x => x.id === el.dataset.id); setStatus(o, 'aguardando_motoboy'); save(); render(); toast('Chamando motoboy parceiro…'); },
  'order-out': el => { const o = DB.orders.find(x => x.id === el.dataset.id); setStatus(o, 'em_rota'); save(); render(); },
  'order-delivered': el => finishDelivery(el.dataset.id),
  'test-sound': () => ding(true),
  notif: () => { try { Notification.requestPermission().then(() => render()); } catch (e) { toast('Este navegador não permite avisos.'); } },
  'sponsor-buy': el => {
    const d = +el.dataset.days, s = myStore();
    modal(`<h3>Patrocinar por ${d} dia${d > 1 ? 's' : ''}</h3><p class="eta num">${brl(d * CONFIG.SPONSOR_DAILY)}</p><p class="small muted">Pagamento via PIX ${demoFlag}</p><button class="btn primary block" data-act="sponsor-pay" data-days="${d}">Pagar (simular)</button><button class="btn ghost block" data-act="modal-close">Cancelar</button>`);
  },
  'sponsor-pay': el => {
    const d = +el.dataset.days, s = myStore();
    s.sponsorUntil = Math.max(s.sponsorUntil || 0, now()) + d * DAY;
    DB.sponsorBuys.push({ storeId: s.id, days: d, value: d * CONFIG.SPONSOR_DAILY, t: now() }); save(); modal(''); render(); toast(`${ico('check')} Patrocinado até ${dateShort(s.sponsorUntil)}`);
  },
  'compat-add': () => $('#compat-list').insertAdjacentHTML('beforeend', compatRow()),
  'compat-del': el => { const rows = $$('.compat-row'); if (rows.length > 1) el.closest('.compat-row').remove(); else el.closest('.compat-row').outerHTML = compatRow(); },
  'compat-plate': () => {
    const pl = normPlate($('#compat-plate').value), car = lookupPlate(pl);
    if (!car) return toast('Placa não encontrada na consulta. Escolha marca e modelo.');
    $('#compat-list').insertAdjacentHTML('beforeend', compatRow({ brand: car.brand, model: car.model, from: car.year, to: car.year }));
    $('#compat-plate').value = ''; $('#f-universal').checked = false;
  },
  'product-del': el => modal(`<h3>Excluir esta peça?</h3><p>Ela sai da busca na hora.</p><div class="grid2"><button class="btn ghost" data-act="modal-close">Voltar</button><button class="btn danger" data-act="product-del-ok" data-id="${el.dataset.id}">Excluir</button></div>`),
  'product-del-ok': el => { DB.products = DB.products.filter(p => p.id !== el.dataset.id); save(); modal(''); ui.lojaTab = 'produtos'; go('loja'); },
  'quote-new': () => { ui.quote = null; },
  'quote-add': el => { const q = ui.quote, l = q.items.find(i => i.pid === el.dataset.id); if (l) l.qty++; else q.items.push({ pid: el.dataset.id, qty: 1 }); render(); },
  'quote-rm': el => { ui.quote.items = ui.quote.items.filter(i => i.pid !== el.dataset.id); render(); },
  'quote-create': () => createQuote(),
  'quote-pay': el => { ui.payStep = el.dataset.id; render(); },
  'courier-online': () => { const u = me(); u.online = !u.online; save(); render(); },
  'run-accept': el => {
    const o = DB.orders.find(x => x.id === el.dataset.id);
    if (!o || o.courierId) { toast('Outro motoboy aceitou antes.'); return render(); }
    o.courierId = me().id; setStatus(o, 'motoboy_a_caminho'); save(); go('corrida-' + o.id);
  },
  'run-pickup': el => { const o = DB.orders.find(x => x.id === el.dataset.id); setStatus(o, 'em_rota'); save(); render(); },
  'run-deliver': el => finishDelivery(el.dataset.id),
  approve: el => { const u = userById(el.dataset.id); u.approved = true; if (u.role === 'lojista') storeById(u.storeId).approved = true; save(); render(); toast(`${ico('check')} Aprovado. Avise pelo WhatsApp.`); },
  reject: el => { const u = userById(el.dataset.id); if (u.role === 'lojista') DB.stores = DB.stores.filter(s => s.id !== u.storeId); DB.users = DB.users.filter(x => x !== u); save(); render(); },
  'sim-late': el => {
    const s = storeById(el.dataset.id); s.lateLog = (s.lateLog || []).concat(now()); s.turboLate = (s.turboLate || 0) + 1;
    if (s.turboLate >= CONFIG.TURBO_MAX_LATE) s.turboLost = true; save(); render();
    toast(s.turboLost ? `${esc(s.name)} perdeu o selo TURBO` : `Atraso registrado (${s.turboLate}/${CONFIG.TURBO_MAX_LATE})`);
  },
  'turbo-restore': el => { const s = storeById(el.dataset.id); s.turboLate = 0; s.turboLost = false; s.lateLog = []; save(); render(); },
  reset: () => modal(`<h3>Apagar tudo?</h3><p>Volta aos dados de exemplo. Isso apaga cadastros, pedidos e vídeos deste aparelho.</p><div class="grid2"><button class="btn ghost" data-act="modal-close">Voltar</button><button class="btn danger" data-act="reset-ok">Apagar</button></div>`),
  'reset-ok': () => { DB = migrate(seed()); save(); ui.cart = []; saveCart(); modal(''); setMe('u_admin'); render(); },
  like: el => { const u = me(), k = el.dataset.id + ':' + (u ? u.id : 'anon'); DB.likes[k] = !DB.likes[k]; save(); const v = DB.videos.find(x => x.id === el.dataset.id), on = DB.likes[k]; el.classList.toggle('liked', on); el.innerHTML = `<span class="circ">${ico('heart', on ? 'fill' : '')}</span>${v.likes + (on ? 1 : 0)}`; },
  'share-video': el => { const v = DB.videos.find(x => x.id === el.dataset.id); const text = `${stripTags(v.hook)} · Partz: ${appUrl('produto-' + v.productId)}`; try { if (navigator.share) return navigator.share({ text }).catch(() => {}); } catch (e) {} copyText(text); },
  mute: () => { ui.muted = !ui.muted; $$('video[data-vid]').forEach(v => v.muted = ui.muted); $$('[data-act=mute] .circ').forEach(c => c.innerHTML = ico(ui.muted ? 'mute' : 'sound')); },
  install: async () => { const e = ui.installEvt; if (!e) return; e.prompt(); try { await e.userChoice; } catch (x) {} ui.installEvt = null; render(); }
};
function finishDelivery(id) {
  const o = DB.orders.find(x => x.id === id), s = storeById(o.storeId);
  const hadTurbo = !s.turboLost;
  setStatus(o, 'entregue'); RULES.applyDelivery(o, s); save(); render();
  if (o.late) toast(hadTurbo && s.turboLost ? `${esc(s.name)} perdeu o selo TURBO (3 atrasos)` : 'Entregue com atraso', '', 4000);
  else toast(`${ico('check')} Entregue no prazo`);
}

/* delegação de eventos */
document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); ui.payStep = null; return go(g.dataset.go); }
  const a = e.target.closest('[data-act]'); if (!a) return;
  const fn = ACTIONS[a.dataset.act]; if (!fn) return;
  if (a.dataset.act === 'modal-close' && a.classList.contains('modal-bg') && e.target !== a) return;
  if (a.tagName === 'BUTTON' || a.dataset.act === 'modal-close') e.preventDefault();
  fn(a, e);
});
document.addEventListener('submit', async e => {
  const f = e.target.closest('[data-form]'); if (!f) return; e.preventDefault();
  const btn = f.querySelector('[type=submit]'); btn && (btn.disabled = true);
  try {
    if (f.dataset.form === 'signup') await submitSignup(f);
    if (f.dataset.form === 'product') submitProduct(f);
    if (f.dataset.form === 'video') await submitVideo(f);
    if (f.dataset.form === 'card') confirmPayment();
    if (f.dataset.form === 'plate') {
      const pl = normPlate(f.plate.value);
      if (!validPlate(pl)) toast('Placa inválida. Ex.: BRA2E19');
      else if (!lookupPlate(pl)) { ui.pendingPlate = pl; render(); toast('Não achamos essa placa. Escolha ou adicione o carro.'); }
      else { ui.car = { plate: pl, ...lookupPlate(pl) }; render(); }
    }
  } catch (x) { console.error(x); toast('Não deu certo: ' + esc(x.message)); }
  finally { btn && btn.isConnected && (btn.disabled = false); }
});
let inputTimer = null;
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'combo-q') { e.preventDefault(); const first = $('#combo-list .opt'); first && first.click(); }
});
document.addEventListener('input', e => {
  const el = e.target;
  const m = el.dataset.mask;
  if (m === 'cpf') el.value = maskCPF(el.value);
  if (m === 'cnpj') el.value = maskCNPJ(el.value);
  if (m === 'doc') el.value = maskDoc(el.value);
  if (m === 'phone') el.value = maskPhone(el.value);
  if (m === 'plate') el.value = normPlate(el.value);
  if (el.dataset.actInput === 'combo') comboFill(el.value);
  if (el.id === 'f-plate' && el.value.length === 7) {
    const car = lookupPlate(el.value), hint = $('#car-hint');
    if (car) { setComboValue('f-brand', car.brand, car.brand); setComboValue('f-model', car.model, car.model); $('#f-year').value = car.year || ''; hint.textContent = `Achamos: ${carName(car)}.`; }
    else if (hint) hint.textContent = 'Não achamos essa placa. Escolha a marca e o modelo, ou adicione.';
  }
  if (el.dataset.actInput === 'q') { ui.q = el.value; clearTimeout(inputTimer); inputTimer = setTimeout(refreshResults, 150); }
  if (el.dataset.bind && ui.quote) {
    ui.quote[el.dataset.bind] = el.value;
    if (el.dataset.live !== undefined) { const lab = parseMoney(el.value); $('#quote-sum').innerHTML = quoteSummary(quoteCalc({ ...ui.quote, labor: isFinite(lab) ? lab : 0 }, me()), true); }
    if (el.dataset.rerender !== undefined) { clearTimeout(inputTimer); inputTimer = setTimeout(() => { const id = el.id, pos = el.selectionStart; render(); const n = document.getElementById(id); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (x) {} } }, 350); }
  }
});
document.addEventListener('change', async e => {
  const el = e.target, act = el.dataset.actChange;
  if (act === 'pay') { ui.payMethod = el.value; }
  if (act === 'dmode') { const s = myStore(); s.deliveryMode = el.value; save(); render(); toast(`${ico('check')} ${el.value === 'partz' ? 'Entrega pelo Partz' : 'Entrega própria'} ativada`); }
  if (act === 'photo' && el.files[0]) { productPhoto = await fileToDataURL(el.files[0]); $('#photo-prev').innerHTML = `<img class="ph" src="${productPhoto}" alt="">`; }
  if (el.id === 'v-file' && el.files[0]) { const d = await videoDuration(el.files[0]); $('#v-dur').textContent = d ? `${Math.round(d)} segundos${d > 61 ? ' · passa do máximo de 60 s' : ''}` : 'Até 60 segundos.'; }
});

/* sincroniza entre abas (cliente numa aba, loja na outra) */
const LIVE = new Set(['loja', 'pedido', 'pedidos', 'motoboy', 'corrida', 'admin', 'oficina', 'orcamento', 'pagar']);
function onExternalChange() {
  DB = loadDB(); checkAlerts();
  const typing = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
  if (LIVE.has(currentRoute) && !typing && !$('#modal').innerHTML) { const y = window.scrollY; render(); window.scrollTo(0, y); }
}
if (bc) bc.onmessage = onExternalChange;
window.addEventListener('storage', e => { if (e.key === KEY) onExternalChange(); });
setInterval(() => { $$('[data-eta]').forEach(el => { const o = DB.orders.find(x => x.id === el.dataset.eta); if (o) el.textContent = etaText(o); }); }, 15000);
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); ui.installEvt = e; if (['inicio', 'conta'].includes(currentRoute)) render(); });

/* PWA: service worker só fora de iframes e em https/localhost */
try {
  if ('serviceWorker' in navigator && window.top === window.self && /^(https:|http:\/\/localhost|http:\/\/127)/.test(location.href) && !window.PARTZ_NO_SW)
    navigator.serviceWorker.register('sw.js').catch(() => {});
} catch (e) {}

if (!safe.get(KEY)) save();
render();
setTimeout(checkAlerts, 300);
