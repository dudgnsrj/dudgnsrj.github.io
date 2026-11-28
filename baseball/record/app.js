(function () {
  const R = window.Recorder, C = window.RecordConvert;
  const STORE = 'baseball-record-v1:game', HOOK = 'baseball-record-v1:webhook', THREAD = 'baseball-record-v1:thread';
  const DEFAULT_THREAD = '1558042291300605962';
  const NAME = R.NAMES;
  const app = document.getElementById('app');
  const sync = document.getElementById('sync');
  const toastEl = document.getElementById('toast');
  const venues = [...new Set(games.map(g => g.venue).filter(Boolean))];
  const lastVenue = [...games].sort((a, b) => b.date.localeCompare(a.date))[0]?.venue || '';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const BUTTONS = [
    ['안타', 'hit'], ['내야안타', 'hit'], ['번트안타', 'hit'], ['2루타', 'hit'], ['3루타', 'hit'], ['홈런', 'hit'],
    ['볼넷', 'on'], ['몸에 맞는 공', 'on'], ['실책 출루', 'on'],
    ['삼진', 'out'], ['땅볼', 'out'], ['뜬공', 'out'], ['내야뜬공', 'out'], ['직선타', 'out']
  ];

  let state = load();
  let showAdjust = false;
  let sending = false;

  function load() { try { return JSON.parse(localStorage.getItem(STORE)) || null; } catch { return null; } }
  function save() {
    try {
      if (state) localStorage.setItem(STORE, JSON.stringify(state)); else localStorage.removeItem(STORE);
      sync.textContent = state ? '저장됨' : '';
    } catch (e) { sync.textContent = '저장 실패'; toast(`이 기기에 저장하지 못했어요: ${e.message}`); }
  }
  let toastTimer;
  function toast(msg) {
    toastEl.textContent = msg; toastEl.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3200);
  }
  function todayKst() { return new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); }

  function readSetupHash() {
    const m = location.hash.match(/^#setup=([^&]+)(?:&thread=(\d+))?/);
    if (!m) return;
    const url = decodeURIComponent(m[1]);
    history.replaceState(null, '', location.pathname + location.search);
    if (!/^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(url)) { toast('설정 링크가 올바르지 않아요'); return; }
    localStorage.setItem(HOOK, url);
    if (m[2]) localStorage.setItem(THREAD, m[2]); else localStorage.removeItem(THREAD);
    toast('전송 설정을 저장했어요');
  }

  function act(action) {
    try {
      state = R.apply(state, action);
      if (action.type === 'pa' || action.type === 'adjust') showAdjust = !state.over && R.canAdjust(state);
      save(); render();
      if (state.over && action.type !== 'end') toast(state.endReason === 'walkoff' ? '끝내기! 경기가 끝났어요' : '경기가 끝났어요');
    } catch (e) { toast(e.message); }
  }

  function renderSetup() {
    const hook = localStorage.getItem(HOOK);
    const venueOptions = venues.map(v => `<option value="${esc(v)}"${v === lastVenue ? ' selected' : ''}>${esc(v)}</option>`).join('');
    const stepper = id => `<div class="stepper" data-stepper="${id}"><button type="button" data-step="-1" aria-label="${NAME[id]} 아웃 줄이기">−</button><output id="outs-${id}">${id === 'yunjae' ? 4 : 3}</output><button type="button" data-step="1" aria-label="${NAME[id]} 아웃 늘리기">+</button></div>`;
    const walkToggle = (id, on) => `<label class="switch"><input type="checkbox" id="walk-${id}"${on ? ' checked' : ''}><span>${NAME[id]} 타석 볼넷</span></label>`;
    app.innerHTML = `<section class="screen setup">
      <h1>새 경기</h1>
      <form id="setup-form" class="setup-form">
        <label class="field"><span>날짜</span><input type="date" id="date" value="${todayKst()}" required></label>
        <label class="field"><span>장소</span><select id="venue">${venueOptions}<option value="">미등록</option><option value="__new">새 장소…</option></select></label>
        <label class="field hidden" id="new-venue-field"><span>새 장소 이름</span><input type="text" id="new-venue" maxlength="30" placeholder="예: 중앙공원"></label>
        <fieldset class="field"><legend>먼저 치는 사람 (초 공격)</legend>
          <div class="seg" role="radiogroup">
            <label><input type="radio" name="top" value="yunjae" checked><span>윤재 초</span></label>
            <label><input type="radio" name="top" value="younghun"><span>영훈 초</span></label>
          </div>
        </fieldset>
        <fieldset class="field"><legend>공격 아웃 수</legend>
          <div class="outs-row"><span class="who yunjae">윤재</span>${stepper('yunjae')}</div>
          <div class="outs-row"><span class="who younghun">영훈</span>${stepper('younghun')}</div>
        </fieldset>
        <fieldset class="field"><legend>볼넷</legend>${walkToggle('yunjae', true)}${walkToggle('younghun', false)}</fieldset>
        <p class="hint">이닝 수는 정하지 않아요. 끝낼 이닝이 되면 <b>마지막 이닝</b>을 누르면 끝내기와 경기 종료를 알아서 처리합니다.</p>
        <button class="primary big" type="submit">경기 시작</button>
      </form>
      <p class="hook-status ${hook ? 'ok' : 'warn'}">${hook ? '기록 보내기 준비됨' : '기록 보내기 설정 전: 도리가 보내 준 설정 링크를 한 번 열어 주세요. 설정 전에도 기록은 할 수 있어요.'}</p>
    </section>`;
    const venue = app.querySelector('#venue'), newField = app.querySelector('#new-venue-field');
    venue.addEventListener('change', () => newField.classList.toggle('hidden', venue.value !== '__new'));
    app.querySelectorAll('[data-stepper]').forEach(el => el.addEventListener('click', e => {
      const b = e.target.closest('[data-step]'); if (!b) return;
      const out = el.querySelector('output');
      out.textContent = Math.min(9, Math.max(1, Number(out.textContent) + Number(b.dataset.step)));
    }));
    app.querySelector('#setup-form').addEventListener('submit', e => {
      e.preventDefault();
      const v = venue.value === '__new' ? app.querySelector('#new-venue').value.trim() : venue.value;
      try {
        state = R.newGame({
          date: app.querySelector('#date').value, venue: v,
          top_player: app.querySelector('input[name=top]:checked').value,
          outs_per_half: { yunjae: Number(app.querySelector('#outs-yunjae').textContent), younghun: Number(app.querySelector('#outs-younghun').textContent) },
          walks_allowed: { yunjae: app.querySelector('#walk-yunjae').checked, younghun: app.querySelector('#walk-younghun').checked }
        });
        showAdjust = false; save(); render();
      } catch (err) { toast(err.message); }
    });
  }

  function linescore(s, finalGame) {
    const away = s.meta.top_player, home = R.OTHER[away];
    const n = Math.max(s.inning, finalGame ? finalGame.innings : 0, 3);
    const cell = (side, i) => {
      if (finalGame) { const v = finalGame[side].runs[i]; return v === undefined ? '' : v; }
      const v = s.runs[side][i];
      return v === undefined ? '' : v;
    };
    const cur = i => !finalGame && !s.over && i === s.inning - 1;
    const row = (side, id) => `<tr class="${id}"><th scope="row">${NAME[id]}</th>${Array.from({ length: n }, (_, i) => `<td class="${cur(i) && R.sideOf(s) === side ? 'now' : ''}">${cell(side, i)}</td>`).join('')}<td class="tot">${s.score[side]}</td><td class="tot h">${s.hits[side]}</td></tr>`;
    return `<div class="ls-wrap"><table class="ls"><thead><tr><th></th>${Array.from({ length: n }, (_, i) => `<th>${i + 1}</th>`).join('')}<th class="tot">R</th><th class="tot h">H</th></tr></thead><tbody>${row('away', away)}${row('home', home)}</tbody></table></div>`;
  }
  function diamond(bases) {
    const base = (on, cx, cy) => `<rect class="${on ? 'on' : ''}" x="${cx - 7}" y="${cy - 7}" width="14" height="14" rx="2" transform="rotate(45 ${cx} ${cy})"/>`;
    return `<svg class="diamond" viewBox="0 0 64 60" role="img" aria-label="주자 ${bases.some(Boolean) ? bases.map((b, i) => b ? `${i + 1}루` : '').filter(Boolean).join(', ') : '없음'}"><path class="path" d="M32 50L52 30 32 10 12 30z"/>${base(bases[1], 32, 10)}${base(bases[2], 12, 30)}${base(bases[0], 52, 30)}<path class="home" d="M27 48h10v5l-5 5-5-5z"/></svg>`;
  }
  function outsDots(s) {
    const limit = R.outsLimit(s);
    return `<div class="outs" aria-label="${s.outs}아웃 / ${limit}아웃">${Array.from({ length: limit }, (_, i) => `<i class="${i < s.outs ? 'on' : ''}"></i>`).join('')}<span>${s.outs} OUT</span></div>`;
  }

  function renderLive() {
    const s = state, batter = R.batterOf(s);
    const away = s.meta.top_player, home = R.OTHER[away];
    const last = s.pas[s.pas.length - 1];
    const lastText = last ? `${last.inning}회${last.half === 'top' ? '초' : '말'} ${NAME[last.batter]} · ${last.result}${last.runs_scored ? ` · ${last.runs_scored}득점` : ''}${(last.adjustments || []).length ? ` · ${last.adjustments.join(', ')}` : ''}` : '첫 타석을 입력해 주세요';
    const walkOk = s.meta.walks_allowed[batter];
    const buttons = BUTTONS.filter(([r]) => r !== '볼넷' || walkOk)
      .map(([r, kind]) => `<button class="pa ${kind}" data-pa="${r}">${r === '몸에 맞는 공' ? '몸에 맞는 공' : r}</button>`).join('');
    const adj = [];
    if (showAdjust && R.canAdjust(s)) {
      [3, 2, 1].forEach(b => {
        if (!s.bases[b - 1]) return;
        if (b === 3 || !s.bases[b]) adj.push(`<button data-adj="advance" data-base="${b}">${b === 3 ? '3루→홈 득점' : `${b}루→${b + 1}루`}</button>`);
        adj.push(`<button class="neg" data-adj="runner_out" data-base="${b}">${b}루 주자 아웃</button>`);
      });
      adj.push('<button class="neg" data-adj="add_out">아웃 +1</button>', '<button data-adj="add_run">득점 +1</button>', '<button class="ghost" data-adj-close>닫기</button>');
    }
    app.innerHTML = `<section class="screen live ${batter}">
      <div class="status">
        <div class="status-top">
          <div class="inning"><b>${s.inning}</b>회<b class="half">${s.half === 'top' ? '초' : '말'}</b></div>
          <div class="score" aria-label="점수 ${NAME[away]} ${s.score.away}, ${NAME[home]} ${s.score.home}"><span class="${away}">${NAME[away]}</span><b>${s.score.away}</b><i>:</i><b>${s.score.home}</b><span class="${home}">${NAME[home]}</span></div>
          <button class="chip ${s.lastInning ? 'on' : ''}" data-last aria-pressed="${s.lastInning}">${s.lastInning ? '마지막 이닝 ✓' : '마지막 이닝'}</button>
        </div>
        <div class="status-mid">
          <div class="batter"><small>타석</small><strong class="${batter}">${NAME[batter]}</strong>${walkOk ? '' : '<em>볼넷 없음</em>'}</div>
          ${outsDots(s)}
          ${diamond(s.bases)}
        </div>
        ${linescore(s)}
      </div>
      <div class="last-play"><span>${esc(lastText)}</span>${R.canAdjust(s) && !showAdjust ? '<button class="link" data-adj-open>조정</button>' : ''}<button class="link undo" data-undo ${s.actions.length ? '' : 'disabled'}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>되돌리기</button></div>
      ${adj.length ? `<div class="adjust" role="group" aria-label="주자·득점 조정">${adj.join('')}</div>` : ''}
      <div class="pad" role="group" aria-label="타석 결과">${buttons}</div>
      <div class="toolbar">
        <button data-end>경기 종료</button>
        <button data-new class="ghost">새 경기</button>
      </div>
    </section>`;
  }

  function battingLine(b) {
    const avg = b.AB ? (b.H / b.AB).toFixed(3).replace(/^0/, '') : '—';
    return `<table class="line"><thead><tr><th>타수</th><th>안타</th><th>2루타</th><th>3루타</th><th>홈런</th><th>타점</th><th>볼넷</th><th>사구</th><th>삼진</th><th>타율</th></tr></thead><tbody><tr><td>${b.AB}</td><td>${b.H}</td><td>${b['2B']}</td><td>${b['3B'] || 0}</td><td>${b.HR}</td><td>${b.RBI}</td><td>${b.BB}</td><td>${b.HBP}</td><td>${b.SO}</td><td>${avg}</td></tr></tbody></table>`;
  }
  function pitchingLine(p) {
    return `<table class="line"><thead><tr><th>이닝</th><th>피안타</th><th>실점</th><th>자책</th><th>볼넷</th><th>탈삼진</th><th>피홈런</th></tr></thead><tbody><tr><td>${p.IP}</td><td>${p.H}</td><td>${p.R}</td><td>${p.ER}</td><td>${p.BB}</td><td>${p.SO}</td><td>${p.HR}</td></tr></tbody></table>`;
  }
  function newBadges(game) {
    const out = [];
    for (const id of ['yunjae', 'younghun']) {
      const before = new Set(computeAchievements(id, games).filter(b => b.unlocked).map(b => b.id));
      for (const b of computeAchievements(id, games.concat(game))) if (b.unlocked && !before.has(b.id)) out.push(`${NAME[id]} · ${b.title}`);
    }
    return out;
  }
  function renderEnd() {
    const s = state;
    if (!s.pas.length) {
      app.innerHTML = `<section class="screen end"><h1>기록된 타석이 없어요</h1><div class="end-actions"><button class="primary big" data-undo>되돌리기</button><button class="big ghost" data-new>새 경기</button></div></section>`;
      return;
    }
    let game;
    try { game = C.convert(R.toRecord(s), { games }); } catch (e) { app.innerHTML = `<section class="screen end"><h1>기록을 정리하지 못했어요</h1><p class="err">${esc(e.message)}</p><button class="big" data-undo>되돌리기</button></section>`; return; }
    const away = game.away.player, home = game.home.player;
    const result = game.away.R === game.home.R ? `${game.away.R}–${game.home.R} 무승부` : `${NAME[game.away.R > game.home.R ? away : home]} 승리`;
    const badges = newBadges(game);
    const sent = s.sent;
    const players = [game.away, game.home].map(side => `<article class="pcard ${side.player}"><h3>${NAME[side.player]}</h3><h4>타격</h4>${battingLine(side.batting)}<h4>투구</h4>${pitchingLine(side.pitching)}</article>`).join('');
    app.innerHTML = `<section class="screen end">
      <p class="eyebrow">${esc(game.label)} · ${esc(game.venue || '장소 미등록')} · ${game.innings}이닝</p>
      <h1>${NAME[away]} ${game.away.R} : ${game.home.R} ${NAME[home]}</h1>
      <p class="result">${result}${s.endReason === 'walkoff' ? ' · 끝내기' : ''}</p>
      ${linescore(s, game)}
      <div class="send-box ${sent ? 'ok' : ''}" id="send-box">${sent ? `보냈어요 (${new Date(sent.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}). 도리가 기록실에 올리고 스레드에 답을 남겨요.` : '기록 보내기를 누르면 야구 기록실 스레드로 기록이 가고, 기록실에 자동으로 반영돼요.'}</div>
      <div class="end-actions">
        <button class="primary big" data-send ${sending ? 'disabled' : ''}>${sending ? '보내는 중…' : sent ? '다시 보내기' : '기록 보내기'}</button>
        <button class="big" data-copy>JSON 복사</button>
        <button class="big ghost" data-undo>되돌리기 (경기 재개)</button>
        <button class="big ghost" data-new>새 경기</button>
      </div>
      ${badges.length ? `<div class="badges"><h3>새로 열리는 도전과제</h3><ul>${badges.map(b => `<li>${esc(b)}</li>`).join('')}</ul></div>` : ''}
      <div class="pcards">${players}</div>
      <details class="plays"><summary>이닝별 기록</summary><ol>${game.plays.map(p => `<li><b>${p[0]} ${p[1]}</b> ${esc(p[2])}</li>`).join('')}</ol></details>
    </section>`;
  }

  async function send() {
    const hook = localStorage.getItem(HOOK);
    const box = document.getElementById('send-box');
    const fail = msg => { box.className = 'send-box err'; box.innerHTML = `${esc(msg)}<br>JSON 복사를 눌러 야구 기록실 스레드에 붙여 넣어 주세요. 도리가 확인할게요.`; };
    if (!hook) return fail('기록 보내기 설정이 아직 없어요.');
    if (navigator.onLine === false) return fail('인터넷에 연결되어 있지 않아요. 연결되면 다시 눌러 주세요.');
    const rec = R.toRecord(state);
    const g = C.convert(rec, { games });
    const content = `[BASEBALL-RECORD v1] ${rec.meta.date} ${NAME[g.away.player]} ${g.away.R}–${g.home.R} ${NAME[g.home.player]}`;
    const filename = `game-${rec.meta.date}.json`;
    const form = new FormData();
    form.append('payload_json', JSON.stringify({ content, allowed_mentions: { parse: [] }, attachments: [{ id: 0, filename }] }));
    form.append('files[0]', new Blob([JSON.stringify(rec, null, 1)], { type: 'application/json' }), filename);
    sending = true; render();
    try {
      const thread = localStorage.getItem(THREAD) || DEFAULT_THREAD;
      const res = await fetch(`${hook}?wait=true&thread_id=${thread}`, { method: 'POST', body: form });
      if (!res.ok) throw new Error(`전송 실패 (HTTP ${res.status})`);
      const msg = await res.json();
      state = { ...state, sent: { id: msg.id, at: Date.now() } };
      save(); sending = false; render(); toast('기록을 보냈어요');
    } catch (e) {
      sending = false; render(); fail(e.message === 'Failed to fetch' || e.name === 'TypeError' ? '전송하지 못했어요 (네트워크 오류).' : e.message);
    }
  }

  async function copyJson() {
    const text = JSON.stringify(R.toRecord(state));
    try { await navigator.clipboard.writeText(text); toast('JSON을 복사했어요'); }
    catch {
      const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select();
      const ok = document.execCommand('copy'); ta.remove(); toast(ok ? 'JSON을 복사했어요' : '복사하지 못했어요');
    }
  }

  function render() {
    if (!state) renderSetup(); else if (state.over) renderEnd(); else renderLive();
    sync.textContent = state ? '저장됨' : '';
  }

  app.addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t || t.disabled || !state) return;
    if (t.dataset.pa) act({ type: 'pa', result: t.dataset.pa });
    else if (t.dataset.adj) act({ type: 'adjust', op: t.dataset.adj, base: Number(t.dataset.base) || undefined });
    else if ('adjOpen' in t.dataset) { showAdjust = true; render(); }
    else if ('adjClose' in t.dataset) { showAdjust = false; render(); }
    else if ('last' in t.dataset) act({ type: 'last_inning', value: !state.lastInning });
    else if ('undo' in t.dataset) { const { sent, ...rest } = state; state = R.undo(rest); showAdjust = false; save(); render(); toast('되돌렸어요'); }
    else if ('end' in t.dataset) { if (confirm('경기를 끝낼까요? 지금까지 기록으로 정리합니다.')) act({ type: 'end' }); }
    else if ('new' in t.dataset) {
      if (confirm(state.over && state.sent ? '새 경기를 시작할까요?' : '지금 경기 기록을 지우고 새 경기를 시작할까요? 보내지 않은 기록은 사라져요.')) { state = null; save(); render(); }
    }
    else if ('send' in t.dataset) send();
    else if ('copy' in t.dataset) copyJson();
  });

  readSetupHash();
  window.addEventListener('hashchange', readSetupHash);
  render();
})();
