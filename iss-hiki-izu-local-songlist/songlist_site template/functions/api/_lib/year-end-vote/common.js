/** 年末投票APIの共通部品（定数・期間判定・スキーマ・認可） */
import { authLevel } from '../auth.js';

export const MIN_SONGS = 3;
export const MAX_SONGS = 5;
export const NAMESPACE = 'year-end-vote';

// 本投票の締切。環境変数 VOTE_DEADLINE があればそちらが優先されるので、
// Cloudflare の設定画面からでも延長・短縮できる。
export const DEFAULT_DEADLINE = '2026-12-30T20:00:00+09:00';

export const PHASES = ['main', 'live'];

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

/**
 * 前後の空白だけを落とす。
 * NFKC はかけない。かけると「ありがとう！」が「ありがとう!」になるなど、
 * 書いてもらった文面が勝手に変わる。曲の key も songs.json の表記とずれてしまう。
 */
export function trimText(value) {
  return String(value == null ? '' : value).trim();
}

/** 名前や一言など、1行で表示する欄用。改行や連続空白だけをつぶす */
export function oneLine(value) {
  return trimText(value).replace(/\s+/g, ' ');
}

export function fail(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

export async function ensureSchema(env) {
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS year_end_ballots (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      voter_hash  TEXT    NOT NULL,
      phase       TEXT    NOT NULL DEFAULT 'main',
      voter_name  TEXT,
      message     TEXT,
      created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT    NOT NULL DEFAULT (datetime('now')),
      UNIQUE (voter_hash, phase)
    )
  `).run();
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS year_end_ballot_songs (
      ballot_id   INTEGER NOT NULL,
      song_key    TEXT    NOT NULL,
      title       TEXT    NOT NULL,
      artist      TEXT,
      PRIMARY KEY (ballot_id, song_key)
    )
  `).run();
  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS year_end_settings (
      key         TEXT PRIMARY KEY,
      value       TEXT,
      updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `).run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_yeb_song ON year_end_ballot_songs (song_key)').run();
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_yeb_phase ON year_end_ballots (phase, created_at DESC)').run();
}

/* ---------------- 期間の判定 ---------------- */

/** ISO文字列をミリ秒に。読めなければ null */
export function parseAt(value) {
  const at = Date.parse(trimText(value));
  return Number.isFinite(at) ? at : null;
}

/** 本投票の締切（ミリ秒）。読めない値なら null ＝ 締切なし扱いで投票を止めない */
export function mainDeadlineAt(env) {
  return parseAt(trimText(env.VOTE_DEADLINE) || DEFAULT_DEADLINE);
}

export async function readSettings(env) {
  const rows = await env.DB.prepare('SELECT key, value FROM year_end_settings').all();
  const out = {};
  for (const row of rows.results || []) out[row.key] = row.value;
  return out;
}

/** ライブ投票の開始時刻。未設定なら本投票の締切と同時（＝締切後そのまま始まる） */
export function liveStartAt(env, settings) {
  return parseAt(settings.live_start) ?? mainDeadlineAt(env);
}

/**
 * 今どの段階か。
 *   main   … 本投票の締切前
 *   live   … 締切後で、ライブ投票の開始時刻を過ぎており、まだ終了させていない
 *   closed … それ以外
 * 終了時刻(live_end)は空のままが普通で、管理画面の「終了」を押したときにその時刻が入る。
 * 配信が伸びても短く終わっても、その場で締められるようにするため。
 */
export function phaseNow(env, settings, now = Date.now()) {
  const mainEnd = mainDeadlineAt(env);
  if (mainEnd === null || now <= mainEnd) return 'main';

  const start = liveStartAt(env, settings);
  if (start === null || now < start) return 'closed';
  const end = parseAt(settings.live_end);
  if (end !== null && now >= end) return 'closed';
  return 'live';
}

export async function assertAdmin(request, env) {
  if (!env.ADMIN_TOKEN) throw fail('ADMIN_TOKEN is not configured', 503);
  if (await authLevel(request, env) !== 'admin') throw fail('Invalid admin token', 401);
}

export function liveWindow(env, settings) {
  const start = liveStartAt(env, settings);
  const end = parseAt(settings.live_end);
  return {
    liveStart: start === null ? null : new Date(start).toISOString(),
    // null は「まだ終了していない」。管理画面で終了を押すまで受け付ける
    liveEnd: end === null ? null : new Date(end).toISOString(),
  };
}
