/** 企画APIの共通部品（検証・スキーマ・読み出し・集計） */
export const QUESTION_TYPES = new Set(['text', 'textarea', 'choice', 'multi']);
export const STATUSES = new Set(['draft', 'open', 'closed']);
export const MAX_SONGS_LIMIT = 20;        // 1人が選べる曲数の上限（設定ミス防止）
export const MAX_NAME = 40;

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export function fail(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

/** 前後の空白だけ落とす。NFKC はかけない（全角の「！」を半角にしないため） */
export function trimText(value) {
  return String(value == null ? '' : value).trim();
}

/** 名前など1行で見せるもの。改行と連続空白を1つに畳む */
export function oneLine(value) {
  return trimText(value).replace(/\s+/g, ' ');
}

/** URL に使える形か。英小文字・数字・ハイフンのみ */
// 管理ルートと同じ名前にすると、その企画の公開ページに届かなくなる
export const RESERVED_SLUGS = new Set(['admin']);

export function cleanSlug(value) {
  const slug = trimText(value).toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return slug.slice(0, 50);
}

export async function readJson(request) {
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

export function parseAt(value) {
  const text = trimText(value);
  if (!text) return null;
  const at = Date.parse(text);
  return Number.isNaN(at) ? null : at;
}

export async function ensureSchema(env) {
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

export async function findCampaign(env, slug) {
  const row = await env.DB.prepare('SELECT * FROM campaigns WHERE slug = ?').bind(slug).first();
  if (!row) throw fail('企画が見つかりません', 404);
  return row;
}

export async function phasesOf(env, campaignId) {
  const rows = await env.DB.prepare(
    'SELECT * FROM campaign_phases WHERE campaign_id = ? ORDER BY position ASC, id ASC',
  ).bind(campaignId).all();
  return rows.results || [];
}

export async function questionsOf(env, campaignId) {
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
export function phaseNow(phases, now = Date.now()) {
  for (const p of phases) {
    const starts = parseAt(p.starts_at);
    const ends = parseAt(p.ends_at);
    if (starts !== null && now < starts) continue;   // まだ始まっていない
    if (ends !== null && now >= ends) continue;      // もう終わっている
    return p;
  }
  return null;
}

/** 結果を見せてよい段階か（今の段階、または過ぎた段階で show_results が立っているもの） */
export function resultVisiblePhases(phases, now = Date.now()) {
  const out = [];
  for (const p of phases) {
    if (!p.show_results) continue;
    const starts = parseAt(p.starts_at);
    if (starts !== null && now < starts) continue;   // 始まる前は出さない
    out.push(p);
  }
  return out;
}

export function publicCampaign(row, phases, questions, now = Date.now()) {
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

export async function songRanking(env, campaignId, phaseKey, limit = 0) {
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

export async function entryCount(env, campaignId, phaseKey) {
  const row = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM campaign_entries WHERE campaign_id = ? AND phase_key = ?',
  ).bind(campaignId, phaseKey).first();
  return row?.n || 0;
}

/** 選択肢式の設問の集計 */
export async function choiceTally(env, questionId, campaignId, phaseKey) {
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
export async function textAnswers(env, questionId, campaignId, phaseKey) {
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
