import { createApp } from './app.js';
import { config } from './config.js';
import { pool } from './db.js';
import { startGatewayWorker, stopGatewayWorker } from './features/purchase/gateway.js';
import { migrate } from './migrate.js';
import { seed } from './seed.js';

async function waitForDb(): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      if (attempt >= 30) throw err;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

await waitForDb();
const applied = await migrate();
if (applied.length) console.log(`migrações aplicadas: ${applied.join(', ')}`);
await seed();

startGatewayWorker();

const server = createApp().listen(config.port, () => {
  console.log(`Catraca ouvindo na porta ${config.port}`);
});

function shutdown(): void {
  server.close(() => {
    stopGatewayWorker()
      .then(() => pool.end()).finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
