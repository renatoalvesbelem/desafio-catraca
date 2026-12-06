import { pathToFileURL } from 'node:url';
import { hashPassword } from './features/auth/password.js';
import { newId } from './domain/ids.js';
import { pool } from './db.js';
import { migrate } from './migrate.js';

export const SEED_USERS = [
  { name: 'Organizador A', email: 'organizador.a@catraca.dev', password: 'catraca-a', role: 'organizer' },
  { name: 'Organizador B', email: 'organizador.b@catraca.dev', password: 'catraca-b', role: 'organizer' },
  { name: 'Participante', email: 'participante@catraca.dev', password: 'catraca-p', role: 'participant' },
] as const;

/** Idempotente: garante que as três contas documentadas existem e entram com as senhas do AGENTS.md. */
export async function seed(): Promise<void> {
  for (const u of SEED_USERS) {
    await pool.query(
      `INSERT INTO users (id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO UPDATE
         SET password_hash = EXCLUDED.password_hash, name = EXCLUDED.name, role = EXCLUDED.role`,
      [newId('usr'), u.name, u.email, await hashPassword(u.password), u.role],
    );
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try {
    await migrate();
    await seed();
    console.log('seed ok');
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
