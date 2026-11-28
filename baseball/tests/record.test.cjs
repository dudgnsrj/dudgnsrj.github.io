// Run with: node baseball/tests/record.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const R = require('../record/recorder.js');
const C = require('../record/convert.js');

const context = {};
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../data.js'), 'utf8') + ';this.games=games;', context);
const games = JSON.parse(JSON.stringify(context.games));

function play(state, actions) {
  for (const a of actions) {
    if (a === 'last') state = R.apply(state, { type: 'last_inning' });
    else if (a === 'end') state = R.apply(state, { type: 'end' });
    else if (a === 'undo') state = R.undo(state);
    else if (a.startsWith('adv:')) state = R.apply(state, { type: 'adjust', op: 'advance', base: Number(a.slice(4)) });
    else if (a.startsWith('out:')) state = R.apply(state, { type: 'adjust', op: 'runner_out', base: Number(a.slice(4)) });
    else if (a === '+out') state = R.apply(state, { type: 'adjust', op: 'add_out' });
    else if (a === '+run') state = R.apply(state, { type: 'adjust', op: 'add_run' });
    else state = R.apply(state, { type: 'pa', result: a });
  }
  return state;
}
const fresh = (meta = {}) => R.newGame({ date: '2026-12-01', ...meta });

// Outs and half switch: 윤재 4 outs on top, 영훈 3 outs on bottom by default.
let s = play(fresh(), ['삼진', '땅볼', '뜬공']);
assert.equal(s.half, 'top'); assert.equal(s.outs, 3);
s = play(s, ['직선타']);
assert.equal(s.half, 'bottom'); assert.equal(s.outs, 0); assert.equal(R.batterOf(s), 'younghun');
s = play(s, ['삼진', '삼진', '삼진']);
assert.equal(s.inning, 2); assert.equal(s.half, 'top');
assert.deepEqual(s.runs, { away: [0, 0], home: [0] });

// Runners: hits push every runner by the hit's bases; outs do not move runners.
s = play(fresh(), ['안타', '안타']);
assert.deepEqual(s.bases, [true, true, false]);
s = play(s, ['땅볼']);
assert.deepEqual(s.bases, [true, true, false]); assert.equal(s.score.away, 0);
s = play(s, ['2루타']);
assert.deepEqual(s.bases, [false, true, true]); assert.equal(s.score.away, 1);
s = play(s, ['홈런']);
assert.deepEqual(s.bases, [false, false, false]); assert.equal(s.score.away, 4); assert.equal(s.hits.away, 4);
assert.deepEqual(s.pas[s.pas.length - 1], { inning: 1, half: 'top', batter: 'yunjae', result: '홈런', runners_before: [2, 3], runners_after: [], runs_scored: 3, outs_after: 1 });

// Forced walks: only runners forced from first move; bases loaded forces a run.
s = play(fresh(), ['2루타', '볼넷']);
assert.deepEqual(s.bases, [true, true, false]);
s = play(fresh(), ['3루타', '볼넷']);
assert.deepEqual(s.bases, [true, false, true]); assert.equal(s.score.away, 0);
s = play(s, ['몸에 맞는 공', '볼넷']);
assert.deepEqual(s.bases, [true, true, true]); assert.equal(s.score.away, 1);
// 영훈 at bat has no walks by default.
s = play(fresh(), ['삼진', '삼진', '삼진', '삼진']);
assert.throws(() => play(s, ['볼넷']), /볼넷이 없어요/);
assert.doesNotThrow(() => play(s, ['몸에 맞는 공']));

// Adjust strip: advance, runner out (병살), added run; the lead runner must move first.
s = play(fresh(), ['안타', '안타']);
assert.throws(() => play(s, ['adv:1']), /2루 주자를 먼저/);
s = play(s, ['땅볼', 'out:1']);
assert.equal(s.outs, 2); assert.deepEqual(s.bases, [false, true, false]);
assert.deepEqual(s.pas[2].adjustments, ['1루 주자 아웃']);
s = play(s, ['adv:2', 'adv:3']);
assert.equal(s.score.away, 1); assert.equal(s.pas[2].runs_scored, 1); assert.deepEqual(s.pas[2].runners_after, []);
assert.throws(() => play(fresh(), ['adv:1']), /타석을 먼저/);
s = play(fresh(), ['삼진', '삼진', '삼진', '안타', '+out']);
assert.equal(s.half, 'bottom'); assert.equal(R.canAdjust(s), false);

// Walk-off: only after 마지막 이닝, the moment the home batter goes ahead in the bottom half.
const toBottom = ['삼진', '삼진', '삼진', '삼진'];
s = play(fresh(), [...toBottom, '홈런']);
assert.equal(s.over, false);
s = play(fresh(), ['안타', '안타', '안타', '삼진', '삼진', '삼진', '삼진', 'last', '안타']);
assert.equal(s.over, false); // trailing 0–0 -> still 0–0 after a single
s = play(fresh(), ['last', ...toBottom, '홈런']);
assert.equal(s.over, true); assert.equal(s.endReason, 'walkoff'); assert.equal(s.pas[s.pas.length - 1].walkoff, true);
assert.throws(() => play(s, ['안타']), /경기가 끝났어요/);
// Home ahead after the top of the last inning: the bottom half is not played.
s = play(fresh(), [...toBottom, '홈런', '삼진', '삼진', '삼진', 'last', ...toBottom]);
assert.equal(s.over, true); assert.equal(s.endReason, 'complete');
assert.deepEqual(C.convert(R.toRecord(s), { games }).home.runs, [1, 'X']);
// Tie after the last inning continues into extra innings.
s = play(fresh(), ['last', ...toBottom, '삼진', '삼진', '삼진']);
assert.equal(s.over, false); assert.equal(s.inning, 2);

// Undo is multi-step and restores the exact earlier state.
const base = play(fresh(), ['안타']);
s = play(base, ['2루타', 'adv:3', '삼진']);
s = play(s, ['undo', 'undo', 'undo']);
assert.deepEqual(s, base);
assert.deepEqual(R.undo(R.undo(s)), fresh({ uid: s.meta.uid }));
const walked = play(fresh(), ['last', ...toBottom, '홈런']);
assert.equal(R.undo(walked).over, false); // undo reopens a finished game

// Converter rules: errors count as AB and unearned runs, a 2-out ground ball is a double play without RBI.
s = play(fresh(), ['실책 출루', '홈런', '안타', '땅볼', '+out', '삼진', 'end']);
let g = C.convert(R.toRecord(s), { games });
assert.deepEqual(g.away.batting, { AB: 5, R: 2, H: 2, '2B': 0, HR: 1, RBI: 2, BB: 0, HBP: 0, SO: 1 });
assert.equal(g.home.E, 1);
assert.equal(g.home.pitching.ER, 2); // with the error restored as an out it is 1 out before the HR, under the 4-out limit.
assert.equal(g.plays[0][2], '실책 출루 · 홈런(윤재 2–0 영훈) · 안타 · 병살(아웃 추가) · 삼진');
assert.deepEqual(g.home.runs, ['X']); // ended before any bottom PA -> unplayed
// Runs after the error-restored out count reaches the limit are unearned; runs on the error play itself too.
s = play(fresh(), ['삼진', '삼진', '안타', '안타', '실책 출루', '실책 출루', '안타', '삼진', 'end']);
g = C.convert(R.toRecord(s), { games });
assert.equal(g.away.R, 2); assert.equal(g.home.pitching.ER, 0); assert.equal(g.away.batting.RBI, 1);
assert.throws(() => C.convert({ schema: 'baseball-record', version: 2 }), /v1/);

// Round trip: GAME 11 (2026-11-28) replayed through the recorder equals the stored data.js entry.
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/game11-actions.json'), 'utf8'));
s = play(R.newGame(fixture.meta), fixture.actions);
assert.equal(s.over, true); assert.equal(s.endReason, 'walkoff');
const record = R.toRecord(s);
const replayed = C.convert(JSON.parse(JSON.stringify(record)), { games: games.slice(0, games.findIndex(x => x.id === '20261128-11')) });
const stored = games.find(x => x.id === '20261128-11');
assert.equal(replayed.id, stored.id); assert.equal(replayed.no, stored.no);
for (const key of ['date', 'label', 'innings', 'venue']) assert.equal(replayed[key], stored[key], key);
for (const side of ['away', 'home']) {
  for (const key of ['player', 'runs', 'R', 'H', 'E', 'batting', 'pitching']) assert.deepEqual(replayed[side][key], stored[side][key], `${side}.${key}`);
}
assert.equal(replayed.plays.length, stored.plays.length);
assert.equal(replayed.plays[2][2], '내야안타 · 땅볼(1루→2루) · 땅볼(2루→3루) · 삼진');
assert.equal(replayed.plays[9][2], '뜬공 · 안타 · 안타 · 안타 · 직선타 · 끝내기 안타(윤재 0–1 영훈)');

// The serialized entry evaluates back to the same object.
const literal = vm.runInNewContext(`(${C.toDataJs(replayed).trim()})`);
assert.deepEqual(JSON.parse(JSON.stringify(literal)), replayed);

console.log('PASS: record mode state machine, converter rules, and GAME 11 round trip.');
