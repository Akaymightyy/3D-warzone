/**
 * WARDEN, Act 1 (Sector-7 and Ashford). Mission steps are unchanged: this adds
 * briefings and radio lines. Keys under `lines`: 'start', an objective id, 'done'.
 * Later acts reveal what Voss is, so nothing here should say it outright.
 */
const V = 'COL. VOSS', A = 'AMINA', U = 'UNKNOWN SIGNAL';

export const STORY = {
  m01: {
    brief: 'You are the last of Echo Squad. Colonel Voss, your only voice from command, has picked up a distress call in the residential district. Find the survivor and bring them out.',
    lines: {
      start: [[V, 'Echo, this is Voss. Good to hear one of you is still breathing.'], [V, 'Your squad went quiet two nights ago. Focus on the living.']],
      clear: [[V, 'Movement around the house. Put them down.']],
      rescue: [[U, '...do not... trust the... channel...'], [V, 'Just interference. Get inside.']],
      extract: [[V, 'Bring them home, Echo.']],
      done: [[V, 'Clean work. Command will not forget it.']]
    }
  },
  m02: {
    brief: 'The safe zone is running out of ammunition and medicine. Voss has marked a military depot that should still be stocked.',
    lines: {
      start: [[V, 'The depot is west of you. My sensors show it clear.']],
      collect: [[V, 'Crates should be right there.']],
      ambush: [[V, 'Contacts. Strange. They were not on my screen.']],
      return: [[U, 'He saw them. He sees everything.'], [V, 'Ignore that and move.']],
      done: [[V, 'Supplies in. You are becoming useful, Echo.']]
    }
  },
  m03: {
    brief: 'The unknown signal is coming from Echo Squad\'s last position. Voss says nobody there is alive. Go and see for yourself.',
    lines: {
      start: [[V, 'There is nothing out there but wrecks. Make it quick.']],
      clear: [[U, 'Echo? It is Amina. Your medic. I am still here.']],
      gear: [[A, 'Grab our packs. Their recorders are inside.']],
      extract: [[A, 'These were not bites. Somebody shot our squad.'], [V, 'She is in shock. Bring her in.']],
      done: [[A, 'Next time we talk, use my channel. Not his.']]
    }
  },
  m04: {
    brief: 'Amina needs power at the docks to play the squad recorders. Voss approves the job a little too quickly.',
    lines: {
      start: [[A, 'Power the switchyard and I can read those recorders.']],
      purge: [[V, 'Restore the grid, Echo. All of it.']],
      power: [[A, 'Something else is waking up on this line...']],
      escape: [[A, 'Got one file. One word over and over: WARDEN.'], [V, 'Never heard of it. Now run.']],
      done: [[A, 'He answered before I told him what I found.']]
    }
  },
  m05: {
    brief: 'Amina has traced the next recorder to Ashford. Her people there are starving, so recover the food caches on the way.',
    lines: {
      start: [[A, 'Ashford fed half this city. Help me keep these people alive.']],
      clear: [[A, 'Look how they move. Like somebody is calling them.']],
      collect: [[A, 'Food first. Answers after.']],
      return: [[A, 'They all turned at once. Toward you.']],
      done: [[V, 'You have been off my channel, Echo. Why?']]
    }
  },
  m06: {
    brief: 'A doctor who worked on an army project called Warden is trapped at 7 Elm. Reach her before the dead do.',
    lines: {
      start: [[A, 'She helped build Warden. We need her alive.']],
      clear: [[V, 'Leave that house, Echo. That is an order.']],
      rescue: [[A, 'Do not listen. Get her out.']],
      extract: [[V, 'You have made your choice.']],
      done: [[A, 'She says Warden is not fighting the dead. It is steering them.'], [A, 'And someone switched it on by hand. End of Act 1.']]
    }
  }
};

let box = null, queue = [], timer = 0;
function next() {
  const line = queue.shift();
  if (!line) { timer = 0; box.style.display = 'none'; return; }
  const [who, text] = line;
  box.firstChild.textContent = who;
  box.lastChild.textContent = text;
  box.style.color = who === V ? '#f0c04a' : who === A ? '#59e08a' : '#9fd8ff';
  box.style.display = 'block';
  timer = setTimeout(next, 1800 + text.length * 55);
}
/** queue radio subtitles */
export function radio(lines) {
  if (!lines?.length) return;
  if (!box) {
    box = document.createElement('div');
    box.id = 'wzRadio';
    box.style.cssText = 'position:fixed;left:50%;top:27%;transform:translateX(-50%);width:max-content;max-width:min(520px,62vw);z-index:4;pointer-events:none;text-align:center;background:rgba(0,0,0,.6);border-radius:8px;padding:6px 12px;font-size:clamp(11px,3.2vmin,15px);display:none';
    const who = document.createElement('b'), text = document.createElement('div');
    who.style.cssText = 'font-size:.8em;letter-spacing:.12em';
    text.style.color = '#fff';
    box.append(who, text);
    document.body.appendChild(box);
  }
  queue.push(...lines);
  if (!timer) next();
}
export function radioClear() {
  queue = []; clearTimeout(timer); timer = 0;
  if (box) box.style.display = 'none';
}
