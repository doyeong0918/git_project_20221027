"use strict";

/* =====================================================================
   [NEW] [7단계] 다양한 블록의 종류와 성질
   ===================================================================== */
const B = {
  AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, COBBLE: 4, SAND: 5, LOG: 6, LEAVES: 7, PLANKS: 8,
  GLASS: 9, WATER: 10, COAL: 11, CRYSTAL: 12, TORCH: 13, BRICK: 14, SNOW: 15, BEDROCK: 16,
  FLOWER_RED: 17, FLOWER_BLUE: 18, TALL_GRASS: 19, HEART: 20, LAMP_OFF: 21, LAMP_ON: 22,
  WHITE: 23, RED: 24, BLOSSOM: 25, FIREWORK: 26,
};

const BLOCKS = [];
// hardness: 맨손으로 캐는 시간(초), tool: 곡괭이로 빨리 캘 수 있는지, tier: 꼭 필요한 곡괭이 단계
function defineBlock(id, name, tiles, options = {}) {
  const list = Array.isArray(tiles) ? tiles : [tiles, tiles, tiles]; // [윗면, 옆면, 아랫면]
  BLOCKS[id] = {
    id, name, tiles: list, shape: "cube", solid: true, opaque: true, lightCost: 0, light: 0,
    hardness: 0.6, tool: false, tier: 0, drop: id, sound: "stone", ...options,
  };
}

const plantOptions = { shape: "cross", solid: false, opaque: false, hardness: 0.05, drop: B.AIR, sound: "grass" };
defineBlock(B.AIR, "빈칸", 0, { shape: "none", solid: false, opaque: false });
defineBlock(B.GRASS, "잔디", [TILE.grassTop, TILE.grassSide, TILE.dirt], { drop: B.DIRT, sound: "grass" });
defineBlock(B.DIRT, "흙", TILE.dirt, { hardness: 0.5, sound: "grass" });
defineBlock(B.STONE, "돌", TILE.stone, { hardness: 2.4, tool: true, drop: B.COBBLE });
defineBlock(B.COBBLE, "조약돌", TILE.cobble, { hardness: 2.4, tool: true });
defineBlock(B.SAND, "모래", TILE.sand, { hardness: 0.5, sound: "sand" });
defineBlock(B.LOG, "통나무", [TILE.logTop, TILE.logSide, TILE.logTop], { hardness: 1.2, sound: "wood" });
defineBlock(B.LEAVES, "나뭇잎", TILE.leaves, { opaque: false, lightCost: 1, hardness: 0.2, sound: "grass" });
defineBlock(B.PLANKS, "판자", TILE.planks, { hardness: 1, sound: "wood" });
defineBlock(B.GLASS, "유리", TILE.glass, { opaque: false, hardness: 0.3, sound: "glass" });
defineBlock(B.WATER, "물", 0, { shape: "water", solid: false, opaque: false, lightCost: 1 });
defineBlock(B.COAL, "석탄", TILE.coal, { hardness: 2.8, tool: true });
defineBlock(B.CRYSTAL, "별수정", TILE.crystal, { hardness: 4, tool: true, tier: 2, light: 9, sound: "glass" });
defineBlock(B.TORCH, "횃불", TILE.torch, { shape: "torch", solid: false, opaque: false, light: 14, hardness: 0.05, sound: "wood" });
defineBlock(B.BRICK, "돌벽돌", TILE.brick, { hardness: 2.4, tool: true });
defineBlock(B.SNOW, "눈", [TILE.snowTop, TILE.snowSide, TILE.dirt], { hardness: 0.5, sound: "sand" });
defineBlock(B.BEDROCK, "기반암", TILE.bedrock, { hardness: Infinity });
defineBlock(B.FLOWER_RED, "빨간 꽃", TILE.flowerRed, plantOptions);
defineBlock(B.FLOWER_BLUE, "파란 꽃", TILE.flowerBlue, plantOptions);
defineBlock(B.TALL_GRASS, "풀", TILE.tallGrass, plantOptions);
defineBlock(B.HEART, "등대 심장", TILE.heart, { hardness: Infinity, light: 12 });
defineBlock(B.LAMP_OFF, "꺼진 등", TILE.lampOff, { hardness: Infinity });
defineBlock(B.LAMP_ON, "켜진 등", TILE.lampOn, { hardness: Infinity, light: 15 });
defineBlock(B.WHITE, "흰 벽", TILE.plasterWhite, { hardness: 1.6, tool: true });
defineBlock(B.RED, "붉은 벽", TILE.plasterRed, { hardness: 1.6, tool: true });
defineBlock(B.BLOSSOM, "벚꽃잎", TILE.blossom, { opaque: false, lightCost: 1, hardness: 0.2, sound: "grass" });
// [NEW] 폭죽은 블록으로 놓지 않고 사용하는 물건입니다 (firework.js)
defineBlock(B.FIREWORK, "폭죽", 0, { shape: "item", solid: false, opaque: false });

// 매번 객체를 찾지 않도록 자주 쓰는 성질은 숫자 배열로 따로 저장합니다
const IS_SOLID = Uint8Array.from(BLOCKS, (block) => (block.solid ? 1 : 0));
const IS_OPAQUE = Uint8Array.from(BLOCKS, (block) => (block.opaque ? 1 : 0));
const LIGHT_COST = Uint8Array.from(BLOCKS, (block) => block.lightCost);
const LIGHT_POWER = Uint8Array.from(BLOCKS, (block) => block.light);

const CREATIVE_BLOCKS = [
  B.GRASS, B.DIRT, B.STONE, B.COBBLE, B.BRICK, B.SAND, B.SNOW, B.LOG, B.PLANKS, B.LEAVES, B.BLOSSOM,
  B.GLASS, B.WHITE, B.RED, B.TORCH, B.CRYSTAL, B.FLOWER_RED, B.FLOWER_BLUE, B.TALL_GRASS,
  B.FIREWORK,
];

// 만들기 목록
const RECIPES = [
  { name: "판자 4개", gives: { id: B.PLANKS, count: 4 }, costs: [[B.LOG, 1]] },
  { name: "횃불 4개", gives: { id: B.TORCH, count: 4 }, costs: [[B.COAL, 1], [B.PLANKS, 1]] },
  { name: "나무 곡괭이", tool: "pickaxe", tier: 1, costs: [[B.PLANKS, 4]], icon: "woodPickaxe", use: "돌을 캘 때 자동으로 쓰여요" },
  { name: "돌 곡괭이", tool: "pickaxe", tier: 2, costs: [[B.COBBLE, 6], [B.PLANKS, 2]], icon: "stonePickaxe", use: "돌과 별수정을 캘 때 자동으로 쓰여요" },
  { name: "돌 검", tool: "sword", tier: 1, costs: [[B.COBBLE, 4], [B.PLANKS, 1]], icon: "sword", use: "좀비를 때릴 때 자동으로 쓰여요" },
  { name: "유리 4개", gives: { id: B.GLASS, count: 4 }, costs: [[B.SAND, 4], [B.COAL, 1]] },
  { name: "돌벽돌 4개", gives: { id: B.BRICK, count: 4 }, costs: [[B.COBBLE, 4]] },
  { name: "폭죽 4개", gives: { id: B.FIREWORK, count: 4 }, costs: [[B.COAL, 1], [B.SAND, 2]] }, // [NEW]
];
