// プライバシーポリシーのページ（privacy.html）：アカウントのデータの削除（本文の言語の切り替えは legal.js）。
// 削除は js/cloud-sync.js の CloudSync.deleteAccount() を使う（ログイン中だけ）。
// 押し間違えを防ぐため、1回目で確認を出し、「削除する」をもう一度押したときに削除する（ブラウザの確認ダイアログは使わない）。
(function () {
  'use strict';
  const I = window.I18N;
  const $ = (id) => document.getElementById(id);

  let confirming = false;
  let busy = false;
  let clearLocal = true; // このブラウザのデータも消すか（確認のチェック。既定はオン）
  let focusNext = null; // 描き直したあとにフォーカスを移す先（'cancel'・'delete'・'message'）。ボタンを作り直すとフォーカスが外れるため

  const button = (key, className, onClick, name) => {
    const b = document.createElement('button');
    if (name) b.dataset.focus = name;
    b.type = 'button';
    b.className = 'btn btn-sm ' + className;
    I.set(b, key);
    b.disabled = busy;
    b.addEventListener('click', onClick);
    return b;
  };

  function setMessage(key, kind, params) {
    const m = $('deleteMessage');
    if (!key) {
      m.textContent = '';
      delete m.dataset.i18n;
      return;
    }
    m.className = `small mt-2 delete-msg-${kind || 'ok'}`; // error・ok・info（プライバシーポリシーのページの CSS）
    I.set(m, key, params);
  }

  function renderDelete() {
    const sync = window.CloudSync ? window.CloudSync.state() : null;
    const status = $('deleteStatus');
    const actions = $('deleteActions');
    actions.replaceChildren();
    render(sync, status, actions);
    // フォーカスを移す（確認を出したら安全なほうの「キャンセル」へ、キャンセルしたら「削除」へ、終わったら知らせの文へ）
    if (busy || !focusNext) return;
    const target = focusNext === 'message' ? $('deleteMessage') : actions.querySelector(`[data-focus="${focusNext}"]`);
    focusNext = null;
    if (target) target.focus();
  }

  function render(sync, status, actions) {
    if (!sync || !sync.known) {
      I.set(status, sync ? 'privacy.checking' : 'privacy.unavailable');
      return;
    }
    if (!sync.signedIn) {
      confirming = false;
      I.set(status, 'privacy.signInFirst');
      return;
    }
    if (!confirming) {
      I.set(status, 'privacy.signedInAs', { name: sync.name });
      actions.append(
        button(
          'privacy.deleteButton',
          'btn-outline-secondary',
          () => {
            confirming = true;
            focusNext = 'cancel';
            setMessage('');
            renderDelete();
          },
          'delete'
        )
      );
      return;
    }
    I.set(status, 'privacy.confirm');
    // このブラウザのデータも消すか。消さなければ、ログインせずに使い続けられる（もう一度ログインすると、それがアカウントに入る）
    // チェックボックスの名前は短いラベルだけにし、補足は説明として読ませる（aria-describedby）
    const wrap = document.createElement('div');
    wrap.className = 'form-check delete-local w-100 mb-1';
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.className = 'form-check-input';
    check.id = 'deleteLocal';
    check.setAttribute('aria-describedby', 'deleteLocalNote');
    check.checked = clearLocal;
    check.disabled = busy;
    check.addEventListener('change', () => {
      clearLocal = check.checked;
    });
    const text = document.createElement('label');
    text.className = 'form-check-label';
    text.htmlFor = 'deleteLocal';
    I.set(text, 'privacy.deleteLocal');
    const note = document.createElement('div');
    note.id = 'deleteLocalNote';
    note.className = 'small text-muted';
    I.set(note, 'privacy.deleteLocalNote');
    wrap.append(check, text, note);
    actions.append(wrap);
    actions.append(
      button('privacy.deleteConfirm', 'btn-danger', deleteNow),
      button(
        'privacy.cancel',
        'btn-outline-secondary',
        () => {
          confirming = false;
          focusNext = 'delete';
          renderDelete();
        },
        'cancel'
      )
    );
  }

  // もう一度のログイン（データを消す前）で失敗したときの文。このときは何も消えていない
  function failureKey(code) {
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return 'privacy.reauthCancelled';
    // ポップアップを開けない（アプリの中のブラウザなど）。ログインのボタンと同じエラー（js/cloud-sync.js の IN_APP_ERRORS）
    if ((window.CloudSync.inAppErrors || []).includes(code)) return 'privacy.reauthInApp';
    if (code === 'auth/user-mismatch') return 'privacy.reauthMismatch';
    if (code === 'syncing') return 'privacy.syncing'; // ログインの同期の途中（js/cloud-sync.js）
    return 'privacy.failed';
  }

  async function deleteNow() {
    busy = true;
    renderDelete();
    setMessage('privacy.deleting', 'info');
    try {
      await window.CloudSync.deleteAccount({ clearLocal: clearLocal });
      confirming = false;
      setMessage(clearLocal ? 'privacy.deletedAll' : 'privacy.deletedKeepLocal');
    } catch (e) {
      const code = (e && (e.code || e.message)) || 'unknown';
      setMessage(e && e.dataDeleted ? 'privacy.failed' : failureKey(code), 'error', { code: code });
    } finally {
      busy = false;
      focusNext = 'message'; // 押したボタンは消えるので、結果の文へ
      renderDelete();
    }
  }

  renderDelete();
  I.onChange(renderDelete);
  window.addEventListener('cloud-sync-change', renderDelete);
  // Firebase を使わない設定（firebase-config.js が null）や読み込みに失敗した場合
  setTimeout(() => {
    if (!window.CloudSync) renderDelete();
  }, 4000);
  if (location.hash === '#delete') $('delete').scrollIntoView();
})();
