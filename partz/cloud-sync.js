/* Partz · regras de sincronização entre o app e o Firestore (funções puras, testadas em Node).
 * O app trabalha com um objeto DB em memória ({ stores: [...], products: [...], ... }).
 * No modo online, cada lista vira uma coleção do Firestore e cada item um documento.
 * Campos sensíveis vão para uma coleção separada, que as regras do banco protegem:
 *   products.priceMec  -> partnerPrices/{id}   (só mecânico aprovado, a própria loja e o dono leem)
 *   users.cpf, pix...  -> userPrivate/{id}     (só a própria pessoa e o dono leem)            */
(function (root) {
  'use strict';
  const LISTS = ['stores', 'products', 'users', 'orders', 'videos', 'quotes', 'requests', 'reviews', 'templates', 'withdrawals', 'sponsorBuys', 'ads'];
  const PRIVATE = {
    products: { coll: 'partnerPrices', fields: ['priceMec'], keep: ['storeId'] },
    users: { coll: 'userPrivate', fields: ['cpf', 'doc', 'pix', 'cars', 'addresses', 'facade', 'whatsapp'], keep: [] }
  };
  /* Documentos únicos: configurações do dono e catálogo de marcas/modelos adicionados pelos usuários. */
  const SINGLES = { config: ['config', 'partz'], extra: ['config', 'catalog'] };

  const clean = v => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
  const stable = v => JSON.stringify(sortKeys(clean(v)));
  function sortKeys(v) {
    if (Array.isArray(v)) return v.map(sortKeys);
    if (v && typeof v === 'object') return Object.keys(v).sort().reduce((o, k) => { o[k] = sortKeys(v[k]); return o; }, {});
    return v;
  }

  /** Separa um item do app em documento público e (se houver) documento privado. */
  function splitItem(list, item) {
    const spec = PRIVATE[list], pub = clean(item);
    if (!spec) return { pub, priv: null };
    const priv = {};
    let has = false;
    spec.fields.forEach(f => { if (f in pub) { priv[f] = pub[f]; delete pub[f]; has = true; } });
    if (!has) return { pub, priv: null };
    spec.keep.forEach(f => { if (f in pub) priv[f] = pub[f]; });
    return { pub, priv };
  }
  /** Junta de volta o que veio do banco no formato que o app usa. */
  function mergeItem(list, pub, priv) {
    const spec = PRIVATE[list];
    if (!spec || !priv) return { ...pub };
    const out = { ...pub };
    spec.fields.forEach(f => { if (f in priv) out[f] = priv[f]; });
    return out;
  }

  /** Monta o DB do app a partir do que o banco mandou. remote = { coleção: { id: dados } } */
  function buildDB(remote, keepLocal = {}) {
    const db = {};
    LISTS.forEach(list => {
      const pubs = remote[list] || {}, spec = PRIVATE[list], privs = spec ? (remote[spec.coll] || {}) : {};
      db[list] = Object.keys(pubs).map(id => mergeItem(list, { ...pubs[id], id }, privs[id]));
    });
    Object.entries(SINGLES).forEach(([k, [c, id]]) => { db[k] = clean(((remote[c] || {})[id]) || {}); });
    return { v: 2, ...keepLocal, ...db };
  }

  /** Compara o DB do app com o que o banco já tem (shadow) e devolve o que precisa gravar ou apagar.
   *  shadow = { coleção: { id: texto estável do documento } }   */
  function diff(db, shadow, opts = {}) {
    const writes = [], deletes = [];
    const canDelete = opts.canDelete || (() => true);
    const want = {};
    const put = (coll, id, data) => {
      (want[coll] = want[coll] || {})[id] = true;
      const s = stable(data);
      if ((shadow[coll] || {})[id] !== s) writes.push({ coll, id, data: clean(data), text: s });
    };
    LISTS.forEach(list => {
      (db[list] || []).forEach(item => {
        if (!item || !item.id) return;
        const { pub, priv } = splitItem(list, item);
        put(list, item.id, pub);
        if (priv) put(PRIVATE[list].coll, item.id, priv);
      });
    });
    Object.entries(SINGLES).forEach(([k, [c, id]]) => { if (db[k] && Object.keys(db[k]).length) put(c, id, db[k]); else (want[c] = want[c] || {})[id] = true; });
    // Apaga só o que o app tinha visto no banco e não existe mais na lista (ex.: produto excluído).
    [...LISTS, ...Object.values(PRIVATE).map(p => p.coll)].forEach(coll => {
      Object.keys(shadow[coll] || {}).forEach(id => { if (!(want[coll] || {})[id] && canDelete(coll, id)) deletes.push({ coll, id }); });
    });
    return { writes, deletes };
  }

  /** Itens sem id (ex.: avaliações antigas) ganham um, para poderem virar documento. */
  function ensureIds(db, makeId) {
    LISTS.forEach(list => (db[list] || []).forEach(item => { if (item && !item.id) item.id = makeId(list); }));
    return db;
  }

  /** E-mail interno usado no login: o WhatsApp vira a "conta", a senha protege. */
  function phoneEmail(phone, domain) {
    const d = String(phone || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
    return d.length >= 10 ? `${d}@${domain}` : '';
  }

  /** Quais consultas cada pessoa faz no banco (as regras só deixam ler o que é dela). */
  function queriesFor(user) {
    const Q = [
      { coll: 'stores' }, { coll: 'products' }, { coll: 'videos' }, { coll: 'reviews' }, { coll: 'config' }, { coll: 'ads' }
    ];
    if (!user) return Q;
    const uid = user.id, role = user.role;
    Q.push({ coll: 'users' });
    if (role === 'admin') {
      ['partnerPrices', 'userPrivate', 'orders', 'quotes', 'requests', 'templates', 'withdrawals', 'sponsorBuys'].forEach(coll => Q.push({ coll }));
      return Q;
    }
    Q.push({ coll: 'userPrivate', doc: uid });
    Q.push({ coll: 'orders', where: ['buyerId', '==', uid] });
    Q.push({ coll: 'requests', where: ['buyerId', '==', uid] });
    Q.push({ coll: 'withdrawals', where: ['userId', '==', uid] });
    if (role === 'mecanico') {
      Q.push({ coll: 'quotes', where: ['mechanicId', '==', uid] }, { coll: 'templates', where: ['mechanicId', '==', uid] });
      if (user.approved) Q.push({ coll: 'partnerPrices' });
    }
    if (role === 'lojista' && user.storeId) {
      Q.push({ coll: 'orders', where: ['storeId', '==', user.storeId] });
      Q.push({ coll: 'partnerPrices', where: ['storeId', '==', user.storeId] });
      Q.push({ coll: 'sponsorBuys', where: ['storeId', '==', user.storeId] });
      if (user.approved) Q.push({ coll: 'requests', where: ['status', '==', 'aberta'] });
    }
    if (role === 'motoboy') {
      Q.push({ coll: 'orders', where: ['courierId', '==', uid] });
      if (user.approved) Q.push({ coll: 'orders', where: ['status', '==', 'aguardando_motoboy'] });
    }
    return Q;
  }
  const queryKey = q => q.coll + '|' + (q.doc || '') + '|' + (q.where ? q.where.join(' ') : '');

  const api = { LISTS, PRIVATE, SINGLES, clean, stable, splitItem, mergeItem, buildDB, diff, ensureIds, phoneEmail, queriesFor, queryKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PartzSync = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
