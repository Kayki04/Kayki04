/* Partz · a peça certa, em 30 minutos.
 * PWA de arquivo único. Sem firebase-config.js preenchido, os dados ficam no navegador e o pagamento é
 * simulado (modo demonstração). Com ele, o app entra no MODO ONLINE: login com WhatsApp + senha, dados no
 * Firebase (cloud.js) e pagamento de verdade pelo servidor (partz/server). As regras de negócio estão em funções puras logo abaixo (RULES) para
 * serem levadas ao servidor quando houver backend. */
'use strict';

/* ============================ CONFIG E REGRAS ============================ */
const CONFIG = {
  SHOW_DEMO: true,                   // lista de perfis de demonstração (desligar no lançamento)
  OWNER_PHONE: '21959240452',        // quem entra com este WhatsApp vai direto para o painel do dono
  PARTZ_WHATSAPP: '5521987368226',   // WhatsApp comercial do Partz: aprovações, dúvidas, senha esquecida
  FEE_OWN: 0.095,                    // taxa do Partz quando a loja entrega (ou o cliente retira)
  FEE_PARTZ: 0.135,                  // taxa do Partz quando a entrega é pelo motoboy do Partz
  CARD_EXTRA: 0.01,                  // no cartão a loja paga +1% (o resto do custo do cartão o Partz paga)
  PROMO_DAYS: 50,                    // loja nova: X dias sem taxa do Partz a partir da aprovação (paga só o custo do pagamento)
  PIX_COST: 1.99,                    // custo do PIX na Asaas por venda (usado na promoção)
  CARD_COST_PCT: 0.0299,             // custo do cartão na Asaas (usado na promoção)
  CARD_COST_FIXED: 0.49,
  SPONSOR_DAILY: 5,                  // (antigo) R$ por dia do Patrocinado da loja inteira
  ADS_PRODUCT_DAY: 2,                // Patrocinado de um produto: R$ por dia (no bairro)
  ADS_STORE_DAY: 4,                  // Patrocinado da loja inteira: R$ por dia (no bairro)
  SPONSOR_MIN_REVIEWS: 5,            // a nota mínima só vale a partir de X avaliações (loja nova não é punida)
  TURBO_MAX_LATE: 3,                 // atrasos em entregas TURBO até perder o selo
  SPONSOR_MIN_RATING: 4.3,           // abaixo disso o Patrocinado fica suspenso
  SPONSOR_LATE_WINDOW_DAYS: 7,       // atraso nesses dias suspende o Patrocinado
  COURIER_RADIUS_KM: 5,              // raio em que o motoboy vê entregas
  ACCEPT_MIN: 3,                     // minutos para a loja aceitar; depois o pedido é cancelado
  RETURN_DAYS: 7,                    // prazo para pedir troca
  MAX_INSTALLMENTS: 3,               // parcelas sem juros no cartão
  MIN_INSTALLMENT: 20,               // valor mínimo de cada parcela
  RELEASE_PIX_DAYS: 1,               // venda no PIX libera na carteira X dias depois da entrega
  RELEASE_CARD_DAYS: 30,             // venda no cartão libera X dias depois da venda
  MIN_WITHDRAW: 10,                  // saque mínimo
  REQUEST_RADIUS_KM: 8,              // lojas que recebem a cotação por foto
  DELIVERY_BASE: 6.9,                // taxa de entrega Partz: base + por km
  DELIVERY_PER_KM: 1.5,
  // Endereço inicial antes de a pessoa informar o dela. Online começa no Rio; a demonstração usa lojas de exemplo em SP.
  CENTER: (window.PARTZ_FIREBASE && window.PARTZ_FIREBASE.apiKey)
    ? { lat: -22.9068, lng: -43.1729, label: 'Centro · Rio de Janeiro' }
    : { lat: -23.5614, lng: -46.6559, label: 'Av. Paulista, 1578 · Bela Vista' }
};
const TIERS = {
  turbo:  { label: 'TURBO',  min: 30, eta: '30 min', cls: 't-turbo' },
  rapido: { label: 'RÁPIDO', min: 45, eta: '45 min', cls: 't-rapido' },
  normal: { label: 'NORMAL', min: 90, eta: '1h30',   cls: 't-normal' }
};
const TIER_ORDER = ['turbo', 'rapido', 'normal'];
const CATS = ['Freios', 'Motor', 'Filtros', 'Suspensão', 'Elétrica', 'Iluminação', 'Lataria', 'Estética', 'Limpeza', 'Acessórios'];
/* Tipos de veículo e catálogo base. Marcas e modelos que faltarem os usuários adicionam pelo app. */
const VTYPES = ['Carro', 'Moto', 'Van', 'Caminhão'];
const VICON = { Carro: 'car', Moto: 'bike', Van: 'van', Caminhão: 'truck' };
const VEHICLES = {
  Carro: {
    Chevrolet: ['Onix', 'Prisma', 'Tracker', 'S10', 'Celta'],
    Volkswagen: ['Gol', 'Polo', 'T-Cross', 'Saveiro', 'Fox'],
    Fiat: ['Argo', 'Mobi', 'Strada', 'Toro', 'Uno'],
    Hyundai: ['HB20', 'Creta'],
    Toyota: ['Corolla', 'Hilux', 'Yaris'],
    Honda: ['Civic', 'Fit', 'HR-V', 'City'],
    Renault: ['Kwid', 'Sandero', 'Duster'],
    Ford: ['Ka', 'Ranger', 'EcoSport']
  },
  Moto: {
    Honda: ['CG 160', 'Biz 125', 'Pop 110i', 'CB 300F', 'XRE 300', 'PCX 160', 'NXR 160 Bros'],
    Yamaha: ['Factor 150', 'Fazer 250', 'NMax 160', 'Lander 250', 'Crosser 150', 'MT-03'],
    Suzuki: ['Burgman 125', 'V-Strom 650'],
    Kawasaki: ['Ninja 400', 'Z400'],
    BMW: ['G 310 R', 'F 850 GS'],
    Shineray: ['Jet 50', 'XY 150']
  },
  Van: {
    Fiat: ['Ducato', 'Fiorino', 'Doblò'],
    'Mercedes-Benz': ['Sprinter', 'Vito'],
    Renault: ['Master', 'Kangoo'],
    Peugeot: ['Boxer', 'Partner', 'Expert'],
    'Citroën': ['Jumper', 'Jumpy'],
    Ford: ['Transit'],
    Hyundai: ['HR'],
    Kia: ['Bongo']
  },
  'Caminhão': {
    'Mercedes-Benz': ['Accelo', 'Atego', 'Axor'],
    Volkswagen: ['Delivery', 'Constellation'],
    Ford: ['Cargo'],
    Iveco: ['Daily', 'Tector'],
    Volvo: ['VM', 'FH'],
    Scania: ['P 320', 'R 450']
  }
};
const STATUS = {
  aguardando_pagamento: 'Aguardando pagamento', novo: 'Pedido novo', preparando: 'Loja separando a peça', aguardando_motoboy: 'Procurando motoboy',
  motoboy_a_caminho: 'Motoboy indo à loja', em_rota: 'Saiu para entrega', pronto_retirada: 'Pronto para retirar', entregue: 'Entregue', recusado: 'Recusado pela loja'
};
const DAY = 86400000;
const DELIVERY_STEP = 1.5;   // km de cada faixa de preço da entrega própria

const RULES = {
  /* Cliente final NUNCA vê o preço de mecânico: só mecânico aprovado recebe priceMec. */
  canSeePartnerPrice: u => !!(u && u.role === 'mecanico' && u.approved),
  priceFor: (p, u) => RULES.canSeePartnerPrice(u) ? p.priceMec : p.priceCli,
  feeRate: mode => mode === 'partz' ? CONFIG.FEE_PARTZ : CONFIG.FEE_OWN,
  /* Taxa do Partz no pedido. Loja nos primeiros PROMO_DAYS dias depois da aprovação: só o custo do pagamento (PIX ou cartão).
     Depois: PIX taxa normal; cartão taxa normal + CARD_EXTRA. */
  promoUntil: s => (s && s.approvedAt ? s.approvedAt + CONFIG.PROMO_DAYS * DAY : 0),
  inPromo: (s, t = Date.now()) => t < RULES.promoUntil(s),
  platformFee(subtotal, mode, pay = 'pix', store = null, deliveryFee = 0, t = Date.now()) {
    if (RULES.inPromo(store, t)) return pay === 'cartao' ? round2((subtotal + deliveryFee) * CONFIG.CARD_COST_PCT + CONFIG.CARD_COST_FIXED) : CONFIG.PIX_COST;
    return round2(subtotal * (RULES.feeRate(mode) + (pay === 'cartao' ? CONFIG.CARD_EXTRA : 0)));
  },
  deliveryFee: (mode, distKm) => mode === 'partz' ? round2(CONFIG.DELIVERY_BASE + CONFIG.DELIVERY_PER_KM * distKm) : 0,
  /* Entrega própria da loja (como no iFood): raio máximo, preço por faixa de 1,5 km e frete grátis a partir de um valor. */
  storeDelivery(s) {
    const d = (s && s.delivery) || {};
    const radiusKm = Math.max(DELIVERY_STEP, Math.min(30, +d.radiusKm || 6));
    const n = Math.ceil(radiusKm / DELIVERY_STEP - 1e-9);
    const bands = Array.from({ length: n }, (_, i) => { const v = d.bands && d.bands[i]; return v === undefined || v === null || v === '' || !isFinite(+v) ? (d.bands && d.bands.length ? +d.bands[d.bands.length - 1] || 0 : 0) : Math.max(0, round2(+v)); });
    return { radiusKm, bands, freeAbove: Math.max(0, +d.freeAbove || 0) };
  },
  canDeliver: (s, distKm) => !s || s.deliveryMode === 'partz' || distKm <= RULES.storeDelivery(s).radiusKm + 1e-9,
  deliveryFeeFor(s, mode, distKm, subtotal = 0) {
    if (mode === 'retirada') return 0;
    if (mode === 'partz') return RULES.deliveryFee('partz', distKm);
    const c = RULES.storeDelivery(s);
    if (c.freeAbove && subtotal >= c.freeAbove) return 0;
    return c.bands[Math.min(c.bands.length - 1, Math.floor(distKm / DELIVERY_STEP))] || 0;
  },
  effectiveTier: (p, s) => (p.tier === 'turbo' && s && s.turboLost) ? 'rapido' : p.tier,
  slowestTier: tiers => tiers.reduce((a, t) => TIER_ORDER.indexOf(t) > TIER_ORDER.indexOf(a) ? t : a, 'turbo'),
  rating: s => s.ratingCount ? s.ratingSum / s.ratingCount : 0,
  sponsorStatus(s, t = Date.now()) {
    const q = RULES.sponsorQuality(s, t);
    if (!s.sponsorUntil || s.sponsorUntil < t) return { active: false, eligible: false, ok: q.ok, reason: q.ok ? 'Sem plano ativo' : q.reason };
    return { active: true, eligible: q.ok, ok: q.ok, reason: q.reason };
  },
  /* Regras de qualidade para aparecer em 1º (vale para todo patrocínio). */
  sponsorQuality(s, t = Date.now()) {
    const r = RULES.rating(s);
    if ((s.ratingCount || 0) >= CONFIG.SPONSOR_MIN_REVIEWS && r < CONFIG.SPONSOR_MIN_RATING) return { ok: false, reason: `Avaliação ${fmtRating(r)} abaixo de ${fmtRating(CONFIG.SPONSOR_MIN_RATING)}` };
    const late = (s.lateLog || []).filter(x => x > t - CONFIG.SPONSOR_LATE_WINDOW_DAYS * DAY).length;
    if (late) return { ok: false, reason: `${late} entrega(s) atrasada(s) nos últimos ${CONFIG.SPONSOR_LATE_WINDOW_DAYS} dias` };
    return { ok: true, reason: '' };
  },
  _oldSponsor(s, t = Date.now()) {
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
    if (p.universal) return !p.forTypes || !p.forTypes.length || p.forTypes.includes(car.type || 'Carro');
    const t = car.type || 'Carro';
    if (!car.brand) return (p.compat || []).some(c => (c.type || 'Carro') === t);
    return (p.compat || []).some(c => (c.type || 'Carro') === t && c.brand === car.brand && c.model === car.model && (!car.year || (car.year >= c.from && car.year <= c.to)));
  }
};

/* ============================ UTILITÁRIOS ============================ */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const round2 = v => Math.round(v * 100) / 100;
const pct = v => (v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%';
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
const maskPhone = v => { let d = onlyDigits(v); if (d.length > 11 && d.startsWith('55')) d = d.slice(2); d = d.slice(0, 11); return d.length > 10 ? d.replace(/(\d{2})(\d{5})(\d{0,4})/, '($1) $2-$3') : d.replace(/(\d{2})(\d{4})(\d{0,4})/, '($1) $2-$3').replace(/[-( )]+$/, ''); };
const waNumber = v => { const d = onlyDigits(v); return d.startsWith('55') ? d : '55' + d; };
const waLink = (num, text) => `https://wa.me/${num ? waNumber(num) : ''}?text=${encodeURIComponent(text)}`;
const appUrl = hash => location.href.split('#')[0] + '#' + hash;

const MEM = {};  // usado quando o navegador bloqueia o armazenamento (modo anônimo, navegador de app)
const safe = {
  get(k, s) { try { return (s || window.localStorage).getItem(k); } catch (e) { return k in MEM ? MEM[k] : null; } },
  set(k, v, s) { try { (s || window.localStorage).setItem(k, v); return true; } catch (e) { MEM[k] = String(v); return false; } },
  del(k, s) { try { (s || window.localStorage).removeItem(k); } catch (e) { delete MEM[k]; } }
};
let SS; try { SS = window.sessionStorage; SS.getItem('x'); } catch (e) { SS = null; }

/* ============================ HORÁRIO, CÓDIGOS ============================ */
const DEFAULT_HOURS = { wk: ['08:00', '18:00'], sat: ['08:00', '13:00'], sun: null };
const WEEKDAY = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const toMin = hm => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + (m || 0); };
const dayKey = d => d === 0 ? 'sun' : d === 6 ? 'sat' : 'wk';
/* Loja sem horário cadastrado fica aberta enquanto o botão "Aberta" estiver ligado. */
function storeIsOpen(s, t = now()) {
  if (!s.open) return false;
  if (!s.hours) return true;
  const d = new Date(t), v = s.hours[dayKey(d.getDay())];
  if (!v) return false;
  const m = d.getHours() * 60 + d.getMinutes();
  return m >= toMin(v[0]) && m < toMin(v[1]);
}
function nextOpenText(s, t = now()) {
  if (!s.open) return 'fechada pela loja agora';
  if (!s.hours) return 'aberta agora';
  const d0 = new Date(t), m0 = d0.getHours() * 60 + d0.getMinutes();
  for (let i = 0; i < 8; i++) {
    const d = new Date(t + i * DAY), v = s.hours[dayKey(d.getDay())];
    if (!v || (i === 0 && m0 >= toMin(v[0]))) continue;
    return `abre ${i === 0 ? 'hoje' : i === 1 ? 'amanhã' : WEEKDAY[d.getDay()]} às ${v[0].replace(/^0/, '')}`;
  }
  return 'sem horário de abertura';
}
function hoursText(s) {
  if (!storeIsOpen(s)) return 'Fechada · ' + nextOpenText(s);
  if (!s.hours) return 'Aberta agora';
  const v = s.hours[dayKey(new Date().getDay())];
  return `Aberta até ${v[1].replace(/^0/, '')}`;
}
const newCode = () => String(1000 + Math.floor(Math.random() * 9000));

/* ============================ ILUSTRAÇÕES DE PRODUTO ============================
   Desenhos próprios, num estilo só, para quando a loja ainda não mandou foto. */
const SH = '<ellipse cx="60" cy="106" rx="36" ry="5" fill="#12141A" opacity=".08"/>';
const ILL = {
  pad: `${SH}<g transform="translate(10 16)"><path d="M14 30q2-14 22-16h40q20 2 22 16l-4 26q-38 10-76 0z" fill="#B9BFC8"/><path d="M22 32q2-8 16-9h36q14 1 16 9l-3 19q-33 8-66 0z" fill="#4B515B"/></g><path d="M14 34q2-14 22-16h40q20 2 22 16l-4 26q-38 10-76 0z" fill="#9AA1AC"/><path d="M22 36q2-8 16-9h36q14 1 16 9l-3 19q-33 8-66 0z" fill="#30353E"/><path d="M30 41h52" stroke="#3E444E" stroke-width="2"/><rect x="50" y="14" width="12" height="8" rx="2" fill="#C9CED6"/>`,
  disc: `${SH}<circle cx="60" cy="58" r="44" fill="#7F8794"/><circle cx="60" cy="58" r="40" fill="#B4BBC5"/>${Array.from({ length: 12 }, (_, i) => { const a = i * Math.PI / 6; return `<circle cx="${(60 + 31 * Math.cos(a)).toFixed(1)}" cy="${(58 + 31 * Math.sin(a)).toFixed(1)}" r="2.2" fill="#7F8794"/>`; }).join('')}<circle cx="60" cy="58" r="21" fill="#6B7380"/><circle cx="60" cy="58" r="8" fill="#2F343D"/>${Array.from({ length: 5 }, (_, i) => { const a = i * 2 * Math.PI / 5 - Math.PI / 2; return `<circle cx="${(60 + 14 * Math.cos(a)).toFixed(1)}" cy="${(58 + 14 * Math.sin(a)).toFixed(1)}" r="2.6" fill="#2F343D"/>`; }).join('')}`,
  oilfilter: `${SH}<rect x="33" y="28" width="54" height="72" rx="9" fill="#1E4FA6"/><rect x="33" y="28" width="54" height="12" rx="6" fill="#163E85"/><rect x="40" y="52" width="40" height="26" rx="3" fill="#F5F7FA"/><rect x="45" y="58" width="22" height="4" rx="2" fill="#1E4FA6"/><rect x="45" y="66" width="30" height="3" rx="1.5" fill="#B9C2D0"/><rect x="45" y="71" width="18" height="3" rx="1.5" fill="#B9C2D0"/><rect x="38" y="96" width="44" height="6" rx="3" fill="#2F343D"/>`,
  airfilter: `${SH}<rect x="14" y="34" width="92" height="58" rx="7" fill="#2B2F37"/><rect x="21" y="41" width="78" height="44" rx="3" fill="#F2B544"/>${Array.from({ length: 12 }, (_, i) => `<path d="M${27 + i * 6} 41v44" stroke="#D38E22" stroke-width="2"/>`).join('')}`,
  oil: `${SH}<path d="M40 34h22v-6h-4v-8h16v8h-4v6h8q12 0 12 12v52q0 6-6 6H38q-6 0-6-6V42q0-8 8-8z" fill="#F0B81C"/><path d="M76 40h6q8 0 8 8v14" stroke="#C99608" stroke-width="5" fill="none"/><rect x="58" y="14" width="18" height="10" rx="2" fill="#12141A"/><rect x="38" y="54" width="46" height="34" rx="3" fill="#12141A"/><rect x="44" y="61" width="26" height="5" rx="2.5" fill="#F0B81C"/><rect x="44" y="71" width="34" height="3" rx="1.5" fill="#5B616E"/><rect x="44" y="77" width="20" height="3" rx="1.5" fill="#5B616E"/>`,
  battery: `${SH}<rect x="26" y="28" width="12" height="12" rx="2" fill="#C8352E"/><rect x="82" y="28" width="12" height="12" rx="2" fill="#7F8794"/><rect x="16" y="38" width="88" height="62" rx="6" fill="#2A2E36"/><rect x="16" y="38" width="88" height="12" rx="5" fill="#3A3F48"/><rect x="26" y="60" width="68" height="26" rx="3" fill="#E9EBEF"/><path d="M36 73h10M41 68v10M74 73h10" stroke="#2A2E36" stroke-width="3" stroke-linecap="round"/>`,
  bulb: `${SH}<circle cx="60" cy="42" r="26" fill="#EEF3FA" stroke="#C8D2DF" stroke-width="2"/><path d="M52 50q8-14 16 0M54 40h12" stroke="#B48A1C" stroke-width="2.5" fill="none" stroke-linecap="round"/><rect x="49" y="64" width="22" height="10" fill="#CDD2DA"/><rect x="38" y="74" width="44" height="6" rx="2" fill="#6B7380"/><rect x="44" y="80" width="32" height="12" rx="2" fill="#8E96A2"/><rect x="49" y="92" width="5" height="10" fill="#B4BBC5"/><rect x="58" y="92" width="5" height="10" fill="#B4BBC5"/><rect x="67" y="92" width="5" height="10" fill="#B4BBC5"/>`,
  plug: `${SH}<g transform="rotate(-28 60 60)"><rect x="56" y="6" width="8" height="10" rx="2" fill="#8E96A2"/><path d="M52 16h16v34H52z" fill="#F4F3EF" stroke="#D7DAE0" stroke-width="2"/><path d="M53 24h14M53 31h14M53 38h14" stroke="#D7DAE0" stroke-width="2"/><path d="M47 50h26l3 7-3 7H47l-3-7z" fill="#A8AFB9"/><rect x="53" y="64" width="14" height="26" fill="#C3C8CF"/>${Array.from({ length: 6 }, (_, i) => `<path d="M53 ${67 + i * 4}l14 2" stroke="#8E96A2" stroke-width="1.6"/>`).join('')}<path d="M58 90v8h6" stroke="#6B7380" stroke-width="3" fill="none"/></g>`,
  shock: `${SH}<circle cx="60" cy="14" r="7" fill="none" stroke="#5B616E" stroke-width="4"/><rect x="57" y="20" width="6" height="22" fill="#D3D8DF"/><rect x="47" y="42" width="26" height="50" rx="4" fill="#2F343D"/><path d="M40 30l40 7-40 7 40 7-40 7 40 7-40 7 40 7" stroke="#D2443C" stroke-width="5" fill="none" stroke-linecap="round"/><circle cx="60" cy="100" r="6" fill="none" stroke="#5B616E" stroke-width="4"/>`,
  clutch: `${SH}<circle cx="60" cy="58" r="44" fill="#9C7650"/><circle cx="60" cy="58" r="33" fill="#4B515B"/>${Array.from({ length: 6 }, (_, i) => { const a = i * Math.PI / 3; return `<rect x="${(60 + 22 * Math.cos(a) - 5).toFixed(1)}" y="${(58 + 22 * Math.sin(a) - 3).toFixed(1)}" width="10" height="6" rx="2" fill="#C9CED6" transform="rotate(${i * 60} ${(60 + 22 * Math.cos(a)).toFixed(1)} ${(58 + 22 * Math.sin(a)).toFixed(1)})"/>`; }).join('')}<circle cx="60" cy="58" r="11" fill="#9AA1AC"/><circle cx="60" cy="58" r="5" fill="#2F343D"/>`,
  belt: `${SH}<rect x="14" y="34" width="92" height="52" rx="26" fill="none" stroke="#2A2E36" stroke-width="11"/><rect x="20" y="40" width="80" height="40" rx="20" fill="none" stroke="#4B515B" stroke-width="3" stroke-dasharray="4 4"/>`,
  wiper: `${SH}<path d="M16 96L104 26" stroke="#2A2E36" stroke-width="7" stroke-linecap="round"/><path d="M22 86L98 26" stroke="#5B616E" stroke-width="4" stroke-linecap="round"/><rect x="52" y="54" width="16" height="9" rx="2" fill="#8E96A2" transform="rotate(-38 60 58)"/>`,
  wax: `${SH}<path d="M24 54v28q0 10 36 10t36-10V54" fill="#E6EAF0"/><ellipse cx="60" cy="54" rx="36" ry="12" fill="#F0B81C"/><ellipse cx="60" cy="52" rx="30" ry="8" fill="#F6CC52"/><rect x="34" y="68" width="52" height="12" rx="2" fill="#12141A"/><rect x="40" y="72" width="22" height="4" rx="2" fill="#F0B81C"/>`,
  tree: `${SH}<path d="M60 6v14" stroke="#9AA1AC" stroke-width="2"/><path d="M60 18l16 20h-8l14 18h-9l15 20H32l15-20h-9l14-18h-8z" fill="#2E9E5B"/><path d="M60 18l16 20h-8l14 18h-9l15 20H60z" fill="#258A4E"/><rect x="55" y="76" width="10" height="16" fill="#7A5A3A"/>`,
  spray: `${SH}<path d="M42 44h24l4 8v46q0 5-5 5H43q-5 0-5-5V52z" fill="#3D78F2"/><rect x="44" y="64" width="20" height="22" rx="2" fill="#F5F7FA"/><path d="M44 30h22l6 6v8H44z" fill="#2A2E36"/><path d="M72 36h10" stroke="#2A2E36" stroke-width="4" stroke-linecap="round"/><rect x="80" y="62" width="10" height="34" rx="3" fill="#8A5F3B"/><rect x="77" y="48" width="16" height="16" rx="3" fill="#F2B544"/>`,
  chain: `${SH}<circle cx="60" cy="58" r="38" fill="none" stroke="#2A2E36" stroke-width="7" stroke-dasharray="7 4"/>${Array.from({ length: 18 }, (_, i) => { const a = i * Math.PI / 9; return `<rect x="${(60 + 28 * Math.cos(a) - 4).toFixed(1)}" y="${(58 + 28 * Math.sin(a) - 4).toFixed(1)}" width="8" height="8" rx="1.5" fill="#6B7380" transform="rotate(${i * 20} ${(60 + 28 * Math.cos(a)).toFixed(1)} ${(58 + 28 * Math.sin(a)).toFixed(1)})"/>`; }).join('')}<circle cx="60" cy="58" r="27" fill="#6B7380"/><circle cx="60" cy="58" r="19" fill="#B4BBC5"/>${Array.from({ length: 5 }, (_, i) => { const a = i * 2 * Math.PI / 5; return `<circle cx="${(60 + 11 * Math.cos(a)).toFixed(1)}" cy="${(58 + 11 * Math.sin(a)).toFixed(1)}" r="3.4" fill="#6B7380"/>`; }).join('')}<circle cx="60" cy="58" r="4" fill="#2F343D"/>`,
  tire: `${SH}<circle cx="60" cy="58" r="44" fill="#2A2E36"/><circle cx="60" cy="58" r="44" fill="none" stroke="#3E444E" stroke-width="6" stroke-dasharray="5 5"/><circle cx="60" cy="58" r="24" fill="#B4BBC5"/><circle cx="60" cy="58" r="7" fill="#5B616E"/>`,
  lever: `${SH}<path d="M24 82q30-6 66-44" stroke="#8E96A2" stroke-width="9" stroke-linecap="round" fill="none"/><circle cx="90" cy="36" r="10" fill="#5B616E"/><circle cx="90" cy="36" r="4" fill="#B4BBC5"/>`,
  bumper: `${SH}<path d="M14 60q0-14 14-16h64q14 2 14 16v14q0 6-6 6H20q-6 0-6-6z" fill="#3A3F49"/><path d="M22 58h76v10H22z" fill="#23262D"/><rect x="26" y="61" width="12" height="4" rx="2" fill="#F0B81C"/><rect x="82" y="61" width="12" height="4" rx="2" fill="#F0B81C"/><path d="M44 62h32" stroke="#5B616E" stroke-width="3"/>`,
  door: `${SH}<path d="M26 24h46l22 30v44q0 4-4 4H30q-4 0-4-4z" fill="#3D7BD9"/><path d="M32 30h38l18 24H32z" fill="#BFD6F5"/><rect x="66" y="66" width="14" height="4" rx="2" fill="#12141A"/><path d="M26 58h68" stroke="#2F62AD" stroke-width="2"/>`,
  box: `${SH}<path d="M60 24l40 16-40 16-40-16z" fill="#EDD3A2"/><path d="M20 40v42l40 18V56z" fill="#DDBA7E"/><path d="M100 40v42L60 100V56z" fill="#CCA567"/><path d="M40 32l40 16v12" stroke="#B88E4E" stroke-width="5" fill="none"/>`
};
function illKey(p) {
  const n = normTxt(p.name);
  const rules = [['pastilha', 'pad'], ['disco', 'disc'], ['filtro de oleo', 'oilfilter'], ['filtro de ar', 'airfilter'], ['bateria', 'battery'], ['lampada', 'bulb'], [' led', 'bulb'], ['farol', 'bulb'], ['vela', 'plug'], ['amortecedor', 'shock'], ['embreagem', 'clutch'], ['correia', 'belt'], ['palheta', 'wiper'], ['cera', 'wax'], ['aromatizante', 'tree'], ['limpeza', 'spray'], ['shampoo', 'spray'], ['pretinho', 'spray'], ['silicone', 'spray'], ['limpa', 'spray'], ['para-choque', 'bumper'], ['parachoque', 'bumper'], ['capo', 'bumper'], ['para-lama', 'bumper'], ['paralama', 'bumper'], ['grade', 'bumper'], ['porta', 'door'], ['retrovisor', 'door'], ['tampa', 'door'], ['kit relacao', 'chain'], ['corrente', 'chain'], ['pneu', 'tire'], ['manete', 'lever'], ['oleo', 'oil'], ['filtro', 'oilfilter']];
  const hit = rules.find(([k]) => n.includes(k)); if (hit) return hit[1];
  return { Freios: 'pad', Motor: 'plug', Filtros: 'oilfilter', Suspensão: 'shock', Elétrica: 'battery', Iluminação: 'bulb', Lataria: 'bumper', Estética: 'wax', Limpeza: 'spray', Acessórios: 'tree' }[p.cat] || 'box';
}
const illSVG = k => `<svg viewBox="0 0 120 120" aria-hidden="true">${ILL[k] || ILL.box}</svg>`;

/* ============================ ÍCONES ============================ */
const I = {
  bolt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 1L3 14h7.5L9 23l11-14h-7.5z"/></svg>',
  zap: '<path d="M13 2.5L4.5 13.5h6.5l-1 8 8.5-11h-6.5z"/>',
  c_freios: '<circle cx="11" cy="12" r="8"/><circle cx="11" cy="12" r="2.6"/><path d="M11 4v2.2M11 17.8V20M3 12h2.2M16.8 12H19"/><path d="M17.5 6.5l3.5 1.5v8l-3.5 1.5"/>',
  c_motor: '<path d="M4 10h2V8h3V6h6v2h3l2 2h1v6h-1l-2 2H8l-2-2H4z"/><path d="M2 11v4M10 12h4"/>',
  c_filtros: '<rect x="6" y="6" width="12" height="15" rx="2.5"/><path d="M9 3h6v3H9zM6 10.5h12M6 15.5h12"/>',
  c_susp: '<path d="M9 2.5h6M12 2.5v3M8 6.5l8 2.2M8 10.5l8 2.2M8 14.5l8 2.2M12 18.5v3M9 21.5h6"/>',
  c_eletr: '<rect x="3" y="7" width="18" height="12" rx="2"/><path d="M7 7V5h3v2M14 7V5h3v2M6.5 13h3M14.5 13h3M16 11.5v3"/>',
  c_luz: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1.1 1.3 1.1 2.2h5c0-.9.5-1.7 1.1-2.2A6 6 0 0 0 12 3z"/>',
  c_estet: '<path d="M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9z"/><path d="M18.5 14.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
  c_acess: '<path d="M12 2.5l5 7h-3l4 6h-4.5l2.5 4.5H8l2.5-4.5H6l4-6H7z"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  play: '<rect x="4" y="2.5" width="16" height="19" rx="3"/><path d="M10 8.5v7l6-3.5z"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  store: '<path d="M4 9l1.5-5h13L20 9"/><path d="M4 9h16v1.5a3 3 0 0 1-5.3 2 3 3 0 0 1-5.4 0A3 3 0 0 1 4 10.5z"/><path d="M5 13v8h14v-8M10 21v-4h4v4"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 0 5 5L11 20a2.1 2.1 0 0 1-3-3l8.7-8.7a4 4 0 0 0-2-2z"/><path d="M14.7 6.3L17 4"/>',
  car: '<path d="M5 11l1.6-4.2A2 2 0 0 1 8.5 5.5h7a2 2 0 0 1 1.9 1.3L19 11"/><path d="M3 16v-3a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3h-2"/><path d="M5 16H3"/><circle cx="7.5" cy="16.5" r="1.8"/><circle cx="16.5" cy="16.5" r="1.8"/><path d="M9.3 16.5h5.4"/>',
  van: '<path d="M2 16V7a1 1 0 0 1 1-1h12.5l5.5 5.5V16h-2"/><path d="M15 6v5.5h6M2 11.5h13"/><circle cx="6.5" cy="16.5" r="1.8"/><circle cx="16.5" cy="16.5" r="1.8"/><path d="M8.3 16.5h6.4M2 16h2.7"/>',
  truck: '<path d="M2 15.5V6h11v9.5M13 9h4.5l3.5 3.5v3h-1.5"/><circle cx="6" cy="16.5" r="1.8"/><circle cx="17" cy="16.5" r="1.8"/><path d="M7.8 16.5h7.4M2 15.5h2.2"/>',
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
/* Logo Partz (gerado por partz/brand/make_brand.py) */
const LOGO = '<svg class="logo" viewBox="-22 0 420 100" aria-hidden="true" focusable="false"><g transform="skewX(-12)"><g fill="none" stroke="#FFFFFF" stroke-width="22" stroke-linejoin="miter"><path d="M11 100V11H55V52H11"/><path d="M93 100V11H137V100M93 60H137"/><path d="M175 100V11H219V52H175"/><path d="M245 11H315M280 11V100"/></g><polygon fill="#FFFFFF" points="196,63 220,63 232,100 208,100"/><polygon fill="#FFC20E" transform="translate(328 0)" points="0,0 70,0 70,22 40,50 66,50 36,78 70,78 70,100 0,100 0,78 30,50 4,50 34,22 0,22"/></g></svg>';
const LOGO_LIGHT = '<svg class="logo" viewBox="0 0 556 120" aria-hidden="true" focusable="false"><polygon fill="#FFC20E" stroke="#FFC20E" stroke-width="7.96" stroke-linejoin="round" points="56.00,5.98 102.78,32.99 102.78,87.01 56.00,114.02 9.22,87.01 9.22,32.99"/><g transform="translate(56.00 60.00) skewX(-12) scale(0.6710) translate(-35 -50)"><polygon fill="#12141A" points="0,0 70,0 70,22 40,50 66,50 36,78 70,78 70,100 0,100 0,78 30,50 4,50 34,22 0,22"/></g><g transform="translate(158 10)"><g transform="skewX(-12)"><g fill="none" stroke="#12141A" stroke-width="22" stroke-linejoin="miter"><path d="M11 100V11H55V52H11"/><path d="M93 100V11H137V100M93 60H137"/><path d="M175 100V11H219V52H175"/><path d="M245 11H315M280 11V100"/></g><polygon fill="#12141A" points="196,63 220,63 232,100 208,100"/><polygon fill="#12141A" transform="translate(328 0)" points="0,0 70,0 70,22 40,50 66,50 36,78 70,78 70,100 0,100 0,78 30,50 4,50 34,22 0,22"/></g></g></svg>';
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
    st('s8', 'Moto Peças Bela Vista', '88.999.000/0001-50', 'Rua Santo Antônio, 820 · Bela Vista', '11911110008', -23.5555, -46.6480, 4.7, 164),
    st('s7', 'Turbo Peças Liberdade', '77.888.999/0001-54', 'Rua Galvão Bueno, 300 · Liberdade', '11911110007', -23.5580, -46.6350, 0, 0, { approved: false, createdAt: t - 2 * 3600000 })
  ];
  const C = (brand, model, from, to, type = 'Carro') => ({ type, brand, model, from, to });
  const M = (brand, model, from, to) => C(brand, model, from, to, 'Moto'), V = (brand, model, from, to) => C(brand, model, from, to, 'Van'), K = (brand, model, from, to) => C(brand, model, from, to, 'Caminhão');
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
    pr('p9', 's6', 'Bateria Moura 60Ah', 'Elétrica', '🔋', 130, 'U', 450, 589, 'turbo', { forTypes: ['Carro', 'Van'] }),
    pr('p10', 's6', 'Lâmpada LED H4 6000K (par)', 'Iluminação', '💡', 50, 'U', 89, 139, 'turbo', { forTypes: ['Carro', 'Moto', 'Van'] }),
    pr('p11', 's5', 'Cera de carnaúba 300 g', 'Estética', '✨', 35, 'U', 38, 59, 'rapido'),
    pr('p12', 's5', 'Aromatizante Carro Novo', 'Acessórios', '🌲', 110, 'U', 9, 19, 'turbo', { forTypes: ['Carro', 'Van', 'Caminhão'] }),
    pr('p13', 's5', 'Kit limpeza de banco (espuma + escova)', 'Estética', '🧽', 280, 'U', 45, 79, 'rapido', { forTypes: ['Carro', 'Van', 'Caminhão'] }),
    pr('p14', 's3', 'Velas de ignição NGK (jogo com 4)', 'Motor', '⚡', 20, [C('Chevrolet', 'Onix', 2013, 2025), C('Hyundai', 'HB20', 2013, 2025), C('Fiat', 'Argo', 2017, 2025)], 76, 112, 'turbo'),
    pr('p15', 's1', 'Óleo 5W30 sintético 1 L', 'Motor', '🛢️', 45, 'U', 32, 46, 'turbo', { forTypes: ['Carro', 'Van'] }),
    pr('p16', 's4', 'Correia dentada Gates', 'Motor', '➰', 300, [C('Fiat', 'Strada', 2017, 2025), C('Fiat', 'Argo', 2017, 2025)], 85, 129, 'normal', { inStock: false }),
    pr('p17', 's2', 'Pastilha de freio dianteira Cobreq', 'Freios', '🛞', 15, [C('Toyota', 'Corolla', 2015, 2025)], 130, 179, 'rapido'),
    pr('p18', 's3', 'Filtro de ar do motor Tecfil', 'Filtros', '🌀', 170, [C('Toyota', 'Corolla', 2015, 2025), C('Fiat', 'Strada', 2020, 2025)], 45, 69, 'turbo'),
    pr('p19', 's1', 'Pastilha de freio dianteira Cobreq', 'Freios', '🛞', 8, [C('Fiat', 'Strada', 2020, 2025), C('Fiat', 'Argo', 2017, 2025)], 92, 132, 'turbo'),
    pr('p20', 's6', 'Palheta limpador Bosch Aerofit (par)', 'Acessórios', '🌧️', 210, 'U', 42, 69, 'turbo', { forTypes: ['Carro', 'Van', 'Caminhão'] }),
    pr('p21', 's3', 'Pastilha de freio dianteira Cobreq', 'Freios', '🛞', 8, [C('Chevrolet', 'Onix', 2013, 2025)], 101, 134, 'rapido'),
    pr('p23', 's8', 'Kit relação DID (coroa, pinhão e corrente)', 'Motor', '⛓️', 25, [M('Honda', 'CG 160', 2016, 2025), M('Honda', 'NXR 160 Bros', 2016, 2025)], 145, 199, 'turbo', { sponsored: true }),
    pr('p24', 's8', 'Pastilha de freio dianteira moto Cobreq', 'Freios', '🛞', 350, [M('Honda', 'CG 160', 2016, 2025), M('Yamaha', 'Fazer 250', 2018, 2025), M('Yamaha', 'Factor 150', 2016, 2025)], 28, 45, 'turbo'),
    pr('p25', 's8', 'Óleo 4T 10W30 semissintético 1 L', 'Motor', '🛢️', 40, [M('Honda', 'CG 160', 2010, 2025), M('Honda', 'Biz 125', 2010, 2025), M('Honda', 'Pop 110i', 2015, 2025), M('Yamaha', 'Factor 150', 2010, 2025), M('Yamaha', 'Fazer 250', 2010, 2025)], 24, 36, 'turbo'),
    pr('p26', 's1', 'Vela de ignição NGK moto', 'Motor', '⚡', 20, [M('Honda', 'CG 160', 2016, 2025), M('Honda', 'Biz 125', 2010, 2025), M('Yamaha', 'Factor 150', 2016, 2025)], 18, 29, 'rapido'),
    pr('p27', 's6', 'Bateria Moura 5Ah moto', 'Elétrica', '🔋', 140, [M('Honda', 'CG 160', 2016, 2025), M('Honda', 'Biz 125', 2010, 2025), M('Yamaha', 'Fazer 250', 2010, 2025)], 160, 229, 'turbo'),
    pr('p28', 's2', 'Pastilha de freio dianteira Sprinter', 'Freios', '🛞', 12, [V('Mercedes-Benz', 'Sprinter', 2012, 2025)], 210, 289, 'rapido'),
    pr('p29', 's3', 'Filtro de óleo Tecfil (Ducato, Boxer, Jumper)', 'Filtros', '🛢️', 45, [V('Fiat', 'Ducato', 2010, 2025), V('Peugeot', 'Boxer', 2010, 2025), V('Citroën', 'Jumper', 2010, 2025)], 32, 49, 'turbo'),
    pr('p30', 's1', 'Amortecedor traseiro Fiorino', 'Suspensão', '🔩', 260, [V('Fiat', 'Fiorino', 2014, 2025)], 190, 259, 'rapido'),
    pr('p31', 's4', 'Amortecedor dianteiro VW Delivery', 'Suspensão', '🔩', 230, [K('Volkswagen', 'Delivery', 2012, 2025)], 390, 520, 'normal'),
    pr('p22', 's2', 'Filtro de óleo Tecfil PSL55', 'Filtros', '🛢️', 40, [C('Chevrolet', 'Onix', 2013, 2025), C('Chevrolet', 'Prisma', 2013, 2020)], 17, 27, 'rapido')
  ];
  const users = [
    { id: 'u_admin', role: 'admin', name: 'Dono do Partz', whatsapp: '(21) 95924-0452', approved: true, createdAt: t - 90 * DAY },
    { id: 'u_cli', role: 'cliente', name: 'Ana Souza', cpf: '529.982.247-25', whatsapp: '(11) 98888-1001', approved: true, createdAt: t - 30 * DAY, cars: [{ type: 'Carro', brand: 'Chevrolet', model: 'Onix', year: 2019 }, { type: 'Moto', brand: 'Honda', model: 'CG 160', year: 2021 }] },
    { id: 'u_mec', role: 'mecanico', name: 'Carlos Mendes', doc: '11.444.777/0001-61', workshop: 'Oficina do Carlão', address: 'Rua Frei Caneca, 900 · Consolação', lat: -23.5570, lng: -46.6520, whatsapp: '(11) 97777-2002', approved: true, createdAt: t - 40 * DAY },
    { id: 'u_mec2', role: 'mecanico', name: 'Juliano Freitas', doc: '390.533.447-05', workshop: 'JF Motors', address: 'Rua Vergueiro, 1500', whatsapp: '(11) 97777-3003', facade: '', approved: false, createdAt: t - 5 * 3600000 },
    { id: 'u_loj1', role: 'lojista', name: 'Marcos (Auto Peças Paulista)', storeId: 's1', approved: true, createdAt: t - 60 * DAY },
    { id: 'u_loj3', role: 'lojista', name: 'Paula (Mega Parts)', storeId: 's3', approved: true, createdAt: t - 60 * DAY },
    { id: 'u_loj8', role: 'lojista', name: 'Beto (Moto Peças)', storeId: 's8', approved: true, createdAt: t - 50 * DAY },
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
      buyerPhone: buyer.whatsapp, storeId, items, subtotal, deliveryMode: mode, deliveryFee: RULES.deliveryFeeFor(s, mode, dist, subtotal), dist,
      fee: RULES.platformFee(subtotal, mode), pay: 'pix', status, createdAt: created, promisedMin: TIERS[tier].min, tier, address,
      courierId: null, history: [{ s: 'novo', t: created }], late: false, rated: 0, deliveryCode: newCode(), ...extra,
      total: round2(subtotal + RULES.deliveryFeeFor(s, mode, dist, subtotal))
    };
  };
  const [cli, mec, moto] = ['u_cli', 'u_mec', 'u_moto'].map(id => users.find(u => u.id === id));
  const it = (pid, qty, mecPrice) => { const p = products.find(x => x.id === pid); return { pid, name: p.name, qty, unit: mecPrice ? p.priceMec : p.priceCli, icon: p.icon, hue: p.hue }; };
  const orders = [
    mk(1036, cli, 's1', [it('p7', 1)], 'propria', 'entregue', 60 * 24 * 3, { deliveredAt: t - 3 * DAY + 40 * 60000, pay: 'cartao' }),
    mk(1037, mec, 's1', [it('p4', 2, true)], 'partz', 'entregue', 60 * 6, { address: { label: mec.address, lat: mec.lat, lng: mec.lng }, deliveredAt: t - 6 * 3600000 + 25 * 60000, courierId: 'u_moto' }),
    mk(1038, cli, 's1', [it('p4', 1), it('p15', 4)], 'partz', 'entregue', 60 * 26, { deliveredAt: t - 60 * 26 * 60000 + 24 * 60000, courierId: 'u_moto', rated: 5 }),
    mk(1039, mec, 's3', [it('p14', 1, true)], 'partz', 'entregue', 60 * 5, { address: { label: mec.address, lat: mec.lat, lng: mec.lng }, deliveredAt: t - 60 * 5 * 60000 + 27 * 60000, courierId: 'u_moto' }),
    mk(1040, cli, 's6', [it('p10', 1)], 'propria', 'entregue', 60 * 3, { deliveredAt: t - 60 * 3 * 60000 + 22 * 60000 }),
    mk(1041, mec, 's3', [it('p3', 1, true)], 'partz', 'aguardando_motoboy', 9, { address: { label: mec.address, lat: mec.lat, lng: mec.lng } }),
    mk(1042, cli, 's1', [it('p1', 1)], 'partz', 'novo', 0.2)
  ];
  orders[3].history.push({ s: 'preparando', t: t - 7 * 60000 }, { s: 'aguardando_motoboy', t: t - 2 * 60000 });
  const videos = [
    { id: 'v1', authorId: 'u_loj_s5', storeId: 's5', authorName: 'Brilho Auto Estética', productId: 'p13', hook: 'Banco <em>encardido</em>? 60 segundos.', caption: 'Espuma ativa + escova macia. Sem molhar a espuma do banco. Funciona em tecido e couro.', likes: 1840, hue: 280, icon: '🧽', createdAt: t - 2 * DAY },
    { id: 'v6', authorId: 'u_loj8', storeId: 's8', authorName: 'Moto Peças Bela Vista', productId: 'p23', hook: 'Corrente <em>batendo</em>? Troca o kit.', caption: 'Kit relação completo para CG 160 e Bros. Coroa, pinhão e corrente juntos duram mais.', likes: 1290, hue: 15, icon: '🏍️', createdAt: t - 0.5 * DAY },
    { id: 'v2', authorId: 'u_loj_s6', storeId: 's6', authorName: 'Auto Elétrica Consolação', productId: 'p10', hook: 'Farol <em>amarelado</em> nunca mais', caption: 'LED H4 6000K, encaixe direto, sem mexer na fiação. Antes e depois na rua escura.', likes: 3210, hue: 210, icon: '💡', createdAt: t - DAY },
    { id: 'v3', authorId: 'u_mec', mechanicId: 'u_mec', authorName: 'Oficina do Carlão', productId: 'p11', hook: 'Brilho de <em>espelho</em> com cera', caption: 'Dica do Carlão: aplica na sombra, círculos pequenos, tira com microfibra seca.', likes: 920, hue: 30, icon: '✨', createdAt: t - 3 * DAY },
    { id: 'v4', authorId: 'u_loj_s5', storeId: 's5', authorName: 'Brilho Auto Estética', productId: 'p12', hook: 'Cheirinho de <em>carro novo</em>', caption: 'O mais pedido da loja. Dura 45 dias. Chega em 30 minutos.', likes: 4475, hue: 120, icon: '🌲', createdAt: t - 4 * DAY },
    { id: 'v5', authorId: 'u_loj_s6', storeId: 's6', authorName: 'Auto Elétrica Consolação', productId: 'p9', hook: 'Carro <em>não pega</em>? A gente leva.', caption: 'Bateria Moura 60Ah com troca na hora. Leva a velha pra descarte correto.', likes: 610, hue: 0, icon: '🔋', createdAt: t - 5 * DAY }
  ];
  const quotes = [
    { id: 'q1', mechanicId: 'u_mec', clientName: 'Roberto Lima', clientPhone: '(11) 95555-6006', car: { type: 'Carro', brand: 'Hyundai', model: 'HB20', year: 2021 }, service: 'Troca dos amortecedores dianteiros e alinhamento',
      items: [{ pid: 'p7', qty: 1 }], labor: 220, delivery: [{ storeId: 's1', fee: RULES.deliveryFee('partz', km(stores[0], users[2])) }], status: 'pago', createdAt: t - 2 * DAY, paidAt: t - 2 * DAY + 3600000 }
  ];
  quotes[0].partsCost = 380; quotes[0].total = round2(380 + 220 + quotes[0].delivery[0].fee);
  const requests = [{ id: 'r1', buyerId: 'u_cli', buyerName: 'Ana Souza', car: { type: 'Carro', brand: 'Chevrolet', model: 'Onix', year: 2019 }, text: 'Quebrou a capa do retrovisor do lado do motorista. Qual é a peça certa?', photo: '', address: addrCli, replies: [], status: 'aberta', createdAt: t - 6 * 60000 }];
  const reviews = [
    { storeId: 's1', orderId: 'o1038', n: 5, text: 'Peça certa e chegou em 20 minutos.', name: 'Ana', t: t - 25 * 3600000 },
    { storeId: 's1', n: 4, text: 'Tudo certo, só a embalagem veio amassada.', name: 'Rodrigo', t: t - 3 * DAY },
    { storeId: 's3', n: 5, text: 'Atendimento top e o motoboy foi super educado.', name: 'Carlos', t: t - 2 * DAY }];
  const templates = [{ id: 't1', mechanicId: 'u_mec', name: 'Troca de óleo completa', service: 'Troca de óleo e filtro', labor: 60, items: [{ pid: 'p4', qty: 1 }, { pid: 'p15', qty: 4 }], own: [] }];
  const withdrawals = [{ id: 'w1', userId: 'u_moto', amount: 10, pix: 'rafa.lima@email.com', t: t - 20 * 3600000 }];
  return { v: 2, seq: 1043, withdrawals, requests, reviews, templates, stores, products, users, orders, videos, quotes, sponsorBuys: [{ storeId: 's1', days: 15, value: 75, t: t - 3 * DAY }, { storeId: 's4', days: 7, value: 35, t: t - 2 * DAY }], likes: {}, created: t };
}

/* ============================ CATÁLOGO (fixo + adicionado pelos usuários) ============================ */
const normTxt = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const sortPt = a => a.slice().sort((x, y) => x.localeCompare(y, 'pt-BR'));
const cleanName = s => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s === s.toLowerCase() ? s.replace(/(^|[\s-])\S/g, m => m.toUpperCase()) : s; };
const vBrands = (t = 'Carro') => sortPt([...new Set([...Object.keys(VEHICLES[t] || {}), ...(DB.extra.vb[t] || [])])]);
const vModels = (t = 'Carro', b) => b ? sortPt([...new Set([...((VEHICLES[t] || {})[b] || []), ...(DB.extra.vm[t + '|' + b] || [])])]) : [];
const allCats = () => [...CATS, ...DB.extra.cats.filter(c => !CATS.includes(c))];

/* ============================ ESTADO ============================ */
const KEY = 'partz:db:v2';
/* Modo online: firebase-config.js preenchido. Os dados vêm do Firebase e o login tem senha. */
const ONLINE = !!(window.PARTZ_FIREBASE && window.PARTZ_FIREBASE.apiKey);
let cloud = null, cloudReady = !ONLINE, cloudErr = '', authMsg = e => (e && e.message) || 'Não deu certo agora.';
const emptyDB = () => ({ v: 2, seq: 1, stores: [], products: [], users: [], orders: [], videos: [], quotes: [], requests: [], reviews: [], templates: [], withdrawals: [], sponsorBuys: [], ads: [], likes: {}, created: now(), extra: {}, config: {} });
const localLikes = () => { try { return JSON.parse(safe.get('partz:likes') || '{}'); } catch (e) { return {}; } };
let DB = loadDB();
delete DB.config.FEE_RATE;
Object.assign(CONFIG, DB.config);
if (ONLINE) CONFIG.SHOW_DEMO = false;
function loadDB() { if (ONLINE) return migrate({ ...emptyDB(), likes: localLikes() }); let d = null; const raw = safe.get(KEY); if (raw) { try { d = JSON.parse(raw); } catch (e) {} } return migrate(d || seed()); }
function migrate(d) { d.extra = d.extra || {}; d.extra.vb = d.extra.vb || {}; d.extra.vm = d.extra.vm || {};
  if (d.extra.brands) { d.extra.vb.Carro = [...new Set([...(d.extra.vb.Carro || []), ...d.extra.brands])]; Object.entries(d.extra.models || {}).forEach(([b, ms]) => { d.extra.vm['Carro|' + b] = [...new Set([...(d.extra.vm['Carro|' + b] || []), ...ms])]; }); delete d.extra.brands; delete d.extra.models; }
  (d.users || []).forEach(u => { if (u.plate && !u.cars) u.cars = []; delete u.plate; (u.cars || []).forEach(c => { c.type = c.type || 'Carro'; delete c.plate; }); }); d.extra.cats = d.extra.cats || []; delete d.plates; d.requests = d.requests || []; d.ads = d.ads || []; d.reviews = d.reviews || []; d.templates = d.templates || []; d.withdrawals = d.withdrawals || []; d.owner = d.owner || {}; d.config = d.config || {};
  d.orders.forEach(o => { if (!o.deliveryCode) o.deliveryCode = newCode(); }); return d; }
let bc = null; try { bc = new BroadcastChannel('partz'); } catch (e) {}
function save() {
  DB.rev = (DB.rev || 0) + 1;
  if (ONLINE) { safe.set('partz:likes', JSON.stringify(DB.likes || {})); checkAlerts(true); return cloud ? cloud.push(DB) : Promise.resolve({ written: 0, failed: 0 }); }
  safe.set(KEY, JSON.stringify(DB)); try { bc && bc.postMessage({ t: 'db' }); } catch (e) {} checkAlerts(true);
  return Promise.resolve({ written: 0, failed: 0 });
}

let meId = ONLINE ? null : ((SS && safe.get('partz:me', SS)) || safe.get('partz:me'));
function setMe(id) { meId = id; setAs(''); if (ONLINE) return; if (id) { SS && safe.set('partz:me', id, SS); safe.set('partz:me', id); } else { SS && safe.del('partz:me', SS); safe.del('partz:me'); } }
let asId = (SS && safe.get('partz:as', SS)) || '';
function setAs(id) { asId = id || ''; if (SS) { if (asId) safe.set('partz:as', asId, SS); else safe.del('partz:as', SS); } }
const realMe = () => DB.users.find(u => u.id === meId) || null;
/* O dono pode "ver como" qualquer pessoa: o app inteiro passa a se comportar como ela. */
const me = () => { const r = realMe(); if (r && r.role === 'admin' && asId) return asId === 'visitante' ? null : (DB.users.find(u => u.id === asId) || r); return r; };
const storeById = id => DB.stores.find(s => s.id === id);
const productById = id => DB.products.find(p => p.id === id);
const userById = id => DB.users.find(u => u.id === id);
const myStore = () => { const u = me(); return u && u.role === 'lojista' ? storeById(u.storeId) : null; };

const ui = {
  car: null, q: '', cat: '', lojaTab: 'pedidos', adminTab: 'resumo', payMethod: 'pix', cart: loadCart(),
  address: JSON.parse(safe.get('partz:addr') || 'null') || { ...CONFIG.CENTER },
  quote: null, alerted: new Set(), muted: true, installEvt: null, sort: 'perto', symptom: '', fulfil: 'entrega', seen: null, login: null, prefillPhone: '', alarmMuted: false, prodFilter: '', recent: (() => { try { return JSON.parse(safe.get('partz:recent') || '[]'); } catch (e) { return []; } })(), vitAll: false, guest: safe.get('partz:guest') === '1', afterLogin: '', needLogin: false
};
function loadCart() { try { return JSON.parse(safe.get('partz:cart') || '[]'); } catch (e) { return []; } }
function saveCart() { safe.set('partz:cart', JSON.stringify(ui.cart)); }
const firstVehicle = u => { const g = garage(u); return g.length ? { ...g[0] } : null; };
(function initCar() { const u = me(); if (u) ui.car = firstVehicle(u); })();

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
function checkAlerts(local = false) {
  const u = me(); if (!u) return;
  if (u.role === 'lojista') {
    const fresh = DB.orders.filter(o => o.storeId === u.storeId && o.status === 'novo' && !ui.alerted.has(o.id));
    if (fresh.length) {
      fresh.forEach(o => ui.alerted.add(o.id));
      ui.alarmMuted = false;
      ding(true);
      toast(`${ico('bell')} PEDIDO NOVO · ${fresh[0].code} · ${brl(fresh[0].subtotal)}`, 'alert', 6000);
      sysNotify('PEDIDO NOVO no Partz', `${fresh[0].code} · ${fresh[0].items.map(i => i.name).join(', ')}`);
    }
  }
  if (u.role === 'lojista') {
    const paid = DB.orders.filter(o => o.storeId === u.storeId && o.status === 'aguardando_pagamento' && o.buyerSaidPaid && !ui.alerted.has('pay:' + o.id));
    if (paid.length) { paid.forEach(o => ui.alerted.add('pay:' + o.id)); ding(true); toast(`${ico('pix')} ${paid[0].code}: o cliente pagou ${brl(paid[0].total)}. Confira o PIX e confirme.`, 'alert', 7000); sysNotify('Cliente pagou no Partz', `${paid[0].code} · confira o PIX de ${brl(paid[0].total)}`); }
  }
  if (u.role === 'lojista') {
    const s = storeById(u.storeId), fr = s ? openRequestsFor(s).filter(r => !r.replies.some(x => x.storeId === s.id) && !ui.alerted.has(r.id)) : [];
    if (fr.length) { fr.forEach(r => ui.alerted.add(r.id)); if (ui.alerted.size > fr.length) { ding(false); toast(`${ico('camera')} Nova cotação por foto perto da loja`, '', 4000); } }
  }
  if (['cliente', 'mecanico'].includes(u.role)) buyerAlerts(u, local);
  if (u.role === 'motoboy' && u.approved && u.online) {
    const fresh = availableRuns(u).filter(o => !ui.alerted.has(o.id));
    if (fresh.length) { fresh.forEach(o => ui.alerted.add(o.id)); ding(false); toast(`${ico('bike')} Entrega disponível: ${brl(fresh[0].deliveryFee)}`, '', 4000); }
  }
}

/* ============================ UI BÁSICA ============================ */
function toast(html, kind = '', ms = 2800) {
  const el = document.createElement('div'); el.className = 'toast ' + kind; el.innerHTML = html;
  const box = $('#toasts'); box.appendChild(el); while (box.children.length > 2) box.firstElementChild.remove(); setTimeout(() => el.remove(), ms);
}
function modal2(html) {
  let box = document.getElementById('modal2'); if (!box) { box = document.createElement('div'); box.id = 'modal2'; document.body.appendChild(box); }
  box.innerHTML = html ? `<div class="modal-bg top" data-act="modal-close"><div class="modal" role="dialog" aria-modal="true" data-stop>${html}</div></div>` : '';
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
const photo = (p, cls = '') => p.photo ? `<img class="ph ${cls}" src="${esc(p.photo)}" alt="">` : `<div class="ph ill ${cls}">${illSVG(illKey(p))}</div>`;
const plateTag = (p, sm = true) => p ? `<span class="plate ${sm ? 'sm' : ''}"><b>${esc(fmtPlate(p))}</b></span>` : '';
const VALL = { Carro: 'Todos os carros', Moto: 'Todas as motos', Van: 'Todas as vans', 'Caminhão': 'Todos os caminhões' };
const VPL = { Carro: 'carro', Moto: 'moto', Van: 'van', 'Caminhão': 'caminhão' };
const carName = c => !c ? '' : !c.brand ? VALL[c.type || 'Carro'] : `${c.brand} ${c.model}${c.year ? ' ' + c.year : ''}`;
const vehIcon = c => ico(VICON[(c && c.type) || 'Carro'] || 'car');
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
  brand:   { title: 'Marca', add: 'nova marca', opts: (p, t) => vBrands(t).map(v => ({ v, l: v })) },
  model:   { title: 'Modelo', add: 'novo modelo', needsParent: 'Escolha a marca primeiro.', opts: (p, t) => vModels(t, p).map(v => ({ v, l: v })) },
  cat:     { title: 'Categoria', add: 'nova categoria', opts: () => allCats().map(v => ({ v, l: v })) },
  product: { title: 'Produto', opts: productOptions, link: () => (me() || {}).role === 'lojista' ? ['loja-produto-novo', 'Cadastrar nova peça'] : null }
};
function combo({ id, name = '', value = '', label = '', kind, parent = '', vtype = '', placeholder = 'Escolher', bind = '' }) {
  return `<span class="combo"><input type="hidden" id="${id}" ${name ? `name="${name}"` : ''} value="${esc(value)}" ${bind ? `data-bind="${bind}" data-rerender` : ''}>` +
    `<button type="button" class="input combo-btn" data-act="combo-open" data-for="${id}" data-kind="${kind}" ${parent ? `data-parent="${parent}"` : ''} ${vtype ? `data-vtype="${vtype}"` : ''} data-ph="${esc(placeholder)}" aria-haspopup="dialog">` +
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
  const opts = k.opts(c.parent, c.vtype), cur = (document.getElementById(c.forId) || {}).value;
  const shown = nq ? opts.filter(o => normTxt(o.l + ' ' + (o.sub || '')).includes(nq)) : opts;
  const exact = opts.some(o => normTxt(o.l) === nq);
  let h = shown.map(o => `<button type="button" class="opt ${o.v === cur ? 'on' : ''}" role="option" aria-selected="${o.v === cur}" data-act="combo-pick" data-v="${esc(o.v)}" data-l="${esc(o.l)}"><span class="grow">${esc(o.l)}${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</span>${o.v === cur ? ico('check') : ''}</button>`).join('');
  if (!shown.length) h += `<p class="small muted" style="padding:10px 4px">Nada encontrado${q.trim() ? ` para “${esc(q.trim())}”` : ''}.</p>`;
  if (k.add) {
    if (nq && !exact) h += `<button type="button" class="opt add" data-act="combo-add" data-v="${esc(cleanName(q))}">${ico('plus')}<span class="grow">Adicionar “${esc(cleanName(q))}” como ${k.add}${c.parent ? ` da ${esc(c.parent)}` : c.vtype && c.kind === 'brand' ? ` de ${esc(c.vtype.toLowerCase())}` : ''}</span></button>`;
    else if (!nq) h += `<p class="small muted" style="padding:10px 4px">Não achou? Digite o nome na busca para adicionar.</p>`;
  }
  const link = k.link && k.link(); if (link) h += `<a class="opt add" href="#${link[0]}">${ico('plus')}<span class="grow">${link[1]}</span></a>`;
  list.innerHTML = h;
}
function comboAdd(name) {
  const c = ui.combo; name = cleanName(name); if (!name) return;
  if (c.kind === 'brand' && /^[a-z]{2,3}$/i.test(name)) name = name.toUpperCase();
  const exists = arr => arr.find(x => normTxt(x) === normTxt(name));
  const t = c.vtype || 'Carro';
  if (c.kind === 'brand') { const e = exists(vBrands(t)); if (e) name = e; else (DB.extra.vb[t] = DB.extra.vb[t] || []).push(name); }
  if (c.kind === 'model') { const e = exists(vModels(t, c.parent)); if (e) name = e; else (DB.extra.vm[t + '|' + c.parent] = DB.extra.vm[t + '|' + c.parent] || []).push(name); }
  if (c.kind === 'cat') { const e = exists(allCats()); if (e) name = e; else DB.extra.cats.push(name); }
  save(); modal2(''); setComboValue(c.forId, name, name); toast(`${ico('check')} “${esc(name)}” adicionado`);
}

/* Tipo de veículo (carro, moto, van, caminhão) + marca + modelo + ano. */
function vehiclePicker(pfx, v = {}, bind = false) {
  const t = v.type || 'Carro', b = k => bind ? k : '';
  return `<div class="stack" style="gap:8px"><input type="hidden" id="${pfx}-type" name="vtype" value="${t}" ${bind ? 'data-bind="vtype" data-rerender' : ''}>
    <div class="vtypes" role="radiogroup" aria-label="Tipo de veículo">${VTYPES.map(x => `<button type="button" class="vt ${x === t ? 'on' : ''}" role="radio" aria-checked="${x === t}" data-act="vtype" data-pfx="${pfx}" data-v="${x}">${ico(VICON[x])}<span>${x}</span></button>`).join('')}</div>
    <div class="grid-car">${combo({ id: pfx + '-brand', name: 'brand', kind: 'brand', vtype: pfx + '-type', value: v.brand || '', placeholder: 'Marca', bind: b('brand') })}${combo({ id: pfx + '-model', name: 'model', kind: 'model', parent: pfx + '-brand', vtype: pfx + '-type', value: v.model || '', placeholder: 'Modelo', bind: b('model') })}<input class="input" id="${pfx}-year" name="year" inputmode="numeric" maxlength="4" placeholder="Ano" aria-label="Ano" value="${v.year || ''}"></div></div>`;
}
function readVehicle(pfx) {
  const g = id => (document.getElementById(pfx + '-' + id) || {}).value || '', y = +g('year');
  const v = { type: g('type') || 'Carro', brand: g('brand'), model: g('model'), year: y >= 1950 && y <= 2030 ? y : null };
  return v.brand && v.model ? v : null;
}
function resetVehicle(pfx) { setComboValue(pfx + '-brand', '', ''); const y = document.getElementById(pfx + '-year'); if (y) y.value = ''; }
const vehChip = (c, i, act) => `<span class="vchip">${vehIcon(c)}<span>${esc(carName(c))}</span>${act ? `<button type="button" data-act="${act}" data-i="${i}" aria-label="Tirar ${esc(carName(c))}">×</button>` : ''}</span>`;

/* ============================ BUSCA ============================ */
/* Para quem não sabe o nome da peça: sintoma → peças que costumam resolver. */
const SYMPTOMS = [
  { id: 'freio', t: 'Barulho ao frear', hint: 'Quase sempre é pastilha gasta. Se o volante trepida ao frear, pode ser o disco.', words: ['pastilha', 'disco de freio'] },
  { id: 'naopega', t: 'Carro não pega', hint: 'O mais comum é bateria fraca. Se a bateria é nova, pode ser vela de ignição.', words: ['bateria', 'vela'] },
  { id: 'oleo', t: 'Hora de trocar o óleo', hint: 'A troca leva óleo e filtro de óleo. Confira no manual quantos litros o motor usa.', words: ['óleo', 'filtro de óleo'] },
  { id: 'farol', t: 'Farol fraco ou queimado', hint: 'Troque as duas lâmpadas juntas para a luz ficar igual dos dois lados.', words: ['lâmpada', 'led'] },
  { id: 'buraco', t: 'Barulho em buraco', hint: 'Batida seca em buraco costuma ser amortecedor.', words: ['amortecedor'] },
  { id: 'falha', t: 'Motor falhando', hint: 'Falha e consumo alto podem ser velas ou filtro de ar sujo.', words: ['vela', 'filtro de ar'] },
  { id: 'embreagem', t: 'Embreagem patinando', hint: 'Pedal alto ou carro sem força na subida: normalmente é o kit de embreagem.', words: ['embreagem'] },
  { id: 'chuva', t: 'Limpador riscando', hint: 'Palheta ressecada. Troque o par.', words: ['palheta'] },
  { id: 'corrente', t: 'Corrente da moto batendo', hint: 'Corrente frouxa ou gasta. Troque o kit relação completo: coroa, pinhão e corrente.', words: ['kit relação', 'relação'] },
  { id: 'cheiro', t: 'Carro com cheiro ruim', hint: 'Limpeza dos bancos e um aromatizante resolvem.', words: ['aromatizante', 'limpeza'] }
];
const SORTS = { perto: 'Mais perto', barato: 'Mais barato', rapido: 'Chega antes' };

function offersFor({ car, q, cat, onlyStore, words } = {}) {
  const u = me(), qn = normTxt(q), wn = (words || []).map(normTxt);
  const out = [];
  for (const p of DB.products) {
    const s = storeById(p.storeId);
    if (!s || !s.approved || s.blocked || p.hidden || (onlyStore && s.id !== onlyStore)) continue;
    if (cat && p.cat !== cat) continue;
    const hay = normTxt(p.name + ' ' + p.cat + ' ' + s.name);
    if (qn && !hay.includes(qn)) continue;
    if (wn.length && !wn.some(w => hay.includes(w))) continue;
    if (!RULES.compatible(p, car)) continue;
    const sp = RULES.sponsorStatus(s), open = storeIsOpen(s);
    out.push({ p, s, dist: km(ui.address, s), rating: RULES.rating(s), open, inStock: p.inStock && open ? 1 : 0, sponsored: ((p.sponsored && sp.eligible) || (sp.ok && adFor(p, s))) ? 1 : 0, tier: RULES.effectiveTier(p, s), price: RULES.priceFor(p, u) });
  }
  return RULES.sortOffers(out);
}
function sortOffers(list, sort) {
  const key = { perto: o => o.dist, barato: o => o.price, rapido: o => TIER_ORDER.indexOf(o.tier) * 100 + o.dist }[sort] || (o => o.dist);
  return list.slice().sort((a, b) => (b.inStock - a.inStock) || (key(a) - key(b)) || (b.rating - a.rating));
}
/* A mesma peça (mesmo nome) vendida por várias lojas vira um cartão só. */
function groupOffers(offers, sort = ui.sort) {
  const map = new Map();
  offers.forEach(o => { const k = normTxt(o.p.name); if (!map.has(k)) map.set(k, []); map.get(k).push(o); });
  const groups = [...map.values()].map(list => {
    const sorted = sortOffers(list, sort), avail = sorted.filter(o => o.inStock);
    const sp = avail.find(o => o.sponsored);
    const lead = sp || avail[0] || sorted[0];
    const pool = avail.length ? avail : sorted;
    return { lead, list: sorted, n: new Set(list.map(o => o.s.id)).size, sponsored: !!sp, inStock: avail.length > 0,
      min: pool.reduce((m, o) => o.price < m.price ? o : m, pool[0]),
      fastest: pool.reduce((m, o) => TIER_ORDER.indexOf(o.tier) < TIER_ORDER.indexOf(m) ? o.tier : m, 'normal'),
      near: Math.min(...pool.map(o => o.dist)) };
  });
  const key = { perto: g => g.near, barato: g => g.min.price, rapido: g => TIER_ORDER.indexOf(g.fastest) * 100 + g.near }[sort] || (g => g.near);
  return groups.sort((a, b) => (b.sponsored - a.sponsored) || (b.inStock - a.inStock) || (key(a) - key(b)));
}
function groupCard(g) {
  const o = g.lead, u = me(), car = ui.car;
  const fits = car && !o.p.universal;
  const many = g.n > 1;
  return `<a class="offer ${g.sponsored ? 'sponsored' : ''} ${g.inStock ? '' : 'out'}" href="#produto-${o.p.id}">
    ${photo(o.p)}
    <div class="stack" style="gap:6px;min-width:0">
      <div class="row wrap" style="gap:6px">${tierBadge(g.inStock ? g.fastest : o.tier)}${g.sponsored ? '<span class="tag">Patrocinado</span>' : ''}${g.inStock ? '' : `<span class="pill bad">${o.open ? 'Sem estoque' : 'Loja fechada'}</span>`}</div>
      <div class="name">${esc(o.p.name)}</div>
      ${fits ? `<span class="fits">${ico('check')} Serve no seu ${esc(car.model)}</span>` : ''}
      <div class="store-line">${many ? `<b>${g.n} lojas</b><span>· a mais perto a ${fmtKm(g.near)}</span>` : `<b class="ellipsis">${esc(o.s.name)}</b> ${stars(o.s)} <span>· ${fmtKm(o.dist)}</span>`}</div>
      ${many ? `<div class="row" style="gap:6px;align-items:baseline"><span class="small muted">a partir de</span>${priceBlock(g.min.p, u)}</div>` : priceBlock(o.p, u)}
    </div></a>`;
}
function offerCard(o) { return groupCard({ lead: o, list: [o], n: 1, sponsored: !!o.sponsored, inStock: !!o.inStock, min: o, fastest: o.tier, near: o.dist }); }

/* ============================ VITRINE (padrões que vendem) ============================ */
const CAT_ICON = { Freios: '🛞', Motor: '⚙️', Filtros: '🛢️', Suspensão: '🔩', Elétrica: '🔋', Iluminação: '💡', Lataria: '🚘', Estética: '✨', Limpeza: '🧴', Acessórios: '🧩' };
const canBuyRole = u => !u || ['cliente', 'mecanico', 'admin'].includes(u.role);
const soldOf = pid => DB.orders.filter(o => o.status !== 'recusado').reduce((a, o) => a + o.items.filter(i => i.pid === pid).reduce((x, i) => x + i.qty, 0), 0);
const arrivalText = (tier, s) => storeIsOpen(s) ? `Chega hoje até ${time(now() + TIERS[tier].min * 60000)}` : `Loja fechada · ${nextOpenText(s)}`;
const installments = v => Math.max(1, Math.min(CONFIG.MAX_INSTALLMENTS || 1, Math.floor(v / (CONFIG.MIN_INSTALLMENT || 20))));
const instText = v => { const n = installments(v); return n > 1 ? `ou ${n}x de ${brl(v / n)} sem juros` : ''; };
const instShort = v => { const n = installments(v); return n > 1 ? `ou ${n}x de ${brl(v / n)}` : ''; };
function pushRecent(pid) { ui.recent = [pid, ...(ui.recent || []).filter(x => x !== pid)].slice(0, 12); safe.set('partz:recent', JSON.stringify(ui.recent)); }

const shipLine = t => `<span class="pship ${t}">${t === 'turbo' ? ico('zap', 'fill') : ''}Chega em ${TIERS[t].eta}</span>`;
/* Card de produto em grade (2 colunas) com botão "+" para adicionar sem sair da tela. */
function pcard(g) {
  const u = me(), many = g.n > 1, t = g.sponsored ? g.lead : (g.inStock ? g.min : g.lead), p = t.p;
  const sold = g.list.reduce((a, x) => a + soldOf(x.p.id), 0);
  const fits = ui.car && ui.car.model && !p.universal;
  const partner = RULES.canSeePartnerPrice(u);
  return `<div class="pcard ${g.inStock ? '' : 'out'}">
    <a class="pcard-link" href="#produto-${p.id}">
      <div class="pimg">${photo(p)}${g.inStock ? '' : `<span class="pout">${t.open ? 'Sem estoque' : 'Fechada'}</span>`}</div>
      <div class="pbody">
        ${g.sponsored ? '<span class="psp">Patrocinado</span>' : ''}
        <span class="pname">${esc(p.name)}</span>
        ${fits ? `<span class="fits">${ico('check')} Serve no seu ${esc(ui.car.model)}</span>` : ''}
        <span class="pprice">${many && t === g.min ? '<span class="tiny muted">a partir de</span>' : ''}<b class="num">${brl(t.price)}</b></span>
        ${partner ? '<span class="tiny" style="color:var(--good);font-weight:700">Preço parceiro</span>' : instShort(t.price) ? `<span class="tiny muted">${instShort(t.price)}</span>` : ''}
        ${g.inStock ? shipLine(g.fastest) : ''}
        <span class="pmeta">${many ? `${g.n} lojas · a ${fmtKm(g.near)}` : `${esc(t.s.name)} · ${fmtKm(t.dist)}`}${sold ? ` · ${sold} vendido${sold > 1 ? 's' : ''}` : ''}</span>
      </div></a>
    ${g.inStock && canBuyRole(u) ? `<button class="qadd" data-act="quick-add" data-id="${p.id}" aria-label="Adicionar ${esc(p.name)} ao carrinho">${ico('plus')}</button>` : ''}
  </div>`;
}
const single = o => ({ lead: o, list: [o], n: 1, sponsored: !!o.sponsored, inStock: !!o.inStock, min: o, fastest: o.tier, near: o.dist });
const rail = (title, items, more = '') => items.length ? `<section class="stack" style="gap:10px"><div class="secthead"><h2>${title}</h2>${more}</div><div class="rail">${items.join('')}</div></section>` : '';
function storeCard(s) {
  const offers = offersFor({ car: ui.car, onlyStore: s.id }).filter(o => o.inStock);
  const fastest = offers.reduce((m, o) => TIER_ORDER.indexOf(o.tier) < TIER_ORDER.indexOf(m) ? o.tier : m, 'normal');
  const d = km(ui.address, s), fee = RULES.deliveryFeeFor(s, s.deliveryMode, d), open = storeIsOpen(s), reach = RULES.canDeliver(s, d);
  return `<a class="scard ${open ? '' : 'closed'}" href="#vitrine-${s.id}">
    <span class="slogo">${esc(initials(s.name))}</span>
    <b class="ellipsis" style="width:100%">${esc(s.name)}</b>
    <span class="tiny">${stars(s)} · ${fmtKm(d)}</span>
    <span class="tiny muted">${!open ? 'Fechada agora' : !reach ? 'Só retirada na loja' : `${TIERS[fastest].eta} · ${fee ? 'entrega ' + brl(fee) : 'entrega grátis'}`}</span>
    <span class="tiny muted">${offers.length} peça${offers.length === 1 ? '' : 's'} para você</span></a>`;
}
function nearStores() {
  return DB.stores.filter(s => s.approved && !s.blocked && offersFor({ car: ui.car, onlyStore: s.id }).some(o => o.inStock))
    .sort((a, b) => (storeIsOpen(b) - storeIsOpen(a)) || (km(ui.address, a) - km(ui.address, b)));
}
/* "Aproveite e leve": outras peças em estoque da mesma loja que servem no veículo. */
function upsell(storeId, exclude = []) {
  return offersFor({ car: ui.car, onlyStore: storeId }).filter(o => o.inStock && !exclude.includes(o.p.id))
    .sort((a, b) => a.price - b.price).slice(0, 8);
}
function miniCard(o) {
  return `<div class="mcard"><a href="#produto-${o.p.id}" class="mcard-link">${photo(o.p)}<span class="pname small">${esc(o.p.name)}</span><b class="num">${brl(o.price)}</b></a>
    ${canBuyRole(me()) ? `<button class="btn sm" data-act="quick-add" data-id="${o.p.id}">${ico('plus')} Levar</button>` : ''}</div>`;
}
function refreshChrome() {
  const u = me(), h = $('.topbar'); if (h) h.outerHTML = topbar(u);
  const n = $('.bottomnav'); if (n && (u || ui.guest)) n.outerHTML = navFor(u, currentRoute);
}
/* Adiciona ao carrinho (um pedido = uma loja). Devolve true se adicionou. */
function addToCart(pid, qty, after) {
  const p = productById(pid), cur = ui.cart[0] && productById(ui.cart[0].pid);
  const doAdd = () => {
    const line = ui.cart.find(c => c.pid === p.id); if (line) line.qty += qty; else ui.cart.push({ pid: p.id, qty });
    saveCart(); modal(''); refreshChrome();
    if (after) after(); else toast(`${ico('check')} No carrinho · <a href="#carrinho" style="color:var(--accent)">ver carrinho</a>`);
  };
  if (cur && cur.storeId !== p.storeId) {
    ACTIONS._pendingAdd = () => { ui.cart = []; doAdd(); };
    return modal(`<h3>Trocar de loja?</h3><p>Seu carrinho tem peças da <b>${esc(storeById(cur.storeId).name)}</b>. Cada pedido sai de uma loja só, para chegar rápido.</p><div class="grid2"><button class="btn ghost" data-act="modal-close">Manter</button><button class="btn primary" data-act="cart-replace">Trocar e adicionar</button></div>`);
  }
  doAdd();
}


/* ============================ ROTAS ============================ */
const ROUTES = ['boas-vindas', 'entrar', 'cadastro', 'inicio', 'produto', 'carrinho', 'pagamento', 'pedidos', 'pedido', 'descobrir', 'postar-video', 'conta', 'loja-produto', 'loja', 'oficina', 'orcamento-novo', 'orcamento', 'pagar', 'motoboy', 'corrida', 'admin', 'aguardando', 'garagem', 'demo', 'cotacao-nova', 'cotacao', 'vitrine', 'carteira', 'termos'];
const SORTED_ROUTES = ROUTES.slice().sort((a, b) => b.length - a.length);
function parseHash() {
  const h = decodeURIComponent(location.hash.slice(1));
  for (const r of SORTED_ROUTES) { if (h === r) return { r, arg: '' }; if (h.startsWith(r + '-')) return { r, arg: h.slice(r.length + 1) }; }
  return { r: '', arg: '' };
}
function goAfterLogin(u) {
  const to = ui.afterLogin; ui.afterLogin = ''; ui.needLogin = false;
  const ok = to && ['cliente', 'mecanico', 'admin'].includes(u.role) && !(ROLE_ONLY[parseRoute(to)] && !ROLE_ONLY[parseRoute(to)].includes(u.role));
  go(ok ? to : homeFor(u));
}
function parseRoute(h) { for (const r of SORTED_ROUTES) if (h === r || h.startsWith(r + '-')) return r; return ''; }
function homeFor(u) {
  if (!u) return ui.guest ? 'inicio' : 'boas-vindas';
  return { cliente: 'inicio', mecanico: 'inicio', lojista: 'loja', motoboy: 'motoboy', admin: 'admin' }[u.role] || 'inicio';
}
const PUBLIC = new Set(['termos', 'boas-vindas', 'entrar', 'demo', 'vitrine', 'cadastro', 'carrinho', 'pagar', 'descobrir', 'produto', 'inicio']);
const ROLE_ONLY = { loja: ['lojista'], 'loja-produto': ['lojista'], oficina: ['mecanico'], 'orcamento-novo': ['mecanico'], orcamento: ['mecanico'], motoboy: ['motoboy'], corrida: ['motoboy'], admin: ['admin'], 'postar-video': ['lojista', 'mecanico'], garagem: ['cliente', 'mecanico', 'admin'], carteira: ['lojista', 'mecanico', 'motoboy'], 'cotacao-nova': ['cliente', 'mecanico', 'admin'], cotacao: ['cliente', 'mecanico', 'admin'] };

function navFor(u, r) {
  if (!u) {
    const n = ui.cart.reduce((a, i) => a + i.qty, 0), act = { produto: 'inicio', vitrine: 'inicio', pagamento: 'carrinho' }[r] || r;
    return `<nav class="bottomnav" aria-label="Navegação">${[['inicio', 'home', 'Início'], ['descobrir', 'play', 'Descobrir'], ['carrinho', 'cart', n ? `Carrinho (${n})` : 'Carrinho'], ['entrar', 'user', 'Entrar']].map(([h, i, l]) => `<a href="#${h}" class="${act === h ? 'on' : ''}" ${act === h ? 'aria-current="page"' : ''}>${ico(i)}${l}</a>`).join('')}</nav>`;
  }
  const items = {
    cliente: [['inicio', 'home', 'Início'], ['descobrir', 'play', 'Descobrir'], ['pedidos', 'receipt', 'Pedidos'], ['conta', 'user', 'Conta']],
    mecanico: [['inicio', 'home', 'Início'], ['descobrir', 'play', 'Descobrir'], ['oficina', 'wrench', 'Orçamentos'], ['pedidos', 'receipt', 'Pedidos'], ['conta', 'user', 'Conta']],
    lojista: [['loja', 'store', 'Minha loja'], ['descobrir', 'play', 'Descobrir'], ['conta', 'user', 'Conta']],
    motoboy: [['motoboy', 'bike', 'Entregas'], ['conta', 'user', 'Conta']],
    admin: [['admin', 'shield', 'Painel'], ['inicio', 'home', 'Busca'], ['descobrir', 'play', 'Descobrir'], ['conta', 'user', 'Conta']]
  }[u.role];
  const active = { carteira: ({ lojista: 'loja', mecanico: 'oficina', motoboy: 'motoboy' })[u.role], vitrine: 'inicio', produto: 'inicio', carrinho: 'inicio', pagamento: 'inicio', pedido: 'pedidos', 'loja-produto': 'loja', 'orcamento-novo': 'oficina', orcamento: 'oficina', corrida: 'motoboy', 'postar-video': 'descobrir', garagem: 'inicio', 'cotacao-nova': 'inicio', cotacao: 'pedidos' }[r] || r;
  const newOrders = u.role === 'lojista' && (DB.orders.some(o => o.storeId === u.storeId && (o.status === 'novo' || (o.ret && o.ret.status === 'solicitada'))) || openRequestsFor(storeById(u.storeId)).some(r => !r.replies.some(x => x.storeId === u.storeId)));
  return `<nav class="bottomnav" aria-label="Navegação">${items.map(([h, i, l]) => `<a href="#${h}" class="${active === h ? 'on' : ''}" ${active === h ? 'aria-current="page"' : ''}>${ico(i)}${l}${h === 'loja' && newOrders ? '<span class="dot"></span>' : ''}</a>`).join('')}</nav>`;
}
function topbar(u) {
  const cartN = ui.cart.reduce((a, i) => a + i.qty, 0);
  const shop = !u || ['cliente', 'mecanico', 'admin'].includes(u.role);
  return `<header class="topbar">
    <a class="wordmark" href="#${homeFor(u)}" aria-label="Partz, início">${LOGO_LIGHT}</a>
    ${shop ? `<button class="addr" data-act="addr"><span class="label">Entregar em</span><span class="val">${esc(ui.address.label)} ▾</span></button>
    <a class="iconbtn" href="#carrinho" aria-label="Carrinho, ${cartN} itens">${ico('cart')}${cartN ? `<span class="badge">${cartN}</span>` : ''}</a>` : `<div class="grow"></div><span class="small muted">${esc(u.role === 'lojista' ? (myStore() || {}).name || '' : u.name)}</span>`}
  </header>`;
}

let currentRoute = '';
function asBar() {
  const u = me();
  return `<div class="asbar" role="status">${ico('user')}<span class="grow small">Vendo como <b>${u ? esc(displayName(u)) : 'visitante'}</b>${u ? ' · ' + ROLE_NAME[u.role] : ''}</span><button class="btn sm dark" data-act="as-exit">Voltar ao painel</button></div>`;
}
function render() {
  if (ONLINE && !cloudReady) {
    $('#app').className = 'app nonav bare'; $('#app').innerHTML = `<div class="view stack lg" style="align-items:center;justify-content:center;min-height:80vh;text-align:center">${LOGO_LIGHT}<p class="muted">Carregando o Partz…</p><p class="small muted" id="slow" hidden>Está demorando. Confira a internet. <button class="link" onclick="location.reload()">Tentar de novo</button></p></div>`;
    setTimeout(() => { const el = document.getElementById('slow'); if (el && !cloudReady) el.hidden = false; }, 10000);
    return;
  }
  if (cloudErr) toast(esc(cloudErr), '', 6000), cloudErr = '';
  const { r: r0, arg } = parseHash();
  const rm = realMe();
  if (rm && rm.blocked) { setMe(null); toast('Esta conta está bloqueada. Fale com o Partz.'); }
  const u = me();
  let r = r0;
  if (r === 'demo' && !CONFIG.SHOW_DEMO) { r = 'entrar'; history.replaceState(null, '', '#entrar'); }
  if (!r) { r = homeFor(u); history.replaceState(null, '', '#' + r); }
  if (!u && !PUBLIC.has(r)) {
    if (ui.guest) { ui.afterLogin = location.hash.slice(1); ui.needLogin = true; r = 'entrar'; history.replaceState(null, '', '#entrar'); }
    else r = 'boas-vindas';
  }
  if (u && ROLE_ONLY[r] && !ROLE_ONLY[r].includes(u.role)) r = homeFor(u);
  currentRoute = r;
  const V = VIEWS[r] || VIEWS.inicio;
  let html, opts = {};
  try { const res = V(arg, u); html = typeof res === 'string' ? res : res.html; opts = typeof res === 'string' ? {} : res; }
  catch (e) { console.error(e); html = `<div class="view"><div class="empty"><h3>Algo deu errado nesta tela</h3><p>${esc(e.message)}</p><a class="btn" href="#${homeFor(u)}">Voltar ao início</a></div></div>`; }
  const app = $('#app');
  const showNav = (u || ui.guest) && !opts.noNav;
  app.className = 'app' + (showNav ? '' : ' nonav') + (opts.noTop && !showNav ? ' bare' : '');
  app.innerHTML = (opts.noTop ? '' : topbar(u)) + html + (showNav ? navFor(u, r) : '') + (asId ? asBar() : (u || ui.guest ? tipHTML(r) : ''));
  if (!opts.keepScroll) window.scrollTo(0, 0);
  opts.after && opts.after();
  if (r === 'loja' && /^mp-/.test(arg)) {
    const m = { 'mp-ok': `${ico('check')} Mercado Pago conectado! Os pagamentos do app caem na sua conta.`, 'mp-cancelado': 'Conexão com o Mercado Pago cancelada.', 'mp-erro': 'Não deu para conectar o Mercado Pago. Tente de novo.' }[arg];
    history.replaceState(null, '', '#loja'); if (m) setTimeout(() => toast(m, '', 5000), 300); ui.lojaTab = 'loja';
  }
  if (r === 'cadastro' && ui.prefillPhone) { const w = $('#f-whatsapp'); if (w && !w.value) w.value = ui.prefillPhone; }
  storeAlarm();
}
window.addEventListener('hashchange', () => { modal(''); modal2(''); render(); });

/* ============================ TELAS ============================ */
const VIEWS = {};

function vehSheet() {
  const u = me(), g = u && ['cliente', 'mecanico'].includes(u.role) ? garage(u) : [];
  const cur = ui.car && ui.car.brand ? carName(ui.car) : '';
  modal(`<div class="row between"><h3>Para qual veículo?</h3><button class="iconbtn" style="background:var(--surface-2);color:var(--ink)" data-act="modal-close" aria-label="Fechar">${ico('x')}</button></div>
    ${g.length ? `<div class="stack" style="gap:6px"><p class="label">Seus veículos</p>${g.map((c, i) => `<button class="opt" data-act="garage-pick" data-i="${i}"><span class="vbadge sm">${vehIcon(c)}</span><span class="grow"><b>${esc(carName(c))}</b><small>${esc(c.type || 'Carro')}</small></span>${cur === carName(c) ? ico('check') : ''}</button>`).join('')}</div><p class="label">Outro veículo</p>` : ''}
    ${vehiclePicker('vs', { type: (ui.car || {}).type })}
    <button class="btn primary block xl" data-act="veh-choose">Ver peças para este veículo</button>
    ${ui.car ? '<button class="btn ghost block" data-act="car-clear">Ver peças de todos os veículos</button>' : ''}`);
}
/* ---------- Carteira (loja, oficina, motoboy) ----------
   O saldo é calculado a partir das vendas, entregas e saques. Nesta versão o dinheiro é simulado;
   em produção cada pessoa tem uma subconta de pagamento em seu nome no parceiro escolhido. */
function ledger(u) {
  const E = [], t = now();
  const relOrder = o => o.pay === 'cartao' ? o.createdAt + CONFIG.RELEASE_CARD_DAYS * DAY : (o.status === 'entregue' && o.deliveredAt ? o.deliveredAt + CONFIG.RELEASE_PIX_DAYS * DAY : null);
  if (u.role === 'lojista') DB.orders.filter(o => o.storeId === u.storeId && !['recusado', 'aguardando_pagamento'].includes(o.status)).forEach(o => {
    const amt = round2(o.subtotal - o.fee);
    E.push({ t: o.createdAt, label: `Venda ${o.code}`, sub: `${brl(o.subtotal)} − taxa Partz ${brl(o.fee)} · ${o.pay === 'cartao' ? 'cartão' : 'PIX'}`, amt, release: relOrder(o), wait: o.status !== 'entregue' ? 'libera depois da entrega' : '' });
    if (o.ret && o.ret.status === 'reembolsado') { const rt = o.ret.t_reembolsado || t; E.push({ t: rt, label: `Devolução ${o.code}`, sub: 'Peça devolvida pelo cliente', amt: -amt, release: rt }); }
  });
  if (u.role === 'mecanico') DB.quotes.filter(q => q.mechanicId === u.id && q.status === 'pago').forEach(q => {
    E.push({ t: q.paidAt, label: `Orçamento ${q.clientName}`, sub: `Mão de obra${(q.own || []).length ? ' + peças da oficina' : ''} · ${q.pay === 'cartao' ? 'cartão' : 'PIX'}`, amt: mechShare(q), release: q.pay === 'cartao' ? q.paidAt + CONFIG.RELEASE_CARD_DAYS * DAY : q.paidAt + CONFIG.RELEASE_PIX_DAYS * DAY });
  });
  if (u.role === 'motoboy') DB.orders.filter(o => o.courierId === u.id && o.status === 'entregue' && o.deliveryMode === 'partz').forEach(o => {
    E.push({ t: o.deliveredAt, label: `Entrega ${o.code}`, sub: `${(storeById(o.storeId) || {}).name || ''} → ${o.address.label}`, amt: o.deliveryFee, release: o.deliveredAt });
  });
  DB.withdrawals.filter(w => w.userId === u.id).forEach(w => E.push({ t: w.t, label: 'Saque', sub: `PIX para ${w.pix}`, amt: -w.amount, release: w.t, out: true }));
  E.sort((a, b) => b.t - a.t);
  const free = E.filter(e => e.release && e.release <= t);
  const pending = E.filter(e => !(e.release && e.release <= t));
  const available = round2(free.reduce((a, e) => a + e.amt, 0));
  const toReceive = round2(pending.reduce((a, e) => a + e.amt, 0));
  const withdrawn = round2(E.filter(e => e.out).reduce((a, e) => a - e.amt, 0));
  const earned = round2(E.filter(e => !e.out).reduce((a, e) => a + e.amt, 0));
  const days = {};
  pending.forEach(e => { const k = e.release ? new Date(e.release).toDateString() : 'entrega'; (days[k] = days[k] || { release: e.release, amt: 0, n: 0, wait: !e.release }).amt += e.amt; days[k].n++; });
  const schedule = Object.values(days).sort((a, b) => (a.release || 9e15) - (b.release || 9e15));
  return { E, available: Math.max(0, available), debt: available < 0 ? round2(-available) : 0, toReceive, withdrawn, earned, schedule };
}
const relDay = ts => { if (!ts) return 'Depois da entrega'; const d = new Date(ts), t = new Date(); const diff = Math.round((new Date(d.toDateString()) - new Date(t.toDateString())) / DAY); return diff <= 0 ? 'Hoje' : diff === 1 ? 'Amanhã' : `${WEEKDAY[d.getDay()].replace(/^./, c => c.toUpperCase())}, ${dateShort(ts)}`; };
VIEWS.carteira = (_, u) => {
  const L = ledger(u), back = { lojista: 'loja', mecanico: 'oficina', motoboy: 'motoboy' }[u.role];
  if (ONLINE && PAY.mp && u.role === 'lojista' && (myStore() || {}).mpConnected) return `<div class="view stack lg">${backBtn(back)}<div class="pagehead"><h1>Carteira</h1></div><div class="banner good">${ico('check')}<div>Sua loja recebe pelo <b>Mercado Pago</b>: cada venda paga no app cai direto na sua conta Mercado Pago, já sem a taxa do Partz. Saldo, extrato e saque ficam no app do Mercado Pago.</div></div></div>`;
  if (ONLINE && PAY.mp && !PAY.asaasOn && u.role === 'lojista') return `<div class="view stack lg">${backBtn(back)}<div class="pagehead"><h1>Carteira</h1></div><div class="card stack"><p>Para receber os pagamentos do app, conecte a conta Mercado Pago da loja.</p><button class="btn primary block" data-act="loja-mp">Conectar Mercado Pago</button></div></div>`;
  if (ONLINE) return { html: walletOnline(u, L, back), after: () => { if (cloud && cloud.hasApi && !ui.wallet) loadWallet(); } };
  return `<div class="view stack lg">
    ${backBtn(back)}
    <div class="pagehead"><h1>Carteira</h1><p class="muted">Seu dinheiro fica aqui. Você saca quando quiser, por PIX.</p></div>
    <div class="wallet">
      <span class="small">Disponível para sacar</span>
      <b class="wbal num">${brl(L.available)}</b>
      <button class="btn primary block" data-act="withdraw-open" ${L.available > 0 ? '' : 'disabled'}>${ico('pix')} Sacar</button>
      ${L.debt ? `<p class="small" style="color:#FFB4B0">Uma devolução ficou maior que o saldo: <b>${brl(L.debt)}</b> serão descontados das próximas vendas.</p>` : ''}
      <div class="wrow"><div><span class="tiny">A receber</span><b class="num">${brl(L.toReceive)}</b></div><div><span class="tiny">Já sacado</span><b class="num">${brl(L.withdrawn)}</b></div><div><span class="tiny">Total ganho</span><b class="num">${brl(L.earned)}</b></div></div>
    </div>
    ${L.schedule.length ? `<section class="stack" style="gap:8px"><h2>Próximos valores</h2>
      <div class="card list" style="padding-block:4px">${L.schedule.map(d => `<div class="row between" style="padding:10px 0"><span><b>${relDay(d.release)}</b><br><span class="small muted">${d.n} ${d.n === 1 ? 'lançamento' : 'lançamentos'}${d.wait ? ' · aguardando o cliente receber' : ''}</span></span><b class="num" style="color:var(--good)">+ ${brl(d.amt)}</b></div>`).join('')}</div></section>` : ''}
    <section class="stack" style="gap:8px"><h2>Extrato</h2>
      ${L.E.length ? `<div class="card list" style="padding-block:4px">${L.E.slice(0, 40).map(e => { const free = e.release && e.release <= now(); return `<div class="row" style="padding:10px 0;align-items:flex-start">
        <span class="wic ${e.out ? 'out' : e.amt < 0 ? 'neg' : ''}">${ico(e.out ? 'share' : e.amt < 0 ? 'back' : 'plus')}</span>
        <span class="grow" style="min-width:0"><b>${esc(e.label)}</b><br><span class="small muted ellipsis" style="display:block">${esc(e.sub)}</span><span class="tiny muted">${dateShort(e.t)} ${time(e.t)}${e.out ? '' : free ? ' · liberado' : ` · libera: ${relDay(e.release).toLowerCase()}`}</span></span>
        <b class="num" style="color:${e.amt < 0 ? 'var(--ink)' : 'var(--good)'}">${e.amt < 0 ? '−' : '+'} ${brl(Math.abs(e.amt))}</b></div>`; }).join('')}</div>` : '<div class="empty"><p>Nenhum lançamento ainda.</p></div>'}</section>
    <div class="card flat stack" style="gap:6px"><p class="label">Chave PIX para saque</p>
      <div class="row between"><b>${esc(u.pix || 'Nenhuma cadastrada')}</b><button class="link small" data-act="pix-edit">${u.pix ? 'Trocar' : 'Cadastrar'}</button></div>
      <p class="small muted">${u.role === 'motoboy' ? 'Cada entrega cai na hora.' : `Vendas no PIX liberam ${CONFIG.RELEASE_PIX_DAYS ? `${CONFIG.RELEASE_PIX_DAYS} dia(s) depois da entrega` : 'na entrega'}; no cartão, ${CONFIG.RELEASE_CARD_DAYS} dias depois da venda.`}</p></div>
    <p class="small muted" style="text-align:center">${demoFlag} · Os valores e saques desta versão são simulados.</p>
  </div>`;
};
/* Carteira de verdade (modo online): saldo e saque vêm da conta de pagamento da pessoa na Asaas. */
async function loadWallet() {
  ui.wallet = { loading: true };
  try { const b = await cloud.call('/carteira/saldo', { method: 'GET' }); ui.wallet = { ok: true, balance: b.balance }; }
  catch (e) { ui.wallet = e.status === 409 ? { none: true } : { error: e.message }; }
  if (currentRoute === 'carteira') render();
}
function walletOnline(u, L, back) {
  const w = ui.wallet || {}, api = cloud && cloud.hasApi;
  const top = !api ? `<div class="wallet"><span class="small">Recebimentos</span><b class="wbal num">${brl(L.toReceive + L.available)}</b><p class="small" style="opacity:.85">A carteira com saque por PIX é ativada quando o pagamento online estiver ligado. Até lá, o Partz acerta com você pelo WhatsApp.</p></div>`
    : w.loading || !ui.wallet ? `<div class="wallet"><span class="small">Disponível para sacar</span><b class="wbal num">…</b></div>`
    : w.none ? `<div class="card stack"><h3>Ative sua carteira</h3><p class="small muted">É uma conta de recebimento no seu nome, na Asaas (parceira de pagamentos do Partz). As vendas caem nela já com a taxa descontada, e você saca por PIX quando quiser.</p>${u.approved ? `<button class="btn primary block" data-act="wallet-create">Ativar carteira</button>` : '<p class="small"><b>Disponível depois da aprovação do cadastro.</b></p>'}</div>`
    : w.error ? `<div class="banner bad">${ico('warn')}<div>${esc(w.error)} <button class="link" data-act="wallet-reload">Tentar de novo</button></div></div>`
    : `<div class="wallet"><span class="small">Disponível para sacar</span><b class="wbal num">${brl(w.balance)}</b>
        <button class="btn primary block" data-act="wd-online" ${w.balance > 0 ? '' : 'disabled'}>${ico('pix')} Sacar</button>
        <div class="wrow"><div><span class="tiny">A receber (estimado)</span><b class="num">${brl(L.toReceive)}</b></div><div><span class="tiny">Total ganho</span><b class="num">${brl(L.earned)}</b></div></div></div>
       <div class="card flat stack" style="gap:6px"><p class="label">Chave PIX para saque</p><div class="row between"><b>${esc(u.pix || 'Nenhuma cadastrada')}</b><button class="link small" data-act="pix-online">${u.pix ? 'Trocar' : 'Cadastrar'}</button></div></div>`;
  return `<div class="view stack lg">
    ${backBtn(back)}
    <div class="pagehead"><h1>Carteira</h1><p class="muted">Seu dinheiro fica na sua conta de recebimento. Você saca quando quiser, por PIX.</p></div>
    ${top}
    <section class="stack" style="gap:8px"><h2>Extrato</h2>
      ${L.E.length ? `<div class="card list" style="padding-block:4px">${L.E.slice(0, 40).map(e => `<div class="row" style="padding:10px 0;align-items:flex-start"><span class="wic ${e.out ? 'out' : e.amt < 0 ? 'neg' : ''}">${ico(e.out ? 'share' : e.amt < 0 ? 'back' : 'plus')}</span><span class="grow" style="min-width:0"><b>${esc(e.label)}</b><br><span class="small muted ellipsis" style="display:block">${esc(e.sub)}</span><span class="tiny muted">${dateShort(e.t)} ${time(e.t)}</span></span><b class="num" style="color:${e.amt < 0 ? 'var(--ink)' : 'var(--good)'}">${e.amt < 0 ? '−' : '+'} ${brl(Math.abs(e.amt))}</b></div>`).join('')}</div>` : '<div class="empty"><p>Nenhum lançamento ainda.</p></div>'}</section>
  </div>`;
}
function walletCreateModal() {
  const u = me(), doc = onlyDigits(u.doc || u.cpf || (myStore() || {}).cnpj || '');
  modal(`<div class="row between"><h3>Ativar carteira</h3><button class="iconbtn" style="background:var(--surface-2);color:var(--ink)" data-act="modal-close" aria-label="Fechar">${ico('x')}</button></div>
    <p class="small muted">A Asaas pede estes dados para abrir a conta no seu nome.</p>
    <label class="field"><span>Nome completo ou razão social</span><input class="input" id="wc-name" value="${esc(u.role === 'lojista' ? (myStore() || {}).name || u.name : u.name)}"></label>
    <label class="field"><span>CPF ou CNPJ</span><input class="input" id="wc-doc" inputmode="numeric" data-mask="doc" value="${esc(doc ? maskDoc(doc) : '')}"></label>
    <label class="field"><span>Data de nascimento (se for CPF)</span><input class="input" id="wc-birth" type="date"></label>
    <label class="field"><span>E-mail</span><input class="input" id="wc-email" type="email" autocomplete="email"></label>
    <label class="field"><span>Celular</span><input class="input" id="wc-phone" inputmode="tel" data-mask="phone" value="${esc(u.whatsapp || (myStore() || {}).whatsapp || '')}"></label>
    <label class="field"><span>Renda ou faturamento por mês (R$)</span><input class="input num" id="wc-income" inputmode="decimal" placeholder="Ex.: 5000"></label>
    <label class="field"><span>Tipo de empresa (se for CNPJ)</span><select class="input" id="wc-ctype"><option value="MEI">MEI</option><option value="LIMITED">Limitada (LTDA)</option><option value="INDIVIDUAL">Empresário individual</option><option value="ASSOCIATION">Associação</option></select></label>
    <div class="grid2"><label class="field"><span>CEP</span><input class="input num" id="wc-cep" inputmode="numeric" placeholder="00000-000"></label><label class="field"><span>Número</span><input class="input" id="wc-num"></label></div>
    <label class="field"><span>Rua</span><input class="input" id="wc-street" autocomplete="address-line1"></label>
    <label class="field"><span>Bairro</span><input class="input" id="wc-district"></label>
    <p class="err-msg" id="wc-err" role="alert"></p>
    <button class="btn primary block xl" data-act="wallet-create-ok">Ativar</button>`);
}
const PIX_TYPES = [['CPF', 'CPF'], ['CNPJ', 'CNPJ'], ['PHONE', 'Celular'], ['EMAIL', 'E-mail'], ['EVP', 'Chave aleatória']];
function pixOnlineModal() {
  modal(`<div class="row between"><h3>Chave PIX</h3><button class="iconbtn" style="background:var(--surface-2);color:var(--ink)" data-act="modal-close" aria-label="Fechar">${ico('x')}</button></div>
    <p class="small muted">Precisa estar no mesmo nome da carteira.</p>
    <label class="field"><span>Tipo</span><select class="input" id="po-type">${PIX_TYPES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
    <label class="field"><span>Chave</span><input class="input" id="po-key" value="${esc(me().pix || '')}" autocomplete="off"></label>
    <p class="err-msg" id="po-err" role="alert"></p>
    <button class="btn primary block" data-act="pix-online-ok">Salvar chave</button>`);
}
function withdrawModal() {
  const u = me(), L = ledger(u);
  if (!u.pix) return pixModal(true);
  modal(`<div class="row between"><h3>Sacar</h3><button class="iconbtn" style="background:var(--surface-2);color:var(--ink)" data-act="modal-close" aria-label="Fechar">${ico('x')}</button></div>
    <p class="small muted">Disponível: <b class="num">${brl(L.available)}</b></p>
    <label class="field"><span>Quanto você quer sacar?</span><input class="input num" id="wd-amt" inputmode="decimal" value="${String(L.available.toFixed(2)).replace('.', ',')}"></label>
    <div class="row wrap" style="gap:6px">${[50, 100, 200].filter(v => v < L.available).map(v => `<button class="chip" data-act="wd-fill" data-v="${v}">${brl(v)}</button>`).join('')}<button class="chip" data-act="wd-fill" data-v="${L.available}">Tudo</button></div>
    <p class="small">Vai para a chave PIX <b>${esc(u.pix)}</b> <button class="link small" data-act="pix-edit">trocar</button></p>
    <p class="err-msg" id="wd-err" role="alert"></p>
    <button class="btn primary block xl" data-act="withdraw-ok">Confirmar saque</button>`);
}
function pixModal(thenWithdraw) {
  const u = me();
  modal(`<div class="row between"><h3>Chave PIX</h3><button class="iconbtn" style="background:var(--surface-2);color:var(--ink)" data-act="modal-close" aria-label="Fechar">${ico('x')}</button></div>
    <p class="small muted">CPF, CNPJ, celular, e-mail ou chave aleatória. Precisa estar no seu nome.</p>
    <label class="field"><span>Chave PIX</span><input class="input" id="pix-in" value="${esc(u.pix || '')}" autocomplete="off"></label>
    <p class="err-msg" id="pix-err" role="alert"></p>
    <button class="btn primary block" data-act="pix-save" data-then="${thenWithdraw ? '1' : ''}">Salvar chave</button>`);
}

/* ---------- Página da loja (vitrine) ---------- */
VIEWS.vitrine = (id, u) => {
  const s = storeById(id);
  if (!s || !s.approved || s.blocked) return `<div class="view"><div class="empty"><h3>Loja não encontrada</h3><a class="btn" href="#inicio">Voltar</a></div></div>`;
  const d = km(ui.address, s), fee = RULES.deliveryFeeFor(s, s.deliveryMode, d), reach = RULES.canDeliver(s, d), dc = RULES.storeDelivery(s);
  const all = ui.vitAll || !ui.car || !offersFor({ car: ui.car, onlyStore: id }).length;
  const offers = sortOffers(offersFor({ car: all ? null : ui.car, onlyStore: s.id, q: ui.vitQ }), 'barato');
  const reviews = DB.reviews.filter(r => r.storeId === s.id && r.text).sort((a, b) => b.t - a.t).slice(0, 3);
  return { keepScroll: false, html: `<div class="view stack lg">
    ${backBtn('inicio')}
    <div class="card stack" style="gap:10px">
      <div class="row"><span class="slogo big">${esc(initials(s.name))}</span><div class="grow"><h1 style="font-size:1.6rem">${esc(s.name)}</h1><p class="small">${stars(s)} · ${s.ratingCount} avaliações · ${fmtKm(d)}</p></div></div>
      <div class="row wrap" style="gap:6px">${storeIsOpen(s) ? '<span class="pill good">Aberta</span>' : `<span class="pill bad">${esc(hoursText(s))}</span>`}<span class="pill neutral">${fee ? 'Entrega ' + brl(fee) : 'Entrega grátis'}</span><span class="pill neutral">Retirada grátis</span></div>
      <p class="small muted">${esc(s.address)}</p>
      ${reviews.map(r => `<div class="review"><span class="stars">${'★'.repeat(r.n)}</span> <span class="small">“${esc(r.text)}”</span> <span class="tiny muted">${esc(r.name)}</span></div>`).join('')}
    </div>
    ${ui.car && offersFor({ car: ui.car, onlyStore: id }).length ? `<div class="sortbar" role="group" aria-label="Filtrar" style="align-self:flex-start"><button class="${all ? '' : 'on'}" data-act="vit-all" data-v="0">${ui.car.model ? 'Para seu ' + esc(ui.car.model) : 'Para ' + esc(VPL[ui.car.type] || 'carro')}</button><button class="${all ? 'on' : ''}" data-act="vit-all" data-v="1">Tudo da loja</button></div>` : ''}
    <div class="pgrid">${offers.length ? offers.map(o => pcard(single(o))).join('') : '<div class="empty" style="grid-column:1/-1"><p>Nada desta loja para o seu veículo. Veja tudo da loja.</p></div>'}</div>
  </div>` };
};


/* ---------- Boas-vindas ---------- */
/* ---------- Termos de uso e privacidade (texto base; revisar com advogado antes de crescer) ---------- */
VIEWS.termos = () => {
  const wa = `<a class="link" href="${waLink(CONFIG.PARTZ_WHATSAPP, 'Olá, Partz! Sobre meus dados no app:')}" target="_blank" rel="noopener">WhatsApp do Partz</a>`;
  const sec = (t, ps) => `<section class="stack" style="gap:6px"><h2>${t}</h2>${ps.map(x => `<p>${x}</p>`).join('')}</section>`;
  return { noNav: true, html: `<div class="view stack lg">
    ${backBtn(me() ? 'conta' : 'boas-vindas')}
    <div class="pagehead"><h1>Termos de uso e privacidade</h1><p class="muted small">Última atualização: dezembro de 2026</p></div>
    ${sec('1. O que é o Partz', ['O Partz é uma plataforma que liga quem precisa de autopeças (clientes e oficinas) a lojas de autopeças e a motoboys parceiros. O Partz não fabrica nem vende as peças: quem vende é a loja, que responde pelo produto, pela nota fiscal e pela garantia.'])}
    ${sec('2. Cadastro', ['Você precisa informar dados verdadeiros. A conta é pessoal e a senha é sua responsabilidade. Lojas, oficinas e motoboys passam por aprovação do Partz antes de vender, ver o Preço Parceiro ou fazer entregas. O Partz pode bloquear contas com uso indevido ou fraude.'])}
    ${sec('3. Compras, pagamento e taxas', [`O pagamento é feito no app por PIX ou cartão, processado pela Asaas, parceira de pagamentos. O valor da loja é repassado a ela já descontada a taxa do Partz (${pct(CONFIG.FEE_OWN)} com entrega da loja ou retirada; ${pct(CONFIG.FEE_PARTZ)} com entrega pelo Partz; no cartão, mais ${pct(CONFIG.CARD_EXTRA)}). Lojas novas têm ${CONFIG.PROMO_DAYS} dias sem taxa do Partz a partir da aprovação, pagando só o custo do pagamento (PIX ou cartão). A taxa de entrega aparece antes de você pagar.`, `Se a loja não aceitar o pedido em ${CONFIG.ACCEPT_MIN} minutos, ele é cancelado e o valor volta para você.`])}
    ${sec('4. Trocas e devoluções', [`Se a peça não servir, você pode pedir a troca ou o dinheiro de volta em até ${CONFIG.RETURN_DAYS} dias depois de receber, pelo próprio pedido no app. A peça precisa voltar sem uso e na embalagem. Esse prazo não tira nenhum direito que o Código de Defesa do Consumidor já garante.`])}
    ${sec('5. Quais dados guardamos e por quê', ['Nome, CPF ou CNPJ, WhatsApp, endereço de entrega, veículos cadastrados e, se você permitir, sua localização. Usamos esses dados para criar sua conta, mostrar as peças certas para o seu veículo, calcular a entrega, processar o pagamento, emitir comprovantes e evitar fraude.', 'Lojas e oficinas também informam dados do negócio e, para receber, dados exigidos pela parceira de pagamentos.'])}
    ${sec('6. Com quem compartilhamos', ['Só o necessário para o pedido acontecer: a loja vê seu nome, telefone e endereço de entrega; o motoboy vê o endereço e o código de entrega; a Asaas recebe nome e CPF/CNPJ de quem paga. Os dados ficam guardados no Google Firebase. Não vendemos seus dados.', 'O Preço Parceiro (preço para oficinas) só é mostrado para oficinas aprovadas.'])}
    ${sec('7. Seus direitos', [`Pela Lei Geral de Proteção de Dados (LGPD), você pode pedir para ver, corrigir ou apagar seus dados, ou cancelar sua conta, pelo ${wa}. Alguns dados de pedidos e pagamentos precisam ser guardados pelo prazo que a lei exige.`])}
    ${sec('8. Contato', [`Dúvidas, reclamações ou pedidos sobre seus dados: ${wa}.`])}
  </div>` };
};
VIEWS['boas-vindas'] = () => ({
  noTop: true, noNav: true,
  html: `<section class="welcome">
    <div class="whero">
      <h1 class="mark" aria-label="Partz">${LOGO_LIGHT}</h1>
      <p class="tagline">A peça certa,<br><em>em 30 minutos.</em></p>
      <p class="muted">Autopeças das lojas perto de você para carro, moto, van e caminhão, com entrega por motoboy ou retirada no balcão.</p>
      <div class="wicons" aria-hidden="true">${VTYPES.map(t => `<span>${ico(VICON[t])}<span class="tiny">${t}</span></span>`).join('')}</div>
      <button class="btn primary block xl" data-act="guest">Ver peças agora ${ico('chev')}</button>
      <a class="btn ghost block" href="#entrar">Já tenho conta · Entrar</a>
    </div>
    <p class="small muted" style="text-align:center">Entrega em até 30 min ou retirada no balcão · troca em ${CONFIG.RETURN_DAYS} dias se a peça não servir</p>
    <div class="stack">
      <p class="label">Criar cadastro</p>
      <a class="role" href="#cadastro-cliente"><span class="ic">${ico('user')}</span><span class="stack" style="gap:2px"><h3>Sou cliente</h3><p>Compro peça para meu carro, moto ou van. Libera na hora.</p></span><span class="go">${ico('chev')}</span></a>
      <a class="role" href="#cadastro-mecanico"><span class="ic">${ico('wrench')}</span><span class="stack" style="gap:2px"><h3>Sou mecânico ou oficina</h3><p>Preço Parceiro e orçamento com link de pagamento.</p></span><span class="go">${ico('chev')}</span></a>
      <a class="role" href="#cadastro-lojista"><span class="ic">${ico('store')}</span><span class="stack" style="gap:2px"><h3>Sou lojista</h3><p>Venda para quem está perto, com entrega.</p></span><span class="go">${ico('chev')}</span></a>
      <p class="small muted">Faz entregas de moto? <a class="link" href="#cadastro-motoboy">Seja motoboy parceiro</a></p>
      ${CONFIG.SHOW_DEMO ? '<p class="small muted">Quer só testar? <a class="link" href="#demo">Entrar com um perfil de demonstração</a></p>' : ''}
      <p class="small muted"><a class="link" href="#termos">Termos de uso e privacidade</a> · <a class="link" href="${waLink(CONFIG.PARTZ_WHATSAPP, 'Olá, Partz!')}" target="_blank" rel="noopener">Fale com o Partz</a></p>
    </div>
  </section>`
});

/* ---------- Cadastro ---------- */
const field = (name, label, attrs = '', hint = '') => `<label class="field"><span>${label}</span><input class="input" id="f-${name}" name="${name}" ${attrs}>${hint ? `<small>${hint}</small>` : ''}</label>`;
VIEWS.cadastro = type => {
  const forms = {
    cliente: { t: 'Sou cliente', sub: 'Liberado na hora. Cadastre todos os seus veículos: carro, moto, van ou caminhão. A gente mostra só as peças que servem.', body: `
      ${field('name', 'Nome', 'required autocomplete="name"')}
      ${field('cpf', 'CPF', 'required inputmode="numeric" data-mask="cpf" placeholder="000.000.000-00"')}
      ${field('whatsapp', 'WhatsApp', 'required inputmode="tel" data-mask="phone" placeholder="(11) 90000-0000" autocomplete="tel"')}
      <div class="field"><span>Seus veículos</span>
        <div class="vlist" id="veh-list">${(ui.signupCars || []).map((c, i) => vehChip(c, i, 'veh-rm')).join('')}</div>
        ${vehiclePicker('f')}
        <button type="button" class="btn ghost sm" style="align-self:flex-start" data-act="veh-add" data-pfx="f">${ico('plus')} Adicionar este e cadastrar outro</button>
        <small>Tem mais de um? Adicione todos. Não achou a marca ou o modelo? Pesquise e toque em Adicionar.</small></div>` },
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
  if (ONLINE) f.body += `${field('senha', 'Crie uma senha', 'type="password" minlength="6" autocomplete="new-password"', 'Pelo menos 6 letras ou números. Você entra com o WhatsApp e esta senha.')}${field('senha2', 'Repita a senha', 'type="password" autocomplete="new-password"')}`;
  return { noNav: true, html: `<div class="view">
    ${backBtn('boas-vindas')}
    <div class="pagehead"><h1>${f.t}</h1><p class="muted">${f.sub}</p></div>
    <form class="stack lg" data-form="signup" data-type="${esc(type)}" novalidate>${f.body}<p class="err-msg" id="form-err" role="alert"></p><button class="btn primary block" type="submit">Criar cadastro</button><p class="small muted" style="text-align:center">Ao criar o cadastro você concorda com os <a class="link" href="#termos">Termos de uso e a Política de privacidade</a>.</p></form>
  </div>` };
};

/* Modo online: cria o login (WhatsApp + senha) antes de gravar o cadastro. */
async function onlineAccount(d, err) {
  if (!ONLINE) return null;
  if (String(d.senha || '').length < 6) { err('A senha precisa ter pelo menos 6 caracteres.'); return false; }
  if (d.senha !== d.senha2) { err('As duas senhas não são iguais.'); return false; }
  if (onlyDigits(d.whatsapp).replace(/^55/, '') === CONFIG.OWNER_PHONE) { err('Este número é do Partz. Entre pela tela Entrar.'); return false; }
  try { const id = await cloud.signUp(d.whatsapp, d.senha); meId = id; return id; } catch (e) { err(authMsg(e)); return false; }
}
async function submitSignup(form) {
  const type = form.dataset.type, d = Object.fromEntries(new FormData(form));
  const err = m => { $('#form-err').textContent = m; return false; };
  const t = now();
  if (ONLINE && !cloud) return err('Conectando ao Partz… tente de novo em alguns segundos.');
  if (type === 'cliente') {
    if (!d.name.trim()) return err('Digite seu nome.');
    if (!validCPF(d.cpf)) return err('CPF inválido. Confira os números.');
    if (onlyDigits(d.whatsapp).length < 10) return err('Digite o WhatsApp com DDD.');
    const cars = (ui.signupCars || []).slice(), cur = readVehicle('f');
    if (cur && !cars.some(c => carName(c) === carName(cur) && c.type === cur.type)) cars.push(cur);
    if (!cars.length) return err('Cadastre pelo menos um veículo: escolha o tipo, a marca e o modelo.');
    const acc = await onlineAccount(d, err); if (acc === false) return;
    const u = { id: acc || uid('u'), role: 'cliente', name: d.name.trim(), cpf: maskCPF(d.cpf), whatsapp: d.whatsapp, cars, approved: true, createdAt: t };
    DB.users.push(u); save(); setMe(u.id); ui.signupCars = [];
    ui.car = { ...cars[0] };
    toast(`${ico('check')} Cadastro liberado. Bem-vindo ao Partz!`);
    return goAfterLogin(u);
  }
  if (type === 'mecanico') {
    const doc = onlyDigits(d.doc), isCNPJ = doc.length === 14;
    if (!d.name.trim() || !d.workshop.trim()) return err('Preencha seu nome e o nome da oficina.');
    if (isCNPJ ? !validCNPJ(doc) : !validCPF(doc)) return err('CPF ou CNPJ inválido.');
    if (onlyDigits(d.whatsapp).length < 10) return err('Digite o WhatsApp com DDD.');
    const file = form.facade.files[0];
    if (!isCNPJ && !file) return err('Com CPF, envie a foto da fachada da oficina.');
    const facade = file ? await fileToDataURL(file, 900) : '';
    const wpos = d.address.trim() ? (await geocode(d.address, 1))[0] : null;
    const acc = await onlineAccount(d, err); if (acc === false) return;
    const u = { id: acc || uid('u'), role: 'mecanico', name: d.name.trim(), doc: maskDoc(doc), workshop: d.workshop.trim(), address: d.address.trim() || CONFIG.CENTER.label, lat: wpos ? wpos.lat : ui.address.lat, lng: wpos ? wpos.lng : ui.address.lng, whatsapp: d.whatsapp, facade, approved: false, createdAt: t };
    DB.users.push(u); save(); setMe(u.id); return go('aguardando');
  }
  if (type === 'lojista') {
    if (!d.store.trim() || !d.address.trim() || !d.owner.trim()) return err('Preencha nome da loja, endereço e seu nome.');
    if (!validCNPJ(d.cnpj)) return err('CNPJ inválido. Confira os números.');
    if (onlyDigits(d.whatsapp).length < 10) return err('Digite o WhatsApp da loja com DDD.');
    let lat = parseFloat(d.lat), lng = parseFloat(d.lng);
    if (!(isFinite(lat) && isFinite(lng))) { const g = (await geocode(d.address, 1))[0]; if (g) { lat = g.lat; lng = g.lng; } }
    if (!(isFinite(lat) && isFinite(lng)) && !ONLINE) { lat = CONFIG.CENTER.lat + (Math.random() - 0.5) * 0.03; lng = CONFIG.CENTER.lng + (Math.random() - 0.5) * 0.03; }
    if (!(isFinite(lat) && isFinite(lng))) return err('Não achamos o endereço da loja no mapa. Escreva rua, número e bairro, ou toque em "Usar a localização atual da loja".');
    const acc = await onlineAccount(d, err); if (acc === false) return;
    const s = { id: uid('s'), ownerUid: acc || undefined, name: d.store.trim(), cnpj: maskCNPJ(d.cnpj), address: d.address.trim(), whatsapp: d.whatsapp, lat, lng, ratingSum: 0, ratingCount: 0, approved: false, deliveryMode: 'partz', sponsorUntil: 0, turboLate: 0, turboLost: false, lateLog: [], open: true, createdAt: t };
    const u = { id: acc || uid('u'), role: 'lojista', name: d.owner.trim(), whatsapp: d.whatsapp, storeId: s.id, approved: false, createdAt: t };
    if (!acc) s.ownerUid = u.id;
    DB.stores.push(s); DB.users.push(u); save(); setMe(u.id); return go('aguardando');
  }
  if (type === 'motoboy') {
    if (!d.name.trim()) return err('Digite seu nome.');
    if (!validCPF(d.cpf)) return err('CPF inválido.');
    if (onlyDigits(d.whatsapp).length < 10) return err('Digite o WhatsApp com DDD.');
    if (!d.pix.trim()) return err('Informe a chave PIX para receber.');
    const bp = normPlate(d.bikePlate); if (!validPlate(bp)) return err('Placa da moto inválida.');
    const acc = await onlineAccount(d, err); if (acc === false) return;
    const u = { id: acc || uid('u'), role: 'motoboy', name: d.name.trim(), cpf: maskCPF(d.cpf), whatsapp: d.whatsapp, pix: d.pix.trim(), bikePlate: bp, lat: ui.address.lat, lng: ui.address.lng, online: false, approved: false, createdAt: t };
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
  const pendingMec = u && u.role === 'mecanico' && !u.approved;
  const sym = SYMPTOMS.find(s => s.id === ui.symptom);
  return { keepScroll: false, html: `
  <section class="homehead">
    <label class="searchbox big">${ico('search')}<input id="q" type="search" placeholder="O que você precisa? Ex.: pastilha de freio" value="${esc(ui.q)}" data-act-input="q" aria-label="Buscar peça"></label>
    <button class="vpill ${car ? 'set' : ''}" data-act="veh-open">
      <span class="vbadge">${car ? vehIcon(car) : ico('car')}</span>
      <span class="grow" style="min-width:0"><span class="tiny muted" style="display:block">${car ? (car.brand ? 'Peças para o seu veículo' : 'Mostrando peças de') : 'Para qual veículo é a peça?'}</span><b class="ellipsis" style="display:block">${car ? esc(carName(car)) : 'Escolher meu veículo'}</b></span>
      <span class="vpill-cta">${car ? 'Trocar' : 'Escolher'}${ico('chev')}</span></button>
  </section>
  <div class="view stack lg">
    ${pendingMec ? `<div class="banner warn">${ico('info')}<div><b>Preço Parceiro em aprovação.</b> Até lá você vê o preço de cliente. <a class="link" href="#aguardando">Ver status</a></div></div>` : ''}
    ${ui.installEvt ? `<div class="banner info">${ico('plus')}<div class="grow"><b>Instale o Partz</b><br><span class="small">Abre como app, direto da tela inicial.</span></div><button class="btn sm" data-act="install">Instalar</button></div>` : ''}
    <div id="home-sections" class="stack lg"></div>
    <section class="stack" style="gap:10px" id="grid-sec">
      <div class="secthead"><h2 id="res-title">Peças</h2><span class="small muted" id="res-count"></span></div>
      <div id="active-filters"></div>
      <div class="sortbar" role="group" aria-label="Ordenar" style="align-self:flex-start">${Object.entries(SORTS).map(([k, l]) => `<button class="${ui.sort === k ? 'on' : ''}" data-act="sort" data-sort="${k}">${l}</button>`).join('')}</div>
      <div class="pgrid" id="results"></div>
    </section>
  </div>`, after: refreshResults };
};
const SLIDES = [
  { cls: 's-yel', t: 'Precisa da peça hoje?', s: 'As lojas do seu bairro entregam em até 30 minutos.', cta: 'Ver entrega rápida', act: 'data-act="promo-fast"', ill: 'battery' },
  { cls: 's-dark', t: 'Não sabe o nome da peça?', s: 'Tire uma foto e as lojas respondem com o preço.', cta: 'Mandar foto', href: '#cotacao-nova', icon: 'camera' },
  { cls: 's-green', t: 'Busque no balcão, sem taxa', s: 'Compre pelo app e retire na loja mais perto.', cta: 'Lojas perto', act: 'data-act="promo-stores"', ill: 'box' },
  { cls: 's-blue', t: 'Tem moto?', s: 'Kit relação, pastilha, óleo e bateria para a sua.', cta: 'Peças de moto', act: 'data-act="veh-type" data-v="Moto"', ill: 'chain' }
];
const CAT_ILL = { Freios: 'disc', Motor: 'plug', Filtros: 'oilfilter', Suspensão: 'shock', Elétrica: 'battery', Iluminação: 'bulb', Lataria: 'bumper', Estética: 'wax', Limpeza: 'spray', Acessórios: 'tree' };
const CAT_ICO = { Freios: 'c_freios', Motor: 'c_motor', Filtros: 'c_filtros', Suspensão: 'c_susp', Elétrica: 'c_eletr', Iluminação: 'c_luz', Estética: 'c_estet', Acessórios: 'c_acess' };
function slidesHTML() {
  return `<section class="slides" aria-label="Destaques"><div class="slider" id="slider">${SLIDES.map((x, i) => {
    const inner = `<span class="sl-txt"><b>${x.t}</b><span>${x.s}</span><span class="sl-cta">${x.cta}${ico('chev')}</span></span><span class="sl-art ${x.ill ? 'pic' : ''}">${x.ill ? illSVG(x.ill) : ico(x.icon)}</span>`;
    return x.href ? `<a class="slide ${x.cls}" href="${x.href}" aria-label="Destaque ${i + 1} de ${SLIDES.length}">${inner}</a>` : `<button class="slide ${x.cls}" ${x.act} aria-label="Destaque ${i + 1} de ${SLIDES.length}">${inner}</button>`;
  }).join('')}</div><div class="dots" aria-hidden="true">${SLIDES.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div></section>`;
}
function setupSlider() {
  clearInterval(ui.slideT);
  const el = $('#slider'); if (!el) return;
  const dots = $$('.slides .dots i'), step = () => (el.firstElementChild ? el.firstElementChild.offsetWidth + 10 : el.clientWidth);
  const idx = () => Math.round(el.scrollLeft / step());
  el.addEventListener('scroll', () => { const k = idx(); dots.forEach((d, i) => d.classList.toggle('on', i === k)); }, { passive: true });
  el.addEventListener('pointerdown', () => { ui.slidePause = now() + 8000; }, { passive: true });
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  ui.slideT = setInterval(() => {
    if (!document.body.contains(el)) return clearInterval(ui.slideT);
    if ((ui.slidePause || 0) > now() || document.hidden) return;
    el.scrollTo({ left: ((idx() + 1) % SLIDES.length) * step(), behavior: 'smooth' });
  }, 5000);
}
function homeSections() {
  const car = ui.car;
  const groups = groupOffers(offersFor({ car }));
  const turbo = groups.filter(g => g.inStock && g.fastest === 'turbo').slice(0, 10);
  const best = groups.filter(g => g.inStock).map(g => ({ g, n: g.list.reduce((a, x) => a + soldOf(x.p.id), 0) })).filter(x => x.n).sort((a, b) => b.n - a.n).slice(0, 10).map(x => x.g);
  const recent = (ui.recent || []).map(productById).filter(p => p && storeById(p.storeId) && storeById(p.storeId).approved && !p.hidden).slice(0, 10);
  const stores = nearStores().slice(0, 10);
  return `
    ${slidesHTML()}
    <section class="stack" style="gap:10px"><div class="secthead"><h2>Peças por tipo de veículo</h2></div>
      <div class="vtrow">${VTYPES.map(t => `<button class="vtile ${car && !car.brand && car.type === t ? 'on' : ''}" data-act="veh-type" data-v="${t}">${ico(VICON[t])}<span>${t}</span></button>`).join('')}</div></section>
    <section class="stack" style="gap:10px"><div class="secthead"><h2>Categorias</h2></div>
      <div class="cats">${allCats().slice(0, 10).map(c => `<button class="cat" data-act="cat" data-cat="${esc(c)}"><span class="ci">${CAT_ILL[c] ? illSVG(CAT_ILL[c]) : ico('tag')}</span>${esc(c)}</button>`).join('')}</div></section>
    ${rail('Entrega em até 30 minutos', turbo.map(pcard))}
    ${rail('Mais pedidos perto de você', best.map(pcard))}
    <div id="rail-stores">${rail('Lojas perto de você', stores.map(storeCard))}</div>
    <section class="stack" style="gap:10px"><div class="secthead"><h2>Não sabe qual peça? Diga o problema</h2></div>
      <div class="chips" role="group" aria-label="Sintomas">${SYMPTOMS.map(s => `<button class="chip ${ui.symptom === s.id ? 'on' : ''}" data-act="symptom" data-id="${s.id}">${esc(s.t)}</button>`).join('')}</div></section>
    ${rail('Vistos recentemente', recent.map(p => { const o = offersFor({}).find(x => x.p.id === p.id); return o ? pcard(single(o)) : ''; }).filter(Boolean))}`;
}
function refreshResults() {
  const el = $('#results'); if (!el) return;
  const sym = SYMPTOMS.find(s => s.id === ui.symptom);
  const filtering = !!(ui.q.trim() || ui.cat || sym);
  const groups = groupOffers(offersFor({ car: ui.car, q: ui.q, cat: ui.cat, words: sym ? sym.words : null }));
  const hs = $('#home-sections'); if (hs) { hs.innerHTML = filtering ? '' : homeSections(); setupSlider(); }
  el.innerHTML = groups.length ? groups.map(pcard).join('') : `<div class="empty" style="grid-column:1/-1"><h3>Nada por aqui</h3><p>Tente outro termo ou outra categoria. Se não souber o nome, mande uma foto da peça.</p><a class="btn primary" href="#cotacao-nova">${ico('camera')} Mandar foto</a></div>`;
  const c = $('#res-count'); if (c) c.textContent = `${groups.length} peça${groups.length === 1 ? '' : 's'}`;
  const t = $('#res-title'); if (t) t.textContent = filtering ? 'Resultados' : ui.car ? (ui.car.model ? `Tudo para o seu ${ui.car.model}` : `Peças de ${VPL[ui.car.type] || 'carro'}`) : 'Todas as peças';
  const af = $('#active-filters');
  if (af) af.innerHTML = filtering ? `<div class="row wrap" style="gap:6px">${ui.q.trim() ? `<span class="fchip">“${esc(ui.q.trim())}”</span>` : ''}${ui.cat ? `<span class="fchip">${esc(ui.cat)}</span>` : ''}${sym ? `<span class="fchip">${esc(sym.t)}</span>` : ''}<button class="link small" data-act="clear-filters">Limpar</button></div>${sym ? `<div class="banner info" style="margin-top:8px">${ico('wrench')}<div class="small">${esc(sym.hint)} Na dúvida, <a class="link" href="#cotacao-nova">mande uma foto</a>.</div></div>` : ''}` : '';
}

/* ---------- Produto ---------- */
VIEWS.produto = (id, u) => {
  const p = productById(id); if (!p) return `<div class="view"><div class="empty"><h3>Peça não encontrada</h3><a class="btn" href="#inicio">Voltar</a></div></div>`;
  pushRecent(p.id);
  const s = storeById(p.storeId), tier = RULES.effectiveTier(p, s), dist = km(ui.address, s), open = storeIsOpen(s);
  const fits = ui.car && ui.car.brand ? RULES.compatible(p, ui.car) : null;
  const same = sortOffers(offersFor({ car: fits === false ? null : ui.car }).filter(o => normTxt(o.p.name) === normTxt(p.name)), ui.sort);
  const sp = RULES.sponsorStatus(s);
  const canBuy = canBuyRole(u);
  const reviews = DB.reviews.filter(r => r.storeId === s.id && r.text).sort((a, b) => b.t - a.t).slice(0, 2);
  const price = RULES.priceFor(p, u), sold = soldOf(p.id), ok = p.inStock && open;
  const extra = upsell(s.id, [p.id]);
  return `<div class="view stack lg pdp">
    ${backBtn('inicio')}
    <div class="pgal">${photo(p, 'big')}</div>
    <div class="stack" style="gap:6px">
      <div class="row wrap" style="gap:6px">${p.sponsored && sp.eligible ? '<span class="tag">Patrocinado</span>' : ''}<span class="tag">${esc(p.cat)}</span>${sold ? `<span class="tag">${sold} vendido${sold > 1 ? 's' : ''}</span>` : ''}</div>
      <h1 class="ptitle">${esc(p.name)}</h1>
      <a class="small" href="#vitrine-${s.id}" style="text-decoration:none;color:var(--muted)">Vendido por <b style="color:var(--rapido)">${esc(s.name)}</b> · ${stars(s)}</a>
    </div>
    <div class="stack" style="gap:2px">
      ${RULES.canSeePartnerPrice(u) ? priceBlock(p, u) : `<span class="bigprice num">${brl(price)}</span>${instText(price) ? `<span class="small" style="color:var(--good);font-weight:600">${instText(price)} no cartão</span>` : ''}`}
    </div>
    ${ok ? `<div class="arrive">${ico('zap')}<div><b>${arrivalText(tier, s)}</b><br><span class="small muted">${deliveryLine(s, dist, price)} · ou retire grátis na loja (${fmtKm(dist)})</span></div></div>`
    : `<div class="banner bad">${ico('warn')}<div>${!open ? `Loja fechada · ${esc(nextOpenText(s))}` : 'Sem estoque nesta loja.'}${same.length > 1 ? ' Veja abaixo outras lojas com esta peça.' : ''}</div></div>`}
    ${fits === false ? `<div class="banner bad">${ico('warn')}<div>Esta peça <b>não aparece como compatível</b> com ${esc(carName(ui.car))}. Confira antes de comprar.</div></div>` : ''}
    ${fits === true && !p.universal ? `<div class="banner good">${ico('check')}<div>Serve no seu <b>${esc(carName(ui.car))}</b>.</div></div>` : ''}
    ${canBuy && ok ? `<div class="row between"><span class="label">Quantidade</span><div class="qty"><button data-act="qty-local" data-d="-1" aria-label="Menos">−</button><span id="qty" class="num">1</span><button data-act="qty-local" data-d="1" aria-label="Mais">+</button></div></div>` : ''}
    ${same.length > 1 ? `<div class="stack" style="gap:8px"><p class="label">Compare em ${same.length} lojas</p>
      <div class="card list" style="padding-block:4px">${same.map(o => `<a class="storepick ${o.p.id === p.id ? 'on' : ''}" href="#produto-${o.p.id}" ${o.p.id === p.id ? 'aria-current="true"' : ''}>
        <span class="radio" aria-hidden="true"></span>
        <span class="grow" style="min-width:0"><b class="ellipsis" style="display:block">${esc(o.s.name)}</b><span class="small muted">${stars(o.s)} · ${fmtKm(o.dist)}${o.inStock ? '' : o.open ? ' · sem estoque' : ' · fechada'}</span></span>
        <span class="stack" style="gap:4px;align-items:flex-end"><b class="num">${brl(o.price)}</b>${tierBadge(o.tier)}</span></a>`).join('')}</div></div>` : ''}
    ${extra.length ? `<section class="stack" style="gap:10px"><div class="secthead"><h2>Aproveite e leve</h2><span class="small muted">mesma entrega</span></div><div class="rail">${extra.map(miniCard).join('')}</div></section>` : ''}
    <div class="card flat stack" style="gap:6px"><p class="label">Compatibilidade</p>${p.universal ? `<p>Serve em qualquer ${p.forTypes && p.forTypes.length ? p.forTypes.map(t => t.toLowerCase()).join(', ') : 'veículo'}.</p>` : p.compat.map(c => `<p class="row" style="gap:6px">${vehIcon(c)}${esc(c.brand)} ${esc(c.model)} <span class="muted num">${c.from}–${c.to}</span></p>`).join('')}</div>
    <a class="card flat stack" style="gap:6px;text-decoration:none;color:inherit" href="#vitrine-${s.id}">
      <div class="row between"><p class="label">Loja</p><span class="link small">Ver loja</span></div>
      <div class="row between"><b>${esc(s.name)}</b>${stars(s)}</div>
      <p class="small muted">${esc(s.address)} · ${fmtKm(dist)} · ${esc(hoursText(s))}</p>
      ${reviews.map(r => `<div class="review"><span class="stars">${'★'.repeat(r.n)}</span> <span class="small">“${esc(r.text)}”</span><br><span class="tiny muted">${esc(r.name)} · ${dateShort(r.t)}</span></div>`).join('')}
    </a>
    <p class="small muted">Se a peça não servir, você troca ou recebe o dinheiro de volta em até ${CONFIG.RETURN_DAYS} dias. Pagamento por PIX ou cartão.</p>
    ${canBuy ? `<div class="buybar2"><button class="btn ghost" data-act="add-cart" data-id="${p.id}" ${ok ? '' : 'disabled'}>${ico('cart')} Adicionar</button><button class="btn primary" data-act="buy-now" data-id="${p.id}" ${ok ? '' : 'disabled'}>${ok ? 'Comprar agora' : !open ? 'Loja fechada' : 'Sem estoque'}</button></div>` : ''}
  </div>`;
};

/* ---------- Carrinho e pagamento ---------- */
function cartInfo() {
  const u = me();
  const lines = ui.cart.map(c => ({ ...c, p: productById(c.pid) })).filter(c => c.p);
  if (!lines.length) return null;
  const s = storeById(lines[0].p.storeId);
  const pickup = ui.fulfil === 'retirada';
  const subtotal = round2(lines.reduce((a, l) => a + RULES.priceFor(l.p, u) * l.qty, 0));
  const dist = km(ui.address, s);
  const reach = RULES.canDeliver(s, dist), pick = pickup || !reach;
  const deliveryFee = pick ? 0 : RULES.deliveryFeeFor(s, s.deliveryMode, dist, subtotal);
  const tier = RULES.slowestTier(lines.map(l => RULES.effectiveTier(l.p, s)));
  const dc = RULES.storeDelivery(s), toFree = !pick && s.deliveryMode !== 'partz' && dc.freeAbove && subtotal < dc.freeAbove ? round2(dc.freeAbove - subtotal) : 0;
  return { lines, s, subtotal, dist, deliveryFee, tier, pickup: pick, reach, toFree, total: round2(subtotal + deliveryFee) };
}
VIEWS.carrinho = (_, u) => {
  const c = cartInfo();
  if (!c) return `<div class="view"><div class="empty">${ico('cart')}<h3>Seu carrinho está vazio</h3><p>Escolha seu veículo e encontre a peça certa.</p><a class="btn primary" href="#inicio">Ver peças</a></div></div>`;
  const a = ui.address, open = storeIsOpen(c.s);
  const extra = upsell(c.s.id, c.lines.map(l => l.pid));
  return `<div class="view stack lg">
    <div class="pagehead"><h1>Carrinho</h1><a class="small" style="color:var(--muted);text-decoration:none" href="#vitrine-${c.s.id}">${esc(c.s.name)} · ${fmtKm(c.dist)} · <span class="link">ver loja</span></a></div>
    ${open ? '' : `<div class="banner bad">${ico('warn')}<div><b>A loja está fechada.</b> ${esc(nextOpenText(c.s))}.</div></div>`}
    <div class="card list">${c.lines.map(l => `<div class="row" style="padding:10px 0;align-items:flex-start"><a href="#produto-${l.pid}" style="width:64px;flex:none">${photo(l.p)}</a>
      <div class="grow stack" style="gap:6px;min-width:0"><b style="line-height:1.25">${esc(l.p.name)}</b><span class="num"><b>${brl(RULES.priceFor(l.p, u) * l.qty)}</b>${l.qty > 1 ? ` <span class="small muted">(${brl(RULES.priceFor(l.p, u))} cada)</span>` : ''}</span>
      <div class="qty" style="align-self:flex-start"><button data-act="cart-qty" data-id="${l.pid}" data-d="-1" aria-label="${l.qty > 1 ? 'Menos' : 'Tirar do carrinho'}">${l.qty > 1 ? '−' : '×'}</button><span class="num">${l.qty}</span><button data-act="cart-qty" data-id="${l.pid}" data-d="1" aria-label="Mais">+</button></div></div></div>`).join('')}</div>
    ${extra.length ? `<section class="stack" style="gap:10px"><div class="secthead"><h2>Aproveite e leve</h2><span class="small muted">sem taxa extra de entrega</span></div><div class="rail">${extra.map(miniCard).join('')}</div></section>` : ''}
    <div class="card stack" style="gap:10px">
      <p class="label">Como receber</p>
      <div class="seg" role="radiogroup" aria-label="Como receber">
        <label><input type="radio" name="fulfil" value="entrega" ${c.pickup ? '' : 'checked'} ${c.reach ? '' : 'disabled'} data-act-change="fulfil"><span><b>Entregar</b><span class="tiny">${c.reach ? `até ${TIERS[c.tier].eta}` : 'fora da área'}</span></span></label>
        <label><input type="radio" name="fulfil" value="retirada" ${c.pickup ? 'checked' : ''} data-act-change="fulfil"><span><b>Retirar na loja</b><span class="tiny">${fmtKm(c.dist)} · grátis</span></span></label></div>
      ${!c.reach ? `<div class="banner warn">${ico('pin')}<div class="small">Seu endereço está fora da área de entrega da loja (até ${fmtKm(RULES.storeDelivery(c.s).radiusKm)}). Você pode retirar no balcão ou <button class="link" data-act="addr">trocar o endereço</button>.</div></div>` : ''}
      ${c.toFree ? `<p class="small" style="color:var(--good);font-weight:600">${ico('zap')} Faltam ${brl(c.toFree)} para a entrega sair grátis</p>` : ''}
      ${c.pickup ? `<p class="small">${ico('pin')} ${esc(c.s.address)}<br><span class="muted">Você recebe um código para mostrar no balcão.</span></p>`
      : `<button class="addrline" data-act="addr">${ico('pin')}<span class="grow"><b>${esc(a.label)}</b>${a.comp ? `<br><span class="small muted">${esc(a.comp)}</span>` : ''}${a.ref ? `<br><span class="small muted">Ref.: ${esc(a.ref)}</span>` : ''}</span><span class="link">Trocar</span></button>
         ${open ? `<div class="arrive">${ico('zap')}<b>${arrivalText(c.tier, c.s)}</b></div>` : ''}`}
    </div>
    <div class="card stack" style="gap:6px">
      <p class="label">Resumo</p>
      <div class="kv"><span>Peças</span><span class="num">${brl(c.subtotal)}</span></div>
      <div class="kv"><span>${c.pickup ? 'Retirada' : 'Entrega'}</span><span class="num">${c.deliveryFee ? brl(c.deliveryFee) : '<b style="color:var(--good)">Grátis</b>'}</span></div>
      <div class="kv total"><span>Total</span><span class="num">${brl(c.total)}</span></div>
      ${instText(c.total) ? `<p class="small" style="color:var(--good);text-align:right;font-weight:600">${instText(c.total)} no cartão</p>` : ''}
    </div>
    <p class="small muted">Se a peça não servir, você troca ou recebe o dinheiro de volta em até ${CONFIG.RETURN_DAYS} dias. Pagamento por PIX ou cartão.</p>
    <div class="buybar2 single">${u ? `<div class="stack" style="gap:0"><span class="tiny muted">Total</span><b class="num" style="font-size:1.2rem">${brl(c.total)}</b></div><button class="btn primary grow" data-act="checkout" ${open ? '' : 'disabled'}>Ir para o pagamento</button>`
      : `<button class="btn primary grow" data-act="need-login" data-to="pagamento">Entrar e pagar ${brl(c.total)}</button>`}</div>
    ${u ? '' : `<p class="small muted" style="text-align:center">${ONLINE ? 'Entre com seu WhatsApp e senha.' : 'Sem senha: só um código no WhatsApp.'} Seu carrinho fica guardado.</p>`}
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
      ${installments(total) > 1 ? `<label class="field"><span>Parcelas</span><select class="input" id="cc-inst" data-act-change="inst">${Array.from({ length: installments(total) }, (_, i) => `<option value="${i + 1}" ${(ui.inst || 1) === i + 1 ? 'selected' : ''}>${i + 1}x de ${brl(total / (i + 1))} sem juros</option>`).join('')}</select></label>` : ''}
      <button class="btn primary block" type="submit">Pagar ${brl(total)} (simular)</button></form>`}
  </div>`;
}
let pendingPay = null;
VIEWS.pagamento = () => {
  const c = cartInfo(); if (!c) return VIEWS.carrinho();
  if (ONLINE) return { html: `<div class="view stack lg">
    ${backBtn('carrinho')}
    <div class="pagehead"><h1>Pagamento</h1><p class="eta num">${brl(c.total)}</p><p class="muted small">${esc(c.s.name)} · ${c.lines.reduce((a, l) => a + l.qty, 0)} item(ns)${c.pickup ? ' · retirada na loja' : ''}</p></div>
    <div class="seg" role="radiogroup" aria-label="Forma de pagamento"><label><input type="radio" name="pay" value="pix" ${ui.payMethod === 'pix' ? 'checked' : ''} data-act-change="pay"><span>${ico('pix')} PIX</span></label><label><input type="radio" name="pay" value="cartao" ${ui.payMethod === 'cartao' ? 'checked' : ''} data-act-change="pay"><span>${ico('card')} Cartão</span></label></div>
    <p class="small muted">${cloud && cloud.hasApi && c.s.hasWallet ? 'No PIX o pedido vai para a loja assim que o pagamento cair. No cartão, você paga numa página segura da Asaas.' : 'Você paga direto para a loja, no PIX dela. Assim que a loja confirmar, o pedido anda.'}</p>
    <button class="btn primary block xl" data-act="pay-online">${cloud && cloud.hasApi && c.s.hasWallet ? `Pagar ${brl(c.total)}` : 'Fazer o pedido'}</button>
  </div>` };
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
function createOrder({ buyer, store, lines, address, pay, quoteId = null, pickup = false }) {
  const subtotal = round2(lines.reduce((a, l) => a + l.unit * l.qty, 0));
  const dist = km(store, address), mode = pickup || !RULES.canDeliver(store, dist) ? 'retirada' : store.deliveryMode;
  const deliveryFee = RULES.deliveryFeeFor(store, mode, dist, round2(lines.reduce((a, l) => a + l.unit * l.qty, 0)));
  const tier = RULES.slowestTier(lines.map(l => l.tier));
  const t = now(), seq = DB.seq++;
  const o = {
    id: 'o' + seq, code: '#' + seq, buyerId: buyer.id, buyerName: buyer.role === 'mecanico' ? buyer.workshop : buyer.name, buyerRole: buyer.role, buyerPhone: buyer.whatsapp || '',
    storeId: store.id, items: lines.map(l => ({ pid: l.pid, name: l.name, qty: l.qty, unit: l.unit, icon: l.icon, hue: l.hue })),
    subtotal, deliveryMode: mode, deliveryFee, dist, fee: RULES.platformFee(subtotal, mode, pay, store, deliveryFee, t), pay, status: 'novo', createdAt: t,
    promisedMin: TIERS[tier].min, tier, address: { ...address }, courierId: null, history: [{ s: 'novo', t }], late: false, rated: 0, quoteId,
    deliveryCode: newCode(), installments: pay === 'cartao' ? Math.min(ui.inst || 1, installments(subtotal + deliveryFee)) : 1, total: round2(subtotal + deliveryFee)
  };
  DB.orders.push(o); return o;
}
/* Modo online: o pedido nasce "aguardando pagamento"; o servidor recalcula o preço e gera o PIX/cartão.
   Quando a Asaas avisa que caiu, o servidor muda para "novo" e a loja recebe o alarme. */
let paying = false;
async function payOnline() {
  const u = me(), c = cartInfo(); if (!u || !c || paying) return;
  paying = true;
  try {
    const t = now();
    const o = createOrder({ buyer: u, store: c.s, address: ui.address, pay: ui.payMethod, pickup: c.pickup, lines: c.lines.map(l => ({ pid: l.pid, name: l.p.name, qty: l.qty, unit: RULES.priceFor(l.p, u), icon: l.p.icon, hue: l.p.hue, tier: RULES.effectiveTier(l.p, c.s) })) });
    Object.assign(o, { id: uid('o'), code: '#' + String(t).slice(-6), status: 'aguardando_pagamento', history: [{ s: 'aguardando_pagamento', t }] });
    if (!cloud.hasApi || !c.s.hasWallet) o.payDirect = true;   // sem pagamento online (ou loja sem conta de recebimento): paga direto para a loja
    DB.orders.pop(); DB.orders.push(o);
    const res = await save();
    if (res && res.failed) return;
    ui.cart = []; saveCart();
    go('pedido-' + o.id);
    if (!o.payDirect) await chargeOrder(o.id, o.pay);
    else toast(`${ico('check')} Pedido feito. Agora é só pagar a loja pelo PIX.`, '', 5000);
  } finally { paying = false; }
}
async function chargeOrder(id, method) {
  try {
    toast('Gerando o pagamento…', '', 2000);
    const r = await cloud.call('/pedidos/cobranca', { body: { orderId: id, method } });
    if (method === 'cartao') { if (r.invoiceUrl) { ui.payLink = { id, url: r.invoiceUrl }; render(); window.open(r.invoiceUrl, '_blank', 'noopener'); } return; }
    ui.pix = { id, ...r.pix, total: r.total }; render();
  } catch (e) { toast('Não deu para gerar o pagamento: ' + esc(e.message), '', 6000); }
}
function pixBlock(o) {
  const px = ui.pix && ui.pix.id === o.id ? ui.pix : null, link = ui.payLink && ui.payLink.id === o.id ? ui.payLink.url : '';
  if (!cloud || !cloud.hasApi || o.payDirect) {
    const st = storeById(o.storeId) || {}, wa = st.whatsapp ? `<a class="btn ghost block" href="${waLink(st.whatsapp, `Olá! Fiz o pedido ${o.code} no Partz (${brl(o.total)}).`)}" target="_blank" rel="noopener">${ico('chat')} Falar com a loja</a>` : '';
    if (o.buyerSaidPaid) return `<div class="banner info">${ico('check')}<div><b>Você avisou que pagou.</b> A loja confere o PIX e confirma o pedido. Assim que ela confirmar, esta tela muda sozinha.</div></div>${wa}`;
    return `<div class="card stack" style="align-items:center;text-align:center">
      <p class="label">Pague direto para a loja</p><p class="eta num">${brl(o.total)}</p>
      ${st.pixKey ? `<p class="small muted">Chave PIX da ${esc(st.name || 'loja')}</p><p class="code" style="width:100%">${esc(st.pixKey)}</p>
        <button class="btn ghost block" data-act="copy" data-text="${esc(st.pixKey)}">${ico('copy')} Copiar chave PIX</button>
        <button class="btn primary block xl" data-act="buyer-paid" data-id="${o.id}">${ico('check')} Já paguei, avisar a loja</button>`
      : `<p class="small">Combine o PIX com a loja pelo WhatsApp. Ela confirma o pedido quando o pagamento cair.</p>`}
      ${wa}
      <button class="link small" data-act="order-cancel-unpaid" data-id="${o.id}">Desistir deste pedido</button></div>`;
  }
  return `<div class="card stack" style="align-items:center;text-align:center">
    <p class="label">Pague para enviar o pedido à loja</p><p class="eta num">${brl(px ? px.total : o.total)}</p>
    ${px ? `<img class="qr" src="data:image/png;base64,${esc(px.encodedImage)}" alt="QR Code PIX" width="220" height="220" style="image-rendering:pixelated;width:220px;height:220px">
      <p class="code" style="width:100%">${esc(px.payload)}</p>
      <button class="btn primary block" data-act="copy" data-text="${esc(px.payload)}">${ico('copy')} Copiar PIX copia e cola</button>
      <p class="small muted">Assim que o PIX cair, esta tela muda sozinha.</p>`
    : link ? `<a class="btn primary block" href="${esc(link)}" target="_blank" rel="noopener">${ico('card')} Abrir pagamento com cartão</a><p class="small muted">Depois de pagar, volte aqui: o pedido anda sozinho.</p>`
    : `<div class="grid2"><button class="btn primary" data-act="charge" data-id="${o.id}" data-m="pix">${ico('pix')} Pagar com PIX</button><button class="btn ghost" data-act="charge" data-id="${o.id}" data-m="cartao">${ico('card')} Cartão</button></div>`}
    <button class="link small" data-act="order-cancel-unpaid" data-id="${o.id}">Desistir deste pedido</button></div>`;
}
/* Link de orçamento no modo online: pede nome e CPF (exigência do banco) e gera o PIX ou o cartão. */
function quotePayOnline(q) {
  if (!cloud || !cloud.hasApi || !PAY.asaasOn) return modal(`<h3>Pagamento online em breve</h3><p>O pagamento pelo link ainda está sendo ativado. Fale com a oficina para combinar.</p>${q.mechWhatsapp ? `<a class="btn good block" href="${waLink(q.mechWhatsapp, 'Olá! Quero pagar o orçamento do Partz.')}" target="_blank" rel="noopener">${ico('chat')} Falar com a oficina</a>` : ''}<button class="btn ghost block" data-act="modal-close">Fechar</button>`);
  modal(`<div class="row between"><h3>Quem vai pagar?</h3><button class="iconbtn" style="background:var(--surface-2);color:var(--ink)" data-act="modal-close" aria-label="Fechar">${ico('x')}</button></div>
    <p class="small muted">O banco pede nome e CPF de quem paga.</p>
    <label class="field"><span>Nome</span><input class="input" id="qp-name" autocomplete="name"></label>
    <label class="field"><span>CPF</span><input class="input" id="qp-cpf" inputmode="numeric" data-mask="cpf" placeholder="000.000.000-00"></label>
    <p class="err-msg" id="qp-err" role="alert"></p>
    <button class="btn primary block xl" data-act="quote-charge" data-id="${q.id}">Gerar ${ui.payMethod === 'cartao' ? 'pagamento com cartão' : 'PIX'} de ${brl(q.total)}</button>`);
}
/* Pedidos pagos direto para a loja: a loja deve ao Partz a taxa e, na entrega pelo Partz, o valor da entrega (o Partz paga o motoboy). */
/* Avisa quem precisa saber de uma mudança no pedido, mesmo com o app fechado (Worker /api/notify). */
function notifyOrder(id) {
  if (!ONLINE) return;
  setTimeout(() => { try { fetch('/api/notify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderId: id }), keepalive: true }).catch(() => {}); } catch (e) {} }, 1500);
}
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function pushOn() { return 'Notification' in window && Notification.permission === 'granted' && (!ONLINE || safe.get('partz:push') === '1'); }
function pushBanner(text) {
  if (!('Notification' in window) && !isIOS()) return '';
  if (pushOn()) return '';
  if ('Notification' in window && Notification.permission === 'denied') return `<div class="banner warn">${ico('bell')}<div class="small">Os avisos estão bloqueados neste aparelho. Libere nas configurações do navegador para saber dos pedidos com o app fechado.</div></div>`;
  return `<div class="banner info">${ico('bell')}<div class="grow small">${text}${isIOS() && !isStandalone() ? '<br><b>No iPhone:</b> primeiro adicione o Partz à Tela de Início.' : ''}</div><button class="btn sm" data-act="notif">Ativar</button></div>`;
}
function iosInstallModal() {
  modal(`<h3>Avisos no iPhone</h3><p>O iPhone só manda avisos de sites que estão na Tela de Início. É rapidinho:</p>
    <ol class="stack" style="gap:6px;padding-left:20px"><li>Toque no botão <b>Compartilhar</b> do Safari (o quadrado com a seta para cima).</li><li>Escolha <b>Adicionar à Tela de Início</b> e toque em <b>Adicionar</b>.</li><li>Abra o Partz pelo ícone novo, entre na sua conta e toque em <b>Ativar avisos</b>.</li></ol>
    <button class="btn primary block" data-act="modal-close">Entendi</button>`);
}
/* Patrocinado pago pelo servidor (Asaas): gera o PIX; quando cai, o servidor coloca no ar. */
async function payAd(id) {
  try {
    toast('Gerando o PIX…', '', 2000);
    const r = await cloud.call('/patrocinio/cobranca', { body: { adId: id, method: 'pix' } });
    modal(`<div class="stack" style="align-items:center;text-align:center"><h3>PIX de ${brl(r.total)}</h3><img class="qr" src="data:image/png;base64,${esc(r.pix.encodedImage)}" alt="QR Code PIX" style="width:220px;height:220px"><p class="code" style="width:100%">${esc(r.pix.payload)}</p><button class="btn primary block" data-act="copy" data-text="${esc(r.pix.payload)}">${ico('copy')} Copiar PIX copia e cola</button><p class="small muted">Assim que o PIX cair, o patrocínio entra no ar sozinho.</p></div>`);
  } catch (e) { toast('Não deu para gerar o PIX: ' + esc(e.message), '', 5000); }
}
/* ---------- Entrega própria: configuração da loja ---------- */
function deliveryLine(s, dist, subtotal = 0) {
  if (s.deliveryMode === 'partz') return `Entrega ${brl(RULES.deliveryFee('partz', dist))}`;
  if (!RULES.canDeliver(s, dist)) return 'Fora da área de entrega';
  const c = RULES.storeDelivery(s), fee = RULES.deliveryFeeFor(s, 'propria', dist, subtotal);
  return (fee ? `Entrega ${brl(fee)}` : 'Entrega grátis') + (fee && c.freeAbove ? ` · grátis acima de ${brl(c.freeAbove)}` : '');
}
function deliverySettings(s) {
  const c = RULES.storeDelivery(s), r = ui.dRadius || c.radiusKm, n = Math.ceil(r / DELIVERY_STEP - 1e-9);
  const radii = Array.from({ length: 12 }, (_, i) => round2((i + 1) * DELIVERY_STEP));
  const fmt = v => String(v).replace('.', ',');
  const bandVal = i => c.bands[i] !== undefined ? c.bands[i] : (c.bands[c.bands.length - 1] || 0);
  return `<div class="card stack" id="dlv"><p class="label">Sua entrega</p>
    <label class="field"><span>Até onde você entrega</span><select class="input" id="d-radius" data-act-change="d-radius">${radii.map(x => `<option value="${x}" ${Math.abs(x - r) < 0.01 ? 'selected' : ''}>até ${fmt(x)} km</option>`).join('')}</select></label>
    <p class="small muted">Quem estiver mais longe que isso vê “só retirada na loja”.</p>
    <p class="label" style="margin-top:4px">Preço da entrega por distância</p>
    <div class="stack" style="gap:8px">${Array.from({ length: n }, (_, i) => { const v = bandVal(i); return `<div class="grid-own" style="grid-template-columns:1fr 110px auto;align-items:center;gap:8px">
      <span class="small"><b>${fmt(round2(i * DELIVERY_STEP))} a ${fmt(round2(Math.min((i + 1) * DELIVERY_STEP, r)))} km</b></span>
      <input class="input num" id="d-band-${i}" inputmode="decimal" value="${v ? fmt(v.toFixed(2)) : ''}" placeholder="0,00" ${v ? '' : 'disabled'} aria-label="Preço de ${fmt(i * DELIVERY_STEP)} a ${fmt((i + 1) * DELIVERY_STEP)} km">
      <label class="check small"><input type="checkbox" id="d-free-${i}" ${v ? '' : 'checked'} data-act-change="d-free" data-i="${i}"><span>Grátis</span></label></div>`; }).join('')}</div>
    <label class="check"><input type="checkbox" id="d-fa-on" ${c.freeAbove ? 'checked' : ''}><span><b>Entrega grátis</b> em compras a partir de</span></label>
    <input class="input num" id="d-fa" inputmode="decimal" value="${c.freeAbove ? fmt(c.freeAbove.toFixed(2)) : ''}" placeholder="Ex.: 150,00" aria-label="Valor mínimo para entrega grátis">
    <p class="small muted">Dica: frete grátis acima de um valor faz o cliente colocar mais coisas no carrinho.</p>
    <button class="btn primary block" data-act="delivery-save">Salvar entrega</button></div>`;
}
function feesOwed(orders) {
  const L = orders.filter(o => o.payDirect && o.paidAt && o.status !== 'recusado' && !o.feeSettled);
  return { n: L.length, total: round2(L.reduce((a, o) => a + (o.fee || 0) + (o.deliveryMode === 'partz' ? (o.deliveryFee || 0) : 0), 0)) };
}
function confirmPayment() {
  if (!pendingPay) return;
  const u = me();
  if (pendingPay.kind === 'cart') {
    const c = cartInfo(); if (!c || !u) return;
    const o = createOrder({ buyer: u, store: c.s, address: ui.address, pay: ui.payMethod, pickup: c.pickup, lines: c.lines.map(l => ({ pid: l.pid, name: l.p.name, qty: l.qty, unit: RULES.priceFor(l.p, u), icon: l.p.icon, hue: l.p.hue, tier: RULES.effectiveTier(l.p, c.s) })) });
    ui.cart = []; saveCart(); save(); pendingPay = null;
    toast(`${ico('check')} Pagamento aprovado. A loja já foi avisada.`);
    return go('pedido-' + o.id);
  }
  if (pendingPay.kind === 'quote') return payQuote(pendingPay.id);
}

/* ---------- Pedidos (cliente / mecânico) ---------- */
function statusText(o) {
  if (o.status === 'recusado' && o.reason === 'sem_resposta') return 'Cancelado: loja não respondeu';
  if (o.status === 'recusado' && o.reason === 'cancelado_partz') return 'Cancelado pelo Partz';
  if (o.status === 'entregue' && o.deliveryMode === 'retirada') return 'Retirado';
  return STATUS[o.status];
}
const statusPill = o => {
  const cls = { aguardando_pagamento: 'warn', novo: 'accent', preparando: 'info', aguardando_motoboy: 'warn', motoboy_a_caminho: 'info', em_rota: 'info', pronto_retirada: 'good', entregue: 'good', recusado: 'bad' }[o.status];
  return `<span class="pill ${cls}">${statusText(o)}</span>`;
};
const RETURN_TXT = { solicitada: 'Troca pedida', aprovada: 'Troca aprovada · motoboy vai buscar', recebida: 'Peça devolvida', reembolsado: 'Dinheiro devolvido', trocado: 'Peça trocada', negada: 'Troca negada' };
VIEWS.pedidos = (_, u) => {
  const mine = DB.orders.filter(o => o.buyerId === u.id).sort((a, b) => b.createdAt - a.createdAt);
  const reqs = DB.requests.filter(r => r.buyerId === u.id).sort((a, b) => b.createdAt - a.createdAt);
  return `<div class="view stack">
    <div class="pagehead"><h1>Meus pedidos</h1></div>
    ${reqs.length ? `<p class="label">Cotações por foto</p>${reqs.map(r => `<a class="card row" style="text-decoration:none;color:inherit" href="#cotacao-${r.id}">${r.photo ? `<img src="${esc(r.photo)}" alt="" style="width:48px;height:48px;object-fit:cover;border-radius:10px">` : `<span class="avatar" style="border-radius:10px">${ico('camera')}</span>`}
      <span class="grow" style="min-width:0"><b class="ellipsis" style="display:block">${esc(r.text || 'Foto da peça')}</b><span class="small muted">${r.replies.length ? `${r.replies.length} resposta(s) · a partir de ${brl(Math.min(...r.replies.map(x => x.price)))}` : 'Aguardando as lojas…'}</span></span>${ico('chev')}</a>`).join('')}<p class="label" style="margin-top:8px">Compras</p>` : ''}
    ${mine.length ? mine.map(o => `<div class="card stack" style="gap:8px"><a class="stack" style="gap:4px;text-decoration:none;color:inherit" href="#pedido-${o.id}">
      <div class="row between"><b class="num">${o.code}</b>${statusPill(o)}</div>
      <span class="small">${esc(storeById(o.storeId).name)}</span><span class="small muted ellipsis">${o.items.map(i => `${i.qty}× ${esc(i.name)}`).join(', ')}</span>
      <span class="small muted num">${dateShort(o.createdAt)} ${time(o.createdAt)} · ${brl(o.total)}${o.ret ? ` · ${RETURN_TXT[o.ret.status]}` : ''}</span></a>
      ${['entregue', 'recusado'].includes(o.status) ? `<button class="btn sm ghost" style="align-self:flex-start" data-act="rebuy" data-id="${o.id}">Comprar de novo</button>` : ''}</div>`).join('')
    : `<div class="empty"><h3>Nenhum pedido ainda</h3><a class="btn primary" href="#inicio">Buscar peças</a></div>`}
  </div>`;
};
function etaText(o, short) {
  if (o.status === 'entregue') return o.deliveryMode === 'retirada' ? 'Retirado' : o.late ? 'Entregue com atraso' : 'Entregue no prazo';
  if (o.status === 'recusado') return '—';
  if (o.status === 'novo') { const left = Math.max(0, Math.ceil((o.createdAt + CONFIG.ACCEPT_MIN * 60000 - now()) / 1000)); const mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; return short ? mm : `Loja responde em ${mm}`; }
  if (o.deliveryMode === 'retirada') return o.status === 'pronto_retirada' ? 'Pode buscar' : 'Separando';
  const left = Math.round((o.createdAt + o.promisedMin * 60000 - now()) / 60000);
  return left >= 0 ? `${left} min` : `${-left} min de atraso`;
}
/* posição do motoboy para o mapa do cliente (simulada pelo tempo desde a retirada) */
function courierPos(o) {
  const s = storeById(o.storeId), c = o.courierId && userById(o.courierId);
  if (o.status === 'em_rota') { const t0 = (o.history.find(h => h.s === 'em_rota') || {}).t || now(); const k = Math.min(0.9, (now() - t0) / (Math.max(8, o.dist * 4) * 60000)); return { lat: s.lat + (o.address.lat - s.lat) * k, lng: s.lng + (o.address.lng - s.lng) * k }; }
  return c && c.lat ? c : s;
}
VIEWS.pedido = (id, u) => {
  const o = DB.orders.find(x => x.id === id);
  if (!o || (o.buyerId !== u.id && u.role !== 'admin')) return `<div class="view"><div class="empty"><h3>Pedido não encontrado</h3><a class="btn" href="#pedidos">Meus pedidos</a></div></div>`;
  const s = storeById(o.storeId), courier = o.courierId && userById(o.courierId);
  const pickup = o.deliveryMode === 'retirada';
  const at = st => (o.history.find(h => h.s === st) || {}).t;
  const paid = o.status !== 'aguardando_pagamento';
  if (!paid) return { html: `<div class="view stack lg">
    ${backBtn('pedidos', 'Pedidos')}
    <div class="pagehead"><div class="row between"><h1 class="num">${o.code}</h1>${statusPill(o)}</div><p class="muted">${esc(s.name)}</p></div>
    ${pixBlock(o)}
    <div class="card stack" style="gap:4px">${o.items.map(i => `<div class="kv"><span>${i.qty}× ${esc(i.name)}</span><span class="num">${brl(i.unit * i.qty)}</span></div>`).join('')}
      <div class="kv"><span>${pickup ? 'Retirada' : 'Entrega'}</span><span class="num">${o.deliveryFee ? brl(o.deliveryFee) : 'Grátis'}</span></div><div class="kv total"><span>Total</span><span class="num">${brl(o.total)}</span></div></div>
  </div>` };
  const steps = pickup ? [
    ['Pagamento aprovado', true, o.createdAt], ['Loja aceitou e está separando', !!at('preparando'), at('preparando')],
    ['Pronto para retirar', !!at('pronto_retirada'), at('pronto_retirada')], ['Retirado', o.status === 'entregue', o.deliveredAt]
  ] : [
    ['Pagamento aprovado', true, o.createdAt], ['Loja aceitou e separou', !!at('preparando'), at('preparando')],
    [o.deliveryMode === 'partz' ? 'Motoboy Partz a caminho' : 'Saiu com o motoboy da loja', !!at('em_rota'), at('em_rota')], ['Entregue', o.status === 'entregue', o.deliveredAt]
  ];
  const nowIdx = steps.findIndex(x => !x[1]);
  const live = ['motoboy_a_caminho', 'em_rota'].includes(o.status) && o.deliveryMode !== 'retirada';
  const canReturn = o.status === 'entregue' && !o.ret && now() - (o.deliveredAt || 0) < CONFIG.RETURN_DAYS * DAY;
  const review = DB.reviews.find(r => r.orderId === o.id);
  return { html: `<div class="view stack lg">
    ${backBtn('pedidos', 'Pedidos')}
    <div class="pagehead"><div class="row between"><h1 class="num">${o.code}</h1>${statusPill(o)}</div><p class="muted">${esc(s.name)}</p></div>
    ${o.status === 'recusado' ? `<div class="banner bad">${ico('warn')}<div>${o.reason === 'sem_resposta' ? `A loja não respondeu em ${CONFIG.ACCEPT_MIN} minutos e o pedido foi cancelado.` : 'A loja não conseguiu atender.'} O valor de ${brl(o.total)} volta para você (estorno simulado).<br><a class="link" href="#produto-${(o.items[0] || {}).pid}">Ver a peça em outras lojas</a></div></div>` : `
    <div class="card row between"><div><p class="label">${o.status === 'novo' ? 'A loja confirma em' : pickup ? 'Retirada' : 'Previsão'}</p><p class="eta num" data-eta="${o.id}" data-short="1">${etaText(o, true)}</p></div>${pickup ? '<span class="pill neutral">Retirar na loja</span>' : tierBadge(o.tier)}</div>
    ${o.status !== 'entregue' ? `<div class="codebox"><span class="small">${pickup ? 'Mostre no balcão' : 'Fale para quem entregar'}</span><b class="num" aria-label="Código ${o.deliveryCode.split('').join(' ')}">${o.deliveryCode}</b><span class="tiny muted">Código de ${pickup ? 'retirada' : 'entrega'}. Só passe na hora de receber.</span></div>` : ''}
    ${live ? `${trackMap(o, courierPos(o))}<p class="small muted"><b>L</b> loja · <b>M</b> motoboy · <b>C</b> você</p>` : ''}
    <div class="card timeline">${steps.map((st, i) => `<div class="step ${st[1] ? 'done' : i === nowIdx ? 'now' : ''}"><span class="dot">${st[1] ? ico('check') : ''}</span><div><b>${st[0]}</b>${st[2] && st[1] ? `<br><span class="small muted num">${time(st[2])}</span>` : ''}</div></div>`).join('')}</div>`}
    ${pickup && o.status !== 'entregue' && o.status !== 'recusado' ? `<div class="card stack" style="gap:6px"><p class="label">Onde retirar</p><b>${esc(s.name)}</b><p class="small">${esc(s.address)}</p><a class="btn ghost sm" href="https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}" target="_blank" rel="noopener">${ico('map')} Como chegar</a></div>` : ''}
    ${courier ? `<div class="card row"><span class="avatar">${initials(courier.name)}</span><div class="grow"><b>${esc(courier.name)}</b><br><span class="small muted">Motoboy Partz</span></div>${plateTag(courier.bikePlate)}</div>` : ''}
    <div class="grid2"><a class="btn ghost sm" href="${waLink(s.whatsapp, `Olá! Sobre o pedido ${o.code} no Partz.`)}" target="_blank" rel="noopener">${ico('chat')} Falar com a loja</a>
      ${courier && courier.whatsapp && o.status !== 'entregue' ? `<a class="btn ghost sm" href="${waLink(courier.whatsapp, `Olá! Sou do pedido ${o.code} no Partz.`)}" target="_blank" rel="noopener">${ico('chat')} Falar com motoboy</a>` : `<button class="btn ghost sm" data-act="rebuy" data-id="${o.id}">Comprar de novo</button>`}</div>
    <div class="card stack" style="gap:4px">${o.items.map(i => `<div class="kv"><span>${i.qty}× ${esc(i.name)}</span><span class="num">${brl(i.unit * i.qty)}</span></div>`).join('')}
      <div class="kv"><span>${pickup ? 'Retirada' : 'Entrega'}</span><span class="num">${o.deliveryFee ? brl(o.deliveryFee) : 'Grátis'}</span></div><div class="kv total"><span>Total</span><span class="num">${brl(o.total)}</span></div></div>
    ${o.ret ? `<div class="banner ${['negada'].includes(o.ret.status) ? 'bad' : 'info'}">${ico('info')}<div><b>${RETURN_TXT[o.ret.status]}</b><br><span class="small">Motivo: ${esc(o.ret.reason)}${o.ret.note ? ` · ${esc(o.ret.note)}` : ''}</span></div></div>` : ''}
    ${canReturn ? `<button class="btn ghost block" data-act="return-open" data-id="${o.id}">Peça não serviu? Pedir troca</button>` : ''}
    ${o.status === 'entregue' && !o.rated ? `<div class="card stack" style="align-items:center;text-align:center"><h3>Como foi com a ${esc(s.name)}?</h3><div class="stars-input">${[1, 2, 3, 4, 5].map(n => `<button data-act="rate" data-id="${o.id}" data-n="${n}" aria-label="${n} estrelas">★</button>`).join('')}</div></div>` : ''}
    ${o.status === 'entregue' && o.rated && !review ? `<div class="card stack"><p><span class="stars">${'★'.repeat(o.rated)}</span> Quer contar como foi? (opcional)</p><textarea class="input" id="rv-text" maxlength="240" placeholder="Ex.: peça certa, chegou rapidinho"></textarea><div class="grid2"><button class="btn ghost" data-act="review-send" data-id="${o.id}" data-skip="1">Pular</button><button class="btn primary" data-act="review-send" data-id="${o.id}">Enviar</button></div></div>` : ''}
    ${review ? `<p class="muted small" style="text-align:center">Você avaliou com ${review.n} estrela(s)${review.text ? `: “${esc(review.text)}”` : ''}. Obrigado!</p>` : ''}
  </div>` };
};
function trackMap(o, cpos) {
  const s = storeById(o.storeId);
  return routeMap([[s, 'var(--accent)', 'L'], [o.address, 'var(--good)', 'C'], [cpos, 'var(--ink)', 'M']], [[s, o.address, 'var(--rapido)', false]], 'Mapa: loja, motoboy e você');
}

/* ---------- Painel do lojista ---------- */
VIEWS.loja = (_, u) => {
  const s = myStore(); if (!s) return `<div class="view"><div class="empty"><h3>Loja não encontrada</h3></div></div>`;
  const tab = ui.lojaTab;
  const orders = DB.orders.filter(o => o.storeId === s.id);
  const nNew = orders.filter(o => o.status === 'novo' || (o.status === 'aguardando_pagamento' && o.buyerSaidPaid) || (o.ret && o.ret.status === 'solicitada')).length;
  const nReq = openRequestsFor(s).filter(r => !r.replies.some(x => x.storeId === s.id)).length;
  const tabs = [['pedidos', 'Pedidos', nNew], ['cotacoes', 'Cotações', nReq], ['produtos', 'Produtos'], ['destaque', 'Patrocinado'], ['videos', 'Vídeos'], ['loja', 'Loja e taxas']];
  const body = { pedidos: lojaPedidos, cotacoes: lojaCotacoes, produtos: lojaProdutos, destaque: lojaDestaque, videos: lojaVideos, loja: lojaConfig }[tab](s, orders);
  const open = storeIsOpen(s);
  return { keepScroll: true, html: `<div class="view">
    ${!s.approved ? `<div class="banner warn" style="margin-bottom:14px">${ico('info')}<div><b>Loja em aprovação.</b> Seus produtos aparecem na busca depois da aprovação. <a class="link" href="#aguardando">Pedir no WhatsApp</a></div></div>` : ''}
    <div class="row between" style="margin-bottom:4px"><h1>${esc(s.name)}</h1><button class="btn sm ${open ? 'good' : 'ghost'}" data-act="store-open" aria-pressed="${s.open}">${open ? 'Aberta' : s.open ? 'Fora do horário' : 'Fechada'}</button></div>
    <p class="small muted" style="margin-bottom:6px">${stars(s)} · ${s.ratingCount} avaliações · ${esc(hoursText(s))}</p>
    <nav class="tabs" role="tablist">${tabs.map(([k, l, n]) => `<button role="tab" aria-selected="${tab === k}" class="${tab === k ? 'on' : ''}" data-act="loja-tab" data-tab="${k}">${l}${n ? `<span class="count">${n}</span>` : ''}</button>`).join('')}</nav>
    ${body}</div>` };
};
function lojaPedidos(s, orders) {
  const active = orders.filter(o => !['entregue', 'recusado'].includes(o.status)).sort((a, b) => (a.status === 'novo' ? -1 : 0) - (b.status === 'novo' ? -1 : 0) || a.createdAt - b.createdAt);
  const rets = orders.filter(o => o.ret && ['solicitada', 'aprovada', 'recebida'].includes(o.ret.status));
  const done = orders.filter(o => ['entregue', 'recusado'].includes(o.status)).sort((a, b) => b.createdAt - a.createdAt).slice(0, 10);
  return `<div class="stack">
    ${pushBanner('Ative os avisos para saber do pedido novo mesmo com o app fechado.')}
    <button class="btn ghost sm" style="align-self:flex-start" data-act="test-sound">${ico('sound')} Testar som de pedido</button>
    ${active.length ? active.map(o => lojaOrderCard(o, s)).join('') : `<div class="empty"><h3>Sem pedidos em andamento</h3><p>Quando um pedido chegar, a tela toda avisa com som até você aceitar.</p></div>`}
    ${rets.length ? `<p class="label" style="margin-top:8px">Trocas e devoluções</p>${rets.map(o => lojaReturnCard(o)).join('')}` : ''}
    ${done.length ? `<p class="label" style="margin-top:8px">Finalizados</p>${done.map(o => `<div class="card flat row between"><div><b class="num">${o.code}</b> <span class="small muted">${esc(o.buyerName)}</span><br><span class="small muted num">${dateShort(o.createdAt)} · ${brl(o.subtotal)}${o.late ? ' · atrasou' : ''}${o.ret ? ' · ' + RETURN_TXT[o.ret.status] : ''}</span></div>${statusPill(o)}</div>`).join('')}` : ''}
  </div>`;
}
function lojaOrderCard(o, s) {
  const courier = o.courierId && userById(o.courierId);
  const pickup = o.deliveryMode === 'retirada';
  const actions = {
    novo: `<div class="grid2"><button class="btn danger xl" data-act="order-refuse" data-id="${o.id}">Recusar</button><button class="btn primary xl" data-act="order-accept" data-id="${o.id}">Aceitar</button></div>`,
    preparando: pickup ? `<button class="btn primary block xl" data-act="order-pickup-ready" data-id="${o.id}">${ico('check')} Pronto para retirar</button>`
      : o.deliveryMode === 'partz' ? `<button class="btn primary block xl" data-act="order-ready" data-id="${o.id}">${ico('bike')} Pronto · chamar motoboy</button>` : `<button class="btn primary block xl" data-act="order-out" data-id="${o.id}">${ico('bike')} Saiu com nosso motoboy</button>`,
    pronto_retirada: `<button class="btn good block xl" data-act="code-ask" data-id="${o.id}" data-kind="retirada">${ico('check')} Cliente retirou</button>`,
    aguardando_pagamento: o.payDirect ? (o.buyerSaidPaid
        ? `<div class="banner warn">${ico('pix')}<div class="small">O cliente disse que pagou às <b>${time(o.buyerSaidPaid)}</b>. Confira se caiu <b class="num">${brl(o.total)}</b> no seu PIX.</div></div><button class="btn primary block xl" data-act="store-paid" data-id="${o.id}">${ico('check')} Recebi o PIX · aceitar pedido</button>`
        : `<p class="small muted">Esperando o cliente pagar <b class="num">${brl(o.total)}</b> no seu PIX${(storeById(o.storeId) || {}).pixKey ? '' : '. <b>Cadastre sua chave PIX em "Loja e taxas"</b> para o cliente pagar mais rápido'}.</p>`)
      : `<p class="small muted">Esperando o pagamento do cliente.</p>`,
    aguardando_motoboy: `<p class="small muted">Procurando motoboy parceiro num raio de ${CONFIG.COURIER_RADIUS_KM} km…</p>`,
    motoboy_a_caminho: `<p class="small">Motoboy <b>${esc(courier ? courier.name : '')}</b> indo buscar. ${plateTag(courier && courier.bikePlate)}</p>`,
    em_rota: o.deliveryMode === 'propria' ? `<button class="btn good block xl" data-act="code-ask" data-id="${o.id}" data-kind="entrega">${ico('check')} Confirmar entrega</button>` : `<p class="small">Com o motoboy ${esc(courier ? courier.name : '')}, a caminho do cliente.</p>`
  }[o.status] || '';
  return `<div class="card order st-${o.status} stack" style="gap:8px">
    <div class="row between"><b class="num" style="font-size:1.25rem">${o.code}</b>${statusPill(o)}</div>
    <div class="row between small"><span>${esc(o.buyerName)} ${o.buyerRole === 'mecanico' ? '<span class="pill good">Mecânico</span>' : ''}</span><span class="muted num">${time(o.createdAt)} · <b data-eta="${o.id}">${etaText(o)}</b></span></div>
    <div class="stack" style="gap:2px">${o.items.map(i => `<div class="kv" style="padding:2px 0"><span><b>${i.qty}×</b> ${esc(i.name)}</span><span class="num">${brl(i.unit * i.qty)}</span></div>`).join('')}</div>
    <div class="small muted">${pickup ? `${ico('store')} Cliente vem retirar na loja` : `${ico('pin')} ${esc(o.address.label)}${o.address.comp ? ', ' + esc(o.address.comp) : ''} · ${fmtKm(o.dist)}`}</div>
    <div class="row between small wrap"><span>${pickup ? 'Retirada' : o.deliveryMode === 'partz' ? 'Entrega Partz' : 'Entrega própria'} ${pickup ? '' : tierBadge(o.tier)}</span><span class="num">Você recebe <b>${brl(o.subtotal - o.fee)}</b></span></div>
    ${actions}
    ${o.status !== 'novo' ? `<button class="link small" style="align-self:flex-start" data-act="label" data-id="${o.id}">Imprimir etiqueta do pacote</button>` : ''}
  </div>`;
}
function lojaReturnCard(o) {
  const r = o.ret;
  const act = {
    solicitada: `<div class="grid2"><button class="btn danger" data-act="ret" data-id="${o.id}" data-st="negada">Negar</button><button class="btn primary" data-act="ret" data-id="${o.id}" data-st="aprovada">Aprovar troca</button></div>`,
    aprovada: `<button class="btn primary block" data-act="ret" data-id="${o.id}" data-st="recebida">Peça chegou de volta na loja</button>`,
    recebida: `<div class="grid2"><button class="btn ghost" data-act="ret" data-id="${o.id}" data-st="reembolsado">Devolver dinheiro</button><button class="btn primary" data-act="ret" data-id="${o.id}" data-st="trocado">Mandar a peça certa</button></div>`
  }[r.status];
  return `<div class="card stack" style="gap:8px;border-left:5px solid var(--warn)"><div class="row between"><b class="num">${o.code}</b><span class="pill warn">${RETURN_TXT[r.status]}</span></div>
    <p class="small"><b>${esc(o.buyerName)}</b> · ${o.items.map(i => esc(i.name)).join(', ')}</p>
    <p class="small">Motivo: <b>${esc(r.reason)}</b>${r.note ? ` · “${esc(r.note)}”` : ''}</p>
    ${r.photo ? `<img src="${esc(r.photo)}" alt="Foto enviada pelo cliente" style="border-radius:10px;max-height:180px;object-fit:cover">` : ''}
    ${act}</div>`;
}
/* ---------- Cotações por foto ---------- */
function openRequestsFor(s) { return DB.requests.filter(r => r.status === 'aberta' && km(s, r.address) <= CONFIG.REQUEST_RADIUS_KM); }
function lojaCotacoes(s) {
  const reqs = openRequestsFor(s).sort((a, b) => b.createdAt - a.createdAt);
  return `<div class="stack">
    <p class="small muted">Clientes perto da loja que não sabem o nome da peça mandam foto. Responda com preço e prazo: a cotação mais rápida costuma vender.</p>
    ${reqs.length ? reqs.map(r => { const mine = r.replies.find(x => x.storeId === s.id); return `<div class="card stack" style="gap:10px">
      <div class="row between"><b>${esc(r.buyerName)}</b><span class="small muted num">${time(r.createdAt)} · ${fmtKm(km(s, r.address))}</span></div>
      ${r.photo ? `<img src="${esc(r.photo)}" alt="Foto da peça" style="border-radius:10px;max-height:220px;object-fit:cover">` : ''}
      <p>${esc(r.text || 'Sem descrição')}</p>
      ${r.car ? `<p class="small row" style="gap:6px">${vehIcon(r.car)}<b>${esc(r.car.type || 'Carro')} · ${esc(carName(r.car))}</b></p>` : ''}
      <p class="small muted">${r.replies.length} loja(s) já responderam.</p>
      ${mine ? `<div class="banner good">${ico('check')}<div class="small">Você respondeu: <b>${esc(mine.name)}</b> por <b>${brl(mine.price)}</b>.</div></div>`
      : `<form class="stack" style="gap:8px" data-form="reply" data-id="${r.id}">
          <div class="field"><span>Do seu catálogo (opcional)</span>${combo({ id: 'rp-' + r.id, name: 'pid', kind: 'product', placeholder: 'Escolher peça cadastrada' })}</div>
          <label class="field"><span>Nome da peça</span><input class="input" name="name" id="rn-${r.id}" placeholder="Ex.: Capa do retrovisor esquerdo"></label>
          <div class="grid2"><label class="field"><span>Preço</span><input class="input num" name="price" id="rpr-${r.id}" inputmode="decimal" placeholder="0,00"></label>
          <label class="field"><span>Prazo</span><select class="input" name="tier" id="rt-${r.id}">${TIER_ORDER.map(t => `<option value="${t}" ${t === 'turbo' && s.turboLost ? 'disabled' : ''}>${TIERS[t].eta}</option>`).join('')}</select></label></div>
          <p class="err-msg" role="alert"></p>
          <button class="btn primary block" type="submit">Responder ao cliente</button></form>`}
    </div>`; }).join('') : `<div class="empty"><h3>Nenhuma cotação aberta</h3><p>Quando alguém perto mandar foto de uma peça, aparece aqui.</p></div>`}
  </div>`;
}
function lojaProdutos(s) {
  const prods = DB.products.filter(p => p.storeId === s.id);
  const sp = RULES.sponsorStatus(s);
  const q = normTxt(ui.prodFilter || '');
  const shown = q ? prods.filter(p => normTxt(p.name).includes(q)) : prods;
  return `<div class="stack">
    <div class="grid2"><a class="btn primary" href="#loja-produto-novo">${ico('plus')} Cadastrar</a><button class="btn ghost" data-act="import-open">Importar planilha</button></div>
    ${s.turboLost ? `<div class="banner bad">${ico('warn')}<div><b>Selo TURBO perdido.</b> Foram ${s.turboLate} atrasos em entregas de 30 min. Seus produtos TURBO aparecem como RÁPIDO.</div></div>` : ''}
    ${prods.length > 4 ? `<label class="searchbox" style="border:1.5px solid var(--line)">${ico('search')}<input id="prod-filter" type="search" placeholder="Procurar no meu catálogo" value="${esc(ui.prodFilter || '')}" data-act-input="prodfilter"></label>` : ''}
    <p class="small muted">Toque em “Estoque” para marcar sim ou não sem abrir a peça.</p>
    <div class="stack" id="prod-list">${shown.length ? shown.map(p => `<div class="card row" style="align-items:flex-start">
      <a href="#loja-produto-${p.id}" style="width:64px;flex:none">${photo(p)}</a>
      <a class="grow stack" style="gap:4px;text-decoration:none;color:inherit;min-width:0" href="#loja-produto-${p.id}"><b style="line-height:1.25">${esc(p.name)}</b>
        <div class="row wrap" style="gap:6px">${tierBadge(RULES.effectiveTier(p, s))}${p.sponsored ? `<span class="tag">${sp.eligible ? 'Patrocinado' : 'Patrocinado (pausado)'}</span>` : ''}</div>
        <span class="small num">Mecânico <b>${brl(p.priceMec)}</b> · Cliente <b>${brl(p.priceCli)}</b></span></a>
      <button class="stockbtn ${p.inStock ? 'on' : ''}" data-act="stock-toggle" data-id="${p.id}" aria-pressed="${p.inStock}"><span class="tiny">Estoque</span><b>${p.inStock ? 'Sim' : 'Não'}</b></button></div>`).join('')
    : `<div class="empty"><h3>${prods.length ? 'Nada com esse nome' : 'Nenhuma peça cadastrada'}</h3><p>${prods.length ? '' : 'Cadastre a primeira ou importe uma planilha com várias de uma vez.'}</p></div>`}</div>
  </div>`;
}
/* ---------- Patrocinado: a loja paga para aparecer em 1º (loja inteira ou um produto, por região, categoria e tempo) ---------- */
const AD_REACH = [['bairro', 'No bairro', 3, 1], ['regiao', 'Na região', 8, 1.6], ['cidade', 'Na cidade toda', 30, 2.5]];
const AD_DAYS = [[1, 0], [7, 0.1], [15, 0.2], [30, 0.3]];
const adReach = k => AD_REACH.find(r => r[0] === k) || AD_REACH[0];
/** Preço do patrocínio (o servidor usa a mesma conta em server/lib/pricing.js). */
function adPrice({ kind, reach, cat, days }) {
  const base = kind === 'produto' ? CONFIG.ADS_PRODUCT_DAY : CONFIG.ADS_STORE_DAY;
  const disc = (AD_DAYS.find(d => d[0] === +days) || [0, 0])[1];
  const perDay = base * adReach(reach)[3] * (kind === 'loja' && cat ? 0.6 : 1);
  return { perDay: round2(perDay * (1 - disc)), total: round2(perDay * +days * (1 - disc)), disc };
}
const adLive = (a, t = now()) => a.status === 'ativo' && a.startAt <= t && t < a.endAt;
/** O produto está patrocinado para quem está neste endereço? */
function adFor(p, s, where = ui.address) {
  return (DB.ads || []).find(a => adLive(a) && a.storeId === s.id && (a.kind === 'produto' ? a.productId === p.id : (!a.cat || a.cat === p.cat)) && km(where, s) <= adReach(a.reach)[2]);
}
const AD_STATUS = { pendente: ['warn', 'Aguardando pagamento'], ativo: ['good', 'No ar'], fim: ['neutral', 'Encerrado'], recusado: ['bad', 'Recusado'] };
const adState = a => (a.status === 'ativo' && now() >= a.endAt ? 'fim' : a.status);
const adWhat = a => a.kind === 'produto' ? ((productById(a.productId) || {}).name || 'Produto') : `Loja inteira${a.cat ? ' · ' + a.cat : ''}`;
function lojaDestaque(s) {
  const sp = RULES.sponsorStatus(s), prods = DB.products.filter(p => p.storeId === s.id && !p.hidden);
  const a = ui.ad = ui.ad || { kind: 'produto', productId: (prods[0] || {}).id || '', reach: 'bairro', cat: '', days: 7 };
  const price = adPrice(a), mine = (DB.ads || []).filter(x => x.storeId === s.id).sort((x, y) => y.createdAt - x.createdAt);
  const opt = (key, val, label, sub = '') => `<button class="chip ${String(a[key]) === String(val) ? 'on' : ''}" data-act="ad-set" data-k="${key}" data-v="${esc(val)}" aria-pressed="${String(a[key]) === String(val)}">${label}${sub ? `<span class="tiny muted" style="display:block">${sub}</span>` : ''}</button>`;
  const cats = [...new Set(prods.map(p => p.cat))];
  return `<div class="stack lg">
    <div class="card stack" style="gap:6px"><h2>Apareça em 1º na busca</h2>
      <p class="small">Quem procura peça perto de você vê o seu anúncio <b>antes de todo mundo</b>, com a etiqueta “Patrocinado”. Você escolhe o que destacar, onde e por quanto tempo.</p>
      ${sp.ok ? '' : `<div class="banner warn">${ico('warn')}<div class="small"><b>Destaque pausado:</b> ${esc(sp.reason)}. Volta sozinho quando a regra for atendida.</div></div>`}</div>
    <div class="card stack">
      <p class="label">1. O que destacar</p>
      <div class="row wrap" style="gap:6px">${opt('kind', 'produto', 'Um produto', `a partir de ${brl(CONFIG.ADS_PRODUCT_DAY)}/dia`)}${opt('kind', 'loja', 'A loja inteira', `a partir de ${brl(CONFIG.ADS_STORE_DAY)}/dia`)}</div>
      ${a.kind === 'produto' ? (prods.length ? `<select class="input" data-act-change="ad-product" aria-label="Produto">${prods.map(p => `<option value="${p.id}" ${p.id === a.productId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : '<p class="small muted">Cadastre um produto primeiro.</p>')
      : `<p class="small muted">Todos os seus produtos sobem para o topo. Quer gastar menos? Escolha uma categoria só:</p><div class="row wrap" style="gap:6px">${opt('cat', '', 'Todas')}${cats.map(c => opt('cat', c, esc(c))).join('')}</div>`}
      <p class="label">2. Onde aparecer</p>
      <div class="row wrap" style="gap:6px">${AD_REACH.map(r => opt('reach', r[0], r[1], `até ${r[2]} km da loja`)).join('')}</div>
      <p class="label">3. Por quanto tempo</p>
      <div class="row wrap" style="gap:6px">${AD_DAYS.map(([d, x]) => opt('days', d, `${d} dia${d > 1 ? 's' : ''}`, x ? `${Math.round(x * 100)}% off` : '')).join('')}</div>
      <div class="kv total"><span>Total</span><span class="num">${brl(price.total)}</span></div>
      <p class="small muted" style="text-align:right">${brl(price.perDay)} por dia${price.disc ? ` · desconto de ${Math.round(price.disc * 100)}%` : ''}</p>
      <button class="btn primary block xl" data-act="ad-buy" ${a.kind === 'produto' && !a.productId ? 'disabled' : ''}>${ico('zap')} Patrocinar por ${brl(price.total)}</button>
      <p class="small muted">Começa assim que o pagamento for confirmado. Pago à parte da taxa sobre as vendas.</p>
    </div>
    ${mine.length ? `<section class="stack" style="gap:8px"><p class="label">Seus patrocínios</p>${mine.map(x => { const st = adState(x), [c, l] = AD_STATUS[st] || AD_STATUS.pendente; return `<div class="card flat stack" style="gap:4px"><div class="row between"><b>${esc(adWhat(x))}</b><span class="pill ${c}">${l}</span></div>
      <span class="small muted">${adReach(x.reach)[1]} · ${x.days} dia(s) · ${brl(x.value)}${st === 'ativo' ? ` · até ${dateShort(x.endAt)}` : ''}</span>
      ${st === 'pendente' ? `<div class="row" style="gap:8px">${ONLINE && cloud && cloud.hasApi && PAY.asaasOn ? `<button class="btn sm primary" data-act="ad-pay" data-id="${x.id}">${ico('pix')} Pagar</button>` : `<a class="btn sm good" href="${waLink(CONFIG.PARTZ_WHATSAPP, adMsg(x, s))}" target="_blank" rel="noopener">${ico('chat')} Pagar pelo WhatsApp</a>`}<button class="link small" data-act="ad-cancel" data-id="${x.id}">Cancelar</button></div>` : ''}</div>`; }).join('')}</section>` : ''}
    <div class="card flat stack" style="gap:6px"><p class="label">Regras do destaque</p>
      <p class="small">• Com ${CONFIG.SPONSOR_MIN_REVIEWS} avaliações ou mais, nota abaixo de ${fmtRating(CONFIG.SPONSOR_MIN_RATING)} pausa o destaque.</p>
      <p class="small">• Entrega atrasada nos últimos ${CONFIG.SPONSOR_LATE_WINDOW_DAYS} dias pausa o destaque.</p>
      <p class="small">• Produto sem estoque ou loja fechada não aparece em 1º.</p></div>
  </div>`;
}
const adMsg = (x, s) => `Olá, Partz! Quero patrocinar na loja ${s.name}: ${adWhat(x)}, ${adReach(x.reach)[1].toLowerCase()}, por ${x.days} dia(s). Valor ${brl(x.value)}. Código ${x.id}.`;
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
  const paid = orders.filter(o => !['recusado', 'aguardando_pagamento'].includes(o.status));
  const gross = paid.reduce((a, o) => a + o.subtotal, 0), fees = paid.reduce((a, o) => a + o.fee, 0);
  const spSpent = DB.sponsorBuys.filter(b => b.storeId === s.id).reduce((a, b) => a + b.value, 0);
  const turboLeft = CONFIG.TURBO_MAX_LATE - (s.turboLate || 0);
  const h = s.hours || DEFAULT_HOURS;
  const reviews = DB.reviews.filter(r => r.storeId === s.id).sort((a, b) => b.t - a.t).slice(0, 5);
  const hrow = (k, label) => { const v = h[k]; return `<div class="hours-row"><span>${label}</span>
    <input class="input" type="time" id="h-${k}-a" value="${v ? v[0] : '08:00'}" ${v ? '' : 'disabled'} data-act-change="hours" aria-label="${label}: abre">
    <input class="input" type="time" id="h-${k}-b" value="${v ? v[1] : '18:00'}" ${v ? '' : 'disabled'} data-act-change="hours" aria-label="${label}: fecha">
    <label class="check small"><input type="checkbox" id="h-${k}-off" ${v ? '' : 'checked'} data-act-change="hours"><span>Fechado</span></label></div>`; };
  return `<div class="stack lg">
    <div class="card stack"><p class="label">Horário de funcionamento</p>
      ${hrow('wk', 'Seg a sex')}${hrow('sat', 'Sábado')}${hrow('sun', 'Domingo')}
      <p class="small muted">Fora do horário a loja fecha sozinha na busca. O botão Aberta/Fechada no topo serve para fechar antes, num imprevisto.</p></div>
    ${RULES.inPromo(s) ? `<div class="banner good">${ico('zap')}<div class="small"><b>Sem taxa do Partz até ${dateShort(RULES.promoUntil(s))}.</b> Nos primeiros ${CONFIG.PROMO_DAYS} dias você paga só o custo do pagamento: ${brl(CONFIG.PIX_COST)} por venda no PIX, ${pct(CONFIG.CARD_COST_PCT)} + ${brl(CONFIG.CARD_COST_FIXED)} no cartão.</div></div>`
      : !s.approved ? `<div class="banner info">${ico('zap')}<div class="small">Quando a loja for aprovada, você ganha <b>${CONFIG.PROMO_DAYS} dias sem taxa do Partz</b>: paga só o custo do PIX ou do cartão.</div></div>` : ''}
    <div class="card stack"><p class="label">Como você entrega?</p>
      <div class="seg" role="radiogroup" style="grid-auto-flow:row">
        <label><input type="radio" name="dmode" value="propria" ${s.deliveryMode === 'propria' ? 'checked' : ''} data-act-change="dmode"><span><b>Entrega própria</b><span class="small muted">Seu motoboy ou retirada no balcão · taxa Partz ${pct(CONFIG.FEE_OWN)} no PIX, ${pct(CONFIG.FEE_OWN + CONFIG.CARD_EXTRA)} no cartão</span></span></label>
        <label><input type="radio" name="dmode" value="partz" ${s.deliveryMode === 'partz' ? 'checked' : ''} data-act-change="dmode"><span><b>Entrega pelo Partz</b><span class="small muted">Motoboy parceiro · taxa Partz ${pct(CONFIG.FEE_PARTZ)} no PIX, ${pct(CONFIG.FEE_PARTZ + CONFIG.CARD_EXTRA)} no cartão + entrega paga pelo cliente</span></span></label>
      </div>
      <p class="small muted">Vale para os próximos pedidos. Na entrega pelo Partz o cliente paga ${brl(CONFIG.DELIVERY_BASE)} + ${brl(CONFIG.DELIVERY_PER_KM)} por km. O cliente também pode escolher retirar na loja.</p></div>
    ${s.deliveryMode === 'partz' ? '' : deliverySettings(s)}
    <div class="card stack"><p class="label">Selo TURBO (30 min)</p>
      ${s.turboLost ? `<p><span class="pill bad">Perdido</span> ${s.turboLate} atrasos em entregas TURBO.</p><p class="small muted">Fale com o Partz para revisar.</p>`
      : `<p><span class="pill good">Ativo</span> ${s.turboLate || 0} de ${CONFIG.TURBO_MAX_LATE} atrasos.</p><p class="small muted">${turboLeft === 1 ? '<b>Atenção:</b> mais 1 atraso e a loja perde o TURBO.' : `Se atrasar ${CONFIG.TURBO_MAX_LATE} vezes uma entrega prometida em 30 min, a loja perde o selo automaticamente.`}</p>`}</div>
    ${(() => { const u = me(); return `<a class="wcard" href="#carteira"><span class="wic">${ico('pix')}</span><span class="grow"><span class="small muted">Carteira · disponível para sacar</span><br><b class="num">${brl(ledger(u).available)}</b></span><span class="small" style="color:var(--rapido);font-weight:700">Ver ${ico('chev')}</span></a>`; })()}
    ${ONLINE && PAY.mp ? `<div class="card stack" id="mp-card"><p class="label">Receber pelo app (Mercado Pago)</p>
      ${s.mpConnected ? `<p><span class="pill good">${ico('check')} Conectado</span></p><p class="small muted">Os clientes pagam no app (PIX ou cartão) e o dinheiro cai na <b>sua conta Mercado Pago</b>, já sem a taxa do Partz. Saldo e saque ficam no app do Mercado Pago.</p><button class="link small" style="align-self:flex-start" data-act="mp-connect">Conectar outra conta</button>`
      : `<p class="small">Conecte a conta Mercado Pago da loja para o cliente pagar <b>PIX ou cartão dentro do app</b>. O dinheiro cai direto na sua conta, e a taxa do Partz sai sozinha.</p>${s.approved ? `<button class="btn primary block" data-act="mp-connect">Conectar Mercado Pago</button>` : '<p class="small"><b>Disponível depois da aprovação da loja.</b></p>'}`}</div>` : ''}
    ${ONLINE ? (() => { const owe = feesOwed(DB.orders.filter(o => o.storeId === s.id)); return `<div class="card stack"><p class="label">PIX para receber dos clientes</p>
      <p class="small muted">Enquanto o pagamento automático não está ligado, o cliente paga direto para você nesta chave e você confirma no pedido.</p>
      <div class="grid-own" style="grid-template-columns:1fr auto"><input class="input" id="store-pix" value="${esc(s.pixKey || '')}" placeholder="CNPJ, celular, e-mail ou chave aleatória" autocomplete="off"><button class="btn sm" data-act="store-pix-save">Salvar</button></div>
      ${owe.total ? `<div class="banner warn">${ico('info')}<div class="small">Taxa do Partz a pagar: <b class="num">${brl(owe.total)}</b> (${owe.n} pedido${owe.n > 1 ? 's' : ''} pago${owe.n > 1 ? 's' : ''} direto para você).<br><a class="link" href="${waLink(CONFIG.PARTZ_WHATSAPP, `Olá, Partz! Quero acertar as taxas da loja ${s.name}: ${brl(owe.total)}.`)}" target="_blank" rel="noopener">Acertar com o Partz</a></div></div>` : ''}</div>`; })() : ''}
    <div class="card stack"><p class="label">Financeiro</p>
      <div class="stats"><div class="stat"><span class="small muted">Vendas</span><b class="num">${brl(gross)}</b></div><div class="stat"><span class="small muted">Taxa Partz</span><b class="num">${brl(fees)}</b></div>
      <div class="stat"><span class="small muted">Você recebe</span><b class="num" style="color:var(--good)">${brl(gross - fees)}</b></div><div class="stat"><span class="small muted">Patrocinado</span><b class="num">${brl(spSpent)}</b></div></div></div>
    <div class="card stack" style="gap:8px"><p class="label">O que os clientes dizem</p>${reviews.length ? reviews.map(r => `<div class="review"><span class="stars">${'★'.repeat(r.n)}${'☆'.repeat(5 - r.n)}</span> <span class="small">${r.text ? '“' + esc(r.text) + '”' : '<span class="muted">sem comentário</span>'}</span><br><span class="tiny muted">${esc(r.name)} · ${dateShort(r.t)}</span></div>`).join('') : '<p class="small muted">Ainda sem avaliações.</p>'}</div>
    <div class="card flat stack" style="gap:4px"><p class="label">Dados da loja</p><p>${esc(s.cnpj)}</p><p>${esc(s.address)}</p><p>${esc(s.whatsapp)}</p></div>
  </div>`;
}

/* ---------- Cadastro de produto ---------- */
const compatRow = (c = {}) => { const r = uid('c'); return `<div class="compat-row">
  <select class="input ctype" name="c_type" id="${r}t" aria-label="Tipo de veículo">${VTYPES.map(x => `<option ${(c.type || 'Carro') === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
  ${combo({ id: r + 'b', name: 'c_brand', value: c.brand || '', kind: 'brand', vtype: r + 't', placeholder: 'Marca' })}
  ${combo({ id: r + 'm', name: 'c_model', value: c.model || '', kind: 'model', parent: r + 'b', vtype: r + 't', placeholder: 'Modelo' })}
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
        <label class="check"><input type="checkbox" name="universal" id="f-universal" ${v.universal ? 'checked' : ''}><span>Serve em qualquer modelo (acessório, óleo, lâmpada…)</span></label>
        <div class="ftypes" id="f-ftypes"><span class="small muted">Para:</span>${VTYPES.map(t => `<label class="check small"><input type="checkbox" name="ft" value="${t}" ${!v.forTypes || !v.forTypes.length || v.forTypes.includes(t) ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>
        <div class="stack" style="gap:6px" id="compat-list">${(v.compat.length ? v.compat : [{}]).map(compatRow).join('')}</div>
        <button type="button" class="btn ghost sm" style="align-self:flex-start" data-act="compat-add">${ico('plus')} Outro veículo</button></div>
      <div class="grid2">
        <label class="field"><span>Preço para mecânico</span><input class="input num" name="priceMec" id="f-priceMec" inputmode="decimal" required value="${v.priceMec !== '' ? String(v.priceMec).replace('.', ',') : ''}" placeholder="150,00"><small>Só mecânico verificado vê.</small></label>
        <label class="field"><span>Preço para cliente</span><input class="input num" name="priceCli" id="f-priceCli" inputmode="decimal" required value="${v.priceCli !== '' ? String(v.priceCli).replace('.', ',') : ''}" placeholder="190,00"><small>Todo mundo vê.</small></label>
      </div>
      <div class="field"><span>Estoque</span><div class="seg"><label><input type="radio" name="inStock" value="1" ${v.inStock ? 'checked' : ''}><span>Sim</span></label><label><input type="radio" name="inStock" value="0" ${v.inStock ? '' : 'checked'}><span>Não</span></label></div></div>
      <div class="field"><span>Tempo de entrega</span><div class="seg">${TIER_ORDER.map(t => `<label><input type="radio" name="tier" value="${t}" ${v.tier === t ? 'checked' : ''} ${t === 'turbo' && s.turboLost ? 'disabled' : ''}><span><b>${TIERS[t].eta}</b><span class="tiny">${TIERS[t].label}</span></span></label>`).join('')}</div>
        ${s.turboLost ? '<small>TURBO bloqueado: a loja atrasou 3 entregas de 30 min.</small>' : '<small>TURBO: se atrasar 3 vezes, a loja perde o selo.</small>'}</div>
      <input type="hidden" name="sponsored" value="${v.sponsored ? '1' : '0'}">
      <div class="banner info">${ico('zap')}<div class="small">Quer este produto em 1º na busca? Depois de salvar, vá na aba <b>Patrocinado</b> (a partir de ${brl(CONFIG.ADS_PRODUCT_DAY)}/dia).</div></div>
      <p class="err-msg" id="form-err" role="alert"></p>
      <button class="btn primary block" type="submit">${p ? 'Salvar' : 'Publicar peça'}</button>
      ${p ? `<button type="button" class="btn ghost block" data-act="product-dup" data-id="${p.id}">Duplicar peça (para outro carro, por exemplo)</button><button type="button" class="btn danger block" data-act="product-del" data-id="${p.id}">Excluir peça</button>` : ''}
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
  const forTypes = $$('input[name=ft]:checked', form).map(x => x.value);
  if (universal && !forTypes.length) return err('Marque para quais veículos a peça serve: carro, moto, van ou caminhão.');
  const compat = $$('.compat-row', form).map(r => ({ type: r.querySelector('[name=c_type]').value || 'Carro', brand: r.querySelector('[name=c_brand]').value, model: r.querySelector('[name=c_model]').value, from: +r.querySelector('[name=c_from]').value || 1990, to: +r.querySelector('[name=c_to]').value || new Date().getFullYear() + 1 })).filter(c => c.brand && c.model);
  if (!universal && !compat.length) return err('Adicione pelo menos um veículo compatível, ou marque “serve em qualquer veículo”.');
  if (!form.cat.value) return err('Escolha a categoria.');
  const data = { name, cat: form.cat.value, universal, forTypes: universal && forTypes.length < VTYPES.length ? forTypes : null, compat: universal ? [] : compat, priceMec, priceCli, inStock: form.inStock.value === '1', tier: form.tier.value || 'rapido', sponsored: form.sponsored.value === '1', photo: productPhoto || '' };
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
  const earned = paid.reduce((a, q) => a + mechShare(q), 0);
  const seen = q => q.status === 'pago' ? '<span class="pill good">Pago</span>' : q.viewedAt ? `<span class="pill info">Cliente abriu ${time(q.viewedAt)}</span>` : '<span class="pill warn">Ainda não abriu</span>';
  return `<div class="view stack lg">
    <div class="pagehead"><h1>${esc(u.workshop)}</h1><p class="muted">Peça pelo Preço Parceiro + sua mão de obra. O cliente paga por link e não vê quanto você pagou na peça.</p></div>
    ${`<a class="wcard" href="#carteira"><span class="wic">${ico('pix')}</span><span class="grow"><span class="small muted">Carteira · disponível para sacar</span><br><b class="num">${brl(ledger(u).available)}</b></span><span class="small" style="color:var(--rapido);font-weight:700">Ver ${ico('chev')}</span></a>`}
    <div class="stats"><div class="card stat"><span class="small muted">Você recebeu</span><b class="num" style="color:var(--good)">${brl(earned)}</b></div><div class="card stat"><span class="small muted">Orçamentos pagos</span><b class="num">${paid.length} de ${qs.length}</b></div></div>
    <a class="btn primary block" href="#orcamento-novo" data-act="quote-new">${ico('plus')} Novo orçamento</a>
    ${qs.length ? `<div class="stack">${qs.map(q => `<a class="card row" style="text-decoration:none;color:inherit" href="#orcamento-${q.id}"><div class="grow stack" style="gap:4px;min-width:0"><div class="row between"><b>${esc(q.clientName)}</b>${seen(q)}</div>
      <span class="small muted ellipsis">${esc(q.service || q.items.map(i => (productById(i.pid) || {}).name).join(', '))}</span><span class="small num">${dateShort(q.createdAt)} · Total ${brl(q.total)} · sua parte ${brl(mechShare(q))}</span></div></a>`).join('')}</div>`
    : `<div class="empty"><h3>Nenhum orçamento ainda</h3><p>Monte o primeiro e mande o link pelo WhatsApp.</p></div>`}
  </div>`;
};
const mechShare = q => round2((q.labor || 0) + (q.own || []).reduce((a, i) => a + i.price * (i.qty || 1), 0));
function quoteCalc(q, mech) {
  const items = q.items.map(i => ({ ...i, p: productById(i.pid) })).filter(i => i.p);
  const partsCost = round2(items.reduce((a, i) => a + i.p.priceMec * i.qty, 0));
  const ownTotal = round2((q.own || []).reduce((a, i) => a + i.price * (i.qty || 1), 0));
  const storeIds = [...new Set(items.map(i => i.p.storeId))];
  const dest = { lat: mech.lat || CONFIG.CENTER.lat, lng: mech.lng || CONFIG.CENTER.lng };
  const delivery = storeIds.map(id => { const s = storeById(id), sub = round2(items.filter(i => i.p.storeId === id).reduce((a, i) => a + i.p.priceMec * i.qty, 0)); return { storeId: id, fee: RULES.deliveryFeeFor(s, s.deliveryMode, km(s, dest), sub) }; });
  const deliveryTotal = round2(delivery.reduce((a, d) => a + d.fee, 0));
  const labor = round2(+q.labor || 0);
  return { items, partsCost, ownTotal, delivery, deliveryTotal, labor, total: round2(partsCost + ownTotal + labor + deliveryTotal) };
}
const blankQuote = () => ({ clientName: '', clientPhone: '', vtype: 'Carro', brand: '', model: '', service: '', labor: '', items: [], own: [], search: '', saveTpl: false, editId: '' });
VIEWS['orcamento-novo'] = (_, u) => {
  if (!u.approved) return VIEWS.aguardando('', u);
  const q = ui.quote || (ui.quote = blankQuote());
  const car = quoteCar(q);
  const calc = quoteCalc({ ...q, labor: parseMoney(q.labor) || 0 }, u);
  const offers = groupOffers(offersFor({ car, q: q.search }).filter(o => o.inStock), 'barato').slice(0, 8).map(g => g.min);
  const tpls = DB.templates.filter(t => t.mechanicId === u.id);
  return { keepScroll: true, html: `<div class="view stack lg">
    ${backBtn('oficina', 'Orçamentos')}
    <div class="pagehead"><h1>${q.editId ? 'Editar orçamento' : 'Novo orçamento'}</h1></div>
    ${tpls.length && !q.editId ? `<div class="stack" style="gap:8px"><p class="label">Começar de um modelo</p><div class="chips">${tpls.map(t => `<button class="chip" data-act="tpl-use" data-id="${t.id}">${esc(t.name)}</button>`).join('')}</div></div>` : ''}
    <div class="card stack">
      <p class="label">Cliente</p>
      <label class="field"><span>Nome do cliente</span><input class="input" id="q-clientName" data-bind="clientName" value="${esc(q.clientName)}"></label>
      <label class="field"><span>WhatsApp do cliente</span><input class="input" id="q-clientPhone" data-bind="clientPhone" data-mask="phone" inputmode="tel" value="${esc(q.clientPhone)}"></label>
      <div class="field"><span>Veículo do cliente</span>${vehiclePicker('q', { type: q.vtype, brand: q.brand, model: q.model }, true)}<small>${car ? esc(carName(car)) + ': mostrando peças compatíveis.' : 'Escolha para ver só as peças que servem.'}</small></div>
      <label class="field"><span>Serviço</span><input class="input" id="q-service" data-bind="service" value="${esc(q.service)}" placeholder="Ex.: troca das pastilhas dianteiras"></label>
    </div>
    <div class="card stack">
      <p class="label">Peças do Partz (Preço Parceiro)</p>
      ${calc.items.length ? `<div class="list">${calc.items.map(i => `<div class="row" style="padding:8px 0"><div class="grow" style="min-width:0"><b class="small">${esc(i.p.name)}</b><br><span class="tiny muted">${esc(storeById(i.p.storeId).name)}</span></div><span class="num small">${i.qty}× ${brl(i.p.priceMec)}</span><button class="btn sm danger" data-act="quote-rm" data-id="${i.pid}" aria-label="Remover">×</button></div>`).join('')}</div>` : '<p class="small muted">Nenhuma peça ainda.</p>'}
      <label class="searchbox" style="border:1.5px solid var(--line)">${ico('search')}<input id="q-search" type="search" data-bind="search" data-rerender value="${esc(q.search)}" placeholder="Buscar peça para adicionar"></label>
      <div class="stack" style="gap:6px">${offers.map(o => `<button class="row card flat tight" style="text-align:left;cursor:pointer" data-act="quote-add" data-id="${o.p.id}"><div style="width:40px;flex:none">${photo(o.p)}</div><span class="grow small" style="min-width:0"><b>${esc(o.p.name)}</b><br><span class="muted">${esc(o.s.name)} · ${fmtKm(o.dist)}</span></span><span class="num small"><b>${brl(o.p.priceMec)}</b></span>${ico('plus')}</button>`).join('') || '<p class="small muted">Nada encontrado.</p>'}</div>
    </div>
    <div class="card stack">
      <p class="label">Peças da oficina</p>
      <p class="small muted">Peça que você já tem no estoque. O valor vai inteiro para você.</p>
      ${(q.own || []).map((i, k) => `<div class="row"><span class="grow small"><b>${esc(i.name)}</b></span><span class="num small">${brl(i.price)}</span><button class="btn sm danger" data-act="own-rm" data-k="${k}" aria-label="Remover">×</button></div>`).join('')}
      <div class="grid-own"><input class="input" id="own-name" placeholder="Nome da peça"><input class="input num" id="own-price" inputmode="decimal" placeholder="R$"><button class="btn sm" data-act="own-add">${ico('plus')}</button></div>
    </div>
    <div class="card stack">
      <label class="field"><span>Sua mão de obra</span><input class="input num" id="q-labor" data-bind="labor" data-live inputmode="decimal" value="${esc(q.labor)}" placeholder="0,00"></label>
      <div id="quote-sum">${quoteSummary(calc, true)}</div>
      ${q.editId ? '' : `<label class="check"><input type="checkbox" id="q-savetpl" ${q.saveTpl ? 'checked' : ''}><span>Salvar como modelo para repetir depois</span></label>`}
    </div>
    <p class="err-msg" id="form-err" role="alert"></p>
    <button class="btn primary block xl" data-act="quote-create">${q.editId ? 'Salvar alterações' : 'Gerar link de pagamento'}</button>
  </div>` };
};
function quoteCar(q) { return q.brand && q.model ? { type: q.vtype || 'Carro', brand: q.brand, model: q.model, year: null } : null; }
function quoteSummary(calc, mechView) {
  const own = calc.ownTotal || 0;
  return mechView
    ? `<div class="kv"><span>Peças do Partz (você paga)</span><span class="num">${brl(calc.partsCost)}</span></div>${own ? `<div class="kv"><span>Peças da oficina</span><span class="num">${brl(own)}</span></div>` : ''}<div class="kv"><span>Sua mão de obra</span><span class="num">${brl(calc.labor)}</span></div><div class="kv"><span>Entrega das peças</span><span class="num">${calc.deliveryTotal ? brl(calc.deliveryTotal) : 'Grátis'}</span></div><div class="kv total"><span>Cliente paga</span><span class="num">${brl(calc.total)}</span></div><p class="small" style="color:var(--good)">Você recebe ${brl(calc.labor + own)}. O cliente vê só o total.</p>`
    : `<div class="kv"><span>Peças e serviço</span><span class="num">${brl(calc.partsCost + own + calc.labor)}</span></div><div class="kv"><span>Entrega das peças</span><span class="num">${calc.deliveryTotal ? brl(calc.deliveryTotal) : 'Grátis'}</span></div><div class="kv total"><span>Total</span><span class="num">${brl(calc.total)}</span></div>`;
}
function createQuote() {
  const u = me(), q = ui.quote, err = m => { $('#form-err').textContent = m; };
  if (!q.clientName.trim()) return err('Digite o nome do cliente.');
  if (!q.items.length && !(q.own || []).length) return err('Adicione pelo menos uma peça.');
  const labor = parseMoney(q.labor || '0'); if (!(labor >= 0)) return err('Digite o valor da mão de obra.');
  const calc = quoteCalc({ ...q, labor }, u);
  const data = { clientName: q.clientName.trim(), clientPhone: q.clientPhone, car: quoteCar(q), service: q.service.trim(), items: q.items.map(i => ({ ...i })), own: (q.own || []).map(i => ({ ...i })), labor, partsCost: calc.partsCost, delivery: calc.delivery, total: calc.total };
  let rec = q.editId && DB.quotes.find(x => x.id === q.editId && x.status !== 'pago');
  if (rec) Object.assign(rec, data, { updatedAt: now() });
  else { rec = { id: uid('q'), mechanicId: u.id, status: 'aberto', createdAt: now(), ...data }; DB.quotes.push(rec); }
  Object.assign(rec, { workshop: u.workshop || u.name, mechWhatsapp: u.whatsapp || '' });
  if (q.saveTpl && !q.editId) DB.templates.push({ id: uid('t'), mechanicId: u.id, name: data.service || data.items.map(i => (productById(i.pid) || {}).name).join(' + ') || 'Modelo', service: data.service, labor, items: data.items, own: data.own });
  save(); ui.quote = null; toast(`${ico('check')} ${q.editId ? 'Orçamento atualizado. O link continua o mesmo.' : 'Orçamento pronto'}`); go('orcamento-' + rec.id);
}
VIEWS.orcamento = (id, u) => {
  const q = DB.quotes.find(x => x.id === id && x.mechanicId === u.id); if (!q) return VIEWS.oficina('', u);
  const link = appUrl('pagar-' + q.id);
  const msg = `Olá, ${q.clientName}! Segue o orçamento da ${u.workshop}${q.service ? ` (${q.service})` : ''}: ${brl(q.total)}. Pague por aqui, PIX ou cartão: ${link}`;
  const remind = `Olá, ${q.clientName}! Passando para lembrar do orçamento da ${u.workshop}: ${brl(q.total)}. Assim que pagar, as peças já vêm para a oficina. ${link}`;
  return `<div class="view stack lg">
    ${backBtn('oficina', 'Orçamentos')}
    <div class="pagehead"><div class="row between"><h1>${esc(q.clientName)}</h1>${q.status === 'pago' ? '<span class="pill good">Pago</span>' : '<span class="pill warn">Aguardando</span>'}</div><p class="muted">${esc(q.service)}</p></div>
    ${q.status !== 'pago' ? `<div class="banner ${q.viewedAt ? 'info' : 'warn'}">${ico(q.viewedAt ? 'check' : 'info')}<div class="small">${q.viewedAt ? `O cliente abriu o link em ${dateShort(q.viewedAt)} às ${time(q.viewedAt)}.` : 'O cliente ainda não abriu o link.'}</div></div>` : ''}
    <div class="card stack" style="gap:4px">${q.items.map(i => { const p = productById(i.pid); return `<div class="kv small"><span>${i.qty}× ${esc(p ? p.name : '')}</span><span class="num">${brl(p ? p.priceMec * i.qty : 0)}</span></div>`; }).join('')}
      ${(q.own || []).map(i => `<div class="kv small"><span>${esc(i.name)} <span class="tiny muted">(da oficina)</span></span><span class="num">${brl(i.price)}</span></div>`).join('')}
      <div class="kv small"><span>Mão de obra</span><span class="num">${brl(q.labor)}</span></div><div class="kv small"><span>Entrega das peças</span><span class="num">${brl(q.delivery.reduce((a, d) => a + d.fee, 0))}</span></div>
      <div class="kv total"><span>Cliente paga</span><span class="num">${brl(q.total)}</span></div></div>
    ${q.status === 'pago' ? `<div class="banner good">${ico('check')}<div>Pago em ${dateShort(q.paidAt)} às ${time(q.paidAt)}. As peças já foram pedidas para a oficina. Sua parte: <b>${brl(mechShare(q))}</b>.</div></div>`
    : `<div class="card stack"><p class="label">Link de pagamento</p><p class="code">${esc(link)}</p>
      <div class="grid2"><button class="btn ghost" data-act="copy" data-text="${esc(link)}">${ico('copy')} Copiar</button><a class="btn good" href="${waLink(q.clientPhone, msg)}" target="_blank" rel="noopener">${ico('chat')} WhatsApp</a></div>
      <a class="btn ghost block" href="${waLink(q.clientPhone, remind)}" target="_blank" rel="noopener">${ico('bell')} Lembrar o cliente</a>
      <p class="small muted">O cliente vê o total e o nome das peças, nunca o preço que você paga.</p>
      <a class="link small" href="#pagar-${q.id}">Ver como o cliente vê</a></div>`}
    <div class="grid2">${q.status !== 'pago' ? `<button class="btn ghost" data-act="quote-edit" data-id="${q.id}">Editar</button>` : ''}<button class="btn ghost" data-act="quote-dup" data-id="${q.id}">Duplicar</button></div>
  </div>`;
};
VIEWS.pagar = id => {
  const q = DB.quotes.find(x => x.id === id);
  if (!q && ONLINE && cloud && !ui.quoteTried) { ui.quoteTried = true; cloud.watchDoc('quotes', id); setTimeout(() => { if (currentRoute === 'pagar') render(); }, 2500); return { noNav: true, html: `<div class="view"><div class="empty"><p class="muted">Abrindo o orçamento…</p></div></div>` }; }
  if (!q) return { noNav: true, html: `<div class="view"><div class="empty"><h3>Link de pagamento não encontrado</h3><p>Peça um novo link para a oficina.</p></div></div>` };
  const mech = userById(q.mechanicId) || { workshop: q.workshop || 'Oficina', whatsapp: q.mechWhatsapp || '' };
  const markSeen = () => { const u = me(); if (!q.viewedAt && u && u.id !== q.mechanicId) { q.viewedAt = now(); save(); } else if (!q.viewedAt && !ONLINE && !u) { q.viewedAt = now(); save(); } };
  if (ONLINE && ui.payStep === id && q.status !== 'pago') { ui.payStep = null; setTimeout(() => quotePayOnline(q), 0); }
  else if (ui.payStep === id && q.status !== 'pago') { pendingPay = { kind: 'quote', id }; return { noNav: true, html: payScreen({ title: 'Orçamento ' + mech.workshop, total: q.total, ref: q.id, back: 'pagar-' + id }), after: drawQR }; }
  const calc = { partsCost: q.partsCost, ownTotal: (q.own || []).reduce((a, i) => a + i.price, 0), labor: q.labor, deliveryTotal: q.delivery.reduce((a, d) => a + d.fee, 0), total: q.total };
  return { noNav: true, after: markSeen, html: `<div class="view stack lg">
    <div class="pagehead"><p class="label">Orçamento</p><h1>${esc(mech.workshop)}</h1><p class="muted">Para ${esc(q.clientName)}${q.car ? ' · ' + esc(carName(q.car)) : ''}</p></div>
    <div class="card stack" style="gap:6px"><p class="label">Serviço</p><p>${esc(q.service || 'Serviço mecânico')}</p>
      <p class="label" style="margin-top:6px">Peças incluídas</p>${q.items.map(i => `<p>${i.qty}× ${esc((productById(i.pid) || {}).name || '')}</p>`).join('')}${(q.own || []).map(i => `<p>${esc(i.name)}</p>`).join('')}</div>
    <div class="card stack" style="gap:0">${quoteSummary(calc, false)}</div>
    ${q.status === 'pago' ? `<div class="banner good">${ico('check')}<div><b>Pago.</b> A oficina já recebeu o aviso e as peças estão a caminho.</div></div>`
    : `<div class="seg"><label><input type="radio" name="pay" value="pix" ${ui.payMethod === 'pix' ? 'checked' : ''} data-act-change="pay"><span>${ico('pix')} PIX</span></label><label><input type="radio" name="pay" value="cartao" ${ui.payMethod === 'cartao' ? 'checked' : ''} data-act-change="pay"><span>${ico('card')} Cartão</span></label></div>
       <button class="btn primary block xl" data-act="quote-pay" data-id="${q.id}">Pagar ${brl(q.total)}</button>
       ${mech.whatsapp ? `<a class="btn ghost block" href="${waLink(mech.whatsapp, `Olá! Tenho uma dúvida sobre o orçamento (${q.service || 'serviço'}).`)}" target="_blank" rel="noopener">${ico('chat')} Tirar dúvida com a oficina</a>` : ''}`}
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
  q.status = 'pago'; q.paidAt = now(); q.pay = ui.payMethod; ui.payStep = null; pendingPay = null; save();
  toast(`${ico('check')} Pagamento aprovado. Obrigado!`); go('pagar-' + id);
}

/* ---------- Cotação por foto (cliente) ---------- */
let reqPhoto = '';
VIEWS['cotacao-nova'] = (_, u) => {
  reqPhoto = '';
  const car = ui.car;
  return `<div class="view stack lg">
    ${backBtn('inicio')}
    <div class="pagehead"><h1>Mande uma foto da peça</h1><p class="muted">As lojas perto de você respondem com o nome certo, o preço e o prazo. Você escolhe a melhor.</p></div>
    <form class="stack lg" data-form="request" novalidate>
      <div class="field"><span>Foto da peça ou do problema</span>
        <label class="photodrop" id="req-photo">${ico('camera')}<span>Tirar ou escolher foto</span><input type="file" accept="image/*" capture="environment" hidden data-act-change="req-photo"></label></div>
      <label class="field"><span>O que aconteceu?</span><textarea class="input" id="req-text" name="text" maxlength="300" placeholder="Ex.: quebrou a capa do retrovisor do lado do motorista"></textarea></label>
      <div class="field"><span>Veículo</span>${car ? `<p class="row">${vehIcon(car)}<b>${esc(carName(car))}</b></p>` : `<p class="small muted">Sem veículo escolhido. <a class="link" href="#garagem">Escolher o veículo</a> ajuda a loja a acertar a peça.</p>`}</div>
      <p class="err-msg" id="form-err" role="alert"></p>
      <button class="btn primary block xl" type="submit">Pedir preço às lojas</button>
    </form></div>`;
};
VIEWS.cotacao = (id, u) => {
  const r = DB.requests.find(x => x.id === id && (x.buyerId === u.id || u.role === 'admin'));
  if (!r) return `<div class="view"><div class="empty"><h3>Cotação não encontrada</h3><a class="btn" href="#pedidos">Meus pedidos</a></div></div>`;
  const reps = r.replies.map(x => ({ ...x, s: storeById(x.storeId), p: productById(x.pid) })).filter(x => x.s && x.p).sort((a, b) => a.price - b.price);
  return `<div class="view stack lg">
    ${backBtn('pedidos', 'Pedidos')}
    <div class="pagehead"><h1>Sua cotação</h1><p class="muted">${esc(r.text || 'Foto da peça')}${r.car ? ' · ' + esc(carName(r.car)) : ''}</p></div>
    ${r.photo ? `<img src="${esc(r.photo)}" alt="Sua foto" style="border-radius:var(--r);max-height:240px;object-fit:cover">` : ''}
    ${reps.length ? `<p class="label">${reps.length} loja(s) responderam · mais barato primeiro</p>${reps.map(x => `<div class="card stack" style="gap:8px">
      <div class="row between"><b>${esc(x.p.name)}</b><b class="num" style="font-family:var(--f-display);font-size:1.4rem">${brl(x.price)}</b></div>
      <div class="store-line"><b>${esc(x.s.name)}</b> ${stars(x.s)} <span>· ${fmtKm(km(ui.address, x.s))}</span> ${tierBadge(RULES.effectiveTier(x.p, x.s))}</div>
      <button class="btn primary block" data-act="req-buy" data-id="${x.p.id}">Comprar esta</button></div>`).join('')}`
    : `<div class="empty">${ico('bell')}<h3>Esperando as lojas</h3><p>Avisamos aqui assim que a primeira responder. Costuma levar poucos minutos.</p></div>`}
  </div>`;
};

function quoteDraftFrom(q, edit) {
  return { ...blankQuote(), clientName: edit ? q.clientName : '', clientPhone: edit ? q.clientPhone : '', vtype: q.car ? (q.car.type || 'Carro') : 'Carro', brand: q.car ? q.car.brand : '', model: q.car ? q.car.model : '',
    service: q.service, labor: String(q.labor).replace('.', ','), items: q.items.map(i => ({ ...i })), own: (q.own || []).map(i => ({ ...i })), editId: edit ? q.id : '' };
}
let retPhoto = '';

/* ---------- Motoboy ---------- */
function availableRuns(u) {
  return DB.orders.filter(o => o.status === 'aguardando_motoboy' && !o.courierId && km(u, storeById(o.storeId)) <= CONFIG.COURIER_RADIUS_KM)
    .sort((a, b) => km(u, storeById(a.storeId)) - km(u, storeById(b.storeId)));
}
VIEWS.motoboy = (_, u) => {
  if (!u.approved) return VIEWS.aguardando('', u);
  const mine = DB.orders.filter(o => o.courierId === u.id);
  const current = mine.find(o => ['motoboy_a_caminho', 'em_rota'].includes(o.status));
  const done = mine.filter(o => o.status === 'entregue' && o.deliveredAt);
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i); return d.getTime(); });
  const perDay = days.map(d => { const list = done.filter(o => o.deliveredAt >= d && o.deliveredAt < d + DAY); return { d, n: list.length, v: list.reduce((a, o) => a + o.deliveryFee, 0) }; });
  const week = perDay.reduce((a, x) => a + x.v, 0), maxV = Math.max(1, ...perDay.map(x => x.v));
  const runs = availableRuns(u);
  const wd = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  return `<div class="view stack lg">
    ${pushBanner('Ative os avisos para saber de entrega disponível mesmo com o app fechado.')}
    <div class="row between"><div><h1>Olá, ${esc(u.name.split(' ')[0])}</h1><p class="small muted">Raio de ${CONFIG.COURIER_RADIUS_KM} km · ${plateTag(u.bikePlate)}</p></div>
      <button class="btn xl ${u.online ? 'good' : 'ghost'}" data-act="courier-online" aria-pressed="${!!u.online}">${u.online ? 'Online' : 'Ficar online'}</button></div>
    ${current ? `<a class="card stack" style="text-decoration:none;color:inherit;box-shadow:0 0 0 3px var(--accent),var(--shadow)" href="#corrida-${current.id}"><div class="row between"><b>Corrida em andamento ${current.code}</b>${statusPill(current)}</div><span class="small">${esc(storeById(current.storeId).name)} → ${esc(current.address.label)}</span><span class="btn primary block xl">Abrir corrida</span></a>` : ''}
    <div class="stack"><p class="label">Entregas disponíveis</p>
      ${!u.online ? `<div class="empty"><p>Fique online para ver entregas perto de você.</p></div>`
      : runs.length ? runs.map(o => { const s = storeById(o.storeId); return `<div class="card stack" style="gap:10px">
        <div class="row between"><b class="num" style="font-family:var(--f-display);font-size:2rem;color:var(--good)">${brl(o.deliveryFee)}</b>${tierBadge(o.tier)}</div>
        <div><b>Retirar:</b> ${esc(s.name)} · ${fmtKm(km(u, s))} de você<br><b>Entregar:</b> ${esc(o.address.label)} · ${fmtKm(o.dist)} de percurso</div>
        <button class="btn primary block xl" data-act="run-accept" data-id="${o.id}" ${current ? 'disabled' : ''}>${current ? 'Termine a corrida atual' : 'Aceitar entrega'}</button></div>`; }).join('')
      : `<div class="empty"><p>Nenhuma entrega no seu raio agora. Você ouve um aviso quando surgir.</p></div>`}
    </div>
    <div class="card stack" style="gap:10px">
      <div class="row between"><div class="stat"><span class="small muted">Hoje · ${perDay[0].n} entrega(s)</span><b class="num" style="color:var(--good)">${brl(perDay[0].v)}</b></div><div class="stat" style="text-align:right"><span class="small muted">Últimos 7 dias</span><b class="num">${brl(week)}</b></div></div>
      <div class="weekbars" role="img" aria-label="Ganhos por dia nos últimos 7 dias">${perDay.slice().reverse().map(x => `<div><span class="bar" style="height:${Math.round(4 + 56 * x.v / maxV)}px"></span><span class="tiny muted">${wd[new Date(x.d).getDay()]}</span></div>`).join('')}</div>
      <a class="btn ghost block" href="#carteira">${ico('pix')} Carteira · ${brl(ledger(u).available)} para sacar</a></div>
  </div>`;
};
function routeMap(points, lines, aria) {
  const lats = points.map(p => p[0].lat), lngs = points.map(p => p[0].lng);
  const pad = 0.004, minLa = Math.min(...lats) - pad, maxLa = Math.max(...lats) + pad, minLn = Math.min(...lngs) - pad, maxLn = Math.max(...lngs) + pad;
  const W = 400, H = 300, sc = Math.min(W / (maxLn - minLn), H / (maxLa - minLa));
  const ox = (W - (maxLn - minLn) * sc) / 2, oy = (H - (maxLa - minLa) * sc) / 2;
  const P = p => [ox + (p.lng - minLn) * sc, oy + (maxLa - p.lat) * sc];
  const grid = Array.from({ length: 9 }, (_, i) => `<path d="M${i * 50} 0V${H}M0 ${i * 40}H${W}" stroke="var(--line)" stroke-width="1"/>`).join('');
  const pin = ([x, y], fill, label) => `<g transform="translate(${x.toFixed(1)},${y.toFixed(1)})"><circle r="12" fill="${fill}" stroke="var(--surface)" stroke-width="3"/><text y="4.5" text-anchor="middle" font-size="12" font-weight="700" fill="${fill === 'var(--accent)' ? '#1A1400' : 'var(--surface)'}" font-family="Barlow,sans-serif">${label}</text></g>`;
  return `<svg class="map" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(aria)}">
    <rect width="${W}" height="${H}" fill="var(--surface-2)"/>${grid}
    ${lines.map(([a, b, color, dashed]) => { const [x1, y1] = P(a), [x2, y2] = P(b); return `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${color}" stroke-width="${dashed ? 3 : 4}" ${dashed ? 'stroke-dasharray="6 6"' : 'stroke-linecap="round"'} fill="none"/>`; }).join('')}
    ${points.map(([p, fill, label]) => pin(P(p), fill, label)).join('')}</svg>`;
}
VIEWS.corrida = (id, u) => {
  const o = DB.orders.find(x => x.id === id && x.courierId === u.id); if (!o) return VIEWS.motoboy('', u);
  const s = storeById(o.storeId);
  const pickup = o.status === 'motoboy_a_caminho';
  const target = pickup ? s : o.address;
  const gmaps = `https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}`;
  const waze = `https://waze.com/ul?ll=${target.lat},${target.lng}&navigate=yes`;
  return `<div class="view stack lg">
    ${backBtn('motoboy', 'Entregas')}
    <div class="pagehead"><div class="row between"><h1 class="num">${o.code}</h1>${statusPill(o)}</div><p class="muted">Você recebe <b>${brl(o.deliveryFee)}</b> no PIX do fim do dia.</p></div>
    <div class="card stack" style="gap:8px;box-shadow:0 0 0 3px var(--accent),var(--shadow)"><p class="label">${pickup ? 'Passo 1 · Retirar em' : o.status === 'em_rota' ? 'Passo 2 · Entregar em' : 'Entregue'}</p>
      <b style="font-size:1.3rem">${esc(pickup ? s.name : o.buyerName)}</b><p>${esc(pickup ? s.address : o.address.label)}</p>
      ${!pickup && o.address.comp ? `<p class="small"><b>Complemento:</b> ${esc(o.address.comp)}</p>` : ''}${!pickup && o.address.ref ? `<p class="small"><b>Referência:</b> ${esc(o.address.ref)}</p>` : ''}
      ${o.status !== 'entregue' ? `<div class="grid2"><a class="btn dark xl" href="${waze}" target="_blank" rel="noopener">${ico('map')} Waze</a><a class="btn ghost xl" href="${gmaps}" target="_blank" rel="noopener">${ico('map')} Maps</a></div>
      <a class="btn ghost sm" href="${waLink(pickup ? s.whatsapp : o.buyerPhone, `Olá! Sou o motoboy do Partz, pedido ${o.code}.`)}" target="_blank" rel="noopener">${ico('chat')} Falar com ${pickup ? 'a loja' : 'o cliente'}</a>` : ''}</div>
    ${o.status === 'motoboy_a_caminho' ? `<button class="btn primary block xxl" data-act="run-pickup" data-id="${o.id}">${ico('check')} Peguei a peça</button>` : ''}
    ${o.status === 'em_rota' ? `<button class="btn good block xxl" data-act="code-ask" data-id="${o.id}" data-kind="entrega">${ico('check')} Entreguei</button><p class="small muted" style="text-align:center">Peça ao cliente o código de 4 números.</p>` : ''}
    ${o.status === 'entregue' ? `<div class="banner good">${ico('check')}<div>Entregue às ${time(o.deliveredAt)}${o.late ? ' (com atraso)' : ''}. ${brl(o.deliveryFee)} somado ao seu PIX de hoje.</div></div>` : ''}
    ${routeMap([[u, 'var(--ink)', 'M'], [s, 'var(--accent)', 'L'], [o.address, 'var(--good)', 'C']], [[u, s, 'var(--muted)', true], [s, o.address, 'var(--rapido)', false]], 'Mapa da corrida: você, a loja e o cliente')}
    <p class="small muted"><b>M</b> você · <b>L</b> loja · <b>C</b> cliente</p>
    <div class="card stack" style="gap:2px"><p class="label">Itens</p>${o.items.map(i => `<p>${i.qty}× ${esc(i.name)}</p>`).join('')}</div>
  </div>`;
};

/* ---------- Admin ---------- */
/* ---------- Painel do dono ---------- */
const ROLE_NAME = { cliente: 'Cliente', mecanico: 'Oficina', lojista: 'Loja', motoboy: 'Motoboy', admin: 'Dono' };
const displayName = u => u.role === 'lojista' ? ((storeById(u.storeId) || {}).name || u.name) : u.role === 'mecanico' ? (u.workshop || u.name) : u.name;
const phoneOf = u => u.role === 'lojista' ? ((storeById(u.storeId) || {}).whatsapp || '') : (u.whatsapp || '');
const CONFIG_FIELDS = [
  ['FEE_OWN', 'Taxa do Partz: loja entrega ou cliente retira', '%', v => round2(v * 100), v => v / 100],
  ['FEE_PARTZ', 'Taxa do Partz: entrega pelo motoboy do Partz', '%', v => round2(v * 100), v => v / 100],
  ['CARD_EXTRA', 'A mais no cartão (a loja paga)', '%', v => round2(v * 100), v => v / 100],
  ['PROMO_DAYS', 'Loja nova: dias sem taxa do Partz depois da aprovação', 'dias'],
  ['ADS_PRODUCT_DAY', 'Patrocinado de um produto: R$ por dia (bairro)', 'R$'],
  ['ADS_STORE_DAY', 'Patrocinado da loja inteira: R$ por dia (bairro)', 'R$'],
  ['DELIVERY_BASE', 'Entrega Partz: valor fixo', 'R$'],
  ['DELIVERY_PER_KM', 'Entrega Partz: por km', 'R$'],
  ['COURIER_RADIUS_KM', 'Raio em que o motoboy vê entregas', 'km'],
  ['REQUEST_RADIUS_KM', 'Raio das lojas que recebem cotação por foto', 'km'],
  ['ACCEPT_MIN', 'Tempo para a loja aceitar antes de cancelar', 'min'],
  ['TURBO_MAX_LATE', 'Atrasos até a loja perder o TURBO', 'vezes'],
  ['SPONSOR_MIN_RATING', 'Avaliação mínima para o Patrocinado ficar no ar', '★'],
  ['SPONSOR_LATE_WINDOW_DAYS', 'Atraso pausa o Patrocinado por', 'dias'],
  ['RETURN_DAYS', 'Prazo do cliente para pedir troca', 'dias'],
  ['MAX_INSTALLMENTS', 'Parcelas sem juros no cartão (máximo)', 'x'],
  ['MIN_INSTALLMENT', 'Valor mínimo de cada parcela', 'R$'],
  ['RELEASE_PIX_DAYS', 'Venda no PIX libera na carteira (dias após a entrega)', 'dias'],
  ['RELEASE_CARD_DAYS', 'Venda no cartão libera na carteira (dias após a venda)', 'dias'],
  ['MIN_WITHDRAW', 'Saque mínimo', 'R$']
];
function loginOwner() {
  let o = ownerUser();
  if (!o) { o = { id: 'u_admin', role: 'admin', name: 'Dono do Partz', approved: true, createdAt: now() }; DB.users.push(o); }
  o.whatsapp = maskPhone(CONFIG.OWNER_PHONE); o.blocked = false; save();
  setMe(o.id); ui.login = null; ui.guest = false; ui.alerted = new Set(); ui.adminTab = ui.adminTab || 'resumo';
  toast(`${ico('shield')} Bem-vindo ao painel do dono`); go('admin');
}
const ownerUser = () => DB.users.find(u => u.id === 'u_admin') || DB.users.find(u => u.role === 'admin');

function adminOrderRow(o) {
  const s = storeById(o.storeId) || {};
  return `<button class="card row" style="width:100%;text-align:left;cursor:pointer;border:0;color:inherit" data-act="admin-order" data-id="${o.id}">
    <div class="grow stack" style="gap:3px;min-width:0"><div class="row between"><b class="num">${o.code}</b>${statusPill(o)}</div>
      <span class="small ellipsis">${esc(o.buyerName)} → ${esc(s.name || '')}</span>
      <span class="small muted num">${dateShort(o.createdAt)} ${time(o.createdAt)} · ${brl(o.total)} · ${o.deliveryMode === 'retirada' ? 'Retirada' : o.deliveryMode === 'partz' ? 'Entrega Partz' : 'Entrega própria'}${o.ret ? ' · ' + RETURN_TXT[o.ret.status] : ''}</span></div>${ico('chev')}</button>`;
}
function adminOrderModal(id) {
  const o = DB.orders.find(x => x.id === id); if (!o) return;
  const s = storeById(o.storeId) || {}, c = o.courierId && userById(o.courierId), buyer = userById(o.buyerId), owner = DB.users.find(u => u.role === 'lojista' && u.storeId === o.storeId);
  modal(`<div class="row between"><h3>Pedido ${o.code}</h3><button class="iconbtn" style="background:var(--surface-2);color:var(--ink)" data-act="modal-close" aria-label="Fechar">${ico('x')}</button></div>
    <div class="row wrap" style="gap:6px">${statusPill(o)}${o.deliveryMode === 'retirada' ? '<span class="pill neutral">Retirada</span>' : tierBadge(o.tier)}<span class="pill neutral">Código ${o.deliveryCode}</span></div>
    <div class="small"><b>Comprador:</b> ${esc(o.buyerName)} (${ROLE_NAME[o.buyerRole] || ''}) · ${esc(o.buyerPhone || '')}<br><b>Loja:</b> ${esc(s.name || '')}<br>${c ? `<b>Motoboy:</b> ${esc(c.name)}<br>` : ''}<b>Endereço:</b> ${esc(o.address.label)}${o.address.comp ? ', ' + esc(o.address.comp) : ''}</div>
    <div class="card flat stack" style="gap:2px">${o.items.map(i => `<div class="kv small"><span>${i.qty}× ${esc(i.name)}</span><span class="num">${brl(i.unit * i.qty)}</span></div>`).join('')}
      <div class="kv small"><span>Entrega</span><span class="num">${brl(o.deliveryFee)}</span></div><div class="kv small"><span>Taxa Partz</span><span class="num">${brl(o.fee)}</span></div><div class="kv total"><span>Total pago</span><span class="num">${brl(o.total)}</span></div></div>
    <div class="small muted">${o.history.map(h => `${time(h.t)} · ${esc(STATUS[h.s] || h.s)}`).join('<br>')}</div>
    <div class="field"><span>Mudar a situação</span><div class="grid-own" style="grid-template-columns:1fr auto"><select class="input" id="ao-status">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${o.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select><button class="btn sm" data-act="ao-status" data-id="${o.id}">Aplicar</button></div></div>
    ${o.status === 'aguardando_pagamento' ? `<button class="btn good block" data-act="ao-paid" data-id="${o.id}">${ico('check')} Confirmar pagamento recebido</button>` : ''}
    ${o.courierId && o.status !== 'entregue' ? `<button class="btn ghost block" data-act="ao-uncourier" data-id="${o.id}">Tirar o motoboy e procurar outro</button>` : ''}
    ${o.status !== 'recusado' ? `<button class="btn danger block" data-act="ao-cancel" data-id="${o.id}">Cancelar e devolver ${brl(o.total)} ao cliente</button>` : ''}
    <div class="grid2">${buyer ? `<button class="btn ghost sm" data-act="as" data-id="${buyer.id}" data-to="pedido-${o.id}">Ver como cliente</button>` : ''}${owner ? `<button class="btn ghost sm" data-act="as" data-id="${owner.id}" data-to="loja">Ver como loja</button>` : ''}</div>`);
}
function adminUserModal(id) {
  const u = userById(id); if (!u) return;
  const s = u.role === 'lojista' ? storeById(u.storeId) : null;
  const f = (k, label, v, attrs = '') => `<label class="field"><span>${label}</span><input class="input" id="au-${k}" value="${esc(v || '')}" ${attrs}></label>`;
  modal(`<div class="row between"><h3>${esc(displayName(u))}</h3><button class="iconbtn" style="background:var(--surface-2);color:var(--ink)" data-act="modal-close" aria-label="Fechar">${ico('x')}</button></div>
    <p class="small muted">${ROLE_NAME[u.role]} · desde ${dateShort(u.createdAt)}</p>
    ${f('name', 'Nome', u.name)}
    ${u.role === 'mecanico' ? f('workshop', 'Nome da oficina', u.workshop) + f('address', 'Endereço da oficina', u.address) : ''}
    ${s ? f('store', 'Nome da loja', s.name) + f('address', 'Endereço da loja', s.address) : ''}
    ${f('whatsapp', 'WhatsApp', s ? s.whatsapp : u.whatsapp, 'inputmode="tel" data-mask="phone"')}
    ${u.role === 'motoboy' ? f('pix', 'Chave PIX', u.pix) : ''}
    ${u.role !== 'admin' && u.role !== 'cliente' ? `<label class="check"><input type="checkbox" id="au-approved" ${u.approved ? 'checked' : ''}><span>Aprovado${u.role === 'mecanico' ? ' (vê o Preço Parceiro)' : ''}</span></label>` : ''}
    ${u.role !== 'admin' ? `<label class="check"><input type="checkbox" id="au-blocked" ${u.blocked ? 'checked' : ''}><span>Bloqueado (não consegue entrar${s ? ' e a loja some da busca' : ''})</span></label>` : ''}
    <button class="btn primary block" data-act="au-save" data-id="${u.id}">Salvar</button>
    ${u.role !== 'admin' ? `<button class="btn ghost block" data-act="as" data-id="${u.id}">${ico('user')} Ver o app como ${esc(displayName(u))}</button>` : ''}
    ${phoneOf(u) ? `<a class="btn ghost block" href="${waLink(phoneOf(u), 'Olá! Aqui é do Partz.')}" target="_blank" rel="noopener">${ico('chat')} WhatsApp</a>` : ''}`);
}
function adminStoreModal(id) {
  const s = storeById(id); if (!s) return;
  const sp = RULES.sponsorStatus(s), days = sp.active ? Math.ceil((s.sponsorUntil - now()) / DAY) : 0;
  modal(`<div class="row between"><h3>${esc(s.name)}</h3><button class="iconbtn" style="background:var(--surface-2);color:var(--ink)" data-act="modal-close" aria-label="Fechar">${ico('x')}</button></div>
    <div class="row wrap" style="gap:6px">${stars(s)}<span class="pill neutral">${s.ratingCount} avaliações</span>${s.turboLost ? '<span class="pill bad">TURBO perdido</span>' : `<span class="pill good">TURBO ${s.turboLate || 0}/${CONFIG.TURBO_MAX_LATE}</span>`}</div>
    <label class="check"><input type="checkbox" id="as-open" ${s.open ? 'checked' : ''}><span>Loja aberta</span></label>
    <div class="field"><span>Entrega</span><select class="input" id="as-mode"><option value="partz" ${s.deliveryMode === 'partz' ? 'selected' : ''}>Pelo Partz</option><option value="propria" ${s.deliveryMode === 'propria' ? 'selected' : ''}>Própria</option></select></div>
    <button class="btn primary block" data-act="as-save" data-id="${s.id}">Salvar</button>
    <div class="card flat stack" style="gap:8px"><p class="label">Patrocinado</p><p class="small">${sp.active ? `Ativo por mais ${days} dia(s)${sp.eligible ? '' : ' · pausado: ' + esc(sp.reason)}` : 'Desligado'}</p>
      <div class="grid2"><button class="btn sm ghost" data-act="as-sponsor" data-id="${s.id}" data-d="7">+7 dias (cortesia)</button><button class="btn sm ghost" data-act="as-sponsor" data-id="${s.id}" data-d="0">Desligar</button></div></div>
    <div class="grid2"><button class="btn sm ghost" data-act="sim-late" data-id="${s.id}">Registrar atraso</button><button class="btn sm ghost" data-act="turbo-restore" data-id="${s.id}">Zerar TURBO</button></div>`);
}
function adminProductModal(id) {
  const p = productById(id); if (!p) return;
  modal(`<div class="row between"><h3>Editar peça</h3><button class="iconbtn" style="background:var(--surface-2);color:var(--ink)" data-act="modal-close" aria-label="Fechar">${ico('x')}</button></div>
    <p class="small muted">${esc((storeById(p.storeId) || {}).name || '')}</p>
    <label class="field"><span>Nome</span><input class="input" id="ap-name" value="${esc(p.name)}"></label>
    <div class="grid2"><label class="field"><span>Preço mecânico</span><input class="input num" id="ap-mec" inputmode="decimal" value="${String(p.priceMec).replace('.', ',')}"></label><label class="field"><span>Preço cliente</span><input class="input num" id="ap-cli" inputmode="decimal" value="${String(p.priceCli).replace('.', ',')}"></label></div>
    <div class="field"><span>Tempo de entrega</span><select class="input" id="ap-tier">${TIER_ORDER.map(t => `<option value="${t}" ${p.tier === t ? 'selected' : ''}>${TIERS[t].label} · ${TIERS[t].eta}</option>`).join('')}</select></div>
    <label class="check"><input type="checkbox" id="ap-stock" ${p.inStock ? 'checked' : ''}><span>Em estoque</span></label>
    <label class="check"><input type="checkbox" id="ap-hidden" ${p.hidden ? 'checked' : ''}><span>Esconder da busca</span></label>
    <label class="check"><input type="checkbox" id="ap-sponsored" ${p.sponsored ? 'checked' : ''}><span>Patrocinado</span></label>
    <p class="err-msg" id="ap-err" role="alert"></p>
    <button class="btn primary block" data-act="ap-save" data-id="${p.id}">Salvar</button>
    <a class="btn ghost block" href="#produto-${p.id}">Ver na loja</a>`);
}

VIEWS.admin = () => {
  const tab = ui.adminTab;
  const pend = DB.users.filter(u => !u.approved && !u.blocked && ['mecanico', 'lojista', 'motoboy'].includes(u.role));
  const nExtra = Object.values(DB.extra.vb).reduce((a, m) => a + m.length, 0) + Object.values(DB.extra.vm).reduce((a, m) => a + m.length, 0) + DB.extra.cats.length;
  const active = DB.orders.filter(o => !['entregue', 'recusado'].includes(o.status));
  const tabs = [['resumo', 'Resumo'], ['pedidos', 'Pedidos', active.filter(o => o.status === 'novo').length], ['pessoas', 'Pessoas'], ['aprovacoes', 'Aprovações', pend.length], ['lojas', 'Lojas'], ['produtos', 'Produtos'], ['catalogo', 'Catálogo', nExtra], ['carteiras', 'Carteiras'], ['config', 'Configurações'], ['dados', 'Dados']];
  const q = normTxt(ui.adminQ || '');
  const search = ph => `<label class="searchbox" style="border:1.5px solid var(--line)">${ico('search')}<input id="admin-q" type="search" value="${esc(ui.adminQ || '')}" placeholder="${ph}" data-act-input="adminq"></label>`;
  let body = '';
  if (tab === 'resumo') {
    const today = DB.orders.filter(o => sameDay(o.createdAt, now()) && o.status !== 'recusado');
    const paid = DB.orders.filter(o => o.status !== 'recusado');
    const waitingCourier = DB.orders.filter(o => o.status === 'aguardando_motoboy' && now() - ((o.history.find(h => h.s === 'aguardando_motoboy') || {}).t || now()) > 5 * 60000);
    const rets = DB.orders.filter(o => o.ret && o.ret.status === 'solicitada');
    const reqs = DB.requests.filter(r => r.status === 'aberta' && !r.replies.length);
    const pick = role => DB.users.find(u => u.role === role && u.approved && !u.blocked);
    const asCards = [['cliente', 'user', 'Cliente'], ['mecanico', 'wrench', 'Oficina'], ['lojista', 'store', 'Loja'], ['motoboy', 'bike', 'Motoboy']].map(([r, i, l]) => { const u = pick(r); return u ? `<button class="ascard" data-act="as" data-id="${u.id}">${ico(i)}<b>${l}</b><span class="tiny muted ellipsis">${esc(displayName(u))}</span></button>` : ''; }).join('') + `<button class="ascard" data-act="as" data-id="visitante">${ico('search')}<b>Visitante</b><span class="tiny muted">sem cadastro</span></button>`;
    const attn = [[pend.length, 'cadastro(s) para aprovar', 'aprovacoes'], [active.filter(o => o.status === 'novo').length, 'pedido(s) esperando a loja aceitar', 'pedidos'], [waitingCourier.length, 'pedido(s) sem motoboy há mais de 5 min', 'pedidos'], [rets.length, 'pedido(s) de troca', 'pedidos'], [reqs.length, 'cotação(ões) por foto sem resposta', 'pedidos']].filter(x => x[0]);
    body = `<div class="stack" style="gap:8px"><p class="label">Ver o app como</p><div class="asgrid">${asCards}</div><p class="small muted">Você entra no app exatamente como essa pessoa vê, pode mexer em tudo, e volta pelo botão amarelo.</p></div>
      ${ONLINE ? (() => { const by = {}; DB.stores.forEach(st => { const w = feesOwed(DB.orders.filter(o => o.storeId === st.id)); if (w.total) by[st.id] = { st, ...w }; }); const L = Object.values(by); return L.length ? `<div class="card stack" style="gap:8px"><p class="label">Taxas a receber das lojas (pagamento direto)</p>${L.map(x => `<div class="row between"><span><b>${esc(x.st.name)}</b><br><span class="small muted">${x.n} pedido(s) · <a class="link" href="${waLink(x.st.whatsapp, `Olá! Aqui é do Partz. A taxa dos pedidos pagos direto para a loja ficou em ${brl(x.total)}.`)}" target="_blank" rel="noopener">cobrar no WhatsApp</a></span></span><span class="stack" style="gap:4px;align-items:flex-end"><b class="num">${brl(x.total)}</b><button class="btn sm" data-act="fees-settle" data-id="${x.st.id}">Recebi</button></span></div>`).join('')}</div>` : ''; })() : ''}
      ${(() => { const P = (DB.ads || []).filter(a => a.status === 'pendente'), A = (DB.ads || []).filter(a => adLive(a)); return P.length || A.length ? `<div class="card stack" style="gap:8px"><p class="label">Patrocinado</p>
        ${P.map(a => { const st = storeById(a.storeId) || {}; return `<div class="stack" style="gap:4px"><div class="row between"><span><b>${esc(st.name || '')}</b><br><span class="small muted">${esc(adWhat(a))} · ${adReach(a.reach)[1]} · ${a.days} dia(s)</span></span><b class="num">${brl(a.value)}</b></div><div class="row" style="gap:8px"><button class="btn sm good" data-act="ad-approve" data-id="${a.id}">${ico('check')} Recebi, colocar no ar</button><button class="link small" data-act="ad-refuse" data-id="${a.id}">Recusar</button></div></div>`; }).join('')}
        ${A.length ? `<p class="small muted">${A.length} patrocínio(s) no ar agora · ${brl(A.reduce((x, a) => x + a.value, 0))}</p>` : ''}</div>` : ''; })()}
      ${attn.length ? `<div class="card stack" style="gap:6px;border-left:5px solid var(--warn)"><p class="label">Precisa de atenção</p>${attn.map(([n, t, tb]) => `<button class="link" style="text-align:left" data-act="admin-tab" data-tab="${tb}"><b class="num">${n}</b> ${t}</button>`).join('')}</div>` : `<div class="banner good">${ico('check')}<div class="small">Nada precisando de atenção agora.</div></div>`}
      <div class="stats">
        <div class="card stat"><span class="small muted">Vendas hoje</span><b class="num">${brl(today.reduce((a, o) => a + o.subtotal, 0))}</b><span class="tiny muted">${today.length} pedido(s)</span></div>
        <div class="card stat"><span class="small muted">Receita Partz (total)</span><b class="num" style="color:var(--good)">${brl(paid.reduce((a, o) => a + o.fee, 0) + (DB.ads || []).filter(a => a.paidAt).reduce((a, b) => a + b.value, 0) + DB.sponsorBuys.reduce((a, b) => a + b.value, 0))}</b><span class="tiny muted">taxa + patrocinado</span></div>
        <div class="card stat"><span class="small muted">Em andamento</span><b class="num">${active.length}</b></div>
        <div class="card stat"><span class="small muted">Pessoas cadastradas</span><b class="num">${DB.users.filter(u => u.role !== 'admin').length}</b><span class="tiny muted">${DB.stores.filter(s => s.approved).length} lojas</span></div></div>
      <div class="stack" style="gap:8px"><p class="label">Pedidos em andamento</p>${active.length ? active.sort((a, b) => b.createdAt - a.createdAt).map(adminOrderRow).join('') : '<p class="small muted">Nenhum agora.</p>'}</div>`;
  }
  if (tab === 'pedidos') {
    const F = { andamento: ['Em andamento', o => !['entregue', 'recusado'].includes(o.status)], novos: ['Novos', o => o.status === 'novo'], trocas: ['Trocas', o => !!o.ret], entregues: ['Entregues', o => o.status === 'entregue'], cancelados: ['Cancelados', o => o.status === 'recusado'], todos: ['Todos', () => true] };
    const fk = ui.adminOF || 'andamento';
    const list = DB.orders.filter(F[fk][1]).filter(o => !q || normTxt(o.code + ' ' + o.buyerName + ' ' + ((storeById(o.storeId) || {}).name || '')).includes(q)).sort((a, b) => b.createdAt - a.createdAt);
    const reqs = DB.requests.filter(r => r.status === 'aberta');
    body = `${search('Número do pedido, cliente ou loja')}
      <div class="chips">${Object.entries(F).map(([k, [l]]) => `<button class="chip ${fk === k ? 'on' : ''}" data-act="admin-of" data-f="${k}">${l}</button>`).join('')}</div>
      ${list.length ? list.slice(0, 60).map(adminOrderRow).join('') : '<div class="empty"><p>Nenhum pedido aqui.</p></div>'}
      ${reqs.length ? `<p class="label" style="margin-top:8px">Cotações por foto abertas</p>${reqs.map(r => `<div class="card flat small"><b>${esc(r.buyerName)}</b> · ${esc(r.text || 'foto')} · ${r.replies.length} resposta(s) · ${time(r.createdAt)}</div>`).join('')}` : ''}`;
  }
  if (tab === 'pessoas') {
    const rk = ui.adminRole || '';
    const list = DB.users.filter(u => (!rk || u.role === rk) && (!q || normTxt(displayName(u) + ' ' + u.name + ' ' + phoneOf(u)).includes(q))).sort((a, b) => b.createdAt - a.createdAt);
    body = `${search('Nome, loja, oficina ou WhatsApp')}
      <div class="chips"><button class="chip ${rk ? '' : 'on'}" data-act="admin-role" data-r="">Todos</button>${['cliente', 'mecanico', 'lojista', 'motoboy'].map(r => `<button class="chip ${rk === r ? 'on' : ''}" data-act="admin-role" data-r="${r}">${ROLE_NAME[r]}</button>`).join('')}</div>
      ${list.map(u => `<div class="card row"><span class="avatar">${esc(initials(displayName(u)))}</span><button class="grow" style="background:none;border:0;padding:0;text-align:left;cursor:pointer;color:inherit;min-width:0" data-act="admin-user" data-id="${u.id}"><b class="ellipsis" style="display:block">${esc(displayName(u))}</b><span class="small muted">${ROLE_NAME[u.role]}${phoneOf(u) ? ' · ' + esc(phoneOf(u)) : ''}</span><br>${u.blocked ? '<span class="pill bad">Bloqueado</span>' : !u.approved ? '<span class="pill warn">Aguardando</span>' : ''}</button>
        ${u.role !== 'admin' ? `<button class="btn sm" data-act="as" data-id="${u.id}">Ver como</button>` : '<span class="pill accent">Você</span>'}</div>`).join('') || '<div class="empty"><p>Ninguém encontrado.</p></div>'}`;
  }
  if (tab === 'aprovacoes') body = pend.length ? pend.map(u => {
    const s = u.role === 'lojista' ? storeById(u.storeId) : null;
    const title = s ? s.name : u.role === 'mecanico' ? u.workshop : u.name;
    const lines = s ? [s.cnpj + (validCNPJ(s.cnpj) ? ' ✓' : ''), s.address, s.whatsapp] : u.role === 'mecanico' ? [u.name, u.doc, u.address, u.whatsapp] : [u.cpf, u.whatsapp, 'PIX: ' + u.pix, 'Moto: ' + u.bikePlate];
    const phone = s ? s.whatsapp : u.whatsapp;
    return `<div class="card stack" style="gap:8px"><div class="row between"><b>${esc(title)}</b><span class="pill info">${ROLE_NAME[u.role]}</span></div>
      <p class="small">${lines.map(esc).join('<br>')}</p>${u.facade ? `<img src="${esc(u.facade)}" alt="Fachada da oficina" style="border-radius:10px">` : ''}
      <a class="btn ghost sm" href="${waLink(phone, `Olá! Aqui é a equipe Partz sobre o seu cadastro (${title}).`)}" target="_blank" rel="noopener">${ico('chat')} Conversar no WhatsApp</a>
      <div class="grid2"><button class="btn danger" data-act="reject" data-id="${u.id}">Recusar</button><button class="btn good" data-act="approve" data-id="${u.id}">Aprovar</button></div></div>`;
  }).join('') : `<div class="empty"><h3>Nada para aprovar</h3></div>`;
  if (tab === 'lojas') body = DB.stores.filter(s => s.approved && (!q || normTxt(s.name).includes(q))).map(s => {
    const sp = RULES.sponsorStatus(s), owner = DB.users.find(u => u.role === 'lojista' && u.storeId === s.id);
    const sales = DB.orders.filter(o => o.storeId === s.id && o.status !== 'recusado');
    return `<div class="card stack" style="gap:6px"><div class="row between"><b>${esc(s.name)}</b>${stars(s)}</div>
      <div class="row wrap" style="gap:6px">${storeIsOpen(s) ? '<span class="pill good">Aberta</span>' : '<span class="pill neutral">Fechada</span>'}${s.blocked ? '<span class="pill bad">Bloqueada</span>' : ''}${s.turboLost ? '<span class="pill bad">TURBO perdido</span>' : `<span class="pill good">TURBO ${s.turboLate || 0}/${CONFIG.TURBO_MAX_LATE}</span>`}${sp.active ? `<span class="pill ${sp.eligible ? 'good' : 'warn'}">Patrocinado ${sp.eligible ? 'no ar' : 'pausado'}</span>` : ''}<span class="pill neutral">${s.deliveryMode === 'partz' ? 'Entrega Partz' : 'Entrega própria'}</span></div>
      <p class="small muted num">${sales.length} venda(s) · ${brl(sales.reduce((a, o) => a + o.subtotal, 0))} · ${DB.products.filter(p => p.storeId === s.id).length} peça(s)</p>
      <div class="grid2"><button class="btn sm ghost" data-act="admin-store" data-id="${s.id}">Ajustar</button>${owner ? `<button class="btn sm" data-act="as" data-id="${owner.id}">Ver como loja</button>` : ''}</div></div>`;
  }).join('');
  if (tab === 'lojas') body = search('Nome da loja') + body;
  if (tab === 'produtos') {
    const list = DB.products.filter(p => !q || normTxt(p.name + ' ' + ((storeById(p.storeId) || {}).name || '')).includes(q));
    body = `${search('Peça ou loja')}<p class="small muted">${list.length} peça(s). Toque para mudar preço, estoque, prazo ou esconder da busca.</p>
      ${list.slice(0, 60).map(p => `<button class="card row" style="width:100%;text-align:left;cursor:pointer;border:0;color:inherit" data-act="admin-prod" data-id="${p.id}"><div style="width:48px;flex:none">${photo(p)}</div>
        <span class="grow" style="min-width:0"><b class="small ellipsis" style="display:block">${esc(p.name)}</b><span class="tiny muted">${esc((storeById(p.storeId) || {}).name || '')}</span><br><span class="small num">Mec ${brl(p.priceMec)} · Cli ${brl(p.priceCli)}</span></span>
        <span class="stack" style="gap:4px;align-items:flex-end">${p.hidden ? '<span class="pill bad">Escondida</span>' : ''}${p.inStock ? '' : '<span class="pill warn">Sem estoque</span>'}${p.sponsored ? '<span class="tag">Patrocinado</span>' : ''}</span></button>`).join('')}
      <p class="label" style="margin-top:8px">Vídeos do Descobrir</p>
      ${DB.videos.map(v => `<div class="card flat row"><span class="grow small"><b>${esc(stripTags(v.hook))}</b><br><span class="muted">${esc(v.authorName)} · ${v.likes} curtidas</span></span><button class="btn sm danger" data-act="video-del" data-id="${v.id}">Tirar do ar</button></div>`).join('')}`;
  }
  if (tab === 'catalogo') {
    const del = (kind, v, p = '') => `<button class="btn sm danger" data-act="extra-del" data-kind="${kind}" data-v="${esc(v)}" data-p="${esc(p)}" aria-label="Remover ${esc(v)}">×</button>`;
    const brands = Object.entries(DB.extra.vb).flatMap(([t, bs]) => bs.map(b => [t, b]));
    const models = Object.entries(DB.extra.vm).flatMap(([k, ms]) => ms.map(m => [k, m]));
    body = `<p class="small muted">Marcas e modelos de carro, moto, van e caminhão, e categorias que lojistas, mecânicos e clientes adicionaram. Remova o que estiver errado ou duplicado.</p>
      <div class="card stack" style="gap:6px"><p class="label">Marcas adicionadas</p>${brands.map(([t, b]) => `<div class="row between"><span><span class="muted small">${esc(t)}</span> ${esc(b)}</span>${del('brand', b, t)}</div>`).join('') || '<p class="small muted">Nenhuma.</p>'}</div>
      <div class="card stack" style="gap:6px"><p class="label">Modelos adicionados</p>${models.map(([k, m]) => `<div class="row between"><span><span class="muted small">${esc(k.split('|')[0])}</span> ${esc(k.split('|')[1])} <b>${esc(m)}</b></span>${del('model', m, k)}</div>`).join('') || '<p class="small muted">Nenhum.</p>'}</div>
      <div class="card stack" style="gap:6px"><p class="label">Categorias adicionadas</p>${DB.extra.cats.map(c => `<div class="row between"><span>${esc(c)}</span>${del('cat', c)}</div>`).join('') || '<p class="small muted">Nenhuma.</p>'}</div>`;
  }
  if (tab === 'config') {
    const o = ownerUser();
    body = `<div class="card stack"><p class="label">Regras e valores</p>
      ${CONFIG_FIELDS.map(([k, l, unit, show]) => `<label class="cfgrow"><span class="small">${l}</span><span class="row" style="gap:6px"><input class="input num" id="cfg-${k}" inputmode="decimal" value="${String(show ? show(CONFIG[k]) : CONFIG[k]).replace('.', ',')}"><span class="small muted" style="min-width:34px">${unit}</span></span></label>`).join('')}
      <label class="field"><span>WhatsApp do Partz (recebe pedidos de aprovação e ajuda)</span><input class="input" id="cfg-PARTZ_WHATSAPP" inputmode="tel" value="${esc(CONFIG.PARTZ_WHATSAPP)}"></label>
      <label class="check"><input type="checkbox" id="cfg-SHOW_DEMO" ${CONFIG.SHOW_DEMO ? 'checked' : ''}><span>Mostrar “perfis de demonstração” para quem abre o app (desligue antes de lançar)</span></label>
      <p class="small muted">A taxa nova vale para os pedidos daqui para frente. Os antigos mantêm a taxa da época.</p>
      <p class="err-msg" id="cfg-err" role="alert"></p>
      <button class="btn primary block" data-act="cfg-save">Salvar configurações</button></div>
    <div class="card stack"><p class="label">Seu acesso</p>
      <p class="small">Entre pela tela <b>Entrar</b> com o WhatsApp <b>${esc(maskPhone(CONFIG.OWNER_PHONE))}</b> e você cai direto neste painel.</p>
      <label class="field"><span>Seu nome</span><input class="input" id="own-n" value="${esc(o.name)}"></label>
      <button class="btn ghost block" data-act="own-save">Salvar nome</button>
      <button class="btn ghost block" data-act="logout">${ico('x')} Sair do painel</button></div>`;
  }
  if (tab === 'carteiras') {
    const people = DB.users.filter(u => ['lojista', 'mecanico', 'motoboy'].includes(u.role) && u.approved).map(u => ({ u, L: ledger(u) }));
    const tot = k => people.reduce((a, x) => a + x.L[k], 0);
    const wds = DB.withdrawals.slice().sort((a, b) => b.t - a.t).slice(0, 15);
    body = `<div class="stats"><div class="card stat"><span class="small muted">Disponível nas carteiras</span><b class="num">${brl(tot('available'))}</b></div><div class="card stat"><span class="small muted">A liberar</span><b class="num">${brl(tot('toReceive'))}</b></div><div class="card stat"><span class="small muted">Já sacado</span><b class="num">${brl(tot('withdrawn'))}</b></div><div class="card stat"><span class="small muted">Saques</span><b class="num">${DB.withdrawals.length}</b></div></div>
      <p class="small muted">Quanto cada loja, oficina e motoboy tem para receber. Em produção esse dinheiro fica na subconta de cada um no parceiro de pagamento, não no caixa do Partz.</p>
      ${people.map(({ u, L }) => `<div class="card row"><span class="avatar">${esc(initials(displayName(u)))}</span><span class="grow" style="min-width:0"><b class="ellipsis" style="display:block">${esc(displayName(u))}</b><span class="small muted">${ROLE_NAME[u.role]} · a receber ${brl(L.toReceive)} · sacado ${brl(L.withdrawn)}</span></span><b class="num">${brl(L.available)}</b></div>`).join('')}
      <p class="label" style="margin-top:8px">Últimos saques</p>
      ${wds.map(w => { const u = userById(w.userId); return `<div class="card flat row between small"><span>${esc(u ? displayName(u) : '?')} · PIX ${esc(w.pix)}<br><span class="muted">${dateShort(w.t)} ${time(w.t)}</span></span><b class="num">${brl(w.amount)}</b></div>`; }).join('') || '<p class="small muted">Nenhum saque ainda.</p>'}`;
  }
  if (tab === 'dados') {
    body = `<div class="card stack"><p class="label">Cópia de segurança</p>
      <p class="small">Baixe tudo (pessoas, lojas, peças, pedidos, configurações) num arquivo. Serve para guardar ou passar para outro aparelho.</p>
      <button class="btn primary block" data-act="backup">Baixar cópia de tudo</button>
      <label class="btn ghost block">Restaurar de um arquivo<input type="file" accept=".json,application/json" hidden data-act-change="restore"></label></div>
    <div class="card stack"><p class="label">Recomeçar</p><p class="small">Volta aos dados de exemplo. Seu acesso de dono e as configurações continuam.</p>
      <button class="btn danger block" data-act="reset">Apagar dados de teste e recomeçar</button></div>`;
  }
  return { keepScroll: true, html: `<div class="view"><div class="row between" style="margin-bottom:6px"><h1>Painel do dono</h1><span class="pill accent">${ico('shield')} ${esc(ownerUser().name.split(' ')[0])}</span></div>
    <nav class="tabs" role="tablist">${tabs.map(([k, l, n]) => `<button role="tab" aria-selected="${tab === k}" class="${tab === k ? 'on' : ''}" data-act="admin-tab" data-tab="${k}">${l}${n ? `<span class="count">${n}</span>` : ''}</button>`).join('')}</nav>
    <div class="stack">${body}</div></div>` };
};

/* ---------- Conta ---------- */
VIEWS.conta = (_, u) => {
  const roleName = { cliente: 'Cliente', mecanico: 'Mecânico / Oficina', lojista: 'Lojista', motoboy: 'Motoboy parceiro', admin: 'Equipe Partz' }[u.role];
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.navigator.standalone;
  const cars = garage(u);
  const row = (inner, attrs) => `<${attrs.startsWith('href') ? 'a' : 'button'} class="menurow" ${attrs}>${inner}${ico('chev')}</${attrs.startsWith('href') ? 'a' : 'button'}>`;
  return `<div class="view stack lg">
    <div class="row"><span class="avatar" style="width:56px;height:56px;font-size:1.4rem">${initials(u.name)}</span><div class="grow"><h2>${esc(u.role === 'mecanico' ? u.workshop : u.name)}</h2><p class="small muted">${roleName} ${u.approved ? '' : '· <span class="pill warn">aguardando aprovação</span>'}</p></div></div>
    ${u.role === 'mecanico' ? `<div class="card stack" style="gap:6px"><p class="label">Preço Parceiro</p>${u.approved ? '<p><span class="pill good">Liberado</span> Você vê o preço de mecânico em todas as lojas.</p>' : '<p><span class="pill warn">Em aprovação</span></p><a class="link" href="#aguardando">Pedir aprovação no WhatsApp</a>'}</div>` : ''}
    ${ONLINE && u.role !== 'admin' ? pushBanner('Ative os avisos para saber quando seu pedido sair para entrega.') : ''}
    <div class="card list">
      ${['cliente', 'mecanico'].includes(u.role) ? row(`${ico('home')}<span class="grow">Minha garagem<br><span class="small muted">${cars.length ? cars.map(c => esc(c.model)).join(', ') : 'Nenhum carro'}</span></span>`, 'href="#garagem"') : ''}
      ${['cliente', 'mecanico'].includes(u.role) ? row(`${ico('pin')}<span class="grow">Meus endereços<br><span class="small muted ellipsis">${esc(ui.address.label)}</span></span>`, 'data-act="addr"') : ''}
      ${ui.installEvt ? row(`${ico('plus')}<span class="grow">Instalar o app na tela inicial</span>`, 'data-act="install"') : ''}
      ${isIOS ? `<div class="menurow">${ico('share')}<span class="grow small">No iPhone: toque em Compartilhar e depois em “Adicionar à Tela de Início”.</span></div>` : ''}
      ${['lojista', 'mecanico', 'motoboy'].includes(u.role) ? row(`${ico('pix')}<span class="grow">Carteira<br><span class="small muted">${brl(ledger(u).available)} para sacar</span></span>`, 'href="#carteira"') : ''}
      ${row(`${ico('chat')}<span class="grow">Ajuda pelo WhatsApp</span>`, `href="${waLink(CONFIG.PARTZ_WHATSAPP, 'Olá! Preciso de ajuda com o Partz.')}" target="_blank" rel="noopener"`)}
      ${row(`${ico('info')}<span class="grow">Rever as dicas das telas</span>`, 'data-act="tips-reset"')}
      ${u.role === 'admin' ? row(`${ico('shield')}<span class="grow">Painel do dono</span>`, 'href="#admin"') : ''}
      ${CONFIG.SHOW_DEMO && u.role !== 'admin' ? row(`${ico('user')}<span class="grow">Trocar de perfil (demonstração)</span>`, 'href="#demo"') : ''}
      <a class="menurow" href="#termos">${ico('info')}<span class="grow">Termos e privacidade</span>${ico('chev')}</a>
      <button class="menurow" style="color:var(--bad)" data-act="logout">${ico('x')}<span class="grow">Sair</span></button>
    </div>
    <p class="small muted" style="text-align:center">Partz · protótipo ${demoFlag}<br>Dados salvos só neste aparelho.</p>
  </div>`;
};
/* ---------- Garagem: vários veículos ---------- */
function garage(u) {
  if (!u) return [];
  if (!u.cars) u.cars = [];
  return u.cars;
}
VIEWS.garagem = (_, u) => {
  const cars = garage(u);
  return `<div class="view stack lg">
    ${backBtn('inicio')}
    <div class="pagehead"><h1>Minha garagem</h1><p class="muted">Carro, moto, van ou caminhão. Toque no veículo para ver só as peças que servem nele.</p></div>
    <div class="stack">${cars.map((c, i) => { const on = ui.car && ui.car.model === c.model && ui.car.brand === c.brand && (ui.car.type || 'Carro') === (c.type || 'Carro'); return `<div class="card row ${on ? 'picked' : ''}">
      <button class="grow row" style="background:none;border:0;padding:0;text-align:left;cursor:pointer;color:inherit" data-act="garage-pick" data-i="${i}"><span class="avatar">${vehIcon(c)}</span><span class="grow"><b>${esc(carName(c))}</b><br><span class="small muted">${esc(c.type || 'Carro')}</span>${on ? '<br><span class="small" style="color:var(--good)">Selecionado</span>' : ''}</span></button>
      <button class="btn sm danger" data-act="garage-del" data-i="${i}" aria-label="Tirar ${esc(carName(c))} da garagem">×</button></div>`; }).join('') || '<div class="empty"><p>Nenhum veículo ainda.</p></div>'}</div>
    <button class="btn ghost block" data-act="garage-none">Ver peças de todos os veículos</button>
    <form class="card stack" data-form="garage" novalidate>
      <p class="label">Adicionar veículo</p>
      ${vehiclePicker('g')}
      <p class="err-msg" id="form-err" role="alert"></p>
      <button class="btn primary block" type="submit">Adicionar à garagem</button>
    </form>
  </div>`;
};
/* ---------- Entrar com WhatsApp (código simulado) ---------- */
VIEWS.entrar = () => {
  if (ONLINE) return { noNav: true, html: `<div class="view stack lg">
    ${backBtn('boas-vindas')}
    <div class="pagehead"><h1>Entrar</h1><p class="muted">Use o WhatsApp e a senha do seu cadastro.</p></div>
    ${ui.needLogin ? `<div class="banner info">${ico('info')}<div class="small"><b>${ui.afterLogin === 'pagamento' || ui.afterLogin === 'carrinho' ? 'Para pagar, entre ou crie sua conta.' : 'Para continuar, entre ou crie sua conta.'}</b> Leva 1 minuto e seu carrinho fica guardado.</div></div>` : ''}
    <form class="stack lg" data-form="login-pw" novalidate>
      ${field('phone', 'Seu WhatsApp', `inputmode="tel" data-mask="phone" placeholder="(11) 90000-0000" autocomplete="tel" value="${esc((ui.login || {}).phone || '')}"`)}
      ${field('senha', 'Senha', 'type="password" autocomplete="current-password"')}
      <p class="err-msg" id="form-err" role="alert"></p>
      <button class="btn primary block xl" type="submit">Entrar</button></form>
    <p class="small muted">Esqueceu a senha? <a class="link" href="${waLink(CONFIG.PARTZ_WHATSAPP, 'Olá, Partz! Esqueci a senha do app. Meu WhatsApp é ')}" target="_blank" rel="noopener">Fale com o Partz</a></p>
    <p class="small muted">Ainda não tem conta? <a class="link" href="#boas-vindas">Criar cadastro</a></p>
    ${me() ? '' : `<button class="btn ghost block" data-act="guest">Continuar sem cadastro</button>`}
  </div>` };
  const step = ui.login && ui.login.code ? 2 : 1;
  return { noNav: true, html: `<div class="view stack lg">
    ${backBtn('boas-vindas')}
    <div class="pagehead"><h1>Entrar</h1><p class="muted">Sem senha: mandamos um código de 4 números no seu WhatsApp.</p></div>
    ${ui.needLogin ? `<div class="banner info">${ico('info')}<div class="small"><b>${ui.afterLogin === 'pagamento' || ui.afterLogin === 'carrinho' ? 'Para pagar, entre ou crie sua conta.' : 'Para continuar, entre ou crie sua conta.'}</b> Leva 1 minuto e seu carrinho fica guardado.</div></div>` : ''}
    ${step === 1 ? `<form class="stack lg" data-form="login1" novalidate>
      ${field('phone', 'Seu WhatsApp', `inputmode="tel" data-mask="phone" placeholder="(11) 90000-0000" autocomplete="tel" value="${esc((ui.login || {}).phone || '')}"`)}
      <p class="err-msg" id="form-err" role="alert"></p>
      <button class="btn primary block xl" type="submit">Receber código</button></form>
      <p class="small muted">Teste com (11) 98888-1001 (cliente), (11) 97777-2002 (oficina), (11) 91111-0001 (loja) ou (11) 96666-4004 (motoboy).</p>`
    : `<form class="stack lg" data-form="login2" novalidate>
      <div class="banner info">${ico('chat')}<div class="small">Código enviado para <b>${esc(ui.login.phone)}</b>.<br>${demoFlag}: o código é <b class="num">${ui.login.code}</b></div></div>
      <label class="field"><span>Código</span><input class="input codeinput num" id="f-code" name="code" inputmode="numeric" maxlength="4" autocomplete="one-time-code" placeholder="0000"></label>
      <p class="err-msg" id="form-err" role="alert"></p>
      <button class="btn primary block xl" type="submit">Entrar</button>
      <button type="button" class="link" data-act="login-back">Usar outro número</button></form>`}
    <p class="small muted">Ainda não tem conta? <a class="link" href="#boas-vindas">Criar cadastro</a></p>
    ${me() ? '' : `<button class="btn ghost block" data-act="guest">Continuar sem cadastro</button>`}
    ${CONFIG.SHOW_DEMO ? '<p class="small muted">Só testando? <a class="link" href="#demo">Entrar com um perfil de demonstração</a></p>' : ''}
  </div>` };
};
VIEWS.demo = () => {
  const roleName = { cliente: 'Cliente', mecanico: 'Mecânico', lojista: 'Lojista', motoboy: 'Motoboy', admin: 'Admin Partz' };
  const list = DB.users.filter(u => u.role !== 'admin' && (u.role !== 'lojista' || storeById(u.storeId)));
  return { noNav: true, html: `<div class="view stack">
    ${backBtn('entrar')}
    <div class="pagehead"><h1>Perfis de demonstração</h1><p class="muted">Abra duas abas com perfis diferentes (ex.: cliente e lojista) para ver o pedido chegar com som.</p></div>
    <div class="card list">${list.map(u => `<button class="row" style="width:100%;background:none;border:0;padding:12px 0;text-align:left;cursor:pointer" data-act="login" data-id="${u.id}">
      <span class="avatar">${esc(initials(u.role === 'lojista' ? storeById(u.storeId).name : u.name))}</span>
      <span class="grow"><b>${esc(u.role === 'lojista' ? storeById(u.storeId).name : u.role === 'mecanico' ? u.workshop : u.name)}</b><br><span class="small muted">${roleName[u.role]}${u.role === 'mecanico' ? ' · ' + esc(u.name) : ''}</span></span>
      ${u.approved ? '' : '<span class="pill warn">Aguardando</span>'}</button>`).join('')}</div>
  </div>` };
};
function findUserByPhone(phone) {
  const d = onlyDigits(phone).replace(/^55/, '');
  if (d === CONFIG.OWNER_PHONE) return ownerUser();
  return DB.users.find(u => onlyDigits(u.whatsapp).replace(/^55/, '') === d) || DB.users.find(u => u.role === 'lojista' && storeById(u.storeId) && onlyDigits(storeById(u.storeId).whatsapp).replace(/^55/, '') === d);
}
/* Busca de endereço (OpenStreetMap / Nominatim, grátis). Dá a localização certa para calcular a entrega. */
async function geocode(q, limit = 5) {
  q = String(q || '').trim(); if (q.length < 4) return [];
  const c = CONFIG.CENTER, box = [c.lng - 0.6, c.lat + 0.45, c.lng + 0.6, c.lat - 0.45].join(',');
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=${limit}&countrycodes=br&accept-language=pt-BR&viewbox=${box}&q=${encodeURIComponent(q)}`;
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 6000);
    const r = await fetch(url, { signal: ctl.signal }); clearTimeout(t);
    if (!r.ok) return [];
    return (await r.json()).map(x => ({ label: String(x.display_name || '').split(',').slice(0, 3).map(p => p.trim()).join(', '), full: x.display_name, lat: +x.lat, lng: +x.lon })).filter(x => isFinite(x.lat) && isFinite(x.lng));
  } catch (e) { return []; }
}
let addrPick = null, addrTimer = null;
function addrSuggest(q) {
  clearTimeout(addrTimer); addrPick = null;
  const box = $('#addr-sug'); if (!box) return;
  if (String(q).trim().length < 4) { box.innerHTML = ''; return; }
  addrTimer = setTimeout(async () => {
    box.innerHTML = '<p class="small muted">Procurando…</p>';
    const L = await geocode(q);
    if (!$('#addr-sug')) return;
    box.innerHTML = L.length ? L.map((x, i) => `<button type="button" class="opt" data-act="addr-pick" data-i="${i}">${ico('pin')}<span class="grow"><b>${esc(x.label)}</b><small>${esc(x.full)}</small></span></button>`).join('') : '<p class="small muted">Não achamos. Confira o nome da rua e o bairro, ou use a sua localização.</p>';
    box._list = L;
  }, 700);
}
function addrModal() {
  const u = me(), a = ui.address, saved = (u && u.addresses) || [];
  modal(`<div class="row between"><h3>Onde entregar?</h3><button class="iconbtn" style="background:var(--surface-2);color:var(--ink)" data-act="modal-close" aria-label="Fechar">${ico('x')}</button></div>
    ${saved.length ? `<div class="stack" style="gap:6px">${saved.map((s, i) => `<button class="opt" data-act="addr-use" data-i="${i}">${ico('pin')}<span class="grow"><b>${esc(s.name)}</b><small>${esc(s.label)}${s.comp ? ', ' + esc(s.comp) : ''}</small></span></button>`).join('')}</div>` : ''}
    <button class="btn ghost block" data-act="geo">${ico('pin')} Usar minha localização</button>
    <label class="field"><span>Rua, número e bairro</span><input class="input" id="addr-input" value="${esc(a.label === CONFIG.CENTER.label ? '' : a.label)}" placeholder="Ex.: Rua Conde de Bonfim, 500, Tijuca" autocomplete="street-address" data-act-input="addr-q"></label>
    <div class="stack" id="addr-sug" style="gap:6px"></div>
    <div class="grid2"><label class="field"><span>Complemento</span><input class="input" id="addr-comp" value="${esc(a.comp || '')}" placeholder="Apto, bloco"></label>
    <label class="field"><span>Ponto de referência</span><input class="input" id="addr-ref" value="${esc(a.ref || '')}" placeholder="Perto de…"></label></div>
    ${u ? `<div class="field"><span>Salvar como</span><div class="seg">${['Casa', 'Trabalho', 'Oficina'].map((n, i) => `<label><input type="radio" name="addr-name" value="${n}" ${i === 0 ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div></div>` : ''}
    <p class="small muted">Escolha o endereço na lista: é com ele que a gente calcula a distância e a entrega.</p>
    <p class="err-msg" id="addr-err" role="alert"></p>
    <button class="btn primary block" data-act="addr-save">Salvar endereço</button>`);
}

/* ---------- Descobrir (feed de vídeos) ---------- */
const vidCache = {};
VIEWS.descobrir = (_, u) => {
  const vids = DB.videos.slice().sort((a, b) => b.createdAt - a.createdAt);
  const canPost = u && ['lojista', 'mecanico'].includes(u.role) && u.approved;
  return { noTop: true, html: `<div class="feed" id="feed">${vids.map(v => {
    const p = productById(v.productId); const s = p && storeById(p.storeId);
    const liked = DB.likes[v.id + ':' + (u ? u.id : 'anon')];
    return `<section class="clip" data-clip="${v.id}">
      ${v.hasFile ? `<video data-vid="${v.id}" muted loop playsinline preload="metadata"></video>` : `<div class="poster" style="--h:${v.hue}"><div class="shine"></div><span class="big" aria-hidden="true">${productById(v.productId) ? illSVG(illKey(productById(v.productId))) : ''}</span><p class="hook">${v.hook}</p></div>`}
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
let feedObs = null, feedNear = null;
function setupFeed() {
  const feed = $('#feed'); if (!feed) return;
  const load = async el => { if (el.dataset.loading) return; el.dataset.loading = '1'; const url = await getVideoURL(el.dataset.vid); if (url && el.isConnected) { el.src = url; el.muted = ui.muted; if (el.dataset.want) el.play().catch(() => {}); } };
  feedObs && feedObs.disconnect(); feedNear && feedNear.disconnect();
  if (ONLINE && 'IntersectionObserver' in window) { feedNear = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { const v = e.target.querySelector('video[data-vid]'); if (v) load(v); } }), { root: feed, rootMargin: '100% 0px' }); $$('.clip', feed).forEach(c => feedNear.observe(c)); }
  else $$('video[data-vid]').forEach(load);
  if ('IntersectionObserver' in window) {
    feedObs = new IntersectionObserver(es => es.forEach(e => { const v = e.target.querySelector('video'); if (!v) return; if (e.isIntersecting) { v.dataset.want = '1'; v.play().catch(() => {}); } else { delete v.dataset.want; v.pause(); } }), { root: feed, threshold: 0.6 });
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
  let extra = {};
  if (ONLINE) {
    const prog = m => { const el = $('#v-dur'); if (el) el.textContent = m; };
    let blob = file;
    if (blob.size > VID_MAX) {
      prog('Deixando o vídeo mais leve… leva mais ou menos o tempo do vídeo. Não feche esta tela.');
      blob = await shrinkVideo(file, p => prog(`Deixando o vídeo mais leve… ${Math.round(p * 100)}%`)).catch(e => { console.warn(e); return null; });
    }
    if (!blob || blob.size > VID_MAX) { prog(''); return err(`Vídeo muito pesado para enviar${blob ? ` (${(blob.size / 1e6).toFixed(0)} MB)` : ''}. Grave de novo em 720p (iPhone: Ajustes → Câmera → Gravar Vídeo → 720p) ou com menos de 60 s.`); }
    try { const n = await cloud.uploadVideo(id, blob, (i, n) => prog(`Enviando o vídeo… ${Math.round(i / n * 100)}%`)); extra = { mime: blob.type || 'video/mp4', chunks: n, size: blob.size }; }
    catch (e) { prog(''); return err('Não deu para enviar o vídeo: ' + (e.code === 'permission-denied' ? 'seu cadastro precisa estar aprovado.' : 'confira a internet e tente de novo.')); }
    prog('Vídeo enviado.');
  }
  await putVideo(id, file);
  const s = u.role === 'lojista' ? storeById(u.storeId) : null;
  DB.videos.push({ id, authorId: u.id, storeId: s ? s.id : null, mechanicId: u.role === 'mecanico' ? u.id : null, authorName: s ? s.name : u.workshop, productId: form.productId.value, hook: esc(form.hook.value.trim()), caption: form.caption.value.trim(), likes: 0, hue: 40, icon: '🎬', hasFile: true, createdAt: now(), ...extra });
  save(); toast(`${ico('check')} Vídeo publicado`); go('descobrir');
}
function videoDuration(file) { return new Promise(res => { try { const v = document.createElement('video'); v.preload = 'metadata'; v.onloadedmetadata = () => { res(v.duration); URL.revokeObjectURL(v.src); }; v.onerror = () => res(0); v.src = URL.createObjectURL(file); } catch (e) { res(0); } }); }
let idb = null;
function openIDB() { return new Promise(res => { if (idb) return res(idb); try { const r = indexedDB.open('partz-media', 1); r.onupgradeneeded = () => r.result.createObjectStore('videos'); r.onsuccess = () => { idb = r.result; res(idb); }; r.onerror = () => res(null); } catch (e) { res(null); } }); }
async function putVideo(id, blob) { vidCache[id] = URL.createObjectURL(blob); const d = await openIDB(); if (!d) return; try { d.transaction('videos', 'readwrite').objectStore('videos').put(blob, id); } catch (e) {} }
/* Vídeos no modo online: até 12 MB vão direto; maiores são regravados em 540p antes de enviar. */
const VID_MAX = 12e6;
function shrinkVideo(file, onProgress) {
  return new Promise((resolve, reject) => {
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return reject(new Error('sem MediaRecorder'));
    const v = document.createElement('video'); v.playsInline = true; v.preload = 'auto';
    const url = URL.createObjectURL(file); v.src = url;
    v.onerror = () => reject(new Error('vídeo ilegível'));
    v.onloadedmetadata = async () => {
      const scale = Math.min(1, 540 / Math.min(v.videoWidth, v.videoHeight));
      const w = Math.round(v.videoWidth * scale / 2) * 2, h = Math.round(v.videoHeight * scale / 2) * 2;
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d');
      const stream = cv.captureStream(30);
      try { const ac = new (window.AudioContext || window.webkitAudioContext)(); const src = ac.createMediaElementSource(v), dst = ac.createMediaStreamDestination(); src.connect(dst); dst.stream.getAudioTracks().forEach(t => stream.addTrack(t)); } catch (e) {}
      const type = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
      const rec = new MediaRecorder(stream, { mimeType: type || undefined, videoBitsPerSecond: 1200000, audioBitsPerSecond: 64000 });
      const parts = []; rec.ondataavailable = e => e.data && e.data.size && parts.push(e.data);
      rec.onstop = () => { URL.revokeObjectURL(url); resolve(new Blob(parts, { type: (type || 'video/mp4').split(';')[0] })); };
      const draw = () => { if (v.ended || v.paused) return; g.drawImage(v, 0, 0, w, h); onProgress && v.duration && onProgress(Math.min(1, v.currentTime / v.duration)); requestAnimationFrame(draw); };
      v.onended = () => setTimeout(() => rec.state !== 'inactive' && rec.stop(), 200);
      rec.start(1000);
      try { await v.play(); draw(); } catch (e) { if (rec.state !== 'inactive') rec.stop(); reject(e); }
    };
  });
}
async function getVideoURL(id) {
  if (vidCache[id]) return vidCache[id];
  const meta = DB.videos.find(x => x.id === id);
  if (ONLINE && cloud && meta && meta.chunks) {
    try { const b = await cloud.loadVideo(id, meta.mime); if (b) return (vidCache[id] = URL.createObjectURL(b)); } catch (e) { console.warn('[partz] vídeo', e); }
  }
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

/* ============================ ALERTA DA LOJA, AVISOS, DICAS ============================ */
function storeAlarm() {
  const u = me();
  const away = ['demo', 'entrar', 'boas-vindas', 'cadastro', 'aguardando'].includes(currentRoute);
  const pend = u && u.role === 'lojista' && !away ? DB.orders.filter(o => o.storeId === u.storeId && o.status === 'novo').sort((a, b) => a.createdAt - b.createdAt) : [];
  let el = document.getElementById('alarm');
  if (!pend.length) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'alarm'; el.className = 'alarm'; el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-label', 'Pedido novo'); document.body.appendChild(el); }
  const o = pend[0];
  el.innerHTML = `<div class="alarm-in">
    <div class="alarm-top">${ico('bell')} PEDIDO NOVO${pend.length > 1 ? ` <span class="pill" style="background:var(--dark);color:var(--on-dark)">+${pend.length - 1} na fila</span>` : ''}</div>
    <p class="alarm-code num">${o.code}</p>
    <p class="alarm-items">${o.items.map(i => `<b>${i.qty}×</b> ${esc(i.name)}`).join('<br>')}</p>
    <p>${esc(o.buyerName)}${o.buyerRole === 'mecanico' ? ' (mecânico)' : ''} · ${o.deliveryMode === 'retirada' ? 'vai retirar na loja' : fmtKm(o.dist)} · você recebe <b class="num">${brl(o.subtotal - o.fee)}</b></p>
    <p class="alarm-timer num" data-eta="${o.id}">${etaText(o)}</p>
    <div class="grid2"><button class="btn xxl ghost" style="border-color:var(--accent-ink);color:var(--accent-ink)" data-act="order-refuse" data-id="${o.id}">Recusar</button><button class="btn xxl dark" data-act="order-accept" data-id="${o.id}">Aceitar</button></div>
    <button class="link" style="color:var(--accent-ink)" data-act="alarm-mute">${ui.alarmMuted ? 'Som desligado · tocar de novo' : 'Silenciar o som'}</button>
  </div>`;
}
/* Pedido sem resposta da loja é cancelado e o cliente é avisado. */
function expireOrders() {
  let changed = false;
  DB.orders.forEach(o => { if (o.status === 'novo' && now() - o.createdAt > CONFIG.ACCEPT_MIN * 60000) { setStatus(o, 'recusado'); o.reason = 'sem_resposta'; changed = true; } });
  if (changed) { save(); if (LIVE.has(currentRoute)) { const y = window.scrollY; render(); window.scrollTo(0, y); } else storeAlarm(); }
}
let tickN = 0;
setInterval(() => {
  tickN++;
  $$('[data-eta]').forEach(el => { const o = DB.orders.find(x => x.id === el.dataset.eta); if (o) el.textContent = etaText(o, el.dataset.short); });
  if (tickN % 5 === 0) expireOrders();
  if (tickN % 6 === 0 && document.getElementById('alarm') && !ui.alarmMuted) ding(true);
}, 1000);

function buyerAlerts(u, local) {
  const first = !ui.seen || local; ui.seen = ui.seen || {};
  const msgs = [];
  DB.orders.filter(o => o.buyerId === u.id).forEach(o => {
    const key = o.status + '|' + (o.ret ? o.ret.status : '');
    const prev = ui.seen[o.id]; ui.seen[o.id] = key;
    if (!first && prev && prev !== key) msgs.push(`${o.code}: ${o.ret && prev.split('|')[1] !== o.ret.status ? RETURN_TXT[o.ret.status] : statusText(o)}`);
  });
  DB.requests.filter(r => r.buyerId === u.id).forEach(r => {
    const prev = ui.seen[r.id]; ui.seen[r.id] = r.replies.length;
    if (!first && prev !== undefined && r.replies.length > prev) msgs.push(`Nova resposta na sua cotação: ${brl(r.replies[r.replies.length - 1].price)}`);
  });
  if (msgs.length) { ding(false); toast(`${ico('bell')} ${esc(msgs[0])}`, '', 5000); sysNotify('Partz', msgs[0]); }
}

const TIPS = {
  inicio: 'Escolha seu veículo (carro, moto, van ou caminhão): a gente mostra só as peças que servem nele. Não sabe o nome da peça? Toque num sintoma ou mande uma foto.',
  loja: `Quando chega pedido, a tela toda fica amarela e toca até você aceitar. Sem resposta em ${CONFIG.ACCEPT_MIN} minutos, o pedido é cancelado.`,
  motoboy: 'Fique online para ver entregas perto. Na entrega, peça ao cliente o código de 4 números.',
  oficina: 'Monte o orçamento com Preço Parceiro + sua mão de obra e mande o link no WhatsApp. O cliente vê só o total.',
  descobrir: 'Arraste para cima para ver mais vídeos. COMPRAR AGORA leva direto para a peça.',
  pedido: 'Guarde o código de 4 números. Você passa para quem entregar só na hora de receber.'
};
function tipsSeen() { try { return JSON.parse(safe.get('partz:tips') || '{}'); } catch (e) { return {}; } }
function tipHTML(r) { return TIPS[r] && !tipsSeen()[r] ? `<div class="tip" role="note">${ico('info')}<span class="grow small">${TIPS[r]}</span><button class="btn sm primary" data-act="tip-ok" data-r="${r}">Entendi</button></div>` : ''; }
function netBanner() {
  let el = document.getElementById('offline');
  if (navigator.onLine !== false) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'offline'; el.className = 'offline'; el.setAttribute('role', 'status'); el.innerHTML = `${ico('warn')}<span>Sem internet. O que você fizer fica salvo e segue quando a conexão voltar.</span>`; document.body.appendChild(el); }
}
window.addEventListener('online', netBanner); window.addEventListener('offline', netBanner);

/* ---------- Planilha de produtos ---------- */
const CSV_HEAD = 'nome;categoria;preco_mecanico;preco_cliente;tipo;marca;modelo;ano_de;ano_ate;tempo;estoque';
const CSV_EX = 'Pastilha de freio dianteira;Freios;98,00;139,00;Carro;Chevrolet;Onix;2013;2024;turbo;sim\nKit relação CG 160;Motor;145,00;199,00;Moto;Honda;CG 160;2016;2025;turbo;sim\nAromatizante Vanilla;Acessórios;9,00;19,00;;;;;;turbo;sim';
function parseCSV(text) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const ok = [], bad = [];
  if (!lines.length) return { ok, bad };
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',';
  const start = normTxt(lines[0]).startsWith('nome') ? 1 : 0;
  lines.slice(start).forEach((line, i) => {
    const n = i + start + 1;
    const [name, cat, pm, pc, vt, brand, model, from, to, tier, stock] = line.split(sep).map(c => (c || '').trim().replace(/^"|"$/g, ''));
    const type = VTYPES.find(x => normTxt(x) === normTxt(vt)) || 'Carro';
    const priceMec = parseMoney(pm), priceCli = parseMoney(pc);
    if (!name) return bad.push(`Linha ${n}: falta o nome`);
    if (!(priceMec > 0) || !(priceCli > 0)) return bad.push(`Linha ${n} (${name}): preço inválido`);
    if (priceMec > priceCli) return bad.push(`Linha ${n} (${name}): preço de mecânico maior que o de cliente`);
    const tn = normTxt(tier);
    ok.push({ name, cat: cleanName(cat) || 'Acessórios', priceMec, priceCli,
      universal: !(brand && model), forTypes: !(brand && model) && vt ? [type] : null, compat: brand && model ? [{ type, brand: cleanName(brand), model: cleanName(model), from: +from || 1990, to: +to || new Date().getFullYear() + 1 }] : [],
      tier: tn.startsWith('tur') ? 'turbo' : tn.startsWith('nor') ? 'normal' : 'rapido', inStock: !/^n/.test(normTxt(stock)) });
  });
  return { ok, bad };
}
function csvPreview() {
  const { ok, bad } = parseCSV(($('#csv-text') || {}).value);
  const box = $('#csv-preview'), btn = $('#import-go'); if (!box) return;
  box.innerHTML = !ok.length && !bad.length ? 'Nada colado ainda.' : `<b style="color:var(--good)">${ok.length} peça(s) prontas para importar</b>${bad.length ? `<br><span style="color:var(--bad)">${bad.length} com problema:</span><br>${bad.slice(0, 5).map(esc).join('<br>')}` : ''}`;
  btn.disabled = !ok.length; btn.textContent = ok.length ? `Importar ${ok.length} peça(s)` : 'Importar';
}

/* ============================ AÇÕES ============================ */
function setStatus(o, st) { o.status = st; o.history.push({ s: st, t: now() }); }
const ACTIONS = {
  /* ----- painel do dono ----- */
  as: el => {
    const id = el.dataset.id; modal('');
    setAs(id); ui.alerted = new Set(); ui.seen = null; ui.alarmMuted = false;
    if (id === 'visitante') { ui.guest = true; ui.car = null; }
    else ui.car = firstVehicle(userById(id));
    toast(`${ico('user')} Vendo como ${id === 'visitante' ? 'visitante' : esc(displayName(userById(id)))}`);
    go(el.dataset.to || (id === 'visitante' ? 'inicio' : homeFor(userById(id))));
  },
  'as-exit': () => { setAs(''); ui.guest = safe.get('partz:guest') === '1'; ui.alerted = new Set(); ui.car = null; go('admin'); },
  'admin-of': el => { ui.adminOF = el.dataset.f; render(); },
  'admin-role': el => { ui.adminRole = el.dataset.r; render(); },
  'admin-order': el => adminOrderModal(el.dataset.id),
  'admin-user': el => adminUserModal(el.dataset.id),
  'admin-store': el => adminStoreModal(el.dataset.id),
  'admin-prod': el => adminProductModal(el.dataset.id),
  'ao-status': el => {
    const o = DB.orders.find(x => x.id === el.dataset.id), st = $('#ao-status').value;
    if (st === o.status) return modal('');
    setStatus(o, st); o.changedByOwner = true;
    if (st === 'entregue' && !o.deliveredAt) o.deliveredAt = now();
    if (st === 'aguardando_motoboy') o.courierId = null;
    save(); modal(''); render(); toast(`${ico('check')} ${o.code}: ${STATUS[st]}`);
  },
  'ao-uncourier': el => { const o = DB.orders.find(x => x.id === el.dataset.id); o.courierId = null; setStatus(o, 'aguardando_motoboy'); save(); modal(''); render(); toast('Motoboy retirado. O pedido voltou para a fila.'); },
  'ao-cancel': el => { const o = DB.orders.find(x => x.id === el.dataset.id); setStatus(o, 'recusado'); o.reason = 'cancelado_partz'; save(); modal(''); render(); toast(`${o.code} cancelado. Estorno de ${brl(o.total)} (simulado).`); },
  'au-save': el => {
    const u = userById(el.dataset.id), s = u.role === 'lojista' ? storeById(u.storeId) : null, v = id => ($('#au-' + id) || {}).value;
    if (v('name') !== undefined) u.name = v('name').trim() || u.name;
    if (u.role === 'mecanico') { u.workshop = v('workshop').trim() || u.workshop; u.address = v('address').trim(); }
    if (s) { s.name = v('store').trim() || s.name; s.address = v('address').trim() || s.address; s.whatsapp = v('whatsapp'); } else if (v('whatsapp') !== undefined) u.whatsapp = v('whatsapp');
    if (u.role === 'motoboy') u.pix = v('pix').trim();
    const ap = $('#au-approved'); if (ap) { u.approved = ap.checked; if (s) s.approved = ap.checked; }
    const bl = $('#au-blocked'); if (bl) { u.blocked = bl.checked; if (s) s.blocked = bl.checked; }
    save(); modal(''); render(); toast(`${ico('check')} Salvo`);
  },
  'as-save': el => { const s = storeById(el.dataset.id); s.open = $('#as-open').checked; s.deliveryMode = $('#as-mode').value; save(); modal(''); render(); toast(`${ico('check')} Loja ajustada`); },
  'as-sponsor': el => {
    const s = storeById(el.dataset.id), d = +el.dataset.d;
    if (d) { s.sponsorUntil = Math.max(s.sponsorUntil || 0, now()) + d * DAY; DB.sponsorBuys.push({ storeId: s.id, days: d, value: 0, t: now(), courtesy: true }); } else s.sponsorUntil = 0;
    save(); render(); adminStoreModal(s.id);
  },
  'ap-save': el => {
    const p = productById(el.dataset.id), mec = parseMoney($('#ap-mec').value), cli = parseMoney($('#ap-cli').value);
    if (!(mec > 0) || !(cli > 0)) { $('#ap-err').textContent = 'Preencha os dois preços.'; return; }
    if (mec > cli) { $('#ap-err').textContent = 'O preço de mecânico precisa ser menor ou igual ao de cliente.'; return; }
    Object.assign(p, { name: $('#ap-name').value.trim() || p.name, priceMec: mec, priceCli: cli, tier: $('#ap-tier').value, inStock: $('#ap-stock').checked, hidden: $('#ap-hidden').checked, sponsored: $('#ap-sponsored').checked });
    save(); modal(''); render(); toast(`${ico('check')} Peça salva`);
  },
  'video-del': el => { const id = el.dataset.id; DB.videos = DB.videos.filter(v => v.id !== id); save(); if (ONLINE && cloud) cloud.deleteVideo(id); render(); toast('Vídeo tirado do ar'); },
  'cfg-save': () => {
    const cfg = {}, err = $('#cfg-err');
    for (const [k, l, , , back] of CONFIG_FIELDS) {
      const n = parseMoney($('#cfg-' + k).value);
      if (!(n >= 0)) { err.textContent = `Valor inválido em “${l}”.`; return; }
      cfg[k] = back ? back(n) : n;
    }
    cfg.PARTZ_WHATSAPP = onlyDigits($('#cfg-PARTZ_WHATSAPP').value) || CONFIG.PARTZ_WHATSAPP;
    cfg.SHOW_DEMO = $('#cfg-SHOW_DEMO').checked;
    DB.config = cfg; Object.assign(CONFIG, cfg); save(); render(); toast(`${ico('check')} Configurações salvas`);
  },
  'own-save': () => { const o = ownerUser(); o.name = $('#own-n').value.trim() || o.name; save(); render(); toast(`${ico('check')} Nome salvo`); },
  backup: () => {
    const data = JSON.stringify(DB);
    if (window.PARTZ_NO_SW) return fallbackCopy(data);  // na prévia do Claude não dá para baixar arquivo
    try {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
      a.download = `partz-copia-${new Date().toISOString().slice(0, 10)}.json`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      toast(`${ico('check')} Cópia baixada`);
    } catch (e) { fallbackCopy(data); }
  },
  /* ----- busca ----- */
  symptom: el => { ui.symptom = el.dataset.id && ui.symptom !== el.dataset.id ? el.dataset.id : ''; refreshResults(); const g = $('#grid-sec'); if (g) g.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
  sort: el => { ui.sort = el.dataset.sort; $$('.sortbar button').forEach(b => b.classList.toggle('on', b === el)); refreshResults(); },
  'tip-ok': el => { const s = tipsSeen(); s[el.dataset.r] = 1; safe.set('partz:tips', JSON.stringify(s)); el.closest('.tip').remove(); },
  'tips-reset': () => { safe.del('partz:tips'); toast(`${ico('check')} As dicas vão aparecer de novo em cada tela.`); },
  /* ----- garagem e endereço ----- */
  garage: () => go('garagem'),
  'garage-pick': el => { modal(''); ui.car = { ...garage(me())[+el.dataset.i] }; currentRoute === 'inicio' ? render() : go('inicio'); },
  'garage-del': el => { garage(me()).splice(+el.dataset.i, 1); save(); render(); },
  'garage-none': () => { ui.car = null; go('inicio'); },
  addr: () => addrModal(),
  'addr-use': el => { const a = me().addresses[+el.dataset.i]; ui.address = { label: a.label, comp: a.comp, ref: a.ref, lat: a.lat, lng: a.lng }; safe.set('partz:addr', JSON.stringify(ui.address)); modal(''); render(); },
  'addr-pick': el => { const L = ($('#addr-sug') || {})._list || [], x = L[+el.dataset.i]; if (!x) return; addrPick = x; $('#addr-input').value = x.label; $('#addr-sug').innerHTML = `<p class="small" style="color:var(--good)">${ico('check')} Endereço encontrado no mapa.</p>`; },
  'addr-save': async el => {
    const label = $('#addr-input').value.trim(); if (!label) { $('#addr-err').textContent = 'Digite a rua e o número.'; return; }
    let pos = addrPick && addrPick.label === label ? addrPick : null;
    if (!pos) { el.disabled = true; $('#addr-err').textContent = ''; const L = await geocode(label, 1); pos = L[0] || null; el.disabled = false; }
    if (!pos && !ONLINE) pos = { lat: ui.address.lat, lng: ui.address.lng };  // demonstração: sem internet para o mapa
    if (!pos) { $('#addr-err').textContent = 'Não achamos esse endereço no mapa. Escolha uma opção da lista ou toque em "Usar minha localização".'; return; }
    addrPick = null;
    ui.address = { label, comp: $('#addr-comp').value.trim(), ref: $('#addr-ref').value.trim(), lat: pos.lat, lng: pos.lng };
    safe.set('partz:addr', JSON.stringify(ui.address));
    const u = me(), nm = ($('input[name=addr-name]:checked') || {}).value;
    if (u && nm) { u.addresses = (u.addresses || []).filter(a => a.name !== nm).concat({ name: nm, ...ui.address }); save(); }
    modal(''); render(); toast(`${ico('check')} Endereço salvo`);
  },
  /* ----- login ----- */
  'login-back': () => { ui.login = null; render(); },
  /* ----- pedido do cliente ----- */
  rebuy: el => {
    const o = DB.orders.find(x => x.id === el.dataset.id);
    const items = o.items.filter(i => { const p = productById(i.pid); return p && p.inStock && storeById(p.storeId); }).map(i => ({ pid: i.pid, qty: i.qty }));
    if (!items.length) return toast('Essas peças não estão disponíveis agora. Busque em outra loja.');
    ui.cart = items; saveCart(); go('carrinho');
  },
  'review-send': el => {
    const o = DB.orders.find(x => x.id === el.dataset.id), u = me();
    DB.reviews.push({ storeId: o.storeId, orderId: o.id, n: o.rated, text: el.dataset.skip ? '' : ($('#rv-text').value || '').trim(), name: (u.name || '').split(' ')[0], t: now() });
    save(); render(); toast(`${ico('star')} Obrigado!`);
  },
  'return-open': el => {
    retPhoto = '';
    modal(`<h3>Pedir troca</h3><p class="small muted">Até ${CONFIG.RETURN_DAYS} dias depois da entrega. A loja responde aqui e o motoboy busca a peça.</p>
      <div class="field"><span>O que aconteceu?</span><div class="stack" style="gap:8px">${['Não serviu no carro', 'Veio peça errada', 'Veio com defeito', 'Desisti da compra'].map((r, i) => `<label class="check"><input type="radio" name="ret-reason" value="${r}" ${i === 0 ? 'checked' : ''}><span>${r}</span></label>`).join('')}</div></div>
      <label class="field"><span>Conte mais (opcional)</span><textarea class="input" id="ret-note" maxlength="200"></textarea></label>
      <label class="btn ghost sm">${ico('camera')} Foto da peça (opcional)<input type="file" accept="image/*" hidden data-act-change="ret-photo"></label><span class="small muted" id="ret-photo-msg"></span>
      <button class="btn primary block" data-act="return-send" data-id="${el.dataset.id}">Enviar pedido de troca</button>
      <button class="btn ghost block" data-act="modal-close">Cancelar</button>`);
  },
  'return-send': el => {
    const o = DB.orders.find(x => x.id === el.dataset.id);
    o.ret = { status: 'solicitada', reason: $('input[name=ret-reason]:checked').value, note: $('#ret-note').value.trim(), photo: retPhoto, t: now() };
    save(); modal(''); render(); toast('Pedido de troca enviado. A loja responde aqui.');
  },
  /* ----- cotação por foto ----- */
  'req-buy': el => { ui.cart = [{ pid: el.dataset.id, qty: 1 }]; saveCart(); go('carrinho'); },
  /* ----- loja ----- */
  ret: el => { const o = DB.orders.find(x => x.id === el.dataset.id); o.ret.status = el.dataset.st; o.ret['t_' + el.dataset.st] = now(); save(); render(); toast(`${ico('check')} ${RETURN_TXT[el.dataset.st]}`); },
  'order-pickup-ready': el => { const o = DB.orders.find(x => x.id === el.dataset.id); setStatus(o, 'pronto_retirada'); save(); notifyOrder(o.id); render(); toast('Cliente avisado: pode buscar.'); },
  'code-ask': el => {
    const kind = el.dataset.kind;
    modal(`<h3>Código de ${kind}</h3><p>Peça ao cliente os 4 números que aparecem no app dele.</p>
      <input class="input codeinput num" id="code-in" inputmode="numeric" maxlength="4" placeholder="0000" autocomplete="off" aria-label="Código de 4 números">
      <p class="err-msg" id="code-err" role="alert"></p>
      <button class="btn good block xl" data-act="code-ok" data-id="${el.dataset.id}">Confirmar</button>
      <button class="link" data-act="code-skip" data-id="${el.dataset.id}">Cliente sem celular? Confirmar sem código</button>`);
    setTimeout(() => { const i = $('#code-in'); i && i.focus(); }, 60);
  },
  'code-ok': el => { const o = DB.orders.find(x => x.id === el.dataset.id); if (onlyDigits($('#code-in').value) !== o.deliveryCode) { $('#code-err').textContent = 'O código não confere. Confira com o cliente.'; return; } modal(''); finishDelivery(o.id); },
  'code-skip': el => { const o = DB.orders.find(x => x.id === el.dataset.id); o.noCode = true; modal(''); finishDelivery(o.id); },
  label: el => {
    const o = DB.orders.find(x => x.id === el.dataset.id), s = storeById(o.storeId), a = o.address;
    modal(`<div class="print-label" id="print-label"><p class="label">PARTZ · ${esc(s.name)}</p><p class="lbl-code num">${o.code}</p><p><b>${esc(o.buyerName)}</b></p>
      <p>${o.deliveryMode === 'retirada' ? '<b>RETIRADA NA LOJA</b>' : esc(a.label) + (a.comp ? ', ' + esc(a.comp) : '') + (a.ref ? '<br>Ref.: ' + esc(a.ref) : '')}</p>
      <p class="small">${o.items.map(i => `${i.qty}× ${esc(i.name)}`).join('<br>')}</p></div>
      <button class="btn primary block" data-act="print">Imprimir</button><button class="btn ghost block" data-act="modal-close">Fechar</button>`);
  },
  print: () => { try { window.print(); } catch (e) { toast('Este navegador não deixou imprimir.'); } },
  'alarm-mute': () => { ui.alarmMuted = !ui.alarmMuted; storeAlarm(); },
  'stock-toggle': el => { const p = productById(el.dataset.id); p.inStock = !p.inStock; save(); el.classList.toggle('on', p.inStock); el.setAttribute('aria-pressed', p.inStock); el.querySelector('b').textContent = p.inStock ? 'Sim' : 'Não'; },
  'product-dup': el => {
    const p = productById(el.dataset.id), copy = { ...p, id: uid('p'), compat: p.compat.map(c => ({ ...c })), sponsored: false, createdAt: now() };
    DB.products.push(copy); save(); toast(`${ico('check')} Cópia criada. Ajuste o que muda, como o carro.`); go('loja-produto-' + copy.id);
  },
  'import-open': () => modal(`<div class="row between"><h3>Importar planilha</h3><button class="iconbtn" style="background:var(--surface-2);color:var(--ink)" data-act="modal-close" aria-label="Fechar">${ico('x')}</button></div>
    <p class="small">Uma peça por linha. Pode colar direto do Excel ou do Google Planilhas, ou escolher um arquivo .csv. As colunas são:</p>
    <p class="code">${CSV_HEAD}<br>${esc(CSV_EX).replace('\n', '<br>')}</p>
    <div class="grid2"><button class="btn ghost sm" data-act="copy" data-text="${esc(CSV_HEAD + '\n' + CSV_EX)}">${ico('copy')} Copiar modelo</button><label class="btn ghost sm">Arquivo .csv<input type="file" accept=".csv,text/csv,text/plain" hidden data-act-change="csv-file"></label></div>
    <textarea class="input" id="csv-text" rows="6" data-act-input="csv" placeholder="Cole as linhas aqui"></textarea>
    <div id="csv-preview" class="small muted">Nada colado ainda.</div>
    <button class="btn primary block" id="import-go" data-act="import-go" disabled>Importar</button>`),
  'import-go': () => {
    const s = myStore(), { ok } = parseCSV($('#csv-text').value);
    const icons = { Freios: '🛞', Motor: '⚙️', Filtros: '🛢️', Suspensão: '🔩', Elétrica: '🔋', Iluminação: '💡', Estética: '✨', Acessórios: '🧩' };
    ok.forEach(d => {
      if (!allCats().some(c => normTxt(c) === normTxt(d.cat))) DB.extra.cats.push(d.cat);
      d.compat.forEach(c => { if (!vBrands(c.type).includes(c.brand)) (DB.extra.vb[c.type] = DB.extra.vb[c.type] || []).push(c.brand); if (!vModels(c.type, c.brand).includes(c.model)) (DB.extra.vm[c.type + '|' + c.brand] = DB.extra.vm[c.type + '|' + c.brand] || []).push(c.model); });
      DB.products.push({ id: uid('p'), storeId: s.id, icon: icons[d.cat] || '🧩', hue: Math.floor(Math.random() * 360), photo: '', sponsored: false, createdAt: now(), ...d });
    });
    save(); modal(''); ui.lojaTab = 'produtos'; render(); toast(`${ico('check')} ${ok.length} peça(s) importadas`);
  },
  /* ----- oficina ----- */
  'own-add': () => {
    const name = $('#own-name').value.trim(), price = parseMoney($('#own-price').value);
    if (!name || !(price > 0)) return toast('Digite o nome e o valor da peça da oficina.');
    ui.quote.own = (ui.quote.own || []).concat({ name, price, qty: 1 }); render();
  },
  'withdraw-open': () => withdrawModal(),
  'wd-fill': el => { $('#wd-amt').value = String((+el.dataset.v).toFixed(2)).replace('.', ','); },
  'withdraw-ok': () => {
    const u = me(), L = ledger(u), v = parseMoney($('#wd-amt').value), err = $('#wd-err');
    if (!(v > 0)) { err.textContent = 'Digite o valor.'; return; }
    if (v < CONFIG.MIN_WITHDRAW && v < L.available) { err.textContent = `O saque mínimo é ${brl(CONFIG.MIN_WITHDRAW)}.`; return; }
    if (v > L.available + 0.001) { err.textContent = `Você tem ${brl(L.available)} disponível.`; return; }
    DB.withdrawals.push({ id: uid('w'), userId: u.id, amount: v, pix: u.pix, t: now() }); save(); modal(''); render();
    toast(`${ico('check')} Saque de ${brl(v)} enviado para ${esc(u.pix)} (simulado)`, '', 4500);
  },
  'pix-edit': () => pixModal(false),
  'pix-save': el => {
    const v = $('#pix-in').value.trim(); if (v.length < 5) { $('#pix-err').textContent = 'Digite uma chave PIX válida.'; return; }
    me().pix = v; save(); if (el.dataset.then) return withdrawModal(); modal(''); render(); toast(`${ico('check')} Chave PIX salva`);
  },
  'own-rm': el => { ui.quote.own.splice(+el.dataset.k, 1); render(); },
  'tpl-use': el => { const t = DB.templates.find(x => x.id === el.dataset.id); Object.assign(ui.quote, { service: t.service, labor: String(t.labor).replace('.', ','), items: t.items.map(i => ({ ...i })), own: (t.own || []).map(i => ({ ...i })) }); render(); toast(`${ico('check')} Modelo “${esc(t.name)}” carregado`); },
  'quote-edit': el => { const q = DB.quotes.find(x => x.id === el.dataset.id); ui.quote = quoteDraftFrom(q, true); go('orcamento-novo'); },
  'quote-dup': el => { const q = DB.quotes.find(x => x.id === el.dataset.id); ui.quote = quoteDraftFrom(q, false); go('orcamento-novo'); toast('Cópia aberta. Troque o cliente e ajuste o que precisar.'); },
  'combo-open': el => {
    const k = COMBO[el.dataset.kind], parent = el.dataset.parent ? (document.getElementById(el.dataset.parent) || {}).value : '';
    if (k.needsParent && !parent) return toast(k.needsParent);
    const vtype = el.dataset.vtype ? ((document.getElementById(el.dataset.vtype) || {}).value || 'Carro') : 'Carro';
    ui.combo = { forId: el.dataset.for, kind: el.dataset.kind, parent, vtype };
    modal2(`<div class="row between"><h3>${k.title}${['brand', 'model'].includes(el.dataset.kind) ? ` · ${esc(vtype)}` : ''}${parent ? ` · ${esc(parent)}` : ''}</h3><button class="iconbtn" style="background:var(--surface-2);color:var(--ink)" data-act="modal-close" aria-label="Fechar">${ico('x')}</button></div>
      <label class="searchbox" style="border:1.5px solid var(--line)">${ico('search')}<input id="combo-q" type="search" placeholder="${k.add ? 'Pesquisar ou digitar um novo' : 'Pesquisar'}" data-act-input="combo" autocomplete="off" enterkeyhint="done"></label>
      <div id="combo-list" class="combo-list" role="listbox"></div>`);
    comboFill(''); setTimeout(() => { const q = $('#combo-q'); q && q.focus(); }, 60);
  },
  'combo-pick': el => { modal2(''); setComboValue(ui.combo.forId, el.dataset.v, el.dataset.l); },
  'combo-add': el => comboAdd(el.dataset.v),
  'extra-del': el => {
    const { kind, v, p } = el.dataset;
    if (kind === 'brand') { DB.extra.vb[p] = (DB.extra.vb[p] || []).filter(x => x !== v); delete DB.extra.vm[p + '|' + v]; }
    if (kind === 'model') DB.extra.vm[p] = (DB.extra.vm[p] || []).filter(x => x !== v);
    if (kind === 'cat') DB.extra.cats = DB.extra.cats.filter(x => x !== v);
    save(); render();
  },
  'modal-close': (el, e) => { if (e.target.closest('[data-stop]') && !el.matches('button')) return; (el.closest('#modal2') ? modal2 : modal)(''); },
  login: el => {
    const target = userById(el.dataset.id);
    if (target && target.blocked) return toast('Esta conta está bloqueada. Fale com o Partz.');
    setMe(el.dataset.id); ui.alerted = new Set(); ui.seen = null; ui.login = null; ui.prefillPhone = ''; const u = me(); ui.car = firstVehicle(u) || ui.car; goAfterLogin(u); setTimeout(checkAlerts, 50); },
  logout: async () => { if (ONLINE && cloud) await cloud.signOut(); setMe(null); ui.guest = false; ui.wallet = null; safe.del('partz:guest'); go('boas-vindas'); },
  guest: () => { ui.guest = true; ui.needLogin = false; safe.set('partz:guest', '1'); modal(''); go('inicio'); },
  'need-login': el => { ui.afterLogin = el.dataset.to || ''; ui.needLogin = true; go('entrar'); },
  cat: el => { ui.cat = el.dataset.cat; refreshResults(); const g = $('#grid-sec'); if (g) g.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
  'car-clear': () => { modal(''); ui.car = null; render(); },
  'veh-open': () => vehSheet(),
  'veh-type': el => { modal(''); ui.car = { type: el.dataset.v }; ui.q = ''; ui.cat = ''; ui.symptom = ''; render(); },
  'veh-choose': () => {
    const car = readVehicle('vs'); if (!car) return toast('Escolha a marca e o modelo.');
    const u = me();
    if (u && ['cliente', 'mecanico'].includes(u.role) && !garage(u).some(c => carName(c) === carName(car) && c.type === car.type)) { garage(u).push(car); save(); toast(`${ico('check')} ${esc(carName(car))} salvo na sua garagem`); }
    ui.car = car; modal(''); render();
  },
  'promo-fast': () => { ui.sort = 'rapido'; refreshResults(); $$('.sortbar button').forEach(b => b.classList.toggle('on', b.dataset.sort === 'rapido')); const g = $('#grid-sec'); if (g) g.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
  'promo-stores': () => { const r = $('#rail-stores'); if (r) r.scrollIntoView({ behavior: 'smooth', block: 'center' }); },
  'pick-car': () => {
    const car = readVehicle('pick');
    if (!car) return toast('Escolha o tipo, a marca e o modelo.');
    ui.car = car; render();
  },
  vtype: el => {
    const pfx = el.dataset.pfx, h = document.getElementById(pfx + '-type'); if (!h || h.value === el.dataset.v) return;
    h.value = el.dataset.v; h.dispatchEvent(new Event('input', { bubbles: true }));
    el.parentElement.querySelectorAll('.vt').forEach(b => { const on = b === el; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
    setComboValue(pfx + '-brand', '', '');
  },
  'veh-add': el => {
    const pfx = el.dataset.pfx, car = readVehicle(pfx);
    if (!car) return toast('Escolha o tipo, a marca e o modelo.');
    ui.signupCars = (ui.signupCars || []).concat(car); resetVehicle(pfx);
    $('#veh-list').innerHTML = ui.signupCars.map((c, i) => vehChip(c, i, 'veh-rm')).join('');
    toast(`${ico('check')} ${esc(carName(car))} adicionado. Cadastre outro ou finalize.`);
  },
  'veh-rm': el => { ui.signupCars.splice(+el.dataset.i, 1); $('#veh-list').innerHTML = ui.signupCars.map((c, i) => vehChip(c, i, 'veh-rm')).join(''); },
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
  'add-cart': el => addToCart(el.dataset.id, +(($('#qty') || {}).textContent || 1)),
  'quick-add': el => addToCart(el.dataset.id, 1),
  'buy-now': el => addToCart(el.dataset.id, +(($('#qty') || {}).textContent || 1), () => go('carrinho')),
  'clear-filters': () => { ui.q = ''; ui.cat = ''; ui.symptom = ''; const q = $('#q'); if (q) q.value = ''; refreshResults(); },
  'vit-all': el => { ui.vitAll = el.dataset.v === '1'; render(); },
  'cart-replace': () => ACTIONS._pendingAdd && ACTIONS._pendingAdd(),
  'cart-qty': el => { const l = ui.cart.find(c => c.pid === el.dataset.id); if (!l) return; l.qty += +el.dataset.d; if (l.qty <= 0) ui.cart = ui.cart.filter(c => c !== l); saveCart(); render(); },
  checkout: () => go('pagamento'),
  'pay-online': () => payOnline(),
  'loja-mp': () => { ui.lojaTab = 'loja'; go('loja'); setTimeout(() => { const c = document.getElementById('mp-card'); if (c) c.scrollIntoView({ block: 'center' }); }, 200); },
  'mp-connect': async el => {
    el.disabled = true;
    try { const r = await cloud.call('/mp/conectar'); location.href = r.url; }
    catch (e) { toast('Não deu para abrir o Mercado Pago: ' + esc(e.message), '', 5000); el.disabled = false; }
  },
  'delivery-save': () => {
    const s = myStore(); if (!s) return;
    const r = +$('#d-radius').value, n = Math.ceil(r / DELIVERY_STEP - 1e-9), bands = [];
    for (let i = 0; i < n; i++) { const free = $('#d-free-' + i).checked, v = parseMoney($('#d-band-' + i).value || '0'); if (!free && !(v > 0)) return toast(`Coloque o preço de ${String(round2(i * DELIVERY_STEP)).replace('.', ',')} a ${String(round2((i + 1) * DELIVERY_STEP)).replace('.', ',')} km, ou marque Grátis.`); bands.push(free ? 0 : round2(v)); }
    const faOn = $('#d-fa-on').checked, fa = faOn ? parseMoney($('#d-fa').value || '0') : 0;
    if (faOn && !(fa > 0)) return toast('Digite o valor mínimo para a entrega grátis.');
    s.delivery = { radiusKm: r, bands, freeAbove: faOn ? round2(fa) : 0 }; ui.dRadius = null; save();
    const y = window.scrollY; render(); window.scrollTo(0, y); toast(`${ico('check')} Entrega salva`);
  },
  'ad-set': el => { const k = el.dataset.k; ui.ad[k] = k === 'days' ? +el.dataset.v : el.dataset.v; if (k === 'kind') ui.ad.cat = ''; const y = window.scrollY; render(); window.scrollTo(0, y); },
  'ad-buy': async el => {
    const s = myStore(), a = ui.ad; if (!s || !a) return;
    if (!s.approved) return toast('O Patrocinado libera depois que a loja for aprovada.');
    const t = now(), p = adPrice(a);
    const ad = { id: uid('ad'), storeId: s.id, kind: a.kind, productId: a.kind === 'produto' ? a.productId : '', cat: a.kind === 'loja' ? (a.cat || '') : '', reach: a.reach, days: +a.days, value: p.total, status: 'pendente', createdAt: t };
    if (!ONLINE) return modal(`<h3>Patrocinar</h3><p>${esc(adWhat(ad))} · ${adReach(ad.reach)[1].toLowerCase()} · ${ad.days} dia(s)</p><p class="eta num">${brl(ad.value)}</p><p class="small muted">Pagamento via PIX ${demoFlag}</p><button class="btn primary block" data-act="ad-demo-pay" data-json="${esc(JSON.stringify(ad))}">Pagar (simular)</button><button class="btn ghost block" data-act="modal-close">Cancelar</button>`);
    DB.ads.push(ad); el.disabled = true;
    const r = await save(); el.disabled = false;
    if (r && r.failed) return;
    if (cloud && cloud.hasApi && PAY.asaasOn) return payAd(ad.id);
    render();
    modal(`<h3>Quase lá</h3><p>Seu patrocínio de <b class="num">${brl(ad.value)}</b> foi registrado. Pague pelo WhatsApp do Partz: assim que o pagamento for confirmado, ele entra no ar.</p><a class="btn good block" href="${waLink(CONFIG.PARTZ_WHATSAPP, adMsg(ad, s))}" target="_blank" rel="noopener">${ico('chat')} Pagar pelo WhatsApp</a><button class="btn ghost block" data-act="modal-close">Depois</button>`);
  },
  'ad-demo-pay': el => { const ad = JSON.parse(el.dataset.json), t = now(); Object.assign(ad, { status: 'ativo', startAt: t, endAt: t + ad.days * DAY, paidAt: t }); DB.ads.push(ad); save(); modal(''); render(); toast(`${ico('check')} Patrocinado no ar até ${dateShort(ad.endAt)}`); },
  'ad-pay': el => payAd(el.dataset.id),
  'ad-cancel': el => { DB.ads = DB.ads.filter(x => !(x.id === el.dataset.id && x.status === 'pendente')); save(); render(); },
  'ad-approve': el => { const x = DB.ads.find(a => a.id === el.dataset.id); if (!x) return; const t = now(); Object.assign(x, { status: 'ativo', startAt: t, endAt: t + x.days * DAY, paidAt: t, paidManual: true }); save(); render(); toast(`${ico('check')} Patrocínio no ar até ${dateShort(x.endAt)}`); },
  'ad-refuse': el => { const x = DB.ads.find(a => a.id === el.dataset.id); if (!x) return; x.status = 'recusado'; save(); render(); },
  'buyer-paid': el => { const o = DB.orders.find(x => x.id === el.dataset.id); if (!o) return; o.buyerSaidPaid = now(); save(); render(); notifyOrder(o.id); toast(`${ico('check')} Avisamos a loja. Ela confirma assim que o PIX cair.`, '', 4500); },
  'store-paid': el => { const o = DB.orders.find(x => x.id === el.dataset.id); if (!o || o.status !== 'aguardando_pagamento') return; const t = now(); Object.assign(o, { paidAt: t, orderedAt: o.createdAt, createdAt: t, paidManual: true }); setStatus(o, 'novo'); setStatus(o, 'preparando'); save(); render(); notifyOrder(o.id); toast(`${ico('check')} Pagamento confirmado. Pode separar a peça.`); },
  'store-pix-save': () => { const v = $('#store-pix').value.trim(); if (v.length < 5) return toast('Digite uma chave PIX válida.'); myStore().pixKey = v; save(); render(); toast(`${ico('check')} Chave PIX salva`); },
  'fees-settle': el => { DB.orders.forEach(o => { if (o.storeId === el.dataset.id && o.payDirect && o.paidAt && o.status !== 'recusado' && !o.feeSettled) o.feeSettled = now(); }); save(); render(); toast(`${ico('check')} Taxas marcadas como recebidas`); },
  charge: el => { ui.payMethod = el.dataset.m; chargeOrder(el.dataset.id, el.dataset.m); },
  'order-cancel-unpaid': el => modal(`<h3>Desistir do pedido?</h3><p>Se você já pagou, não cancele: espere alguns minutos que ele anda sozinho.</p><div class="grid2"><button class="btn ghost" data-act="modal-close">Voltar</button><button class="btn danger" data-act="order-cancel-unpaid-ok" data-id="${el.dataset.id}">Desistir</button></div>`),
  'order-cancel-unpaid-ok': el => { const o = DB.orders.find(x => x.id === el.dataset.id); if (!o || o.status !== 'aguardando_pagamento') return modal(''); setStatus(o, 'recusado'); o.reason = 'cancelado_cliente'; save(); modal(''); ui.pix = null; go('pedidos'); },
  'quote-charge': async el => {
    const name = $('#qp-name').value.trim(), cpf = $('#qp-cpf').value, err = $('#qp-err');
    if (!name) { err.textContent = 'Digite o nome.'; return; }
    if (!validCPF(cpf)) { err.textContent = 'CPF inválido.'; return; }
    el.disabled = true;
    try {
      const r = await cloud.call('/orcamentos/cobranca', { body: { quoteId: el.dataset.id, method: ui.payMethod, name, cpfCnpj: cpf } });
      if (ui.payMethod === 'cartao') { modal(`<h3>Pagamento com cartão</h3><a class="btn primary block" href="${esc(r.invoiceUrl)}" target="_blank" rel="noopener">${ico('card')} Abrir página de pagamento</a><p class="small muted">Depois de pagar, esta tela muda sozinha.</p>`); return; }
      modal(`<div class="stack" style="align-items:center;text-align:center"><h3>PIX de ${brl(r.total)}</h3><img class="qr" src="data:image/png;base64,${esc(r.pix.encodedImage)}" alt="QR Code PIX" style="width:220px;height:220px"><p class="code" style="width:100%">${esc(r.pix.payload)}</p><button class="btn primary block" data-act="copy" data-text="${esc(r.pix.payload)}">${ico('copy')} Copiar PIX copia e cola</button><p class="small muted">Assim que o PIX cair, esta tela muda sozinha.</p></div>`);
    } catch (x) { err.textContent = x.message; el.disabled = false; }
  },
  'ao-paid': el => { const o = DB.orders.find(x => x.id === el.dataset.id); const t = now(); Object.assign(o, { paidAt: t, orderedAt: o.createdAt, createdAt: t, paidManual: true }); setStatus(o, 'novo'); save(); notifyOrder(o.id); modal(''); render(); toast(`${ico('check')} ${o.code} confirmado. A loja foi avisada.`); },
  'wallet-create': () => walletCreateModal(),
  'wallet-reload': () => { ui.wallet = null; render(); },
  'wallet-create-ok': async el => {
    const v = id => $('#' + id).value.trim(), err = $('#wc-err'), doc = onlyDigits(v('wc-doc'));
    if (!v('wc-name')) { err.textContent = 'Digite o nome.'; return; }
    if (doc.length === 11 ? !validCPF(doc) : !validCNPJ(doc)) { err.textContent = 'CPF ou CNPJ inválido.'; return; }
    if (doc.length === 11 && !v('wc-birth')) { err.textContent = 'Para CPF, informe a data de nascimento.'; return; }
    if (!/^\S+@\S+\.\S+$/.test(v('wc-email'))) { err.textContent = 'Digite um e-mail válido.'; return; }
    if (onlyDigits(v('wc-phone')).length < 10) { err.textContent = 'Digite o celular com DDD.'; return; }
    const income = parseMoney(v('wc-income')); if (!(income > 0)) { err.textContent = 'Informe a renda ou o faturamento por mês.'; return; }
    if (onlyDigits(v('wc-cep')).length !== 8 || !v('wc-street') || !v('wc-num') || !v('wc-district')) { err.textContent = 'Preencha CEP, rua, número e bairro (a Asaas pede).'; return; }
    el.disabled = true;
    try { await cloud.call('/carteira', { body: { name: v('wc-name'), cpfCnpj: doc, birthDate: v('wc-birth') || undefined, companyType: doc.length === 14 ? v('wc-ctype') : undefined, email: v('wc-email'), mobilePhone: v('wc-phone'), incomeValue: income, postalCode: onlyDigits(v('wc-cep')), address: v('wc-street'), addressNumber: v('wc-num'), province: v('wc-district') } }); modal(''); ui.wallet = null; render(); toast(`${ico('check')} Carteira ativada`); }
    catch (x) { err.textContent = x.message; el.disabled = false; }
  },
  'pix-online': () => pixOnlineModal(),
  'pix-online-ok': async el => {
    const key = $('#po-key').value.trim(), type = $('#po-type').value, err = $('#po-err');
    if (key.length < 5) { err.textContent = 'Digite uma chave PIX válida.'; return; }
    el.disabled = true;
    try { await cloud.call('/carteira/pix', { body: { pixKey: key, pixKeyType: type } }); me().pix = key; save(); modal(''); render(); toast(`${ico('check')} Chave PIX salva`); }
    catch (x) { err.textContent = x.message; el.disabled = false; }
  },
  'wd-online': () => {
    const w = ui.wallet || {}, u = me();
    if (!u.pix) return pixOnlineModal();
    modal(`<div class="row between"><h3>Sacar</h3><button class="iconbtn" style="background:var(--surface-2);color:var(--ink)" data-act="modal-close" aria-label="Fechar">${ico('x')}</button></div>
      <p class="small muted">Disponível: <b class="num">${brl(w.balance)}</b></p>
      <label class="field"><span>Quanto você quer sacar?</span><input class="input num" id="wd-amt" inputmode="decimal" value="${String((w.balance || 0).toFixed(2)).replace('.', ',')}"></label>
      <p class="small">Vai para a chave PIX <b>${esc(u.pix)}</b></p><p class="err-msg" id="wd-err" role="alert"></p>
      <button class="btn primary block xl" data-act="wd-online-ok">Confirmar saque</button>`);
  },
  'wd-online-ok': async el => {
    const v = parseMoney($('#wd-amt').value), err = $('#wd-err');
    if (!(v > 0)) { err.textContent = 'Digite o valor.'; return; }
    el.disabled = true;
    try { await cloud.call('/carteira/saque', { body: { value: v } }); modal(''); ui.wallet = null; render(); toast(`${ico('check')} Saque de ${brl(v)} enviado`, '', 4500); }
    catch (x) { err.textContent = x.message; el.disabled = false; }
  },
  'pay-confirm': () => confirmPayment(),
  copy: el => copyText(el.dataset.text),
  rate: el => {
    const o = DB.orders.find(x => x.id === el.dataset.id), n = +el.dataset.n, s = storeById(o.storeId);
    o.rated = n; s.ratingSum += n; s.ratingCount += 1; save(); toast(`${ico('star')} Obrigado pela avaliação!`); render();
  },
  'loja-tab': el => { ui.lojaTab = el.dataset.tab; render(); },
  'admin-tab': el => { ui.adminTab = el.dataset.tab; render(); },
  'store-open': () => { const s = myStore(); s.open = !s.open; save(); render(); },
  'order-accept': el => { const o = DB.orders.find(x => x.id === el.dataset.id); setStatus(o, 'preparando'); save(); notifyOrder(o.id); render(); },
  'order-refuse': el => modal(`<h3>Recusar o pedido?</h3><p>O cliente recebe o dinheiro de volta. Recusar muitos pedidos derruba a avaliação.</p><div class="grid2"><button class="btn ghost" data-act="modal-close">Voltar</button><button class="btn danger" data-act="order-refuse-ok" data-id="${el.dataset.id}">Recusar</button></div>`),
  'order-refuse-ok': el => { const o = DB.orders.find(x => x.id === el.dataset.id); setStatus(o, 'recusado'); save(); modal(''); render(); },
  'order-ready': el => { const o = DB.orders.find(x => x.id === el.dataset.id); setStatus(o, 'aguardando_motoboy'); save(); notifyOrder(o.id); render(); toast('Chamando motoboy parceiro…'); },
  'order-out': el => { const o = DB.orders.find(x => x.id === el.dataset.id); setStatus(o, 'em_rota'); save(); notifyOrder(o.id); render(); },
  'order-delivered': el => finishDelivery(el.dataset.id),
  'test-sound': () => ding(true),
  notif: async el => {
    if (ONLINE && cloud) {
      if (isIOS() && !isStandalone()) return iosInstallModal();
      if (el) el.disabled = true;
      try { await cloud.enablePush(window.PARTZ_VAPID); safe.set('partz:push', '1'); toast(`${ico('check')} Avisos ligados. Você vai saber do pedido mesmo com o app fechado.`, '', 4500); }
      catch (e) { toast(esc(e.message), '', 5000); }
      if (el && el.isConnected) el.disabled = false; return render();
    }
    try { Notification.requestPermission().then(() => render()); } catch (e) { toast('Este navegador não permite avisos.'); }
  },
  'sponsor-buy': el => {
    const d = +el.dataset.days, s = myStore();
    if (ONLINE) return modal(`<h3>Patrocinar por ${d} dia${d > 1 ? 's' : ''}</h3><p class="eta num">${brl(d * CONFIG.SPONSOR_DAILY)}</p><p class="small muted">O Partz libera o Patrocinado assim que o pagamento for confirmado.</p><a class="btn good block" href="${waLink(CONFIG.PARTZ_WHATSAPP, `Olá, Partz! Quero patrocinar a loja ${s.name} por ${d} dia(s) (${brl(d * CONFIG.SPONSOR_DAILY)}).`)}" target="_blank" rel="noopener">${ico('chat')} Pedir pelo WhatsApp</a><button class="btn ghost block" data-act="modal-close">Cancelar</button>`);
    modal(`<h3>Patrocinar por ${d} dia${d > 1 ? 's' : ''}</h3><p class="eta num">${brl(d * CONFIG.SPONSOR_DAILY)}</p><p class="small muted">Pagamento via PIX ${demoFlag}</p><button class="btn primary block" data-act="sponsor-pay" data-days="${d}">Pagar (simular)</button><button class="btn ghost block" data-act="modal-close">Cancelar</button>`);
  },
  'sponsor-pay': el => {
    const d = +el.dataset.days, s = myStore();
    s.sponsorUntil = Math.max(s.sponsorUntil || 0, now()) + d * DAY;
    DB.sponsorBuys.push({ storeId: s.id, days: d, value: d * CONFIG.SPONSOR_DAILY, t: now() }); save(); modal(''); render(); toast(`${ico('check')} Patrocinado até ${dateShort(s.sponsorUntil)}`);
  },
  'compat-add': () => $('#compat-list').insertAdjacentHTML('beforeend', compatRow()),
  'compat-del': el => { const rows = $$('.compat-row'); if (rows.length > 1) el.closest('.compat-row').remove(); else el.closest('.compat-row').outerHTML = compatRow(); },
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
  'run-pickup': el => { const o = DB.orders.find(x => x.id === el.dataset.id); setStatus(o, 'em_rota'); save(); notifyOrder(o.id); render(); },
  'run-deliver': el => finishDelivery(el.dataset.id),
  approve: el => { const u = userById(el.dataset.id); u.approved = true; u.approvedAt = u.approvedAt || now(); if (u.role === 'lojista') { const st = storeById(u.storeId); st.approved = true; st.approvedAt = st.approvedAt || now(); } save(); render(); toast(`${ico('check')} Aprovado. Avise pelo WhatsApp.`); },
  reject: el => { const u = userById(el.dataset.id); if (u.role === 'lojista') DB.stores = DB.stores.filter(s => s.id !== u.storeId); DB.users = DB.users.filter(x => x !== u); save(); render(); },
  'sim-late': el => {
    const s = storeById(el.dataset.id); s.lateLog = (s.lateLog || []).concat(now()); s.turboLate = (s.turboLate || 0) + 1;
    if (s.turboLate >= CONFIG.TURBO_MAX_LATE) s.turboLost = true; save(); render();
    toast(s.turboLost ? `${esc(s.name)} perdeu o selo TURBO` : `Atraso registrado (${s.turboLate}/${CONFIG.TURBO_MAX_LATE})`);
  },
  'turbo-restore': el => { const s = storeById(el.dataset.id); s.turboLate = 0; s.turboLost = false; s.lateLog = []; save(); render(); },
  reset: () => modal(`<h3>Apagar tudo?</h3><p>Volta aos dados de exemplo. Isso apaga cadastros, pedidos e vídeos deste aparelho.</p><div class="grid2"><button class="btn ghost" data-act="modal-close">Voltar</button><button class="btn danger" data-act="reset-ok">Apagar</button></div>`),
  'reset-ok': () => {
    const keep = { config: DB.config, me: ownerUser() };
    DB = migrate(seed()); DB.config = keep.config;
    const o = ownerUser(); if (o && keep.me) { o.name = keep.me.name; o.whatsapp = keep.me.whatsapp; }
    save(); ui.cart = []; saveCart(); modal(''); setMe(o.id); ui.adminTab = 'resumo'; go('admin');
  },
  like: el => { const u = me(), k = el.dataset.id + ':' + (u ? u.id : 'anon'); DB.likes[k] = !DB.likes[k]; save(); const v = DB.videos.find(x => x.id === el.dataset.id), on = DB.likes[k]; el.classList.toggle('liked', on); el.innerHTML = `<span class="circ">${ico('heart', on ? 'fill' : '')}</span>${v.likes + (on ? 1 : 0)}`; },
  'share-video': el => { const v = DB.videos.find(x => x.id === el.dataset.id); const text = `${stripTags(v.hook)} · Partz: ${appUrl('produto-' + v.productId)}`; try { if (navigator.share) return navigator.share({ text }).catch(() => {}); } catch (e) {} copyText(text); },
  mute: () => { ui.muted = !ui.muted; $$('video[data-vid]').forEach(v => v.muted = ui.muted); $$('[data-act=mute] .circ').forEach(c => c.innerHTML = ico(ui.muted ? 'mute' : 'sound')); },
  install: async () => { const e = ui.installEvt; if (!e) return; e.prompt(); try { await e.userChoice; } catch (x) {} ui.installEvt = null; render(); }
};
function finishDelivery(id) {
  const o = DB.orders.find(x => x.id === id), s = storeById(o.storeId);
  if (ONLINE && cloud && cloud.hasApi && o.deliveryMode === 'partz') setTimeout(() => cloud.call('/pedidos/entregue', { body: { orderId: o.id, code: o.deliveryCode } }).catch(e => toast('A entrega foi registrada, mas o repasse ao motoboy falhou: ' + esc(e.message), '', 6000)), 1500);
  const hadTurbo = !s.turboLost;
  setStatus(o, 'entregue');
  if (o.deliveryMode === 'retirada') o.deliveredAt = now(); else RULES.applyDelivery(o, s);
  save(); render();
  if (o.deliveryMode === 'retirada') return toast(`${ico('check')} Retirada confirmada`);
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
    if (f.dataset.form === 'login-pw') {
      const ph = f.phone.value, err = m => { $('#form-err').textContent = m; };
      if (onlyDigits(ph).length < 10) return err('Digite o WhatsApp com DDD.');
      if (!f.senha.value) return err('Digite sua senha.');
      if (!cloud) return err('Conectando ao Partz… tente de novo em alguns segundos.');
      ui.login = { phone: maskPhone(ph) };
      let id;
      try { id = await cloud.signIn(ph, f.senha.value); } catch (x) { return err(authMsg(x)); }
      meId = id;
      let u = await waitProfile(id);
      const isOwner = onlyDigits(ph).replace(/^55/, '') === CONFIG.OWNER_PHONE;
      if (!u && isOwner) { DB.users.push({ id, role: 'admin', name: 'Dono do Partz', whatsapp: maskPhone(CONFIG.OWNER_PHONE), approved: true, createdAt: now() }); await save(); u = await waitProfile(id); }
      if (!u) { await cloud.signOut(); return err('Não achamos o cadastro desta conta. Fale com o Partz.'); }
      if (u.blocked) { await cloud.signOut(); return err('Esta conta está bloqueada. Fale com o Partz.'); }
      ui.login = null; ui.guest = false; ui.alerted = new Set(); ui.seen = null; ui.car = firstVehicle(u) || ui.car;
      toast(u.role === 'admin' ? `${ico('shield')} Bem-vindo ao painel do dono` : `${ico('check')} Olá, ${esc(String(u.name || '').split(' ')[0])}!`);
      return goAfterLogin(u);
    }
    if (f.dataset.form === 'login1') {
      const ph = f.phone.value; if (onlyDigits(ph).length < 10) { $('#form-err').textContent = 'Digite o WhatsApp com DDD.'; return; }
      if (onlyDigits(ph).replace(/^55/, '') === CONFIG.OWNER_PHONE) return loginOwner();
      ui.login = { phone: maskPhone(ph), code: newCode() }; render(); setTimeout(() => { const c = $('#f-code'); c && c.focus(); }, 60);
    }
    if (f.dataset.form === 'login2') {
      if (onlyDigits(f.code.value) !== ui.login.code) { $('#form-err').textContent = 'Código errado. Confira a mensagem no WhatsApp.'; return; }
      const found = findUserByPhone(ui.login.phone);
      if (found) return ACTIONS.login({ dataset: { id: found.id } });  // bloqueado é avisado
      ui.prefillPhone = ui.login.phone;
      modal(`<h3>Ainda não tem cadastro</h3><p>Não achamos conta com ${esc(ui.login.phone)}. Como você vai usar o Partz?</p>
        <a class="btn primary block" href="#cadastro-cliente">Sou cliente</a><a class="btn ghost block" href="#cadastro-mecanico">Sou mecânico / oficina</a><a class="btn ghost block" href="#cadastro-lojista">Sou lojista</a><a class="btn ghost block" href="#cadastro-motoboy">Sou motoboy</a>`);
    }
    if (f.dataset.form === 'garage') {
      const car = readVehicle('g');
      if (!car) { $('#form-err').textContent = 'Escolha o tipo, a marca e o modelo.'; return; }
      garage(me()).push(car); save(); ui.car = { ...car }; toast(`${ico('check')} ${esc(carName(car))} na garagem`); go('inicio');
    }
    if (f.dataset.form === 'request') {
      const text = f.text.value.trim(); if (!text && !reqPhoto) { $('#form-err').textContent = 'Mande uma foto ou conte o que aconteceu.'; return; }
      const u = me(), r = { id: uid('r'), buyerId: u.id, buyerName: u.role === 'mecanico' ? u.workshop : u.name, car: ui.car ? { ...ui.car } : null, text, photo: reqPhoto, address: { ...ui.address }, replies: [], status: 'aberta', createdAt: now() };
      DB.requests.push(r); save();
      const n = DB.stores.filter(s => s.approved && km(s, r.address) <= CONFIG.REQUEST_RADIUS_KM).length;
      toast(`${ico('check')} Enviado para ${n} loja(s) perto de você`); go('cotacao-' + r.id);
    }
    if (f.dataset.form === 'reply') {
      const r = DB.requests.find(x => x.id === f.dataset.id), s = myStore(), errEl = f.querySelector('.err-msg');
      const pid = f.pid.value, tier = f.tier.value; let p = pid && productById(pid);
      const name = f.elements['name'].value.trim(), price = parseMoney(f.price.value);
      if (!p) {
        if (!name || !(price > 0)) { errEl.textContent = 'Escolha uma peça do catálogo ou digite nome e preço.'; return; }
        p = { id: uid('p'), storeId: s.id, name, cat: 'Acessórios', icon: '📦', hue: Math.floor(Math.random() * 360), photo: r.photo || '', priceMec: price, priceCli: price, inStock: true, tier, sponsored: false, fromRequest: true, createdAt: now(),
          universal: !r.car, compat: r.car ? [{ brand: r.car.brand, model: r.car.model, from: r.car.year || 1990, to: r.car.year || new Date().getFullYear() + 1 }] : [] };
        DB.products.push(p);
      }
      r.replies.push({ storeId: s.id, pid: p.id, name: p.name, price: p.priceCli, tier: p.tier, t: now() });
      save(); render(); toast(`${ico('check')} Resposta enviada ao cliente`);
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
  if (el.dataset.actInput === 'addr-q') addrSuggest(el.value);
  if (el.dataset.actInput === 'csv') csvPreview();
  if (el.dataset.actInput === 'adminq') { ui.adminQ = el.value; clearTimeout(inputTimer); inputTimer = setTimeout(() => { const pos = el.selectionStart; render(); const n = $('#admin-q'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (x) {} } }, 250); }
  if (el.dataset.actInput === 'prodfilter') { ui.prodFilter = el.value; clearTimeout(inputTimer); inputTimer = setTimeout(() => { const pos = el.selectionStart; render(); const n = $('#prod-filter'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (x) {} } }, 250); }
  if (el.id.startsWith('rp-') && el.value) { const p = productById(el.value), id = el.id.slice(3); if (p) { $('#rn-' + id).value = p.name; $('#rpr-' + id).value = String(p.priceCli).replace('.', ','); $('#rt-' + id).value = p.tier; } }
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
  if (act === 'd-radius') { ui.dRadius = +el.value; const y = window.scrollY; render(); window.scrollTo(0, y); }
  if (act === 'd-free') { const b = $('#d-band-' + el.dataset.i); if (b) { b.disabled = el.checked; if (el.checked) b.value = ''; } }
  if (act === 'ad-product' && ui.ad) ui.ad.productId = el.value;
  if (act === 'inst') ui.inst = +el.value;
  if (act === 'fulfil') { ui.fulfil = el.value; render(); }
  if (el.name === 'c_type') setComboValue(el.id.slice(0, -1) + 'b', '', '');
  if (el.id === 'q-savetpl' && ui.quote) ui.quote.saveTpl = el.checked;
  if (act === 'req-photo' && el.files[0]) { reqPhoto = await fileToDataURL(el.files[0], 900); const l = $('#req-photo'); l.style.backgroundImage = `url(${reqPhoto})`; l.classList.add('has'); l.querySelector('span').textContent = 'Trocar foto'; }
  if (act === 'ret-photo' && el.files[0]) { retPhoto = await fileToDataURL(el.files[0], 900); $('#ret-photo-msg').textContent = 'Foto anexada.'; }
  if (act === 'restore' && el.files[0] && ONLINE) { toast('No modo online a cópia de segurança fica no Firebase. Restaurar está desligado.'); el.value = ''; }
  else if (act === 'restore' && el.files[0]) {
    try {
      const d = JSON.parse(await el.files[0].text());
      if (!Array.isArray(d.users) || !Array.isArray(d.orders) || !Array.isArray(d.products)) throw new Error('arquivo não é uma cópia do Partz');
      DB = migrate(d); Object.assign(CONFIG, DB.config);
      save(); render(); toast(`${ico('check')} Cópia restaurada`);
    } catch (x) { toast('Não deu para restaurar: ' + esc(x.message)); }
  }
  if (act === 'csv-file' && el.files[0]) { const t = await el.files[0].text(); $('#csv-text').value = t; csvPreview(); }
  if (act === 'hours') {
    const s = myStore(), h = {};
    ['wk', 'sat', 'sun'].forEach(k => { h[k] = $('#h-' + k + '-off').checked ? null : [$('#h-' + k + '-a').value || '08:00', $('#h-' + k + '-b').value || '18:00']; });
    s.hours = h; save(); const y = window.scrollY; render(); window.scrollTo(0, y); toast(`${ico('check')} Horário salvo`);
  }
  if (act === 'dmode') { const s = myStore(); s.deliveryMode = el.value; save(); render(); toast(`${ico('check')} ${el.value === 'partz' ? 'Entrega pelo Partz' : 'Entrega própria'} ativada`); }
  if (act === 'photo' && el.files[0]) { productPhoto = await fileToDataURL(el.files[0]); $('#photo-prev').innerHTML = `<img class="ph" src="${productPhoto}" alt="">`; }
  if (el.id === 'v-file' && el.files[0]) { const d = await videoDuration(el.files[0]); $('#v-dur').textContent = d ? `${Math.round(d)} segundos${d > 61 ? ' · passa do máximo de 60 s' : ''}` : 'Até 60 segundos.'; }
});

/* sincroniza entre abas (cliente numa aba, loja na outra) */
const LIVE = new Set(['loja', 'pedido', 'pedidos', 'motoboy', 'corrida', 'admin', 'oficina', 'orcamento', 'pagar', 'cotacao']);
function onExternalChange() {
  if (ONLINE) return;
  DB = loadDB(); checkAlerts(); storeAlarm();
  const typing = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
  if (LIVE.has(currentRoute) && !typing && !$('#modal').innerHTML) { const y = window.scrollY; render(); window.scrollTo(0, y); }
}
if (bc) bc.onmessage = onExternalChange;
window.addEventListener('storage', e => { if (e.key === KEY) onExternalChange(); });
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); ui.installEvt = e; if (['inicio', 'conta'].includes(currentRoute)) render(); });

/* PWA: service worker só fora de iframes e em https/localhost */
try {
  if ('serviceWorker' in navigator && window.top === window.self && /^(https:|http:\/\/localhost|http:\/\/127)/.test(location.href) && !window.PARTZ_NO_SW)
    navigator.serviceWorker.register('sw.js').catch(() => {});
} catch (e) {}

/* ---------- modo online ---------- */
function waitProfile(id, ms = 9000) {
  return new Promise(res => { const t0 = now(); (function tick() { const u = DB.users.find(x => x.id === id); if (u && cloudReady) return res(u); if (now() - t0 > ms) return res(null); setTimeout(tick, 120); })(); });
}
const notifSent = new Set();
function onCloudData(db, info) {
  const first = !cloudReady && info.ready;
  DB = migrate(db); delete DB.config.FEE_RATE; Object.assign(CONFIG, DB.config); CONFIG.SHOW_DEMO = false;
  if (info.ready) cloudReady = true;
  if (!cloudReady) return;
  checkAlerts(); storeAlarm();
  if (meId) DB.orders.forEach(o => { if (o.buyerId === meId && o.status === 'novo' && !(o.notified || {}).novo && !notifSent.has(o.id)) { notifSent.add(o.id); notifyOrder(o.id); } });
  const typing = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
  if (first || (!typing && !$('#modal').innerHTML)) { const y = window.scrollY; render(); if (!first) window.scrollTo(0, y); }
}
/* PARTZ_API = 'auto': o servidor de pagamento é o próprio site; só liga se a Asaas estiver configurada nele. */
let PAY = { mp: false, asaasOn: false };
async function resolveApi() {
  const a = window.PARTZ_API || '';
  if (a !== 'auto') { PAY = { mp: false, asaasOn: !!a }; return a; }
  // no máximo 4 s: internet ruim não pode travar a abertura do app
  try { const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4000); const r = await fetch('/api/health', { cache: 'no-store', signal: ctl.signal }); clearTimeout(t); const d = await r.json(); PAY = { mp: !!(d && d.mp), asaasOn: !!(d && (d.asaasOn !== undefined ? d.asaasOn : d.asaas)) }; return d && (d.payments || d.asaas) ? location.origin : ''; } catch (e) { return ''; }
}
function startCloud() {
  Promise.all([import('./cloud.js'), resolveApi()]).then(([m, api]) => {
    authMsg = m.authMessage;
    cloud = m.createCloud({
      config: window.PARTZ_FIREBASE, api, emulator: window.PARTZ_EMULATOR || null,
      keepLocal: () => ({ likes: localLikes(), seq: 1 }),
      onUser: id => { if (meId && !id) { ui.wallet = null; setAs(''); } meId = id; },
      onData: onCloudData,
      onError: msg => toast(esc(msg), '', 4500)
    });
  }).catch(e => { console.error(e); cloudErr = 'Não deu para conectar ao Partz. Confira a internet e recarregue a página.'; cloudReady = true; render(); });
}
if (ONLINE) startCloud();
else if (!safe.get(KEY)) save();
render();
netBanner();
if (!safe.set('partz:probe', '1')) toast('Este navegador não está guardando dados. Tudo funciona, mas some ao fechar a página. Abra no Chrome ou Safari normal.', '', 9000);
setTimeout(checkAlerts, 300);
