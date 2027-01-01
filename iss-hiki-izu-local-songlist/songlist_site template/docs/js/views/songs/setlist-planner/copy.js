import { state } from '../../../store.js';
import { $ } from '../../../utils.js';
import { setlistItems } from './actions.js';
import { renderSetlistPlanner } from './render.js';

/* ── コピー ────────────────────────────────────────────────────────────── */

export function formatSetlistText() {
  const lines = setlistItems().map(formatSetlistLine);
  return (state.setlist.theme ? [`# ${state.setlist.theme}`, '', ...lines] : lines).join('\n');
}

export function formatSetlistLine(item) {
  const title = String(item?.title || '').trim();
  const artist = String(item?.artist || '').trim();
  const body = artist ? `${title} / ${artist}` : title;
  return state.setlist.copyFormat === 'timestamp' ? `00:00　${body}　00:00` : body;
}

export async function copySetlist() {
  const text = formatSetlistText();
  if (!state.setlist.items.length) {
    renderSetlistPlanner('コピーする曲がありません');
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    renderSetlistPlanner('コピーしました');
  } catch (_) {
    renderSetlistPlanner('コピーに失敗しました');
  }
}
