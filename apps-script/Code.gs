/**
 * 유년부 출석부 — 구글 시트 저장용 Apps Script (달란트 버전)
 *
 * 교사·관리자 코드는 같은 프로젝트의 Settings.gs 파일에 둡니다.
 * 그래서 앞으로 이 Code.gs를 새 버전으로 통째로 바꿔 붙여도 코드는 그대로 남습니다.
 * 코드를 고친 뒤에는 '배포 → 배포 관리 → ✏️ → 버전: 새 버전 → 배포'를 해야 반영됩니다.
 */
const SETTLE_WEEKS = 4;   // 정착 기준: 첫 주일부터 4번 출석 (talent.js의 settleWeeks와 같게)

const SHEET_REC = '출석기록';
const SHEET_MEMO = '반메모';
const SHEET_NEW = '새친구';
const SHEET_MONTH = '월별집계';
// 달란트 기준 (talent.js와 같게 맞춰 주세요)
const PT = { attend: 2, qt: [0, 1, 2, 3], word: [0, 1, 2, 3], memory: 3, bring: 5, settle: 5 };
const QT_L = ['', '1-2일', '3-4일', '5일+'], WORD_L = ['', '1-2장', '3-4장', '5장+'];
// 주일이 아닌 행사 날: 출석 달란트만 (talent.js의 events와 같게)
const EVENTS = { '2027-02-13': { name: '성경학교', attend: 5 } };
const MONTH_HEAD = ['월', '반', '이름', '구분', '출석', '반 주일 수', '개근', '행사 출석', 'QT 점수', '말씀 점수', '암송', '전도(명)', '달란트', '학생ID'];
const REC_HEAD = ['저장시각', '주일', '주일이름', '반', '담임', '학생ID', '이름', '구분', '출석', 'QT', '말씀읽기', '암송', '달란트', '입력한 선생님'];
const MEMO_HEAD = ['저장시각', '주일', '반', '메모', '입력한 선생님'];
// 구분 열을 '재적'으로 바꾸면 정착(전도 달란트 +5), '삭제'로 바꾸면 출석부에서 빠집니다.
const NEW_HEAD = ['등록시각', '학생ID', '이름', '반', '첫 주일', '구분', '데려온 친구ID', '데려온 친구', '입력한 선생님', '메모'];

function doGet(e) {
  const p = (e && e.parameter) || {};
  try {
    if (p.action === 'ping') return out({ ok: true, version: 6 });
    if (p.action === 'load') {
      if (!isTeacher(p.code)) return out({ ok: false, error: 'code' });
      const all = readAll(sheet(SHEET_REC, REC_HEAD));
      const classRows = all.filter(r => r['반'] === p.cls);          // 이 반의 모든 주일 (누적 달란트 계산용)
      const memo = readAll(sheet(SHEET_MEMO, MEMO_HEAD)).filter(r => r['주일'] === p.date && r['반'] === p.cls)[0];
      return out({ ok: true, version: 6, rows: classRows.filter(r => r['주일'] === p.date), classRows: classRows, memo: memo ? memo['메모'] : '', friends: friends(all) });
    }
    if (p.action === 'friends') {
      if (!isTeacher(p.code)) return out({ ok: false, error: 'code' });
      return out({ ok: true, friends: friends() });
    }
    if (p.action === 'all') {
      if (p.code !== codes().admin) return out({ ok: false, error: 'code' });
      const all = readAll(sheet(SHEET_REC, REC_HEAD));
      return out({ ok: true, rows: all, memos: readAll(sheet(SHEET_MEMO, MEMO_HEAD)), friends: friends(all) });
    }
    return out({ ok: false, error: 'action' });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const d = JSON.parse(e.postData.contents);
    if (!isTeacher(d.code)) return out({ ok: false, error: 'code' });
    if (d.action === 'addFriend') return addFriend(d, lock);
    if (!d.date || !d.cls || !Array.isArray(d.kids)) return out({ ok: false, error: 'data' });
    lock.waitLock(20000);
    const now = stamp();
    const who = String(d.who || '').slice(0, 30);
    const lab = (v, list) => list[Math.max(0, Math.min(3, Number(v) || 0))];
    const QT = ['', '1-2일', '3-4일', '5일+'], WORD = ['', '1-2장', '3-4장', '5장+'];

    // 같은 주일·같은 반 기록은 지우고 새로 씁니다 (다시 저장해도 두 번 쌓이지 않음).
    replaceRows(sheet(SHEET_REC, REC_HEAD), d.date, d.cls, d.kids.map(k => [
      now, d.date, String(d.label || ''), d.cls, String(d.teacher || ''),
      String(k.id), String(k.name), String(k.kind || ''),
      k.present ? 'O' : '', lab(k.qt, QT), lab(k.word, WORD),   // 결석해도 QT·말씀·암송은 기록
      k.memory ? 'O' : '', String(Number(k.talent) || 0), who
    ]), 1, 3);
    replaceRows(sheet(SHEET_MEMO, MEMO_HEAD), d.date, d.cls,
      String(d.memo || '').trim() ? [[now, d.date, d.cls, String(d.memo).slice(0, 2000), who]] : [], 1, 2);

    try { rebuildMonthly(); } catch (x) {}
    return out({ ok: true, saved: d.kids.length, at: now });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

/* 새친구 목록 + 정착 여부 (전도 달란트 계산용) */
function friends(recs) {
  recs = recs || readAll(sheet(SHEET_REC, REC_HEAD));
  return readAll(sheet(SHEET_NEW, NEW_HEAD)).filter(r => r['구분'] !== '삭제').map(r => {
    const id = r['학생ID'], first = r['첫 주일'];
    const days = recs.filter(x => x['학생ID'] === id && x['출석'] === 'O' && (!first || x['주일'] >= first)).map(x => x['주일']).sort();
    const came = days.length;
    return {
      id: id, name: r['이름'], cls: r['반'], first: first, kind: r['구분'] || '새친구',
      bringerId: r['데려온 친구ID'] || '', bringer: r['데려온 친구'] || '',
      came: came, settled: r['구분'] === '재적' || came >= SETTLE_WEEKS,
      settledOn: came >= SETTLE_WEEKS ? days[SETTLE_WEEKS - 1] : '',   // 정착한 주일 (월별 전도 달란트용)
      who: r['입력한 선생님'], at: r['등록시각']
    };
  });
}

function addFriend(d, lock) {
  const f = d.friend || {};
  const id = String(f.id || '').slice(0, 40), name = String(f.name || '').trim().slice(0, 30), cls = String(f.cls || '').slice(0, 10);
  if (!id || !name || !cls) return out({ ok: false, error: 'data' });
  lock.waitLock(20000);
  const sh = sheet(SHEET_NEW, NEW_HEAD);
  if (readAll(sh).some(r => r['학생ID'] === id)) return out({ ok: true, friends: friends(), dup: true });
  const row = {
    '등록시각': stamp(), '학생ID': id, '이름': name, '반': cls, '첫 주일': String(f.first || ''), '구분': '새친구',
    '데려온 친구ID': String(f.bringerId || '').slice(0, 40), '데려온 친구': String(f.bringer || '').slice(0, 30),
    '입력한 선생님': String(d.who || '').slice(0, 30), '메모': String(f.note || '').slice(0, 300)
  };
  sh.getRange(sh.getLastRow() + 1, 1, 1, NEW_HEAD.length).setNumberFormat('@').setValues([NEW_HEAD.map(h => row[h])]);
  try { rebuildMonthly(); } catch (x) {}
  return out({ ok: true, friends: friends() });
}

/* 월별집계 탭: 월·아이별 출석·QT·말씀·암송·전도·달란트 (저장할 때마다 다시 계산) */
function rebuildMonthly() {
  const recs = readAll(sheet(SHEET_REC, REC_HEAD));
  const fr = friends(recs);
  const m = {}, sundays = {};
  const key = (ym, id) => ym + '|' + id;
  const get = (ym, id, cls, name, kind) => m[key(ym, id)] || (m[key(ym, id)] = { ym, id, cls, name, kind, att: 0, ev: 0, qt: 0, word: 0, mem: 0, bring: 0, tal: 0 });
  recs.forEach(r => {
    const ym = String(r['주일']).slice(0, 7); if (!ym) return;
    const k = get(ym, r['학생ID'], r['반'], r['이름'], r['구분']);
    const ev = EVENTS[r['주일']];
    if (ev) { if (r['출석'] === 'O') { k.ev++; k.tal += ev.attend; } return; }   // 행사 날은 출석 달란트만, 개근 계산에서 제외
    (sundays[ym + '|' + r['반']] = sundays[ym + '|' + r['반']] || {})[r['주일']] = 1;
    const came = r['출석'] === 'O';   // 결석해도 QT·말씀·암송 달란트는 줍니다
    const q = PT.qt[Math.max(0, QT_L.indexOf(r['QT']))] || 0, w = PT.word[Math.max(0, WORD_L.indexOf(r['말씀읽기']))] || 0;
    if (came) k.att++;
    k.qt += q; k.word += w; if (r['암송'] === 'O') k.mem++;
    k.tal += (came ? PT.attend : 0) + q + w + (r['암송'] === 'O' ? PT.memory : 0);
  });
  const who = {}; recs.forEach(r => { who[r['학생ID']] = r; });
  fr.forEach(f => {
    if (!f.bringerId) return;
    const b = who[f.bringerId] || { '반': '', '이름': f.bringer, '구분': '' };
    if (f.first) { const k = get(f.first.slice(0, 7), f.bringerId, b['반'], b['이름'], b['구분']); k.bring++; k.tal += PT.bring; }
    if (f.settledOn) { const k = get(f.settledOn.slice(0, 7), f.bringerId, b['반'], b['이름'], b['구분']); k.tal += PT.settle; }
  });
  const rows = Object.values(m).sort((a, b) => a.ym < b.ym ? -1 : a.ym > b.ym ? 1 : a.cls < b.cls ? -1 : a.cls > b.cls ? 1 : a.name < b.name ? -1 : 1).map(k => {
    const n = Object.keys(sundays[k.ym + '|' + k.cls] || {}).length;
    return [Number(k.ym.slice(5)) + '월', k.cls, k.name, k.kind, k.att, n, n && k.att >= n ? 'O' : '', k.ev || '', k.qt, k.word, k.mem, k.bring, k.tal, k.id];
  });
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_MONTH);
  if (!sh) sh = ss.insertSheet(SHEET_MONTH);
  if (sh.getFilter()) sh.getFilter().remove();
  sh.clearContents();
  sh.getRange(1, 1, 1, MONTH_HEAD.length).setValues([MONTH_HEAD]).setFontWeight('bold');
  sh.setFrozenRows(1);
  if (rows.length) {
    sh.getRange(2, 1, rows.length, MONTH_HEAD.length).setValues(rows);
    sh.getRange(1, 1, rows.length + 1, MONTH_HEAD.length).createFilter();   // 머리글 ▼로 월·반 고르기, 달란트 정렬
  }
}

/* 시트 메뉴: 출석부 → 월별 집계 새로 만들기 */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('출석부').addItem('월별 집계 새로 만들기', 'rebuildMonthly').addToUi();
}

function codes() {
  if (typeof TEACHER_CODE === 'undefined' || typeof ADMIN_CODE === 'undefined') throw new Error('Settings.gs에 TEACHER_CODE와 ADMIN_CODE를 적어 주세요.');
  return { teacher: String(TEACHER_CODE), admin: String(ADMIN_CODE) };
}
function isTeacher(code) { const c = codes(); return code === c.teacher || code === c.admin; }
function stamp() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm'); }
function norm(x) { return x instanceof Date ? Utilities.formatDate(x, Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(x); }

/* 시트가 없으면 만들고, 머리글이 옛 버전이면 열 이름에 맞춰 새 순서로 옮깁니다. */
function sheet(name, head) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('A:Z').setNumberFormat('@');   // 날짜가 자동 변환되지 않도록 글자로 저장
    return sh;
  }
  const v = sh.getDataRange().getValues();
  const old = v[0].map(String);
  if (old.join('|') === head.join('|')) return sh;
  const idx = head.map(h => old.indexOf(h));
  const qtOld = old.indexOf('QT3회');
  const rows = v.slice(1).filter(r => r.join('') !== '').map(r => head.map((h, i) => {
    if (idx[i] >= 0) return norm(r[idx[i]]);
    if (h === 'QT' && qtOld >= 0) return r[qtOld] === 'O' ? '3-4일' : '';
    return '';
  }));
  sh.clearContents();
  sh.getRange('A:Z').setNumberFormat('@');
  sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
  sh.setFrozenRows(1);
  if (rows.length) sh.getRange(2, 1, rows.length, head.length).setValues(rows);
  return sh;
}

function readAll(sh) {
  const v = sh.getDataRange().getValues();
  if (v.length < 2) return [];
  const head = v[0];
  return v.slice(1).filter(r => r.join('') !== '').map(r => {
    const o = {};
    head.forEach((h, i) => { o[h] = norm(r[i]); });
    return o;
  });
}

/* 같은 주일·같은 반의 줄만 고칩니다. 다른 반·다른 주일의 줄은 건드리지 않습니다.
   순서: 있던 줄에 덮어쓰기 → 모자라면 맨 아래에 추가 → 남으면 삭제 (중간에 멈춰도 다른 기록은 그대로)
   dateCol, clsCol: 0부터 센 열 번호 */
function replaceRows(sh, date, cls, newRows, dateCol, clsCol) {
  const last = sh.getLastRow();
  const at = [];   // 이 주일·이 반이 이미 있는 줄 번호
  if (last > 1) sh.getRange(2, 1, last - 1, Math.max(dateCol, clsCol) + 1).getValues().forEach((r, i) => {
    if (norm(r[dateCol]) === date && String(r[clsCol]) === cls) at.push(i + 2);
  });
  const put = (row, rows) => sh.getRange(row, 1, rows.length, rows[0].length).setNumberFormat('@').setValues(rows);
  const rows = newRows.map(r => r.map(String));
  const n = Math.min(at.length, rows.length);
  for (let i = 0; i < n;) {                      // 붙어 있는 줄끼리 한 번에 쓰기
    let k = i + 1;
    while (k < n && at[k] === at[k - 1] + 1) k++;
    put(at[i], rows.slice(i, k));
    i = k;
  }
  if (rows.length > n) put(last + 1, rows.slice(n));
  for (let i = at.length - 1; i >= n; i--) sh.deleteRow(at[i]);
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
