"use strict";

/* =====================================================================
   블록섬 등대지기 - 게임 시작과 반복 실행(main.js)

   [NEW] 수업 로드맵 10단계가 들어 있는 파일
   (파일 안에서 Ctrl+F로 "[1단계]"처럼 검색하면 해당 코드를 찾을 수 있습니다)

   [1단계]  프로젝트 뼈대   scene.js, terrain.js      파란 하늘과 초록 평지
   [2단계]  지형 생성       terrain.js                산과 계곡이 있는 복셀 지형
   [3단계]  블록 설치·파괴  building.js, lighting.js  클릭으로 블록 제거와 쌓기
   [4단계]  중력과 점프     player.js                 스페이스바로 점프
   [5단계]  잔디 텍스처     textures.js               잔디 윗면과 흙 옆면
   [6단계]  무한 지형       chunks.js                 이동할 때마다 새 지형 생성
   [7단계]  인벤토리        blocks.js, ui.js          숫자 1~4(최대 9)로 블록 선택
   [8단계]  저장과 이펙트   save.js, effects.js       새로고침해도 건축물 유지
   [9단계]  높이별 지형     terrain.js, mobs.js       정상엔 눈, 지하엔 돌, 좀비 추격
   [10단계] 체력바          player.js, ui.js          접촉 시 체력 감소, 최종 플레이

   [추가]   폭죽            firework.js               폭죽으로 하늘 날기와 불꽃놀이
   ===================================================================== */

/* ---------------------------------------------------------------------
   세계 불러오기
   --------------------------------------------------------------------- */
// center 주변의 청크를 모두 만들 때까지 진행 막대를 보여줍니다
async function loadChunksAround(x, z, message) {
  byId("loadingText").textContent = message;
  setScreen("loading");
  await wait(30);
  const total = chunkOrder.length + chunkOrder.filter((spot) => spot.distance <= viewDistance).length;
  while (!updateChunksAround(x, z, 40)) {
    let done = 0;
    for (const chunk of chunks.values()) done += chunk.dirty ? 1 : 2;
    byId("loadingBar").style.width = `${clamp((done / total) * 100, 4, 100)}%`;
    await wait();
  }
}

function clearWorld() {
  [...chunks.values()].forEach(removeChunk);
  [...drops].forEach(removeDrop);
  [...rockets].forEach(removeRocket);
  clearMobs();
}

async function loadWorld(seed, savedEdits, position) {
  clearWorld();
  restoreEdits(savedEdits);
  prepareTerrain(seed);
  const { x, z } = position ?? terrain.spawn;
  await loadChunksAround(x, z, "섬을 만드는 중이에요");
}

const createSeed = () => Math.floor(Math.random() * 1e9);

/* ---------------------------------------------------------------------
   게임 흐름: 시작 → 진행 → 일시정지 → 결과
   --------------------------------------------------------------------- */
function showTitle() {
  const saved = readStorage(SAVE_KEY);
  show("continueButton", Boolean(saved));
  if (saved) {
    const day = Math.floor(saved.game.clock / DAY_SECONDS) + 1;
    byId("continueInfo").textContent = `${saved.game.mode === "creative" ? "자유 건축" : "모험"} ${day}일째, ${saved.game.stageParts.length ? "지은 것이 그대로 있어요" : "막 시작한 섬"}`;
  }
  byId("adventureButton").classList.toggle("is-primary", !saved);
  resetConfirmButtons();
  beam.power = 1;
  setScreen("title");
}

// 저장된 섬이 있을 때 새로 시작하면 지워지므로 한 번 더 확인합니다
let confirming = null; // { button, label }
function resetConfirmButtons() {
  if (confirming) confirming.button.textContent = confirming.label;
  confirming = null;
}

function requestNewGame(mode, button) {
  if (readStorage(SAVE_KEY) && confirming?.button !== button) {
    resetConfirmButtons();
    confirming = { button, label: button.textContent };
    button.textContent = "저장된 섬이 지워져요. 한 번 더 누르기";
    return;
  }
  resetConfirmButtons();
  startNewGame(mode);
}

async function startNewGame(mode) {
  sound.start();
  // 시작 화면에 보이던 섬이 손대지 않은 새 섬이면 그대로 사용합니다
  const canReuse = !readStorage(SAVE_KEY) && editsByChunk.size === 0;
  if (!canReuse) await loadWorld(createSeed(), []);
  game = createNewGame(mode);
  usedSlots.clear();
  respawnPlayer();
  beginPlaying();
  saveGame();
  showToast(mode === "creative" ? `${isTouchDevice ? "점프 버튼을" : "Space를"} 두 번 누르면 날 수 있어요.` : "1번부터 4번 칸에 블록을 넣어 두었어요.");
}

async function continueGame() {
  const saved = readStorage(SAVE_KEY);
  if (!saved) return;
  sound.start();
  await loadWorld(saved.seed, saved.edits, saved.player);
  restoreGame(saved);
  placePlayer(saved.player.x, saved.player.y, saved.player.z, saved.player.yaw, saved.player.pitch);
  player.gliding = Boolean(saved.player.gliding); // [NEW] 하늘에서 저장했다면 이어서 활공합니다
  if (game.health <= 0) respawnPlayer();
  beginPlaying();
  if (game.stats.placed > 0) completeStagePart("reload"); // [8단계] 지은 것을 저장하고 다시 불러왔습니다
}

function beginPlaying() {
  camera.clearViewOffset();
  beam.power = game.won ? 1 : 0;
  objectiveText = "";
  byId("itemName").textContent = "";
  setScreen("playing");
  refreshAll();
  lockPointer();
}

function resumeGame() {
  camera.clearViewOffset();
  setScreen("playing");
  lockPointer();
}

async function exitToTitle() {
  saveGame();
  clearMobs();
  const { x, z } = terrain.lighthouse;
  await loadChunksAround(x, z, "시작 화면으로 돌아가는 중이에요");
  showTitle();
}

async function respawnAtLighthouse() {
  await loadChunksAround(terrain.spawn.x, terrain.spawn.z, "등대로 돌아가는 중이에요");
  clearMobs();
  respawnPlayer();
  resumeGame();
}

// [10단계] 별수정 다섯 개를 모두 넣으면 등대가 켜지고 결과 화면이 나옵니다
const cinema = { angle: 0, radius: 20, height: 10, shift: 0 };
function lightUpLighthouse() {
  const { x, y, z } = terrain.lighthouse;
  game.won = true;
  completeStagePart("win");
  setBlock(x, y + 19, z, B.LAMP_ON);
  setBlock(x, y + 20, z, B.LAMP_ON);
  rebuildNearby(x, z);
  clearMobs();
  saveGame();
  setScreen("cinematic");

  // 카메라가 등대를 돌며 올라가는 동안 밤이 되고 빛이 켜집니다
  const today = Math.floor(game.clock / DAY_SECONDS) * DAY_SECONDS;
  let nightClock = today + DAY_SECONDS * 0.74;
  if (nightClock < game.clock) nightClock += game.clock < today + DAY_SECONDS * 0.9 ? game.clock - nightClock : DAY_SECONDS;
  const recordDay = getDayNumber();
  cinema.shift = 0;
  cinema.angle = Math.atan2(terrain.lighthouse.doorZ, terrain.lighthouse.doorX);
  gsap.timeline({ onComplete: () => showResult(recordDay) })
    .fromTo(cinema, { radius: 16, height: 5 }, { radius: 36, height: 25, duration: 6.5, ease: "power1.inOut" }, 0)
    .to(cinema, { angle: cinema.angle + 2.2, duration: 6.5, ease: "power1.inOut" }, 0)
    .to(game, { clock: nightClock, duration: 3.5, ease: "power1.inOut" }, 0)
    .to(cinema, { shift: 0.17, duration: 2.5, ease: "power1.inOut" }, 4)
    .to(beam, { power: 1, duration: 1.6, ease: "power2.in" }, 3.2)
    .add(() => sound.victory(), 3.4);
}

function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  return minutes ? `${minutes}분 ${Math.floor(seconds % 60)}초` : `${Math.floor(seconds)}초`;
}

function showResult(recordDay) {
  const { stats } = game;
  const best = readStorage(BEST_KEY);
  if (!isCreative() && (best === null || stats.seconds < best)) writeStorage(BEST_KEY, stats.seconds);
  const rows = [
    ["등대를 밝힌 날", `${recordDay}일째`],
    ["걸린 시간", formatTime(stats.seconds)],
    ["가장 빠른 기록", isCreative() ? "모험에서만 기록돼요" : formatTime(Math.min(best ?? Infinity, stats.seconds))],
    ["캔 블록", `${stats.broken}개`],
    ["쌓은 블록", `${stats.placed}개`],
    ["물리친 좀비", `${stats.killed}마리`],
    ["달성한 단계", `${countDoneStages()}/10`],
  ];
  byId("resultList").innerHTML = rows.map(([name, value]) => `<dt>${name}</dt><dd>${value}</dd>`).join("");
  saveGame();
  setScreen("result");
}

/* ---------------------------------------------------------------------
   화면 크기와 화질
   --------------------------------------------------------------------- */
function resizeView() {
  const width = innerWidth, height = innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio, Number(settings.quality)));
  renderer.setSize(width, height, false);
  camera.aspect = handCamera.aspect = width / height;
  camera.updateProjectionMatrix();
  handCamera.updateProjectionMatrix();
  particleMaterial.uniforms.uScale.value = renderer.domElement.height;
  if (!RUNNING_STATES.has(screenState) && screenState !== "loading") drawFrame(); // 멈춘 화면도 다시 그려 줍니다
}

function applyQuality() {
  viewDistance = VIEW_DISTANCE[settings.quality];
  updateChunkOrder();
  resizeView();
}

/* ---------------------------------------------------------------------
   매 프레임 실행되는 부분
   --------------------------------------------------------------------- */
let frameRequest = 0, lastFrameTime = 0, worldTime = 0;
let statusTimer = 0, saveTimer = 0;

function startLoop() {
  if (frameRequest) return; // 반복이 두 번 실행되지 않게 합니다
  lastFrameTime = performance.now();
  frameRequest = requestAnimationFrame(runFrame);
}

function runFrame(now) {
  frameRequest = 0;
  if (!RUNNING_STATES.has(screenState)) return; // 일시정지나 종료 상태에서는 반복을 멈춥니다
  const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
  lastFrameTime = now;
  worldTime += dt;

  if (screenState === "title") updateTitleView();
  else if (screenState === "playing") updatePlaying(dt);
  else updateCinemaView();

  updateSharedScene(dt);
  drawFrame();
  if (RUNNING_STATES.has(screenState)) startLoopAgain();
}

function startLoopAgain() {
  if (!frameRequest) frameRequest = requestAnimationFrame(runFrame);
}

function updatePlaying(dt) {
  game.clock += dt;
  game.stats.seconds += dt;
  updateSky(game.clock);

  updatePlayer(dt);
  if (screenState !== "playing") return; // 떨어져서 쓰러진 경우
  updateChunksAround(player.pos.x, player.pos.z, 6); // [6단계] 움직인 만큼 새 지형 만들기
  updatePlayerCamera(dt);
  updateAim();
  updateMining(dt, input.mining);
  if (input.placing && game.hotbar[game.selected] !== B.FIREWORK) { // [수정] 폭죽은 누르고 있어도 한 발만 씁니다
    input.placeTimer -= dt;
    if (input.placeTimer <= 0) { input.placeTimer = 0.22; useItem(); }
  }
  spawnMobsNearby(dt);
  updateMobs(dt);
  updateDrops(dt);
  spawnAmbientParticles();
  updateHand(dt, input.mining);

  // 화면 글자는 매 프레임 바꿀 필요가 없으므로 0.25초마다 갱신합니다
  statusTimer -= dt;
  if (statusTimer <= 0 && screenState === "playing") {
    statusTimer = 0.25;
    checkStagesByPosition();
    refreshStatus();
    const tower = terrain.lighthouse;
    const nearSea = 1 - smoothstep(10, 70, Math.hypot(player.pos.x - tower.x, player.pos.z - tower.z));
    sound.updateAmbience(shared.uDay.value < 0.35, player.pos.y > SEA_LEVEL - 3 ? nearSea : 0);
  }
  saveTimer += dt;
  if (saveTimer > 10) { saveTimer = 0; saveGame(); } // [8단계] 10초마다 자동 저장
}

// 시작 화면: 해 질 녘 등대 주위를 천천히 돕니다
function updateTitleView() {
  updateSky(DAY_SECONDS * 0.655);
  const { x, y, z } = terrain.lighthouse;
  const angle = terrain.seaAngle + Math.PI * 0.75 + worldTime * 0.03;
  orbitCamera(x, y + 12, z, angle, 34, 15);

  // 글자를 가리지 않도록 등대를 화면 한쪽으로 밀어 둡니다
  const isWide = innerWidth > innerHeight;
  shiftView(isWide ? -0.18 : 0, isWide ? 0 : 0.06);
}

function updateCinemaView() {
  const { x, y, z } = terrain.lighthouse;
  updateSky(game.clock);
  if (screenState === "result") cinema.angle += 0.0012;
  shiftView(innerWidth >= 900 ? cinema.shift : 0, 0);
  orbitCamera(x, y + 14, z, cinema.angle, cinema.radius, cinema.height - 12);
}

// 화면 중심을 가로, 세로 비율만큼 옮깁니다
function shiftView(x, y) {
  camera.setViewOffset(innerWidth, innerHeight, innerWidth * x, innerHeight * y, innerWidth, innerHeight);
}

function orbitCamera(x, y, z, angle, radius, height) {
  const cameraX = x + 0.5 + Math.cos(angle) * radius, cameraZ = z + 0.5 + Math.sin(angle) * radius;
  const ground = getHeight(Math.floor(cameraX), Math.floor(cameraZ)) + 9; // 언덕과 나무에 파묻히지 않게 합니다
  camera.position.set(cameraX, Math.max(y + height, ground), cameraZ);
  if (camera.fov !== 60) { camera.fov = 60; camera.updateProjectionMatrix(); }
  camera.lookAt(x + 0.5, y, z + 0.5);
}

// 어떤 화면에서든 공통으로 움직이는 것들
function updateSharedScene(dt) {
  shared.uTime.value = worldTime;
  skyMesh.position.copy(camera.position);
  updateClouds(worldTime);
  updateBeam(worldTime);
  updateHeartCrystals(worldTime);
  updateRockets(dt);
  updateParticles(dt);

  const isPlaying = screenState === "playing";
  const underwater = isPlaying && player.eyeInWater;
  shared.uUnderwater.value = underwater ? 1 : 0;
  byId("waterOverlay").style.opacity = underwater ? 1 : 0;
  const { sky } = getLight(Math.floor(camera.position.x), Math.floor(camera.position.y), Math.floor(camera.position.z));
  const openSky = isPlaying ? smoothstep(0, 10, sky) : 1;
  shared.uOpenSky.value += (openSky - shared.uOpenSky.value) * (1 - Math.exp(-3 * dt));
  if (!isPlaying) outline.visible = crackMesh.visible = false;
}

function drawFrame() {
  renderer.clear();
  renderer.render(scene, camera);
  if (["playing", "paused", "bag", "dead"].includes(screenState)) {
    renderer.clearDepth(); // 손이 벽 속으로 들어가 보이지 않도록 깊이만 지우고 위에 그립니다
    renderer.render(handScene, handCamera);
  }
}

/* ---------------------------------------------------------------------
   버튼 연결과 첫 실행
   --------------------------------------------------------------------- */
function bindButtons() {
  const onClick = (id, action) => byId(id).addEventListener("click", () => { sound.click(); action(); });
  onClick("continueButton", continueGame);
  onClick("adventureButton", () => requestNewGame("adventure", byId("adventureButton")));
  onClick("creativeButton", () => requestNewGame("creative", byId("creativeButton")));
  onClick("helpButton", () => toggleOverlay("helpScreen", true));
  onClick("pauseHelpButton", () => toggleOverlay("helpScreen", true));
  onClick("closeHelpButton", () => toggleOverlay("helpScreen", false));
  onClick("pauseStageButton", openStages);
  onClick("closeStageButton", () => toggleOverlay("stageScreen", false));
  onClick("pauseButton", () => setScreen("paused"));
  onClick("resumeButton", resumeGame);
  onClick("exitButton", exitToTitle);
  onClick("closeBagButton", resumeGame);
  onClick("respawnButton", respawnAtLighthouse);
  onClick("deathRestartButton", () => requestNewGame("adventure", byId("deathRestartButton")));
  onClick("keepPlayingButton", resumeGame);
  onClick("resultTitleButton", exitToTitle);

  const bindSetting = (id, key, apply) => {
    const field = byId(id);
    field.value = settings[key];
    field.addEventListener("input", () => {
      settings[key] = key === "quality" ? field.value : Number(field.value);
      saveSettings();
      apply();
    });
  };
  bindSetting("volumeInput", "volume", () => sound.setVolume(settings.volume / 100));
  bindSetting("sensitivityInput", "sensitivity", () => {});
  bindSetting("qualityInput", "quality", applyQuality);
}

async function startApp() {
  createHotbar();
  createStatusIcons();
  bindButtons();
  bindInput();
  sound.setVolume(settings.volume / 100);
  applyQuality();
  addEventListener("resize", resizeView);
  // 탭을 닫거나 다른 탭으로 옮길 때 저장하고 멈춥니다
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && screenState === "playing") setScreen("paused");
  });
  addEventListener("pagehide", () => { if (["playing", "paused", "bag"].includes(screenState)) saveGame(); });

  const saved = readStorage(SAVE_KEY);
  await loadWorld(saved?.seed ?? createSeed(), saved?.edits ?? []);
  showTitle();
}

startApp().catch((error) => {
  console.error(error);
  byId("loadingText").textContent = "게임을 시작하지 못했어요. 브라우저가 WebGL 2를 지원하는지 확인해 주세요.";
});
