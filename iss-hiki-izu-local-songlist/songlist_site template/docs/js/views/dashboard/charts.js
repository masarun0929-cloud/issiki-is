/** ダッシュボード: ジャンル・月別チャート */
import { state } from '../../store.js';
import { $, escapeHtml, fmtMonth } from '../../utils.js';
import { chartCanvas, createChart, ensureChartJs, getColors } from '../../charts.js';

export function genreTopRows(songs) {
  const genreCounts = new Map();
  for (const s of songs) {
    const genre = s.genre || s.genreText || '未分類';
    if (!genre || genre === '未分類') continue;
    genreCounts.set(genre, (genreCounts.get(genre) || 0) + 1);
  }
  const rows = Array.from(genreCounts.entries()).sort((a, b) => b[1] - a[1]);
  if (rows.length <= 6) return rows;
  const top = rows.slice(0, 5);
  const rest = rows.slice(5).reduce((sum, [, count]) => sum + count, 0);
  return [...top, ['その他', rest]];
}

/** ドーナツと凡例で共有するパレット（テーマ連動＋予備色） */
export function genrePalette() {
  const c = getColors();
  return [c.primary, c.accent, c.gold, c.primaryStrong, c.accentStrong, '#9b7ed9'];
}

export function renderGenreChart(rows) {
  if (!rows.length) return '<div class="empty-state">ジャンルデータなし</div>';
  const total = rows.reduce((sum, [, count]) => sum + count, 0);
  const palette = genrePalette();
  return `
    <div class="genre-doughnut" aria-label="ジャンル分布">
      ${chartCanvas('chart-genre', { class: 'genre-chart' })}
      <div class="genre-table">
        ${rows.map(([genre, count], index) => `
          <div class="genre-trow" style="--gc:${palette[index % palette.length]}" title="${escapeHtml(genre)}: ${count}曲">
            <span class="genre-tdot" aria-hidden="true"></span>
            <span class="genre-tname">${escapeHtml(genre)}</span>
            <span class="genre-tvals"><strong class="genre-tpct">${Math.round((count / total) * 100)}%</strong><span class="genre-tcount">(${count}曲)</span></span>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

/** 円内の％表示（狭い区分は引き出し線で外に表示） */
export function genrePctPlugin(colors) {
  return {
    id: 'genre-pct',
    afterDatasetsDraw(chart) {
      const meta = chart.getDatasetMeta(0);
      if (!meta?.data?.length) return;
      const data = chart.data.datasets[0].data;
      const total = data.reduce((sum, v) => sum + v, 0);
      if (!total) return;
      const { ctx } = chart;
      ctx.save();
      meta.data.forEach((arc, i) => {
        const pct = Math.round((data[i] / total) * 100);
        const midAngle = (arc.startAngle + arc.endAngle) / 2;
        const color = colors[i % colors.length];
        if (pct >= 4) {
          const r = (arc.innerRadius + arc.outerRadius) / 2;
          const x = arc.x + Math.cos(midAngle) * r;
          const y = arc.y + Math.sin(midAngle) * r;
          ctx.fillStyle = '#fff';
          ctx.font = '800 12px "Noto Sans JP", "Yu Gothic", system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${pct}%`, x, y);
        } else {
          const cos = Math.cos(midAngle), sin = Math.sin(midAngle);
          const x0 = arc.x + cos * arc.outerRadius;
          const y0 = arc.y + sin * arc.outerRadius;
          const x1 = arc.x + cos * (arc.outerRadius + 6);
          const y1 = arc.y + sin * (arc.outerRadius + 6);
          const x2 = x1 + (cos >= 0 ? 12 : -12);
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.lineTo(x2, y1);
          ctx.stroke();
          ctx.fillStyle = color;
          ctx.font = '800 11px "Noto Sans JP", "Yu Gothic", system-ui, sans-serif';
          ctx.textAlign = cos >= 0 ? 'left' : 'right';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${pct}%`, x2 + (cos >= 0 ? 3 : -3), y1);
        }
      });
      ctx.restore();
    },
  };
}

/** 中央に合計曲数を表示（ホバー中はツールチップ優先で一時非表示） */
export function genreCenterPlugin(total) {
  return {
    id: 'genre-center',
    afterDraw(chart) {
      if (chart.$genreCenterHidden) return;
      const arc = chart.getDatasetMeta(0)?.data?.[0];
      if (!arc) return;
      const c = getColors();
      const { ctx } = chart;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = c.ink;
      ctx.font = '800 18px "Noto Sans JP", "Yu Gothic", system-ui, sans-serif';
      ctx.fillText(`${total}曲`, arc.x, arc.y - 9);
      ctx.fillStyle = c.inkMute;
      ctx.font = '500 11px "Noto Sans JP", "Yu Gothic", system-ui, sans-serif';
      ctx.fillText('全体', arc.x, arc.y + 12);
      ctx.restore();
    },
  };
}

/** ツールチップを区分の外側に出す配置（中央の合計表示と被せない） */
export function registerGenreOutsidePositioner(ChartCtor) {
  if (ChartCtor.Tooltip.positioners.genreOutside) return;
  ChartCtor.Tooltip.positioners.genreOutside = function (items) {
    const el = items?.[0]?.element;
    if (!el || el.outerRadius == null) return false;
    const mid = (el.startAngle + el.endAngle) / 2;
    const r = el.outerRadius + 10;
    return { x: el.x + Math.cos(mid) * r, y: el.y + Math.sin(mid) * r };
  };
}

export function drawGenreChart(rows) {
  if (!rows.length) return;
  const c = getColors();
  const palette = genrePalette();
  const total = rows.reduce((sum, [, count]) => sum + count, 0);
  // Chart.js読み込み後に配置を登録してから描画する（登録が先になるよう順序を保証）
  ensureChartJs().then((ChartCtor) => registerGenreOutsidePositioner(ChartCtor));
  createChart('chart-genre', 'doughnut', {
    labels: rows.map(([genre]) => genre),
    datasets: [{
      data: rows.map(([, count]) => count),
      backgroundColor: rows.map((_, i) => palette[i % palette.length]),
      borderColor: c.surface,
      borderWidth: 2,
    }],
  }, {
    cutout: '58%',
    layout: { padding: 14 },
    // ドーナツに軸は不要（共通デフォルトの目盛・グリッド線を消す）
    scales: {
      x: { display: false },
      y: { display: false },
    },
    plugins: {
      legend: { display: false },
      tooltip: {
        position: 'genreOutside',
        // ホバー中は中央合計を隠し、閉じたら復活させる
        external: (ctx) => {
          const hide = ctx.tooltip.opacity !== 0;
          if (ctx.chart.$genreCenterHidden !== hide) {
            ctx.chart.$genreCenterHidden = hide;
            ctx.chart.update();
          }
        },
        callbacks: {
          label: (item) => {
            const t = item.dataset.data.reduce((sum, v) => sum + v, 0);
            const pct = t ? Math.round((item.parsed / t) * 100) : 0;
            return ` ${item.label}: ${item.parsed}曲 (${pct}%)`;
          },
        },
      },
    },
  }, [genrePctPlugin(palette), genreCenterPlugin(total)]);
}

export function drawMonthlyChart(monthly) {
  if (!monthly.length) return;
  const labels = monthly.map(m => fmtMonth(m.date).replace(/^\d{4}\//, ''));
  const c = getColors();
  createChart('chart-monthly', 'line', {
    labels,
    datasets: [
      {
        label: '歌唱数',
        data: monthly.map(m => m.songs),
        borderColor: c.primaryStrong,
        backgroundColor: c.primary + '30',
        tension: 0.4,
        fill: true,
        pointRadius: 3,
        pointHoverRadius: 5,
        borderWidth: 2,
      },
      {
        label: '歌枠数',
        data: monthly.map(m => m.streams),
        borderColor: c.accent,
        backgroundColor: 'transparent',
        tension: 0.4,
        fill: false,
        pointRadius: 2,
        pointHoverRadius: 4,
        borderWidth: 1.5,
        borderDash: [4, 3],
        yAxisID: 'y2',
      },
    ],
  }, {
    plugins: {
      legend: {
        display: true,
        position: 'top',
        align: 'end',
        labels: { boxWidth: 10, padding: 10, font: { size: 10 } },
      },
    },
    scales: {
      y: { beginAtZero: true },
      // 歌枠数(1桁台)は歌唱数(3桁)と桁が違い左軸では潰れるため右軸に分離
      y2: {
        position: 'right',
        beginAtZero: true,
        grid: { drawOnChartArea: false },
        ticks: { color: c.accentStrong, font: { size: 10 }, precision: 0 },
      },
    },
  });
}
