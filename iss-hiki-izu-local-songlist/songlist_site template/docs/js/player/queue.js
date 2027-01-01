import { $, escapeHtml, fmtDate, youtubeVideoId } from '../utils.js';
import { icon } from '../icons.js';
import { state } from '../store.js';
import { ctx, LS_LIST_REPEAT_KEY, SV_QUEUE_COLLAPSED_KEY } from './state.js';
import { _svIsDocked } from './helpers.js';
import { _svLoadTs } from './community-ts.js';
import { _svHighlightCurrentSong } from './below-player.js';
import { openStreamViewer } from './viewer.js';

// ─── マイリスト再生キュー（ビューワー内） ────────────────────────────────────
// プレイリストの ▶ から起動し、配信・動画を混在キューとして順に再生する。
// item: { kind: 'stream'|'mv', key, stream?, video? }



export function _svListQueueOpen(idx) {
  const q = ctx.listQueue;
  const item = q?.items?.[idx];
  if (!item) return;
  q.idx = idx;
  ctx.queueNavigating = true;
  try {
    if (item.kind === 'mv') {
      openStreamViewer({ url: item.video.url, title: item.video.title, isMv: true });
    } else {
      openStreamViewer(item.stream);
    }
  } finally {
    ctx.queueNavigating = false;
  }
}

export function playMyListInViewer(queue) {
  if (!queue?.items?.length) return;
  ctx.listQueue = {
    name: queue.name || 'マイリスト',
    items: queue.items,
    idx: 0,
    repeat: localStorage.getItem(LS_LIST_REPEAT_KEY) === '1',
    collapsed: localStorage.getItem(SV_QUEUE_COLLAPSED_KEY) === '1',
  };
  _svListQueueOpen(Math.max(0, Math.min(queue.idx || 0, queue.items.length - 1)));
}

export function openMusicQueueInViewer(videos, idx = 0, resumeAt = 0) {
  if (!videos?.length) return false;
  const items = videos
    .filter(v => v?.url)
    .map((v, i) => {
      if (v._stream) return { kind: 'stream', key: v._stream.url || `stream:${i}`, stream: v._stream };
      return { kind: 'mv', key: `mv:${youtubeVideoId(v.url) || i}`, video: { ...v, isMv: true } };
    });
  if (!items.length) return false;
  ctx.listQueue = {
    name: '音楽プレイヤーのキュー',
    items,
    idx: Math.max(0, Math.min(idx, items.length - 1)),
    repeat: localStorage.getItem(LS_LIST_REPEAT_KEY) === '1',
    collapsed: localStorage.getItem(SV_QUEUE_COLLAPSED_KEY) === '1',
  };
  const item = ctx.listQueue.items[ctx.listQueue.idx];
  ctx.queueNavigating = true;
  try {
    if (item.kind === 'mv') openStreamViewer({ ...item.video, isMv: true }, resumeAt);
    else openStreamViewer(item.stream, resumeAt);
  } finally {
    ctx.queueNavigating = false;
  }
  return true;
}

/** プレイヤー下に挿入するキューセクションの HTML（キュー非アクティブ時は空文字） */
export function _svQueueSectionHtml() {
  const q = ctx.listQueue;
  if (!q?.items?.length) return '';
  const current = q.items[q.idx];
  const currentTitle = current?.kind === 'mv'
    ? (current.video?.title || '動画')
    : (current?.stream?.title || '配信');
  return `
    <div class="sv-bp-section sv-queue-section${q.collapsed ? ' is-collapsed' : ''}">
      <div class="sv-bp-sh sv-queue-head">${icon('playlist')} ${escapeHtml(q.name)}
        <span class="sv-bp-sh-sub">（${q.idx + 1} / ${q.items.length}）</span>
        <span class="sv-queue-current">${escapeHtml(currentTitle)}</span>
        <button class="sv-queue-toggle" type="button"
          data-svq-action="toggle" aria-expanded="${!q.collapsed}"
          title="${q.collapsed ? 'キューを開く' : 'キューを閉じる'}">${q.collapsed ? '開く' : '閉じる'}</button>
        <button class="sv-queue-repeat${q.repeat ? ' is-on' : ''}" type="button"
          data-svq-action="repeat" aria-pressed="${q.repeat}"
          title="リストリピート（ON: 最後まで再生したら先頭へ戻る）">${icon('repeat')} リピート</button>
      </div>
      <div class="sv-queue-list">
        ${q.items.map((it, i) => {
          const title = it.kind === 'mv' ? (it.video?.title || '動画') : (it.stream?.title || '配信');
          // アイコンは SVG 文字列なので escapeHtml せず、テキスト部分だけエスケープする
          const metaIcon = it.kind === 'mv' ? icon('video') : icon('calendar');
          const metaText = it.kind === 'mv'
            ? '動画'
            : `${fmtDate(it.stream?.date)}　第${it.stream?.index}枠`;
          return `<button class="sv-queue-row${i === q.idx ? ' is-current' : ''}" type="button"
            data-svq-action="jump" data-svq-idx="${i}">
            <span class="sv-queue-num">${i + 1}</span>
            <span class="sv-queue-title">${escapeHtml(title)}</span>
            <span class="sv-queue-meta">${metaIcon} ${escapeHtml(metaText)}</span>
          </button>`;
        }).join('')}
      </div>
    </div>`;
}

/** キューセクション内クリックを処理。処理した場合 true を返す */
export function _svHandleQueueClick(e) {
  const btn = e.target.closest('[data-svq-action]');
  if (!btn || !ctx.listQueue) return false;
  if (btn.dataset.svqAction === 'jump') {
    const i = parseInt(btn.dataset.svqIdx, 10);
    if (!Number.isNaN(i) && i !== ctx.listQueue.idx) _svListQueueOpen(i);
    return true;
  }
  if (btn.dataset.svqAction === 'repeat') {
    ctx.listQueue.repeat = !ctx.listQueue.repeat;
    try { localStorage.setItem(LS_LIST_REPEAT_KEY, ctx.listQueue.repeat ? '1' : '0'); } catch (_) {}
    btn.classList.toggle('is-on', ctx.listQueue.repeat);
    btn.setAttribute('aria-pressed', String(ctx.listQueue.repeat));
    return true;
  }
  if (btn.dataset.svqAction === 'toggle') {
    ctx.listQueue.collapsed = !ctx.listQueue.collapsed;
    try { localStorage.setItem(SV_QUEUE_COLLAPSED_KEY, ctx.listQueue.collapsed ? '1' : '0'); } catch (_) {}
    const section = btn.closest('.sv-queue-section');
    if (section) section.outerHTML = _svQueueSectionHtml();
    _svQueueAfterRender($('#sv-below-player'));
    return true;
  }
  return false;
}

/** キュー描画後の後処理: 現在の行をリスト内スクロールで中央へ（ページはスクロールさせない） */
export function _svQueueAfterRender(el) {
  if (ctx.listQueue?.collapsed) return;
  const listEl = el?.querySelector?.('.sv-queue-list');
  const cur = listEl?.querySelector('.sv-queue-row.is-current');
  if (listEl && cur) listEl.scrollTop = Math.max(0, cur.offsetTop - listEl.clientHeight / 2);
}

/** 連続再生: 現在より1つ古い配信（配列の次のインデックス）を開く */
export function _svPlayNext() {
  const streams = state.data?.streams || [];
  const viewer = $('#stream-viewer');
  const stream = viewer?._currentStream;
  if (!stream) return;
  const idx = streams.findIndex(s => s.channel === stream.channel && s.index === stream.index);
  if (idx < 0 || idx >= streams.length - 1) return;
  openStreamViewer(streams[idx + 1]);
}

export async function _svPlayNextMv(stream) {
  const videos = await _mvFetchVideos();
  const curId = youtubeVideoId(stream?.url);
  if (!curId || !videos.length) return;
  const idx = videos.findIndex(v => youtubeVideoId(v.url) === curId);
  if (idx < 0 || idx >= videos.length - 1) return;
  const next = videos[idx + 1];
  openStreamViewer({ ...next, isMv: true });
}

export async function _svPlayPrevMv(stream) {
  const videos = await _mvFetchVideos();
  const curId = youtubeVideoId(stream?.url);
  if (!curId || !videos.length) return;
  const idx = videos.findIndex(v => youtubeVideoId(v.url) === curId);
  if (idx <= 0) return;
  openStreamViewer({ ...videos[idx - 1], isMv: true });
}

export function _svHandleEnded(viewer) {
  if (!viewer || _svIsDocked(viewer)) return;
  const player = ctx.player || ctx.miniPlayer;
  if (ctx.repeat && player) {
    try { player.seekTo(0, true); player.playVideo(); } catch (_) {}
    return;
  }
  // マイリストキュー再生中 → 次のアイテムへ（リピート ON なら末尾から先頭へ）
  if (ctx.listQueue?.items?.length) {
    const q = ctx.listQueue;
    if (q.idx < q.items.length - 1) _svListQueueOpen(q.idx + 1);
    else if (q.repeat) _svListQueueOpen(0);
    return;
  }
  if (!ctx.autoPlay) return;
  const stream = viewer._currentStream;
  if (stream?.isMv) _svPlayNextMv(stream);
  else _svPlayNext();
}

export function _svStopEndedWatch() {
  if (ctx.endedWatchInterval) {
    clearInterval(ctx.endedWatchInterval);
    ctx.endedWatchInterval = null;
  }
}

export function _svStartEndedWatch(gen, viewer) {
  _svStopEndedWatch();
  let seenEnded = false;
  ctx.endedWatchInterval = setInterval(() => {
    if (gen !== ctx.gen || viewer.hidden || !ctx.player) {
      _svStopEndedWatch();
      return;
    }
    try {
      const st = ctx.player.getPlayerState?.();
      if (st === window.YT?.PlayerState?.ENDED) {
        if (!seenEnded) _svHandleEnded(viewer);
        seenEnded = true;
      } else if (st === window.YT?.PlayerState?.PLAYING) {
        seenEnded = false;
      }
      // 現在再生中の曲インデックスを更新
      const curTime = ctx.player.getCurrentTime?.() ?? 0;
      const stream = viewer._currentStream;
      if (stream?.songs?.length) {
        const ts = _svLoadTs(stream);
        let found = -1;
        for (let i = 0; i < stream.songs.length; i++) {
          if (ts[i] != null && curTime >= ts[i]) found = i;
        }
        if (found !== ctx.curSongIdx) {
          ctx.curSongIdx = found;
          _svHighlightCurrentSong(found);
        }
      }
    } catch (_) {}
  }, 700);
}
export function _svPlayPrev() {
  const streams = state.data?.streams || [];
  const viewer = $('#stream-viewer');
  const stream = viewer?._currentStream;
  if (!stream) return;
  const idx = streams.findIndex(s => s.channel === stream.channel && s.index === stream.index);
  if (idx <= 0) return;
  openStreamViewer(streams[idx - 1]);
}

export async function _mvFetchVideos() {
  if (ctx.mvVideosCache) return ctx.mvVideosCache;
  try {
    const res = await fetch('data/music.json');
    ctx.mvVideosCache = (await res.json())?.videos || [];
  } catch (_) {
    ctx.mvVideosCache = [];
  }
  return ctx.mvVideosCache;
}

/** MV タイトルから曲名部分を推定（「MV⌇曲名/歌い手」「【歌ってみた】曲名 / …」等） */
export function _mvSongTitleGuess(title) {
  let t = String(title || '');
  t = t.replace(/【[^】]*】/g, ' ');               // 【歌ってみた】等の角括弧
  t = t.replace(/^\s*MV[⌇|｜♪♬:：\-\s]*/i, ' ');  // 先頭の MV⌇
  t = t.split(/[\/／|｜]/)[0];                     // 区切り以降（歌い手名など）を捨てる
  t = t.replace(/歌ってみた|covered?\s*(by.*)?$/gi, ' ');
  return t.trim();
}
