import { formatBrt } from '../../domain/dates.js';
import { html } from '../../http/html.js';
import { registerManagementSection } from '../events/management.js';

/** Seção "Cancelar evento" da página de gestão (order 90). */
export function registerCancellationSection(): void {
  registerManagementSection({
    id: 'cancellation',
    order: 90,
    async render({ event, flash }) {
      const notice = flash
        ? html`<p class="${flash.kind === 'error' ? 'error' : 'ok'}">${flash.message}</p>`
        : '';
      if (event.status === 'draft') return html`${notice}`;
      if (event.status === 'cancelled') {
        return html`<h2>Evento cancelado</h2>
${notice}
<p>Evento cancelado${event.cancelledAt ? html` em ${formatBrt(event.cancelledAt)}` : ''}.</p>`;
      }
      return html`<h2>Cancelar evento</h2>
${notice}
<p>O cancelamento é irreversível: o evento sai da vitrine e da API, e os ingressos são estornados ou cancelados.</p>
<form method="post" action="/organizador/eventos/${event.id}/cancelar"><button type="submit">Cancelar evento</button></form>`;
    },
  });
}
