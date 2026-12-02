/*
 * 最小の PDF 書き出し（DOM 非依存）。手順表の PDF（case-sheet.js）で使う。外部ライブラリは使わない（zip-store.js と同じ方針）。
 *
 *   const doc = PdfWriter.create({ width, height, title })   ページの大きさ（pt。既定 A4 縦 595.28×841.89）
 *   doc.page()                                               新しいページ（描く前に 1 回は呼ぶ）
 *   doc.text(x, y, str, { font, size, color })               文字（y はベースライン）。font は 'regular' | 'bold' | 'mono'
 *   doc.polygon(points, { fill, stroke, width, join })       多角形（fill・stroke は [r, g, b] 0〜1。無い方は描かない。join: 'round' で角を丸く）
 *   doc.line(p1, p2, { stroke, width })                      線
 *   doc.bytes()                                              PDF ファイルの中身（Uint8Array）
 *   PdfWriter.textWidth(str, font, size)                     文字の幅（pt）
 *
 * 座標は左上が 0・下向きが正の pt で受け取り、中で PDF の座標（左下が 0）に直す。
 * 文字は PDF 標準の Type1 フォント（Helvetica・Helvetica-Bold・Courier-Bold。埋め込まない）と WinAnsiEncoding。
 * 使える文字は ASCII と – — ·（それ以外は ? にする）。ストリームは無圧縮。
 * ブラウザでは window.PdfWriter、node では module.exports として公開する。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PdfWriter = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const FONTS = { regular: ['F1', 'Helvetica'], bold: ['F2', 'Helvetica-Bold'], mono: ['F3', 'Courier-Bold'] };

  // 字幅（1000 分の 1 em。Adobe の AFM の値）。文字コード 32〜126 の順
  const HELVETICA = [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556,
    556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556,
    556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
  ];
  const HELVETICA_BOLD = [
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556,
    556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611,
    611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
  ];

  // 文字 → WinAnsi の文字コードの配列
  function encode(str) {
    return Array.from(String(str), (ch) => {
      const code = ch.charCodeAt(0);
      if (ch === '–') return 0x96; // –
      if (ch === '—') return 0x97; // —
      if (ch === '·') return 0xb7; // ·
      return code >= 32 && code <= 126 ? code : 63; // ?
    });
  }

  function charWidth(code, font) {
    if (font === 'mono') return 600;
    if (code === 0x96) return 556;
    if (code === 0x97) return 1000;
    if (code === 0xb7) return 278;
    const table = font === 'bold' ? HELVETICA_BOLD : HELVETICA;
    return table[code - 32] || 556;
  }

  function textWidth(str, font, size) {
    return (encode(str).reduce((w, code) => w + charWidth(code, font), 0) * size) / 1000;
  }

  // 数を短く書く（小数 2 桁まで）
  const num = (n) => String(Math.round(n * 100) / 100);
  const color = (c) => c.map((v) => num(Math.min(1, Math.max(0, v)))).join(' ');

  // PDF の文字列リテラル（\ ( ) をエスケープ。WinAnsi の 1 バイトの文字として書く）
  function literal(str) {
    return (
      '(' +
      encode(str)
        .map((code) => {
          const ch = String.fromCharCode(code);
          return ch === '\\' || ch === '(' || ch === ')' ? '\\' + ch : ch;
        })
        .join('') +
      ')'
    );
  }

  // latin1 の文字列 → バイト列
  function latin1(str) {
    const out = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 255;
    return out;
  }

  function create(options) {
    const opts = options || {};
    const width = opts.width || 595.28;
    const height = opts.height || 841.89;
    const pages = []; // 各ページの描画命令（文字列の配列）
    let ops = null;

    const Y = (y) => height - y;
    const path = (points) =>
      points.map((p, i) => `${num(p[0])} ${num(Y(p[1]))} ${i === 0 ? 'm' : 'l'}`).join('\n');

    const doc = {
      width: width,
      height: height,
      page() {
        ops = [];
        pages.push(ops);
        return doc;
      },
      text(x, y, str, o) {
        const t = o || {};
        const font = FONTS[t.font] ? t.font : 'regular';
        ops.push(`BT ${color(t.color || [0, 0, 0])} rg /${FONTS[font][0]} ${num(t.size || 10)} Tf ${num(x)} ${num(Y(y))} Td ${literal(str)} Tj ET`);
        return doc;
      },
      polygon(points, o) {
        const s = o || {};
        const cmd = s.fill && s.stroke ? 'b' : s.fill ? 'f' : 's';
        let pre = '';
        if (s.fill) pre += `${color(s.fill)} rg\n`;
        if (s.stroke) pre += `${color(s.stroke)} RG ${num(s.width || 1)} w ${s.join === 'round' ? 1 : 0} j\n`;
        ops.push(`${pre}${path(points)}\n${cmd}`);
        return doc;
      },
      line(p1, p2, o) {
        const s = o || {};
        ops.push(`${color(s.stroke || [0, 0, 0])} RG ${num(s.width || 1)} w\n${path([p1, p2])}\nS`);
        return doc;
      },
      bytes() {
        const objects = []; // 各オブジェクトの本文（latin1 の文字列）。番号は添字 + 1
        const add = (body) => {
          objects.push(body);
          return objects.length;
        };
        const catalog = add(null);
        const pagesObj = add(null);
        const fontObjs = Object.keys(FONTS).map((k) =>
          add(`<< /Type /Font /Subtype /Type1 /BaseFont /${FONTS[k][1]} /Encoding /WinAnsiEncoding >>`)
        );
        const fontDict = Object.keys(FONTS)
          .map((k, i) => `/${FONTS[k][0]} ${fontObjs[i]} 0 R`)
          .join(' ');
        const kids = (pages.length ? pages : [[]]).map((list) => {
          const content = list.join('\n');
          const stream = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
          return add(
            `<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${num(width)} ${num(height)}] ` +
              `/Resources << /Font << ${fontDict} >> >> /Contents ${stream} 0 R >>`
          );
        });
        objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
        objects[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
        const info = add(`<< /Title ${literal(opts.title || '')} /Producer (VisualCube Editor) >>`);

        let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
        const offsets = objects.map((body, i) => {
          const at = out.length;
          out += `${i + 1} 0 obj\n${body}\nendobj\n`;
          return at;
        });
        const xref = out.length;
        out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
        offsets.forEach((at) => {
          out += `${String(at).padStart(10, '0')} 00000 n \n`;
        });
        out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
        return latin1(out);
      },
    };
    return doc;
  }

  return { create: create, textWidth: textWidth, encode: encode };
});
