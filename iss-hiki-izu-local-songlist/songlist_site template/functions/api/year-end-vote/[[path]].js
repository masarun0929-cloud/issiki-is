// 年末企画「ベストソング投票」API
//
// 投票は2段階。集計は混ぜない。
//   main … 本投票（12/30 20:00 締切）。結果は歌枠が終わるまで伏せる。
//          配信者と開発者は progress でいつでも途中経過を見られる
//   live … 枠中のライブ投票。本投票の締切と同時に始まり、終了は管理画面から手動。
//          結果は誰でも見られる
// 混ぜないのは、順位が見えている状態で入れた1票と、何も見ずに入れた1票を
// 同じ重さで足すと、先に投票してくれた人の票の意味が薄れてしまうため。
import { voterHash } from '../_lib/voter.js';
import { assertStreamerOrAdmin, authLevel } from '../_lib/auth.js';

const MIN_SONGS = 3;
const MAX_SONGS = 5;
const NAMESPACE = 'year-end-vote';

// 本投票の締切。環境変数 VOTE_DEADLINE があればそちらが優先されるので、
// Cloudflare の設定画面からでも延長・短縮できる。
const DEFAULT_DEADLINE = '2026-12-30T20:00:00+09:00';

const PHASES = ['main', 'live'];

function json(data, status = 200) {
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
function trimText(value) {
  return String(value == null ? '' : value).trim();
}

/** 名前や一言など、1行で表示する欄用。改行や連続空白だけをつぶす */
function oneLine(value) {
  return trimText(value).replace(/\s+/g, ' ');
}

function fail(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

async function ensureSchema(env) {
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
function parseAt(value) {
  const at = Date.parse(trimText(value));
  return Number.isFinite(at) ? at : null;
}

/** 本投票の締切（ミリ秒）。読めない値なら null ＝ 締切なし扱いで投票を止めない */
function mainDeadlineAt(env) {
  return parseAt(trimText(env.VOTE_DEADLINE) || DEFAULT_DEADLINE);
}

async function readSettings(env) {
  const rows = await env.DB.prepare('SELECT key, value FROM year_end_settings').all();
  const out = {};
  for (const row of rows.results || []) out[row.key] = row.value;
  return out;
}

/** ライブ投票の開始時刻。未設定なら本投票の締切と同時（＝締切後そのまま始まる） */
function liveStartAt(env, settings) {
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
function phaseNow(env, settings, now = Date.now()) {
  const mainEnd = mainDeadlineAt(env);
  if (mainEnd === null || now <= mainEnd) return 'main';

  const start = liveStartAt(env, settings);
  if (start === null || now < start) return 'closed';
  const end = parseAt(settings.live_end);
  if (end !== null && now > end) return 'closed';
  return 'live';
}

/* ---------------- 投票 ---------------- */

/** 送られてきた曲を検証する。重複は取り除き、3〜5曲に収まらなければ弾く */
function cleanSongs(input) {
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
async function submitBallot(env, request) {
  await ensureSchema(env);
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
async function myBallot(env, request) {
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

/* ---------------- 集計 ---------------- */

async function rankingFor(env, phase, limit = 0) {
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

async function countBallots(env, phase) {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM year_end_ballots WHERE phase = ?').bind(phase).first();
  return row?.n || 0;
}

async function messagesFor(env, phase) {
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
async function liveResults(env) {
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
function combineRankings(main, live) {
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
async function ballotCards(env, request) {
  // 開発者はいつでも。配信者（イズさん）は 20:00 の締切を過ぎてから。
  // 締切前に見られると、集計前の中身が本人に渡ってしまう
  const level = authLevel(request, env);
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

function assertAdmin(request, env) {
  if (!env.ADMIN_TOKEN) throw fail('ADMIN_TOKEN is not configured', 503);
  if (request.headers.get('x-admin-token') !== env.ADMIN_TOKEN) throw fail('Invalid admin token', 401);
}

/** 管理者向け。本投票とライブ投票を分けて返す */
/**
 * 配信者専用ページが読む途中経過・結果。
 * いつでも見られる（20:00 前は途中経過、締切後は確定した結果）。
 * 自由記述は返さない。メッセージはカードにして渡すため。
 */
async function progress(env, request) {
  assertStreamerOrAdmin(request, env);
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

async function results(env, request) {
  assertAdmin(request, env);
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

function liveWindow(env, settings) {
  const start = liveStartAt(env, settings);
  const end = parseAt(settings.live_end);
  return {
    liveStart: start === null ? null : new Date(start).toISOString(),
    // null は「まだ終了していない」。管理画面で終了を押すまで受け付ける
    liveEnd: end === null ? null : new Date(end).toISOString(),
  };
}

/** ライブ投票の開始・終了時刻を設定する */
async function saveSettings(env, request) {
  assertAdmin(request, env);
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
async function status(env) {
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

export async function onRequest(context) {
  const { request, env, params } = context;
  if (!env.DB) return json({ error: 'D1 binding DB is missing' }, 500);

  const path = Array.isArray(params.path) ? params.path.join('/') : (params.path || '');
  try {
    if (request.method === 'POST' && !path) return json(await submitBallot(env, request));
    if (request.method === 'POST' && path === 'settings') return json(await saveSettings(env, request));
    if (request.method === 'GET' && path === 'mine') return json(await myBallot(env, request));
    if (request.method === 'GET' && path === 'status') return json(await status(env));
    if (request.method === 'GET' && path === 'live-results') return json(await liveResults(env));
    if (request.method === 'GET' && path === 'progress') return json(await progress(env, request));
    if (request.method === 'GET' && path === 'results') return json(await results(env, request));
    if (request.method === 'GET' && path === 'cards') return json(await ballotCards(env, request));
    return json({ error: 'Not found' }, 404);
  } catch (error) {
    return json({ error: error.message || 'Request failed' }, error.status || 500);
  }
}
