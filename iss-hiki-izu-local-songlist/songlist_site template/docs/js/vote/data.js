import { API, $, norm, state } from './common.js';
export async function loadSongs() {
  const res = await fetch('/data/songs.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('曲データを読み込めませんでした');
  const data = await res.json();
  // チャンネルが複数あっても全部まとめて対象にする（同じ曲は key で1つにまとめる）
  const merged = new Map();
  for (const list of Object.values(data.channels || {})) {
    for (const song of list || []) {
      if (!song?.key || !song?.title) continue;
      const prev = merged.get(song.key);
      if (!prev || (song.count || 0) > (prev.count || 0)) merged.set(song.key, song);
    }
  }
  state.songs = [...merged.values()].map((song) => ({
    key: song.key,
    title: song.title,
    artist: song.artist || '',
    count: song.count || 0,
    lastSung: song.lastSung || '',
    haystack: `${norm(song.title)} ${norm(song.artist)}`,
  }));
}

export async function loadStatus() {
  try {
    const res = await fetch(`${API}/status`, { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function loadLiveResults() {
  try {
    const res = await fetch(`${API}/live-results`, { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function loadMyBallot() {
  try {
    const res = await fetch(`${API}/mine`, { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/* ---------------- 表示 ---------------- */

/** 2026/12/30 20:00 のような表記にする */
