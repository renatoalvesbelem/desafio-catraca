/** `35000` → `R$ 350,00` (separador de milhar com ponto). */
export function formatBRL(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(Math.trunc(cents));
  const reais = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const centavos = (abs % 100).toString().padStart(2, '0');
  return `${negative ? '-' : ''}R$ ${reais},${centavos}`;
}

/**
 * Converte "150,00", "150.00" ou "150" em centavos. Devolve `null` se não for um valor
 * monetário válido (vazio, negativo, mais de duas casas, texto).
 */
export function parseBRL(input: string): number | null {
  const s = String(input ?? '').trim();
  const m = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const reais = Number(m[1]);
  const centavos = m[2] ? Number(m[2].padEnd(2, '0')) : 0;
  const cents = reais * 100 + centavos;
  return Number.isSafeInteger(cents) ? cents : null;
}
