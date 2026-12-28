-- 年末企画「ベストソング投票」
--
-- 投票は2段階ある。集計は混ぜない（phase で分ける）。
--   main … 本投票。締切(既定 2026-12-30 20:00 JST)まで。結果は伏せる
--   live … 枠中のライブ投票。管理画面で開始・終了時刻を設定。結果はその場で見せる
-- 混ぜないのは、順位が見えている状態の1票と、何も見ずに入れた1票を
-- 同じ重さで足すと、先に投票した人の票の意味が薄れてしまうため。
--
-- 1人1票は phase ごと。投票者は生IPではなくソルト付きハッシュで識別する
-- （functions/api/_lib/voter.js）。

CREATE TABLE IF NOT EXISTS year_end_ballots (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  voter_hash  TEXT    NOT NULL,
  phase       TEXT    NOT NULL DEFAULT 'main',   -- 'main' | 'live'
  voter_name  TEXT,                              -- お名前（任意）
  message     TEXT,                              -- 一言（任意）
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (voter_hash, phase)                     -- 同じ段階では1人1票
);

CREATE TABLE IF NOT EXISTS year_end_ballot_songs (
  ballot_id   INTEGER NOT NULL,
  song_key    TEXT    NOT NULL,                  -- songs.json の key
  title       TEXT    NOT NULL,                  -- 集計時の表示用。曲名を直しても結果が読める
  artist      TEXT,
  PRIMARY KEY (ballot_id, song_key)              -- 同じ票で同じ曲を二重に数えない
);

-- ライブ投票の開始・終了時刻など。管理画面から書き換える
CREATE TABLE IF NOT EXISTS year_end_settings (
  key         TEXT PRIMARY KEY,
  value       TEXT,
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_yeb_song    ON year_end_ballot_songs (song_key);
CREATE INDEX IF NOT EXISTS idx_yeb_phase   ON year_end_ballots (phase, created_at DESC);
