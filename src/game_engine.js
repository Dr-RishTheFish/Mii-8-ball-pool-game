import * as THREE from 'three';
import { GLTFLoader } from '../assets/vendor/GLTFLoader.js';
import { PoolPhysicsEngine, TABLE_SPEC, POCKETS, getBallGroup } from './pool_physics.js';
import { PoolSceneBuilder, detectSoftwareWebGL } from './pool_scene.js';
import { HudUI } from './hud_ui.js';
import { MotionController } from './motion_controls.js';
import { AudioEngine } from './audio_engine.js';
import { upgradeMiiCharacterMaterials, updateCharacterContactShadow } from './mii_model_overhaul.js';
import { MiiFacialFXController } from './mii_facial_fx.js';

const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();
const _tablePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -TABLE_SPEC.TABLE_TOP_Y);
const _planeHit = new THREE.Vector3();
const _camTargetPos = new THREE.Vector3();
const _camTargetLook = new THREE.Vector3();

function createFallbackMiiMesh(team = 'player') {
  const group = new THREE.Group();
  const shirtColor = team === 'player' ? 0xe83b28 : 0x2563eb;
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xffdfc4, roughness: 0.38 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.42 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55 });
  const hairMat = new THREE.MeshStandardMaterial({ color: team === 'player' ? 0x4a2812 : 0x151822, roughness: 0.4 });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.36, 8, 16), shirtMat);
  torso.name = 'Torso';
  torso.position.y = 0.72;
  group.add(torso);

  const head = new THREE.Group();
  head.name = 'Head';
  head.position.set(0, 1.24, 0);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 16), skinMat);
  head.add(skull);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.23, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
  hair.position.y = 0.03;
  head.add(hair);
  group.add(head);

  for (const side of [-1, 1]) {
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 10), pantsMat);
    foot.name = side < 0 ? 'Foot_L' : 'Foot_R';
    foot.position.set(side * 0.11, 0.08, 0);
    group.add(foot);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 10), skinMat);
    hand.name = side < 0 ? 'Hand_L' : 'Hand_R';
    hand.position.set(side * 0.28, 0.8, 0.12);
    group.add(hand);
  }
  return group;
}

export class NeonPoolEngine {
  constructor() {
    this.params = new URLSearchParams(window.location.search);
    this.urlRoom = (this.params.get('room') || '').trim().toUpperCase();
    this.urlRole = (this.params.get('role') || 'p1').trim().toLowerCase() === 'p2' ? 'p2' : 'p1';
    this.urlMode = (this.params.get('mode') || this.params.get('difficulty') || '').toLowerCase();
    this.urlAutoPlay = this.params.has('play');

    this.roomId = this.urlRoom && this.urlRoom !== 'DEFAULT' ? this.urlRoom : 'default';
    this.soloRoomId = null;
    this.multiplayerRoomId = this.urlRoom && this.urlRoom !== 'DEFAULT' ? this.urlRoom : null;
    this.playerRole = this.urlRole;
    this.isMultiplayer = Boolean(this.urlRoom && this.urlRoom !== 'DEFAULT') || this.urlMode === '1v1';

    this.roomStatus = {
      roomId: this.roomId,
      p1Online: true,
      p2Online: false,
      p1Phone: false,
      p2Phone: false,
      isMultiplayer: this.isMultiplayer,
      tunnelUrl: window.location.origin,
    };

    // Renderer with software-WebGL detection guard
    this.isSoftwareGl = detectSoftwareWebGL();
    this.canvas = document.getElementById('game-canvas');
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.08, 120);
    this.cameraPosSmooth = new THREE.Vector3(0, 2.35, 3.25);
    this.cameraLookSmooth = new THREE.Vector3(0, TABLE_SPEC.TABLE_TOP_Y, 0);
    this.cameraTrauma = 0;

    // Camera modes: AUTO | AIM_CAM | TABLE_CAM | TOP_DOWN
    this.manualCameraMode = null;

    // Match & Pool State
    const initDiff = this.isMultiplayer ? '1v1' : ['casual', 'pro', '1v1'].includes(this.urlMode) ? this.urlMode : 'casual';
    this.matchConfig = {
      racksToWin: initDiff === '1v1' ? 1 : 2,
      difficulty: initDiff,
    };
    this.score = {
      playerRacks: 0,
      opponentRacks: 0,
      rackNumber: 1,
    };
    this.currentTurn = 'player'; // 'player' | 'opponent'
    this.tableGroup = { player: null, opponent: null }; // null | 'solids' | 'stripes'
    this.phase = 'TITLE'; // TITLE | BALL_IN_HAND | AIMING | SHOOTING | SIMULATING | RACK_OVER | MATCH_OVER | REPLAY
    this.phaseTimer = 0;
    this.isBreakShot = true;
    this.ballInHandBehindHeadstring = false;

    // Aim, Pullback & Spin State
    this.aimAngle = Math.PI; // Facing -Z (from headstring toward rack)
    this.englishX = 0; // -1..1
    this.englishY = 0; // -1..1
    this.pullback = 0; // 0..1
    this.isChargingSpace = false;
    this.spaceChargeDir = 1;
    this.thrustAnim = { active: false, progress: 0, power: 0.65, struck: false };

    // AI scheduling
    this.aiPlan = null;
    this.aiStage = 'idle'; // idle | placing | aiming | charging | done
    this.aiTimer = 0;

    // Instant Replay ring buffer
    this.replayFrames = [];
    this.replayIndex = 0;
    this.replayReturnPhase = 'AIMING';
    this.replaySavedSnapshot = null;

    // Sync state for remote 1v1
    this.lastAppliedSnapshotSeq = 0;
    this.lastSyncSentAt = 0;
    this.bannerSeq = 0;
    this.lastBannerBroadcast = null;

    // Pointer / Keyboard state
    this.keysDown = new Set();
    this.pointerMode = null; // null | 'aim' | 'pullback' | 'place'
    this.pointerStart = { x: 0, y: 0, aimAngle: Math.PI, pullback: 0 };

    // Build physics & 3D scene
    this.physics = new PoolPhysicsEngine({
      onBallCollision: (a, b, speed, mx, mz) => this._onBallCollision(a, b, speed, mx, mz),
      onRailHit: (ball, speed) => this._onRailHit(ball, speed),
      onPocketDrop: (ball, pocket) => this._onPocketDrop(ball, pocket),
    });
    this.sceneBuilder = new PoolSceneBuilder(this.renderer, this.scene, this.isSoftwareGl);

    // Mii actors (real GLB characters)
    this.facialFX = new MiiFacialFXController(this.scene);
    this.playerMii = this._createMiiActor('player', new THREE.Vector3(0, 0, TABLE_SPEC.HALF_L + 0.72));
    this.opponentMii = this._createMiiActor('opponent', new THREE.Vector3(-TABLE_SPEC.HALF_W - 0.95, 0, -0.4));

    // HUD, Audio, Motion controllers
    this._initSubsystems();
    this._bindViewportInputs();

    this.clock = new THREE.Clock();
    this.elapsedTime = 0;
    this._frameId = 0;

    window.addEventListener('resize', () => this._onResize());
    this.canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  }

  _createMiiActor(role, startPos) {
    const root = new THREE.Group();
    root.name = `MiiActor_${role}`;
    root.position.copy(startPos);
    this.scene.add(root);

    const shadowGeo = new THREE.PlaneGeometry(0.92, 0.92);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowBlob = new THREE.Mesh(
      shadowGeo,
      new THREE.MeshBasicMaterial({ color: 0x091618, transparent: true, opacity: 0.28, depthWrite: false })
    );
    shadowBlob.position.set(startPos.x, 0.018, startPos.z);
    this.scene.add(shadowBlob);

    return {
      role,
      sideSign: role === 'player' ? 1 : -1,
      root,
      model: null,
      parts: {},
      pos: startPos.clone(),
      targetPos: startPos.clone(),
      vel: new THREE.Vector3(),
      targetYaw: role === 'player' ? Math.PI : 0,
      currentYaw: role === 'player' ? Math.PI : 0,
      leanAmount: 0,
      reactionTimer: 0,
      reactionType: null,
      shadowBlob,
      swingTimer: 0,
    };
  }

  _initSubsystems() {
    this.hud = new HudUI({
      onSelectMatchLength: (racksToWin) => {
        this.matchConfig.racksToWin = racksToWin;
      },
      onSelectDifficulty: (diff) => {
        this._applyDifficulty(diff);
      },
      onEnsureRoom: async () => (this.isMultiplayer ? this._ensureMultiplayerRoom() : this._ensureSoloRoom()),
      onCreateMultiplayerRoom: async () => this._ensureMultiplayerRoom(true),
      onStartMatch: ({ racksToWin, difficulty }) => {
        this.matchConfig.racksToWin = racksToWin;
        if (difficulty) this._applyDifficulty(difficulty);
        this.audioEngine?.unlock();
        this.startNewMatch();
      },
      onToggleAudio: () => {
        if (!this.audioEngine) return;
        const muted = this.audioEngine.toggleMute();
        const info = this.audioEngine.getCurrentTrackInfo();
        this.hud.updateAudioStatus({ playing: !muted, trackName: info.title.replace(/\s*\(Lyria 3\)/i, '') });
      },
      onCycleCamera: () => {
        const order = [null, 'AIM_CAM', 'TABLE_CAM', 'TOP_DOWN'];
        const idx = order.indexOf(this.manualCameraMode);
        this.manualCameraMode = order[(idx + 1) % order.length];
        const labels = { null: 'Auto', AIM_CAM: 'Cue Aim', TABLE_CAM: 'Lounge', TOP_DOWN: 'Top-Down' };
        this.hud.updateCameraLabel(labels[this.manualCameraMode] || 'Auto');
        this.audioEngine?.playUiClick();
      },
      onToggleReplay: () => {
        if (this.phase === 'REPLAY') {
          this._exitReplay();
        } else {
          this._startReplay();
        }
      },
      onToggleWebcam: async () => {
        if (!this.motionController) return;
        if (this.motionController.webcamActive) {
          this.motionController.disableWebcam();
        } else {
          await this.motionController.enableWebcam();
        }
      },
      onSpinChange: (sx, sy) => {
        this.englishX = THREE.MathUtils.clamp(sx, -1, 1);
        this.englishY = THREE.MathUtils.clamp(sy, -1, 1);
      },
      onQuickShoot: (power) => {
        if (this._canLocalPlayerControlTurn()) {
          if (this.phase === 'BALL_IN_HAND') {
            this._confirmBallInHand();
          } else if (this.phase === 'AIMING') {
            this._beginCueStrike(power);
          }
        }
      },
      onPlayAgain: () => {
        this.startNewMatch();
      },
    });

    this.audioEngine = new AudioEngine({
      onTrackChange: (info) => {
        this.hud.updateAudioStatus({
          playing: !info.muted,
          trackName: info.title.replace(/\s*\(Lyria 3\)/i, ''),
        });
      },
    });

    this.motionController = new MotionController({
      webcamCanvasId: 'webcam-canvas',
      roomId: this.roomId,
      role: this.playerRole,
      onAimDelta: (delta, source, role) => this._handleMotionAimDelta(delta, source, role),
      onPullbackChange: (pull, source, role) => this._handleMotionPullback(pull, source, role),
      onSpinChange: (sx, sy) => {
        this.englishX = THREE.MathUtils.clamp(sx, -1, 1);
        this.englishY = THREE.MathUtils.clamp(sy, -1, 1);
        this.hud.setSpinIndicator(this.englishX, this.englishY);
      },
      onStroke: (ev) => this._handleMotionStroke(ev, 'p1'),
      onP2Stroke: (ev) => this._handleMotionStroke(ev, 'p2'),
      onRoomState: (data) => this._handleRoomStateUpdate(data),
      onStatusChange: (st) => {
        this.hud.updateMotionStatus({
          webcamActive: Boolean(st.webcam),
          phoneConnected: Boolean(st.phone),
          p1Phone: Boolean(st.p1Phone),
          p2Phone: Boolean(st.p2Phone),
        });
      },
    });

    if (!this.urlRoom || this.urlRoom === 'DEFAULT') {
      if (this.isMultiplayer) this._ensureMultiplayerRoom();
      else this._ensureSoloRoom();
    }
  }

  _applyDifficulty(diff = 'casual') {
    const d = ['casual', 'pro', '1v1'].includes(diff) ? diff : 'casual';
    this.matchConfig.difficulty = d;
    this.isMultiplayer = d === '1v1' || Boolean(this.urlRoom && this.urlRoom !== 'DEFAULT');
    if (d === '1v1') {
      this._ensureMultiplayerRoom();
    } else if (!this.urlRoom || this.urlRoom === 'DEFAULT') {
      this._ensureSoloRoom();
    }
  }

  async _ensureSoloRoom() {
    if (this.soloRoomId) {
      this.roomId = this.soloRoomId;
      this.motionController?.setRoomConfig({ roomId: this.roomId, role: this.playerRole });
      this.roomStatus = { ...this.roomStatus, roomId: this.roomId, isMultiplayer: false };
      this.hud.updateMultiplayerRoomInfo(this.roomStatus);
      return { roomId: this.soloRoomId, tunnelUrl: this.roomStatus.tunnelUrl };
    }
    try {
      const res = await fetch('/api/match/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hostName: 'Ammaar', guestName: 'Club AI', gamesToWin: this.matchConfig.racksToWin, mode: 'solo' }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.roomId) {
          this.soloRoomId = data.roomId;
          this.roomId = data.roomId;
          this.motionController?.setRoomConfig({ roomId: this.roomId, role: this.playerRole });
          this.roomStatus = { ...this.roomStatus, roomId: data.roomId, isMultiplayer: false, tunnelUrl: data.tunnelUrl || window.location.origin };
          this.hud.updateMultiplayerRoomInfo(this.roomStatus);
          return data;
        }
      }
    } catch {}
    return null;
  }

  async _ensureMultiplayerRoom(forceNew = false) {
    if (this.multiplayerRoomId && !forceNew) {
      this.roomId = this.multiplayerRoomId;
      this.motionController?.setRoomConfig({ roomId: this.roomId, role: this.playerRole });
      this.roomStatus = { ...this.roomStatus, roomId: this.roomId, isMultiplayer: true };
      this.hud.updateMultiplayerRoomInfo(this.roomStatus);
      return { roomId: this.multiplayerRoomId, tunnelUrl: this.roomStatus.tunnelUrl };
    }
    try {
      const res = await fetch('/api/match/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hostName: 'Player 1', guestName: 'Player 2', gamesToWin: this.matchConfig.racksToWin, mode: '1v1' }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.roomId) {
          this.multiplayerRoomId = data.roomId;
          this.roomId = data.roomId;
          this.isMultiplayer = true;
          this.motionController?.setRoomConfig({ roomId: this.roomId, role: this.playerRole });
          this.roomStatus = { ...this.roomStatus, roomId: data.roomId, isMultiplayer: true, tunnelUrl: data.tunnelUrl || window.location.origin };
          this.hud.updateMultiplayerRoomInfo(this.roomStatus);
          return data;
        }
      }
    } catch {}
    return null;
  }

  async loadAssetsAndStart() {
    const loader = new GLTFLoader();
    const loadGlb = (url) =>
      new Promise((resolve) => {
        loader.load(
          url,
          (gltf) => resolve(gltf.scene),
          undefined,
          () => resolve(null)
        );
      });

    const [p1Glb, p2Glb] = await Promise.all([
      loadGlb('./assets/models/mii_player.glb'),
      loadGlb('./assets/models/mii_opponent.glb'),
    ]);

    this._attachMiiModel(this.playerMii, p1Glb || createFallbackMiiMesh('player'), 'p1');
    this._attachMiiModel(this.opponentMii, p2Glb || createFallbackMiiMesh('opponent'), 'p2');

    this.sceneBuilder.syncBalls(this.physics.balls);
    this._syncHudAll();

    if (this.urlAutoPlay || (this.urlRoom && this.urlRoom !== 'DEFAULT')) {
      this.hud.hideTitleModal();
      this.startNewMatch();
    } else {
      this.phase = 'TITLE';
      this.audioEngine?.playMusicForState('title');
    }

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.clock.start();
    this._startRenderLoop();
  }

  _attachMiiModel(actor, model, teamTag) {
    actor.model = model;
    model.scale.setScalar(1.06);
    model.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = !this.isSoftwareGl;
        obj.receiveShadow = true;
      }
      const n = (obj.name || '').trim();
      if (/^head/i.test(n) && !actor.parts.head) actor.parts.head = obj;
      else if (/^torso/i.test(n) && !actor.parts.torso) actor.parts.torso = obj;
      else if (/^hand_l/i.test(n) && !actor.parts.handL) actor.parts.handL = obj;
      else if (/^hand_r/i.test(n) && !actor.parts.handR) actor.parts.handR = obj;
    });
    actor.root.add(model);
    upgradeMiiCharacterMaterials(actor, teamTag);
    this.facialFX.attachFacialRig(actor);
  }

  _startRenderLoop() {
    const afterDraw = (cb) => {
      const gl = this.renderer.getContext();
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            this._frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            this._frameId = window.setTimeout(cb, 80);
          }
        };
        this._frameId = window.setTimeout(poll, 5);
      } else {
        this._frameId = window.setTimeout(cb, 80);
      }
    };

    const tick = () => {
      const dt = Math.min(this.clock.getDelta(), 0.06);
      this.update(dt);
      this.renderer.render(this.scene, this.camera);
      if (this.isSoftwareGl) {
        afterDraw(tick);
      } else {
        this._frameId = requestAnimationFrame(tick);
      }
    };
    tick();
  }

  // --- Match & Rack Lifecycle ---

  startNewMatch() {
    this.score.playerRacks = 0;
    this.score.opponentRacks = 0;
    this.score.rackNumber = 1;
    this.currentTurn = 'player';
    this.hud.hideVictoryModal();
    this.hud.setReplayMode(false);
    this.audioEngine?.playMusicForState('intro');
    this.audioEngine?.announceCallout('Start');
    this._startRack({ breaker: 'player', showBreakBanner: true });
  }

  _startRack({ breaker = 'player', showBreakBanner = true } = {}) {
    this.physics.resetRack();
    this.sceneBuilder.syncBalls(this.physics.balls);
    this.currentTurn = breaker;
    this.tableGroup = { player: null, opponent: null };
    this.isBreakShot = true;
    this.ballInHandBehindHeadstring = false;
    this.englishX = 0;
    this.englishY = 0.15;
    this.pullback = 0;
    this.replayFrames = [];
    this.aiPlan = null;
    this.aiStage = 'idle';
    this.hud.setSpinIndicator(this.englishX, this.englishY);

    // Point cue straight at the head ball of the rack
    this._aimAtBestTarget();
    this.phase = 'AIMING';
    this.phaseTimer = 0;

    this.facialFX.setExpression(this.playerMii, 'neutral', 2);
    this.facialFX.setExpression(this.opponentMii, 'neutral', 2);

    if (showBreakBanner) {
      const label = breaker === 'player' ? 'Break Shot!' : (this.isMultiplayer ? 'Player 2 Break!' : 'AI Break Shot!');
      this._broadcastAndShowBanner(label, 'style-start', 'Solids & Stripes Open • Rack ' + this.score.rackNumber, 1750);
    }

    this._syncHudAll();
    if (this._isAITurn()) {
      this._scheduleAITurn();
    }
    this._pushRoomSync(true);
  }

  _isAITurn() {
    return !this.isMultiplayer && this.currentTurn === 'opponent';
  }

  _canLocalPlayerControlTurn() {
    if (this.phase !== 'AIMING' && this.phase !== 'BALL_IN_HAND') return false;
    if (this._isAITurn()) return false;
    if (this.isMultiplayer && this.roomStatus.p2Online) {
      // Remote 1v1: P1 controls 'player', P2 controls 'opponent'
      return (this.playerRole === 'p1' && this.currentTurn === 'player') ||
        (this.playerRole === 'p2' && this.currentTurn === 'opponent');
    }
    // Solo vs AI or Local Pass-and-Play 1v1
    return true;
  }

  _aimAtBestTarget() {
    const cue = this.physics.getCueBall();
    if (!cue || cue.pocketed) return;
    if (this.isBreakShot) {
      this.aimAngle = Math.atan2(0 - cue.x, TABLE_SPEC.FOOT_SPOT_Z - cue.z);
      return;
    }
    const myGroup = this.tableGroup[this.currentTurn];
    const remaining = myGroup ? this.physics.getRemainingByGroup(myGroup) : this.physics.balls.filter((b) => b.id > 0 && b.id !== 8 && !b.pocketed);
    const list = remaining.length > 0 ? remaining : this.physics.balls.filter((b) => b.id === 8 && !b.pocketed);
    if (list.length === 0) return;
    let closest = list[0];
    let bestD = Infinity;
    for (const b of list) {
      const d = Math.hypot(b.x - cue.x, b.z - cue.z);
      if (d < bestD) { bestD = d; closest = b; }
    }
    this.aimAngle = Math.atan2(closest.x - cue.x, closest.z - cue.z);
  }

  // --- Cue Execution & Physics Resolution ---

  _beginCueStrike(power = 0.65) {
    if (this.phase !== 'AIMING') return;
    const p = THREE.MathUtils.clamp(Number(power) || 0.55, 0.1, 1.0);

    // If remote P2 is initiating a shot, relay it to authoritative P1 host!
    if (this.isMultiplayer && this.playerRole === 'p2' && this.roomStatus.p1Online) {
      this.motionController?.sendP2Action({
        action: 'stroke',
        power: p,
        aimDelta: 0,
        spinX: this.englishX,
        spinY: this.englishY,
        source: 'desktop_p2',
      });
      return;
    }

    this.phase = 'SHOOTING';
    this.phaseTimer = 0;
    this.isChargingSpace = false;
    this.thrustAnim = { active: true, progress: 0, power: p, struck: false };
    const shooter = this.currentTurn === 'player' ? this.playerMii : this.opponentMii;
    this.facialFX.setExpression(shooter, p > 0.72 ? 'effort_shout' : 'focused_squint', 0.65);
  }

  _executePhysicsStrike(power) {
    const cue = this.physics.getCueBall();
    const res = this.physics.strikeCueBall({
      aimAngle: this.aimAngle,
      power,
      englishX: this.englishX,
      englishY: this.englishY,
      isBreak: this.isBreakShot,
    });
    if (!res) return;

    this.replayFrames = [];
    this.sceneBuilder.spawnChalkPuff(cue.x, cue.y, cue.z, power);
    this.audioEngine?.playCueStrike(power, Math.hypot(this.englishX, this.englishY));
    if (power > 0.78) {
      this.cameraTrauma = Math.min(0.45, this.cameraTrauma + 0.22);
    }
    this.motionController?.triggerHapticFeedback({
      kind: 'hit',
      grade: this.isBreakShot ? 'POWER BREAK' : (power > 0.78 ? 'POWER SHOT' : 'CRISP STROKE'),
      shotType: this._getSpinLabel(),
      speedKmh: Math.round(res.speed * 7.2),
      intensity: 0.7 + power * 0.7,
      role: this.currentTurn === 'player' ? 'p1' : 'p2',
    });

    this.phase = 'SIMULATING';
    this.phaseTimer = 0;
    this.pullback = 0;
    this.hud.updatePowerGauge({ power: 0, label: 'SHOT IN PLAY', readout: `${Math.round(res.speed * 7.2)} KM/H` });
  }

  _onBallCollision(a, b, impactSpeed, mx, mz) {
    this.audioEngine?.playBallCollision(impactSpeed);
    if (impactSpeed > 1.15) {
      this.sceneBuilder.spawnImpactRing(mx, mz, impactSpeed / 2.2);
    }
    if (impactSpeed > 3.6) {
      this.cameraTrauma = Math.min(0.4, this.cameraTrauma + 0.14);
    }
  }

  _onRailHit(_ball, impactSpeed) {
    this.audioEngine?.playRailThud(impactSpeed);
  }

  _onPocketDrop(ball, pocket) {
    const isScratch = ball.id === 0;
    this.audioEngine?.playPocketDrop(isScratch);
    this.sceneBuilder.spawnPocketBurst(pocket.x, pocket.z, isScratch ? 0xff4d4d : (ball.id === 8 ? 0xffea28 : 0x5ee6ff));

    const shooter = this.currentTurn === 'player' ? this.playerMii : this.opponentMii;
    if (isScratch) {
      this.facialFX.triggerEmoteBurst(shooter, 'loss');
      this.audioEngine?.playCrowdReaction('gasp');
      this.motionController?.triggerHapticFeedback({
        kind: 'foul',
        grade: 'SCRATCH!',
        shotType: 'FOUL',
        speedKmh: 0,
        intensity: 1.0,
        role: this.currentTurn === 'player' ? 'p1' : 'p2',
      });
    } else {
      this.facialFX.triggerEmoteBurst(shooter, 'win');
      this.audioEngine?.playCrowdReaction('cheer');
      this.motionController?.triggerHapticFeedback({
        kind: 'pocket',
        grade: ball.id === 8 ? '8-BALL SUNK!' : `BALL #${ball.id} POCKETED!`,
        shotType: 'POCKET',
        speedKmh: 0,
        intensity: 1.35,
        role: this.currentTurn === 'player' ? 'p1' : 'p2',
      });
    }
    this._syncHudAll();
  }

  _resolveTurnAfterSimulation() {
    const wasBreak = this.isBreakShot;
    this.isBreakShot = false;
    const verdict = this.physics.evaluateTurnRules({
      currentTurn: this.currentTurn,
      tableGroup: this.tableGroup,
      wasBreakShot: wasBreak,
    });

    this.tableGroup = verdict.newTableGroup;

    // 1. Rack Won / Lost
    if (verdict.outcome === 'RACK_WIN' || verdict.outcome === 'RACK_LOSS') {
      const winner = verdict.winner;
      if (winner === 'player') this.score.playerRacks++;
      else this.score.opponentRacks++;

      const winActor = winner === 'player' ? this.playerMii : this.opponentMii;
      const loseActor = winner === 'player' ? this.opponentMii : this.playerMii;
      winActor.reactionType = 'win';
      winActor.reactionTimer = 2.4;
      loseActor.reactionType = 'loss';
      loseActor.reactionTimer = 2.4;
      this.facialFX.triggerEmoteBurst(winActor, 'win');
      this.facialFX.triggerEmoteBurst(loseActor, 'loss');
      this.audioEngine?.playCrowdReaction('cheer');

      const matchOver =
        this.score.playerRacks >= this.matchConfig.racksToWin ||
        this.score.opponentRacks >= this.matchConfig.racksToWin;

      this._syncHudAll();
      if (matchOver) {
        this.phase = 'MATCH_OVER';
        this.phaseTimer = 0;
        const playerWon = this.score.playerRacks > this.score.opponentRacks;
        this._broadcastAndShowBanner(playerWon ? 'Match Victory!' : 'Match Complete', 'style-gold', verdict.reason, 2200);
        this.audioEngine?.playMusicForState('victory');
        this.audioEngine?.announceCallout(playerWon ? 'Match Victory!' : 'Game!', { delayMs: 120 });
        setTimeout(() => {
          if (this.phase === 'MATCH_OVER') {
            this.hud.showVictoryModal({
              playerWon,
              playerRacks: this.score.playerRacks,
              opponentRacks: this.score.opponentRacks,
            });
          }
        }, 1850);
      } else {
        this.phase = 'RACK_OVER';
        this.phaseTimer = 0;
        this._broadcastAndShowBanner(verdict.banner || 'Rack Won!', 'style-gold', verdict.reason, 2300);
        this.audioEngine?.announceCallout('Rack Won!', { delayMs: 120 });
        setTimeout(() => {
          if (this.phase === 'RACK_OVER') {
            this.score.rackNumber++;
            const nextBreaker = this.score.rackNumber % 2 === 1 ? 'player' : 'opponent';
            this._startRack({ breaker: nextBreaker, showBreakBanner: true });
          }
        }, 2500);
      }
      this._pushRoomSync(true);
      return;
    }

    // 2. Foul -> Ball in Hand
    this.currentTurn = verdict.nextTurn;
    if (verdict.outcome === 'FOUL') {
      this.audioEngine?.playFoulBuzzer();
      this.audioEngine?.announceCallout('Foul! Ball in Hand');
      this._broadcastAndShowBanner(verdict.banner || 'Foul! Ball in Hand', 'style-fault', verdict.reason, 1850);
      this.ballInHandBehindHeadstring = Boolean(verdict.behindHeadstring);
      this.physics.placeCueBall(0, this.ballInHandBehindHeadstring ? TABLE_SPEC.HEADSTRING_Z + 0.16 : 0.35, {
        behindHeadstring: this.ballInHandBehindHeadstring,
      });
      this.sceneBuilder.syncBalls(this.physics.balls);
      this.phase = 'BALL_IN_HAND';
      this.phaseTimer = 0;
      this.englishX = 0;
      this.englishY = 0;
      this.hud.setSpinIndicator(0, 0);
      this._syncHudAll();
      if (this._isAITurn()) {
        this._scheduleAITurn();
      }
      this._pushRoomSync(true);
      return;
    }

    // 3. Continue or Turn Switch
    if (verdict.banner) {
      this._broadcastAndShowBanner(verdict.banner, verdict.claimedGroup ? 'style-start' : 'style-gold', verdict.reason, 1550);
      this.audioEngine?.announceCallout(verdict.banner, { delayMs: 80 });
    } else {
      const turnText = this.currentTurn === 'player'
        ? 'Your Turn'
        : (this.isMultiplayer ? "Player 2's Turn" : (this.matchConfig.difficulty === 'pro' ? "Matt's Turn" : "Club AI's Turn"));
      this._broadcastAndShowBanner(turnText, 'style-score', this._getObjectiveHint(this.currentTurn), 1100);
    }

    this.phase = 'AIMING';
    this.phaseTimer = 0;
    this.pullback = 0;
    this.englishX = 0;
    this.englishY = 0;
    this.hud.setSpinIndicator(0, 0);
    this._aimAtBestTarget();
    this._syncHudAll();

    if (this._isAITurn()) {
      this._scheduleAITurn();
    }
    this._pushRoomSync(true);
  }

  _confirmBallInHand() {
    if (this.phase !== 'BALL_IN_HAND') return;
    const cue = this.physics.getCueBall();
    if (!this.physics.isBallPositionValid(cue.x, cue.z, { behindHeadstring: this.ballInHandBehindHeadstring })) {
      this.physics.placeCueBall(cue.x, cue.z, { behindHeadstring: this.ballInHandBehindHeadstring });
    }
    this.sceneBuilder.syncBalls(this.physics.balls);
    this.phase = 'AIMING';
    this.phaseTimer = 0;
    this._aimAtBestTarget();
    this.audioEngine?.playUiClick();
    this._syncHudAll();
  }

  // --- AI Execution ---

  _scheduleAITurn() {
    const plan = this.physics.computeAIShot({
      difficulty: this.matchConfig.difficulty,
      aiGroup: this.tableGroup.opponent,
      isBreak: this.isBreakShot,
      ballInHand: this.phase === 'BALL_IN_HAND',
    });
    this.aiPlan = plan;
    this.aiStage = this.phase === 'BALL_IN_HAND' ? 'placing' : 'aiming';
    this.aiTimer = 0;
  }

  _updateAITurn(dt) {
    if (!this._isAITurn() || !this.aiPlan) return;
    this.aiTimer += dt;

    if (this.aiStage === 'placing' && this.phase === 'BALL_IN_HAND') {
      if (this.aiPlan.cueSpot) {
        const cue = this.physics.getCueBall();
        cue.x = THREE.MathUtils.damp(cue.x, this.aiPlan.cueSpot.x, 7, dt);
        cue.z = THREE.MathUtils.damp(cue.z, this.aiPlan.cueSpot.z, 7, dt);
        this.sceneBuilder.syncBalls(this.physics.balls);
      }
      if (this.aiTimer > 0.72) {
        if (this.aiPlan.cueSpot) {
          this.physics.placeCueBall(this.aiPlan.cueSpot.x, this.aiPlan.cueSpot.z, { behindHeadstring: this.ballInHandBehindHeadstring });
        }
        this.phase = 'AIMING';
        this.aiStage = 'aiming';
        this.aiTimer = 0;
      }
      return;
    }

    if (this.aiStage === 'aiming' && this.phase === 'AIMING') {
      // Shortest-arc smooth angular interpolation
      let diff = this.aiPlan.aimAngle - this.aimAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.aimAngle += diff * (1 - Math.exp(-7.5 * dt));
      this.englishX = THREE.MathUtils.damp(this.englishX, this.aiPlan.englishX || 0, 8, dt);
      this.englishY = THREE.MathUtils.damp(this.englishY, this.aiPlan.englishY || 0, 8, dt);

      if (this.aiTimer > 0.85 && Math.abs(diff) < 0.03) {
        this.aimAngle = this.aiPlan.aimAngle;
        this.aiStage = 'charging';
        this.aiTimer = 0;
      }
      return;
    }

    if (this.aiStage === 'charging' && this.phase === 'AIMING') {
      const targetP = this.aiPlan.power;
      this.pullback = Math.min(targetP, (this.aiTimer / 0.55) * targetP);
      this.hud.updatePowerGauge({
        power: this.pullback,
        label: this.matchConfig.difficulty === 'pro' ? 'MATT STROKING' : 'CLUB AI STROKING',
        readout: `${Math.round(this.pullback * 100)}%`,
      });
      if (this.aiTimer >= 0.62) {
        this.aiStage = 'done';
        this._beginCueStrike(targetP);
      }
    }
  }

  // --- Instant Replay ---

  _startReplay() {
    if (this.replayFrames.length < 4) {
      this._broadcastAndShowBanner('Take a Shot First!', 'style-score', 'Instant Replay records your last stroke', 1200);
      return;
    }
    this.replayReturnPhase = this.phase === 'REPLAY' ? 'AIMING' : this.phase;
    this.replaySavedSnapshot = this.physics.exportSnapshot();
    this.phase = 'REPLAY';
    this.replayIndex = 0;
    this.hud.setReplayMode(true);
    this.audioEngine?.playVoiceCallout('replay');
  }

  _exitReplay() {
    if (this.phase !== 'REPLAY') return;
    if (this.replaySavedSnapshot) {
      this.physics.applySnapshot(this.replaySavedSnapshot);
      this.sceneBuilder.syncBalls(this.physics.balls);
    }
    this.phase = this.replayReturnPhase === 'REPLAY' ? 'AIMING' : this.replayReturnPhase;
    this.hud.setReplayMode(false);
    this._syncHudAll();
  }

  // --- Input Handling (Mouse, Touch, Keyboard, Motion, Pocket Cue) ---

  _bindViewportInputs() {
    const getTablePoint = (clientX, clientY) => {
      const rect = this.canvas.getBoundingClientRect();
      _pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointerNdc, this.camera);
      if (_raycaster.ray.intersectPlane(_tablePlane, _planeHit)) {
        return _planeHit;
      }
      return null;
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      this.audioEngine?.unlock();
      if (!this._canLocalPlayerControlTurn()) return;

      if (this.phase === 'BALL_IN_HAND') {
        const pt = getTablePoint(e.clientX, e.clientY);
        if (pt) {
          this.physics.placeCueBall(pt.x, pt.z, { behindHeadstring: this.ballInHandBehindHeadstring });
          this.sceneBuilder.syncBalls(this.physics.balls);
        }
        this.pointerMode = 'place';
        this.pointerStart = { x: e.clientX, y: e.clientY, aimAngle: this.aimAngle, pullback: 0 };
        return;
      }

      if (this.phase === 'AIMING') {
        // Right-click or pulling downward starts pullback; default drag aims smoothly!
        this.pointerMode = e.button === 2 ? 'pullback' : 'aim';
        this.pointerStart = { x: e.clientX, y: e.clientY, aimAngle: this.aimAngle, pullback: this.pullback };
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (!this._canLocalPlayerControlTurn()) return;

      if (this.phase === 'BALL_IN_HAND' && (this.pointerMode === 'place' || !this.pointerMode)) {
        const pt = getTablePoint(e.clientX, e.clientY);
        if (pt) {
          const valid = this.physics.isBallPositionValid(pt.x, pt.z, { behindHeadstring: this.ballInHandBehindHeadstring });
          const cue = this.physics.getCueBall();
          const minZ = this.ballInHandBehindHeadstring ? TABLE_SPEC.HEADSTRING_Z + 0.01 : -TABLE_SPEC.HALF_L + TABLE_SPEC.BALL_RADIUS + 0.01;
          cue.x = THREE.MathUtils.clamp(pt.x, -TABLE_SPEC.HALF_W + TABLE_SPEC.BALL_RADIUS + 0.01, TABLE_SPEC.HALF_W - TABLE_SPEC.BALL_RADIUS - 0.01);
          cue.z = THREE.MathUtils.clamp(pt.z, minZ, TABLE_SPEC.HALF_L - TABLE_SPEC.BALL_RADIUS - 0.01);
          this.sceneBuilder.syncBalls(this.physics.balls);
          this.sceneBuilder.updatePlacementOverlay({
            visible: true,
            x: cue.x,
            z: cue.z,
            valid,
            showKitchen: this.ballInHandBehindHeadstring,
            elapsed: this.elapsedTime,
          });
        }
        return;
      }

      if (this.phase === 'AIMING' && this.pointerMode) {
        const dx = e.clientX - this.pointerStart.x;
        const dy = e.clientY - this.pointerStart.y;
        const fine = e.shiftKey ? 0.25 : 1.0;

        // If user pulls clearly downward (> 28px and more vertical than horizontal), switch seamlessly into Pull-Back Charge!
        if (this.pointerMode === 'aim' && dy > 28 && dy > Math.abs(dx) * 1.35) {
          this.pointerMode = 'pullback';
          this.pointerStart.y = e.clientY - 12;
        }

        if (this.pointerMode === 'pullback') {
          const pullPx = Math.max(0, e.clientY - this.pointerStart.y);
          this.pullback = THREE.MathUtils.clamp(pullPx / 165, 0, 1);
          this.hud.updatePowerGauge({
            power: this.pullback,
            label: 'RELEASE TO STRIKE',
            readout: `${Math.round(this.pullback * 100)}%`,
          });
        } else {
          this.aimAngle = this.pointerStart.aimAngle - dx * 0.0055 * fine;
        }
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (!this.pointerMode) return;
      const mode = this.pointerMode;
      this.pointerMode = null;

      if (mode === 'place' && this.phase === 'BALL_IN_HAND') {
        const moved = Math.hypot(e.clientX - this.pointerStart.x, e.clientY - this.pointerStart.y);
        if (moved < 24) {
          this._confirmBallInHand();
        }
        return;
      }

      if (mode === 'pullback' && this.phase === 'AIMING') {
        if (this.pullback >= 0.08) {
          this._beginCueStrike(this.pullback);
        } else {
          this.pullback = 0;
        }
      }
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // Keyboard controls
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      this.keysDown.add(e.code);

      if (e.code === 'KeyC') {
        this.hud.callbacks.onCycleCamera();
        return;
      }
      if (e.code === 'KeyR') {
        this.hud.callbacks.onToggleReplay();
        return;
      }
      if (e.code === 'Escape' && this.phase === 'AIMING') {
        this.isChargingSpace = false;
        this.pullback = 0;
        return;
      }

      if (this.phase === 'TITLE' && (e.code === 'Space' || e.code === 'Enter')) {
        e.preventDefault();
        this.hud.hideTitleModal();
        this.startNewMatch();
        return;
      }

      if (!this._canLocalPlayerControlTurn()) return;

      if (this.phase === 'BALL_IN_HAND' && (e.code === 'Space' || e.code === 'Enter')) {
        e.preventDefault();
        this._confirmBallInHand();
        return;
      }

      if (this.phase === 'AIMING' && (e.code === 'Space' || e.code === 'Enter')) {
        e.preventDefault();
        if (!this.isChargingSpace) {
          this.isChargingSpace = true;
          this.spaceChargeDir = 1;
          this.pullback = Math.max(this.pullback, 0.08);
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keysDown.delete(e.code);
      if ((e.code === 'Space' || e.code === 'Enter') && this.isChargingSpace) {
        this.isChargingSpace = false;
        if (this.phase === 'AIMING' && this.pullback >= 0.08) {
          this._beginCueStrike(this.pullback);
        } else {
          this.pullback = 0;
        }
      }
    });
  }

  _handleMotionAimDelta(delta, _source, role) {
    if (this.phase !== 'AIMING') return;
    if (role === 'p2' && this.currentTurn !== 'opponent') return;
    if (role === 'p1' && this.currentTurn !== 'player' && !this.isMultiplayer) return;
    this.aimAngle += delta;
  }

  _handleMotionPullback(pull, _source, role) {
    if (this.phase !== 'AIMING') return;
    if (role === 'p2' && this.currentTurn !== 'opponent') return;
    this.pullback = THREE.MathUtils.clamp(pull, 0, 1);
    this.hud.updatePowerGauge({
      power: this.pullback,
      label: 'CUE DRAWN',
      readout: `${Math.round(this.pullback * 100)}%`,
    });
  }

  _handleMotionStroke(ev, role) {
    if (this.phase === 'TITLE') {
      this.hud.hideTitleModal();
      this.startNewMatch();
      return;
    }
    if (role === 'p2' && this.currentTurn !== 'opponent') return;
    if (role === 'p1' && this.currentTurn !== 'player' && !this.isMultiplayer) return;

    if (typeof ev.spinX === 'number' && typeof ev.spinY === 'number') {
      this.englishX = THREE.MathUtils.clamp(ev.spinX, -1, 1);
      this.englishY = THREE.MathUtils.clamp(ev.spinY, -1, 1);
      this.hud.setSpinIndicator(this.englishX, this.englishY);
    }
    if (this.phase === 'BALL_IN_HAND') {
      this._confirmBallInHand();
      return;
    }
    if (this.phase === 'AIMING') {
      if (Math.abs(ev.aimDelta || 0) > 0.001) {
        this.aimAngle += ev.aimDelta * 0.12;
      }
      this._beginCueStrike(ev.power ?? 0.65);
    }
  }

  // --- Main Update Loop ---

  update(dt) {
    this.elapsedTime += dt;
    this.phaseTimer += dt;

    // 1. Keyboard aim / charge / ball-in-hand nudging
    if (this._canLocalPlayerControlTurn()) {
      const fine = this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight') ? 0.25 : 1.0;
      if (this.phase === 'AIMING') {
        if (this.keysDown.has('ArrowLeft') || this.keysDown.has('KeyA')) {
          this.aimAngle += 1.55 * fine * dt;
        }
        if (this.keysDown.has('ArrowRight') || this.keysDown.has('KeyD')) {
          this.aimAngle -= 1.55 * fine * dt;
        }
        // On break shot, Q/E slides the cue ball laterally in the kitchen!
        if (this.isBreakShot) {
          const cue = this.physics.getCueBall();
          if (this.keysDown.has('KeyQ')) {
            this.physics.placeCueBall(cue.x - 0.55 * dt, cue.z, { behindHeadstring: true });
            this.sceneBuilder.syncBalls(this.physics.balls);
          }
          if (this.keysDown.has('KeyE')) {
            this.physics.placeCueBall(cue.x + 0.55 * dt, cue.z, { behindHeadstring: true });
            this.sceneBuilder.syncBalls(this.physics.balls);
          }
        }
        if (this.isChargingSpace) {
          this.pullback += this.spaceChargeDir * 1.12 * dt;
          if (this.pullback >= 1) { this.pullback = 1; this.spaceChargeDir = -1; }
          if (this.pullback <= 0.1) { this.pullback = 0.1; this.spaceChargeDir = 1; }
          this.hud.updatePowerGauge({
            power: this.pullback,
            label: 'RELEASE SPACE TO STRIKE',
            readout: `${Math.round(this.pullback * 100)}%`,
          });
        }
      } else if (this.phase === 'BALL_IN_HAND') {
        const cue = this.physics.getCueBall();
        const spd = 0.9 * dt;
        let moved = false;
        if (this.keysDown.has('ArrowLeft') || this.keysDown.has('KeyA')) { cue.x -= spd; moved = true; }
        if (this.keysDown.has('ArrowRight') || this.keysDown.has('KeyD')) { cue.x += spd; moved = true; }
        if (this.keysDown.has('ArrowUp') || this.keysDown.has('KeyW')) { cue.z -= spd; moved = true; }
        if (this.keysDown.has('ArrowDown') || this.keysDown.has('KeyS')) { cue.z += spd; moved = true; }
        if (moved) {
          const minZ = this.ballInHandBehindHeadstring ? TABLE_SPEC.HEADSTRING_Z + 0.01 : -TABLE_SPEC.HALF_L + TABLE_SPEC.BALL_RADIUS + 0.01;
          cue.x = THREE.MathUtils.clamp(cue.x, -TABLE_SPEC.HALF_W + TABLE_SPEC.BALL_RADIUS + 0.01, TABLE_SPEC.HALF_W - TABLE_SPEC.BALL_RADIUS - 0.01);
          cue.z = THREE.MathUtils.clamp(cue.z, minZ, TABLE_SPEC.HALF_L - TABLE_SPEC.BALL_RADIUS - 0.01);
          this.sceneBuilder.syncBalls(this.physics.balls);
        }
      }
    }

    // 2. AI Turn Update
    if (this._isAITurn()) {
      this._updateAITurn(dt);
    }

    // 3. Cue Thrust Animation -> Physics Strike
    let thrustOffset = 0;
    if (this.phase === 'SHOOTING' && this.thrustAnim.active) {
      this.thrustAnim.progress += dt * 7.8;
      const t = Math.min(1, this.thrustAnim.progress);
      // Smooth snap forward through the cue ball
      const drawStart = this.thrustAnim.power;
      this.pullback = THREE.MathUtils.lerp(drawStart, 0, Math.min(1, t * 1.45));
      thrustOffset = t > 0.62 ? Math.sin(((t - 0.62) / 0.38) * Math.PI) * 0.065 : 0;
      if (!this.thrustAnim.struck && t >= 0.68) {
        this.thrustAnim.struck = true;
        this._executePhysicsStrike(this.thrustAnim.power);
      }
    }

    // 4. Physics Step & Replay Recording
    if (this.phase === 'SIMULATING') {
      const isRemoteGuest = this.isMultiplayer && this.playerRole === 'p2' && this.roomStatus.p1Online;
      if (!isRemoteGuest) {
        this.physics.step(dt);
        this.sceneBuilder.syncBalls(this.physics.balls);
        if (this.replayFrames.length < 360) {
          this.replayFrames.push(this.physics.exportSnapshot());
        }
        if (this.phaseTimer > 0.25 && !this.physics.isAnyBallMoving()) {
          this._resolveTurnAfterSimulation();
        }
      }
    } else if (this.phase === 'REPLAY') {
      if (this.replayFrames.length > 0) {
        this.replayIndex += dt * 24; // ~0.4x smooth slow-motion replay
        if (this.replayIndex >= this.replayFrames.length) {
          this._exitReplay();
        } else {
          this.physics.applySnapshot(this.replayFrames[Math.floor(this.replayIndex)]);
          this.sceneBuilder.syncBalls(this.physics.balls);
        }
      }
    }

    // 5. Aim Guide, Cue Stick & Placement Ring visuals
    const cue = this.physics.getCueBall();
    const showAim = this.phase === 'AIMING' || this.phase === 'SHOOTING';
    const myGroup = this.tableGroup[this.currentTurn];
    const remainingCount = myGroup ? this.physics.getRemainingByGroup(myGroup).length : 7;
    const needsEight = Boolean(myGroup && remainingCount === 0);

    if (showAim && cue && !cue.pocketed) {
      const preview = this.physics.computeAimPreview(this.aimAngle, myGroup, needsEight);
      this.sceneBuilder.updateAimGuide({
        visible: this.phase === 'AIMING' && !this._isAITurn(),
        preview,
        difficulty: this.matchConfig.difficulty,
      });
      this.sceneBuilder.updateCueStick({
        visible: true,
        cueBall: cue,
        aimAngle: this.aimAngle,
        pullback: this.pullback,
        thrustOffset,
        englishX: this.englishX,
        englishY: this.englishY,
        activeSide: this.currentTurn,
      });
    } else {
      this.sceneBuilder.updateAimGuide({ visible: false });
      this.sceneBuilder.updateCueStick({ visible: false });
    }

    if (this.phase === 'BALL_IN_HAND' && cue) {
      const valid = this.physics.isBallPositionValid(cue.x, cue.z, { behindHeadstring: this.ballInHandBehindHeadstring });
      this.sceneBuilder.updatePlacementOverlay({
        visible: true,
        x: cue.x,
        z: cue.z,
        valid,
        showKitchen: this.ballInHandBehindHeadstring,
        elapsed: this.elapsedTime,
      });
    } else {
      this.sceneBuilder.updatePlacementOverlay({ visible: false });
    }

    // 6. Update VFX, Camera, and Mii Characters (camera first so sightline visibility has zero lag)
    this.sceneBuilder.updateVfx(dt, this.elapsedTime);
    this._updateCamera(dt);
    this._updateMiiActors(dt);

    // 8. Push periodic 1v1 sync if host
    if (this.isMultiplayer && this.playerRole === 'p1' && this.elapsedTime - this.lastSyncSentAt > 0.14) {
      this._pushRoomSync(false);
    }
  }

  _getActiveCameraMode() {
    return this.manualCameraMode || (
      this.phase === 'TITLE' ? 'TITLE_ORBIT'
        : this.phase === 'REPLAY' ? 'REPLAY_CAM'
          : this.phase === 'BALL_IN_HAND' ? 'TOP_DOWN'
            : (this.phase === 'SIMULATING' || this.phase === 'RACK_OVER' || this.phase === 'MATCH_OVER') ? 'TABLE_CAM'
              : 'AIM_CAM'
    );
  }

  _isActorBlockingCamera(actorPos, cue) {
    const cam = this.camera.position;
    // Hide if Mii is right in front of the camera lens
    const distToCam = Math.hypot(actorPos.x - cam.x, actorPos.z - cam.z);
    if (distToCam < 1.12) return true;

    if (!cue || cue.pocketed) return false;
    // Check if Mii lies along the camera -> cue ball sightline segment
    const segX = cue.x - cam.x;
    const segZ = cue.z - cam.z;
    const segLenSq = segX * segX + segZ * segZ;
    if (segLenSq < 0.01) return false;

    const proj = ((actorPos.x - cam.x) * segX + (actorPos.z - cam.z) * segZ) / segLenSq;
    if (proj > 0.02 && proj < 0.98) {
      const closestX = cam.x + segX * proj;
      const closestZ = cam.z + segZ * proj;
      const perpDist = Math.hypot(actorPos.x - closestX, actorPos.z - closestZ);
      if (perpDist < 0.56) return true;
    }
    return false;
  }

  _updateMiiActors(dt) {
    const cue = this.physics.getCueBall();
    const camMode = this._getActiveCameraMode();
    const shooter = this.currentTurn === 'player' ? this.playerMii : this.opponentMii;
    const watcher = this.currentTurn === 'player' ? this.opponentMii : this.playerMii;

    // Position active shooter beside/behind the cue stick in a realistic off-axis pool stance
    if (cue && !cue.pocketed) {
      const fwdX = Math.sin(this.aimAngle);
      const fwdZ = Math.cos(this.aimAngle);
      const backX = -fwdX;
      const backZ = -fwdZ;
      const rightX = -fwdZ;
      const rightZ = fwdX;

      let sx = cue.x + backX * 1.18 + rightX * 0.34;
      let sz = cue.z + backZ * 1.18 + rightZ * 0.34;
      // Push cleanly outside the hardwood rail footprint so Mii never clips into the table
      const marginX = TABLE_SPEC.HALF_W + 0.58;
      const marginZ = TABLE_SPEC.HALF_L + 0.58;
      if (Math.abs(sx) < marginX && Math.abs(sz) < marginZ) {
        const dx = marginX - Math.abs(sx);
        const dz = marginZ - Math.abs(sz);
        if (dx < dz) sx = Math.sign(sx || backX || 1) * marginX;
        else sz = Math.sign(sz || backZ || 1) * marginZ;
      }
      shooter.targetPos.set(sx, 0, sz);
      shooter.targetYaw = Math.atan2(cue.x - sx, cue.z - sz);
    }

    // Watcher stands gracefully beside the lounge perimeter looking at the center of the table
    const watchSide = watcher.role === 'player' ? 1 : -1;
    watcher.targetPos.set(watchSide * (TABLE_SPEC.HALF_W + 1.32), 0, watchSide * 0.65);
    watcher.targetYaw = Math.atan2(0 - watcher.targetPos.x, 0 - watcher.targetPos.z);

    for (const actor of [this.playerMii, this.opponentMii]) {
      const isShooter = actor === shooter && (this.phase === 'AIMING' || this.phase === 'SHOOTING');
      actor.pos.x = THREE.MathUtils.damp(actor.pos.x, actor.targetPos.x, 5.5, dt);
      actor.pos.z = THREE.MathUtils.damp(actor.pos.z, actor.targetPos.z, 5.5, dt);

      let yDiff = actor.targetYaw - actor.currentYaw;
      while (yDiff > Math.PI) yDiff -= Math.PI * 2;
      while (yDiff < -Math.PI) yDiff += Math.PI * 2;
      actor.currentYaw += yDiff * (1 - Math.exp(-7 * dt));

      // Celebration hop or gentle idle breathe
      let hopY = Math.abs(Math.sin(this.elapsedTime * 3.2 + actor.sideSign)) * 0.015;
      if (actor.reactionTimer > 0) {
        actor.reactionTimer = Math.max(0, actor.reactionTimer - dt);
        if (actor.reactionType === 'win') {
          hopY = Math.abs(Math.sin(this.elapsedTime * 11)) * 0.14;
        }
      }

      actor.root.position.set(actor.pos.x, hopY, actor.pos.z);
      actor.root.rotation.y = actor.currentYaw;

      // Lean forward over the rail while aiming
      const targetLean = isShooter ? 0.24 : 0.0;
      actor.leanAmount = THREE.MathUtils.damp(actor.leanAmount, targetLean, 7, dt);
      if (actor.model) {
        actor.model.rotation.x = actor.leanAmount;
      }

      // First-person POV clarity: hide the active shooter in AIM_CAM (and hide any Mii blocking the camera sightline)
      const hideForPov = camMode === 'AIM_CAM' && (isShooter || this._isActorBlockingCamera(actor.pos, cue));
      actor.root.visible = !hideForPov;

      updateCharacterContactShadow(actor, hopY);
      if (actor.shadowBlob) actor.shadowBlob.visible = !hideForPov;
      this.facialFX.updateActor(actor, dt, {
        ball: cue ? { pos: new THREE.Vector3(cue.x, cue.y, cue.z), inPlay: false } : null,
        phase: this.phase,
      });
    }
    this.facialFX.updateParticles(dt);
  }

  _updateCamera(dt) {
    const cue = this.physics.getCueBall();
    const mode = this._getActiveCameraMode();

    if (mode === 'TITLE_ORBIT') {
      const ang = this.elapsedTime * 0.24;
      _camTargetPos.set(Math.sin(ang) * 3.45, 2.42, Math.cos(ang) * 3.45);
      _camTargetLook.set(0, TABLE_SPEC.TABLE_TOP_Y + 0.06, 0);
    } else if (mode === 'TOP_DOWN') {
      _camTargetPos.set(0, 4.18, 0.08);
      _camTargetLook.set(0, TABLE_SPEC.TABLE_TOP_Y, 0);
    } else if (mode === 'TABLE_CAM') {
      const side = this.currentTurn === 'player' ? 1 : -1;
      _camTargetPos.set(side * 1.65, 2.68, side * 2.55);
      _camTargetLook.set(0, TABLE_SPEC.TABLE_TOP_Y, 0);
    } else if (mode === 'REPLAY_CAM' && cue) {
      const ang = this.elapsedTime * 0.55;
      _camTargetPos.set(cue.x + Math.sin(ang) * 1.45, TABLE_SPEC.TABLE_TOP_Y + 0.72, cue.z + Math.cos(ang) * 1.45);
      _camTargetLook.set(cue.x * 0.45, TABLE_SPEC.TABLE_TOP_Y + 0.04, cue.z * 0.45);
    } else if (cue && !cue.pocketed) {
      // Unobstructed Wii Sports Billiards cue-line aiming POV
      const backX = -Math.sin(this.aimAngle);
      const backZ = -Math.cos(this.aimAngle);
      _camTargetPos.set(
        cue.x + backX * 1.56,
        TABLE_SPEC.TABLE_TOP_Y + 0.76,
        cue.z + backZ * 1.56
      );
      _camTargetLook.set(
        cue.x + Math.sin(this.aimAngle) * 0.88,
        TABLE_SPEC.TABLE_TOP_Y + 0.02,
        cue.z + Math.cos(this.aimAngle) * 0.88
      );
    } else {
      _camTargetPos.set(0, 2.5, 2.95);
      _camTargetLook.set(0, TABLE_SPEC.TABLE_TOP_Y, 0);
    }

    const dampK = mode === 'AIM_CAM' ? 7.5 : 4.8;
    this.cameraPosSmooth.x = THREE.MathUtils.damp(this.cameraPosSmooth.x, _camTargetPos.x, dampK, dt);
    this.cameraPosSmooth.y = THREE.MathUtils.damp(this.cameraPosSmooth.y, _camTargetPos.y, dampK, dt);
    this.cameraPosSmooth.z = THREE.MathUtils.damp(this.cameraPosSmooth.z, _camTargetPos.z, dampK, dt);

    this.cameraLookSmooth.x = THREE.MathUtils.damp(this.cameraLookSmooth.x, _camTargetLook.x, dampK + 1.5, dt);
    this.cameraLookSmooth.y = THREE.MathUtils.damp(this.cameraLookSmooth.y, _camTargetLook.y, dampK + 1.5, dt);
    this.cameraLookSmooth.z = THREE.MathUtils.damp(this.cameraLookSmooth.z, _camTargetLook.z, dampK + 1.5, dt);

    // Subtle camera trauma shake on heavy break impacts
    let shakeX = 0, shakeY = 0;
    if (this.cameraTrauma > 0.002) {
      this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 1.6);
      const mag = this.cameraTrauma * this.cameraTrauma * 0.08;
      shakeX = (Math.random() - 0.5) * mag;
      shakeY = (Math.random() - 0.5) * mag;
    }

    this.camera.position.set(
      this.cameraPosSmooth.x + shakeX,
      this.cameraPosSmooth.y + shakeY,
      this.cameraPosSmooth.z
    );
    this.camera.lookAt(this.cameraLookSmooth);
  }

  // --- HUD & 1v1 Room Sync ---

  _getSpinLabel() {
    if (Math.hypot(this.englishX, this.englishY) < 0.16) return 'CENTER';
    const v = this.englishY > 0.25 ? 'FOLLOW' : this.englishY < -0.25 ? 'DRAW' : '';
    const h = this.englishX > 0.25 ? 'RIGHT' : this.englishX < -0.25 ? 'LEFT' : '';
    return [v, h].filter(Boolean).join(' + ') || 'ENGLISH';
  }

  _getObjectiveHint(turn) {
    const grp = this.tableGroup[turn];
    if (!grp) return 'Open Table — Sink Solids (1–7) or Stripes (9–15)';
    const rem = this.physics.getRemainingByGroup(grp).length;
    if (rem === 0) return 'Target: Pocket the 8-Ball to Win!';
    return `Target: ${grp === 'solids' ? 'Solids (1–7)' : 'Stripes (9–15)'} • ${rem} left`;
  }

  _syncHudAll() {
    const remainingSolids = this.physics.getRemainingByGroup('solids').map((b) => b.id);
    const remainingStripes = this.physics.getRemainingByGroup('stripes').map((b) => b.id);
    const eightRemaining = !this.physics.getBallById(8)?.pocketed;

    this.hud.updatePoolScoreboard({
      playerRacks: this.score.playerRacks,
      opponentRacks: this.score.opponentRacks,
      racksToWin: this.matchConfig.racksToWin,
      currentTurn: this.currentTurn,
      tableGroup: this.tableGroup,
      remainingSolids,
      remainingStripes,
      eightRemaining,
      phase: this.phase,
      isBreakShot: this.isBreakShot,
      opponentName: this.isMultiplayer ? 'Player 2' : (this.matchConfig.difficulty === 'pro' ? 'Matt' : 'Club AI'),
    });

    if (this.phase === 'BALL_IN_HAND') {
      this.hud.updatePowerGauge({
        power: 0,
        label: 'BALL IN HAND',
        readout: 'CLICK TABLE TO PLACE',
      });
    } else if (this.phase === 'AIMING') {
      this.hud.updatePowerGauge({
        power: this.pullback,
        label: this.isBreakShot ? 'BREAK SHOT (DRAG / SPACE)' : 'DRAG DOWN OR HOLD SPACE',
        readout: this._getSpinLabel(),
      });
    }
  }

  _broadcastAndShowBanner(text, style = 'style-gold', subText = '', durationMs = 1500) {
    this.bannerSeq++;
    this.lastBannerBroadcast = { seq: this.bannerSeq, text, style, subText };
    this.hud.showCenterBanner(text, { style, subText, durationMs });
  }

  _pushRoomSync(force = false) {
    if (!this.isMultiplayer || this.roomId === 'default' || this.playerRole !== 'p1') return;
    if (!force && this.elapsedTime - this.lastSyncSentAt < 0.14) return;
    this.lastSyncSentAt = this.elapsedTime;
    fetch('/api/match/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        room: this.roomId,
        snapshot: {
          phase: this.phase,
          currentTurn: this.currentTurn,
          isBreakShot: this.isBreakShot,
          tableGroup: this.tableGroup,
          score: this.score,
          aimAngle: this.aimAngle,
          pullback: this.pullback,
          englishX: this.englishX,
          englishY: this.englishY,
          balls: this.physics.exportSnapshot(),
          banner: this.lastBannerBroadcast,
        },
      }),
    }).catch(() => {});
  }

  _handleRoomStateUpdate(data) {
    if (!data) return;
    this.roomStatus = {
      ...this.roomStatus,
      roomId: data.roomId || this.roomId,
      p1Online: Boolean(data.p1Online),
      p2Online: Boolean(data.p2Online),
      p1Phone: Boolean(data.p1PhoneConnected),
      p2Phone: Boolean(data.p2PhoneConnected),
      tunnelUrl: data.tunnelUrl || this.roomStatus.tunnelUrl,
      hostName: data.hostName,
      guestName: data.guestName,
      isMultiplayer: this.isMultiplayer,
    };
    this.hud.updateMultiplayerRoomInfo(this.roomStatus);

    // Remote P2 mirror authoritative state from P1 host
    if (this.playerRole === 'p2' && data.snapshot && data.snapshotSeq > this.lastAppliedSnapshotSeq) {
      this.lastAppliedSnapshotSeq = data.snapshotSeq;
      const snap = data.snapshot;
      if (snap.balls) {
        this.physics.applySnapshot(snap.balls);
        this.sceneBuilder.syncBalls(this.physics.balls);
      }
      if (snap.phase) this.phase = snap.phase;
      if (snap.currentTurn) this.currentTurn = snap.currentTurn;
      if (typeof snap.isBreakShot === 'boolean') this.isBreakShot = snap.isBreakShot;
      if (snap.tableGroup) this.tableGroup = snap.tableGroup;
      if (snap.score) this.score = snap.score;
      if (typeof snap.aimAngle === 'number' && this.currentTurn !== 'opponent') {
        this.aimAngle = snap.aimAngle;
      }
      if (snap.banner && snap.banner.seq > this.bannerSeq) {
        this.bannerSeq = snap.banner.seq;
        this.hud.showCenterBanner(snap.banner.text, { style: snap.banner.style, subText: snap.banner.subText, durationMs: 1500 });
      }
      this._syncHudAll();
    }
  }

  _onResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }
}

const engine = new NeonPoolEngine();
window.__NEON_POOL_ENGINE__ = engine;
engine.loadAssetsAndStart();
export default NeonPoolEngine;
