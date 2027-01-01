/** 年末投票API: 投票の受付・自分の票・受付状況 */
import { voterHash } from '../voter.js';
import { checkRateLimit } from '../rate-limit.js';
import {
  fail, trimText, oneLine, readJson, ensureSchema, readSettings, phaseNow, mainDeadlineAt,
  liveWindow, MIN_SONGS, MAX_SONGS, NAMESPACE,
} from './common.js';
import { countBallots } from './results.js';

/* ---------------- 投票 ---------------- */

/** 送られてきた曲を検証する。重複は取り除き、3〜5曲に収まらなければ弾く */
export function cleanSongs(input) {
  const seen = new Set();
  const songs = [];
  for (const raw of Array.isArray(input) ? input : []) {
    const key = trimText(raw?.key).slice(0, 300);
    const title = trimText(raw?.title).slice(0, 200);
    if (!key || !title || seen.has(key)) continue;
    seen.add(key);
    songs.push({ key, title, artist: trimText(raw?.artist).slice(0, 200) });
  }
  if (songs.length < MIN_SONGS || songs.length > MAX_SONGS) {
    throw fail(`曲は${MIN_SONGS}〜${MAX_SONGS}曲で選んでください`, 400);
  }
  return songs;
}

/** 投票する。同じ人が同じ段階で出し直したら、前の票を置き換える */
export async function submitBallot(env, request) {
  await ensureSchema(env);
  await checkRateLimit(env, request, { scope: 'year-end-vote', max: 20, windowMs: 10 * 60e3 });
  const settings = await readSettings(env);
  const phase = phaseNow(env, settings);
  if (phase === 'closed') throw fail('投票の受付は終了しました', 403);

  const payload = await readJson(request);
  const songs = cleanSongs(payload.songs);
  const voterName = oneLine(payload.voterName).slice(0, 40);
  const message = oneLine(payload.message).slice(0, 200);
  const hash = await voterHash(request, env, NAMESPACE);
  const now = new Date().toISOString();

  await env.DB.prepare(`
    INSERT INTO year_end_ballots (voter_hash, phase, voter_name, message, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(voter_hash, phase) DO UPDATE SET
      voter_name = excluded.voter_name,
      message    = excluded.message,
      updated_at = excluded.updated_at
  `).bind(hash, phase, voterName, message, now, now).run();

  const ballot = await env.DB.prepare(
    'SELECT id FROM year_end_ballots WHERE voter_hash = ? AND phase = ?',
  ).bind(hash, phase).first();
  if (!ballot) throw new Error('投票の保存に失敗しました');

  // 出し直しのときは前回の曲を消してから入れ直す
  await env.DB.prepare('DELETE FROM year_end_ballot_songs WHERE ballot_id = ?').bind(ballot.id).run();
  for (const song of songs) {
    await env.DB.prepare(
      'INSERT OR IGNORE INTO year_end_ballot_songs (ballot_id, song_key, title, artist) VALUES (?, ?, ?, ?)',
    ).bind(ballot.id, song.key, song.title, song.artist).run();
  }

  return { ok: true, phase, count: songs.length, songs: songs.map((s) => s.key) };
}

/** 自分が今の段階で投票済みかどうか。他人の結果は含めない */
export async function myBallot(env, request) {
  await ensureSchema(env);
  const settings = await readSettings(env);
  const phase = phaseNow(env, settings);
  const hash = await voterHash(request, env, NAMESPACE);

  // closed のときは直前の段階（live）を見せて「投票済み」と伝えられるようにする
  const target = phase === 'closed' ? 'live' : phase;
  const ballot = await env.DB.prepare(
    'SELECT id, voter_name, message, updated_at FROM year_end_ballots WHERE voter_hash = ? AND phase = ?',
  ).bind(hash, target).first();
  if (!ballot) return { voted: false, phase };

  const rows = await env.DB.prepare(
    'SELECT song_key, title, artist FROM year_end_ballot_songs WHERE ballot_id = ?',
  ).bind(ballot.id).all();
  return {
    voted: true,
    phase,
    votedAt: ballot.updated_at,
    voterName: ballot.voter_name || '',
    message: ballot.message || '',
    songs: (rows.results || []).map((r) => ({ key: r.song_key, title: r.title, artist: r.artist || '' })),
  };
}

export async function status(env) {
  await ensureSchema(env);
  const settings = await readSettings(env);
  const phase = phaseNow(env, settings);
  const mainEnd = mainDeadlineAt(env);

  return {
    phase,                                   // 'main' | 'live' | 'closed'
    open: phase !== 'closed',
    deadline: mainEnd === null ? null : new Date(mainEnd).toISOString(),
    ...liveWindow(env, settings),
    showResults: phase === 'closed',         // 結果の公表は歌枠が終わってから
    ballots: await countBallots(env, phase === 'live' ? 'live' : 'main'),
    minSongs: MIN_SONGS,
    maxSongs: MAX_SONGS,
  };
}
