import { API, LIVE_INTERVAL, $, el, state, songMin, usesSongs } from './common.js';
import { loadResults } from './data.js';
import { collectAnswers, renderResults } from './render.js';

// ── 送信 ────────────────────────────────────────────────────────────────────

export async function submit(event) {
  event.preventDefault();
  if (usesSongs() && state.picked.size < songMin()) {
    el.note.textContent = `あと ${songMin() - state.picked.size} 曲えらんでください。`;
    return;
  }
  el.submit.disabled = true;
  el.note.textContent = '送信中…';
  try {
    const res = await fetch(`${API}/${encodeURIComponent(state.slug)}/entry`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        songs: [...state.picked.values()].map((s) => ({ key: s.key, title: s.title, artist: s.artist })),
        answers: collectAnswers(),
        voterName: el.name.value,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || '送信できませんでした');

    el.form.hidden = true;
    el.votedNote.hidden = true;
    el.thanks.hidden = false;
    el.note.textContent = '';
    const titles = [...state.picked.values()].map((s) => s.title).join('／');
    el.thanksBody.textContent = titles ? `えらんだ曲：${titles}` : 'ご回答ありがとうございました。';
    await refreshResults();
  } catch (error) {
    el.note.textContent = error.message;
  } finally {
    el.submit.disabled = false;
  }
}

export function showForm() {
  el.form.hidden = false;
  el.votedNote.hidden = true;
  el.thanks.hidden = true;
  el.note.textContent = '';
}

// ── 途中経過の自動更新 ──────────────────────────────────────────────────────

export async function refreshResults() {
  renderResults(await loadResults());
}

export function startResultPolling() {
  clearInterval(state.liveTimer);
  state.liveTimer = setInterval(() => {
    if (document.hidden) return;      // 見ていないときは動かさない
    refreshResults();
  }, LIVE_INTERVAL);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshResults();
  });
}
