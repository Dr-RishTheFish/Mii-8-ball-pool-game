import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { TABLE_SPEC, POCKETS } from './pool_physics.js';

export const BALL_COLORS = Object.freeze({
  0: '#fbf8f0',
  1: '#f5c518',
  2: '#1b57d6',
  3: '#dc2626',
  4: '#6e28c4',
  5: '#f56918',
  6: '#148640',
  7: '#8b1e24',
  8: '#15171c',
  9: '#f5c518',
  10: '#1b57d6',
  11: '#dc2626',
  12: '#6e28c4',
  13: '#f56918',
  14: '#148640',
  15: '#8b1e24',
});

export function detectSoftwareWebGL() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function createRadialShadowTexture(innerAlpha = 0.68) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  g.addColorStop(0, `rgba(4, 18, 16, ${innerAlpha})`);
  g.addColorStop(0.52, `rgba(4, 18, 16, ${innerAlpha * 0.45})`);
  g.addColorStop(1, 'rgba(4, 18, 16, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createResortSkyTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, '#1e7be0');
  grad.addColorStop(0.32, '#53b0ff');
  grad.addColorStop(0.52, '#a7e0ff');
  grad.addColorStop(0.58, '#dcf5ff');
  grad.addColorStop(0.61, '#2695c8');
  grad.addColorStop(0.74, '#1875a8');
  grad.addColorStop(1.0, '#0f507a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 512);

  // Soft Wii Sports Resort clouds
  const clouds = [
    [130, 168, 95, 34], [195, 158, 110, 42], [260, 172, 82, 30],
    [470, 148, 125, 44], [550, 142, 130, 48], [625, 158, 95, 34],
    [820, 164, 115, 40], [895, 154, 125, 46], [965, 170, 90, 32],
  ];
  for (const [cx, cy, rx, ry] of clouds) {
    const cg = ctx.createRadialGradient(cx, cy - ry * 0.18, rx * 0.1, cx, cy, rx);
    cg.addColorStop(0, 'rgba(255, 255, 255, 0.94)');
    cg.addColorStop(0.62, 'rgba(244, 252, 255, 0.52)');
    cg.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sunlit coastal island silhouettes on horizon
  ctx.fillStyle = '#48a468';
  ctx.beginPath();
  ctx.moveTo(80, 306);
  ctx.quadraticCurveTo(185, 268, 290, 306);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#5bb578';
  ctx.beginPath();
  ctx.moveTo(640, 306);
  ctx.quadraticCurveTo(750, 260, 880, 306);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFeltTexture(maxAnisotropy = 8) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 2048;
  const ctx = c.getContext('2d');

  // Rich bright tournament resort teal-cyan baize gradient
  const grad = ctx.createRadialGradient(512, 1024, 140, 512, 1024, 1180);
  grad.addColorStop(0, '#1aa79b');
  grad.addColorStop(0.62, '#128e84');
  grad.addColorStop(1, '#0c6f68');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 2048);

  // Subtle woven baize cloth grain
  ctx.fillStyle = 'rgba(255, 255, 255, 0.028)';
  for (let y = 0; y < 2048; y += 4) {
    ctx.fillRect(0, y, 1024, 1);
  }
  ctx.fillStyle = 'rgba(0, 20, 22, 0.032)';
  for (let x = 0; x < 1024; x += 6) {
    ctx.fillRect(x, 0, 1, 2048);
  }

  // Crisp subtle center court watermark emblem ("Neon Pool")
  ctx.save();
  ctx.translate(512, 1024);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(0, 0, 165, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 145, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.13)';
  ctx.font = 'italic 900 58px "Trebuchet MS", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('NEON', 0, -24);
  ctx.fillText('POOL', 0, 32);
  ctx.restore();

  // Headstring (baulk) line at Z = +0.72 -> 75% down from top (-1.44 to +1.44)
  const headY = Math.round(2048 * 0.75);
  ctx.strokeStyle = 'rgba(235, 252, 255, 0.42)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(30, headY);
  ctx.lineTo(994, headY);
  ctx.stroke();

  // Head spot & Foot spot markers
  const footY = Math.round(2048 * 0.25);
  for (const sy of [footY, headY]) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
    ctx.beginPath();
    ctx.arc(512, sy, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0d5e58';
    ctx.beginPath();
    ctx.arc(512, sy, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createWoodTexture(baseHex = '#a86c3b', darkHex = '#7c4a21', maxAnisotropy = 8) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 95; i++) {
    const y = (i / 95) * 512;
    ctx.strokeStyle = i % 3 === 0 ? darkHex : 'rgba(255, 224, 185, 0.14)';
    ctx.globalAlpha = 0.18 + (i % 5) * 0.04;
    ctx.lineWidth = 1.5 + (i % 4);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(170, y + Math.sin(i) * 8, 340, y - Math.cos(i) * 8, 512, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createFloorPlankTexture(maxAnisotropy = 8) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#d9bc92';
  ctx.fillRect(0, 0, 512, 512);

  const plankH = 64;
  for (let row = 0; row < 8; row++) {
    const y = row * plankH;
    const tone = row % 2 === 0 ? '#dec298' : '#d2b285';
    ctx.fillStyle = tone;
    ctx.fillRect(0, y, 512, plankH - 2);
    ctx.fillStyle = 'rgba(120, 82, 42, 0.16)';
    for (let g = 0; g < 6; g++) {
      ctx.fillRect(0, y + g * 10 + 3, 512, 1.5);
    }
    ctx.fillStyle = 'rgba(92, 60, 28, 0.34)';
    ctx.fillRect(0, y + plankH - 2, 512, 2);
    const seamX = ((row * 173) % 420) + 40;
    ctx.fillRect(seamX, y, 2, plankH);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 7);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createPoolBallTexture(id, maxAnisotropy = 8) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d');
  const ivory = '#fbf8ef';

  if (id === 0) {
    // Pro-Cup Cue Ball with 6 red alignment dots so spin & roll are visibly legible
    ctx.fillStyle = ivory;
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = '#e52521';
    const dots = [
      [128, 128], [256, 128], [384, 128], [0, 128], [512, 128],
      [256, 26], [256, 230],
    ];
    for (const [dx, dy] of dots) {
      ctx.beginPath();
      ctx.arc(dx, dy, 13, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    const color = BALL_COLORS[id] || '#25a8f5';
    const isStripe = id >= 9;
    if (isStripe) {
      ctx.fillStyle = ivory;
      ctx.fillRect(0, 0, 512, 256);
      ctx.fillStyle = color;
      ctx.fillRect(0, 62, 512, 132);
      // Crisp hairline edges on stripe band
      ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
      ctx.fillRect(0, 61, 512, 2);
      ctx.fillRect(0, 193, 512, 2);
    } else {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 512, 256);
    }

    // Two opposite number medallions on equator
    for (const cx of [128, 384]) {
      ctx.fillStyle = ivory;
      ctx.beginPath();
      ctx.arc(cx, 128, 42, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.16)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = '#111418';
      ctx.font = '900 44px "Trebuchet MS", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(id), cx, 129);

      if (id === 6 || id === 9) {
        ctx.fillRect(cx - 14, 152, 28, 4);
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createPoolCueStick(team = 'player') {
  const group = new THREE.Group();
  group.name = `PoolCue_${team}`;

  const accentHex = team === 'player' ? 0xe83b28 : 0x2563eb;
  const shaftMat = new THREE.MeshStandardMaterial({ color: 0xf2d9b1, roughness: 0.32, metalness: 0.04 });
  const ferruleMat = new THREE.MeshStandardMaterial({ color: 0xfaf8f2, roughness: 0.22, metalness: 0.05 });
  const tipMat = new THREE.MeshStandardMaterial({ color: 0x2484d6, roughness: 0.85, metalness: 0.02 });
  const collarMat = new THREE.MeshStandardMaterial({ color: 0xdbe5f0, roughness: 0.18, metalness: 0.88 });
  const wrapMat = new THREE.MeshStandardMaterial({ color: 0x1e2530, roughness: 0.52, metalness: 0.08 });
  const accentMat = new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.24, metalness: 0.25 });
  const bumperMat = new THREE.MeshStandardMaterial({ color: 0x11151a, roughness: 0.78, metalness: 0.05 });

  // Cue extends along -Z starting from tip at z = 0 back to butt at z = +1.46
  // Note: local tip sits at (0, 0, 0), handle extends along +Z so placing cue at cueBall and looking along aim makes +Z point behind the shooter!
  const addPart = (geo, mat, zCenter) => {
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = Math.PI / 2;
    m.position.z = zCenter;
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  // 1. Blue chalked leather tip
  addPart(new THREE.CylinderGeometry(0.0062, 0.0066, 0.014, 14), tipMat, 0.007);
  // 2. Ivory ferrule
  addPart(new THREE.CylinderGeometry(0.0066, 0.0072, 0.032, 14), ferruleMat, 0.030);
  // 3. Tapered maple shaft
  addPart(new THREE.CylinderGeometry(0.0072, 0.0112, 0.68, 16), shaftMat, 0.386);
  // 4. Brushed chrome joint collar
  addPart(new THREE.CylinderGeometry(0.0114, 0.0118, 0.038, 16), collarMat, 0.745);
  // 5. Team accent forearm stripe
  addPart(new THREE.CylinderGeometry(0.0118, 0.0132, 0.18, 16), accentMat, 0.854);
  // 6. Textured grip wrap
  addPart(new THREE.CylinderGeometry(0.0132, 0.0154, 0.38, 16), wrapMat, 1.134);
  // 7. Team butt accent + rubber bumper
  addPart(new THREE.CylinderGeometry(0.0154, 0.0162, 0.11, 16), accentMat, 1.379);
  addPart(new THREE.CylinderGeometry(0.0158, 0.0142, 0.028, 16), bumperMat, 1.448);

  return group;
}

export class PoolSceneBuilder {
  constructor(renderer, scene, isSoftwareGl = false) {
    this.renderer = renderer;
    this.scene = scene;
    this.isSoftwareGl = isSoftwareGl;
    this.maxAnisotropy = renderer.capabilities?.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 8;

    this.ballMeshes = [];
    this.ballShadows = [];
    this.aimGuideGroup = new THREE.Group();
    this.cueStickGroup = new THREE.Group();
    this.placementRing = null;
    this.kitchenHighlight = null;

    // VFX particle pools
    this.chalkParticles = [];
    this.impactRings = [];
    this.pocketStars = [];
    this.ballTrailPoints = [];
    this.ballTrailLine = null;
    this.palmCrowns = [];

    this._setupEnvironmentAndLighting();
    this._buildResortLounge();
    this._buildPoolTable();
    this._buildPoolBalls();
    this._buildAimGuidesAndCue();
    this._buildVfxPools();
  }

  _setupEnvironmentAndLighting() {
    // Studio RoomEnvironment for glossy clearcoat pool balls & chrome pocket castings
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.scene.background = new THREE.Color(0x7ac5ff);
    this.scene.fog = new THREE.FogExp2(0xb8e4ff, 0.014);

    // Resort Sky Dome
    const skyGeo = new THREE.SphereGeometry(68, 32, 20);
    const skyMat = new THREE.MeshBasicMaterial({
      map: createResortSkyTexture(),
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.skyDome);

    // 3-Point Warm/Cool Resort Lighting Rig
    const hemi = new THREE.HemisphereLight(0xd9f2ff, 0xc9a97e, 1.05);
    hemi.position.set(0, 12, 0);
    this.scene.add(hemi);

    // Warm sunlit key light through resort terrace windows
    const sunKey = new THREE.DirectionalLight(0xfff5e0, 1.85);
    sunKey.position.set(4.8, 7.6, 4.2);
    if (!this.isSoftwareGl) {
      sunKey.castShadow = true;
      sunKey.shadow.mapSize.set(2048, 2048);
      sunKey.shadow.camera.near = 1.0;
      sunKey.shadow.camera.far = 22;
      const b = 3.8;
      sunKey.shadow.camera.left = -b;
      sunKey.shadow.camera.right = b;
      sunKey.shadow.camera.top = b;
      sunKey.shadow.camera.bottom = -b;
      sunKey.shadow.bias = -0.0004;
      sunKey.shadow.normalBias = 0.015;
    }
    this.scene.add(sunKey);

    // Crisp overhead billiard canopy downlight (keeps felt glowing cleanly)
    const tableLamp = new THREE.PointLight(0xfffaf0, 1.55, 8.5, 1.4);
    tableLamp.position.set(0, 2.55, 0);
    this.scene.add(tableLamp);

    // Cool coastal rim fill light
    const rim = new THREE.DirectionalLight(0x9bd7ff, 0.65);
    rim.position.set(-5.0, 4.5, -4.8);
    this.scene.add(rim);
  }

  _buildResortLounge() {
    const lounge = new THREE.Group();
    lounge.name = 'ResortBilliardsLounge';

    // 1. Warm honey-oak hardwood terrace lounge floor
    const floorTex = createFloorPlankTexture(this.maxAnisotropy);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.42,
      metalness: 0.04,
    });
    const floor = new THREE.Mesh(new THREE.BoxGeometry(13.5, 0.2, 14.5), floorMat);
    floor.position.set(0, -0.1, 0);
    floor.receiveShadow = true;
    lounge.add(floor);

    // Soft bright woven area rug beneath the pool table (offset +0.008 on Y so zero Z-fighting)
    const rugMat = new THREE.MeshStandardMaterial({ color: 0xeaf4f8, roughness: 0.92, metalness: 0.0 });
    const rugTrimMat = new THREE.MeshStandardMaterial({ color: 0x25a8f5, roughness: 0.78, metalness: 0.02 });
    const rug = new THREE.Mesh(new THREE.BoxGeometry(3.55, 0.012, 4.85), rugMat);
    rug.position.set(0, 0.006, 0);
    rug.receiveShadow = true;
    lounge.add(rug);
    const rugBorder = new THREE.Mesh(new THREE.BoxGeometry(3.68, 0.008, 4.98), rugTrimMat);
    rugBorder.position.set(0, 0.004, 0);
    rugBorder.receiveShadow = true;
    lounge.add(rugBorder);

    // 2. Resort pavilion architectural columns & sunlit white beams (open airy coastal walls!)
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 0.45, metalness: 0.05 });
    const cyanTrimMat = new THREE.MeshStandardMaterial({ color: 0x1ea4f0, roughness: 0.32, metalness: 0.15 });
    const railWoodMat = new THREE.MeshStandardMaterial({
      map: createWoodTexture('#b67d48', '#8c5a2c', this.maxAnisotropy),
      roughness: 0.38,
      metalness: 0.05,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xdaf4ff,
      roughness: 0.1,
      metalness: 0.1,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });

    const colPositions = [
      [-6.2, -6.5], [0, -6.5], [6.2, -6.5],
      [-6.2, 0], [6.2, 0],
      [-6.2, 6.5], [0, 6.5], [6.2, 6.5],
    ];
    for (const [cx, cz] of colPositions) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.42, 4.4, 0.42), pillarMat);
      col.position.set(cx, 2.2, cz);
      col.receiveShadow = true;
      lounge.add(col);
      const collar = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.18, 0.48), cyanTrimMat);
      collar.position.set(cx, 3.85, cz);
      lounge.add(collar);
    }

    // Perimeter low resort terrace knee-walls & panoramic coastal glass railings
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(12.8, 0.95, 0.24), pillarMat);
    backWall.position.set(0, 0.475, -6.5);
    lounge.add(backWall);
    const backGlass = new THREE.Mesh(new THREE.BoxGeometry(12.2, 2.9, 0.05), glassMat);
    backGlass.position.set(0, 2.4, -6.5);
    lounge.add(backGlass);

    for (const side of [-1, 1]) {
      const lowWall = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.95, 13.0), pillarMat);
      lowWall.position.set(side * 6.2, 0.475, 0);
      lounge.add(lowWall);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 13.1), railWoodMat);
      cap.position.set(side * 6.2, 0.98, 0);
      lounge.add(cap);
      const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.9, 12.6), glassMat);
      sideGlass.position.set(side * 6.2, 2.4, 0);
      lounge.add(sideGlass);
    }

    // Overhead airy resort rafters & cyan roof beams
    const headerF = new THREE.Mesh(new THREE.BoxGeometry(12.9, 0.34, 0.42), pillarMat);
    headerF.position.set(0, 4.3, -6.5);
    lounge.add(headerF);
    const headerB = new THREE.Mesh(new THREE.BoxGeometry(12.9, 0.34, 0.42), pillarMat);
    headerB.position.set(0, 4.3, 6.5);
    lounge.add(headerB);
    for (const zBeam of [-3.2, 0, 3.2]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(12.6, 0.22, 0.24), railWoodMat);
      beam.position.set(0, 4.25, zBeam);
      lounge.add(beam);
    }

    // 3. Overhead Sleek Wii-Resort Billiard Canopy Lamp suspended above the pool table
    const canopy = new THREE.Group();
    canopy.position.set(0, 2.75, 0);
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2eaf2, roughness: 0.16, metalness: 0.9 });
    const glowMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff8e6,
      emissiveIntensity: 1.35,
      roughness: 0.2,
    });
    for (const rodZ of [-0.62, 0.62]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.5, 12), chromeMat);
      rod.position.set(0, 0.78, rodZ);
      canopy.add(rod);
    }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 1.75), chromeMat);
    bar.position.set(0, 0.12, 0);
    canopy.add(bar);
    for (const shadeZ of [-0.62, 0, 0.62]) {
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.22, 24, 1, true), cyanTrimMat);
      shade.material = cyanTrimMat.clone();
      shade.material.side = THREE.DoubleSide;
      shade.position.set(0, 0, shadeZ);
      canopy.add(shade);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), glowMat);
      bulb.position.set(0, -0.04, shadeZ);
      canopy.add(bulb);
    }
    lounge.add(canopy);

    // 4. Lounge Wall Cue Rack & Club Scoreboard Sign on left side
    const rack = new THREE.Group();
    rack.position.set(-5.85, 1.35, -1.8);
    rack.rotation.y = Math.PI / 2;
    const rackBack = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.5, 0.08), railWoodMat);
    rack.add(rackBack);
    for (let i = 0; i < 5; i++) {
      const cx = -0.48 + i * 0.24;
      const cueMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.008, 0.015, 1.36, 10),
        new THREE.MeshStandardMaterial({ color: i % 2 === 0 ? 0xf2d9b1 : 0x38bdf8, roughness: 0.3 })
      );
      cueMesh.position.set(cx, 0, 0.08);
      rack.add(cueMesh);
    }
    lounge.add(rack);

    // 5. Resort Outdoor Palm Trees visible outside the sunlit glass terrace
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x9b6b43, roughness: 0.85 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3cb84c, roughness: 0.52, side: THREE.DoubleSide });
    const palmSpots = [[-8.4, -8.5], [8.2, -8.8], [-9.2, -2.5], [9.0, 2.2], [-4.0, -9.8], [4.4, -9.5]];
    for (const [px, pz] of palmSpots) {
      const palm = new THREE.Group();
      palm.position.set(px, -0.2, pz);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 5.2, 10), trunkMat);
      trunk.position.y = 2.6;
      trunk.rotation.z = px < 0 ? -0.1 : 0.1;
      palm.add(trunk);
      const crown = new THREE.Group();
      crown.position.set(px < 0 ? 0.24 : -0.24, 5.15, 0);
      for (let f = 0; f < 6; f++) {
        const ang = (f / 6) * Math.PI * 2;
        const frond = new THREE.Mesh(new THREE.ConeGeometry(0.32, 2.1, 5), leafMat);
        frond.scale.set(1, 1, 0.22);
        frond.rotation.z = Math.PI * 0.38;
        frond.rotation.y = ang;
        frond.position.set(Math.cos(ang) * 0.85, -0.15, Math.sin(ang) * 0.85);
        crown.add(frond);
      }
      palm.add(crown);
      this.palmCrowns.push(crown);
      lounge.add(palm);
    }

    // 6. Resort Potted Plants in the four corners of the lounge
    const potMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
    for (const [px, pz] of [[-5.1, -5.2], [5.1, -5.2], [-5.1, 5.2], [5.1, 5.2]]) {
      const plant = new THREE.Group();
      plant.position.set(px, 0, pz);
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.22, 0.56, 16), potMat);
      pot.position.y = 0.28;
      plant.add(pot);
      const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.46, 1), leafMat);
      bush.position.y = 0.82;
      bush.scale.set(1, 1.15, 1);
      plant.add(bush);
      lounge.add(plant);
    }

    this.scene.add(lounge);
  }

  _buildPoolTable() {
    const table = new THREE.Group();
    table.name = 'TournamentPoolTable';

    const HW = TABLE_SPEC.HALF_W;
    const HL = TABLE_SPEC.HALF_L;
    const TOP_Y = TABLE_SPEC.TABLE_TOP_Y;
    const CG = TABLE_SPEC.CORNER_GAP;
    const SG = TABLE_SPEC.SIDE_GAP;

    const feltTex = createFeltTexture(this.maxAnisotropy);
    const feltMat = new THREE.MeshStandardMaterial({
      map: feltTex,
      roughness: 0.84,
      metalness: 0.02,
    });
    const cushionMat = new THREE.MeshStandardMaterial({
      color: 0x0f7e75,
      roughness: 0.78,
      metalness: 0.02,
    });
    const woodTex = createWoodTexture('#b0723c', '#7c481c', this.maxAnisotropy);
    const woodMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.28,
      metalness: 0.06,
    });
    const darkWoodMat = new THREE.MeshStandardMaterial({
      color: 0x5c3618,
      roughness: 0.38,
      metalness: 0.05,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xe6eef6,
      roughness: 0.16,
      metalness: 0.9,
    });
    const pocketDarkMat = new THREE.MeshStandardMaterial({
      color: 0x090c10,
      roughness: 0.95,
      metalness: 0.0,
    });
    const diamondMat = new THREE.MeshStandardMaterial({
      color: 0xfffdf2,
      emissive: 0xfff8dc,
      emissiveIntensity: 0.18,
      roughness: 0.18,
      metalness: 0.15,
    });

    // 1. Slate Bed Playing Surface (top face exactly at y = TOP_Y)
    const bedW = HW * 2 + 0.16;
    const bedL = HL * 2 + 0.16;
    const slate = new THREE.Mesh(new THREE.BoxGeometry(bedW, 0.06, bedL), feltMat);
    slate.position.set(0, TOP_Y - 0.03, 0);
    slate.receiveShadow = true;
    table.add(slate);

    // 2. Under-apron cabinet body + sculpted tapered tournament legs
    const apron = new THREE.Mesh(new THREE.BoxGeometry(bedW + 0.12, 0.22, bedL + 0.12), darkWoodMat);
    apron.position.set(0, TOP_Y - 0.16, 0);
    apron.castShadow = true;
    apron.receiveShadow = true;
    table.add(apron);

    // Sleek Wii-cyan accent belt around table apron
    const apronTrim = new THREE.Mesh(
      new THREE.BoxGeometry(bedW + 0.14, 0.035, bedL + 0.14),
      new THREE.MeshStandardMaterial({ color: 0x25a8f5, roughness: 0.28, metalness: 0.22 })
    );
    apronTrim.position.set(0, TOP_Y - 0.22, 0);
    table.add(apronTrim);

    // 4 Sculpted Pedestal Legs with Chrome Foot Ferrule
    const legOffsets = [
      [-HW + 0.06, -HL + 0.22],
      [HW - 0.06, -HL + 0.22],
      [-HW + 0.06, HL - 0.22],
      [HW - 0.06, HL - 0.22],
    ];
    for (const [lx, lz] of legOffsets) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.085, TOP_Y - 0.24, 16), woodMat);
      leg.position.set(lx, (TOP_Y - 0.24) * 0.5, lz);
      leg.castShadow = true;
      leg.receiveShadow = true;
      table.add(leg);

      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.105, 0.07, 16), chromeMat);
      foot.position.set(lx, 0.035, lz);
      table.add(foot);
    }

    // Soft grounded floor contact shadow under table
    const tableShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(bedW + 0.8, bedL + 0.8),
      new THREE.MeshBasicMaterial({
        map: createRadialShadowTexture(0.55),
        transparent: true,
        depthWrite: false,
      })
    );
    tableShadow.rotation.x = -Math.PI / 2;
    tableShadow.position.y = 0.015;
    table.add(tableShadow);

    // 3. 6 Precision Rubber Cushion Strips (leaving open pocket mouths)
    const cushH = 0.056;
    const cushDepth = 0.052;
    const cushY = TOP_Y + cushH * 0.5;

    const shortSpan = (HW - CG) * 2;
    for (const sideZ of [-1, 1]) {
      const cMesh = new THREE.Mesh(new THREE.BoxGeometry(shortSpan, cushH, cushDepth), cushionMat);
      cMesh.position.set(0, cushY, sideZ * (HL + cushDepth * 0.5));
      cMesh.castShadow = true;
      cMesh.receiveShadow = true;
      table.add(cMesh);
    }

    const longHalfSpan = (HL - CG) - SG;
    const longCenterZ = SG + longHalfSpan * 0.5;
    for (const sideX of [-1, 1]) {
      for (const sideZ of [-1, 1]) {
        const cMesh = new THREE.Mesh(new THREE.BoxGeometry(cushDepth, cushH, longHalfSpan), cushionMat);
        cMesh.position.set(sideX * (HW + cushDepth * 0.5), cushY, sideZ * longCenterZ);
        cMesh.castShadow = true;
        cMesh.receiveShadow = true;
        table.add(cMesh);
      }
    }

    // 4. Outer Honey-Oak Hardwood Rails + Inlaid Ivory Diamond Sights
    const railThick = 0.125;
    const railH = 0.072;
    const railY = TOP_Y + railH * 0.5 - 0.004;

    // Short end wood rails
    for (const sideZ of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(shortSpan + 0.04, railH, railThick), woodMat);
      rail.position.set(0, railY, sideZ * (HL + cushDepth + railThick * 0.5 - 0.008));
      rail.castShadow = true;
      rail.receiveShadow = true;
      table.add(rail);

      // 3 diamond sights per short rail
      for (const dx of [-HW * 0.5, 0, HW * 0.5]) {
        const dia = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.005, 0.018), diamondMat);
        dia.rotation.y = Math.PI / 4;
        dia.position.set(dx, railY + railH * 0.5 + 0.002, sideZ * (HL + cushDepth + railThick * 0.5));
        table.add(dia);
      }
    }

    // Long side wood rails (4 spans)
    for (const sideX of [-1, 1]) {
      for (const sideZ of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(railThick, railH, longHalfSpan + 0.02), woodMat);
        rail.position.set(sideX * (HW + cushDepth + railThick * 0.5 - 0.008), railY, sideZ * longCenterZ);
        rail.castShadow = true;
        rail.receiveShadow = true;
        table.add(rail);

        // 3 diamond sights per half-long rail
        for (let k = 1; k <= 3; k++) {
          const dz = sideZ * (HL * (k / 4));
          const dia = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.005, 0.018), diamondMat);
          dia.rotation.y = Math.PI / 4;
          dia.position.set(sideX * (HW + cushDepth + railThick * 0.5), railY + railH * 0.5 + 0.002, dz);
          table.add(dia);
        }
      }
    }

    // 5. 6 Pockets: Recessed Drop Wells + Brushed Chrome Corner/Side Castings
    for (const p of POCKETS) {
      // Dark pocket hole opening flush above felt (polygonOffset prevents any Z-fighting)
      const holeMat = pocketDarkMat.clone();
      holeMat.polygonOffset = true;
      holeMat.polygonOffsetFactor = -2;
      holeMat.polygonOffsetUnits = -2;
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(p.r * 0.94, p.r * 0.88, 0.08, 24), holeMat);
      hole.position.set(p.x, TOP_Y - 0.036, p.z);
      table.add(hole);

      // Brushed chrome casting rim wrapping outer edge of pocket
      const rimRadius = p.r + 0.042;
      const arc = p.corner ? Math.PI * 1.48 : Math.PI * 1.08;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(rimRadius, 0.036, 12, 24, arc), chromeMat);
      rim.rotation.x = Math.PI / 2;
      if (p.corner) {
        const sx = Math.sign(p.x);
        const sz = Math.sign(p.z);
        if (sx < 0 && sz < 0) rim.rotation.z = Math.PI * 0.52;
        else if (sx > 0 && sz < 0) rim.rotation.z = Math.PI * 1.02;
        else if (sx > 0 && sz > 0) rim.rotation.z = Math.PI * 1.52;
        else rim.rotation.z = Math.PI * 0.02;
      } else {
        rim.rotation.z = p.x < 0 ? Math.PI * 0.46 : -Math.PI * 0.54;
      }
      rim.position.set(p.x + (p.corner ? Math.sign(p.x) * 0.015 : Math.sign(p.x) * 0.02), TOP_Y + 0.032, p.z + (p.corner ? Math.sign(p.z) * 0.015 : 0));
      rim.castShadow = true;
      table.add(rim);

      // Underneath leather drop cup
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(p.r * 0.96, p.r * 0.72, 0.18, 18), pocketDarkMat);
      cup.position.set(p.x, TOP_Y - 0.14, p.z);
      table.add(cup);
    }

    // 6. Blue Billiard Chalk Cubes resting on rail corners
    const chalkMat = new THREE.MeshStandardMaterial({ color: 0x1e88e5, roughness: 0.88 });
    const chalkWrapMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });
    for (const [cx, cz] of [[-HW - 0.11, HL - 0.35], [HW + 0.11, -HL + 0.42]]) {
      const cube = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.026, 0.026), chalkWrapMat);
      cube.position.set(cx, railY + railH * 0.5 + 0.013, cz);
      cube.rotation.y = 0.42;
      table.add(cube);
      const top = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.004, 0.022), chalkMat);
      top.position.set(cx, railY + railH * 0.5 + 0.027, cz);
      top.rotation.y = 0.42;
      table.add(top);
    }

    this.scene.add(table);
  }

  _buildPoolBalls() {
    const R = TABLE_SPEC.BALL_RADIUS;
    const sphereGeo = new THREE.SphereGeometry(R, 32, 24);
    const shadowTex = createRadialShadowTexture(0.72);
    const shadowGeo = new THREE.PlaneGeometry(R * 2.5, R * 2.5);
    shadowGeo.rotateX(-Math.PI / 2);

    for (let id = 0; id <= 15; id++) {
      const tex = createPoolBallTexture(id, this.maxAnisotropy);
      const mat = new THREE.MeshPhysicalMaterial({
        map: tex,
        roughness: 0.09,
        metalness: 0.02,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        envMapIntensity: 1.15,
      });
      const mesh = new THREE.Mesh(sphereGeo, mat);
      mesh.castShadow = !this.isSoftwareGl;
      mesh.receiveShadow = true;
      mesh.name = `PoolBall_${id}`;
      this.scene.add(mesh);
      this.ballMeshes[id] = mesh;

      const sMat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      const shadow = new THREE.Mesh(shadowGeo, sMat);
      shadow.position.y = TABLE_SPEC.TABLE_TOP_Y + 0.002;
      shadow.renderOrder = 2;
      this.scene.add(shadow);
      this.ballShadows[id] = shadow;
    }
  }

  _buildAimGuidesAndCue() {
    const R = TABLE_SPEC.BALL_RADIUS;
    const lineY = TABLE_SPEC.TABLE_TOP_Y + 0.018;

    // 1. Cue path line
    this.cueLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, lineY, 0),
      new THREE.Vector3(0, lineY, -1),
    ]);
    this.cueLineMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92 });
    this.cueLine = new THREE.Line(this.cueLineGeo, this.cueLineMat);
    this.cueLine.renderOrder = 6;
    this.aimGuideGroup.add(this.cueLine);

    // 2. Ghost ball ring + translucent sphere at first contact
    this.ghostBall = new THREE.Mesh(
      new THREE.SphereGeometry(R * 0.98, 22, 16),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.28, depthWrite: false })
    );
    this.ghostBall.renderOrder = 6;
    this.aimGuideGroup.add(this.ghostBall);

    this.ghostRing = new THREE.Mesh(
      new THREE.RingGeometry(R * 0.88, R * 1.14, 28),
      new THREE.MeshBasicMaterial({ color: 0x7be0ff, transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false })
    );
    this.ghostRing.rotation.x = -Math.PI / 2;
    this.ghostRing.renderOrder = 7;
    this.aimGuideGroup.add(this.ghostRing);

    // 3. Object ball deflection trajectory line
    this.objLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, lineY, 0),
      new THREE.Vector3(0, lineY, -0.5),
    ]);
    this.objLineMat = new THREE.LineBasicMaterial({ color: 0xffea28, transparent: true, opacity: 0.92 });
    this.objLine = new THREE.Line(this.objLineGeo, this.objLineMat);
    this.objLine.renderOrder = 6;
    this.aimGuideGroup.add(this.objLine);

    // 4. Cue ball tangent deflection stub
    this.deflectLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, lineY, 0),
      new THREE.Vector3(0.2, lineY, 0),
    ]);
    this.deflectLineMat = new THREE.LineBasicMaterial({ color: 0x7be0ff, transparent: true, opacity: 0.65 });
    this.deflectLine = new THREE.Line(this.deflectLineGeo, this.deflectLineMat);
    this.deflectLine.renderOrder = 6;
    this.aimGuideGroup.add(this.deflectLine);

    this.aimGuideGroup.visible = false;
    this.scene.add(this.aimGuideGroup);

    // 5. Active Pool Cue Sticks (Player 1 red accent, Opponent blue accent)
    this.playerCue = createPoolCueStick('player');
    this.opponentCue = createPoolCueStick('opponent');
    this.opponentCue.visible = false;
    this.cueStickGroup.add(this.playerCue, this.opponentCue);
    this.cueStickGroup.visible = false;
    this.scene.add(this.cueStickGroup);

    // 6. Ball-in-Hand placement halo ring & Break Kitchen overlay
    const pRingGeo = new THREE.RingGeometry(R * 1.25, R * 1.75, 32);
    pRingGeo.rotateX(-Math.PI / 2);
    this.placementRing = new THREE.Mesh(
      pRingGeo,
      new THREE.MeshBasicMaterial({ color: 0x4eff7a, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })
    );
    this.placementRing.position.y = TABLE_SPEC.TABLE_TOP_Y + 0.006;
    this.placementRing.visible = false;
    this.placementRing.renderOrder = 7;
    this.scene.add(this.placementRing);

    const kitchenDepth = TABLE_SPEC.HALF_L - TABLE_SPEC.HEADSTRING_Z;
    const kitchenGeo = new THREE.PlaneGeometry(TABLE_SPEC.HALF_W * 2 - 0.02, kitchenDepth - 0.02);
    kitchenGeo.rotateX(-Math.PI / 2);
    this.kitchenHighlight = new THREE.Mesh(
      kitchenGeo,
      new THREE.MeshBasicMaterial({ color: 0x7be0ff, transparent: true, opacity: 0.14, depthWrite: false })
    );
    this.kitchenHighlight.position.set(0, TABLE_SPEC.TABLE_TOP_Y + 0.004, TABLE_SPEC.HEADSTRING_Z + kitchenDepth * 0.5);
    this.kitchenHighlight.visible = false;
    this.kitchenHighlight.renderOrder = 3;
    this.scene.add(this.kitchenHighlight);
  }

  _buildVfxPools() {
    // Chalk dust puffs on cue contact
    const puffGeo = new THREE.SphereGeometry(0.016, 8, 6);
    for (let i = 0; i < 24; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x7be0ff, transparent: true, opacity: 0, depthWrite: false });
      const mesh = new THREE.Mesh(puffGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 9;
      this.scene.add(mesh);
      this.chalkParticles.push({ mesh, mat, vel: new THREE.Vector3(), age: 0, maxAge: 0.45, active: false });
    }

    // Impact rings on ball collisions
    const ringGeo = new THREE.RingGeometry(0.022, 0.044, 24);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 8;
      this.scene.add(mesh);
      this.impactRings.push({ mesh, mat, age: 0, maxAge: 0.34, active: false });
    }

    // Celebratory pocket stars
    const starGeo = new THREE.OctahedronGeometry(0.032, 0);
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xffea28 : 0x5ee6ff, transparent: true, opacity: 0, depthWrite: false });
      const mesh = new THREE.Mesh(starGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 10;
      this.scene.add(mesh);
      this.pocketStars.push({ mesh, mat, vel: new THREE.Vector3(), age: 0, maxAge: 0.72, active: false });
    }
  }

  syncBalls(balls) {
    for (const b of balls) {
      const mesh = this.ballMeshes[b.id];
      const shadow = this.ballShadows[b.id];
      if (!mesh) continue;
      if (b.pocketed && !b.dropping) {
        mesh.visible = false;
        if (shadow) shadow.visible = false;
        continue;
      }
      mesh.visible = true;
      mesh.position.set(b.x, b.y, b.z);
      mesh.quaternion.copy(b.quat);
      if (shadow) {
        shadow.visible = !b.dropping;
        shadow.position.set(b.x, TABLE_SPEC.TABLE_TOP_Y + 0.002, b.z);
      }
    }
  }

  updateCueStick({ visible, cueBall, aimAngle, pullback = 0, thrustOffset = 0, englishX = 0, englishY = 0, activeSide = 'player' }) {
    this.cueStickGroup.visible = Boolean(visible && cueBall && !cueBall.pocketed);
    if (!this.cueStickGroup.visible) return;

    this.playerCue.visible = activeSide === 'player';
    this.opponentCue.visible = activeSide !== 'player';

    const R = TABLE_SPEC.BALL_RADIUS;
    const tipDist = R + 0.022 + pullback * 0.34 - thrustOffset;
    const dirX = Math.sin(aimAngle);
    const dirZ = Math.cos(aimAngle);

    // Slight cue elevation (4.5 degrees) so butt clears the hardwood rail naturally
    const perpX = Math.cos(aimAngle);
    const perpZ = -Math.sin(aimAngle);
    const tipX = cueBall.x - dirX * tipDist + perpX * (englishX * R * 0.55);
    const tipZ = cueBall.z - dirZ * tipDist + perpZ * (englishX * R * 0.55);
    const tipY = cueBall.y + englishY * R * 0.48;

    this.cueStickGroup.position.set(tipX, tipY, tipZ);
    // Local +Z extends from tip toward butt, which should point opposite to aim direction (-dirX, -dirZ)
    this.cueStickGroup.rotation.set(0, aimAngle + Math.PI, 0, 'YXZ');
    this.cueStickGroup.rotation.x = -0.085;
  }

  updateAimGuide({ visible, preview, difficulty = 'casual' }) {
    this.aimGuideGroup.visible = Boolean(visible && preview);
    if (!this.aimGuideGroup.visible) return;

    const lineY = TABLE_SPEC.TABLE_TOP_Y + 0.022;
    const isCasual = difficulty === 'casual';
    const isPro = difficulty === 'pro';

    // Adaptive guide length per user preference
    const maxCueLineLen = isCasual ? preview.dist : isPro ? Math.min(preview.dist, 1.35) : Math.min(preview.dist, 0.72);
    const dirX = (preview.ghostX - preview.cueX) / Math.max(1e-5, preview.dist);
    const dirZ = (preview.ghostZ - preview.cueZ) / Math.max(1e-5, preview.dist);
    const endX = preview.cueX + dirX * maxCueLineLen;
    const endZ = preview.cueZ + dirZ * maxCueLineLen;

    const cueColor = preview.isLegalTarget ? 0xffffff : 0xff4d4d;
    const ringColor = preview.isLegalTarget ? 0x5ee6ff : 0xff4444;
    this.cueLineMat.color.setHex(cueColor);
    this.ghostRing.material.color.setHex(ringColor);

    const cPos = this.cueLineGeo.attributes.position;
    cPos.setXYZ(0, preview.cueX, lineY, preview.cueZ);
    cPos.setXYZ(1, endX, lineY, endZ);
    cPos.needsUpdate = true;

    const reachesContact = maxCueLineLen >= preview.dist - 0.01;
    this.ghostBall.visible = reachesContact && (isCasual || isPro);
    this.ghostRing.visible = reachesContact;

    if (reachesContact) {
      this.ghostBall.position.set(preview.ghostX, TABLE_SPEC.TABLE_TOP_Y + TABLE_SPEC.BALL_RADIUS, preview.ghostZ);
      this.ghostRing.position.set(preview.ghostX, TABLE_SPEC.TABLE_TOP_Y + 0.008, preview.ghostZ);
    }

    if (preview.hitType === 'ball' && reachesContact && (isCasual || isPro)) {
      const objLen = isCasual ? 0.76 : 0.30;
      const oPos = this.objLineGeo.attributes.position;
      oPos.setXYZ(0, preview.targetX, lineY, preview.targetZ);
      oPos.setXYZ(1, preview.targetX + preview.objectDirX * objLen, lineY, preview.targetZ + preview.objectDirZ * objLen);
      oPos.needsUpdate = true;
      this.objLineMat.color.setHex(preview.isLegalTarget ? 0xffea28 : 0xff4444);
      this.objLine.visible = true;

      if (isCasual) {
        const dPos = this.deflectLineGeo.attributes.position;
        dPos.setXYZ(0, preview.ghostX, lineY, preview.ghostZ);
        dPos.setXYZ(1, preview.ghostX + preview.cueDeflectX * 0.36, lineY, preview.ghostZ + preview.cueDeflectZ * 0.36);
        dPos.needsUpdate = true;
        this.deflectLine.visible = true;
      } else {
        this.deflectLine.visible = false;
      }
    } else if (preview.hitType === 'rail' && reachesContact && isCasual) {
      const oPos = this.objLineGeo.attributes.position;
      oPos.setXYZ(0, preview.ghostX, lineY, preview.ghostZ);
      oPos.setXYZ(1, preview.ghostX + preview.railReflectX * 0.45, lineY, preview.ghostZ + preview.railReflectZ * 0.45);
      oPos.needsUpdate = true;
      this.objLineMat.color.setHex(0x7be0ff);
      this.objLine.visible = true;
      this.deflectLine.visible = false;
    } else {
      this.objLine.visible = false;
      this.deflectLine.visible = false;
    }
  }

  updatePlacementOverlay({ visible, x, z, valid = true, showKitchen = false, elapsed = 0 }) {
    this.placementRing.visible = Boolean(visible);
    this.kitchenHighlight.visible = Boolean(visible && showKitchen);
    if (this.placementRing.visible) {
      this.placementRing.position.set(x, TABLE_SPEC.TABLE_TOP_Y + 0.007, z);
      this.placementRing.material.color.setHex(valid ? 0x4eff7a : 0xff4d4d);
      const pulse = 1 + Math.sin(elapsed * 6.5) * 0.07;
      this.placementRing.scale.setScalar(pulse);
    }
  }

  spawnChalkPuff(x, y, z, power = 0.7) {
    let spawned = 0;
    const count = Math.round(6 + power * 10);
    for (const p of this.chalkParticles) {
      if (p.active) continue;
      p.active = true;
      p.age = 0;
      p.maxAge = 0.28 + Math.random() * 0.22;
      p.mesh.position.set(x, y, z);
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.25 + Math.random() * 0.65 * power;
      p.vel.set(Math.cos(ang) * spd, 0.22 + Math.random() * 0.45, Math.sin(ang) * spd);
      p.mesh.scale.setScalar(0.65 + Math.random() * 0.6);
      p.mat.opacity = 0.82;
      p.mesh.visible = true;
      if (++spawned >= count) break;
    }
  }

  spawnImpactRing(x, z, intensity = 0.8) {
    for (const r of this.impactRings) {
      if (r.active) continue;
      r.active = true;
      r.age = 0;
      r.maxAge = 0.28 + intensity * 0.12;
      r.mesh.position.set(x, TABLE_SPEC.TABLE_TOP_Y + 0.012, z);
      r.mesh.scale.setScalar(0.5);
      r.mat.color.setHex(intensity > 1.2 ? 0xffea28 : 0xffffff);
      r.mat.opacity = 0.85;
      r.mesh.visible = true;
      break;
    }
  }

  spawnPocketBurst(x, z, colorHex = 0xffea28) {
    let spawned = 0;
    for (const s of this.pocketStars) {
      if (s.active) continue;
      s.active = true;
      s.age = 0;
      s.maxAge = 0.52 + Math.random() * 0.28;
      s.mesh.position.set(x, TABLE_SPEC.TABLE_TOP_Y + 0.04, z);
      const ang = (spawned / 10) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 0.35 + Math.random() * 0.55;
      s.vel.set(Math.cos(ang) * spd, 0.95 + Math.random() * 0.75, Math.sin(ang) * spd);
      s.mat.color.setHex(spawned % 2 === 0 ? colorHex : 0xffffff);
      s.mat.opacity = 1;
      s.mesh.scale.setScalar(0.85 + Math.random() * 0.45);
      s.mesh.visible = true;
      if (++spawned >= 10) break;
    }
  }

  updateVfx(dt, elapsed) {
    // Gentle breeze on outdoor resort palm trees
    for (let i = 0; i < this.palmCrowns.length; i++) {
      this.palmCrowns[i].rotation.z = Math.sin(elapsed * 0.9 + i * 1.1) * 0.05;
    }

    for (const p of this.chalkParticles) {
      if (!p.active) continue;
      p.age += dt;
      const t = p.age / p.maxAge;
      if (t >= 1) { p.active = false; p.mesh.visible = false; continue; }
      p.mesh.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(0.92);
      p.mesh.scale.setScalar(0.7 + t * 1.35);
      p.mat.opacity = (1 - t) * 0.72;
    }

    for (const r of this.impactRings) {
      if (!r.active) continue;
      r.age += dt;
      const t = r.age / r.maxAge;
      if (t >= 1) { r.active = false; r.mesh.visible = false; continue; }
      r.mesh.scale.setScalar(0.6 + t * 3.4);
      r.mat.opacity = (1 - t) * 0.85;
    }

    for (const s of this.pocketStars) {
      if (!s.active) continue;
      s.age += dt;
      const t = s.age / s.maxAge;
      if (t >= 1) { s.active = false; s.mesh.visible = false; continue; }
      s.vel.y -= 2.8 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.y += dt * 6;
      s.mesh.rotation.x += dt * 4;
      s.mesh.scale.setScalar(Math.max(0.05, 1.15 * (1 - t * 0.75)));
      s.mat.opacity = 1 - t;
    }
  }
}

export default PoolSceneBuilder;
