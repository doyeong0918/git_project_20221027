"use strict";

/* =====================================================================
   [NEW] [3단계] 블록 설치와 파괴 - 바라보는 블록 찾기, 캐기, 놓기
   ===================================================================== */
// 시선을 따라 블록 칸을 하나씩 지나가며 처음 만나는 블록을 찾습니다
// before는 그 블록 바로 앞의 빈칸으로, 새 블록을 놓을 자리입니다
function raycastBlock(origin, direction, maxDistance) {
  const cell = [Math.floor(origin.x), Math.floor(origin.y), Math.floor(origin.z)];
  const start = [origin.x, origin.y, origin.z], dir = [direction.x, direction.y, direction.z];
  const step = dir.map(Math.sign);
  const perCell = dir.map((value) => Math.abs(1 / value));
  const next = dir.map((value, i) => (value === 0 ? Infinity : (value > 0 ? cell[i] + 1 - start[i] : start[i] - cell[i]) * perCell[i]));
  let before = [...cell], distance = 0;
  while (distance <= maxDistance) {
    const id = getBlock(...cell);
    if (id !== B.AIR && id !== B.WATER) return { x: cell[0], y: cell[1], z: cell[2], id, before, distance };
    before = [...cell];
    const axis = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2;
    distance = next[axis];
    next[axis] += perCell[axis];
    cell[axis] += step[axis];
  }
  return null;
}

// 지금 바라보는 대상
const aim = { block: null, mob: null };
const viewDirection = new THREE.Vector3();

// 바라보는 블록의 테두리
const outline = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.BoxGeometry(1.004, 1.004, 1.004)),
  new THREE.LineBasicMaterial({ color: 0x0a0d16, transparent: true, opacity: 0.6 }),
);
outline.visible = false;
scene.add(outline);

// 캐는 동안 블록 위에 겹쳐 보이는 금
const crackMaterial = new THREE.ShaderMaterial({
  uniforms: { uTiles: { value: tileTexture }, uLayer: { value: FIRST_CRACK_TILE } },
  transparent: true,
  depthWrite: false,
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    varying vec2 vUv;
    uniform highp sampler2DArray uTiles;
    uniform float uLayer;
    void main() {
      vec4 tile = texture(uTiles, vec3(vUv, uLayer));
      if (tile.a < 0.4) discard;
      gl_FragColor = vec4(tile.rgb, 0.7);
    }`,
});
const crackMesh = new THREE.Mesh(new THREE.BoxGeometry(1.008, 1.008, 1.008), crackMaterial);
crackMesh.visible = false;
crackMesh.renderOrder = 3;
scene.add(crackMesh);

function updateAim() {
  camera.getWorldDirection(viewDirection);
  aim.block = raycastBlock(camera.position, viewDirection, REACH);
  const mobHit = raycastMob(camera.position, viewDirection, 3.8);
  aim.mob = mobHit && (!aim.block || mobHit.distance < aim.block.distance) ? mobHit.mob : null;

  outline.visible = Boolean(aim.block) && !aim.mob;
  if (aim.block) outline.position.set(aim.block.x + 0.5, aim.block.y + 0.5, aim.block.z + 0.5);
}

/* ---------------------------------------------------------------------
   캐기
   --------------------------------------------------------------------- */
const mining = { key: "", progress: 0, soundTimer: 0, cooldown: 0, warned: false };

function resetMining() {
  mining.key = "";
  mining.progress = 0;
  mining.warned = false;
  crackMesh.visible = false;
}

function getMiningTime(block) {
  if (!block.tool) return block.hardness;
  return block.hardness / [1, 3, 5][game.pickaxe];
}

function updateMining(dt, isHolding) {
  mining.cooldown -= dt;
  const target = aim.block;
  if (!isHolding || !target || aim.mob) { resetMining(); return; }
  const block = BLOCKS[target.id];

  if (isCreative()) {
    if (mining.cooldown > 0) return;
    mining.cooldown = 0.2;
    swingHand();
    if (block.hardness !== Infinity) breakBlock(target.x, target.y, target.z);
    return;
  }

  const key = `${target.x},${target.y},${target.z}`;
  if (mining.key !== key) { resetMining(); mining.key = key; }
  mining.soundTimer -= dt;
  if (mining.soundTimer <= 0) {
    mining.soundTimer = 0.24;
    swingHand();
    sound.block(block.sound, 0.5);
    const [x, y, z] = target.before;
    spawnParticle(mix(x, target.x, 0.5) + 0.5, mix(y, target.y, 0.5) + 0.5, mix(z, target.z, 0.5) + 0.5, Math.random() - 0.5, 1.5, Math.random() - 0.5, pickTileColor(target.id), { life: 0.4, size: 0.09 });
  }
  if (block.hardness === Infinity || block.tier > game.pickaxe) {
    if (!mining.warned) {
      sound.denied();
      showToast(block.tier > game.pickaxe ? "별수정은 돌 곡괭이가 있어야 캘 수 있어요." : "이 블록은 캘 수 없어요.", true);
    }
    mining.warned = true;
    return;
  }

  mining.progress += dt / getMiningTime(block);
  crackMesh.visible = block.shape === "cube";
  crackMesh.position.copy(outline.position);
  crackMaterial.uniforms.uLayer.value = FIRST_CRACK_TILE + Math.min(7, Math.floor(mining.progress * 8));
  if (mining.progress >= 1) {
    breakBlock(target.x, target.y, target.z);
    resetMining();
  }
}

function breakBlock(x, y, z) {
  const id = getBlock(x, y, z);
  // 바다 높이 아래에서 물과 닿은 블록을 캐면 그 자리에 물이 들어옵니다
  const besideWater = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]].some(([dx, dy, dz]) => getBlock(x + dx, y + dy, z + dz) === B.WATER);
  setBlock(x, y, z, besideWater && y <= SEA_LEVEL ? B.WATER : B.AIR);
  burstBlock(x, y, z, id, 22);
  sound.block(BLOCKS[id].sound);
  if (!isCreative()) spawnDrop(x, y, z, BLOCKS[id].drop);

  // 위에 서 있던 꽃이나 횃불도 함께 떨어집니다
  const above = BLOCKS[getBlock(x, y + 1, z)];
  if (above.shape === "cross" || above.shape === "torch") breakBlock(x, y + 1, z);

  rebuildNearby(x, z);
  game.stats.broken++;
  completeStagePart("break");
  if (id === B.GRASS) completeStagePart("grass");
}

/* ---------------------------------------------------------------------
   놓기와 사용하기
   --------------------------------------------------------------------- */
function useItem() {
  const target = aim.block;
  if (target?.id === B.HEART) { useLighthouseHeart(); return; }

  const id = game.hotbar[game.selected];
  if (id === B.FIREWORK) { useFirework(target); return; } // [NEW] 폭죽은 바라보는 블록이 없어도 쓸 수 있습니다
  if (!target || id === null) return;
  const block = BLOCKS[id];
  // 풀이나 꽃을 겨냥하면 그 자리를 새 블록으로 바꿉니다
  const [x, y, z] = BLOCKS[target.id].shape === "cross" ? [target.x, target.y, target.z] : target.before;
  const current = BLOCKS[getBlock(x, y, z)];
  if (y >= WORLD_HEIGHT - 1 || (current.id !== B.AIR && current.id !== B.WATER && current.shape !== "cross")) return;
  if (block.shape !== "cube" && !IS_SOLID[getBlock(x, y - 1, z)]) return; // 꽃과 횃불은 바닥이 필요합니다
  if (block.solid && [player, ...mobs].some((body) => isBodyInsideCell(body, x, y, z))) return;

  setBlock(x, y, z, id);
  rebuildNearby(x, z);
  swingHand();
  sound.block(block.sound, 0.8);
  burstBlock(x, y, z, id, 6);
  if (!isCreative()) removeItem(id, 1);
  game.stats.placed++;
  completeStagePart("place");
}

function isBodyInsideCell(body, x, y, z) {
  const { pos, halfWidth, height } = body;
  return pos.x + halfWidth > x && pos.x - halfWidth < x + 1
    && pos.y + height > y && pos.y < y + 1
    && pos.z + halfWidth > z && pos.z - halfWidth < z + 1;
}

// [10단계] 최종 목표: 등대 심장에 별수정을 넣습니다
function useLighthouseHeart() {
  if (game.won) { showToast("등대가 환하게 빛나고 있어요."); return; }
  const missing = CRYSTAL_GOAL - game.placedCrystals;
  const giving = isCreative() ? missing : Math.min(missing, countItem(B.CRYSTAL));
  if (giving === 0) {
    sound.denied();
    showToast(`별수정이 ${missing}개 더 필요해요. 동굴 깊은 곳에서 찾을 수 있어요.`, true);
    return;
  }
  if (!isCreative()) removeItem(B.CRYSTAL, giving);
  game.placedCrystals += giving;
  swingHand();
  sound.chime();
  const { x, y, z } = terrain.lighthouse;
  burstColor(x + 0.5, y + 2.2, z + 0.5, [170, 255, 240], 40, { life: 1, gravity: 3, glow: true });
  refreshStatus();
  if (game.placedCrystals === CRYSTAL_GOAL) lightUpLighthouse();
}

/* =====================================================================
   [NEW] 손에 든 물건 - 화면 오른쪽 아래에 보이는 손, 블록, 도구
   ===================================================================== */
const hand = (() => {
  const group = new THREE.Group();
  const colorMaterial = createColorMaterial();
  const blockMaterial = createBlockMaterial();

  // 아이콘 그림의 점 하나하나를 작은 상자로 바꿔 입체 도구를 만듭니다
  const buildTool = (sprite, colors) => {
    const parts = [];
    sprite.rows.forEach((row, y) => [...row].forEach((letter, x) => {
      if (colors[letter]) parts.push({ from: [x / 12 - 0.5, 0.5 - y / 12, -0.04], size: [1 / 12, 1 / 12, 1 / 12], color: colors[letter] });
    }));
    return new THREE.Mesh(buildBoxModel(parts), colorMaterial);
  };
  const models = {
    arm: new THREE.Mesh(buildBoxModel([
      { from: [-0.13, -0.13, -0.7], size: [0.26, 0.26, 0.5], color: "#e0a984" },
      { from: [-0.14, -0.14, -0.2], size: [0.28, 0.28, 0.6], color: "#2f6f8f" },
    ]), colorMaterial),
    woodPickaxe: buildTool(SPRITES.pickaxe, WOOD_PICKAXE_COLORS),
    stonePickaxe: buildTool(SPRITES.pickaxe, SPRITES.pickaxe.colors),
    sword: buildTool(SPRITES.sword, SPRITES.sword.colors),
    firework: buildTool(SPRITES.firework, SPRITES.firework.colors),
    block: new THREE.Mesh(getBlockGeometry(B.GRASS), blockMaterial),
  };
  models.arm.rotation.set(0.5, 0.35, 0);
  models.block.rotation.y = 0.75;
  models.block.scale.setScalar(0.4);
  for (const tool of [models.woodPickaxe, models.stonePickaxe, models.sword]) {
    tool.rotation.set(0.1, -1.1, 0.25);
    tool.scale.setScalar(0.72);
    tool.position.set(0, 0.2, 0);
  }
  models.firework.rotation.set(0.1, -0.5, -0.3);
  models.firework.scale.setScalar(0.46);
  Object.values(models).forEach((model) => group.add(model));
  handScene.add(group);
  return { group, models, colorMaterial, blockMaterial, swing: { value: 0 }, sway: { x: 0, y: 0 } };
})();

function swingHand() {
  gsap.killTweensOf(hand.swing);
  gsap.timeline().to(hand.swing, { value: 1, duration: 0.07, ease: "power2.out" }).to(hand.swing, { value: 0, duration: 0.16, ease: "power1.in" });
}

function updateHand(dt, isMining) {
  const held = game.hotbar[game.selected];
  let shown = held === null ? "arm" : held === B.FIREWORK ? "firework" : "block";
  if (aim.mob && game.sword) shown = "sword";
  else if (isMining && aim.block && BLOCKS[aim.block.id].tool && game.pickaxe) shown = game.pickaxe === 2 ? "stonePickaxe" : "woodPickaxe";
  for (const [name, model] of Object.entries(hand.models)) model.visible = name === shown;
  if (shown === "block") hand.models.block.geometry = getBlockGeometry(held);

  // 걸을 때 살짝 흔들리고, 휘두를 때 앞으로 나갑니다
  const walking = player.onGround && !prefersReducedMotion ? Math.min(Math.hypot(player.vel.x, player.vel.z) / WALK_SPEED, 1) : 0;
  const follow = 1 - Math.exp(-10 * dt);
  hand.sway.x += (Math.sin(player.stepDistance * 1.5) * 0.035 * walking - hand.sway.x) * follow;
  hand.sway.y += (-Math.abs(Math.cos(player.stepDistance * 1.5)) * 0.03 * walking - hand.sway.y) * follow;
  const swing = hand.swing.value;
  const side = Math.min(0.62, handCamera.aspect * 0.42); // 세로 화면에서는 작게, 안쪽에 보이게 합니다
  hand.group.scale.setScalar(Math.min(1, 0.45 + handCamera.aspect * 0.4));
  hand.group.position.set(side + hand.sway.x - swing * 0.16, -0.52 + hand.sway.y + swing * 0.12, -1.25 - swing * 0.2);
  hand.group.rotation.set(-swing * 0.75, swing * 0.25, 0);

  applyLocalLight(hand.colorMaterial, camera.position.x, camera.position.y, camera.position.z);
  hand.blockMaterial.uniforms.uLocalLight.value.copy(hand.colorMaterial.uniforms.uLocalLight.value);
}
