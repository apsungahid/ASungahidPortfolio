// Environment parsing. Fails fast with a readable message when config is wrong.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATA_DIR: z.string().min(1).default('data'),
  PUBLIC_URL: z.url().default('http://localhost:3000'),
  SESSION_SECRET: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_SECURE: z.enum(['true', 'false']).optional(),
  SMTP_FROM: z.string().max(200).optional(),
  NOTIFY_EMAIL: z.email().optional().or(z.literal('')),
  MAPTILER_KEY: z.string().trim().min(8).max(300).regex(/^[A-Za-z0-9._-]+$/, 'letters, digits, . - and _ only').optional(),
  MAPTILER_MAP: z.string().trim().regex(/^[a-z0-9-]{1,60}$/).default('dataviz-dark'),
  GEMINI_API_KEY: z.string().trim().min(10).max(300).regex(/^[A-Za-z0-9._-]+$/, 'letters, digits, . - and _ only').optional(), // newer Google keys contain dots
  GEMINI_MODEL: z.string().trim().regex(/^[a-z0-9.-]{1,60}$/).default('gemini-3.5-flash-lite'),
  // The contest search uses Google Search through Gemini. Google's free plan does not include search on
  // current models; with billing on, 5,000 searches a month are free (then charged).
  GEMINI_SEARCH_MODEL: z.string().trim().regex(/^[a-z0-9.-]{1,60}$/).default('gemini-3.5-flash-lite'),
  // OpenAI (ChatGPT's API, prepaid credit): asked when Gemini fails, or first if AI_ORDER says so.
  OPENAI_API_KEY: z.string().trim().min(20).max(400).regex(/^[A-Za-z0-9._-]+$/, 'letters, digits, . - and _ only').optional(),
  OPENAI_MODEL: z.string().trim().regex(/^[a-z0-9.-]{1,60}$/).default('gpt-6-luna'),
  OPENAI_SEARCH_MODEL: z.string().trim().regex(/^[a-z0-9.-]{1,60}$/).default('gpt-6-luna'),
  AI_ORDER: z.string().trim().regex(/^(gemini|openai)(,(gemini|openai))?$/, 'gemini,openai or openai,gemini').default('gemini,openai')
}).superRefine((env, ctx) => {
  if (env.NODE_ENV === 'production' && (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32)) {
    ctx.addIssue({ code: 'custom', path: ['SESSION_SECRET'], message: 'must be at least 32 characters in production' });
  }
});

// Empty strings in .env mean "not set".
const clean = env => Object.fromEntries(Object.entries(env).filter(([, v]) => v !== ''));

export function loadConfig(env = process.env) {
  const parsed = schema.safeParse(clean(env));
  if (!parsed.success) {
    const lines = parsed.error.issues.map(i => `  ${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new Error('Invalid configuration:\n' + lines.join('\n'));
  }
  const c = parsed.data;
  const dataDir = path.resolve(ROOT, c.DATA_DIR);
  return {
    env: c.NODE_ENV,
    isProd: c.NODE_ENV === 'production',
    host: c.HOST,
    port: c.PORT,
    publicUrl: c.PUBLIC_URL.replace(/\/$/, ''),
    sessionSecret: c.SESSION_SECRET,
    dataDir,
    dbPath: path.join(dataDir, 'portfolio.db'),
    uploadsDir: path.join(dataDir, 'uploads'),
    mediaDir: path.join(dataDir, 'media'),
    publicDir: path.join(ROOT, 'public'),
    smtp: c.SMTP_HOST ? { host: c.SMTP_HOST, port: c.SMTP_PORT ?? 587, secure: c.SMTP_SECURE ? c.SMTP_SECURE === 'true' : (c.SMTP_PORT ?? 587) === 465, user: c.SMTP_USER, pass: c.SMTP_PASS, from: c.SMTP_FROM } : null,
    notifyEmail: c.NOTIFY_EMAIL || null,
    // Map tiles and place search (server side only; the key never reaches the browser).
    maptiler: c.MAPTILER_KEY ? { key: c.MAPTILER_KEY, map: c.MAPTILER_MAP } : null,
    // Suggested titles and captions (Google Gemini; server side only).
    gemini: c.GEMINI_API_KEY ? { key: c.GEMINI_API_KEY, model: c.GEMINI_MODEL, searchModel: c.GEMINI_SEARCH_MODEL } : null,
    openai: c.OPENAI_API_KEY ? { key: c.OPENAI_API_KEY, model: c.OPENAI_MODEL, searchModel: c.OPENAI_SEARCH_MODEL } : null,
    aiOrder: [...new Set(c.AI_ORDER.split(','))],
    contestsFile: path.join(ROOT, 'content', 'contests.md')
  };
}

// Loads .env from the project root if present (Node 22 built-in, no dotenv needed).
export function loadEnvFile() {
  const file = path.join(ROOT, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
}
