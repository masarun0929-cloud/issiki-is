/**
 * サイト・API・中継役・テスト・ツールの .js / .mjs をすべて構文チェックする。
 * 対象を手で並べると新しいファイルが漏れるので、フォルダーを歩いて集める。
 */
import { readdirSync, statSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TARGET_DIRS = ['docs', 'functions', 'obs-relay', 'tests', 'tools', 'dev'];
const SKIP_DIRS = new Set(['node_modules', '.git', '.dev', '.wrangler']);

function collect(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) collect(full, out);
    else if (/\.(?:js|mjs)$/.test(entry)) out.push(full);
  }
  return out;
}

const files = TARGET_DIRS.flatMap((dir) => collect(join(root, dir)));
let failed = 0;

for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (error) {
    failed += 1;
    process.stderr.write(`✗ ${relative(root, file)}\n${error.stderr?.toString() || error.message}\n`);
    continue;
  }
  // 相対 import の参照先が実在し、名前付き import が export されているか確かめる
  const source = readFileSync(file, 'utf8');
  const docsRoot = join(root, 'docs');
  const resolveTarget = (spec) => {
    // ブラウザでは docs/ が配信ルート。docs 配下の相対参照は URL と同じく docs/ より上へは登らない
    spec = spec.replace(/[?#].*$/, '');
    const relFile = relative(docsRoot, file);
    return relFile.startsWith('..')
      ? resolve(dirname(file), spec)
      : join(docsRoot, decodeURIComponent(new URL(spec, 'http://x/' + relFile.replace(/\\/g, '/')).pathname));
  };
  const exportsCache = new Map();
  const exportedNames = (target) => {
    if (exportsCache.has(target)) return exportsCache.get(target);
    let text = '';
    try { text = readFileSync(target, 'utf8'); } catch { exportsCache.set(target, null); return null; }
    const names = new Set();
    if (/export\s+\*\s+from/.test(text)) { exportsCache.set(target, 'star'); return 'star'; }
    for (const m of text.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([\w$]+)/gm)) names.add(m[1]);
    for (const m of text.matchAll(/^export\s*\{([^}]*)\}/gm)) {
      for (const part of m[1].split(',')) {
        const bits = part.trim().split(/\s+as\s+/);
        if (bits[0]) names.add((bits[1] || bits[0]).trim());
      }
    }
    exportsCache.set(target, names);
    return names;
  };
  for (const match of source.matchAll(/(?:import|export)\s*(?:\{([^}]*)\})?\s*[^'\"]*?from\s*['\"](\.[^'\"]+)['\"]|import\s*\(\s*['\"](\.[^'\"]+)['\"]\s*\)/g)) {
    const named = match[1];
    const spec = match[2] || match[3];
    const target = resolveTarget(spec);
    try {
      statSync(target);
    } catch {
      failed += 1;
      process.stderr.write(`✗ ${relative(root, file)}: 参照先がありません: ${spec}\n`);
      continue;
    }
    if (!named) continue;
    const names = exportedNames(target);
    if (!names || names === 'star') continue;
    for (const part of named.split(',')) {
      const raw = part.trim();
      if (!raw) continue;
      const imported = raw.split(/\s+as\s+/)[0].trim();
      if (!names.has(imported)) {
        failed += 1;
        process.stderr.write(`✗ ${relative(root, file)}: ${spec} に ${imported} が export されていません\n`);
      }
    }
  }
}

if (failed) {
  process.stderr.write(`\n構文・import エラー: ${failed} / ${files.length} ファイル\n`);
  process.exit(1);
}
console.log(`構文・import チェック OK: ${files.length} ファイル`);
