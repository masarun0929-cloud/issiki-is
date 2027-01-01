-- ログインの記録と、合言葉を間違えた回数。
-- 最初に使う時に functions/api/_lib/auth.js が作るので、このファイルの手動実行は必須ではない。
CREATE TABLE IF NOT EXISTS auth_sessions (
  id TEXT PRIMARY KEY,            -- トークンそのものではなく、照合用の値
  role TEXT NOT NULL,             -- admin / streamer
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS auth_failures (
  who TEXT PRIMARY KEY,           -- 接続元を変換した値（IPアドレスは残さない）
  count INTEGER NOT NULL,
  until INTEGER NOT NULL
);
