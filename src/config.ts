function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export const config = {
  port: num('PORT', 3000),
  databaseUrl: process.env.DATABASE_URL || 'postgres://catraca:catraca@db:5432/catraca',
  partnerApiKey: process.env.PARTNER_API_KEY || 'catraca-parceiro-local',
  gatewayDelayScale: num('GATEWAY_DELAY_SCALE', 1),
  gatewayPollMs: num('GATEWAY_POLL_MS', 200),
  dbPoolMax: num('DB_POOL_MAX', 20),
  sessionTtlHours: num('SESSION_TTL_HOURS', 72),
};
