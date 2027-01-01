import { $, escapeHtml } from '../utils.js';
import { _loadTrack } from './controls.js';
import { ctx } from './state.js';

/* ── キューポップアップ ─────────────────────────────────────────────────── */

export function _mvBadgeLabel(type) {
  const labels = { original: 'オリジナル', office: 'ルミステ', character: 'キャラ', cover: 'カバー', stream: '歌枠' };
  return labels[type] || 'オリジナル';
}

export function _renderQueuePopup() {
  const popup = $('#mbar-queue-popup');
  if (!popup) return;
  if (!ctx.queue.length) {
    popup.innerHTML = '<div class="mbar-qp-empty">キューは空です</div>';
    return;
  }
  popup.innerHTML = ctx.queue.map((v, i) => {
    const isCurrent = i === ctx.qIdx;
    const label = _mvBadgeLabel(v.type);
    return `<button class="mbar-qp-row${isCurrent ? ' is-current' : ''}" type="button" data-qp-idx="${i}">
      <span class="mbar-qp-num">${i + 1}</span>
      <span class="mbar-qp-title">${escapeHtml(v.title || '—')}</span>
      <span class="mbar-qp-badge" data-type="${escapeHtml(v.type || '')}">${escapeHtml(label)}</span>
    </button>`;
  }).join('');

  // 現在再生中の行へスクロール
  const currentRow = popup.querySelector('.is-current');
  if (currentRow) {
    requestAnimationFrame(() => {
      currentRow.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }
}

export function _openQueuePopup() {
  const popup = $('#mbar-queue-popup');
  if (!popup) return;
  ctx.queuePopupOpen = true;
  popup.hidden = false;
  // イベントリスナーを都度付け直さないよう、onclick で上書き
  popup.onclick = (e) => {
    const row = e.target.closest('[data-qp-idx]');
    if (!row) return;
    const idx = parseInt(row.dataset.qpIdx, 10);
    if (!isNaN(idx)) {
      ctx.qIdx = idx;
      _loadTrack(idx);
    }
  };
  _renderQueuePopup();
  const btn = $('#mbar-queue-btn');
  if (btn) btn.classList.add('is-on');
}

export function _closeQueuePopup() {
  const popup = $('#mbar-queue-popup');
  if (popup) popup.hidden = true;
  ctx.queuePopupOpen = false;
  const btn = $('#mbar-queue-btn');
  if (btn) btn.classList.remove('is-on');
}

export function _toggleQueuePopup() {
  if (ctx.queuePopupOpen) {
    _closeQueuePopup();
  } else {
    _openQueuePopup();
  }
}
