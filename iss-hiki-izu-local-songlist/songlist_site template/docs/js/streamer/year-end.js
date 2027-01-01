/** 配信者メニュー: 年末ベストソング投票の集計とカード */
import { $, escapeHtml, api, state } from './common.js';
import { drawMessageCard, saveMessageCard } from '../lib/message-card.js';

// ── 年末ベストソング投票 ───────────────────────────────────

export const YEV_PHASE_LABEL = {
  main: '本投票を受付中',
  live: '枠中のライブ投票を受付中',
  closed: 'すべて終了',
};

let yevTimer = null;

export function renderYearEndVote(data) {
  const box = $('yev-results');
  const parts = [];
  for (const [key, label, hint] of [
    ['main', '本投票', '12/30 20:00 締切。リスナーさんにはまだ見せていません。'],
    ['live', '枠中のライブ投票', '歌枠が始まってからの分です。こちらも公表は枠が終わってから。'],
  ]) {
    const phase = data[key];
    if (!phase) continue;
    const heading = `<h3 class="yev-sub">${label}${phase.final ? '（確定）' : '（途中経過）'}`
      + `<span class="yev-sub-count">${phase.ballots} 人</span></h3>`;
    if (!phase.ranking?.length) {
      parts.push(`${heading}<p class="admin-note">${hint}<br>まだ投票がありません。</p>`);
      continue;
    }
    const rows = phase.ranking.map((item) => `<tr>
      <td class="yev-rank">${item.rank}</td>
      <td>${escapeHtml(item.title)}</td>
      <td class="yev-artist">${escapeHtml(item.artist || '')}</td>
      <td class="yev-votes">${item.votes}</td>
    </tr>`).join('');
    parts.push(`${heading}
      <p class="admin-note">${hint}（全 ${phase.ranking.length} 曲）</p>
      <div class="yev-table-wrap">
        <table class="yev-table">
          <thead><tr><th>順位</th><th>曲名</th><th>アーティスト</th><th>票数</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`);
  }
  box.innerHTML = parts.join('');
}

export async function loadYearEndVote() {
  const status = $('yev-status');
  status.textContent = '読み込み中…';
  try {
    const data = await api('/api/year-end-vote/progress');
    $('yev-phase').textContent = YEV_PHASE_LABEL[data.phase] || data.phase;
    renderYearEndVote(data);
    // 20:00 を過ぎたら、押さなくても一言カードが出るようにする
    if (data.phase !== 'main' && !state.yevCardsLoaded) loadYearEndCards();
    const at = new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    status.textContent = `${at} 時点の集計です。`;
  } catch (error) {
    status.textContent = error.message;
  }
}

export const YEV_PHASE_NAMES = { main: '本投票', live: '枠中のライブ投票' };

/**
 * 届いた一言を、そのまま貼れるテキストにする。
 * 画像だと中身を検索したり引用したりできないので、同じ内容を文字でも渡す。
 */
export function yearEndCardsText(cards) {
  const lines = [`年末ベストソング 一言メッセージ（${cards.length} 件）`, ''];
  for (const card of cards) {
    const phase = YEV_PHASE_NAMES[card.phase] || card.phase || '';
    lines.push(`【${card.voterName || 'ななし'} さん】${phase}`);
    for (const song of card.songs || []) {
      lines.push(song.artist ? `・${song.title} / ${song.artist}` : `・${song.title}`);
    }
    lines.push('一言：');
    // 改行入りの一言は、どこからどこまでが本文か分かるよう字下げする
    for (const row of String(card.message || '').split('\n')) lines.push(`  ${row}`);
    lines.push('');
  }
  return lines.join('\n');
}

/**
 * 一言を書いてくれた人のカードを読み込んで、PNG のまま並べる。
 * 画面では「お楽しみ」として、締切を過ぎるまで中身にも触れない。
 * 締切前はサーバーが 403 を返すので、その理由をそのまま出す。
 */
export async function loadYearEndCards() {
  const status = $('yev-cards-status');
  const box = $('yev-cards');
  state.yevCardsLoaded = true;
  status.textContent = 'カードを作っています…';
  try {
    const data = await api('/api/year-end-vote/cards');
    const cards = (data.cards || []).filter((c) => c.message);
    state.yevCards = cards;
    if (!cards.length) {
      box.innerHTML = '';
      $('yev-cards-save-all').hidden = true;
      $('yev-cards-text').hidden = true;
      status.textContent = 'まだ届いていません。';
      return;
    }
    box.innerHTML = '';
    for (const card of cards) {
      const canvas = drawMessageCard(card, {});
      const figure = document.createElement('figure');
      figure.className = 'yec-item';
      const img = new Image();
      img.src = canvas.toDataURL('image/png');
      img.alt = `${card.voterName || 'ななし'}さんのカード`;
      img.loading = 'lazy';
      const caption = document.createElement('figcaption');
      caption.textContent = `${card.voterName || 'ななし'}さん`;
      const save = document.createElement('button');
      save.type = 'button';
      save.className = 'btn ghost';
      save.textContent = '画像として保存';
      save.addEventListener('click', () => saveMessageCard(card, { prefix: `bestsong_${card.phase}` }));
      figure.append(img, caption, save);
      box.append(figure);
    }
    $('yev-cards-save-all').hidden = false;
    $('yev-cards-text').hidden = false;
    status.textContent = `${cards.length} 件届いています。`;
  } catch (error) {
    state.yevCardsLoaded = false;
    box.innerHTML = '';
    $('yev-cards-save-all').hidden = true;
    $('yev-cards-text').hidden = true;
    $('yev-cards-textarea').hidden = true;
    status.textContent = error.message;
  }
}

export function initYearEndVote() {
  $('yev-load').addEventListener('click', loadYearEndVote);
  $('yev-cards-load').addEventListener('click', loadYearEndCards);
  $('yev-cards-save-all').addEventListener('click', () => {
    // まとめて保存。ブラウザが止めないよう少しずつ間を空ける
    (state.yevCards || []).forEach((card, i) => {
      setTimeout(() => saveMessageCard(card, { prefix: `bestsong_${card.phase}` }), i * 400);
    });
    $('yev-cards-status').textContent = `${(state.yevCards || []).length} 件を保存しています…`;
  });
  $('yev-cards-text').addEventListener('click', async () => {
    const cards = state.yevCards || [];
    if (!cards.length) return;
    const text = yearEndCardsText(cards);
    // コピーが使えない場面もあるので、下に出して選べるようにもしておく
    const area = $('yev-cards-textarea');
    area.value = text;
    area.hidden = false;
    try {
      await navigator.clipboard.writeText(text);
      $('yev-cards-status').textContent = `${cards.length} 件をテキストでコピーしました。`;
    } catch {
      area.focus();
      area.select();
      $('yev-cards-status').textContent = 'コピーできなかったので、下の枠に出しました。選んでコピーしてください。';
    }
  });

  $('yev-auto').addEventListener('change', (e) => {
    clearInterval(yevTimer);
    if (!e.target.checked) return;
    loadYearEndVote();
    // 枠中に開いたままにしておけるよう、短すぎない間隔で更新する
    yevTimer = setInterval(() => {
      if (!document.hidden) loadYearEndVote();
    }, 20000);
  });
}
