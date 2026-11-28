// 경기 기록 모드의 상태 기계. 화면(record/app.js)과 테스트(tests/record.test.cjs)가 함께 쓴다.
// 상태는 JSON으로 직렬화할 수 있는 값만 담고, apply()는 언제나 새 상태를 돌려준다.
// 되돌리기는 저장된 동작 목록(actions)을 마지막 하나 빼고 다시 재생한다(localStorage에 스냅샷을 쌓지 않기 위해).
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Recorder = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const APP_VERSION = 'record-1.0.0';
  const NAMES = { yunjae: '윤재', younghun: '영훈' };
  const OTHER = { yunjae: 'younghun', younghun: 'yunjae' };
  const HIT_BASES = { '안타': 1, '내야안타': 1, '번트안타': 1, '2루타': 2, '3루타': 3, '홈런': 4 };
  const ON_BASE = ['볼넷', '몸에 맞는 공', '실책 출루'];
  const OUTS = ['삼진', '땅볼', '뜬공', '내야뜬공', '직선타'];
  const RESULTS = [...Object.keys(HIT_BASES), ...ON_BASE, ...OUTS];

  const batterOf = s => s.half === 'top' ? s.meta.top_player : OTHER[s.meta.top_player];
  const sideOf = s => s.half === 'top' ? 'away' : 'home';
  const outsLimit = s => s.meta.outs_per_half[batterOf(s)];
  const occupied = bases => bases.map((b, i) => b ? i + 1 : 0).filter(Boolean);
  const currentHalfPas = s => s.pas.filter(p => p.inning === s.inning && p.half === s.half);

  function newGame(meta) {
    const top = meta.top_player || 'yunjae';
    if (!OTHER[top]) throw new Error(`알 수 없는 선수: ${top}`);
    const m = {
      date: meta.date, venue: meta.venue || '', top_player: top,
      outs_per_half: { yunjae: 4, younghun: 3, ...(meta.outs_per_half || {}) },
      walks_allowed: { yunjae: true, younghun: false, ...(meta.walks_allowed || {}) },
      app_version: APP_VERSION,
      uid: meta.uid || `${meta.date}-${Math.random().toString(36).slice(2, 10)}`
    };
    for (const id of Object.keys(OTHER)) {
      const n = Number(m.outs_per_half[id]);
      if (!Number.isInteger(n) || n < 1 || n > 9) throw new Error(`아웃 수는 1~9 사이여야 해요 (${NAMES[id]})`);
      m.outs_per_half[id] = n;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(m.date || '')) throw new Error('날짜 형식이 올바르지 않아요');
    return {
      v: 1, meta: m, inning: 1, half: 'top', outs: 0, bases: [false, false, false],
      score: { away: 0, home: 0 }, runs: { away: [0], home: [] }, hits: { away: 0, home: 0 },
      lastInning: false, over: false, endReason: null, pas: [], actions: []
    };
  }

  function addRuns(s, n) {
    const side = sideOf(s);
    s.score[side] += n;
    s.runs[side][s.inning - 1] = (s.runs[side][s.inning - 1] || 0) + n;
  }

  // 마지막 이닝으로 지정한 뒤 말 공격에서 홈 타자가 앞서는 순간 끝내기.
  function checkWalkOff(s) {
    if (s.over || !s.lastInning || s.half !== 'bottom' || s.score.home <= s.score.away) return false;
    s.over = true; s.endReason = 'walkoff';
    const last = s.pas[s.pas.length - 1];
    if (last && last.inning === s.inning && last.half === 'bottom') last.walkoff = true;
    return true;
  }

  function closeHalfIfDone(s) {
    if (s.over || s.outs < outsLimit(s)) return;
    s.outs = 0; s.bases = [false, false, false];
    if (s.half === 'top') {
      if (s.lastInning && s.score.home > s.score.away) { s.over = true; s.endReason = 'complete'; return; }
      s.half = 'bottom'; s.runs.home[s.inning - 1] = s.runs.home[s.inning - 1] || 0;
    } else {
      if (s.lastInning && s.score.away > s.score.home) { s.over = true; s.endReason = 'complete'; return; }
      s.inning += 1; s.half = 'top'; s.runs.away[s.inning - 1] = 0;
    }
  }

  function plateAppearance(s, result) {
    if (!RESULTS.includes(result)) throw new Error(`알 수 없는 결과: ${result}`);
    const batter = batterOf(s);
    if (result === '볼넷' && !s.meta.walks_allowed[batter]) throw new Error(`${NAMES[batter]} 타석은 볼넷이 없어요`);
    const before = occupied(s.bases);
    const b = s.bases.slice();
    let runs = 0;
    if (HIT_BASES[result]) {
      const n = HIT_BASES[result];
      const next = [false, false, false];
      for (let i = 2; i >= 0; i--) if (b[i]) { if (i + n >= 3) runs++; else next[i + n] = true; }
      if (n >= 4) runs++; else next[n - 1] = true;
      s.bases = next;
      s.hits[sideOf(s)] += 1;
    } else if (ON_BASE.includes(result)) {
      // 밀어내기: 1루부터 이어진 주자만 한 베이스씩 밀린다.
      if (b[0]) { if (b[1]) { if (b[2]) runs++; b[2] = true; } b[1] = true; }
      b[0] = true;
      s.bases = b;
    } else {
      s.outs += 1;
    }
    if (runs) addRuns(s, runs);
    s.pas.push({
      inning: s.inning, half: s.half, batter, result,
      runners_before: before, runners_after: occupied(s.bases), runs_scored: runs, outs_after: s.outs
    });
    if (!checkWalkOff(s)) closeHalfIfDone(s);
  }

  // 주자·득점 조정: 지금 반 이닝의 마지막 타석 기록에 덧붙인다.
  function adjust(s, op, base) {
    const pas = currentHalfPas(s);
    const pa = pas[pas.length - 1];
    if (!pa) throw new Error('이번 공격의 타석을 먼저 입력해 주세요');
    const i = base - 1;
    if (op === 'advance') {
      if (!s.bases[i]) throw new Error(`${base}루에 주자가 없어요`);
      if (base < 3 && s.bases[i + 1]) throw new Error(`${base + 1}루 주자를 먼저 옮겨 주세요`);
      s.bases[i] = false;
      if (base === 3) { addRuns(s, 1); pa.runs_scored += 1; } else s.bases[i + 1] = true;
      pa.adjustments = (pa.adjustments || []).concat(base === 3 ? '3루→홈' : `${base}루→${base + 1}루`);
    } else if (op === 'runner_out') {
      if (!s.bases[i]) throw new Error(`${base}루에 주자가 없어요`);
      s.bases[i] = false; s.outs += 1;
      pa.adjustments = (pa.adjustments || []).concat(`${base}루 주자 아웃`);
    } else if (op === 'add_out') {
      s.outs += 1;
      pa.adjustments = (pa.adjustments || []).concat('아웃 추가');
    } else if (op === 'add_run') {
      addRuns(s, 1); pa.runs_scored += 1;
      pa.adjustments = (pa.adjustments || []).concat('득점 추가');
    } else throw new Error(`알 수 없는 조정: ${op}`);
    pa.runners_after = occupied(s.bases);
    pa.outs_after = s.outs;
    if (!checkWalkOff(s)) closeHalfIfDone(s);
  }

  function apply(state, action) {
    if (state.over && action.type !== 'end') throw new Error('경기가 끝났어요');
    const s = JSON.parse(JSON.stringify(state));
    s.actions.push(action);
    if (action.type === 'pa') plateAppearance(s, action.result);
    else if (action.type === 'adjust') adjust(s, action.op, action.base);
    else if (action.type === 'last_inning') s.lastInning = action.value !== false;
    else if (action.type === 'end') { if (state.over) return state; s.over = true; s.endReason = 'manual'; }
    else throw new Error(`알 수 없는 동작: ${action.type}`);
    return s;
  }

  function undo(state) {
    if (!state.actions.length) return state;
    return state.actions.slice(0, -1).reduce(apply, newGame(state.meta));
  }

  function canAdjust(s) { return !s.over && currentHalfPas(s).length > 0; }

  function toRecord(s) {
    const innings = s.pas.length ? Math.max(...s.pas.map(p => p.inning)) : s.inning;
    return {
      schema: 'baseball-record', version: 1,
      meta: {
        date: s.meta.date, venue: s.meta.venue, innings, top_player: s.meta.top_player,
        outs_per_half: s.meta.outs_per_half, walks_allowed: s.meta.walks_allowed,
        app_version: s.meta.app_version, uid: s.meta.uid, end_reason: s.endReason || 'manual'
      },
      plate_appearances: s.pas.map(p => ({ ...p }))
    };
  }

  return { APP_VERSION, NAMES, OTHER, HIT_BASES, ON_BASE, OUTS, RESULTS, newGame, apply, undo, canAdjust, toRecord, batterOf, outsLimit, sideOf };
});
