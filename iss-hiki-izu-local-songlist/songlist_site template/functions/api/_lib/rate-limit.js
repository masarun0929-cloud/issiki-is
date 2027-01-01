/** 公開の書き込みAPI用の、短時間の連投を抑える仕組み（D1） */
import { voterHash } from './voter.js';

const TABLE = `CREATE TABLE IF NOT EXISTS request_rate_limits (
  who TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
)`;

async function db(env, run) {
  try { return await run(env.DB); } catch (error) {
    if (!/no such table/i.test(String(error?.message))) throw error;
    await env.DB.prepare(TABLE).run();
    return run(env.DB);
  }
}

/**
 * scope ごと・IPごとに、windowMs の間に max 回までに制限する。
 * 超えたら status 429 のエラーを投げる。
 */
export async function checkRateLimit(env, request, { scope, max = 20, windowMs = 10 * 60e3 }) {
  if (!env.DB) return;
  const who = await voterHash(request, env, `rate:${scope}`);
  const now = Date.now();
  const row = await db(env, (d) => d.prepare('SELECT count, reset_at FROM request_rate_limits WHERE who = ?').bind(who).first());
  if (row && row.reset_at > now) {
    if (row.count >= max) {
      const error = new Error('短時間に送りすぎです。しばらく待ってから試してください');
      error.status = 429;
      throw error;
    }
    await db(env, (d) => d.prepare('UPDATE request_rate_limits SET count = count + 1 WHERE who = ?').bind(who).run());
    return;
  }
  await db(env, (d) => d.prepare(`
    INSERT INTO request_rate_limits (who, count, reset_at) VALUES (?, 1, ?)
    ON CONFLICT(who) DO UPDATE SET count = 1, reset_at = excluded.reset_at
  `).bind(who, now + windowMs).run());
}
