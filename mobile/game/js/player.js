"use strict";

/* =====================================================================
   [NEW] [4단계] 중력과 충돌 - 플레이어, 좀비, 떨어진 블록이 함께 사용합니다
   ===================================================================== */
// pos는 발바닥 가운데 위치입니다
function createBody(x, y, z, halfWidth, height) {
  return {
    pos: new THREE.Vector3(x, y, z), vel: new THREE.Vector3(),
    halfWidth, height, onGround: false, hitWall: false,
  };
}

function isBodyBlocked(body) {
  const { pos, halfWidth, height } = body;
  const x0 = Math.floor(pos.x - halfWidth), x1 = Math.floor(pos.x + halfWidth);
  const y0 = Math.floor(pos.y), y1 = Math.floor(pos.y + height);
  const z0 = Math.floor(pos.z - halfWidth), z1 = Math.floor(pos.z + halfWidth);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
    if (IS_SOLID[getBlock(x, y, z)]) return true;
  }
  return false;
}

// 한 방향으로 움직여 보고, 블록에 부딪히면 블록 바로 앞에 세웁니다
function moveAlong(body, axis, amount) {
  if (amount === 0) return;
  body.pos[axis] += amount;
  if (!isBodyBlocked(body)) return;
  const value = body.pos[axis];
  const gap = 0.001;
  if (axis === "y") {
    if (amount < 0) { body.pos.y = Math.floor(value) + 1; body.onGround = true; }
    else body.pos.y = Math.floor(value + body.height) - body.height - gap;
  } else {
    body.pos[axis] = amount > 0
      ? Math.floor(value + body.halfWidth) - body.halfWidth - gap
      : Math.floor(value - body.halfWidth) + 1 + body.halfWidth + gap;
    body.hitWall = true;
  }
  body.vel[axis] = 0;
}

function moveBody(body, dt) {
  body.onGround = false;
  body.hitWall = false;
  // 너무 빨라 블록을 뚫고 지나가지 않도록 0.4칸 이하로 나눠 움직입니다
  const fastest = Math.max(Math.abs(body.vel.x), Math.abs(body.vel.y), Math.abs(body.vel.z)) * dt;
  const steps = Math.max(1, Math.ceil(fastest / 0.4));
  for (let i = 0; i < steps; i++) {
    moveAlong(body, "y", (body.vel.y * dt) / steps);
    moveAlong(body, "x", (body.vel.x * dt) / steps);
    moveAlong(body, "z", (body.vel.z * dt) / steps);
  }
}

/* =====================================================================
   [NEW] 플레이어 이동과 시점
   ===================================================================== */
const EYE_HEIGHT = 1.62;
const player = {
  ...createBody(0, 40, 0, 0.3, 1.8),
  yaw: 0, pitch: 0,
  inWater: false, eyeInWater: false, flying: false,
  gliding: false, boost: 0, minClimb: 0, // [NEW] 폭죽 비행: 나는 중인지, 남은 추진 시간, 최소 상승 기울기
  fallStart: 0,        // 떨어지기 시작한 높이
  sinceHurt: 99, healTimer: 0,
  stepDistance: 0,     // 걸은 거리(발걸음 소리와 화면 흔들림에 사용)
};
const prefersReducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

function placePlayer(x, y, z, yaw = 0, pitch = 0) {
  player.pos.set(x, y, z);
  player.vel.set(0, 0, 0);
  player.yaw = yaw;
  player.pitch = pitch;
  player.flying = player.gliding = false;
  player.boost = 0;
  player.fallStart = y;
  player.sinceHurt = 99;
}

function updatePlayer(dt) {
  const { pos, vel } = player;
  const blockAt = (height) => getBlock(Math.floor(pos.x), Math.floor(pos.y + height), Math.floor(pos.z));
  const wasInWater = player.inWater;
  player.inWater = blockAt(0.5) === B.WATER;
  player.eyeInWater = blockAt(EYE_HEIGHT) === B.WATER;
  if (player.inWater && !wasInWater && vel.y < -4) {
    sound.splash();
    burstColor(pos.x, pos.y + 1, pos.z, [210, 240, 250], 24, { life: 0.6 });
  }

  if (player.flying) player.gliding = false;

  // 입력을 플레이어가 바라보는 방향 기준으로 바꿉니다
  const wish = getMoveInput();
  const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
  let speed = wish.run ? RUN_SPEED : WALK_SPEED;
  if (player.flying) speed *= 2;
  else if (player.inWater) speed *= 0.6;
  const targetX = (-sin * wish.forward + cos * wish.side) * speed;
  const targetZ = (-cos * wish.forward - sin * wish.side) * speed;
  const grip = player.gliding ? 0 : player.onGround || player.flying ? 13 : player.inWater ? 6 : 4; // 공중에서는 방향을 천천히 바꿉니다
  const follow = 1 - Math.exp(-grip * dt);
  vel.x += (targetX - vel.x) * follow;
  vel.z += (targetZ - vel.z) * follow;

  if (player.gliding) {
    updateGlide(dt); // [NEW] 폭죽 비행 (firework.js)
  } else if (player.flying) {
    // 터치로 날 때는 바라보는 방향으로 오르내립니다
    const climb = wish.touch ? Math.sin(player.pitch) * wish.forward * 8 : 0;
    vel.y += ((wish.jump ? 8 : wish.down ? -8 : climb) - vel.y) * (1 - Math.exp(-10 * dt));
  } else if (player.inWater) {
    vel.y = clamp(vel.y + (wish.jump ? 16 : -7) * dt, -3.2, 3.8);
    if (wish.jump && player.hitWall) vel.y = 7; // 물가로 올라오기
  } else {
    // [4단계] 중력: 매 순간 아래로 빨라집니다. 땅에 있을 때 Space를 누르면 위로 튀어 오릅니다
    vel.y = Math.max(vel.y - GRAVITY * dt, -45);
    const autoJump = wish.touch && player.hitWall && wish.forward > 0.3; // 터치 조작은 벽 앞에서 자동 점프
    if ((wish.jump || autoJump) && player.onGround) {
      vel.y = JUMP_SPEED;
      sound.jump();
      if (wish.jump) completeStagePart("jump");
    }
  }

  const wasOnGround = player.onGround;
  const beforeX = pos.x, beforeZ = pos.z;
  moveBody(player, dt);

  // 떨어진 높이에 따라 다칩니다
  if (player.inWater || player.flying || player.gliding || vel.y > 0) player.fallStart = pos.y;
  finishGlideOnLanding();
  if (player.onGround) {
    const fallen = player.fallStart - pos.y;
    if (!wasOnGround && fallen > 1.2) sound.land();
    if (fallen > 4) damagePlayer(Math.floor(fallen - 3), null, "높은 곳에서 떨어졌어요.");
    player.fallStart = pos.y;
    if (player.flying) player.flying = false;
  } else {
    player.fallStart = Math.max(player.fallStart, pos.y);
  }

  // 발걸음 소리
  if (player.onGround) {
    const before = Math.floor(player.stepDistance / 2.1);
    player.stepDistance += Math.hypot(pos.x - beforeX, pos.z - beforeZ);
    if (Math.floor(player.stepDistance / 2.1) !== before) sound.block(BLOCKS[getBlock(Math.floor(pos.x), Math.floor(pos.y - 0.5), Math.floor(pos.z))].sound, 0.28);
  }

  // 한동안 다치지 않으면 체력이 천천히 돌아옵니다
  player.sinceHurt += dt;
  player.healTimer += dt;
  if (player.sinceHurt > 6 && player.healTimer > 2 && game.health < MAX_HEALTH) {
    game.health++;
    player.healTimer = 0;
    refreshHealth();
  }
}

function updatePlayerCamera(dt) {
  const bobbing = player.onGround && !prefersReducedMotion ? 1 : 0;
  const swing = player.stepDistance * 1.5;
  camera.position.set(player.pos.x, player.pos.y + EYE_HEIGHT + Math.sin(swing * 2) * 0.035 * bobbing, player.pos.z);
  camera.rotation.set(player.pitch, player.yaw, 0);

  // 달릴 때 시야를 살짝 넓혀 속도감을 줍니다
  const running = Math.hypot(player.vel.x, player.vel.z) > WALK_SPEED + 0.8 && !prefersReducedMotion;
  const targetFov = player.gliding && running ? 88 : running ? 80 : 72; // [수정] 폭죽으로 날 때 더 넓게 봅니다
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-8 * dt));
    camera.updateProjectionMatrix();
  }
}

/* =====================================================================
   [NEW] [10단계] 체력 - 다치면 체력바가 줄고, 0이 되면 쓰러집니다
   ===================================================================== */
function damagePlayer(amount, from, reason) {
  if (isCreative() || screenState !== "playing" || player.sinceHurt < 0.7) return;
  game.health = Math.max(0, game.health - amount);
  player.sinceHurt = 0;
  if (from) {
    // 맞은 반대 방향으로 밀려납니다
    const dx = player.pos.x - from.x, dz = player.pos.z - from.z;
    const length = Math.hypot(dx, dz) || 1;
    player.vel.set((dx / length) * 8, 5, (dz / length) * 8);
  }
  sound.hurt();
  refreshHealth();
  gsap.fromTo("#hurtOverlay", { opacity: 0.9 }, { opacity: 0, duration: 0.6 });
  if (game.health === 0) {
    byId("deathText").textContent = `${reason} 가방과 지은 것은 그대로 남아 있어요.`;
    setScreen("dead");
  }
}

function respawnPlayer() {
  const { x, y, z } = terrain.spawn;
  game.health = MAX_HEALTH;
  const tower = terrain.lighthouse;
  placePlayer(x, y, z, Math.atan2(tower.doorX, tower.doorZ), 0.15);
  refreshHealth();
}
