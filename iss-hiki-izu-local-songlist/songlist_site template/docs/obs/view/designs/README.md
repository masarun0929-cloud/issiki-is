# デザインの作り方

1つのデザインは、HTMLファイル1つです。曲の差し替え、拡大縮小、長い曲名、一覧の自動スクロールは表示側が行うので、ファイルには見た目だけを書きます。

- 自分だけで使う時：OBSの操作画面の「デザインを取り込む」でファイルを選びます。
- 全員が選べるようにする時：このフォルダーに置き、`npm run obs:designs` を実行します（書き間違いがあれば、ここで分かります）。`view/thumbs/ファイル名.webp` を置くと、操作画面に見本の絵が出ます。

```html
<obs-design name="表示名" group="分類" width="480" height="640" min-height="560" max-height="900" color="#ff8fc4" alpha="90">
<style>
.card { color: #fff; }
.title { font-size: 40px; }
</style>
<div class="card">
  <section data-part="now"><p class="title" data-text="title" data-fit></p><p data-text="artist" data-fit></p></section>
  <section data-part="next">NEXT <b data-text="next" data-fit></b></section>
  <div data-part="list"><div data-list="scroll"><template><li><i data-text="no"></i> <b data-text="title" data-fit></b></li></template></div></div>
</div>
</obs-design>
```

## 台紙（`<obs-design>` の属性）

| 属性 | 意味 |
|---|---|
| `name` `group` | 表示名と分類 |
| `width` `height` | おすすめの大きさ。この大きさで組んだものが、OBSの枠に合わせて拡大縮小される |
| `max-width` `min-height` `max-height` | 枠の縦横比が違う時に、伸び縮みしてよい範囲 |
| `align="bottom"` | 枠の下にそろえる |
| `color` `alpha` | おすすめの色と背景の濃さ（0〜100） |

## 中身

| 書き方 | 意味 |
|---|---|
| `data-part="now"` `"next"` `"list"` | 出すものがない時に、消える範囲 |
| `data-text` | `title` `artist` `count`（○回目）`state` `next` `next-artist` `prev` `sung`（曲数）`tally`（10/11） |
| `data-before` `data-after` | 前後に付ける文字 |
| `data-now` `data-next` | `state` に出す文字（歌っている時／曲間） |
| `data-fit` | 1行に収める。まず縮め、足りなければ流す。`data-fit=".6"` で縮める下限を変えられる |
| `<img data-img>` | 配信者が選んだ画像。なければ、曲ごとの絵 |
| `data-list="scroll"` | 歌った曲の一覧。入りきらない時だけ、枠の中を上へ流れる。最後の曲が下に出たら少し止まり、切り替わって1曲目に戻る（下の3つも同じ） |
| `data-list="across"` | 横1列。入りきらない時だけ、左へ流れる |
| `data-list="stack"` | 行を `--i` や nth-child で絶対配置する時に使う。`data-size` 曲ごとに同じ並びをくり返し、上へ流れる |
| `data-list="path"` | 線に沿って流れる（軌道、縦書きの横流れなど）。`data-path`＝線（SVGのpathの書き方。`\|` で区切ると、端で消えて次の線から出る）、`data-gap`＝曲の間隔、`data-start`＝1曲目の位置、`data-size`＝流さずに置ける曲数（流れ終わった時、最後の曲はこの数の位置に来る）。行の左上が線の上に来る |
| `<obs-design enter="rise">` | 曲が替わる時の、曲名の出し方。`rise` `pop` `float` `star` `ink` `flip`。書かなければ `group` に合わせる |
| 一覧の行 | `<template><li>…</li></template>`。使えるのは `no`（01）`n`（1）`title` `artist` `count` |

CSSで使える値：`--c`（選ばれた色）、それを元にした `--deep` `--mid` `--light` `--pale` `--night`、`--alpha`（濃さ）、`--ratio`（歌い終えた割合）、`--i`（行の順番）、`--gothic` `--mincho` `--hand`（書体）。
「動きを付ける」がオンの時は、`.card` に `is-moving` が付きます。用意してある動きは `spin`（回る）`beat`（伸び縮み）`bob`（上へ6px揺れる）。枠の上端に接する絵は、切れないよう `--bob: 6px` で下へ揺らします。

スクリプトと外部サイトの読み込みは使えません。取り込むファイルの画像は、`data:` で埋め込むか、`art/` にあるものを使います。
