/**
 * メッセージカードの画像化。
 *
 * 投票してくれた人ごとに「お名前・選んだ曲・メッセージ」を1枚の絵にする。
 * canvas に直接描いているので、外部ライブラリは要らない。
 */

const WIDTH = 1080;
const PAD = 72;
const SCALE = 2;              // 文字がぼやけないよう2倍で描いて縮める
const FONT_STACK = '"Hiragino Sans", "Yu Gothic", "Noto Sans JP", sans-serif';

const COLORS = {
  label: '#5b9dba',
  name: '#17566f',
  song: '#123c4d',
  artist: '#6b8794',
  body: '#2d4752',
  bar: '#9ad3e8',
  accent: '#37a6d9',
  bgFrom: '#eaf7fd',
  bgTo: '#ffffff',
};

/** 幅に収まるところで折り返す。改行はそのまま活かす */
function wrapText(measureCtx, text, font, maxWidth) {
  measureCtx.font = font;
  const out = [];
  let line = '';
  for (const ch of [...String(text)]) {
    if (ch === '\n') {
      out.push(line);
      line = '';
      continue;
    }
    const next = line + ch;
    if (measureCtx.measureText(next).width > maxWidth && line) {
      out.push(line);
      line = ch;
    } else {
      line = next;
    }
  }
  if (line) out.push(line);
  return out;
}

/**
 * カード1枚を canvas に描く。
 * @param {{voterName?: string, songs?: Array<{title: string, artist?: string}>,
 *          messages?: Array<{label?: string, value: string}>}} card
 * @param {{heading?: string}} [options]
 * @returns {HTMLCanvasElement}
 */
export function drawMessageCard(card, options = {}) {
  const heading = options.heading || 'わたしのベストソング';
  const inner = WIDTH - PAD * 2;

  const nameFont = `bold 46px ${FONT_STACK}`;
  const labelFont = `600 26px ${FONT_STACK}`;
  const songFont = `600 38px ${FONT_STACK}`;
  const artistFont = `28px ${FONT_STACK}`;
  const msgFont = `34px ${FONT_STACK}`;
  const msgLabelFont = `600 24px ${FONT_STACK}`;

  const measure = document.createElement('canvas').getContext('2d');
  const chunks = [];
  let height = 0;
  const push = (type, text, font, h) => {
    chunks.push({ type, text, font, h });
    height += h;
  };

  push('label', heading, labelFont, 40);
  for (const line of wrapText(measure, card.voterName || 'ななしさん', nameFont, inner)) {
    push('name', line, nameFont, 62);
  }
  push('gap', '', '', 16);

  (card.songs || []).forEach((song, i) => {
    for (const line of wrapText(measure, `${i + 1}. ${song.title}`, songFont, inner)) {
      push('song', line, songFont, 52);
    }
    if (song.artist) {
      for (const line of wrapText(measure, song.artist, artistFont, inner)) {
        push('artist', line, artistFont, 40);
      }
    }
    push('gap', '', '', 12);
  });

  for (const msg of card.messages || []) {
    if (!msg?.value) continue;
    push('gap', '', '', 20);
    if (msg.label) push('msgLabel', msg.label, msgLabelFont, 36);
    for (const line of wrapText(measure, msg.value, msgFont, inner - 36)) {
      push('message', line, msgFont, 50);
    }
  }

  const contentH = height;
  const H = Math.max(620, contentH + PAD * 2);

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d');
  ctx.scale(SCALE, SCALE);

  const bg = ctx.createLinearGradient(0, 0, WIDTH, H);
  bg.addColorStop(0, COLORS.bgFrom);
  bg.addColorStop(1, COLORS.bgTo);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, WIDTH, H);
  ctx.fillStyle = COLORS.accent;
  ctx.fillRect(0, 0, WIDTH, 12);

  // 余白が大きいときは上下の真ん中に寄せる
  let y = Math.max(PAD, Math.round((H - contentH) / 2));
  for (const chunk of chunks) {
    if (chunk.type === 'gap') {
      y += chunk.h;
      continue;
    }
    ctx.font = chunk.font;
    ctx.textBaseline = 'top';
    if (chunk.type === 'label') ctx.fillStyle = COLORS.label;
    else if (chunk.type === 'name') ctx.fillStyle = COLORS.name;
    else if (chunk.type === 'song') ctx.fillStyle = COLORS.song;
    else if (chunk.type === 'artist') ctx.fillStyle = COLORS.artist;
    else if (chunk.type === 'msgLabel') ctx.fillStyle = COLORS.label;
    else ctx.fillStyle = COLORS.body;

    if (chunk.type === 'message') {
      ctx.fillStyle = COLORS.bar;
      ctx.fillRect(PAD, y, 6, chunk.h - 8);
      ctx.fillStyle = COLORS.body;
      ctx.fillText(chunk.text, PAD + 24, y);
    } else if (chunk.type === 'msgLabel') {
      ctx.fillText(chunk.text, PAD + 24, y);
    } else {
      ctx.fillText(chunk.text, PAD, y);
    }
    y += chunk.h;
  }
  return canvas;
}

/** ファイル名に使えない文字を落とす */
function safeFileName(value) {
  return String(value || 'ななし').replace(/[\\/:*?"<>|]/g, '_').slice(0, 20);
}

/** カードを PNG として保存する */
export function saveMessageCard(card, options = {}) {
  const canvas = drawMessageCard(card, options);
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${options.prefix || 'card'}_${card.id ?? ''}_${safeFileName(card.voterName)}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }, 'image/png');
}
