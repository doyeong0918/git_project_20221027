"use strict";

/* =====================================================================
   [NEW] 게임 상태 - 지금 진행 중인 게임의 모든 값을 한곳에 모아 둡니다
   ===================================================================== */
// 모험 모드는 1~4번 칸에 서로 다른 블록을, 5번 칸에 횃불, 6번 칸에 폭죽을 들고 시작합니다 ([7단계])
const STARTING_ITEMS = [[B.GRASS, 16], [B.DIRT, 16], [B.SAND, 16], [B.BRICK, 16], [B.TORCH, 8], [B.FIREWORK, 6]];

function createNewGame(mode) {
  const isAdventure = mode === "adventure";
  return {
    mode,                         // "adventure" 모험, "creative" 자유 건축
    clock: DAY_SECONDS * 0.06,    // 흐른 게임 시간(초). 아침에 시작합니다
    health: MAX_HEALTH,
    inventory: new Map(isAdventure ? STARTING_ITEMS : []), // 블록 번호 → 개수
    hotbar: isAdventure
      ? Array.from({ length: 9 }, (_, slot) => STARTING_ITEMS[slot]?.[0] ?? null)
      : [B.GRASS, B.STONE, B.PLANKS, B.BRICK, B.GLASS, B.WHITE, B.RED, B.TORCH, B.FIREWORK],
    selected: 0,
    pickaxe: 0,                   // 0 맨손, 1 나무, 2 돌
    sword: 0,
    placedCrystals: 0,            // 등대에 넣은 별수정 수
    won: false,
    stageParts: new Set(),        // 달성한 로드맵 항목
    stats: { seconds: 0, broken: 0, placed: 0, killed: 0 },
  };
}

let game = createNewGame("adventure");

// 화면 상태: loading, title, playing, paused, bag, dead, cinematic, result
let screenState = "loading";
const RUNNING_STATES = new Set(["title", "playing", "cinematic", "result"]); // 3D 화면이 움직이는 상태

const isCreative = () => game.mode === "creative";
const getDayNumber = () => Math.floor(game.clock / DAY_SECONDS) + 1;
const countItem = (id) => game.inventory.get(id) ?? 0;

function addItem(id, count) {
  game.inventory.set(id, countItem(id) + count);
  // 처음 얻은 블록은 빈 단축 칸에 자동으로 넣습니다(재료는 제외)
  const isMaterial = id === B.COAL || id === B.CRYSTAL;
  const emptySlot = game.hotbar.indexOf(null);
  if (!isMaterial && !game.hotbar.includes(id) && emptySlot >= 0) game.hotbar[emptySlot] = id;
  refreshHotbar();
}

function removeItem(id, count) {
  const left = countItem(id) - count;
  if (left > 0) {
    game.inventory.set(id, left);
  } else {
    game.inventory.delete(id);
    const slot = game.hotbar.indexOf(id);
    if (slot >= 0) game.hotbar[slot] = null;
  }
  refreshHotbar();
}

/* =====================================================================
   [NEW] 로드맵 10단계 달성표 - 게임을 하면서 조건을 채우면 자동으로 표시됩니다
   ===================================================================== */
const STAGES = [
  { title: "파란 하늘과 초록 평지", parts: [["plain", "낮에 잔디 땅 위에 서기"]] },
  { title: "산과 계곡 지형", parts: [["mountain", "산 중턱까지 오르기"], ["valley", "강이나 바다에 들어가기"]] },
  { title: "블록 설치와 파괴", parts: [["break", "블록 부수기"], ["place", "블록 쌓기"]] },
  { title: "중력과 점프", parts: [["jump", "Space로 점프하기"]] },
  { title: "잔디 블록 텍스처", parts: [["grass", "잔디 블록을 캐서 흙 옆면 보기"]] },
  { title: "무한 지형", parts: [["far", "시작한 곳에서 150칸 떨어지기"]] },
  { title: "인벤토리와 다양한 블록", parts: [["slots", "1~4번 칸을 모두 골라 보기"]] },
  { title: "저장·불러오기와 이펙트", parts: [["reload", "저장한 섬을 이어서 하기"]] },
  { title: "높이별 지형과 좀비", parts: [["snow", "정상의 눈 밟기"], ["cave", "지하의 돌 사이로 내려가기"], ["zombie", "좀비에게 쫓기기"]] },
  { title: "체력바와 최종 플레이", parts: [["hurt", "좀비와 닿아 체력 줄기"], ["win", "등대 밝히기"]] },
];

const isStageDone = (stage) => stage.parts.every(([key]) => game.stageParts.has(key));
const countDoneStages = () => STAGES.filter(isStageDone).length;

function completeStagePart(key) {
  if (game.stageParts.has(key)) return;
  game.stageParts.add(key);
  const index = STAGES.findIndex((stage) => stage.parts.some(([partKey]) => partKey === key));
  if (isStageDone(STAGES[index])) {
    showToast(`${index + 1}단계 달성: ${STAGES[index].title}`);
    sound.chime();
  }
}

// 1~4번 칸을 모두 골랐는지 확인하기 위한 기록
const usedSlots = new Set();
function recordSlotUse(slot) {
  if (slot < 4) usedSlots.add(slot);
  if (usedSlots.size === 4) completeStagePart("slots");
}

// 위치로 판단하는 단계들은 0.25초마다 한 번씩 확인합니다
function checkStagesByPosition() {
  const x = Math.floor(player.pos.x), y = Math.floor(player.pos.y), z = Math.floor(player.pos.z);
  const ground = getBlock(x, y - 1, z);
  const { sky } = getLight(x, y, z);
  if (ground === B.GRASS && shared.uDay.value > 0.7) completeStagePart("plain");
  if (y >= 33 && sky > 0 && player.onGround) completeStagePart("mountain");
  if (player.inWater) completeStagePart("valley");
  if (ground === B.SNOW && player.onGround) completeStagePart("snow");
  if (y < SEA_LEVEL - 2 && sky === 0 && !player.inWater) completeStagePart("cave");
  if (Math.hypot(x - terrain.spawn.x, z - terrain.spawn.z) >= 150) completeStagePart("far");
}
