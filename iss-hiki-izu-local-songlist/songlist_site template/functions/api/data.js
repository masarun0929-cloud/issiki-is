import {
  DEFAULT_ORIGINAL_GENRE_KEYWORDS, originalGenreKeywords, buildDataset, mergeChannels, buildLives,
} from './_lib/data-domain.js';

const CACHE_SECONDS = 60;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': `public, max-age=${CACHE_SECONDS}`,
    },
  });
}

async function d1Select(env, table, orderBy) {
  const result = await env.DB.prepare(`SELECT * FROM ${table} ORDER BY ${orderBy}`).all();
  return result.results || [];
}

export async function onRequestGet({ env }) {
  try {
    if (!env.DB) {
      return json({ error: 'D1 binding DB is missing' }, 500);
    }
    const [channels, artists, songs, streams, streamSongs, songChannelStats, liveEvents, liveEventSongs] = await Promise.all([
      d1Select(env, 'channels', 'sort_order ASC, id ASC'),
      d1Select(env, 'artists', 'id ASC'),
      d1Select(env, 'songs', 'id ASC'),
      d1Select(env, 'streams', 'channel_id ASC, streamed_on DESC, id ASC'),
      d1Select(env, 'stream_songs', 'stream_id ASC, position ASC, id ASC'),
      d1Select(env, 'song_channel_stats', 'channel_id ASC, song_id ASC'),
      d1Select(env, 'live_events', 'performed_on DESC, id ASC').catch(() => []),
      d1Select(env, 'live_event_songs', 'live_event_id ASC, position ASC, id ASC').catch(() => []),
    ]);
    const tables = {
      artists,
      songs,
      streams,
      stream_songs: streamSongs,
      song_channel_stats: songChannelStats,
      live_events: liveEvents,
      live_event_songs: liveEventSongs,
    };
    const originalKeywords = originalGenreKeywords(env);
    const genreKeywords = originalKeywords.length ? originalKeywords : DEFAULT_ORIGINAL_GENRE_KEYWORDS;
    const channelDatasets = {};
    for (const channel of channels) {
      channelDatasets[channel.code] = buildDataset(channel, tables, genreKeywords);
    }
    const liveData = buildLives(tables);
    return json({
      channels: channelDatasets,
      combined: mergeChannels(Object.values(channelDatasets)),
      liveStats: liveData.stats,
      lives: liveData.lives,
    });
  } catch (error) {
    return json({ error: error.message || String(error) }, 500);
  }
}
