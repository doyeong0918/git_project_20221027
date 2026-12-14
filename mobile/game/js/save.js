"use strict";

/* =====================================================================
   [NEW] [8단계] 저장과 불러오기 - 새로고침해도 건축물이 남아 있게 합니다
   지형은 씨앗(seed)만 저장하고, 플레이어가 바꾼 블록만 따로 기록합니다
   ===================================================================== */
// 브라우저 저장소를 쓸 수 없는 환경(시크릿 모드 등)에서도 게임이 멈추지 않게 감쌉니다
function readStorage(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

let saveFailedOnce = false;
function saveGame() {
  const saved = writeStorage(SAVE_KEY, {
    seed: terrain.seed,
    game: { ...game, inventory: [...game.inventory], stageParts: [...game.stageParts] },
    player: { x: player.pos.x, y: player.pos.y, z: player.pos.z, yaw: player.yaw, pitch: player.pitch, gliding: player.gliding },
    edits: [...editsByChunk].map(([key, cells]) => [key, [...cells].flat()]),
  });
  if (!saved && !saveFailedOnce) showToast("이 브라우저에서는 저장할 수 없어요.", true);
  saveFailedOnce = !saved;
}

// 저장된 블록 기록을 다시 Map으로 바꿉니다
function restoreEdits(list) {
  editsByChunk.clear();
  for (const [key, flat] of list) {
    const cells = new Map();
    for (let i = 0; i < flat.length; i += 2) cells.set(flat[i], flat[i + 1]);
    editsByChunk.set(key, cells);
  }
}

function restoreGame(saved) {
  game = {
    ...createNewGame(saved.game.mode),
    ...saved.game,
    inventory: new Map(saved.game.inventory),
    stageParts: new Set(saved.game.stageParts),
  };
}

/* ---------------------------------------------------------------------
   설정(소리, 시점 속도, 화질)
   --------------------------------------------------------------------- */
const isTouchDevice = matchMedia("(pointer: coarse)").matches;
const settings = {
  volume: 60, sensitivity: 100, quality: isTouchDevice ? "1" : "1.5",
  ...readStorage(SETTINGS_KEY),
};
const saveSettings = () => writeStorage(SETTINGS_KEY, settings);
