// 実行: node --test
// js/store.js（保存の窓口と、手元・クラウドのデータの合わせ方）
const test = require('node:test');
const assert = require('node:assert/strict');
const Store = require('../js/store.js');

// メモリ上の localStorage
function memoryStorage(initial) {
  const map = new Map(Object.entries(initial || {}));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    map: map,
  };
}
function withStorage(initial, fn) {
  global.localStorage = memoryStorage(initial);
  try {
    return fn(global.localStorage);
  } finally {
    delete global.localStorage;
  }
}

test('get / set：JSON と文字列を読み書きし、更新時刻を記録する。同じ値なら時刻を変えない', () => {
  withStorage({}, (ls) => {
    Store.set('settings', { preset: 'oll' });
    Store.set('lang', 'ja');
    assert.deepEqual(Store.get('settings'), { preset: 'oll' });
    assert.equal(Store.get('lang'), 'ja');
    assert.equal(ls.getItem('visualcube-editor:lang'), 'ja'); // 言語は今までどおり文字列のまま
    const t = JSON.parse(ls.getItem('visualcube-editor:updated')).settings;
    assert.equal(typeof t, 'number');
    ls.setItem('visualcube-editor:updated', JSON.stringify({ settings: 1 }));
    Store.set('settings', { preset: 'oll' });
    assert.equal(JSON.parse(ls.getItem('visualcube-editor:updated')).settings, 1);
    assert.equal(Store.get('progress'), null);
  });
});

test('今までに保存されたデータ（更新時刻なし）もそのまま読め、snapshot では時刻 0 になる', () => {
  withStorage({ 'visualcube-editor:progress': '{"pll":{"A1+":"learned"}}', 'visualcube-editor:lang': 'en' }, () => {
    assert.deepEqual(Store.snapshot(), {
      data: { progress: { pll: { 'A1+': 'learned' } }, lang: 'en' },
      updated: { progress: 0, lang: 0 },
    });
  });
});

test('replace：snapshot の内容で書き換え、無い名前は消す', () => {
  withStorage({ 'visualcube-editor:lang': 'en', 'visualcube-editor:list-filter': '{"pll":"all"}' }, () => {
    Store.replace({ data: { lang: 'ja', settings: { preset: 'standard' } }, updated: { lang: 5, settings: 6 } });
    assert.deepEqual(Store.snapshot(), { data: { settings: { preset: 'standard' }, lang: 'ja' }, updated: { settings: 6, lang: 5 } });
  });
});

test('merge：名前ごとに新しい方を使う（片方にしかない名前は残す）', () => {
  const local = { data: { settings: { a: 1 }, lang: 'en' }, updated: { settings: 10, lang: 1 } };
  const remote = { data: { settings: { a: 2 }, lang: 'ja', progress: { pll: {} } }, updated: { settings: 5, lang: 9, progress: 3 } };
  assert.deepEqual(Store.merge(local, remote), {
    data: { settings: { a: 1 }, progress: { pll: {} }, lang: 'ja' },
    updated: { settings: 10, progress: 3, lang: 9 },
  });
});

test('merge：union なら習得状況・自分の手順をケースごとに合わせる（両方にあれば新しい方）', () => {
  const local = {
    data: { progress: { pll: { 'A1+': 'learned', 'A1-': 'learning' } }, 'custom-algs': { oll: { '1A': { alg: 'x', setup: 'y' } } } },
    updated: { progress: 20, 'custom-algs': 1 },
  };
  const remote = {
    data: { progress: { pll: { 'A1-': 'learned' }, oll: { '2A': 'learned' } }, 'custom-algs': { pll: { 'J3+': { alg: 'a', setup: 's' } } } },
    updated: { progress: 10, 'custom-algs': 2 },
  };
  const merged = Store.merge(local, remote, { union: true });
  assert.deepEqual(merged.data.progress, { pll: { 'A1+': 'learned', 'A1-': 'learning' }, oll: { '2A': 'learned' } });
  assert.deepEqual(merged.data['custom-algs'], { oll: { '1A': { alg: 'x', setup: 'y' } }, pll: { 'J3+': { alg: 'a', setup: 's' } } });
  assert.equal(merged.updated.progress, 20);
  // union でなく、ケースごとの時刻も無ければ（この仕組みより前のデータ）新しい方をそのまま使う（片方で消したケースが戻らない）
  assert.deepEqual(Store.merge(local, remote).data.progress, local.data.progress);
});

test('merge：初めてのログイン（クラウドが空）は手元のまま。壊れた値でも落ちない', () => {
  const local = { data: { lang: 'ja' }, updated: { lang: 3 } };
  assert.deepEqual(Store.merge(local, null, { union: true }), local);
  assert.deepEqual(Store.merge(local, { data: { progress: 'broken' }, updated: {} }, { union: true }).data, { progress: 'broken', lang: 'ja' });
  assert.deepEqual(
    Store.merge({ data: { progress: 'broken' }, updated: { progress: 1 } }, { data: { progress: { pll: { x: 'learned' } } }, updated: { progress: 2 } }, { union: true }).data.progress,
    { pll: { x: 'learned' } }
  );
});

test('resolveLogin：新しいログインはアカウントの内容で上書き（合算しない）。アカウントが空なら手元を入れる。ログインしたままなら新しい方', () => {
  const log = (name, at) => ({ at: at, set: 'pll', name: name, sec: 5, status: 'learned' });
  const local = {
    data: { settings: { preset: 'custom' }, progress: { pll: { 'A1+': 'learned' } }, practice: { log: [log('A1+', 300)] }, lang: 'en' },
    updated: { settings: 50, progress: 300, practice: 300, lang: 5 },
  };
  const remote = {
    data: { settings: { preset: 'standard' }, progress: { pll: { 'B1+': 'learned' } }, practice: { log: [log('B1+', 2), log('B2+', 1)] }, lang: 'ja' },
    updated: { settings: 10, progress: 10, practice: 10, lang: 1 },
  };
  const fromRemote = { data: Object.assign({}, remote.data, { lang: 'en' }), updated: Object.assign({}, remote.updated, { lang: 5 }) };
  // ログインしたままページを開き直した：設定などは新しい方、練習の記録は両方（同じアカウントの別の端末の記録を消さない）
  const cont = Store.resolveLogin(local, remote, { owner: 'A', uid: 'A' }).data;
  assert.deepEqual(cont.settings, local.data.settings);
  assert.deepEqual(cont.progress, local.data.progress);
  assert.deepEqual(cont.practice.log.map((e) => e.name), ['A1+', 'B1+', 'B2+']);
  assert.equal(Store.discardsLocal(local, remote, { owner: 'A', uid: 'A' }), false);
  // 新しいログイン（ログインせずに使っていた・同じアカウントに戻った・別のアカウント）：アカウントの内容で上書き。言語だけ手元
  [{ owner: null, uid: 'A', fresh: true }, { owner: 'A', uid: 'A', fresh: true }, { owner: 'B', uid: 'A', fresh: true }, { owner: 'B', uid: 'A' }].forEach((who) => {
    assert.deepEqual(Store.resolveLogin(local, remote, who), fromRemote);
    assert.equal(Store.discardsLocal(local, remote, who), true); // ログイン前の記録・習得状況を捨てる
  });
  // アカウントの記録が手元より多くても、手元で数件練習しただけで消えない（以前の合わせ方の不具合）
  assert.equal(Store.resolveLogin(local, remote, { owner: 'A', uid: 'A', fresh: true }).data.practice.log.length, 2);
  // アカウントが空（初めてのログイン・アカウントを削除して作り直した）：手元の内容をそのまま入れる
  assert.deepEqual(Store.resolveLogin(local, null, { owner: null, uid: 'A', fresh: true }), local);
  assert.deepEqual(Store.resolveLogin(local, { data: { lang: 'ja' }, updated: { lang: 1 } }, { owner: null, uid: 'A', fresh: true }), local);
  assert.equal(Store.discardsLocal(local, null, { owner: null, uid: 'A', fresh: true }), false);
  // アカウントが空でも、手元が別のアカウントのものなら持ち込まない（言語だけ残す）
  assert.deepEqual(Store.resolveLogin(local, null, { owner: 'B', uid: 'A', fresh: true }), { data: { lang: 'en' }, updated: { lang: 5 } });
  assert.equal(Store.discardsLocal(local, null, { owner: 'B', uid: 'A', fresh: true }), true);
  // 手元に使った跡が無い（設定・言語だけ）、または手元がアカウントと同じなら、捨てたことにしない
  const blank = { data: { settings: { preset: 'custom' }, lang: 'en' }, updated: { settings: 50, lang: 5 } };
  assert.equal(Store.discardsLocal(blank, remote, { owner: null, uid: 'A', fresh: true }), false);
  assert.equal(Store.discardsLocal(remote, remote, { owner: 'A', uid: 'A', fresh: true }), false);
});

test('toCloud / fromCloud：PLL・OLL・COLL・ZBLL・ソルブの記録を種類ごとの短い形に分け、読んだら元に戻す', () => {
  const log = [
    { at: 7, set: 'zbll', name: 'U-Diag5', sec: 5.79, status: 'learning', hint: false },
    { at: 6, set: 'coll', name: 'H1', sec: 3.1, status: 'learned', hint: false },
    { at: 5, set: 'oll', name: '21', sec: 12.34, status: 'learned', hint: false },
    { at: 4, set: 'pll', name: 'Aa', sec: null, status: 'learning', hint: true },
    { at: 3, set: 'pll', name: 'H', sec: 7.28, status: 'learned', hint: false },
  ];
  const full = [
    { at: 2, sec: 61.5, penalty: 'DNF', s: 'y' },
    { at: 1, sec: 50, penalty: '', s: 'x' },
    { at: 0, sec: 70, penalty: '+2' },
  ];
  const snap = { data: { practice: { set: 'pll', log: log, full: { inspection: true, log: full } }, lang: 'ja' }, updated: { practice: 9, lang: 1 } };
  const cloud = Store.toCloud(snap);
  // 本体には記録を入れない（ソルブの記録も、設定だけ残す）
  assert.equal(cloud.main.logsSplit, true);
  assert.equal(cloud.main.fullSplit, true);
  assert.equal('log' in cloud.main.data.practice, false);
  assert.deepEqual(cloud.main.data.practice.full, { inspection: true });
  assert.deepEqual(cloud.logs.full, [[2, 61.5, 'y', 'DNF'], [1, 50, 'x'], [0, 70, null, '+2']]);
  assert.deepEqual(cloud.logs.pll, [[4, 'Aa', null, 1, 1], [3, 'H', 7.28, 2]]);
  assert.deepEqual(cloud.logs.oll, [[5, '21', 12.34, 2]]);
  assert.deepEqual(cloud.logs.coll, [[6, 'H1', 3.1, 2]]);
  assert.deepEqual(cloud.logs.zbll, [[7, 'U-Diag5', 5.79, 1]]);
  // 手元の snapshot は変えない
  assert.equal(snap.data.practice.log.length, 5);
  assert.equal(snap.data.practice.full.log.length, 3);
  // JSON を通して読み戻すと同じ
  const back = Store.fromCloud(JSON.parse(JSON.stringify(cloud.main)), JSON.parse(JSON.stringify(cloud.logs)));
  assert.deepEqual(back, snap);
});

test('fromCloud：以前の形（logsSplit の無い本体）はそのまま。種類ごとの文書が無ければ記録は空', () => {
  const old = { data: { practice: { log: [{ at: 1, set: 'pll', name: 'Aa', sec: 3, status: 'learned', hint: false }] } }, updated: { practice: 1 } };
  assert.deepEqual(Store.fromCloud(old, { pll: [[9, 'Z', 1, 2]] }), old);
  const split = { data: { practice: { set: 'oll' } }, updated: { practice: 2 }, logsSplit: true };
  assert.deepEqual(Store.fromCloud(split, {}).data.practice, { set: 'oll', log: [] });
  assert.equal(Store.fromCloud(null, {}), null);
  // fullSplit の無い本体（ソルブを分ける前のページが書いたもの）は、ソルブの記録を本体のまま使う
  const before = { data: { practice: { full: { log: [{ at: 3, sec: 40, penalty: '' }] } } }, updated: {}, logsSplit: true };
  assert.deepEqual(Store.fromCloud(before, { full: [[9, 1, null]] }).data.practice.full.log, [{ at: 3, sec: 40, penalty: '' }]);
  // fullSplit の本体は -log-full から戻す（本体のソルブの設定は残す）
  const after = { data: { practice: { full: { inspection: false } } }, updated: {}, logsSplit: true, fullSplit: true };
  assert.deepEqual(Store.fromCloud(after, { full: [[9, 1, 'AB']] }).data.practice.full, { inspection: false, log: [{ at: 9, sec: 1, penalty: '', s: 'AB' }] });
});

test('toCloud：4 種類とソルブ・LL × 5000 件でも各文書が上限に収まる。本体だけに書く以前の形（inline）は最新 2000 件', () => {
  assert.deepEqual(Store.LOG_SETS, ['pll', 'oll', 'coll', 'zbll', 'full', 'll']);
  const sets = ['pll', 'oll', 'coll', 'zbll'];
  const log = [];
  for (let i = 0; i < 20000; i++) {
    log.push({ at: 1795158456787 - i * 1000, set: sets[i % 4], name: 'U-Diag5', sec: 12.34, status: 'learned', hint: i % 7 === 0 });
  }
  const full = [];
  // s は短い形（1 手 1 文字）。ソルブのスクランブルはふつう 20 手前後なので、多めに 25 文字
  for (let i = 0; i < 5000; i++) full.push({ at: 1795158456787 - i * 1000, sec: 65.43, penalty: i % 9 ? '' : '+2', s: 'ABCDEFGHIJKLMNOPQRABCDEFG' });
  const ll = [];
  for (let i = 0; i < 5000; i++) ll.push({ at: 1795158456787 - i * 1000, sec: 15.67, o: '57', p: i % 5 ? 'Gd' : 'Ga/Gb' });
  const cloud = Store.toCloud({ data: { practice: { log: log, full: { log: full }, ll: { log: ll } } }, updated: {} });
  sets.concat('full', 'll').forEach((set) => {
    assert.equal(cloud.logs[set].length, 5000);
    assert.ok(JSON.stringify({ rows: cloud.logs[set] }).length < 500000);
  });
  assert.ok(JSON.stringify(cloud.main).length < 500000);
  assert.equal(cloud.inline.data.practice.log.length, 2000);
  assert.equal(cloud.inline.data.practice.log[0].at, log[0].at);
  // ソルブも inline では最新 2000 件
  assert.equal(cloud.inline.data.practice.full.log.length, 2000);
  assert.equal(cloud.inline.data.practice.full.log[0].at, full[0].at);
  // LL も inline では最新 2000 件
  assert.equal(cloud.inline.data.practice.ll.log.length, 2000);
  // ソルブだけが多いときは、PLL などの記録の無い inline に空の log を足さない
  const c2 = Store.toCloud({ data: { practice: { full: { log: full } } }, updated: {} });
  assert.equal(c2.inline.data.practice.full.log.length, 2000);
  assert.equal('log' in c2.inline.data.practice, false);
  // 知らない項目のある記録はそのまま残す
  const odd = { at: 1, set: 'pll', name: 'Aa', sec: 1, status: 'learned', extra: 1 };
  assert.deepEqual(Store.toCloud({ data: { practice: { log: [odd] } }, updated: {} }).logs.pll, [odd]);
});

test('withTombstones：消した記録に印を付ける（上限で押し出したものには付けない。戻したら外す。入りきらないすべて削除は日時 1 つ）', () => {
  const e = (set, at) => ({ at: at, set: set, name: 'A1+', sec: 5, status: 'learned' });
  const prev = { log: [e('pll', 5), e('pll', 4), e('oll', 3)], full: { log: [{ at: 9, sec: 60, penalty: '' }, { at: 8, sec: 61, penalty: '' }] } };
  // 1 件消す
  let next = Store.withTombstones(prev, Object.assign({}, prev, { log: [e('pll', 5), e('oll', 3)] }));
  assert.deepEqual(next.removed, { pll: [4] });
  // 戻す（元に戻す）と印を外す
  next = Store.withTombstones(next, Object.assign({}, next, { log: prev.log }));
  assert.equal(next.removed, undefined);
  // ソルブをすべて削除（2 件）：1 件ずつの印に入りきるので、消えた記録にだけ印を付ける（移植元は日時 1 つの cleared）。戻せば外す
  next = Store.withTombstones(prev, Object.assign({}, prev, { full: { log: [] } }));
  assert.deepEqual(next.removed, { full: [9, 8] });
  assert.equal(next.cleared, undefined);
  next = Store.withTombstones(next, Object.assign({}, next, { full: prev.full }));
  assert.equal(next.removed, undefined);
  // 1 件ずつの印（1000 件）に入りきらないすべて削除：日時 1 つ（cleared）。戻せば外す
  const lots = { log: [], full: { log: Array.from({ length: 1500 }, (_, i) => ({ at: 5000 - i, sec: 60, penalty: '' })) } };
  next = Store.withTombstones(lots, { log: [], full: { log: [] } });
  assert.deepEqual(next.cleared, { full: 5000 });
  assert.equal(next.removed, undefined);
  next = Store.withTombstones(next, Object.assign({}, next, { full: lots.full }));
  assert.equal(next.cleared, undefined);
  // 上限（5000 件）で押し出された古い記録には付けない
  const many = Array.from({ length: 5000 }, (_, i) => e('pll', 20000 - i));
  const pushed = [e('pll', 30000)].concat(many.slice(0, 4999));
  next = Store.withTombstones({ log: many }, { log: pushed });
  assert.equal(next.removed, undefined);
});

test('withTombstones・merge：その種類の記録が 1 件だけのときに「取り消す」しても、別の端末のそれより前の記録は消さない', () => {
  const e = (set, at) => ({ at: at, set: set, name: '1', sec: 3, status: 'learned', hint: false });
  // 端末 B：OLL・ソルブを練習してクラウドに書いた（端末 A はまだ読んでいない）
  const remote = { data: { practice: { log: [e('oll', 1003), e('oll', 1002), e('zbll', 1001)], full: { log: [{ at: 1000, sec: 30, penalty: '' }] } } }, updated: { practice: 50 } };
  // 端末 A：OLL・ZBLL・ソルブを 1 回ずつ練習して、それぞれすぐ「取り消す」
  const prev = { log: [e('oll', 2000), e('zbll', 2001)], full: { log: [{ at: 2002, sec: 40, penalty: '' }] } };
  const next = Store.withTombstones(prev, { log: [], full: { log: [] } });
  assert.deepEqual(next.removed, { oll: [2000], zbll: [2001], full: [2002] });
  assert.equal(next.cleared, undefined);
  const m = Store.merge({ data: { practice: next }, updated: { practice: 60 } }, remote).data.practice;
  assert.deepEqual(m.log.map((x) => x.at), [1003, 1002, 1001]); // B の記録は残る
  assert.deepEqual(m.full.log.map((x) => x.at), [1000]);
});

test('merge：COLL・ZBLL の記録と最近のタイムも合わせる', () => {
  const e = (set, name, at, sec) => ({ at: at, set: set, name: name, sec: sec, status: 'learned', hint: false });
  const a = { log: [e('coll', 'H1', 30, 2), e('pll', 'Aa', 20, 3)], times: { coll: { H1: [2] }, pll: { Aa: [3] } } };
  const b = { log: [e('zbll', 'T-1', 25, 4), e('coll', 'H1', 10, 5)], times: { zbll: { 'T-1': [4] }, coll: { H1: [5] } } };
  const m = Store.merge({ data: { practice: a }, updated: { practice: 2 } }, { data: { practice: b }, updated: { practice: 1 } }).data.practice;
  assert.deepEqual(m.log.map((x) => x.at), [30, 25, 20, 10]);
  assert.deepEqual(m.times.coll.H1, [2, 5]);
  assert.deepEqual(m.times.zbll['T-1'], [4]);
  assert.deepEqual(m.times.pll.Aa, [3]);
});

test('merge：同じアカウントの 2 つの端末の練習の記録を合わせる（消した記録は戻らない。最近のタイムは作り直す。設定は新しい方）', () => {
  const e = (set, name, at, sec, extra) => Object.assign({ at: at, set: set, name: name, sec: sec, status: 'learned' }, extra);
  // パソコン（クラウド）：PLL を 3 回、そのうち 1 回（at 2）をスマホが前に見ていた
  const pc = {
    set: 'pll',
    thresholds: { pll: 8 },
    log: [e('pll', 'A1+', 30, 3), e('pll', 'A1+', 20, 4), e('pll', 'H+', 2, 9)],
    times: { pll: { 'A1+': [3, 4], 'H+': [9] } },
    full: { inspection: true, log: [{ at: 50, sec: 70, penalty: '' }] },
  };
  // スマホ：あとから OLL を 1 回と PLL を 1 回。at 2 の記録は消した（印）。設定も変えた
  const phone = Store.withTombstones(
    { log: [e('pll', 'H+', 2, 9)] },
    {
      set: 'oll',
      thresholds: { pll: 6 },
      log: [e('oll', '1A', 40, 5), e('pll', 'A1+', 35, 2, { hint: true })],
      times: { oll: { '1A': [5] }, pll: {} },
      full: { inspection: false, log: [{ at: 45, sec: 80, penalty: 'DNF' }] },
    }
  );
  const local = { data: { practice: phone }, updated: { practice: 200 } };
  const remote = { data: { practice: pc }, updated: { practice: 100 } };
  const m = Store.merge(local, remote).data.practice;
  assert.deepEqual(m.log.map((x) => x.at), [40, 35, 30, 20]); // at 2 は消した印があるので戻らない
  assert.deepEqual(m.full.log.map((x) => x.at), [50, 45]);
  assert.equal(m.set, 'oll'); // 設定は新しい方
  assert.deepEqual(m.thresholds, { pll: 6 });
  assert.equal(m.full.inspection, false);
  // 最近のタイム：合わせた記録から（ヒントを見た回は入れない）
  assert.deepEqual(m.times.pll['A1+'], [3, 4]);
  assert.deepEqual(m.times.oll['1A'], [5]);
  assert.deepEqual(m.removed, { pll: [2] });
  // 逆向き（クラウドの方が新しい）でも記録は同じ
  const m2 = Store.merge({ data: { practice: phone }, updated: { practice: 100 } }, { data: { practice: pc }, updated: { practice: 200 } }).data.practice;
  assert.deepEqual(m2.log.map((x) => x.at), [40, 35, 30, 20]);
  assert.equal(m2.set, 'pll');
  // すべて削除（cleared）した種類は、その日時以前の記録を戻さない
  const cleared = Object.assign({}, phone, { cleared: { full: 60 }, full: { inspection: false, log: [] } });
  const m3 = Store.merge({ data: { practice: cleared }, updated: { practice: 200 } }, remote).data.practice;
  assert.deepEqual(m3.full.log, []);
});

test('習得状況・自分の手順：変えたケースに時刻を付け、端末どうしではケースごとにあとで変えた方を使う（未習得に戻したケースも戻らない）', () => {
  // 時刻を付ける（未着手に戻した＝値を消したケースにも付ける。変えていないケースはそのまま）
  let pc = Store.withCaseStamps({ pll: { 'A1+': 'learning' } }, { pll: { 'A1+': 'learned', 'B1+': 'learning' } }, 100);
  assert.deepEqual(pc._at, { pll: { 'A1+': 100, 'B1+': 100 } });
  pc = Store.withCaseStamps(pc, Object.assign({}, pc, { pll: { 'A1+': 'learned' } }), 150); // B1+ を未着手に
  assert.deepEqual(pc._at, { pll: { 'A1+': 100, 'B1+': 150 } });
  // _at を付けずに書いても前の時刻を引き継ぐ（cases.js の「すべて未習得に戻す」など）
  const reset = Store.withCaseStamps(pc, { pll: {} }, 300);
  assert.deepEqual(reset._at, { pll: { 'A1+': 300, 'B1+': 150 } });
  // スマホ：前のデータ（A1+ 習得済み、B1+ 練習中）のまま、OLL の 1A と PLL の H+ を変えた
  const phone = Store.withCaseStamps(
    { pll: { 'A1+': 'learned', 'B1+': 'learning' }, _at: { pll: { 'A1+': 100, 'B1+': 100 } } },
    { pll: { 'A1+': 'learned', 'B1+': 'learning', 'H+': 'learned' }, oll: { '1A': 'learning' }, _at: { pll: { 'A1+': 100, 'B1+': 100 } } },
    200
  );
  // パソコンで「すべて未習得に戻す」（300）をしたあと、スマホのデータと合わせる（スマホの方が新しく更新されていても）
  const m = Store.merge({ data: { progress: phone }, updated: { progress: 400 } }, { data: { progress: reset }, updated: { progress: 300 } }).data.progress;
  // A1+・B1+ はパソコンで戻した方があと → 戻ったまま。H+・1A はスマホで変えた → 残る
  assert.deepEqual(m.pll, { 'H+': 'learned' });
  assert.deepEqual(m.oll, { '1A': 'learning' });
  assert.deepEqual(m._at, { pll: { 'A1+': 300, 'B1+': 150, 'H+': 200 }, oll: { '1A': 200 } });
  // 自分の手順も同じ
  const a = Store.withCaseStamps({}, { pll: { 'J3+': { alg: 'a', setup: 's' } } }, 10);
  const b = Store.withCaseStamps({}, { oll: { '1A': { alg: 'x', setup: 'y' } } }, 20);
  const algs = Store.merge({ data: { 'custom-algs': a }, updated: { 'custom-algs': 1 } }, { data: { 'custom-algs': b }, updated: { 'custom-algs': 2 } }).data['custom-algs'];
  assert.deepEqual([algs.pll, algs.oll], [{ 'J3+': { alg: 'a', setup: 's' } }, { '1A': { alg: 'x', setup: 'y' } }]);
});

test('discardsLocal：練習の記録は日時ごとに比べる（キーの順の違い・hint の無い古い記録では捨てたことにしない）', () => {
  const who = { owner: 'A', uid: 'A', fresh: true };
  const local = { data: { practice: { log: [{ set: 'pll', at: 5, name: 'Aa', sec: 3, status: 'learned' }] } }, updated: { practice: 1 } };
  const remote = { data: { practice: { log: [{ at: 5, set: 'pll', name: 'Aa', sec: 3, status: 'learned', hint: false }] } }, updated: { practice: 2 } };
  assert.equal(Store.discardsLocal(local, remote, who), false);
  const other = { data: { practice: { log: [{ at: 6, set: 'pll', name: 'Aa', sec: 3, status: 'learned', hint: false }] } }, updated: { practice: 2 } };
  assert.equal(Store.discardsLocal(local, other, who), true);
  // COLL・ZBLL・ソルブも比べる
  const zb = { data: { practice: { log: [{ at: 7, set: 'zbll', name: 'T-1', sec: 4, status: 'learned', hint: false }] } }, updated: { practice: 1 } };
  assert.equal(Store.discardsLocal(zb, remote, who), true);
  const full = { data: { practice: { full: { log: [{ at: 8, sec: 30, penalty: '' }] } } }, updated: { practice: 1 } };
  assert.equal(Store.discardsLocal(full, remote, who), true);
});

test('LL の記録：クラウドでは -log-ll の文書に短い形で分け、読むときに戻す。合わせる・消した印も種類ごと', () => {
  const ll = [
    { at: 2, sec: 12.3, o: '21', p: 'Ua' },
    { at: 1, sec: null, o: '1', p: 'Ga/Gb' },
  ];
  const snap = { data: { practice: { set: 'll', ll: { oll: 'all', log: ll } } }, updated: { practice: 9 } };
  const cloud = Store.toCloud(snap);
  assert.equal(cloud.main.llSplit, true);
  assert.deepEqual(cloud.main.data.practice.ll, { oll: 'all' });
  assert.deepEqual(cloud.logs.ll, [
    [2, 12.3, '21', 'Ua'],
    [1, null, '1', 'Ga/Gb'],
  ]);
  const back = Store.fromCloud(cloud.main, cloud.logs);
  assert.deepEqual(back.data.practice.ll, { oll: 'all', log: ll });
  // llSplit の無い本体（LL を分ける前のページが書いたもの）は、本体の記録のまま
  const before = { data: { practice: { ll: { log: [{ at: 3, sec: 9, o: '2', p: 'H' }] } } }, updated: {}, logsSplit: true, fullSplit: true };
  assert.deepEqual(Store.fromCloud(before, { ll: [[9, 1, 'x', 'y']] }).data.practice.ll.log, [{ at: 3, sec: 9, o: '2', p: 'H' }]);
  // 消した印
  const next = Store.withTombstones({ ll: { log: ll } }, { ll: { log: [ll[0]] } });
  assert.deepEqual(next.removed, { ll: [1] });
  // 2 つの端末の記録を合わせる（設定は新しい方）
  const m = Store.merge(
    { data: { practice: { ll: { pll: 'all', log: [ll[0]] } } }, updated: { practice: 5 } },
    { data: { practice: { ll: { pll: 'learned', log: [ll[1]] } } }, updated: { practice: 6 } }
  ).data.practice;
  assert.deepEqual(
    m.ll.log.map((x) => x.at),
    [2, 1]
  );
  assert.equal(m.ll.pll, 'learned');
  // LL の記録は PLL などの記録（practice.log）に混ざらない
  assert.equal(m.log, undefined);
});

// firestore.rules の logDoc() が許す VisualCube Editor の記録の文書の種類は、Store.LOG_SETS と同じ
// （種類を足したのにルールを直し忘れると、その種類の文書に書けず、クラウドへの保存がエラーになるため）
test('firestore.rules の記録の文書の種類が LOG_SETS とそろっている', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const rules = fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8');
  const m = rules.match(/appId\.matches\('visualcube-editor-log-\(([a-z0-9|]+)\)'\)/);
  assert.ok(m, 'logDoc() に visualcube-editor-log-(…) が無い');
  assert.deepEqual(m[1].split('|').sort(), Store.LOG_SETS.slice().sort());
});

// 決めた種類のほかの名前の記録の文書は作れない（Firestore の matches は文字列全体に当てる。MegaminxImageEditor 34d0881 と同じ確かめ方）
test('firestore.rules は決めた種類のほかの記録の文書を許さない', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const rules = fs.readFileSync(path.join(__dirname, '..', 'firestore.rules'), 'utf8');
  const m = rules.match(/appId\.matches\('(visualcube-editor-log-[^']*)'\)/);
  assert.ok(m);
  const pattern = new RegExp('^' + m[1] + '$');
  for (const set of Store.LOG_SETS) assert.ok(pattern.test('visualcube-editor-log-' + set), set);
  for (const name of ['x', 'pllx', 'aaaaaaaaaaaa', 'PLL', '', 'zbll2']) {
    assert.equal(pattern.test('visualcube-editor-log-' + name), false, name);
  }
});

test('set / replace：書けなかったとき（容量の超過）は時刻も store-change も変えず、store-error を出す', () => {
  const events = [];
  global.window = { dispatchEvent: (e) => events.push(e.type) };
  global.CustomEvent = class {
    constructor(type, init) {
      this.type = type;
      this.detail = init && init.detail;
    }
  };
  try {
    withStorage({ 'visualcube-editor:updated': JSON.stringify({ practice: 5, settings: 7 }) }, (ls) => {
      const setItem = ls.setItem;
      // practice だけ書けない（大きな値で容量を超えた）
      ls.setItem = (k, v) => {
        if (k === 'visualcube-editor:practice') throw new Error('QuotaExceededError');
        setItem(k, v);
      };
      Store.set('practice', { log: [] });
      assert.equal(Store.get('practice'), null); // 中身は前のまま
      assert.equal(JSON.parse(ls.getItem('visualcube-editor:updated')).practice, 5); // 時刻も前のまま
      assert.deepEqual(events, ['store-error']);
      // ほかの名前はふつうに書ける
      Store.set('settings', { preset: 'oll' });
      assert.deepEqual(events, ['store-error', 'store-change']);
      // replace：書けなかった名前は前の時刻のまま、書けた名前は snapshot の時刻
      Store.replace({ data: { practice: { log: [] }, settings: { preset: 'standard' } }, updated: { practice: 100, settings: 100 } });
      assert.deepEqual(JSON.parse(ls.getItem('visualcube-editor:updated')), { practice: 5, settings: 100 });
      assert.deepEqual(Store.get('settings'), { preset: 'standard' });
      assert.equal(events.filter((t) => t === 'store-error').length, 2);
    });
  } finally {
    delete global.window;
    delete global.CustomEvent;
  }
});
