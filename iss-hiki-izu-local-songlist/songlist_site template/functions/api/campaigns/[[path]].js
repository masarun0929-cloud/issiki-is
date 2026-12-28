/**
 * 企画（投票・アンケート）API。
 *
 * 年末ベストソング投票のような企画を、コードを足さずにデータとして作れるようにする。
 * 1つの企画は「段階(phase)」を1つ以上持ち、段階ごとに受付期間と
 * 結果を見せるかどうかを決められる。回答は段階ごとに1人1票で、出し直すと置き換わる。
 *
 * 既存の年末投票（functions/api/year-end-vote/）には影響しない。
 */

import { voterHash } from '../_lib/voter.js';
import { assertStreamerOrAdmin } from '../_lib/auth.js';

const QUESTION_TYPES = new Set(['text', 'textarea', 'choice', 'multi']);
const STATUSES = new Set(['draft', 'open', 'closed']);
const MAX_SONGS_LIMIT = 20;        // 1人が選べる曲数の上限（設定ミス防止）
const MAX_NAME = 40;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function fail(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

/** 前後の空白だけ落とす。NFKC はかけない（全角の「！」を半角にしないため） */
function trimText(value) {
  return String(value == null ? '' : value).trim();
}

/** 名前など1行で見せるもの。改行と連続空白を1つに畳む */
function oneLine(value) {
  return trimText(value).replace(/\s+/g, ' ');
}

/** URL に使える形か。英小文字・数字・ハイフンのみ */
// 管理ルートと同じ名前にすると、その企画の公開ページに届かなくなる
const RESERVED_SLUGS = new Set(['admin']);

function cleanSlug(value) {
  const slug = trimText(value).toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return slug.slice(0, 50);
}

async function readJson(request) {
  const text = await request.text();
  if (!text) return {};
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw fail('内容を読み取れませんでした', 400);
  }
  // null や配列が来ても、この先で落ちないようにしておく
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw fail('内容を読み取れませんでした', 400);
  }
  return parsed;
}

function parseAt(value) {
  const text = trimText(value);
  if (!text) return null;
  const at = Date.parse(text);
  return Number.isNaN(at) ? null : at;
}

async function ensureSchema(env) {
  const statements = [
    `CREATE TABLE IF NOT EXISTS campaigns (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      slug        TEXT    NOT NULL UNIQUE,
      title       TEXT    NOT NULL,
      description TEXT,
      status      TEXT    NOT NULL DEFAULT 'draft',
      song_min    INTEGER NOT NULL DEFAULT 0,
      song_max    INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT    NOT NULL DEFAULT (datetime('now'))
    )`,
    `CREATE TABLE IF NOT EXISTS campaign_phases (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      campaign_id  INTEGER NOT NULL,
      phase_key    TEXT    NOT NULL,
      label        TEXT    NOT NULL,
      starts_at    TEXT,
      ends_at      TEXT,
      show_results INTEGER NOT NULL DEFAULT 0,
      position     INTEGER NOT NULL DEFAULT 0,
      UNIQUE (campaign_id, phase_key)
    )`,
    `CREATE TABLE IF NOT EXISTS campaign_questions (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      campaign_id     INTEGER NOT NULL,
      question_key    TEXT    NOT NULL,
      label           TEXT    NOT NULL,
      help            TEXT,
      type            TEXT    NOT NULL,
      required        INTEGER NOT NULL DEFAULT 0,
      max_length      INTEGER NOT NULL DEFAULT 200,
      show_in_results INTEGER NOT NULL DEFAULT 0,
      position        INTEGER NOT NULL DEFAULT 0,
      UNIQUE (campaign_id, question_key)
    )`,
    `CREATE TABLE IF NOT EXISTS campaign_choices (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      question_id INTEGER NOT NULL,
      label       TEXT    NOT NULL,
      position    INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE TABLE IF NOT EXISTS campaign_entries (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      campaign_id INTEGER NOT NULL,
      phase_key   TEXT    NOT NULL,
      voter_hash  TEXT    NOT NULL,
      voter_name  TEXT,
      created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT    NOT NULL DEFAULT (datetime('now')),
      UNIQUE (campaign_id, phase_key, voter_hash)
    )`,
    `CREATE TABLE IF NOT EXISTS campaign_entry_songs (
      entry_id INTEGER NOT NULL,
      song_key TEXT    NOT NULL,
      title    TEXT    NOT NULL,
      artist   TEXT,
      PRIMARY KEY (entry_id, song_key)
    )`,
    `CREATE TABLE IF NOT EXISTS campaign_answers (
      entry_id    INTEGER NOT NULL,
      question_id INTEGER NOT NULL,
      value       TEXT    NOT NULL,
      PRIMARY KEY (entry_id, question_id, value)
    )`,
    'CREATE INDEX IF NOT EXISTS idx_campaign_entries ON campaign_entries (campaign_id, phase_key)',
    'CREATE INDEX IF NOT EXISTS idx_campaign_songs ON campaign_entry_songs (song_key)',
    'CREATE INDEX IF NOT EXISTS idx_campaign_answers ON campaign_answers (question_id)',
    'CREATE INDEX IF NOT EXISTS idx_campaign_phases ON campaign_phases (campaign_id, position)',
    'CREATE INDEX IF NOT EXISTS idx_campaign_questions ON campaign_questions (campaign_id, position)',
  ];
  for (const sql of statements) await env.DB.prepare(sql).run();
}

// ── 読み出し ────────────────────────────────────────────────────────────────

async function findCampaign(env, slug) {
  const row = await env.DB.prepare('SELECT * FROM campaigns WHERE slug = ?').bind(slug).first();
  if (!row) throw fail('企画が見つかりません', 404);
  return row;
}

async function phasesOf(env, campaignId) {
  const rows = await env.DB.prepare(
    'SELECT * FROM campaign_phases WHERE campaign_id = ? ORDER BY position ASC, id ASC',
  ).bind(campaignId).all();
  return rows.results || [];
}

async function questionsOf(env, campaignId) {
  const rows = await env.DB.prepare(
    'SELECT * FROM campaign_questions WHERE campaign_id = ? ORDER BY position ASC, id ASC',
  ).bind(campaignId).all();
  const questions = rows.results || [];
  if (!questions.length) return [];

  const choiceRows = await env.DB.prepare(`
    SELECT c.id, c.question_id, c.label
    FROM campaign_choices c
    JOIN campaign_questions q ON q.id = c.question_id
    WHERE q.campaign_id = ?
    ORDER BY c.position ASC, c.id ASC
  `).bind(campaignId).all();

  const byQuestion = new Map();
  for (const c of choiceRows.results || []) {
    if (!byQuestion.has(c.question_id)) byQuestion.set(c.question_id, []);
    byQuestion.get(c.question_id).push(c.label);
  }
  return questions.map((q) => ({
    key: q.question_key,
    label: q.label,
    help: q.help || '',
    type: q.type,
    required: !!q.required,
    maxLength: q.max_length,
    showInResults: !!q.show_in_results,
    choices: byQuestion.get(q.id) || [],
    _id: q.id,
  }));
}

/**
 * いまどの段階か。
 * 段階は position 順に見て、開始時刻が来ていて終了時刻が来ていない最初のものを選ぶ。
 * どれにも当てはまらなければ null（受付していない）。
 */
function phaseNow(phases, now = Date.now()) {
  for (const p of phases) {
    const starts = parseAt(p.starts_at);
    const ends = parseAt(p.ends_at);
    if (starts !== null && now < starts) continue;   // まだ始まっていない
    if (ends !== null && now > ends) continue;       // もう終わっている
    return p;
  }
  return null;
}

/** 結果を見せてよい段階か（今の段階、または過ぎた段階で show_results が立っているもの） */
function resultVisiblePhases(phases, now = Date.now()) {
  const out = [];
  for (const p of phases) {
    if (!p.show_results) continue;
    const starts = parseAt(p.starts_at);
    if (starts !== null && now < starts) continue;   // 始まる前は出さない
    out.push(p);
  }
  return out;
}

function publicCampaign(row, phases, questions, now = Date.now()) {
  const current = phaseNow(phases, now);
  return {
    slug: row.slug,
    title: row.title,
    description: row.description || '',
    status: row.status,
    songMin: row.song_min,
    songMax: row.song_max,
    open: row.status === 'open' && !!current,
    phase: current ? { key: current.phase_key, label: current.label, showResults: !!current.show_results } : null,
    phases: phases.map((p) => ({
      key: p.phase_key, label: p.label, startsAt: p.starts_at || null, endsAt: p.ends_at || null,
      showResults: !!p.show_results,
    })),
    questions: questions.map(({ _id, ...q }) => q),
  };
}

// ── 回答の受付 ──────────────────────────────────────────────────────────────

function cleanSongs(input, songMin, songMax) {
  if (songMax <= 0) return [];
  const list = Array.isArray(input) ? input : [];
  const seen = new Set();
  const songs = [];
  for (const raw of list) {
    const key = trimText(raw?.key).slice(0, 300);
    const title = trimText(raw?.title).slice(0, 200);
    if (!key || !title || seen.has(key)) continue;
    seen.add(key);
    songs.push({ key, title, artist: trimText(raw?.artist).slice(0, 200) });
  }
  if (songs.length < songMin || songs.length > songMax) {
    throw fail(`曲は${songMin}〜${songMax}曲で選んでください`, 400);
  }
  return songs;
}

/** 設問の回答を検証して、保存する形に整える */
function cleanAnswers(questions, input) {
  const given = input && typeof input === 'object' ? input : {};
  const out = [];
  for (const q of questions) {
    const raw = given[q.key];
    let values = [];

    if (q.type === 'multi') {
      values = (Array.isArray(raw) ? raw : []).map((v) => trimText(v)).filter(Boolean);
      // 用意していない選択肢は捨てる
      values = values.filter((v) => q.choices.includes(v));
      values = [...new Set(values)];
    } else if (q.type === 'choice') {
      const v = trimText(raw);
      if (v && q.choices.includes(v)) values = [v];
    } else {
      // text / textarea。改行を残すのは textarea だけ
      const v = q.type === 'textarea' ? trimText(raw) : oneLine(raw);
      if (v) values = [v.slice(0, Math.max(1, q.maxLength || 200))];
    }

    if (q.required && !values.length) throw fail(`「${q.label}」を入力してください`, 400);
    for (const value of values) out.push({ questionId: q._id, value });
  }
  return out;
}

async function submitEntry(env, request, slug) {
  await ensureSchema(env);
  const campaign = await findCampaign(env, slug);
  if (campaign.status !== 'open') throw fail('この企画は受付していません', 403);

  const phases = await phasesOf(env, campaign.id);
  const phase = phaseNow(phases);
  if (!phase) throw fail('いまは受付時間外です', 403);

  const questions = await questionsOf(env, campaign.id);
  const payload = await readJson(request);
  const songs = cleanSongs(payload.songs, campaign.song_min, campaign.song_max);
  const answers = cleanAnswers(questions, payload.answers);
  const voterName = oneLine(payload.voterName).slice(0, MAX_NAME);

  const hash = await voterHash(request, env, `campaign:${slug}`);
  const now = new Date().toISOString();

  await env.DB.prepare(`
    INSERT INTO campaign_entries (campaign_id, phase_key, voter_hash, voter_name, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(campaign_id, phase_key, voter_hash) DO UPDATE SET
      voter_name = excluded.voter_name,
      updated_at = excluded.updated_at
  `).bind(campaign.id, phase.phase_key, hash, voterName, now, now).run();

  const entry = await env.DB.prepare(
    'SELECT id FROM campaign_entries WHERE campaign_id = ? AND phase_key = ? AND voter_hash = ?',
  ).bind(campaign.id, phase.phase_key, hash).first();

  // 出し直しのときは前回の内容を消してから入れ直す
  await env.DB.prepare('DELETE FROM campaign_entry_songs WHERE entry_id = ?').bind(entry.id).run();
  await env.DB.prepare('DELETE FROM campaign_answers WHERE entry_id = ?').bind(entry.id).run();

  for (const song of songs) {
    await env.DB.prepare(
      'INSERT OR IGNORE INTO campaign_entry_songs (entry_id, song_key, title, artist) VALUES (?, ?, ?, ?)',
    ).bind(entry.id, song.key, song.title, song.artist).run();
  }
  for (const a of answers) {
    await env.DB.prepare(
      'INSERT OR IGNORE INTO campaign_answers (entry_id, question_id, value) VALUES (?, ?, ?)',
    ).bind(entry.id, a.questionId, a.value).run();
  }

  return { ok: true, phase: phase.phase_key, songCount: songs.length };
}

async function myEntry(env, request, slug) {
  await ensureSchema(env);
  const campaign = await findCampaign(env, slug);
  const phases = await phasesOf(env, campaign.id);
  const phase = phaseNow(phases);
  if (!phase) return { voted: false, phase: null };

  const hash = await voterHash(request, env, `campaign:${slug}`);
  const entry = await env.DB.prepare(
    'SELECT id, voter_name FROM campaign_entries WHERE campaign_id = ? AND phase_key = ? AND voter_hash = ?',
  ).bind(campaign.id, phase.phase_key, hash).first();
  if (!entry) return { voted: false, phase: phase.phase_key };

  const songs = await env.DB.prepare(
    'SELECT song_key, title, artist FROM campaign_entry_songs WHERE entry_id = ?',
  ).bind(entry.id).all();
  const answers = await env.DB.prepare(`
    SELECT q.question_key, a.value
    FROM campaign_answers a
    JOIN campaign_questions q ON q.id = a.question_id
    WHERE a.entry_id = ?
  `).bind(entry.id).all();

  const grouped = {};
  for (const a of answers.results || []) {
    if (!grouped[a.question_key]) grouped[a.question_key] = [];
    grouped[a.question_key].push(a.value);
  }
  return {
    voted: true,
    phase: phase.phase_key,
    voterName: entry.voter_name || '',
    songs: (songs.results || []).map((s) => ({ key: s.song_key, title: s.title, artist: s.artist || '' })),
    answers: grouped,
  };
}

// ── 集計 ────────────────────────────────────────────────────────────────────

async function songRanking(env, campaignId, phaseKey, limit = 0) {
  const sql = `
    SELECT s.song_key, MAX(s.title) AS title, MAX(s.artist) AS artist, COUNT(*) AS votes
    FROM campaign_entry_songs s
    JOIN campaign_entries e ON e.id = s.entry_id
    WHERE e.campaign_id = ? AND e.phase_key = ?
    GROUP BY s.song_key
    ORDER BY votes DESC, title ASC
    ${limit > 0 ? 'LIMIT ?' : ''}
  `;
  const stmt = limit > 0
    ? env.DB.prepare(sql).bind(campaignId, phaseKey, limit)
    : env.DB.prepare(sql).bind(campaignId, phaseKey);
  const rows = await stmt.all();
  return (rows.results || []).map((r, i) => ({
    rank: i + 1, key: r.song_key, title: r.title, artist: r.artist || '', votes: r.votes,
  }));
}

async function entryCount(env, campaignId, phaseKey) {
  const row = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM campaign_entries WHERE campaign_id = ? AND phase_key = ?',
  ).bind(campaignId, phaseKey).first();
  return row?.n || 0;
}

/** 選択肢式の設問の集計 */
async function choiceTally(env, questionId, campaignId, phaseKey) {
  // 選択肢に無い値は数えない。設問の型を textarea から choice に変えても、
  // 前に書かれた自由記述が集計に混ざって公開されることがないようにする
  const rows = await env.DB.prepare(`
    SELECT a.value, COUNT(*) AS votes
    FROM campaign_answers a
    JOIN campaign_entries e ON e.id = a.entry_id
    JOIN campaign_choices c ON c.question_id = a.question_id AND c.label = a.value
    WHERE a.question_id = ? AND e.campaign_id = ? AND e.phase_key = ?
    GROUP BY a.value
    ORDER BY votes DESC, a.value ASC
  `).bind(questionId, campaignId, phaseKey).all();
  return (rows.results || []).map((r) => ({ value: r.value, votes: r.votes }));
}

/** 自由記述の回答一覧 */
async function textAnswers(env, questionId, campaignId, phaseKey) {
  const rows = await env.DB.prepare(`
    SELECT e.voter_name, a.value, e.updated_at
    FROM campaign_answers a
    JOIN campaign_entries e ON e.id = a.entry_id
    WHERE a.question_id = ? AND e.campaign_id = ? AND e.phase_key = ?
    ORDER BY e.updated_at DESC
    LIMIT 500
  `).bind(questionId, campaignId, phaseKey).all();
  return (rows.results || []).map((r) => ({
    voterName: r.voter_name || '', value: r.value, at: r.updated_at,
  }));
}

/**
 * 誰でも見られる結果。
 * 結果を見せる設定の段階だけを返し、設問は「結果に出す」を立てた選択肢式のみ集計を出す。
 * 自由記述は公開しない（メッセージカードとして後から使うため）。
 */
async function publicResults(env, slug) {
  await ensureSchema(env);
  const campaign = await findCampaign(env, slug);
  // 準備中は企画そのものが見えないので、結果だけ見えてしまわないようにする
  if (campaign.status === 'draft') throw fail('企画が見つかりません', 404);
  const phases = await phasesOf(env, campaign.id);
  const questions = await questionsOf(env, campaign.id);
  const visible = resultVisiblePhases(phases);
  if (!visible.length) throw fail('結果はまだ公開されていません', 403);

  const now = Date.now();
  const current = phaseNow(phases, now);
  const out = [];
  for (const p of visible) {
    const ends = parseAt(p.ends_at);
    const isCurrent = current && current.phase_key === p.phase_key;
    const tallies = [];
    for (const q of questions) {
      if (!q.showInResults) continue;
      if (q.type !== 'choice' && q.type !== 'multi') continue;
      tallies.push({ key: q.key, label: q.label, items: await choiceTally(env, q._id, campaign.id, p.phase_key) });
    }
    out.push({
      key: p.phase_key,
      label: p.label,
      // 受付が終わっていれば確定、受付中なら途中経過
      final: !isCurrent || (ends !== null && now > ends),
      entries: await entryCount(env, campaign.id, p.phase_key),
      ranking: campaign.song_max > 0 ? await songRanking(env, campaign.id, p.phase_key, 30) : [],
      questions: tallies,
    });
  }
  return { slug: campaign.slug, title: campaign.title, results: out };
}

// ── 管理 ────────────────────────────────────────────────────────────────────

async function listForAdmin(env, request) {
  assertStreamerOrAdmin(request, env);
  await ensureSchema(env);
  const rows = await env.DB.prepare('SELECT * FROM campaigns ORDER BY updated_at DESC').all();
  const out = [];
  for (const row of rows.results || []) {
    const phases = await phasesOf(env, row.id);
    const current = phaseNow(phases);
    let entries = 0;
    for (const p of phases) entries += await entryCount(env, row.id, p.phase_key);
    out.push({
      slug: row.slug, title: row.title, status: row.status,
      songMin: row.song_min, songMax: row.song_max,
      phase: current ? current.phase_key : null,
      phaseLabel: current ? current.label : '受付時間外',
      entries,
      updatedAt: row.updated_at,
    });
  }
  return { campaigns: out };
}

/** 企画の作成・更新。段階と設問もまとめて入れ替える */
/**
 * 設定画面が読む企画の中身。
 * 公開API と違い、準備中（draft）の企画でも返す。
 * これが無いと、作ったばかりの企画を開けない。
 */
async function adminCampaign(env, request, slug) {
  assertStreamerOrAdmin(request, env);
  await ensureSchema(env);
  const campaign = await findCampaign(env, slug);
  const phases = await phasesOf(env, campaign.id);
  const questions = await questionsOf(env, campaign.id);
  return publicCampaign(campaign, phases, questions);
}

async function saveCampaign(env, request) {
  assertStreamerOrAdmin(request, env);
  await ensureSchema(env);
  const body = await readJson(request);

  const slug = cleanSlug(body.slug);
  if (!slug) throw fail('URL名を入れてください（英小文字・数字・ハイフン）', 400);
  if (RESERVED_SLUGS.has(slug)) throw fail(`「${slug}」は URL名 に使えません。別の名前にしてください。`, 400);
  const title = oneLine(body.title).slice(0, 100);
  if (!title) throw fail('タイトルを入れてください', 400);
  const description = trimText(body.description).slice(0, 1000);
  const status = STATUSES.has(body.status) ? body.status : 'draft';
  const songMax = Math.max(0, Math.min(MAX_SONGS_LIMIT, Number(body.songMax) || 0));
  const songMin = Math.max(0, Math.min(songMax, Number(body.songMin) || 0));

  const phasesIn = Array.isArray(body.phases) ? body.phases : [];
  if (!phasesIn.length) throw fail('段階を1つ以上作ってください', 400);

  const now = new Date().toISOString();
  const existing = await env.DB.prepare('SELECT id FROM campaigns WHERE slug = ?').bind(slug).first();
  // 新規作成のつもりで既にある URL名 を入れたときに、別の企画を上書きしてしまわないように
  if (existing && body.expectNew) {
    throw fail(`その URL名「${slug}」はもう使われています。別の名前にしてください。`, 409);
  }
  let campaignId;
  if (existing) {
    await env.DB.prepare(`
      UPDATE campaigns SET title = ?, description = ?, status = ?, song_min = ?, song_max = ?, updated_at = ?
      WHERE id = ?
    `).bind(title, description, status, songMin, songMax, now, existing.id).run();
    campaignId = existing.id;
  } else {
    await env.DB.prepare(`
      INSERT INTO campaigns (slug, title, description, status, song_min, song_max, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(slug, title, description, status, songMin, songMax, now, now).run();
    const row = await env.DB.prepare('SELECT id FROM campaigns WHERE slug = ?').bind(slug).first();
    campaignId = row.id;
  }

  // 段階を入れ替える。回答は phase_key で紐づくので、同じキーなら残る
  await env.DB.prepare('DELETE FROM campaign_phases WHERE campaign_id = ?').bind(campaignId).run();
  let pos = 0;
  const usedPhaseKeys = new Set();
  for (const p of phasesIn) {
    const key = cleanSlug(p.key) || `phase${pos + 1}`;
    // 黙って捨てると、画面では作ったつもりの段階が消えてしまう
    if (usedPhaseKeys.has(key)) throw fail(`段階の「URL用の名前」が重なっています: ${key}`, 400);
    usedPhaseKeys.add(key);
    await env.DB.prepare(`
      INSERT INTO campaign_phases (campaign_id, phase_key, label, starts_at, ends_at, show_results, position)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(
      campaignId, key, oneLine(p.label).slice(0, 60) || key,
      trimText(p.startsAt) || null, trimText(p.endsAt) || null,
      p.showResults ? 1 : 0, pos,
    ).run();
    pos += 1;
  }

  // 設問を入れ替える。回答は question_id で紐づくため、
  // 既にある設問は key が同じなら作り直さずに中身だけ更新する
  const questionsIn = Array.isArray(body.questions) ? body.questions : [];
  const prev = await env.DB.prepare(
    'SELECT id, question_key, type FROM campaign_questions WHERE campaign_id = ?',
  ).bind(campaignId).all();
  const prevRows = prev.results || [];
  const prevByKey = new Map(prevRows.map((q) => [q.question_key, q.id]));
  const keptIds = new Set();

  let qpos = 0;
  const usedQuestionKeys = new Set();
  for (const q of questionsIn) {
    const key = cleanSlug(q.key) || `q${qpos + 1}`;
    if (usedQuestionKeys.has(key)) throw fail(`質問の「URL用の名前」が重なっています: ${key}`, 400);
    usedQuestionKeys.add(key);
    const type = QUESTION_TYPES.has(q.type) ? q.type : 'text';
    const label = oneLine(q.label).slice(0, 120) || key;
    const help = oneLine(q.help).slice(0, 200);
    const required = q.required ? 1 : 0;
    const maxLength = Math.max(1, Math.min(2000, Number(q.maxLength) || 200));
    const showInResults = q.showInResults ? 1 : 0;

    let questionId = prevByKey.get(key);
    if (questionId) {
      // 答え方を変えたら、前の形式の回答は残さない。
      // 自由記述だったものが選択肢の集計に紛れ込むのを防ぐ
      const before = prevRows.find((r) => r.id === questionId);
      if (before && before.type !== type) {
        await env.DB.prepare('DELETE FROM campaign_answers WHERE question_id = ?').bind(questionId).run();
      }
      await env.DB.prepare(`
        UPDATE campaign_questions
        SET label = ?, help = ?, type = ?, required = ?, max_length = ?, show_in_results = ?, position = ?
        WHERE id = ?
      `).bind(label, help, type, required, maxLength, showInResults, qpos, questionId).run();
    } else {
      await env.DB.prepare(`
        INSERT INTO campaign_questions
          (campaign_id, question_key, label, help, type, required, max_length, show_in_results, position)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(campaignId, key, label, help, type, required, maxLength, showInResults, qpos).run();
      const row = await env.DB.prepare(
        'SELECT id FROM campaign_questions WHERE campaign_id = ? AND question_key = ?',
      ).bind(campaignId, key).first();
      questionId = row.id;
    }
    keptIds.add(questionId);

    await env.DB.prepare('DELETE FROM campaign_choices WHERE question_id = ?').bind(questionId).run();
    if (type === 'choice' || type === 'multi') {
      const choices = Array.isArray(q.choices) ? q.choices : [];
      let cpos = 0;
      for (const c of choices) {
        const clabel = oneLine(c).slice(0, 100);
        if (!clabel) continue;
        await env.DB.prepare(
          'INSERT INTO campaign_choices (question_id, label, position) VALUES (?, ?, ?)',
        ).bind(questionId, clabel, cpos).run();
        cpos += 1;
      }
      // 選択肢が無いと誰も選べない。必須だと送信そのものができなくなる
      if (!cpos) throw fail(`「${label}」の選択肢を1つ以上入れてください`, 400);
    }
    qpos += 1;
  }

  // 消された設問は、その回答ごと片付ける
  for (const [, id] of prevByKey) {
    if (keptIds.has(id)) continue;
    await env.DB.prepare('DELETE FROM campaign_answers WHERE question_id = ?').bind(id).run();
    await env.DB.prepare('DELETE FROM campaign_choices WHERE question_id = ?').bind(id).run();
    await env.DB.prepare('DELETE FROM campaign_questions WHERE id = ?').bind(id).run();
  }

  return { ok: true, slug };
}

/** 段階の手動終了・再開。終了は ends_at を今にする、再開は空に戻す */
async function updatePhase(env, request) {
  assertStreamerOrAdmin(request, env);
  await ensureSchema(env);
  const body = await readJson(request);
  const slug = cleanSlug(body.slug);
  const campaign = await findCampaign(env, slug);
  const phaseKey = cleanSlug(body.phase);
  const action = trimText(body.action);

  const phase = await env.DB.prepare(
    'SELECT * FROM campaign_phases WHERE campaign_id = ? AND phase_key = ?',
  ).bind(campaign.id, phaseKey).first();
  if (!phase) throw fail('段階が見つかりません', 404);

  if (action === 'end') {
    await env.DB.prepare('UPDATE campaign_phases SET ends_at = ? WHERE id = ?')
      .bind(new Date().toISOString(), phase.id).run();
  } else if (action === 'reopen') {
    await env.DB.prepare('UPDATE campaign_phases SET ends_at = NULL WHERE id = ?').bind(phase.id).run();
  } else if (action === 'start') {
    await env.DB.prepare('UPDATE campaign_phases SET starts_at = ?, ends_at = NULL WHERE id = ?')
      .bind(new Date().toISOString(), phase.id).run();
  } else {
    throw fail('操作が分かりません', 400);
  }

  const phases = await phasesOf(env, campaign.id);
  const current = phaseNow(phases);
  return { ok: true, phase: current ? current.phase_key : null };
}

/** 管理用の全集計。公開していない段階や自由記述も含む */
async function adminResults(env, request, slug) {
  assertStreamerOrAdmin(request, env);
  await ensureSchema(env);
  const campaign = await findCampaign(env, slug);
  const phases = await phasesOf(env, campaign.id);
  const questions = await questionsOf(env, campaign.id);

  const out = [];
  for (const p of phases) {
    const qs = [];
    for (const q of questions) {
      qs.push({
        key: q.key,
        label: q.label,
        type: q.type,
        items: (q.type === 'choice' || q.type === 'multi')
          ? await choiceTally(env, q._id, campaign.id, p.phase_key)
          : [],
        answers: (q.type === 'text' || q.type === 'textarea')
          ? await textAnswers(env, q._id, campaign.id, p.phase_key)
          : [],
      });
    }
    out.push({
      key: p.phase_key,
      label: p.label,
      entries: await entryCount(env, campaign.id, p.phase_key),
      ranking: campaign.song_max > 0 ? await songRanking(env, campaign.id, p.phase_key) : [],
      questions: qs,
    });
  }
  return {
    slug: campaign.slug,
    title: campaign.title,
    status: campaign.status,
    songMax: campaign.song_max,
    phases: out,
  };
}

/** メッセージカード用。1人分ずつ、お名前・選んだ曲・回答をまとめて返す */
async function adminCards(env, request, slug) {
  assertStreamerOrAdmin(request, env);
  await ensureSchema(env);
  const campaign = await findCampaign(env, slug);
  const questions = await questionsOf(env, campaign.id);
  const questionById = new Map(questions.map((q) => [q._id, q]));
  const phaseLabels = new Map(
    (await phasesOf(env, campaign.id)).map((p) => [p.phase_key, p.label]),
  );

  const rows = await env.DB.prepare(`
    SELECT id, phase_key, voter_name, updated_at
    FROM campaign_entries WHERE campaign_id = ? ORDER BY updated_at ASC
  `).bind(campaign.id).all();
  const entries = rows.results || [];
  if (!entries.length) return { cards: [] };

  // 曲も回答も順番は保存していないので、表示しやすい順に並べる
  const songRows = await env.DB.prepare(`
    SELECT s.entry_id, s.song_key, s.title, s.artist
    FROM campaign_entry_songs s
    JOIN campaign_entries e ON e.id = s.entry_id
    WHERE e.campaign_id = ?
    ORDER BY s.entry_id ASC, s.title ASC
  `).bind(campaign.id).all();
  const answerRows = await env.DB.prepare(`
    SELECT a.entry_id, a.question_id, a.value
    FROM campaign_answers a
    JOIN campaign_entries e ON e.id = a.entry_id
    WHERE e.campaign_id = ?
    ORDER BY a.entry_id ASC
  `).bind(campaign.id).all();

  const songsBy = new Map();
  for (const s of songRows.results || []) {
    if (!songsBy.has(s.entry_id)) songsBy.set(s.entry_id, []);
    songsBy.get(s.entry_id).push({ key: s.song_key, title: s.title, artist: s.artist || '' });
  }
  const answersBy = new Map();
  for (const a of answerRows.results || []) {
    if (!answersBy.has(a.entry_id)) answersBy.set(a.entry_id, []);
    const q = questionById.get(a.question_id);
    answersBy.get(a.entry_id).push({ label: q?.label || '', type: q?.type || 'text', value: a.value });
  }

  return {
    slug: campaign.slug,
    title: campaign.title,
    cards: entries.map((e) => ({
      id: e.id,
      phase: phaseLabels.get(e.phase_key) || e.phase_key,
      voterName: e.voter_name || '',
      at: e.updated_at,
      songs: songsBy.get(e.id) || [],
      answers: answersBy.get(e.id) || [],
    })),
  };
}

/** 公開中の企画の一覧。トップの導線に使う */
async function publicList(env) {
  await ensureSchema(env);
  const rows = await env.DB.prepare(
    "SELECT * FROM campaigns WHERE status = 'open' ORDER BY updated_at DESC",
  ).all();
  const out = [];
  for (const row of rows.results || []) {
    const phases = await phasesOf(env, row.id);
    const current = phaseNow(phases);
    out.push({
      slug: row.slug,
      title: row.title,
      description: row.description || '',
      open: !!current,
      phaseLabel: current ? current.label : '',
    });
  }
  return { campaigns: out };
}

// ── ルーティング ────────────────────────────────────────────────────────────

export async function onRequest(context) {
  const { request, env, params } = context;
  if (!env.DB) return json({ error: 'D1 binding DB is missing' }, 500);

  const path = Array.isArray(params.path) ? params.path.join('/') : (params.path || '');
  const url = new URL(request.url);

  try {
    if (request.method === 'GET' && !path) return json(await publicList(env));

    // 管理（配信者トークンか管理トークン）
    if (request.method === 'GET' && path === 'admin/list') return json(await listForAdmin(env, request));
    if (request.method === 'GET' && path === 'admin/get') {
      return json(await adminCampaign(env, request, cleanSlug(url.searchParams.get('slug'))));
    }
    if (request.method === 'POST' && path === 'admin/save') return json(await saveCampaign(env, request));
    if (request.method === 'POST' && path === 'admin/phase') return json(await updatePhase(env, request));
    if (request.method === 'GET' && path === 'admin/results') {
      return json(await adminResults(env, request, cleanSlug(url.searchParams.get('slug'))));
    }
    if (request.method === 'GET' && path === 'admin/cards') {
      return json(await adminCards(env, request, cleanSlug(url.searchParams.get('slug'))));
    }

    // 公開
    const parts = path.split('/');
    const slug = cleanSlug(parts[0]);
    if (slug) {
      const rest = parts.slice(1).join('/');
      if (request.method === 'GET' && !rest) {
        await ensureSchema(env);
        const campaign = await findCampaign(env, slug);
        if (campaign.status === 'draft') throw fail('企画が見つかりません', 404);
        const phases = await phasesOf(env, campaign.id);
        const questions = await questionsOf(env, campaign.id);
        return json(publicCampaign(campaign, phases, questions));
      }
      if (request.method === 'POST' && rest === 'entry') return json(await submitEntry(env, request, slug));
      if (request.method === 'GET' && rest === 'mine') return json(await myEntry(env, request, slug));
      if (request.method === 'GET' && rest === 'results') return json(await publicResults(env, slug));
    }

    return json({ error: 'Not found' }, 404);
  } catch (error) {
    return json({ error: error.message || 'Request failed' }, error.status || 500);
  }
}
