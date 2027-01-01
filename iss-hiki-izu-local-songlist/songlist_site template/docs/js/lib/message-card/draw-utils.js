/** メッセージカード描画の小道具（角丸・ネオン線・文字折り返しなど） */
/* ── 小さな道具 ─────────────────────────────────────────── */

export function roundRect(ctx, x, y, w, h, r) {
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
export function neonStroke(ctx, drawPath, color, width = 2, blur = 14) {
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

export function withLetterSpacing(ctx, value, draw) {
  const had = 'letterSpacing' in ctx;
  const before = had ? ctx.letterSpacing : null;
  if (had) ctx.letterSpacing = value;
  draw();
  if (had) ctx.letterSpacing = before;
}

export function wrapText(measureCtx, text, font, maxWidth) {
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
export function sparkle(ctx, x, y, r, color, alpha = 1) {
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
