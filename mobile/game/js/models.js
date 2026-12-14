"use strict";

/* =====================================================================
   [NEW] 상자 모양 만들기 (블록 면과 캐릭터 모형이 함께 사용)
   ===================================================================== */
// 상자의 여섯 면. tile: 윗면 0, 옆면 1, 아랫면 2 / shade: 방향에 따른 밝기
const FACES = [
  { dir: [1, 0, 0], tile: 1, shade: 0.7, corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
  { dir: [-1, 0, 0], tile: 1, shade: 0.7, corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { dir: [0, 1, 0], tile: 0, shade: 1, corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { dir: [0, -1, 0], tile: 2, shade: 0.55, corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { dir: [0, 0, 1], tile: 1, shade: 0.84, corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { dir: [0, 0, -1], tile: 1, shade: 0.84, corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
];
const FACE_UV = [[0, 0], [1, 0], [1, 1], [0, 1]];

// parts: [{ from: [x, y, z], size: [w, h, d], color: "#..." }]
function buildBoxModel(parts) {
  const positions = [], colors = [], indexes = [];
  for (const part of parts) {
    const color = hexToRgb(part.color);
    for (const face of FACES) {
      const start = positions.length / 3;
      for (const corner of face.corners) {
        for (let axis = 0; axis < 3; axis++) positions.push(part.from[axis] + corner[axis] * part.size[axis]);
        for (const value of color) colors.push((value / 255) * face.shade);
      }
      indexes.push(start, start + 1, start + 2, start, start + 2, start + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indexes);
  return geometry;
}

function createMeshOutput() {
  return { positions: [], uvl: [], light: [], indexes: [] };
}

// 사각형 한 장(삼각형 두 개)을 추가합니다
function pushQuad(output, corners, uvs, tile, sky, lamp, shade, sway) {
  const start = output.positions.length / 3;
  for (let i = 0; i < 4; i++) {
    output.positions.push(corners[i][0], corners[i][1], corners[i][2]);
    output.uvl.push(uvs[i][0], uvs[i][1], tile);
    output.light.push(sky[i] * 255, lamp[i] * 255, shade[i] * 255, sway * 255);
  }
  // 모서리 그림자가 어색하게 꺾이지 않도록 더 밝은 대각선으로 나눕니다
  if (shade[0] + shade[2] >= shade[1] + shade[3]) {
    output.indexes.push(start, start + 1, start + 2, start, start + 2, start + 3);
  } else {
    output.indexes.push(start + 1, start + 2, start + 3, start + 1, start + 3, start);
  }
}

function finishMeshOutput(output) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(output.positions, 3));
  geometry.setAttribute("uvl", new THREE.Float32BufferAttribute(output.uvl, 3));
  geometry.setAttribute("light", new THREE.BufferAttribute(Uint8Array.from(output.light), 4, true));
  geometry.setIndex(output.indexes);
  return geometry;
}

// 손에 들거나 바닥에 떨어진 작은 블록 모양(가운데가 원점)
const blockGeometryCache = new Map();
function getBlockGeometry(id) {
  if (blockGeometryCache.has(id)) return blockGeometryCache.get(id);
  const block = BLOCKS[id];
  const output = createMeshOutput();
  const full = [1, 1, 1, 1];
  if (block.shape === "cube") {
    for (const face of FACES) {
      const corners = face.corners.map((corner) => corner.map((value) => value - 0.5));
      pushQuad(output, corners, FACE_UV, block.tiles[face.tile], full, full, full.map(() => face.shade), 0);
    }
  } else {
    const front = [[-0.5, -0.5, 0], [0.5, -0.5, 0], [0.5, 0.5, 0], [-0.5, 0.5, 0]];
    const backOrder = [1, 0, 3, 2];
    pushQuad(output, front, FACE_UV, block.tiles[1], full, full, full, 0);
    pushQuad(output, backOrder.map((i) => front[i]), backOrder.map((i) => FACE_UV[i]), block.tiles[1], full, full, full, 0);
  }
  blockGeometryCache.set(id, finishMeshOutput(output));
  return blockGeometryCache.get(id);
}
