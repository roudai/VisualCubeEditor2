# サイト全体の仕様

## 公開先
- 公開は GitHub Pages で、独自ドメイン `https://visualcube.roudai.net/`。GitHub Pages は `/pll` で `pll.html` を返すので、ページへのリンクには `.html` を付けない（ローカルの `tools/serve.js` も同じ形で返す）
  - ドメインはリポジトリ直下の `CNAME`（中身は `visualcube.roudai.net` の 1 行）で決まる。消すと独自ドメインが外れるので消さない
  - Megaminx Image Editor は別のドメイン `https://megaminx.roudai.net/`（MegaminxImageEditor cf85890 で `roudai.github.io` から移った）。ドメインが別なので localStorage は共有しない。ログイン（Firebase・Facebook アプリ）は共通なので、承認済みドメイン・アプリドメインには両方を入れる（reference/CLOUD_SYNC_SPEC.md「Firebase の設定」）
  - 手順表 PDF のフッター・リンクのカード（OGP）の URL もこのドメインで書く

## テーマ（ライト・ダーク）
MegaminxImageEditor ab7e86f から移植。

- 全ページのナビバーの言語の切り替え（EN / JA）のすぐ隣に、ボタンを 1 つ（`#themeSwitch`。言語と同じ形 `.lang-switch`。言語と一緒に `.nav-switches` にまとめ、スマホのメニューの中でも 1 行）。アイコンは押したあとのテーマ（ライトのときは月、ダークのときは太陽）。説明（title・aria-label）は「ダークにする（今は端末の設定に合わせています）」など。押すたび・言語を切り替えるたびに作り直す（`I18N.onChange`）
- 既定は OS の設定（`prefers-color-scheme`）に合わせる（自動）。OS を切り替えると、開いているページもすぐ変わる
- 押すと今と反対のテーマにする。**選んだテーマが OS と同じなら、保存を消して自動に戻す**（`Theme.toggled`）。「自動」のボタンを置かずに、OS に合わせる状態へ戻れるように
- OS の側が変わって、選んだテーマと同じになったときも自動に戻す（`Theme.followOs`。開いたときにも確かめる）。例：昼（OS がライト）にダークを選び、夜に OS がダークになったら、翌朝は OS に合わせてライトに戻る。時刻で外観が変わるスマホで、いちど選ぶと昼も夜も固定になってしまわないように
- 選んだものは localStorage の `visualcube-editor:theme`（`light` / `dark`。自動なら保存しない）。**アカウントには同期しない**（見る端末の都合なので端末ごと。スマホはダーク・パソコンはライトなどにできる）：store.js の `NAMES` に入れないので、`snapshot` にも出ず、同期の読み込み（`replace`）でも消えない。プライバシーポリシーの「保存する情報」にも入らない。別のタブで変えたら `storage` イベントで合わせる
- 仕組み：`js/theme.js` を各ページの `<head>`（`booting` の script のあと、`css/common.css` の前）で、ふつうの `<script>` として読み、描く前に `<html>` に `data-bs-theme="light|dark"` を付ける（ダークで白く光らないように）。Bootstrap 5.3 の部品はこれで切り替わる。`<meta name="color-scheme" content="light dark">` でスクロールバー・フォームの部品も合わせる
- 色：`css/common.css` の先頭の `:root` に色のトークン（`--mx-text*` 文字・`--mx-bg*` 背景・`--mx-line*` 枠・意味のある色 `--mx-success-*`・`--mx-danger-*`・`--mx-warn-*`・`--mx-primary-*` など）を置き、`[data-bs-theme="dark"]` でダークの値に上書きする（名前は移植元と同じ）。ライトの値は、トークンにする前に直接書いていた色そのまま（ライトの見た目は変えていない。トークンをライトの値に戻した CSS が、足した部分を除いて元と一致することを確かめた）。ページだけの色は各 CSS の `:root`（記録のグラフ `--stats-*`、練習のタイマー `--practice-*`、一覧の習得の状態 `--status-*`）。使い方の囲み（`.guide-tip`）・一覧の習得済みのグループのボタンは、ダークのときの見た目を別に書く
  - 新しく色を書くときは直接書かず、トークンを使う（無ければ足して、ダークの値も決める）。色付きのボタン・札の上の白い文字、影、フォーカスの青い枠はそのままでよい
  - ナビバーは `bg-body-tertiary`（`bg-light` はダークでも明るいままなので使わない）。エディタの上に残す画像の欄（`.editor-preview`）は `bg-white` をやめ、`--mx-bg` の背景にする
- テーマで変えないもの：キューブの画像（エディタ・一覧・練習・記録。線の色・背景はエディタの設定のまま）、ダウンロードする PNG・ZIP、エディタの色の見本・色を選ぶ欄の色、ログインのボタンの各サービスの色

## リンクのカード（OGP）
MegaminxImageEditor 7ada77d から移植。

- note・X・Facebook などにリンクを貼ったときにサムネイル付きのカードを出すため、全 10 ページの `<head>` の `<title>` のすぐ後に `description`・`og:type`・`og:site_name`・`og:title`・`og:description`・`og:url`・`og:image`（と大きさ）・`og:locale`・`twitter:card`（`summary_large_image`）を書く
  - カードを作る側は JS を実行しないので、ページの言語の切り替えは効かない。日本語で書く（`og:title` は `js/i18n.js` の日本語の `title.*` と同じ）
  - タイトル・説明・`og:url` はページごと、画像は全ページ共通の `img/ogp.png`
  - `og:url`・`og:image` は完全な URL が要るので、公開先 `https://visualcube.roudai.net/` で書く（ページは `https://visualcube.roudai.net/pll` のように `.html` なし。GitHub Pages と `tools/serve.js` はこの形で返す）
  - 一覧の説明のケースの数（PLL 21・OLL 57・COLL 40・ZBLL 472）は、データを増やしたら直す
- 画像 `img/ogp.png`：1200×630。崩した 3x3 の立体図（`library/srVisualizer.min.js` の既定の表示・配色。ファビコンと同じ雰囲気）とサイト名。サービスによっては真ん中の正方形だけに切り抜くので、絵と文字は真ん中の 630×630 に収める
  - 作り直すとき：`node tools/serve.js` → `tools/ogp.html` を開いて「保存」で `img/ogp.png` に置き換える。ヘッドレスの Chrome で作るコマンドはこのページの頭のコメントにある
- カードはリンクを貼ったときに作られ、サービスが覚えておく。画像・文を変えたあと、すでに貼ったリンクは貼り直さないと変わらない
