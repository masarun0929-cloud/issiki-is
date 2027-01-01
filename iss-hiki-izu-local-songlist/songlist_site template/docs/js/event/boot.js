import { PAGE_SIZE, $, el, state, songMax, usesSongs } from './common.js';
import { loadCampaign, loadMine, loadSongs } from './data.js';
import { applyFilter, renderHeader, renderList, renderPicked, renderQuestions, syncRows, togglePick } from './render.js';
import { refreshResults, showForm, startResultPolling, submit } from './submit.js';

// ── 起動 ────────────────────────────────────────────────────────────────────

export async function init() {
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

