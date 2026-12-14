"use strict";

/* =====================================================================
   [NEW] [8단계] 이펙트 - 블록 파편, 꽃잎, 반짝임, 떨어진 블록
   ===================================================================== */
// 점 2000개를 미리 만들어 두고 돌려 씁니다(매번 새로 만들면 느려집니다)
const PARTICLE_COUNT = 2000; // [수정] 폭죽이 여러 발 터져도 모자라지 않게 늘렸습니다
const particles = Array.from({ length: PARTICLE_COUNT }, () => ({
  life: 0, x: 0, y: -50, z: 0, vx: 0, vy: 0, vz: 0, gravity: 0, drag: 0, size: 0,
}));
let nextParticle = 0;

const particleGeometry = new THREE.BufferGeometry();
for (const [name, size] of [["position", 3], ["color", 3], ["size", 1]]) {
  const attribute = new THREE.BufferAttribute(new Float32Array(PARTICLE_COUNT * size), size);
  attribute.setUsage(THREE.DynamicDrawUsage);
  particleGeometry.setAttribute(name, attribute);
}
const particleMaterial = new THREE.ShaderMaterial({
  uniforms: { uScale: { value: 500 } },
  vertexShader: /* glsl */ `
    attribute float size;
    attribute vec3 color;
    varying vec3 vColor;
    uniform float uScale;
    void main() {
      vColor = color;
      vec4 view = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = size * uScale / max(-view.z, 0.1);
      gl_Position = size > 0.0 ? projectionMatrix * view : vec4(2.0, 2.0, 2.0, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vColor;
    void main() { gl_FragColor = vec4(vColor, 1.0); }`,
});
const particleMesh = new THREE.Points(particleGeometry, particleMaterial);
particleMesh.frustumCulled = false;
scene.add(particleMesh);

function spawnParticle(x, y, z, vx, vy, vz, color, options = {}) {
  const index = nextParticle;
  nextParticle = (nextParticle + 1) % PARTICLE_COUNT;
  Object.assign(particles[index], { x, y, z, vx, vy, vz, life: options.life ?? 0.8, gravity: options.gravity ?? 16, drag: options.drag ?? 0, size: options.size ?? 0.12 });
  // 태어난 자리의 밝기를 색에 곱합니다(glow면 항상 밝게)
  const { sky, lamp } = getLight(Math.floor(x), Math.floor(y), Math.floor(z));
  const brightness = options.glow ? 1 : clamp(Math.max((sky / 15) * mix(0.28, 1, shared.uDay.value), lamp / 15), 0.2, 1);
  particleGeometry.attributes.color.setXYZ(index, (color[0] / 255) * brightness, (color[1] / 255) * brightness, (color[2] / 255) * brightness);
  particleGeometry.attributes.color.needsUpdate = true;
}

// 블록 그림에서 색 하나를 무작위로 뽑습니다
function pickTileColor(id) {
  const pixels = tilePixels[BLOCKS[id].tiles[1]];
  for (let attempt = 0; attempt < 12; attempt++) {
    const at = Math.floor(Math.random() * 256) * 4;
    if (pixels[at + 3] > 0) return [pixels[at], pixels[at + 1], pixels[at + 2]];
  }
  return [200, 200, 200];
}

function burstBlock(x, y, z, id, amount) {
  for (let i = 0; i < amount; i++) {
    const dx = Math.random(), dy = Math.random(), dz = Math.random();
    spawnParticle(x + dx, y + dy, z + dz, (dx - 0.5) * 4, dy * 3.5 + 0.8, (dz - 0.5) * 4, pickTileColor(id), {
      life: 0.5 + Math.random() * 0.5, size: 0.08 + Math.random() * 0.1,
    });
  }
}

function burstColor(x, y, z, color, amount, options) {
  for (let i = 0; i < amount; i++) {
    const angle = Math.random() * Math.PI * 2, speed = Math.random() * 3;
    spawnParticle(x, y, z, Math.cos(angle) * speed, Math.random() * 4, Math.sin(angle) * speed, color, options);
  }
}

function updateParticles(dt) {
  const { position, size } = particleGeometry.attributes;
  particles.forEach((particle, index) => {
    if (particle.life > 0) {
      particle.life -= dt;
      particle.vy -= particle.gravity * dt;
      const keep = 1 - particle.drag * dt; // [NEW] 공기 저항: 빠르게 퍼지다가 천천히 멈춥니다
      particle.vx *= keep; particle.vy *= keep; particle.vz *= keep;
      const nextY = particle.y + particle.vy * dt;
      if (IS_SOLID[getBlock(Math.floor(particle.x), Math.floor(nextY), Math.floor(particle.z))]) {
        particle.vx *= 0.6; particle.vy = 0; particle.vz *= 0.6; // 바닥에 닿으면 멈춥니다
      } else {
        particle.y = nextY;
      }
      particle.x += particle.vx * dt;
      particle.z += particle.vz * dt;
    }
    position.setXYZ(index, particle.x, particle.y, particle.z);
    size.setX(index, particle.life > 0 ? particle.size * Math.min(1, particle.life * 4) : 0);
  });
  position.needsUpdate = true;
  size.needsUpdate = true;
}

// 주변 블록을 몇 개 골라 벚꽃잎, 수정 반짝임, 횃불 불꽃을 만듭니다
function spawnAmbientParticles() {
  for (let i = 0; i < 40; i++) {
    const x = Math.floor(camera.position.x + (Math.random() - 0.5) * 26);
    const y = Math.floor(camera.position.y + (Math.random() - 0.4) * 16);
    const z = Math.floor(camera.position.z + (Math.random() - 0.5) * 26);
    const id = getBlock(x, y, z);
    if (id === B.BLOSSOM && getBlock(x, y - 1, z) === B.AIR && Math.random() < 0.3) {
      spawnParticle(x + Math.random(), y - 0.1, z + Math.random(), 0.4 + Math.random() * 0.5, -0.5, Math.random() - 0.5, pickTileColor(id), { life: 4, gravity: 0.15, size: 0.11 });
    } else if (id === B.CRYSTAL) {
      const face = FACES[Math.floor(Math.random() * 6)].dir;
      spawnParticle(x + 0.5 + face[0] * 0.6 + (Math.random() - 0.5) * 0.7, y + 0.5 + face[1] * 0.6, z + 0.5 + face[2] * 0.6, 0, 0.5, 0, [170, 255, 240], { life: 0.9, gravity: 0, size: 0.07, glow: true });
    } else if (id === B.TORCH) {
      spawnParticle(x + 0.5, y + 0.66, z + 0.5, (Math.random() - 0.5) * 0.2, 0.6, (Math.random() - 0.5) * 0.2, [255, 190, 80], { life: 0.6, gravity: 0, size: 0.05, glow: true });
    }
  }
}

/* =====================================================================
   [NEW] 떨어진 블록 - 가까이 가면 빨려 들어와 가방에 담깁니다
   ===================================================================== */
const drops = [];

function spawnDrop(x, y, z, id) {
  if (id === B.AIR) return;
  const mesh = new THREE.Mesh(getBlockGeometry(id), createBlockMaterial());
  mesh.scale.setScalar(0.28);
  scene.add(mesh);
  drops.push({
    id, mesh, age: 0, body: createBody(x + 0.5, y + 0.4, z + 0.5, 0.14, 0.28),
  });
  drops.at(-1).body.vel.set((Math.random() - 0.5) * 2, 3, (Math.random() - 0.5) * 2);
}

function removeDrop(drop) {
  scene.remove(drop.mesh);
  drop.mesh.material.dispose();
  drops.splice(drops.indexOf(drop), 1);
}

function updateDrops(dt) {
  for (const drop of [...drops]) {
    const { body } = drop;
    drop.age += dt;
    const dx = player.pos.x - body.pos.x, dy = player.pos.y + 0.8 - body.pos.y, dz = player.pos.z - body.pos.z;
    const distance = Math.hypot(dx, dy, dz);

    if (drop.age > 0.4 && distance < 2.6) {
      const pull = (9 * dt) / Math.max(distance, 0.2);
      body.pos.x += dx * pull; body.pos.y += dy * pull; body.pos.z += dz * pull;
      if (distance < 0.8) {
        addItem(drop.id, 1);
        sound.pickup();
        if (drop.id === B.CRYSTAL) { sound.chime(); showToast("별수정을 얻었어요. 등대 심장에 넣어 주세요."); }
        removeDrop(drop);
        continue;
      }
    } else {
      body.vel.y -= GRAVITY * dt;
      moveBody(body, dt);
      if (body.onGround) { body.vel.x *= 0.8; body.vel.z *= 0.8; }
    }
    if (drop.age > 180 || body.pos.y < -5) { removeDrop(drop); continue; }
    drop.mesh.position.set(body.pos.x, body.pos.y + 0.22 + Math.sin(drop.age * 3) * 0.06, body.pos.z);
    drop.mesh.rotation.y = drop.age * 1.6;
    applyLocalLight(drop.mesh.material, body.pos.x, body.pos.y + 0.3, body.pos.z);
  }
}

// 움직이는 물체를 그 자리의 밝기에 맞춥니다
function applyLocalLight(material, x, y, z) {
  const { sky, lamp } = getLight(Math.floor(x), Math.floor(y), Math.floor(z));
  material.uniforms.uLocalLight.value.set(sky / 15, lamp / 15);
}

/* =====================================================================
   [NEW] 등대 심장 주위를 도는 별수정
   ===================================================================== */
const heartCrystals = (() => {
  const geometry = new THREE.OctahedronGeometry(0.13);
  geometry.scale(1, 1.7, 1);
  const colors = [];
  for (let face = 0; face < geometry.attributes.position.count / 3; face++) {
    const shade = 0.75 + (face % 4) * 0.12;
    for (let corner = 0; corner < 3; corner++) colors.push(0.44 * shade, 0.94 * shade, 0.86 * shade);
  }
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  const material = createColorMaterial();
  material.uniforms.uLocalLight.value.set(1, 1);
  return Array.from({ length: CRYSTAL_GOAL }, () => {
    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);
    return mesh;
  });
})();

function updateHeartCrystals(time) {
  const { x, y, z } = terrain.lighthouse;
  heartCrystals.forEach((mesh, index) => {
    mesh.visible = index < game.placedCrystals;
    const angle = time * 0.8 + (index / CRYSTAL_GOAL) * Math.PI * 2;
    mesh.position.set(x + 0.5 + Math.cos(angle) * 0.85, y + 2.3 + Math.sin(time * 1.7 + index) * 0.1, z + 0.5 + Math.sin(angle) * 0.85);
    mesh.rotation.y = time * 2;
  });
}
