/** 管理画面: 状態表示・歌枠追加・曲メタデータ・キー同期・リクエスト管理 */
import { $, fmtDate, formatNumber } from '../utils.js';
import { loadAll } from '../data.js';
import { CHANNELS, DEFAULT_CHANNEL } from '../config.js';
import { collectDatasetIssues } from '../domain-compat.js';
import {
  parseDate, setBadge, stat, statusRow, escapeHtml, adminApi, streamFormData, liveFormData,
} from './common.js';

export function renderPreview(rows) {
  $('#preview-box').innerHTML = `
    <div class="admin-table-wrap">
      <table class="admin-table">
        <thead><tr><th>#</th><th>曲</th><th>歌手</th><th>キー</th><th>ジャンル</th><th>判定</th></tr></thead>
        <tbody>
          ${rows.map((row) => `
            <tr>
              <td>${row.position}</td>
              <td>${escapeHtml(row.title)}</td>
              <td>${escapeHtml(row.artist || '')}</td>
              <td>${escapeHtml(row.displayKey || '')}</td>
              <td>${escapeHtml(row.genre || '')}</td>
              <td>${escapeHtml(row.match)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

const KEY_PRESETS = ['原キー', '-9', '-8', '-7', '-6', '-5', '-4', '-3', '-2', '-1', '+1', '+2', '+3', '+4', '+5', '+6', '+7', '+8', '+9'];

export function renderKeyPicker(displayKey) {
  const keys = String(displayKey || '').split(',').map(k => k.trim()).filter(Boolean);
  const chips = keys.map(k => `
    <span class="key-chip">
      ${escapeHtml(k)}<button type="button" class="key-chip-remove" data-remove-key="${escapeHtml(k)}" aria-label="${escapeHtml(k)}を削除">×</button>
    </span>
  `).join('');
  const menuItems = KEY_PRESETS.map(k => `
    <button type="button" data-add-key="${escapeHtml(k)}" class="${keys.includes(k) ? 'is-selected' : ''}">${escapeHtml(k)}</button>
  `).join('');
  return `
    <div class="key-picker">
      <input type="hidden" data-field="displayKey" value="${escapeHtml(keys.join(','))}">
      ${chips}
      <button type="button" class="key-add-btn" data-key-add-btn>＋ キー</button>
      <div class="key-add-menu">${menuItems}</div>
    </div>
  `;
}

export function renderSongMeta(rows) {
  $('#song-meta-box').innerHTML = `
    <div class="admin-table-wrap">
      <table class="admin-table">
        <thead><tr><th>曲</th><th>歌手</th><th>キー</th><th>ジャンル</th><th></th></tr></thead>
        <tbody>
          ${rows.map((row) => `
            <tr data-song-id="${row.id}">
              <td><input class="admin-compact-input" data-field="title" value="${escapeHtml(row.title || '')}"></td>
              <td><input class="admin-compact-input" data-field="artist" value="${escapeHtml(row.artist || '')}"></td>
              <td>${renderKeyPicker(row.display_key || '')}</td>
              <td><input class="admin-compact-input" data-field="genre" value="${escapeHtml(row.genre || '')}"></td>
              <td><button class="btn ghost" type="button" data-save-meta>保存</button></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

const REQUEST_STATUS_LABELS = {
  unregistered: '未確認',
  practicing: '練習中',
  singable: '歌える',
  sung: '歌唱済み',
  rejected: '対象外',
};

export function renderRequestStatusSelect(value) {
  return `
    <select data-field="status" class="admin-compact-input">
      ${Object.entries(REQUEST_STATUS_LABELS).map(([key, label]) => (
        `<option value="${key}" ${key === value ? 'selected' : ''}>${label}</option>`
      )).join('')}
    </select>
  `;
}

export function renderRequestAdmin(items) {
  const box = $('#request-admin-box');
  if (!box) return;
  if (!items.length) {
    box.innerHTML = '<p class="admin-note">該当するリクエストはありません</p>';
    return;
  }
  box.innerHTML = `
    <div class="admin-table-wrap">
      <table class="admin-table request-admin-table">
        <thead>
          <tr>
            <th>曲</th>
            <th>歌手</th>
            <th>状態</th>
            <th>票</th>
            <th>送信者</th>
            <th>日付</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          ${items.map((item) => `
            <tr data-request-id="${item.id}">
              <td>
                <strong>${escapeHtml(item.title)}</strong>
                ${item.url ? `<br><a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">リンクを開く</a>` : ''}
              </td>
              <td>${escapeHtml(item.artist || '—')}</td>
              <td>${renderRequestStatusSelect(item.status || 'unregistered')}</td>
              <td><input class="admin-compact-input request-votes-input" data-field="voteCount" type="number" min="0" value="${Number(item.voteCount || 0)}"></td>
              <td>${escapeHtml(item.requesterName || '—')}</td>
              <td>${item.createdAt ? fmtDate(item.createdAt) : '—'}</td>
              <td>
                <button class="btn ghost" type="button" data-save-request>保存</button>
                <button class="btn ghost" type="button" data-delete-request>削除</button>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

export function renderRequestSummary(summary, count) {
  const badge = $('#request-count');
  if (badge) badge.textContent = `${count}件`;
  const total = Object.values(summary || {}).reduce((sum, value) => sum + Number(value || 0), 0);
  const status = $('#request-status');
  if (status) {
    status.textContent = total
      ? `全体: ${total}件 / 未確認: ${summary.unregistered || 0}件 / 歌える: ${summary.singable || 0}件 / 歌唱済み: ${summary.sung || 0}件`
      : 'リクエストはまだありません';
  }
}

export async function loadSongRequests() {
  const box = $('#request-admin-box');
  if (!box) return;
  $('#request-status').textContent = '読み込み中...';
  box.innerHTML = '<p class="admin-note">読み込み中...</p>';
  try {
    const params = new URLSearchParams({
      status: $('#request-status-filter')?.value || 'all',
      q: $('#request-query')?.value || '',
      limit: '200',
    });
    const data = await adminApi(`song-requests?${params.toString()}`);
    renderRequestAdmin(data.items || []);
    renderRequestSummary(data.summary || {}, (data.items || []).length);
  } catch (error) {
    $('#request-status').textContent = `エラー: ${error.message || String(error)}`;
    box.innerHTML = '';
  }
}

export function renderSync(data, elapsed) {
  const stats = data.combined?.stats || {};
  const update = parseDate(stats.updateDate);
  const now = new Date();
  const ageDays = update ? Math.floor((now - update) / 86400000) : null;
  const newestStream = parseDate(stats.newestStream || stats.updateDate);
  const rows = [
    statusRow('API応答', `${formatNumber(elapsed)}ms`, elapsed < 3000 ? 'ok' : 'warn'),
    statusRow('スプシ更新日', fmtDate(update), ageDays != null && ageDays <= 3 ? 'ok' : 'warn'),
    statusRow('更新から', ageDays == null ? '—' : `${ageDays}日`, ageDays != null && ageDays <= 3 ? 'ok' : 'warn'),
    statusRow('最新歌枠日', fmtDate(newestStream), 'ok'),
  ];
  $('#sync-status').innerHTML = rows.join('');
  const ok = elapsed < 3000 && (ageDays == null || ageDays <= 3);
  $('#sync-badge').textContent = ok ? '良好' : '要確認';
  $('#sync-badge').classList.toggle('accent', ok);
}

export function renderQuality(data) {
  const issues = collectDatasetIssues(data);
  const severe = issues.filter(issue => ['履歴未確認', '曲数不一致'].includes(issue.type)).length;
  const summary = new Map();
  for (const issue of issues) summary.set(issue.type, (summary.get(issue.type) || 0) + 1);
  $('#quality-summary').innerHTML = [
    statusRow('履歴未確認', formatNumber(summary.get('履歴未確認') || 0), (summary.get('履歴未確認') || 0) ? 'warn' : 'ok'),
    statusRow('曲数不一致', formatNumber(summary.get('曲数不一致') || 0), (summary.get('曲数不一致') || 0) ? 'warn' : 'ok'),
    statusRow('ジャンル未分類', formatNumber(summary.get('ジャンル未分類') || 0), (summary.get('ジャンル未分類') || 0) ? 'warn' : 'ok'),
    statusRow('同一枠内重複', formatNumber(summary.get('同一枠内重複') || 0), 'ok'),
  ].join('');
  $('#quality-badge').textContent = severe ? '要確認' : '良好';
  $('#quality-badge').classList.toggle('accent', !severe);
  $('#issue-count').textContent = `${issues.length}件`;
  $('#quality-rows').innerHTML = issues.slice(0, 100).map(issue => `
    <tr>
      <td>${issue.type}</td>
      <td>${issue.place}</td>
      <td>${issue.detail}</td>
    </tr>
  `).join('') || '<tr><td colspan="3">大きな問題は見つかりませんでした</td></tr>';
}

export function loadChannels() {
  const channelSelect = $('#channel');
  const channels = Object.values(CHANNELS);
  channelSelect.innerHTML = channels.map((channel) => (
    `<option value="${escapeHtml(channel.id)}">${escapeHtml(channel.label)}</option>`
  )).join('');
  channelSelect.value = CHANNELS[DEFAULT_CHANNEL] ? DEFAULT_CHANNEL : channels[0]?.id || '';
}

export async function loadStatus() {
  setBadge(false, '確認中');
  $('#api-detail').textContent = '公開用の静的データを読み込んでいます。';
  $('#channel-rows').innerHTML = '<tr><td colspan="5">読み込み中</td></tr>';
  $('#sync-status').innerHTML = '<div class="admin-note">確認中</div>';
  $('#quality-summary').innerHTML = '<div class="admin-note">確認中</div>';
  $('#quality-rows').innerHTML = '<tr><td colspan="3">読み込み中</td></tr>';

  const started = performance.now();
  try {
    const data = await loadAll();
    const elapsed = Math.round(performance.now() - started);
    const combined = data.combined || {};
    const stats = combined.stats || {};

    setBadge(true, '正常');
    $('#api-stats').innerHTML = [
      stat('曲数', formatNumber(stats.repertoire), '曲'),
      stat('歌枠', formatNumber(stats.streams), '枠'),
      stat('応答', formatNumber(elapsed), 'ms'),
    ].join('');
    $('#api-detail').textContent = `最新データ: ${fmtDate(parseDate(stats.updateDate))} / 公開サイトと同じ静的JSONを確認しています。`;
    renderSync(data, elapsed);
    renderQuality(data);

    const channels = Object.values(data.channels || {});
    $('#channel-rows').innerHTML = channels.map((channel) => {
      const s = channel.stats || {};
      return `
        <tr>
          <td>${s.channelLabel || s.channelId || '-'}</td>
          <td>${formatNumber(s.repertoire)}</td>
          <td>${formatNumber(s.streams)}</td>
          <td>${formatNumber(s.total)}</td>
          <td>${fmtDate(parseDate(s.updateDate))}</td>
        </tr>
      `;
    }).join('') || '<tr><td colspan="5">チャンネルデータがありません</td></tr>';
  } catch (error) {
    setBadge(false, 'エラー');
    $('#api-stats').innerHTML = [
      stat('曲数', '-'),
      stat('歌枠', '-'),
      stat('応答', '-'),
    ].join('');
    $('#api-detail').textContent = `API確認に失敗しました: ${error.message || String(error)}`;
    $('#channel-rows').innerHTML = '<tr><td colspan="5">取得できませんでした</td></tr>';
    $('#sync-status').innerHTML = '<div class="admin-note">取得できませんでした</div>';
    $('#quality-summary').innerHTML = '<div class="admin-note">取得できませんでした</div>';
    $('#quality-rows').innerHTML = '<tr><td colspan="3">取得できませんでした</td></tr>';
  }
}

export function initManagement() {
  const streamedOn = $('#streamed-on');
  if (streamedOn && !streamedOn.value) streamedOn.valueAsDate = new Date();
  const livePerformedOn = $('#live-performed-on');
  if (livePerformedOn && !livePerformedOn.value) livePerformedOn.valueAsDate = new Date();
  loadChannels();

  $('#preview-stream')?.addEventListener('click', async () => {
    $('#stream-status').textContent = 'プレビュー中...';
    try {
      const data = await adminApi('preview-stream', streamFormData());
      renderPreview(data.songs);
      $('#stream-status').textContent = `${data.songs.length}曲を確認しました。`;
    } catch (error) {
      $('#stream-status').textContent = error.message || String(error);
    }
  });

  $('#submit-stream')?.addEventListener('click', async () => {
    if (!confirm('この歌枠をD1に登録します。よろしいですか？')) return;
    $('#stream-status').textContent = '登録中...';
    try {
      const data = await adminApi('streams', streamFormData());
      $('#stream-status').textContent = `登録しました: stream_id=${data.streamId}, ${data.songCount}曲。必要なら静的データ生成を開始してください。`;
      $('#preview-box').innerHTML = '';
      loadStatus();
    } catch (error) {
      $('#stream-status').textContent = error.message || String(error);
    }
  });

  $('#submit-live')?.addEventListener('click', async () => {
    if (!confirm('このライブ情報をD1に登録します。よろしいですか？')) return;
    $('#live-status').textContent = '登録中...';
    try {
      const data = await adminApi('live-events', liveFormData());
      $('#live-status').textContent = `登録しました: live_id=${data.liveId}, ${data.songCount}曲。必要なら静的データ生成を開始してください。`;
      loadStatus();
    } catch (error) {
      $('#live-status').textContent = error.message || String(error);
    }
  });

  $('#search-songs')?.addEventListener('click', async () => {
    $('#meta-status').textContent = '検索中...';
    try {
      const data = await adminApi(`songs/search?q=${encodeURIComponent($('#song-query').value)}`);
      renderSongMeta(data.songs);
      $('#meta-status').textContent = `${data.songs.length}件`;
    } catch (error) {
      $('#meta-status').textContent = error.message || String(error);
    }
  });

  $('#song-meta-box')?.addEventListener('click', async (event) => {
    // ── キーピッカー: ＋キーボタン → ドロップダウン開閉 ──────────────────
    const addBtn = event.target.closest('[data-key-add-btn]');
    if (addBtn) {
      const menu = addBtn.nextElementSibling;
      const isOpen = menu.classList.contains('is-open');
      document.querySelectorAll('.key-add-menu').forEach(m => m.classList.remove('is-open'));
      if (!isOpen) {
        const rect = addBtn.getBoundingClientRect();
        menu.style.top = (rect.bottom + 4) + 'px';
        menu.style.left = rect.left + 'px';
        menu.classList.add('is-open');
      }
      return;
    }

    // ── キーピッカー: プリセットキーをトグル ────────────────────────────
    const addKeyBtn = event.target.closest('[data-add-key]');
    if (addKeyBtn) {
      const picker = addKeyBtn.closest('.key-picker');
      const hiddenInput = picker.querySelector('[data-field="displayKey"]');
      const key = addKeyBtn.dataset.addKey;
      let keys = hiddenInput.value.split(',').map(k => k.trim()).filter(Boolean);
      if (keys.includes(key)) {
        keys = keys.filter(k => k !== key);
        addKeyBtn.classList.remove('is-selected');
      } else {
        keys.push(key);
        addKeyBtn.classList.add('is-selected');
      }
      hiddenInput.value = keys.join(',');
      // チップを再描画
      picker.querySelectorAll('.key-chip').forEach(c => c.remove());
      keys.forEach(k => {
        const chip = document.createElement('span');
        chip.className = 'key-chip';
        chip.innerHTML = `${escapeHtml(k)}<button type="button" class="key-chip-remove" data-remove-key="${escapeHtml(k)}" aria-label="${escapeHtml(k)}を削除">×</button>`;
        picker.insertBefore(chip, picker.querySelector('[data-key-add-btn]'));
      });
      return;
    }

    // ── キーピッカー: チップのxで削除 ───────────────────────────────────
    const removeBtn = event.target.closest('[data-remove-key]');
    if (removeBtn) {
      const picker = removeBtn.closest('.key-picker');
      const hiddenInput = picker.querySelector('[data-field="displayKey"]');
      const key = removeBtn.dataset.removeKey;
      let keys = hiddenInput.value.split(',').map(k => k.trim()).filter(Boolean);
      keys = keys.filter(k => k !== key);
      hiddenInput.value = keys.join(',');
      removeBtn.closest('.key-chip').remove();
      // メニューの selected 状態を更新
      picker.querySelectorAll(`[data-add-key="${CSS.escape(key)}"]`).forEach(b => b.classList.remove('is-selected'));
      return;
    }

    // ── 保存ボタン ────────────────────────────────────────────────────────
    const button = event.target.closest('[data-save-meta]');
    if (!button) return;
    const row = button.closest('[data-song-id]');
    $('#meta-status').textContent = '保存中...';
    try {
      await adminApi('songs/metadata', {
        songId: row.dataset.songId,
        title: row.querySelector('[data-field="title"]').value,
        artist: row.querySelector('[data-field="artist"]').value,
        displayKey: row.querySelector('[data-field="displayKey"]').value,
        genre: row.querySelector('[data-field="genre"]').value,
      });
      $('#meta-status').textContent = '保存しました。必要なら静的データ生成を開始してください。';
    } catch (error) {
      $('#meta-status').textContent = error.message || String(error);
    }
  });

  // ドロップダウン外クリックで閉じる
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.key-picker')) {
      document.querySelectorAll('.key-add-menu').forEach(m => m.classList.remove('is-open'));
    }
  });

  $('#sync-keys')?.addEventListener('click', async () => {
    if (!confirm('SpreadsheetからD1のキー/ジャンルを同期します。よろしいですか？')) return;
    $('#meta-status').textContent = '同期中...';
    try {
      const data = await adminApi('key-reference/sync-url', { url: $('#key-sheet-url').value });
      $('#meta-status').textContent = `同期しました: updated=${data.updated}, skipped=${data.skipped}\ncolumns=${JSON.stringify(data.detectedColumns)}`;
    } catch (error) {
      $('#meta-status').textContent = error.message || String(error);
    }
  });

  $('#sync-key-csv')?.addEventListener('click', async () => {
    const file = $('#key-csv-file').files[0];
    if (!file) {
      $('#meta-status').textContent = 'CSVファイルを選んでください';
      return;
    }
    if (!confirm('CSVからD1のキー/ジャンルを同期します。よろしいですか？')) return;
    $('#meta-status').textContent = 'CSV同期中...';
    try {
      const data = await adminApi('key-reference/import-csv', { csvText: await file.text() });
      $('#meta-status').textContent = `同期しました: updated=${data.updated}, skipped=${data.skipped}\ncolumns=${JSON.stringify(data.detectedColumns)}`;
    } catch (error) {
      $('#meta-status').textContent = error.message || String(error);
    }
  });

  $('#load-requests')?.addEventListener('click', loadSongRequests);
  $('#request-status-filter')?.addEventListener('change', loadSongRequests);
  $('#request-query')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') loadSongRequests();
  });
  $('#request-admin-box')?.addEventListener('click', async (event) => {
    const saveBtn = event.target.closest('[data-save-request]');
    const deleteBtn = event.target.closest('[data-delete-request]');
    if (!saveBtn && !deleteBtn) return;
    const row = event.target.closest('[data-request-id]');
    const id = row?.dataset.requestId;
    if (!id) return;

    if (deleteBtn) {
      const title = row.querySelector('strong')?.textContent || 'このリクエスト';
      if (!confirm(`「${title}」を削除します。よろしいですか？`)) return;
      $('#request-status').textContent = '削除中...';
      try {
        await adminApi(`song-requests/${id}/delete`, {});
        $('#request-status').textContent = '削除しました。';
        await loadSongRequests();
      } catch (error) {
        $('#request-status').textContent = `エラー: ${error.message || String(error)}`;
      }
      return;
    }

    $('#request-status').textContent = '保存中...';
    try {
      await adminApi(`song-requests/${id}`, {
        status: row.querySelector('[data-field="status"]').value,
        voteCount: row.querySelector('[data-field="voteCount"]').value,
      });
      $('#request-status').textContent = '保存しました。';
      await loadSongRequests();
    } catch (error) {
      $('#request-status').textContent = `エラー: ${error.message || String(error)}`;
    }
  });
  const requestManagement = $('#request-management');
  let requestsLoaded = false;
  requestManagement?.addEventListener('toggle', () => {
    if (requestManagement.open && !requestsLoaded) {
      requestsLoaded = true;
      loadSongRequests();
    }
  });

  $('#generate-static-data')?.addEventListener('click', async () => {
    if (!confirm('GitHub Actionsで静的データ生成を開始します。よろしいですか？')) return;
    $('#static-status').textContent = 'GitHub Actionsを起動中...';
    try {
      const data = await adminApi('static-data/generate', {});
      $('#static-status').textContent = `起動しました: ${data.owner}/${data.repo} / ${data.workflow}\nGitHub Actions完了後、Pagesへ自動反映されます。`;
    } catch (error) {
      $('#static-status').textContent = error.message || String(error);
    }
  });
}
