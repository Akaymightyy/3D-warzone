// DEATHMATCH HUD — everything the PvP mode draws over the world:
// 3-2-1 countdown, kills/time top bar, kill feed (shared #killfeed box),
// scoreboard (hold TAB on keyboard, SCORE button on phones), the dm death
// screen with the redeploy countdown, the match-end screen and the
// spawn-protection glow. One self-contained DOM block + styles, mounted
// from net2/online.js. All match state comes from the SERVER (snapshots,
// dmg/died/match_end events) — this module only renders it.
import { CONFIG } from '../config.js';

const weaponName = (w) => (CONFIG.weapons[w | 0] || {}).name || 'RIFLE';
const fmtTime = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};

export function createDmHud({ hud, myName }) {
  const root = document.createElement('div');
  root.id = 'dmhud';
  root.hidden = true;
  root.innerHTML = `
  <style>
    #dmhud{position:fixed;inset:0;z-index:60;pointer-events:none;font-family:ui-monospace,Menlo,Consolas,monospace}
    #dmhud[hidden]{display:none}
    #dmhud .dm-count{position:absolute;left:50%;top:34%;transform:translate(-50%,-50%);text-align:center;display:none}
    #dmhud .dm-count.on{display:block}
    #dmhud .dm-count b{font-size:clamp(64px,18vw,120px);font-weight:800;letter-spacing:.1em;color:#eef2ea;text-shadow:0 4px 30px rgba(0,0,0,.85),0 0 24px rgba(151,199,83,.35)}
    #dmhud .dm-count i{display:block;font-size:12px;letter-spacing:.4em;color:#9aa596;margin-top:6px}
    #dmhud .dm-top{position:absolute;top:10px;left:50%;transform:translateX(-50%);display:none;padding:7px 16px;border:1px solid #2a332b;border-radius:4px;background:rgba(7,12,10,.78);letter-spacing:.14em;font-size:13px;color:#cfe3a8}
    #dmhud .dm-top.on{display:block}
    #dmhud .dm-top b{color:#eef2ea}
    #dmhud .dm-top .dm-time{color:#e4e9df;margin-left:14px}
    #dmhud .dm-feed{position:absolute;top:64px;left:10px;display:flex;flex-direction:column;gap:4px;max-width:62vw}
    #dmhud .dm-feed .kf{display:flex;gap:8px;align-items:center;background:rgba(7,12,10,.62);border:1px solid rgba(122,166,86,.18);border-radius:3px;padding:3px 9px;font-size:11px;letter-spacing:.08em;color:#c9d2c5;animation:dm-kfin .18s ease-out}
    #dmhud .dm-feed .kf b{color:#eef2ea}
    #dmhud .dm-feed .kf span{color:#e08a5c}
    #dmhud .dm-feed .kf u{text-decoration:none;color:#ff5d3a;font-weight:700;margin-left:6px}
    @keyframes dm-kfin{from{transform:translateX(-8px);opacity:0}to{transform:none;opacity:1}}
    #dmhud .dm-score{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);min-width:min(78vw,420px);display:none;background:rgba(6,10,8,.94);border:1px solid #2a332b;border-radius:6px;padding:14px 16px}
    #dmhud .dm-score.on{display:block}
    #dmhud .dm-score h4{margin:0 0 10px;font-size:12px;letter-spacing:.3em;color:#7da65e}
    #dmhud .dm-score .sr{display:flex;justify-content:space-between;gap:14px;padding:5px 8px;font-size:13px;letter-spacing:.08em;color:#c9d2c5;border-bottom:1px solid rgba(42,51,43,.5)}
    #dmhud .dm-score .sr.me{background:rgba(151,199,83,.08);color:#eef2ea}
    #dmhud .dm-score .sr.win{color:#cfe3a8}
    #dmhud .dm-score .sr i{font-style:normal;color:#8a938a;font-size:11px}
    #dmhud .dm-score .sr b{font-weight:700}
    #dmhud .dm-death{position:absolute;left:50%;top:38%;transform:translate(-50%,-50%);text-align:center;display:none}
    #dmhud .dm-death.on{display:block}
    #dmhud .dm-death .dt{font-size:clamp(22px,6vw,34px);font-weight:800;letter-spacing:.22em;color:#e08a5c;text-shadow:0 3px 22px rgba(0,0,0,.9)}
    #dmhud .dm-death .dk{margin-top:8px;font-size:13px;letter-spacing:.18em;color:#c9d2c5}
    #dmhud .dm-death .dr{margin-top:16px;font-size:clamp(28px,7vw,44px);font-weight:800;color:#eef2ea}
    #dmhud .dm-end{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:radial-gradient(120% 90% at 50% 40%,rgba(7,12,10,.88) 0%,rgba(4,6,8,.96) 100%);pointer-events:auto}
    #dmhud .dm-end.on{display:flex}
    #dmhud .dm-end .box{width:min(92vw,460px);text-align:center;padding:26px 20px;border:1px solid #2a332b;border-radius:8px;background:rgba(6,10,8,.9)}
    #dmhud .dm-end .et{font-size:13px;letter-spacing:.4em;color:#8a938a}
    #dmhud .dm-end .ew{margin:14px 0 4px;font-size:clamp(24px,6vw,38px);font-weight:800;letter-spacing:.12em;color:#cfe3a8;text-shadow:0 2px 20px rgba(151,199,83,.3)}
    #dmhud .dm-end .er{font-size:11px;letter-spacing:.24em;color:#8a938a;margin-bottom:18px}
    #dmhud .dm-end .sr{display:flex;justify-content:space-between;gap:12px;padding:6px 10px;font-size:13px;letter-spacing:.08em;color:#c9d2c5;border-bottom:1px solid rgba(42,51,43,.5);text-align:left}
    #dmhud .dm-end .sr.me{background:rgba(151,199,83,.08);color:#eef2ea}
    #dmhud .dm-end .sr.win{color:#cfe3a8;font-weight:700}
    #dmhud .dm-end button{margin-top:20px;font:inherit;font-size:13px;letter-spacing:.24em;padding:12px 26px;cursor:pointer;color:#d8dcd8;background:#10161a;border:1px solid #3a463c;border-radius:3px}
    #dmhud .dm-end button:hover{border-color:#97c753;color:#eef5df}
    #dmhud .dm-prot{position:absolute;inset:0;opacity:0;background:radial-gradient(85% 70% at 50% 50%,transparent 55%,rgba(190,220,255,.5) 100%)}
    #dmhud .dm-prot.on{animation:dm-prot 2s ease-out 1}
    @keyframes dm-prot{0%{opacity:.9}70%{opacity:.45}100%{opacity:0}}
    #dmhud .dm-scorebtn{position:absolute;right:12px;bottom:132px;display:none;padding:10px 16px;border:1px solid #2a332b;border-radius:6px;background:rgba(7,12,10,.8);color:#cfe3a8;font-size:12px;letter-spacing:.22em;pointer-events:auto}
    #dmhud .dm-scorebtn.on{display:block}
    #dmhud .dm-hint{position:absolute;bottom:8px;left:50%;transform:translateX(-50%);font-size:10px;letter-spacing:.2em;color:#78847a;display:none}
    #dmhud .dm-hint.on{display:block}
  </style>
  <div class="dm-prot"></div>
  <div class="dm-count"><b>3</b><i>DEATHMATCH</i></div>
  <div class="dm-top"><b class="dm-k"></b><span class="dm-time"></span></div>
  <div class="dm-feed"></div>
  <div class="dm-score"><h4>SCOREBOARD</h4><div class="rows"></div></div>
  <div class="dm-death"><div class="dt">YOU WERE ELIMINATED</div><div class="dk"></div><div class="dr"></div></div>
  <div class="dm-end"><div class="box"><div class="et">MATCH OVER</div><div class="ew"></div><div class="er"></div><div class="rows"></div><button class="dm-lobby">BACK TO LOBBY</button></div></div>
  <button class="dm-scorebtn">SCORE</button>
  <div class="dm-hint">HOLD TAB — SCOREBOARD</div>`;
  document.body.appendChild(root);
  const $ = (s) => root.querySelector(s);
  const els = {
    prot: $('.dm-prot'), count: $('.dm-count'), countB: $('.dm-count b'),
    top: $('.dm-top'), topK: $('.dm-top .dm-k'), topT: $('.dm-top .dm-time'),
    feed: $('.dm-feed'), score: $('.dm-score'), scoreRows: $('.dm-score .rows'),
    death: $('.dm-death'), deathK: $('.dm-death .dk'), deathR: $('.dm-death .dr'),
    end: $('.dm-end'), endW: $('.dm-end .ew'), endR: $('.dm-end .er'), endRows: $('.dm-end .rows'),
    endBtn: $('.dm-lobby'), scoreBtn: $('.dm-scorebtn'), hint: $('.dm-hint')
  };
  let active = false, scoreShown = false, countT = null, deathT = null, onLobby = null;

  const keyShow = (e) => { if (e.key === 'Tab') { e.preventDefault(); toggleScore(true); } };
  const keyHide = (e) => { if (e.key === 'Tab') { e.preventDefault(); toggleScore(false); } };

  function toggleScore(v) {
    scoreShown = v === undefined ? !scoreShown : !!v;
    els.score.classList.toggle('on', scoreShown);
  }

  els.scoreBtn.addEventListener('click', () => toggleScore());
  els.endBtn.addEventListener('click', () => { els.end.classList.remove('on'); onLobby?.(); });
  addEventListener('keydown', keyShow);
  addEventListener('keyup', keyHide);

  function row(r, win) {
    return `<div class="sr${r.self ? ' me' : ''}${win ? ' win' : ''}"><b>${r.n}</b><span><b>${r.k}</b> / ${r.d}${r.host ? ' <i>HOST</i>' : ''}</span></div>`;
  }

  return {
    setActive(on) {
      active = !!on;
      root.hidden = !on;
      const touch = !!(hud.el.touch && getComputedStyle(hud.el.touch).display !== 'none');
      els.scoreBtn.classList.toggle('on', on && touch);
      els.hint.classList.toggle('on', on && !touch);
      if (!on) { els.end.classList.remove('on'); els.death.classList.remove('on'); els.top.classList.remove('on'); toggleScore(false); }
    },
    countdown(t = 3) {
      clearInterval(countT);
      let n = t;
      els.count.classList.add('on');
      els.countB.textContent = n;
      countT = setInterval(() => {
        n--;
        els.countB.textContent = n > 0 ? n : 'FIGHT';
        if (n <= 0) { clearInterval(countT); setTimeout(() => els.count.classList.remove('on'), 800); }
      }, 1000);
    },
    hideCountdown() { clearInterval(countT); els.count.classList.remove('on'); },
    top(kills, limit, msLeft) {
      els.top.classList.add('on');
      els.topK.textContent = `KILLS ${kills}/${limit}`;
      els.topT.textContent = fmtTime(msLeft);
    },
    hideTop() { els.top.classList.remove('on'); },
    feed(killer, wIdx, victim, head) {
      const r = document.createElement('div');
      r.className = 'kf';
      r.innerHTML = `<b>${killer}</b><i>${weaponName(wIdx)}</i><span>${victim}</span>${head ? '<u>HS</u>' : ''}`;
      els.feed.prepend(r);
      while (els.feed.children.length > 4) els.feed.lastChild.remove();
      setTimeout(() => r.remove(), 4500);
    },
    scoreboard(rows) {           // rows: [{n, k, d, self, host}] already sorted
      if (!rows?.length) return;
      els.scoreRows.innerHTML = rows.map((r, i) => row(r, i === 0 && r.k > 0)).join('');
    },
    death(killer, wIdx, head) {
      clearInterval(deathT);
      els.death.classList.add('on');
      els.deathK.textContent = `KILLED BY ${killer || 'ENEMY'} — ${weaponName(wIdx)}${head ? ' · HEADSHOT' : ''}`;
      let n = 3;
      els.deathR.textContent = `REDEPLOY IN ${n}`;
      deathT = setInterval(() => {
        n--;
        els.deathR.textContent = n > 0 ? `REDEPLOY IN ${n}` : 'REDEPLOYING...';
      }, 1000);
    },
    hideDeath() { clearInterval(deathT); els.death.classList.remove('on'); },
    matchEnd(m, selfUid, cb) {
      onLobby = cb || null;
      clearInterval(deathT); els.death.classList.remove('on');
      els.count.classList.remove('on');
      const win = (m.board || []).find((r) => r.id === m.winner);
      els.endW.textContent = win ? `${win.n} WINS` : 'DRAW';
      els.endR.textContent = m.reason === 'time' ? 'TIME UP' : `KILL LIMIT ${m.killLimit || ''} REACHED`;
      els.endRows.innerHTML = (m.board || []).map((r) => row({ n: r.n, k: r.k, d: r.d, self: r.id === selfUid }, r.id === m.winner)).join('');
      els.end.classList.add('on');
    },
    hideMatchEnd() { els.end.classList.remove('on'); },
    protect(ms = 2000) {
      els.prot.classList.remove('on');
      void els.prot.offsetWidth;                     // restart the animation
      els.prot.classList.add('on');
      setTimeout(() => els.prot.classList.remove('on'), ms);
    },
    toggleScore,
    reset() {
      clearInterval(countT); clearInterval(deathT);
      for (const k of ['count', 'top', 'score', 'death', 'end']) els[k] && els[k].classList.remove('on');
      toggleScore(false);
    }
  };
}
