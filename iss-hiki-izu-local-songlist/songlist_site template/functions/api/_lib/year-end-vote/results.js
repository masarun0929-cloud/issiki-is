/** 年末投票API: 集計・結果公開・カード・途中経過・設定 */
import { assertStreamerOrAdmin, authLevel } from '../auth.js';
import {
  fail, trimText, readJson, ensureSchema, readSettings, phaseNow, mainDeadlineAt, liveStartAt,
  parseAt, liveWindow, assertAdmin, PHASES,
} from './common.js';

/* ---------------- 集計 ---------------- */

export async function rankingFor(env, phase, limit = 0) {
  const sql = `
    SELECT s.song_key, MAX(s.title) AS title, MAX(s.artist) AS artist, COUNT(*) AS votes
    FROM year_end_ballot_songs s
    JOIN year_end_ballots b ON b.id = s.ballot_id
    WHERE b.phase = ?
    GROUP BY s.song_key
    ORDER BY votes DESC, title ASC
    ${limit > 0 ? 'LIMIT ?' : ''}
  `;
  const stmt = limit > 0
    ? env.DB.prepare(sql).bind(phase, limit)
    : env.DB.prepare(sql).bind(phase);
  const rows = await stmt.all();
  return (rows.results || []).map((r, i) => ({
    rank: i + 1,
    key: r.song_key,
    title: r.title,
    artist: r.artist || '',
    votes: r.votes,
  }));
}

export async function countBallots(env, phase) {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM year_end_ballots WHERE phase = ?').bind(phase).first();
  return row?.n || 0;
}

export async function messagesFor(env, phase) {
  const rows = await env.DB.prepare(`
    SELECT voter_name, message, updated_at
    FROM year_end_ballots
    WHERE phase = ? AND message <> ''
    ORDER BY updated_at DESC
    LIMIT 300
  `).bind(phase).all();
  return (rows.results || []).map((m) => ({
    voterName: m.voter_name || '',
    message: m.message,
    at: m.updated_at,
  }));
}

/**
 * 誰でも見られる結果。特設ページがこれを読む。
 *
 * 本投票中(main)は何も返さない。締切前に結果が漏れてしまうため。
 * 締切後は本投票の結果が確定するので自動で公開し、
 * ライブ投票は受付中なら途中経過、終了後なら最終結果として見せる。
 */
export async function liveResults(env) {
  await ensureSchema(env);
  const settings = await readSettings(env);
  const phase = phaseNow(env, settings);
  // 公表は歌枠が終わってから（ライブ投票を終了したとき）。
  // 枠の中でサプライズとして発表できるよう、本投票もライブ投票もそれまで伏せる。
  if (phase !== 'closed') throw fail('結果は歌枠が終わってから発表します', 403);

  const main = await rankingFor(env, 'main', 500);
  const live = await rankingFor(env, 'live', 500);

  return {
    phase,
    // 既存の読み手との互換のため、ライブ投票はトップレベルにも置く
    ballots: await countBallots(env, 'live'),
    ranking: live.slice(0, 30),
    live: {
      final: true,
      ballots: await countBallots(env, 'live'),
      ranking: live.slice(0, 30),
    },
    main: {
      final: true,
      ballots: await countBallots(env, 'main'),
      ranking: main.slice(0, 30),
    },
    // 本投票にライブ投票を足したもの。枠中にどれだけ伸びたかが分かるように
    // 曲ごとの内訳（本投票ぶん・ライブでの増加ぶん）を付ける
    combined: combineRankings(main, live).slice(0, 30),
  };
}

/**
 * 本投票とライブ投票を曲ごとに足し合わせる。
 * 合計の多い順、同数なら枠中に伸びたほうを上にする。
 */
export function combineRankings(main, live) {
  const byKey = new Map();
  const put = (item, field) => {
    const row = byKey.get(item.key) || {
      key: item.key, title: item.title, artist: item.artist, mainVotes: 0, liveVotes: 0,
    };
    row[field] = item.votes;
    if (!row.title) row.title = item.title;
    if (!row.artist) row.artist = item.artist;
    byKey.set(item.key, row);
  };
  for (const item of main) put(item, 'mainVotes');
  for (const item of live) put(item, 'liveVotes');

  return [...byKey.values()]
    .map((row) => ({ ...row, votes: row.mainVotes + row.liveVotes }))
    .sort((a, b) => b.votes - a.votes || b.liveVotes - a.liveVotes
      || String(a.title).localeCompare(String(b.title), 'ja'))
    .map((row, i) => ({ rank: i + 1, ...row }));
}

/**
 * メッセージカード用の生データ。一人分ずつ、選んだ曲と添えて返す。
 * 公開しない（管理トークンが要る）。
 */
export async function ballotCards(env, request) {
  // 開発者はいつでも。配信者（イズさん）は 20:00 の締切を過ぎてから。
  // 締切前に見られると、集計前の中身が本人に渡ってしまう
  const level = await authLevel(request, env);
  if (level !== 'admin') {
    if (level !== 'streamer') throw fail('Unauthorized', 401);
    if (Date.now() < mainDeadlineAt(env)) {
      throw fail('締切（12/30 20:00）を過ぎてからのお楽しみです', 403);
    }
  }
  await ensureSchema(env);

  const rows = await env.DB.prepare(`
    SELECT id, phase, voter_name, message, updated_at
    FROM year_end_ballots
    ORDER BY updated_at ASC
  `).all();
  const ballots = rows.results || [];
  if (!ballots.length) return { cards: [] };

  // 選んだ順番は保存していないので曲名順で並べる
  const songRows = await env.DB.prepare(`
    SELECT ballot_id, song_key, title, artist
    FROM year_end_ballot_songs
    ORDER BY ballot_id ASC, title ASC
  `).all();

  const byBallot = new Map();
  for (const s of songRows.results || []) {
    if (!byBallot.has(s.ballot_id)) byBallot.set(s.ballot_id, []);
    byBallot.get(s.ballot_id).push({ key: s.song_key, title: s.title, artist: s.artist || '' });
  }

  return {
    cards: ballots.map((b) => ({
      id: b.id,
      phase: b.phase,
      voterName: b.voter_name || '',
      message: b.message || '',
      at: b.updated_at,
      songs: byBallot.get(b.id) || [],
    })),
  };
}

export async function progress(env, request) {
  await assertStreamerOrAdmin(request, env);
  await ensureSchema(env);
  const settings = await readSettings(env);
  const phase = phaseNow(env, settings);

  const out = { phase, settings: liveWindow(env, settings) };
  for (const p of PHASES) {
    out[p] = {
      final: p === 'main' ? phase !== 'main' : phase === 'closed',
      ballots: await countBallots(env, p),
      // 上位だけではなく全曲。管理画面の results と揃える
      ranking: await rankingFor(env, p),
    };
  }
  return out;
}

export async function results(env, request) {
  await assertAdmin(request, env);
  await ensureSchema(env);
  const settings = await readSettings(env);

  const out = { phase: phaseNow(env, settings), settings: liveWindow(env, settings) };
  for (const phase of PHASES) {
    out[phase] = {
      ballots: await countBallots(env, phase),
      ranking: await rankingFor(env, phase),
      messages: await messagesFor(env, phase),
    };
  }
  return out;
}

export async function saveSettings(env, request) {
  await assertAdmin(request, env);
  await ensureSchema(env);
  const payload = await readJson(request);

  const now = new Date().toISOString();
  const next = {};

  if (payload.action === 'end') {
    // 配信が終わったところで「終了」を押す使い方。今この瞬間で締める
    next.live_end = now;
  } else if (payload.action === 'reopen') {
    // 間違って終了したときの戻し。終了時刻を消して受付を再開する
    next.live_end = '';
  } else {
    for (const key of ['live_start', 'live_end']) {
      if (!(key in payload)) continue;
      const raw = trimText(payload[key]);
      if (raw && parseAt(raw) === null) throw fail(`${key} の日時が読み取れません`, 400);
      next[key] = raw;        // 空文字なら「未設定に戻す」
    }
  }

  const merged = { ...(await readSettings(env)), ...next };
  if (merged.live_start && merged.live_end
      && parseAt(merged.live_end) !== null && parseAt(merged.live_start) !== null
      && parseAt(merged.live_end) <= parseAt(merged.live_start)) {
    throw fail('終了時刻は開始時刻より後にしてください', 400);
  }

  for (const [key, value] of Object.entries(next)) {
    await env.DB.prepare(`
      INSERT INTO year_end_settings (key, value, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).bind(key, value, now).run();
  }
  const settings = await readSettings(env);
  return { ok: true, ...liveWindow(env, settings), phase: phaseNow(env, settings) };
}

/** 今の受付状況。曲別の内訳は返さない */
