/**
 * Call of Duty: Mobile style HUD icons.
 *  - button icons are exposed as CSS custom properties (--ic-lock, --ic-use ...) so the stylesheet can use them
 *  - weapon silhouettes (assault rifle, sniper, SMG, pistol, shotgun, RPG, knife) for the bottom weapon strip
 * Everything is inline SVG: no extra files to load.
 */

const line = (inner) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

export const BTN_ICONS = {
  lock: line('<path d="M8 15V8h7M25 8h7v7M32 25v7h-7M15 32H8v-7"/><circle cx="20" cy="20" r="3.4" fill="#fff" stroke="none"/>'),
  use: line('<path d="M14 21V10.5a2.5 2.5 0 015 0V18M19 17v-3.5a2.5 2.5 0 015 0V18M24 17.5v-1.5a2.5 2.5 0 015 0V25c0 6-4 10-10 10h-1.5c-4 0-6.500-1.500-8.500-5l-4-6.500a2.300 2.300 0 013.800-2.500L14 26"/>'),
  cam: line('<rect x="5" y="12" width="30" height="20" rx="3.500"/><path d="M14 12l2.500-4.500h7L26 12"/><circle cx="20" cy="22" r="5.500"/>'),
  gren: line('<rect x="16" y="5" width="8" height="5" rx="1.200"/><path d="M20 5V2.500M21.500 2.500h6"/><ellipse cx="20" cy="23" rx="9" ry="11.500"/><path d="M11.500 20.500h17M11.500 26h17" opacity=".6"/>'),
  med: line('<rect x="6.500" y="6.500" width="27" height="27" rx="5.500"/><path d="M20 12.500v15M12.500 20h15" stroke-width="3.200"/>'),
  shield: line('<path d="M20 4.500l12 4v9.500c0 8-5 13.500-12 17-7-3.500-12-9-12-17V8.500z"/><path d="M20 11v15" opacity=".55"/>'),
};

/** set --ic-<name> custom properties on <html> (called once by the HUD) */
export function installCodIcons() {
  const root = document.documentElement;
  for (const [k, svg] of Object.entries(BTN_ICONS)) {
    root.style.setProperty(`--ic-${k}`, `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`);
  }
}

/* ---- weapon silhouettes, viewBox 0 0 80 28, solid white ---- */
const W = (d) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 28" fill="#fff">${d}</svg>`;
export const WEAPON_SVG = {
  // assault rifle (AKM / AR-15)
  ar: W('<path d="M1 9.500h14l2-1.500h26v-2h8v2h2v2.500h14.500V9h4v6.500H72v1.500H57v-1.500H48v3.500h-3.500L41 16h-6.500l1.500 11h-6L28 16h-6l-3 8h-5.500l3-8.500H17V15L1 15.500z"/>'),
  // bolt-action sniper with scope
  sniper: W('<path d="M1 11h18l3-1.500h24v6H22l-3 2H8l-2 5H1z"/><rect x="26" y="4" width="16" height="4.500" rx="2"/><path d="M46 11h32v3H46z"/><path d="M62 14v3h2v-3z"/>'),
  // SMG: short body, long vertical magazine
  smg: W('<path d="M6 9h38l3-2h10v3h8v3H58v2h-8l-3 2h-6l2 9h-6l-2-9H21l-2 6h-5.500l3-6H6z"/><path d="M58 11h14v3H58z"/>'),
  // pistol
  pistol: W('<path d="M14 6h50v6.500H44l-2 4h-8l-1.500 10H24l2-10-4-0.500v-3.500H14z"/>'),
  // pump shotgun: long barrel, tube mag, wood stock
  shotgun: W('<path d="M1 10.500h12l3-2h18v3h44v3.500H34l-3 2H17l-3 6H7z"/><path d="M38 17.500h22v4H38z" opacity=".85"/>'),
  // RPG-7: tube + warhead cone
  rpg: W('<rect x="3" y="10" width="46" height="5.500" rx="2"/><path d="M49 8l14 4.500L49 17z"/><path d="M63 11h14l-1 3.500 1 3.500H63z" opacity=".9"/><path d="M26 15.500l-2 9h5l2-9z"/><path d="M12 15.500l-1 6h4l1-6z"/>'),
  // knife
  knife: W('<path d="M6 12.500l40-3.500 22 6-22 3.500z"/><rect x="2" y="11" width="14" height="6.500" rx="2" opacity=".85"/>'),
};

/** which silhouette for a CONFIG.weapons entry */
export function weaponKind(def) {
  if (!def) return 'ar';
  const f = `${def.proc || ''} ${def.file || ''}`.toLowerCase();
  if (f.includes('pistol')) return 'pistol';
  if (f.includes('smg')) return 'smg';
  if (f.includes('shotgun')) return 'shotgun';
  if (f.includes('rpg') || def.projectile) return 'rpg';
  if (f.includes('knife')) return 'knife';
  if (def.scope || f.includes('rifle.glb')) return 'sniper';
  return 'ar';
}

export function fireModeLabel(def) {
  if (!def) return '';
  if (def.projectile) return 'LAUNCHER';
  if (def.bolt) return 'BOLT';
  return def.auto ? 'AUTO' : 'SEMI';
}
