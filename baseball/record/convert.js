// 기록 모드 JSON v1 -> data.js 경기 객체. 기록 페이지의 종료 화면과 맥미니 baseball-ingest가 같은 코드를 쓴다.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RecordConvert = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const NAMES = { yunjae: '윤재', younghun: '영훈' };
  const OTHER = { yunjae: 'younghun', younghun: 'yunjae' };
  const HIT_BASES = { '안타': 1, '내야안타': 1, '번트안타': 1, '2루타': 2, '3루타': 3, '홈런': 4 };
  const OUTS = ['삼진', '땅볼', '뜬공', '내야뜬공', '직선타'];
  const RESULTS = [...Object.keys(HIT_BASES), '볼넷', '몸에 맞는 공', '실책 출루', ...OUTS];
  const PLAY_LABEL = { '몸에 맞는 공': '사구' };
  const WEEKDAYS = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];

  const ip = outs => `${Math.floor(outs / 3)}.${outs % 3}`;
  // 받침이 있으면 '이/은', 없으면 '가/는' (윤재가 / 영훈이).
  const batchim = name => (name.charCodeAt(name.length - 1) - 0xac00) % 28 > 0;
  const subj = name => `${name}${batchim(name) ? '이' : '가'}`;
  const topic = name => `${name}${batchim(name) ? '은' : '는'}`;
  const by = word => `${word}${batchim(word) && (word.charCodeAt(word.length - 1) - 0xac00) % 28 !== 8 ? '으로' : '로'}`;

  function validate(rec) {
    const fail = msg => { throw new Error(`기록 JSON 오류: ${msg}`); };
    if (!rec || rec.schema !== 'baseball-record' || rec.version !== 1) fail('schema/version이 baseball-record v1이 아닙니다');
    const m = rec.meta || fail('meta 없음');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(m.date || '')) fail('meta.date');
    if (!OTHER[m.top_player]) fail('meta.top_player');
    for (const id of Object.keys(OTHER)) {
      if (!Number.isInteger(m.outs_per_half?.[id]) || m.outs_per_half[id] < 1) fail(`meta.outs_per_half.${id}`);
      if (typeof m.walks_allowed?.[id] !== 'boolean') fail(`meta.walks_allowed.${id}`);
    }
    const pas = rec.plate_appearances;
    if (!Array.isArray(pas) || !pas.length) fail('plate_appearances가 비어 있습니다');
    let prev = null;
    pas.forEach((p, i) => {
      const at = `plate_appearances[${i}]`;
      if (!Number.isInteger(p.inning) || p.inning < 1) fail(`${at}.inning`);
      if (p.half !== 'top' && p.half !== 'bottom') fail(`${at}.half`);
      const batter = p.half === 'top' ? m.top_player : OTHER[m.top_player];
      if (p.batter !== batter) fail(`${at}.batter는 ${batter}여야 합니다`);
      if (!RESULTS.includes(p.result)) fail(`${at}.result '${p.result}'`);
      if (!Number.isInteger(p.runs_scored) || p.runs_scored < 0) fail(`${at}.runs_scored`);
      if (!Number.isInteger(p.outs_after) || p.outs_after < 0 || p.outs_after > m.outs_per_half[batter]) fail(`${at}.outs_after`);
      if (prev) {
        const order = x => x.inning * 2 + (x.half === 'bottom' ? 1 : 0);
        if (order(p) < order(prev)) fail(`${at} 순서가 거꾸로입니다`);
        if (order(p) === order(prev) && p.outs_after < prev.outs_after) fail(`${at}.outs_after가 줄었습니다`);
      }
      prev = p;
    });
  }

  function blankBatting() { return { AB: 0, R: 0, H: 0, '2B': 0, '3B': 0, HR: 0, RBI: 0, BB: 0, HBP: 0, SO: 0 }; }

  function label(date) {
    const [y, mo, d] = date.split('-').map(Number);
    return `${mo}월 ${d}일 ${WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()]}`;
  }

  function convert(rec, opts = {}) {
    validate(rec);
    const m = rec.meta, pas = rec.plate_appearances;
    const sideOf = half => (half === 'top' ? 'away' : 'home');
    const player = { away: m.top_player, home: OTHER[m.top_player] };
    const innings = Math.max(...pas.map(p => p.inning));
    const bat = { away: blankBatting(), home: blankBatting() };
    const earned = { away: 0, home: 0 }, outsMade = { away: 0, home: 0 }, errorsBy = { away: 0, home: 0 };
    const runs = { away: Array(innings).fill(0), home: Array(innings).fill(0) };
    const score = { away: 0, home: 0 };
    const plays = [];
    let walkoff = null;

    const halves = [];
    for (const p of pas) {
      const last = halves[halves.length - 1];
      if (last && last.inning === p.inning && last.half === p.half) last.pas.push(p);
      else halves.push({ inning: p.inning, half: p.half, pas: [p] });
    }
    for (const h of halves) {
      const side = sideOf(h.half), field = side === 'away' ? 'home' : 'away';
      const limit = m.outs_per_half[player[side]];
      const b = bat[side];
      let outs = 0, errors = 0;
      const tokens = [];
      for (const p of h.pas) {
        const playOuts = p.outs_after - outs;
        const isError = p.result === '실책 출루';
        if (HIT_BASES[p.result]) {
          b.AB++; b.H++;
          if (p.result === '2루타') b['2B']++; else if (p.result === '3루타') b['3B']++; else if (p.result === '홈런') b.HR++;
        } else if (p.result === '볼넷') b.BB++;
        else if (p.result === '몸에 맞는 공') b.HBP++;
        else { b.AB++; if (p.result === '삼진') b.SO++; }
        if (isError) errorsBy[field]++;
        const doublePlay = p.result === '땅볼' && playOuts >= 2;
        const r = p.runs_scored;
        b.R += r; runs[side][h.inning - 1] += r; score[side] += r;
        if (!isError && !doublePlay) b.RBI += r;
        // 자책점: 실책을 아웃으로 복원했을 때 이미 이닝이 끝났어야 하는 시점 이후의 득점과 실책 플레이 득점은 비자책.
        if (!isError && outs + errors < limit) earned[side] += r;
        if (isError) errors++;
        outsMade[field] += playOuts;
        outs = p.outs_after;
        let token = doublePlay ? '병살' : (PLAY_LABEL[p.result] || p.result);
        if (p.walkoff) { token = `끝내기 ${token}`; walkoff = { inning: h.inning, side, token }; }
        if (r) token += `(${NAMES[player.away]} ${score.away}–${score.home} ${NAMES[player.home]})`;
        else if (p.adjustments?.length) token += `(${p.adjustments.join(' · ')})`;
        tokens.push(token);
      }
      plays.push([`${h.inning}회`, NAMES[player[side]], tokens.join(' · ')]);
    }
    const bottomPlayed = halves.some(h => h.inning === innings && h.half === 'bottom');
    if (!bottomPlayed) runs.home[innings - 1] = 'X';

    const battingOut = b => {
      const o = { AB: b.AB, R: b.R, H: b.H, '2B': b['2B'] };
      if (b['3B']) o['3B'] = b['3B'];
      return Object.assign(o, { HR: b.HR, RBI: b.RBI, BB: b.BB, HBP: b.HBP, SO: b.SO });
    };
    const pitchingOut = (mine, opp) => ({
      hand: 'R', IP: ip(outsMade[mine]), H: bat[opp].H, R: bat[opp].R, ER: earned[opp], BB: bat[opp].BB, SO: bat[opp].SO, HR: bat[opp].HR
    });
    const sideObj = (key, opp) => ({
      player: player[key], runs: runs[key], R: score[key], H: bat[key].H, E: errorsBy[key],
      batting: battingOut(bat[key]), pitching: pitchingOut(key, opp)
    });
    const away = sideObj('away', 'home'), home = sideObj('home', 'away');

    const games = opts.games || [];
    const number = games.length + 1;
    const nn = String(number).padStart(2, '0');
    const game = {
      id: `${m.date.replace(/-/g, '')}-${nn}`, date: m.date, label: label(m.date), no: `GAME ${nn}`, innings
    };
    if (m.venue) game.venue = m.venue;
    game.away = away; game.home = home;
    game.note = buildNote({ m, innings, player, away, home, walkoff, bottomPlayed, outsMade });
    game.plays = plays;
    return game;
  }

  function buildNote({ m, innings, player, away, home, walkoff, bottomPlayed, outsMade }) {
    const A = NAMES[player.away], H = NAMES[player.home];
    const parts = [`${innings}이닝 경기(기록 모드 입력).`];
    parts.push(`초 공격은 ${A}(${m.outs_per_half[player.away]}아웃), 말 공격은 ${H}(${m.outs_per_half[player.home]}아웃)으로 했습니다.`);
    const noWalk = Object.keys(NAMES).filter(id => !m.walks_allowed[id]).map(id => NAMES[id]);
    if (noWalk.length) parts.push(`${noWalk.join('·')} 타석은 볼넷 없이 했습니다.`);
    if (away.R === home.R) parts.push(`${away.R}–${home.R} 무승부로 마쳤습니다.`);
    else {
      const win = away.R > home.R ? A : H;
      const hi = Math.max(away.R, home.R), lo = Math.min(away.R, home.R);
      const final = `${hi}–${lo}${[0, 3, 6].includes(lo % 10) ? '으로' : '로'}`;
      parts.push(walkoff
        ? `${walkoff.inning}회말 ${H}의 ${by(walkoff.token)} ${subj(win)} ${final} 이겼습니다.`
        : `${subj(win)} ${final} 이겼습니다.`);
    }
    if (!bottomPlayed) parts.push(`${subj(H)} 앞선 상태라 ${innings}회말은 진행하지 않았습니다.`);
    const line = (key, p) => `${topic(NAMES[player[key]])} ${outsMade[key]}아웃(${p.IP} IP), ${p.SO}탈삼진, ${p.R}실점·${p.ER}자책점`;
    parts.push(`${line('away', away.pitching)}이며 ${line('home', home.pitching)}입니다.`);
    parts.push('내야안타·번트안타는 안타로, 직선타는 라인드라이브 아웃으로, 실책 출루는 타수로 집계했습니다. 자책점은 실책을 아웃으로 복원하는 기준으로 계산했고, 땅볼로 아웃 2개를 잡은 타석은 병살로 보고 타점을 주지 않았습니다.');
    return parts.join(' ');
  }

  const q = v => `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  const key = k => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : q(k));
  const flat = o => `{ ${Object.entries(o).map(([k, v]) => `${key(k)}:${typeof v === 'string' ? q(v) : v}`).join(',')} }`;
  const runsArr = a => `[${a.map(v => (typeof v === 'string' ? q(v) : v)).join(',')}]`;
  const side = s => `{ player: ${q(s.player)}, runs: ${runsArr(s.runs)}, R: ${s.R}, H: ${s.H}, E: ${s.E}, batting: ${flat(s.batting)}, pitching: ${flat(s.pitching)} }`;

  // data.js의 기존 경기 항목과 같은 들여쓰기·한 줄 형식으로 직렬화한다.
  function toDataJs(g) {
    const head = [`id: ${q(g.id)}`, `date: ${q(g.date)}`, `label: ${q(g.label)}`, `no: ${q(g.no)}`, `innings: ${g.innings}`];
    if (g.venue) head.push(`venue: ${q(g.venue)}`);
    const rows = [];
    for (let i = 0; i < g.plays.length; i += 2) rows.push(`      ${g.plays.slice(i, i + 2).map(p => `[${p.map(q).join(',')}]`).join(',')}`);
    return [
      '  {',
      `    ${head.join(', ')},`,
      `    away: ${side(g.away)},`,
      `    home: ${side(g.home)},`,
      `    note: ${q(g.note)},`,
      '    plays: [',
      rows.join(',\n'),
      '    ]',
      '  }'
    ].join('\n');
  }

  return { validate, convert, toDataJs, label, ip, NAMES, RESULTS };
});
