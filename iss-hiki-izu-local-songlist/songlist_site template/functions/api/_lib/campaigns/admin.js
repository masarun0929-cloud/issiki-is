/** 企画API: 管理（作成・更新・段階操作・集計・カード・公開一覧） */
import { assertStreamerOrAdmin } from '../auth.js';
import {
  fail, trimText, oneLine, cleanSlug, readJson, ensureSchema, findCampaign, phasesOf, questionsOf,
  phaseNow, publicCampaign, songRanking, entryCount, choiceTally, textAnswers,
  QUESTION_TYPES, STATUSES, MAX_SONGS_LIMIT, RESERVED_SLUGS,
} from './common.js';

// ── 管理 ────────────────────────────────────────────────────────────────────

export async function listForAdmin(env, request) {
  await assertStreamerOrAdmin(request, env);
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
export async function adminCampaign(env, request, slug) {
  await assertStreamerOrAdmin(request, env);
  await ensureSchema(env);
  const campaign = await findCampaign(env, slug);
  const phases = await phasesOf(env, campaign.id);
  const questions = await questionsOf(env, campaign.id);
  return publicCampaign(campaign, phases, questions);
}

export async function saveCampaign(env, request) {
  await assertStreamerOrAdmin(request, env);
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
export async function updatePhase(env, request) {
  await assertStreamerOrAdmin(request, env);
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
export async function adminResults(env, request, slug) {
  await assertStreamerOrAdmin(request, env);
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
export async function adminCards(env, request, slug) {
  await assertStreamerOrAdmin(request, env);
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
export async function publicList(env) {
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
