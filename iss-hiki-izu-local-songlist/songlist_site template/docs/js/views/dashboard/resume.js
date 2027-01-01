/** ダッシュボード: 続きから見る（視聴履歴） */
import { state } from '../../store.js';
import { $, escapeHtml, youtubeThumb } from '../../utils.js';
import { icon } from '../../icons.js';
import { openStreamViewer, playMyListInViewer } from '../../player/stream-player.js';
import { getWatchHistory, clearWatchHistory, removeWatchEntry } from '../../player/watch-history.js';

/* ── 続きから見る（視聴履歴） ──────────────────────────────────────────── */

// 視聴履歴の永続化は player/watch-history.js が唯一の所有者

export function _fmtPos(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`;
}

export function renderResumeSection() {
  const entries = getWatchHistory().slice(0, 6);
  if (!entries.length) return '';
  return `
    <div class="card dashboard-card dashboard-resume-card">
      <div class="card-title">${icon('play')} 続きから見る
        <span class="dashboard-resume-actions">
          <button class="dashboard-resume-clear dashboard-resume-queue" id="dashboard-resume-queue" type="button" title="履歴をキューとして再生">キュー再生</button>
          <button class="dashboard-resume-clear" id="dashboard-resume-clear" type="button" title="視聴履歴をすべて削除する">すべて消去</button>
        </span>
      </div>
      <div class="dashboard-resume-list" id="dashboard-resume-list">
        ${entries.map((e, i) => {
          const thumb = youtubeThumb(e.url);
          const days = Math.floor((Date.now() - (e.updatedAt || 0)) / 86400000);
          const ago = days <= 0 ? '今日' : `${days}日前`;
          return `
          <div class="dashboard-resume-cell">
            <button class="dashboard-resume-item" type="button" data-resume-idx="${i}" title="${escapeHtml(e.title || '')}">
              ${thumb ? `<img class="dashboard-resume-thumb" src="${escapeHtml(thumb)}" alt="" width="320" height="180" loading="lazy" referrerpolicy="no-referrer">` : '<div class="dashboard-resume-thumb"></div>'}
              <span class="dashboard-resume-title">${escapeHtml(e.title || '動画')}</span>
              <span class="dashboard-resume-meta">${icon('time')} ${_fmtPos(e.t)} から ・ ${ago}</span>
            </button>
            <button class="dashboard-resume-remove" type="button" data-resume-remove="${escapeHtml(e.url)}" aria-label="「${escapeHtml(e.title || '動画')}」を履歴から削除" data-tooltip="履歴から削除" data-tooltip-pos="left">×</button>
          </div>`;
        }).join('')}
      </div>
    </div>`;
}

/** 削除後にカードを作り直す（件数が変わるため再描画する） */
export function refreshResumeSection() {
  const card = $('#panel-dashboard .dashboard-resume-card');
  const html = renderResumeSection();
  if (!html) {
    card?.remove();
    return;
  }
  if (card) {
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    card.replaceWith(tmp.firstElementChild);
  }
  bindResumeSection();
}

/** renderDashboard 後に呼ぶ: 続きから見るのクリック処理 */
export function bindResumeSection() {
  const list = $('#dashboard-resume-list');
  if (list) {
    list.onclick = (e) => {
      const removeBtn = e.target.closest('[data-resume-remove]');
      if (removeBtn) {
        removeWatchEntry(removeBtn.dataset.resumeRemove);
        refreshResumeSection();
        return;
      }
      const btn = e.target.closest('[data-resume-idx]');
      if (!btn) return;
      const entry = getWatchHistory()[Number(btn.dataset.resumeIdx)];
      if (!entry?.url) return;
      let target = null;
      if (entry.channel != null && entry.index != null) {
        const all = state.channelData?.combined?.streams || state.data?.streams || [];
        target = all.find(s => s.channel === entry.channel && s.index === entry.index) || null;
      }
      openStreamViewer(target || { url: entry.url, title: entry.title, isMv: !!entry.isMv }, entry.t);
    };
  }
  const clear = $('#dashboard-resume-clear');
  if (clear) {
    clear.onclick = () => {
      if (!confirm('視聴履歴をすべて削除しますか？')) return;
      clearWatchHistory();
      $('#panel-dashboard .dashboard-resume-card')?.remove();
    };
  }
  const queueBtn = $('#dashboard-resume-queue');
  if (queueBtn) {
    queueBtn.onclick = () => {
      const entries = getWatchHistory();
      const streams = state.channelData?.combined?.streams || state.data?.streams || [];
      const items = entries.map((entry, i) => {
        const stream = entry.channel != null && entry.index != null
          ? streams.find(s => s.channel === entry.channel && s.index === entry.index)
          : null;
        if (stream?.url) return { kind: 'stream', key: `${stream.channel}:${stream.index}`, stream };
        if (entry.url) return { kind: 'mv', key: `history:${i}`, video: { url: entry.url, title: entry.title || '動画', isMv: !!entry.isMv } };
        return null;
      }).filter(Boolean);
      if (!items.length) return;
      playMyListInViewer({ name: '視聴履歴', items, idx: 0 });
    };
  }
}
