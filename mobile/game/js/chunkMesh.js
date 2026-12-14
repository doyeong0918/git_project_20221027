"use strict";

/* =====================================================================
   [NEW] 청크 모양 만들기 - 눈에 보이는 면만 골라 한 덩어리로 합칩니다
   ===================================================================== */
// 이웃 칸까지 한 번에 읽기 위해 18 x 66 x 18 크기로 복사해 두는 공간
const PAD = 18;
const PAD_LAYER = PAD * PAD;
const padBlocks = new Uint8Array(PAD_LAYER * (WORLD_HEIGHT + 2));
const padSky = new Uint8Array(padBlocks.length);
const padLamp = new Uint8Array(padBlocks.length);

// 면의 네 꼭짓점마다 빛을 섞을 이웃 칸의 위치를 미리 계산합니다
for (const face of FACES) {
  const steps = [1, PAD_LAYER, PAD]; // x, y, z로 한 칸 움직일 때의 번호 변화
  const axis = face.dir.findIndex((value) => value !== 0);
  const [axisA, axisB] = [0, 1, 2].filter((value) => value !== axis);
  face.step = face.dir[axis] * steps[axis];
  face.around = face.corners.map((corner) => {
    const a = (corner[axisA] ? 1 : -1) * steps[axisA];
    const b = (corner[axisB] ? 1 : -1) * steps[axisB];
    return [a, b, a + b];
  });
}

function copyAroundChunk(chunk) {
  padBlocks.fill(B.STONE, 0, PAD_LAYER);
  padBlocks.fill(B.AIR, PAD_LAYER * (WORLD_HEIGHT + 1));
  padSky.fill(15, PAD_LAYER * (WORLD_HEIGHT + 1));
  for (let z = -1; z <= 16; z++) {
    for (let x = -1; x <= 16; x++) {
      const source = getChunk(chunk.cx + (x >> 4), chunk.cz + (z >> 4));
      const column = (x & 15) | ((z & 15) << 4);
      let target = (z + 1) * PAD + x + 1 + PAD_LAYER;
      for (let y = 0; y < WORLD_HEIGHT; y++, target += PAD_LAYER) {
        const index = column + y * 256;
        padBlocks[target] = source.blocks[index];
        padSky[target] = source.sky[index];
        padLamp[target] = source.lamp[index];
      }
    }
  }
}

function getWaterDepth(padIndex) {
  let depth = 0;
  while (depth < 9 && padIndex >= 0 && padBlocks[padIndex] === B.WATER) { depth++; padIndex -= PAD_LAYER; }
  return depth / 9;
}

function buildChunkMesh(chunk) {
  copyAroundChunk(chunk);
  const solid = createMeshOutput(), water = createMeshOutput();
  const sky = [0, 0, 0, 0], lamp = [0, 0, 0, 0], shade = [0, 0, 0, 0];

  for (let index = 0; index < chunk.blocks.length; index++) {
    const id = chunk.blocks[index];
    if (id === B.AIR) continue;
    const x = index & 15, z = (index >> 4) & 15, y = index >> 8;
    const at = (z + 1) * PAD + x + 1 + (y + 1) * PAD_LAYER;
    const block = BLOCKS[id];

    if (block.shape === "cross" || block.shape === "torch") {
      pushSmallBlock(solid, block, x, y, z, padSky[at] / 15, padLamp[at] / 15);
      continue;
    }

    for (const face of FACES) {
      const next = at + face.step;
      const nextId = padBlocks[next];
      if (IS_OPAQUE[nextId]) continue; // 옆 블록에 가려진 면은 만들지 않습니다
      if (nextId === id && (id === B.WATER || id === B.GLASS)) continue;

      if (id === B.WATER) {
        if (face.dir[1] < 0 || (face.dir[1] === 0 && nextId !== B.AIR)) continue;
        const top = padBlocks[at + PAD_LAYER] === B.WATER ? 1 : 0.875;
        const corners = face.corners.map((corner) => [x + corner[0], y + corner[1] * top, z + corner[2]]);
        for (let i = 0; i < 4; i++) {
          const a = face.corners[i][0] ? 1 : -1, b = face.corners[i][2] ? PAD : -PAD;
          shade[i] = (getWaterDepth(at) + getWaterDepth(at + a) + getWaterDepth(at + b) + getWaterDepth(at + a + b)) / 4;
          sky[i] = padSky[next] / 15;
          lamp[i] = padLamp[next] / 15;
        }
        pushQuad(water, corners, FACE_UV, 0, sky, lamp, shade, 0);
        continue;
      }

      // 꼭짓점 주변 네 칸의 빛을 평균 내고, 막힌 칸이 많을수록 구석을 어둡게 합니다
      for (let i = 0; i < 4; i++) {
        const [stepA, stepB, stepCorner] = face.around[i];
        const blockA = IS_OPAQUE[padBlocks[next + stepA]], blockB = IS_OPAQUE[padBlocks[next + stepB]];
        const blockC = blockA && blockB ? 1 : IS_OPAQUE[padBlocks[next + stepCorner]];
        let skySum = padSky[next], lampSum = padLamp[next], count = 1;
        if (!blockA) { skySum += padSky[next + stepA]; lampSum += padLamp[next + stepA]; count++; }
        if (!blockB) { skySum += padSky[next + stepB]; lampSum += padLamp[next + stepB]; count++; }
        if (!blockC) { skySum += padSky[next + stepCorner]; lampSum += padLamp[next + stepCorner]; count++; }
        sky[i] = skySum / count / 15;
        lamp[i] = lampSum / count / 15;
        shade[i] = face.shade * (1 - 0.16 * (blockA + blockB + blockC));
      }
      const corners = face.corners.map((corner) => [x + corner[0], y + corner[1], z + corner[2]]);
      const sway = id === B.LEAVES || id === B.BLOSSOM ? 0.35 : 0;
      pushQuad(solid, corners, FACE_UV, block.tiles[face.tile], sky, lamp, shade, sway);
    }
  }

  chunk.solidMesh = replaceChunkMesh(chunk, chunk.solidMesh, solid, worldMaterial);
  chunk.waterMesh = replaceChunkMesh(chunk, chunk.waterMesh, water, waterMaterial);
  chunk.dirty = false;
}

// 풀과 꽃은 X자로 겹친 두 장, 횃불은 가는 막대로 만듭니다
function pushSmallBlock(output, block, x, y, z, skyValue, lampValue) {
  const sky = Array(4).fill(skyValue), lamp = Array(4).fill(lampValue), shade = [1, 1, 1, 1];
  if (block.shape === "torch") {
    const a = 7 / 16, b = 9 / 16, top = 10 / 16;
    for (const face of FACES) {
      if (face.dir[1] < 0) continue;
      const corners = face.corners.map((corner) => [x + (corner[0] ? b : a), y + corner[1] * top, z + (corner[2] ? b : a)]);
      const uvs = face.dir[1] ? [[a, 8 / 16], [b, 8 / 16], [b, top], [a, top]] : FACE_UV.map(([u, v]) => [u ? b : a, v * top]);
      pushQuad(output, corners, uvs, block.tiles[1], sky, lamp, shade, 0);
    }
    return;
  }
  // 앞뒤 양쪽에서 보이도록 방향을 바꿔 두 번씩 만듭니다
  for (const [x0, z0, x1, z1] of [[0.1, 0.1, 0.9, 0.9], [0.9, 0.9, 0.1, 0.1], [0.1, 0.9, 0.9, 0.1], [0.9, 0.1, 0.1, 0.9]]) {
    const corners = [[x + x0, y, z + z0], [x + x1, y, z + z1], [x + x1, y + 1, z + z1], [x + x0, y + 1, z + z0]];
    pushQuad(output, corners, FACE_UV, block.tiles[1], sky, lamp, shade, 0);
  }
}

function deleteMesh(mesh) {
  if (!mesh) return;
  mesh.geometry.dispose(); // 쓰지 않는 모양은 그래픽 메모리에서 지웁니다
  scene.remove(mesh);
}

function replaceChunkMesh(chunk, oldMesh, output, material) {
  deleteMesh(oldMesh);
  if (!output.indexes.length) return null;
  const mesh = new THREE.Mesh(finishMeshOutput(output), material);
  mesh.position.set(chunk.cx * CHUNK_SIZE, 0, chunk.cz * CHUNK_SIZE);
  mesh.updateMatrixWorld();
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = material === waterMaterial ? 2 : 0;
  scene.add(mesh);
  return mesh;
}
