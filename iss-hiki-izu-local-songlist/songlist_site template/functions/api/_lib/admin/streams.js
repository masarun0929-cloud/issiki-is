/** 歌枠の登録・一覧・編集・削除と、曲ごとの開始時刻 */
import { normalize, splitSongLine, select, selectOne, execute, todayIso } from './common.js';
import { buildSongMaps, resolveExistingSong, upsertSong } from './songs.js';

export async function previewStream(env, input) {
  const maps = await buildSongMaps(env);
  const lines = String(input.songsText || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return lines.map((line, index) => {
    const parsed = splitSongLine(line);
    const resolved = resolveExistingSong(parsed, maps);
    return {
      position: index + 1,
      raw: parsed.raw,
      title: parsed.title,
      artist: parsed.artist,
      key: resolved.key,
      match: resolved.match,
      songId: resolved.song?.id || null,
      existingTitle: resolved.song?.title || '',
      existingArtist: resolved.song?.artist || '',
      displayKey: parsed.displayKey || resolved.song?.display_key || '',
      genre: parsed.genre || resolved.song?.genre || '',
    };
  });
}

export async function nextSourceIndex(env, channelId) {
  const row = await selectOne(env, 'SELECT COALESCE(MAX(source_index), 0) + 1 AS next_index FROM streams WHERE channel_id = ?', [channelId]);
  return row?.next_index || 1;
}

export async function addStream(env, input) {
  const channel = await selectOne(env, 'SELECT id, code, name FROM channels WHERE code = ?', [input.channelCode]);
  if (!channel) throw new Error(`Unknown channel: ${input.channelCode}`);
  const streamedOn = normalize(input.streamedOn);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(streamedOn)) throw new Error('配信日は YYYY-MM-DD で入力してください');
  const lines = String(input.songsText || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) throw new Error('曲リストが空です');

  const url = normalize(input.url);
  const title = normalize(input.title);
  const urlKey = url || `${channel.code}:${streamedOn}:${title}`;
  const sourceIndex = Number(input.sourceIndex) || await nextSourceIndex(env, channel.id);
  const now = todayIso();
  let stream = await selectOne(env, 'SELECT id FROM streams WHERE channel_id = ? AND streamed_on = ? AND url_key = ?', [
    channel.id,
    streamedOn,
    urlKey,
  ]);

  if (stream) {
    const oldRows = await select(env, 'SELECT song_id FROM stream_songs WHERE stream_id = ? AND song_id IS NOT NULL', [stream.id]);
    for (const oldRow of oldRows) {
      await execute(env, `
        UPDATE song_channel_stats
        SET sing_count = CASE WHEN sing_count > 0 THEN sing_count - 1 ELSE 0 END,
            updated_at = ?
        WHERE song_id = ? AND channel_id = ?
      `, [now, oldRow.song_id, channel.id]);
    }
    await execute(env, 'UPDATE streams SET source_index = ?, title = ?, url = ?, song_count = ? WHERE id = ?', [
      sourceIndex,
      title,
      url,
      lines.length,
      stream.id,
    ]);
    await execute(env, 'DELETE FROM stream_songs WHERE stream_id = ?', [stream.id]);
  } else {
    const meta = await execute(env, `
      INSERT INTO streams (channel_id, source_index, streamed_on, title, url, song_count, created_at, url_key)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [channel.id, sourceIndex, streamedOn, title, url, lines.length, now, urlKey]);
    stream = { id: meta.last_row_id };
  }

  const insertedSongs = [];
  for (let index = 0; index < lines.length; index += 1) {
    const parsed = splitSongLine(lines[index]);
    const song = await upsertSong(env, parsed.title, parsed.artist, parsed);
    await execute(env, `
      INSERT INTO stream_songs (stream_id, song_id, position, raw_text, title_snapshot, artist_snapshot, song_key_snapshot, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [stream.id, song.id, index + 1, parsed.raw, parsed.title, parsed.artist, song.key, now]);
    await execute(env, `
      INSERT INTO song_channel_stats (song_id, channel_id, sing_count, source_index, created_at, updated_at)
      VALUES (?, ?, 1, NULL, ?, ?)
      ON CONFLICT(song_id, channel_id) DO UPDATE SET
        sing_count = sing_count + 1,
        updated_at = excluded.updated_at
    `, [song.id, channel.id, now, now]);
    insertedSongs.push({ position: index + 1, title: parsed.title, artist: parsed.artist, created: song.created });
  }

  return { streamId: stream.id, channel: channel.code, streamedOn, songCount: insertedSongs.length, songs: insertedSongs };
}

// ─── 曲ごとの開始時刻（community_timestamps） ──────────────────────────────

export async function ensureTimestampsSchema(env) {
  await execute(env, `
    CREATE TABLE IF NOT EXISTS community_timestamps (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_code    TEXT    NOT NULL,
      stream_index    INTEGER NOT NULL,
      song_index      INTEGER NOT NULL,
      time_seconds    INTEGER NOT NULL,
      status          TEXT    NOT NULL DEFAULT 'pending',
      submitter_note  TEXT,
      created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
      reviewed_at     TEXT,
      reviewer_note   TEXT
    )
  `);
  await execute(env, 'CREATE INDEX IF NOT EXISTS idx_ct_lookup ON community_timestamps (channel_code, stream_index, status)');
  await execute(env, 'CREATE INDEX IF NOT EXISTS idx_ct_status_created ON community_timestamps (status, created_at DESC)');
}

/** 歌枠の一覧（新しい順）。タイムスタンプの入力状況も返す */
export async function listStreams(env, request) {
  await ensureTimestampsSchema(env);
  const url = new URL(request.url);
  const channelCode = normalize(url.searchParams.get('channel') || '');
  const limit = Math.max(1, Math.min(300, Number(url.searchParams.get('limit')) || 120));
  const params = [];
  let where = '';
  if (channelCode) { where = 'WHERE c.code = ?'; params.push(channelCode); }
  params.push(limit);
  const rows = await select(env, `
    SELECT s.id, s.source_index AS source_index, s.streamed_on, s.title, s.url, s.song_count, c.code AS channel_code,
           (SELECT COUNT(*) FROM community_timestamps t
             WHERE t.channel_code = c.code AND t.stream_index = s.source_index AND t.status = 'approved') AS ts_count
    FROM streams s
    JOIN channels c ON c.id = s.channel_id
    ${where}
    ORDER BY s.streamed_on DESC, s.source_index DESC
    LIMIT ?
  `, params);
  return {
    streams: rows.map((row) => ({
      id: row.id,
      channelCode: row.channel_code,
      sourceIndex: row.source_index || 0,
      streamedOn: row.streamed_on,
      title: row.title || '',
      url: row.url || '',
      songCount: row.song_count || 0,
      timestampCount: row.ts_count || 0,
    })),
  };
}

/** 1つの歌枠のセットリスト（position 昇順）と、登録済みの開始時刻 */
export async function getStreamSetlist(env, channelCode, sourceIndex) {
  await ensureTimestampsSchema(env);
  const stream = await selectOne(env, `
    SELECT s.id, s.source_index, s.streamed_on, s.title, s.url
    FROM streams s JOIN channels c ON c.id = s.channel_id
    WHERE c.code = ? AND s.source_index = ?
  `, [channelCode, sourceIndex]);
  if (!stream) {
    const error = new Error('歌枠が見つかりません');
    error.status = 404;
    throw error;
  }
  const rows = await select(env, `
    SELECT ss.position, ss.title_snapshot, ss.artist_snapshot, ss.song_key_snapshot,
           sg.title AS song_title, a.name AS artist_name
    FROM stream_songs ss
    LEFT JOIN songs sg ON sg.id = ss.song_id
    LEFT JOIN artists a ON a.id = sg.artist_id
    WHERE ss.stream_id = ?
    ORDER BY ss.position ASC, ss.id ASC
  `, [stream.id]);
  const existing = await select(env, `
    SELECT song_index, time_seconds FROM community_timestamps
    WHERE channel_code = ? AND stream_index = ? AND status = 'approved'
    ORDER BY song_index ASC
  `, [channelCode, sourceIndex]);
  const byIndex = new Map(existing.map((row) => [row.song_index, row.time_seconds]));

  return {
    stream: {
      channelCode,
      sourceIndex: stream.source_index || 0,
      streamedOn: stream.streamed_on,
      title: stream.title || '',
      url: stream.url || '',
    },
    // songIndex は position 昇順の 0 始まり。静的データ生成と同じ規則にする
    songs: rows.map((row, index) => ({
      songIndex: index,
      title: normalize(row.song_title || row.title_snapshot),
      artist: normalize(row.artist_name || row.artist_snapshot),
      key: row.song_key_snapshot,
      currentSeconds: byIndex.has(index) ? byIndex.get(index) : null,
    })),
  };
}

// ─── 歌枠の編集・削除 ─────────────────────────────────────────────────────

/** 編集対象の歌枠と、テキストエリア用のセトリ文字列を返す */
export async function getStreamForEdit(env, streamId) {
  const stream = await selectOne(env, `
    SELECT s.id, s.source_index, s.streamed_on, s.title, s.url, s.song_count, c.code AS channel_code
    FROM streams s JOIN channels c ON c.id = s.channel_id
    WHERE s.id = ?
  `, [streamId]);
  if (!stream) {
    const error = new Error('歌枠が見つかりません');
    error.status = 404;
    throw error;
  }
  const rows = await select(env, `
    SELECT position, raw_text, title_snapshot, artist_snapshot
    FROM stream_songs WHERE stream_id = ?
    ORDER BY position ASC, id ASC
  `, [streamId]);
  // 登録時の生テキストがあればそれを使う（キーやジャンルの指定を保つため）
  const songsText = rows
    .map((row) => row.raw_text || [row.title_snapshot, row.artist_snapshot].filter(Boolean).join(' / '))
    .join('\n');
  return {
    stream: {
      id: stream.id,
      channelCode: stream.channel_code,
      sourceIndex: stream.source_index,
      streamedOn: stream.streamed_on,
      title: stream.title || '',
      url: stream.url || '',
      songCount: stream.song_count || 0,
    },
    songsText,
  };
}

/** 配信日・タイトル・URL・枠番号を更新する */
export async function updateStreamInfo(env, streamId, input) {
  const current = await selectOne(env, `
    SELECT s.id, s.source_index, s.streamed_on, s.channel_id, c.code AS channel_code
    FROM streams s JOIN channels c ON c.id = s.channel_id
    WHERE s.id = ?
  `, [streamId]);
  if (!current) {
    const error = new Error('歌枠が見つかりません');
    error.status = 404;
    throw error;
  }

  const streamedOn = normalize(input.streamedOn);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(streamedOn)) throw new Error('配信日は YYYY-MM-DD で入力してください');
  const title = normalize(input.title);
  const url = normalize(input.url);
  const sourceIndex = input.sourceIndex == null || input.sourceIndex === ''
    ? current.source_index
    : Number(input.sourceIndex);
  if (!Number.isInteger(sourceIndex) || sourceIndex <= 0) throw new Error('枠番号は1以上の整数で入力してください');

  if (sourceIndex !== current.source_index) {
    const clash = await selectOne(env, 'SELECT id FROM streams WHERE channel_id = ? AND source_index = ? AND id <> ?', [
      current.channel_id, sourceIndex, streamId,
    ]);
    if (clash) throw new Error(`枠番号 ${sourceIndex} は既に使われています`);
  }

  // url_key は「同じ配信の重複登録」を判定するキー。情報を変えたら合わせて作り直す
  const urlKey = url || `${current.channel_code}:${streamedOn}:${title}`;
  await execute(env, 'UPDATE streams SET streamed_on = ?, title = ?, url = ?, source_index = ?, url_key = ? WHERE id = ?', [
    streamedOn, title, url, sourceIndex, urlKey, streamId,
  ]);

  // 枠番号を変えるとタイムスタンプの紐付け先がずれるので一緒に移す
  if (sourceIndex !== current.source_index) {
    await ensureTimestampsSchema(env);
    await execute(env, 'UPDATE community_timestamps SET stream_index = ? WHERE channel_code = ? AND stream_index = ?', [
      sourceIndex, current.channel_code, current.source_index,
    ]);
  }
  return { ok: true, id: streamId, sourceIndex, movedTimestamps: sourceIndex !== current.source_index };
}

/** セットリストを丸ごと置き換える（曲順の入れ替え・追加・削除） */
export async function replaceSetlist(env, streamId, input) {
  const stream = await selectOne(env, `
    SELECT s.id, s.channel_id, s.source_index, c.code AS channel_code
    FROM streams s JOIN channels c ON c.id = s.channel_id
    WHERE s.id = ?
  `, [streamId]);
  if (!stream) {
    const error = new Error('歌枠が見つかりません');
    error.status = 404;
    throw error;
  }
  const lines = String(input.songsText || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) throw new Error('曲リストが空です');

  const now = todayIso();
  // 旧セトリぶんの歌唱回数を戻してから入れ直す（addStream の再登録と同じ手順）
  const oldRows = await select(env, 'SELECT song_id FROM stream_songs WHERE stream_id = ? AND song_id IS NOT NULL', [streamId]);
  for (const row of oldRows) {
    await execute(env, `
      UPDATE song_channel_stats
      SET sing_count = CASE WHEN sing_count > 0 THEN sing_count - 1 ELSE 0 END, updated_at = ?
      WHERE song_id = ? AND channel_id = ?
    `, [now, row.song_id, stream.channel_id]);
  }
  await execute(env, 'DELETE FROM stream_songs WHERE stream_id = ?', [streamId]);

  for (let index = 0; index < lines.length; index += 1) {
    const parsed = splitSongLine(lines[index]);
    const song = await upsertSong(env, parsed.title, parsed.artist, parsed);
    await execute(env, `
      INSERT INTO stream_songs (stream_id, song_id, position, raw_text, title_snapshot, artist_snapshot, song_key_snapshot, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [streamId, song.id, index + 1, parsed.raw, parsed.title, parsed.artist, song.key, now]);
    await execute(env, `
      INSERT INTO song_channel_stats (song_id, channel_id, sing_count, source_index, created_at, updated_at)
      VALUES (?, ?, 1, NULL, ?, ?)
      ON CONFLICT(song_id, channel_id) DO UPDATE SET
        sing_count = sing_count + 1, updated_at = excluded.updated_at
    `, [song.id, stream.channel_id, now, now]);
  }
  await execute(env, 'UPDATE streams SET song_count = ? WHERE id = ?', [lines.length, streamId]);

  // 曲順が変わると開始時刻の songIndex がずれるので、この枠の時刻は破棄する
  await ensureTimestampsSchema(env);
  const dropped = await select(env, `
    SELECT COUNT(*) AS n FROM community_timestamps
    WHERE channel_code = ? AND stream_index = ? AND status = 'approved'
  `, [stream.channel_code, stream.source_index]);
  await execute(env, `
    DELETE FROM community_timestamps
    WHERE channel_code = ? AND stream_index = ? AND status = 'approved'
  `, [stream.channel_code, stream.source_index]);

  return { ok: true, id: streamId, songCount: lines.length, droppedTimestamps: dropped[0]?.n || 0 };
}

/** 歌枠を削除する。歌唱回数を戻し、この枠の開始時刻も消す */
export async function deleteStream(env, streamId) {
  const stream = await selectOne(env, `
    SELECT s.id, s.channel_id, s.source_index, s.title, c.code AS channel_code
    FROM streams s JOIN channels c ON c.id = s.channel_id
    WHERE s.id = ?
  `, [streamId]);
  if (!stream) {
    const error = new Error('歌枠が見つかりません');
    error.status = 404;
    throw error;
  }
  const now = todayIso();
  const rows = await select(env, 'SELECT song_id FROM stream_songs WHERE stream_id = ? AND song_id IS NOT NULL', [streamId]);
  for (const row of rows) {
    await execute(env, `
      UPDATE song_channel_stats
      SET sing_count = CASE WHEN sing_count > 0 THEN sing_count - 1 ELSE 0 END, updated_at = ?
      WHERE song_id = ? AND channel_id = ?
    `, [now, row.song_id, stream.channel_id]);
  }
  await execute(env, 'DELETE FROM stream_songs WHERE stream_id = ?', [streamId]);
  await execute(env, 'DELETE FROM streams WHERE id = ?', [streamId]);

  await ensureTimestampsSchema(env);
  await execute(env, 'DELETE FROM community_timestamps WHERE channel_code = ? AND stream_index = ?', [
    stream.channel_code, stream.source_index,
  ]);
  return { ok: true, id: streamId, title: stream.title || '', removedSongs: rows.length };
}

/** 1つの歌枠の承認済み時刻をまとめて置き換える。ユーザー投稿(pending)は消さない */
export async function saveTimestamps(env, input) {
  await ensureTimestampsSchema(env);
  const channelCode = normalize(input.channelCode);
  const streamIndex = Number(input.streamIndex);
  if (!channelCode) throw new Error('チャンネルを指定してください');
  if (!Number.isInteger(streamIndex) || streamIndex <= 0) throw new Error('枠番号が不正です');

  const items = Array.isArray(input.items) ? input.items : [];
  const cleaned = [];
  for (const item of items) {
    const songIndex = Number(item.songIndex);
    const seconds = Number(item.timeSeconds);
    if (!Number.isInteger(songIndex) || songIndex < 0) continue;
    if (!Number.isFinite(seconds) || seconds < 0) continue;
    cleaned.push({ songIndex, seconds: Math.floor(seconds), note: normalize(item.note || '').slice(0, 40) });
  }

  await execute(env, `
    DELETE FROM community_timestamps
    WHERE channel_code = ? AND stream_index = ? AND status = 'approved'
  `, [channelCode, streamIndex]);

  const reviewedAt = new Date().toISOString();
  for (const item of cleaned) {
    await execute(env, `
      INSERT INTO community_timestamps
        (channel_code, stream_index, song_index, time_seconds, status, reviewed_at, reviewer_note)
      VALUES (?, ?, ?, ?, 'approved', ?, ?)
    `, [channelCode, streamIndex, item.songIndex, item.seconds, reviewedAt, item.note || '管理画面']);
  }
  return { ok: true, channelCode, streamIndex, saved: cleaned.length };
}
