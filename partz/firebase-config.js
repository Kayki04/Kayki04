/* Liga o Partz ao Firebase (MODO ONLINE). Enquanto PARTZ_FIREBASE estiver null, o app roda em
 * modo demonstração, com dados de exemplo guardados só no navegador.
 *
 * Onde pegar: Firebase → engrenagem → Configurações do projeto → Seus apps → app da Web (</>).
 * Estes dados NÃO são segredo: todo site com Firebase mostra isso. Quem protege o banco são as
 * regras (server/firestore.rules).                                                              */
window.PARTZ_FIREBASE = window.PARTZ_FIREBASE || {
  apiKey: 'AIzaSyC1gc3cVv68VVJaStd_fktLqqjTQvz1LIM',
  authDomain: 'ipartz-b04f6.firebaseapp.com',
  projectId: 'ipartz-b04f6',
  storageBucket: 'ipartz-b04f6.firebasestorage.app',
  messagingSenderId: '189907119985',
  appId: '1:189907119985:web:5029481a627f65c60c90d0'
};
/* Exemplo:
window.PARTZ_FIREBASE = window.PARTZ_FIREBASE || {
  apiKey: 'AIza...',
  authDomain: 'ipartz-b04f6.firebaseapp.com',
  projectId: 'ipartz-b04f6',
  appId: '1:...:web:...'
};
*/

/* Endereço do servidor de pagamentos (Render). Vazio = pagamento online ainda desligado:
 * o pedido fica "aguardando pagamento" e o dono confirma no painel. */
window.PARTZ_API = window.PARTZ_API || 'auto';  // 'auto' = o próprio site (Worker da Cloudflare) liga sozinho quando a Asaas estiver configurada

/* Chave pública dos avisos (Firebase → Configurações do projeto → Cloud Messaging → Certificados push da Web).
 * Não é segredo. Vazia = botão "Ativar avisos" explica que ainda não está ligado. */
window.PARTZ_VAPID = window.PARTZ_VAPID || 'BEnbW4s9tR0WvUU_0IbRFSoDD4Zv6bhKTihhDhDFrvS4fqGwOR4EtG_HPQYFfRjjRL-Jg7lYFPI50DrQfLhdM3w';
