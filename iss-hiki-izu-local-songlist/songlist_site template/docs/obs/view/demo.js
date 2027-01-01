/** 見本用の曲。?demo を付けた時だけ読み込む。?demo=36 で36曲＋長い曲名の厳しい条件、?demo=short3 で短い曲名だけの3曲になる。
 *  -empty を付けると、まだ曲がない時の枠だけになる（例：?demo=0-empty）
 *  -break（曲間）-nonext（次の曲なし）-nolist（一覧なし）-move（動きを付ける）-title（曲名のみ）-both（曲名 / アーティスト名）を後ろに付けられる（例：?demo=36-break） */
import { cleanState, emptyState } from '../setlist.js';
const names = ['愛唄/GRe4N BOYZ', '天体観測/BUMP OF CHICKEN', 'プラネタリウム/大塚愛', '花火/aiko', 'ミカヅキ/さユり',
  '少女レイ/みきとP', 'Everyday、カチューシャ/AKB48', '空も飛べるはず/スピッツ', '平行線/さユり', '夜空ノムコウ/SMAP', 'ブリキノダンス/日向電工'];
const LONG = 'とても長い曲名のテストですどこまで伸びても最後まで読めることを確かめるための曲名 feat. だれか';
export const demoState = arg => {
  const [count, ...flags] = String(arg || '').split('-');
  const n = Math.min(200, Number(count) || 0);
  const short = Number(count.match(/^short(\d+)$/)?.[1]);   // ?demo=short3 は、短い曲名だけの3曲
  const list = flags.includes('empty') ? [] : short ? names.slice(1, short + 1) : n ? Array.from({ length: n }, (_, i) => (i % 9 === 4 || i >= n - 2 ? `${LONG}/${LONG}` : names[i % names.length])) : names;
  const now = Math.max(0, list.length - 2);
  return cleanState({
    ...emptyState(), showCount: !!n, cur: flags.includes('break') ? null : String(now),
    showNext: !flags.includes('nonext'), showSung: !flags.includes('nolist'), motion: flags.includes('move'),
    format: flags.find(f => f === 'title' || f === 'both'),
    items: list.map((t, i) => ({ id: String(i), title: t.split('/')[0], artist: t.split('/')[1], count: i, at: i <= now ? i + 1 : null })),
  });
};
