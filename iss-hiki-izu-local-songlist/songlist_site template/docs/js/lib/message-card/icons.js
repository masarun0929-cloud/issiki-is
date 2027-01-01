/** 曲ごとのアイコン（音符・ヘッドホン・波形・レコード盤） */
import { roundRect } from './draw-utils.js';

/* ── 曲ごとのアイコン ───────────────────────────────────── */

export function iconNote(ctx, x, y, s, color, double) {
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

export function iconHeadphones(ctx, x, y, s, color) {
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

export function iconWave(ctx, x, y, s, color) {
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

export function iconVinyl(ctx, x, y, s, color) {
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

export const ICONS = [
  (ctx, x, y, s, c) => iconNote(ctx, x, y, s, c, false),
  (ctx, x, y, s, c) => iconNote(ctx, x, y, s, c, true),
  iconHeadphones,
  iconWave,
  iconVinyl,
];

/** 左のアイコンタイル＋後ろから覗くレコード盤 */
