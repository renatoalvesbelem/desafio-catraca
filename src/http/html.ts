/** HTML já confiável: não é escapado de novo quando interpolado em `html`. */
export class Raw {
  constructor(readonly value: string) {}
  toString(): string {
    return this.value;
  }
}

export function raw(value: string): Raw {
  return new Raw(value);
}

/** Escapa texto para uso em conteúdo e atributos HTML. */
export function h(value: unknown): string {
  if (value instanceof Raw) return value.value;
  if (value === null || value === undefined || value === false) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function render(value: unknown): string {
  if (Array.isArray(value)) return value.map(render).join('');
  return h(value);
}

/**
 * Template string que escapa cada interpolação. Use `raw()` (ou o resultado de outro `html`)
 * para inserir HTML confiável; arrays são concatenados.
 */
export function html(strings: TemplateStringsArray, ...values: unknown[]): Raw {
  let out = strings[0];
  values.forEach((v, i) => {
    out += render(v) + strings[i + 1];
  });
  return new Raw(out);
}
