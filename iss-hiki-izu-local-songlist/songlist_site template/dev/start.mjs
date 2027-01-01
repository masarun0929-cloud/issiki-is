// 手元で試す環境をまとめて起動する。このパソコンの中（127.0.0.1）だけで動き、本番には何も送らない。
// docs/ と functions/ はリポジトリのものをそのまま使うので、書き換えて読み込み直せば反映される。
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, copyFileSync, symlinkSync, rmSync, createWriteStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(here);
const repo = path.resolve(root, '..', '..');
// 手元のデータの置き場。Windows は場所の名前が長すぎると開けないので、浅い所に置く
const run = path.join(repo, '.dev');
const state = path.join(run, 'state');
const site = path.join(run, 'site');
const PORT = 8891, RELAY_PORT = 8892, TOKEN = 'local-streamer';
const url = `http://127.0.0.1:${PORT}`;
const wrangler = path.join(here, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
// 登録先をこのフォルダーの中に分けて、同じパソコンで動く別の wrangler と混ざらないようにする
const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false', WRANGLER_REGISTRY_PATH: path.join(run, 'registry') };

const sleep = ms => new Promise(r => setTimeout(r, ms));
let session = '';
const ask = (p, token, method = 'GET') => fetch(url + p, { method, signal: AbortSignal.timeout(5000), headers: { 'x-admin-token': token } });
/** つながらなければ null。合言葉は、ログイン用のトークンに替えてから使う */
const get = async p => {
  try {
    if (!session) {
      const res = await ask('/api/admin/session', TOKEN, 'POST');
      if (!res.ok) return res;
      session = (await res.json()).token;
    }
    return await ask(p, session);
  } catch { return null; }
};
const children = [];
function stop(code = 0) {
  for (const c of children) if (c.exitCode === null) {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(c.pid), '/t', '/f'], { stdio: 'ignore' });
    else c.kill();
  }
  process.exit(code);
}
const fail = (msg, detail = '') => { console.error(`\n${msg}\n${detail}`); stop(1); };
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
function openBrowser() {
  if (process.env.NO_OPEN) return;
  const cmd = { win32: 'explorer.exe', darwin: 'open' }[process.platform] || 'xdg-open';
  spawn(cmd, [`${url}/obs/`], { stdio: 'ignore' }).on('error', () => {});
}

if (Number(process.versions.node.split('.')[0]) < 22) fail('Node.js が古いです。https://nodejs.org/ja から新しいもの（22以上）を入れてください。', `今のバージョン：${process.version}`);

if (process.platform === 'win32' && repo.length > 120) fail('フォルダーの場所が深すぎます。C:\\dev のような浅い場所に置き直してください。', repo);

if (process.argv.includes('--reset')) {
  if (await get('/')) fail('先に、起動している窓を閉じてください。');
  rmSync(run, { recursive: true, force: true });
  console.log('手元のデータを最初の状態に戻しました。');
  process.exit(0);
}

const running = await get('/api/admin/obs-state');
if (running) {
  if (!running.ok) fail(`${PORT}番をほかのソフトが使っているため、起動できません。`);
  console.log('もう起動しています。ブラウザを開きます。');
  openBrowser();
  await sleep(1500);
  process.exit(0);
}

if (!existsSync(wrangler)) {
  console.log('初回だけ、動かすための部品を取り込みます（ネットが必要です。数分かかることがあります）');
  const r = spawnSync('npm ci --ignore-scripts --no-audit --no-fund --loglevel=error', { cwd: here, shell: true, stdio: 'inherit' });
  if (r.status !== 0 || !existsSync(wrangler)) fail('部品を取り込めませんでした。ネットのつながりを確かめて、もう一度起動してください。');
}

mkdirSync(site, { recursive: true });
copyFileSync(path.join(here, 'site.wrangler.toml'), path.join(site, 'wrangler.toml'));
writeFileSync(path.join(site, 'package.json'), '{ "private": true }\n');   // これがないと、wrangler が設定を上のフォルダーで探してしまう
writeFileSync(path.join(site, '.dev.vars'), `STREAMER_TOKEN=${TOKEN}\nADMIN_TOKEN=local-admin\nLOGIN_FAIL_MAX=1000\n`);
for (const dir of ['docs', 'functions']) if (!existsSync(path.join(site, dir))) symlinkSync(path.join(root, dir), path.join(site, dir), 'junction');

const seeded = path.join(run, 'seeded');
if (!existsSync(seeded)) {
  console.log('曲データを準備しています…');
  for (const file of ['schema.sql', 'generated/songlist_seed.sql']) {
    const r = spawnSync(process.execPath, [wrangler, 'd1', 'execute', 'songlist-dev', '--local', '--persist-to', state, '--yes', '--file', path.join(root, 'd1', file)], { cwd: site, env, encoding: 'utf8' });
    if (r.status !== 0) fail('曲データを準備できませんでした。', `${r.stdout || ''}\n${r.stderr || ''}`.slice(-1500));
  }
  writeFileSync(seeded, 'ok');
}

console.log('起動しています…');
const logFile = path.join(run, 'dev.log');
const log = createWriteStream(logFile);
function start(cwd, args) {
  const c = spawn(process.execPath, [wrangler, ...args, '--ip', '127.0.0.1'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  c.stdout.pipe(log, { end: false });
  c.stderr.pipe(log, { end: false });
  c.on('exit', () => fail('途中で止まりました。', `くわしい内容：${logFile}`));
  children.push(c);
}
start(path.join(root, 'obs-relay'), ['dev', '--port', String(RELAY_PORT), '--persist-to', state]);
await sleep(3000);
start(site, ['pages', 'dev', '--port', String(PORT), '--persist-to', state]);

let ok = false;
for (let i = 0; i < 90 && !ok; i++) {
  await sleep(1000);
  ok = !!(await get('/api/admin/obs-state'))?.ok;
}
if (!ok) fail('起動できませんでした。', `くわしい内容：${logFile}`);

console.log(`
起動しました。使っている間は、この窓を開いたままにしてください。

  セトリ操作  ${url}/obs/
  サイト      ${url}/   （「全曲リスト」→「配信者モードで選曲」）
  合言葉      ${TOKEN}   （最初に1回だけ聞かれます）

終わる時は、この窓を閉じるか Ctrl + C を押してください。`);
openBrowser();
