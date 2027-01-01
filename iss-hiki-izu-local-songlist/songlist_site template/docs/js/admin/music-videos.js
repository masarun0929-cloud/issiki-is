/** 管理画面: 音楽動画（music.json）の管理 */
import { $ } from '../utils.js';

/* ─── 音楽動画管理 ───────────────────────────────────────────────────────── */

let _mvVideos = [];

export function _youtubeThumb(url) {
  try {
    const id = new URL(url).searchParams.get('v') || new URL(url).pathname.split('/').pop();
    return id ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : '';
  } catch (_) { return ''; }
}

export function _renderMvList() {
  const wrap = $('#mv-list-wrap');
  const badge = $('#mv-count');
  if (!wrap) return;
  if (badge) badge.textContent = _mvVideos.length;
  if (!_mvVideos.length) {
    wrap.innerHTML = '<p class="admin-note">動画が登録されていません</p>';
    return;
  }
  wrap.innerHTML = `
    <div class="admin-table-wrap">
      <table class="admin-table">
        <thead><tr><th>ID</th><th>サムネ</th><th>タイトル</th><th>種別</th><th>追加情報</th><th>公開日</th><th></th></tr></thead>
        <tbody>
          ${_mvVideos.map((v, i) => {
            const typeLabel = { original: 'オリ曲', office: 'ルミステ', character: 'キャラ', cover: 'カバー' }[v.type] || v.type;
            const extra = v.type === 'cover' ? (v.originalArtist || '—') : v.type === 'character' ? (v.character || '—') : '—';
            return `
            <tr>
              <td style="font-size:11px;color:var(--ink-mute)">${v.id}</td>
              <td>${v.url ? `<img src="${_youtubeThumb(v.url)}" width="80" alt="" referrerpolicy="no-referrer" style="border-radius:4px">` : '—'}</td>
              <td>${v.title || '—'}</td>
              <td>${typeLabel}</td>
              <td style="font-size:12px">${extra}</td>
              <td>${v.publishedAt || '—'}</td>
              <td><button class="btn ghost" data-mv-del="${i}" type="button" style="padding:4px 10px;font-size:12px">削除</button></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>`;

  wrap.querySelectorAll('[data-mv-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.mvDel);
      if (!confirm(`「${_mvVideos[idx]?.title}」を削除しますか？`)) return;
      _mvVideos.splice(idx, 1);
      _saveMvData();
    });
  });
}

export function _saveMvData() {
  // サーバーサイドAPIなし: JSONをダウンロードしてリポジトリにコミットする
  const json = JSON.stringify({ videos: _mvVideos }, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url; a.download = 'music.json'; a.click();
  URL.revokeObjectURL(url);
  const status = $('#mv-status');
  if (status) status.textContent = 'music.json をダウンロードしました。docs/data/ に上書きしてコミットしてください。';
  _renderMvList();
}

export function initMusicVideos() {
  const addBtn = $('#mv-add-btn');
  if (!addBtn) return;

  // music.json を読み込む
  fetch('/data/music.json')
    .then(r => r.json())
    .then(j => { _mvVideos = j.videos || []; _renderMvList(); })
    .catch(() => { _mvVideos = []; _renderMvList(); });

  $('#mv-download-btn')?.addEventListener('click', _saveMvData);

  addBtn.addEventListener('click', () => {
    const url       = $('#mv-url')?.value.trim();
    const title     = $('#mv-title')?.value.trim();
    const type      = $('#mv-type')?.value || 'original';
    const artist    = $('#mv-artist')?.value.trim() || null;
    const character = $('#mv-character')?.value.trim() || null;
    const date      = $('#mv-date')?.value || '';
    const manualId  = $('#mv-id')?.value.trim();

    if (!url || !title) {
      const s = $('#mv-status');
      if (s) s.textContent = 'URL とタイトルは必須です';
      return;
    }

    const id = manualId || `mv${String(Date.now()).slice(-6)}`;
    if (_mvVideos.find(v => v.id === id)) {
      const s = $('#mv-status');
      if (s) s.textContent = `ID "${id}" はすでに存在します`;
      return;
    }

    _mvVideos.push({
      id,
      title,
      type,
      ...(type === 'cover'     ? { originalArtist: artist || null } : {}),
      ...(type === 'character' ? { character: character || null }   : {}),
      url,
      publishedAt: date || null,
    });

    // フォームリセット
    ['mv-url','mv-title','mv-artist','mv-character','mv-date','mv-id'].forEach(id => {
      const el = $(`#${id}`);
      if (el) el.value = '';
    });

    _renderMvList();
    const status = $('#mv-status');
    if (status) status.textContent = `「${title}」を追加しました。準備ができたら「music.json をダウンロード」してください。`;
  });
}
