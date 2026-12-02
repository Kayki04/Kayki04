/* Liga o Partz ao Firebase (MODO ONLINE). Enquanto PARTZ_FIREBASE estiver null, o app roda em
 * modo demonstração, com dados de exemplo guardados só no navegador.
 *
 * Onde pegar: Firebase → engrenagem → Configurações do projeto → Seus apps → app da Web (</>).
 * Estes dados NÃO são segredo: todo site com Firebase mostra isso. Quem protege o banco são as
 * regras (server/firestore.rules).                                                              */
window.PARTZ_FIREBASE = window.PARTZ_FIREBASE || null;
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
window.PARTZ_API = window.PARTZ_API || '';
