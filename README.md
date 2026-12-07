<div align="center">

# 🎱 Neon Pool

**A sunlit Wii Sports-inspired 3D 8-ball pool game with real cue-ball physics, expressive Mii characters, webcam & smartphone motion controls, and Lyria 3 audio.**

[![Three.js](https://img.shields.io/badge/Three.js-0.160-0284c7?style=for-the-badge&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![Vite](https://img.shields.io/badge/Vite-7-0f766e?style=for-the-badge&logo=vite&logoColor=white)](https://vitejs.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-3178c6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![GitHub Pages](https://img.shields.io/badge/GitHub%20Pages-Automated-22c55e?style=for-the-badge&logo=github&logoColor=white)](.github/workflows/deploy-pages.yml)

</div>

---

## ✨ Highlights

- **Bright Resort Billiards Lounge** — Play on a 9-foot tournament teal-baize table inside a sunlit coastal lounge with warm oak floors, brushed chrome pocket castings, ivory diamond rail sights, and glossy clearcoat pool balls.
- **Full 8-Ball Pool Ruleset** — Authentic WPA/APA 8-ball rules including kitchen break shots, open table group claiming (Solids `1–7` vs. Stripes `9–15`), turn continuation on legal pots, scratch/no-rail/wrong-ball fouls with full-table **Ball-in-Hand**, and standard 8-ball win/loss resolution.
- **Cue-Ball Spin & English** — Interactive cue-ball English selector lets you apply **Follow (Topspin)**, **Draw (Backspin)**, and **Left/Right English** with realistic rail deflection and cue-ball path control.
- **Adaptive Aim Guides** — Difficulty-tuned aiming assists:
  - **Casual AI**: Full cue line, ghost ball, object-ball trajectory, and cue deflection tangent.
  - **Pro AI**: Medium cue line, ghost ball, and short object-ball target indicator.
  - **1v1 Match**: Crisp competitive short cue line for head-to-head play.
- **Expressive 3D Mii Characters** — Animated 3D Mii avatars react to great shots, fouls, and rack victories, while automatically stepping out of your first-person cue-line POV so your sightline to the cue ball stays 100% clear.
- **Webcam & Pocket Cue Motion Controls** — Play with mouse/keyboard, track hand aiming & forward cue thrusts with **Webcam Cue** (MediaPipe Hands + Optical Flow), or scan the QR code to turn your smartphone into a motion-sensing **Pocket Cue** controller.
- **Lyria 3 Soundtrack & Billiards Acoustics** — Smoothly crossfading Lyria 3 music paired with procedural Web Audio cue strikes, ball-to-ball clacks, cushioned rail thuds, pocket drops, and crowd reactions.
- **Instant Replay & Multi-Angle Cameras** — Cycle between **Auto**, **Cue Aim**, **Lounge**, and **Top-Down** views (`C`), or trigger slow-motion **Instant Replay** (`R`) after big breaks and trick shots.

---

## 🎮 Controls

| Input | Action |
| :--- | :--- |
| **Drag Left / Right on Table** | Aim cue stick smoothly |
| **Pull Down on Table & Release** | Draw cue back and strike |
| **A / D** or **← / →** | Rotate aim (`Shift` for fine precision) |
| **Hold & Release Space** | Charge power gauge and strike |
| **Q / E** *(on Break)* | Slide cue ball laterally behind the headstring |
| **English Pad (Bottom Right)** | Drag red cue tip for Follow, Draw, or Left/Right spin (double-click or **Reset** to center) |
| **Click / Drag on Table** *(Ball-in-Hand)* | Position cue ball and click **Place Ball** (or press **Enter / Space**) |
| **C** | Cycle camera mode (`Auto` → `Cue Aim` → `Lounge` → `Top-Down`) |
| **R** | Toggle slow-motion Instant Replay |
| **Webcam Cue Button** | Move hand horizontally to aim, pull down to charge, thrust upward to shoot |
| **Pocket Cue Button** | Scan QR code on your phone to aim, set English, and thrust to strike with haptics |

---

## 🚀 Quick Start (Local Development)

### Prerequisites
- **Node.js 20+** (or **Bun**)

### Install & Run
```bash
npm install
npm run dev
```
Open **http://localhost:3000** in your browser.

### Production Build & Preview
```bash
npm run build
npm run preview
```
> The build script (`scripts/download-assets.mjs`) automatically fetches the static 3D Mii models, Lyria 3 music tracks, announcer clips, and MediaPipe Hands binaries into `public/assets/` before bundling with Vite.

---

## 🌐 GitHub Pages Deployment

This repository includes an automated GitHub Actions workflow at `.github/workflows/deploy-pages.yml` configured for subpath-safe static hosting (`base: './'`).

### Push & Enable GitHub Pages
1. Create a new repository on GitHub (for example, `neon-pool`).
2. Add your GitHub remote and push the `main` branch:
   ```bash
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git push -u origin main
   ```
3. In your GitHub repository, go to **Settings → Pages**.
4. Under **Build and deployment → Source**, select **GitHub Actions**.
5. The **Deploy Neon Pool to GitHub Pages** workflow will automatically build and publish your live game at:
   ```
   https://<your-username>.github.io/<your-repo>/
   ```

> **Note on Phone Controller / 1v1 Relay:** Static GitHub Pages hosts the complete single-player 3D game, Casual/Pro AI, Webcam Cue motion tracking, Lyria 3 music, and Instant Replay out of the box. Live QR **Pocket Cue** smartphone pairing and remote **1v1 Match** room relay require running the Vite dev/preview server (`npm run dev` or `npm run start`) with its built-in `/api/*` relay middleware.

---

## 🗂️ Project Structure

```text
├── .github/workflows/
│   └── deploy-pages.yml     # Automated GitHub Pages build & deployment
├── public/
│   ├── companion.html       # Smartphone Pocket Cue motion controller UI
│   ├── join.html            # Quick-join room landing page
│   └── .nojekyll            # Disables Jekyll processing on GitHub Pages
├── scripts/
│   └── download-assets.mjs  # Downloads Mii models, Lyria 3 audio, and MediaPipe assets
├── src/
│   ├── pool_physics.js      # 240 Hz 8-ball physics, spin/English, raycast aim preview, AI solver
│   ├── pool_scene.js        # Three.js resort lounge, 9-ft pool table, procedural clearcoat balls, VFX
│   ├── game_engine.js       # Match state machine, Mii choreography, POV occlusion, cameras, replay
│   ├── hud_ui.js            # Wii Sports Resort scoreboard, ball trays, English pad, modals
│   ├── motion_controls.js   # Webcam MediaPipe/Optical Flow & Pocket Cue phone relay
│   ├── audio_engine.js      # Lyria 3 soundtrack crossfader & Web Audio billiards SFX
│   ├── mii_avatars.js       # Crisp vector Mii portraits for HUD badges
│   ├── mii_facial_fx.js     # Mii facial expressions & reaction particles
│   └── mii_model_overhaul.js# Mii material & contact shadow enhancements
├── index.html               # Main application shell & HUD markup
├── styles.css               # Wii Sports Resort HUD & responsive styling
└── vite.config.ts           # Vite config + Pocket Cue / 1v1 room relay middleware
```

---

## 🛠️ Built With

- **[Three.js](https://threejs.org/)** — WebGL 3D billiards lounge, PMREM reflections, and custom procedural textures
- **[Vite](https://vitejs.dev/)** — Fast bundling, dev server, and local multiplayer/companion relay middleware
- **[MediaPipe Hands](https://developers.google.com/mediapipe)** — Real-time browser webcam hand tracking
- **Web Audio API + Lyria 3** — Dynamic soundtrack and physically inspired billiards acoustics
