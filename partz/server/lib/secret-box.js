'use strict';
/* Guarda a apiKey de cada subconta cifrada (AES-256-GCM) no banco.
 * A chave de cifra vem de um segredo do servidor (PARTZ_SECRET_KEY), nunca do banco. */
const crypto = require('crypto');

const keyFrom = secret => {
  if (!secret || secret.length < 16) throw new Error('PARTZ_SECRET_KEY ausente ou curta demais (mínimo 16 caracteres).');
  return crypto.createHash('sha256').update(secret).digest();
};
function seal(plain, secret) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const enc = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join('.');
}
function open(box, secret) {
  const [v, iv, tag, data] = String(box).split('.');
  if (v !== 'v1') throw new Error('Formato de segredo desconhecido.');
  const d = crypto.createDecipheriv('aes-256-gcm', keyFrom(secret), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
}
module.exports = { seal, open };
