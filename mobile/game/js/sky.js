"use strict";

/* =====================================================================
   [NEW] 하늘과 시간 - 낮과 밤, 구름, 등대 빛줄기
   ===================================================================== */
const SKY_COLORS = {
  dayZenith: new THREE.Color("#3f8fe0"), dayHorizon: new THREE.Color("#b9e0f5"), daySun: new THREE.Color("#fffaf0"),
  nightZenith: new THREE.Color("#070b1f"), nightHorizon: new THREE.Color("#1a2748"), nightSun: new THREE.Color("#2c3962"),
  duskZenith: new THREE.Color("#4b4c8c"), duskHorizon: new THREE.Color("#f0a070"), duskSun: new THREE.Color("#f2b088"),
  glow: new THREE.Color("#ff9a4a"),
};

// 게임 시간을 해의 위치와 하늘색으로 바꿉니다
function updateSky(clock) {
  const progress = (clock / DAY_SECONDS) % 1;
  // 하루의 65%는 낮, 35%는 밤이 되도록 시간을 늘리고 줄입니다
  const turn = progress < 0.65 ? (progress / 0.65) * 0.5 : 0.5 + ((progress - 0.65) / 0.35) * 0.5;
  const angle = turn * Math.PI * 2;
  const sunHeight = Math.sin(angle);
  const day = smoothstep(-0.12, 0.28, sunHeight);
  const dusk = Math.exp(-((sunHeight / 0.2) ** 2));

  shared.uSunDir.value.set(Math.cos(angle), sunHeight, 0.35).normalize();
  shared.uDay.value = day;
  const blend = (target, night, bright, evening, amount) => target.copy(night).lerp(bright, day).lerp(evening, dusk * amount);
  blend(shared.uZenith.value, SKY_COLORS.nightZenith, SKY_COLORS.dayZenith, SKY_COLORS.duskZenith, 0.75);
  blend(shared.uHorizon.value, SKY_COLORS.nightHorizon, SKY_COLORS.dayHorizon, SKY_COLORS.duskHorizon, 0.8);
  blend(shared.uSunColor.value, SKY_COLORS.nightSun, SKY_COLORS.daySun, SKY_COLORS.duskSun, 0.6);
  shared.uGlow.value.copy(SKY_COLORS.glow).multiplyScalar(dusk * 0.75 + day * 0.06);
}

// --- 구름: 납작한 상자들을 하나로 합쳐 천천히 흘려보냅니다 ---
const CLOUD_CELL = 14, CLOUD_GRID = 28;
const CLOUD_PERIOD = CLOUD_CELL * CLOUD_GRID;
function createClouds() {
  const parts = [];
  // 물결 두 개를 곱해 끝과 끝이 이어지는 구름 무늬를 만듭니다
  const wave = (x, z) => Math.sin((x * 3 + z) * Math.PI * 2 / CLOUD_GRID) + Math.sin((z * 4 - x * 2) * Math.PI * 2 / CLOUD_GRID + 1.7);
  for (let x = 0; x < CLOUD_GRID; x++) {
    for (let z = 0; z < CLOUD_GRID; z++) {
      if (wave(x, z) + (hashNumbers(x, z, 12) % 100) / 70 < 1.35) continue;
      parts.push({ from: [(x - CLOUD_GRID / 2) * CLOUD_CELL, 0, (z - CLOUD_GRID / 2) * CLOUD_CELL], size: [CLOUD_CELL, 4, CLOUD_CELL], color: "#ffffff" });
    }
  }
  const material = createColorMaterial(0.82);
  material.uniforms.uFogFar = { value: 190 }; // 구름은 지형보다 멀리까지 보이게 합니다
  const geometry = buildBoxModel(parts);
  const colors = geometry.attributes.color.array;
  for (let i = 0; i < colors.length; i++) colors[i] = mix(0.8, 1, colors[i]); // 구름 아랫면이 너무 어둡지 않게 합니다
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  scene.add(mesh);
  return mesh;
}
const clouds = createClouds();

function updateClouds(time) {
  const drift = time * 0.9;
  // 카메라에서 멀어지면 한 주기만큼 옮겨 끝없이 이어지는 것처럼 보이게 합니다
  clouds.position.set(
    drift + CLOUD_PERIOD * Math.round((camera.position.x - drift) / CLOUD_PERIOD),
    84,
    CLOUD_PERIOD * Math.round(camera.position.z / CLOUD_PERIOD),
  );
}

// --- 등대 빛줄기 ---
function createBeam() {
  const material = new THREE.ShaderMaterial({
    uniforms: { uPower: { value: 0 } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying float vFar;
      void main() {
        vFar = 1.0 - uv.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying float vFar;
      uniform float uPower;
      void main() {
        float strength = pow(1.0 - vFar, 1.8) * 0.34 * uPower;
        gl_FragColor = vec4(vec3(1.0, 0.86, 0.52) * strength, strength);
      }`,
  });
  const group = new THREE.Group();
  for (const side of [-1, 1]) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(11, 120, 24, 1, true), material);
    // 원뿔의 뾰족한 끝이 등대 불빛에 오도록 눕힙니다
    cone.rotation.z = side * (Math.PI / 2 - 0.04);
    cone.position.set(side * 60, -2.4, 0);
    cone.renderOrder = 4;
    group.add(cone);
  }

  // 등불 주변의 둥근 빛
  const glowCanvas = document.createElement("canvas");
  glowCanvas.width = glowCanvas.height = 64;
  const context = glowCanvas.getContext("2d");
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "rgba(255, 244, 200, 1)");
  gradient.addColorStop(0.25, "rgba(255, 207, 90, 0.55)");
  gradient.addColorStop(1, "rgba(255, 190, 80, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(glowCanvas), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  }));
  glow.scale.setScalar(16);
  glow.renderOrder = 5;
  group.add(glow);

  // 꺼진 등 위에 겹쳐 보이는 켜진 등(시작 화면과 점등 장면에서 사용)
  const lampMaterial = createBlockMaterial();
  for (const height of [-0.5, 0.5]) {
    const lamp = new THREE.Mesh(getBlockGeometry(B.LAMP_ON), lampMaterial);
    lamp.scale.setScalar(1.01);
    lamp.position.y = height;
    group.add(lamp);
  }
  scene.add(group);
  return { group, glow, power: 0, material };
}
const beam = createBeam();

// power: 0이면 꺼짐, 1이면 완전히 켜짐
function updateBeam(time) {
  const { x, y, z } = terrain.lighthouse;
  beam.group.visible = beam.power > 0.01;
  beam.group.position.set(x + 0.5, y + 20, z + 0.5);
  beam.group.rotation.y = time * 0.45;
  const visibility = beam.power * (1 - shared.uDay.value * 0.75); // 낮에는 흐리게
  beam.material.uniforms.uPower.value = visibility;
  beam.glow.material.opacity = visibility;
}
