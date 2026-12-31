/**
 * Cheap phone anti-aliasing (phone perf task 2).
 *
 * Phones boot WebGL without MSAA (tile GPUs give it back ~free, but we keep
 * the boot context untouched), so rooflines and fences jag hard at tier 1.
 * This module adds an FXAA full-screen pass — the official three.js order:
 * RenderPass (linear HDR into the composer target) -> OutputPass (ACES +
 * sRGB, matching renderer.toneMappingExposure) -> FXAA in sRGB space.
 *
 * Active ONLY on phones at GFX tier >= 1. AUTO drops to tier 0 when frames
 * sag, which also turns the composer off entirely — zero added cost.
 * Desktop keeps native MSAA and never enters the composer path.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';

import { PHONE } from './renderer.js';

export function createPostFX(renderer, scene, camera, quality) {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new OutputPass());
  const fxaa = new ShaderPass(FXAAShader);
  composer.addPass(fxaa);

  let enabled = false;
  let lastKey = '';
  let forceOff = false;   // QC/probe hook: compare AA on/off at identical dpr
  const _res = new THREE.Vector2();

  function update() {
    // cheap per-frame check: rebuild composer state only on real changes
    const on = !forceOff && PHONE && quality.current >= 1;
    const pr = renderer.getPixelRatio();
    const key = `${on}|${pr}|${window.innerWidth}x${window.innerHeight}`;
    if (key === lastKey) return;
    lastKey = key;
    enabled = on;
    if (!on) return;
    composer.setPixelRatio(pr);
    composer.setSize(window.innerWidth, window.innerHeight);
    _res.set(1 / (window.innerWidth * pr), 1 / (window.innerHeight * pr));
    fxaa.material.uniforms.resolution.value.copy(_res);
  }

  function render() {
    if (enabled) composer.render();
    else renderer.render(scene, camera);
  }

  function setForceOff(v) { forceOff = !!v; lastKey = ''; }

  return { update, render, setForceOff, get enabled() { return enabled; } };
}
