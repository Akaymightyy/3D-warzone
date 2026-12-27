# WARZONE_TOOLS_REPORT.md
**16-tool investigation for the Three.js / Vite Warzone project — verified 2026-12-27**

> Honesty statement: every tool below was **researched only** — live README / repository
> metadata / docs were read on 2026-12-27 (GitHub API + repository pages), but **none of
> the 16 tools was installed, run or benchmarked in this sandbox**. Any statement about
> real-world output quality is therefore extrapolated from documentation, not measured.
> The only asset work *actually tested* in this project so far is our own USDZ→GLB
> converter + the GLB inspector (`scripts/usdz_to_glb.py`, `scripts/inspect_glbs.py`,
> `scripts/qc_usdz_glb.mjs`) — custom scripts, not one of the 16 tools.
> Compatibility is never claimed just because a tool "has an API": each entry is graded
> against what THIS project actually needs (Three.js r170, Vite SPA, GLB pipeline,
> offline / free, no engine migration).

---

## 1. Compatibility classes used here

| Class | Meaning |
|---|---|
| **1 — directly compatible** | works with our GLB/Three.js pipeline as-is |
| **2 — useful as external asset producer** | runs outside the game; output (GLB / PNG / WAV) drops into `public/` or `assets-src/` |
| **3 — adaptable with real work** | usable only after building a bridge (script, retarget step, runtime port) |
| **4 — incompatible** | wrong engine / wrong format / cannot reach our pipeline |
| **5 — not worth it now** | possible in theory, but cost / hardware / risk outweighs value today |

---

## 2. The 16 tools (verified profiles)

### A. Animation / Blender

**① Gait Motion — `github.com/na-bey/gait-motion`**
- **What it does:** procedural walking/jogging/transition simulation on a 27-joint skeleton; exports **Blender-importable BVH** + CSV knee-angle/ground-contact reports.
- **Status:** 208 stars, 2 commits total, MIT. Research-grade, minimal maintenance.
- **Requirements:** Python 3.10, CPU only, no dependencies, fully offline, free.
- **Three.js relevance:** no direct export; BVH must be imported into Blender, retargeted onto our soldier rig, baked and exported GLB — a path we already operate (`tools/bake/`).
- **Warzone use:** a source of *clean locomotion curves* for zombie shamble / soldier march variants; retarget into `public/anims/*.json`.
- **Limits:** simplified simulation, no upper-body/arm work, no combat motions, no rig itself.
- **Class:** **3** — useful only as gait source inside our existing bake pipeline. *Researched, not tested.*

**② Scenario Blender Plugin — `github.com/scenario-labs/blender-plugin`**
- **What it does:** Blender 5.0+ extension for AI image/video/3D/PBR/audio generation inside Blender + a local MCP server for agents.
- **Status:** 2.1k stars, very active (v0.14.0, Dec 2026), GPL-3.0 (extension) / MIT (agent skills).
- **Requirements:** Blender **5.0+**, Scenario account, internet, **Creative Units (paid credits)** per generation.
- **Three.js relevance:** output images/PBR can land in the game, but the service is credit-metered.
- **Warzone use:** texture/HUD art generation — but our rules say **no paid services without owner approval**.
- **Class:** **5 (now)** — blocked on cost approval + Blender 5.0. *Researched, not tested.*

**③ Motion Lab — `patch.gg/blendi/motion-lab`**
- **What it does:** web-based motion lab: AI-video vs. rigged-character comparison, joint inspection, **video-to-rig mocap fitting tools (Python)**, 40 matched performances, 11 playable characters, exports **ordinary glTF/GLB** and ships **Three.js integration examples**.
- **Status:** free, MIT (+ LicenseRef-Patch), runs in a WebGL2 browser; Node 20+ to run from source.
- **Requirements:** desktop browser with MP4/H.264; no GPU needed to browse; fitting new video is a local Python job.
- **Three.js relevance:** **highest of all 16** — GLB + documented Three.js examples; clips are standard binary glTF.
- **Warzone use:** direct mocap source for soldier combat motion (aim, fire, reload-style upper-body work, lunges for zombies); import GLB → Blender retarget → bake into `public/anims/`.
- **Limits:** performances are a fixed library; fitting *new* video takes local GPU time and cleanup; no weapon props in hand unless retargeted carefully (hold-a-rifle poses must be re-posed in Blender).
- **Class:** **2** — external asset producer that fits our pipeline today. *Researched, not tested.*

**④ Conceptual Smooth Rigging — `github.com/gokayfem/conceptual-smooth-rigging`**
- **What it does:** a **workflow/skill document repo** (not a library): Blender rigging workflow, deformation checks, a worked orc parkour scene; designed to be pasted into an LLM agent that drives Blender.
- **Status:** 231 stars, pushed Dec 2026. **⚠ NO license file** — all rights reserved by default; only usable as *reference reading*, its text/code may not be copied into our repo.
- **Requirements:** Blender + an agent that writes Blender Python (pairs naturally with MCP-for-Blender).
- **Warzone use:** rig-repair / deformation-check checklists for our `buildSoldier` rigs.
- **Class:** **3 (reference only, licence caveat)**. *Researched, not tested.*

### B. AI game-development agents

**⑤ Claude Code Game Studios — `github.com/Donchitos/Claude-Code-Game-Studios`**
- **What it does:** 49 agents + 75 workflow skills that turn **Claude Code** into a game studio; brief → playable browser game (Web/Godot/Unity/UE5).
- **Status:** 44.7k stars, MIT, active.
- **Requirements:** Claude Code itself (its slash-command harness), Python, Chromium.
- **Three.js relevance:** none as a library — it is a *prompt harness* for a different agent product. It also generates **new** games, which is exactly what we must **not** do to Warzone (no rewrite).
- **Warzone use:** ideas for studio-style working rhythm only; Z.ai cannot run its command pack natively, and its sub-agent prompts would need re-authoring to be useful here.
- **Class:** **5** for this project. *Researched, not tested.*

**⑥ Godogen — `github.com/htdt/godogen`**
- **What it does:** two agent skills: **engine-guide** (choose engine — includes three.js — project sketches, headless capture) and **asset-gen** (images, sprites, textured 3D, rigged humanoids, SFX, voice via AI models).
- **Status:** 7.9k stars, MIT, active (Nov 2026).
- **Requirements:** Node.js; asset-gen needs **paid API keys** (OpenAI/xAI/Gemini) **or a local NVIDIA GPU** for the free models.
- **Three.js relevance:** engine-guide explicitly supports three.js; asset-gen outputs are engine-agnostic files.
- **Warzone use:** the *skill documents* are readable workflow recipes (free to read, MIT); the runnable parts are blocked on paid APIs/GPU approval.
- **Class:** **3** as reading material / future asset-gen helper, **5** for its paid paths today. *Researched, not tested.*

**⑦ godot-ai — `github.com/hi-godot/godot-ai`**
- **What it does:** production-grade **MCP server for the Godot editor** (build scenes, edit GDScript/C#, run tests from an AI client).
- **Status:** 4.4k stars, MIT, very active.
- **Requirements:** Godot 4.7+, uv, an MCP client.
- **Three.js relevance:** **none — Godot-only.** We are not migrating engines (standing rule).
- **Class:** **4 — incompatible.** Listed for completeness; do not adopt. *Researched, not tested.*

**⑧ OpenGame — `github.com/leigest519/OpenGame`**
- **What it does:** agentic framework that generates **complete new web games from a prompt** (GameCoder-27B LLM; canvas/Phaser/three.js targets), plus OpenGame-Bench evaluation.
- **Status:** 3.7k stars, Apache-2.0, active.
- **Requirements:** Node 20+; a specialized 27B code model (heavy local GPU or hosted inference).
- **Three.js relevance:** can *emit* three.js code, but for new games — not for surgically upgrading an existing 9k-line project.
- **Warzone use:** none that is safe. Risk profile = full-rewrite tooling, which our rules forbid.
- **Class:** **5 (effectively 4) for this project.** *Researched, not tested.*

### C. AI asset generation

**⑨ ComfyUI — `github.com/Comfy-Org/ComfyUI`**
- **What it does:** node-graph diffusion engine (SD/SDXL/Flux + 3D-texture and audio nodes); runs **fully offline** with `--offline`; supports Hunyuan3D/TRELLIS-style 3D + texture nodes.
- **Status:** 153k stars, GPL-3.0, extremely active, free (core).
- **Requirements:** Python 3.12+; as low as **4 GB VRAM + 8 GB RAM** with weight streaming (realistic quality needs ~6–8 GB); NVIDIA 20-series+ for CUDA builds. CPU mode possible but slow.
- **Three.js relevance:** output = PNG/JPG textures, HDRI skyboxes, UI art — drops straight into `public/` / `src/world/textures.js`.
- **Warzone use:** menu/loading-screen art, weapon-icon passes, environment texture variants, propaganda-poster props. **Does not solve animation.**
- **Class:** **2** — strong external asset producer if a GPU is available (owner must confirm hardware). *Researched, not tested.*

**⑩ MCP for Blender — `github.com/ahujasid/mcp-for-blender`**
- **What it does:** Blender addon (socket server) + MCP server so any MCP-capable AI client can drive Blender: create/modify objects, materials, execute Python, visual verification; asset generation bridges (Meshy/Hunyuan3D/Tripo…), Poly Haven/Sketchfab imports.
- **Status:** 41.8k stars, GPL-3.0, active (formerly `blender-mcp`).
- **Requirements:** Blender 3.0+, Python 3.10+, uv; an MCP-capable client on the **user's machine** — this sandbox has **no Blender and no MCP bridge installed**, so it cannot be demonstrated from here; Z.ai-side MCP availability must be confirmed by the owner before any claim.
- **Three.js relevance:** indirect but powerful — it automates the Blender half of our pipeline (rigging, retarget prep, pose fixes, GLB export), which feeds `tools/bake/` → `public/anims/*.json`.
- **Warzone use:** the most practical *animation-pipeline accelerator* of the 16 (AI-assisted retarget fixes, hold-pose shaping for rifle/shotgun/RPG/knife, batch GLB export sanity checks).
- **Class:** **3** — requires owner-side setup (Blender + MCP client) before any integration claim. *Researched, not tested; cannot be tested from this sandbox.*

**⑪ HY-World-2.0 — `github.com/Tencent-Hunyuan/HY-World-2.0`**
- **What it does:** world-model framework: text/image/video → navigable 3D scenes (3DGS, meshes, point clouds); 4-stage generation; Unity/Unreal/Isaac import notes.
- **Status:** 3k stars, pushed Aug 2026. **Custom Tencent license (NOASSERTION)** — read `License.txt` before any use.
- **Requirements:** CUDA 12.8, Python 3.11+, serious NVIDIA GPU (research-grade inference; not specified for ≤8 GB cards).
- **Three.js relevance:** no GLB-first export path documented; 3DGS output needs conversion and heavy cleanup before a Three.js r170 scene could use it.
- **Warzone use:** aspirational only; produces data that is expensive to clean into game-ready geometry.
- **Class:** **5** (and license-unverified → **do not ship anything from it** without legal review). *Researched, not tested.*

**⑫ Aseprite MCP — `github.com/diivi/aseprite-mcp`**
- **What it does:** MCP server exposing 145 tools over **Aseprite** for pixel-art sprites/animations.
- **Status:** 1.3k stars, MIT, active.
- **Requirements:** **Aseprite** (paid software, ~USD 20; free only if self-compiled from source), Python/uv, MCP client.
- **Three.js relevance:** 2D PNG/GIF out; no 3D/GLB. Our HUD is canvas-drawn vector style, not pixel art.
- **Warzone use:** marginal (retro-style icon pack if we ever pivot the HUD art style) — and it costs money (Aseprite).
- **Class:** **5.** *Researched, not tested.*

### D. AI / ML NPC intelligence

**⑬ LLMUnity — `github.com/undreamai/LLMUnity`**
- **What it does:** llama.cpp-based local LLM runtime **for Unity** (character chat + RAG), CPU/GPU, offline.
- **Status:** 1.8k stars, Apache-2.0, pushed Apr 2026.
- **Requirements:** Unity; 1–2B models for mobile.
- **Three.js relevance:** **none as shipped (Unity-specific).** The *approach* (local quantized GGUF) could be ported to a WebLLM side-channel later, but that is new engineering, not an integration.
- **Warzone use:** none now. Our combat AI is deterministic and fast — **an LLM must not replace it** (standing rule).
- **Class:** **4 — incompatible (Unity-only).** *Researched, not tested.*

**⑭ Unity ML-Agents — `github.com/Unity-Technologies/ml-agents`**
- **What it does:** deep-RL / imitation-learning toolkit; train agent behaviors in Unity environments.
- **Status:** 20k stars, **Apache-2.0** (LICENSE.md verified), Release 23 (Sep 2025), maintained.
- **Requirements:** Unity + Python training stack (GPU helps for training).
- **Three.js relevance:** none directly. A trained policy *could* be exported to ONNX and run in `onnxruntime-web` at runtime — a real but heavy research path (training env would have to be rebuilt to match our movement model).
- **Warzone use:** not now. Tactical AI improvements should stay deterministic (bandwidth/latency/mobile-safe, multiplayer-synced).
- **Class:** **4** (Unity-only as shipped; ONNX path = class 3 experiment, explicitly out of scope until the deterministic AI plateaus). *Researched, not tested.*

### E. AI audio

**⑮ Chatterbox — `github.com/resemble-ai/chatterbox`**
- **What it does:** open-source SoTA **TTS + voice conversion** (0.5B Llama backbone), emotion/exaggeration control, reference-audio voice cloning.
- **Status:** 29.3k stars, **MIT**, weights on HuggingFace. **⚠ Upstream README states that as of August 2026 Chatterbox is retired research, no longer maintained by Resemble AI** — the MIT code/weights remain frozen and usable offline.
- **Requirements:** Python 3.11 + PyTorch; ~1.5–4 GB VRAM with bf16/CPU-offload tricks, comfortable at 4–6 GB; CPU inference possible but slow.
- **Three.js relevance:** irrelevant (offline file producer) — output WAV/MP3 files are dropped into the game and played by `src/core/audio.js` buffers. **Zero runtime API calls**, which satisfies the no-runtime-AI-dependency rule.
- **Warzone use:** squad radio chatter, mission briefings, enemy call-outs, zombie-boss roars-as-speech — generated once, committed as audio files.
- **Class:** **2** — best audio pick of the 16, with the caveat "retired upstream; treat as frozen tool". *Researched, not tested (needs owner GPU).*

**⑯ HunyuanVideo-Foley — `github.com/Tencent-Hunyuan/HunyuanVideo-Foley`**
- **What it does:** video→**foley sound effects** (48 kHz) synchronized to visuals; XL/XXL models with offload support.
- **Status:** open weights + inference code (XL Sep 2025). **Custom Tencent license (LICENSE.txt — not OSI-standard); read before use.**
- **Requirements:** CUDA 11.8/12.4, Linux-first, **8–20 GB VRAM** (XL with offload = 8 GB), Python 3.8+.
- **Three.js relevance:** offline WAV producer only.
- **Warzone use:** could author gunshots/door/footstep-on-metal layers from short reference clips — but the workflow (make a video for every sound) is clunky vs. recording/synthesizing; heavy GPU.
- **Class:** **3** — plausible later-stage tool if a ≥8 GB GPU is available and the license is cleared. *Researched, not tested.*

---

## 3. Compatibility matrix

| # | Tool | Main purpose | Three.js compatibility | Practical Warzone use | Cost | Hardware | Recommendation |
|---|---|---|---|---|---|---|---|
| 3 | **Motion Lab** | video→rig mocap, GLB out | **Class 1–2** (GLB + Three.js examples) | mocap source for soldier/zombie motion | free (MIT) | browser + local Python for fitting | **Adopt first** (asset producer) |
| 10 | **MCP for Blender** | AI drives Blender | **Class 3** (Blender-side bridge) | AI-assisted rig/retarget/bake acceleration | free (GPL-3.0) | any PC w/ Blender; MCP client owner-side | **Adopt second** (owner-side setup) |
| 15 | **Chatterbox** | TTS + voice conversion | **Class 2** (offline WAV files) | radio chatter, briefings, call-outs | free (MIT, retired upstream) | ~4–6 GB VRAM GPU (or CPU, slow) | **Adopt third** (audio files) |
| 9 | **ComfyUI** | diffusion image/texture engine | **Class 2** (PNG/HDRI out) | menus, HUD art, texture variants | free (GPL-3.0) | 4–8 GB VRAM NVIDIA | **Adopt fourth** (art) |
| 1 | **Gait Motion** | procedural gait → BVH | **Class 3** (BVH→Blender→GLB) | zombie shamble / march variants | free (MIT) | CPU only | Keep as gait source |
| 4 | **Conceptual Smooth Rigging** | rig workflow skill doc | **Class 3** (reference only) | rig-deformation checklists | free but **no license** | — | Reference-only; do not copy code |
| 16 | **HunyuanVideo-Foley** | video→foley SFX | **Class 3** (WAV files) | layered combat SFX | free, **custom license** | 8–20 GB VRAM | Later, license + GPU permitting |
| 6 | **Godogen** | agent skills (engine-guide, asset-gen) | **Class 3** (skills readable; three.js listed) | workflow recipes; asset-gen needs GPU/API | free docs; paid APIs for asset-gen | NVIDIA GPU for local free path | Read; no adoption yet |
| 2 | **Scenario Blender Plugin** | AI gen inside Blender | Class 3 (output files) | texture/PBR gen | **paid credits** | Blender 5.0+ | **Not without owner approval of spend** |
| 12 | **Aseprite MCP** | pixel-art sprites | Class 5 (2D only) | none today | **Aseprite paid** | any | Skip |
| 11 | **HY-World-2.0** | world-model 3D scenes | Class 5 (3DGS, no GLB path) | none practical now | free, **custom license** | big CUDA 12.8 GPU | Skip for now |
| 5 | **Claude Code Game Studios** | Claude Code studio harness | Class 5 (prompt pack) | none (new-game tool) | free (MIT) | Claude Code | Skip (wrong agent product + rewrite risk) |
| 8 | **OpenGame** | prompt→new web game | Class 5 | none (rewrite risk) | free (Apache-2.0) | 27B model GPU/hosted | Skip |
| 7 | **godot-ai** | Godot MCP | **Class 4** | — | free | Godot 4.7+ | Skip (engine mismatch) |
| 13 | **LLMUnity** | Unity LLM runtime | **Class 4** | — | free | — | Skip (engine mismatch) |
| 14 | **Unity ML-Agents** | Unity RL training | **Class 4** (ONNX port = research) | — | free | training GPU | Skip now; revisit only if tactical AI plateaus |

**Score: 1× class-1/2 tool (Motion Lab), 3× class-2 tools (MCP-for-Blender border 2/3, Chatterbox, ComfyUI), 4× class-3, 1× class-4 engine-mismatch family (godot-ai, LLMUnity, ML-Agents), 7× class-5.**

---

## 4. Best tools per requested category

| Category | Best tool(s) | Why (honest) |
|---|---|---|
| **Realistic soldier animations** | **Motion Lab** (mocap source) + **MCP for Blender** (retarget/pose fixes) | Motion Lab exports GLB and ships Three.js examples; our `tools/bake/` retargets onto `buildSoldier` rigs. No single tool does it end-to-end; this pair does. |
| **Pistol / shotgun / rifle / RPG / knife weapon anims** | **MCP for Blender** + hand-keyed Blender work in our existing bake pipeline | No AI tool generates weapon-specific hold/fire/pump/reload motion reliably; upper-body mocap can be adapted, but pump-action & shell-by-shell reloads must be authored. The existing arm-clip blending (`actoranim.js`, `procguns.js`) is where clips land. |
| **Zombie animations** | **Gait Motion** (shamble BVH) + **Motion Lab** (aggressive/lunge performances) + Blender polish | Gait Motion gives clean locomotion curves for free; Motion Lab supplies human aggressive motion to retarget; death/crawl/hit-react still need authoring. |
| **Blender character rigging & mocap** | **MCP for Blender** (+ **Conceptual Smooth Rigging** as a licence-clean *reference read*) | MCP-for-Blender is the only general AI→Blender bridge of the 16; CSR's checklists are useful but unlicensed — read, don't copy. |
| **New realistic combat environments** | **None of the 16 is production-ready.** Practical path stays: curated GLB libraries + **ComfyUI** textures/HDRI + our procedural world system | HY-World-2.0 outputs 3DGS/research data, custom license, heavy GPU — not game-ready. This is the honest answer, not a tool plug. |
| **NPC intelligence** | **None.** Keep and extend the deterministic tactical AI (`hostiles.js`) | The 16 contain no runtime combat-AI fit for Three.js multiplayer; ML/LLM options are Unity-bound or would violate the perf/predictability rules. |
| **Radio communication & combat sound** | **Chatterbox** (voice) then **HunyuanVideo-Foley** (SFX layers, if GPU allows) | Both produce offline files that `src/core/audio.js` plays with distance/pan already implemented; no runtime API. Chatterbox is MIT but retired upstream — freeze a local copy. |

---

## 5. Researched vs. tested — the honest ledger

| Item | Researched | Tested in engine |
|---|---|---|
| All 16 tools above | ✅ 2026-12-27 (README/docs/API metadata) | ❌ none installed/run |
| USDZ→GLB conversion (custom scripts, not a listed tool) | ✅ | ✅ `qc_usdz_glb.mjs` ALL PASS in three r170 |
| 6 uploaded GLBs inspection | ✅ | ✅ `scripts/inspect_glbs.py` (report in `ASSETS.md` / upload README) |
| Bake pipeline (BVH/FBX→GLB retarget, `tools/bake/`) | ✅ | ✅ used for the shipped soldier clips |

**Rule going forward:** no tool is "adopted" until it has been run once here or owner-side and its output has passed a `qc_*` probe.

## 6. Z.AI constraints (owner-relevant)

- Claude-Code-specific packs (⑤) cannot run natively under Z.ai; their *workflow text* could be re-authored as Z.ai instructions — not worth it for Warzone.
- MCP tools (⑩⑫⑦) need an MCP client + the host app installed **on the owner's machine**; this sandbox cannot host Blender/Aseprite/Godot, so nothing MCP-based was demonstrated. Z.ai-side MCP support must be confirmed by the owner before recommending any MCP wiring.
- Nothing in the 16 requires Z.ai to change: the recommended path (Motion Lab + Blender + bake) is plain-file tooling the owner can run locally, with Z.ai writing the automation scripts.

## 7. What "tested" will mean next stage (on approval)

1. Motion Lab: download 2–3 GLB performances → `tools/bake/` retarget → `qc_anim_*` probes on a test soldier.
2. MCP-for-Blender: owner installs Blender addon + MCP client → scripted retarget-fix session; outputs validated by `qc_anim_unit*.mjs`.
3. Chatterbox: generate 5 radio lines on the owner's GPU (or a free host if owner approves) → commit WAVs → `qc_audio6.mjs` extended with a file-playback check.
