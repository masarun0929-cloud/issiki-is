/** リアルライブ情報の登録 */
import { normalize, splitSongLine, selectOne, execute, todayIso } from './common.js';
import { buildSongMaps, resolveExistingSong, upsertSong } from './songs.js';

export async function nextLiveSourceIndex(env) {
  const row = await selectOne(env, 'SELECT COALESCE(MAX(source_index), 0) + 1 AS next_index FROM live_events');
  return row?.next_index || 1;
}

export async function addLiveEvent(env, input) {
  const performedOn = normalize(input.performedOn);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(performedOn)) throw new Error('ライブ日は YYYY-MM-DD で入力してください');
  const title = normalize(input.title);
  if (!title) throw new Error('ライブ名称を入力してください');

  const lines = String(input.songsText || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const sourceIndex = Number(input.sourceIndex) || await nextLiveSourceIndex(env);
  const now = todayIso();
  const maps = await buildSongMaps(env);

  let live = await selectOne(env, 'SELECT id FROM live_events WHERE performed_on = ? AND title = ?', [performedOn, title]);
  if (live) {
    await execute(env, 'UPDATE live_events SET source_index = ?, song_count = ? WHERE id = ?', [sourceIndex, lines.length, live.id]);
    await execute(env, 'DELETE FROM live_event_songs WHERE live_event_id = ?', [live.id]);
  } else {
    const meta = await execute(env, `
      INSERT INTO live_events (source_index, performed_on, title, song_count, created_at)
      VALUES (?, ?, ?, ?, ?)
    `, [sourceIndex, performedOn, title, lines.length, now]);
    live = { id: meta.last_row_id };
  }

  const songs = [];
  for (let index = 0; index < lines.length; index += 1) {
    const parsed = splitSongLine(lines[index]);
    const resolved = resolveExistingSong(parsed, maps);
    let songId = resolved.song?.id || null;
    let key = resolved.song?.song_key || resolved.key;
    let titleSnapshot = resolved.song?.title || parsed.title;
    let artistSnapshot = resolved.song?.artist || parsed.artist;
    if (!songId) {
      const song = await upsertSong(env, parsed.title, parsed.artist, parsed);
      songId = song.id;
      key = song.key;
      titleSnapshot = parsed.title;
      artistSnapshot = parsed.artist;
    }
    await execute(env, `
      INSERT INTO live_event_songs (live_event_id, song_id, position, raw_text, title_snapshot, artist_snapshot, song_key_snapshot, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [live.id, songId, index + 1, parsed.raw, titleSnapshot, artistSnapshot, key, now]);
    songs.push({ position: index + 1, title: titleSnapshot, artist: artistSnapshot });
  }

  return { liveId: live.id, performedOn, title, songCount: songs.length, songs };
}
