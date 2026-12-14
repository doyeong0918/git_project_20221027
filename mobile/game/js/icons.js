"use strict";

/* =====================================================================
   [NEW] 픽셀 아이콘 (해, 달, 도구, 가방 아이템)
   ===================================================================== */
const SPRITES = {
  crystal: {
    rows: ["....c....", "...cCc...", "..cCWCc..", "..cCWCc..", ".cCWWCCc.", ".cCWCCCc.", "..cCCCd..", "...cCd...", "....d...."],
    colors: { c: "#2a9d92", C: "#6ff0dc", W: "#e4fffa", d: "#1d746c" },
  },
  coal: {
    rows: [".........", "...kkk...", "..kKKkk..", ".kKgKKkk.", ".kKKKkKk.", ".kkKkKKk.", "..kkKKk..", "...kkk...", "........."],
    colors: { k: "#1b1d22", K: "#3a3e47", g: "#7d8594" },
  },
  sun: {
    rows: ["....y....", ".y.....y.", "...ooo...", "..oYYYo..", "y.oYYYo.y", "..oYYYo..", "...ooo...", ".y.....y.", "....y...."],
    colors: { y: "#ffcf5a", o: "#ffb03a", Y: "#ffe89a" },
  },
  moon: {
    rows: ["...mmm...", ".mmMM....", ".mMM.....", "mMM......", "mMM......", "mMMM.....", ".mMMM..m.", ".mmMMMMm.", "...mmm..."],
    colors: { m: "#a9bdd0", M: "#eaf4f2" },
  },
  pickaxe: {
    rows: ["....hhhhh...", "...hHHHHHhh.", "........sHHh", ".......sSsHh", "......sSs.Hh", ".....sSs..Hh", "....sSs...hh", "...sSs......", "..sSs.......", ".sSs........", "sSs.........", "ss.........."],
    colors: { h: "#5f656d", H: "#a3abb5", s: "#5d3f23", S: "#a57a45" },
  },
  sword: {
    rows: ["..........bb", ".........bBb", "........bBb.", ".......bBb..", "......bBb...", ".s...bBb....", ".ss.bBb.....", "..ssBb......", "...sss......", "..sS.ss.....", ".sS.........", "ss.........."],
    colors: { b: "#7d8594", B: "#dfe6ee", s: "#5d3f23", S: "#a57a45" },
  },
  // [NEW] 폭죽
  firework: {
    rows: [".....rr.....", "....rRRr....", "...rRRRRr...", "....WWWw....", "....WWWw....", "....BBBb....", "....BBBb....", "....WWWw....", "....WWWw....", ".....sS.....", ".....sS.....", ".....sS....."],
    colors: { r: "#b8323a", R: "#ee5a5f", W: "#f4f0e2", B: "#4f7be0", s: "#5d3f23", S: "#a57a45" },
  },
};
const WOOD_PICKAXE_COLORS = { h: "#7a5733", H: "#c39a5f", s: "#5d3f23", S: "#a57a45" };

function createSpriteIcon(sprite, colors = sprite.colors) {
  const iconCanvas = document.createElement("canvas");
  iconCanvas.width = sprite.rows[0].length;
  iconCanvas.height = sprite.rows.length;
  const context = iconCanvas.getContext("2d");
  sprite.rows.forEach((row, y) => [...row].forEach((letter, x) => {
    if (!colors[letter]) return;
    context.fillStyle = colors[letter];
    context.fillRect(x, y, 1, 1);
  }));
  return iconCanvas.toDataURL();
}

const ICONS = {
  crystal: createSpriteIcon(SPRITES.crystal),
  coal: createSpriteIcon(SPRITES.coal),
  sun: createSpriteIcon(SPRITES.sun),
  moon: createSpriteIcon(SPRITES.moon),
  woodPickaxe: createSpriteIcon(SPRITES.pickaxe, WOOD_PICKAXE_COLORS),
  stonePickaxe: createSpriteIcon(SPRITES.pickaxe),
  sword: createSpriteIcon(SPRITES.sword),
  firework: createSpriteIcon(SPRITES.firework),
};

function tileToCanvas(tile) {
  const tileCanvas = document.createElement("canvas");
  tileCanvas.width = tileCanvas.height = TILE_SIZE;
  tileCanvas.getContext("2d").putImageData(new ImageData(tilePixels[tile], TILE_SIZE, TILE_SIZE), 0, 0);
  return tileCanvas;
}

// 블록의 윗면과 두 옆면을 기울여 그려 입체 아이콘을 만듭니다
const blockIconCache = new Map([[B.COAL, ICONS.coal], [B.CRYSTAL, ICONS.crystal], [B.FIREWORK, ICONS.firework]]);
function getBlockIcon(id) {
  if (blockIconCache.has(id)) return blockIconCache.get(id);
  const iconCanvas = document.createElement("canvas");
  iconCanvas.width = iconCanvas.height = 48;
  const context = iconCanvas.getContext("2d");
  context.imageSmoothingEnabled = false;
  const block = BLOCKS[id];

  if (block.shape === "cube") {
    const drawFace = (tile, transform, darkness) => {
      const face = tileToCanvas(tile);
      const faceContext = face.getContext("2d");
      faceContext.globalCompositeOperation = "source-atop";
      faceContext.fillStyle = `rgba(0, 0, 0, ${darkness})`;
      faceContext.fillRect(0, 0, 16, 16);
      context.setTransform(...transform);
      context.drawImage(face, 0, 0);
    };
    drawFace(block.tiles[1], [22 / 16, 11 / 16, 0, 1.5, 2, 12], 0.2);
    drawFace(block.tiles[1], [22 / 16, -11 / 16, 0, 1.5, 24, 23], 0.38);
    drawFace(block.tiles[0], [22 / 16, 11 / 16, -22 / 16, 11 / 16, 24, 1], 0);
  } else {
    context.drawImage(tileToCanvas(block.tiles[1]), 0, 0, 48, 48);
  }
  blockIconCache.set(id, iconCanvas.toDataURL());
  return blockIconCache.get(id);
}
