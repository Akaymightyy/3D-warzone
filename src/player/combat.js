/**
 * SOLDIER COMBAT — match director.
 *
 * Turns a free-roam deployment into a tactical fight against enemy military
 * squads: suppresses the zombie wave machine, fields hostile squads rank by
 * rank, runs the objective loop (ELIMINATE / SURVIVE / BOSS), pays bounties
 * and resupplies between squads, and mirrors the fight through the co-op
 * room (host-authoritative: clients render the host's squads, hits are
 * forwarded — no duplicate enemies across clients).
 */
import { isWalkable } from '../world/nav.js';
import * as MP from '../backend/mp.js';

/** difficulty tiers (menus.s.cdiff): scale squads, hp, damage, senses */
export const DIFFS = {
  recruit: { hp: 0.8,  dmg: 0.7,  squad: [3, 4], size: 1.0, pay: 1.0,  label: 'RECRUIT' },
  regular: { hp: 1.0,  dmg: 1.0,  squad: [4, 5], size: 1.0, pay: 1.0,  label: 'REGULAR' },
  veteran: { hp: 1.25, dmg: 1.15, squad: [5, 6], size: 1.15, pay: 1.3, label: 'VETERAN' },
  elite:   { hp: 1.5,  dmg: 1.3,  squad: [6, 8], size: 1.3, pay: 1.7,  label: 'ELITE' }
};

const FINAL_WAVE = 10;         // the FIELD COMMANDER deploy
const SURVIVE_SECS = 75;       // survival objective length

export class Combat {
  /** @param ctx { game, hud, audio, hostiles, waveUI } */
  constructor(ctx) {
    this.game = ctx.game;
    this.hud = ctx.hud;
    this.audio = ctx.audio;
    this.hostiles = ctx.hostiles;
    this.waveUI = ctx.waveUI;
    this.active = false;
    this.wave = 0;
    this.objective = null;       // { kind: 'eliminate'|'survive'|'boss', t, total }
    this.restT = 0;
    this.diff = 'regular';
    this.won = false;
    this._pollT = 0;
    this._netT = 0;
    this._lastAlive = 0;
    // hostiles pay out through here: kills, bounties, objective bookkeeping
    this.hostiles.onKilled = (s) => this._onKill(s);
  }

  get diffDef() { return DIFFS[this.diff] || DIFFS.regular; }

  /** suppress zombie waves while soldier combat runs (restored on stop) */
  freezeZombies(on) {
    const z = this.game.zombieMgr;
    if (!z) return;
    if (on) { z.wavesEnabled = false; z.wState = 'rest'; z.restT = 1e9; }
    else { z.wavesEnabled = true; z.restT = 3; }
  }

  /** start the fight (deployed with GAME MODE = SOLDIER COMBAT) */
  start(diff = 'regular') {
    if (this.active) return;
    // PvP owns the arena: no AI squads in deathmatch rooms
    const sn = MP.inRoom() ? window.__mp?.snapshot?.() : null;
    if (sn?.meta?.mode === 'dm' && sn?.meta?.state === 'playing') return;
    this.diff = DIFFS[diff] ? diff : 'regular';
    const d = this.diffDef;
    this.active = true;
    this.wave = 0;
    this.won = false;
    this.objective = { kind: 'rest', t: 0, total: 0 };   // update() counts restT to the first squad
    this.restT = 25;                                       // GET READY: time to find cover
    this.hostiles.calmT = 0;
    this._readyShown = 0;
    this.game.combatMode = true;
    this.hostiles.diffMult = d.hp;
    this.hostiles.dmgMult = d.dmg;
    this.hostiles.clear();
    this.freezeZombies(true);
    // an allied fireteam deploys with you (green markers — team ID is instant)
    const p = this.game.playerPos;
    if (this.game.soldiers && !MP.inRoom()) {
      for (let i = 0; i < 2; i++) {
        const a = i * Math.PI + Math.random();
        this.game.soldiers.spawn(p.x + Math.cos(a) * 3, p.z + Math.sin(a) * 3, { follow: true })
          .catch?.(() => { /* soldier body failed; fight continues */ });
      }
    }
    this.game.drop?.start();      // parachute in (solo only)
    this.game.loot?.start();      // supply crates across the map
    this.game.storm?.start();
    this.game.relay?.start();     // plant/defend objective (zones with relay sites)
    this.hud.notify('SOLDIER COMBAT — ENEMY SQUADS IN THE SECTOR');
    this.hud.banner('warning', 'SOLDIER COMBAT', `DIFFICULTY ${d.label} — GET READY, FIND COVER (25s)`);
  }

  /** back to zombie mode / leaving the sector */
  stop() {
    if (!this.active) return;
    this.active = false;
    this.game.combatMode = false;
    this.game.storm?.stop();
    this.game.relay?.stop();
    this.game.loot?.stop();
    this.hostiles.clear();
    this.freezeZombies(false);
    this.hud.setBoss(null);
    this.waveUI.reset();
  }

  /* --------------------------------------------------------------- squads */
  _squadCount() {
    const d = this.diffDef;
    const [a, b] = d.squad;
    return Math.round((a + Math.random() * (b - a)) * Math.min(1.4, 1 + this.wave * 0.05) * d.size);
  }

  _rankFor() {
    const w = this.wave;
    if (w >= 8) return Math.random() < 0.5 ? 'veteran' : 'elite';
    if (w >= 5) return Math.random() < 0.5 ? 'regular' : 'veteran';
    if (w >= 3) return 'regular';
    return 'grunt';
  }

  /** spawn the next squad 40-70 m out on walkable ground */
  async _deploySquad() {
    const p = this.game.playerPos;
    const n = this._squadCount();
    let sx = p.x, sz = p.z;
    for (let tries = 0; tries < 14; tries++) {   // find a standable drop point
      const a = Math.random() * Math.PI * 2;
      const r = 42 + Math.random() * 26;
      const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      if (isWalkable(x, z)) { sx = x; sz = z; break; }
      if (tries === 13) { sx = x; sz = z; }      // last try: walkStep slides along walls anyway
    }
    const boss = this.objective?.kind === 'boss';
    this.hostiles.calmT = this.wave <= 1 ? 12 : 8;   // they take a moment to spot you: breathe, move, hide
    const squad = await this.hostiles.spawnSquad(n, sx, sz, this._rankFor(), { leader: this.wave >= 4 });
    if (boss) {
      const c = await this.hostiles.spawn(sx, sz, { rank: 'boss', force: true });
      if (c) squad.push(c);
    }
    this._lastAlive = this.hostiles.aliveCount();
    return squad;
  }

  _nextObjective() {
    this.wave++;
    const kind = this.wave === FINAL_WAVE ? 'boss'
      : (this.wave % 3 === 2 ? 'survive' : 'eliminate');
    this.objective = kind === 'survive'
      ? { kind, t: SURVIVE_SECS, total: SURVIVE_SECS }
      : { kind, t: 0, total: 0 };
    const n = this._squadCount();
    const texts = {
      eliminate: `${n} HOSTILES — ELIMINATE ALL`,
      survive: `HOLD OUT ${SURVIVE_SECS}s — SURVIVE THE ASSAULT`,
      boss: 'FIELD COMMANDER DEPLOYED — KILL HIM'
    };
    this.waveUI.event({ type: 'start', wave: this.wave, soldier: true, text: texts[kind] });
    if (kind === 'boss') { this.hud.notify('THE ENEMY COMMANDER IS ON THE FIELD'); this.audio.bossRoar?.(); }
    else if (kind === 'survive') this.hud.notify('SURVIVE — THE SQUAD WITHDRAWS WHEN THE CLOCK RUNS OUT');
    else this.hud.notify(`SQUAD ${this.wave} INBOUND — CHECK YOUR CORNERS`);
    this._deploySquad();
    // push the new objective into the co-op room right away
    this._netT = 0;
  }

  /* ------------------------------------------------------------- rewards */
  _onKill(s) {
    const pay = Math.round((s.rank === 'boss' ? 300 : 20 + (this.wave || 1) * 4) * this.diffDef.pay);
    this.hud.menus.addCredits?.(pay);
    this.hud.menus.addXp?.(12);
    this.game.kills++;
    this.hud.feed('ENEMY ' + (s.rank || 'regular').toUpperCase());
    if (s.rank === 'boss') {
      this.hud.setBoss(null);
      this.won = true;
      this.hud.banner('success', 'SECTOR SECURED', 'FIELD COMMANDER DOWN — +1000 CREDITS');
      this.hud.menus.addCredits?.(1000);
      this.hud.menus.addXp?.(500);
      this.game.missionsDone?.();
      this.objective = { kind: 'eliminate', t: 0, total: 0 };   // bodyguards remain
    }
  }

  /** squad cleared: resupply + breather, then the next one rolls in */
  _waveCleared() {
    const bonus = Math.round((80 + this.wave * 25) * this.diffDef.pay);
    this.hud.menus.addCredits?.(bonus);
    this.hud.menus.addXp?.(40 + this.wave * 8);
    this.game.weapon?.addAmmo(Math.min(90, 40 + this.wave * 6));
    this.game.health = Math.min(this.game.maxHealth, this.game.health + 20);
    this.hud.setHealth(this.game.health);
    this.audio.pickupBlip?.();
    this.waveUI.event({ type: 'clear', wave: this.wave, soldier: true, text: `+${bonus} CR · RESUPPLIED · NEXT SQUAD IN 12s` });
    this.objective = { kind: 'rest', t: 0, total: 0 };
    this.restT = 12;
    if (this.game.combatMode && this.game.zombieMgr) this.freezeZombies(true);
  }

  /* ----------------------------------------------------------- main loop */
  /** HUD counter writes only on change (no per-frame DOM churn) */
  _setCount(wave, left, state) {
    const key = `${wave}|${left}|${state}`;
    if (key !== this._lastCount) { this._lastCount = key; this.waveUI.setCount(wave, left, state, true); }
  }

  update(dt) {
    if (!this.active) return;

    /* ---- co-op: host streams the fight; clients mirror + forward hits ---- */
    if (MP.inRoom()) {
      if (MP.amHost()) {
        this._netT -= dt;
        if (this._netT <= 0) {
          this._netT = 1.2;
          MP.sendEvent('sstate', { w: this.wave, k: this.objective?.kind || '', s: this.hostiles.netSnapshot() })
            .catch(() => { /* room went away */ });
          this._drainRemotePlayers(dt);
        }
      }
    }

    if (this.game.dead) return;

    /* ---- objective state machine ---- */
    const kind = this.objective?.kind;
    if (kind === 'rest') {
      this.restT -= dt;
      if (this.wave === 0 && this.restT > 0 && this.restT < 11 && this._readyShown !== Math.ceil(this.restT)) {
        this._readyShown = Math.ceil(this.restT);
        if (this._readyShown === 10 || this._readyShown <= 5) this.hud.notify(`FIRST SQUAD IN ${this._readyShown}s — TAKE COVER`);
      }
      this._setCount(this.wave, 0, 'rest');
      if (this.restT <= 0) this._nextObjective();
    } else if (kind === 'survive') {
      this.objective.t -= dt;
      this._setCount(this.wave, this.hostiles.aliveCount(), 'live');
      if (this.objective.t <= 0) {
        // the squad breaks contact — withdraw with honours
        this.hostiles.clear();
        this._waveCleared();
        this.hud.notify('THE ENEMY SQUAD WITHDREW — OBJECTIVE COMPLETE');
      }
    } else if (kind === 'eliminate' || kind === 'boss') {
      this._pollT -= dt;
      if (this._pollT <= 0) {
        this._pollT = 0.8;
        const alive = this.hostiles.aliveCount();
        this._setCount(this.wave, alive, 'live');
        if (alive === 0 && this._lastAlive > 0) this._waveCleared();
        this._lastAlive = alive;
      }
    }
  }

  /** HOST: hostiles engage remote teammates too — same drain model as the
      zombie melee drain (hp is self-written by each client, host moderates). */
  _drainRemotePlayers() {
    const sn = window.__mp?.snapshot?.();
    if (!sn || sn.meta.state !== 'playing') return;
    for (const pl of sn.players) {
      if (pl.uid === sn.selfUid || !pl.alive || !pl.state) continue;
      const px = pl.state.x, pz = pl.state.z;
      let worst = null;
      for (const s of this.hostiles.squads) {
        if (s.state === 5) continue;   // dead
        const d = Math.hypot(s.pos.x - px, s.pos.z - pz);
        if (d < (s.detect || 30) && (!worst || d < worst.d)) worst = { s, d };
      }
      if (worst && worst.d < 34) {
        const dps = (worst.s.rank === 'boss' ? 9 : 5) * this.diffDef.dmg;
        MP.hostSetPlayer(pl.uid, { hp: Math.max(0, (pl.hp ?? 100) - dps) });
      }
    }
  }

  /** CLIENT: apply the host's squad stream (wired from main.js MP.onEvent). */
  applyNet(e) {
    if (!this.active && e?.s?.length) {
      // joined a room mid-fight: adopt the match silently
      this.active = true;
      this.netAdopted = true;
      this.game.combatMode = true;
      this.hostiles.setRemote(true);
      this.freezeZombies(true);
    }
    if (!this.active) return;
    if (Number.isFinite(e.w) && e.w > this.wave) {
      this.wave = e.w;
      this.waveUI.event({ type: 'start', wave: e.w, soldier: true,
        text: e.k === 'boss' ? 'FIELD COMMANDER DEPLOYED — KILL HIM'
          : e.k === 'survive' ? 'HOLD OUT — SURVIVE THE ASSAULT'
          : 'ENEMY SQUAD — ELIMINATE ALL' });
    }
    this.hostiles.applyNet(e.s);
  }

  /** CLIENT: forwarded shot at a squad member (host resolves the damage) */
  netShot(targetId, dmg) {
    const s = this.hostiles.squads.find((q) => q.id === targetId);
    if (!s || s.state === 5) return false;
    return this.hostiles.damage(s, Math.max(0, Math.min(200, dmg)), null);
  }
}
