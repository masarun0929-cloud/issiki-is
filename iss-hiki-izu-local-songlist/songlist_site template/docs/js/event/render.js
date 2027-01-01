import { API, PAGE_SIZE, $, el, state, norm, escapeHtml, songMin, songMax, usesSongs } from './common.js';
// ── 見出しまわり ────────────────────────────────────────────────────────────

export function renderHeader() {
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
export function renderResults(data) {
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

export function applyFilter() {
  const q = norm(el.search.value);
  state.filtered = q
    ? state.songs.filter((song) => song.haystack.includes(q))
    : state.songs.slice();
  state.shown = PAGE_SIZE;
  renderList();
}

/** 行の見た目だけ更新する。作り直すと連続クリックを取りこぼすため */
export function syncRows() {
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

export function renderList() {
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

export function renderPicked() {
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

export function togglePick(key) {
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

export function renderQuestions(previous = {}) {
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
export function collectAnswers() {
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
