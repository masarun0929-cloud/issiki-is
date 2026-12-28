// 企画ページ（投票・アンケート）
//
// ?c=<URL名> で企画を切り替える。曲を選ぶ投票、自由記述、選択肢式のアンケートを
// 設定に応じて組み立てる。どんな企画かはすべてAPIから受け取り、ここには持たない。
// このページは main.js とは独立して動く（トップの重いモジュールを読み込まない）。

const API = '/api/campaigns';
const PAGE_SIZE = 60;          // 600曲を一度に描くと重いので小分けにする
const LIVE_INTERVAL = 12000;   // 途中経過の更新間隔

const $ = (id) => document.getElementById(id);

const el = {
  brand: $('event-brand'),
  title: $('event-title'),
  description: $('event-description'),
  meta: $('event-meta'),
  phaseBadge: $('event-phase-badge'),
  results: $('event-results'),
  form: $('event-form'),
  pickedPanel: $('event-picked-panel'),
  pickedCount: $('event-picked-count'),
  chips: $('event-chips'),
  chipsEmpty: $('event-chips-empty'),
  songsPanel: $('event-songs-panel'),
  search: $('event-search'),
  hits: $('event-hits'),
  list: $('event-list'),
  more: $('event-more'),
  questionsPanel: $('event-questions-panel'),
  questions: $('event-questions'),
  name: $('event-name'),
  note: $('event-note'),
  submit: $('event-submit'),
  closed: $('event-closed'),
  closedBody: $('event-closed-body'),
  thanks: $('event-thanks'),
  thanksBody: $('event-thanks-body'),
  thanksRedo: $('event-thanks-redo'),
  votedNote: $('event-voted-note'),
  votedBody: $('event-voted-body'),
  redo: $('event-redo'),
};

const state = {
  slug: '',
  campaign: null,
  songs: [],
  filtered: [],
  shown: PAGE_SIZE,
  picked: new Map(),
  liveTimer: null,
};

/**
 * 検索用に文字をそろえる。
 * 全角半角・大文字小文字・空白に加えて、カタカナをひらがなに寄せる
 * （「ミカヅキ」と「みかづき」のどちらでも引けるように）。
 */
function norm(value) {
  return String(value == null ? '' : value)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function songMin() { return state.campaign?.songMin || 0; }
function songMax() { return state.campaign?.songMax || 0; }
function usesSongs() { return songMax() > 0; }

// ── 読み込み ────────────────────────────────────────────────────────────────

async function loadCampaign() {
  const res = await fetch(`${API}/${encodeURIComponent(state.slug)}`, { cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || '企画を読み込めませんでした');
  return data;
}

async function loadSongs() {
  const res = await fetch('/data/songs.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('曲データを読み込めませんでした');
  const data = await res.json();
  // チャンネルが複数あっても全部まとめて対象にする（同じ曲は key で1つにまとめる）
  const merged = new Map();
  for (const list of Object.values(data.channels || {})) {
    for (const song of list || []) {
      if (!song?.key || !song?.title) continue;
      const prev = merged.get(song.key);
      if (!prev || (song.count || 0) > (prev.count || 0)) merged.set(song.key, song);
    }
  }
  state.songs = [...merged.values()].map((song) => ({
    key: song.key,
    title: song.title,
    artist: song.artist || '',
    count: song.count || 0,
    haystack: `${norm(song.title)} ${norm(song.artist)}`,
  }));
}

async function loadResults() {
  try {
    const res = await fetch(`${API}/${encodeURIComponent(state.slug)}/results`, { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function loadMine() {
  try {
    const res = await fetch(`${API}/${encodeURIComponent(state.slug)}/mine`, { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// ── 見出しまわり ────────────────────────────────────────────────────────────

function renderHeader() {
  const c = state.campaign;
  document.title = `${c.title}｜一色イズ　歌唱データベース`;
  el.brand.textContent = c.title;
  el.title.textContent = c.title;
  el.description.textContent = c.description;

  if (c.phase) {
    el.phaseBadge.hidden = false;
    el.phaseBadge.textContent = `● ${c.phase.label}を受付中`;
  } else {
    el.phaseBadge.hidden = true;
  }

  const bits = [];
  if (usesSongs()) bits.push(`対象は ${state.songs.length} 曲`);
  if (songMin() === songMax() && songMin() > 0) bits.push(`${songMin()} 曲を選んでください`);
  else if (usesSongs()) bits.push(`${songMin()}〜${songMax()} 曲を選んでください`);
  el.meta.textContent = bits.join(' ／ ');
}

/** 順位表と選択肢の集計。公開されている段階のぶんだけ積む */
function renderResults(data) {
  if (!data?.results?.length) {
    el.results.innerHTML = '';
    return;
  }
  el.results.innerHTML = data.results.map((phase) => {
    const ranking = phase.ranking?.length ? `
      <ol class="vote-live-rank">
        ${phase.ranking.slice(0, 10).map((item) => {
          const max = phase.ranking[0]?.votes || 1;
          return `<li class="vote-live-row">
            <span class="vote-live-rank-no">${item.rank}</span>
            <span class="vote-live-info">
              <span class="vote-live-title">${escapeHtml(item.title)}</span>
              <span class="vote-live-artist">${escapeHtml(item.artist)}</span>
              <span class="vote-live-bar"><span class="vote-live-bar-fill" style="width:${Math.round((item.votes / max) * 100)}%"></span></span>
            </span>
            <span class="vote-live-votes">${item.votes}票</span>
          </li>`;
        }).join('')}
      </ol>` : '';

    const tallies = (phase.questions || []).filter((q) => q.items?.length).map((q) => {
      const total = q.items.reduce((sum, i) => sum + i.votes, 0) || 1;
      return `<div class="vote-tally">
        <h3 class="vote-tally-title">${escapeHtml(q.label)}</h3>
        <ol class="vote-live-rank">
          ${q.items.map((item, i) => `<li class="vote-live-row">
            <span class="vote-live-rank-no">${i + 1}</span>
            <span class="vote-live-info">
              <span class="vote-live-title">${escapeHtml(item.value)}</span>
              <span class="vote-live-bar"><span class="vote-live-bar-fill" style="width:${Math.round((item.votes / total) * 100)}%"></span></span>
            </span>
            <span class="vote-live-votes">${item.votes}票</span>
          </li>`).join('')}
        </ol>
      </div>`;
    }).join('');

    if (!ranking && !tallies) {
      return `<section class="vote-panel vote-live-panel">
        <div class="vote-panel-head">
          <h2 class="vote-panel-title">${escapeHtml(phase.label)}の${phase.final ? '結果' : '途中経過'}</h2>
          <span class="vote-hits">${phase.entries} 人が参加</span>
        </div>
        <p class="vote-live-note">まだ投票がありません。</p>
      </section>`;
    }
    return `<section class="vote-panel vote-live-panel">
      <div class="vote-panel-head">
        <h2 class="vote-panel-title">${escapeHtml(phase.label)}の${phase.final ? '結果' : '途中経過'}</h2>
        <span class="vote-hits">${phase.entries} 人が参加</span>
      </div>
      ${ranking}
      ${tallies}
      <p class="vote-live-note">${phase.final ? '最終的な集計結果です。' : '自動で更新されます。'}</p>
    </section>`;
  }).join('');
}

// ── 曲えらび ────────────────────────────────────────────────────────────────

function applyFilter() {
  const q = norm(el.search.value);
  state.filtered = q
    ? state.songs.filter((song) => song.haystack.includes(q))
    : state.songs.slice();
  state.shown = PAGE_SIZE;
  renderList();
}

/** 行の見た目だけ更新する。作り直すと連続クリックを取りこぼすため */
function syncRows() {
  const atMax = state.picked.size >= songMax();
  for (const li of el.list.children) {
    const btn = li.querySelector('.vote-song-btn');
    if (!btn) continue;
    const picked = state.picked.has(btn.dataset.key);
    li.classList.toggle('is-picked', picked);
    btn.setAttribute('aria-pressed', String(picked));
    btn.disabled = atMax && !picked;
    const check = btn.querySelector('.vote-song-check');
    if (check) check.textContent = picked ? '✓' : '';
  }
}

function renderList() {
  const total = state.filtered.length;
  const slice = state.filtered.slice(0, state.shown);
  el.hits.textContent = total ? `${total} 曲` : '見つかりません';
  el.more.hidden = total <= state.shown;
  el.more.textContent = `もっと見る（残り ${Math.max(0, total - state.shown)} 曲）`;

  const atMax = state.picked.size >= songMax();
  el.list.innerHTML = slice.map((song) => {
    const isPicked = state.picked.has(song.key);
    const disabled = atMax && !isPicked ? ' disabled' : '';
    return `<li class="vote-song${isPicked ? ' is-picked' : ''}">
      <button type="button" class="vote-song-btn" data-key="${escapeHtml(song.key)}"${disabled}
              aria-pressed="${isPicked}">
        <span class="vote-song-check" aria-hidden="true">${isPicked ? '✓' : ''}</span>
        <span class="vote-song-info">
          <span class="vote-song-title">${escapeHtml(song.title)}</span>
          <span class="vote-song-artist">${escapeHtml(song.artist)}</span>
        </span>
        <span class="vote-song-count">${song.count}回</span>
      </button>
    </li>`;
  }).join('');
}

function renderPicked() {
  const picked = [...state.picked.values()];
  el.pickedCount.textContent = `${picked.length} / ${songMax()} 曲`;
  el.chipsEmpty.hidden = picked.length > 0;
  el.chipsEmpty.textContent = `下のリストから${songMin()}〜${songMax()}曲選んでください。`;
  el.chips.innerHTML = picked.map((song) => `
    <button type="button" class="vote-chip" data-remove="${escapeHtml(song.key)}">
      <span>${escapeHtml(song.title)}</span>
      <span class="vote-chip-x" aria-hidden="true">×</span>
    </button>`).join('');
}

function togglePick(key) {
  if (state.picked.has(key)) {
    state.picked.delete(key);
  } else {
    if (state.picked.size >= songMax()) return;
    const song = state.songs.find((s) => s.key === key);
    if (!song) return;
    state.picked.set(key, song);
  }
  renderPicked();
  syncRows();
}

// ── 設問 ────────────────────────────────────────────────────────────────────

function renderQuestions(previous = {}) {
  const questions = state.campaign.questions || [];
  if (!questions.length) {
    el.questionsPanel.hidden = true;
    return;
  }
  el.questionsPanel.hidden = false;
  el.questions.innerHTML = questions.map((q) => {
    const given = previous[q.key] || [];
    const req = q.required ? '<span class="vote-required">必須</span>' : '';
    const help = q.help ? `<span class="vote-field-help">${escapeHtml(q.help)}</span>` : '';
    const id = `q-${escapeHtml(q.key)}`;

    if (q.type === 'textarea') {
      return `<label class="vote-field" for="${id}">
        <span class="vote-field-label">${escapeHtml(q.label)}${req}</span>
        ${help}
        <textarea id="${id}" class="text-input" rows="3" maxlength="${q.maxLength}"
                  data-question="${escapeHtml(q.key)}" data-type="textarea">${escapeHtml(given[0] || '')}</textarea>
      </label>`;
    }
    if (q.type === 'text') {
      return `<label class="vote-field" for="${id}">
        <span class="vote-field-label">${escapeHtml(q.label)}${req}</span>
        ${help}
        <input id="${id}" type="text" class="text-input" maxlength="${q.maxLength}"
               data-question="${escapeHtml(q.key)}" data-type="text" value="${escapeHtml(given[0] || '')}">
      </label>`;
    }
    // choice / multi
    const inputType = q.type === 'multi' ? 'checkbox' : 'radio';
    const options = (q.choices || []).map((choice, i) => `
      <label class="vote-choice">
        <input type="${inputType}" name="${id}" value="${escapeHtml(choice)}"
               data-question="${escapeHtml(q.key)}" data-type="${q.type}"
               ${given.includes(choice) ? 'checked' : ''}>
        <span>${escapeHtml(choice)}</span>
      </label>`).join('');
    return `<fieldset class="vote-field vote-fieldset">
      <legend class="vote-field-label">${escapeHtml(q.label)}${req}</legend>
      ${help}
      <div class="vote-choices">${options}</div>
    </fieldset>`;
  }).join('');
}

/** 入力されている回答を API に渡す形で集める */
function collectAnswers() {
  const answers = {};
  for (const q of state.campaign.questions || []) {
    if (q.type === 'multi') {
      answers[q.key] = [...el.questions.querySelectorAll(`input[data-question="${CSS.escape(q.key)}"]:checked`)]
        .map((i) => i.value);
    } else if (q.type === 'choice') {
      const hit = el.questions.querySelector(`input[data-question="${CSS.escape(q.key)}"]:checked`);
      answers[q.key] = hit ? hit.value : '';
    } else {
      const field = el.questions.querySelector(`[data-question="${CSS.escape(q.key)}"]`);
      answers[q.key] = field ? field.value : '';
    }
  }
  return answers;
}

// ── 送信 ────────────────────────────────────────────────────────────────────

async function submit(event) {
  event.preventDefault();
  if (usesSongs() && state.picked.size < songMin()) {
    el.note.textContent = `あと ${songMin() - state.picked.size} 曲えらんでください。`;
    return;
  }
  el.submit.disabled = true;
  el.note.textContent = '送信中…';
  try {
    const res = await fetch(`${API}/${encodeURIComponent(state.slug)}/entry`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        songs: [...state.picked.values()].map((s) => ({ key: s.key, title: s.title, artist: s.artist })),
        answers: collectAnswers(),
        voterName: el.name.value,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '送信できませんでした');

    el.form.hidden = true;
    el.votedNote.hidden = true;
    el.thanks.hidden = false;
    el.note.textContent = '';
    const titles = [...state.picked.values()].map((s) => s.title).join('／');
    el.thanksBody.textContent = titles ? `えらんだ曲：${titles}` : 'ご回答ありがとうございました。';
    await refreshResults();
  } catch (error) {
    el.note.textContent = error.message;
  } finally {
    el.submit.disabled = false;
  }
}

function showForm() {
  el.form.hidden = false;
  el.votedNote.hidden = true;
  el.thanks.hidden = true;
  el.note.textContent = '';
}

// ── 途中経過の自動更新 ──────────────────────────────────────────────────────

async function refreshResults() {
  renderResults(await loadResults());
}

function startResultPolling() {
  clearInterval(state.liveTimer);
  state.liveTimer = setInterval(() => {
    if (document.hidden) return;      // 見ていないときは動かさない
    refreshResults();
  }, LIVE_INTERVAL);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshResults();
  });
}

// ── 起動 ────────────────────────────────────────────────────────────────────

async function init() {
  state.slug = new URLSearchParams(location.search).get('c') || '';
  if (!state.slug) {
    el.title.textContent = '企画が指定されていません';
    el.meta.textContent = 'URLに ?c=企画名 を付けて開いてください。';
    return;
  }

  try {
    state.campaign = await loadCampaign();
    if (usesSongs()) await loadSongs();
  } catch (error) {
    el.title.textContent = '企画を開けませんでした';
    el.meta.textContent = error.message;
    return;
  }

  renderHeader();
  await refreshResults();

  // 受付していないときは結果だけ見せる
  if (!state.campaign.open) {
    el.closed.hidden = false;
    el.closedBody.textContent = state.campaign.status === 'closed'
      ? 'たくさんのご参加ありがとうございました。'
      : 'いまは受付時間外です。';
    if (state.campaign.phases?.some((p) => p.showResults)) startResultPolling();
    return;
  }

  // 回答を読む前に配線する。
  // フォームを見せてから配線すると、その合間に送信されたときに
  // ブラウザの素の送信が走り、?c= が消えて企画が分からなくなる

  // ── 操作 ──
  el.search?.addEventListener('input', applyFilter);
  el.more?.addEventListener('click', () => {
    state.shown += PAGE_SIZE;
    renderList();
  });
  el.list?.addEventListener('click', (e) => {
    const btn = e.target.closest('.vote-song-btn');
    if (btn && !btn.disabled) togglePick(btn.dataset.key);
  });
  el.chips?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-remove]');
    if (chip) togglePick(chip.dataset.remove);
  });
  el.form.addEventListener('submit', submit);
  el.redo.addEventListener('click', showForm);
  el.thanksRedo.addEventListener('click', showForm);

  el.form.hidden = false;
  el.pickedPanel.hidden = !usesSongs();
  el.songsPanel.hidden = !usesSongs();

  const mine = await loadMine();
  renderQuestions(mine?.answers || {});

  if (usesSongs()) {
    applyFilter();
    renderPicked();
  }

  // すでに回答済みなら、前回の内容を戻して「選び直す」から始められるようにする
  if (mine?.voted) {
    for (const song of mine.songs || []) {
      if (state.picked.size < songMax()) {
        state.picked.set(song.key, { ...song, count: 0 });
      }
    }
    el.name.value = mine.voterName || '';
    el.form.hidden = true;
    el.votedNote.hidden = false;
    const titles = (mine.songs || []).map((s) => s.title).join('／');
    el.votedBody.textContent = titles
      ? `回答済みです（${titles}）。内容は何度でも変更できます。`
      : '回答済みです。内容は何度でも変更できます。';
    if (usesSongs()) {
      renderPicked();
      syncRows();
    }
  }

  startResultPolling();

}

init();
