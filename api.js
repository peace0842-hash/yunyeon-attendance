/* 저장소 연결: config.js의 SCRIPT_URL이 있으면 구글 시트, 없으면 이 기기에만 저장하는 시험 모드 */
window.API = (function () {
  var C = window.APP_CONFIG || {};
  var URL_ = String(C.SCRIPT_URL || "").trim();
  var demo = !URL_;
  var RK = "att.demo.rows", MK = "att.demo.memos", FK = "att.demo.friends";
  function lget(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function lset(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function stamp() { var d = new Date(), p = function (n) { return String(n).padStart(2, "0"); }; return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes()); }
  async function get(params) {
    var r = await fetch(URL_ + "?" + new URLSearchParams(params).toString(), { redirect: "follow" });
    if (!r.ok) throw new Error("net " + r.status);
    return r.json();
  }
  function rowsFrom(p, at) {
    return p.kids.map(function (k) {
      return { "저장시각": at, "주일": p.date, "주일이름": p.label || "", "반": p.cls, "담임": p.teacher || "", "학생ID": k.id, "이름": k.name, "구분": k.kind || "", "출석": k.present ? "O" : "", "QT3회": k.qt ? "O" : "", "암송": k.memory ? "O" : "", "입력한 선생님": p.who || "" };
    });
  }
  return {
    demo: demo,
    sheetUrl: String(C.SHEET_URL || "").trim(),
    load: async function (code, date, cls) {
      if (demo) {
        var rows = lget(RK, []).filter(function (r) { return r["주일"] === date && r["반"] === cls; });
        var m = lget(MK, []).filter(function (r) { return r["주일"] === date && r["반"] === cls; })[0];
        return { ok: true, rows: rows, memo: m ? m["메모"] : "" };
      }
      return get({ action: "load", code: code, date: date, cls: cls });
    },
    save: async function (p) {
      if (demo) {
        var at = stamp();
        var rows = lget(RK, []).filter(function (r) { return !(r["주일"] === p.date && r["반"] === p.cls); }).concat(rowsFrom(p, at));
        var memos = lget(MK, []).filter(function (r) { return !(r["주일"] === p.date && r["반"] === p.cls); });
        if (String(p.memo || "").trim()) memos.push({ "저장시각": at, "주일": p.date, "반": p.cls, "메모": p.memo, "입력한 선생님": p.who || "" });
        if (!lset(RK, rows) || !lset(MK, memos)) throw new Error("storage");
        return { ok: true, at: at };
      }
      var r = await fetch(URL_, { method: "POST", body: JSON.stringify(p), redirect: "follow" });
      if (!r.ok) throw new Error("net " + r.status);
      return r.json();
    },
    friends: async function (code) {
      if (demo) return { ok: true, friends: lget(FK, []) };
      return get({ action: "friends", code: code });
    },
    addFriend: async function (code, who, f) {
      if (demo) {
        var l = lget(FK, []);
        if (!l.some(function (x) { return x.id === f.id; })) l.push({ id: f.id, name: f.name, cls: f.cls, first: f.first || "", kind: "새친구", who: who || "", at: stamp() });
        if (!lset(FK, l)) throw new Error("storage");
        return { ok: true, friends: l };
      }
      var r = await fetch(URL_, { method: "POST", body: JSON.stringify({ action: "addFriend", code: code, who: who, friend: f }), redirect: "follow" });
      if (!r.ok) throw new Error("net " + r.status);
      return r.json();
    },
    all: async function (code) {
      if (demo) return { ok: true, rows: lget(RK, []), memos: lget(MK, []), friends: lget(FK, []) };
      return get({ action: "all", code: code });
    }
  };
})();
