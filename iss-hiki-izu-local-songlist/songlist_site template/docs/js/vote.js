// 年末企画「ベストソング投票」
// 曲一覧からの選択と、曲名・アーティスト名での検索の両方で3〜5曲選んで投票する。
// このページは main.js とは独立して動く（トップの重いモジュールを読み込まない）。

const API = '/api/year-end-vote';
const MIN_SONGS = 3;
const MAX_SONGS = 5;
const PAGE_SIZE = 60;          // 597曲を一度に描くと重いので小分けにする

const $ = (id) => document.getElementById(id);

const el = {
  meta: $('vote-meta'),
  form: $('vote-form'),
  chips: $('vote-chips'),
  chipsEmpty: $('vote-chips-empty'),
  count: $('vote-count'),
  search: $('vote-search'),
  sort: $('vote-sort'),
  list: $('vote-song-list'),
  hits: $('vote-hits'),
  empty: $('vote-empty'),
  more: $('vote-more'),
  name: $('vote-name'),
  message: $('vote-message'),
  messageCounter: $('vote-message-counter'),
  submit: $('vote-submit'),
  status: $('vote-status'),
  thanks: $('vote-thanks'),
  thanksBody: $('vote-thanks-body'),
  thanksRedo: $('vote-thanks-redo'),
  votedNote: $('vote-voted-note'),
  votedBody: $('vote-voted-body'),
  redo: $('vote-redo'),
  phaseBadge: $('vote-phase-badge'),
  livePanel: $('vote-live-panel'),
  liveRank: $('vote-live-rank'),
  liveCount: $('vote-live-count'),
  liveTitle: $('vote-live-title'),
  liveNote: $('vote-live-note'),
  mainPanel: $('vote-main-panel'),
  mainRank: $('vote-main-rank'),
  mainCount: $('vote-main-count'),
  closed: $('vote-closed'),
  note: $('vote-note'),
};

/**
 * 検索用に文字をそろえる。
 * 全角半角・大文字小文字・空白に加えて、カタカナをひらがなに寄せる。
 * 「みかづき」で「ミカヅキ」が出ないと、曲名をかなで探した人が輿どり着けないため。
 * （漢字の読みは songs.json に無いので、そこまでは寄せられない）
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

const state = {
  songs: [],        // 全曲（検索用の正規化済み文字列つき）
  filtered: [],
  shown: PAGE_SIZE,
  picked: new Map(),  // key -> { key, title, artist }
  submitting: false,
  phase: 'main',      // 'main'（本投票） | 'live'（枠中） | 'closed'
  liveTimer: 0,
};

/* ---------------- データ読み込み ---------------- */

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
    lastSung: song.lastSung || '',
    haystack: `${norm(song.title)} ${norm(song.artist)}`,
  }));
}

async function loadStatus() {
  try {
    const res = await fetch(`${API}/status`, { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function loadLiveResults() {
  try {
    const res = await fetch(`${API}/live-results`, { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function loadMyBallot() {
  try {
    const res = await fetch(`${API}/mine`, { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/* ---------------- 表示 ---------------- */

/** 2026/12/30 20:00 のような表記にする */
function fmtDateTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function renderMeta(status) {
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
function renderRanking(rankEl, countEl, data, limit = 10) {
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
function renderCombined(rankEl, countEl, rows, ballots, limit = 10) {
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

function renderLive(data) {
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


async function refreshLive() {
  const data = await loadLiveResults();
  renderLive(data);
}

/** 配信を見ながら開いているので、表示中だけ定期に更新する。
 *  裏に回っているタブからずっと叩き続けないよう、隠れたら止める。 */
function startLivePolling() {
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

function renderChips() {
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

function applyFilter({ keepShown = false } = {}) {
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

function renderList() {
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
function syncRows() {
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

function togglePick(key) {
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

function showForm() {
  el.form.hidden = false;
  el.thanks.hidden = true;
  el.votedNote.hidden = true;
  el.form.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function submit(event) {
  event.preventDefault();
  if (state.submitting) return;
  const songs = [...state.picked.values()];
  if (songs.length < MIN_SONGS || songs.length > MAX_SONGS) return;

  state.submitting = true;
  el.submit.disabled = true;
  el.status.textContent = '送信しています…';
  el.status.className = 'vote-status';

  try {
    const res = await fetch(API, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        songs,
        voterName: el.name.value,
        message: el.message.value,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '投票できませんでした');

    el.form.hidden = true;
    el.thanks.hidden = false;
    el.thanksBody.textContent = `${songs.length}曲を受け付けました：${songs.map((s) => s.title).join('／')}`;
    el.thanks.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (state.phase === 'live') refreshLive();   // 自分の票が入った結果をすぐ見せる
  } catch (error) {
    el.status.textContent = error.message || '投票できませんでした';
    el.status.className = 'vote-status is-error';
  } finally {
    state.submitting = false;
    renderChips();
  }
}

/* ---------------- 起動 ---------------- */

async function init() {
  el.meta.textContent = '読み込んでいます…';
  try {
    await loadSongs();
  } catch (error) {
    el.meta.textContent = error.message;
    el.form.hidden = true;
    return;
  }

  const [status, mine] = await Promise.all([loadStatus(), loadMyBallot()]);
  state.phase = status?.phase || 'main';
  renderMeta(status);

  // 結果は歌枠が終わってから発表する。
  // 枠中は本投票もライブ投票も伏せたままにして、投票欄だけを出す。
  if (state.phase === 'closed') {
    el.livePanel.hidden = false;
    refreshLive();            // 本投票と、ライブを足した最終結果をまとめて見せる
    return;                   // 受付終了なのでこれ以上の準備はしない
  }

  // 投票済みなら、前回選んだ曲を復元して「選び直す」ところから始められるようにする
  if (mine?.voted) {
    for (const song of mine.songs || []) {
      if (state.picked.size < MAX_SONGS) state.picked.set(song.key, song);
    }
    el.name.value = mine.voterName || '';
    el.message.value = mine.message || '';
    el.form.hidden = true;
    el.votedNote.hidden = false;
    const titles = (mine.songs || []).map((s) => s.title).join('／');
    const label = state.phase === 'live' ? 'ライブ投票で選んでいただいた曲' : '選んでいただいた曲';
    el.votedBody.textContent = titles ? `${label}：${titles}` : '';
  }

  applyFilter();
  renderChips();
  el.messageCounter.textContent = `${el.message.value.length} / 200`;

  /* イベント */
  let searchTimer = 0;
  el.search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => applyFilter(), 120);
  });
  el.sort.addEventListener('change', () => applyFilter());
  el.more.addEventListener('click', () => {
    state.shown += PAGE_SIZE;
    renderList();
  });
  el.list.addEventListener('click', (event) => {
    const btn = event.target.closest('.vote-song-btn');
    if (btn && !btn.disabled) togglePick(btn.dataset.key);
  });
  el.chips.addEventListener('click', (event) => {
    const chip = event.target.closest('.vote-chip');
    if (chip) togglePick(chip.dataset.key);
  });
  el.message.addEventListener('input', () => {
    el.messageCounter.textContent = `${el.message.value.length} / 200`;
  });
  el.form.addEventListener('submit', submit);
  el.redo.addEventListener('click', showForm);
  el.thanksRedo.addEventListener('click', showForm);
}

init();
