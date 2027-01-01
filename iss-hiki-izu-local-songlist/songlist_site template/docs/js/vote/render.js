import { MIN_SONGS, MAX_SONGS, PAGE_SIZE, $, el, norm, escapeHtml, state } from './common.js';
import { loadLiveResults } from './data.js';
import { submit } from './submit.js';

export function fmtDateTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function renderMeta(status) {
  const parts = [`対象は ${state.songs.length} 曲`];

  if (state.phase === 'main' && status?.deadline) {
    const at = fmtDateTime(status.deadline);
    if (at) parts.push(`締切は ${at} まで`);
  }
  if (status && typeof status.ballots === 'number' && status.ballots > 0) {
    parts.push(`これまでに ${status.ballots} 人が投票`);
  }
  el.meta.textContent = parts.join(' ／ ');

  // 段階のバッジと、下部の注意書き
  if (state.phase === 'live') {
    el.phaseBadge.hidden = false;
    el.phaseBadge.textContent = '● 枠中のライブ投票を受付中';
    el.phaseBadge.className = 'vote-phase-badge is-live';
    el.note.textContent = 'これは締切に間に合わなかった方向けの追加投票です。'
      + '結果は本投票とまとめて、歌枠が終わってからこのページで発表します。'
      + 'お一人さま1回までで、受付中なら何度でも選び直せます。';
  } else if (state.phase === 'main') {
    el.phaseBadge.hidden = true;
    el.note.textContent = '結果は 12/30 の歌枠が終わってから発表します。'
      + '投票はお一人さま1回までで、締切前なら何度でも選び直せます。';
  }

  if (state.phase === 'closed') {
    el.form.hidden = true;
    el.votedNote.hidden = true;
    el.closed.hidden = false;
    el.phaseBadge.hidden = false;
    el.phaseBadge.textContent = '受付終了';
    el.phaseBadge.className = 'vote-phase-badge is-closed';
  }
}

/* ---------------- ライブ投票の途中経過 ---------------- */

/** 順位表を描く。本投票とライブ投票で共通 
 *  @param {{ballots:number, ranking:Array}|null} data
 */
export function renderRanking(rankEl, countEl, data, limit = 10) {
  if (!rankEl || !countEl) return;
  if (!data || !data.ranking?.length) {
    countEl.textContent = data ? 'まだ投票がありません' : '';
    rankEl.innerHTML = '';
    return;
  }
  countEl.textContent = `${data.ballots} 人が投票`;
  const top = data.ranking.slice(0, limit);
  const max = top[0]?.votes || 1;
  rankEl.innerHTML = top.map((item) => `<li class="vote-live-row">
    <span class="vote-live-rank-no">${item.rank}</span>
    <span class="vote-live-info">
      <span class="vote-live-title">${escapeHtml(item.title)}</span>
      <span class="vote-live-artist">${escapeHtml(item.artist)}</span>
      <span class="vote-live-bar"><span class="vote-live-bar-fill" style="width:${Math.round((item.votes / max) * 100)}%"></span></span>
    </span>
    <span class="vote-live-votes">${item.votes}票</span>
  </li>`).join('');
}

/**
 * 合計の順位表。本投票の票数と、枠中に伸びた分を別々に見せる。
 */
export function renderCombined(rankEl, countEl, rows, ballots, limit = 10) {
  if (!rankEl || !countEl) return;
  if (!rows?.length) {
    countEl.textContent = 'まだ投票がありません';
    rankEl.innerHTML = '';
    return;
  }
  countEl.textContent = `延べ ${ballots} 人が投票`;
  const top = rows.slice(0, limit);
  const max = top[0]?.votes || 1;
  rankEl.innerHTML = top.map((item) => {
    const mainWidth = Math.round((item.mainVotes / max) * 100);
    const liveWidth = Math.round((item.liveVotes / max) * 100);
    const gain = item.liveVotes > 0
      ? `<span class="vote-live-gain">+${item.liveVotes}</span>`
      : '';
    return `<li class="vote-live-row">
      <span class="vote-live-rank-no">${item.rank}</span>
      <span class="vote-live-info">
        <span class="vote-live-title">${escapeHtml(item.title)}</span>
        <span class="vote-live-artist">${escapeHtml(item.artist)}</span>
        <span class="vote-live-bar">
          <span class="vote-live-bar-fill" style="width:${mainWidth}%"></span>
          <span class="vote-live-bar-gain" style="width:${liveWidth}%"></span>
        </span>
        <span class="vote-live-breakdown">本投票 ${item.mainVotes}票${item.liveVotes > 0 ? ` ／ 枠中 +${item.liveVotes}票` : ''}</span>
      </span>
      <span class="vote-live-votes">${item.votes}票${gain}</span>
    </li>`;
  }).join('');
}

export function renderLive(data) {
  // 結果は歌枠が終わってからまとめて届く
  if (!data?.main) return;

  el.mainPanel.hidden = false;
  renderRanking(el.mainRank, el.mainCount, data.main);

  if (el.liveTitle) el.liveTitle.textContent = 'ライブ投票を足した最終結果';
  if (el.liveNote) {
    el.liveNote.textContent = '本投票に、枠中の追加投票を足した集計です。'
      + '「+」は枠中に伸びた票数です。';
  }
  renderCombined(
    el.liveRank, el.liveCount,
    data.combined,
    (data.main?.ballots || 0) + (data.live?.ballots || 0),
  );
}


export async function refreshLive() {
  const data = await loadLiveResults();
  renderLive(data);
}

/** 配信を見ながら開いているので、表示中だけ定期に更新する。
 *  裏に回っているタブからずっと叩き続けないよう、隠れたら止める。 */
export function startLivePolling() {
  const tick = () => {
    if (document.hidden) return;
    refreshLive();
  };
  clearInterval(state.liveTimer);
  state.liveTimer = setInterval(tick, 12000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshLive();
  });
  refreshLive();
}

export function renderChips() {
  const picked = [...state.picked.values()];
  el.count.textContent = `${picked.length} / ${MAX_SONGS}`;
  el.count.classList.toggle('is-ready', picked.length >= MIN_SONGS);
  el.chipsEmpty.hidden = picked.length > 0;

  for (const node of [...el.chips.querySelectorAll('.vote-chip')]) node.remove();
  for (const song of picked) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'vote-chip';
    chip.dataset.key = song.key;
    chip.innerHTML = `<span class="vote-chip-title">${escapeHtml(song.title)}</span>`
      + (song.artist ? `<span class="vote-chip-artist">${escapeHtml(song.artist)}</span>` : '')
      + '<span class="vote-chip-remove" aria-hidden="true">×</span>';
    chip.setAttribute('aria-label', `${song.title} を選択から外す`);
    el.chips.appendChild(chip);
  }

  const ready = picked.length >= MIN_SONGS && picked.length <= MAX_SONGS;
  el.submit.disabled = !ready || state.submitting;
  if (!ready && picked.length > 0 && picked.length < MIN_SONGS) {
    el.status.textContent = `あと ${MIN_SONGS - picked.length} 曲選ぶと投票できます。`;
    el.status.className = 'vote-status';
  } else if (ready) {
    el.status.textContent = '';
  }
}

export function applyFilter({ keepShown = false } = {}) {
  const query = norm(el.search.value);
  const terms = query ? query.split(/[\s　]+/).filter(Boolean) : [];
  let list = state.songs;
  if (terms.length) list = list.filter((song) => terms.every((t) => song.haystack.includes(t)));

  const sort = el.sort.value;
  list = [...list].sort((a, b) => {
    if (sort === 'title') return a.title.localeCompare(b.title, 'ja');
    if (sort === 'recent') return String(b.lastSung).localeCompare(String(a.lastSung)) || b.count - a.count;
    return b.count - a.count || a.title.localeCompare(b.title, 'ja');
  });

  state.filtered = list;
  if (!keepShown) state.shown = PAGE_SIZE;
  renderList();
}

export function renderList() {
  const total = state.filtered.length;
  const slice = state.filtered.slice(0, state.shown);

  el.hits.textContent = total ? `${total} 曲` : '';
  el.empty.hidden = total > 0;
  el.more.hidden = total <= state.shown;
  el.more.textContent = `もっと見る（残り ${Math.max(0, total - state.shown)} 曲）`;

  const atMax = state.picked.size >= MAX_SONGS;
  const rows = slice.map((song) => {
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
  el.list.innerHTML = rows;
}

/**
 * 選択状態だけを既存の行に反映する。
 * 選ぶたびに innerHTML を作り直すと、連続で押したときに
 * mousedown と mouseup の間で要素が差し替わり、クリックが捨てられる。
 * フォーカスも毎回外れるので、ここでは作り直さずに書き換える。
 */
export function syncRows() {
  const atMax = state.picked.size >= MAX_SONGS;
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

/* ---------------- 操作 ---------------- */

export function togglePick(key) {
  if (state.picked.has(key)) {
    state.picked.delete(key);
  } else {
    if (state.picked.size >= MAX_SONGS) {
      el.status.textContent = `選べるのは${MAX_SONGS}曲までです。入れ替えたいときは選んだ曲から外してください。`;
      el.status.className = 'vote-status is-warn';
      return;
    }
    const song = state.songs.find((s) => s.key === key);
    if (!song) return;
    state.picked.set(key, { key: song.key, title: song.title, artist: song.artist });
  }
  renderChips();
  syncRows();
}

export function showForm() {
  el.form.hidden = false;
  el.thanks.hidden = true;
  el.votedNote.hidden = true;
  el.form.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
