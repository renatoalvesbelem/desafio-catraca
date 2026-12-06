import { html, h, Raw, raw } from './html.js';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: 'organizer' | 'participant';
}

export interface PageOptions {
  title: string;
  user: SessionUser | null | undefined;
  body: Raw | string;
  status?: number;
}

export interface RenderedPage {
  status: number;
  html: string;
}

function nav(user: SessionUser | null | undefined): Raw {
  const links: Raw[] = [html`<a href="/">Vitrine</a>`];
  if (user?.role === 'participant') links.push(html`<a href="/meus-ingressos">Meus ingressos</a>`);
  if (user?.role === 'organizer') links.push(html`<a href="/organizador">Área do organizador</a>`);
  if (user) {
    links.push(html`<span class="user">${user.name}</span>`);
    links.push(html`<form method="post" action="/sair" class="inline"><button type="submit">Sair</button></form>`);
  } else {
    links.push(html`<a href="/entrar">Entrar</a>`);
    links.push(html`<a href="/cadastro">Criar conta</a>`);
  }
  return html`<nav>${links}</nav>`;
}

const STYLE = `
body{font-family:system-ui,sans-serif;margin:0;color:#1a1a1a;background:#fafafa}
nav{display:flex;gap:1rem;align-items:center;padding:.75rem 1.5rem;background:#222;color:#fff}
nav a{color:#fff;text-decoration:none}
nav .user{margin-left:auto}
nav form.inline{display:inline;margin:0}
main{max-width:56rem;margin:1.5rem auto;padding:0 1rem}
label{display:block;margin:.75rem 0 .25rem}
input,select{padding:.4rem;font:inherit}
button{padding:.4rem .9rem;font:inherit;cursor:pointer}
.error{color:#a00;font-weight:600}
table{border-collapse:collapse;width:100%}
th,td{border-bottom:1px solid #ddd;padding:.4rem;text-align:left}
`;

/** Monta a página HTML completa com a navegação. Devolve `{status, html}` para o handler enviar. */
export function page(opts: PageOptions): RenderedPage {
  const body = opts.body instanceof Raw ? opts.body : raw(String(opts.body));
  const doc = html`<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${opts.title} · Catraca</title>
<style>${raw(STYLE)}</style>
</head>
<body>
${nav(opts.user)}
<main>
${body}
</main>
</body>
</html>`;
  return { status: opts.status ?? 200, html: doc.value };
}

/** Atalho: `sendPage(res, page({...}))`. */
export function sendPage(res: import('express').Response, p: RenderedPage): void {
  res.status(p.status).type('html').send(p.html);
}

export { h };
