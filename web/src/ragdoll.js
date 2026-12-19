// Lightweight 6-Bone Active & Floppy Verlet Ragdoll Solver for CAGE JAM / Ragdoll Soccer 3D.
// Zero extra meshes / draw calls, zero Three.js imports, and zero per-frame heap allocations.
// Drives an existing player rig's articulated pivots:
//   bodyPivot, spinePivot, headGroup, leftArmPivot, rightArmPivot, leftLegPivot, rightLegPivot.

const NODE_PELVIS = 0;
const NODE_CHEST = 1;
const NODE_HEAD = 2;
const NODE_LEFT_HAND = 3;
const NODE_RIGHT_HAND = 4;
const NODE_LEFT_FOOT = 5;
const NODE_RIGHT_FOOT = 6;
const NODE_COUNT = 7;

// Inverse masses per node (pelvis slightly heavier so torso anchors smoothly).
const INV_MASS = new Float32Array([
  0.55, // pelvis
  0.90, // chest
  1.10, // head
  1.35, // leftHand
  1.35, // rightHand
  1.25, // leftFoot
  1.25, // rightFoot
]);

// Rod constraints [a, b, restLen] matching tall lanky ~2.45m Roblox Ragdoll Soccer rig.
const ROD_CONSTRAINTS = [
  [NODE_PELVIS, NODE_CHEST, 0.70],
  [NODE_CHEST, NODE_HEAD, 0.50],
  [NODE_CHEST, NODE_LEFT_HAND, 0.86],
  [NODE_CHEST, NODE_RIGHT_HAND, 0.86],
  [NODE_PELVIS, NODE_LEFT_FOOT, 1.15],
  [NODE_PELVIS, NODE_RIGHT_FOOT, 1.15],
];

// Minimum-distance cross-braces [a, b, minLen] so limbs stay hilariously floppy without collapsing.
const MIN_CONSTRAINTS = [
  [NODE_PELVIS, NODE_HEAD, 1.05],
  [NODE_LEFT_HAND, NODE_RIGHT_HAND, 0.48],
  [NODE_LEFT_FOOT, NODE_RIGHT_FOOT, 0.30],
];

const SOLVER_ITERATIONS = 3;
const DEFAULT_GRAVITY = 28.0;
const DEFAULT_BOUNCE = 0.52;
const FLOOR_Y = 0.14;
const NODE_RADIUS = 0.14;
const PELVIS_ANCHOR_Y = 1.15;
const TELEPORT_DIST_SQ = 25.0; // > 5.0m snaps nodes cleanly.
const GET_UP_DURATION = 0.42;
const INV_SQRT2 = Math.SQRT1_2;

// Indices inside _lastPose (25 floats).
const POSE_BODY_PX = 0;
const POSE_BODY_PY = 1;
const POSE_BODY_PZ = 2;
const POSE_BODY_RX = 3;
const POSE_BODY_RY = 4;
const POSE_BODY_RZ = 5;
const POSE_SPINE_PY = 6;
const POSE_SPINE_RX = 7;
const POSE_SPINE_RY = 8;
const POSE_SPINE_RZ = 9;
const POSE_HEAD_RX = 10;
const POSE_HEAD_RY = 11;
const POSE_HEAD_RZ = 12;
const POSE_LA_RX = 13;
const POSE_LA_RY = 14;
const POSE_LA_RZ = 15;
const POSE_RA_RX = 16;
const POSE_RA_RY = 17;
const POSE_RA_RZ = 18;
const POSE_LL_PY = 19;
const POSE_LL_RX = 20;
const POSE_LL_RZ = 21;
const POSE_RL_PY = 22;
const POSE_RL_RX = 23;
const POSE_RL_RZ = 24;
const POSE_SIZE = 25;

function clamp(v, lo, hi) {
  if (!Number.isFinite(v)) return 0;
  return v < lo ? lo : v > hi ? hi : v;
}

function safeNum(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback;
}

function wrapAngle(a) {
  if (!Number.isFinite(a)) return 0;
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function lerpAngle(a, b, t) {
  const diff = wrapAngle(b - a);
  return a + diff * t;
}

// Fast deterministic LCG helper for varied tumble impulses without Math.random GC overhead.
function nextRand(seedState) {
  const s = (Math.imul(seedState, 1664525) + 1013904223) >>> 0;
  return s;
}

export class PlayerRagdoll {
  constructor(seed = 1) {
    // 7 Verlet point-mass nodes in world space (xyz interleaved).
    this.pos = new Float32Array(NODE_COUNT * 3);
    this.prev = new Float32Array(NODE_COUNT * 3);

    // Saved floppy pose used during scramble get-up blend (0.42s).
    this._lastPose = new Float32Array(POSE_SIZE);
    this._tmpVec = new Float32Array(3);
    this._outEuler = new Float32Array(2);

    this._wasRagdoll = false;
    this._initialized = false;
    this.getUpBlend = 0; // 1 -> 0 over GET_UP_DURATION seconds
    this._tumblePhase = 0;
    this._seed = (seed | 0) * 747796405 + 2891336453;

    // Active-ragdoll velocity tracking & 2nd-order spring-damper wobble states.
    this._prevVx = 0;
    this._prevVy = 0;
    this._prevVz = 0;
    this._hasPrevVel = false;

    this._chestPitch = 0;
    this._chestPitchVel = 0;
    this._chestRoll = 0;
    this._chestRollVel = 0;

    this._headPitch = 0;
    this._headPitchVel = 0;
    this._headRoll = 0;
    this._headRollVel = 0;
    this._headBob = 0;
    this._headBobVel = 0;

    this._armSwingL = 0;
    this._armSwingLVel = 0;
    this._armSwingR = 0;
    this._armSwingRVel = 0;
    this._armFlare = 0;
    this._armFlareVel = 0;
  }

  reset() {
    this.pos.fill(0);
    this.prev.fill(0);
    this._lastPose.fill(0);
    this._wasRagdoll = false;
    this._initialized = false;
    this.getUpBlend = 0;
    this._tumblePhase = 0;
    this._prevVx = 0;
    this._prevVy = 0;
    this._prevVz = 0;
    this._hasPrevVel = false;
    this._chestPitch = 0;
    this._chestPitchVel = 0;
    this._chestRoll = 0;
    this._chestRollVel = 0;
    this._headPitch = 0;
    this._headPitchVel = 0;
    this._headRoll = 0;
    this._headRollVel = 0;
    this._headBob = 0;
    this._headBobVel = 0;
    this._armSwingL = 0;
    this._armSwingLVel = 0;
    this._armSwingR = 0;
    this._armSwingRVel = 0;
    this._armFlare = 0;
    this._armFlareVel = 0;
  }

  isRagdollActive() {
    return this._wasRagdoll;
  }

  // Rotate scratch vector _tmpVec around X/Y/Z in place.
  _rotX(angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const y = this._tmpVec[1];
    const z = this._tmpVec[2];
    this._tmpVec[1] = c * y - s * z;
    this._tmpVec[2] = s * y + c * z;
  }

  _rotY(angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const x = this._tmpVec[0];
    const z = this._tmpVec[2];
    this._tmpVec[0] = c * x + s * z;
    this._tmpVec[2] = -s * x + c * z;
  }

  _rotZ(angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const x = this._tmpVec[0];
    const y = this._tmpVec[1];
    this._tmpVec[0] = c * x - s * y;
    this._tmpVec[1] = s * x + c * y;
  }

  // Align local +Y rest axis to normalized direction (dx, dy, dz) under Rx(rx) * Rz(rz).
  _dirToUpEuler(dx, dy, dz) {
    const lenSq = dx * dx + dy * dy + dz * dz;
    if (!Number.isFinite(lenSq) || lenSq < 1e-6) {
      this._outEuler[0] = 0;
      this._outEuler[1] = 0;
      return;
    }
    const inv = 1.0 / Math.sqrt(lenSq);
    const nx = dx * inv;
    const ny = dy * inv;
    const nz = dz * inv;
    const horizYZ = Math.sqrt(ny * ny + nz * nz);
    const rx = Math.atan2(nz, ny);
    const rz = -Math.atan2(nx, horizYZ);
    this._outEuler[0] = Number.isFinite(rx) ? rx : 0;
    this._outEuler[1] = Number.isFinite(rz) ? rz : 0;
  }

  // Align local -Y rest axis (arms & legs hanging down) to direction (dx, dy, dz) under Rx(rx) * Rz(rz).
  _dirToDownEuler(dx, dy, dz) {
    const lenSq = dx * dx + dy * dy + dz * dz;
    if (!Number.isFinite(lenSq) || lenSq < 1e-6) {
      this._outEuler[0] = 0;
      this._outEuler[1] = 0;
      return;
    }
    const inv = 1.0 / Math.sqrt(lenSq);
    const nx = dx * inv;
    const ny = dy * inv;
    const nz = dz * inv;
    const horizYZ = Math.sqrt(ny * ny + nz * nz);
    const rx = Math.atan2(-nz, -ny);
    const rz = Math.atan2(nx, horizYZ);
    this._outEuler[0] = Number.isFinite(rx) ? rx : 0;
    this._outEuler[1] = Number.isFinite(rz) ? rz : 0;
  }

  _setNode(i, x, y, z) {
    const idx = i * 3;
    this.pos[idx] = x;
    this.pos[idx + 1] = y;
    this.pos[idx + 2] = z;
    this.prev[idx] = x;
    this.prev[idx + 1] = y;
    this.prev[idx + 2] = z;
  }

  _shiftPrev(i, dvx, dvy, dvz, dt) {
    const idx = i * 3;
    this.prev[idx] -= dvx * dt;
    this.prev[idx + 1] -= dvy * dt;
    this.prev[idx + 2] -= dvz * dt;
  }

  _randSigned() {
    this._seed = nextRand(this._seed);
    return ((this._seed >>> 8) / 16777216.0) * 2.0 - 1.0;
  }

  _initNodesFromPose(x, y, z, rot, scale, vx, vy, vz, ragdollSpin, dt) {
    const s = clamp(scale, 0.5, 2.5);
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const pelY = Math.max(FLOOR_Y + 0.05, y + PELVIS_ANCHOR_Y * s);

    // Local right = (cosR, 0, -sinR), local forward = (sinR, 0, cosR).
    const rx = cosR;
    const rz = -sinR;
    const fx = sinR;
    const fz = cosR;

    this._setNode(NODE_PELVIS, x, pelY, z);
    this._setNode(NODE_CHEST, x + fx * 0.09 * s, pelY + 0.70 * s, z + fz * 0.09 * s);
    this._setNode(NODE_HEAD, x + fx * 0.16 * s, pelY + 1.20 * s, z + fz * 0.16 * s);
    this._setNode(NODE_LEFT_HAND, x - rx * 0.58 * s, pelY + 0.36 * s, z - rz * 0.58 * s);
    this._setNode(NODE_RIGHT_HAND, x + rx * 0.58 * s, pelY + 0.36 * s, z + rz * 0.58 * s);
    this._setNode(NODE_LEFT_FOOT, x - rx * 0.20 * s, Math.max(FLOOR_Y, pelY - 1.15 * s), z - rz * 0.20 * s);
    this._setNode(NODE_RIGHT_FOOT, x + rx * 0.20 * s, Math.max(FLOOR_Y, pelY - 1.15 * s), z + rz * 0.20 * s);

    // Inject base velocity + huge 3D pitch/roll tumbling angular impulse!
    const spinMag = Math.abs(ragdollSpin) > 0.2
      ? clamp(ragdollSpin, -22, 22)
      : (this._randSigned() >= 0 ? 1 : -1) * 11.5;
    const stepDt = clamp(dt, 0.012, 0.033);
    const hSpd = Math.hypot(vx, vz);
    // Align pitch flip axis with actual launch velocity (vx, vz), or backflip if stationary.
    const lx = hSpd > 0.8 ? vx / hSpd : -fx;
    const lz = hSpd > 0.8 ? vz / hSpd : -fz;
    const perpX = -lz;
    const perpZ = lx;
    const pitchKick = clamp(hSpd * 0.95 + 7.5, 7.5, 18.0);
    const rollKick = spinMag * 0.72 + this._randSigned() * 3.8;
    const airborneLaunch = y > 0.15 || vy > 2.0;

    for (let i = 0; i < NODE_COUNT; i++) {
      this._shiftPrev(i, vx, vy, vz, stepDt);
    }

    // Chest & head whip backward/sideways (and dive down mid-air) for instant head-over-heels flip!
    this._shiftPrev(
      NODE_CHEST,
      -lx * pitchKick * 0.72 + perpX * rollKick * 0.45,
      airborneLaunch ? -2.8 : 0.9,
      -lz * pitchKick * 0.72 + perpZ * rollKick * 0.45,
      stepDt
    );
    this._shiftPrev(
      NODE_HEAD,
      -lx * pitchKick * 1.15 + perpX * rollKick * 0.75,
      airborneLaunch ? -4.2 : 1.4,
      -lz * pitchKick * 1.15 + perpZ * rollKick * 0.75,
      stepDt
    );

    // Arms windmill wildly outward and upward!
    this._shiftPrev(
      NODE_LEFT_HAND,
      -rx * (6.2 + this._randSigned() * 2.8) + lx * rollKick * 0.55 + fx * spinMag * 0.45,
      7.2 + this._randSigned() * 3.2,
      -rz * (6.2 + this._randSigned() * 2.8) + lz * rollKick * 0.55 + fz * spinMag * 0.45,
      stepDt
    );
    this._shiftPrev(
      NODE_RIGHT_HAND,
      rx * (6.2 + this._randSigned() * 2.8) - lx * rollKick * 0.55 - fx * spinMag * 0.45,
      7.2 + this._randSigned() * 3.2,
      rz * (6.2 + this._randSigned() * 2.8) - lz * rollKick * 0.55 - fz * spinMag * 0.45,
      stepDt
    );

    // Feet kick high ABOVE the head asymmetrically for dramatic cartwheel flips!
    this._shiftPrev(
      NODE_LEFT_FOOT,
      lx * (pitchKick * 1.05 + 4.0) - perpX * rollKick * 0.65,
      10.8 + this._randSigned() * 2.8,
      lz * (pitchKick * 1.05 + 4.0) - perpZ * rollKick * 0.65,
      stepDt
    );
    this._shiftPrev(
      NODE_RIGHT_FOOT,
      lx * (pitchKick * 0.75 + 2.0) + perpX * rollKick * 0.65,
      8.8 + this._randSigned() * 2.8,
      lz * (pitchKick * 0.75 + 2.0) + perpZ * rollKick * 0.65,
      stepDt
    );

    this._initialized = true;
  }

  _nodesAreInvalid() {
    for (let i = 0; i < NODE_COUNT * 3; i++) {
      if (!Number.isFinite(this.pos[i]) || !Number.isFinite(this.prev[i])) {
        return true;
      }
    }
    return false;
  }

  _solveRod(a, b, restLen) {
    const ia = a * 3;
    const ib = b * 3;
    const dx = this.pos[ib] - this.pos[ia];
    const dy = this.pos[ib + 1] - this.pos[ia + 1];
    const dz = this.pos[ib + 2] - this.pos[ia + 2];
    const distSq = dx * dx + dy * dy + dz * dz;
    if (!Number.isFinite(distSq) || distSq < 1e-8) {
      // Degenerate overlap: gently separate along Y to avoid NaNs.
      this.pos[ib + 1] += restLen * 0.5;
      return;
    }
    const dist = Math.sqrt(distSq);
    const diff = (dist - restLen) / dist;
    const wA = INV_MASS[a];
    const wB = INV_MASS[b];
    const wSum = wA + wB;
    const kA = (wA / wSum) * diff;
    const kB = (wB / wSum) * diff;
    this.pos[ia] += dx * kA;
    this.pos[ia + 1] += dy * kA;
    this.pos[ia + 2] += dz * kA;
    this.pos[ib] -= dx * kB;
    this.pos[ib + 1] -= dy * kB;
    this.pos[ib + 2] -= dz * kB;
  }

  _solveMinDist(a, b, minLen) {
    const ia = a * 3;
    const ib = b * 3;
    const dx = this.pos[ib] - this.pos[ia];
    const dy = this.pos[ib + 1] - this.pos[ia + 1];
    const dz = this.pos[ib + 2] - this.pos[ia + 2];
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq >= minLen * minLen) return;
    if (!Number.isFinite(distSq) || distSq < 1e-8) {
      this.pos[ia] -= minLen * 0.25;
      this.pos[ib] += minLen * 0.25;
      return;
    }
    const dist = Math.sqrt(distSq);
    const diff = (dist - minLen) / dist;
    const wA = INV_MASS[a];
    const wB = INV_MASS[b];
    const wSum = wA + wB;
    const kA = (wA / wSum) * diff * 0.65;
    const kB = (wB / wSum) * diff * 0.65;
    this.pos[ia] += dx * kA;
    this.pos[ia + 1] += dy * kA;
    this.pos[ia + 2] += dz * kA;
    this.pos[ib] -= dx * kB;
    this.pos[ib + 1] -= dy * kB;
    this.pos[ib + 2] -= dz * kB;
  }

  _collideNode(i, bounds, obstacles, bounce) {
    const idx = i * 3;
    let nx = this.pos[idx];
    let ny = this.pos[idx + 1];
    let nz = this.pos[idx + 2];
    let ox = this.prev[idx];
    let oy = this.prev[idx + 1];
    let oz = this.prev[idx + 2];

    // 1. Floor collision (y >= FLOOR_Y) with restitution & turf friction.
    if (ny < FLOOR_Y) {
      const vy = ny - oy;
      const vx = nx - ox;
      const vz = nz - oz;
      ny = FLOOR_Y;
      oy = ny + vy * bounce;
      // Turf friction dampens sliding speed slightly on contact.
      ox = nx - vx * 0.80;
      oz = nz - vz * 0.80;
    }

    // 2. Pitch wall boundaries (+/- halfLength, +/- halfWidth, optional cornerBevel).
    if (bounds) {
      const halfL = safeNum(bounds.halfLength, 90.0) - NODE_RADIUS;
      const halfW = safeNum(bounds.halfWidth, 56.0) - NODE_RADIUS;
      const wallH = safeNum(bounds.wallHeight, 6.0);

      if (ny < wallH + 1.5) {
        if (nx > halfL) {
          const vx = nx - ox;
          nx = halfL;
          ox = nx + vx * bounce;
        } else if (nx < -halfL) {
          const vx = nx - ox;
          nx = -halfL;
          ox = nx + vx * bounce;
        }
        if (nz > halfW) {
          const vz = nz - oz;
          nz = halfW;
          oz = nz + vz * bounce;
        } else if (nz < -halfW) {
          const vz = nz - oz;
          nz = -halfW;
          oz = nz + vz * bounce;
        }

        const bevel = safeNum(bounds.cornerBevel, 0);
        if (bevel > 0) {
          const limit = (halfL + NODE_RADIUS) + (halfW + NODE_RADIUS) - bevel;
          for (let sx = -1; sx <= 1; sx += 2) {
            for (let sz = -1; sz <= 1; sz += 2) {
              const d = (limit - (sx * nx + sz * nz)) * INV_SQRT2;
              if (d < NODE_RADIUS) {
                const pen = NODE_RADIUS - d;
                const pushX = -sx * INV_SQRT2;
                const pushZ = -sz * INV_SQRT2;
                const vx = nx - ox;
                const vz = nz - oz;
                nx += pushX * pen;
                nz += pushZ * pen;
                const vn = vx * pushX + vz * pushZ;
                if (vn < 0) {
                  ox = nx - (vx - (1.0 + bounce) * vn * pushX);
                  oz = nz - (vz - (1.0 + bounce) * vn * pushZ);
                }
              }
            }
          }
        }
      }
    }

    // 3. Map obstacle collisions (cylinder / bumper / box).
    if (obstacles && obstacles.length > 0) {
      for (let k = 0; k < obstacles.length; k++) {
        const ob = obstacles[k];
        if (!ob) continue;
        const obY = safeNum(ob.y, 0);
        const obH = safeNum(ob.height, 2.5);
        if (ny > obY + obH + NODE_RADIUS || ny < obY - NODE_RADIUS) continue;
        const obBounce = Math.max(bounce, clamp(safeNum(ob.bounce, bounce), 0.15, 0.95));

        if (ob.type === 'box') {
          const hw = safeNum(ob.width, 1.0) * 0.5 + NODE_RADIUS;
          const hd = safeNum(ob.depth, 1.0) * 0.5 + NODE_RADIUS;
          const dx = nx - safeNum(ob.x, 0);
          const dz = nz - safeNum(ob.z, 0);
          if (Math.abs(dx) < hw && Math.abs(dz) < hd) {
            const penX = hw - Math.abs(dx);
            const penZ = hd - Math.abs(dz);
            if (penX < penZ) {
              const sign = dx >= 0 ? 1 : -1;
              const vx = nx - ox;
              nx = safeNum(ob.x, 0) + sign * hw;
              ox = nx + vx * obBounce;
            } else {
              const sign = dz >= 0 ? 1 : -1;
              const vz = nz - oz;
              nz = safeNum(ob.z, 0) + sign * hd;
              oz = nz + vz * obBounce;
            }
          }
        } else {
          // cylinder or bumper
          const r = safeNum(ob.radius, 1.0) + NODE_RADIUS;
          const dx = nx - safeNum(ob.x, 0);
          const dz = nz - safeNum(ob.z, 0);
          const dSq = dx * dx + dz * dz;
          if (dSq < r * r) {
            const d = dSq > 1e-6 ? Math.sqrt(dSq) : 0.001;
            const pxDir = dSq > 1e-6 ? dx / d : 1;
            const pzDir = dSq > 1e-6 ? dz / d : 0;
            const vx = nx - ox;
            const vz = nz - oz;
            nx = safeNum(ob.x, 0) + pxDir * r;
            nz = safeNum(ob.z, 0) + pzDir * r;
            const vn = vx * pxDir + vz * pzDir;
            if (vn < 0) {
              ox = nx - (vx - (1.0 + obBounce) * vn * pxDir);
              oz = nz - (vz - (1.0 + obBounce) * vn * pzDir);
            }
          }
        }
      }
    }

    this.pos[idx] = nx;
    this.pos[idx + 1] = ny;
    this.pos[idx + 2] = nz;
    this.prev[idx] = ox;
    this.prev[idx + 1] = oy;
    this.prev[idx + 2] = oz;
  }

  _saveRigPose(rig) {
    const p = this._lastPose;
    p[POSE_BODY_PX] = safeNum(rig.bodyPivot.position.x);
    p[POSE_BODY_PY] = safeNum(rig.bodyPivot.position.y);
    p[POSE_BODY_PZ] = safeNum(rig.bodyPivot.position.z);
    p[POSE_BODY_RX] = safeNum(rig.bodyPivot.rotation.x);
    p[POSE_BODY_RY] = safeNum(rig.bodyPivot.rotation.y);
    p[POSE_BODY_RZ] = safeNum(rig.bodyPivot.rotation.z);
    p[POSE_SPINE_PY] = safeNum(rig.spinePivot.position.y, 1.15);
    p[POSE_SPINE_RX] = safeNum(rig.spinePivot.rotation.x);
    p[POSE_SPINE_RY] = safeNum(rig.spinePivot.rotation.y);
    p[POSE_SPINE_RZ] = safeNum(rig.spinePivot.rotation.z);
    p[POSE_HEAD_RX] = safeNum(rig.headGroup.rotation.x);
    p[POSE_HEAD_RY] = safeNum(rig.headGroup.rotation.y);
    p[POSE_HEAD_RZ] = safeNum(rig.headGroup.rotation.z);
    p[POSE_LA_RX] = safeNum(rig.leftArmPivot.rotation.x);
    p[POSE_LA_RY] = safeNum(rig.leftArmPivot.rotation.y);
    p[POSE_LA_RZ] = safeNum(rig.leftArmPivot.rotation.z);
    p[POSE_RA_RX] = safeNum(rig.rightArmPivot.rotation.x);
    p[POSE_RA_RY] = safeNum(rig.rightArmPivot.rotation.y);
    p[POSE_RA_RZ] = safeNum(rig.rightArmPivot.rotation.z);
    p[POSE_LL_PY] = safeNum(rig.leftLegPivot.position.y, 1.15);
    p[POSE_LL_RX] = safeNum(rig.leftLegPivot.rotation.x);
    p[POSE_LL_RZ] = safeNum(rig.leftLegPivot.rotation.z);
    p[POSE_RL_PY] = safeNum(rig.rightLegPivot.position.y, 1.15);
    p[POSE_RL_RX] = safeNum(rig.rightLegPivot.rotation.x);
    p[POSE_RL_RZ] = safeNum(rig.rightLegPivot.rotation.z);
  }

  _beginGetUpIfNeeded(rig) {
    if (!this._wasRagdoll) return;
    this._saveRigPose(rig);
    this._wasRagdoll = false;
    this.getUpBlend = 1.0;
  }

  // Inject an immediate impact impulse (e.g. ragdoll event, shove, or aerial header!).
  applyImpulse(ix, iy, iz, spin = 0, targetNode = -1) {
    const fx = clamp(safeNum(ix), -28, 28);
    const fy = clamp(safeNum(iy), -28, 28);
    const fz = clamp(safeNum(iz), -28, 28);

    if (this._wasRagdoll && this._initialized) {
      const impDt = 0.022;
      if (targetNode >= 0 && targetNode < NODE_COUNT) {
        this._shiftPrev(targetNode, fx, fy, fz, impDt);
      } else {
        for (let i = 0; i < NODE_COUNT; i++) {
          const factor = i === NODE_PELVIS ? 0.5 : (i === NODE_HEAD ? 1.25 : 1.0);
          const sOff = (i % 2 === 0 ? 1 : -1) * clamp(safeNum(spin), -14, 14) * 0.25;
          this._shiftPrev(i, fx * factor + sOff, fy * factor, fz * factor - sOff, impDt);
        }
      }
      return;
    }

    // Active-ragdoll mode: kick spring-damper velocities for juicy instant reaction!
    if (targetNode === NODE_HEAD) {
      this._headPitchVel = clamp(this._headPitchVel + Math.hypot(fx, fz) * 2.2 + 5.5, -18, 18);
      this._headBobVel = clamp(this._headBobVel + fy * 0.06, -4, 4);
      this._chestPitchVel = clamp(this._chestPitchVel + 3.2, -12, 12);
    } else {
      this._chestPitchVel = clamp(this._chestPitchVel + clamp(fz, -10, 10) * 0.85, -14, 14);
      this._chestRollVel = clamp(this._chestRollVel - clamp(fx, -10, 10) * 0.85, -14, 14);
      this._headPitchVel = clamp(this._headPitchVel + clamp(fz, -10, 10) * 1.1, -16, 16);
      this._armFlareVel = clamp(this._armFlareVel + 4.5, -12, 12);
    }
  }

  // Active Ragdoll Mode: playful spring-damper wobble driven by velocity changes & yaw cuts,
  // plus smooth 0.42s scramble get-up blend when recovering from floppy ragdoll!
  stepActive(dt, rig, vx, vy, vz, yawVel = 0, headScale = 1.0) {
    const safeDt = clamp(safeNum(dt), 0, 0.05);
    if (!rig) return;

    // Transition cleanly out of floppy ragdoll into scramble get-up blend!
    this._beginGetUpIfNeeded(rig);

    const curVx = safeNum(vx);
    const curVy = safeNum(vy);
    const curVz = safeNum(vz);
    const curYawVel = clamp(safeNum(yawVel), -12, 12);
    const rot = safeNum(rig.root && rig.root.rotation ? rig.root.rotation.y : 0);

    let axWorld = 0;
    let ayWorld = 0;
    let azWorld = 0;
    if (this._hasPrevVel && safeDt > 0.001) {
      axWorld = (curVx - this._prevVx) / safeDt;
      ayWorld = (curVy - this._prevVy) / safeDt;
      azWorld = (curVz - this._prevVz) / safeDt;
      // Ignore teleport spikes (> 80 m/s^2).
      if (axWorld * axWorld + ayWorld * ayWorld + azWorld * azWorld > 6400) {
        axWorld = 0;
        ayWorld = 0;
        azWorld = 0;
      }
    } else {
      this._hasPrevVel = true;
    }
    this._prevVx = curVx;
    this._prevVy = curVy;
    this._prevVz = curVz;

    // Transform world acceleration into player-local frame (forward = +Z, right = +X).
    const sinR = Math.sin(rot);
    const cosR = Math.cos(rot);
    const localAx = clamp(axWorld * cosR - azWorld * sinR, -50, 50);
    const localAz = clamp(axWorld * sinR + azWorld * cosR, -50, 50);
    const localAy = clamp(ayWorld, -50, 50);

    // 2nd-order damped spring integration (explicit semi-implicit Euler clamped for rock stability).
    if (safeDt > 0) {
      // Chest pitch reacts to sudden forward/backward acceleration (braking pitches forward, sprint kicks back).
      const targetChestPitch = clamp(-localAz * 0.0082, -0.32, 0.32);
      const targetChestRoll = clamp(localAx * 0.0072 + curYawVel * 0.022, -0.34, 0.34);
      this._chestPitchVel += ((targetChestPitch - this._chestPitch) * 105 - this._chestPitchVel * 9.8) * safeDt;
      this._chestPitch = clamp(this._chestPitch + this._chestPitchVel * safeDt, -0.40, 0.40);

      this._chestRollVel += ((targetChestRoll - this._chestRoll) * 100 - this._chestRollVel * 9.5) * safeDt;
      this._chestRoll = clamp(this._chestRoll + this._chestRollVel * safeDt, -0.42, 0.42);

      // Head bobblehead lag amplifies playfully with Big Head Mode!
      const hAmp = clamp(headScale, 0.75, 1.8);
      const targetHeadPitch = clamp(-localAz * 0.0105 * hAmp + localAy * 0.0068, -0.52, 0.52);
      const targetHeadRoll = clamp(localAx * 0.0095 * hAmp + curYawVel * 0.03, -0.52, 0.52);
      this._headPitchVel += ((targetHeadPitch - this._headPitch) * 125 - this._headPitchVel * 8.5) * safeDt;
      this._headPitch = clamp(this._headPitch + this._headPitchVel * safeDt, -0.65, 0.65);

      this._headRollVel += ((targetHeadRoll - this._headRoll) * 120 - this._headRollVel * 8.2) * safeDt;
      this._headRoll = clamp(this._headRoll + this._headRollVel * safeDt, -0.62, 0.62);

      const targetBob = clamp(-localAy * 0.0028, -0.11, 0.11);
      this._headBobVel += ((targetBob - this._headBob) * 150 - this._headBobVel * 11) * safeDt;
      this._headBob = clamp(this._headBob + this._headBobVel * safeDt, -0.12, 0.12);

      // Long lanky arms flail/lag expressively on sharp cuts, spins & jump takeoff.
      const targetArmL = clamp(-localAz * 0.010 + curYawVel * 0.048, -0.52, 0.52);
      const targetArmR = clamp(-localAz * 0.010 - curYawVel * 0.048, -0.52, 0.52);
      const targetFlare = clamp(Math.abs(curYawVel) * 0.038 + Math.abs(localAy) * 0.005, 0, 0.44);
      this._armSwingLVel += ((targetArmL - this._armSwingL) * 95 - this._armSwingLVel * 9.0) * safeDt;
      this._armSwingL = clamp(this._armSwingL + this._armSwingLVel * safeDt, -0.52, 0.52);

      this._armSwingRVel += ((targetArmR - this._armSwingR) * 95 - this._armSwingRVel * 9.0) * safeDt;
      this._armSwingR = clamp(this._armSwingR + this._armSwingRVel * safeDt, -0.52, 0.52);

      this._armFlareVel += ((targetFlare - this._armFlare) * 90 - this._armFlareVel * 10.0) * safeDt;
      this._armFlare = clamp(this._armFlare + this._armFlareVel * safeDt, -0.05, 0.45);
    }

    // Layer active-ragdoll secondary wobble additively onto the upright animated rig.
    rig.spinePivot.rotation.x += this._chestPitch;
    rig.spinePivot.rotation.z += this._chestRoll;
    rig.headGroup.rotation.x += this._headPitch;
    rig.headGroup.rotation.z += this._headRoll;
    rig.headGroup.position.y += this._headBob;
    rig.leftArmPivot.rotation.x += this._armSwingL;
    rig.rightArmPivot.rotation.x += this._armSwingR;
    rig.leftArmPivot.rotation.z -= this._armFlare;
    rig.rightArmPivot.rotation.z += this._armFlare;

    // Scramble get-up blend over 0.42s right after standing up from floppy ragdoll!
    if (this.getUpBlend > 0) {
      this.getUpBlend = Math.max(0, this.getUpBlend - safeDt / GET_UP_DURATION);
      const b = this.getUpBlend;
      // Smoothstep easing weight of saved floppy pose (1 -> 0).
      const w = b * b * (3.0 - 2.0 * b);
      const p = this._lastPose;

      rig.bodyPivot.position.x = rig.bodyPivot.position.x * (1 - w) + p[POSE_BODY_PX] * w;
      rig.bodyPivot.position.y = rig.bodyPivot.position.y * (1 - w) + p[POSE_BODY_PY] * w;
      rig.bodyPivot.position.z = rig.bodyPivot.position.z * (1 - w) + p[POSE_BODY_PZ] * w;
      rig.bodyPivot.rotation.x = lerpAngle(rig.bodyPivot.rotation.x, p[POSE_BODY_RX], w);
      rig.bodyPivot.rotation.y = lerpAngle(rig.bodyPivot.rotation.y, p[POSE_BODY_RY], w);
      rig.bodyPivot.rotation.z = lerpAngle(rig.bodyPivot.rotation.z, p[POSE_BODY_RZ], w);

      rig.spinePivot.position.y = rig.spinePivot.position.y * (1 - w) + p[POSE_SPINE_PY] * w;
      rig.spinePivot.rotation.x = lerpAngle(rig.spinePivot.rotation.x, p[POSE_SPINE_RX], w);
      rig.spinePivot.rotation.y = lerpAngle(rig.spinePivot.rotation.y, p[POSE_SPINE_RY], w);
      rig.spinePivot.rotation.z = lerpAngle(rig.spinePivot.rotation.z, p[POSE_SPINE_RZ], w);

      rig.headGroup.rotation.x = lerpAngle(rig.headGroup.rotation.x, p[POSE_HEAD_RX], w);
      rig.headGroup.rotation.y = lerpAngle(rig.headGroup.rotation.y, p[POSE_HEAD_RY], w);
      rig.headGroup.rotation.z = lerpAngle(rig.headGroup.rotation.z, p[POSE_HEAD_RZ], w);

      rig.leftArmPivot.rotation.x = lerpAngle(rig.leftArmPivot.rotation.x, p[POSE_LA_RX], w);
      rig.leftArmPivot.rotation.y = lerpAngle(rig.leftArmPivot.rotation.y, p[POSE_LA_RY], w);
      rig.leftArmPivot.rotation.z = lerpAngle(rig.leftArmPivot.rotation.z, p[POSE_LA_RZ], w);

      rig.rightArmPivot.rotation.x = lerpAngle(rig.rightArmPivot.rotation.x, p[POSE_RA_RX], w);
      rig.rightArmPivot.rotation.y = lerpAngle(rig.rightArmPivot.rotation.y, p[POSE_RA_RY], w);
      rig.rightArmPivot.rotation.z = lerpAngle(rig.rightArmPivot.rotation.z, p[POSE_RA_RZ], w);

      rig.leftLegPivot.position.y = rig.leftLegPivot.position.y * (1 - w) + p[POSE_LL_PY] * w;
      rig.leftLegPivot.rotation.x = lerpAngle(rig.leftLegPivot.rotation.x, p[POSE_LL_RX], w);
      rig.leftLegPivot.rotation.z = lerpAngle(rig.leftLegPivot.rotation.z, p[POSE_LL_RZ], w);

      rig.rightLegPivot.position.y = rig.rightLegPivot.position.y * (1 - w) + p[POSE_RL_PY] * w;
      rig.rightLegPivot.rotation.x = lerpAngle(rig.rightLegPivot.rotation.x, p[POSE_RL_RX], w);
      rig.rightLegPivot.rotation.z = lerpAngle(rig.rightLegPivot.rotation.z, p[POSE_RL_RZ], w);
    }
  }

  // Full Floppy Ragdoll Mode: integrates 7 Verlet nodes with gravity (-28 m/s^2),
  // 3-iteration constraint solver, soft pelvis anchor, ground/wall/obstacle bounces,
  // and projects node vectors onto exact Euler rotations for the 6-bone rig!
  stepFloppy(dt, rig, state) {
    const safeDt = clamp(safeNum(dt), 0.001, 0.05);
    const x = safeNum(state && state.x);
    const y = Math.max(0, safeNum(state && state.y));
    const z = safeNum(state && state.z);
    const vx = safeNum(state && state.vx);
    const vy = safeNum(state && state.vy);
    const vz = safeNum(state && state.vz);
    const rot = safeNum(state && state.rot);
    const ragdollSpin = safeNum(state && state.ragdollSpin);
    const baseScale = clamp(safeNum(state && state.bossScale, 1.0), 0.5, 2.5);
    const gravity = clamp(safeNum(state && state.gravity, DEFAULT_GRAVITY), 5.0, 60.0);
    const bounce = clamp(safeNum(state && state.bounce, DEFAULT_BOUNCE), 0.1, 0.78);
    const bounds = state ? state.bounds : null;
    const obstacles = state ? state.obstacles : null;

    // Drop pelvis target right to turf height so ragdolls slam flat onto the grass, bounce, and sprawl!
    const anchorY = Math.max(FLOOR_Y + 0.14, y + 0.34 * baseScale);

    // Check entry transition or teleport (> 5m) / NaN recovery.
    const pelDx = this.pos[0] - x;
    const pelDy = this.pos[1] - anchorY;
    const pelDz = this.pos[2] - z;
    const teleported = !this._initialized || this._nodesAreInvalid() || (pelDx * pelDx + pelDy * pelDy + pelDz * pelDz > TELEPORT_DIST_SQ);

    if (!this._wasRagdoll || teleported) {
      this._initNodesFromPose(x, y, z, rot, baseScale, vx, vy, vz, ragdollSpin, safeDt);
      this._wasRagdoll = true;
      this.getUpBlend = 0;
      this._tumblePhase = 0;
    }

    this._tumblePhase += safeDt;
    this._prevVx = vx;
    this._prevVy = vy;
    this._prevVz = vz;
    this._hasPrevVel = true;

    // 1. Verlet integration with gravity (-28 m/s^2), air damping, and 3D tumbling torque.
    const dtSq = safeDt * safeDt;
    const damp = 0.985;
    const pelX0 = this.pos[0];
    const pelY0 = this.pos[1];
    const pelZ0 = this.pos[2];
    const hSpd = Math.hypot(vx, vz);
    const lx = hSpd > 0.8 ? vx / hSpd : Math.sin(rot);
    const lz = hSpd > 0.8 ? vz / hSpd : Math.cos(rot);
    const ux = lz;
    const uz = -lx;
    const spinW = clamp(ragdollSpin, -18, 18);
    const yawTorque = Math.abs(spinW) > 0.25 ? spinW * dtSq * 2.2 : 0;
    const airborne = y > 0.25;
    const applyTumble = this._tumblePhase < 1.8 && (airborne || this._tumblePhase < 1.1);
    const tumbleDecay = airborne ? 1.0 : Math.max(0, 1.0 - this._tumblePhase / 1.1);
    const pitchTorque = applyTumble
      ? clamp(hSpd * 0.6 + Math.abs(spinW) * 0.45 + 6.5, 0, 18.0) * dtSq * (airborne ? 1.8 : 0.9) * tumbleDecay
      : 0;
    const rollBase = Math.abs(spinW) > 0.25 ? spinW : ((this._seed & 1) ? 1 : -1) * 6.0;
    const rollTorque = applyTumble
      ? rollBase * dtSq * (airborne ? 1.2 : 0.5) * tumbleDecay
      : 0;

    for (let i = 0; i < NODE_COUNT; i++) {
      const idx = i * 3;
      const px = this.pos[idx];
      const py = this.pos[idx + 1];
      const pz = this.pos[idx + 2];

      let dispX = clamp((px - this.prev[idx]) * damp, -1.6, 1.6);
      let dispY = clamp((py - this.prev[idx + 1]) * damp, -1.6, 1.6);
      let dispZ = clamp((pz - this.prev[idx + 2]) * damp, -1.6, 1.6);

      // 3D tumbling torque (yaw + pitch/roll flip across launch axis) keeps bodies cartwheeling mid-air!
      if (i !== NODE_PELVIS && this._tumblePhase < 1.8) {
        const tx = px - pelX0;
        const ty = py - pelY0;
        const tz = pz - pelZ0;
        if (yawTorque !== 0) {
          dispX += tz * yawTorque;
          dispZ += -tx * yawTorque;
        }
        if (pitchTorque !== 0) {
          dispX += -uz * ty * pitchTorque;
          dispY += (uz * tx - ux * tz) * pitchTorque;
          dispZ += ux * ty * pitchTorque;
        }
        if (rollTorque !== 0) {
          dispX += -lz * ty * rollTorque;
          dispY += (lz * tx - lx * tz) * rollTorque;
          dispZ += lx * ty * rollTorque;
        }
      }

      this.prev[idx] = px;
      this.prev[idx + 1] = py;
      this.prev[idx + 2] = pz;

      this.pos[idx] = px + dispX;
      this.pos[idx + 1] = py + dispY - gravity * dtSq;
      this.pos[idx + 2] = pz + dispZ;
    }

    // 2. Softly anchor pelvis toward authoritative server (x, anchorY, z) keeping huge whip & bounce!
    const anchorAlpha = 1.0 - Math.exp(-safeDt * 11.0);
    this.pos[0] += (x - this.pos[0]) * anchorAlpha;
    this.pos[1] += (anchorY - this.pos[1]) * anchorAlpha;
    this.pos[2] += (z - this.pos[2]) * anchorAlpha;

    // 3. Solve distance rods & cross-braces + environment collisions (3 iterations).
    for (let iter = 0; iter < SOLVER_ITERATIONS; iter++) {
      for (let r = 0; r < ROD_CONSTRAINTS.length; r++) {
        const c = ROD_CONSTRAINTS[r];
        this._solveRod(c[0], c[1], c[2] * baseScale);
      }
      for (let m = 0; m < MIN_CONSTRAINTS.length; m++) {
        const c = MIN_CONSTRAINTS[m];
        this._solveMinDist(c[0], c[1], c[2] * baseScale);
      }
      for (let i = 0; i < NODE_COUNT; i++) {
        this._collideNode(i, bounds, obstacles, bounce);
      }
      // Keep pelvis gently pulled after constraint iteration without killing whip or bounce!
      this.pos[0] += (x - this.pos[0]) * 0.12;
      this.pos[2] += (z - this.pos[2]) * 0.12;
    }

    // Guard against unexpected non-finite values before writing to the rig.
    if (this._nodesAreInvalid()) {
      this._initNodesFromPose(x, y, z, rot, baseScale, vx, vy, vz, ragdollSpin, safeDt);
    }

    // 4. Project world-space Verlet vectors onto exact Euler rotations for the 6-bone rig!
    if (!rig) return;

    const pelX = this.pos[0];
    const pelY = this.pos[1];
    const pelZ = this.pos[2];

    // Place bodyPivot directly at pelvis node (in root local space) so rotations pivot cleanly at waist!
    this._tmpVec[0] = pelX - x;
    this._tmpVec[1] = pelY - y;
    this._tmpVec[2] = pelZ - z;
    this._rotY(-rot);
    const localPelX = clamp(this._tmpVec[0] / baseScale, -1.2, 1.2);
    const localPelY = clamp(this._tmpVec[1] / baseScale, -0.2, 3.2);
    const localPelZ = clamp(this._tmpVec[2] / baseScale, -1.2, 1.2);

    rig.bodyPivot.position.set(localPelX, localPelY, localPelZ);
    rig.bodyPivot.scale.set(1, 1, 1);
    rig.spinePivot.position.set(0, 0, 0);
    rig.spinePivot.scale.set(1, 1, 1);
    rig.leftLegPivot.position.set(-0.18, 0, 0);
    rig.rightLegPivot.position.set(0.18, 0, 0);
    rig.leftArmPivot.position.set(-0.35, 0.70, 0);
    rig.rightArmPivot.position.set(0.35, 0.70, 0);

    // Torso direction (pelvis -> chest) in root local frame.
    const chX = this.pos[NODE_CHEST * 3];
    const chY = this.pos[NODE_CHEST * 3 + 1];
    const chZ = this.pos[NODE_CHEST * 3 + 2];
    this._tmpVec[0] = chX - pelX;
    this._tmpVec[1] = chY - pelY;
    this._tmpVec[2] = chZ - pelZ;
    this._rotY(-rot);
    this._dirToUpEuler(this._tmpVec[0], this._tmpVec[1], this._tmpVec[2]);
    const bodyRx = this._outEuler[0];
    const bodyRz = this._outEuler[1];

    rig.bodyPivot.rotation.set(bodyRx, 0, bodyRz);

    // Derive gentle axial twist (spinePivot.rotation.y) from leftHand->rightHand lateral vector.
    const lhX = this.pos[NODE_LEFT_HAND * 3];
    const lhY = this.pos[NODE_LEFT_HAND * 3 + 1];
    const lhZ = this.pos[NODE_LEFT_HAND * 3 + 2];
    const rhX = this.pos[NODE_RIGHT_HAND * 3];
    const rhY = this.pos[NODE_RIGHT_HAND * 3 + 1];
    const rhZ = this.pos[NODE_RIGHT_HAND * 3 + 2];

    this._tmpVec[0] = rhX - lhX;
    this._tmpVec[1] = rhY - lhY;
    this._tmpVec[2] = rhZ - lhZ;
    this._rotY(-rot);
    this._rotX(-bodyRx);
    this._rotZ(-bodyRz);
    const spanLen = Math.hypot(this._tmpVec[0], this._tmpVec[2]);
    const spineYaw = spanLen > 0.25 ? clamp(Math.atan2(-this._tmpVec[2], this._tmpVec[0]), -0.85, 0.85) : 0;
    rig.spinePivot.rotation.set(0, spineYaw, 0);

    // Head direction (chest -> head) in spinePivot frame (exact inverse order!).
    this._tmpVec[0] = this.pos[NODE_HEAD * 3] - chX;
    this._tmpVec[1] = this.pos[NODE_HEAD * 3 + 1] - chY;
    this._tmpVec[2] = this.pos[NODE_HEAD * 3 + 2] - chZ;
    this._rotY(-rot);
    this._rotX(-bodyRx);
    this._rotZ(-bodyRz);
    this._rotY(-spineYaw);
    this._dirToUpEuler(this._tmpVec[0], this._tmpVec[1], this._tmpVec[2]);
    rig.headGroup.rotation.set(
      clamp(this._outEuler[0], -1.35, 1.35),
      0,
      clamp(this._outEuler[1], -1.35, 1.35)
    );

    // Left arm (chest -> leftHand) in spinePivot frame.
    this._tmpVec[0] = lhX - chX;
    this._tmpVec[1] = lhY - chY;
    this._tmpVec[2] = lhZ - chZ;
    this._rotY(-rot);
    this._rotX(-bodyRx);
    this._rotZ(-bodyRz);
    this._rotY(-spineYaw);
    this._dirToDownEuler(this._tmpVec[0], this._tmpVec[1], this._tmpVec[2]);
    rig.leftArmPivot.rotation.set(this._outEuler[0], 0, this._outEuler[1]);

    // Right arm (chest -> rightHand) in spinePivot frame.
    this._tmpVec[0] = rhX - chX;
    this._tmpVec[1] = rhY - chY;
    this._tmpVec[2] = rhZ - chZ;
    this._rotY(-rot);
    this._rotX(-bodyRx);
    this._rotZ(-bodyRz);
    this._rotY(-spineYaw);
    this._dirToDownEuler(this._tmpVec[0], this._tmpVec[1], this._tmpVec[2]);
    rig.rightArmPivot.rotation.set(this._outEuler[0], 0, this._outEuler[1]);

    // Left leg (pelvis -> leftFoot) in bodyPivot frame.
    this._tmpVec[0] = this.pos[NODE_LEFT_FOOT * 3] - pelX;
    this._tmpVec[1] = this.pos[NODE_LEFT_FOOT * 3 + 1] - pelY;
    this._tmpVec[2] = this.pos[NODE_LEFT_FOOT * 3 + 2] - pelZ;
    this._rotY(-rot);
    this._rotX(-bodyRx);
    this._rotZ(-bodyRz);
    this._dirToDownEuler(this._tmpVec[0], this._tmpVec[1], this._tmpVec[2]);
    rig.leftLegPivot.rotation.set(this._outEuler[0], 0, this._outEuler[1]);

    // Right leg (pelvis -> rightFoot) in bodyPivot frame.
    this._tmpVec[0] = this.pos[NODE_RIGHT_FOOT * 3] - pelX;
    this._tmpVec[1] = this.pos[NODE_RIGHT_FOOT * 3 + 1] - pelY;
    this._tmpVec[2] = this.pos[NODE_RIGHT_FOOT * 3 + 2] - pelZ;
    this._rotY(-rot);
    this._rotX(-bodyRx);
    this._rotZ(-bodyRz);
    this._dirToDownEuler(this._tmpVec[0], this._tmpVec[1], this._tmpVec[2]);
    rig.rightLegPivot.rotation.set(this._outEuler[0], 0, this._outEuler[1]);
  }
}
