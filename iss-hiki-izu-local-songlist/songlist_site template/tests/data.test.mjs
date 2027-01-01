/**
 * /api/data のテスト。D1 の代わりに node:sqlite のインメモリ DB を使い、
 * d1/schema.sql をそのまま流し込んで集計結果を確かめる。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createD1 } from './helpers/d1.mjs';
import { onRequestGet } from '../functions/api/data.js';

const schema = readFileSync(new URL('../d1/schema.sql', import.meta.url), 'utf8');

async function seededEnv() {
  const DB = createD1();
  await DB.exec(schema);
  await DB.prepare("INSERT INTO artists (id, name, normalized_name) VALUES (1, 'YOASOBI', 'yoasobi'), (2, '黒うさP', '黒うさp')").run();
  await DB.prepare(`
    INSERT INTO songs (id, title, normalized_title, artist_id, song_key, display_key, genre)
    VALUES (1, '夜に駆ける', '夜に駆ける', 1, '夜に駆ける__yoasobi', '', ''),
           (2, '千本桜', '千本桜', 2, '千本桜__黒うさp', '+2', '')
  `).run();
  await DB.prepare(`
    INSERT INTO streams (id, channel_id, source_index, streamed_on, title, url, url_key, song_count)
    VALUES (1, 1, 1, '2026-05-03', '五月の歌枠', 'https://example.test/live/1', 'k1', 2)
  `).run();
  await DB.prepare(`
    INSERT INTO stream_songs (stream_id, song_id, position, title_snapshot, artist_snapshot, song_key_snapshot)
    VALUES (1, 1, 0, '夜に駆ける', 'YOASOBI', '夜に駆ける__yoasobi'),
           (1, 2, 1, '千本桜', '黒うさP', '千本桜__黒うさp')
  `).run();
  await DB.prepare(`
    INSERT INTO song_channel_stats (song_id, channel_id, sing_count, source_index)
    VALUES (1, 1, 5, 1), (2, 1, 2, 2)
  `).run();
  await DB.prepare(`
    INSERT INTO live_events (id, source_index, performed_on, title, song_count)
    VALUES (1, 1, '2026-06-01', 'リアルライブ', 1)
  `).run();
  await DB.prepare(`
    INSERT INTO live_event_songs (live_event_id, song_id, position, title_snapshot, artist_snapshot, song_key_snapshot)
    VALUES (1, 2, 0, '千本桜', 'YOASOBI', '千本桜__yoasobi')
  `).run();
  return { DB };
}

test('/api/data: D1 のデータから公開用の集計を組み立てる', async () => {
  const env = await seededEnv();
  const res = await onRequestGet({ env });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control'), /max-age=60/);
  const body = await res.json();

  const ch = body.channels.new;
  assert.equal(ch.stats.streams, 1);
  assert.equal(ch.stats.total, 7);
  assert.equal(ch.stats.repertoire, 2);
  assert.equal(ch.stats.keyPublished, true);

  // 歌った回数の多い順に順位が付く
  assert.deepEqual(ch.songs.map((s) => [s.title, s.count, s.rank]), [
    ['夜に駆ける', 5, 1],
    ['千本桜', 2, 2],
  ]);
  assert.equal(ch.songs[1].displayKey, '+2');

  // ジャンルが空なら曲名・歌手から推定する
  assert.equal(ch.songs[0].genre, 'J-POP');
  assert.equal(ch.songs[1].genre, 'ボカロ');

  assert.equal(ch.streams[0].date, '2026-05-03');
  assert.equal(ch.streams[0].dateRaw, '2026/05/03');
  assert.deepEqual(ch.streams[0].songs.map((s) => s.title), ['夜に駆ける', '千本桜']);
  assert.equal(ch.streams[0].songCount, 2);

  // 全期間はチャンネルをまとめたもの
  assert.equal(body.combined.stats.total, 7);
  assert.equal(body.combined.stats.repertoire, 2);
  assert.deepEqual(body.combined.songs.map((s) => s.rank), [1, 2]);

  assert.equal(body.liveStats.totalLives, 1);
  assert.equal(body.liveStats.totalSongs, 1);
  assert.equal(body.lives[0].title, 'リアルライブ');
  assert.equal(body.lives[0].songs[0].title, '千本桜');
});

test('/api/data: D1 の接続が無いときは 500 と理由を返す', async () => {
  const res = await onRequestGet({ env: {} });
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: 'D1 binding DB is missing' });
});

test('通信制限: サイト内の再生に使う YouTube を止めない', () => {
  const headers = readFileSync(new URL('../docs/_headers', import.meta.url), 'utf8');
  const allow = (name) => headers.match(new RegExp(`${name} ([^;]*)`))?.[1].split(' ') || [];
  assert.ok(allow('script-src').includes('https://www.youtube.com'));
  assert.ok(allow('frame-src').includes('https://www.youtube.com'));
});

test('data-domain: ジャンル推定は環境変数のオリジナル語を優先する', async () => {
  const { inferGenre, originalGenreKeywords, assignRanks, mergeChannels } = await import('../functions/api/_lib/data-domain.js');
  assert.equal(inferGenre('夜に駆ける', 'YOASOBI'), 'J-POP');
  assert.equal(inferGenre('千本桜', '黒うさP'), 'ボカロ');
  assert.equal(inferGenre('', ''), '未分類');
  assert.deepEqual(originalGenreKeywords({ ORIGINAL_GENRE_KEYWORDS: ' マイ曲 , 別の曲 ' }), ['マイ曲', '別の曲']);
  assert.equal(inferGenre('マイ曲', 'だれか', ['マイ曲']), 'オリジナル');

  const songs = [{ title: 'a', count: 5 }, { title: 'b', count: 5 }, { title: 'c', count: 1 }];
  assignRanks(songs);
  assert.deepEqual(songs.map((s) => s.rank), [1, 1, 3]);

  const merged = mergeChannels([
    { stats: { total: 5, streams: 1, keyPublished: true }, songs: [{ key: 'k', title: '曲', artist: '人', count: 5, channels: ['new'], displayKey: '', genre: 'J-POP' }], streams: [{ date: '2026-01-01' }] },
    { stats: { total: 2, streams: 1, keyPublished: false }, songs: [{ key: 'k', title: '曲', artist: '人', count: 2, channels: ['old'], displayKey: '+1', genre: 'ボカロ' }], streams: [{ date: '2026-02-01' }] },
  ]);
  assert.equal(merged.stats.total, 7);
  assert.equal(merged.songs[0].count, 7);
  assert.deepEqual(merged.songs[0].channels.sort(), ['new', 'old']);
  assert.equal(merged.songs[0].displayKey, '+1');
  assert.equal(merged.streams[0].date, '2026-02-01');
});
