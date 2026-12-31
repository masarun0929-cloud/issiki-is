/**
 * docs/obs/view/designs/ に置いたデザインを検査し、操作画面が読む一覧（list.json）を作る。
 *   npm run obs:designs
 */
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const VIEW = fileURLToPath(new URL('../docs/obs/view/', import.meta.url));
const GROUPS = ['半透明', '月と星の枠', 'ネオンの枠', 'ガラスのプレイヤー', '宇宙・星', 'ガラス・水・泡', 'デフォルメ', '海・水', '空・虹', 'ファンタジー', 'ガジェット', 'ゲーム', '紙もの', '街と暮らし', '和', 'シンプル', '画面全体'];
const FIELDS = new Set(['title', 'artist', 'count', 'state', 'next', 'next-artist', 'prev', 'sung', 'tally', 'no', 'n']);

export function inspect(id, html) {
  const errors = [];
  const tag = html.match(/<obs-design\b([^>]*)>/)?.[1];
  if (!tag) return { errors: ['<obs-design> がない'] };
  const attr = Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
  const need = (ok, text) => { if (!ok) errors.push(text); };
  need(/^[a-z0-9-]{1,40}$/.test(id), 'ファイル名は半角の英小文字・数字・ハイフンにする');
  need(attr.name, 'name がない');
  need(Number(attr.width) >= 80 && Number(attr.height) >= 80, 'width と height がない');
  need(/^#[0-9a-f]{6}$/i.test(attr.color || ''), 'color（#rrggbb）がない');
  need(html.includes('data-text="title"'), '曲名を出す場所がない');
  need(/data-list="(scroll|stack|path|across)"/.test(html), '歌った曲の一覧（data-list）がない');
  need(html.includes('data-text="next"'), '次の曲を出す場所がない');
  need(!/<(script|iframe|object|embed|link)\b|\son\w+=/i.test(html), 'スクリプトや外部の埋め込みは使えない');
  need(!/(?:src|href)="(?:https?:)?\/\/|url\(["']?(?:https?:)?\/\//i.test(html), '外部のファイルは使えない');
  for (const [, f] of html.matchAll(/data-text="([^"]*)"/g)) need(FIELDS.has(f), `data-text="${f}" は使えない`);
  const assets = [...new Set([...html.matchAll(/(?:src="|url\(["']?)(art\/[\w.-]+)/g)].map(m => m[1]))];
  for (const a of assets) need(existsSync(VIEW + a), `${a} がない`);
  return { errors, entry: { id, name: attr.name, group: attr.group || 'その他', width: Number(attr.width), height: Number(attr.height), color: attr.color, assets } };
}

export function scan() {
  const found = readdirSync(`${VIEW}designs`).filter(f => f.endsWith('.html')).map(f => {
    const id = f.slice(0, -5);
    return { id, ...inspect(id, readFileSync(`${VIEW}designs/${f}`, 'utf8')) };
  });
  const rank = g => (GROUPS.includes(g) ? GROUPS.indexOf(g) : GROUPS.length);
  return {
    problems: found.flatMap(d => d.errors.map(e => `${d.id}: ${e}`)),
    list: found.filter(d => d.entry).map(d => d.entry).sort((a, b) => rank(a.group) - rank(b.group) || a.id.localeCompare(b.id)),
  };
}
export const LIST = `${VIEW}designs/list.json`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { problems, list } = scan();
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
  writeFileSync(LIST, `[\n${list.map(d => `  ${JSON.stringify(d)}`).join(',\n')}\n]\n`);
  console.log(`${list.length}種のデザインを登録しました`);
}
