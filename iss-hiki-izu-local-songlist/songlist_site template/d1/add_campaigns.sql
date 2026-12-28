-- 企画（投票・アンケート）の基盤
--
-- 年末ベストソング投票のような企画を、コードではなくデータとして作れるようにする。
-- 既存の year_end_* には触れない。年末企画が終わってから移行する。
--
-- API（functions/api/campaigns/[[path]].js）の ensureSchema が同じ内容を
-- CREATE TABLE IF NOT EXISTS で流すので、このファイルの手動実行は必須ではない。
-- 中身を読んで把握するためのものとして置いている。

-- 企画そのもの
CREATE TABLE IF NOT EXISTS campaigns (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  slug          TEXT    NOT NULL UNIQUE,          -- URLに使う名前（例: year-end-2026）
  title         TEXT    NOT NULL,
  description   TEXT,                             -- 特設ページの説明文
  status        TEXT    NOT NULL DEFAULT 'draft', -- draft(準備中) | open(公開) | closed(終了)
  song_min      INTEGER NOT NULL DEFAULT 0,       -- 選べる曲数の下限。0なら曲投票なし
  song_max      INTEGER NOT NULL DEFAULT 0,       -- 上限
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- 段階（本投票 → 枠中 など）。1企画に1つ以上
CREATE TABLE IF NOT EXISTS campaign_phases (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id   INTEGER NOT NULL,
  phase_key     TEXT    NOT NULL,                 -- main / live など
  label         TEXT    NOT NULL,                 -- 画面に出す名前
  starts_at     TEXT,                             -- NULL なら前の段階が終わり次第
  ends_at       TEXT,                             -- NULL なら手動で終了
  show_results  INTEGER NOT NULL DEFAULT 0,       -- この段階で結果を見せるか
  position      INTEGER NOT NULL DEFAULT 0,
  UNIQUE (campaign_id, phase_key)
);

-- 設問（曲投票以外の質問）
CREATE TABLE IF NOT EXISTS campaign_questions (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id     INTEGER NOT NULL,
  question_key    TEXT    NOT NULL,
  label           TEXT    NOT NULL,
  help            TEXT,                           -- 補足説明
  type            TEXT    NOT NULL,               -- text | textarea | choice | multi
  required        INTEGER NOT NULL DEFAULT 0,
  max_length      INTEGER NOT NULL DEFAULT 200,
  show_in_results INTEGER NOT NULL DEFAULT 0,     -- 公開する結果に集計を出すか
  position        INTEGER NOT NULL DEFAULT 0,
  UNIQUE (campaign_id, question_key)
);

-- 選択肢（type が choice / multi のとき）
CREATE TABLE IF NOT EXISTS campaign_choices (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id   INTEGER NOT NULL,
  label         TEXT    NOT NULL,
  position      INTEGER NOT NULL DEFAULT 0
);

-- 回答1件。段階ごとに1人1票、出し直すと置き換わる
CREATE TABLE IF NOT EXISTS campaign_entries (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id   INTEGER NOT NULL,
  phase_key     TEXT    NOT NULL,
  voter_hash    TEXT    NOT NULL,                 -- ソルト付きハッシュ。生IPは保存しない
  voter_name    TEXT,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (campaign_id, phase_key, voter_hash)
);

-- 選ばれた曲
CREATE TABLE IF NOT EXISTS campaign_entry_songs (
  entry_id      INTEGER NOT NULL,
  song_key      TEXT    NOT NULL,
  title         TEXT    NOT NULL,
  artist        TEXT,
  PRIMARY KEY (entry_id, song_key)
);

-- 設問への回答。複数選択は1行ずつ入る
CREATE TABLE IF NOT EXISTS campaign_answers (
  entry_id      INTEGER NOT NULL,
  question_id   INTEGER NOT NULL,
  value         TEXT    NOT NULL,
  PRIMARY KEY (entry_id, question_id, value)
);

CREATE INDEX IF NOT EXISTS idx_campaign_entries ON campaign_entries (campaign_id, phase_key);
CREATE INDEX IF NOT EXISTS idx_campaign_songs ON campaign_entry_songs (song_key);
CREATE INDEX IF NOT EXISTS idx_campaign_answers ON campaign_answers (question_id);
CREATE INDEX IF NOT EXISTS idx_campaign_phases ON campaign_phases (campaign_id, position);
CREATE INDEX IF NOT EXISTS idx_campaign_questions ON campaign_questions (campaign_id, position);
