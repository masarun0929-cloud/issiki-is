# 一色イズ 歌唱データベース ＋ OBSセトリ

歌唱データベースのサイトと、そのサイトから操作できるOBS用のセトリ表示です。

> **`main` は本番です。** `main` に入れると、本番サイトに出ます。直接 push しないでください。
> このリポジトリは公開されています。パスワード、APIトークン、OBSに貼るURLは入れないでください。

## 手元で試す（Windows）

1. [Node.js](https://nodejs.org/ja) の22以上を入れる
2. このリポジトリを、`C:\dev` のような浅い場所に取り出す
   ```powershell
   git clone -b obs-setlist https://github.com/masarun0929-cloud/issiki-is.git
   ```
3. `start-dev.bat` をダブルクリックする（初回だけネットから部品を取り込みます）
4. 開いた画面に合言葉 `local-streamer` を入れる

Mac や Linux では、`iss-hiki-izu-local-songlist/songlist_site template/dev` で `npm start` です（Windows 以外では未確認）。

| 開くもの | URL |
| --- | --- |
| セトリ操作 | http://127.0.0.1:8891/obs/ |
| サイト（「全曲リスト」→「配信者モードで選曲」） | http://127.0.0.1:8891/ |

すべて自分のパソコンの中だけで動き、本番のデータには触れません。

- `docs/` を書き換えたら、ブラウザを読み込み直すと反映されます。
- 最初の状態に戻す時は、窓を閉じてから `start-dev.bat --reset` を実行します。
- 動かない時は、`.dev/dev.log` を見てください。

### OBSに出す

1. セトリ操作の右上の歯車 →「OBSに入れる」を開く
2. OBSの「ソース」の「＋」→「ブラウザ」で、出ているURLを貼り、大きさを合わせる
3. セトリ操作かサイトで曲を入れ、「次の曲へ」を押す

OBSの表示画面（`docs/obs/view/`）を書き換えた時は、OBSのソースのプロパティで「現在のページのキャッシュを更新」を **2回** 押してください。1回目は、保存してある前の画面が出ます。

## どこに何があるか

サイト一式は `iss-hiki-izu-local-songlist/songlist_site template/` にあります。Cloudflare と自動更新がこの場所を見ているので、**フォルダー名は変えないでください**。以下はその中の場所です。

| やりたいこと | 場所 |
| --- | --- |
| セトリ操作の画面 | `docs/obs/index.html`・`control.js`・`control.css` |
| サイトの配信者モード（曲選び） | `docs/js/views/songs.js` |
| サイトの「今日のセトリ」 | `docs/js/views/songs/setlist-planner.js`・`obs-live.js` |
| 配信者モードの見た目 | `docs/css/songs-setlist.css` の「配信者モードの選曲ボード」 |
| OBSに出るデザイン | `docs/obs/view/`（1デザイン＝1HTML。足した後は `npm run obs:designs`） |
| セトリの動き（次へ、戻る、追加、並べ替え） | `docs/obs/setlist.js` |
| サイトとOBSをつなぐ中継役 | `obs-relay/`、`functions/api/_lib/obs-state.js` |
| テスト | `tests/` |
| 手元で試す環境 | `dev/` |

サイト全体の説明は [songlist_site template/README.md](iss-hiki-izu-local-songlist/songlist_site%20template/README.md) です。

## 直して渡すまで

1. `obs-setlist` から自分のブランチを作る
   ```powershell
   git switch -c 名前/直すこと obs-setlist
   ```
2. 直して、手元のサイトとOBSで確かめる
3. `iss-hiki-izu-local-songlist/songlist_site template` でテストを通す
   ```powershell
   npm run check
   npm test
   ```
4. push して、**`obs-setlist` 向け**のプルリクエストを出す（GitHub は最初 `main` を選んでいるので、変えてください）

共同作業者に招待されていない時は、GitHub の「Fork」で自分用の写しを作り、そこに push してプルリクエストを出せます。写しを作る時に「Copy the `main` branch only」のチェックを外してください（付けたままだと `obs-setlist` が写りません）。

## 決めてあること

- 配信者さんの手間を減らすことが一番。OBSでの作業は、最初にURLを1回貼るだけ。
- 軽く、安定して動くこと。決まった間隔での通信はせず、操作した時だけ送る。
- OBSの画面で動かすのは、入りきらない文字と一覧だけ。4秒止まってから流し、点滅させない。
- 背景は透ける。キャラクターと花は使わない。
- 歌っている途中に足した曲は、次に歌う曲になる。
- 「セトリを空にする」は、サイトの「⋯」の中だけに置く。

## 本番に出す時（管理者だけ）

1. `obs-relay/` を Cloudflare に公開する
2. Pages の設定で、Durable Object を `OBS_ROOM` という名前でつなぐ
3. Pages の環境変数に `STREAMER_TOKEN` がなければ設定する（合言葉。手元用の `local-streamer` は使わない）
4. `obs-setlist` を `main` に入れる
5. 本番サイトのセトリ操作に出るURLを、OBSに貼り直す

設定の書き方は `wrangler.example.toml` にあります。

## 合言葉・ログインの運用

合言葉（`STREAMER_TOKEN` / `ADMIN_TOKEN`、任意で `OBS_TOKEN`）はログインの交換にだけ使い、ブラウザには
HttpOnly Cookie でログイン用トークンが保存されます（24時間使わないと失効。ログインから7日を過ぎた後は、12時間使わなかった時に失効。使っている途中では切れない）。

### 普段
- 配信者：操作パネル（`/obs/`）を開き、合言葉を1回入れる。デザインやセトリ操作はそのまま。
  曲を探す時は操作パネルの「サイトで曲を選ぶ」から配信者モードを開く。
  `OBS_TOKEN` を設定している場合、操作パネルの合言葉は `OBS_TOKEN`、配信者メニュー（`streamer.html`）は `STREAMER_TOKEN` と別になる。
- 管理者：必要な時だけ管理画面（`/admin.html`）で `ADMIN_TOKEN` を入れる。
  OBSのブラウザソースには、操作パネルの「OBSに入れる」に出ているURLを貼る。

### 漏洩したかもしれない時
- 配信者（操作パネル）：設定 →「OBSに入れる」→
  「ほかの端末をログアウト＋OBSのURLも新しくする」を押し、OBSに新しいURLを貼り直す。
  この端末も止めたい時は「この端末をログアウト」。
- 管理者：Cloudflare Pages の環境変数で `OBS_TOKEN` / `STREAMER_TOKEN`（必要なら `ADMIN_TOKEN` も）を
  新しい値に変えて再デプロイする。該当するログインとOBSのURLが無効になる。
  `OBS_ROOM` の再公開は不要。 
