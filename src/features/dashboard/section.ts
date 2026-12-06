import { pool } from '../../db.js';
import { formatBRL } from '../../domain/money.js';
import { html } from '../../http/html.js';
import { registerManagementSection } from '../events/management.js';
import { getDashboard } from './service.js';

registerManagementSection({
  id: 'dashboard',
  order: 10,
  async render({ event }) {
    const d = await getDashboard(pool, event);
    return html`<h2>Painel</h2>
<dl class="dashboard">
  <dt>Confirmados</dt><dd data-metric="confirmed">${d.confirmed}</dd>
  <dt>Pendentes</dt><dd data-metric="pending">${d.pending}</dd>
  <dt>Check-ins</dt><dd data-metric="checkins">${d.checkins}</dd>
  <dt>Vagas disponíveis</dt><dd data-metric="available">${d.availableSeats}</dd>
  <dt>Receita</dt><dd data-metric="revenue">${formatBRL(d.revenueCents)}</dd>
  <dt>Estornados</dt><dd data-metric="refunded">${d.refunded}</dd>
</dl>`;
  },
});
