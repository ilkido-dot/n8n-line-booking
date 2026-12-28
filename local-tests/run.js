// 在 n8n 外面測 Code 節點的程式：node local-tests/run.js
// 模擬 n8n 的 $input 和 $('節點')，AI 的輸出用「讀對了」的假資料代替，所以這裡測的是程式本身，不是 AI。
const fs = require('fs');
const path = require('path');
const nodeCrypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const load = f => fs.readFileSync(path.join(ROOT, 'nodes', f), 'utf8');

async function runNode(file, inputJsons, nodes = {}) {
  const items = inputJsons.map(j => ({ json: j }));
  const $input = { all: () => items, first: () => items[0] ?? { json: {} } };
  const $ = name => {
    const v = nodes[name];
    const list = Array.isArray(v) ? (v.length ? v : [{}]) : [v];
    return { first: () => ({ json: list[0] }), all: () => list.map(json => ({ json })) };
  };
  return (await new AsyncFunction('$input', '$', load(file)).call({ helpers: {} }, $input, $)).map(i => i.json);
}
let pass = 0, fail = 0;
const check = (ok, name, detail = '') => { ok ? pass++ : fail++; if (!ok) console.log('FAIL', name, detail); };

// 示範店的資料，和 n8n 的資料表一樣每列有 id
const STORE = JSON.parse(fs.readFileSync(path.join(ROOT, 'test-data', 'store-data.json'), 'utf8'));
const withIds = rows => rows.map((r, i) => ({ id: i + 1, ...r }));
const STORE_NODES = { 'Get Store Info': withIds(STORE.store_info), 'Get Menu': withIds(STORE.menu), 'Get Performances': withIds(STORE.performances) };

// AI 讀對時應該回傳的 JSON（沒列的欄位是 null）
const N = o => JSON.stringify(Object.assign({ intent: 'booking', has_question: false, date_kind: 'none', date_offset: null, week: null,
  weekday: null, year: null, month: null, day: null, hour: null, minute: null, period: null, people: null, name: null, phone: null,
  room_type: null }, o));
const SMALL = N({ room_type: 'small' });   // 客人回「小包廂」
const MOCK = {
  'T01-1': N({ date_kind: 'absolute', month: 11, day: 8, hour: 7, minute: 0, period: 'evening', people: 6, name: '王小明', phone: '0912345678' }),
  'T01-2': SMALL,
  'T02-1': N({ date_kind: 'absolute', month: 11, day: 8, hour: 7, minute: 0, period: 'evening', name: '王小明', phone: '0912345678' }),
  'T02-2': N({ people: 6 }),
  'T02-3': SMALL,
  'T03-1': N({ hour: 7, minute: 0, period: 'evening', people: 6, name: '王小明', phone: '0912345678' }),
  'T04-1': N({ date_kind: 'offset', date_offset: 1, hour: 12, minute: 0, period: 'noon', people: 4, name: '陳小姐', phone: '0922333444' }),
  'T04-2': N({ room_type: 'large' }),
  'T05-1': N({ date_kind: 'weekday', week: 'this', weekday: 6, hour: 6, minute: 30, period: 'evening', people: 8, name: '林先生', phone: '0933444555' }),
  'T05-2': SMALL,
  'T06-1': N({ date_kind: 'absolute', month: 11, day: 10, hour: 7, minute: 0, period: 'evening', people: 12, name: '張大華', phone: '0955666777' }),
  'T07-1': N({ date_kind: 'weekday', week: 'this', weekday: 5, hour: 7, minute: 0, period: 'evening', people: 5 }),
  'T07-2': N({ name: '王小明', phone: '0912345678' }),
  'T07-3': SMALL,
  'T08-1': N({ intent: 'question', has_question: true, topics: ['room'] }),
  'T09-1': '```json\n' + N({ date_kind: 'absolute', month: 11, day: 9, hour: 7, minute: 0, period: 'evening', people: 6, name: '王小明', phone: '0912345678' }) + '\n```',
  'T09-2': SMALL,
  'T10-1': N({ date_kind: 'absolute', month: 11, day: 1, hour: 7, minute: 0, period: 'evening', people: 6, name: '王小明', phone: '0912345678' }),
  'T11-1': N({ date_kind: 'absolute', month: 11, day: 8, hour: 7, minute: 0, period: 'evening', people: 30, name: '王小明', phone: '0912345678' }),
  'T12-1': N({ date_kind: 'absolute', month: 11, day: 8, hour: 7, minute: 0, period: 'evening', people: 6, name: '王小明', phone: '12345' }),
  'T13-1': N({ date_kind: 'absolute', month: 11, day: 8, hour: 8, minute: 0, period: 'morning', people: 6, name: '王小明', phone: '0912345678' }),
  'T14-1': N({ date_kind: 'offset', date_offset: 1, period: 'evening' }),
  'T14-2': N({ hour: 7, minute: 0, people: 4 }),
  'T14-3': N({ name: '陳小姐', phone: '0922-333-444' }),
  'T14-4': SMALL,
  'T15-1': N({ date_kind: 'offset', date_offset: 0, hour: 12, minute: 0, period: 'noon', people: 4, name: '王小明', phone: '0912345678' }),
  'T16-1': N({ has_question: true, topics: ['room'], date_kind: 'weekday', week: 'next', weekday: 6, hour: 7, minute: 0, period: 'evening', people: 6, name: '王小明', phone: '0912345678' }),
  'T16-2': SMALL,
  'T17-1': N({ intent: 'cancel', date_kind: 'offset', date_offset: 1 }),
  'T18-1': N({ date_kind: 'absolute', month: 11, day: 20, hour: 6, minute: 0, period: 'evening', people: 3, name: '陳先生', phone: '0922000111' }),
  'T18-2': SMALL,
  'T18-3': N({ date_kind: 'absolute', month: 11, day: 20, hour: 6, minute: 0, period: 'evening', people: 3, name: '陳先生', phone: '0922000111' }),
  'T19-1': N({ date_kind: 'absolute', month: 11, day: 12, hour: 7, minute: 0, period: 'evening', people: 4, name: '林小姐', phone: '0911222333' }),
  'T19-2': N({ hour: 9, minute: 0, period: 'evening' }),
  'T19-3': SMALL,
  'T20-1': N({ date_kind: 'absolute', month: 11, day: 21, hour: 12, minute: 0, period: 'noon', people: 2, name: '李小姐', phone: '0933000222' }),
  'T20-2': SMALL,
  'T20-3': N({ intent: 'cancel' }),
  'T20-4': N({ intent: 'confirm' }),
  'T21-1': N({ date_kind: 'absolute', month: 11, day: 22, hour: 6, minute: 0, period: 'evening', people: 4, name: '吳先生', phone: '0944000333' }),
  'T21-2': SMALL,
  'T21-3': N({ intent: 'change', date_kind: 'absolute', month: 11, day: 23, hour: 7, minute: 0, period: 'evening' }),
  'T21-4': N({ intent: 'confirm' }),
  'T22-1': N({ date_kind: 'absolute', month: 11, day: 24, hour: 7, minute: 0, period: 'evening', people: 2, name: '鄭小姐', phone: '0955000444' }),
  'T22-2': SMALL,
  'T22-3': N({ intent: 'cancel' }),
  'T22-4': N({ intent: 'deny' }),
  'T23-1': N({ date_kind: 'absolute', month: 11, day: 25, hour: 12, minute: 0, period: 'noon', people: 2, name: '何先生', phone: '0966000555' }),
  'T23-2': SMALL,
  'T23-3': N({ date_kind: 'absolute', month: 11, day: 26, hour: 12, minute: 0, period: 'noon', people: 2, name: '何先生', phone: '0966000555' }),
  'T23-4': SMALL,
  'T23-5': N({ intent: 'cancel' }),
  'T23-6': N({ intent: 'other', pick: 2 }),
  'T23-7': N({ intent: 'confirm' }),
  'T24-1': N({ date_kind: 'absolute', month: 11, day: 27, hour: 6, minute: 0, period: 'evening', people: 2, name: '許小姐', phone: '0977000666' }),
  'T24-3': SMALL,
  'T25-1': N({ intent: 'question', has_question: true, topics: ['hours'] }),
  'T26-1': N({ intent: 'question', has_question: true, topics: ['performance'], date_kind: 'offset', date_offset: 0 }),
  'T27-1': N({ intent: 'question', has_question: true, topics: ['performance'], date_kind: 'weekday', week: 'this', weekday: 6 }),
  'T28-1': N({ intent: 'question', has_question: true, topics: ['performance'], date_kind: 'weekday', week: 'next', weekday: 1 }),
  'T29-1': N({ intent: 'question', has_question: true, topics: ['menu'] }),
  'T30-1': N({ intent: 'question', has_question: true, topics: ['menu'] }),
  'T31-1': N({ intent: 'question', has_question: true, topics: ['other'] }),
  'T32-1': N({ intent: 'question', has_question: true, topics: ['menu'] }),
  'T33-1': N({ intent: 'question', has_question: true, topics: ['menu'] }),
  'T34-1': N({ intent: 'question', has_question: true, topics: ['room'] }),
  'T35-1': N({ intent: 'question', has_question: true, topics: ['menu'] }),
  'T36-1': N({ date_kind: 'absolute', month: 11, day: 28, hour: 6, minute: 0, period: 'evening', people: 3, name: '沈小姐', phone: '0911000777', room_type: 'large' }),
  'T37-1': N({ date_kind: 'absolute', month: 11, day: 13, hour: 7, minute: 0, period: 'evening', people: 4, name: '周先生', phone: '0922000888', room_type: 'large' }),
  'T37-2': N({ intent: 'confirm' }),   // 「好」：AI 可能分成 confirm，程式照樣當成選還有空的小包廂
  'T38-1': N({ date_kind: 'absolute', month: 11, day: 29, hour: 12, minute: 0, period: 'noon', people: 2, name: '蔡小姐', phone: '0933000999' }),
  'T38-2': N({ room_type: 'any' }),
  'T39-1': N({ date_kind: 'absolute', month: 11, day: 30, hour: 6, minute: 0, period: 'evening', people: 4, name: '黃先生', phone: '0944000999', room_type: 'small' }),
  'T39-2': N({ intent: 'change', room_type: 'large' }),
  'T39-3': N({ intent: 'confirm' }),
};
// 第二次呼叫 AI（照店家資料回答）讀對時應該回傳的 JSON
const A = (found, answer = '', dishes = []) => JSON.stringify({ found, answer, dishes, performers: [] });
const ANSWER = {
  'T29-1': A(true, '素食的有塔香茄子 NT$260、蒜炒時蔬 NT$220、酥炸杏鮑菇 NT$240，甜點芒果冰 NT$160 也是素食。', ['塔香茄子', '蒜炒時蔬', '酥炸杏鮑菇', '芒果冰']),
  'T30-1': A(true, '三杯雞一份 NT$380。', ['三杯雞']),
  'T31-1': A(false), 'T32-1': A(false), 'T33-1': A(false),
  'T35-1': A(true, '我們的招牌菜是招牌烤雞，一隻 NT$680，約 3 到 4 人份。', ['招牌烤雞']),
};

async function testFlow() {
  // 1. 測試流程，和 n8n 裡的順序一樣：
  //    佔位訂位 → Test Messages →（重送就跳過）→ Prepare → Decide → 寫訂位表、草稿表 → Grade
  const msgs = await runNode('test-messages.js', [{}]);
  const drafts = new Map(), events = new Set(), bookings = [], results = [];
  let nextId = 1;
  for (const seed of await runNode('seed-bookings.js', [{}])) bookings.push({ id: nextId++, ...seed });
  for (const m of msgs) {
    if (events.has(m.event_id)) { results.push((await runNode('skip-event.js', [{}], { 'Current Message': m }))[0]); continue; }
    events.add(m.event_id);
    const active = bookings.filter(b => b.status !== '已取消');
    const [prep] = await runNode('prepare.js', [{}],
      { 'Current Message': m, 'Get Draft': drafts.get(m.user_id) ?? {}, 'Get Bookings': active, ...STORE_NODES });
    let [d] = await runNode('decide.js', [{ text: MOCK[`${m.test_id}-${m.step}`] }], { Prepare: prep });
    if (d.answer_mode === 'ai') [d] = await runNode('check-answer.js', [{ text: ANSWER[`${m.test_id}-${m.step}`] }], { Decide: d });
    if (d.booking_op === 'insert') bookings.push({ id: nextId++, user_id: d.user_id, ...d.booking, is_test: d.is_test });
    if (d.booking_op === 'update') {
      const b = bookings.find(x => x.id === d.booking.id);
      for (const k of ['date', 'time', 'people', 'room', 'status']) b[k] = d.booking[k];
    }
    if (d.draft_op === 'upsert') drafts.set(d.user_id, { id: 1, ...d.draft_next, updatedAt: new Date().toISOString() });
    if (d.draft_op === 'delete') drafts.delete(d.user_id);
    results.push(d);
  }
  const [summary, ...rows] = await runNode('grade.js', results);
  check(rows.every(r => r.結果 === 'PASS'), `${rows.length} 個測試`, JSON.stringify(rows.filter(r => r.結果 !== 'PASS')));
  console.log('Grade：', summary.總結, summary.訊息);
}

async function decideOnce(now, ai, draft = null, bookings = [], text = '') {
  const ctx = { source: 'test', user_id: 'X', now_iso: now, draft, bookings, text, is_test: true,
    store_info: Object.fromEntries(STORE.store_info.map(r => [r.key, r.value])), menu: STORE.menu, performances: STORE.performances };
  return (await runNode('decide.js', [{ text: typeof ai === 'string' ? ai : N({ people: 4, name: '王', phone: '0912345678', room_type: 'small', ...ai }) }], { Prepare: ctx }))[0];
}
// 只給這則訊息裡的欄位（其他都是 null），用在取消、改期、回答包廂這類不帶完整訂位資料的訊息
const X = o => ({ people: null, name: null, phone: null, room_type: null, ...o });

async function testEdges() {
  // 2. 日期、時間、電話的邊界情況
  const cases = [
    ['12/28 說 1/5（沒寫年份）是明年', '2026-12-28T12:00:00+08:00', { date_kind: 'absolute', month: 1, day: 5, hour: 7, period: 'evening' }, j => j.booking?.date === '2027-01-05'],
    ['11/3 說 8號 是 11/8', '2026-11-03T15:00:00+08:00', { date_kind: 'absolute', day: 8, hour: 7, period: 'evening' }, j => j.booking?.date === '2026-11-08'],
    ['11/3 說 2號 是 12/2', '2026-11-03T15:00:00+08:00', { date_kind: 'absolute', day: 2, hour: 7, period: 'evening' }, j => j.booking?.date === '2026-12-02'],
    ['週日說 這週六 已經過了', '2026-11-08T12:00:00+08:00', { date_kind: 'weekday', week: 'this', weekday: 6, hour: 7, period: 'evening' }, j => j.errors.includes('date_past')],
    ['週二只說 週二 是今天', '2026-11-03T12:00:00+08:00', { date_kind: 'weekday', week: 'unspecified', weekday: 2, hour: 7, period: 'evening' }, j => j.booking?.date === '2026-11-03'],
    ['週日說 下週日 是 11/15', '2026-11-08T12:00:00+08:00', { date_kind: 'weekday', week: 'next', weekday: 7, hour: 7, period: 'evening' }, j => j.booking?.date === '2026-11-15'],
    ['下週 但沒填星期幾 要追問', '2026-11-03T12:00:00+08:00', { date_kind: 'weekday', week: 'next', weekday: null, hour: 7, period: 'evening' }, j => j.errors.includes('date_unclear') && !j.booking],
    ['2/30 不存在', '2026-11-03T15:00:00+08:00', { date_kind: 'absolute', month: 2, day: 30, hour: 7, period: 'evening' }, j => j.errors.includes('date_invalid')],
    ['2027/1/20 超過 60 天', '2026-11-03T15:00:00+08:00', { date_kind: 'absolute', year: 2027, month: 1, day: 20, hour: 7, period: 'evening' }, j => j.errors.includes('date_too_far')],
    ['中午1點 是 13:00', '2026-11-03T10:00:00+08:00', { date_kind: 'offset', date_offset: 1, hour: 1, period: 'noon' }, j => j.booking?.time === '13:00'],
    ['21:00 可以訂', '2026-11-03T10:00:00+08:00', { date_kind: 'offset', date_offset: 1, hour: 21, minute: 0 }, j => j.booking?.time === '21:00'],
    ['晚上9點半 超過時段', '2026-11-03T10:00:00+08:00', { date_kind: 'offset', date_offset: 1, hour: 9, minute: 30, period: 'evening' }, j => j.errors.includes('time_out_of_hours')],
    ['晚上12點 超過時段', '2026-11-03T10:00:00+08:00', { date_kind: 'offset', date_offset: 1, hour: 12, period: 'evening' }, j => j.errors.includes('time_out_of_hours')],
    ['11點（沒說早晚）是 11:00', '2026-11-03T10:00:00+08:00', { date_kind: 'offset', date_offset: 1, hour: 11 }, j => j.booking?.time === '11:00'],
    ['人數寫成字串 "6"', '2026-11-03T10:00:00+08:00', { date_kind: 'offset', date_offset: 1, hour: 7, people: '6' }, j => j.booking?.people === 6],
    ['人數 0 不合格', '2026-11-03T10:00:00+08:00', { date_kind: 'offset', date_offset: 1, hour: 7, people: 0 }, j => j.errors.includes('people_invalid')],
    ['+886 912 345 678', '2026-11-03T10:00:00+08:00', { date_kind: 'offset', date_offset: 1, hour: 7, phone: '+886 912 345 678' }, j => j.booking?.phone === '0912345678'],
    ['全形數字電話', '2026-11-03T10:00:00+08:00', { date_kind: 'offset', date_offset: 1, hour: 7, phone: '０９１２３４５６７８' }, j => j.booking?.phone === '0912345678'],
    ['市話 (02)2345-6789', '2026-11-03T10:00:00+08:00', { date_kind: 'offset', date_offset: 1, hour: 7, phone: '(02)2345-6789' }, j => j.booking?.phone === '0223456789'],
  ];
  for (const [name, now, ai, ok] of cases) { const j = await decideOnce(now, ai); check(ok(j), name, JSON.stringify({ booking: j.booking, errors: j.errors })); }
  // 草稿裡的日期隔天變成過去：要清掉重問
  const j1 = await decideOnce('2026-11-05T10:00:00+08:00', { people: null, name: null, phone: null },
    { date: '2026-11-04', time: '19:00', people: 4, name: '王', phone: null, asked: 'phone' });
  check(j1.errors.includes('date_past') && j1.missing.includes('date'), '草稿的日期隔天變過去');
  // AI 回傳的不是 JSON：回固定道歉，不存任何東西
  const j2 = await decideOnce('2026-11-05T10:00:00+08:00', '好的，我來幫您處理訂位！');
  check(j2.action === 'none' && j2.reply.startsWith('抱歉'), 'AI 回傳不是 JSON');
  console.log('邊界情況：', cases.length + 2, '個');
}

async function testChangeCancel() {
  // 5. 取消、改期的邊界情況
  const now = '2026-11-03T15:00:00+08:00';
  const mineA = { id: 11, user_id: 'X', date: '2026-11-20', time: '18:00', people: 4, name: '王', phone: '0912345678', room: 'A', status: '待確認' };
  const mineB = { id: 12, user_id: 'X', date: '2026-11-21', time: '12:00', people: 2, name: '王', phone: '0912345678', room: 'A', status: '待確認' };
  const fullAt19 = ['A', 'B', 'C'].map((room, i) => ({ id: 20 + i, user_id: 'Y', date: '2026-11-22', time: '19:00', people: 2, name: '佔', phone: '0900000000', room, status: '待確認' }));
  const pend = (action, extra = {}) => ({ date: null, time: null, people: null, name: null, phone: null, asked: 'confirm', pending_action: action, pending_booking_id: 11, ...extra });
  // AI 把「好的」分成 booking，程式仍依等待中的確認執行取消
  let j = await decideOnce(now, X({ intent: 'booking' }), pend('confirm_cancel'), [mineA], '好的');
  check(j.action === 'cancel_booking' && j.booking.status === '已取消', '等確認時回「好的」就取消', j.action);
  // 有兩筆、訊息說了日期：直接確認那一筆，不用選編號
  j = await decideOnce(now, X({ intent: 'cancel', date_kind: 'absolute', month: 11, day: 21 }), null, [mineA, mineB]);
  check(j.action === 'ask_confirm' && j.draft_next.pending_booking_id === 12, '取消時說了日期就直接確認那一筆', JSON.stringify(j.draft_next));
  // 改到客滿的時段：不送確認，改問其他時間，並建議空的時段
  j = await decideOnce(now, X({ intent: 'change', date_kind: 'absolute', month: 11, day: 22, hour: 7, period: 'evening' }), null, [mineA, ...fullAt19]);
  check(j.action === 'ask_change' && j.errors.includes('room_full') && j.reply.includes('17:00'), '改到客滿的時段要換時間', j.reply);
  // 改成和原本一樣：不用改
  j = await decideOnce(now, X({ intent: 'change', date_kind: 'absolute', month: 11, day: 20, hour: 6, period: 'evening' }), null, [mineA]);
  check(j.action === 'none' && j.reply.includes('一樣'), '改成和原本一樣就不用改', j.reply);
  // 確認改期前，位子被別人訂走：不更新，改問其他時間
  j = await decideOnce(now, X({ intent: 'confirm' }),
    pend('confirm_change', { pending_date: '2026-11-22', pending_time: '19:00', pending_people: 4 }), [mineA, ...fullAt19], '確定');
  check(j.action === 'ask_change' && j.errors.includes('room_full') && j.booking_op === null, '確認前位子被訂走就不改', j.action);
  // 沒有訂位卻說要改：還在訂位中就當成一般訂位
  j = await decideOnce(now, X({ intent: 'change', hour: 9, period: 'evening' }),
    { date: '2026-11-20', time: null, people: 4, name: '王', phone: '0912345678', room_type: 'small', asked: 'time' }, []);
  check(j.action === 'create_booking' && j.booking.time === '21:00', '訂位中說「改晚上9點」就是補時間', j.action);
  console.log('取消、改期：6 個');
}

async function testRooms() {
  // 7. 包廂大小：客人選；只有小包廂坐不下（9 位以上）或客人說都可以時，程式才替客人決定
  const now = '2026-11-03T15:00:00+08:00';
  const DAY = '2026-11-20';
  const bk = (id, room, time = '19:00') => ({ id, user_id: 'Y', date: DAY, time, people: 2, name: '佔', phone: '0900000000', room, status: '待確認' });
  const at19 = { date_kind: 'absolute', month: 11, day: 20, hour: 7, minute: 0, period: 'evening' };
  const asked = (extra = {}) => ({ date: DAY, time: '19:00', people: 4, name: '王', phone: '0912345678', room_type: null, asked: 'room_type', ...extra });
  const t = [];
  let j = await decideOnce(now, { ...at19, room_type: null });
  t.push([j.action === 'ask_room' && j.reply.includes('小包廂還是大包廂') && !j.booking && j.draft_next.asked === 'room_type'
    && j.draft_next.time === '19:00', '4 位沒說大小：先問，不建立訂位', j.reply]);
  t.push([(j.reply.match(/NT\$3,000/g) || []).length === 1, '問大小時附上包廂說明', j.reply]);
  j = await decideOnce(now, { ...at19, room_type: null, has_question: true, topics: ['room'] });
  t.push([j.action === 'ask_room' && (j.reply.match(/NT\$3,000/g) || []).length === 1, '同一則問了包廂：說明不重複', j.reply]);
  j = await decideOnce(now, { ...at19, room_type: 'large' });
  t.push([j.action === 'create_booking' && j.booking.room === 'C', '4 位說要大包廂：排大包廂', j.booking?.room]);
  j = await decideOnce(now, { ...at19, people: 12, room_type: null });
  t.push([j.action === 'create_booking' && j.booking.room === 'C' && j.reply.includes('小包廂最多 8 位'), '12 位：直接排大包廂並說明', j.reply]);
  j = await decideOnce(now, { ...at19, people: 12, room_type: 'small' });
  t.push([j.action === 'create_booking' && j.booking.room === 'C' && j.reply.includes('小包廂最多 8 位'), '12 位說要小包廂：也排大包廂並說明', j.reply]);
  j = await decideOnce(now, { ...at19, people: 8, room_type: null });
  t.push([j.action === 'ask_room', '8 位小包廂坐得下：照樣問', j.action]);
  // 小包廂都滿了，客人沒說大小：只問大包廂，回「好」就訂大包廂
  j = await decideOnce(now, { ...at19, room_type: null }, null, [bk(1, 'A'), bk(2, 'B')]);
  t.push([j.action === 'ask_room' && j.reply.includes('只剩大包廂') && !j.reply.includes('還是'), '小包廂都滿：只問大包廂', j.reply]);
  j = await decideOnce(now, X({ intent: 'confirm' }), asked(), [bk(1, 'A'), bk(2, 'B')], '好');
  t.push([j.action === 'create_booking' && j.booking.room === 'C', '只剩大包廂時回「好」：訂大包廂', j.action]);
  // 兩種都有空時只回「好」：不知道要哪一種，再問一次
  j = await decideOnce(now, X({ intent: 'confirm' }), asked(), [], '好');
  t.push([j.action === 'ask_room' && !j.booking, '兩種都有空時回「好」：再問一次', j.action]);
  // 要大包廂但訂走了、小包廂有空：問要不要改，草稿記住客人要大包廂
  j = await decideOnce(now, { ...at19, room_type: 'large' }, null, [bk(3, 'C')]);
  t.push([j.action === 'ask_room' && j.errors.join() === 'room_type_full' && j.reply.includes('小包廂還有空')
    && j.draft_next.room_type === 'large', '大包廂訂走了：問要不要改小包廂', j.reply]);
  j = await decideOnce(now, X({ intent: 'booking' }), asked({ room_type: 'large' }), [bk(3, 'C')], '好');
  t.push([j.action === 'create_booking' && j.booking.room === 'A', '回「好」：改訂小包廂', j.booking?.room]);
  j = await decideOnce(now, X({ intent: 'booking', hour: 9, minute: 0, period: 'evening' }), asked({ room_type: 'large' }), [bk(3, 'C')], '那改9點');
  t.push([j.action === 'create_booking' && j.booking.room === 'C' && j.booking.time === '21:00', '改時間：照原本要的大包廂', j.booking?.time]);
  // 兩種都滿：請客人換時間，建議的是客人要的那種大小有空的時段
  j = await decideOnce(now, { ...at19, room_type: 'large' }, null, [bk(1, 'A'), bk(2, 'B'), bk(3, 'C'), bk(4, 'C', '16:30')]);
  t.push([j.action === 'save_draft' && j.errors.join() === 'room_full' && j.reply.includes('大包廂已經訂滿了')
    && !j.reply.includes('17:00') && j.reply.includes('21:00') && j.draft_next.room_type === 'large', '兩種都滿：建議大包廂有空的時段', j.reply]);
  // 大小都可以：有空的裡面挑小的
  j = await decideOnce(now, { ...at19, room_type: 'any' }, null, [bk(1, 'A')]);
  t.push([j.action === 'create_booking' && j.booking.room === 'B', '都可以：排還有空的小包廂', j.booking?.room]);
  j = await decideOnce(now, { ...at19, room_type: 'any' }, null, [bk(1, 'A'), bk(2, 'B')]);
  t.push([j.action === 'create_booking' && j.booking.room === 'C', '都可以、小包廂都滿：排大包廂', j.booking?.room]);
  // 問大小時說「不要」：草稿不動，請客人換時間或改選
  j = await decideOnce(now, X({ intent: 'deny' }), asked(), [], '不要');
  t.push([j.action === 'none' && j.draft_op === 'none' && j.reply.includes('新的時間'), '問大小時說「不要」', j.reply]);
  // 問大小時客人改問問題：回答後提醒還差包廂
  j = await decideOnce(now, X({ intent: 'question', has_question: true, topics: ['hours'] }), asked(), []);
  t.push([j.action === 'answer' && j.reply.includes('還差一步'), '問大小時改問營業時間：回答後提醒', j.reply]);
  // 改期：換成大包廂、人數變多換大包廂、舊版草稿存的包廂代號
  const mine = { id: 11, user_id: 'X', date: DAY, time: '18:00', people: 4, name: '王', phone: '0912345678', room: 'A', status: '待確認' };
  const pend = extra => ({ date: null, time: null, people: null, name: null, phone: null, asked: 'confirm', pending_action: 'confirm_change',
    pending_booking_id: 11, pending_date: DAY, pending_time: '18:00', pending_people: 4, ...extra });
  j = await decideOnce(now, X({ intent: 'change', room_type: 'large' }), null, [mine]);
  t.push([j.action === 'ask_confirm' && j.draft_next.pending_room === 'large' && j.reply.includes('改成：11/20（五）18:00，4 位，大包廂'), '改成大包廂：先請客人確認', j.reply]);
  j = await decideOnce(now, X({ intent: 'confirm' }), pend({ pending_room: 'large' }), [mine], '確定');
  t.push([j.action === 'change_booking' && j.booking.room === 'C' && j.push.includes('大包廂'), '確認後換到大包廂', j.booking?.room]);
  j = await decideOnce(now, X({ intent: 'change', people: 10 }), null, [mine]);
  t.push([j.action === 'ask_confirm' && j.draft_next.pending_room === 'large' && j.reply.includes('小包廂最多 8 位'), '改成 10 位：換大包廂並說明', j.reply]);
  j = await decideOnce(now, X({ intent: 'change', date_kind: 'absolute', month: 11, day: 21 }), null, [mine]);
  t.push([j.action === 'ask_confirm' && j.draft_next.pending_room === 'small', '只改日期：沿用小包廂', JSON.stringify(j.draft_next)]);
  j = await decideOnce(now, X({ intent: 'confirm' }), pend({ pending_room: 'A', pending_date: '2026-11-21' }), [mine], '確定');
  t.push([j.action === 'change_booking' && j.booking.room === 'A', '舊版草稿存包廂代號也能確認', j.booking?.room]);
  for (const [ok, name, detail] of t) check(ok, name, detail);
  // Prepare：草稿裡選好的包廂大小要帶給 AI
  const msg = { user_id: 'U1', text: '好', now_iso: now };
  const row = { id: 3, user_id: 'U1', date: DAY, time: '19:00', people: 4, name: '王', phone: '0912345678', room_type: 'large', asked: 'room_type', updatedAt: '2026-11-03T06:00:00.000Z' };
  const [p] = await runNode('prepare.js', [{}], { 'Current Message': msg, 'Get Draft': row, 'Get Bookings': [], ...STORE_NODES });
  check(p.draft.room_type === 'large' && p.known.includes('包廂：大包廂') && p.asked_label.includes('小包廂還是大包廂'), 'Prepare 帶上包廂大小', p.known);
  console.log('包廂大小：', t.length + 1, '個');
}

async function testCheckAnswer() {
  // 6. Check Answer：AI 的回答不合格時，改回固定的話並通知店家
  const d = { text: '有什麼推薦的？', reply_prefix: '', reply_suffix: '', push: null,
    qa_data: '菜單：\n- 三杯雞（熱炒）NT$380', qa_menu: ['三杯雞'], qa_performers: [], qa_prices: [380] };
  const run = async ans => (await runNode('check-answer.js', [{ text: ans }], { Decide: d }))[0];
  let r = await run(A(true, '推薦三杯雞，NT$380。', ['三杯雞']));
  check(r.answer_ok && r.reply === '推薦三杯雞，NT$380。' && !r.push, '正常的回答照用');
  r = await run(A(true, '推薦紅燒牛肉麵。', ['紅燒牛肉麵']));
  check(!r.answer_ok && r.reply.includes('店家會再回覆') && r.push, '菜名不在菜單上就不用');
  r = await run(A(true, '三杯雞 NT$350。', ['三杯雞']));
  check(!r.answer_ok && r.answer_problems.some(x => x.includes('350')), '金額和資料不同就不用');
  r = await run(A(true, '今天三杯雞免費招待！', ['三杯雞']));
  check(!r.answer_ok, '資料沒寫的承諾就不用');
  // 第一個承諾字資料裡有、後面的沒有：每個承諾字都要對資料，資料裡有的字不算問題
  r = (await runNode('check-answer.js', [{ text: A(true, '停車免費，生日還會招待一份甜點。') }], { Decide: { ...d, qa_data: d.qa_data + '\n停車：免費' } }))[0];
  check(!r.answer_ok && r.answer_problems.includes('資料沒寫的承諾：招待') && !r.answer_problems.some(x => x.includes('免費')),
    '第一個承諾字資料裡有、後面的沒有也不用', JSON.stringify(r.answer_problems));
  // 說法規則：found 是 true，回答卻自己說資料沒有、或叫客人去問，就不用；「聯繫店家」不在用詞清單裡
  r = await run(A(true, '小包廂的隔音資料沒有詳細說明，如需確認可以直接問店家。'));
  check(!r.answer_ok && r.answer_problems.includes('回答說資料沒有或叫客人去問：資料沒有') && r.answer_problems.includes('回答說資料沒有或叫客人去問：問店家'),
    '回答說資料沒有、叫客人問店家就不用', JSON.stringify(r.answer_problems));
  r = await run(A(true, '想確認辣度的話，點餐時可以直接詢問服務人員喔。'));
  check(!r.answer_ok && r.answer_problems.includes('回答說資料沒有或叫客人去問：問服務人員'), '叫客人問服務人員就不用', JSON.stringify(r.answer_problems));
  r = await run(A(true, '20 位以上的團體請直接聯繫店家。'));
  check(r.answer_ok, '叫客人聯繫店家不在用詞清單裡，照樣用', JSON.stringify(r.answer_problems));
  r = await run('好的，三杯雞很好吃');
  check(!r.answer_ok && r.push, 'AI 回傳不是 JSON 就不用');
  r = await run(A(true, '我們的招牌是雞喔，NT$380。', ['三杯雞']));
  check(!r.answer_ok && r.answer_problems.some(x => x.includes('照原樣')), '列了菜名但回答裡沒照原樣寫就不用');
  // 名單後面加了全形括號：去掉結尾的括號再比一次；名單上沒有的，加了括號還是要擋
  const D2 = { ...d, qa_menu: ['三杯雞', '滷肉飯（大）'], qa_performers: ['小安', '阿哲'] };
  const list = async (answer, dishes, performers) => (await runNode('check-answer.js', [{ text: JSON.stringify({ found: true, answer, dishes, performers }) }], { Decide: D2 }))[0];
  const cases = [
    [true, '表演者加了類型', '19:00 是小安（吉他彈唱），20:30 是阿哲（鋼琴）。', [], ['小安（吉他彈唱）', '阿哲（鋼琴）']],
    [true, '表演者照原字', '19:00 是小安，20:30 是阿哲。', [], ['小安', '阿哲']],
    [true, '菜名加了分類', '推薦三杯雞（熱炒）。', ['三杯雞（熱炒）'], []],
    [true, '名單上的名字本來就有括號', '有滷肉飯（大）。', ['滷肉飯（大）'], []],
    [false, '名單上沒有的人名加了括號', '20:30 是小美（鋼琴）。', [], ['小美（鋼琴）']],
    [false, '一個在名單上、一個不在，都加了括號', '19:00 是小安（吉他彈唱），20:30 是小美（鋼琴）。', [], ['小安（吉他彈唱）', '小美（鋼琴）']],
    [false, '那一天節目表沒有的表演者加了括號', '20:30 是夏夜樂團（流行翻唱）。', [], ['夏夜樂團（流行翻唱）']],
    [false, '名單上沒有的菜名加了括號', '推薦紅燒牛肉麵（湯麵）。', ['紅燒牛肉麵（湯麵）'], []],
    [false, '名單上的名字有括號，AI 寫成別的括號', '有滷肉飯（小）。', ['滷肉飯（小）'], []],
    [false, '括號不在結尾', '20:30 是（鋼琴）阿哲。', [], ['（鋼琴）阿哲']],
    [false, '只有括號', '20:30 是（鋼琴）。', [], ['（鋼琴）']],
    [false, '連續兩個括號只去掉最後一個', '20:30 是阿哲（鋼琴）（第二場）。', [], ['阿哲（鋼琴）（第二場）']],
    [false, '列了加括號的名字，但回答裡沒照原樣寫', '今天晚上有表演喔。', [], ['阿哲（鋼琴）']],
  ];
  for (const [want, name, answer, dishes, performers] of cases) {
    r = await list(answer, dishes, performers);
    check(r.answer_ok === want && (want ? r.reply === answer && !r.push : r.reply.includes('店家會再回覆') && !!r.push), `名單的括號（${want ? '照用' : '要擋'}）：${name}`, JSON.stringify(r.answer_problems));
  }
  console.log('Check Answer：', 10 + cases.length, '個');
}

async function testPrepare() {
  // 3. 草稿超過 24 小時作廢
  const msg = { user_id: 'U1', text: '6', now_iso: '2026-11-03T15:00:00+08:00' };
  const row = u => ({ id: 3, user_id: 'U1', date: '2026-11-08', time: '19:00', people: null, name: '王', phone: null, asked: 'people,phone', updatedAt: u });
  const [fresh] = await runNode('prepare.js', [{}], { 'Current Message': msg, 'Get Draft': row('2026-11-02T16:00:00.000Z'), 'Get Bookings': [], ...STORE_NODES });   // 15 小時前
  const [old] = await runNode('prepare.js', [{}], { 'Current Message': msg, 'Get Draft': row('2026-11-02T06:00:00.000Z'), 'Get Bookings': [], ...STORE_NODES });     // 25 小時前
  check(fresh.draft !== null && fresh.asked_label === '人數、電話', '15 小時前的草稿保留');
  check(old.draft === null, '25 小時前的草稿作廢');
  const rows = [
    { id: 1, user_id: 'U1', date: '2026-11-05', time: '19:00', people: 4, status: '待確認', is_test: false },
    { id: 2, user_id: 'U1', date: '2026-11-02', time: '19:00', status: '待確認', is_test: false },   // 已經過了
    { id: 3, user_id: 'U1', date: '2026-11-06', time: '19:00', status: '已取消', is_test: false },   // 已取消
    { id: 4, user_id: 'U1', date: '2026-11-07', time: '19:00', status: '待確認', is_test: true },    // 測試資料
  ];
  const [p] = await runNode('prepare.js', [{}], { 'Current Message': msg, 'Get Draft': {}, 'Get Bookings': rows, ...STORE_NODES });
  check(p.menu.length === 12 && p.performances[0].date === '2026-11-03' && p.store_info.hours, 'Prepare 帶上店家資料', JSON.stringify(p.store_info));
  check(p.bookings.map(b => b.id).join(',') === '1', 'Prepare 只留之後、沒取消、正式的訂位', p.bookings.map(b => b.id).join(','));
  check(p.booked_label === '2026-11-05 19:00，4 位', 'Prepare 告訴 AI 這位客人已經訂好的位子', p.booked_label);
  const [p2] = await runNode('prepare.js', [{}], { 'Current Message': { ...msg, user_id: 'U2' }, 'Get Draft': {}, 'Get Bookings': rows, ...STORE_NODES });
  check(p2.booked_label === '（沒有）', '別人的訂位不算', p2.booked_label);
  console.log('Prepare：6 個');
}

async function testOtherStore() {
  // 8. 指明別家分店：不套民權店的模板、不呼叫 AI，轉給店家；訂位訊息寫了別家要提醒
  const now = '2026-11-03T15:00:00+08:00';
  const at19 = { date_kind: 'absolute', month: 11, day: 20, hour: 7, minute: 0, period: 'evening' };
  const ASKED = '已經轉給店家', NOTE = '提醒您：這個帳號收的是民權店的訂位。要訂別家分店，請直接聯絡那一家。';
  const count = (s, w) => String(s).split(w).length - 1;
  const ask = (text, topics, extra = {}, draft = null, bookings = []) => decideOnce(now, X({ intent: 'question', has_question: true, topics, ...extra }), draft, bookings, text);
  const book = (text, extra = {}, bookings = []) => decideOnce(now, { ...at19, ...extra }, null, bookings, text);
  const toStore = text => `客人的問題小幫手答不出來：\n「${text}」`;
  const t = [];
  let text, j;
  // 一般問題
  for (const [name, q, topics] of [['店名加「店」', '南港店有包廂嗎', ['room']], ['只說地名', '竹北幾點關門', ['hours']],
    ['其他分店', '其他分店有表演嗎', ['performance']], ['同時提到民權店和別家', '民權店跟內湖店哪家晚關', ['hours']]]) {
    j = await ask(q, topics);
    t.push([j.action === 'answer' && j.answer_mode === 'other_store' && j.reply.includes(ASKED) && j.push === toStore(q)
      && !/NT\$|11:00|表演/.test(j.reply) && !j.reply.includes(NOTE), `問別家（${name}）：轉給店家，不給民權店的資料`, j.reply]);
  }
  // 撞到店名的字、出發地：照樣套模板
  for (const [q, topics] of [['晚星三重奏今天有來嗎', ['performance']], ['從新莊過去，包廂低消多少', ['room']]]) {
    j = await ask(q, topics);
    t.push([j.answer_mode === 'template' && !j.push && !j.reply.includes(ASKED), `不是問別家：${q}`, j.reply]);
  }
  // 五項都齊、還沒選大小（askRoom），順便問別家的包廂：問題不能丟掉，店家要收到通知
  text = '訂士林店 11/20 晚上7點 4位 王 0912345678，包廂低消多少';
  j = await book(text, { room_type: null, has_question: true, topics: ['room'] });
  t.push([j.action === 'ask_room' && count(j.reply, ASKED) === 1 && j.push === toStore(text) && j.answer_mode === 'other_store', '問包廂大小時又問別家的包廂：問題轉給店家', JSON.stringify([j.reply, j.push])]);
  t.push([count(j.reply, NOTE) === 1 && j.reply.endsWith(NOTE), '問包廂大小、寫了別家：最後提醒一次', j.reply]);
  j = await book(text, { room_type: null, has_question: true, topics: ['room', 'hours'] });
  t.push([j.action === 'ask_room' && count(j.reply, ASKED) === 1 && j.push === toStore(text), '同時問別家的包廂和營業時間：只轉一次', j.reply]);
  // 訂位成立又問別家：訂位通知和問題通知都要在
  text = '訂士林店 11/20 晚上7點 4位 小包廂 王 0912345678，那邊開到幾點';
  j = await book(text, { has_question: true, topics: ['hours'] });
  t.push([j.action === 'create_booking' && j.push.startsWith('新訂位待確認') && j.push.endsWith(toStore(text)) && count(j.reply, NOTE) === 1, '訂位成立又問別家：兩個通知都在', j.push]);
  // 資料不齊
  text = '想訂士林店 11/20 晚上7點，開到幾點';
  j = await book(text, { people: null, name: null, phone: null, room_type: null, has_question: true, topics: ['hours'] });
  t.push([j.action === 'save_draft' && j.push === toStore(text) && count(j.reply, NOTE) === 1 && !j.reply.includes('營業時間'), '資料不齊又問別家', j.reply]);
  // 提醒只出現在寫了別家的那一則
  j = await book('訂士林店 11/20 晚上7點 4位 王 0912345678', { room_type: null });
  t.push([j.action === 'ask_room' && count(j.reply, NOTE) === 1 && !j.push && j.answer_mode === null, '寫了別家、沒問問題：只有提醒', j.reply]);
  const draft = { ...j.draft_next };
  j = await decideOnce(now, X({ room_type: 'small' }), draft, [], '小包廂');
  t.push([j.action === 'create_booking' && !j.reply.includes('提醒您') && j.push.startsWith('新訂位待確認') && !j.push.includes('答不出來'), '下一則沒寫別家：沒有提醒', j.reply]);
  j = await book('11/20 晚上7點 4位 林信義 0912345678 小包廂', { name: '林信義' });
  t.push([j.action === 'create_booking' && !j.reply.includes('提醒您'), '名字撞到店名：沒有提醒', j.reply]);
  // 訂位時問別家的停車（要 AI 答的）：照舊走 AI，提醒放在 AI 回答後面
  j = await book('訂士林店 11/20 晚上7點 4位 小包廂 王 0912345678，可以停車嗎', { has_question: true, topics: ['other'] });
  const [r] = await runNode('check-answer.js', [{ text: A(true, '附近有收費停車場。') }], { Decide: j });
  t.push([j.answer_mode === 'ai' && r.reply.endsWith(NOTE) && count(r.reply, NOTE) === 1, '要 AI 回答的問題：提醒接在回答後面', r.reply]);
  // 問包廂大小時附的是民權店的包廂說明：指明別家才標「民權店的包廂：」，沒提別家不能出現
  const LABEL = '（民權店的包廂：小包廂 A、B';
  const full = [1, 2, 3].map((id, i) => ({ id, user_id: 'Y', date: '2026-11-20', time: '19:00', people: 2, name: '佔', phone: '0900000000', room: 'ABC'[i], status: '待確認' }));
  for (const [name, q, extra, bookings] of [
    ['只說地名又問包廂', '11/20 晚上7點 4位 王 0912345678，竹北包廂低消多少', { has_question: true, topics: ['room'] }, []],
    ['寫了店名、沒問問題', '訂士林店 11/20 晚上7點 4位 王 0912345678', {}, []],
    ['其他分店', '11/20 晚上7點 4位 王 0912345678，其他分店包廂低消多少', { has_question: true, topics: ['room'] }, []],
    ['要的大小滿了，改問另一種', '訂士林店 11/20 晚上7點 4位 大包廂 王 0912345678', { room_type: 'large' }, [full[2]]]]) {
    j = await book(q, { room_type: null, ...extra }, bookings);
    t.push([j.action === 'ask_room' && count(j.reply, LABEL) === 1 && count(j.reply, '民權店的包廂') === 1, `包廂標示（${name}）：有標`, j.reply]);
    if (name === '只說地名又問包廂') t.push([j.reply.includes(ASKED) && j.push === toStore(q) && !j.reply.includes(NOTE), '只說地名又問包廂：問題轉給店家，沒有提醒', j.reply]);
  }
  for (const [name, q, extra] of [
    ['沒問問題', '11/20 晚上7點 4位 王 0912345678', {}],
    ['問本店的包廂', '11/20 晚上7點 4位 王 0912345678，包廂低消多少', { has_question: true, topics: ['room'] }],
    ['名字撞到店名', '11/20 晚上7點 4位 林信義 0912345678', { name: '林信義' }],
    ['地名是出發地', '從新莊過去，11/20 晚上7點 4位 王 0912345678', {}]]) {
    j = await book(q, { room_type: null, ...extra });
    t.push([j.action === 'ask_room' && !j.reply.includes('民權店') && j.reply.includes('（小包廂 A、B'), `包廂標示（${name}）：沒提別家就不標`, j.reply]);
  }
  for (const [ok, name, detail] of t) check(ok, name, detail);
  console.log('別家分店：', t.length, '個');
}
async function testCues() {
  // 9. 線索字：店家資料裡沒寫的話題，轉給店家，不套模板；過敏不管走模板還是 AI 都轉
  const now = '2026-11-03T15:00:00+08:00';
  const at19 = { date_kind: 'absolute', month: 11, day: 20, hour: 7, minute: 0, period: 'evening' };
  const ASKED = '已經轉給店家', NOTE = '提醒您：這個帳號收的是民權店的訂位。要訂別家分店，請直接聯絡那一家。';
  const count = (s, w) => String(s).split(w).length - 1;
  const ask = (text, topics, extra = {}) => decideOnce(now, X({ intent: 'question', has_question: true, topics, ...extra }), null, [], text);
  const book = (text, extra = {}) => decideOnce(now, { ...at19, ...extra }, null, [], text);
  const toStore = text => `客人的問題小幫手答不出來：\n「${text}」`;
  const t = [];
  let text, j;
  // 要套模板的問題，有線索字就轉給店家（每一類一句）
  for (const [q, topics] of [['包廂可以唱歌嗎', ['room']], ['颱風天有開嗎', ['hours']], ['包廂有隔音嗎？聽得到外面駐唱嗎', ['room', 'performance']],
    ['可以帶自己的麥克風或樂器上去表演嗎', ['performance']], ['包廂可以帶狗嗎', ['room']], ['訂包廂可以轉帳嗎', ['room']], ['包廂有會員價嗎', ['room']],
    ['包廂要不要先點菜', ['room']], ['包廂的菜會不會辣', ['room']], ['包廂有WiFi嗎', ['room']]]) {
    j = await ask(q, topics);
    t.push([j.action === 'answer' && j.answer_mode === 'cue' && j.reply === '這個問題小幫手答不出來，已經轉給店家，店家會再回覆您。' && j.push === toStore(q), `線索字：${q}`, j.reply]);
  }
  // 模板答得出來的照樣套模板
  for (const [q, topics] of [['今天晚上誰唱歌', ['performance']], ['三重奏那組幾點上台', ['performance']], ['想問今晚有表演嗎', ['performance']],
    ['駐唱可以唱到幾點', ['performance']], ['你們經營到幾點', ['hours']], ['包廂低消多少', ['room']]]) {
    j = await ask(q, topics);
    t.push([j.answer_mode === 'template' && !j.push && !j.reply.includes(ASKED), `不是線索字：${q}`, j.reply]);
  }
  // 「過生活的店」問法規則不認得，會交給 AI；重點是沒有被線索字「活的」轉走
  j = await ask('過生活的店營業到幾點', ['hours']);
  t.push([j.answer_mode === 'ai' && !j.push, '不是線索字：過生活的店營業到幾點（交給 AI）', j.answer_mode]);
  // 過敏：主題是 menu、other（本來要 AI 回答）也直接轉給店家，不呼叫 AI
  for (const [q, topics] of [['我對蝦子過敏，哪些菜有放蝦', ['menu']], ['客家小炒有沒有加花生', ['menu']], ['有堅果嗎', ['other']], ['醬油有小麥嗎', []], ['我麩質不耐，包廂低消多少', ['room']]]) {
    j = await ask(q, topics);
    t.push([j.answer_mode === 'cue' && j.reply.includes(ASKED) && j.push === toStore(q) && !j.qa_data, `過敏（主題 ${topics.join('、') || '沒標'}）：${q}`, JSON.stringify([j.answer_mode, j.reply])]);
  }
  // 其他線索字只在要套模板時看：要 AI 回答的照舊走 AI
  for (const [q, topics] of [['三杯雞會辣嗎', ['menu']], ['可以帶寵物嗎？', ['other']], ['開到幾點？可以帶狗嗎', ['hours', 'other']]]) {
    j = await ask(q, topics);
    t.push([j.answer_mode === 'ai' && !!j.qa_data && !j.push, `要 AI 回答的不看線索字：${q}`, j.answer_mode]);
  }
  // 線索字和店名同時命中：線索字先
  text = '南港店的包廂可以唱歌嗎';
  j = await ask(text, ['room']);
  t.push([j.answer_mode === 'cue' && count(j.reply, ASKED) === 1 && j.push === toStore(text) && !/NT\$/.test(j.reply), '線索字和店名同時命中：算線索字，只轉一次', JSON.stringify([j.answer_mode, j.reply, j.push])]);
  text = '訂士林店 11/20 晚上7點 4位 王 0912345678，包廂可以唱歌嗎';
  j = await book(text, { room_type: null, has_question: true, topics: ['room'] });
  t.push([j.action === 'ask_room' && j.answer_mode === 'cue' && count(j.reply, ASKED) === 1 && j.push === toStore(text) && count(j.reply, NOTE) === 1 && count(j.reply, '（民權店的包廂：') === 1,
    '訂位時同時命中：問題轉給店家，提醒和包廂標示照舊', j.reply]);
  // 訂位訊息順便問線索字問題：問題不能丟掉，訂位照常
  text = '11/20 晚上7點 4位 王 0912345678，包廂可以唱歌嗎';
  j = await book(text, { room_type: null, has_question: true, topics: ['room'] });
  t.push([j.action === 'ask_room' && count(j.reply, ASKED) === 1 && j.push === toStore(text) && !j.reply.includes('民權店') && j.draft_next?.asked === 'room_type', '問包廂大小時又問線索字問題：問題轉給店家', j.reply]);
  j = await book(text, { room_type: null, has_question: true, topics: ['room', 'hours'] });
  t.push([j.action === 'ask_room' && count(j.reply, ASKED) === 1 && j.push === toStore(text) && !j.reply.includes('營業時間'), '同上，主題有兩個：只轉一次', j.reply]);
  text = '11/20 晚上7點 4位 小包廂 王 0912345678，颱風天有開嗎';
  j = await book(text, { has_question: true, topics: ['hours'] });
  t.push([j.action === 'create_booking' && j.push.startsWith('新訂位待確認') && j.push.endsWith(toStore(text)) && count(j.reply, ASKED) === 1, '訂位成立又問線索字問題：兩個通知都在', j.push]);
  text = '想訂 11/20 晚上7點，包廂可以帶狗嗎';
  j = await book(text, { people: null, name: null, phone: null, room_type: null, has_question: true, topics: ['room'] });
  t.push([j.action === 'save_draft' && j.push === toStore(text) && count(j.reply, ASKED) === 1, '資料不齊又問線索字問題', j.reply]);
  text = '11/20 晚上7點 4位 小包廂 王 0912345678，我對花生過敏，有什麼可以吃';
  j = await book(text, { has_question: true, topics: ['menu'] });
  t.push([j.action === 'create_booking' && j.answer_mode === 'cue' && j.push.startsWith('新訂位待確認') && j.push.endsWith(toStore(text)) && !j.qa_data, '訂位成立又問過敏：不呼叫 AI，兩個通知都在', j.push]);
  // 沒問問題：訂位照常，不轉給店家
  for (const q of ['11/20 晚上7點 4位 小包廂 王 0912345678，我們會帶蛋糕', '11/20 晚上7點 4位 小包廂 王 0912345678，我們有人不吃辣']) {
    j = await book(q);
    t.push([j.action === 'create_booking' && j.answer_mode === null && !j.reply.includes(ASKED) && j.push.startsWith('新訂位待確認') && !j.push.includes('答不出來'), `沒問問題、有線索字：訂位照常（${q.split('，')[1]}）`, j.push]);
  }
  j = await book('11/20 晚上7點 4位 王 0912345678，我們會帶蛋糕', { room_type: null });
  t.push([j.action === 'ask_room' && !j.push && !j.reply.includes(ASKED), '沒問問題的「我們會帶蛋糕」、還沒選大小：照常問包廂大小', j.reply]);
  for (const [ok, name, detail] of t) check(ok, name, detail);
  console.log('線索字：', t.length, '個');
}
async function testAllergyNotice() {
  // 10. 客人提到過敏、沒有問問題：馬上通知店家並附原文，訂位流程和回覆不變；同一則訊息不重複通知
  const now = '2026-11-03T15:00:00+08:00';
  const at19 = { date_kind: 'absolute', month: 11, day: 20, hour: 7, minute: 0, period: 'evening' };
  const none = { people: null, name: null, phone: null, room_type: null, date_kind: 'none', month: null, day: null, hour: null, minute: null, period: null };
  const count = (s, w) => String(s).split(w).length - 1;
  const mine = (id, date, extra = {}) => ({ id, user_id: 'X', date, time: '19:00', people: 4, name: '王', phone: '0912345678', room: 'A', status: '待確認', ...extra });
  const full = [1, 2, 3].map(id => ({ id: id + 50, user_id: 'Y', date: '2026-11-20', time: '19:00', people: 2, name: '佔', phone: '0900000000', room: 'ABC'[id - 1], status: '待確認' }));
  const t = [];
  // 同一份 Read Message 輸出，原文有過敏、沒過敏各跑一次：除了原文和通知，其他欄位都要一樣
  async function both(name, action, says, ai, { draft = null, bookings = [], pushStarts = null, base = '11/20 晚上7點' } = {}) {
    const text = `${base}，${says}`, plain = base;
    const a = await decideOnce(now, ai, draft, bookings, text), b = await decideOnce(now, ai, draft, bookings, plain);
    const strip = o => { const { push, text: _t, ...r } = o; return JSON.stringify(r); };
    const notice = `客人提到過敏：\n「${text}」`;
    t.push([a.action === action && strip(a) === strip(b), `${name}：流程和回覆不變（${action}）`, JSON.stringify([a.action, a.reply])]);
    t.push([a.push === [b.push, notice].filter(Boolean).join('\n\n') && count(a.push, notice) === 1 && !String(b.push ?? '').includes('過敏') && (pushStarts ? a.push.startsWith(pushStarts) : b.push === null),
      `${name}：通知店家，附原文`, a.push]);
  }
  const A1 = '有人對花生過敏';
  await both('資料不齊', 'save_draft', A1, { ...at19, people: null, name: null, phone: null, room_type: null });
  await both('還沒選包廂大小', 'ask_room', A1, { ...at19, room_type: null });
  await both('訂位成立', 'create_booking', A1, at19, { pushStarts: '新訂位待確認' });
  await both('這個時段客滿', 'save_draft', A1, { ...at19, room_type: null }, { bookings: full });
  await both('重複訂位', 'duplicate', A1, at19, { bookings: [mine(1, '2026-11-20')] });
  await both('只提到過敏', 'none', '我對蝦子過敏', { ...none, intent: 'other' }, { base: '你好' });
  const drafting = { date: '2026-11-20', time: '19:00', people: 4, name: null, phone: null, room_type: null, asked: 'name,phone' };
  await both('訂位到一半只提到過敏', 'none', '我對蝦子過敏', { ...none, intent: 'other' }, { base: '對了', draft: drafting });
  await both('選包廂大小時提到過敏', 'create_booking', '我小孩堅果過敏', { ...none, room_type: 'small' }, { base: '小包廂', pushStarts: '新訂位待確認',
    draft: { ...drafting, name: '王', phone: '0912345678', asked: 'room_type' } });
  // 取消
  await both('要取消', 'ask_confirm', A1, { ...none, intent: 'cancel' }, { base: '我要取消', bookings: [mine(1, '2026-11-20')] });
  await both('要取消、有兩筆', 'ask_pick', A1, { ...none, intent: 'cancel' }, { base: '我要取消', bookings: [mine(1, '2026-11-20'), mine(2, '2026-11-21')] });
  await both('要取消、查不到訂位', 'none', A1, { ...none, intent: 'cancel' }, { base: '我要取消' });
  const wait = p => ({ date: null, time: null, people: null, name: null, phone: null, room_type: null, asked: 'confirm', pending_booking_id: 1, ...p });
  await both('確定取消', 'cancel_booking', A1, { ...none, intent: 'confirm' }, { base: '確定取消', bookings: [mine(1, '2026-11-20')], draft: wait({ pending_action: 'confirm_cancel' }), pushStarts: '訂位取消' });
  await both('不取消了', 'none', A1, { ...none, intent: 'deny' }, { base: '先不要取消', bookings: [mine(1, '2026-11-20')], draft: wait({ pending_action: 'confirm_cancel' }) });
  // 改期
  const to21 = { ...none, intent: 'change', date_kind: 'absolute', month: 11, day: 21 };
  await both('要改期', 'ask_confirm', A1, to21, { base: '改到 11/21', bookings: [mine(1, '2026-11-20')] });
  await both('要改期、沒說改到哪天', 'ask_change', A1, { ...none, intent: 'change' }, { base: '我要改期', bookings: [mine(1, '2026-11-20')] });
  await both('要改期、有兩筆', 'ask_pick', A1, to21, { base: '改到 11/21', bookings: [mine(1, '2026-11-20'), mine(2, '2026-11-25')] });
  await both('確定改期', 'change_booking', A1, { ...none, intent: 'confirm' }, { base: '確定', bookings: [mine(1, '2026-11-20')], pushStarts: '訂位變更待確認',
    draft: wait({ pending_action: 'confirm_change', pending_date: '2026-11-21', pending_time: '19:00', pending_people: 4, pending_room: 'small' }) });
  // 五個字都算
  for (const w of ['過敏', '花生', '堅果', '麩質', '小麥']) {
    const text = `我不能碰${w}`, j = await decideOnce(now, X({ intent: 'other' }), null, [], text);
    t.push([j.push === `客人提到過敏：\n「${text}」`, `「${w}」會通知`, j.push]);
  }
  // Read Message 回傳的不是 JSON，也要通知
  let j = (await runNode('decide.js', [{ text: '看不懂' }], { Prepare: { source: 'test', user_id: 'U', now_iso: now, is_test: true, draft: null, bookings: [], text: '我對花生過敏' } }))[0];
  t.push([j.push === '客人提到過敏：\n「我對花生過敏」', 'Read Message 的輸出讀不懂：照樣通知', j.push]);
  // 有問問題：只有轉問題的那一則通知，不再加過敏通知
  for (const [name, q, ai, bookings, n] of [
    ['單純問問題', '我對花生過敏，有什麼可以吃', X({ intent: 'question', has_question: true, topics: ['menu'] }), [], 1],
    ['訂位成立又問', '11/20 晚上7點，我對花生過敏，有什麼可以吃', { ...at19, has_question: true, topics: ['menu'] }, [], 2],
    ['還沒選包廂大小又問', '11/20 晚上7點，我對花生過敏，包廂低消多少', { ...at19, room_type: null, has_question: true, topics: ['room'] }, [], 1]]) {
    j = await decideOnce(now, ai, null, bookings, q);
    t.push([count(j.push, `「${q}」`) === 1 && !j.push.includes('客人提到過敏') && j.push.split('\n\n').length === n && j.answer_mode === 'cue', `有問問題（${name}）：同一則不重複通知`, j.push]);
  }
  // 取消、改期的流程不回答問題，原文還是要送到店家
  j = await decideOnce(now, { ...none, intent: 'cancel', has_question: true, topics: ['menu'] }, null, [mine(1, '2026-11-20')], '我要取消，因為我花生過敏，你們有嗎');
  t.push([j.action === 'ask_confirm' && count(j.push, '「我要取消，因為我花生過敏，你們有嗎」') === 1, '取消時問過敏：通知一次', j.push]);
  // 沒提到過敏的下一則不通知
  j = await decideOnce(now, X({ room_type: 'small' }), { ...drafting, name: '王', phone: '0912345678', asked: 'room_type' }, [], '小包廂');
  t.push([j.action === 'create_booking' && !j.push.includes('過敏'), '下一則沒提到過敏：不再通知', j.push]);
  for (const [ok, name, detail] of t) check(ok, name, detail);
  console.log('過敏通知：', t.length, '個');
}
async function testForms() {
  // 11. 問法對得上模板才套模板：整則訊息有一個字不認得，就交給 AI
  const now = '2026-11-03T15:00:00+08:00';
  const at19 = { date_kind: 'absolute', month: 11, day: 20, hour: 7, minute: 0, period: 'evening' };
  const ASKED = '已經轉給店家';
  const ask = (text, topics, extra = {}) => decideOnce(now, X({ intent: 'question', has_question: true, topics, ...extra }), null, [], text);
  const book = (text, extra = {}) => decideOnce(now, { ...at19, has_question: true, ...extra }, null, [], text);
  const t = [];
  let j, k;
  // 模板答得出來的：照舊套模板
  for (const [topic, qs] of Object.entries({
    hours: ['你們營業到幾點？', '禮拜一有開嗎', '下午三點過去有開嗎？', '最晚可以訂幾點的位子', '可以訂早上 10 點半的位子嗎', '哈囉 請問現在有開嗎～', '營業時間'],
    room: ['請問包廂一小時多少錢？', '包箱低消多少', '大包廂可以坐幾個人？', '8個人 小包廂坐得下嗎', '你們小包廂總共有幾間？', '包廂一次可以用多久', '請問有低消嗎？'],
    performance: ['今天晚上有誰表演？', '這週六有什麼表演', '下週一有表演嗎', '小安今天幾點開始唱', '晚星三重奏今天有來嗎', '禮拜五駐唱唱到幾點結束？', '11/20 有駐唱嗎', '禮拜三晚上是唱什麼類型的歌啊'] })) {
    for (const q of qs) { j = await ask(q, [topic]); t.push([j.answer_mode === 'template' && !j.push && !j.reply.includes(ASKED), `問法對得上：${q}`, JSON.stringify([j.answer_mode, j.reply])]); }
  }
  // 對不上的：交給 AI，不能貼模板的內容
  for (const [topic, qs] of Object.entries({
    hours: ['中秋節開到幾點', '聖誕節有營業嗎', '1/1有開嗎', '下雨天有開嗎', '廚房開到幾點', '停車場開到幾點', '外帶有營業嗎'],
    performance: ['今天有誰唱歌可以點歌嗎', '今晚有駐唱嗎要收錢嗎', '表演幾點開始可以進場佔位', '駐唱唱多久休息一次', '每天都有駐唱嗎', '下個月有表演嗎', '今天明天有表演嗎', '晚星三重奏禮拜幾上台'],
    room: ['包廂低消多少可以帶外食嗎', '低消多少可以刷卡嗎', '有包廂嗎 可以抽菸嗎', '包廂可以坐多久才要補錢', '延長可以坐多久', '輪椅坐得下嗎', '週六有包廂嗎', '低消是一個人嗎'] })) {
    for (const q of qs) { j = await ask(q, [topic]); t.push([j.answer_mode === 'ai' && !!j.qa_data && !j.push && j.reply_prefix === '', `問法對不上：${q}`, JSON.stringify([j.answer_mode, j.reply])]); }
  }
  // 一則問兩件事：兩個主題都要對得上
  j = await ask('開到幾點？包廂低消多少', ['hours', 'room']);
  t.push([j.answer_mode === 'template' && j.reply.includes('營業時間') && j.reply.includes('低消'), '兩個主題都對得上：兩段模板', j.reply]);
  j = await ask('開到幾點？包廂有投影機嗎', ['hours', 'room']);
  t.push([j.answer_mode === 'ai', '兩個主題只對上一個：整則交給 AI', j.answer_mode]);
  j = await ask('開到幾點', ['hours', 'room']);
  t.push([j.answer_mode === 'ai', '標了兩個主題，訊息只對上一個：交給 AI', j.answer_mode]);
  j = await ask('包廂低消多少', ['hours']);
  t.push([j.answer_mode === 'ai', '問法和標的主題對不起來：交給 AI', j.answer_mode]);
  // 先後：線索字、店名在問法前面
  j = await ask('颱風天幾點開門', ['hours']); t.push([j.answer_mode === 'cue', '線索字先看', j.answer_mode]);
  j = await ask('南港店幾點開門', ['hours']); t.push([j.answer_mode === 'other_store', '店名先看', j.answer_mode]);
  // 訂位訊息順便問：訂位資料不算「不認得的字」
  j = await book('11/20 晚上7點 4位 小包廂 王 0912345678，開到幾點', { topics: ['hours'] });
  t.push([j.action === 'create_booking' && j.answer_mode === null && j.reply.includes('營業時間：') && j.push.startsWith('新訂位待確認'), '訂位成立又問，對得上：接模板', j.reply]);
  j = await book('11/20 晚上7點 4位 小包廂 王小明 0912-345-678 請問停車場開到幾點', { name: '王小明', topics: ['hours'] });
  t.push([j.action === 'create_booking' && j.answer_mode === 'ai' && j.reply_prefix.startsWith('已收到') && j.push.startsWith('新訂位待確認') && !j.reply_prefix.includes('營業時間'), '訂位成立又問，對不上：交給 AI，訂位通知照舊', JSON.stringify([j.answer_mode, j.push])]);
  k = (await runNode('check-answer.js', [{ text: A(false, '') }], { Decide: j }))[0];
  t.push([k.reply.startsWith('已收到') && k.reply.includes(ASKED) && k.push.startsWith('新訂位待確認') && k.push.includes('停車場開到幾點'), '同上，AI 說不知道：回覆和兩個通知都在', JSON.stringify([k.reply, k.push])]);
  j = await book('11/20 晚上7點 4位 王 0912345678，請問有低消嗎', { room_type: null, topics: ['room'] });
  t.push([j.action === 'ask_room' && j.answer_mode === null && j.reply.split('低消').length === 3, '問包廂大小時問低消：包廂說明只出現一次，不另外回答', j.reply]);
  j = await book('11/20 晚上7點 4位 王 0912345678，包廂可以帶外食嗎', { room_type: null, topics: ['room'] });
  t.push([j.action === 'ask_room' && j.answer_mode === 'ai' && j.reply_prefix.includes('小包廂還是大包廂') && j.draft_next?.asked === 'room_type', '問包廂大小時問包廂說明答不出來的：問題不能丟掉，交給 AI', JSON.stringify([j.answer_mode, j.reply])]);
  j = await book('11/20 晚上7點 4位 王 0912345678，包廂低消多少，開到幾點', { room_type: null, topics: ['room', 'hours'] });
  t.push([j.action === 'ask_room' && j.answer_mode === null && j.reply.includes('營業時間：') && j.reply.split('\n\n').filter(p => p.startsWith('包廂：')).length === 0, '問包廂大小時問兩件，都對得上：只補營業時間', j.reply]);
  j = await book('想訂 11/20 晚上7點，今天開到幾點', { people: null, name: null, phone: null, room_type: null, topics: ['hours'] });
  t.push([j.action === 'save_draft' && j.answer_mode === null && j.reply.includes('營業時間：'), '資料不齊又問，對得上：接模板', j.reply]);
  j = await book('想訂 11/20 晚上7點，包廂有投影機嗎', { people: null, name: null, phone: null, room_type: null, topics: ['room'] });
  t.push([j.action === 'save_draft' && j.answer_mode === 'ai' && j.reply_prefix.includes('還需要') && !j.push, '資料不齊又問，對不上：交給 AI', JSON.stringify([j.answer_mode, j.reply_prefix])]);
  for (const [ok, name, detail] of t) check(ok, name, detail);
  console.log('問法：', t.length, '個');
}
async function testToday() {
  // 12. 給 AI 的店家資料第一行是今天的日期和星期，照 now_iso 換成台北時間算
  const t = [];
  const ask = (now, text, topics, extra = {}) => decideOnce(now, X({ intent: 'question', has_question: true, topics, ...extra }), null, [], text);
  const line = j => String(j.qa_data).split('\n')[0];
  for (const [name, now, want] of [
    ['下午', '2026-11-03T15:00:00+08:00', '今天是 2026 年 11/3（二）'],
    ['跨日前一分鐘', '2026-11-03T23:59:00+08:00', '今天是 2026 年 11/3（二）'],
    ['剛過午夜', '2026-11-04T00:00:00+08:00', '今天是 2026 年 11/4（三）'],
    ['UTC 還是前一天，台北已經隔天', '2026-11-03T16:30:00Z', '今天是 2026 年 11/4（三）'],
    ['UTC 跟台北同一天', '2026-11-03T15:59:00Z', '今天是 2026 年 11/3（二）'],
    ['跨月', '2026-11-30T16:00:00Z', '今天是 2026 年 12/1（二）'],
    ['跨年前', '2026-12-31T23:59:59+08:00', '今天是 2026 年 12/31（四）'],
    ['跨年後', '2026-12-31T16:00:00Z', '今天是 2027 年 1/1（五）']]) {
    const j = await ask(now, '有什麼推薦的菜', ['menu']);
    t.push([j.answer_mode === 'ai' && line(j) === want && j.qa_data.split('\n')[1] === '店家資訊：' && j.qa_data.split('今天是').length === 2, `今天的日期（${name}）`, line(j)]);
  }
  // 節目的日期跟今天那一行對得起來：今晚、明天、跨年
  const q = '今晚的駐唱可以點歌嗎';
  let j = await ask('2026-11-03T15:00:00+08:00', q, ['performance'], { date_kind: 'offset', date_offset: 0 });
  t.push([line(j) === '今天是 2026 年 11/3（二）' && j.qa_data.includes('\n11/3（二）的表演：\n'), '問今晚：今天和節目是同一天', j.qa_data.slice(-60)]);
  j = await ask('2026-11-03T15:00:00+08:00', '明天的駐唱可以點歌嗎', ['performance'], { date_kind: 'offset', date_offset: 1 });
  t.push([line(j) === '今天是 2026 年 11/3（二）' && j.qa_data.includes('\n11/4（三）的表演：\n'), '問明天：節目是隔天', j.qa_data.slice(-60)]);
  j = await ask('2026-11-03T16:30:00Z', q, ['performance'], { date_kind: 'offset', date_offset: 0 });
  t.push([line(j) === '今天是 2026 年 11/4（三）' && j.qa_data.includes('\n11/4（三）的表演：\n'), '剛過午夜問今晚：兩邊一起換日', j.qa_data.slice(-60)]);
  j = await ask('2026-12-31T20:00:00+08:00', '明天的駐唱可以點歌嗎', ['performance'], { date_kind: 'offset', date_offset: 1 });
  t.push([line(j) === '今天是 2026 年 12/31（四）' && j.qa_data.includes('\n2027/1/1（五）的表演：\n'), '跨年問明天：節目日期帶年份', j.qa_data.slice(-60)]);
  // 訂位順便問、要 AI 回答的，也有
  j = await decideOnce('2026-11-03T15:00:00+08:00', { date_kind: 'absolute', month: 11, day: 20, hour: 7, minute: 0, period: 'evening', has_question: true, topics: ['other'] }, null, [], '11/20 晚上7點 4位 小包廂 王 0912345678，可以停車嗎');
  t.push([j.action === 'create_booking' && j.answer_mode === 'ai' && line(j) === '今天是 2026 年 11/3（二）', '訂位順便問：也有今天的日期', line(j)]);
  // 客人看到的回覆不會有這一行：模板、轉給店家的都不帶店家資料
  for (const [text, topics] of [['你們營業到幾點？', ['hours']], ['颱風天有開嗎', ['hours']], ['南港店有包廂嗎', ['room']]]) {
    j = await ask('2026-11-03T15:00:00+08:00', text, topics);
    t.push([j.answer_mode !== 'ai' && !j.qa_data && !j.reply.includes('今天是'), `不走 AI 的沒有這一行：${text}`, j.reply]);
  }
  for (const [ok, name, detail] of t) check(ok, name, detail);
  console.log('今天的日期：', t.length, '個');
}

async function testSignature() {
  // 4. 簽章比對：Sign Body（Crypto 節點）算出的值放在 expected_signature，這裡用 Node 的 crypto 模擬它
  const secret = 'local-test-secret';
  const body = { destination: 'Ux', events: [
    { type: 'message', mode: 'active', timestamp: 1762153200000, source: { type: 'user', userId: 'Ua' }, replyToken: 'r1', message: { type: 'text', text: '明天晚上7點 4位' } },
    { type: 'message', mode: 'active', timestamp: 1762153200001, source: { type: 'user', userId: 'Ua' }, replyToken: 'r2', message: { type: 'sticker' } },
    { type: 'follow', mode: 'active', timestamp: 1762153200002, source: { type: 'user', userId: 'Ub' }, replyToken: 'r3' },
    { type: 'message', mode: 'standby', timestamp: 1762153200003, source: { type: 'user', userId: 'Ua' }, message: { type: 'text', text: 'x' } },
    { type: 'message', mode: 'active', timestamp: 1762153200004, source: { type: 'group', groupId: 'G', userId: 'Ua' }, replyToken: 'r5', message: { type: 'text', text: 'y' } },
  ] };
  const raw = JSON.stringify(body);
  const good = nodeCrypto.createHmac('sha256', secret).update(raw).digest('base64');
  const run = sig => runNode('check-signature.js', [{ headers: sig ? { 'x-line-signature': sig } : {}, body, expected_signature: good }]);
  const ok = await run(good);
  check(ok.map(i => i.kind).join(',') === 'text,non_text,follow', '簽章正確：留下 3 個事件（standby、群組不處理）', ok.map(i => i.kind).join(','));
  check((await run('AAAA' + good.slice(4))).length === 0, '簽章錯誤：全部丟掉');
  check((await run(null)).length === 0, '沒有簽章：全部丟掉');
  console.log('簽章：3 個');
}

(async () => {
  await testFlow();
  await testEdges();
  await testPrepare();
  await testChangeCancel();
  await testRooms();
  await testCheckAnswer();
  await testOtherStore();
  await testCues();
  await testAllergyNotice();
  await testForms();
  await testToday();
  await testSignature();
  console.log(fail === 0 ? `全部通過（${pass} 項）` : `${fail} 項失敗，${pass} 項通過`);
  process.exit(fail ? 1 : 0);
})();
