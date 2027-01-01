/** メッセージカードの部品（サムネ・再生行・見出し・角飾り・ピル） */
import { C } from './constants.js';
import { roundRect, neonStroke } from './draw-utils.js';
import { ICONS } from './icons.js';

export function songThumb(ctx, x, y, size, index) {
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
export function playRow(ctx, right, cy, seed) {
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
export function divider(ctx, x, right, y) {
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
export function headerMark(ctx, x, y) {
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
export function micMark(ctx, x, y) {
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
export function corner(ctx, x, y, dx, dy) {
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
export function pill(ctx, text, x, y, font, color, align = 'left') {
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

export function messagesOf(card) {
  if (Array.isArray(card.messages)) {
    return card.messages.filter((m) => m && String(m.value || '').trim());
  }
  if (card.message && String(card.message).trim()) {
    return [{ label: '', value: card.message }];
  }
  return [];
}
