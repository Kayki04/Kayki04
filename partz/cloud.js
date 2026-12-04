/* Partz · modo online (Firebase). Carregado só quando firebase-config.js tem os dados do projeto.
 * Faz três coisas:
 *   1. login com WhatsApp + senha (Firebase Authentication, e-mail interno = número@domínio do projeto);
 *   2. mantém o DB do app igual ao Firestore (escuta mudanças e grava só o que mudou);
 *   3. chama o servidor de pagamentos com o login da pessoa.                                   */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, connectAuthEmulator } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { initializeFirestore, connectFirestoreEmulator, collection, doc, onSnapshot, query, where, setDoc, deleteDoc, getDoc, getDocs } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import './cloud-sync.js';

const S = globalThis.PartzSync;

const AUTH_ERRORS = {
  'auth/invalid-credential': 'WhatsApp ou senha errados.',
  'auth/wrong-password': 'WhatsApp ou senha errados.',
  'auth/user-not-found': 'WhatsApp ou senha errados.',
  'auth/invalid-email': 'Confira o número do WhatsApp.',
  'auth/email-already-in-use': 'Este WhatsApp já tem conta. Entre com sua senha.',
  'auth/weak-password': 'A senha precisa ter pelo menos 6 caracteres.',
  'auth/too-many-requests': 'Muitas tentativas. Espere alguns minutos e tente de novo.',
  'auth/network-request-failed': 'Sem internet. Confira a conexão e tente de novo.'
};
export const authMessage = e => AUTH_ERRORS[e && e.code] || 'Não deu certo agora. Tente de novo.';

/**
 * createCloud({ config, api, emulator, keepLocal, onData, onUser, onError })
 *   onData(db, info)   chamado sempre que o banco muda (db já no formato do app)
 *   onUser(uid|null)   chamado quando a pessoa entra ou sai
 *   onError(msg, err)  algo não foi gravado (ex.: sem permissão); o app volta ao que está no banco
 */
export function createCloud({ config, api = '', emulator = null, onData, onUser, onError, keepLocal = () => ({}) }) {
  const app = initializeApp(config);
  const auth = getAuth(app);
  const fs = initializeFirestore(app, { ignoreUndefinedProperties: true });
  if (emulator) {
    connectAuthEmulator(auth, emulator.auth, { disableWarnings: true });
    connectFirestoreEmulator(fs, emulator.host || '127.0.0.1', emulator.firestorePort || 8080);
  }
  const domain = config.authDomain || (config.projectId + '.firebaseapp.com');
  let uid = null, profile = null;
  const subs = new Map();          // chave da consulta -> { unsub, coll, docs: {id: dados} }
  let remote = {}, shadow = {};
  let ready = false, readyKeys = new Set();
  const pinned = new Set();        // consultas avulsas (ex.: link de orçamento) que não caem ao trocar de perfil

  function rebuildRemote() {
    remote = {};
    subs.forEach(s => { const c = remote[s.coll] = remote[s.coll] || {}; Object.assign(c, s.docs); });
    shadow = {};
    Object.entries(remote).forEach(([c, docs]) => { shadow[c] = {}; Object.entries(docs).forEach(([id, d]) => { shadow[c][id] = S.stable(d); }); });
  }
  function emit() {
    rebuildRemote();
    const db = S.buildDB(remote, keepLocal());
    // o perfil de quem está logado decide quais consultas abrir (ex.: loja vê os pedidos da loja)
    const me = uid ? db.users.find(u => u.id === uid) : null;
    const sig = me ? [me.role, me.storeId, me.approved].join('|') : uid ? 'pending' : '';
    if (sig !== (profile && profile.sig)) { profile = me ? { ...me, sig } : (uid ? { sig } : null); resubscribe(); }
    ready = [...subs.keys()].every(k => readyKeys.has(k));
    onData && onData(db, { ready, uid, hasProfile: !!me });
  }
  function resubscribe() {
    const want = S.queriesFor(profile && profile.role ? { ...profile, id: uid } : null);
    if (uid && !(profile && profile.role)) want.push({ coll: 'users', doc: uid }, { coll: 'userPrivate', doc: uid });
    const keys = new Set(want.map(S.queryKey));
    subs.forEach((s, k) => { if (!keys.has(k) && !pinned.has(k)) { s.unsub(); subs.delete(k); readyKeys.delete(k); } });
    want.forEach(q => {
      const k = S.queryKey(q);
      if (subs.has(k)) return;
      const entry = { coll: q.coll, docs: {}, unsub: () => {} };
      subs.set(k, entry);
      const ref = q.doc ? doc(fs, q.coll, q.doc) : q.where ? query(collection(fs, q.coll), where(...q.where)) : collection(fs, q.coll);
      const onErr = e => { readyKeys.add(k); console.warn('[partz] leitura negada', k, e.code); emit(); };
      entry.unsub = q.doc
        ? onSnapshot(ref, snap => { entry.docs = snap.exists() ? { [snap.id]: snap.data() } : {}; readyKeys.add(k); emit(); }, onErr)
        : onSnapshot(ref, snap => { const d = {}; snap.forEach(x => { d[x.id] = x.data(); }); entry.docs = d; readyKeys.add(k); emit(); }, onErr);
    });
  }

  function canWrite(coll, id) {
    if (!uid) return false;                              // visitante sem conta não grava nada
    if (coll === 'config' && id === 'partz') return !!(profile && profile.role === 'admin');
    return true;                                         // o resto as regras do banco decidem
  }
  /** Grava no banco só o que mudou no DB do app. */
  async function push(db) {
    const { writes, deletes } = S.diff(db, shadow, { canDelete: canWrite });
    const ops = [];
    writes.filter(w => canWrite(w.coll, w.id)).forEach(w => {
      (shadow[w.coll] = shadow[w.coll] || {})[w.id] = w.text;
      ops.push(setDoc(doc(fs, w.coll, w.id), w.data).catch(e => { throw Object.assign(e, { where: w.coll + '/' + w.id }); }));
    });
    deletes.forEach(d => { delete (shadow[d.coll] || {})[d.id]; ops.push(deleteDoc(doc(fs, d.coll, d.id)).catch(e => { throw Object.assign(e, { where: d.coll + '/' + d.id }); })); });
    const res = await Promise.allSettled(ops);
    const bad = res.filter(r => r.status === 'rejected').map(r => r.reason);
    if (bad.length) {
      console.warn('[partz] gravação recusada', bad.map(e => `${e.where}: ${e.code || e.message}`));
      onError && onError(bad[0].code === 'permission-denied' ? 'Você não tem permissão para essa mudança.' : 'Não deu para salvar. Confira a internet.', bad[0]);
      emit(); // volta o app para o que está no banco
    }
    return { written: ops.length - bad.length, failed: bad.length };
  }

  onAuthStateChanged(auth, u => {
    uid = u ? u.uid : null; profile = uid ? { sig: 'pending' } : null;
    resubscribe(); emit();
    onUser && onUser(uid, u ? u.email : null);
  });

  async function call(path, { method = 'POST', body } = {}) {
    if (!api) throw new Error('O pagamento online ainda não foi ativado.');
    const headers = { 'Content-Type': 'application/json' };
    if (auth.currentUser) headers.Authorization = 'Bearer ' + await auth.currentUser.getIdToken();
    const r = await fetch(api.replace(/\/$/, '') + '/api' + path, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error((out.error || 'Não deu certo agora.') + (out.detail ? ` (${out.detail})` : '')), { status: r.status });
    return out;
  }

  return {
    get uid() { return uid; },
    get ready() { return ready; },
    hasApi: !!api,
    emailFor: phone => S.phoneEmail(phone, domain),
    async signIn(phone, password) { const e = S.phoneEmail(phone, domain); if (!e) throw Object.assign(new Error('Digite o WhatsApp com DDD.'), { code: 'auth/invalid-email' }); return (await signInWithEmailAndPassword(auth, e, password)).user.uid; },
    async signUp(phone, password) { const e = S.phoneEmail(phone, domain); if (!e) throw Object.assign(new Error('Digite o WhatsApp com DDD.'), { code: 'auth/invalid-email' }); return (await createUserWithEmailAndPassword(auth, e, password)).user.uid; },
    signOut: () => signOut(auth),
    push,
    call,
    /** Vídeo do Descobrir: sem o Storage do Firebase (plano pago), o arquivo vai para o banco em pedaços de 700 KB. */
    async uploadVideo(vid, blob, onProgress) {
      const SIZE = 700000, n = Math.ceil(blob.size / SIZE);
      for (let i = 0; i < n; i++) {
        const part = new Uint8Array(await blob.slice(i * SIZE, (i + 1) * SIZE).arrayBuffer());
        let bin = ''; for (let j = 0; j < part.length; j += 0x8000) bin += String.fromCharCode.apply(null, part.subarray(j, j + 0x8000));
        await setDoc(doc(fs, 'videoChunks', `${vid}_${i}`), { vid, i, n, owner: uid, data: btoa(bin) });
        onProgress && onProgress(i + 1, n);
      }
      return n;
    },
    async loadVideo(vid, type = 'video/mp4') {
      const snap = await getDocs(query(collection(fs, 'videoChunks'), where('vid', '==', vid)));
      const parts = []; snap.forEach(d => parts.push(d.data()));
      if (!parts.length) return null;
      parts.sort((a, b) => a.i - b.i);
      return new Blob(parts.map(p => Uint8Array.from(atob(p.data), c => c.charCodeAt(0))), { type });
    },
    async deleteVideo(vid) {
      const snap = await getDocs(query(collection(fs, 'videoChunks'), where('vid', '==', vid)));
      await Promise.allSettled(snap.docs.map(d => deleteDoc(d.ref)));
    },
    /** Avisos com o app fechado: pede permissão, pega o endereço de aviso deste aparelho e guarda em pushTokens. */
    async enablePush(vapidKey) {
      if (!uid) throw new Error('Entre na sua conta primeiro.');
      if (!vapidKey) throw new Error('Os avisos ainda não foram configurados no Partz.');
      const m = await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging.js');
      if (!(await m.isSupported())) throw Object.assign(new Error('Este navegador não recebe avisos.'), { code: 'unsupported' });
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw Object.assign(new Error('Você não permitiu os avisos. Libere nas configurações do navegador.'), { code: 'denied' });
      const reg = await navigator.serviceWorker.register('sw.js');
      await navigator.serviceWorker.ready;
      const token = await m.getToken(m.getMessaging(app), { vapidKey, serviceWorkerRegistration: reg });
      if (!token) throw new Error('Não deu para ativar os avisos agora.');
      await setDoc(doc(fs, 'pushTokens', token), { uid, t: Date.now(), ua: navigator.userAgent.slice(0, 120) });
      return token;
    },
    /** Lê um documento avulso que a pessoa pode ver sem estar na lista (ex.: link de orçamento). */
    async fetchDoc(coll, id) { const s = await getDoc(doc(fs, coll, id)); return s.exists() ? { ...s.data(), id: s.id } : null; },
    /** Mantém um documento avulso sempre atualizado (ex.: orçamento aberto por quem vai pagar). */
    watchDoc(coll, id) {
      const k = S.queryKey({ coll, doc: id });
      pinned.add(k);
      if (subs.has(k)) return;
      const entry = { coll, docs: {}, unsub: () => {} };
      subs.set(k, entry);
      entry.unsub = onSnapshot(doc(fs, coll, id), snap => { entry.docs = snap.exists() ? { [snap.id]: snap.data() } : {}; readyKeys.add(k); emit(); }, () => { readyKeys.add(k); emit(); });
    }
  };
}
