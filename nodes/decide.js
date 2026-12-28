// Decide：AI 只負責把訊息讀成 JSON，這裡由程式逐欄檢查、換算日期、合併之前給過的資料、問包廂大小、查空包廂，
// 再決定要做什麼（建立、取消、改期、存草稿，或只回固定說明）和要回什麼字。回覆全部是固定模板。
const ctx = $('Prepare').first().json;
const raw = String($input.first().json.text ?? '');

// ===== 店家規則（示範用） =====
const OPEN = '11:00';        // 最早可訂時間
const LAST = '21:00';        // 最晚可訂時間
const MAX_PEOPLE = 20;       // 最大的包廂坐得下的人數
const MAX_DAYS = 60;         // 只收今天起 60 天內的訂位
const SLOT_MINUTES = 120;    // 每筆訂位佔用包廂 2 小時
const ROOMS = [              // 要小包廂還是大包廂由客人選，程式只在那個大小裡找有空的一間
  { id: 'A', name: '小包廂 A', type: 'small', max: 8 },
  { id: 'B', name: '小包廂 B', type: 'small', max: 8 },
  { id: 'C', name: '大包廂', type: 'large', max: 20 },
];
const TYPES = ['small', 'large'];
const TYPE_NAME = { small: '小包廂', large: '大包廂', any: '大小都可以' };
const typeMax = t => Math.max(...ROOMS.filter(r => r.type === t).map(r => r.max));
const SMALL_MAX = typeMax('small');

const FIELDS = ['date', 'time', 'people', 'name', 'phone'];
const LABEL = { date: '日期', time: '時間', people: '人數', name: '姓名', phone: '電話' };
const ASK = {
  date: '日期（例如 11/8 或 這週六）',
  time: '時間（可訂 11:00 到 21:00）',
  people: '人數（最多 20 位）',
  name: '訂位人姓名',
  phone: '聯絡電話',
};
const EXAMPLE = '這週六晚上 7 點，6 位，王小明 0912345678';
const GREETING = `您好，我是訂位小幫手。請告訴我日期、時間、人數、姓名和電話，例如：${EXAMPLE}\n\n已經訂好的位子，也可以跟我說「取消訂位」或「改期」。`;
const CONFIRM_HINT = '確定的話請回「確定」，不要的話請回「不要」。';

// ===== 台北時間（UTC+8，沒有日光節約時間） =====
const TZ = 8 * 3600e3;
const DAY = 86400e3;
const nowMs = ctx.now_iso ? Date.parse(ctx.now_iso) : Date.now();
const local = new Date(nowMs + TZ);
const today = Math.floor((nowMs + TZ) / DAY);                     // 今天（從 1970-01-01 算起的第幾天）
const nowMinutes = local.getUTCHours() * 60 + local.getUTCMinutes();
const dayToStr = d => new Date(d * DAY).toISOString().slice(0, 10);
const strToDay = s => Math.floor(Date.parse(s + 'T00:00:00Z') / DAY);
const weekdayOf = d => ((new Date(d * DAY).getUTCDay() + 6) % 7) + 1;   // 週一 1 … 週日 7
const WD = ['', '一', '二', '三', '四', '五', '六', '日'];
const toMinutes = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMinutes = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

function showDate(s) {
  const d = strToDay(s), dt = new Date(d * DAY);
  const md = `${dt.getUTCMonth() + 1}/${dt.getUTCDate()}`;
  const y = dt.getUTCFullYear() === local.getUTCFullYear() ? '' : `${dt.getUTCFullYear()}/`;
  return `${y}${md}（${WD[weekdayOf(d)]}）`;
}
function showPhone(p) {
  return /^09\d{8}$/.test(p) ? `${p.slice(0, 4)}-${p.slice(4, 7)}-${p.slice(7)}` : p;
}
function show(f, v) {
  if (f === 'date') return showDate(v);
  if (f === 'people') return `${v} 位`;
  if (f === 'phone') return showPhone(v);
  return v;
}
const roomName = id => ROOMS.find(r => r.id === id)?.name ?? '';
const typeOfRoom = id => ROOMS.find(r => r.id === id)?.type ?? null;
const summary = b => `${showDate(b.date)}${b.time}，${b.people} 位`;
const summaryRoom = b => summary(b) + (b.room ? `，${roomName(b.room)}` : '');
const contact = b => `${b.name} ${showPhone(b.phone)}`;
const bookingLines = b => [...FIELDS.map(f => `${LABEL[f]}：${show(f, b[f])}`), ...(b.room ? [`包廂：${roomName(b.room)}`] : [])].join('\n');

// ===== 讀 AI 回傳的 JSON =====
function parseAi(s) {
  const m = s.match(/\{[\s\S]*\}/);          // 去掉 ```json 之類的包裝
  if (!m) return null;
  try { const o = JSON.parse(m[0]); return o && typeof o === 'object' && !Array.isArray(o) ? o : null; }
  catch { return null; }
}
// 整數檢查：AI 有時會把數字寫成字串，只接受純數字的字串
function int(v) {
  if (Number.isInteger(v)) return v;
  if (typeof v === 'string' && /^\d+$/.test(v.trim())) return Number(v.trim());
  return null;
}
const isBlank = v => v === null || v === undefined || v === '';

// ===== 逐欄檢查。回傳 null（這則訊息沒提到）、{ value } 或 { error } =====
function resolveDate(a) {
  const kind = a.date_kind;
  if (isBlank(kind) || kind === 'none') return null;
  let d = null;
  if (kind === 'offset') {
    const n = int(a.date_offset);
    if (n === null || n < 0 || n > 3) return { error: 'date_unclear' };
    d = today + n;
  } else if (kind === 'weekday') {
    const w = int(a.weekday);
    if (w === null || w < 1 || w > 7) return { error: 'date_unclear' };
    const monday = today - (weekdayOf(today) - 1);
    if (a.week === 'this') d = monday + (w - 1);
    else if (a.week === 'next') d = monday + 7 + (w - 1);
    else d = today + ((w - weekdayOf(today) + 7) % 7);           // 只說「週六」：從今天起最近的週六
  } else if (kind === 'absolute') {
    const day = int(a.day);
    let month = int(a.month), year = int(a.year);
    if (day === null || day < 1 || day > 31) return { error: 'date_unclear' };
    if (month !== null && (month < 1 || month > 12)) return { error: 'date_invalid' };
    if (year !== null && year < 100) year += 2000;                // 26/11/8
    if (year !== null && year >= 100 && year < 200) year += 1911; // 民國年
    const ty = local.getUTCFullYear(), tm = local.getUTCMonth() + 1;
    const make = (y, m) => {                                      // 2/30 這種不存在的日期回傳 null
      const t = Date.UTC(y, m - 1, day);
      return new Date(t).getUTCMonth() === m - 1 ? Math.floor(t / DAY) : null;
    };
    if (month === null) {                                         // 只說「8 號」：這個月還沒過就用這個月，否則下個月
      d = make(ty, tm);
      if (d === null || d < today) d = tm === 12 ? make(ty + 1, 1) : make(ty, tm + 1);
      if (d === null) return { error: 'date_invalid' };
    } else if (year !== null) {
      d = make(year, month);
      if (d === null) return { error: 'date_invalid' };
    } else {                                                      // 沒寫年份：今年已經過了，而且明年那天在 60 天內，才當成明年
      d = make(ty, month);
      if (d === null) return { error: 'date_invalid' };
      if (d < today) {
        const next = make(ty + 1, month);
        if (next !== null && next - today <= MAX_DAYS) d = next;
      }
    }
  } else {
    return { error: 'date_unclear' };                             // unclear 或看不懂的值
  }
  if (d < today) return { error: 'date_past', shown: showDate(dayToStr(d)) };
  if (d - today > MAX_DAYS) return { error: 'date_too_far', shown: showDate(dayToStr(d)) };
  return { value: dayToStr(d) };
}

function resolveTime(a) {
  let h = int(a.hour), m = int(a.minute);
  let p = isBlank(a.period) ? null : a.period;
  if (p === 'night') p = 'evening';
  if (h === null) return p ? { error: 'time_need_hour', period: p } : null;   // 只說「晚上」
  if (m === null) m = 0;
  if (h < 0 || h > 24 || m < 0 || m > 59) return { error: 'time_invalid' };
  if (p === 'afternoon' || p === 'evening') {
    if (h >= 1 && h <= 11) h += 12;
    else if (h === 12 && p === 'evening') h = 0;                  // 晚上 12 點
  } else if (p === 'noon') {
    if (h >= 1 && h <= 2) h += 12;                                // 中午 1 點＝13:00
  } else if (p !== 'morning' && h >= 1 && h <= 10) {
    h += 12;                                                      // 沒說早晚：店 11 點才開，1 到 10 點當成下午或晚上
  }
  if (h === 24) h = 0;
  const t = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  if (t < OPEN || t > LAST) return { error: 'time_out_of_hours', shown: t };
  return { value: t };
}

function resolvePeople(a) {
  if (isBlank(a.people)) return null;
  const n = int(a.people);
  if (n === null || n < 1) return { error: 'people_invalid' };
  if (n > MAX_PEOPLE) return { error: 'people_too_many', shown: n };
  return { value: n };
}

function resolveName(a) {
  if (isBlank(a.name)) return null;
  const s = String(a.name).replace(/\s+/g, ' ').trim();
  if (!s || s.length > 20) return { error: 'name_invalid' };
  return { value: s };
}

function resolvePhone(a) {
  if (isBlank(a.phone)) return null;
  const shown = String(a.phone);
  let s = shown
    .replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))   // 全形數字
    .replace(/[\s\-‐－–—().（）]/g, '');
  if (s.startsWith('+886')) s = '0' + s.slice(4);
  else if (s.startsWith('886') && s.length >= 11) s = '0' + s.slice(3);
  if (/^09\d{8}$/.test(s) || /^0[2-8]\d{7,8}$/.test(s)) return { value: s };
  return { error: 'phone_invalid', shown };
}

// 客人選的包廂大小：small、large，或 any（大小都可以）。沒說或看不懂的值當成沒說
function resolveRoomType(a) {
  return ['small', 'large', 'any'].includes(a.room_type) ? { value: a.room_type } : null;
}
const sizeOf = v => (v === 'small' || v === 'large' ? v : null);

function errorText(code, r = {}) {
  const periodWord = { morning: '早上', noon: '中午', afternoon: '下午', evening: '晚上' }[r.period] ?? '';
  return {
    date_past: `${r.shown ?? '這個日期'}已經過了，請給我今天以後的日期。`,
    date_too_far: `目前只接受 ${MAX_DAYS} 天內的訂位，${r.shown ?? '這個日期'}太遠了。`,
    date_invalid: '這個日期好像不存在，請再確認一次。',
    date_unclear: '日期我不太確定是哪一天，請告訴我日期（例如 11/8 或 這週六）。',
    time_need_hour: `請問${periodWord}幾點呢？`,
    time_out_of_hours: `可訂位的時間是 ${OPEN} 到 ${LAST}，${r.shown ?? '這個時間'} 不在範圍內。`,
    time_invalid: '時間好像不對，請再說一次（例如 晚上 7 點）。',
    time_passed: `今天 ${r.shown ?? ''} 已經過了，請給我其他時間。`,
    people_too_many: `包廂最多 ${MAX_PEOPLE} 位，${r.shown} 位請直接聯絡店家，或告訴我新的人數。`,
    people_invalid: '人數好像不對，請告訴我幾位。',
    name_invalid: '請告訴我訂位人的姓名。',
    phone_invalid: `電話「${r.shown ?? ''}」格式好像不對，請給我手機（09 開頭共 10 碼）或市話。`,
    room_full: `${r.shown ?? '這個時段'}的${r.typeName ?? '包廂'}已經訂滿了。`
      + (r.free?.length ? `同一天${r.typeName ?? ''}還可以訂：${r.free.join('、')}。` : '這一天都訂滿了，請換一天。'),
    room_type_full: `${r.shown ?? '這個時段'}的${r.typeName ?? '包廂'}已經訂走了。`
      + (r.free?.length ? `同一天${r.typeName ?? ''}還可以訂：${r.free.join('、')}。` : ''),
  }[code];
}

// ===== 包廂：同一間包廂，兩筆訂位的開始時間相差不到 2 小時就算重疊 =====
const bookings = ctx.bookings ?? [];                              // 之後的有效訂位（所有客人）
const byTime = (a, b) => (a.date + a.time).localeCompare(b.date + b.time);
const mine = bookings.filter(b => b.user_id === ctx.user_id).sort(byTime);
const overlaps = (t1, t2) => Math.abs(toMinutes(t1) - toMinutes(t2)) < SLOT_MINUTES;
// 指定大小（small / large）就只找那個大小；沒指定就找坐得下的任何一間，由小到大
function freeRoom(date, time, people, type = null, excludeId = null) {
  for (const room of ROOMS) {
    if (room.max < people || (type && room.type !== type)) continue;
    const busy = bookings.some(b => b.id !== excludeId && b.room === room.id && b.date === date && overlaps(b.time, time));
    if (!busy) return room;
  }
  return null;
}
// 客滿時，找同一天離客人要的時間最近、還有包廂的時段（最多 3 個）
function freeTimes(date, time, people, type = null, excludeId = null) {
  const found = [];
  for (let m = toMinutes(OPEN); m <= toMinutes(LAST); m += 30) {
    const t = fromMinutes(m);
    if (t === time) continue;
    if (strToDay(date) === today && m <= nowMinutes) continue;
    if (freeRoom(date, t, people, type, excludeId)) found.push(t);
  }
  const ref = toMinutes(time);
  return found
    .sort((a, b) => Math.abs(toMinutes(a) - ref) - Math.abs(toMinutes(b) - ref) || toMinutes(a) - toMinutes(b))
    .slice(0, 3)
    .sort((a, b) => toMinutes(a) - toMinutes(b));
}

// ===== 輸出 =====
const draft = ctx.draft;                       // Prepare 查到、還沒過期的草稿；沒有就是 null
const pending = draft?.pending_action ?? null;
const base = {
  source: ctx.source, kind: ctx.kind, user_id: ctx.user_id, reply_token: ctx.reply_token,
  text: ctx.text, now_iso: ctx.now_iso ?? null, is_test: ctx.is_test === true, event_id: ctx.event_id ?? null,
  test_id: ctx.test_id ?? null, title: ctx.title ?? null, step: ctx.step ?? null, expect: ctx.expect ?? null,
};
let ai = null;
// 客人提到過敏就馬上通知店家，附客人原文；訂位流程和給客人的回覆不變。放在這裡，取消、改期、資料不齊這些出口都會經過
// 有問問題的，answerQuestion() 已經把原文轉給店家了（通知裡有「原文」），不再重複
function allergyNotice(push) {
  if (cueRule !== 'allergy' || String(push ?? '').includes(`「${ctx.text}」`)) return {};
  return { push: [push, `客人提到過敏：\n「${ctx.text}」`].filter(Boolean).join('\n\n') };
}
const finish = o => [{ json: { ...base, intent: null, has_question: false, missing: [], errors: [],
  booking_op: null, booking: null, draft_op: 'none', draft_next: null, push: null, answer_mode: null, ...o, ...allergyNotice(o.push), ai, ai_raw: raw } }];

// 草稿的一列：訂位中的欄位和包廂大小，加上等客人回答的事（確定與否、選第幾筆、改成什麼）
function draftRow(fields, asked, p = {}) {
  const r = { user_id: ctx.user_id, is_test: base.is_test, asked: asked || '' };
  for (const f of FIELDS) r[f] = isBlank(fields?.[f]) ? null : fields[f];
  r.room_type = isBlank(fields?.room_type) ? null : fields.room_type;
  r.pending_action = p.action ?? null;
  r.pending_booking_id = p.booking_id ?? null;
  r.pending_date = p.date ?? null;
  r.pending_time = p.time ?? null;
  r.pending_people = p.people ?? null;
  r.pending_room = p.room ?? null;             // 改期時要換成的包廂大小（small / large）
  r.pending_choices = p.choices ?? null;
  return r;
}
const draftFields = () => ({ ...Object.fromEntries(FIELDS.map(f => [f, draft?.[f] ?? null])), room_type: draft?.room_type ?? null });
const hasFields = o => FIELDS.some(f => !isBlank(o?.[f]));
const hasData = o => hasFields(o) || !isBlank(o?.room_type);
const missingOf = o => FIELDS.filter(f => isBlank(o?.[f]));
const nextAsk = o => (missingOf(o).length ? missingOf(o).join(',') : 'room_type');   // 五項都齊了，接下來問包廂大小
// 保留訂位中的欄位，等客人回答的事換成 p（沒有就清掉）
function keepDraft(asked, p = null) {
  const fields = draftFields();
  if (!hasData(fields) && !p) return { draft_op: draft ? 'delete' : 'none', draft_next: null };
  return { draft_op: 'upsert', draft_next: draftRow(fields, asked ?? (hasData(fields) ? nextAsk(fields) : ''), p ?? {}) };
}
const clearPending = () => (pending ? keepDraft(null, null) : {});
const reminder = () => {
  const fields = draftFields(), miss = missingOf(fields);
  if (!hasData(fields)) return '';
  if (miss.length) return `\n\n您的訂位還需要：${miss.map(f => ASK[f]).join('、')}`;
  return draft?.asked === 'room_type' ? '\n\n您的訂位還差一步：請問要小包廂還是大包廂？' : '';
};

function askCancel(b, intent) {
  return finish({ action: 'ask_confirm', intent, ...keepDraft('confirm', { action: 'confirm_cancel', booking_id: b.id }),
    reply: `要取消這筆訂位嗎？\n${summaryRoom(b)}\n${contact(b)}\n\n${CONFIRM_HINT}` });
}
function askPick(kind, list, question, intent, prior = null) {
  return finish({ action: 'ask_pick', intent,
    ...keepDraft('pick', { action: kind, choices: list.map(b => b.id).join(','),
      date: prior?.date ?? null, time: prior?.time ?? null, people: prior?.people ?? null, room: prior?.room_type ?? null }),
    reply: `您有 ${list.length} 筆訂位：\n${list.map((b, i) => `${i + 1}. ${summary(b)}`).join('\n')}\n\n${question}` });
}
function askChangeTarget(b, intent, lead = '', errors = []) {
  return finish({ action: 'ask_change', intent, errors,
    ...keepDraft('change_target', { action: 'ask_change_target', booking_id: b.id }),
    reply: `${lead ? lead + '\n\n' : ''}要把這筆訂位改成哪一天、幾點呢？\n${summaryRoom(b)}` });
}
const pendingType = v => sizeOf(v) ?? typeOfRoom(v);   // 舊版草稿存的是包廂代號（A、B、C）
// 改期或換包廂：新的日期、時間、人數、包廂大小，沒給的沿用原本的；檢查完、確定有空包廂，才請客人確認
function proposeChange(b, prior, intent) {
  const next = { date: prior?.date ?? null, time: prior?.time ?? null, people: prior?.people ?? null, room_type: prior?.room_type ?? null };
  const errs = [];
  for (const f of ['date', 'time', 'people']) {
    const r = res[f];
    if (!r) continue;
    if (r.error) errs.push({ code: r.error, msg: errorText(r.error, r) });
    else next[f] = r.value;
  }
  if (sizeOf(res.room_type?.value)) next.room_type = res.room_type.value;
  if (errs.length) return askChangeTarget(b, intent, errs.map(e => e.msg).join('\n'), errs.map(e => e.code));
  if (!next.date && !next.time && !next.people && !next.room_type) return askChangeTarget(b, intent);
  const t = { date: next.date ?? b.date, time: next.time ?? b.time, people: next.people ?? b.people };
  if (strToDay(t.date) === today && toMinutes(t.time) <= nowMinutes) {
    return askChangeTarget(b, intent, errorText('time_passed', { shown: t.time }), ['time_passed']);
  }
  // 包廂大小：客人這次有說就照說的，沒說就沿用原本的；人數超過小包廂，才換成大包廂
  const cur = typeOfRoom(b.room);
  let type = next.room_type ?? cur ?? 'small', note = '';
  if (type === 'small' && t.people > SMALL_MAX) {
    type = 'large';
    note = `小包廂最多 ${SMALL_MAX} 位，${t.people} 位要換成大包廂。`;
  }
  if (t.date === b.date && t.time === b.time && t.people === b.people && type === cur) {
    return finish({ action: 'none', intent, ...keepDraft(null, null), reply: '這和原本的訂位一樣，不用改。' });
  }
  const other = mine.find(x => x.id !== b.id && x.date === t.date && overlaps(x.time, t.time));
  if (other) {
    return askChangeTarget(b, intent, `您在 ${summary(other)} 已經有另一筆訂位了。`, ['duplicate_booking']);
  }
  const room = freeRoom(t.date, t.time, t.people, type, b.id);
  if (!room) {
    const free = freeTimes(t.date, t.time, t.people, type, b.id);
    return askChangeTarget(b, intent, errorText('room_full', { shown: `${showDate(t.date)}${t.time}`, typeName: TYPE_NAME[type], free }), ['room_full']);
  }
  return finish({ action: 'ask_confirm', intent,
    ...keepDraft('confirm', { action: 'confirm_change', booking_id: b.id, date: t.date, time: t.time, people: t.people, room: type }),
    reply: `要把訂位改成這樣嗎？\n原本：${summaryRoom(b)}\n改成：${summary(t)}，${TYPE_NAME[type]}${note ? `\n${note}` : ''}\n\n${CONFIRM_HINT}` });
}

// ===== 回答店家相關的問題 =====
// 營業時間、包廂、表演有固定格式，由程式照資料套模板；料理和其他問題才交給 AI 照資料回答（下一步再由程式檢查）
const TOPICS = ['hours', 'room', 'performance', 'menu', 'other'];
const INFO_LABEL = { hours: '營業時間', booking: '訂位', rooms: '包廂', performance: '表演', parking: '停車', payment: '付款' };
const info = ctx.store_info ?? {};
const TO_STORE = '這個問題小幫手答不出來，已經轉給店家，店家會再回覆您。';

// ===== 線索字：店家資料裡沒寫、要店家自己回答的話題 =====
// 過敏答錯會傷到人，所以不管要套模板還是 AI 回答，問題裡有這些字就轉給店家
const ALLERGY_CUE = /過敏|花生|堅果|麩質|小麥/;
// 其他的只在要套模板時看：模板只會照主題回固定的資料，看不出客人問的事資料裡沒有。AI 回答的有 found 和 Check Answer 檢查
// 字是照 store-kb-qa 的 grade.py 的 CUE（6 類），「唱歌、上台」改窄成客人自己要唱，
// 「活的」不算「生活的」，「經營」「可以唱」後面在問時間的也不算（問的是營業時間、表演時間，模板答得出來）
const TEMPLATE_CUES = [
  /產地|食材來源|(?<!生)活的|冷凍|味精|添加|辣/,                                 // 過敏與食材（過敏的字在上面）
  /優惠|折扣|打折|會員|集點|點數|喝到飽|吃到飽|暢飲/,                            // 優惠與會員
  /寵物|狗|貓|蛋糕|拖鞋|服裝|自己的麥克風|自己帶樂器/,                           // 店內規範
  /(?:可以|能|想|想要|讓|開放)(?:我們|我|自己|客人|在包廂裡?|在裡面|也|去|來|上去|上)*(?:唱|上台|表演)(?!到|多久|幾點)/,   // 店內規範：客人自己要唱
  /先點菜|預先點|菜單上沒有|菜單外|請師傅|盒子錢|餐盒費/,                        // 點餐規定
  /wifi|無線網路|颱風|天災|停電|同一個老闆|經營(?!到|多久|時間)|等多久|隔音/i,   // 營運與設施
  /轉帳|匯款|訂金怎麼付/,                                                        // 訂金與付款
];
const cueText = String(ctx.text ?? '');
const cueRule = ALLERGY_CUE.test(cueText) ? 'allergy' : TEMPLATE_CUES.some(r => r.test(cueText)) ? 'template' : null;

// ===== 客人是不是指明別家分店 =====
// 店家資料只有民權店的。客人指明別家時不能套模板，直接轉給店家，不呼叫 AI
// 店名清單：store-kb-qa 的 branches.json 扣掉民權店，去掉「店」字；別的叫法是沒有民權店的縣市和簡稱
const OTHER_STORES = ['南港', '內湖', '信義', '公館', '士林', '天母', '西門', '松山', '板橋', '新莊', '三重', '中和', '新店', '淡水', '桃園', '中壢', '竹北', '台中一中', '逢甲'];
const OTHER_ALIASES = ['新北', '新竹', '台中', '一中'];
const STORE_NAMES = [...OTHER_STORES, ...OTHER_ALIASES].sort((a, b) => b.length - a.length).join('|');   // 長的先比，「台中一中」才不會只比到「台中」
const TIME_WORD = '(?:平日|假日|週末|(?:週|禮拜|星期)[一二三四五六日天]|今天|明天|今晚|晚上|中午|下午)?';
const OTHER_STORE_RULES = [
  // 條件一：店名後面接「店、分店、那家」這類字；「西門町那家」「逢甲夜市那間」這種中間夾地標的也算
  new RegExp(`(?:${STORE_NAMES})(?:的?(?:店|分店|門市|[那哪這][家間])|(?:町|夜市|車站|站)的?那[家間])`),
  // 條件二：只說地名，後面直接接問店家的詞（中間可以夾時間）；前面是「從、住、在」這類字的是出發地，不算；「有事、有點遠」不是在問有沒有
  new RegExp(`(?<![從住在離到往去來])(?:${STORE_NAMES})(?:的|那邊|\\s)*${TIME_WORD}(?:的|都|也|還|\\s)*(?:有(?!事|點)|幾點|開到|營業|包廂|低消|駐唱|表演)`),
  // 條件三：沒講哪一家，但明講是別家
  /(?:其他|別家|別的|別間)的?(?:分店|店)/,
];
const storeText = String(ctx.text ?? '').replace(/臺/g, '台');
const otherStoreRule = OTHER_STORE_RULES.findIndex(r => r.test(storeText)) + 1;   // 符合第幾條；0 是沒有指明別家
// 訂位訊息寫了別家：提醒客人這裡收的是民權店的訂位。只看條件一，免得「林信義」「陳公館」這種名字也觸發
const STORE_NOTE = OTHER_STORE_RULES[0].test(storeText) ? '\n\n提醒您：這個帳號收的是民權店的訂位。要訂別家分店，請直接聯絡那一家。' : '';
const perfs = ctx.performances ?? [];
const menuRows = ctx.menu ?? [];
const topicsOf = a => [...new Set((Array.isArray(a.topics) ? a.topics : []).filter(t => TOPICS.includes(t)))];
function perfDate() {                       // 問的是哪一天的表演：有說就照說的，沒說就是今天
  const r = res.date;
  if (r?.value) return { date: r.value };
  if (r?.error) return { error: r };
  return { date: dayToStr(today) };
}
function templateAnswer(topic) {
  if (topic === 'hours' && info.hours) return `營業時間：${info.hours}${info.booking ? `\n${info.booking}` : ''}`;
  if (topic === 'room' && info.rooms) return `包廂：${info.rooms}${info.booking ? `\n${info.booking}` : ''}`;
  if (topic === 'performance') {
    const pd = perfDate();
    if (pd.error) return errorText(pd.error.error, pd.error);
    const list = perfs.filter(x => x.date === pd.date);
    if (!list.length) return `${showDate(pd.date)}沒有安排表演。${info.performance ? `（${info.performance}）` : ''}`;
    return `${showDate(pd.date)}的表演：\n` + list.map(x => `${x.start} 到 ${x.end} ${x.performer}${x.style ? `（${x.style}）` : ''}`).join('\n');
  }
  return null;
}
// 給 AI 的店家資料，和檢查 AI 回答時要用的清單（菜名、表演者、資料裡出現過的金額）
function qaPack(topics) {
  // 今天的日期照 now_iso（台北時間）算；沒有這一行，AI 對不上「今晚」「明天」是節目表的哪一天
  const lines = [`今天是 ${local.getUTCFullYear()} 年 ${showDate(dayToStr(today))}`, '店家資訊：', ...Object.entries(info).map(([k, v]) => `- ${INFO_LABEL[k] ?? k}：${v}`)];
  lines.push('', '菜單：', ...menuRows.map(m => `- ${m.name}（${m.category}）NT$${m.price}${m.description ? `：${m.description}` : ''}${m.tags ? `【${m.tags}】` : ''}`));
  let performers = [];
  if (topics.includes('performance')) {
    const pd = perfDate();
    const list = pd.date ? perfs.filter(x => x.date === pd.date) : [];
    performers = list.map(x => x.performer);
    lines.push('', `${pd.date ? showDate(pd.date) : '那天'}的表演：`, ...(list.length ? list.map(x => `- ${x.start} 到 ${x.end} ${x.performer}（${x.style}）`) : ['- 沒有安排表演']));
  }
  const prices = [...menuRows.map(m => Number(m.price)),
    ...Object.values(info).flatMap(v => [...String(v).matchAll(/NT\$\s?([\d,]+)/g)].map(m => Number(m[1].replace(/,/g, ''))))];
  return { qa_data: lines.join('\n'), qa_menu: menuRows.map(m => m.name), qa_performers: performers, qa_prices: prices };
}
// ===== 問法對不對得上模板 =====
// 模板只會貼固定的資料，所以要整則訊息都看得懂才套：切成幾段，每一段從頭到尾都要能用下面的詞拼滿，
// 而且客人問的每個主題，至少有一段是模板答得出來的問法。有一個字不認得（節日、廚房、停車、點歌…），就交給 AI。
const alt = (...a) => a.join('|');
const NUM = '(?:[0-9]+|[一二兩三四五六七八九十]+)';
const GREET = alt('[你您妳]好', '哈[囉嘍]', '嗨', 'hi', 'hello', '早安', '午安', '晚安', '不好意思', '打擾(?:一下|了)?', '抱歉', '謝謝[您你妳]?', '感謝[您你妳]?', '感恩', '麻煩[您你妳]?了?', '拜託了?', '老闆', '店家', '小編');
const ASKS = alt('我?想?先?請?問一?下?', '我?想?請問一?下?', '我?想?請教一?下?', '我?想(?:要)?(?:知道|確認)一?下?', '順便問一?下?', '可以看一?下?', '幫我看一?下?', '對了', '那');
const TONE = alt('嗎', '呢', '啊', '阿', '喔', '哦', '噢', '耶', '欸', '誒', '啦', '吧', '呀', '了', '的', 'ㄇ', 'ㄋ', 'ㄚ', 'ㄟ', '哈+', 'ㄏ+', 'q+', 'xd+');
const YOU = alt('[你您妳][們ㄇ](?:家|店)?', '貴店', '店裡', '店內', '這[邊裡間]', '民權店?');
const COMMON = alt(GREET, ASKS, TONE, YOU, '大概', '大約', '差不多', '到底', '通常', `從(?:${STORE_NAMES})(?:過去|過來|出發)`);
const WEEKDAY = '(?:這個?|下個?|本)?(?:週|周|禮拜|星期|拜)[一二三四五六日天]';
const PART_OF_DAY = '早上|上午|中午|下午|傍晚|晚上|半夜|凌晨';
const CLOCK = `${NUM}(?:點半?|點${NUM}分|:[0-9]{2})(?:左右|前|後)?`;
const NEAR_DAY = alt('今[天日晚]', '明[天晚]', '大?後天', WEEKDAY, PART_OF_DAY);
const CALENDAR = alt(`${NUM}月${NUM}[日號]`, '[0-9]{1,2}/[0-9]{1,2}', `${NUM}[號日]`);
const PEOPLE = `(?:一共|總共|我們?一家)?${NUM}(?:幾|多)?(?:個|位|名)?(?:大人|人)?(?:左右)?`;
const ROOM = '[大小]?(?:包廂|包箱|包相|包間)[ab]?';
const PERF = '(?:駐唱表演|現場(?:表演|演唱|駐唱|音樂)|駐唱|表演|演出|唱歌|演唱|唱|上台)';
const WHO = '(?:誰|哪一?[位個組])(?:歌手|樂團|藝人|表演者|駐唱)?';
// 表演者照節目表，加上去掉「樂團、三重奏」的簡稱
const NAMES = [...new Set(perfs.map(x => String(x.performer)))].flatMap(n => [n, n.replace(/(?:樂團|三重奏)$/, ''), ...(n.match(/三重奏$/) ?? [])])
  .filter(n => n.length > 1).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') || '(?!)';
// 訂位時間、一次用多久：營業時間和包廂的模板都有寫
const BOOKING_ASKS = [
  '最[晚早](?:可以|能)?(?:訂位?|預約)(?:到)?幾點(?:的?(?:位子|位置|包廂))?',
  `(?:可以|能|可不可以|能不能)(?:訂位?|預約)(?:${PART_OF_DAY})?${CLOCK}的?(?:位子|位置|包廂)?`,
  `(?:${ROOM})?(?:一次|每次|最多|可以|能)*(?:用|坐|待|使用)(?:多久|幾個?小時)`,
];
// 每個主題：words 是可以出現的其他詞（時間、人數…），asks 是模板答得出來的問法
const FORMS = {
  // 營業時間：模板說的是「每天」。幾月幾號、幾號不算認得的詞，因為可能是節日，模板答不了
  hours: { words: alt(NEAR_DAY, CLOCK, '平日', '週末', '每[天日]', '都', '會', '要', '還', '也', '現在', '目前', '我們?', '過去', '到', '去'), asks: [
    '營業時間(?:是|到|從)*(?:幾點(?:到幾點)?|多少|什麼時候)?',
    '(?:開門?|開店|營業|經營)(?:時間)?(?:是|到|至)*(?:幾點(?:到幾點)?|多晚|什麼時候)',
    '(?:打烊|關門|關店|結束營業)(?:時間)?是?(?:幾點|什麼時候)',
    '(?:幾點|多早|多晚|什麼時候)(?:會|要)?(?:開門|開店|開始營業|營業|開|打烊|關門|關店|關|結束營業)',
    '(?:有沒有|還有|有|會不會|會|還)在?(?:開門?|營業)著?',
    ...BOOKING_ASKS] },
  // 包廂：不收時間。「週六有包廂嗎」問的是有沒有空位，模板答不了
  room: { words: alt(ROOM, PEOPLE, '各', '都', '會', '要', '我們?', '想?訂', '(?:同|這)?一間', '一次', '每次', '如果', '只有', '的話'), asks: [
    `(?:有沒有|有)?(?:${ROOM}的?)?(?:最低消費|基本消費|低[消銷])(?:(?:是|要|大概|各)*(?:多少(?:錢|元)?|怎麼[算收]|幾[塊元千]))?`,
    `${ROOM}(?:一個?小時|一次|一間)?(?:要|是|大概)*(?:多少錢|怎麼算錢?)`,
    '(?:最多|可以|能|大概)*(?:坐|容納|塞|進)?(?:最多)?(?:幾|多少)個?[人位]',
    '(?:坐不|塞不|容不)?(?:坐|塞|擠|容納)[得的]下',
    `(?:可以|能)(?:坐|容納|塞)${PEOPLE}`,
    '(?:總共|一共|共)?有?(?:幾|多少)間',
    `(?:有沒有|有)${ROOM}`,
    ...BOOKING_ASKS] },
  // 表演：模板只查一天的節目表。每天、下個月、哪一天這種問法不算認得的詞；一則說了兩天也不套（formFits）
  performance: { words: alt(NEAR_DAY, CALENDAR, NAMES, '那[組團]', '會', '要', '現在', '目前'), asks: [
    `(?:有|由|會?是)?${WHO}(?:在|要|會|來)*${PERF}`,
    `(?:${PERF}|歌手|表演者|樂團)的?人?(?:是|有)${WHO}`,
    `(?:有沒有|有)(?:安排)?(?:人|樂團|歌手)?(?:在|來|要|會)*${PERF}`,
    '(?:有沒有|有)(?:安排)?(?:樂團|歌手)',
    `有?(?:什麼|哪些)(?:${PERF}|節目|樂團|歌手)`,
    `${PERF}(?:時間)?(?:大概|是|會|從|可以)*(?:唱|表演)?(?:到)?幾點(?:開始|結束)?${PERF}?`,
    `幾點(?:開始|會|有|要)*${PERF}`,
    `(?:是|都)?(?:${PERF}|音樂)?的?是?(?:什麼|哪種|哪一種)(?:類型|風格|曲風)的?(?:歌|音樂|表演)?`,
    '(?:表演|駐唱|節目)(?:名單|表|單|時間表)',
    `(?:${NAMES})(?:那[組團])?(?:${NEAR_DAY}|${CALENDAR})*(?:有沒有|會不會|有|會)(?:在|來)?(?:${PERF}|在|來)`] },
};
// 訂位訊息裡的訂位資料（姓名、電話另外拿掉）
const BOOKING_WORDS = alt(COMMON, NEAR_DAY, CALENDAR, CLOCK, PEOPLE, ROOM, '我們?', '想', '要', '幫我', '訂位?', '預約', '[大小]的', '一間', '姓名', '名字', '電話', '手機', '叫');
const whole = s => new RegExp(`^(?:${s})$`, 'i');
const FORM_RE = Object.fromEntries(Object.entries(FORMS).map(([t, f]) => [t, { words: whole(alt(COMMON, f.words)), asks: whole(f.asks.map(a => `(?:${a})`).join('|')) }]));
const BOOKING_RE = whole(BOOKING_WORDS);
const DAY_RE = new RegExp(alt('今[天日晚]', '明[天晚]', '大?後天', WEEKDAY, CALENDAR), 'g');
// 一段能不能用認得的詞從頭拼到尾：0 不能；1 能，但沒有在問；2 能，而且有模板答得出來的問法
function spell(seg, words, asks) {
  const best = [1, ...Array(seg.length).fill(0)];
  for (let i = 0; i < seg.length; i++) if (best[i]) for (let j = i + 1; j <= seg.length; j++) {
    const w = seg.slice(i, j);
    if (asks?.test(w)) best[j] = 2;
    else if (words.test(w)) best[j] = Math.max(best[j], best[i]);
  }
  return best[seg.length];
}
let formResult = null;
function formFits() {
  if (formResult !== null) return formResult;
  const topics = topicsOf(ai), booking = ai.intent !== 'question';
  let text = String(ctx.text ?? '').normalize('NFKC').replace(/臺/g, '台').replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, ' ');
  if (!text.trim()) return (formResult = true);               // 沒有原文可以比（只有測試會這樣）
  if (booking) {                                              // 訂位訊息：電話和姓名換成分段，剩下的日期、時間、人數照 BOOKING_WORDS 認
    text = text.replace(/\+?[0-9][0-9()\- ]{7,}[0-9]/g, ',');
    if (!isBlank(ai.name)) text = text.replace(String(ai.name).normalize('NFKC'), ',');
  }
  if (topics.includes('performance') && (text.match(DAY_RE) ?? []).length > 1) return (formResult = false);
  text = text.replace(/(?<![0-9]):|:(?![0-9])/g, ',');       // 冒號只留時間裡的（19:00）
  const segs = text.replace(/\s+(?=[0-9a-z])|(?<=[0-9a-z])\s+/gi, '').split(/[\s,。、!?;…~～「」()"'.]+/).filter(Boolean);
  const asked = new Set();
  const ok = segs.every(s => {
    if (s.length > 40) return false;
    const got = topics.filter(t => FORM_RE[t]).map(t => [t, spell(s, FORM_RE[t].words, FORM_RE[t].asks)]).filter(([, n]) => n);
    for (const [t, n] of got) if (n === 2) asked.add(t);
    return got.length > 0 || (booking && spell(s, BOOKING_RE, null) > 0);
  });
  return (formResult = ok && topics.every(t => asked.has(t)));
}
function answerQuestion(topics) {
  const needAi = topics.length === 0 || topics.some(t => t === 'menu' || t === 'other');
  const push = `客人的問題小幫手答不出來：\n「${ctx.text}」`;
  if (cueRule === 'allergy') return { mode: 'cue', push };
  if (!needAi) {
    // 線索字先看、店名後看：現在兩種都是轉給店家；接上 20 家的資料之後，指明別家的會改由 AI 回答，有線索字的還是要轉給店家
    if (cueRule) return { mode: 'cue', push };
    if (otherStoreRule) return { mode: 'other_store', push };
    // 模板只會回固定的資料：整則訊息都對得上模板答得出來的問法才套，對不上就交給 AI
    const parts = formFits() ? topics.map(templateAnswer) : [null];
    if (parts.every(Boolean)) return { mode: 'template', text: parts.join('\n\n') };
  }
  return { mode: 'ai', ...qaPack(topics) };
}
const goesToStore = qa => qa.mode === 'cue' || qa.mode === 'other_store';   // 直接轉給店家，不套模板、不呼叫 AI
// 訂位訊息裡順便問了問題：模板直接接在回覆後面；要 AI 回答的，交給下一步接
let qaExtra = null;
function withAnswer(o) {
  if (!qaExtra) return { ...o, reply: o.reply + STORE_NOTE };
  if (qaExtra.mode === 'template') return { ...o, reply: `${o.reply}\n\n${qaExtra.text}${STORE_NOTE}` };
  // 有線索字或問的是別家：回覆後面說已經轉給店家；訂位自己的通知和這個問題的通知都要送
  if (goesToStore(qaExtra)) return { ...o, answer_mode: qaExtra.mode, reply: `${o.reply}\n\n${TO_STORE}${STORE_NOTE}`,
    push: [o.push, qaExtra.push].filter(Boolean).join('\n\n') };
  const { mode, ...pack } = qaExtra;
  return { ...o, answer_mode: 'ai', ...pack, reply_prefix: o.reply, reply_suffix: STORE_NOTE };
}

// ===== 問包廂大小 =====
// 五項資料都齊了才問；只列出這個時段還有空、坐得下的大小。errs 有值時，是客人要的大小已經訂走了
function askRoom(merged, free, errs) {
  const parts = [];
  if (errs.length) parts.push(errs.map(e => e.msg).join('\n'));
  parts.push('訂位資料都收到了：\n' + FIELDS.map(f => `${LABEL[f]}：${show(f, merged[f])}`).join('\n'));
  const name = TYPE_NAME[free[0]];
  let q;
  if (free.length > 1) q = '最後請問要小包廂還是大包廂？';
  else if (errs.length) q = `這個時間${name}還有空，要改訂${name}嗎？要的話請回「好」，或告訴我其他時間。`;
  else q = `這個時段${TYPE_NAME[free[0] === 'small' ? 'large' : 'small']}已經訂滿了，只剩${name}，要訂${name}嗎？要的話請回「好」，或告訴我其他時間。`;
  // 這裡附的是民權店的包廂；客人指明別家時要標出來，免得以為是那一家的
  parts.push(q + (info.rooms ? `\n（${otherStoreRule ? '民權店的包廂：' : ''}${info.rooms}）` : ''));
  // 問包廂大小時已經附上包廂說明；客人問的如果是包廂，就不再重複回答。要轉給店家的問題不算，不能丟掉
  // 問包廂、但包廂說明答不出來的（問法對不上模板），也不能丟掉，照樣交給 AI
  const onlyFixed = topicsOf(ai).every(t => t !== 'menu' && t !== 'other');
  if (qaExtra && !goesToStore(qaExtra) && !(onlyFixed && qaExtra.mode === 'ai') && info.rooms && topicsOf(ai).includes('room')) {
    const rest = topicsOf(ai).filter(t => t !== 'room');
    qaExtra = rest.length ? answerQuestion(rest) : null;
  }
  return finish(withAnswer({ action: 'ask_room', intent: 'booking', has_question: hasQuestion,
    errors: errs.map(e => e.code), draft_op: 'upsert', draft_next: draftRow(merged, 'room_type'), reply: parts.join('\n\n') }));
}

// ===== 主流程 =====
ai = parseAi(raw);
if (!ai) {
  return finish({ action: 'none', reply: '抱歉，我剛剛沒有看懂，可以再傳一次嗎？' });
}
const INTENTS = ['booking', 'question', 'cancel', 'change', 'confirm', 'deny', 'other'];
let intent = ai.intent === 'cancel_or_change' ? 'cancel' : (INTENTS.includes(ai.intent) ? ai.intent : 'other');
const hasQuestion = ai.has_question === true;
const res = {
  date: resolveDate(ai), time: resolveTime(ai), people: resolvePeople(ai),
  name: resolveName(ai), phone: resolvePhone(ai), room_type: resolveRoomType(ai),
};
const gaveSomething = [...FIELDS, 'room_type'].some(f => res[f] !== null);
const pick = int(ai.pick);
const valuesOf = r => ({ date: r.date?.value ?? null, time: r.time?.value ?? null, people: r.people?.value ?? null, room_type: sizeOf(r.room_type?.value) });
// 很短的「好 / 不要」由程式直接判斷，不靠 AI 分類
const shortText = String(ctx.text ?? '').trim().replace(/[。！!～~.,，\s]+$/u, '');
const isYes = /^(確定|確認|好|好的|好啊|好喔|對|是|是的|沒問題|可以|可以的|ok|OK|Ok|okay)$/.test(shortText);
const isNo = /^(不要|不用|不用了|算了|先不要|不要了|不好)$/.test(shortText);
if (pending === 'confirm_cancel' || pending === 'confirm_change') {
  if (isYes) intent = 'confirm';
  else if (isNo) intent = 'deny';
}

// 1. 上一則請客人確認取消或改期
if (pending === 'confirm_cancel' || pending === 'confirm_change') {
  const b = mine.find(x => x.id === draft.pending_booking_id);
  if (intent === 'confirm') {
    if (!b) return finish({ action: 'none', intent, ...keepDraft(null, null), reply: '這筆訂位已經不在了，可能已經取消。需要的話可以重新訂位。' });
    if (pending === 'confirm_cancel') {
      return finish({ action: 'cancel_booking', intent, ...keepDraft(null, null),
        booking_op: 'update', booking: { ...b, status: '已取消' },
        reply: `已取消這筆訂位：\n${summaryRoom(b)}\n${contact(b)}`,
        push: `訂位取消\n${summaryRoom(b)}\n${contact(b)}` });
    }
    // 問客人到他回答之間，位子可能被別人訂走，所以送出前再查一次
    const t = { date: draft.pending_date, time: draft.pending_time, people: draft.pending_people };
    const type = pendingType(draft.pending_room) ?? typeOfRoom(b.room);
    const room = freeRoom(t.date, t.time, t.people, type, b.id);
    if (!room) {
      const free = freeTimes(t.date, t.time, t.people, type, b.id);
      return askChangeTarget(b, intent, errorText('room_full', { shown: `${showDate(t.date)}${t.time}`, typeName: TYPE_NAME[type], free }), ['room_full']);
    }
    const updated = { ...b, ...t, room: room.id, status: '待確認' };
    return finish({ action: 'change_booking', intent, ...keepDraft(null, null),
      booking_op: 'update', booking: updated,
      reply: `已收到變更，店家確認後會再通知您。\n\n${bookingLines(updated)}`,
      push: `訂位變更待確認\n原本：${summaryRoom(b)}\n改成：${summaryRoom(updated)}\n${contact(b)}` });
  }
  if (intent === 'deny') return finish({ action: 'none', intent, ...keepDraft(null, null), reply: '好的，訂位不變。' + reminder() });
  // 其他回答：不等了，照一般訊息處理（後面寫草稿時會清掉這個等待）
}

// 2. 上一則列出好幾筆訂位，請客人選編號
if (pending === 'pick_cancel' || pending === 'pick_change') {
  const ids = String(draft.pending_choices ?? '').split(',').map(Number).filter(Number.isFinite);
  let chosen = null;
  if (pick !== null && pick >= 1 && pick <= ids.length) chosen = mine.find(x => x.id === ids[pick - 1]) ?? null;
  else if (res.date?.value) {
    const same = mine.filter(x => ids.includes(x.id) && x.date === res.date.value);
    if (same.length === 1) chosen = same[0];
  }
  if (chosen) {
    if (pending === 'pick_cancel') return askCancel(chosen, intent);
    return proposeChange(chosen, { date: draft.pending_date, time: draft.pending_time, people: draft.pending_people,
      room_type: sizeOf(draft.pending_room) }, intent);
  }
  if (intent === 'deny') return finish({ action: 'none', intent, ...keepDraft(null, null), reply: '好的，訂位不變。' + reminder() });
}

// 3. 上一則問「要改成哪一天、幾點」
if (pending === 'ask_change_target') {
  const b = mine.find(x => x.id === draft.pending_booking_id);
  if (b && gaveSomething) return proposeChange(b, null, intent);
  if (intent === 'deny') return finish({ action: 'none', intent, ...keepDraft(null, null), reply: '好的，訂位不變。' + reminder() });
}

// 4. 要取消
if (intent === 'cancel') {
  if (!mine.length) {
    return finish({ action: 'none', intent, ...clearPending(),
      reply: '查不到您之後的訂位。如果是用別的 LINE 帳號訂的，請直接聯絡店家。' + reminder() });
  }
  let candidates = mine;
  if (res.date?.value) {
    const same = mine.filter(x => x.date === res.date.value);
    if (same.length) candidates = same;
  }
  if (candidates.length === 1) return askCancel(candidates[0], intent);
  return askPick('pick_cancel', candidates, '要取消哪一筆？請回編號。', intent);
}

// 5. 要改期或換包廂
if (intent === 'change') {
  if (mine.length === 1) return proposeChange(mine[0], null, intent);
  if (mine.length > 1) return askPick('pick_change', mine, '要改哪一筆？請回編號。', intent, valuesOf(res));
  // 沒有訂好的位子：還在訂位中改資料，就當成一般訂位；什麼都沒有才說查不到
  if (!hasData(draftFields())) {
    return finish({ action: 'none', intent, ...clearPending(),
      reply: `查不到您之後的訂位，所以沒有可以改的。要訂新的位子，請告訴我日期、時間、人數、姓名和電話，例如：${EXAMPLE}` });
  }
  intent = 'booking';
}

// 上一則問「要小包廂還是大包廂」，這則沒說大小：只回「好」就是要那個還有空的；說「不要」就請客人換時間或改選
const roomAnswer = !pending && draft?.asked === 'room_type' && !res.room_type;
const saidYes = roomAnswer && (isYes || (intent === 'confirm' && !gaveSomething));
if (saidYes) intent = 'booking';
if (roomAnswer && !gaveSomething && (isNo || intent === 'deny')) {
  return finish({ action: 'none', intent: 'deny', reply: '好的。要換時間的話，請告訴我新的時間；也可以回「小包廂」或「大包廂」。' });
}

// 6. 問店家的問題（問表演時的日期不算訂位資料），或打招呼
if (intent === 'question') {
  const qa = answerQuestion(topicsOf(ai));
  if (qa.mode === 'template') {
    return finish({ action: 'answer', intent, answer_mode: 'template', ...clearPending(), reply: qa.text + reminder() });
  }
  if (goesToStore(qa)) {
    return finish({ action: 'answer', intent, answer_mode: qa.mode, ...clearPending(), reply: TO_STORE + reminder(), push: qa.push });
  }
  const { mode, ...pack } = qa;
  return finish({ action: 'answer', intent, answer_mode: 'ai', ...pack, reply_prefix: '', reply_suffix: reminder(),
    ...clearPending(), reply: TO_STORE });
}
if (intent !== 'booking' && !gaveSomething) {
  return finish({ action: 'none', intent, has_question: hasQuestion, ...clearPending(), reply: GREETING + reminder() });
}

// 7. 訂位：從草稿開始，這則訊息有給、而且檢查通過的欄位才覆蓋；給了但不合格的欄位清空，請客人重給
const merged = draftFields();
const errors = [];
for (const f of FIELDS) {
  const r = res[f];
  if (!r) continue;
  if (r.error) { errors.push({ code: r.error, msg: errorText(r.error, r) }); merged[f] = null; }
  else merged[f] = r.value;
}
if (res.room_type) merged.room_type = res.room_type.value;
// 草稿裡的舊資料也要再檢查一次：日期可能已經過了，今天的時間也可能已經過了
if (merged.date && strToDay(merged.date) < today) {
  errors.push({ code: 'date_past', msg: errorText('date_past', { shown: showDate(merged.date) }) });
  merged.date = null;
}
if (merged.date && merged.time && strToDay(merged.date) === today && toMinutes(merged.time) <= nowMinutes) {
  errors.push({ code: 'time_passed', msg: errorText('time_passed', { shown: merged.time }) });
  merged.time = null;
}
if (hasQuestion) qaExtra = answerQuestion(topicsOf(ai).length ? topicsOf(ai) : ['other']);

if (missingOf(merged).length === 0 && errors.length === 0) {
  // 同一位客人同一天、時間重疊的訂位已經有了：不重複建立
  const dup = mine.find(b => b.date === merged.date && overlaps(b.time, merged.time));
  if (dup) {
    return finish(withAnswer({ action: 'duplicate', intent: 'booking', has_question: hasQuestion,
      errors: ['duplicate_booking'], ...(draft ? { draft_op: 'delete', draft_next: null } : {}),
      reply: `您已經訂了 ${summary(dup)}，不用重複訂。要改時間的話，請跟我說「改期」。` }));
  }
  const { date, time, people } = merged;
  const when = `${showDate(date)}${time}`;
  const fits = TYPES.filter(t => typeMax(t) >= people);              // 坐得下的大小
  const free = fits.filter(t => freeRoom(date, time, people, t));    // 這個時段還有空的大小
  // 包廂大小由客人選。程式只在兩種情況替客人決定：小包廂坐不下（9 位以上），或客人說大小都可以
  let type = sizeOf(merged.room_type), note = '';
  if (!fits.includes('small')) {
    if (type !== 'large') note = `小包廂最多 ${SMALL_MAX} 位，${people} 位幫您排大包廂。`;
    type = 'large';
  } else if (saidYes && free.length === 1) {
    type = free[0];                                                  // 只剩一種大小有空，客人回「好」
  } else if (merged.room_type === 'any') {
    type = free[0] ?? null;                                          // 大小都可以：有空的裡面挑小的
  }
  if (type) {
    const room = freeRoom(date, time, people, type);
    if (room) {
      // 資料齊了、也有空包廂：寫進訂位表，狀態一律是「待確認」，由店家確認，程式不會自動確認
      const booking = { date, time, people, name: merged.name, phone: merged.phone, room: room.id, status: '待確認' };
      return finish(withAnswer({
        action: 'create_booking', intent: 'booking', has_question: hasQuestion,
        booking_op: 'insert', booking, ...(draft ? { draft_op: 'delete', draft_next: null } : {}),
        reply: `已收到，店家確認後會再通知您。${note ? `\n${note}` : ''}\n\n${bookingLines(booking)}`,
        push: `新訂位待確認\n${summary(booking)}，${roomName(room.id)}\n${contact(booking)}`,
      }));
    }
    // 客人要的大小這個時段滿了：另一種還有空就問要不要改，否則請客人換時間
    const times = freeTimes(date, time, people, type);
    const others = free.filter(t => t !== type);
    if (others.length) {
      return askRoom(merged, others, [{ code: 'room_type_full', msg: errorText('room_type_full', { shown: when, typeName: TYPE_NAME[type], free: times }) }]);
    }
    errors.push({ code: 'room_full', msg: errorText('room_full', { shown: when, typeName: TYPE_NAME[type], free: times }) });
    merged.time = null;
    if (!times.length) merged.date = null;
  } else if (free.length) {
    return askRoom(merged, free, []);
  } else {
    // 客滿：時間清掉請客人重選；整天都滿就連日期一起重選
    const times = freeTimes(date, time, people);
    errors.push({ code: 'room_full', msg: errorText('room_full', { shown: when, free: times }) });
    merged.time = null;
    if (!times.length) merged.date = null;
  }
}

// 還缺資料：存草稿，問缺的欄位
const missing = missingOf(merged);
const parts = [];
if (errors.length) parts.push(errors.map(e => e.msg).join('\n'));
const have = FIELDS.filter(f => !isBlank(merged[f]));
const noted = [...have.map(f => `${LABEL[f]}：${show(f, merged[f])}`), ...(merged.room_type ? [`包廂：${TYPE_NAME[merged.room_type]}`] : [])];
if (noted.length) parts.push('目前記下：\n' + noted.join('\n'));
const askHead = noted.length === 0 && errors.length === 0 ? '好的，請告訴我：' : '還需要：';
parts.push(askHead + '\n' + missing.map(f => `・${ASK[f]}`).join('\n'));
return finish(withAnswer({
  action: 'save_draft', intent: 'booking', has_question: hasQuestion,
  missing, errors: errors.map(e => e.code),
  draft_op: 'upsert', draft_next: draftRow(merged, missing.join(',')),
  reply: parts.join('\n\n'),
}));
