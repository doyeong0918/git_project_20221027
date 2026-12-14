"use strict";

/* =====================================================================
   [NEW] [2단계] 지형 생성 - 좌표를 넣으면 땅 높이를 알려주는 함수
   ===================================================================== */
const terrain = {
  seed: 0,
  noise: null,       // 큰 모양(대륙, 산)
  detail: null,      // 작은 모양(언덕, 동굴)
  seaAngle: 0,       // 시작점에서 바다가 있는 방향
  mountain: { x: 0, z: 0 },
  lighthouse: null,  // { x, y, z, doorX, doorZ, blocks }
  spawn: { x: 0, y: 30, z: 0 },
};

// 노이즈를 세 겹 겹쳐 자연스러운 굴곡을 만듭니다
function layeredNoise(noise, x, z) {
  return (noise.noise(x, z) + noise.noise(x * 2.1 + 7, z * 2.1) * 0.5 + noise.noise(x * 4.3, z * 4.3 + 11) * 0.25) / 1.75;
}

function getNaturalHeight(x, z) {
  const { noise, detail, seaAngle, mountain } = terrain;
  const fromStart = Math.hypot(x, z);

  // 1) 대륙: 시작점 주변은 땅, seaAngle 방향은 바다가 되도록 조금 밀어줍니다
  const seaX = x - Math.cos(seaAngle) * 92, seaZ = z - Math.sin(seaAngle) * 92;
  let land = layeredNoise(noise, x * 0.0045, z * 0.0045) * 0.75 + 0.12;
  land += 0.5 * Math.exp(-((fromStart / 70) ** 2)) - 1.1 * Math.exp(-((seaX * seaX + seaZ * seaZ) / 48 ** 2));
  let height = 8 + 14 * smoothstep(-0.3, 0.1, land);

  // 2) 언덕
  const inland = smoothstep(0.02, 0.3, land);
  height += inland * (layeredNoise(detail, x * 0.017, z * 0.017) * 0.5 + 0.5) * 8;

  // 3) 산: 뾰족한 능선을 더합니다. 시작점 근처에는 산이 하나 꼭 생깁니다
  const guaranteed = Math.exp(-(((x - mountain.x) ** 2 + (z - mountain.z) ** 2) / 30 ** 2));
  const farMountain = smoothstep(0.12, 0.55, noise.noise(x * 0.006 + 100, z * 0.006)) * inland * smoothstep(75, 120, fromStart);
  const mountainArea = Math.max(farMountain, guaranteed);
  const ridge = 1 - Math.abs(detail.noise(x * 0.016 + 40, z * 0.016));
  height += mountainArea * (ridge ** 1.6 * 20 + 9);

  // 4) 계곡: 노이즈가 0에 가까운 선을 따라 땅을 낮춰 강이 흐르게 합니다
  const riverLine = Math.abs(noise.noise(x * 0.0052 + 300, z * 0.0052));
  const valley = (1 - smoothstep(0.012, 0.1, riverLine)) * smoothstep(34, 60, fromStart) * (1 - guaranteed);
  height = mix(height, Math.min(height, SEA_LEVEL - 2), valley * 0.94);

  // 5) [1단계] 시작점 주변은 초록 평지로 고르게 만듭니다
  const plain = 1 - smoothstep(18, 40, fromStart);
  height = mix(height, SEA_LEVEL + 4 + detail.noise(x * 0.03, z * 0.03) * 0.8, plain);
  return clamp(Math.round(height), 5, 53);
}

function getHeight(x, z) {
  const height = getNaturalHeight(x, z);
  const tower = terrain.lighthouse;
  if (!tower) return height;
  // 등대 주변은 평평하게 다집니다
  const distance = Math.hypot(x - tower.x, z - tower.z);
  return distance > 13 ? height : Math.round(mix(tower.y, height, smoothstep(6.5, 13, distance)));
}

function isCave(x, y, z, height) {
  if (y < 2 || y > height) return false;
  const { detail, noise, lighthouse } = terrain;
  if (height <= SEA_LEVEL + 2 || Math.hypot(x - lighthouse.x, z - lighthouse.z) < 12) {
    if (y > height - 7) return false; // 바다와 등대 아래는 뚫리지 않게 합니다
  } else if (y > height - 5 && noise.noise(x * 0.03 + 60, z * 0.03) < 0.2) {
    return false; // 동굴 입구는 일부 지역에만 만듭니다
  }
  if (y < 17 && detail.noise3d(x * 0.045, y * 0.09, z * 0.045) > 0.6) return true; // 넓은 방
  return Math.abs(detail.noise3d(x * 0.05, y * 0.07, z * 0.05)) < 0.12
    && Math.abs(detail.noise3d(x * 0.05 + 90, y * 0.07, z * 0.05 + 30)) < 0.12; // 구불구불한 굴
}

// [9단계] 높이에 따라 땅의 재료가 달라집니다
function getSurfaceBlock(height, steepness, x, z) {
  if (height >= SNOW_LEVEL + terrain.detail.noise(x * 0.1, z * 0.1) * 2) return B.SNOW; // 정상엔 눈
  if (height <= SEA_LEVEL + 1) return height >= SEA_LEVEL - 5 ? B.SAND : B.DIRT;        // 바닷가엔 모래
  return steepness >= 3 ? B.STONE : B.GRASS;                                            // 절벽엔 돌
}

// 청크 하나에서 자라는 나무 목록. 같은 좌표면 항상 같은 결과가 나옵니다
function getTreesInChunk(cx, cz) {
  const { noise, lighthouse, spawn } = terrain;
  const random = createRandom(hashNumbers(cx, cz, terrain.seed + 1));
  const trees = [];
  for (let attempt = 0; attempt < 7; attempt++) {
    const x = cx * CHUNK_SIZE + Math.floor(random() * CHUNK_SIZE);
    const z = cz * CHUNK_SIZE + Math.floor(random() * CHUNK_SIZE);
    const chance = random(), sizeRoll = random(), leafSeed = Math.floor(random() * 1e9);
    if (chance > 0.16 + noise.noise(x * 0.02, z * 0.02 + 50) * 0.75) continue;
    const height = getHeight(x, z);
    if (height <= SEA_LEVEL + 1 || height >= SNOW_LEVEL - 3) continue;
    if (Math.hypot(x - lighthouse.x, z - lighthouse.z) < 13 || Math.hypot(x - spawn.x, z - spawn.z) < 5) continue;
    if (isCave(x, height, z, height) || trees.some((tree) => Math.hypot(tree.x - x, tree.z - z) < 4)) continue;
    const blossom = noise.noise(x * 0.012 + 77, z * 0.012) > 0.18;
    trees.push({ x, z, y: height + 1, trunk: 4 + Math.floor(sizeRoll * 3), blossom, leafSeed });
  }
  return trees;
}

// 등대 건물을 블록 목록으로 만듭니다. 지형과 똑같이 청크를 만들 때 채워 넣습니다
function buildLighthouse() {
  const { seaAngle } = terrain;
  const alongSea = (distance) => [Math.round(Math.cos(seaAngle) * distance), Math.round(Math.sin(seaAngle) * distance)];
  let distance = 20;
  while (distance < 90 && getNaturalHeight(...alongSea(distance)) > SEA_LEVEL + 1) distance++;
  const [x, z] = alongSea(Math.max(distance - 13, 18)); // 바닷가에서 조금 안쪽
  const y = clamp(getNaturalHeight(x, z), SEA_LEVEL + 3, SEA_LEVEL + 9);

  // 문은 시작점(섬 안쪽)을 바라봅니다
  const alongX = Math.abs(x) > Math.abs(z);
  const doorX = alongX ? -Math.sign(x) : 0, doorZ = alongX ? 0 : -Math.sign(z);
  const towerBlocks = [];
  const put = (dx, dy, dz, id) => towerBlocks.push([x + dx, y + dy, z + dz, id]);
  const isDoor = (dx, dz) => (alongX ? dz === 0 && Math.sign(dx) === doorX : dx === 0 && Math.sign(dz) === doorZ);

  for (let dx = -6; dx <= 6; dx++) {
    for (let dz = -6; dz <= 6; dz++) {
      const radius = Math.hypot(dx, dz);
      if (radius > 6.3) continue;
      const door = isDoor(dx, dz);
      for (let dy = 1; dy <= 26; dy++) put(dx, dy, dz, B.AIR);
      put(dx, 0, dz, radius <= 4.5 || door ? B.BRICK : B.GRASS);
      if (radius > 3.7 && radius <= 4.5 && !door) put(dx, 1, dz, B.BRICK);

      // 빨강과 하양 줄무늬 벽
      if (radius > 2.9 && radius <= 3.7) {
        for (let dy = door ? 4 : 1; dy <= 16; dy++) {
          const isWindow = (dx === 0 || dz === 0) && (dy === 8 || dy === 13);
          const isRed = (dy >= 6 && dy <= 9) || dy >= 14;
          put(dx, dy, dz, isWindow ? B.GLASS : isRed ? B.RED : B.WHITE);
        }
      }
      // 꼭대기 층과 지붕
      if (radius <= 4.5) {
        put(dx, 17, dz, B.BRICK);
        if (radius > 3.7) put(dx, 18, dz, B.GLASS);
        if (Math.abs(dx) === 3 && Math.abs(dz) === 3) for (let dy = 18; dy <= 21; dy++) put(dx, dy, dz, B.BRICK);
        put(dx, 22, dz, B.RED);
        if (radius <= 3.2) put(dx, 23, dz, B.RED);
        if (radius <= 2.3) put(dx, 24, dz, B.RED);
        if (radius < 1) put(dx, 25, dz, B.BRICK);
      }
    }
  }

  // 나선 계단: 벽 안쪽 한 바퀴(16칸)를 돌며 한 칸씩 올라갑니다
  const ring = [];
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) if (Math.max(Math.abs(dx), Math.abs(dz)) === 2) ring.push([dx, dz]);
  ring.sort((a, b) => Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0]));
  const doorIndex = ring.findIndex(([dx, dz]) => dx === doorX * 2 && dz === doorZ * 2);
  for (let step = 0; step < 16; step++) {
    const [dx, dz] = ring[(doorIndex + 1 + step) % 16];
    put(dx, 1 + step, dz, B.PLANKS);
    if (step >= 12) put(dx, 17, dz, B.AIR); // 꼭대기로 나가는 구멍
  }

  put(0, 1, 0, B.HEART);
  put(0, 18, 0, B.BRICK);
  put(0, 19, 0, B.LAMP_OFF);
  put(0, 20, 0, B.LAMP_OFF);
  for (const side of [-2, 2]) put(doorX * 5 + doorZ * side, 1, doorZ * 5 + doorX * side, B.TORCH);

  terrain.lighthouse = { x, y, z, doorX, doorZ, blocks: towerBlocks };
}

function prepareTerrain(seed) {
  const random = createRandom(seed);
  terrain.seed = seed;
  terrain.noise = new SimplexNoise({ random });
  terrain.detail = new SimplexNoise({ random });
  terrain.seaAngle = random() * Math.PI * 2;
  const mountainAngle = terrain.seaAngle + Math.PI + (random() - 0.5);
  terrain.mountain = { x: Math.cos(mountainAngle) * 78, z: Math.sin(mountainAngle) * 78 };
  terrain.lighthouse = null;
  buildLighthouse();
  const tower = terrain.lighthouse;
  const x = tower.x + tower.doorX * 14, z = tower.z + tower.doorZ * 14;
  terrain.spawn = { x: x + 0.5, y: getHeight(x, z) + 1, z: z + 0.5 };
}
