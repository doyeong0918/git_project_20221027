"use strict";

/* =====================================================================
   [NEW] [6단계] 무한 지형 - 플레이어 주변 청크만 만들고 멀어지면 지웁니다
   ===================================================================== */
const chunks = new Map();       // 지금 불러온 청크
const editsByChunk = new Map(); // 플레이어가 바꾼 블록(저장 대상). 청크가 지워져도 남습니다
let viewDistance = 7;
let lastChunk = null;           // 방금 찾은 청크를 기억해 검색을 줄입니다

const chunkKey = (cx, cz) => (cx + 32768) * 65536 + (cz + 32768);
const cellIndex = (x, y, z) => (x & 15) | ((z & 15) << 4) | (y << 8);

function getChunk(cx, cz) {
  if (lastChunk && lastChunk.cx === cx && lastChunk.cz === cz) return lastChunk;
  const chunk = chunks.get(chunkKey(cx, cz)) ?? null;
  if (chunk) lastChunk = chunk;
  return chunk;
}

function getBlock(x, y, z) {
  if (y < 0) return B.BEDROCK;
  if (y >= WORLD_HEIGHT) return B.AIR;
  const chunk = getChunk(x >> 4, z >> 4);
  return chunk ? chunk.blocks[cellIndex(x, y, z)] : B.BEDROCK; // 아직 없는 땅으로는 들어갈 수 없습니다
}

// 그 칸의 햇빛과 횃불 빛(0~15)
function getLight(x, y, z) {
  if (y >= WORLD_HEIGHT) return { sky: 15, lamp: 0 };
  const chunk = y < 0 ? null : getChunk(x >> 4, z >> 4);
  if (!chunk) return { sky: 0, lamp: 0 };
  const index = cellIndex(x, y, z);
  return { sky: chunk.sky[index], lamp: chunk.lamp[index] };
}

function createChunk(cx, cz) {
  const cells = CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT;
  const chunk = {
    cx, cz,
    blocks: new Uint8Array(cells),
    sky: new Uint8Array(cells),
    lamp: new Uint8Array(cells),
    columnTop: new Int16Array(CHUNK_SIZE * CHUNK_SIZE), // 하늘에서 내려온 빛이 처음 막히는 높이
    neighbors: [null, null, null, null],                // +x, -x, +z, -z
    crystals: [],
    solidMesh: null, waterMesh: null,
    dirty: true,                                        // 모양을 다시 만들어야 하는지
  };
  fillChunk(chunk);

  [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dz], side) => {
    const other = chunks.get(chunkKey(cx + dx, cz + dz));
    if (!other) return;
    chunk.neighbors[side] = other;
    other.neighbors[side ^ 1] = chunk;
  });
  chunks.set(chunkKey(cx, cz), chunk);
  lightNewChunk(chunk);
}

// 청크 안의 블록을 채웁니다
function fillChunk(chunk) {
  const { blocks } = chunk;
  const startX = chunk.cx * CHUNK_SIZE, startZ = chunk.cz * CHUNK_SIZE;
  const random = createRandom(hashNumbers(chunk.cx, chunk.cz, terrain.seed));

  // 가파른 정도를 알기 위해 한 칸 더 넓게 높이를 구합니다
  const heights = new Int16Array(18 * 18);
  for (let z = -1; z <= 16; z++) for (let x = -1; x <= 16; x++) heights[(z + 1) * 18 + x + 1] = getHeight(startX + x, startZ + z);

  for (let z = 0; z < CHUNK_SIZE; z++) {
    for (let x = 0; x < CHUNK_SIZE; x++) {
      const at = (z + 1) * 18 + x + 1;
      const height = heights[at];
      const steepness = Math.max(...[1, -1, 18, -18].map((step) => Math.abs(heights[at + step] - height)));
      const worldX = startX + x, worldZ = startZ + z;
      const surface = getSurfaceBlock(height, steepness, worldX, worldZ);
      const under = surface === B.SAND || surface === B.STONE ? surface : B.DIRT;

      for (let y = 0; y <= Math.max(height, SEA_LEVEL); y++) {
        let id = B.STONE; // [9단계] 지하엔 돌
        if (y === 0) id = B.BEDROCK;
        else if (y > height) id = B.WATER;
        else if (isCave(worldX, y, worldZ, height)) id = B.AIR;
        else if (y === height) id = surface;
        else if (y > height - 4) id = under;
        blocks[cellIndex(x, y, z)] = id;
      }

      // 풀과 꽃
      const groundIndex = cellIndex(x, height, z);
      if (blocks[groundIndex] === B.GRASS && random() < 0.16) {
        const meadow = terrain.detail.noise(worldX * 0.05, worldZ * 0.05) > 0.25;
        const roll = meadow ? random() : 1;
        blocks[groundIndex + 256] = roll < 0.4 ? B.FLOWER_RED : roll < 0.7 ? B.FLOWER_BLUE : B.TALL_GRASS;
      }
    }
  }

  // 석탄 덩어리
  for (let i = 0; i < 9; i++) {
    let x = Math.floor(random() * 16), y = 4 + Math.floor(random() * 38), z = Math.floor(random() * 16);
    for (let step = 0; step < 7; step++) {
      if (blocks[cellIndex(x, y, z)] === B.STONE) blocks[cellIndex(x, y, z)] = B.COAL;
      const axis = random() * 3, move = random() < 0.5 ? -1 : 1;
      if (axis < 1) x = clamp(x + move, 0, 15);
      else if (axis < 2) y = clamp(y + move, 2, 60);
      else z = clamp(z + move, 0, 15);
    }
  }

  // 별수정: 동굴 벽에 드러난 돌 하나를 바꿉니다
  for (let i = 0; i < 70; i++) {
    const index = cellIndex(1 + Math.floor(random() * 14), 4 + Math.floor(random() * 14), 1 + Math.floor(random() * 14));
    const besideCave = [1, -1, 16, -16, 256, -256].some((step) => blocks[index + step] === B.AIR);
    if (blocks[index] !== B.STONE || !besideCave) continue;
    if (random() < 0.6) blocks[index] = B.CRYSTAL;
    break;
  }

  // 나무와 등대: 옆 청크에서 뻗어 온 부분도 함께 채웁니다
  const put = (x, y, z, id, onlyIfEmpty) => {
    if (x >> 4 !== chunk.cx || z >> 4 !== chunk.cz || y < 0 || y >= WORLD_HEIGHT) return;
    const index = cellIndex(x, y, z);
    if (!onlyIfEmpty || !IS_SOLID[blocks[index]]) blocks[index] = id;
  };
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) getTreesInChunk(chunk.cx + dx, chunk.cz + dz).forEach((tree) => growTree(tree, put));
  }
  for (const [x, y, z, id] of terrain.lighthouse.blocks) put(x, y, z, id, false);

  // [8단계] 플레이어가 바꿨던 블록을 다시 적용합니다
  editsByChunk.get(chunkKey(chunk.cx, chunk.cz))?.forEach((id, index) => { blocks[index] = id; });

  blocks.forEach((id, index) => {
    if (id === B.CRYSTAL) chunk.crystals.push({ index, x: startX + (index & 15), y: index >> 8, z: startZ + ((index >> 4) & 15) });
  });
}

function growTree(tree, put) {
  const random = createRandom(tree.leafSeed);
  const leaf = tree.blossom ? B.BLOSSOM : B.LEAVES;
  const layers = tree.blossom ? [2, 3, 3, 2, 1] : [2, 2, 2, 1]; // 아래층부터 잎의 반지름
  layers.forEach((radius, level) => {
    for (let x = -radius; x <= radius; x++) {
      for (let z = -radius; z <= radius; z++) {
        const distance = Math.hypot(x, z);
        const ragged = random() < 0.55 ? 0.9 : 0.3; // 가장자리를 들쭉날쭉하게
        if (distance <= radius + ragged) put(tree.x + x, tree.y + tree.trunk - 2 + level, tree.z + z, leaf, true);
      }
    }
  });
  for (let y = 0; y <= tree.trunk; y++) put(tree.x, tree.y + y, tree.z, B.LOG, false);
}

function removeChunk(chunk) {
  deleteMesh(chunk.solidMesh);
  deleteMesh(chunk.waterMesh);
  chunk.neighbors.forEach((other, side) => { if (other) other.neighbors[side ^ 1] = null; });
  chunks.delete(chunkKey(chunk.cx, chunk.cz));
  if (lastChunk === chunk) lastChunk = null;
}

function hasAllNeighbors(chunk) {
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (!chunks.has(chunkKey(chunk.cx + dx, chunk.cz + dz))) return false;
  return true;
}

// 가까운 순서로 정렬한 주변 청크 위치
let chunkOrder = [];
function updateChunkOrder() {
  const radius = viewDistance + 2;
  chunkOrder = [];
  for (let x = -radius; x <= radius; x++) for (let z = -radius; z <= radius; z++) {
    const distance = Math.hypot(x, z);
    if (distance <= radius) chunkOrder.push({ x, z, distance });
  }
  chunkOrder.sort((a, b) => a.distance - b.distance);
  shared.uFogFar.value = viewDistance * CHUNK_SIZE - 6;
}

// [6단계] 플레이어가 움직일 때마다 새 지형을 만듭니다
// budget: 이번 프레임에 쓸 수 있는 시간(ms). 다 만들었으면 true를 돌려줍니다
function updateChunksAround(x, z, budget) {
  const started = performance.now();
  const centerX = Math.floor(x) >> 4, centerZ = Math.floor(z) >> 4;

  for (const spot of chunkOrder) {
    if (performance.now() - started > budget) return false;
    const cx = centerX + spot.x, cz = centerZ + spot.z;
    if (!chunks.has(chunkKey(cx, cz))) createChunk(cx, cz);
  }
  for (const spot of chunkOrder) {
    if (performance.now() - started > budget) return false;
    const chunk = chunks.get(chunkKey(centerX + spot.x, centerZ + spot.z));
    if (chunk.dirty && spot.distance <= viewDistance && hasAllNeighbors(chunk)) buildChunkMesh(chunk);
  }
  for (const chunk of chunks.values()) {
    if (Math.hypot(chunk.cx - centerX, chunk.cz - centerZ) > viewDistance + 4) removeChunk(chunk);
  }
  return true;
}

// 블록을 바꾼 직후 화면에 바로 보이도록 주변 청크를 즉시 갱신합니다
function rebuildNearby(x, z) {
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    const chunk = getChunk((x >> 4) + dx, (z >> 4) + dz);
    if (chunk?.dirty && hasAllNeighbors(chunk)) buildChunkMesh(chunk);
  }
}
