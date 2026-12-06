import { randomInt } from 'node:crypto';

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomString(alphabet: string, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[randomInt(alphabet.length)];
  return out;
}

/** `prefix_` + 8 caracteres base32 minúsculos aleatórios. */
export function newId(prefix: string): string {
  return `${prefix}_${randomString(BASE32, 8)}`;
}

/** Código de ingresso: 8 caracteres de `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`. */
export function newTicketCode(): string {
  return randomString(CODE_ALPHABET, 8);
}
