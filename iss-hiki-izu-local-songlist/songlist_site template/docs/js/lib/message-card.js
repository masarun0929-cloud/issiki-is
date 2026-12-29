/**
 * メッセージカードの画像化。
 *
 * 投票してくれた人ごとに「お名前・選んだ曲・メッセージ」を1枚の絵にする。
 * canvas に直接描いているので、外部ライブラリも外部画像も要らない。
 * （ジャケット写真は手元に無いため、曲ごとにアイコンとレコード盤を描いている）
 */

const WIDTH = 1080;
const SCALE = 2;              // 文字がぼやけないよう2倍で描いて縮める
const EDGE = 30;              // 画像の端から外枠まで
const FRAME = 46;             // 外枠から内枠まで
const CONTENT_X = 96;         // 中身の左端
const FONT_STACK = '"Hiragino Sans", "Yu Gothic", "Noto Sans JP", sans-serif';

// 投票ページの入力欄と同じ呼び方
const MESSAGE_LABEL = 'この曲への想い・一言';

const C = {
  bg0: '#0b2036',
  bg1: '#123150',
  bg2: '#0a1a2c',
  glowTeal: 'rgba(60, 214, 203, 0.20)',
  glowPurple: 'rgba(150, 120, 255, 0.18)',
  neon: '#6ff5e4',
  neonSoft: 'rgba(111, 245, 228, 0.45)',
  purple: '#9b8cff',
  pink: '#ff8ad0',
  white: '#ffffff',
  sub: '#6fe3d8',
  artist: '#8fb3c7',
  rowLine: 'rgba(111, 245, 228, 0.22)',
  tileFrom: 'rgba(120, 220, 255, 0.16)',
  tileTo: 'rgba(160, 130, 255, 0.16)',
  msgBg: 'rgba(214, 226, 255, 0.10)',
  msgBorder: '#ffa6dd',
};

/* ── 小さな道具 ─────────────────────────────────────────── */

function roundRect(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** ネオンらしく、ぼかしを付けて二度なぞる */
function neonStroke(ctx, drawPath, color, width = 2, blur = 14) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
  drawPath();
  ctx.stroke();
  ctx.shadowBlur = 0;
  drawPath();
  ctx.stroke();
  ctx.restore();
}

function withLetterSpacing(ctx, value, draw) {
  const had = 'letterSpacing' in ctx;
  const before = had ? ctx.letterSpacing : null;
  if (had) ctx.letterSpacing = value;
  draw();
  if (had) ctx.letterSpacing = before;
}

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
  return out.length ? out : [''];
}

/** きらめき（四芒星） */
function sparkle(ctx, x, y, r, color, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = r * 1.6;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x + r * 0.16, y - r * 0.16, x + r, y);
  ctx.quadraticCurveTo(x + r * 0.16, y + r * 0.16, x, y + r);
  ctx.quadraticCurveTo(x - r * 0.16, y + r * 0.16, x - r, y);
  ctx.quadraticCurveTo(x - r * 0.16, y - r * 0.16, x, y - r);
  ctx.fill();
  ctx.restore();
}

/* ── 曲ごとのアイコン ───────────────────────────────────── */

function iconNote(ctx, x, y, s, color, double) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = s * 0.09;
  const head = (hx, hy) => {
    ctx.beginPath();
    ctx.ellipse(hx, hy, s * 0.17, s * 0.13, -0.3, 0, Math.PI * 2);
    ctx.fill();
  };
  if (double) {
    head(x - s * 0.18, y + s * 0.26);
    head(x + s * 0.3, y + s * 0.12);
    ctx.beginPath();
    ctx.moveTo(x - s * 0.02, y + s * 0.26);
    ctx.lineTo(x - s * 0.02, y - s * 0.3);
    ctx.lineTo(x + s * 0.46, y - s * 0.44);
    ctx.lineTo(x + s * 0.46, y + s * 0.12);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - s * 0.02, y - s * 0.16);
    ctx.lineTo(x + s * 0.46, y - s * 0.3);
    ctx.stroke();
  } else {
    head(x - s * 0.1, y + s * 0.28);
    ctx.beginPath();
    ctx.moveTo(x + s * 0.06, y + s * 0.28);
    ctx.lineTo(x + s * 0.06, y - s * 0.36);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + s * 0.06, y - s * 0.36);
    ctx.quadraticCurveTo(x + s * 0.42, y - s * 0.26, x + s * 0.3, y + s * 0.02);
    ctx.quadraticCurveTo(x + s * 0.36, y - s * 0.18, x + s * 0.06, y - s * 0.2);
    ctx.fill();
  }
  ctx.restore();
}

function iconHeadphones(ctx, x, y, s, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = s * 0.1;
  ctx.beginPath();
  ctx.arc(x, y + s * 0.04, s * 0.36, Math.PI, 0);
  ctx.stroke();
  roundRect(ctx, x - s * 0.46, y + s * 0.02, s * 0.2, s * 0.34, s * 0.09);
  ctx.fill();
  roundRect(ctx, x + s * 0.26, y + s * 0.02, s * 0.2, s * 0.34, s * 0.09);
  ctx.fill();
  ctx.restore();
}

function iconWave(ctx, x, y, s, color) {
  ctx.save();
  ctx.fillStyle = color;
  const hs = [0.18, 0.34, 0.5, 0.3, 0.44, 0.22, 0.36];
  hs.forEach((h, i) => {
    const bx = x - s * 0.42 + i * (s * 0.14);
    roundRect(ctx, bx, y - s * h, s * 0.07, s * h * 2, s * 0.035);
    ctx.fill();
  });
  ctx.restore();
}

function iconVinyl(ctx, x, y, s, color) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = s * 0.07;
  for (const r of [0.42, 0.28]) {
    ctx.beginPath();
    ctx.arc(x, y, s * r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, s * 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

const ICONS = [
  (ctx, x, y, s, c) => iconNote(ctx, x, y, s, c, false),
  (ctx, x, y, s, c) => iconNote(ctx, x, y, s, c, true),
  iconHeadphones,
  iconWave,
  iconVinyl,
];

/** 左のアイコンタイル＋後ろから覗くレコード盤 */
function songThumb(ctx, x, y, size, index) {
  // レコード盤
  const cx = x + size * 0.92;
  const cy = y + size / 2;
  ctx.save();
  ctx.fillStyle = '#16293f';
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.42, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(160, 200, 230, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.3, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(190, 220, 240, 0.75)';
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.07, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // タイル
  const grad = ctx.createLinearGradient(x, y, x + size, y + size);
  grad.addColorStop(0, C.tileFrom);
  grad.addColorStop(1, C.tileTo);
  ctx.fillStyle = grad;
  roundRect(ctx, x, y, size, size, 14);
  ctx.fill();
  neonStroke(ctx, () => roundRect(ctx, x, y, size, size, 14), 'rgba(140, 200, 255, 0.55)', 1.6, 8);

  const draw = ICONS[index % ICONS.length];
  draw(ctx, x + size / 2, y + size / 2, size * 0.62, index % 2 ? C.purple : C.neon);
}

/** 右の「再生バー・波形・再生ボタン」 */
function playRow(ctx, right, cy, seed) {
  const btnR = 21;
  const btnX = right - btnR;
  neonStroke(ctx, () => {
    ctx.beginPath();
    ctx.arc(btnX, cy, btnR, 0, Math.PI * 2);
  }, C.neonSoft, 2, 10);
  ctx.save();
  ctx.fillStyle = '#cfefff';
  ctx.beginPath();
  ctx.moveTo(btnX - 6, cy - 9);
  ctx.lineTo(btnX + 10, cy);
  ctx.lineTo(btnX - 6, cy + 9);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 波形
  const waveRight = btnX - btnR - 18;
  ctx.save();
  ctx.fillStyle = 'rgba(190, 215, 235, 0.65)';
  for (let i = 0; i < 16; i++) {
    const h = 4 + ((seed * 7 + i * 13) % 11) * 1.4;
    const bx = waveRight - 18 - i * 5.6;
    ctx.fillRect(bx, cy - h, 2.2, h * 2);
  }
  ctx.restore();

  // 再生バー
  const barRight = waveRight - 110;
  const barX = barRight - 96;
  ctx.save();
  ctx.fillStyle = 'rgba(190, 215, 235, 0.30)';
  roundRect(ctx, barX, cy - 3, 96, 6, 3);
  ctx.fill();
  const filled = 40 + ((seed * 11) % 40);
  const g = ctx.createLinearGradient(barX, 0, barX + filled, 0);
  g.addColorStop(0, C.neon);
  g.addColorStop(1, C.purple);
  ctx.fillStyle = g;
  ctx.shadowColor = C.neonSoft;
  ctx.shadowBlur = 8;
  roundRect(ctx, barX, cy - 3, filled, 6, 3);
  ctx.fill();
  ctx.restore();
}

/** 行の区切り。中央に小さな飾りを置く */
function divider(ctx, x, right, y) {
  const mid = (x + right) / 2;
  ctx.save();
  ctx.strokeStyle = C.rowLine;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(mid - 34, y);
  ctx.moveTo(mid + 34, y);
  ctx.lineTo(right, y);
  ctx.stroke();
  ctx.strokeStyle = C.neonSoft;
  ctx.lineWidth = 1.3;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(mid + dir * 30, y);
    ctx.quadraticCurveTo(mid + dir * 19, y - 6, mid + dir * 8, y);
    ctx.quadraticCurveTo(mid + dir * 19, y + 6, mid + dir * 30, y);
    ctx.stroke();
  }
  ctx.fillStyle = C.neon;
  ctx.shadowColor = C.neonSoft;
  ctx.shadowBlur = 6;
  ctx.beginPath();
  ctx.moveTo(mid, y - 4.4);
  ctx.lineTo(mid + 4.4, y);
  ctx.lineTo(mid, y + 4.4);
  ctx.lineTo(mid - 4.4, y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** ヘッドホン＋カセットの飾り */
function headerMark(ctx, x, y) {
  ctx.save();
  ctx.strokeStyle = C.neon;
  ctx.lineWidth = 3.4;
  ctx.shadowColor = C.neonSoft;
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.arc(x + 23, y + 16, 17, Math.PI, 0);
  ctx.stroke();
  ctx.fillStyle = C.neon;
  roundRect(ctx, x + 2, y + 14, 10, 17, 4);
  ctx.fill();
  roundRect(ctx, x + 34, y + 14, 10, 17, 4);
  ctx.fill();
  ctx.shadowBlur = 0;

  ctx.strokeStyle = C.purple;
  ctx.lineWidth = 2.6;
  roundRect(ctx, x, y + 36, 46, 28, 6);
  ctx.stroke();
  ctx.fillStyle = C.purple;
  ctx.beginPath();
  ctx.arc(x + 15, y + 50, 4.4, 0, Math.PI * 2);
  ctx.arc(x + 31, y + 50, 4.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** マイクの飾り */
function micMark(ctx, x, y) {
  ctx.save();
  ctx.strokeStyle = C.pink;
  ctx.fillStyle = C.pink;
  ctx.lineWidth = 2.4;
  ctx.shadowColor = C.pink;
  ctx.shadowBlur = 8;
  roundRect(ctx, x - 6, y - 16, 12, 21, 6);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y + 3, 10, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, y + 13);
  ctx.lineTo(x, y + 19);
  ctx.stroke();
  ctx.restore();
}

/** 角の飾り */
function corner(ctx, x, y, dx, dy) {
  ctx.save();
  ctx.strokeStyle = C.neon;
  ctx.lineWidth = 2;
  ctx.shadowColor = C.neonSoft;
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.moveTo(x + dx * 30, y);
  ctx.lineTo(x + dx * 8, y);
  ctx.quadraticCurveTo(x, y, x, y + dy * 8);
  ctx.lineTo(x, y + dy * 30);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + dx * 26, y + dy * 12);
  ctx.lineTo(x + dx * 12, y + dy * 26);
  ctx.stroke();
  ctx.restore();
}

/** 小さなピル */
function pill(ctx, text, x, y, font, color, align = 'left') {
  ctx.save();
  ctx.font = font;
  const w = ctx.measureText(text).width + 28;
  const px = align === 'right' ? x - w : x;
  neonStroke(ctx, () => roundRect(ctx, px, y, w, 26, 13), color, 1.4, 8);
  ctx.fillStyle = 'rgba(10, 30, 48, 0.75)';
  roundRect(ctx, px, y, w, 26, 13);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, px + 14, y + 14);
  ctx.restore();
  return w;
}

function messagesOf(card) {
  if (Array.isArray(card.messages)) {
    return card.messages.filter((m) => m && String(m.value || '').trim());
  }
  if (card.message && String(card.message).trim()) {
    return [{ label: '', value: card.message }];
  }
  return [];
}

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
function measure2(ctx, font, text) {
  const before = ctx.font;
  ctx.font = font;
  const w = ctx.measureText(text).width;
  ctx.font = before;
  return w;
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
