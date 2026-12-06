import { html } from '../../http/html.js';
import { registerManagementSection } from '../events/management.js';
import { CHECKIN_MESSAGES, type CheckInResult } from './service.js';

/** Seção "Check-in" da página de gestão do evento. O campo fica disponível em qualquer status do evento. */
export function registerCheckinSection(): void {
  registerManagementSection({
    id: 'checkin',
    order: 20,
    async render({ event, flash }) {
      const code = flash ? (Object.keys(CHECKIN_MESSAGES) as CheckInResult[]).find((k) => CHECKIN_MESSAGES[k] === flash.message) : undefined;
      return html`<h2>Check-in</h2>
<form method="post" action="/organizador/eventos/${event.id}/checkin">
  <label for="checkin-code">Código do ingresso</label>
  <input id="checkin-code" name="code" autocomplete="off" required>
  <p><button type="submit">Validar</button></p>
</form>
${flash ? html`<p class="checkin-result" data-result="${code ?? flash.kind}">${flash.message}</p>` : ''}`;
    },
  });
}
