"use strict";

/* =====================================================================
   [NEW] [1단계] 프로젝트 뼈대 - 장면, 카메라, 렌더러, 파란 하늘
   ===================================================================== */
// 색을 화면에 보이는 값 그대로 계산하도록 맞춥니다(픽셀 그림의 색이 변하지 않게)
THREE.ColorManagement.enabled = false;

const canvas = byId("gameCanvas");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.autoClear = false; // 세계를 그린 뒤 손에 든 물건을 한 번 더 그리기 위해 직접 지웁니다

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, 1, 0.08, 900);
camera.rotation.order = "YXZ"; // 좌우(Y)를 먼저, 위아래(X)를 나중에 돌립니다

const handScene = new THREE.Scene(); // 손과 들고 있는 블록만 있는 작은 장면
const handCamera = new THREE.PerspectiveCamera(50, 1, 0.01, 10);

// 모든 셰이더(그래픽 카드에서 실행되는 그리기 프로그램)가 함께 쓰는 값
const shared = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color() },
  uZenith: { value: new THREE.Color() },
  uHorizon: { value: new THREE.Color() },
  uGlow: { value: new THREE.Color() },
  uDay: { value: 1 },
  uFogFar: { value: 110 },
  uUnderwater: { value: 0 },
  uOpenSky: { value: 1 }, // 동굴 안에서는 0에 가까워져 먼 곳이 어둡게 보입니다
};

const SHARED_GLSL = /* glsl */ `
  uniform float uTime, uDay, uFogFar, uUnderwater, uOpenSky;
  uniform vec3 uSunDir, uSunColor, uZenith, uHorizon, uGlow;

  // 바라보는 방향에 맞는 하늘색. 하늘, 안개, 물 반사가 같은 식을 써서 경계가 자연스럽습니다
  vec3 skyColor(vec3 dir) {
    vec3 color = mix(uHorizon, uZenith, pow(clamp(dir.y, 0.0, 1.0), 0.55));
    float nearSun = max(dot(dir, uSunDir), 0.0);
    return color + uGlow * (pow(nearSun, 5.0) * 0.6 + pow(nearSun, 40.0) * 0.5);
  }

  vec3 applyFog(vec3 color, vec3 worldPos) {
    vec3 view = worldPos - cameraPosition;
    float dist = length(view);
    vec3 dir = view / max(dist, 0.001);
    float amount = max(smoothstep(0.5, 1.0, dist / uFogFar), 1.0 - exp(-dist * 0.0028));
    vec3 fogColor = skyColor(normalize(vec3(dir.x, max(dir.y, 0.0) * 0.4 + 0.001, dir.z)));
    fogColor *= mix(0.05, 1.0, uOpenSky);
    vec3 waterColor = vec3(0.05, 0.24, 0.36) * (0.25 + 0.75 * uDay);
    fogColor = mix(fogColor, waterColor, uUnderwater);
    amount = mix(amount, 1.0 - exp(-dist * 0.075), uUnderwater);
    return mix(color, fogColor, clamp(amount, 0.0, 1.0));
  }

  // 햇빛(sky)과 횃불 빛(lamp)을 합친 밝기
  vec3 lightColor(float sky, float lamp) {
    float skyPower = pow(sky, 1.6);
    float flicker = 0.97 + 0.03 * sin(uTime * 9.0) * sin(uTime * 5.3);
    vec3 sun = uSunColor * skyPower;
    vec3 fire = vec3(1.0, 0.76, 0.46) * pow(lamp, 1.5) * 1.1 * flicker;
    return min(sun + fire * (1.0 - 0.8 * uDay * skyPower) + vec3(0.1, 0.11, 0.15), vec3(1.12));
  }
`;

// --- 하늘: 커다란 공 안쪽에 하늘색, 해, 달, 별을 그립니다 ---
const skyMesh = new THREE.Mesh(
  new THREE.SphereGeometry(600, 32, 20),
  new THREE.ShaderMaterial({
    uniforms: shared,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      ${SHARED_GLSL}
      float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      void main() {
        vec3 dir = normalize(vDir);
        vec3 color = skyColor(dir);

        // 별: 하늘을 작은 칸으로 나누고 일부 칸만 반짝이게 합니다
        vec3 size = abs(dir);
        vec3 face = size.x > size.y && size.x > size.z ? vec3(dir.yz / size.x, 1.0)
                  : size.y > size.z ? vec3(dir.xz / size.y, 2.0) : vec3(dir.xy / size.z, 3.0);
        vec3 cell = vec3(floor(face.xy * 130.0), face.z);
        float star = step(0.9965, hash(cell)) * (0.6 + 0.4 * sin(uTime * 2.0 + hash(cell + 1.0) * 40.0));
        color += star * (1.0 - smoothstep(0.0, 0.35, uDay)) * smoothstep(0.0, 0.25, dir.y);

        // 네모난 해와 달
        vec3 right = normalize(cross(uSunDir, vec3(0.0, 0.0, 1.0)));
        vec3 up = cross(right, uSunDir);
        vec2 flatPos = vec2(dot(dir, right), dot(dir, up));
        float square = max(abs(flatPos.x), abs(flatPos.y));
        float side = dot(dir, uSunDir);
        if (side > 0.0 && square < 0.062) color = mix(vec3(1.0, 0.86, 0.5), vec3(1.0, 0.98, 0.86), step(square, 0.046));
        if (side < 0.0 && square < 0.046) {
          float crater = step(0.72, hash(vec3(floor(flatPos * 90.0), 4.0)));
          color = mix(vec3(0.9, 0.94, 1.0), vec3(0.72, 0.78, 0.88), crater);
        }
        gl_FragColor = vec4(color, 1.0);
      }`,
  }),
);
skyMesh.renderOrder = -10;
skyMesh.frustumCulled = false;
scene.add(skyMesh);

// --- 블록 그림들을 한 장씩 겹친 텍스처로 만듭니다 ---
function createTileTexture() {
  const rowBytes = TILE_SIZE * 4;
  const data = new Uint8Array(tilePixels.length * TILE_SIZE * rowBytes);
  tilePixels.forEach((pixels, layer) => {
    for (let y = 0; y < TILE_SIZE; y++) {
      // WebGL은 아래 줄부터 읽기 때문에 위아래를 뒤집어 저장합니다
      const from = (TILE_SIZE - 1 - y) * rowBytes;
      data.set(pixels.subarray(from, from + rowBytes), (layer * TILE_SIZE + y) * rowBytes);
    }
  });
  const texture = new THREE.DataArrayTexture(data, TILE_SIZE, TILE_SIZE, tilePixels.length);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
const tileTexture = createTileTexture();

// uLocalLight는 손에 든 블록이나 떨어진 블록처럼 움직이는 물체의 밝기입니다
function createBlockMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uTiles: { value: tileTexture },
      uLocalLight: { value: new THREE.Vector2(1, 1) },
      uGlowTiles: { value: new THREE.Vector4(TILE.crystal, TILE.torch, TILE.lampOn, TILE.heart) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 uvl;   // 텍스처 좌표(x, y)와 그림 번호(z)
      attribute vec4 light; // 햇빛, 횃불 빛, 면 밝기, 바람 흔들림
      varying vec3 vUvl, vWorld;
      varying vec4 vLight;
      uniform float uTime;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        world.x += sin(uTime * 1.5 + world.x * 0.7 + world.y * 0.4 + world.z * 0.5) * light.w * 0.1;
        world.z += cos(uTime * 1.2 + world.x * 0.5 + world.z * 0.7) * light.w * 0.07;
        vUvl = uvl;
        vLight = light;
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vUvl, vWorld;
      varying vec4 vLight;
      uniform highp sampler2DArray uTiles;
      uniform vec2 uLocalLight;
      uniform vec4 uGlowTiles;
      ${SHARED_GLSL}
      void main() {
        vec4 tile = texture(uTiles, vUvl);
        if (tile.a < 0.45) discard;
        vec3 color = tile.rgb * lightColor(vLight.x * uLocalLight.x, vLight.y * uLocalLight.y) * vLight.z;
        // 별수정, 횃불, 등은 밝은 점만 스스로 빛나게 해 어두운 동굴에서도 눈에 띕니다
        if (any(lessThan(abs(uGlowTiles - vUvl.z), vec4(0.5)))) {
          float glow = max(smoothstep(0.08, 0.25, tile.g - tile.r), smoothstep(0.78, 0.95, tile.r));
          color = mix(color, tile.rgb, glow * 0.9);
        }
        gl_FragColor = vec4(applyFog(color, vWorld), 1.0);
      }`,
  });
}
const worldMaterial = createBlockMaterial();

const waterMaterial = new THREE.ShaderMaterial({
  uniforms: shared,
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  vertexShader: /* glsl */ `
    attribute vec4 light; // 햇빛, 횃불 빛, 물 깊이
    varying vec4 vLight;
    varying vec3 vWorld;
    void main() {
      vec4 world = modelMatrix * vec4(position, 1.0);
      vLight = light;
      vWorld = world.xyz;
      gl_Position = projectionMatrix * viewMatrix * world;
    }`,
  fragmentShader: /* glsl */ `
    varying vec4 vLight;
    varying vec3 vWorld;
    ${SHARED_GLSL}
    void main() {
      vec2 p = floor(vWorld.xz * 8.0) / 8.0; // 픽셀 느낌을 위해 위치를 1/8칸으로 끊습니다
      float wave = sin(p.x * 1.1 + uTime * 0.9) + sin(p.y * 1.4 - uTime * 0.7) + sin((p.x + p.y) * 2.3 + uTime * 1.3) * 0.6;
      vec3 normal = normalize(vec3(cos(p.x * 1.1 + uTime * 0.9) * 0.05, 1.0, cos(p.y * 1.4 - uTime * 0.7) * 0.05));
      vec3 view = normalize(vWorld - cameraPosition);
      float depth = vLight.z;

      vec3 color = mix(vec3(0.27, 0.72, 0.74), vec3(0.06, 0.27, 0.47), smoothstep(0.0, 0.8, depth));
      color += smoothstep(1.9, 2.3, wave) * 0.10;
      color *= lightColor(vLight.x, vLight.y);

      float fresnel = pow(1.0 - abs(dot(view, normal)), 4.0) * (1.0 - uUnderwater);
      vec3 reflected = reflect(view, normal);
      reflected.y = abs(reflected.y);
      color = mix(color, skyColor(reflected), fresnel * 0.65 * vLight.x);
      color += uSunColor * pow(max(dot(reflected, uSunDir), 0.0), 120.0) * 0.8 * vLight.x;

      // 해안선의 하얀 거품
      float foam = step(depth + 0.02 * wave, 0.075) * step(0.015, depth);
      color = mix(color, vec3(0.95) * lightColor(vLight.x, vLight.y), foam * 0.55);

      float alpha = mix(mix(0.58, 0.95, smoothstep(0.0, 0.7, depth)), 1.0, fresnel * 0.5);
      gl_FragColor = vec4(applyFog(color, vWorld), alpha);
    }`,
});

// 좀비, 양, 구름, 도구처럼 색만 있는 상자 모형에 쓰는 재질
function createColorMaterial(opacity = 1) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uLocalLight: { value: new THREE.Vector2(1, 0) },
      uFlash: { value: 0 }, // 맞았을 때 붉게 번쩍이는 정도
      uOpacity: { value: opacity },
    },
    transparent: opacity < 1,
    vertexShader: /* glsl */ `
      attribute vec3 color;
      varying vec3 vColor, vWorld;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vColor = color;
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor, vWorld;
      uniform vec2 uLocalLight;
      uniform float uFlash, uOpacity;
      ${SHARED_GLSL}
      void main() {
        vec3 color = vColor * lightColor(uLocalLight.x, uLocalLight.y);
        color = mix(color, vec3(1.0, 0.25, 0.2), uFlash);
        gl_FragColor = vec4(applyFog(color, vWorld), uOpacity);
      }`,
  });
}
