# Partz · a peça certa, em 30 minutos

Marketplace de autopeças que liga **lojista**, **mecânico/oficina** e **cliente final**, com entrega por motoboy.
Esta pasta é a primeira versão como **site/PWA**: abre no celular pelo link do WhatsApp, sem baixar nada, e pode ser instalada na tela inicial.

## Como rodar

Qualquer servidor de arquivos estáticos serve. No computador:

```bash
cd partz
python3 -m http.server 8080
# abra http://localhost:8080
```

Para publicar, suba a pasta inteira (`index.html`, `app.js`, `sw.js`, `manifest.webmanifest`, ícones) em qualquer hospedagem com HTTPS
(Firebase Hosting, Netlify, Vercel, GitHub Pages). Com HTTPS o navegador oferece "Instalar app".

Para testar: em **Entrar com um perfil de demonstração** há cliente, mecânico, lojistas, motoboy e admin prontos.
Abra duas abas (cliente numa, lojista na outra): ao pagar, a tela da loja fica amarela e toca **PEDIDO NOVO** até alguém aceitar.
Para entrar pelo WhatsApp no teste, use (11) 98888-1001 (cliente), (11) 97777-2002 (oficina), (11) 91111-0001 (loja) ou (11) 96666-4004 (motoboy); o código aparece na tela.

## O que já funciona

| Parte do projeto | Onde está |
|---|---|
| 1. Cadastro em 3 tipos (+ motoboy). Cliente libera na hora; mecânico, lojista e motoboy aguardam aprovação com botão pronto para o WhatsApp. Valida CPF e CNPJ. O cliente cadastra **todos os seus veículos** (carro, moto, van ou caminhão), sem placa. | `VIEWS.cadastro`, `submitSignup` |
| Toda escolha de lista (tipo de veículo, marca, modelo, categoria, produto) tem busca e, quando não acha, botão **Adicionar**. O que é adicionado vale para todo mundo e aparece no Admin › Catálogo para revisão. Marcas e modelos adicionados ficam separados por tipo de veículo. | `combo`, `COMBO`, `comboAdd` |
| 2. Produto com 2 preços, foto, compatibilidade por tipo de veículo + marca/modelo/ano (ou "serve em qualquer modelo" de carro, moto, van ou caminhão), estoque, tempo TURBO/RÁPIDO/NORMAL e Patrocinado | `VIEWS['loja-produto']` |
| Regra: cliente nunca vê o preço de mecânico | `RULES.priceFor` (só mecânico **aprovado** recebe `priceMec`) |
| 3. Busca pelo veículo escolhido (da garagem do cliente ou escolhendo tipo, marca e modelo), lojas mais perto primeiro, estrelas, selo de entrega, tag Patrocinado. Carrinho > PIX/cartão > alerta com som na loja | `offersFor`, `RULES.sortOffers`, `checkAlerts` |
| 4. Entrega própria (taxa de 9,5%) ou pelo Partz (13,5% + taxa de entrega paga pelo cliente). Painel do motoboy: raio de 5 km, aceitar, mapa, retirada, entrega, ganhos do dia para PIX | `lojaConfig`, `VIEWS.motoboy`, `VIEWS.corrida` |
| Regra do TURBO: 3 atrasos em entregas de 30 min = perde o selo | `RULES.applyDelivery` |
| 5. Orçamento do mecânico: peça (preço parceiro) + mão de obra, link de pagamento para o cliente, que vê só o total | `VIEWS['orcamento-novo']`, `VIEWS.pagar` |
| 6. Patrocinado R$ 5/dia, posição 1; pausa se a avaliação cair abaixo de 4,3 ou se houver atraso nos últimos 7 dias | `RULES.sponsorStatus`, `lojaDestaque` |
| 7. Aba Descobrir estilo vídeo curto com COMPRAR AGORA; lojista e mecânico postam vídeos de até 60 s | `VIEWS.descobrir`, `VIEWS['postar-video']` |
| 8. Taxas: 9,5% sobre a venda com entrega própria ou retirada, 13,5% com entrega pelo Partz (a taxa de entrega é do cliente e vai para o motoboy), Patrocinado à parte; painel financeiro da loja e números do admin | `CONFIG`, `lojaConfig`, `VIEWS.admin` |

### Vitrine (versão 4)

Tema sempre claro (só o feed de vídeos é escuro). Início em formato de vitrine: veículo do cliente no topo, faixa de confiança (30 min, troca em 7 dias, retirada grátis), categorias com ícone, "mande uma foto", sintomas, fileiras "Chega em até 30 min", "Mais vendidos perto de você", "Lojas perto de você" e "Vistos recentemente", e a grade de 2 colunas com botão **+** para adicionar sem sair da tela. Página da loja (vitrine). Página da peça com preço grande, parcelamento, "chega hoje até HH:MM", comparação entre lojas, "aproveite e leve" e botões **Adicionar** / **Comprar agora** fixos. Carrinho com "aproveite e leve", resumo, parcelamento e botão fixo de pagamento. Parcelas sem juros configuráveis no painel do dono (máximo de parcelas e valor mínimo de cada uma).

### Painel do dono

Na tela **Entrar**, digite o WhatsApp do dono (`CONFIG.OWNER_PHONE` em `app.js`) e você cai direto no painel, sem código. O dono não aparece na lista de perfis de demonstração.

| Aba | O que dá para fazer |
|---|---|
| Resumo | **Ver o app como** cliente, oficina, loja, motoboy ou visitante (uma barra amarela leva de volta ao painel); o que precisa de atenção; vendas do dia e receita |
| Pedidos | Todos os pedidos e cotações, com filtro e busca; abrir qualquer pedido, mudar a situação, tirar o motoboy, cancelar com estorno, ver como cliente ou loja |
| Pessoas | Todos os cadastros; editar dados, aprovar, bloquear (a pessoa não entra e a loja some da busca), ver como |
| Aprovações | Aprovar ou recusar oficinas, lojas e motoboys, com atalho para o WhatsApp |
| Lojas | Abrir/fechar, modo de entrega, dar dias de Patrocinado, registrar atraso, zerar TURBO, ver como loja |
| Produtos | Mudar preço, estoque, prazo, Patrocinado ou esconder qualquer peça; tirar vídeos do ar |
| Catálogo | Revisar marcas, modelos, e categorias adicionados pelos usuários |
| Configurações | Taxa da plataforma, preço do Patrocinado, taxa de entrega, raios, prazos, regra do TURBO, WhatsApp do Partz, ligar/desligar a demonstração; sair do painel |
| Dados | Baixar cópia de tudo, restaurar de um arquivo, recomeçar (mantém o dono e as configurações) |

Atenção: nesta versão sem servidor, quem digitar o número do dono entra no painel. Com servidor, o código vai para o WhatsApp desse número e só quem tem o celular entra.

### Facilidade de uso (versão 3)

| Para quem | O que tem |
|---|---|
| Todos | **Ver peças sem cadastro** (o cadastro só é pedido ao pagar, mandar foto ou ver pedidos, e depois volta para onde a pessoa estava); entrar com o WhatsApp (código de 4 números, sem senha); dicas na primeira vez em cada tela; aviso de sem internet; avaliação com comentário |
| Cliente | Garagem com carro, moto, van e caminhão; busca por sintoma ("barulho ao frear") e cotação por foto, que as lojas respondem; cada peça aparece uma vez com "N lojas · a partir de"; selo "Serve no seu carro"; ordenar por mais perto, mais barato ou chega antes; garagem com vários carros; endereço com complemento e referência; retirar na loja; código de entrega; mapa do motoboy; falar com loja e motoboy; comprar de novo; pedir troca em até 7 dias; aviso a cada mudança no pedido |
| Mecânico | Peças da própria oficina no orçamento; modelos de orçamento; editar e duplicar; saber se o cliente abriu o link; botão para lembrar o cliente |
| Lojista | Alerta de pedido em tela cheia que toca até aceitar (cancelado sozinho em 3 min); aba Cotações; trocas e devoluções; estoque sim/não direto na lista; importar planilha; duplicar peça; horário de funcionamento; etiqueta do pacote |
| Motoboy | Botões grandes; Waze e Google Maps; código de entrega; ganhos da semana |

Valores como taxa, preço do Patrocinado, raio do motoboy e taxa de entrega (R$ 6,90 + R$ 1,50/km) ficam em `CONFIG`, no topo de `app.js`.

## Modo online (Firebase + pagamento de verdade)

O app tem dois modos e decide sozinho pelo arquivo `firebase-config.js`:

| | Demonstração (padrão) | Online |
|---|---|---|
| Quando | `PARTZ_FIREBASE` vazio | `PARTZ_FIREBASE` com os dados do app Web do Firebase |
| Dados | ficam no navegador, com exemplos | Firestore, iguais em todos os aparelhos |
| Login | código de teste no WhatsApp | WhatsApp + senha (Firebase Authentication) |
| Pagamento | simulado | servidor `server/` + Asaas (se `PARTZ_API` estiver preenchido); sem ele, o pedido fica "aguardando pagamento" e o dono confirma no painel |

Como funciona por dentro:
- `cloud.js` faz o login e mantém o DB do app igual ao Firestore; `cloud-sync.js` decide o que vai para cada coleção.
- **Preço de mecânico fica em outra coleção** (`partnerPrices`), que só mecânico aprovado, a loja dona e o dono conseguem ler. CPF, telefone e PIX ficam em `userPrivate`.
- `server/firestore.rules` é quem protege o banco: pedido nasce "aguardando pagamento" e só o servidor (aviso da Asaas) ou o dono marca como pago; loja não se aprova nem se patrocina; atraso do TURBO não se apaga.
- O servidor **recalcula o preço** de todo pedido e orçamento com os preços do banco antes de cobrar.
- O dono entra com o WhatsApp `21959240452` e a senha da conta criada em Firebase → Authentication.

Testes (em `partz/server`): `npm test` (pagamentos), `npm run test:rules` (regras do banco no emulador), `npm run test:online` (app + Firebase emulado + servidor, de ponta a ponta).

## O que ainda falta (próximos passos)

1. **Ligar o modo online de verdade**: criar o app Web no Firebase, ativar login por e-mail/senha, colar as regras, preencher `firebase-config.js` e colocar o servidor no ar (`server/README.md`).
2. **Ligar o pagamento real**: chave da Asaas de produção, subcontas liberadas pela Asaas, conta principal CNPJ.
3. **Consulta de placa** (opcional, paga): ficou fora por custo. Hoje o cliente escolhe tipo, marca, modelo e ano.
4. **Push** para o pedido novo tocar com o app fechado (Web Push / FCM).
5. **Mapa e rotas** reais (Google Maps ou Mapbox) e localização do motoboy em tempo real.
6. **Hospedagem dos vídeos** (Storage + CDN). Hoje ficam salvos só no aparelho de quem postou.
7. Trocar `CONFIG.PARTZ_WHATSAPP` pelo número real que recebe as aprovações.
