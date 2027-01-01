/** 管理画面: メッセージカード（投票者ごとの PNG 保存） */
import { $ } from '../utils.js';
import { saveMessageCard } from '../lib/message-card.js';
import { escapeHtml, ensureAdminSession, clearAdminSession, adminHeaders } from './common.js';

export function initYearEndCards() {
  const loadBtn = $('#yec-load');
  const onlyMessage = $('#yec-only-message');
  const status = $('#yec-status');
  const list = $('#yec-list');
  if (!loadBtn || !status || !list) return;

  let cards = [];

  const PHASE_LABEL = { main: '本投票', live: 'ライブ投票' };

  function visibleCards() {
    return onlyMessage?.checked ? cards.filter((c) => c.message) : cards;
  }

  function render() {
    const items = visibleCards();
    if (!items.length) {
      list.innerHTML = '<p class="admin-note">該当するカードがありません。</p>';
      return;
    }
    list.innerHTML = items.map((card) => `
      <figure class="yec-card" data-id="${card.id}">
        <figcaption class="yec-card-head">
          <span class="yec-card-name">${escapeHtml(card.voterName || 'ななしさん')}</span>
          <span class="yec-card-phase">${escapeHtml(PHASE_LABEL[card.phase] || card.phase)}</span>
        </figcaption>
        <ul class="yec-card-songs">
          ${card.songs.map((s) => `<li><span class="yec-song-title">${escapeHtml(s.title)}</span>${s.artist ? `<span class="yec-song-artist">${escapeHtml(s.artist)}</span>` : ''}</li>`).join('')}
        </ul>
        ${card.message ? `<blockquote class="yec-card-message">${escapeHtml(card.message)}</blockquote>` : ''}
        <div class="yec-card-actions">
          <button class="btn ghost" type="button" data-save="${card.id}">画像として保存</button>
        </div>
      </figure>
    `).join('');
  }

  /** カードを PNG として保存する。描画は docs/js/lib/message-card.js に集約している */
  function save(card) {
    saveMessageCard(card, {
      heading: card.phase === 'live' ? 'ライブ投票でえらんだ曲' : 'わたしのベストソング 2026',
      prefix: `bestsong_${card.phase}`,
    });
  }

  list.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-save]');
    if (!btn) return;
    const card = cards.find((c) => String(c.id) === btn.dataset.save);
    if (card) save(card);
  });

  onlyMessage?.addEventListener('change', render);

  loadBtn.addEventListener('click', async () => {
    status.textContent = '読み込み中…';
    try {
      await ensureAdminSession();
      const res = await fetch('/api/year-end-vote/cards', { headers: adminHeaders() });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) clearAdminSession();
        throw new Error(data.error || 'Request failed');
      }
      cards = data.cards || [];
      const withMsg = cards.filter((c) => c.message).length;
      status.textContent = `${cards.length} 件（うちメッセージあり ${withMsg} 件）`;
      render();
    } catch (error) {
      status.textContent = `読み込めませんでした: ${error.message}`;
    }
  });
}

initYearEndCards();
