import Database from 'better-sqlite3';
import { DB_PATH } from './config.js';

function connect() {
  const db = new Database(DB_PATH);
  db.pragma('foreign_keys = ON');
  return db;
}

export function initDb() {
  const db = connect();
  db.exec(`
    CREATE TABLE IF NOT EXISTS channels (
      channel_id  INTEGER PRIMARY KEY,
      title       TEXT,
      username    TEXT,
      added_at    TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS joins (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_id       INTEGER NOT NULL REFERENCES channels(channel_id) ON DELETE CASCADE,
      user_id          INTEGER NOT NULL,
      username         TEXT,
      first_name       TEXT NOT NULL,
      invite_link      TEXT,
      invite_link_name TEXT,
      joined_at        TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_joins_channel_user ON joins(channel_id, user_id);
    CREATE INDEX IF NOT EXISTS idx_joins_invite_link  ON joins(invite_link);
  `);
  db.close();
}

export function addChannel(channelId, title, username) {
  const db = connect();
  const addedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  db.prepare(
    'INSERT OR IGNORE INTO channels (channel_id, title, username, added_at) VALUES (?, ?, ?, ?)',
  ).run(channelId, title ?? null, username ?? null, addedAt);
  db.close();
}

export function updateChannel(channelId, title, username) {
  const db = connect();
  db.prepare('UPDATE channels SET title = ?, username = ? WHERE channel_id = ?').run(
    title ?? null,
    username ?? null,
    channelId,
  );
  db.close();
}

export function removeChannel(channelId) {
  const db = connect();
  db.prepare('DELETE FROM channels WHERE channel_id = ?').run(channelId);
  db.close();
}

export function getChannels() {
  const db = connect();
  const rows = db
    .prepare('SELECT channel_id, title, username, added_at FROM channels ORDER BY added_at')
    .all();
  db.close();
  return rows;
}

export function isTracked(channelId) {
  const db = connect();
  const row = db.prepare('SELECT 1 FROM channels WHERE channel_id = ?').get(channelId);
  db.close();
  return row !== undefined;
}

export function recordJoin(channelId, userId, username, firstName, inviteLink, inviteLinkName, joinedAt) {
  const db = connect();
  // joinedAt — Unix timestamp (seconds) from Telegram
  const joinedAtStr = new Date(joinedAt * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  db.prepare(
    `INSERT INTO joins (channel_id, user_id, username, first_name, invite_link, invite_link_name, joined_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(channelId, userId, username ?? null, firstName, inviteLink ?? null, inviteLinkName ?? null, joinedAtStr);
  db.close();
}

export function getJoinsForUser(channelId, userId) {
  const db = connect();
  const rows = db
    .prepare(
      `SELECT id, username, first_name, invite_link, invite_link_name, joined_at
       FROM joins
       WHERE channel_id = ? AND user_id = ?
       ORDER BY joined_at DESC`,
    )
    .all(channelId, userId);
  db.close();
  return rows;
}

export function getStats(channelId) {
  const db = connect();
  const rows = db
    .prepare(
      `SELECT invite_link, invite_link_name, COUNT(*) AS count
       FROM joins
       WHERE channel_id = ?
       GROUP BY invite_link, invite_link_name
       ORDER BY count DESC`,
    )
    .all(channelId);
  db.close();
  return rows;
}

export function getRecentJoins(channelId, limit = 20) {
  const db = connect();
  const rows = db
    .prepare(
      `SELECT user_id, username, first_name, invite_link, invite_link_name, joined_at
       FROM joins
       WHERE channel_id = ?
       ORDER BY joined_at DESC
       LIMIT ?`,
    )
    .all(channelId, limit);
  db.close();
  return rows;
}
