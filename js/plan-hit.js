/*
 * Plan 表示（上から見た図）の画像で、ある位置にあるステッカーを調べる（当たり判定）。DOM 非依存。
 * エディタの「色を直接指定」で、上の画像のステッカーを押して色を選ぶのに使う（js/state-picker.js）。
 * 仕様: reference/PLL_SPEC.md「色を直接指定」
 *
 *   PlanHit.polygons(dist, size)        Plan 表示に出るステッカーの多角形 [{ face, index, points: [[x, y] × 4] }]
 *                                       U 面の size×size 枚と、側面（R・F・L・B）の上の段の size 枚ずつ（縁に細く出る分）
 *   PlanHit.hitTest(x, y, dist, size)   その位置のステッカー { face, index }。無ければ null
 *   PlanHit.shapes(dist, size)          描く形（srVisualizer の Plan 表示と同じに縮めたもの）。一覧ページの手順表 PDF（js/case-sheet.js）で使う
 *                                       { outline: [[x, y] × 4], stickers: [{ face, index, points }] }
 *                                       outline は U 面の下地（キューブの色で塗り、太い線で縁取る）、stickers は U 面（縮めて 0.85 倍）と縁（0.94 倍）
 *     x・y は srVisualizer の画像の座標（viewbox は -0.9〜0.9。画像の左上が (-0.9, -0.9)、右下が (0.9, 0.9)）
 *     dist はエディタの Distance（srVisualizer の dist。既定 5）、size はパズルの大きさ（1〜。既定 3）
 *     face は 'U' | 'R' | 'F' | 'L' | 'B'、index はその面の facelets の番号（0〜size²−1。srVisualizer の facelets の並び）
 *
 * 座標の計算は srVisualizer（library/srVisualizer.min.js。src/cube/geometry.ts・drawing.ts）の Plan 表示と同じ：
 *   x 軸で -90° 回し、dist だけ奥に置いて投影する。U 面は n×n のマス、側面は上の段のマスを外へ 0.2 ずらした縁。
 *   描くときはマスを 0.85（縁は 0.94）倍に縮めて隙間を空けるが、当たり判定は縮めない（隙間を押しても近いステッカーになるように）
 * ブラウザでは window.PlanHit、node では module.exports として公開する。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.PlanHit = api;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULT_DIST = 5;
  const DEFAULT_SIZE = 3;
  // 面の外向きのベクトル（srVisualizer の defaultFaceRotations）
  const FACE_VECTORS = { U: [0, -1, 0], R: [1, 0, 0], F: [0, 0, -1], L: [-1, 0, 0], B: [0, 0, 1] };
  const RIM_OFFSET = 0.2; // 縁を外へずらす量（renderOLLStickers）

  // srVisualizer の makeStickerPosition
  function stickerPosition(face, N, x, y) {
    switch (face) {
      case 'U':
        return [x, 0, N - y];
      case 'R':
        return [N, y, x];
      case 'F':
        return [x, y, 0];
      case 'L':
        return [0, y, N - x];
      case 'B':
        return [N - x, y, N];
      default:
        throw new Error('unknown face: ' + face);
    }
  }
  // x 軸で -90° 回す（Plan 表示の viewportRotations。srVisualizer の rotate）
  function rotatePlan(p) {
    const r = -Math.PI / 2;
    return [p[0], p[2] * Math.sin(r) + p[1] * Math.cos(r), p[2] * Math.cos(r) - p[1] * Math.sin(r)];
  }
  // 面の格子点（(N+1)×(N+1)。[row][col]）を画像の座標にする（srVisualizer の makeFaceStickers）
  function faceGrid(face, N, dist) {
    const grid = [];
    for (let row = 0; row <= N; row++) {
      grid[row] = [];
      for (let col = 0; col <= N; col++) {
        let p = stickerPosition(face, N, row, col).map((v) => (v - N / 2) / N);
        p = rotatePlan(p);
        p = [p[0], p[1], p[2] + dist];
        grid[row][col] = [(p[0] * dist) / p[2], (p[1] * dist) / p[2]];
      }
    }
    return grid;
  }
  const add = (p, v) => [p[0] + v[0], p[1] + v[1]];

  function polygons(dist, size) {
    const d = Number.isFinite(dist) && dist > 0 ? dist : DEFAULT_DIST;
    const N = Number.isInteger(size) && size > 0 ? size : DEFAULT_SIZE;
    const list = [];
    // U 面：renderFaceStickers と同じく、マス (i, j) は grid[j][i]〜grid[j+1][i+1]、番号は i * N + j
    const u = faceGrid('U', N, d);
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        list.push({ face: 'U', index: i * N + j, points: [u[j][i], u[j + 1][i], u[j + 1][i + 1], u[j][i + 1]] });
      }
    }
    // 側面の上の段の縁：renderOLLStickers と同じく、grid[i][0]〜grid[i+1][1] の外側を面の向きへ 0.2 ずらす。番号は i
    ['R', 'F', 'L', 'B'].forEach((face) => {
      const g = faceGrid(face, N, d);
      const v3 = rotatePlan(FACE_VECTORS[face]);
      const v = [v3[0] * RIM_OFFSET, v3[1] * RIM_OFFSET];
      for (let i = 0; i < N; i++) {
        list.push({ face: face, index: i, points: [g[i][0], g[i + 1][0], add(g[i + 1][1], v), add(g[i][1], v)] });
      }
    });
    return list;
  }

  // 凸な四角形の中か（辺の上も中とみなす）
  function inside(points, x, y) {
    let sign = 0;
    for (let k = 0; k < points.length; k++) {
      const a = points[k];
      const b = points[(k + 1) % points.length];
      const cross = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
      if (Math.abs(cross) < 1e-12) continue;
      const s = cross > 0 ? 1 : -1;
      if (sign && s !== sign) return false;
      sign = s;
    }
    return true;
  }

  // 点 p を中心 c から f 倍にする（srVisualizer の transScale）
  const scaleAt = (p, c, f) => [c[0] + (p[0] - c[0]) * f, c[1] + (p[1] - c[1]) * f];
  const STICKER_SCALE = 0.85; // U 面のマス（renderFaceStickers）
  const RIM_SCALE = 0.94; // 縁（renderOLLStickers）・U 面の下地（outlineWidth）

  // srVisualizer の Plan 表示と同じ形：U 面の下地、U 面のマス（中心から 0.85 倍）、縁（ずらす前の四角形の中心から 0.94 倍にしてから外へずらす）
  function shapes(dist, size) {
    const d = Number.isFinite(dist) && dist > 0 ? dist : DEFAULT_DIST;
    const N = Number.isInteger(size) && size > 0 ? size : DEFAULT_SIZE;
    const u = faceGrid('U', N, d);
    const center = [(u[0][0][0] + u[N][N][0]) / 2, (u[0][0][1] + u[N][N][1]) / 2];
    const outline = [u[0][0], u[N][0], u[N][N], u[0][N]].map((p) => scaleAt(p, center, RIM_SCALE));
    const stickers = [];
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const c = [(u[j][i][0] + u[j + 1][i + 1][0]) / 2, (u[j][i][1] + u[j + 1][i + 1][1]) / 2];
        const points = [u[j][i], u[j + 1][i], u[j + 1][i + 1], u[j][i + 1]].map((p) => scaleAt(p, c, STICKER_SCALE));
        stickers.push({ face: 'U', index: i * N + j, points: points });
      }
    }
    ['R', 'F', 'L', 'B'].forEach((face) => {
      const g = faceGrid(face, N, d);
      const v3 = rotatePlan(FACE_VECTORS[face]);
      const v = [v3[0] * RIM_OFFSET, v3[1] * RIM_OFFSET];
      for (let i = 0; i < N; i++) {
        const c = [(g[i][0][0] + g[i + 1][1][0]) / 2, (g[i][0][1] + g[i + 1][1][1]) / 2];
        const at = (p) => scaleAt(p, c, RIM_SCALE);
        stickers.push({ face: face, index: i, points: [at(g[i][0]), at(g[i + 1][0]), add(at(g[i + 1][1]), v), add(at(g[i][1]), v)] });
      }
    });
    return { outline: outline, stickers: stickers };
  }

  function hitTest(x, y, dist, size) {
    const hit = polygons(dist, size).find((p) => inside(p.points, x, y));
    return hit ? { face: hit.face, index: hit.index } : null;
  }

  return { polygons, hitTest, shapes };
});
