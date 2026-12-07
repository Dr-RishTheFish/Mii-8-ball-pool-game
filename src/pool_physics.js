import * as THREE from 'three';

export const TABLE_SPEC = Object.freeze({
  HALF_W: 0.72,
  HALF_L: 1.44,
  TABLE_TOP_Y: 0.84,
  BALL_RADIUS: 0.038,
  HEADSTRING_Z: 0.72,
  FOOT_SPOT_Z: -0.72,
  CORNER_POCKET_R: 0.088,
  SIDE_POCKET_R: 0.084,
  CORNER_GAP: 0.112,
  SIDE_GAP: 0.094,
  MIN_SHOT_SPEED: 0.65,
  MAX_SHOT_SPEED: 7.55,
  SUBSTEP_DT: 1 / 240,
});

export const POCKETS = Object.freeze([
  { id: 0, name: 'Top-Left', x: -TABLE_SPEC.HALF_W - 0.012, z: -TABLE_SPEC.HALF_L - 0.012, r: TABLE_SPEC.CORNER_POCKET_R, corner: true },
  { id: 1, name: 'Top-Right', x: TABLE_SPEC.HALF_W + 0.012, z: -TABLE_SPEC.HALF_L - 0.012, r: TABLE_SPEC.CORNER_POCKET_R, corner: true },
  { id: 2, name: 'Mid-Left', x: -TABLE_SPEC.HALF_W - 0.028, z: 0, r: TABLE_SPEC.SIDE_POCKET_R, corner: false },
  { id: 3, name: 'Mid-Right', x: TABLE_SPEC.HALF_W + 0.028, z: 0, r: TABLE_SPEC.SIDE_POCKET_R, corner: false },
  { id: 4, name: 'Bottom-Left', x: -TABLE_SPEC.HALF_W - 0.012, z: TABLE_SPEC.HALF_L + 0.012, r: TABLE_SPEC.CORNER_POCKET_R, corner: true },
  { id: 5, name: 'Bottom-Right', x: TABLE_SPEC.HALF_W + 0.012, z: TABLE_SPEC.HALF_L + 0.012, r: TABLE_SPEC.CORNER_POCKET_R, corner: true },
]);

// Cushion jaw bumper vertices around pocket mouths for authentic corner/side deflections
const HW = TABLE_SPEC.HALF_W;
const HL = TABLE_SPEC.HALF_L;
const CG = TABLE_SPEC.CORNER_GAP;
const SG = TABLE_SPEC.SIDE_GAP;

export const JAW_BUMPERS = Object.freeze([
  // Top-left corner jaws
  { x: -HW + CG, z: -HL, r: 0.018 },
  { x: -HW, z: -HL + CG, r: 0.018 },
  // Top-right corner jaws
  { x: HW - CG, z: -HL, r: 0.018 },
  { x: HW, z: -HL + CG, r: 0.018 },
  // Bottom-left corner jaws
  { x: -HW + CG, z: HL, r: 0.018 },
  { x: -HW, z: HL - CG, r: 0.018 },
  // Bottom-right corner jaws
  { x: HW - CG, z: HL, r: 0.018 },
  { x: HW, z: HL - CG, r: 0.018 },
  // Mid-left side jaws
  { x: -HW, z: -SG, r: 0.018 },
  { x: -HW, z: SG, r: 0.018 },
  // Mid-right side jaws
  { x: HW, z: -SG, r: 0.018 },
  { x: HW, z: SG, r: 0.018 },
]);

export function getBallGroup(id) {
  if (id === 0) return 'cue';
  if (id === 8) return 'eight';
  if (id >= 1 && id <= 7) return 'solids';
  if (id >= 9 && id <= 15) return 'stripes';
  return 'unknown';
}

const _rollAxis = new THREE.Vector3();
const _deltaQuat = new THREE.Quaternion();

export class PoolPhysicsEngine {
  constructor(callbacks = {}) {
    this.onBallCollision = typeof callbacks.onBallCollision === 'function' ? callbacks.onBallCollision : null;
    this.onRailHit = typeof callbacks.onRailHit === 'function' ? callbacks.onRailHit : null;
    this.onPocketDrop = typeof callbacks.onPocketDrop === 'function' ? callbacks.onPocketDrop : null;
    this.balls = [];
    this.turnTelemetry = this._createEmptyTelemetry(false);
    this.accumulator = 0;
    this.resetRack();
  }

  _createEmptyTelemetry(isBreak = false) {
    return {
      isBreak,
      firstBallHit: null,
      pocketedThisTurn: [],
      railContactsAfterHit: 0,
      ballsHitRailOnBreak: new Set(),
      cueScratched: false,
      maxImpactSpeed: 0,
      totalCollisions: 0,
    };
  }

  resetRack() {
    this.balls = [];
    const R = TABLE_SPEC.BALL_RADIUS;
    const Y = TABLE_SPEC.TABLE_TOP_Y + R;

    // 0: Cue ball behind headstring
    this.balls.push(this._makeBall(0, 0, Y, TABLE_SPEC.HEADSTRING_Z + 0.14));

    // Standard 8-ball triangle rack:
    // Row 0 (apex at foot spot): 1 solid
    // Row 2 center: 8-ball
    // Row 4 corners: one solid, one stripe
    const rackOrder = [
      1,
      9, 2,
      3, 8, 10,
      11, 4, 12, 5,
      6, 13, 14, 7, 15,
    ];

    const gap = 0.0014;
    const stepX = R * 2 + gap;
    const stepZ = Math.sqrt(3) * (R + gap * 0.5);
    let idx = 0;
    for (let row = 0; row < 5; row++) {
      const z = TABLE_SPEC.FOOT_SPOT_Z - row * stepZ;
      for (let col = 0; col <= row; col++) {
        const x = (col - row * 0.5) * stepX;
        const id = rackOrder[idx++];
        this.balls.push(this._makeBall(id, x, Y, z));
      }
    }

    // Sort balls by ID so this.balls[id] === ball with id
    this.balls.sort((a, b) => a.id - b.id);
    this.turnTelemetry = this._createEmptyTelemetry(true);
  }

  _makeBall(id, x, y, z) {
    const q = new THREE.Quaternion();
    // Slight varied initial orientation for object balls so numbers are nicely visible
    if (id > 0) {
      q.setFromEuler(new THREE.Euler(-0.35 + (id % 3) * 0.22, (id * 0.65) % (Math.PI * 2), 0.12));
    }
    return {
      id,
      x,
      y,
      z,
      vx: 0,
      vz: 0,
      spinX: 0, // world-space rolling/follow velocity component X
      spinZ: 0, // world-space rolling/follow velocity component Z
      spinSide: 0, // Y-axis English rad/s
      quat: q,
      pocketed: false,
      dropping: false,
      dropProgress: 0,
      dropPocketId: -1,
      dropStartX: x,
      dropStartZ: z,
    };
  }

  getCueBall() {
    return this.balls[0];
  }

  getBallById(id) {
    return this.balls[id] || null;
  }

  getRemainingByGroup(group) {
    return this.balls.filter((b) => b.id > 0 && !b.pocketed && getBallGroup(b.id) === group);
  }

  isBallPositionValid(x, z, { behindHeadstring = false, ignoreCue = true } = {}) {
    const R = TABLE_SPEC.BALL_RADIUS;
    const pad = R + 0.006;
    if (x < -HW + pad || x > HW - pad) return false;
    if (z < -HL + pad || z > HL - pad) return false;
    if (behindHeadstring && z < TABLE_SPEC.HEADSTRING_Z) return false;
    // Keep away from pocket mouths
    for (const p of POCKETS) {
      if (Math.hypot(x - p.x, z - p.z) < p.r + R * 0.55) return false;
    }
    const minDist = R * 2.08;
    for (const b of this.balls) {
      if (ignoreCue && b.id === 0) continue;
      if (b.pocketed || b.dropping) continue;
      if (Math.hypot(x - b.x, z - b.z) < minDist) return false;
    }
    return true;
  }

  findNearestValidCueSpot(targetX, targetZ, behindHeadstring = false) {
    const R = TABLE_SPEC.BALL_RADIUS;
    const minZ = behindHeadstring ? TABLE_SPEC.HEADSTRING_Z + 0.01 : -HL + R + 0.02;
    const cx = THREE.MathUtils.clamp(targetX, -HW + R + 0.02, HW - R - 0.02);
    const cz = THREE.MathUtils.clamp(targetZ, minZ, HL - R - 0.02);
    if (this.isBallPositionValid(cx, cz, { behindHeadstring })) {
      return { x: cx, z: cz };
    }
    for (let rad = 0.04; rad <= 0.65; rad += 0.035) {
      for (let a = 0; a < 16; a++) {
        const ang = (a / 16) * Math.PI * 2;
        const tx = cx + Math.cos(ang) * rad;
        const tz = cz + Math.sin(ang) * rad;
        if (this.isBallPositionValid(tx, tz, { behindHeadstring })) {
          return { x: tx, z: tz };
        }
      }
    }
    return { x: 0, z: behindHeadstring ? TABLE_SPEC.HEADSTRING_Z + 0.16 : 0.45 };
  }

  placeCueBall(x, z, { behindHeadstring = false } = {}) {
    const spot = this.findNearestValidCueSpot(x, z, behindHeadstring);
    const cue = this.balls[0];
    cue.x = spot.x;
    cue.z = spot.z;
    cue.y = TABLE_SPEC.TABLE_TOP_Y + TABLE_SPEC.BALL_RADIUS;
    cue.vx = 0;
    cue.vz = 0;
    cue.spinX = 0;
    cue.spinZ = 0;
    cue.spinSide = 0;
    cue.pocketed = false;
    cue.dropping = false;
    cue.dropProgress = 0;
    cue.dropPocketId = -1;
    return spot;
  }

  respotBall(id) {
    const b = this.balls[id];
    if (!b) return;
    const spot = this.findNearestValidCueSpot(0, TABLE_SPEC.FOOT_SPOT_Z, false);
    b.x = spot.x;
    b.z = spot.z;
    b.y = TABLE_SPEC.TABLE_TOP_Y + TABLE_SPEC.BALL_RADIUS;
    b.vx = 0;
    b.vz = 0;
    b.spinX = 0;
    b.spinZ = 0;
    b.spinSide = 0;
    b.pocketed = false;
    b.dropping = false;
    b.dropProgress = 0;
  }

  strikeCueBall({ aimAngle, power = 0.65, englishX = 0, englishY = 0, isBreak = false }) {
    const cue = this.balls[0];
    if (!cue || cue.pocketed) return;
    const p = THREE.MathUtils.clamp(Number(power) || 0.5, 0.08, 1.0);
    const speed = TABLE_SPEC.MIN_SHOT_SPEED + Math.pow(p, 1.15) * (TABLE_SPEC.MAX_SHOT_SPEED - TABLE_SPEC.MIN_SHOT_SPEED);
    const dirX = Math.sin(aimAngle);
    const dirZ = Math.cos(aimAngle);

    cue.vx = dirX * speed;
    cue.vz = dirZ * speed;

    // Topspin (englishY > 0) gives excess forward spin; backspin (englishY < 0) gives reverse spin
    const followFactor = THREE.MathUtils.clamp(Number(englishY) || 0, -1, 1);
    const sideFactor = THREE.MathUtils.clamp(Number(englishX) || 0, -1, 1);
    cue.spinX = dirX * speed * followFactor * 1.15;
    cue.spinZ = dirZ * speed * followFactor * 1.15;
    cue.spinSide = sideFactor * speed * 2.2;

    this.turnTelemetry = this._createEmptyTelemetry(isBreak);
    return { speed, dirX, dirZ };
  }

  isAnyBallMoving() {
    for (const b of this.balls) {
      if (b.dropping) return true;
      if (b.pocketed) continue;
      if (b.vx * b.vx + b.vz * b.vz > 0.00018) return true;
      if (b.spinX * b.spinX + b.spinZ * b.spinZ > 0.0012) return true;
    }
    return false;
  }

  step(dt) {
    const clamped = Math.min(Math.max(dt, 0), 0.06);
    this.accumulator += clamped;
    const subDt = TABLE_SPEC.SUBSTEP_DT;
    let steps = 0;
    while (this.accumulator >= subDt && steps < 18) {
      this._substep(subDt);
      this.accumulator -= subDt;
      steps++;
    }
    if (steps >= 18) this.accumulator = 0;
  }

  _substep(dt) {
    const R = TABLE_SPEC.BALL_RADIUS;
    const Y = TABLE_SPEC.TABLE_TOP_Y + R;

    // 1. Update dropping animations + active ball motion & spin forces
    for (const b of this.balls) {
      if (b.dropping) {
        b.dropProgress = Math.min(1, b.dropProgress + dt * 3.4);
        const p = POCKETS[b.dropPocketId] || POCKETS[0];
        const t = b.dropProgress;
        b.x = THREE.MathUtils.lerp(b.dropStartX, p.x, Math.min(1, t * 1.35));
        b.z = THREE.MathUtils.lerp(b.dropStartZ, p.z, Math.min(1, t * 1.35));
        b.y = Y - t * t * 0.24;
        if (b.dropProgress >= 1) {
          b.dropping = false;
          b.pocketed = true;
          b.vx = 0;
          b.vz = 0;
        }
        continue;
      }
      if (b.pocketed) continue;

      // Apply follow / draw spin acceleration (cue ball transfers spin into linear motion smoothly)
      const spinMag = Math.hypot(b.spinX, b.spinZ);
      if (spinMag > 0.005) {
        const accel = 2.65;
        const pull = Math.min(spinMag, accel * dt);
        const ux = b.spinX / spinMag;
        const uz = b.spinZ / spinMag;
        b.vx += ux * pull * 0.72;
        b.vz += uz * pull * 0.72;
        b.spinX -= ux * pull;
        b.spinZ -= uz * pull;
      } else {
        b.spinX = 0;
        b.spinZ = 0;
      }

      // Subtle swerve from heavy side English at medium-low speed
      const speed = Math.hypot(b.vx, b.vz);
      if (Math.abs(b.spinSide) > 0.08 && speed > 0.12 && speed < 3.5) {
        const perpX = -b.vz / speed;
        const perpZ = b.vx / speed;
        const swerve = b.spinSide * 0.022 * dt;
        b.vx += perpX * swerve;
        b.vz += perpZ * swerve;
      }
      b.spinSide *= Math.exp(-1.15 * dt);

      // Integrate position
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      b.y = Y;

      // Cloth rolling friction + viscous drag
      const curSpeed = Math.hypot(b.vx, b.vz);
      if (curSpeed > 0.0001) {
        const decel = (0.44 + curSpeed * 0.16) * dt;
        const nextSpeed = Math.max(0, curSpeed - decel);
        const scale = nextSpeed / curSpeed;
        b.vx *= scale;
        b.vz *= scale;

        // Visual 3D rolling quaternion
        const dist = curSpeed * dt;
        _rollAxis.set(b.vz / curSpeed, 0, -b.vx / curSpeed).normalize();
        _deltaQuat.setFromAxisAngle(_rollAxis, dist / R);
        b.quat.premultiply(_deltaQuat);
        if (Math.abs(b.spinSide) > 0.02) {
          _rollAxis.set(0, 1, 0);
          _deltaQuat.setFromAxisAngle(_rollAxis, b.spinSide * dt);
          b.quat.premultiply(_deltaQuat);
        }
        b.quat.normalize();
      } else {
        b.vx = 0;
        b.vz = 0;
      }

      // Check pocket capture BEFORE rail clamping
      let captured = false;
      for (const p of POCKETS) {
        const dx = b.x - p.x;
        const dz = b.z - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist < p.r) {
          b.dropping = true;
          b.dropProgress = 0;
          b.dropPocketId = p.id;
          b.dropStartX = b.x;
          b.dropStartZ = b.z;
          b.vx *= 0.25;
          b.vz *= 0.25;
          b.spinX = 0;
          b.spinZ = 0;
          b.spinSide = 0;
          if (b.id === 0) {
            this.turnTelemetry.cueScratched = true;
          } else {
            this.turnTelemetry.pocketedThisTurn.push(b.id);
          }
          if (this.onPocketDrop) {
            this.onPocketDrop(b, p);
          }
          captured = true;
          break;
        }
      }
      if (captured) continue;

      // Rail / Cushion collisions (respecting pocket mouth gaps)
      this._resolveRailCollisions(b, R);
    }

    // 2. Ball-to-ball elastic collisions
    const minDist = R * 2;
    const minDistSq = minDist * minDist;
    for (let i = 0; i < this.balls.length; i++) {
      const a = this.balls[i];
      if (a.pocketed || a.dropping) continue;
      for (let j = i + 1; j < this.balls.length; j++) {
        const b = this.balls[j];
        if (b.pocketed || b.dropping) continue;

        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dSq = dx * dx + dz * dz;
        if (dSq >= minDistSq || dSq < 1e-10) continue;

        const dist = Math.sqrt(dSq);
        const nx = dx / dist;
        const nz = dz / dist;

        // Positional separation
        const overlap = minDist - dist;
        a.x -= nx * overlap * 0.501;
        a.z -= nz * overlap * 0.501;
        b.x += nx * overlap * 0.501;
        b.z += nz * overlap * 0.501;

        // Relative velocity along normal
        const rvx = a.vx - b.vx;
        const rvz = a.vz - b.vz;
        const relNorm = rvx * nx + rvz * nz;
        if (relNorm <= 0) continue;

        const restitution = 0.945;
        const impulse = relNorm * (0.5 + 0.5 * restitution);
        a.vx -= impulse * nx;
        a.vz -= impulse * nz;
        b.vx += impulse * nx;
        b.vz += impulse * nz;

        // Slight throw from side English on cue ball collision
        if (a.id === 0 && Math.abs(a.spinSide) > 0.05) {
          const tx = -nz;
          const tz = nx;
          const throwAmt = THREE.MathUtils.clamp(a.spinSide * 0.015, -0.18, 0.18);
          b.vx += tx * throwAmt * Math.min(1, relNorm);
          b.vz += tz * throwAmt * Math.min(1, relNorm);
          a.spinSide *= 0.72;
        }

        // Telemetry tracking
        if ((a.id === 0 || b.id === 0) && this.turnTelemetry.firstBallHit === null) {
          this.turnTelemetry.firstBallHit = a.id === 0 ? b.id : a.id;
        }
        this.turnTelemetry.totalCollisions++;
        if (relNorm > this.turnTelemetry.maxImpactSpeed) {
          this.turnTelemetry.maxImpactSpeed = relNorm;
        }
        if (this.onBallCollision && relNorm > 0.06) {
          this.onBallCollision(a, b, relNorm, (a.x + b.x) * 0.5, (a.z + b.z) * 0.5);
        }
      }
    }
  }

  _resolveRailCollisions(b, R) {
    const rest = 0.81;
    let hitRail = false;
    let hitSpeed = 0;

    // Jaw bumpers near pocket mouths
    for (const jaw of JAW_BUMPERS) {
      const dx = b.x - jaw.x;
      const dz = b.z - jaw.z;
      const minD = R + jaw.r;
      const dSq = dx * dx + dz * dz;
      if (dSq < minD * minD && dSq > 1e-9) {
        const d = Math.sqrt(dSq);
        const nx = dx / d;
        const nz = dz / d;
        b.x = jaw.x + nx * minD;
        b.z = jaw.z + nz * minD;
        const vn = b.vx * nx + b.vz * nz;
        if (vn < 0) {
          b.vx -= (1 + rest) * vn * nx;
          b.vz -= (1 + rest) * vn * nz;
          hitRail = true;
          hitSpeed = Math.max(hitSpeed, -vn);
        }
      }
    }

    const inCornerZ = Math.abs(b.z) > HL - CG;
    const inSideZ = Math.abs(b.z) < SG;
    const inCornerX = Math.abs(b.x) > HW - CG;

    // Left / Right long cushions
    if (!inCornerZ && !inSideZ) {
      if (b.x - R < -HW) {
        b.x = -HW + R;
        if (b.vx < 0) {
          hitSpeed = Math.max(hitSpeed, -b.vx);
          b.vx = -b.vx * rest;
          // Side English shifts Z rebound along left rail
          b.vz += b.spinSide * 0.085;
          b.spinSide *= 0.55;
          hitRail = true;
        }
      } else if (b.x + R > HW) {
        b.x = HW - R;
        if (b.vx > 0) {
          hitSpeed = Math.max(hitSpeed, b.vx);
          b.vx = -b.vx * rest;
          b.vz -= b.spinSide * 0.085;
          b.spinSide *= 0.55;
          hitRail = true;
        }
      }
    }

    // Top / Bottom short cushions
    if (!inCornerX) {
      if (b.z - R < -HL) {
        b.z = -HL + R;
        if (b.vz < 0) {
          hitSpeed = Math.max(hitSpeed, -b.vz);
          b.vz = -b.vz * rest;
          b.vx -= b.spinSide * 0.085;
          b.spinSide *= 0.55;
          hitRail = true;
        }
      } else if (b.z + R > HL) {
        b.z = HL - R;
        if (b.vz > 0) {
          hitSpeed = Math.max(hitSpeed, b.vz);
          b.vz = -b.vz * rest;
          b.vx += b.spinSide * 0.085;
          b.spinSide *= 0.55;
          hitRail = true;
        }
      }
    }

    // Hard outer safety clamp (prevents escaping behind pocket mouths if ball somehow misses drop trigger)
    const maxBoundX = HW + 0.06;
    const maxBoundZ = HL + 0.06;
    if (Math.abs(b.x) > maxBoundX || Math.abs(b.z) > maxBoundZ) {
      // Snap into nearest pocket
      let nearest = POCKETS[0];
      let bestD = Infinity;
      for (const p of POCKETS) {
        const d = Math.hypot(b.x - p.x, b.z - p.z);
        if (d < bestD) {
          bestD = d;
          nearest = p;
        }
      }
      b.dropping = true;
      b.dropProgress = 0;
      b.dropPocketId = nearest.id;
      b.dropStartX = b.x;
      b.dropStartZ = b.z;
      if (b.id === 0) this.turnTelemetry.cueScratched = true;
      else this.turnTelemetry.pocketedThisTurn.push(b.id);
      if (this.onPocketDrop) this.onPocketDrop(b, nearest);
      return;
    }

    if (hitRail) {
      if (this.turnTelemetry.firstBallHit !== null) {
        this.turnTelemetry.railContactsAfterHit++;
      }
      if (this.turnTelemetry.isBreak && b.id > 0) {
        this.turnTelemetry.ballsHitRailOnBreak.add(b.id);
      }
      if (this.onRailHit && hitSpeed > 0.08) {
        this.onRailHit(b, hitSpeed);
      }
    }
  }

  /**
   * Computes exact swept-circle first contact along aimAngle for adaptive 3D aim guidelines.
   */
  computeAimPreview(aimAngle, activeGroup = null, needsEightBall = false) {
    const cue = this.balls[0];
    if (!cue || cue.pocketed) return null;
    const R = TABLE_SPEC.BALL_RADIUS;
    const dx = Math.sin(aimAngle);
    const dz = Math.cos(aimAngle);

    // 1. Rail intersection distance
    let bestT = Infinity;
    let railNormalX = 0;
    let railNormalZ = 0;
    const minX = -HW + R;
    const maxX = HW - R;
    const minZ = -HL + R;
    const maxZ = HL - R;

    if (dx < -1e-6) {
      const t = (minX - cue.x) / dx;
      if (t > 0.001 && t < bestT) { bestT = t; railNormalX = 1; railNormalZ = 0; }
    } else if (dx > 1e-6) {
      const t = (maxX - cue.x) / dx;
      if (t > 0.001 && t < bestT) { bestT = t; railNormalX = -1; railNormalZ = 0; }
    }
    if (dz < -1e-6) {
      const t = (minZ - cue.z) / dz;
      if (t > 0.001 && t < bestT) { bestT = t; railNormalX = 0; railNormalZ = 1; }
    } else if (dz > 1e-6) {
      const t = (maxZ - cue.z) / dz;
      if (t > 0.001 && t < bestT) { bestT = t; railNormalX = 0; railNormalZ = -1; }
    }

    // 2. Swept circle intersection against all object balls (radius 2R)
    let hitBall = null;
    const twoR = R * 2;
    const twoRSq = twoR * twoR;
    for (const b of this.balls) {
      if (b.id === 0 || b.pocketed || b.dropping) continue;
      const ocX = b.x - cue.x;
      const ocZ = b.z - cue.z;
      const proj = ocX * dx + ocZ * dz;
      if (proj <= 0) continue;
      const perpSq = ocX * ocX + ocZ * ocZ - proj * proj;
      if (perpSq >= twoRSq) continue;
      const thc = Math.sqrt(Math.max(0, twoRSq - perpSq));
      const t = proj - thc;
      if (t > 0.001 && t < bestT) {
        bestT = t;
        hitBall = b;
      }
    }

    const ghostX = cue.x + dx * bestT;
    const ghostZ = cue.z + dz * bestT;

    if (hitBall) {
      const nx = (hitBall.x - ghostX) / twoR;
      const nz = (hitBall.z - ghostZ) / twoR;
      const dot = dx * nx + dz * nz;
      // Cue tangent deflection vector
      let tx = dx - dot * nx;
      let tz = dz - dot * nz;
      const tLen = Math.hypot(tx, tz);
      if (tLen > 1e-4) { tx /= tLen; tz /= tLen; }

      const grp = getBallGroup(hitBall.id);
      let isLegalTarget = true;
      if (needsEightBall) {
        isLegalTarget = hitBall.id === 8;
      } else if (activeGroup) {
        isLegalTarget = grp === activeGroup;
      } else {
        // Open table: any solid or stripe is legal; 8-ball is foul!
        isLegalTarget = hitBall.id !== 8;
      }

      return {
        hitType: 'ball',
        cueX: cue.x,
        cueZ: cue.z,
        ghostX,
        ghostZ,
        dist: bestT,
        targetBallId: hitBall.id,
        targetX: hitBall.x,
        targetZ: hitBall.z,
        objectDirX: nx,
        objectDirZ: nz,
        cueDeflectX: tx,
        cueDeflectZ: tz,
        cutCos: Math.max(0, dot),
        isLegalTarget,
      };
    }

    // Rail reflection
    const dotN = dx * railNormalX + dz * railNormalZ;
    const rx = dx - 2 * dotN * railNormalX;
    const rz = dz - 2 * dotN * railNormalZ;
    return {
      hitType: 'rail',
      cueX: cue.x,
      cueZ: cue.z,
      ghostX,
      ghostZ,
      dist: bestT,
      targetBallId: null,
      railReflectX: rx,
      railReflectZ: rz,
      isLegalTarget: true,
    };
  }

  /**
   * Full WPA/APA 8-Ball rules arbiter evaluated once all balls stop rolling.
   */
  evaluateTurnRules({ currentTurn, tableGroup, wasBreakShot }) {
    const t = this.turnTelemetry;
    const otherTurn = currentTurn === 'player' ? 'opponent' : 'player';
    const myGroup = tableGroup[currentTurn];
    const oppGroup = tableGroup[otherTurn];
    const myRemainingBefore = myGroup
      ? this.balls.filter((b) => getBallGroup(b.id) === myGroup && (!b.pocketed || t.pocketedThisTurn.includes(b.id))).length
      : 7;
    const shootingForEight = Boolean(myGroup && myRemainingBefore === 0);

    const pottedSolids = t.pocketedThisTurn.filter((id) => getBallGroup(id) === 'solids');
    const pottedStripes = t.pocketedThisTurn.filter((id) => getBallGroup(id) === 'stripes');
    const pottedEight = t.pocketedThisTurn.includes(8);

    // 1. Break Shot Rules
    if (wasBreakShot) {
      const legalBreak = t.pocketedThisTurn.length > 0 || t.ballsHitRailOnBreak.size >= 4;
      if (pottedEight) {
        if (t.cueScratched) {
          this.respotBall(8);
          return {
            outcome: 'FOUL',
            nextTurn: otherTurn,
            ballInHand: true,
            behindHeadstring: false,
            reason: 'Scratch on break! 8-ball re-spotted.',
            banner: 'Foul! Ball in Hand',
            newTableGroup: { ...tableGroup },
          };
        }
        // Standard rule: re-spot 8-ball and shooter keeps turn
        this.respotBall(8);
        return {
          outcome: 'CONTINUE',
          nextTurn: currentTurn,
          ballInHand: false,
          reason: '8-Ball potted on break — re-spotted! Shoot again.',
          banner: 'Great Break!',
          newTableGroup: { ...tableGroup },
        };
      }
      if (t.cueScratched) {
        return {
          outcome: 'FOUL',
          nextTurn: otherTurn,
          ballInHand: true,
          behindHeadstring: false,
          reason: 'Cue ball scratched on the break!',
          banner: 'Scratch! Ball in Hand',
          newTableGroup: { ...tableGroup },
        };
      }
      if (!legalBreak) {
        return {
          outcome: 'FOUL',
          nextTurn: otherTurn,
          ballInHand: true,
          behindHeadstring: false,
          reason: 'Soft break — fewer than 4 balls hit a rail.',
          banner: 'Break Foul! Ball in Hand',
          newTableGroup: { ...tableGroup },
        };
      }
      if (pottedSolids.length > 0 || pottedStripes.length > 0) {
        // Table stays OPEN after break in official 8-ball!
        return {
          outcome: 'CONTINUE',
          nextTurn: currentTurn,
          ballInHand: false,
          reason: 'Ball potted on break! Table is still open.',
          banner: 'Nice Break!',
          newTableGroup: { ...tableGroup },
        };
      }
      return {
        outcome: 'TURN_SWITCH',
        nextTurn: otherTurn,
        ballInHand: false,
        reason: 'Clean break — open table.',
        banner: null,
        newTableGroup: { ...tableGroup },
      };
    }

    // 2. Check standard fouls
    let foulReason = null;
    if (t.cueScratched) {
      foulReason = 'Scratch — cue ball pocketed!';
    } else if (t.firstBallHit === null) {
      foulReason = 'Foul — no object ball contacted!';
    } else if (shootingForEight && t.firstBallHit !== 8) {
      foulReason = 'Foul — must hit the 8-ball first!';
    } else if (!shootingForEight && myGroup && getBallGroup(t.firstBallHit) !== myGroup) {
      foulReason = `Foul — must hit ${myGroup === 'solids' ? 'Solids' : 'Stripes'} first!`;
    } else if (!myGroup && t.firstBallHit === 8) {
      foulReason = 'Foul — cannot hit the 8-ball first on open table!';
    } else if (t.pocketedThisTurn.length === 0 && t.railContactsAfterHit === 0) {
      foulReason = 'Foul — no ball reached a rail after contact!';
    }

    // 3. 8-Ball Pocketed Resolution
    if (pottedEight) {
      if (shootingForEight && !foulReason) {
        return {
          outcome: 'RACK_WIN',
          winner: currentTurn,
          nextTurn: currentTurn,
          ballInHand: false,
          reason: '8-Ball pocketed cleanly!',
          banner: currentTurn === 'player' ? 'Rack Won!' : 'Opponent Wins Rack!',
          newTableGroup: { ...tableGroup },
        };
      }
      return {
        outcome: 'RACK_LOSS',
        winner: otherTurn,
        nextTurn: otherTurn,
        ballInHand: false,
        reason: shootingForEight
          ? 'Foul on the 8-Ball — rack lost!'
          : '8-Ball pocketed early — rack lost!',
        banner: '8-Ball Foul!',
        newTableGroup: { ...tableGroup },
      };
    }

    // 4. Foul Handling (Ball in Hand)
    if (foulReason) {
      return {
        outcome: 'FOUL',
        nextTurn: otherTurn,
        ballInHand: true,
        behindHeadstring: false,
        reason: foulReason,
        banner: t.cueScratched ? 'Scratch! Ball in Hand' : 'Foul! Ball in Hand',
        newTableGroup: { ...tableGroup },
      };
    }

    // 5. Open Table Group Assignment
    const nextGroup = { ...tableGroup };
    if (!myGroup && (pottedSolids.length > 0 || pottedStripes.length > 0)) {
      // Assign based on first potted group (if mixed, prioritize majority or first potted)
      const firstNonEight = t.pocketedThisTurn.find((id) => id !== 8);
      const claimed = firstNonEight ? getBallGroup(firstNonEight) : (pottedSolids.length >= pottedStripes.length ? 'solids' : 'stripes');
      nextGroup[currentTurn] = claimed;
      nextGroup[otherTurn] = claimed === 'solids' ? 'stripes' : 'solids';
      return {
        outcome: 'CONTINUE',
        nextTurn: currentTurn,
        ballInHand: false,
        claimedGroup: claimed,
        reason: `${claimed === 'solids' ? 'Solids (1–7)' : 'Stripes (9–15)'} claimed!`,
        banner: claimed === 'solids' ? 'Solids Claimed!' : 'Stripes Claimed!',
        newTableGroup: nextGroup,
      };
    }

    // 6. Legal Turn Continuation
    const pottedOwn = myGroup === 'solids'
      ? pottedSolids.length > 0
      : myGroup === 'stripes'
        ? pottedStripes.length > 0
        : false;

    if (pottedOwn) {
      const remainingAfter = this.getRemainingByGroup(myGroup).length;
      return {
        outcome: 'CONTINUE',
        nextTurn: currentTurn,
        ballInHand: false,
        reason: remainingAfter === 0 ? 'Group cleared — shoot the 8-Ball!' : 'Nice pot! Shoot again.',
        banner: remainingAfter === 0 ? '8-Ball Next!' : (t.pocketedThisTurn.length > 1 ? 'Double Pot!' : 'Nice Shot!'),
        newTableGroup: nextGroup,
      };
    }

    return {
      outcome: 'TURN_SWITCH',
      nextTurn: otherTurn,
      ballInHand: false,
      reason: 'Turn passes.',
      banner: null,
      newTableGroup: nextGroup,
    };
  }

  /**
   * Tactical AI Shot Solver for Casual AI & Pro AI (Matt).
   */
  computeAIShot({ difficulty = 'casual', aiGroup = null, isBreak = false, ballInHand = false }) {
    const isPro = difficulty === 'pro';
    const R = TABLE_SPEC.BALL_RADIUS;

    if (isBreak) {
      const cueSpot = { x: (Math.random() - 0.5) * 0.14, z: TABLE_SPEC.HEADSTRING_Z + 0.14 };
      const apex = this.balls.find((b) => !b.pocketed && b.id > 0 && Math.abs(b.z - TABLE_SPEC.FOOT_SPOT_Z) < 0.08) || this.balls[1];
      const baseAngle = Math.atan2(apex.x - cueSpot.x, apex.z - cueSpot.z);
      const jitter = (Math.random() - 0.5) * (isPro ? 0.014 : 0.045);
      return {
        cueSpot,
        aimAngle: baseAngle + jitter,
        power: isPro ? 0.96 : 0.86,
        englishX: 0,
        englishY: 0.25,
      };
    }

    const myBalls = aiGroup ? this.getRemainingByGroup(aiGroup) : this.balls.filter((b) => b.id > 0 && b.id !== 8 && !b.pocketed);
    const targets = myBalls.length > 0 ? myBalls : this.balls.filter((b) => b.id === 8 && !b.pocketed);

    // If Ball in Hand, try placing cue ball at ideal position behind best target
    let bestCueSpot = null;
    if (ballInHand && targets.length > 0) {
      let bestHandScore = -Infinity;
      for (const ball of targets) {
        for (const p of POCKETS) {
          const toPx = p.x - ball.x;
          const toPz = p.z - ball.z;
          const pDist = Math.hypot(toPx, toPz);
          if (pDist < 0.05) continue;
          const ux = toPx / pDist;
          const uz = toPz / pDist;
          if (!this._isSegmentClear(ball.x, ball.z, p.x, p.z, ball.id, 0)) continue;
          const candidateX = ball.x - ux * 0.36;
          const candidateZ = ball.z - uz * 0.36;
          if (!this.isBallPositionValid(candidateX, candidateZ, { behindHeadstring: false })) continue;
          const score = 100 - pDist * 28;
          if (score > bestHandScore) {
            bestHandScore = score;
            bestCueSpot = { x: candidateX, z: candidateZ };
          }
        }
      }
      if (!bestCueSpot) {
        bestCueSpot = this.findNearestValidCueSpot(0, 0.35, false);
      }
    }

    const cue = bestCueSpot || this.balls[0];
    let bestShot = null;
    let bestScore = -Infinity;

    for (const ball of targets) {
      for (const p of POCKETS) {
        const toPx = p.x - ball.x;
        const toPz = p.z - ball.z;
        const distBP = Math.hypot(toPx, toPz);
        if (distBP < 0.04) continue;
        const ux = toPx / distBP;
        const uz = toPz / distBP;

        // Ghost ball point
        const gx = ball.x - ux * (R * 2);
        const gz = ball.z - uz * (R * 2);
        if (Math.abs(gx) > HW - R || Math.abs(gz) > HL - R) continue;

        const toGx = gx - cue.x;
        const toGz = gz - cue.z;
        const distCG = Math.hypot(toGx, toGz);
        if (distCG < 0.03) continue;
        const cx = toGx / distCG;
        const cz = toGz / distCG;

        const cutCos = cx * ux + cz * uz;
        if (cutCos < (isPro ? 0.28 : 0.42)) continue;

        // Clear path checks
        if (!this._isSegmentClear(cue.x, cue.z, gx, gz, 0, ball.id)) continue;
        if (!this._isSegmentClear(ball.x, ball.z, p.x, p.z, ball.id, 0)) continue;

        const score = cutCos * 120 - distCG * 18 - distBP * 22 + (p.corner ? 6 : 0);
        if (score > bestScore) {
          bestScore = score;
          const exactAngle = Math.atan2(toGx, toGz);
          const neededPower = THREE.MathUtils.clamp(0.32 + (distCG + distBP) * 0.17 + (1 - cutCos) * 0.16, 0.34, 0.84);
          bestShot = {
            cueSpot: bestCueSpot,
            aimAngle: exactAngle,
            power: neededPower,
            englishX: 0,
            englishY: isPro ? (cutCos > 0.82 ? -0.15 : 0.15) : 0,
          };
        }
      }
    }

    // Fallback: hit closest unobstructed legal ball
    if (!bestShot && targets.length > 0) {
      let chosen = targets[0];
      let minDist = Infinity;
      for (const b of targets) {
        const d = Math.hypot(b.x - cue.x, b.z - cue.z);
        if (d < minDist) {
          minDist = d;
          chosen = b;
        }
      }
      bestShot = {
        cueSpot: bestCueSpot,
        aimAngle: Math.atan2(chosen.x - cue.x, chosen.z - cue.z),
        power: 0.56,
        englishX: 0,
        englishY: 0,
      };
    }

    if (!bestShot) {
      return { cueSpot: bestCueSpot, aimAngle: Math.PI, power: 0.55, englishX: 0, englishY: 0 };
    }

    // Apply human-like aim jitter based on difficulty
    const maxJitter = isPro ? 0.011 : 0.044;
    bestShot.aimAngle += (Math.random() - 0.5) * 2 * maxJitter;
    bestShot.power = THREE.MathUtils.clamp(bestShot.power + (Math.random() - 0.5) * (isPro ? 0.05 : 0.12), 0.28, 0.92);
    return bestShot;
  }

  _isSegmentClear(x1, z1, x2, z2, ignoreIdA, ignoreIdB) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-6) return true;
    const clearance = TABLE_SPEC.BALL_RADIUS * 2.02;
    const clearanceSq = clearance * clearance;

    for (const b of this.balls) {
      if (b.pocketed || b.dropping || b.id === ignoreIdA || b.id === ignoreIdB) continue;
      const t = THREE.MathUtils.clamp(((b.x - x1) * dx + (b.z - z1) * dz) / lenSq, 0, 1);
      const px = x1 + t * dx;
      const pz = z1 + t * dz;
      const distSq = (b.x - px) * (b.x - px) + (b.z - pz) * (b.z - pz);
      if (distSq < clearanceSq) return false;
    }
    return true;
  }

  exportSnapshot() {
    return this.balls.map((b) => ({
      id: b.id,
      x: Number(b.x.toFixed(4)),
      y: Number(b.y.toFixed(4)),
      z: Number(b.z.toFixed(4)),
      qx: Number(b.quat.x.toFixed(4)),
      qy: Number(b.quat.y.toFixed(4)),
      qz: Number(b.quat.z.toFixed(4)),
      qw: Number(b.quat.w.toFixed(4)),
      p: b.pocketed ? 1 : 0,
      d: b.dropping ? 1 : 0,
    }));
  }

  applySnapshot(arr) {
    if (!Array.isArray(arr)) return;
    for (const item of arr) {
      const b = this.balls[item.id];
      if (!b) continue;
      b.x = item.x;
      b.y = item.y;
      b.z = item.z;
      if (typeof item.qx === 'number') {
        b.quat.set(item.qx, item.qy, item.qz, item.qw);
      }
      b.pocketed = Boolean(item.p);
      b.dropping = Boolean(item.d);
      b.vx = 0;
      b.vz = 0;
    }
  }
}

export default PoolPhysicsEngine;
