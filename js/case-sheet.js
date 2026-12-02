/*
 * 手順表の PDF（一覧ページの「手順表 PDF」。DOM 非依存）。仕様: reference/PLL_SPEC.md「手順表 PDF」
 * 一覧で表示しているケースを、見出し（グループ・段階）ごとに A4 縦・1 行 4 枚のカード（画像・ケース名・手順）で並べる。
 * PLL・OLL・COLL・ZBLL 共通。見出しが空（OLL の番号順）の区切りは見出しを出さない。
 *
 *   CaseSheet.layout(sections, opts)  ページごとの配置 [{ items: [...] }]（node でテストする）
 *       sections = [{ title: 'Edges only (EPLL)', cases: [{ name, alg }, ...] }, ...]（並びはそのまま。title が '' なら見出し無し）
 *       items は { type: 'title' } / { type: 'heading', x, y, w, text } / { type: 'card', x, y, w, h, c, lines }
 *       （x・y はカード・見出しの左上の pt。lines は折り返した手順）
 *   CaseSheet.wrap(alg, max)          手順を 1 行 max 文字までに折り返す（空白で区切る。長すぎる語はそこで切る）
 *   CaseSheet.create(sections, opts)  PDF の中身（Uint8Array）
 *       opts = { title, subtitle, colorsOf(c) → { ucolor, scolor }, border, footer }
 *
 * 文字は英語だけ（PdfWriter は日本語のフォントを持たない。ケース名・手順・グループ名は英数字。段階の名前は英語で渡す）。
 * 画像は PlanHit.shapes（srVisualizer の Plan 表示と同じ形）のベクター（印刷しても線がにじまない）。背景は白。
 * 色は CubeDraw.stickerColors で srVisualizer の 54 枚の並びにしてから、各ステッカーの色を引く（一覧の画像と同じ）。
 * ブラウザでは window.CaseSheet、node では module.exports として公開する。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./pdf-writer.js'), require('./plan-hit.js'), require('./cube-draw.js'));
  } else {
    root.CaseSheet = factory(root.PdfWriter, root.PlanHit, root.CubeDraw);
  }
})(typeof self !== 'undefined' ? self : this, function (PDF, H, D) {
  'use strict';

  // 大きさ（pt）。A4 縦
  const PAGE = { w: 595.28, h: 841.89, margin: 36 };
  const COLS = 4;
  const GAP = 8; // カードの間
  const COL_W = (PAGE.w - 2 * PAGE.margin - (COLS - 1) * GAP) / COLS;
  const CARD = { pad: 6, image: 84, nameGap: 4, name: 10, nameLine: 13, alg: 7.5, algLine: 9.5 };
  const ALG_CHARS = Math.floor((COL_W - 2 * CARD.pad) / (CARD.alg * 0.6)); // Courier は 1 文字 0.6 em
  const TITLE_H = 44; // 1 ページ目の上のタイトルの高さ
  const HEADING_H = 22; // 見出しの高さ
  const SECTION_GAP = 10; // 見出しの前の空き
  const BOTTOM = PAGE.h - PAGE.margin - 10; // ここより下には置かない（下はページ番号）

  function wrap(alg, max) {
    const lines = [];
    let line = '';
    String(alg || '')
      .split(/\s+/)
      .filter(Boolean)
      .forEach((word) => {
        while (word.length > max) {
          if (line) lines.push(line);
          lines.push(word.slice(0, max));
          word = word.slice(max);
          line = '';
        }
        if (!line) line = word;
        else if (line.length + 1 + word.length <= max) line += ' ' + word;
        else {
          lines.push(line);
          line = word;
        }
      });
    if (line) lines.push(line);
    return lines.length ? lines : [''];
  }

  const cardHeight = (lines) =>
    CARD.pad + CARD.image + CARD.nameGap + CARD.nameLine + lines.length * CARD.algLine + CARD.pad;

  function layout(sections) {
    const pages = [];
    let page = null;
    let y = 0;
    const newPage = () => {
      page = { items: [] };
      pages.push(page);
      y = PAGE.margin;
    };
    newPage();
    page.items.push({ type: 'title', x: PAGE.margin, y: y });
    y += TITLE_H;

    const heading = (text) => {
      if (!text) return; // 見出しの無い区切り（OLL の番号順）
      page.items.push({ type: 'heading', x: PAGE.margin, y: y, w: PAGE.w - 2 * PAGE.margin, text: text });
      y += HEADING_H;
    };

    sections.forEach((s) => {
      const rows = [];
      for (let i = 0; i < s.cases.length; i += COLS) {
        const cards = s.cases.slice(i, i + COLS).map((c) => ({ c: c, lines: wrap(c.alg, ALG_CHARS) }));
        rows.push({ cards: cards, h: Math.max(...cards.map((k) => cardHeight(k.lines))) });
      }
      if (!rows.length) return;
      // 見出しと最初の行は同じページに（見出しだけがページの最後に残らないように）
      // 前に見出し・カードがあるときだけ空ける
      const gap = page.items.some((it) => it.type !== 'title') ? SECTION_GAP : 0;
      const headingH = s.title ? HEADING_H : 0;
      if (y + gap + headingH + rows[0].h > BOTTOM) newPage();
      else y += gap;
      heading(s.title);
      rows.forEach((row) => {
        // 行はページをまたがない。次のページの頭には見出しを続きとして出し直す
        if (y + row.h > BOTTOM) {
          newPage();
          heading(s.title && s.title + ' (continued)');
        }
        row.cards.forEach((k, i) => {
          page.items.push({ type: 'card', x: PAGE.margin + i * (COL_W + GAP), y: y, w: COL_W, h: row.h, c: k.c, lines: k.lines });
        });
        y += row.h + GAP;
      });
    });
    return pages;
  }

  // 画像：srVisualizer の Plan 表示（viewbox -0.9〜0.9、dist 5、3x3）と同じ形・線の太さ
  const VIEW = 1.8;
  const DIST = 5;
  const OUTLINE_WIDTH = 0.1; // U 面の下地の縁（キューブの色）
  const RIM_WIDTH = 0.02; // 縁のステッカーの線（キューブの色）
  const SHAPES = H.shapes(DIST, 3);
  const BASE = { U: 0, R: 9, F: 18, D: 27, L: 36, B: 45 }; // srVisualizer の 54 枚の並びでの各面の先頭

  // #rrggbb（#rgb も）→ [r, g, b]（0〜1）。読めなければ黒
  function rgb(color) {
    let hex = String(color || '').trim();
    if (/^#[0-9a-f]{3}$/i.test(hex)) hex = '#' + hex.slice(1).replace(/./g, (c) => c + c);
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!m) return [0, 0, 0];
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  }

  // 画像を (ox, oy) を左上、一辺 size の正方形に描く
  function drawImage(doc, ox, oy, size, colors, borderColor) {
    const k = size / VIEW;
    const at = (p) => [ox + (p[0] + VIEW / 2) * k, oy + (p[1] + VIEW / 2) * k];
    const border = rgb(borderColor);
    const fills = D.stickerColors(colors.ucolor, colors.scolor, borderColor);
    doc.polygon(SHAPES.outline.map(at), { fill: border, stroke: border, width: OUTLINE_WIDTH * k, join: 'round' });
    SHAPES.stickers.forEach((st) => {
      const fill = fills[BASE[st.face] + st.index];
      if (!fill || fill === 'transparent') return;
      if (st.face === 'U') doc.polygon(st.points.map(at), { fill: rgb(fill) });
      else doc.polygon(st.points.map(at), { fill: rgb(fill), stroke: border, width: RIM_WIDTH * k, join: 'round' });
    });
  }

  const GRAY = [0.42, 0.46, 0.49]; // #6c757d
  const LINE = [0.87, 0.89, 0.9]; // #dee2e6

  function create(sections, options) {
    const opts = options || {};
    const doc = PDF.create({ width: PAGE.w, height: PAGE.h, title: opts.title || '' });
    const pages = layout(sections);
    const center = (text, cx, y, font, size, color) =>
      doc.text(cx - PDF.textWidth(text, font, size) / 2, y, text, { font: font, size: size, color: color });

    pages.forEach((p, index) => {
      doc.page();
      p.items.forEach((it) => {
        if (it.type === 'title') {
          doc.text(it.x, it.y + 16, opts.title || '', { font: 'bold', size: 16 });
          if (opts.subtitle) doc.text(it.x, it.y + 31, opts.subtitle, { size: 9, color: GRAY });
        } else if (it.type === 'heading') {
          doc.text(it.x, it.y + 13, it.text, { font: 'bold', size: 11 });
          doc.line([it.x, it.y + 17], [it.x + it.w, it.y + 17], { stroke: LINE, width: 0.75 });
        } else {
          const { x, y, w, h } = it;
          doc.polygon([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], { stroke: LINE, width: 0.75 });
          // 画像（ベクター）
          const colors = opts.colorsOf ? opts.colorsOf(it.c) : null;
          if (colors) drawImage(doc, x + (w - CARD.image) / 2, y + CARD.pad, CARD.image, colors, opts.border || '#000000');
          let ty = y + CARD.pad + CARD.image + CARD.nameGap + CARD.name;
          center(it.c.name, x + w / 2, ty, 'bold', CARD.name);
          ty += CARD.nameLine - CARD.name + CARD.alg + 1;
          it.lines.forEach((line) => {
            center(line, x + w / 2, ty, 'mono', CARD.alg);
            ty += CARD.algLine;
          });
        }
      });
      // 下：左にサイト、右にページ番号
      const fy = PAGE.h - PAGE.margin + 12;
      if (opts.footer) doc.text(PAGE.margin, fy, opts.footer, { size: 7.5, color: GRAY });
      const num = `${index + 1} / ${pages.length}`;
      doc.text(PAGE.w - PAGE.margin - PDF.textWidth(num, 'regular', 7.5), fy, num, { size: 7.5, color: GRAY });
    });
    return doc.bytes();
  }

  return { layout: layout, wrap: wrap, create: create, rgb: rgb, PAGE: PAGE, COLS: COLS, ALG_CHARS: ALG_CHARS };
});
