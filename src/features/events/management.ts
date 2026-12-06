import type { Request, Response } from 'express';
import { formatBrt, toInputValue } from '../../domain/dates.js';
import { formatBRL } from '../../domain/money.js';
import { html, type Raw } from '../../http/html.js';
import { page, sendPage, type SessionUser } from '../../http/layout.js';
import type { EventRow, EventStatus } from './queries.js';

/**
 * Registro de seções da página de gestão `/organizador/eventos/:id`.
 *
 * Como usar (F05, F06, F07): em arquivo próprio da feature, chame
 * `registerManagementSection({ id: 'checkin', order: 20, render })` no carregamento do módulo
 * (ou dentro da função de rotas da feature). `render` devolve o HTML da seção (use `html`).
 * Seções aparecem depois de "Dados do evento", ordenadas por `order` (empate: ordem de registro).
 *
 * Para responder um POST da feature na mesma página, use
 * `renderManagementPage(req, res, { flash: { section, message, kind }, status })`;
 * a seção cujo `id` bate com `flash.section` recebe o `flash` em `ctx.flash`.
 * As rotas da feature devem ser protegidas por `requireOrganizer` e `requireOwnedEvent`
 * (que põe o evento em `res.locals.event`).
 */
export type ManagementFlash = { section: string; message: string; kind: 'ok' | 'error' };

export type ManagementContext = {
  event: EventRow;
  user: SessionUser;
  req: Request;
  /** Só chega à seção cujo `id` é `flash.section`. */
  flash?: ManagementFlash;
};

export type ManagementSection = {
  id: string;
  order: number;
  render(ctx: ManagementContext): Promise<string | Raw>;
};

const sections: ManagementSection[] = [];

/** Registra (ou substitui, se o `id` já existir) uma seção da página de gestão. */
export function registerManagementSection(s: ManagementSection): void {
  const i = sections.findIndex((x) => x.id === s.id);
  if (i >= 0) sections[i] = s;
  else sections.push(s);
}

/** Só para testes: remove uma seção registrada. */
export function unregisterManagementSection(id: string): void {
  const i = sections.findIndex((x) => x.id === id);
  if (i >= 0) sections.splice(i, 1);
}

export const STATUS_LABEL: Record<EventStatus, string> = {
  draft: 'Rascunho',
  published: 'Publicado',
  cancelled: 'Cancelado',
};

export interface EventFormValues {
  name: string;
  startsAt: string;
  venue: string;
  capacity: string;
  price: string;
}

/** Valores do formulário a partir de um evento existente. */
export function formValuesFromEvent(e: EventRow): EventFormValues {
  const reais = Math.floor(e.priceCents / 100);
  const cents = String(e.priceCents % 100).padStart(2, '0');
  return {
    name: e.name,
    startsAt: toInputValue(e.startsAt),
    venue: e.venue,
    capacity: String(e.capacity),
    price: `${reais},${cents}`,
  };
}

/** Valores do formulário a partir do corpo enviado (para reexibir com os erros). */
export function formValuesFromBody(body: Record<string, unknown> | undefined): EventFormValues {
  const s = (v: unknown) => (typeof v === 'string' ? v : '');
  const b = body ?? {};
  return { name: s(b.name), startsAt: s(b.startsAt), venue: s(b.venue), capacity: s(b.capacity), price: s(b.price) };
}

export function errorList(errors: string | string[] | undefined): Raw | '' {
  const list = errors === undefined ? [] : Array.isArray(errors) ? errors : [errors];
  if (list.length === 0) return '';
  return html`<ul class="error">${list.map((m) => html`<li>${m}</li>`)}</ul>`;
}

/** Campos do formulário de evento (compartilhado por criação e edição). */
export function eventFormFields(v: EventFormValues): Raw {
  return html`
  <label for="name">Nome</label>
  <input id="name" name="name" value="${v.name}" maxlength="120" required>
  <label for="startsAt">Data e hora de início</label>
  <input id="startsAt" name="startsAt" type="datetime-local" value="${v.startsAt}" required>
  <label for="venue">Local</label>
  <input id="venue" name="venue" value="${v.venue}" maxlength="120" required>
  <label for="capacity">Lotação</label>
  <input id="capacity" name="capacity" inputmode="numeric" value="${v.capacity}" required>
  <label for="price">Preço (R$)</label>
  <input id="price" name="price" inputmode="decimal" value="${v.price}" required>`;
}

export interface RenderManagementOptions {
  status?: number;
  flash?: ManagementFlash;
  /** Erro(s) do formulário de edição; reexibe o formulário com o que foi enviado. */
  formError?: string | string[];
}

/** Monta e envia a página de gestão do evento em `res.locals.event`. */
export async function renderManagementPage(
  req: Request,
  res: Response,
  opts: RenderManagementOptions = {},
): Promise<void> {
  const event = res.locals.event as EventRow;
  const user = req.user!;

  const values = opts.formError !== undefined ? formValuesFromBody(req.body) : formValuesFromEvent(event);

  const editSection: Raw =
    event.status === 'cancelled'
      ? html`<section id="dados"><h2>Dados do evento</h2>${errorList(opts.formError)}<p>Evento cancelado — edição bloqueada</p></section>`
      : html`<section id="dados"><h2>Dados do evento</h2>
${errorList(opts.formError)}
<form method="post" action="/organizador/eventos/${event.id}/editar">${eventFormFields(values)}
  <p><button type="submit">Salvar alterações</button></p>
</form></section>`;

  const publish: Raw | '' =
    event.status === 'draft'
      ? html`<form method="post" action="/organizador/eventos/${event.id}/publicar"><button type="submit">Publicar</button></form>`
      : '';

  const ordered = sections.map((s, i) => ({ s, i })).sort((a, b) => a.s.order - b.s.order || a.i - b.i);
  const rendered: Raw[] = [];
  for (const { s } of ordered) {
    const flash = opts.flash && opts.flash.section === s.id ? opts.flash : undefined;
    const out = await s.render({ event, user, req, flash });
    rendered.push(html`<section id="secao-${s.id}">${out}</section>`);
  }

  const body = html`
<p><a href="/organizador">&larr; Meus eventos</a></p>
<h1>${event.name}</h1>
<dl>
  <dt>Status</dt><dd>${STATUS_LABEL[event.status]}</dd>
  <dt>Data</dt><dd>${formatBrt(event.startsAt)}</dd>
  <dt>Local</dt><dd>${event.venue}</dd>
  <dt>Lotação</dt><dd>${event.capacity}</dd>
  <dt>Preço</dt><dd>${formatBRL(event.priceCents)}</dd>
  <dt>Página do evento</dt><dd><a href="/eventos/${event.id}">/eventos/${event.id}</a></dd>
</dl>
${publish}
${opts.flash && !ordered.some(({ s }) => s.id === opts.flash!.section) ? html`<p class="${opts.flash.kind === 'error' ? 'error' : 'ok'}">${opts.flash.message}</p>` : ''}
${editSection}
${rendered}`;

  sendPage(res, page({ title: event.name, user, body, status: opts.status }));
}
