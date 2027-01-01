/** 曲・アーティストの登録と検索、キー参照CSVの取り込み */
import {
  normalize, normalizedKey, cleanMetadata, cleanDisplayKey, songKey, todayIso,
  select, selectOne, execute, csvObjects, fixedIntegratedRows, spreadsheetCsvUrl,
} from './common.js';

export async function buildSongMaps(env) {
  const rows = await select(env, `
    SELECT songs.id, songs.title, songs.normalized_title, songs.song_key, songs.display_key, songs.genre, artists.name AS artist
    FROM songs
    LEFT JOIN artists ON artists.id = songs.artist_id
    ORDER BY songs.id ASC
  `);
  const byKey = new Map();
  const byTitle = new Map();
  for (const row of rows) {
    byKey.set(row.song_key, row);
    if (!byTitle.has(row.normalized_title)) byTitle.set(row.normalized_title, []);
    byTitle.get(row.normalized_title).push(row);
  }
  return { byKey, byTitle };
}

export function resolveExistingSong(parsed, maps) {
  const key = songKey(parsed.title, parsed.artist);
  const exact = maps.byKey.get(key);
  if (exact) return { key, song: exact, match: 'exact' };
  const titleMatches = maps.byTitle.get(normalizedKey(parsed.title)) || [];
  if (titleMatches.length === 1) return { key, song: titleMatches[0], match: 'title' };
  return { key, song: null, match: titleMatches.length > 1 ? 'ambiguous' : 'new' };
}

export async function upsertArtist(env, name) {
  const artistName = normalize(name || '(不明)') || '(不明)';
  const normalizedName = normalizedKey(artistName);
  const existing = await selectOne(env, 'SELECT id FROM artists WHERE normalized_name = ?', [normalizedName]);
  if (existing) return existing.id;
  const meta = await execute(env, 'INSERT INTO artists (name, normalized_name, created_at) VALUES (?, ?, ?)', [
    artistName,
    normalizedName,
    todayIso(),
  ]);
  return meta.last_row_id;
}

export async function updateSongMetadata(env, songId, displayKey, genre) {
  await execute(env, `
    UPDATE songs
    SET display_key = COALESCE(NULLIF(?, ''), display_key),
        genre = COALESCE(NULLIF(?, ''), genre)
    WHERE id = ?
  `, [normalize(displayKey), normalize(genre), songId]);
}

export async function upsertSong(env, title, artist, metadata = {}) {
  const cleanTitle = normalize(title);
  const cleanArtist = normalize(artist || '(不明)') || '(不明)';
  const key = songKey(cleanTitle, cleanArtist === '(不明)' ? '' : cleanArtist);
  const existing = await selectOne(env, 'SELECT id FROM songs WHERE song_key = ?', [key]);
  if (existing) {
    await updateSongMetadata(env, existing.id, metadata.displayKey, metadata.genre);
    return { id: existing.id, key, created: false };
  }
  const artistId = await upsertArtist(env, cleanArtist);
  const meta = await execute(env, `
    INSERT INTO songs (title, normalized_title, artist_id, song_key, display_key, genre, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `, [cleanTitle, normalizedKey(cleanTitle), artistId, key, normalize(metadata.displayKey), normalize(metadata.genre), todayIso()]);
  return { id: meta.last_row_id, key, created: true };
}

export async function searchSongs(env, query) {
  const q = `%${normalize(query.q || '')}%`;
  return select(env, `
    SELECT songs.id, songs.title, artists.name AS artist, songs.display_key, songs.genre
    FROM songs
    LEFT JOIN artists ON artists.id = songs.artist_id
    WHERE songs.title LIKE ? OR artists.name LIKE ? OR songs.display_key LIKE ? OR songs.genre LIKE ?
    ORDER BY songs.title ASC
    LIMIT 80
  `, [q, q, q, q]);
}

export async function saveSongMetadata(env, input) {
  const songId = Number(input.songId);
  if (!songId) throw new Error('songId is required');
  await execute(env, 'UPDATE songs SET display_key = ?, genre = ? WHERE id = ?', [
    normalize(input.displayKey),
    normalize(input.genre),
    songId,
  ]);
  return { ok: true };
}

export function pickColumn(columns, candidates) {
  const normalized = columns.map((name) => ({ name, key: normalizedKey(name).replace(/[\s_-]/g, '') }));
  for (const candidate of candidates) {
    const key = normalizedKey(candidate).replace(/[\s_-]/g, '');
    const found = normalized.find((column) => column.key === key);
    if (found) return found.name;
  }
  for (const candidate of candidates) {
    const key = normalizedKey(candidate).replace(/[\s_-]/g, '');
    const found = normalized.find((column) => column.key.includes(key));
    if (found) return found.name;
  }
  return null;
}

export async function importKeyReferenceCsv(env, input) {
  const csvText = String(input.csvText || '');
  const rows = csvObjects(csvText);
  if (!rows.length) throw new Error('CSVが空です');
  const names = Object.keys(rows[0]);
  const titleCol = pickColumn(names, ['title', 'song_title', '曲名', '楽曲名']);
  const artistCol = pickColumn(names, ['artist', 'artist_name', '歌手', 'アーティスト']);
  const keyCol = pickColumn(names, ['キー', 'display_key', 'key', 'song_key_text']);
  const genreCol = pickColumn(names, ['genre', 'ジャンル']);
  const fixedRows = !titleCol || (!keyCol && !genreCol) ? fixedIntegratedRows(csvText) : [];
  if ((!titleCol || (!keyCol && !genreCol)) && !fixedRows.length) throw new Error(`CSVの列を判定できません: ${names.join(', ')}`);
  let updated = 0;
  let skipped = 0;
  const sourceRows = fixedRows.length ? fixedRows : rows.map((row) => ({
    title: row[titleCol],
    artist: artistCol ? row[artistCol] : '',
    displayKey: keyCol ? row[keyCol] : '',
    genre: genreCol ? row[genreCol] : '',
  }));
  for (const row of sourceRows) {
    const title = normalize(row.title);
    const artist = normalize(row.artist);
    const displayKey = cleanDisplayKey(row.displayKey);
    const genre = cleanMetadata(row.genre);
    if (!title || (!displayKey && !genre)) {
      skipped += 1;
      continue;
    }
    const exactKey = songKey(title, artist);
    let song = artist ? await selectOne(env, 'SELECT id FROM songs WHERE song_key = ?', [exactKey]) : null;
    if (!song) {
      const matches = await select(env, 'SELECT id FROM songs WHERE normalized_title = ?', [normalizedKey(title)]);
      song = matches.length === 1 ? matches[0] : null;
    }
    if (!song) {
      skipped += 1;
      continue;
    }
    await updateSongMetadata(env, song.id, displayKey, genre);
    updated += 1;
  }
  return {
    updated,
    skipped,
    detectedColumns: fixedRows.length ? { title: 'T', artist: 'U', key: 'V', genre: 'X' } : { title: titleCol, artist: artistCol, key: keyCol, genre: genreCol },
  };
}

export async function syncKeyReferenceUrl(env, input) {
  const url = spreadsheetCsvUrl(input.url || env.KEY_REFERENCE_CSV_URL || '');
  if (!url) throw new Error('Spreadsheet URL or KEY_REFERENCE_CSV_URL is required');
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Spreadsheet CSV fetch failed: HTTP ${response.status}`);
  return importKeyReferenceCsv(env, { csvText: await response.text() });
}
