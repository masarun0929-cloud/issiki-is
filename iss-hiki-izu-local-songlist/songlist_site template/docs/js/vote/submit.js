import { API, MIN_SONGS, MAX_SONGS, PAGE_SIZE, $, el, state } from './common.js';
import { loadMyBallot, loadSongs, loadStatus } from './data.js';
import { applyFilter, refreshLive, renderChips, renderList, renderMeta, showForm, togglePick } from './render.js';

export async function submit(event) {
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

export async function init() {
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

