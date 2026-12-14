"use strict";

/* =====================================================================
   [NEW] 입력 - 키보드, 마우스, 터치
   ===================================================================== */
const input = {
  keys: new Set(),            // 지금 누르고 있는 키
  mining: false,              // 캐기를 누르고 있는지
  placing: false, placeTimer: 0,
  joystickX: 0, joystickY: 0, jumpButton: false,
  dragMode: false,            // 마우스 고정을 쓸 수 없는 환경에서는 화면을 끌어 둘러봅니다
  lockTries: 0, lockCheck: null,
  lastSpaceTime: 0,
};

const moveInput = { forward: 0, side: 0, run: false, jump: false, down: false, touch: false };
function getMoveInput() {
  const has = (...codes) => codes.some((code) => input.keys.has(code));
  moveInput.forward = (has("KeyW", "ArrowUp") ? 1 : 0) - (has("KeyS", "ArrowDown") ? 1 : 0) - input.joystickY;
  moveInput.side = (has("KeyD", "ArrowRight") ? 1 : 0) - (has("KeyA", "ArrowLeft") ? 1 : 0) + input.joystickX;
  // 대각선으로 움직일 때 더 빨라지지 않게 길이를 1로 맞춥니다
  const length = Math.hypot(moveInput.forward, moveInput.side);
  if (length > 1) { moveInput.forward /= length; moveInput.side /= length; }
  moveInput.down = has("ShiftLeft", "ShiftRight");
  moveInput.touch = input.joystickX !== 0 || input.joystickY !== 0;
  moveInput.run = moveInput.down || Math.hypot(input.joystickX, input.joystickY) > 0.92;
  moveInput.jump = has("Space") || input.jumpButton;
  return moveInput;
}

function releaseInput() {
  input.keys.clear();
  input.mining = input.placing = input.jumpButton = false;
  input.joystickX = input.joystickY = 0;
  byId("joystickKnob").style.transform = "";
}

function turnView(dx, dy, speed) {
  const amount = (speed * settings.sensitivity) / 100;
  player.yaw -= dx * amount;
  player.pitch = clamp(player.pitch - dy * amount, -1.55, 1.55);
}

// 왼쪽 클릭 한 번: 앞에 좀비나 양이 있으면 때립니다
function attackOnce() {
  swingHand();
  updateAim();
  if (aim.mob) hitMob(aim.mob);
  else sound.swing();
}

/* ---------------------------------------------------------------------
   마우스 고정(Pointer Lock)
   --------------------------------------------------------------------- */
function lockPointer() {
  if (isTouchDevice || input.dragMode || document.pointerLockElement) return;
  canvas.requestPointerLock?.()?.catch?.(() => {}); // 실패는 아래 시간 확인으로 처리합니다
  // Esc 직후처럼 브라우저가 잠시 고정을 막을 때가 있습니다.
  // 처음 실패하면 클릭을 안내하고, 클릭해도 안 되는 환경이면 끌기 방식으로 바꿉니다
  input.lockCheck?.kill();
  input.lockCheck = gsap.delayedCall(0.8, () => {
    if (screenState !== "playing" || document.pointerLockElement || input.dragMode) return;
    input.lockTries++;
    if (input.lockTries < 2) { showToast("화면을 클릭하면 마우스로 둘러볼 수 있어요."); return; }
    input.dragMode = true;
    showToast("화면을 끌어 둘러보세요. 짧게 누르면 놓고, 길게 누르면 캐요.");
  });
}

function bindKeyboard() {
  addEventListener("keydown", (event) => {
    if (screenState === "bag" && ["KeyE", "Escape"].includes(event.code)) { resumeGame(); return; }
    if (event.code === "Escape" && isOverlayOpen()) { toggleOverlay("helpScreen", false); toggleOverlay("stageScreen", false); return; }
    if (screenState !== "playing") return;
    if (["Space", "ArrowUp", "ArrowDown", "Tab"].includes(event.code)) event.preventDefault();
    if (event.repeat) return;

    input.keys.add(event.code);
    if (event.code === "Escape" || event.code === "KeyP") setScreen("paused");
    if (event.code === "KeyE") openBag();
    if (/^Digit[1-9]$/.test(event.code)) selectSlot(Number(event.code[5]) - 1); // [7단계] 숫자로 블록 선택
    if (event.code === "Space") toggleFlyingOnDoubleTap();
  });
  addEventListener("keyup", (event) => input.keys.delete(event.code));
  addEventListener("blur", releaseInput);
}

function toggleFlyingOnDoubleTap() {
  const now = performance.now();
  if (isCreative() && now - input.lastSpaceTime < 300) {
    player.flying = !player.flying;
    player.vel.y = 0;
    input.lastSpaceTime = 0;
  } else {
    input.lastSpaceTime = now;
  }
}

function bindMouse() {
  addEventListener("contextmenu", (event) => event.preventDefault());
  addEventListener("wheel", (event) => {
    if (screenState === "playing" && event.deltaY) selectSlot(game.selected + Math.sign(event.deltaY));
  }, { passive: true });

  document.addEventListener("pointerlockchange", () => {
    const locked = document.pointerLockElement === canvas;
    if (locked) { input.lockTries = 0; input.dragMode = false; }
    else if (screenState === "playing") setScreen("paused"); // Esc를 누르면 고정이 풀리면서 일시정지됩니다
  });
  document.addEventListener("mousemove", (event) => {
    if (document.pointerLockElement === canvas && screenState === "playing") turnView(event.movementX, event.movementY, 0.0023);
  });
  document.addEventListener("mousedown", (event) => {
    if (screenState !== "playing" || document.pointerLockElement !== canvas) return;
    if (event.button === 0) { attackOnce(); input.mining = true; }
    if (event.button === 2) { updateAim(); useItem(); input.placing = true; input.placeTimer = 0.28; }
  });
  document.addEventListener("mouseup", (event) => {
    if (event.button === 0) input.mining = false;
    if (event.button === 2) input.placing = false;
  });
}

/* ---------------------------------------------------------------------
   터치(또는 끌기 방식): 끌면 둘러보기, 짧게 누르면 놓기, 길게 누르면 캐기
   --------------------------------------------------------------------- */
function bindTouchView() {
  let pointerId = null, lastX = 0, lastY = 0, moved = 0, holdTimer = null;

  canvas.addEventListener("pointerdown", (event) => {
    if (screenState !== "playing" || document.pointerLockElement === canvas) return;
    if (event.pointerType === "mouse" && !input.dragMode) { lockPointer(); return; }
    if (pointerId !== null) return;
    if (event.button === 2) { updateAim(); useItem(); return; }
    pointerId = event.pointerId;
    canvas.setPointerCapture(pointerId);
    [lastX, lastY, moved] = [event.clientX, event.clientY, 0];
    holdTimer = setTimeout(() => { if (moved < 12) { attackOnce(); input.mining = true; } }, 260);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (event.pointerId !== pointerId) return;
    const dx = event.clientX - lastX, dy = event.clientY - lastY;
    moved += Math.abs(dx) + Math.abs(dy);
    turnView(dx, dy, 0.0052);
    [lastX, lastY] = [event.clientX, event.clientY];
  });
  const finish = (event) => {
    if (event.pointerId !== pointerId) return;
    clearTimeout(holdTimer);
    const isTap = moved < 12 && !input.mining && event.type === "pointerup" && screenState === "playing";
    pointerId = null;
    input.mining = false;
    if (!isTap) return;
    updateAim();
    if (aim.mob) attackOnce(); else useItem();
  };
  canvas.addEventListener("pointerup", finish);
  canvas.addEventListener("pointercancel", finish);
}

function bindTouchButtons() {
  show("touchControls", isTouchDevice);
  const joystick = byId("joystick");
  const moveJoystick = (event) => {
    const box = joystick.getBoundingClientRect();
    const radius = box.width / 2;
    let x = (event.clientX - box.left - radius) / radius, y = (event.clientY - box.top - radius) / radius;
    const length = Math.hypot(x, y);
    if (length > 1) { x /= length; y /= length; }
    input.joystickX = x;
    input.joystickY = y;
    byId("joystickKnob").style.transform = `translate(${x * radius * 0.6}px, ${y * radius * 0.6}px)`;
  };
  const stopJoystick = () => {
    input.joystickX = input.joystickY = 0;
    byId("joystickKnob").style.transform = "";
  };
  joystick.addEventListener("pointerdown", (event) => { joystick.setPointerCapture(event.pointerId); moveJoystick(event); });
  joystick.addEventListener("pointermove", (event) => { if (joystick.hasPointerCapture(event.pointerId)) moveJoystick(event); });
  joystick.addEventListener("pointerup", stopJoystick);
  joystick.addEventListener("pointercancel", stopJoystick);

  const jumpButton = byId("jumpButton");
  jumpButton.addEventListener("pointerdown", () => { input.jumpButton = true; toggleFlyingOnDoubleTap(); });
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) jumpButton.addEventListener(type, () => { input.jumpButton = false; });
  byId("bagButton").addEventListener("click", openBag);
}

function bindInput() {
  bindKeyboard();
  bindMouse();
  bindTouchView();
  bindTouchButtons();
}
