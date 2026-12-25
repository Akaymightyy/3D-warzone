/** Wave banner + "WAVE 3 · 7 LEFT" counter (two text nodes, no per-frame DOM work) */
export class WaveUI {
  constructor(hud) {
    const mk = (cls) => { const d = document.createElement('div'); d.className = cls; hud.el.hud.appendChild(d); return d; };
    this.banner = mk('wavebanner');
    this.count = mk('wavecount');
    this._t = 0;
  }
  event(e) {
    const L = e.soldier ? 'SQUAD' : 'WAVE';     // soldier combat reuses the same banner
    if (e.type === 'start') {
      this.show(`${L} ${e.wave}`, e.text || `${e.total} ZOMBIES${e.tanks ? ' · TANK INCOMING' : ''}`);
    } else if (e.type === 'clear') {
      this.show(`${L} ${e.wave} CLEARED`, e.text || '+AMMO  +HEALTH · NEXT WAVE IN 9s');
    }
  }
  show(a, b) {
    this.banner.innerHTML = `<b>${a}</b><i>${b}</i>`;
    this.banner.classList.add('show');
    clearTimeout(this._t);
    this._t = setTimeout(() => this.banner.classList.remove('show'), 3200);
  }
  setCount(wave, left, state, soldier) {
    const L = soldier ? 'SQUAD' : 'WAVE';
    this.count.textContent = wave ? (state === 'rest' && left === 0 ? `${L} ${wave} CLEARED`
      : `${L} ${wave} · ${left} ${soldier ? 'HOSTILES' : 'LEFT'}`) : '';
  }
  reset() { this.banner.classList.remove('show'); this.count.textContent = ''; }
}
