/** 操作画面の小さな純粋関数（検索・曲の追加・並び） */

export const fold = v => String(v ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

export const sizeOf = d => (d?.width ? `幅 ${d.width}・高さ ${d.height}` : '');

/**
 * サイトの曲を、セトリの1曲にする。
 * アーティスト名がない行は、同名の曲が1つだけのときに限ってDBの曲とみなす。
 */
export function makeItem(song, songs, id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`) {
  const title = fold(song.title);
  const artist = fold(song.artist);
  const same = songs.filter(x => fold(x.title) === title && (!artist || fold(x.artist) === artist));
  const known = same.length === 1 ? same[0] : null;
  return {
    id,
    title: song.title,
    artist: song.artist || known?.artist || '',
    count: known ? known.count : null,
    at: null,
  };
}

/** 検索欄の文字に合う曲を、曲名の先頭一致 → 歌唱回数の多い順に返す */
export function searchHits(songs, raw, limit = 6) {
  const q = fold(raw);
  if (!q) return [];
  return songs.filter(s => s.find.includes(q))
    .sort((a, b) => fold(b.title).startsWith(q) - fold(a.title).startsWith(q) || b.count - a.count)
    .slice(0, limit);
}

/** すでにセトリに入っている曲か（曲名・アーティスト名で照合） */
export function isInSetlist(state, song) {
  return state.items.some(it => fold(it.title) === fold(song.title) && fold(it.artist) === fold(song.artist));
}
