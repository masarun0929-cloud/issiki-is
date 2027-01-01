import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePack, cleanCss } from '../docs/obs/pack.js';

/** テスト用のごく小さな DOM。parsePack が使う操作だけを持つ */
class El {
  constructor(localName, attrs = {}, children = []) {
    this.localName = localName;
    this._attrs = new Map(Object.entries(attrs));
    this.children = [];
    this.parent = null;
    for (const child of children) this.append(child);
  }
  append(child) { child.parent = this; this.children.push(child); return child; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(c => c !== this); }
  get attributes() { return [...this._attrs].map(([name, value]) => ({ name, value })); }
  hasAttribute(name) { return this._attrs.has(name); }
  getAttribute(name) { return this._attrs.has(name) ? this._attrs.get(name) : null; }
  setAttribute(name, value) { this._attrs.set(name, String(value)); }
  removeAttribute(name) { this._attrs.delete(name); }
  get firstElementChild() { return this.children[0] || null; }
  get textContent() { return this._text || ''; }
  set textContent(value) { this._text = String(value); }
  querySelectorAll(selector) {
    const out = [];
    const match = el => {
      if (selector === '*') return true;
      if (selector === 'style') return el.localName === 'style';
      const attr = selector.match(/^\[([\w-]+)="([^"]*)"\]$/);
      if (attr) return el.getAttribute(attr[1]) === attr[2];
      return el.localName === selector;
    };
    const walk = node => { for (const c of node.children) { if (match(c)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

function fakeParse(root) {
  return () => ({ querySelector: (selector) => (selector === 'obs-design' ? (root.localName === 'obs-design' ? root : null) : root.querySelector(selector)) });
}

const styleEl = (css) => Object.assign(new El('style'), { textContent: css });

test('parsePack: スクリプト・イベント属性・外部CSSを落とし、data: と #参照は残す', () => {
  const css = `@import url("https://evil.example/x.css");
    .a { background: url("https://evil.example/a.png"); mask: url("data:image/svg+xml,%3Csvg%3E"); fill: url(#grad); }
    .b { background: url(//evil.example/b.png); }`;
  const script = new El('script', { src: 'https://evil.example/x.js' });
  const title = new El('p', { 'data-text': 'title' });
  const body = new El('div', {
    style: 'background:url(https://evil.example/inline.png); color:red',
    onclick: 'alert(1)',
    'data-link': 'https://evil.example/',
  }, [title, script]);
  const root = new El('obs-design', { name: 'テスト', width: '480', height: '640', color: '#123456' }, [styleEl(css), body]);

  const pack = parsePack('', fakeParse(root));
  assert.equal(pack.name, 'テスト');
  assert.deepEqual([pack.width, pack.height], [480, 640]);
  assert.equal(pack.color, '#123456');
  // スクリプトは消える
  assert.equal(root.querySelector('script'), null);
  // イベント属性・外部URL属性は消える
  assert.equal(body.getAttribute('onclick'), null);
  assert.equal(body.getAttribute('data-link'), null);
  // style 属性の外部URLは none に
  assert.equal(body.getAttribute('style'), 'background:none; color:red');
  // CSS から @import と外部URLが消え、data: と #参照は残る
  assert.doesNotMatch(pack.css, /evil\.example/);
  assert.match(pack.css, /mask:\s*url\("data:image\/svg\+xml/);
  assert.match(pack.css, /fill:\s*url\(#grad\)/);
  // style 要素は本文から除去される
  assert.equal(root.querySelector('style'), null);
});

test('parsePack: 大きさ・色・透明度の不正値は安全な既定値になる', () => {
  const body = new El('div', {}, [new El('p', { 'data-text': 'title' })]);
  const root = new El('obs-design', { width: '10', height: '99999', color: 'red', alpha: '150' }, [body]);
  const pack = parsePack('', fakeParse(root));
  assert.deepEqual([pack.width, pack.height], [480, 640]);
  assert.equal(pack.color, '#6fb7ff');
  assert.equal(pack.alpha, 100);
  assert.equal(pack.name, '名前なし');
});

test('parsePack: デザインファイルでない・曲名の場所がない場合は弾く', () => {
  assert.throws(() => parsePack('', fakeParse(new El('div'))), /デザインのファイルではありません/);
  const root = new El('obs-design', {}, [new El('div')]);
  assert.throws(() => parsePack('', fakeParse(root)), /data-text="title"/);
});

test('cleanCss: url() の引用符の形によらず外部だけを none にする', () => {
  assert.equal(cleanCss('a{background:url(https://x.test/a)}'), 'a{background:none}');
  assert.equal(cleanCss("a{background:url('http://x.test/a')}"), 'a{background:none}');
  assert.equal(cleanCss('a{background:url("//x.test/a")}'), 'a{background:none}');
  assert.equal(cleanCss('a{background:url(javascript:alert)}'), 'a{background:none}');
  assert.equal(cleanCss('a{background:url(art/a.webp)}'), 'a{background:url(art/a.webp)}');
  assert.equal(cleanCss('a{mask:url("data:image/svg+xml,%3Csvg%3E")}'), 'a{mask:url("data:image/svg+xml,%3Csvg%3E")}');
  assert.equal(cleanCss('a{fill:url(#g)}'), 'a{fill:url(#g)}');
  assert.equal(cleanCss('@import "x.css"; a{color:red}'), ' a{color:red}');
});
