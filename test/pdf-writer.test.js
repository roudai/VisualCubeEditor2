// 実行: node --test test/*.test.js
// js/pdf-writer.js（手順表の PDF の書き出し）
const test = require('node:test');
const assert = require('node:assert/strict');
const PDF = require('../js/pdf-writer.js');

const text = (bytes) => Buffer.from(bytes).toString('latin1');

test('bytes：ヘッダー・ページ数・xref のオフセットが各オブジェクトの位置と一致する', () => {
  const doc = PDF.create({ title: 'T' });
  doc.page().text(10, 20, 'A1+');
  doc.page().polygon([[0, 0], [10, 0], [10, 10]], { fill: [1, 0, 0], stroke: [0, 0, 0], width: 1 });
  const out = text(doc.bytes());
  assert.match(out, /^%PDF-1\.4\n/);
  assert.match(out, /\/Count 2 /);
  assert.match(out, /%%EOF\n$/);
  const xref = Number(/startxref\n(\d+)\n/.exec(out)[1]);
  assert.equal(out.slice(xref, xref + 4), 'xref');
  const entries = out.slice(xref).split('\n').filter((l) => / 00000 n $/.test(l));
  entries.forEach((l, i) => assert.equal(out.slice(Number(l.slice(0, 10))).startsWith(`${i + 1} 0 obj\n`), true, `obj ${i + 1}`));
  // ストリームの /Length が中身のバイト数と合う
  const re = /<< \/Length (\d+) >>\nstream\n/g;
  let m;
  while ((m = re.exec(out))) assert.equal(out.slice(re.lastIndex + Number(m[1]), re.lastIndex + Number(m[1]) + 10), '\nendstream');
});

test('text：座標は上が 0（PDF の下が 0 に直す）。( ) \\ はエスケープ、– · は WinAnsi、ほかの文字は ?', () => {
  const doc = PDF.create({ width: 100, height: 200 });
  doc.page().text(10, 50, "R' (U2) \\ F2–5 · あ", { font: 'mono', size: 8 });
  const out = text(doc.bytes());
  assert.match(out, /\/F3 8 Tf 10 150 Td \(R' \\\(U2\\\) \\\\ F2\x965 \xb7 \?\) Tj/);
  assert.match(out, /\/BaseFont \/Courier-Bold /);
});

test('textWidth：Helvetica の字幅（AFM）。Courier は 1 文字 0.6 em', () => {
  assert.equal(PDF.textWidth('A', 'regular', 10), 6.67);
  assert.equal(PDF.textWidth('i', 'regular', 1000), 222);
  assert.equal(PDF.textWidth('i', 'bold', 1000), 278);
  assert.equal(PDF.textWidth("R U R'", 'mono', 10), 36);
});

test('polygon：join が round なら線の角を丸くする（1 j）。ほかは 0 j', () => {
  const doc = PDF.create();
  doc.page().polygon([[0, 0], [10, 0], [10, 10]], { fill: [0, 0, 0], stroke: [0, 0, 0], width: 2, join: 'round' });
  doc.polygon([[0, 0], [10, 0], [10, 10]], { stroke: [0, 0, 0] });
  doc.polygon([[0, 0], [10, 0], [10, 10]], { fill: [1, 1, 1] });
  const out = text(doc.bytes());
  assert.match(out, /0 0 0 RG 2 w 1 j\n0 841\.89 m/);
  assert.match(out, /0 0 0 RG 1 w 0 j\n/);
  assert.match(out, /1 1 1 rg\n0 841\.89 m\n10 841\.89 l\n10 831\.89 l\nf/);
});
