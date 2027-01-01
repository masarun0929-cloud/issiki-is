/** 企画API: 回答の受付と公開結果 */
import { voterHash } from '../voter.js';
import { checkRateLimit } from '../rate-limit.js';
import {
  fail, trimText, oneLine, readJson, ensureSchema, findCampaign, phasesOf, questionsOf,
  phaseNow, resultVisiblePhases, parseAt, songRanking, entryCount, choiceTally, MAX_NAME,
} from './common.js';

// ── 回答の受付 ──────────────────────────────────────────────────────────────

export function cleanSongs(input, songMin, songMax) {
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
export function cleanAnswers(questions, input) {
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

export async function submitEntry(env, request, slug) {
  await ensureSchema(env);
  await checkRateLimit(env, request, { scope: `campaign:${slug}`, max: 20, windowMs: 10 * 60e3 });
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

export async function myEntry(env, request, slug) {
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

export async function publicResults(env, slug) {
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
      final: !isCurrent || (ends !== null && now >= ends),
      entries: await entryCount(env, campaign.id, p.phase_key),
      ranking: campaign.song_max > 0 ? await songRanking(env, campaign.id, p.phase_key, 30) : [],
      questions: tallies,
    });
  }
  return { slug: campaign.slug, title: campaign.title, results: out };
}
