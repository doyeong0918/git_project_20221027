"use strict";

/* =====================================================================
   [NEW] 빛 계산 - 햇빛과 횃불 빛이 한 칸씩 번지며 약해집니다
   ===================================================================== */
// 방향 번호: 0 +x, 1 -x, 2 +z, 3 -z, 4 위, 5 아래
// 이웃 칸의 위치는 변수 두 개에 담아 돌려줍니다(수십만 번 불리므로 객체를 만들지 않습니다)
let stepChunk = null, stepIndex = 0;
function stepTo(chunk, index, direction) {
  stepChunk = chunk;
  switch (direction) {
    case 0: if ((index & 15) < 15) stepIndex = index + 1; else { stepChunk = chunk.neighbors[0]; stepIndex = index - 15; } break;
    case 1: if ((index & 15) > 0) stepIndex = index - 1; else { stepChunk = chunk.neighbors[1]; stepIndex = index + 15; } break;
    case 2: if ((index & 240) < 240) stepIndex = index + 16; else { stepChunk = chunk.neighbors[2]; stepIndex = index - 240; } break;
    case 3: if ((index & 240) > 0) stepIndex = index - 16; else { stepChunk = chunk.neighbors[3]; stepIndex = index + 240; } break;
    case 4: stepIndex = index + 256; if (stepIndex >= chunk.blocks.length) stepChunk = null; break;
    default: stepIndex = index - 256; if (stepIndex < 0) stepChunk = null;
  }
  return stepChunk !== null;
}

// 칸이 바뀌면 그 청크와 맞닿은 청크의 모양을 다시 만들도록 표시합니다
function markDirty(chunk, index) {
  chunk.dirty = true;
  const x = index & 15, z = (index >> 4) & 15;
  const sideX = x === 0 ? chunk.neighbors[1] : x === 15 ? chunk.neighbors[0] : null;
  const sideZ = z === 0 ? chunk.neighbors[3] : z === 15 ? chunk.neighbors[2] : null;
  if (sideX) {
    sideX.dirty = true;
    const corner = z === 0 ? sideX.neighbors[3] : z === 15 ? sideX.neighbors[2] : null;
    if (corner) corner.dirty = true;
  }
  if (sideZ) sideZ.dirty = true;
}

// queue: [청크, 칸 번호, 청크, 칸 번호, ...], channel: "sky" 또는 "lamp"
function spreadLight(queue, channel) {
  const isSky = channel === "sky";
  for (let head = 0; head < queue.length; head += 2) {
    const chunk = queue[head], index = queue[head + 1];
    const level = chunk[channel][index];
    if (level <= 1) continue;
    for (let direction = 0; direction < 6; direction++) {
      if (!stepTo(chunk, index, direction)) continue;
      const id = stepChunk.blocks[stepIndex];
      if (IS_OPAQUE[id]) continue;
      const cost = LIGHT_COST[id];
      // 햇빛은 아래로 내려갈 때 약해지지 않습니다
      const next = isSky && direction === 5 && level === 15 && cost === 0 ? 15 : level - 1 - cost;
      if (next <= stepChunk[channel][stepIndex]) continue;
      stepChunk[channel][stepIndex] = next;
      markDirty(stepChunk, stepIndex);
      queue.push(stepChunk, stepIndex);
    }
  }
}

// 그 칸 때문에 밝았던 곳을 지우고, 빛이 다시 번질 시작점 목록을 돌려줍니다
function removeLight(chunk, index, channel) {
  const isSky = channel === "sky";
  const removal = [chunk, index, chunk[channel][index]];
  const refill = [];
  chunk[channel][index] = 0;
  for (let head = 0; head < removal.length; head += 3) {
    const level = removal[head + 2];
    for (let direction = 0; direction < 6; direction++) {
      if (!stepTo(removal[head], removal[head + 1], direction)) continue;
      const other = stepChunk[channel][stepIndex];
      if (other === 0) continue;
      if (other < level || (isSky && direction === 5 && level === 15 && other === 15)) {
        const source = isSky ? 0 : LIGHT_POWER[stepChunk.blocks[stepIndex]];
        removal.push(stepChunk, stepIndex, other);
        stepChunk[channel][stepIndex] = source;
        markDirty(stepChunk, stepIndex);
        if (source) refill.push(stepChunk, stepIndex);
      } else {
        refill.push(stepChunk, stepIndex);
      }
    }
  }
  return refill;
}

function lightNewChunk(chunk) {
  const skyQueue = [], lampQueue = [];
  const { blocks, sky, lamp, columnTop } = chunk;
  for (let column = 0; column < 256; column++) {
    let y = WORLD_HEIGHT - 1;
    while (y >= 0 && !IS_OPAQUE[blocks[column + y * 256]] && LIGHT_COST[blocks[column + y * 256]] === 0) {
      sky[column + y * 256] = 15;
      y--;
    }
    columnTop[column] = y;
  }
  // 옆 기둥이 더 높아 그늘이 생길 수 있는 칸만 시작점으로 넣습니다
  for (let column = 0; column < 256; column++) {
    let highest = columnTop[column] + 1;
    for (let direction = 0; direction < 4; direction++) {
      if (stepTo(chunk, column, direction)) highest = Math.max(highest, stepChunk.columnTop[stepIndex]);
    }
    for (let y = columnTop[column] + 1; y <= highest && y < WORLD_HEIGHT; y++) skyQueue.push(chunk, column + y * 256);
  }
  blocks.forEach((id, index) => {
    if (!LIGHT_POWER[id]) return;
    lamp[index] = LIGHT_POWER[id];
    lampQueue.push(chunk, index);
  });
  // 이미 있던 옆 청크의 빛이 새 청크로 들어오게 합니다
  chunk.neighbors.forEach((other, side) => {
    if (!other) return;
    for (let i = 0; i < 16; i++) {
      const column = [i * 16, i * 16 + 15, i, i + 240][side];
      stepTo(other, column, side ^ 1);
      const top = Math.max(columnTop[stepIndex], other.columnTop[column]) + 1;
      for (let y = 0; y <= top && y < WORLD_HEIGHT; y++) {
        const index = column + y * 256;
        if (other.sky[index] > 1) skyQueue.push(other, index);
        if (other.lamp[index] > 1) lampQueue.push(other, index);
      }
    }
  });
  spreadLight(skyQueue, "sky");
  spreadLight(lampQueue, "lamp");
}

// [3단계] 블록 하나를 바꾸는 유일한 함수. 빛, 모양, 저장 기록을 함께 갱신합니다
function setBlock(x, y, z, id) {
  const chunk = getChunk(x >> 4, z >> 4);
  if (!chunk || y < 0 || y >= WORLD_HEIGHT) return;
  const index = cellIndex(x, y, z);
  chunk.blocks[index] = id;
  const key = chunkKey(chunk.cx, chunk.cz);
  if (!editsByChunk.has(key)) editsByChunk.set(key, new Map());
  editsByChunk.get(key).set(index, id);

  for (const channel of ["sky", "lamp"]) {
    const queue = chunk[channel][index] ? removeLight(chunk, index, channel) : [];
    const startLight = channel === "lamp" ? LIGHT_POWER[id] : y === WORLD_HEIGHT - 1 && !IS_OPAQUE[id] ? 15 : 0;
    if (startLight) {
      chunk[channel][index] = startLight;
      queue.push(chunk, index);
    }
    for (let direction = 0; direction < 6; direction++) {
      if (stepTo(chunk, index, direction)) queue.push(stepChunk, stepIndex);
    }
    spreadLight(queue, channel);
  }
  markDirty(chunk, index);
}
