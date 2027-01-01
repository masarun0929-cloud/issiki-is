import { state } from '../../../store.js';
import { $, escapeHtml, streamKey, youtubeThumb } from '../../../utils.js';
import { icon } from '../../../icons.js';
import { isStreamInAnyPlaylist } from '../../../player/playlists-store.js';
import { resolveMusicVideoId } from '../music-library.js';
import { addStreamToPlaylist, createPlaylist, getPlaylists, savePlaylists } from './data.js';

/* ── プレイリスト追加モーダル（YouTube の保存先選択風） ──────────────────── */

/** プレイリストの先頭動画のサムネ URL（カバー用）。なければ空文字 */
export function _playlistCoverUrl(pl) {
  const allStreams = state.data?.streams || [];
  for (const k of (pl.streams || [])) {
    if (k.startsWith('mv:')) { const mv = resolveMusicVideoId(k); if (mv?.url) return mv.url; }
    else { const s = allStreams.find(st => streamKey(st) === k); if (s?.url) return s.url; }
  }
  return '';
}

/** プレイリスト追加モーダル。skeyOrArray は単一キーまたはキー配列（まとめて追加）。
 *  YouTube の保存先選択のように、サムネ + 曲数 + 栞アイコンで表示し、
 *  栞をタップで追加/削除トグル（登録済みは色付き）。再描画で再ポップしない。 */
export function showAddToPlaylistModal(skeyOrArray, streamTitle, opts = {}) {
  const keys = Array.isArray(skeyOrArray) ? skeyOrArray.filter(Boolean) : [skeyOrArray].filter(Boolean);
  if (!keys.length) return;
  const isBulk = keys.length > 1;
  // 追加/削除のたびに呼ぶ。呼び出し元のボタンの保存済み表示を即時更新するため。
  const notifyChange = () => {
    try { opts.onChange?.(keys.some(k => isStreamInAnyPlaylist(k))); } catch (_) {}
  };

  let modal = $('#pl-add-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'pl-add-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
  }

  // このリストに（すべての）キーが入っているか
  const isSaved = (pl) => keys.every(k => (pl.streams || []).includes(k));

  /** 1プレイリストぶんの行 HTML */
  const itemHtml = (pl) => {
    const saved = isSaved(pl);
    const coverUrl = _playlistCoverUrl(pl);
    const thumb = coverUrl ? youtubeThumb(coverUrl) : '';
    return `
      <button class="pl-modal-item${saved ? ' is-saved' : ''}" data-pl-add="${escapeHtml(pl.id)}"
        type="button" role="checkbox" aria-checked="${saved}">
        <span class="pl-modal-item-cover">
          ${thumb
            ? `<img src="${escapeHtml(thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
            : `<span class="pl-modal-item-cover--empty">${icon('music')}</span>`}
        </span>
        <span class="pl-modal-item-info">
          <span class="pl-modal-item-name">${escapeHtml(pl.name)}</span>
          <span class="pl-modal-item-count">${pl.streams.length}曲</span>
        </span>
        <span class="pl-modal-bookmark${saved ? ' is-saved' : ''}" aria-hidden="true">${PL_BOOKMARK_SVG}</span>
      </button>`;
  };

  const listHtmlAll = () => {
    const currentLists = getPlaylists();
    if (!currentLists.length) {
      return '<p class="pl-modal-empty">プレイリストがありません<br><span style="font-size:11px">下の「新しいプレイリストを作成」から追加できます</span></p>';
    }
    return currentLists.map(itemHtml).join('');
  };

  const subText = isBulk ? `${keys.length}曲をまとめて保存` : (streamTitle || '配信');

  const _build = () => {
    modal.innerHTML = `
      <div class="pl-modal-backdrop" id="pl-modal-backdrop"></div>
      <div class="pl-modal-box" role="dialog" aria-modal="true" aria-label="プレイリストに保存">
        <div class="pl-modal-head">
          <span class="pl-modal-head-title">保存先</span>
          <button class="pl-modal-close" id="pl-modal-close" type="button" aria-label="閉じる">${icon('close')}</button>
        </div>
        <div class="pl-modal-sub">${escapeHtml(subText)}</div>
        <div class="pl-modal-list" id="pl-modal-list">${listHtmlAll()}</div>
        <button class="pl-modal-new" id="pl-modal-new" type="button">
          <span class="pl-modal-new-icon">${icon('plus')}</span> 新しいプレイリストを作成
        </button>
      </div>`;
    modal.hidden = false;

    modal.querySelector('#pl-modal-close').addEventListener('click', close);
    modal.querySelector('#pl-modal-backdrop').addEventListener('click', close);

    modal.querySelector('#pl-modal-new').addEventListener('click', () => {
      const name = prompt('プレイリスト名')?.trim();
      if (!name) return;
      const pl = createPlaylist(name);
      keys.forEach(k => addStreamToPlaylist(pl.id, k));
      _showToast(isBulk ? `「${name}」に${keys.length}曲保存しました` : `「${name}」に保存しました`);
      // 行を1つ追加するだけ（モーダルは閉じない）
      const listEl = modal.querySelector('#pl-modal-list');
      const empty = listEl?.querySelector('.pl-modal-empty');
      if (empty) listEl.innerHTML = '';
      if (listEl) listEl.insertAdjacentHTML('afterbegin', itemHtml(getPlaylists().find(p => p.id === pl.id)));
      notifyChange();
    });

    // 行クリック＝保存トグル（その行だけ更新、モーダルは再ポップしない）
    modal.querySelector('#pl-modal-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pl-add]');
      if (!btn) return;
      const plId = btn.dataset.plAdd;
      const lists = getPlaylists();
      const pl = lists.find(p => p.id === plId);
      if (!pl) return;
      if (!Array.isArray(pl.streams)) pl.streams = [];
      if (isSaved(pl)) {
        keys.forEach(k => { pl.streams = pl.streams.filter(s => s !== k); });
        savePlaylists(lists);
        _showToast(isBulk ? `${keys.length}曲を削除しました` : '削除しました');
      } else {
        keys.forEach(k => { if (!pl.streams.includes(k)) pl.streams.push(k); });
        savePlaylists(lists);
        _showToast(isBulk ? `「${pl.name}」に${keys.length}曲保存しました` : `「${pl.name}」に保存しました`);
      }
      // クリックした行だけ差し替え（再描画による再ポップを避ける）
      btn.outerHTML = itemHtml(getPlaylists().find(p => p.id === plId));
      notifyChange();
    });
  };

  const close = () => { modal.hidden = true; };
  _build();

  document.addEventListener('keydown', function onEsc(e) {
    if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onEsc); }
  });
}

export function _showToast(msg) {
  let toast = $('#pl-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'pl-toast';
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.classList.add('pl-toast--show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.remove('pl-toast--show'), 2500);
}
