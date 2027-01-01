import { state } from '../../store.js';
import { $, escapeHtml } from '../../utils.js';
import { search } from '../../search.js';
import { icon } from '../../icons.js';
import { addCustomToSetlist } from './setlist-planner.js';
import { ctx } from './state.js';

export function renderNewSong() {
  const box = $('#board-new');
  if (!box) return;
  const q = state.songsQuery.trim();
  // artist:〇〇 のような絞り込みの書き方は、曲名ではない
  box.hidden = !q || /^[a-z]+:/i.test(q);
  if (box.hidden || box.dataset.q === q) return;
  box.dataset.q = q;
  box.innerHTML = `<button type="button" data-new-song>${icon('plus')} <span>「${escapeHtml(q)}」を新しい曲として入れる</span></button>`;
}

export function openNewSong() {
  const box = $('#board-new');
  box.innerHTML = `
    <div class="setlist-custom-add">
      <input id="setlist-custom-title" class="text-input" type="text" placeholder="曲名" aria-label="曲名" autocomplete="off" value="${escapeHtml(state.songsQuery.trim())}">
      <input id="setlist-custom-artist" class="text-input" type="text" placeholder="アーティスト（なくてもOK）" aria-label="アーティスト" autocomplete="off">
      <input id="setlist-custom-key" class="text-input" type="text" placeholder="キー" aria-label="キー" maxlength="5" autocomplete="off">
      <button class="btn primary" type="button" data-new-song-add>入れる</button>
    </div>`;
  $('#setlist-custom-artist').focus();
}

/** 新しい曲を入れたら、検索を空にして次を探せるようにする */
export function addNewSong() {
  if (!addCustomToSetlist()) return;
  $('#board-new').dataset.q = '';
  $('#songs-search-clear').click();
  ctx.searchInputEl.blur();   // 選んだままだと検索の履歴が開いて、下のボタンが隠れる
}

/** 曲の一覧に「✓ 3曲目」の印を付ける。2回なら「✓ 3・9曲目」、もっと多ければ「✓ 3回」 */
export function markSetlistSongs(items) {
  const at = new Map();
  items.forEach((item, i) => at.set(item.key, [...(at.get(item.key) || []), i + 1]));
  for (const mark of document.querySelectorAll('#songs-list [data-in-setlist]')) {
    const places = at.get(mark.dataset.inSetlist);
    mark.textContent = !places ? '' : places.length > 2 ? `✓ ${places.length}回` : `✓ ${places.join('・')}曲目`;
  }
}
