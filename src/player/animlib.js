/**
 * Baked animation library. `npm run bake-anims` (tools/bake) retargets the CC0 KinemIQ /
 * Human Soldier packs onto each game rig and writes public/anims/<rig>.json.
 * Here: load that JSON and turn it into THREE.AnimationClips for a cloned model.
 */
import * as THREE from 'three';

const cache = new Map();

/** @returns {Promise<{clips: Record<string, THREE.AnimationClip>, meta: Record<string, {loop:boolean, speed:number, dur:number}>} | null>} */
export function loadRigClips(rig) {
  if (cache.has(rig)) return cache.get(rig);
  const p = fetch(`/anims/${rig}.json`).then((r) => (r.ok ? r.json() : null)).then((j) => {
    if (!j) return null;
    const clips = {}, meta = {};
    for (const name in j.clips) {
      const c = j.clips[name];
      const times = new Float32Array(c.frames);
      for (let i = 0; i < c.frames; i++) times[i] = Math.min(c.dur, i / j.fps);
      const tracks = [];
      for (const bone in c.bones) tracks.push(new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, c.bones[bone]));
      tracks.push(new THREE.VectorKeyframeTrack(`${c.hipsName}.position`, times, c.hips));
      clips[name] = new THREE.AnimationClip(name, c.dur, tracks);
      meta[name] = { loop: !!c.loop, speed: c.speed || 0, dur: c.dur };
    }
    return { clips, meta };
  }).catch(() => null);
  cache.set(rig, p);
  return p;
}
