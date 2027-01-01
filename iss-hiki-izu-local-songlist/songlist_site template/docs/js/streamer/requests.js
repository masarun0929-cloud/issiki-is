/** 配信者メニュー: 曲リクエストの返事 */
import { $, escapeHtml, api, state } from './common.js';

// ── 曲リクエスト ────────────────────────────────────────────────────────────

export function renderRequests(items) {
  const list = $('req-list');
  if (!items.length) {
    list.innerHTML = '<p class="admin-note">該当するリクエストはありません。</p>';
    return;
  }
  list.innerHTML = `
    <div class="admin-table-wrap">
      <table class="admin-table">
        <thead><tr><th>曲</th><th>リクエストした人</th><th>票</th><th>どうする？</th><th></th></tr></thead>
        <tbody>
          ${items.map((item) => `
            <tr data-id="${item.id}">
              <td>
                <div class="streamer-song-cell">
                  <span class="streamer-song-title">${escapeHtml(item.title)}</span>
                  <span class="streamer-song-artist">${escapeHtml(item.artist || '')}</span>
                  ${item.url ? `<a class="streamer-song-link" href="${escapeHtml(item.url)}" target="_blank" rel="noopener">参考</a>` : ''}
                </div>
              </td>
              <td>${escapeHtml(item.requesterName || '—')}</td>
              <td>${item.voteCount ?? 0}</td>
              <td>
                <select data-status class="admin-compact-input">
                  ${Object.entries(REQUEST_STATUS).map(([k, label]) => (
                    `<option value="${k}" ${k === (item.status || 'unregistered') ? 'selected' : ''}>${label}</option>`
                  )).join('')}
                </select>
              </td>
              <td><button class="btn ghost" type="button" data-delete>消す</button></td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}

export async function loadRequests() {
  const status = $('req-status');
  status.textContent = '読み込み中…';
  try {
    const params = new URLSearchParams({
      status: $('req-filter').value || 'all',
      q: $('req-query').value || '',
      limit: '200',
    });
    const data = await api(`/api/admin/song-requests?${params}`);
    const items = data.items || data.requests || [];
    renderRequests(items);
    $('req-count').textContent = `${items.length} 件`;
    status.textContent = '';
  } catch (error) {
    status.textContent = error.message;
  }
}

export function initRequests() {
  $('req-load').addEventListener('click', loadRequests);
  $('req-filter').addEventListener('change', loadRequests);
  $('req-query').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      loadRequests();
    }
  });

  $('req-list').addEventListener('change', async (e) => {
    const select = e.target.closest('[data-status]');
    if (!select) return;
    const row = select.closest('tr');
    const status = $('req-status');
    status.textContent = '保存中…';
    try {
      await api(`/api/admin/song-requests/${row.dataset.id}`, {
        method: 'POST',
        body: { status: select.value },   // 票数はリスナーが動かすので触らない
      });
      status.textContent = '保存しました。';
    } catch (error) {
      status.textContent = error.message;
    }
  });

  $('req-list').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-delete]');
    if (!btn) return;
    const row = btn.closest('tr');
    const title = row.querySelector('.streamer-song-title')?.textContent || 'この曲';
    if (!confirm(`「${title}」のリクエストを消します。元に戻せません。よろしいですか？`)) return;
    const status = $('req-status');
    status.textContent = '削除中…';
    try {
      await api(`/api/admin/song-requests/${row.dataset.id}/delete`, { method: 'POST' });
      status.textContent = '消しました。';
      loadRequests();
    } catch (error) {
      status.textContent = error.message;
    }
  });
}
