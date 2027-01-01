import { $ } from '../../../utils.js';
import { moveItem } from './actions.js';
import { ctx } from './state.js';

/* ── ドラッグ＆ドロップ並び替え（Pointer Events） ─────────────────────── */

// ドラッグ中の行はポインタに追従し、他の行は CSS トランジションでずれる。
// 一覧の端に寄せると、パソコンでは一覧の中、スマホではページが送られる。
export function initSetlistDrag() {
  ctx.dragCleanup?.();
  const listEl = document.querySelector('#setlist-planner .setlist-items');
  if (!listEl) return;
  let st = null;

  const inner = () => listEl.scrollHeight > listEl.clientHeight + 1 && getComputedStyle(listEl).overflowY !== 'visible';
  const scrolled = () => (st.inner ? listEl.scrollTop : window.scrollY);

  function cleanup() {
    if (!st) return;
    cancelAnimationFrame(st.raf);
    st.rows.forEach(r => { r.style.transform = ''; });
    st.row.classList.remove('is-dragging');
    listEl.classList.remove('is-drag-active');
    st.row.removeEventListener('pointermove', onMove);
    st.row.removeEventListener('pointerup', onEnd);
    st.row.removeEventListener('pointercancel', cleanup);
    st = null;
  }

  function place() {
    const last = st.mids.length - 1;
    const free = st.y - st.startY + scrolled() - st.startScroll;
    const dy = Math.max(st.mids[0] - st.mids[st.from], Math.min(st.mids[last] - st.mids[st.from], free));
    st.row.style.transform = `translateY(${dy}px)`;
    const center = st.mids[st.from] + dy;
    const to = st.mids.filter((mid, i) => i !== st.from && (i < st.from ? center > mid : center >= mid)).length;
    if (to === st.to) return;
    st.to = to;
    st.rows.forEach((r, i) => {
      if (i === st.from) return;
      const shift = i > st.from && i <= to ? -st.rowH : i < st.from && i >= to ? st.rowH : 0;
      r.style.transform = shift ? `translateY(${shift}px)` : '';
    });
  }

  function follow() {
    if (!st) return;
    st.raf = requestAnimationFrame(follow);
    if (!st.moved) return;
    const box = st.inner ? listEl.getBoundingClientRect() : { top: 60, bottom: window.innerHeight - 90 };
    const by = st.y < box.top + 30 ? -8 : st.y > box.bottom - 30 ? 8 : 0;
    if (!by) return;
    if (st.inner) listEl.scrollTop += by; else window.scrollBy({ top: by, behavior: 'instant' });
    place();
  }

  function onMove(e) {
    e.preventDefault();
    st.y = e.clientY;
    if (!st.moved && Math.abs(st.y - st.startY) < 4) return; // 微小移動はクリック扱い
    st.moved = true;
    place();
  }

  function onEnd() {
    const { from, to, moved } = st;
    cleanup();
    if (moved && to !== from) moveItem(from, to);
  }

  listEl.addEventListener('pointerdown', (e) => {
    if (st || e.button) return;
    // タッチは縦スクロール優先でつまみだけ、マウスは行のどこからでも開始
    const handle = e.target.closest('.setlist-drag-handle');
    if (!handle && (e.pointerType === 'touch' || e.target.closest('button'))) return;
    const row = e.target.closest('.setlist-item');
    if (!row) return;
    e.preventDefault();
    const rows = [...listEl.querySelectorAll('.setlist-item')];
    const boxes = rows.map(r => r.getBoundingClientRect());
    const from = rows.indexOf(row);
    st = {
      row, rows, from, to: from, moved: false, inner: inner(), raf: 0,
      mids: boxes.map(b => b.top + b.height / 2),
      rowH: boxes[from].height, startY: e.clientY, y: e.clientY, startScroll: 0,
    };
    st.startScroll = scrolled();
    row.classList.add('is-dragging');
    listEl.classList.add('is-drag-active');
    try { row.setPointerCapture(e.pointerId); } catch (_) {}
    row.addEventListener('pointermove', onMove, { passive: false });
    row.addEventListener('pointerup', onEnd);
    row.addEventListener('pointercancel', cleanup);
    st.raf = requestAnimationFrame(follow);
  });

  listEl.addEventListener('keydown', (e) => {
    const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    const handle = e.target.closest('.setlist-drag-handle');
    if (!by || !handle) return;
    e.preventDefault();
    const at = Number(handle.closest('.setlist-item').dataset.index);
    if (moveItem(at, at + by)) listEl.querySelectorAll('.setlist-drag-handle')[at + by]?.focus();
  });

  ctx.dragCleanup = cleanup;
}
