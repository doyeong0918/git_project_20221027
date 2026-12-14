"use strict";

/* =====================================================================
   [NEW] 픽셀 텍스처 - 이미지 파일 없이 16x16 그림을 코드로 그립니다
   ===================================================================== */
const TILE_SIZE = 16;
const tilePixels = []; // 그림 하나 = 16 * 16 * 4(RGBA) 숫자 배열

// paint(x, y, random)가 [r, g, b] 또는 [r, g, b, a]를 돌려주면 그 색으로 점을 찍습니다
function addTile(paint) {
  const pixels = new Uint8ClampedArray(TILE_SIZE * TILE_SIZE * 4);
  const random = createRandom(977 * (tilePixels.length + 3));
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const color = paint(x, y, random);
      pixels.set(color.length === 3 ? [...color, 255] : color, (y * TILE_SIZE + x) * 4);
    }
  }
  tilePixels.push(pixels);
  return tilePixels.length - 1;
}

// 색 여러 개를 섞어 얼룩덜룩한 표면을 만듭니다
function speckle(colors) {
  const palette = colors.map(hexToRgb);
  return (x, y, random) => palette[Math.floor(random() * palette.length)];
}

const grassPaint = speckle(["#6fae3f", "#7cbb48", "#649f38", "#74b543", "#86c552"]);
const dirtPaint = speckle(["#8a5f3c", "#7c5434", "#976a45", "#84593a", "#6f4a2d"]);
const stonePalette = ["#8b8f94", "#82868b", "#94989d", "#7a7e83"].map(hexToRgb);
const barkPalette = ["#6d4c2c", "#5d3f23", "#7a5733", "#684727"].map(hexToRgb);

function stonePaint(x, y, random) {
  const band = hashNumbers(x >> 2, (y + (x >> 3)) >> 1, 5) % 4; // 가로로 긴 돌결
  return stonePalette[random() < 0.75 ? band : Math.floor(random() * 4)];
}

// 흙 위에 잔디(또는 눈)가 흘러내린 옆면
function coveredDirt(coverPaint) {
  return (x, y, random) => {
    const coverDepth = 3 + (hashNumbers(x, 1, 9) % 3);
    return y < coverDepth ? coverPaint(x, y, random) : dirtPaint(x, y, random);
  };
}

// 조약돌: 가장 가까운 점과 두 번째로 가까운 점의 거리 차이로 돌 사이 틈을 찾습니다
function cobblePaint(x, y, random) {
  const centers = [[2, 2], [8, 1], [13, 4], [4, 7], [10, 8], [1, 12], [7, 13], [14, 12]];
  let nearest = 99, second = 99, nearestIndex = 0;
  centers.forEach(([cx, cy], index) => {
    const dx = Math.min(Math.abs(x - cx), 16 - Math.abs(x - cx));
    const dy = Math.min(Math.abs(y - cy), 16 - Math.abs(y - cy));
    const distance = Math.hypot(dx, dy);
    if (distance < nearest) { second = nearest; nearest = distance; nearestIndex = index; }
    else if (distance < second) second = distance;
  });
  if (second - nearest < 1.1) return hexToRgb("#595d63");
  const shade = 118 + (nearestIndex * 23) % 38 + random() * 10;
  return [shade, shade + 3, shade + 7];
}

function brickPaint(colors, mortar) {
  const palette = colors.map(hexToRgb);
  return (x, y, random) => {
    const row = y >> 2;
    const shifted = (x + (row % 2) * 4) % 16;
    if (y % 4 === 3 || shifted % 8 === 7) return hexToRgb(mortar);
    const base = palette[hashNumbers(row, shifted >> 3, 3) % palette.length];
    const change = random() * 12 - 6;
    return base.map((value) => value + change);
  };
}

function leafPaint(colors) {
  const palette = colors.map(hexToRgb);
  return (x, y, random) => {
    const color = palette[Math.floor(random() * palette.length)];
    return random() < 0.2 ? [...palette[0], 0] : color; // 20%는 구멍
  };
}

function plasterPaint(base) {
  const color = hexToRgb(base);
  return (x, y, random) => {
    const change = random() * 10 - 5 - (y % 8 === 7 ? 16 : 0);
    return color.map((value) => value + change);
  };
}

// 글자 그림을 픽셀로 바꿉니다. "."은 투명한 점입니다
function spritePaint(rows, colors) {
  return (x, y) => {
    const letter = rows[y]?.[x] ?? ".";
    return colors[letter] ? hexToRgb(colors[letter]) : [255, 255, 255, 0];
  };
}

// 돌 속에 박힌 광석
function orePaint(colors) {
  const [light, middle, dark] = colors.map(hexToRgb);
  return (x, y, random) => {
    const gem = [[4, 4], [11, 6], [6, 11], [13, 13]].find(([cx, cy]) => Math.abs(x - cx) + Math.abs(y - cy) <= 2);
    if (!gem) return stonePaint(x, y, random);
    if (x - gem[0] + (y - gem[1]) < 0) return light;
    return random() < 0.5 ? middle : dark;
  };
}

// [5단계] 잔디 블록은 윗면(grassTop), 옆면(grassSide), 아랫면(dirt)이 서로 다른 그림입니다
const TILE = {
  grassTop: addTile(grassPaint),
  grassSide: addTile(coveredDirt(grassPaint)),
  dirt: addTile(dirtPaint),
  stone: addTile(stonePaint),
  cobble: addTile(cobblePaint),
  sand: addTile(speckle(["#e6d6a0", "#dfcd93", "#ecdeac", "#e2d199"])),
  logSide: addTile((x, y, random) => {
    const change = random() * 14 - 7;
    return barkPalette[hashNumbers(x, 7, 1) % 4].map((value) => value + change);
  }),
  logTop: addTile((x, y) => {
    const ring = Math.floor(Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)));
    return hexToRgb(ring >= 7 ? "#5d3f23" : ring % 2 ? "#b98d55" : "#a57a45");
  }),
  planks: addTile((x, y, random) => {
    const row = y >> 2;
    if (y % 4 === 3 || x === (row * 7 + 3) % 16) return hexToRgb("#8a6436");
    const shade = hashNumbers(row, 2, 2) % 14 + random() * 10;
    return [182 + shade, 138 + shade, 82 + shade];
  }),
  leaves: addTile(leafPaint(["#3f7d33", "#4b8e3a", "#36702d", "#579b41"])),
  blossom: addTile(leafPaint(["#f0a8c4", "#f7bfd4", "#e690b2", "#fbd5e2"])),
  glass: addTile((x, y) => {
    if (x === 0 || y === 0 || x === 15 || y === 15) return hexToRgb("#d3ecf2");
    const shine = x + y === 9 || x + y === 10 || x + y === 22;
    return shine ? hexToRgb("#f2fbfd") : [211, 236, 242, 0];
  }),
  coal: addTile(orePaint(["#4a4e55", "#2b2d33", "#1d1f24"])),
  crystal: addTile(orePaint(["#e4fffa", "#6ff0dc", "#33bfb0"])),
  torch: addTile((x, y) => {
    if (x < 7 || x > 8 || y < 6) return [0, 0, 0, 0];
    return hexToRgb(y === 6 ? "#fff3b0" : y === 7 ? "#ffb93c" : x === 7 ? "#8a6436" : "#6d4c2c");
  }),
  brick: addTile(brickPaint(["#9b9487", "#a69f92", "#8f887c"], "#6d675d")),
  snowTop: addTile(speckle(["#f4f9fc", "#e9f2f8", "#fbfdfe", "#eef5fa"])),
  snowSide: addTile(coveredDirt(speckle(["#f4f9fc", "#e9f2f8", "#fbfdfe"]))),
  bedrock: addTile(speckle(["#35373c", "#4a4d53", "#26282c", "#5b5f66"])),
  flowerRed: addTile(spritePaint(
    ["", "", "", "", "", "......rrr", ".....rryrr", ".....ryyyr", ".....rryrr", "......rrr", ".......g", "......gg", "...gg.g..g", "....ggg.gg", "......ggg", ".......g"],
    { r: "#e5484d", y: "#ffd24d", g: "#3f7d33" })),
  flowerBlue: addTile(spritePaint(
    ["", "", "", "", "........bb", ".......bwwb", ".......bwwb", "...bb...bb", "..bwwb..g", "..bwwb..g", "...bb..gg", "....g..g", "....gg.g", ".....ggg", "......gg", ".......g"],
    { b: "#5b7fe8", w: "#f3f6ff", g: "#3f7d33" })),
  tallGrass: addTile((x, y) => {
    const height = 5 + (hashNumbers(x, 4, 8) % 9);
    const blade = x % 2 === (y >> 3) % 2 && 15 - y < height;
    return blade ? hexToRgb(y < 10 ? "#86c552" : "#649f38") : [116, 181, 67, 0];
  }),
  heart: addTile((x, y, random) => {
    if (x === 0 || y === 0 || x === 15 || y === 15) return hexToRgb("#544a3a");
    const ring = Math.abs(x - 7.5) + Math.abs(y - 7.5);
    if (ring < 4) return hexToRgb(ring < 2 ? "#fff7d1" : "#ffcf5a");
    return hexToRgb(random() < 0.5 ? "#7a6a4e" : "#86755a");
  }),
  lampOff: addTile((x, y) => hexToRgb(x % 5 === 0 || y % 5 === 0 ? "#4a4436" : "#8d8a72")),
  lampOn: addTile((x, y) => hexToRgb(x % 5 === 0 || y % 5 === 0 ? "#e0a03a" : "#fff4c2")),
  plasterWhite: addTile(plasterPaint("#ece8dc")),
  plasterRed: addTile(plasterPaint("#c9473f")),
};

// 블록을 캘 때 점점 넓어지는 금 그림 8장. 첫 번째 그림의 번호만 기억합니다
const FIRST_CRACK_TILE = tilePixels.length;
(function addCrackTiles() {
  const random = createRandom(31);
  const cracked = new Set();
  for (let stage = 0; stage < 8; stage++) {
    for (let line = 0; line < 2; line++) {
      let x = 8, y = 8;
      const directionX = random() - 0.5, directionY = random() - 0.5;
      for (let step = 0; step < 4 + stage; step++) {
        cracked.add(`${Math.round(x)},${Math.round(y)}`);
        x += directionX * 2 + (random() - 0.5) * 1.6;
        y += directionY * 2 + (random() - 0.5) * 1.6;
      }
    }
    addTile((px, py) => (cracked.has(`${px},${py}`) ? [12, 12, 16, 255] : [12, 12, 16, 0]));
  }
})();
