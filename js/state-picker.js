// エディタ（index.html）の「色を直接指定」で、上の画像のステッカーを押して色を選ぶ。js/main.js の Vue アプリに mixin として組み込む（window.StatePicker）。
// MegaminxImageEditor 1b532b5（state-editor.js の画像のクリック）に当たる。仕様: reference/PLL_SPEC.md「色を直接指定」
//
// - 反応するのは Plan 表示のときだけ（3D などの表示は当たり判定を作っていない）。3x3 はどの種類でも、ほかの大きさ（1x1x1〜6x6x6）は
//   色を直接指定のときだけ。そのときだけカーソルを指にする（.pickable）。MegaminxImageEditor d789415
// - 手順の種類（この手順で揃う状態・手順を回した状態）で違う色を選んだら、今の画像と同じ状態を js/cube-state.js で計算して
//   faceletsU3〜faceletsB3 に書き込み、色を直接指定に切り替えてから 1 枚だけ変える（同じ色なら何もしない・種類も変えない）。
//   手順から状態を計算できるのは 3x3 だけ（srVisualizer は状態の計算を外に出していない）なので、ほかの大きさは手順の種類では押せない
// - 押したステッカー（js/plan-hit.js の hitTest。U 面と側面の上の段の縁）の色のパレットを、押した位置の下に出す。
//   パレットは下のプルダウンと同じ選択肢（u r f d l b n o t）。u〜b は画像と同じ今の配色の色で出す
// - 同じステッカーをもう一度押す・パレットの外を押す・Esc・スクロール・画面の大きさの変更で閉じる
//   （画像は画面の上に残るが、パレットはその場に置いているので、スクロールしたら閉じる）
// - 選ぶと下のプルダウンと同じ facelets（faceletsU3・faceletsR5 など、大きさごと）を書き換える（描き直しは main.js の watch）
(function () {
  'use strict';
  const H = window.PlanHit;
  const FACES = ['U', 'R', 'F', 'D', 'L', 'B']; // facelets の並び（js/cube-state.js の状態と同じ）
  const PALETTE_WIDTH = 5 * 32 + 4 * 6 + 2 * 8; // 5 列（32px・間 6px・内側 8px）。左右がはみ出さないように置くのに使う

  window.StatePicker = {
    data: () => ({
      picker: null, // 開いているパレット { face, index, left, top }。閉じていれば null
    }),
    computed: {
      // 画像のステッカーを押して色を選べるか
      canPickSticker() {
        if (this.cubeView !== 'plan') return false;
        if (this.algtype === 'state') return this.cubeSize >= 1 && this.cubeSize <= 6;
        return this.cubeSize === 3;
      },
      // 今の画像のステッカー（facelets と同じ記号・並び）。色を直接指定なら入力した値、手順の種類なら手順から計算した値。
      // 計算できない（読めない手順・3x3 以外）ときは null
      imageFacelets() {
        if (this.algtype === 'state') return null; // 色を直接指定は facelets を直接読む（pickerValue）
        if (this.cubeSize !== 3) return null;
        // 描画と同じ手順（js/editor-cases.js の algForDraw）を、描画（srVisualizer）と同じように回す（case は逆手順）
        const alg = this.algorithm ? this.algForDraw() : '';
        if (alg === null) return null;
        try {
          const state = window.CubeState.applyAlg(alg, { inverse: this.algtype === 'case' });
          return state.map((face) => face.toLowerCase());
        } catch (e) {
          return null;
        }
      },
      // パレットの選択肢（下のプルダウンと同じ並び）。u〜b は今の配色（画像と同じ色）
      pickerColors() {
        const scheme = { u: this.faceU, r: this.faceR, f: this.faceF, d: this.faceD, l: this.faceL, b: this.faceB };
        return Object.keys(this.cubeStateList).map((key) => ({ key: key, color: scheme[key] || this.cubeStateList[key] }));
      },
      // 開いているステッカーの今の色（選ばれている印を付ける）
      pickerValue() {
        if (!this.picker) return null;
        if (this.algtype !== 'state') {
          const all = this.imageFacelets;
          return all ? all[FACES.indexOf(this.picker.face) * 9 + this.picker.index] : null;
        }
        return this['facelets' + this.picker.face + this.picker.size][this.picker.index];
      },
    },
    watch: {
      // 押せなくなったら閉じる（種類・表示を変えたとき。手順の種類から色を直接指定に切り替えても 3x3 なら押せるまま）
      canPickSticker(on) {
        if (!on) this.closePicker();
      },
      // 大きさを変えたら閉じる（ステッカーの位置が変わるため）
      cubeSize() {
        this.closePicker();
      },
    },
    methods: {
      onPreviewClick(e) {
        if (!this.canPickSticker || !e.target || e.target.tagName !== 'IMG') return;
        const rect = e.target.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        // 表示は CSS で縮む（画面の高さの 35% まで）ので、表示の座標を srVisualizer の座標（-0.9〜0.9）に直す
        const x = -0.9 + ((e.clientX - rect.left) / rect.width) * 1.8;
        const y = -0.9 + ((e.clientY - rect.top) / rect.height) * 1.8;
        const hit = H.hitTest(x, y, this.dist, this.cubeSize);
        if (!hit) return; // 背景：document の click で閉じる
        if (this.algtype !== 'state' && !this.imageFacelets) return; // 読めない手順（画像は前のまま）：色を引き継げないので開かない
        e.stopPropagation();
        if (this.picker && this.picker.face === hit.face && this.picker.index === hit.index) {
          this.closePicker();
          return;
        }
        const width = document.documentElement.clientWidth;
        const left = Math.max(8, Math.min(e.clientX - PALETTE_WIDTH / 2, width - PALETTE_WIDTH - 8));
        this.picker = { face: hit.face, index: hit.index, size: this.cubeSize, left: left, top: e.clientY + 8 };
        // 今の色（無ければ先頭）にフォーカス。画面が動かないように preventScroll
        this.$nextTick(() => {
          const box = document.getElementById('stickerPicker');
          const target = box && (box.querySelector('.selected') || box.querySelector('button'));
          if (target) target.focus({ preventScroll: true });
        });
      },
      choosePickerColor(key) {
        if (!this.picker) return;
        if (key === this.pickerValue) {
          this.closePicker(); // 同じ色：何も変えない（種類も変えない）
          return;
        }
        if (this.algtype !== 'state') {
          // 手順の種類：今の画像の状態を 3x3 の facelets に写してから、色を直接指定に切り替える
          const all = this.imageFacelets;
          if (!all) {
            this.closePicker();
            return;
          }
          FACES.forEach((face, i) => {
            this['facelets' + face + '3'] = all.slice(i * 9, i * 9 + 9);
          });
          this.algtype = 'state';
        }
        this['facelets' + this.picker.face + this.picker.size][this.picker.index] = key;
        this.closePicker();
      },
      closePicker() {
        this.picker = null;
      },
    },
    mounted() {
      const close = () => {
        if (this.picker) this.closePicker();
      };
      document.addEventListener('click', (e) => {
        const box = document.getElementById('stickerPicker');
        if (box && box.contains(e.target)) return;
        close();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') close();
      });
      window.addEventListener('resize', close);
      window.addEventListener('scroll', close, { passive: true });
    },
  };
})();
