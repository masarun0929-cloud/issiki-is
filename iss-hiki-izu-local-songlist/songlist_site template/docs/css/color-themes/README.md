# Color theme files

サイトの色だけを差し替えるためのCSSです。

使い方:

1. 使いたいテーマCSSを選ぶ
2. [docs/index.html](../../index.html) の `css/theme-tokens.css` 〜 `css/theme-animations.css` の直後に読み込む

```html
<link rel="stylesheet" href="css/theme-tokens.css">
<link rel="stylesheet" href="css/theme-base.css">
<link rel="stylesheet" href="css/theme-modals.css">
<link rel="stylesheet" href="css/theme-thumbs.css">
<link rel="stylesheet" href="css/theme-animations.css">
<link rel="stylesheet" href="css/color-themes/theme-sakura-pink.css">
<link rel="stylesheet" href="css/ui-channel.css">
<link rel="stylesheet" href="css/ui-buttons.css">
<link rel="stylesheet" href="css/ui-tabs.css">
<link rel="stylesheet" href="css/ui-cards.css">
<link rel="stylesheet" href="css/ui-hero.css">
<link rel="stylesheet" href="css/ui-search-history.css">
<link rel="stylesheet" href="css/ui-responsive.css">
<link rel="stylesheet" href="css/player.css">
<link rel="stylesheet" href="css/stream-viewer.css">
<link rel="stylesheet" href="css/stream-viewer-panel.css">
<link rel="stylesheet" href="css/stream-viewer-setlist.css">
<link rel="stylesheet" href="css/stream-viewer-mobile.css">
<link rel="stylesheet" href="css/stream-viewer-dark.css">
<link rel="stylesheet" href="css/share-modal.css">
<link rel="stylesheet" href="css/search.css">
<link rel="stylesheet" href="css/playlists.css">
<link rel="stylesheet" href="css/playlists-cards.css">
<link rel="stylesheet" href="css/playlists-modal.css">
<link rel="stylesheet" href="css/community-timestamps.css">
<link rel="stylesheet" href="css/stream-viewer-below.css">
<link rel="stylesheet" href="css/music-bar.css">
<link rel="stylesheet" href="css/music-library.css">
<link rel="stylesheet" href="css/player-controls.css">
<link rel="stylesheet" href="css/stream-viewer-misc.css">
<link rel="stylesheet" href="css/topbar.css">
<link rel="stylesheet" href="css/vote-banner.css">
<link rel="stylesheet" href="css/dashboard.css">
<link rel="stylesheet" href="css/songs.css">
<link rel="stylesheet" href="css/songs-setlist.css">
<link rel="stylesheet" href="css/songs-rows.css">
<link rel="stylesheet" href="css/songs-tags.css">
<link rel="stylesheet" href="css/timeline.css">
<link rel="stylesheet" href="css/charts.css">
<link rel="stylesheet" href="css/requests.css">
<link rel="stylesheet" href="css/details.css">
```

`theme-*.css` はレイアウトや共通CSSも含むので消さず、色テーマCSSを後ろに追加してください。

テーマ一覧:

| ファイル | 印象 |
| --- | --- |
| `theme-sakura-pink.css` | さくらピンク。やわらかくかわいい |
| `theme-sky-blue.css` | 空色ブルー。清潔感と透明感 |
| `theme-mint-green.css` | ミントグリーン。爽やかで軽い |
| `theme-lemon-yellow.css` | レモンイエロー。明るく元気 |
| `theme-lavender-purple.css` | ラベンダーパープル。上品で少し幻想的 |
| `theme-night-navy.css` | ナイトネイビー。夜・クール・配信感 |

全ファイルとも、ライト/ダーク/自動テーマのCSS変数を上書きします。
