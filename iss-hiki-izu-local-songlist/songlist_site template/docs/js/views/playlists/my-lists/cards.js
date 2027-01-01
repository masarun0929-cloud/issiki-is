import { state } from '../../../store.js';
import { $, escapeHtml, fmtDate, streamKey, youtubeThumb, youtubeVideoId } from '../../../utils.js';
import { icon } from '../../../icons.js';
import { resolveMusicVideoId, getMusicVideos, mvBadge } from '../music-library.js';
import { getPlaylists } from './data.js';

/* ── 共有ヘルパー ──────────────────────────────────────────────────────── */

/**
 * プレイリストの YouTube 動画 ID を収集する共有ヘルパー。
 * mv: キーは resolveMusicVideoId で解決し、それ以外は allStreams で解決する。
 * 解決できた URL から youtubeVideoId で ID を抽出し、falsy を除いた配列を返す。
 */
export function _playlistVideoIds(pl, allStreams) {
  return (pl.streams || [])
    .map(skey => {
      if (skey.startsWith('mv:')) {
        const mv = resolveMusicVideoId(skey);
        return mv?.url ? youtubeVideoId(mv.url) : '';
      }
      const s = allStreams.find(st => streamKey(st) === skey);
      return s?.url ? youtubeVideoId(s.url) : '';
    })
    .filter(Boolean);
}

/**
 * 動画 ID 配列から YouTube 再生 URL を開く。
 * - 0 本: alert
 * - 1 本: watch?v=ID
 * - 2 本以上: watch_videos?video_ids= (先頭 50 本)
 */
export function _openYouTubePlaylist(videoIds) {
  if (!videoIds.length) {
    alert('YouTubeで再生できる動画がありません');
    return;
  }
  let url;
  if (videoIds.length === 1) {
    url = `https://www.youtube.com/watch?v=${videoIds[0]}`;
  } else {
    const ids = videoIds.slice(0, 50);
    if (videoIds.length > 50) {
      alert(`動画が${videoIds.length}本あります。先頭50本で連続再生します。`);
    }
    url = `https://www.youtube.com/watch_videos?video_ids=${ids.join(',')}`;
  }
  window.open(url, '_blank', 'noopener noreferrer');
}

/* ── マイリスト描画 ────────────────────────────────────────────────────── */

export function renderMyPlaylists(allStreams) {
  const lists = getPlaylists();
  if (!lists.length) {
    return `
      <div class="pl-empty-state">
        <p>まだプレイリストがありません</p>
        <p class="pl-empty-hint">タイムラインの配信枠から <strong>栞ボタン</strong> を押して追加できます</p>
      </div>
      <div class="pl-my-actions">
        <button class="pl-new-btn" id="pl-new-btn" type="button">${icon('plus')} 新規作成</button>
      </div>`;
  }

  return `
    <div class="pl-my-actions">
      <span class="pl-my-count">${lists.length}件のプレイリスト</span>
      <button class="pl-new-btn" id="pl-new-btn" type="button">${icon('plus')} 新規作成</button>
    </div>
    <div class="pl-grid">
      ${lists.map(pl => _renderPlaylistCard(pl, allStreams)).join('')}
    </div>`;
}

export function _renderPlaylistCard(pl, allStreams) {
  const entries = pl.streams.map(skey => {
    const isMv = skey.startsWith('mv:');
    const mv   = isMv ? resolveMusicVideoId(skey) : null;
    return { skey, isMv, mv, stream: isMv ? null : allStreams.find(s => streamKey(s) === skey) };
  });

  const firstUrl = entries.find(({ stream, mv }) => stream?.url || mv?.url)?.stream?.url
    || entries.find(({ mv }) => mv?.url)?.mv?.url;
  const coverThumbs = firstUrl
    ? `<img class="pl-card-cover" src="${escapeHtml(youtubeThumb(firstUrl))}" alt="" loading="lazy" referrerpolicy="no-referrer">`
    : '';

  const items = entries.map(({ skey, isMv, mv, stream }) => {
    const moveKey = escapeHtml(pl.id + '|:|' + skey);
    const dragHandle = `<span class="pl-drag-handle" aria-hidden="true" title="ドラッグして並び替え">${icon('drag')}</span>`;
    const rmBtn = `<button class="pl-rm-btn" data-pl-rm-stream="${moveKey}" type="button" title="削除">${icon('close')}</button>`;

    if (isMv) {
      if (!mv) return `
        <div class="pl-stream-row pl-stream-missing" data-pl-skey="${escapeHtml(skey)}" data-pl-id="${escapeHtml(pl.id)}">${dragHandle}
          <div class="pl-stream-info"><span class="pl-stream-title">（動画データなし）</span></div>
          <div class="pl-stream-actions">${rmBtn}</div>
        </div>`;
      const { label: badge, sub } = mvBadge(mv);
      const mvTypeKey = mv.type || 'original';
      const mvIdx = getMusicVideos().indexOf(mv);
      return `
        <div class="pl-stream-row" data-pl-skey="${escapeHtml(skey)}" data-pl-id="${escapeHtml(pl.id)}">
          ${dragHandle}
          <div class="pl-stream-info">
            <span class="pl-stream-date"><span class="mv-badge-inline mv-type-${mvTypeKey}">${badge}</span></span>
            <span class="pl-stream-title">${escapeHtml(mv.title || '—')}</span>
            <span class="pl-stream-meta">${escapeHtml(sub)}</span>
          </div>
          <div class="pl-stream-actions">
            ${mvIdx >= 0
              ? `<button class="pl-play-stream-btn" data-play-music-pl="${mvIdx}" type="button" title="再生">${icon('play')}</button>`
              : ''}
            ${rmBtn}
          </div>
        </div>`;
    }

    if (!stream) return `
      <div class="pl-stream-row pl-stream-missing" data-pl-skey="${escapeHtml(skey)}" data-pl-id="${escapeHtml(pl.id)}">${dragHandle}
        <div class="pl-stream-info"><span class="pl-stream-title">（配信データなし）</span></div>
        <div class="pl-stream-actions">${rmBtn}</div>
      </div>`;
    return `
      <div class="pl-stream-row" data-pl-skey="${escapeHtml(skey)}" data-pl-id="${escapeHtml(pl.id)}">
        ${dragHandle}
        <div class="pl-stream-info">
          <span class="pl-stream-date">${fmtDate(stream.date)}</span>
          <span class="pl-stream-title">${escapeHtml(stream.title || '配信')}</span>
          <span class="pl-stream-meta">第${stream.index}枠 · ${stream.songs?.length ?? 0}曲</span>
        </div>
        <div class="pl-stream-actions">
          ${stream.url
            ? `<button class="pl-play-stream-btn" data-pl-play-stream="${escapeHtml(skey)}"
                type="button" title="再生">${icon('play')}</button>`
            : ''}
          ${rmBtn}
        </div>
      </div>`;
  }).join('');

  // YouTube共有可能な動画IDを収集（stream + mv: 両方を含む）
  const videoIds = _playlistVideoIds(pl, allStreams);

  return `
    <div class="pl-card">
      <div class="pl-card-head">
        ${coverThumbs ? `<div class="pl-card-cover-wrap">${coverThumbs}</div>` : ''}
        <div class="pl-card-head-info">
          <button class="pl-card-name" data-pl-rename="${escapeHtml(pl.id)}"
            type="button" title="クリックで名前変更">${escapeHtml(pl.name)}</button>
          <span class="pl-card-count">${pl.streams.length}件</span>
        </div>
        <button class="pl-del-btn" data-pl-del="${escapeHtml(pl.id)}"
          type="button" title="プレイリストを削除">🗑</button>
      </div>
      <div class="pl-stream-list">
        ${items || '<div class="pl-stream-empty">配信が追加されていません</div>'}
      </div>
      ${(videoIds.length || pl.streams.length) ? `
      <div class="pl-card-footer">
        ${videoIds.length ? `
        <button class="pl-yt-share-btn" data-pl-yt-share="${escapeHtml(pl.id)}"
          type="button" title="YouTubeで連続再生（一時的なプレイリストとして開きます）">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2C0 8.1 0 12 0 12s0 3.9.5 5.8a3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1C24 15.9 24 12 24 12s0-3.9-.5-5.8ZM9.6 15.6V8.4l6.3 3.6-6.3 3.6Z"/></svg>
          YouTubeで連続再生 (${videoIds.length}本)
        </button>` : ''}
        ${pl.streams.length ? `
        <button class="pl-yt-share-btn" data-pl-share="${escapeHtml(pl.id)}"
          type="button" title="このプレイリストの共有リンクをコピー">${icon('link')} リンクを共有</button>` : ''}
      </div>` : ''}
    </div>`;
}
