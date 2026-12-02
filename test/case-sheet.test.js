// 実行: node --test test/*.test.js
// js/case-sheet.js（一覧ページの手順表 PDF の配置と描画）
const test = require('node:test');
const assert = require('node:assert/strict');
const CS = require('../js/case-sheet.js');
const Sections = require('../js/case-sections.js');
const M = require('../js/cube-state.js');
const PLL = require('../js/pll-data.js');
const OLL = require('../js/oll-data.js');
const COLL = require('../js/coll-data.js');
const ZBLL = require('../js/zbll-data.js');

const BOTTOM = CS.PAGE.h - CS.PAGE.margin;
const sectionsOf = (data, byStage) => {
  const list = Sections.list(data, byStage);
  const flat = list.length === 1 && list[0].key === 'all';
  return list.map((s) => ({ title: flat ? '' : s.label || s.key, cases: s.cases }));
};
const cards = (pages) => pages.flatMap((p) => p.items.filter((it) => it.type === 'card'));

test('wrap：空白で折り返す。1 語が長すぎるときはその語で切る', () => {
  assert.deepEqual(CS.wrap("R U R' U'", 5), ['R U', "R' U'"]);
  assert.deepEqual(CS.wrap('R  U\n R', 25), ['R U R']);
  assert.deepEqual(CS.wrap('ABCDEFG H', 3), ['ABC', 'DEF', 'G H']);
  assert.deepEqual(CS.wrap('', 5), ['']);
});

test('layout：全ケースがデータの順に 1 回ずつ、1 行 4 枚。カードはページからはみ出さない（PLL・OLL・COLL・ZBLL）', () => {
  for (const [data, byStage] of [[PLL, false], [PLL, true], [OLL, false], [OLL, true], [COLL, false], [ZBLL, false], [ZBLL, true]]) {
    const secs = sectionsOf(data, byStage);
    const pages = CS.layout(secs);
    assert.deepEqual(cards(pages).map((k) => k.c.name), secs.flatMap((s) => s.cases.map((c) => c.name)));
    pages.forEach((p) => {
      const xs = new Set(p.items.filter((it) => it.type === 'card').map((it) => it.x));
      assert.ok(xs.size <= CS.COLS);
      p.items.forEach((it) => {
        if (it.type === 'card') assert.ok(it.y + it.h <= BOTTOM, `${it.c.name} がはみ出す`);
      });
    });
  }
});

test('layout：見出しのあとにはいつも同じページにカードがある（見出しだけが最後に残らない）。続きのページは (continued)', () => {
  for (const data of [PLL, ZBLL]) {
    CS.layout(sectionsOf(data, false)).forEach((p) => {
      p.items.forEach((it, i) => {
        if (it.type === 'heading') assert.equal((p.items[i + 1] || {}).type, 'card', it.text);
      });
    });
  }
  // 1 つのグループが 1 ページに入りきらないとき
  const many = [{ title: 'X', cases: Array.from({ length: 40 }, (_, i) => ({ name: 'C' + i, alg: "R U R'" })) }];
  const split = CS.layout(many);
  assert.ok(split.length >= 2);
  assert.equal(split[1].items[0].text, 'X (continued)');
  assert.equal(split[0].items[0].type, 'title'); // タイトルは 1 ページ目だけ
  assert.equal(split[1].items.filter((it) => it.type === 'title').length, 0);
});

test('layout：見出しが空の区切り（OLL の番号順）は見出しを出さない', () => {
  const pages = CS.layout(sectionsOf(OLL, false));
  assert.equal(pages.flatMap((p) => p.items).filter((it) => it.type === 'heading').length, 0);
  assert.equal(cards(pages).length, 57);
});

test('rgb：#rrggbb・#rgb → 0〜1。読めなければ黒', () => {
  assert.deepEqual(CS.rgb('#ff0000'), [1, 0, 0]);
  assert.deepEqual(CS.rgb('#0f0'), [0, 1, 0]);
  assert.deepEqual(CS.rgb('nope'), [0, 0, 0]);
});

test('create：PDF にページ数ぶんのページと、ケース名・手順の文字、ステッカーの色が入る', () => {
  const secs = [{ title: 'Edges only (EPLL)', cases: PLL.filter((c) => c.group === 'Edges only') }];
  const colorsOf = (c) => M.toImageColors(M.applyAlg(c.alg, { inverse: true, cancelRotation: true }), M.DEFAULT_SCHEME);
  const out = Buffer.from(CS.create(secs, { title: 'PLL algorithms', subtitle: '4 cases', colorsOf: colorsOf, border: '#000000' })).toString('latin1');
  assert.match(out, /\/Count 1 /);
  assert.match(out, /\(Ua\) Tj/);
  assert.match(out, /\(Edges only \\\(EPLL\\\)\) Tj/);
  // U 面の下地（キューブの色・角を丸く）と、U 面の色（Standard の U は黄色）で塗った四角形
  assert.match(out, /0 0 0 rg\n0 0 0 RG [\d.]+ w 1 j\n/);
  const [r, g, b] = CS.rgb(M.DEFAULT_SCHEME.U).map((v) => String(Math.round(v * 100) / 100));
  assert.ok(out.includes(`${r} ${g} ${b} rg\n`));
});
