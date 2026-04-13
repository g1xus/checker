import 'dotenv/config';

export const BOT_TOKEN = process.env.BOT_TOKEN;
if (!BOT_TOKEN) throw new Error('BOT_TOKEN is required in .env');

export const ADMIN_IDS = new Set(
  (process.env.ADMIN_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map(Number),
);

export const DB_PATH = process.env.DB_PATH || 'joins.db';

export const PROXY_URL = process.env.PROXY_URL || '';
