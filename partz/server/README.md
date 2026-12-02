# Servidor de pagamentos do Partz (Asaas)

Este servidor recebe o dinheiro dos pedidos e já divide na hora: a parte da loja vai para a carteira da loja e a taxa do Partz fica com o Partz. Ele também paga o motoboy quando a entrega é confirmada.

Ele começa no **modo de teste da Asaas (sandbox)**: nenhum dinheiro de verdade é movimentado.

## O que ele faz

| Ação | Como funciona |
|---|---|
| Carteira da loja, oficina ou motoboy | Cria uma subconta na Asaas com o CPF/CNPJ da pessoa. Só para cadastros aprovados. A chave da subconta fica guardada com criptografia e nunca vai para o celular. |
| Cobrança de pedido | Gera o PIX (QR e copia e cola) ou o link do cartão, já com a divisão: loja recebe o valor menos a taxa (9,5% entrega própria/retirada, 13,5% entrega Partz). |
| Pagamento do orçamento do mecânico | O link de orçamento gera a cobrança dividida entre a loja das peças e o mecânico. |
| Aviso da Asaas (webhook) | Quando o pagamento cai, o pedido vira "pago" e a loja recebe o alerta. Avisos repetidos são ignorados. |
| Entrega confirmada | Com o código de entrega, o Partz transfere a corrida para a carteira do motoboy (uma vez só). |
| Saque | A pessoa saca por PIX para a chave cadastrada, respeitando o saldo e o mínimo de R$ 10. |
| Estorno | A loja do pedido ou o dono devolve o dinheiro ao cliente. |

## Coisas importantes da Asaas

1. **A conta principal precisa ser CNPJ.** Conta de CPF não pode criar subcontas (as carteiras dos lojistas).
2. **Peça à Asaas para liberar subcontas e split** ("contas white label" ou "BaaS"). Isso passa por uma análise deles antes de funcionar em produção.
3. **A taxa da Asaas sai antes da divisão.** Por padrão o Partz paga essa taxa (sai da parte do Partz). Para a loja pagar, mude `gatewayFeePayer` para `loja` em `config/partz` no Firestore.
4. **Pedidos pequenos:** se a divisão passar do valor que sobra depois da taxa da Asaas, o servidor reduz a parte do Partz automaticamente para a cobrança não ser recusada.

## Como colocar no ar (passo a passo)

1. **Firebase:** crie um projeto novo em console.firebase.google.com (separado do Gatecão), ative o plano **Blaze**, o **Authentication** e o **Firestore** (região `southamerica-east1`).
2. **Asaas de teste:** crie a conta em sandbox.asaas.com, vá em *Integrações → Chave de API* e gere a chave (começa com `$aact_`).
3. **Segredos** (rode na pasta `partz/`):
   ```bash
   npm i -g firebase-tools && firebase login
   firebase use --add            # escolha o projeto do Partz
   firebase functions:secrets:set ASAAS_API_KEY        # cole a chave do sandbox
   firebase functions:secrets:set ASAAS_WEBHOOK_TOKEN  # invente uma senha longa
   firebase functions:secrets:set PARTZ_SECRET_KEY     # outra senha longa (mín. 16 letras)
   cd server && npm install && npm test && cd ..
   firebase deploy
   ```
4. **Webhook na Asaas:** em *Integrações → Webhooks*, cadastre a URL da função `asaasWebhook` (aparece no fim do deploy), coloque o mesmo `ASAAS_WEBHOOK_TOKEN` no campo "token de autenticação" e marque os eventos de **Cobranças**.
5. **Teste rápido** (opcional): `ASAAS_API_KEY='chave do sandbox' npm run smoke:sandbox` cria um PIX de teste de R$ 10.

Para ir para produção depois: troque a chave por uma de produção e mude o parâmetro `ASAAS_ENV` para `production`. Só faça isso depois da Asaas aprovar as subcontas.

**Nunca mande a chave da Asaas por chat, WhatsApp ou e-mail.** Ela só vai no comando `secrets:set`.

## Testes

```bash
cd partz/server && npm test     # 16 testes, sem internet e sem Asaas
```

## Próxima fase

Hoje o app guarda usuários, produtos e pedidos no próprio celular. O próximo passo é mover esses dados para o Firestore e ligar o checkout e a Carteira do app nestas rotas.
