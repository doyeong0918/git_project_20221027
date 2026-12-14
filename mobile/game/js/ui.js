"use strict";

/* =====================================================================
   [NEW] 화면 표시(UI) - 메뉴 전환, 체력바, 단축 칸, 가방, 알림
   ===================================================================== */
const SCREEN_ELEMENTS = {
  loading: "loadingScreen", title: "titleScreen", paused: "pauseScreen",
  bag: "bagScreen", dead: "deathScreen", result: "resultScreen",
};
const show = (id, visible) => byId(id).classList.toggle("is-hidden", !visible);

// 화면 상태를 바꾸는 유일한 함수
function setScreen(next) {
  screenState = next;
  for (const [name, id] of Object.entries(SCREEN_ELEMENTS)) show(id, name === next);
  show("hud", ["playing", "paused", "bag", "dead"].includes(next));
  show("crosshair", next === "playing");

  if (next !== "playing") {
    releaseInput();
    if (document.pointerLockElement) document.exitPointerLock();
  }
  if (["paused", "dead"].includes(next)) {
    saveGame();
    sound.pause();
  } else {
    sound.resume();
  }
  if (["paused", "bag", "dead", "result"].includes(next)) {
    gsap.fromTo(`#${SCREEN_ELEMENTS[next]} .pixel-panel`, { y: 24, opacity: 0 }, { y: 0, opacity: 1, duration: 0.25, ease: "back.out(1.6)" });
  }
  if (RUNNING_STATES.has(next)) startLoop(); // 멈춘 화면에서는 3D 계산도 함께 멈춥니다
}

// 조작법과 10단계 화면은 시작 화면과 일시정지 화면 위에 겹쳐 엽니다
const isOverlayOpen = () => !byId("helpScreen").classList.contains("is-hidden") || !byId("stageScreen").classList.contains("is-hidden");
function toggleOverlay(id, visible) {
  show(id, visible);
  if (visible) byId(id).querySelector(".pixel-button").focus({ preventScroll: true });
}

/* ---------------------------------------------------------------------
   알림
   --------------------------------------------------------------------- */
function showToast(message, isWarning = false) {
  const area = byId("toastArea");
  if ([...area.children].some((toast) => toast.textContent === message)) return;
  while (area.children.length >= 3) area.firstChild.remove();
  const toast = document.createElement("p");
  toast.className = `pixel-panel toast animate__animated animate__fadeInDown animate__faster${isWarning ? " is-warning" : ""}`;
  toast.textContent = message;
  area.append(toast);
  // Animate.css의 등장 효과가 끝난 뒤 GSAP으로 사라지게 합니다
  gsap.delayedCall(3.2, () => {
    toast.classList.remove("animate__animated", "animate__fadeInDown");
    gsap.to(toast, { opacity: 0, y: -10, duration: 0.3, onComplete: () => toast.remove() });
  });
}

/* ---------------------------------------------------------------------
   [10단계] 체력바
   --------------------------------------------------------------------- */
function refreshHealth() {
  const ratio = game.health / MAX_HEALTH;
  gsap.to("#healthFill", { scaleX: ratio, duration: 0.3, ease: "power2.out" });
  byId("healthText").textContent = `${game.health} / ${MAX_HEALTH}`;
  const bar = byId("healthBar");
  bar.setAttribute("aria-valuenow", game.health);
  bar.classList.toggle("is-low", ratio <= 0.3);
}

/* ---------------------------------------------------------------------
   [7단계] 단축 칸 - 숫자 1~9, 휠, 터치로 고릅니다
   --------------------------------------------------------------------- */
function createHotbar() {
  for (let slot = 0; slot < 9; slot++) {
    const button = document.createElement("button");
    button.className = "item-slot";
    button.tabIndex = -1;
    button.innerHTML = `<span class="slot-number">${slot + 1}</span><img alt=""><span class="item-count"></span>`;
    button.addEventListener("click", () => selectSlot(slot));
    byId("hotbar").append(button);
  }
}

function selectSlot(slot) {
  game.selected = (slot + 9) % 9;
  recordSlotUse(game.selected);
  refreshHotbar();
  const id = game.hotbar[game.selected];
  const name = byId("itemName");
  name.textContent = id === null ? "맨손" : BLOCKS[id].name;
  gsap.killTweensOf(name);
  gsap.fromTo(name, { opacity: 1 }, { opacity: 0, delay: 1.4, duration: 0.5 });
  gsap.fromTo(byId("hotbar").children[game.selected].querySelector("img"), { scale: 1.3 }, { scale: 1, duration: 0.22 });
}

function refreshHotbar() {
  [...byId("hotbar").children].forEach((button, slot) => {
    const id = game.hotbar[slot];
    const image = button.querySelector("img");
    button.classList.toggle("is-selected", slot === game.selected);
    button.setAttribute("aria-label", `${slot + 1}번 칸, ${id === null ? "비어 있음" : BLOCKS[id].name}`);
    image.style.visibility = id === null ? "hidden" : "visible";
    if (id !== null) image.src = getBlockIcon(id);
    button.querySelector(".item-count").textContent = id === null || isCreative() ? "" : countItem(id);
  });
  byId("toolIcons").innerHTML = getOwnedTools().map((tool) => `<img class="tool-icon" src="${ICONS[tool.icon]}" alt="${tool.name}">`).join("");
}

// [NEW] 지금 쓰고 있는 도구(같은 종류는 가장 좋은 것 하나)를 만들기 목록에서 찾습니다
const getOwnedTools = () => RECIPES.filter((recipe) => recipe.tool && game[recipe.tool] === recipe.tier);

/* ---------------------------------------------------------------------
   지금 할 일, 별수정, 날짜, 등대 방향
   --------------------------------------------------------------------- */
// 터치 기기에는 키보드 대신 버튼 이름으로 안내합니다
const BAG_HINT = isTouchDevice ? "가방을 눌러" : "E를 눌러";

function getObjective() {
  if (isCreative()) return `${BAG_HINT} 블록을 고르고 마음껏 지어 보세요.`;
  if (game.won) return "등대가 빛나요. 섬을 계속 둘러보세요.";
  const logs = countItem(B.LOG), planks = countItem(B.PLANKS), cobble = countItem(B.COBBLE), crystals = countItem(B.CRYSTAL);
  if (game.pickaxe === 0) {
    return logs * 4 + planks >= 4 ? `${BAG_HINT} 판자와 나무 곡괭이를 만드세요.` : "나무를 길게 눌러 통나무를 캐세요.";
  }
  if (game.pickaxe === 1) {
    if (cobble < 6) return `돌을 캐서 조약돌을 모으세요. ${cobble}/6`;
    return logs * 4 + planks >= 2 ? `${BAG_HINT} 돌 곡괭이를 만드세요.` : "나무를 더 캐서 판자를 준비하세요.";
  }
  if (game.placedCrystals + crystals >= CRYSTAL_GOAL || crystals >= 3) return "등대 안의 심장에 별수정을 넣으세요.";
  return `땅속 동굴에서 별수정을 찾으세요. ${game.placedCrystals + crystals}/${CRYSTAL_GOAL}`;
}

function createStatusIcons() {
  byId("crystalPips").innerHTML = Array(CRYSTAL_GOAL).fill(`<img class="crystal-pip" src="${ICONS.crystal}" alt="">`).join("");
  byId("crystalRadar").innerHTML = [5, 8, 11, 14, 17].map((height) => `<span class="radar-bar" style="height:${height}px"></span>`).join("");
}

function setText(id, text) {
  const element = byId(id);
  if (element.textContent !== text) element.textContent = text;
}

// 가장 가까운 별수정까지의 거리로 탐지 막대 수를 정합니다
function getCrystalSignal() {
  let nearest = Infinity;
  for (const chunk of chunks.values()) {
    for (const crystal of chunk.crystals) {
      if (chunk.blocks[crystal.index] !== B.CRYSTAL) continue;
      nearest = Math.min(nearest, Math.hypot(crystal.x - player.pos.x, crystal.y - player.pos.y, crystal.z - player.pos.z));
    }
  }
  return [40, 28, 19, 11, 6].filter((limit) => nearest < limit).length;
}

let objectiveText = "";
function refreshStatus() {
  const objective = getObjective();
  if (objective !== objectiveText) {
    objectiveText = objective;
    setText("objectiveText", objective);
    gsap.fromTo("#objectiveText", { x: -14, opacity: 0 }, { x: 0, opacity: 1, duration: 0.35 });
  }
  show("crystalStatus", !isCreative());
  show("healthBar", !isCreative());
  if (!isCreative()) {
    [...byId("crystalPips").children].forEach((pip, index) => pip.classList.toggle("is-filled", index < game.placedCrystals));
    const signal = game.won ? 0 : getCrystalSignal();
    [...byId("crystalRadar").children].forEach((bar, index) => bar.classList.toggle("is-on", index < signal));
  }

  setText("stageCount", `${countDoneStages()}/10`);
  setText("dayText", `${getDayNumber()}일째`);
  const icon = shared.uDay.value > 0.35 ? ICONS.sun : ICONS.moon;
  if (byId("timeIcon").src !== icon) byId("timeIcon").src = icon;

  const dx = terrain.lighthouse.x + 0.5 - player.pos.x, dz = terrain.lighthouse.z + 0.5 - player.pos.z;
  byId("compassArrow").style.transform = `rotate(${Math.atan2(dx, -dz) + player.yaw}rad)`;
  setText("compassText", `${Math.round(Math.hypot(dx, dz))}`);

  const nearHeart = aim.block?.id === B.HEART && !game.won;
  const holdsFirework = game.hotbar[game.selected] === B.FIREWORK; // [수정] 폭죽을 들면 사용법을 보여 줍니다
  const useKey = isTouchDevice ? "짧게 누르기" : "오른쪽 클릭";
  let hint = "";
  if (nearHeart) hint = `${useKey}: 별수정 넣기`;
  else if (holdsFirework && player.gliding) hint = `${useKey}: 더 날아가기. 아래를 보면 내려가요`;
  else if (holdsFirework) hint = aim.block ? `${useKey}: 폭죽 쏘아 올리기. 하늘을 보면 날 수 있어요` : `${useKey}: 하늘로 날아오르기`;
  show("interactionHint", hint !== "");
  setText("interactionHint", hint);
}

/* ---------------------------------------------------------------------
   가방과 만들기
   --------------------------------------------------------------------- */
function openBag() {
  refreshBag();
  setScreen("bag");
}

function refreshBag() {
  const creative = isCreative();
  byId("bagTitle").textContent = creative ? "모든 블록" : "가방";
  byId("bagGuide").textContent = `블록을 누르면 지금 고른 ${game.selected + 1}번 칸에 들어가요.`;
  show("craftSection", !creative);

  const grid = byId("bagGrid");
  grid.replaceChildren();
  const ids = creative ? CREATIVE_BLOCKS : [...game.inventory.keys()];
  for (const id of ids) {
    const button = document.createElement("button");
    button.className = "item-slot";
    button.title = BLOCKS[id].name;
    button.setAttribute("aria-label", BLOCKS[id].name);
    button.innerHTML = `<img src="${getBlockIcon(id)}" alt=""><span class="item-count">${creative ? "" : countItem(id)}</span>`;
    button.disabled = !creative && (id === B.COAL || id === B.CRYSTAL); // 재료는 놓을 수 없습니다
    button.addEventListener("click", () => putInHotbar(id));
    grid.append(button);
  }
  if (!ids.length) grid.textContent = "아직 비어 있어요. 블록을 캐면 여기에 담겨요.";
  if (!creative) refreshRecipes();

  // [NEW] 도구는 단축 칸에 넣지 않아도 자동으로 쓰이므로 블록과 따로 보여 줍니다
  const tools = getOwnedTools();
  show("toolSection", !creative && tools.length > 0);
  byId("bagTools").innerHTML = tools.map((tool) => `
    <div class="recipe-card is-tool">
      <img src="${ICONS[tool.icon]}" alt="">
      <div>${tool.name}<p class="recipe-cost">${tool.use}</p></div>
    </div>`).join("");
}

function putInHotbar(id) {
  // 이미 다른 칸에 있으면 두 칸을 서로 바꿉니다
  const oldSlot = game.hotbar.indexOf(id);
  if (oldSlot >= 0) game.hotbar[oldSlot] = game.hotbar[game.selected];
  game.hotbar[game.selected] = id;
  sound.click();
  refreshHotbar();
}

const isToolOwned = (recipe) => Boolean(recipe.tool) && game[recipe.tool] >= recipe.tier;
const canCraft = (recipe) => !isToolOwned(recipe) && recipe.costs.every(([id, count]) => countItem(id) >= count);

function refreshRecipes() {
  const list = byId("recipeList");
  list.replaceChildren();
  for (const recipe of RECIPES) {
    const card = document.createElement("div");
    card.className = "recipe-card";
    // [수정] 이미 만든 도구는 재료 대신 쓰는 법을 보여 줍니다
    const costs = isToolOwned(recipe) ? recipe.use : recipe.costs.map(([id, count]) => `<span class="${countItem(id) < count ? "is-missing" : ""}">${BLOCKS[id].name} ${countItem(id)}/${count}</span>`).join(", ");
    card.innerHTML = `
      <img src="${recipe.tool ? ICONS[recipe.icon] : getBlockIcon(recipe.gives.id)}" alt="">
      <div>${recipe.name}<p class="recipe-cost">${costs}</p></div>
      <button class="pixel-button px-3 py-2">${isToolOwned(recipe) ? "있음" : "만들기"}</button>`;
    const button = card.querySelector("button");
    button.disabled = !canCraft(recipe);
    button.addEventListener("click", () => craft(recipe));
    list.append(card);
  }
}

function craft(recipe) {
  if (!canCraft(recipe)) return;
  recipe.costs.forEach(([id, count]) => removeItem(id, count));
  if (recipe.tool) game[recipe.tool] = recipe.tier;
  else addItem(recipe.gives.id, recipe.gives.count);
  sound.craft();
  refreshHotbar();
  refreshBag();
  refreshStatus();
}

/* ---------------------------------------------------------------------
   로드맵 10단계 화면
   --------------------------------------------------------------------- */
function openStages() {
  byId("stageSummary").textContent = `10단계 중 ${countDoneStages()}단계를 달성했어요. 좀비가 나오는 9단계와 10단계는 모험에서 할 수 있어요.`;
  byId("stageList").innerHTML = STAGES.map((stage, index) => `
    <li class="stage-item${isStageDone(stage) ? " is-done" : ""}">
      <span class="stage-number">${index + 1}</span>
      <div><b>${stage.title}</b>${stage.parts.map(([key, label]) => `<span class="stage-part${game.stageParts.has(key) ? " is-done" : ""}">${label}</span>`).join("")}</div>
    </li>`).join("");
  toggleOverlay("stageScreen", true);
}

function refreshAll() {
  refreshHotbar();
  refreshHealth();
  refreshStatus();
}
