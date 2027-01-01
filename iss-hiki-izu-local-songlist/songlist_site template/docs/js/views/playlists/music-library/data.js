import { $ } from '../../../utils.js';
import { mvBadge } from './api.js';
import { _currentMusicQuery } from './render.js';
import { ctx, MUSIC_CACHE_KEY } from './state.js';

/* ── データ取得・キャッシュ ─────────────────────────────────────────────── */

export function _readMusicVideoCache() {
  try {
    const json = JSON.parse(localStorage.getItem(MUSIC_CACHE_KEY) || 'null');
    return Array.isArray(json?.videos) ? json.videos : [];
  } catch (_) {
    return [];
  }
}

export function _writeMusicVideoCache(videos) {
  try {
    localStorage.setItem(MUSIC_CACHE_KEY, JSON.stringify({ videos, cachedAt: Date.now() }));
  } catch (_) {}
}

export async function _fetchMusicVideos() {
  if (ctx.musicLoadPromise) return ctx.musicLoadPromise;
  ctx.musicLoadPromise = fetch('/data/music.json', { cache: 'no-store' })
    .then(res => res.ok ? res.json() : Promise.reject(new Error(`music.json ${res.status}`)))
    .then(json => {
      const videos = Array.isArray(json?.videos) ? json.videos : [];
      _writeMusicVideoCache(videos);
      return videos;
    })
    .catch(() => ctx.musicVideos || _readMusicVideoCache());
  return ctx.musicLoadPromise;
}

/* ── 検索 ──────────────────────────────────────────────────────────────── */

export function _normMusicSearch(text) {
  return String(text || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[！-～]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/[‐-‒–—―ー]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function _musicSearchTokens(query) {
  return _normMusicSearch(query)
    .split(/[\/／|｜\s]+/)
    .map(s => s.trim())
    .filter(Boolean);
}

export function _musicSearchText(video) {
  const title = video.title || '';
  const slashParts = title.split(/[\/／|｜]/).map(s => s.trim()).filter(Boolean);
  const typeLabel = mvBadge(video).label;
  return _normMusicSearch([
    title,
    ...slashParts,
    video.originalArtist,
    video.character,
    video.type,
    typeLabel,
  ].filter(Boolean).join(' '));
}

export function _filterMusicVideos(videos) {
  const tokens = _musicSearchTokens(_currentMusicQuery());
  const indexed = videos.map((v, i) => ({ v, i }));
  if (!tokens.length) return indexed;
  return indexed.filter(({ v }) => {
    const haystack = _musicSearchText(v);
    return tokens.every(token => haystack.includes(token));
  });
}

export function _musicDateText(video) {
  return video.publishedAt ? String(video.publishedAt).replaceAll('-', '/') : '公開日未登録';
}
