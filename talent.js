/* 달란트 규칙 — 숫자만 바꾸면 출석부와 종합 화면에 함께 반영됩니다.
   (정착 기준 주 수는 apps-script/Code.gs의 SETTLE_WEEKS와 같게 맞춰 주세요) */
window.TALENT = {
  attend: 2,                                   // 출석
  qt:   { labels: ["", "1-2일", "3-4일", "5일+"], pts: [0, 1, 2, 3] },   // 지난 한 주 QT 한 날
  word: { labels: ["", "1-2장", "3-4장", "5장+"], pts: [0, 1, 2, 3] },   // 지난 한 주 성경 읽은 장
  memory: 3,                                   // 암송 통과 (암송 확인 주일에만)
  bring: 5,                                    // 전도: 친구를 데려옴
  settle: 5,                                   // 전도: 데려온 친구가 정착
  settleWeeks: 4,                              // 정착 = 첫 주일부터 4번 출석 (또는 시트에서 '재적'으로 바꿈)
  /* 주일이 아닌 행사 날: 출석 달란트만 따로 주고 QT·말씀·암송은 받지 않습니다.
     날짜를 더하려면 roster.js의 sundays에도 같은 날짜를 "event"와 함께 넣고, Code.gs의 EVENTS에도 넣어 주세요. */
  events: {
    "2027-02-13": { name: "성경학교", attend: 5 }
  }
};
window.TALENT.isEvent = function (date) { return !!window.TALENT.events[date]; };

/* 한 주 기록 → 달란트 (전도 제외) */
window.TALENT.week = function (k, date) {
  var T = window.TALENT;
  if (!k) return 0;
  if (date && T.events[date]) return k.present ? T.events[date].attend : 0;
  // 결석해도 QT·말씀·암송을 했으면 그 달란트는 줍니다 (출석 달란트만 빠짐)
  return (k.present ? T.attend : 0) + (T.qt.pts[k.qt | 0] || 0) + (T.word.pts[k.word | 0] || 0) + (k.memory ? T.memory : 0);
};
/* 시트 한 줄 → 기록 */
window.TALENT.fromRow = function (r) {
  var T = window.TALENT;
  var lv = function (labels, v) { var i = labels.indexOf(String(v || "")); return i < 0 ? 0 : i; };
  return {
    present: r["출석"] === "O",
    qt: r["QT"] !== undefined ? lv(T.qt.labels, r["QT"]) : (r["QT3회"] === "O" ? 2 : 0),
    word: lv(T.word.labels, r["말씀읽기"]),
    memory: r["암송"] === "O"
  };
};
/* 전도 달란트: friends 목록에서 이 아이가 데려온 친구 */
window.TALENT.bringFor = function (id, friends, onlyDate) {
  var T = window.TALENT, n = 0, s = 0;
  (friends || []).forEach(function (f) {
    if (!f.bringerId || f.bringerId !== id || f.kind === "삭제") return;
    if (onlyDate && f.first !== onlyDate) return;
    n++; if (f.settled && !onlyDate) s++;
  });
  return { brought: n, settled: s, pts: n * T.bring + s * T.settle };
};
