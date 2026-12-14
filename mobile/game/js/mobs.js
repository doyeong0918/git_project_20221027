"use strict";

/* =====================================================================
   [NEW] [9단계] 좀비와 양 - 좀비는 플레이어를 쫓아오고, 양은 풀밭을 돌아다닙니다
   ===================================================================== */
// 몸의 각 부분을 상자로 만듭니다. 팔과 다리는 움직일 수 있게 관절(pivot) 위치를 따로 둡니다
const MOB_MODELS = {
  zombie: {
    body: buildBoxModel([
      { from: [-0.26, 0.74, -0.14], size: [0.52, 0.66, 0.28], color: "#6b4a63" },
      { from: [-0.1, 0.9, -0.15], size: [0.2, 0.18, 0.02], color: "#6f9a5b" },   // 찢어진 옷 사이 피부
      { from: [0.08, 0.74, -0.15], size: [0.18, 0.08, 0.3], color: "#4d3448" },
      { from: [-0.25, 1.4, -0.25], size: [0.5, 0.48, 0.5], color: "#7aa765" },     // 머리
      { from: [-0.27, 1.76, -0.27], size: [0.54, 0.15, 0.54], color: "#2f3b2b" }, // 머리카락
      { from: [-0.17, 1.6, -0.265], size: [0.11, 0.09, 0.02], color: "#ffe27a" },
      { from: [0.06, 1.6, -0.265], size: [0.11, 0.09, 0.02], color: "#ffe27a" },
      { from: [-0.12, 1.46, -0.265], size: [0.24, 0.06, 0.02], color: "#33402c" },
    ]),
    limb: buildBoxModel([
      { from: [-0.12, -0.74, -0.13], size: [0.24, 0.74, 0.26], color: "#3a4560" },
      { from: [-0.125, -0.74, -0.15], size: [0.25, 0.12, 0.29], color: "#23283a" },
    ]),
    arm: buildBoxModel([
      { from: [-0.1, -0.62, -0.1], size: [0.2, 0.62, 0.2], color: "#7aa765" },
      { from: [-0.11, -0.26, -0.11], size: [0.22, 0.28, 0.22], color: "#6b4a63" },
    ]),
    limbPivots: [[-0.13, 0.74, 0], [0.13, 0.74, 0]],
    armPivots: [[-0.37, 1.34, 0], [0.37, 1.34, 0]],
    halfWidth: 0.3, height: 1.85, health: 10, speed: 2.9,
  },
  sheep: {
    body: buildBoxModel([
      { from: [-0.32, 0.42, -0.42], size: [0.64, 0.56, 0.92], color: "#f1ece0" },
      { from: [-0.18, 0.74, -0.74], size: [0.36, 0.36, 0.36], color: "#cdb59a" },
      { from: [-0.2, 0.98, -0.66], size: [0.4, 0.16, 0.3], color: "#f1ece0" },
      { from: [-0.13, 0.94, -0.755], size: [0.07, 0.07, 0.02], color: "#22252e" },
      { from: [0.06, 0.94, -0.755], size: [0.07, 0.07, 0.02], color: "#22252e" },
    ]),
    limb: buildBoxModel([{ from: [-0.08, -0.45, -0.08], size: [0.16, 0.45, 0.16], color: "#cdb59a" }]),
    limbPivots: [[-0.2, 0.45, -0.28], [0.2, 0.45, -0.28], [0.2, 0.45, 0.32], [-0.2, 0.45, 0.32]],
    armPivots: [],
    halfWidth: 0.35, height: 1.1, health: Infinity, speed: 1.1,
  },
};

const mobs = [];
let spawnTimer = 0;

function spawnMob(type, x, y, z) {
  const model = MOB_MODELS[type];
  const material = createColorMaterial();
  const group = new THREE.Group();
  group.add(new THREE.Mesh(model.body, material));
  const addLimb = (geometry, pivot) => {
    const limb = new THREE.Mesh(geometry, material);
    limb.position.set(...pivot);
    group.add(limb);
    return limb;
  };
  const mob = {
    ...createBody(x, y, z, model.halfWidth, model.height),
    type, model, material, group,
    legs: model.limbPivots.map((pivot) => addLimb(model.limb, pivot)),
    arms: model.armPivots.map((pivot) => addLimb(model.arm, pivot)),
    health: model.health, yaw: Math.random() * Math.PI * 2, walk: 0,
    thinkTimer: 0, wander: false, scared: 0, stun: 0, groanTimer: 1 + Math.random() * 4,
  };
  scene.add(group);
  mobs.push(mob);
  return mob;
}

function removeMob(mob) {
  scene.remove(mob.group);
  mob.material.dispose(); // 모양(geometry)은 다른 좀비와 함께 쓰므로 재질만 지웁니다
  mobs.splice(mobs.indexOf(mob), 1);
}

const clearMobs = () => [...mobs].forEach(removeMob);
const countMobs = (type) => mobs.filter((mob) => mob.type === type).length;

// 플레이어 주변에서 서 있을 수 있는 자리를 찾습니다
function findSpawnSpot(minDistance, maxDistance, accept) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const angle = Math.random() * Math.PI * 2, distance = mix(minDistance, maxDistance, Math.random());
    const x = Math.floor(player.pos.x + Math.cos(angle) * distance), z = Math.floor(player.pos.z + Math.sin(angle) * distance);
    const top = Math.floor(player.pos.y) + 10;
    for (let y = top; y > top - 24 && y > 1; y--) {
      const ground = getBlock(x, y - 1, z);
      if (!IS_SOLID[ground] || !IS_OPAQUE[ground] || ground === B.BEDROCK) continue;
      if (IS_SOLID[getBlock(x, y, z)] || IS_SOLID[getBlock(x, y + 1, z)] || getBlock(x, y, z) === B.WATER) continue;
      if (accept(getLight(x, y, z), ground)) return { x: x + 0.5, y, z: z + 0.5 };
    }
  }
  return null;
}

function spawnMobsNearby(dt) {
  spawnTimer -= dt;
  if (spawnTimer > 0) return;
  spawnTimer = 2.5;

  if (countMobs("sheep") < 5) {
    const spot = findSpawnSpot(14, 44, (light, ground) => ground === B.GRASS && light.sky > 12);
    if (spot) spawnMob("sheep", spot.x, spot.y, spot.z);
  }

  if (isCreative() || game.stats.seconds < 45) return; // 시작하자마자 공격받지 않게 합니다
  const isNight = shared.uDay.value < 0.35;
  if (countMobs("zombie") >= (isNight ? 6 : 3)) return;
  const spot = findSpawnSpot(16, 30, ({ sky, lamp }) => {
    if (lamp > 7) return false;                        // 횃불 근처에는 나오지 않습니다
    if (sky < 4) return true;                          // 동굴
    if (game.won) return false;                        // 등대를 밝힌 뒤에는 땅 위가 안전합니다
    return isNight || countMobs("zombie") === 0;       // 낮에는 한 마리만 돌아다닙니다
  });
  if (spot) spawnMob("zombie", spot.x, spot.y, spot.z);
}

// 좀비는 가까이 있는 플레이어를 쫓고, 멀면 천천히 돌아다닙니다
function thinkZombie(mob, dt) {
  const dx = player.pos.x - mob.pos.x, dy = player.pos.y - mob.pos.y, dz = player.pos.z - mob.pos.z;
  const distance = Math.hypot(dx, dz);
  const chasing = distance < 20 && Math.abs(dy) < 9;
  mob.groanTimer -= dt;
  if (chasing) {
    mob.yaw = Math.atan2(-dx, -dz);
    if (distance < 12) completeStagePart("zombie");
    if (mob.groanTimer < 0 && distance < 14) {
      sound.groan();
      mob.groanTimer = 3 + Math.random() * 5;
    }
    // [10단계] 좀비와 닿으면 체력이 줄어듭니다
    if (distance < 0.95 && Math.abs(dy) < 1.6 && player.sinceHurt >= 0.7) {
      damagePlayer(3, mob.pos, "좀비에게 붙잡혔어요.");
      completeStagePart("hurt");
    }
  } else {
    wanderAround(mob, dt);
  }
  return chasing ? (distance > 0.5 ? mob.model.speed : 0) : mob.wander ? 1 : 0;
}

function wanderAround(mob, dt) {
  mob.thinkTimer -= dt;
  if (mob.thinkTimer > 0) return;
  mob.thinkTimer = 2 + Math.random() * 4;
  mob.wander = Math.random() < 0.55;
  mob.yaw += (Math.random() - 0.5) * 3;
}

function updateMobs(dt) {
  for (const mob of [...mobs]) {
    const tooFar = Math.hypot(mob.pos.x - player.pos.x, mob.pos.z - player.pos.z) > 64;
    if (tooFar || mob.pos.y < -5) { removeMob(mob); continue; }

    let speed;
    if (mob.type === "zombie") {
      speed = thinkZombie(mob, dt);
    } else {
      wanderAround(mob, dt);
      mob.scared -= dt;
      speed = mob.scared > 0 ? 4 : mob.wander ? mob.model.speed : 0;
    }

    mob.stun -= dt;
    if (mob.stun <= 0) {
      const follow = 1 - Math.exp(-8 * dt);
      mob.vel.x += (-Math.sin(mob.yaw) * speed - mob.vel.x) * follow;
      mob.vel.z += (-Math.cos(mob.yaw) * speed - mob.vel.z) * follow;
    }
    const inWater = getBlock(Math.floor(mob.pos.x), Math.floor(mob.pos.y + 0.6), Math.floor(mob.pos.z)) === B.WATER;
    mob.vel.y = inWater ? Math.min(mob.vel.y + 12 * dt, 2) : mob.vel.y - GRAVITY * dt;
    if (mob.hitWall && mob.onGround && speed > 0) mob.vel.y = JUMP_SPEED; // 한 칸 높이는 뛰어넘습니다
    moveBody(mob, dt);

    animateMob(mob, dt);
  }
}

function animateMob(mob, dt) {
  const moving = Math.hypot(mob.vel.x, mob.vel.z);
  mob.walk += moving * dt * 3.2;
  const swing = Math.sin(mob.walk) * Math.min(moving / 2, 1) * 0.7;
  mob.legs.forEach((leg, index) => { leg.rotation.x = index % 2 ? -swing : swing; });
  // 좀비는 두 팔을 앞으로 뻗고 걷습니다
  mob.arms.forEach((arm, index) => { arm.rotation.x = Math.PI / 2 - 0.12 + (index ? -swing : swing) * 0.25; });

  mob.group.position.copy(mob.pos);
  const turn = Math.atan2(Math.sin(mob.yaw - mob.group.rotation.y), Math.cos(mob.yaw - mob.group.rotation.y));
  mob.group.rotation.y += turn * Math.min(1, dt * 9);
  applyLocalLight(mob.material, mob.pos.x, mob.pos.y + 0.8, mob.pos.z);
}

// 바라보는 방향에 있는 가장 가까운 동물이나 좀비를 찾습니다
function raycastMob(origin, direction, maxDistance) {
  let best = null;
  for (const mob of mobs) {
    const low = [mob.pos.x - mob.halfWidth - 0.1, mob.pos.y, mob.pos.z - mob.halfWidth - 0.1];
    const high = [mob.pos.x + mob.halfWidth + 0.1, mob.pos.y + mob.height, mob.pos.z + mob.halfWidth + 0.1];
    let near = 0, far = maxDistance;
    ["x", "y", "z"].forEach((axis, i) => {
      const a = (low[i] - origin[axis]) / direction[axis], b = (high[i] - origin[axis]) / direction[axis];
      near = Math.max(near, Math.min(a, b));
      far = Math.min(far, Math.max(a, b));
    });
    if (near <= far && (!best || near < best.distance)) best = { mob, distance: near };
  }
  return best;
}

function hitMob(mob) {
  const { uFlash } = mob.material.uniforms;
  gsap.fromTo(uFlash, { value: 0.8 }, { value: 0, duration: 0.3 });
  sound.hitMob();
  mob.vel.set(-Math.sin(player.yaw) * 6, 5, -Math.cos(player.yaw) * 6);
  mob.stun = 0.35;
  if (mob.type === "sheep") {
    // 양은 다치지 않고 놀라서 달아납니다
    mob.scared = 4;
    mob.yaw = player.yaw;
    mob.thinkTimer = 4;
    return;
  }
  mob.health -= game.sword ? 6 : 3;
  if (mob.health > 0) return;
  for (const color of [[122, 167, 101], [107, 74, 99], [58, 69, 96]]) burstColor(mob.pos.x, mob.pos.y + 1, mob.pos.z, color, 14);
  if (Math.random() < 0.5) spawnDrop(Math.floor(mob.pos.x), Math.floor(mob.pos.y), Math.floor(mob.pos.z), B.COAL);
  game.stats.killed++;
  removeMob(mob);
}
