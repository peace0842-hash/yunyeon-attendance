/**
 * 유년부 출석부 — 구글 시트 저장용 Apps Script
 * 사용법은 README.md 2단계를 보세요.
 *
 * ① 아래 두 코드를 꼭 바꾸세요.
 *    TEACHER_CODE: 담임 선생님들께 알려 줄 코드 (출석 저장·불러오기)
 *    ADMIN_CODE  : 교역자만 아는 코드 (종합 화면)
 */
const TEACHER_CODE = '1004';
const ADMIN_CODE = 'yunyeon2027';

const SHEET_REC = '출석기록';
const SHEET_MEMO = '반메모';
const REC_HEAD = ['저장시각', '주일', '주일이름', '반', '담임', '학생ID', '이름', '구분', '출석', 'QT3회', '암송', '입력한 선생님'];
const MEMO_HEAD = ['저장시각', '주일', '반', '메모', '입력한 선생님'];
const SHEET_NEW = '새친구';
// 구분 열을 '재적'으로 바꾸면 정착한 아이로, '삭제'로 바꾸면 출석부에서 빠집니다.
const NEW_HEAD = ['등록시각', '학생ID', '이름', '반', '첫 주일', '구분', '입력한 선생님', '메모'];

function doGet(e) {
  const p = (e && e.parameter) || {};
  try {
    if (p.action === 'ping') return out({ ok: true });
    if (p.action === 'load') {
      if (!isTeacher(p.code)) return out({ ok: false, error: 'code' });
      const rows = readAll(sheet(SHEET_REC, REC_HEAD)).filter(r => r['주일'] === p.date && r['반'] === p.cls);
      const memo = readAll(sheet(SHEET_MEMO, MEMO_HEAD)).filter(r => r['주일'] === p.date && r['반'] === p.cls)[0];
      return out({ ok: true, rows: rows, memo: memo ? memo['메모'] : '' });
    }
    if (p.action === 'friends') {
      if (!isTeacher(p.code)) return out({ ok: false, error: 'code' });
      return out({ ok: true, friends: friends() });
    }
    if (p.action === 'all') {
      if (p.code !== ADMIN_CODE) return out({ ok: false, error: 'code' });
      return out({ ok: true, rows: readAll(sheet(SHEET_REC, REC_HEAD)), memos: readAll(sheet(SHEET_MEMO, MEMO_HEAD)), friends: friends() });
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
    const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
    const who = String(d.who || '').slice(0, 30);

    // 같은 주일·같은 반 기록은 지우고 새로 씁니다 (다시 저장해도 두 번 쌓이지 않음).
    replaceRows(sheet(SHEET_REC, REC_HEAD), d.date, d.cls, d.kids.map(k => [
      now, d.date, String(d.label || ''), d.cls, String(d.teacher || ''),
      String(k.id), String(k.name), String(k.kind || ''),
      k.present ? 'O' : '', k.qt ? 'O' : '', k.memory ? 'O' : '', who
    ]), 1, 3);
    replaceRows(sheet(SHEET_MEMO, MEMO_HEAD), d.date, d.cls,
      String(d.memo || '').trim() ? [[now, d.date, d.cls, String(d.memo).slice(0, 2000), who]] : [], 1, 2);

    return out({ ok: true, saved: d.kids.length, at: now });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function friends() {
  return readAll(sheet(SHEET_NEW, NEW_HEAD)).filter(r => r['구분'] !== '삭제').map(r => ({
    id: r['학생ID'], name: r['이름'], cls: r['반'], first: r['첫 주일'], kind: r['구분'] || '새친구', who: r['입력한 선생님'], at: r['등록시각']
  }));
}

function addFriend(d, lock) {
  const f = d.friend || {};
  const id = String(f.id || '').slice(0, 40), name = String(f.name || '').trim().slice(0, 30), cls = String(f.cls || '').slice(0, 10);
  if (!id || !name || !cls) return out({ ok: false, error: 'data' });
  lock.waitLock(20000);
  const sh = sheet(SHEET_NEW, NEW_HEAD);
  if (readAll(sh).some(r => r['학생ID'] === id)) return out({ ok: true, friends: friends(), dup: true });
  const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
  sh.getRange(sh.getLastRow() + 1, 1, 1, NEW_HEAD.length).setNumberFormat('@')
    .setValues([[now, id, name, cls, String(f.first || ''), '새친구', String(d.who || '').slice(0, 30), String(f.note || '').slice(0, 300)]]);
  return out({ ok: true, friends: friends() });
}

function isTeacher(code) { return code === TEACHER_CODE || code === ADMIN_CODE; }

function sheet(name, head) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('A:Z').setNumberFormat('@');   // 날짜가 자동 변환되지 않도록 글자로 저장
  }
  return sh;
}

function readAll(sh) {
  const v = sh.getDataRange().getValues();
  if (v.length < 2) return [];
  const head = v[0];
  return v.slice(1).filter(r => r.join('') !== '').map(r => {
    const o = {};
    head.forEach((h, i) => { o[h] = r[i] instanceof Date ? Utilities.formatDate(r[i], Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(r[i]); });
    return o;
  });
}

// dateCol, clsCol: 0부터 센 열 번호
function replaceRows(sh, date, cls, newRows, dateCol, clsCol) {
  const v = sh.getDataRange().getValues();
  const head = v[0];
  const norm = x => x instanceof Date ? Utilities.formatDate(x, Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(x);
  const keep = v.slice(1).filter(r => r.join('') !== '' && !(norm(r[dateCol]) === date && String(r[clsCol]) === cls));
  const all = keep.concat(newRows);
  const width = head.length;
  if (v.length > 1) sh.getRange(2, 1, v.length - 1, width).clearContent();
  if (all.length) sh.getRange(2, 1, all.length, width).setNumberFormat('@').setValues(all.map(r => r.map(norm)));
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
