'use strict';
/* Teste rápido contra o AMBIENTE DE TESTE da Asaas (não mexe em dinheiro de verdade).
 * Uso: ASAAS_API_KEY='$aact_...chave do sandbox...' node scripts/sandbox-smoke.js
 * Cria um cliente de teste, uma cobrança PIX de R$ 10,00 e mostra o PIX copia e cola. */
const { asaasClient } = require('../lib/asaas');

(async () => {
  const key = process.env.ASAAS_API_KEY;
  if (!key) { console.error('Defina ASAAS_API_KEY com a chave do ambiente de TESTE (sandbox).'); process.exit(1); }
  const a = asaasClient({ apiKey: key, env: 'sandbox', userAgent: 'Partz/1.0 (teste)' });
  const c = await a.createCustomer({ name: 'Cliente Teste Partz', cpfCnpj: '52998224725' });
  console.log('cliente criado:', c.id);
  const due = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const p = await a.createPayment({ customer: c.id, billingType: 'PIX', value: 10, dueDate: due, description: 'Teste Partz', externalReference: 'teste-partz' });
  console.log('cobrança criada:', p.id, p.status);
  const q = await a.pixQrCode(p.id);
  console.log('PIX copia e cola:', q.payload);
  const b = await a.balance(key);
  console.log('saldo da conta de teste:', b.balance);
  console.log('Tudo certo: a chave funciona e o servidor fala com a Asaas.');
})().catch(e => { console.error('Falhou:', e.message); process.exit(1); });
