/** メッセージカード本体の描画とPNG保存 */
import {
  WIDTH, SCALE, EDGE, FRAME, CONTENT_X, FONT_STACK, MESSAGE_LABEL, C,
} from './constants.js';
import { roundRect, neonStroke, withLetterSpacing, wrapText, sparkle } from './draw-utils.js';
import { iconNote } from './icons.js';
import { songThumb, playRow, divider, headerMark, micMark, corner, pill, messagesOf } from './parts.js';

/* ── 本体 ───────────────────────────────────────────────── */

/**
 * カード1枚を canvas に描く。
 * @param {{voterName?: string, songs?: Array<{title: string, artist?: string}>,
 *          messages?: Array<{label?: string, value: string}>, message?: string}} card
 * @param {{heading?: string, subheading?: string, to?: string, tags?: string[]}} [options]
 * @returns {HTMLCanvasElement}
 */
export function drawMessageCard(card, options = {}) {
  const heading = options.heading || 'わたしのベストソング';
  const subheading = options.subheading || 'MY BEST SONGS FOR ISSHIKI IZU';
  const to = options.to || '一色イズ';
  const tags = options.tags || ['#いずちゅーん', '#イズいろ', 'VSINGER FAN CARD'];
  const songs = (card.songs || []).slice(0, 10);
  const messages = messagesOf(card);

  const titleFont = `bold 46px ${FONT_STACK}`;
  const subFont = `bold 21px ${FONT_STACK}`;
  const toLabelFont = `bold 24px ${FONT_STACK}`;
  const toFont = `bold 34px ${FONT_STACK}`;
  const fromFont = `600 24px ${FONT_STACK}`;
  const tagFont = `bold 15px ${FONT_STACK}`;
  const songFont = `bold 30px ${FONT_STACK}`;
  const artistFont = `500 23px ${FONT_STACK}`;
  const msgLabelFont = `bold 18px ${FONT_STACK}`;
  const msgFont = `bold 25px ${FONT_STACK}`;

  const right = WIDTH - CONTENT_X;
  const measure = document.createElement('canvas').getContext('2d');

  // ── 高さを測る ───────────────────────────────────────
  const THUMB = 74;
  const ROW = 100;
  const textLeft = CONTENT_X + THUMB + 52;
  // 右の「再生バー・波形・再生ボタン」が占める幅。曲名はここへ入り込ませない
  const PLAY_W = 266;
  const titleMax = right - textLeft - PLAY_W - 24;
  const songRows = songs.map((s, i) => ({
    n: i + 1,
    titleLines: wrapText(measure, `${i + 1}. ${s.title}`, songFont, titleMax),
    artist: s.artist || '',
  }));

  const msgInner = right - CONTENT_X - 96;
  const msgBlocks = messages.map((m) => ({
    label: m.label || '',
    lines: wrapText(measure, m.value, msgFont, msgInner),
  }));

  const HEADER_H = 210;
  let bodyH = 0;
  for (const row of songRows) {
    bodyH += Math.max(ROW, row.titleLines.length * 38 + (row.artist ? 30 : 0) + 34);
    bodyH += 16;                                   // 区切り
  }
  let msgH = 0;
  for (const block of msgBlocks) {
    msgH += 30;                                    // ラベル
    msgH += 34 + block.lines.length * 40 + 30;     // 箱
    msgH += 18;
  }
  const H = Math.max(760, EDGE * 2 + HEADER_H + bodyH + msgH + 76);

  // ── 描く ────────────────────────────────────────────
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d');
  ctx.scale(SCALE, SCALE);
  ctx.textBaseline = 'top';

  // 下地
  const bg = ctx.createLinearGradient(0, 0, WIDTH * 0.6, H);
  bg.addColorStop(0, C.bg0);
  bg.addColorStop(0.5, C.bg1);
  bg.addColorStop(1, C.bg2);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, WIDTH, H);

  for (const [gx, gy, gr, gc] of [
    [WIDTH * 0.18, H * 0.12, WIDTH * 0.5, C.glowTeal],
    [WIDTH * 0.9, H * 0.78, WIDTH * 0.5, C.glowPurple],
  ]) {
    const g = ctx.createRadialGradient(gx, gy, 10, gx, gy, gr);
    g.addColorStop(0, gc);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, WIDTH, H);
  }

  // 背景のうっすらした曲線
  ctx.save();
  ctx.strokeStyle = 'rgba(120, 200, 230, 0.10)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(-20, H * 0.1 + i * 26);
    ctx.quadraticCurveTo(WIDTH * 0.3, H * 0.42 + i * 20, 40 + i * 14, H + 20);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(WIDTH + 20, H * 0.08 + i * 24);
    ctx.quadraticCurveTo(WIDTH * 0.72, H * 0.5 + i * 18, WIDTH - 40 - i * 14, H + 20);
    ctx.stroke();
  }
  ctx.restore();

  // 外枠と内枠
  neonStroke(ctx, () => roundRect(ctx, EDGE, EDGE, WIDTH - EDGE * 2, H - EDGE * 2, 26), C.neonSoft, 2, 14);
  neonStroke(ctx, () => roundRect(ctx, FRAME, FRAME, WIDTH - FRAME * 2, H - FRAME * 2, 18), C.neon, 1.6, 10);
  corner(ctx, FRAME + 12, FRAME + 12, 1, 1);
  corner(ctx, WIDTH - FRAME - 12, FRAME + 12, -1, 1);
  corner(ctx, FRAME + 12, H - FRAME - 12, 1, -1);
  corner(ctx, WIDTH - FRAME - 12, H - FRAME - 12, -1, -1);

  // きらめき
  for (const [sx, sy, sr, sc, sa] of [
    [600, 96, 13, C.white, 0.9], [648, 140, 8, C.neon, 0.8],
    [74, 300, 9, C.neon, 0.5], [1012, 470, 8, C.purple, 0.5], [64, 620, 7, C.pink, 0.45],
    [1014, 250, 6, C.pink, 0.5], [70, 760, 8, C.neon, 0.4],
  ]) sparkle(ctx, sx, sy, sr, sc, sa);

  // ── ヘッダー ────────────────────────────────────────
  let y = EDGE + 56;
  headerMark(ctx, CONTENT_X - 8, y + 6);

  // 枠にぶつからない大きさまで見出しを縮める
  const headLeft = CONTENT_X + 64;
  const headMax = right - 318 - 54 - headLeft;   // To/From の枠にぶつからない幅
  const fitFont = (text, startPx, weight) => {
    let px = startPx;
    while (px > 20 && measure2(ctx, `${weight} ${px}px ${FONT_STACK}`, text) > headMax) px -= 1;
    return `${weight} ${px}px ${FONT_STACK}`;
  };

  ctx.fillStyle = C.white;
  ctx.font = fitFont(heading, 46, 'bold');
  ctx.shadowColor = 'rgba(150, 240, 255, 0.5)';
  ctx.shadowBlur = 16;
  ctx.fillText(heading, headLeft, y);
  ctx.shadowBlur = 0;

  ctx.fillStyle = C.sub;
  const subFitted = fitFont(subheading, 21, 'bold');
  ctx.font = subFitted;
  withLetterSpacing(ctx, '1.5px', () => ctx.fillText(subheading, headLeft + 2, y + 56));
  // letterSpacing のぶんは measureText に乗らないので足しておく
  const subW = measure2(ctx, subFitted, subheading) + subheading.length * 1.5;
  if (headLeft + subW + 40 < right - 318 - 26) {
    sparkle(ctx, headLeft + subW + 26, y + 66, 9, C.neon, 0.85);
  }

  // To / From の枠
  const boxW = 318;
  const boxH = 96;
  const boxX = right - boxW;
  const boxY = y + 2;
  ctx.save();
  ctx.fillStyle = 'rgba(12, 36, 58, 0.72)';
  roundRect(ctx, boxX, boxY, boxW, boxH, 16);
  ctx.fill();
  ctx.restore();
  neonStroke(ctx, () => roundRect(ctx, boxX, boxY, boxW, boxH, 16), C.neon, 2, 14);

  ctx.fillStyle = C.white;
  ctx.font = toLabelFont;
  ctx.fillText('To:', boxX + 22, boxY + 16);
  ctx.font = toFont;
  ctx.shadowColor = 'rgba(150, 240, 255, 0.55)';
  ctx.shadowBlur = 14;
  ctx.fillText(to, boxX + 70, boxY + 10);
  ctx.shadowBlur = 0;
  ctx.font = fromFont;
  ctx.fillStyle = '#d7ecf8';
  ctx.fillText('From:', boxX + 22, boxY + 58);
  const fromW = ctx.measureText('From:').width;
  ctx.fillStyle = C.white;
  ctx.fillText(card.voterName || 'ななし', boxX + 22 + fromW + 12, boxY + 58);

  iconNote(ctx, boxX + 4, boxY - 12, 44, C.pink, true);
  micMark(ctx, boxX + boxW - 24, boxY + boxH - 22);
  sparkle(ctx, boxX + boxW - 46, boxY + 24, 11, C.neon, 0.9);

  ctx.textBaseline = 'middle';
  if (tags[0]) pill(ctx, tags[0], right - 10, boxY - 34, tagFont, C.pink, 'right');
  let tagX = right;
  for (const t of tags.slice(1).reverse()) {
    const w = pill(ctx, t, tagX, boxY + boxH + 10, tagFont, C.neon, 'right');
    tagX -= w + 10;
  }
  ctx.textBaseline = 'top';

  // ── 曲 ──────────────────────────────────────────────
  y = EDGE + HEADER_H;
  divider(ctx, CONTENT_X, right, y - 14);

  songRows.forEach((row, i) => {
    const rowH = Math.max(ROW, row.titleLines.length * 38 + (row.artist ? 30 : 0) + 34);
    const cy = y + rowH / 2;
    songThumb(ctx, CONTENT_X, cy - THUMB / 2, THUMB, i);

    let ty = cy - (row.titleLines.length * 38 + (row.artist ? 30 : 0)) / 2;
    ctx.fillStyle = C.white;
    ctx.font = songFont;
    for (const line of row.titleLines) {
      ctx.fillText(line, textLeft, ty);
      ty += 38;
    }
    if (row.artist) {
      ctx.fillStyle = C.artist;
      ctx.font = artistFont;
      ctx.fillText(row.artist, textLeft, ty + 2);
    }

    playRow(ctx, right, cy, i + 1);
    y += rowH;
    divider(ctx, CONTENT_X, right, y + 2);
    y += 16;
  });

  // ── メッセージ ──────────────────────────────────────
  for (const block of msgBlocks) {
    y += 14;
    ctx.fillStyle = C.pink;
    ctx.font = msgLabelFont;
    withLetterSpacing(ctx, '1px', () => {
      // 既定は投票ページの見出しと同じ言い方にそろえる
      ctx.fillText(block.label || MESSAGE_LABEL, CONTENT_X + 26, y);
    });
    y += 28;

    const boxH2 = 34 + block.lines.length * 40 + 30;
    ctx.fillStyle = C.msgBg;
    roundRect(ctx, CONTENT_X, y, right - CONTENT_X, boxH2, 18);
    ctx.fill();
    neonStroke(ctx, () => roundRect(ctx, CONTENT_X, y, right - CONTENT_X, boxH2, 18), C.msgBorder, 1.6, 12);

    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.font = `bold 46px Georgia, ${FONT_STACK}`;
    ctx.fillText('“', CONTENT_X + 18, y + 14);
    ctx.restore();

    ctx.fillStyle = C.white;
    ctx.font = msgFont;
    let my = y + 30;
    for (const line of block.lines) {
      ctx.fillText(line, CONTENT_X + 62, my);
      my += 40;
    }
    y += boxH2 + 18;
  }

  return canvas;
}

/** 測るだけの小道具 */
export function measure2(ctx, font, text) {
  const before = ctx.font;
  ctx.font = font;
  const w = ctx.measureText(text).width;
  ctx.font = before;
  return w;
}

/** ファイル名に使えない文字を落とす */
export function safeFileName(value) {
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
