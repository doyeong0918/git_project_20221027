// 경기도 버스 API 프록시 + 정적 파일 서버 (외부 의존성 없음, Node.js 내장 모듈만 사용)
// 브라우저는 /api/... 만 호출하고, 실제 API 키는 이 서버에서만 사용합니다.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const PUBLIC_DIR = join(ROOT, "public");

try {
  process.loadEnvFile(join(ROOT, ".env"));
} catch {
  console.warn("[경고] .env 파일을 찾지 못했습니다. .env.example을 복사해 .env를 만드세요.");
}

const PORT = Number(process.env.PORT) || 3000;
const API_BASE = "https://apis.data.go.kr/6410000";
const TIMEOUT_MS = 10_000;

// 각 공공데이터 API와 .env 변수 매핑
const SERVICES = {
  arrival: { path: "busarrivalservice", env: "BUS_ARRIVAL_API_KEY", name: "경기도 버스도착정보 조회" },
  station: { path: "busstationservice", env: "BUS_STATION_API_KEY", name: "경기도 정류소 조회" },
  route: { path: "busrouteservice", env: "BUS_ROUTE_API_KEY", name: "경기도 버스노선 조회" },
  location: { path: "buslocationservice", env: "BUS_LOCATION_API_KEY", name: "경기도 버스위치정보 조회" },
};

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function keyFor(service) {
  const value = (process.env[SERVICES[service].env] || "").trim();
  return value || null;
}

// 경기도 API v2: /{service}/v2/{operation}v2
async function callGbis(service, operation, params) {
  const info = SERVICES[service];
  const key = keyFor(service);
  if (!key) {
    throw new ApiError(503, `.env의 ${info.env} 값이 비어 있습니다. (${info.name} 인증키)`);
  }

  const url = new URL(`${API_BASE}/${info.path}/v2/${operation}v2`);
  url.searchParams.set("serviceKey", key);
  url.searchParams.set("format", "json");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));

  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    if (err.name === "TimeoutError") throw new ApiError(504, `${info.name} API 응답 시간이 초과되었습니다.`);
    throw new ApiError(502, `${info.name} API에 연결할 수 없습니다.`);
  }

  const text = await res.text();

  if (text.includes("SERVICE_KEY_IS_NOT_REGISTERED")) {
    throw new ApiError(502, `인증키가 '${info.name}' API에 등록되지 않았습니다. 활용신청 승인 여부를 확인하세요 (승인 후 반영까지 최대 1시간).`);
  }
  if (text.includes("LIMITED_NUMBER_OF_SERVICE_REQUESTS")) {
    throw new ApiError(429, `'${info.name}' API의 일일 호출 한도를 초과했습니다.`);
  }

  let json;
  try {
    json = JSON.parse(text);
  } catch {
    const msg = text.match(/<returnAuthMsg>([^<]+)/)?.[1] || text.match(/<resultMsg>([^<]+)/)?.[1];
    throw new ApiError(502, `${info.name} API 오류${msg ? `: ${msg}` : ` (HTTP ${res.status})`}`);
  }

  const header = json?.response?.msgHeader ?? {};
  const code = String(header.resultCode ?? "0");
  if (code === "4") return null; // 결과 없음
  if (code !== "0") {
    throw new ApiError(502, `${info.name} API 오류: ${header.resultMessage || `코드 ${code}`}`);
  }

  const body = json?.response?.msgBody ?? {};
  const firstKey = Object.keys(body)[0];
  return firstKey ? body[firstKey] : null;
}

const asList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

function requireParam(url, name, pattern = /^\d{1,12}$/) {
  const v = (url.searchParams.get(name) || "").trim();
  if (!v || !pattern.test(v)) throw new ApiError(400, `'${name}' 값이 올바르지 않습니다.`);
  return v;
}

const KEYWORD = /^[\p{L}\p{N}\s\-().·]{1,40}$/u;
const COORD = /^-?\d{1,3}(\.\d{1,10})?$/;

// API 라우트
const routes = {
  "/api/status": async () =>
    Object.fromEntries(Object.entries(SERVICES).map(([k, s]) => [k, { name: s.name, configured: Boolean(keyFor(k)) }])),

  "/api/stations": async (url) => ({
    items: asList(await callGbis("station", "getBusStationList", { keyword: requireParam(url, "keyword", KEYWORD) })),
  }),

  "/api/stations/nearby": async (url) => ({
    items: asList(
      await callGbis("station", "getBusStationAroundList", {
        x: requireParam(url, "x", COORD),
        y: requireParam(url, "y", COORD),
      }),
    ),
  }),

  "/api/stations/routes": async (url) => ({
    items: asList(await callGbis("station", "getBusStationViaRouteList", { stationId: requireParam(url, "stationId") })),
  }),

  "/api/arrivals": async (url) => ({
    items: asList(await callGbis("arrival", "getBusArrivalList", { stationId: requireParam(url, "stationId") })),
  }),

  "/api/routes": async (url) => ({
    items: asList(await callGbis("route", "getBusRouteList", { keyword: requireParam(url, "keyword", KEYWORD) })),
  }),

  "/api/routes/info": async (url) => ({
    item: (await callGbis("route", "getBusRouteInfoItem", { routeId: requireParam(url, "routeId") })) ?? null,
  }),

  "/api/routes/stations": async (url) => ({
    items: asList(await callGbis("route", "getBusRouteStationList", { routeId: requireParam(url, "routeId") })),
  }),

  "/api/locations": async (url) => ({
    items: asList(await callGbis("location", "getBusLocationList", { routeId: requireParam(url, "routeId") })),
  }),
};

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
};

function sendJson(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

async function serveStatic(url, res) {
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === "/") pathname = "/index.html";
  const filePath = normalize(join(PUBLIC_DIR, pathname));
  if (!filePath.startsWith(PUBLIC_DIR + sep)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  try {
    const data = await readFile(filePath);
    res.writeHead(200, { "Content-Type": MIME[extname(filePath)] || "application/octet-stream" });
    res.end(data);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not Found");
  }
}

// /api/... 요청 하나를 처리합니다. 로컬 서버와 Vercel 함수(../api/week12.mjs)가 함께 씁니다.
export async function handleApi(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  if (req.method !== "GET") return sendJson(res, 405, { error: "GET 요청만 지원합니다." });
  const handler = routes[url.pathname];
  if (!handler) return sendJson(res, 404, { error: "존재하지 않는 API 경로입니다." });
  try {
    sendJson(res, 200, await handler(url));
  } catch (err) {
    const status = err instanceof ApiError ? err.status : 500;
    if (status === 500) console.error(err);
    sendJson(res, status, { error: err instanceof ApiError ? err.message : "서버 내부 오류가 발생했습니다." });
  }
}

// `node server.js`로 직접 실행했을 때만 로컬 서버를 켭니다. (Vercel 함수에서 import 할 때는 켜지 않음)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    if (url.pathname.startsWith("/api/")) return handleApi(req, res);
    if (req.method !== "GET") return sendJson(res, 405, { error: "GET 요청만 지원합니다." });
    serveStatic(url, res);
  }).listen(PORT, () => {
    console.log(`경기버스 실시간 서버 실행 중 → http://localhost:${PORT}`);
    for (const [k, s] of Object.entries(SERVICES)) {
      console.log(`  ${keyFor(k) ? "✔" : "✘"} ${s.name} (${s.env})`);
    }
  });
}
