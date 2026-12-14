"use strict";

/* =====================================================================
   [NEW] 폭죽 - 하늘을 보고 쓰면 날아오르고, 블록을 보고 쓰면 쏘아 올립니다
   ===================================================================== */
const BOOST_SECONDS = 1.1;  // 폭죽 하나가 밀어 주는 시간
const BOOST_SPEED = 22;
const GLIDE_SPEED = 11;     // 폭죽이 꺼진 뒤 활공하는 속도
const GLIDE_SINK = 1.8;     // 활공할 때 1초에 내려가는 높이
const MAX_FLY_HEIGHT = 78;  // 구름 바로 아래까지만 올라갑니다

const FIREWORK_COLORS = [
  [255, 92, 92], [255, 190, 70], [255, 240, 130], [120, 235, 120],
  [90, 200, 255], [150, 130, 255], [255, 130, 210], [245, 250, 255],
];
const pickFireworkColor = () => FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)];

// 오른쪽 클릭(터치는 짧게 누르기)으로 폭죽을 사용할 때 building.js에서 부릅니다
function useFirework(target) {
  const canFly = player.gliding || !target; // 나는 중에는 무엇을 보고 있든 더 날아갑니다
  if (canFly && player.boost > BOOST_SECONDS / 2) return; // 연달아 눌러 낭비하지 않게 합니다
  if (canFly) launchPlayer();
  else launchFromBlock(target);
  swingHand();
  if (!isCreative()) removeItem(B.FIREWORK, 1);
}

/* ---------------------------------------------------------------------
   폭죽 비행
   --------------------------------------------------------------------- */
function launchPlayer() {
  // 땅에서는 정면을 보고 있어도 위로 솟아오르게 합니다
  player.minClimb = player.gliding ? 0.15 : 0.75;
  player.gliding = true;
  player.flying = false;
  player.boost = BOOST_SECONDS;
  player.vel.y = Math.max(player.vel.y, 10);
  sound.fireworkLaunch(1);

  // 앞쪽 양옆으로 작은 폭죽 두 발이 먼저 날아가 터집니다
  const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
  for (const side of [-1, 1]) {
    spawnRocket(player.pos.x + cos * side, player.pos.y + 1, player.pos.z - sin * side, {
      vx: -sin * 26 + cos * side * 9, vy: 21 + player.pitch * 8, vz: -cos * 26 - sin * side * 9, fuse: 0.9,
    });
  }
}

// 나는 동안의 속도. player.js의 updatePlayer가 매 프레임 부릅니다
function updateGlide(dt) {
  const { pos, vel } = player;
  const isBoosting = player.boost > 0;
  player.boost -= dt;

  const look = Math.sin(player.pitch);
  const climb = isBoosting ? Math.max(look, player.minClimb) : Math.min(look, 0); // 활공 중에는 아래로만 방향을 바꿀 수 있습니다
  const forward = Math.sqrt(1 - climb * climb);
  const speed = isBoosting ? BOOST_SPEED : GLIDE_SPEED - climb * 9; // 아래를 보면 빨라집니다
  const follow = 1 - Math.exp(-(isBoosting ? 5 : 1.8) * dt);
  vel.x += (-Math.sin(player.yaw) * forward * speed - vel.x) * follow;
  vel.z += (-Math.cos(player.yaw) * forward * speed - vel.z) * follow;
  vel.y += (climb * speed - (isBoosting ? 0 : GLIDE_SINK) - vel.y) * follow;
  if (pos.y > MAX_FLY_HEIGHT) vel.y = Math.min(vel.y, 0);

  if (isBoosting) {
    for (let i = 0; i < 2; i++) {
      spawnParticle(pos.x + (Math.random() - 0.5) * 0.5, pos.y - 0.2, pos.z + (Math.random() - 0.5) * 0.5,
        vel.x * 0.2 + Math.random() - 0.5, vel.y * 0.2 - 3, vel.z * 0.2 + Math.random() - 0.5,
        i ? [255, 190, 80] : [255, 240, 190], { life: 0.7, gravity: 4, size: 0.14, glow: true });
    }
  }
}

// 땅이나 물에 닿으면 비행을 끝냅니다. 활공해서 내리면 다치지 않습니다
function finishGlideOnLanding() {
  if (!player.gliding || player.boost > 0) return;
  const isGroundLoaded = getChunk(Math.floor(player.pos.x) >> 4, Math.floor(player.pos.z) >> 4) !== null;
  if (!player.inWater && !(player.onGround && isGroundLoaded)) return;
  player.gliding = false;
  if (player.onGround) sound.land();
}

/* ---------------------------------------------------------------------
   쏘아 올린 폭죽
   --------------------------------------------------------------------- */
const rockets = [];
const rocketGeometry = buildBoxModel([
  { from: [-0.1, -0.2, -0.1], size: [0.2, 0.4, 0.2], color: "#f4f0e2" },
  { from: [-0.11, -0.06, -0.11], size: [0.22, 0.12, 0.22], color: "#4f7be0" },
  { from: [-0.13, 0.2, -0.13], size: [0.26, 0.08, 0.26], color: "#e5484d" },
  { from: [-0.07, 0.28, -0.07], size: [0.14, 0.1, 0.14], color: "#e5484d" },
  { from: [-0.02, -0.6, -0.02], size: [0.04, 0.4, 0.04], color: "#a57a45" },
]);
const rocketMaterial = createColorMaterial();
rocketMaterial.uniforms.uLocalLight.value.set(1, 1);
const UP = new THREE.Vector3(0, 1, 0);
const rocketDirection = new THREE.Vector3(); // 매 프레임 새로 만들지 않고 돌려 씁니다

function launchFromBlock(target) {
  const [x, y, z] = BLOCKS[target.id].shape === "cube" ? target.before : [target.x, target.y, target.z];
  // 머리 바로 위가 아니라 바라보는 방향의 앞쪽 하늘에서 터지게 합니다
  const heading = player.yaw + (Math.random() - 0.5) * 0.6;
  spawnRocket(x + 0.5, y + 0.6, z + 0.5, { vx: -Math.sin(heading) * 13, vy: 17, vz: -Math.cos(heading) * 13, fuse: 1.4 + Math.random() * 0.3 });
  sound.fireworkLaunch(0.6);
}

function spawnRocket(x, y, z, { vx, vy, vz, fuse }) {
  const mesh = new THREE.Mesh(rocketGeometry, rocketMaterial);
  mesh.position.set(x, y, z);
  scene.add(mesh);
  rockets.push({ mesh, vel: new THREE.Vector3(vx, vy, vz), fuse });
}

function removeRocket(rocket) {
  scene.remove(rocket.mesh); // 모양과 재질은 모든 폭죽이 함께 쓰므로 지우지 않습니다
  rockets.splice(rockets.indexOf(rocket), 1);
}

function updateRockets(dt) {
  for (const rocket of [...rockets]) {
    const { mesh: { position, quaternion }, vel } = rocket;
    rocket.fuse -= dt;
    position.addScaledVector(vel, dt);
    quaternion.setFromUnitVectors(UP, rocketDirection.copy(vel).normalize());
    spawnParticle(position.x, position.y - 0.5, position.z, Math.random() - 0.5, -2, Math.random() - 0.5, [255, 200, 110], { life: 0.5, gravity: 3, size: 0.12, glow: true });
    // 시간이 다 되거나 블록에 부딪히면 터집니다
    if (rocket.fuse <= 0 || IS_SOLID[getBlock(Math.floor(position.x), Math.floor(position.y), Math.floor(position.z))]) {
      explodeFirework(position);
      removeRocket(rocket);
    }
  }
}

// 둥근 모양, 고리 모양, 아래로 늘어지는 모양 중 하나로 터집니다
function explodeFirework({ x, y, z }) {
  const shape = ["ball", "ring", "willow"][Math.floor(Math.random() * 3)];
  const main = shape === "willow" ? [255, 205, 100] : pickFireworkColor();
  const accent = pickFireworkColor();
  const tilt = Math.random() * 0.8;
  const amount = 130;
  for (let i = 0; i < amount; i++) {
    const isInner = i % 3 === 0;
    let angle = i * 2.39996, height = 1 - (2 * (i + 0.5)) / amount; // 공 표면에 고르게 퍼지는 방향
    if (shape === "ring" && !isInner) { angle = (i / amount) * Math.PI * 2; height = Math.sin(angle) * tilt; }
    const radius = Math.sqrt(Math.max(0, 1 - height * height));
    const speed = (isInner ? 8 : 17) * (0.92 + Math.random() * 0.16);
    spawnParticle(x, y, z, Math.cos(angle) * radius * speed, height * speed, Math.sin(angle) * radius * speed, isInner ? accent : main, {
      life: (shape === "willow" ? 2 : 1.3) + Math.random() * 0.5, gravity: shape === "willow" ? 5 : 2, drag: 2.2, size: 0.24, glow: true,
    });
  }
  sound.fireworkBurst(clamp(1 - Math.hypot(camera.position.x - x, camera.position.y - y, camera.position.z - z) / 90, 0.15, 1));
}
