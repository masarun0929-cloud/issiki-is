import { $, $$, escapeHtml, fmtDate, streamKey, youtubeThumb, youtubeThumbTiny, youtubeVideoId } from '../utils.js';
import { icon } from '../icons.js';
import { _normForMatch } from './timestamps/parser.js';
import { state } from '../store.js';
import { getPlaylists } from './playlists-store.js';
import { ctx, SV_SETLIST_COLLAPSED_KEY } from './state.js';
import { _mvFetchVideos, _mvSongTitleGuess, _svHandleQueueClick, _svListQueueOpen, _svPlayNext, _svPlayNextMv, _svPlayPrev, _svPlayPrevMv, _svQueueAfterRender, _svQueueSectionHtml } from './queue.js';
import { openStreamViewer } from './viewer.js';

export function _svHighlightCurrentSong(idx) {
  const setlistEl = $('#sv-setlist');
  if (!setlistEl) return;
  const songs = setlistEl.querySelectorAll('.sv-song');
  songs.forEach((el, i) => el.classList.toggle('is-current', i === idx));
}

export function _svSetSetlistCollapsed(collapsed) {
  ctx.setlistCollapsed = !!collapsed;
  try { localStorage.setItem(SV_SETLIST_COLLAPSED_KEY, ctx.setlistCollapsed ? '1' : '0'); } catch (_) {}
  const panel = $('#stream-viewer .sv-panel');
  const btn = $('#sv-setlist-toggle');
  if (panel) panel.classList.toggle('is-setlist-collapsed', ctx.setlistCollapsed);
  if (btn) {
    btn.textContent = ctx.setlistCollapsed ? '開く' : '畳む';
    btn.setAttribute('data-tooltip', ctx.setlistCollapsed ? 'セットリストを開く' : 'セットリストを折りたたむ');
    btn.setAttribute('aria-expanded', String(!ctx.setlistCollapsed));
  }
}

export function _svApplySetlistCollapsed() {
  try { ctx.setlistCollapsed = localStorage.getItem(SV_SETLIST_COLLAPSED_KEY) === '1'; } catch (_) {}
  _svSetSetlistCollapsed(ctx.setlistCollapsed);
}
export function _svTogglePlayback() {
  const player = ctx.player || ctx.miniPlayer;
  if (!player) return;
  try {
    const stateCode = player.getPlayerState?.();
    if (stateCode === window.YT?.PlayerState?.PLAYING) player.pauseVideo?.();
    else player.playVideo?.();
  } catch (_) {}
}

export function _svUpdatePlayToggle(isPlaying) {
  $$('.sv-bp-control-btn[data-bp-action="toggle-play"]').forEach(btn => {
    btn.innerHTML = isPlaying ? icon('pause') : icon('play');
    btn.setAttribute('data-tooltip', isPlaying ? '一時停止' : '再生');
    btn.setAttribute('aria-label', isPlaying ? '一時停止' : '再生');
    btn.setAttribute('aria-pressed', String(isPlaying));
  });
}

export function _svBookmarkSvg() {
  return '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 4h12a1 1 0 0 1 1 1v15l-7-4-7 4V5a1 1 0 0 1 1-1z"/></svg>';
}

export function _svIsSavedInAnyPlaylist(skey) {
  return getPlaylists().some(pl => (pl.streams || []).includes(skey));
}

export function _svOpenPlaylistModal(skey, title, button) {
  import('../views/playlists.js').then(m => {
    m.showAddToPlaylistModal(skey, title, {
      onChange: (saved) => {
        button?.classList.toggle('is-saved', !!saved);
        button?.setAttribute('aria-pressed', String(!!saved));
        if (button) button.setAttribute('data-tooltip', saved ? 'プレイリストに保存済み' : 'プレイリストに保存');
      },
    });
  }).catch(() => {});
}

export function _svRelatedHtml(related) {
  if (!related.length) {
    return '<div class="sv-side-empty">同じ曲を歌った配信はまだありません</div>';
  }
  return related.map(r => {
    const rthumb = youtubeThumbTiny(r.stream.url) || youtubeThumb(r.stream.url);
    return `<button class="sv-side-rel-card" type="button" data-bp-action="open-stream" data-bp-channel="${escapeHtml(r.stream.channel)}" data-bp-index="${r.stream.index}">
      ${rthumb ? `<img class="sv-side-rel-thumb" src="${escapeHtml(rthumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="sv-side-rel-thumb sv-side-rel-thumb--empty"></span>'}
      <span class="sv-side-rel-body">
        <span class="sv-side-rel-title">${escapeHtml(r.stream.title || '配信')}</span>
        <span class="sv-side-rel-meta">${fmtDate(r.stream.date)} / ${r.overlap}曲一致</span>
        <span class="sv-side-rel-songs">${r.sharedSongs.map(t => escapeHtml(t)).join('、')}</span>
      </span>
    </button>`;
  }).join('');
}

export function _svRenderSideRelated(related) {
  const el = $('#sv-side-related');
  if (!el) return;
  el.innerHTML = `
    <div class="sv-side-related-head">
      <span>関連配信</span>
      <span>${related.length ? `${related.length}件` : ''}</span>
    </div>
    <div class="sv-side-related-list">${_svRelatedHtml(related)}</div>
  `;
}

/** プレイヤー下のナビカードHTMLを返す */
export function _svIsVerticalStream(stream) {
  return /縦型|たて配信|タテ|#?shorts|ショート|vertical/i.test(stream?.title || '')
    || /\/shorts\//.test(stream?.url || '');
}

export function _svNavCard(s, dir) {
  if (!s) {
    const label = dir === 'newer' ? '最新配信' : '最初の配信';
    return `<div class="sv-bp-nav-card sv-bp-nav-empty">${escapeHtml(label)}</div>`;
  }
  const thumb = youtubeThumb(s.url);
  const label = dir === 'newer' ? '新しい配信 →' : '← 古い配信';
  const layoutClass = _svIsVerticalStream(s) ? 'sv-bp-nav-card--portrait' : 'sv-bp-nav-card--landscape';
  return `<button class="sv-bp-nav-card ${layoutClass}" type="button" data-bp-action="open-stream" data-bp-channel="${escapeHtml(s.channel)}" data-bp-index="${s.index}">
    <div class="sv-bp-nav-dir">${escapeHtml(label)}</div>
    ${thumb ? `<img class="sv-bp-nav-thumb" src="${escapeHtml(thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<div class="sv-bp-nav-thumb sv-bp-nav-thumb--empty"></div>'}
    <div class="sv-bp-nav-info">
      <div class="sv-bp-nav-title">${escapeHtml(s.title || '配信')}</div>
      <div class="sv-bp-nav-meta">${fmtDate(s.date)}　${s.songs.length}曲</div>
    </div>
  </button>`;
}

/**
 * プレイヤー下エリアを描画する。
 * 前後ナビ / 連続再生トグル / 配信統計 / 関連配信 / プレイリスト追加
 *
 * @param {object} stream
 */
export function _svRenderBelowPlayer(stream) {
  const el = $('#sv-below-player');
  if (!el) return;

  const streams = state.data?.streams || [];
  const idx = streams.findIndex(s => s.channel === stream.channel && s.index === stream.index);

  // streams[0] = 最新, streams[n] = 最古
  // "古い" = idx+1, "新しい" = idx-1
  const olderStream = idx >= 0 && idx < streams.length - 1 ? streams[idx + 1] : null;
  const newerStream = idx > 0 ? streams[idx - 1] : null;

  // 関連配信: 曲かぶりが多い順
  const songTitles = new Set(stream.songs.map(s => s.title));
  const related = streams
    .filter((_, i) => i !== idx)
    .map(s => {
      const shared = s.songs.filter(sg => songTitles.has(sg.title));
      return { stream: s, overlap: shared.length, sharedSongs: shared.slice(0, 3).map(sg => sg.title) };
    })
    .filter(r => r.overlap > 0)
    .sort((a, b) => b.overlap - a.overlap)
    .slice(0, 8);

  const skey = streamKey(stream);
  const saved = _svIsSavedInAnyPlaylist(skey);

  el.innerHTML = `
    <div class="sv-bp-wrap">
      ${_svQueueSectionHtml()}

      <!-- 操作 + 前後ナビ -->
      <div class="sv-bp-section sv-bp-section--nav">
        <div class="sv-bp-control-bar">
          <button class="sv-bp-control-btn" type="button" data-bp-action="prev-stream"
            ${newerStream ? '' : 'disabled'} data-tooltip="前の配信" aria-label="前の配信">${icon('previous')}</button>
          <button class="sv-bp-control-btn sv-bp-control-btn--play" type="button" data-bp-action="toggle-play"
            data-tooltip="再生 / 一時停止" aria-label="再生 / 一時停止">${icon('play')}</button>
          <button class="sv-bp-control-btn" type="button" data-bp-action="next-stream"
            ${olderStream ? '' : 'disabled'} data-tooltip="次の配信" aria-label="次の配信">${icon('next')}</button>
          <label class="sv-bp-ap-label" for="sv-ap-check">
            <span class="sv-bp-ap-switch${ctx.autoPlay ? ' sv-bp-ap-switch--on' : ''}">
              <input type="checkbox" id="sv-ap-check" class="sv-bp-ap-check"${ctx.autoPlay ? ' checked' : ''}>
              <span class="sv-bp-ap-knob"></span>
            </span>
            連続再生
          </label>
          <label class="sv-bp-ap-label" for="sv-repeat-check">
            <span class="sv-bp-ap-switch${ctx.repeat ? ' sv-bp-ap-switch--on' : ''}">
              <input type="checkbox" id="sv-repeat-check" class="sv-bp-ap-check"${ctx.repeat ? ' checked' : ''}>
              <span class="sv-bp-ap-knob"></span>
            </span>
            リピート
          </label>
          <button class="sv-bp-control-btn sv-bp-bookmark-btn${saved ? ' is-saved' : ''}" type="button"
            data-bp-action="bookmark-stream" aria-pressed="${saved}" data-tooltip="${saved ? 'プレイリストに保存済み' : 'プレイリストに保存'}"
            aria-label="${saved ? 'プレイリストに保存済み' : 'プレイリストに保存'}">${_svBookmarkSvg()}</button>
        </div>
        <div class="sv-bp-next-hint">
          ${olderStream
            ? `次：${escapeHtml(olderStream.title || '次の配信')}`
            : '最後の配信です'}
        </div>
        <div class="sv-bp-nav-cards">
          ${_svNavCard(newerStream, 'newer')}
          ${_svNavCard(olderStream, 'older')}
        </div>
        <div class="sv-bp-info-compact">
          <span>${fmtDate(stream.date)}</span>
          <span>第${stream.index}枠</span>
          <span>${stream.songs.length}曲</span>
        </div>
      </div>

    </div>
  `;
  _svRenderSideRelated(related);

  // イベント委譲（el.onXxx で上書きして重複防止）
  el.onchange = (e) => {
    const apCheck = e.target.closest('#sv-ap-check');
    const repeatCheck = e.target.closest('#sv-repeat-check');
    if (apCheck) {
      ctx.autoPlay = apCheck.checked;
      const sw = apCheck.closest('.sv-bp-ap-switch');
      if (sw) sw.classList.toggle('sv-bp-ap-switch--on', ctx.autoPlay);
    }
    if (repeatCheck) {
      ctx.repeat = repeatCheck.checked;
      const sw = repeatCheck.closest('.sv-bp-ap-switch');
      if (sw) sw.classList.toggle('sv-bp-ap-switch--on', ctx.repeat);
    }
  };

  el.onclick = (e) => {
    if (_svHandleQueueClick(e)) return;
    const btn = e.target.closest('[data-bp-action]');
    if (!btn) return;
    const action = btn.dataset.bpAction;

    if (action === 'open-stream') {
      const ch = btn.dataset.bpChannel;
      const targetIdx = parseInt(btn.dataset.bpIndex, 10);
      const target = (state.data?.streams || []).find(s => s.channel === ch && s.index === targetIdx);
      if (target) openStreamViewer(target);
    } else if (action === 'prev-stream') {
      _svPlayPrev();
    } else if (action === 'next-stream') {
      _svPlayNext();
    } else if (action === 'toggle-play') {
      _svTogglePlayback();
    } else if (action === 'bookmark-stream') {
      _svOpenPlaylistModal(skey, stream.title || '配信', btn);
    }
  };

  _svQueueAfterRender(el);
  try {
    const isPlaying = (ctx.player || ctx.miniPlayer)?.getPlayerState?.() === window.YT?.PlayerState?.PLAYING;
    _svUpdatePlayToggle(isPlaying);
  } catch (_) {}
}
export async function _svRenderBelowPlayerMv(stream) {
  const el = $('#sv-below-player');
  if (!el) return;

  try { await ctx.shellDeps.ensureFullData(); } catch (_) {}
  const videos = await _mvFetchVideos();
  // 描画前に別の動画へ切り替わっていたら何もしない
  if ($('#stream-viewer')?._currentStream !== stream) return;

  // ── 関連歌枠: タイトルから曲名を推定して歌枠を検索 ──
  const streams = state.channelData?.combined?.streams || state.data?.streams || [];
  const guess = _normForMatch(_mvSongTitleGuess(stream.title));
  const related = [];
  if (guess.length > 1) {
    for (const s of streams) {
      const hit = (s.songs || []).find(sg => {
        const n = _normForMatch(sg.title);
        return n === guess || (n.length > 1 && (n.includes(guess) || guess.includes(n)));
      });
      if (hit) related.push({ stream: s, songTitle: hit.title });
    }
  }
  const relatedShown = related.slice(0, 8);

  // ── ほかの動画: 同タイプ優先で最大12件 ──
  const typeLabels = { original: 'オリジナル', office: 'ルミステ', character: 'キャラソン', cover: 'カバー' };
  const cur = videos.find(v => v.url === stream.url);
  const others = videos
    .filter(v => v.url !== stream.url)
    .sort((a, b) => {
      const sameA = cur && a.type === cur.type ? 1 : 0;
      const sameB = cur && b.type === cur.type ? 1 : 0;
      if (sameA !== sameB) return sameB - sameA;
      return (b.publishedAt || '').localeCompare(a.publishedAt || '');
    })
    .slice(0, 12);
  const curIdx = videos.findIndex(v => youtubeVideoId(v.url) === youtubeVideoId(stream.url));
  const nextVideo = curIdx >= 0 && curIdx < videos.length - 1 ? videos[curIdx + 1] : null;
  const prevVideo = curIdx > 0 ? videos[curIdx - 1] : null;
  // 現在の動画のプレイリストキー（保存済み判定・栞用）
  const curVidObj = cur || videos.find(v => youtubeVideoId(v.url) === youtubeVideoId(stream.url));
  const mvKey = curVidObj ? 'mv:' + curVidObj.id : '';
  const mvSaved = mvKey ? _svIsSavedInAnyPlaylist(mvKey) : false;
  // キュー再生中はキューの前後を優先
  const q = ctx.listQueue;
  const qActive = !!q?.items?.length;
  const canPrev = (qActive && q.idx > 0) || !!prevVideo;
  const canNext = (qActive && q.idx < q.items.length - 1) || !!nextVideo;

  el.innerHTML = `
    <div class="sv-bp-wrap">
      ${_svQueueSectionHtml()}
      <!-- 操作（歌枠ビューワーと同じ: 前へ / 再生停止 / 次へ / 連続再生 / リピート / 栞）-->
      <div class="sv-bp-section sv-bp-section--nav">
        <div class="sv-bp-control-bar">
          <button class="sv-bp-control-btn" type="button" data-mv-action="mv-prev"
            ${canPrev ? '' : 'disabled'} data-tooltip="前の動画" aria-label="前の動画">${icon('previous')}</button>
          <button class="sv-bp-control-btn sv-bp-control-btn--play" type="button" data-mv-action="toggle-play"
            data-tooltip="再生 / 一時停止" aria-label="再生 / 一時停止">${icon('play')}</button>
          <button class="sv-bp-control-btn" type="button" data-mv-action="mv-next"
            ${canNext ? '' : 'disabled'} data-tooltip="次の動画" aria-label="次の動画">${icon('next')}</button>
          <label class="sv-bp-ap-label" for="sv-ap-check">
            <span class="sv-bp-ap-switch${ctx.autoPlay ? ' sv-bp-ap-switch--on' : ''}">
              <input type="checkbox" id="sv-ap-check" class="sv-bp-ap-check"${ctx.autoPlay ? ' checked' : ''}>
              <span class="sv-bp-ap-knob"></span>
            </span>
            連続再生
          </label>
          <label class="sv-bp-ap-label" for="sv-repeat-check">
            <span class="sv-bp-ap-switch${ctx.repeat ? ' sv-bp-ap-switch--on' : ''}">
              <input type="checkbox" id="sv-repeat-check" class="sv-bp-ap-check"${ctx.repeat ? ' checked' : ''}>
              <span class="sv-bp-ap-knob"></span>
            </span>
            リピート
          </label>
          <button class="sv-bp-control-btn sv-bp-bookmark-btn${mvSaved ? ' is-saved' : ''}" type="button"
            data-mv-action="bookmark-mv" data-mv-key="${escapeHtml(mvKey)}" aria-pressed="${mvSaved}"
            data-tooltip="${mvSaved ? 'プレイリストに保存済み' : 'プレイリストに保存'}"
            aria-label="${mvSaved ? 'プレイリストに保存済み' : 'プレイリストに保存'}">${_svBookmarkSvg()}</button>
        </div>
        <div class="sv-bp-next-hint">
          ${nextVideo
            ? `次：${escapeHtml(nextVideo.title || '次の動画')}`
            : `<span class="sv-bp-ap-hint--end">（最後の動画）</span>`}
        </div>
      </div>
      ${relatedShown.length ? `
      <div class="sv-bp-section">
        <div class="sv-bp-sh">${icon('mic')} この曲が歌われた歌枠 <span class="sv-bp-sh-sub">（全${related.length}回）</span></div>
        <div class="sv-bp-related-list">
          ${relatedShown.map(r => {
            const rthumb = youtubeThumb(r.stream.url);
            return `<button class="sv-bp-rel-card" type="button" data-mv-action="open-stream" data-mv-channel="${escapeHtml(r.stream.channel)}" data-mv-index="${r.stream.index}">
              ${rthumb ? `<img class="sv-bp-rel-thumb" src="${escapeHtml(rthumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<div class="sv-bp-rel-thumb sv-bp-rel-thumb--empty"></div>'}
              <div class="sv-bp-rel-info">
                <div class="sv-bp-rel-title">${escapeHtml(r.stream.title || '配信')}</div>
                <div class="sv-bp-rel-meta">${fmtDate(r.stream.date)}　第${r.stream.index}枠</div>
                <div class="sv-bp-rel-songs">${icon('music')} ${escapeHtml(r.songTitle)}</div>
              </div>
            </button>`;
          }).join('')}
        </div>
      </div>
      ` : ''}

      ${others.length ? `
      <div class="sv-bp-section">
        <div class="sv-bp-sh">${icon('video')} ほかの動画 <button class="sv-mv-all-btn" type="button" data-mv-action="all-videos">すべて見る →</button></div>
        <div class="sv-mv-grid">
          ${others.map(v => {
            const thumb = youtubeThumb(v.url);
            return `<button class="sv-mv-card" type="button" data-mv-action="open-mv" data-mv-url="${escapeHtml(v.url)}" data-mv-title="${escapeHtml(v.title)}">
              ${thumb ? `<img class="sv-mv-card-thumb" src="${escapeHtml(thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<div class="sv-mv-card-thumb"></div>'}
              <div class="sv-mv-card-body">
                <div class="sv-mv-card-title">${escapeHtml(v.title)}</div>
                <div class="sv-mv-card-type">${typeLabels[v.type] || 'オリジナル'}</div>
              </div>
            </button>`;
          }).join('')}
        </div>
      </div>
      ` : ''}
    </div>
  `;

  el.onchange = (e) => {
    const apCheck = e.target.closest('#sv-ap-check');
    const repeatCheck = e.target.closest('#sv-repeat-check');
    if (apCheck) {
      ctx.autoPlay = apCheck.checked;
      const sw = apCheck.closest('.sv-bp-ap-switch');
      if (sw) sw.classList.toggle('sv-bp-ap-switch--on', ctx.autoPlay);
    }
    if (repeatCheck) {
      ctx.repeat = repeatCheck.checked;
      const sw = repeatCheck.closest('.sv-bp-ap-switch');
      if (sw) sw.classList.toggle('sv-bp-ap-switch--on', ctx.repeat);
    }
  };

  el.onclick = (e) => {
    if (_svHandleQueueClick(e)) return;
    const btn = e.target.closest('[data-mv-action]');
    if (!btn) return;
    const action = btn.dataset.mvAction;
    if (action === 'open-stream') {
      const ch = btn.dataset.mvChannel;
      const targetIdx = parseInt(btn.dataset.mvIndex, 10);
      const all = state.channelData?.combined?.streams || state.data?.streams || [];
      const target = all.find(s => s.channel === ch && s.index === targetIdx);
      if (target) openStreamViewer(target);
    } else if (action === 'open-mv') {
      openStreamViewer({ url: btn.dataset.mvUrl, title: btn.dataset.mvTitle, isMv: true });
    } else if (action === 'all-videos') {
      ctx.shellDeps.activateTab('playlists');
    } else if (action === 'toggle-play') {
      _svTogglePlayback();
    } else if (action === 'mv-prev') {
      if (qActive && q.idx > 0) _svListQueueOpen(q.idx - 1);
      else _svPlayPrevMv(stream);
    } else if (action === 'mv-next') {
      if (qActive && q.idx < q.items.length - 1) _svListQueueOpen(q.idx + 1);
      else _svPlayNextMv(stream);
    } else if (action === 'bookmark-mv') {
      _svOpenPlaylistModal(btn.dataset.mvKey, stream.title || '動画', btn);
    }
  };

  _svQueueAfterRender(el);
  try {
    const isPlaying = (ctx.player || ctx.miniPlayer)?.getPlayerState?.() === window.YT?.PlayerState?.PLAYING;
    _svUpdatePlayToggle(isPlaying);
  } catch (_) {}
}
