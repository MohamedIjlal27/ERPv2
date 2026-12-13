// All settings come from environment variables (see ../.env.example). Nothing secret has a default that would be safe to ship.
export interface Config {
  databaseUrl: string; port: number; host: string; jwtSecret: string; jwtTtlSeconds: number; fieldMasterKey: string; pspProvider: string; pspWebhookSecret: string;
  cronSecret: string; allowedOrigins: string[]; staticDir: string; siteUrl: string; mailMode: 'console' | 'webhook'; mailFrom: string; mailWebhookUrl: string; mailWebhookToken: string;
  filesDir: string; trustProxy: boolean; https: boolean; devCodes: boolean; authRatePerMin: number; jobs: boolean; bodyLimit: number; basePath: string; fileStore: 'disk' | 'db'; maxFileBytes: number; dbPoolMax: number; serverless: boolean; logLevel: 'debug' | 'info' | 'warn' | 'error';
}
const num = (v: string | undefined, d: number) => { const n = Number(v); return v && Number.isFinite(n) ? n : d; };
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const prod = env.NODE_ENV === 'production'; const serverless = Boolean(env.VERCEL) || env.SERVERLESS === '1';
  const need = (k: string) => { const v = env[k]; if (!v) throw new Error(`${k} is required (see server/.env.example)`); return v; };
  const jwtSecret = env.JWT_SECRET ?? (prod ? need('JWT_SECRET') : 'dev-only-secret-change-me-dev-only-secret');
  if (prod && jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
  const fieldMasterKey = env.FIELD_MASTER_KEY ?? (prod ? need('FIELD_MASTER_KEY') : '');
  const mailMode = (env.MAIL_MODE ?? 'console') as Config['mailMode'];
  if (prod && !(env.SITE_URL ?? '').startsWith('https://')) throw new Error('SITE_URL must be your https address in production (the server sends HSTS and builds links from it)');
  if (prod && mailMode === 'console') throw new Error('MAIL_MODE=console only works in development; set MAIL_MODE=webhook with MAIL_WEBHOOK_URL');
  return {
    databaseUrl: env.DATABASE_URL ?? need('DATABASE_URL'), port: num(env.PORT, 8787), host: env.HOST ?? '127.0.0.1', jwtSecret, jwtTtlSeconds: num(env.JWT_TTL_SECONDS, 12 * 3600), fieldMasterKey,
    pspProvider: env.PSP_PROVIDER ?? 'fake', pspWebhookSecret: env.PSP_WEBHOOK_SECRET ?? (prod ? need('PSP_WEBHOOK_SECRET') : 'dev-webhook-secret'), cronSecret: env.CRON_SECRET ?? (prod ? need('CRON_SECRET') : 'dev-cron-secret'),
    allowedOrigins: (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean), staticDir: env.STATIC_DIR ?? '', siteUrl: env.SITE_URL ?? '', mailMode, mailFrom: env.MAIL_FROM ?? 'no-reply@example.invalid',
    mailWebhookUrl: env.MAIL_WEBHOOK_URL ?? '', mailWebhookToken: env.MAIL_WEBHOOK_TOKEN ?? '', filesDir: env.FILES_DIR ?? (prod && !serverless ? need('FILES_DIR') : '.files'), authRatePerMin: num(env.AUTH_RATE_PER_MIN, 30), trustProxy: env.TRUST_PROXY === '1' || serverless, https: (env.SITE_URL ?? '').startsWith('https://'), devCodes: !prod && env.DEV_LOGIN_CODES === '1', jobs: env.JOBS !== 'off' && !serverless, bodyLimit: num(env.BODY_LIMIT, 1_000_000), basePath: (env.BASE_PATH ?? (serverless ? '/api' : '')).replace(/\/$/, ''),
    fileStore: (env.FILES_STORE ?? (serverless ? 'db' : 'disk')) as 'disk' | 'db', maxFileBytes: Math.round(num(env.MAX_FILE_MB, serverless ? 4 : 10) * 1024 * 1024), dbPoolMax: num(env.DB_POOL_MAX, serverless ? 3 : 10), serverless,
    logLevel: (env.LOG_LEVEL ?? 'info') as Config['logLevel'],
  };
}
