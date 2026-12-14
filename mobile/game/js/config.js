"use strict";

/* =====================================================================
   [NEW] 기본 설정값
   ===================================================================== */
const CHUNK_SIZE = 16;      // 지형을 16칸씩 잘라 만든 한 덩어리를 "청크"라고 합니다
const WORLD_HEIGHT = 64;    // 세계의 높이
const SEA_LEVEL = 20;       // 바다 높이
const SNOW_LEVEL = 41;      // 이 높이부터 눈이 쌓입니다
const DAY_SECONDS = 600;    // 하루 길이(초)
const GRAVITY = 27;
const JUMP_SPEED = 8.6;
const WALK_SPEED = 4.6;
const RUN_SPEED = 6.9;
const MAX_HEALTH = 20;
const CRYSTAL_GOAL = 5;
const REACH = 5.5;          // 블록에 손이 닿는 거리
const SAVE_KEY = "blockisle-save-v1";
const SETTINGS_KEY = "blockisle-settings-v1";
const BEST_KEY = "blockisle-best-v1";

// 화질에 따라 보이는 거리(청크 수)가 달라집니다
const VIEW_DISTANCE = { "1": 5, "1.5": 7, "2": 9 };

/* =====================================================================
   [NEW] 작은 도구 함수
   ===================================================================== */
const byId = (id) => document.getElementById(id);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const mix = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, value) => {
  const t = clamp((value - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

// 같은 씨앗(seed)을 넣으면 항상 같은 순서의 난수를 돌려줍니다 → 같은 지형이 다시 만들어집니다
function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashNumbers(a, b, c) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function hexToRgb(hex) {
  const value = parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}
