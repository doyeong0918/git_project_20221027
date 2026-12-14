// 한국관광공사_국문 관광정보 서비스_GW (KorService2)를 대신 호출해 주는 작은 서버입니다.
// 인증키는 서버에서만 사용하고, 브라우저에는 필요한 데이터만 정리해서 보냅니다.
// 외부 패키지 없이 Node.js 내장 모듈만 사용합니다. (Tailwind는 CSS 빌드에만 사용)
const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");

// .env 파일을 읽어 process.env에 넣습니다. (Node.js 21.7 이상 내장 기능)
try {
  process.loadEnvFile(path.join(__dirname, ".env"));
} catch {
  // .env가 없어도 서버는 실행되고, 화면에 키 설정 안내가 표시됩니다.
}

// 공공데이터포털은 Encoding 키와 Decoding 키를 둘 다 줍니다.
// Encoding 키(%2B 같은 문자 포함)를 넣었으면 한 번 풀어서 Decoding 키로 맞춥니다.
function readServiceKey(raw) {
  const key = String(raw || "").trim().replace(/^["']|["']$/g, "");
  if (!key.includes("%")) return key;
  try {
    return decodeURIComponent(key);
  } catch {
    return key;
  }
}

const SERVICE_KEY = readServiceKey(process.env.TOUR_API_KEY);
const PORT = Number(process.env.PORT) || 3014;
const API_BASE = "https://apis.data.go.kr/B551011/KorService2";
const PUBLIC_ROOT = path.join(__dirname, "public");
const API_TIMEOUT_MS = 15_000;
const CACHE_MS = 10 * 60 * 1000; // 같은 요청은 10분 동안 다시 보내지 않습니다.
const CACHE_LIMIT = 300;

// 관광타입 ID (명세서 기준)
const CONTENT_TYPES = {
  12: "관광지",
  14: "문화시설",
  15: "축제공연행사",
  25: "여행코스",
  28: "레포츠",
  32: "숙박",
  38: "쇼핑",
  39: "음식점",
};

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};

const cache = new Map();

class HttpError extends Error {
  constructor(statusCode, message, code) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(payload));
}

// 오류 문구에 인증키가 섞여도 밖으로 내보내지 않습니다.
function hideKey(text) {
  let safe = String(text || "");
  if (SERVICE_KEY) {
    safe = safe.split(SERVICE_KEY).join("[인증키 숨김]");
    safe = safe.split(encodeURIComponent(SERVICE_KEY)).join("[인증키 숨김]");
  }
  return safe.replace(/serviceKey=[^&\s"'<>]+/gi, "serviceKey=[인증키 숨김]");
}

// 공공데이터포털 게이트웨이 오류 코드를 알기 쉬운 문장으로 바꿉니다.
const GATEWAY_ERRORS = {
  SERVICE_KEY_IS_NULL: "인증키가 비어 있습니다. .env의 TOUR_API_KEY를 확인해 주세요.",
  SERVICE_KEY_IS_NOT_REGISTERED_ERROR:
    "등록되지 않은 인증키입니다. 공공데이터포털에서 '한국관광공사_국문 관광정보 서비스_GW' 활용신청이 승인됐는지 확인해 주세요. 승인 직후에는 반영까지 1시간 정도 걸릴 수 있습니다.",
  SERVICE_ACCESS_DENIED_ERROR: "서비스 접근이 거부되었습니다. 활용신청 상태를 확인해 주세요.",
  LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR: "오늘 사용할 수 있는 요청 횟수를 초과했습니다. 내일 다시 시도해 주세요.",
  DEADLINE_HAS_EXPIRED_ERROR: "활용기간이 만료된 인증키입니다. 공공데이터포털에서 연장 신청을 해 주세요.",
};

function today(offsetDays = 0) {
  const date = new Date(Date.now() + 9 * 3600_000 + offsetDays * 86_400_000); // 한국 시간 기준
  return date.toISOString().slice(0, 10).replace(/-/g, "");
}

// KorService2 오퍼레이션 하나를 호출하고 items 배열과 totalCount를 돌려줍니다.
async function callTourApi(operation, params) {
  if (!SERVICE_KEY) {
    throw new HttpError(503, "인증키가 설정되지 않았습니다. .env 파일의 TOUR_API_KEY에 공공데이터포털 인증키를 넣고 서버를 다시 시작해 주세요.", "NO_KEY");
  }

  const url = new URL(`${API_BASE}/${operation}`);
  url.searchParams.set("serviceKey", SERVICE_KEY);
  url.searchParams.set("MobileOS", "WEB");
  url.searchParams.set("MobileApp", "KoreaTourGuide");
  url.searchParams.set("_type", "json");
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(name, String(value));
  }

  const cacheKey = `${operation}?${[...url.searchParams].filter(([k]) => k !== "serviceKey").map(([k, v]) => `${k}=${v}`).join("&")}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.time < CACHE_MS) return cached.value;

  let upstream;
  try {
    upstream = await fetch(url, { signal: AbortSignal.timeout(API_TIMEOUT_MS) });
  } catch (error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      throw new HttpError(504, "관광정보 API 응답 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.");
    }
    throw new HttpError(502, "관광정보 API에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.");
  }

  const text = await upstream.text();
  let payload = null;
  try {
    payload = JSON.parse(text);
  } catch {
    // XML이나 일반 문자열 오류는 아래에서 처리합니다.
  }

  // 게이트웨이 오류: { OpenAPI_ServiceResponse: { cmmMsgHeader: { errMsg, returnAuthMsg, returnReasonCode } } }
  const gatewayHeader = payload?.OpenAPI_ServiceResponse?.cmmMsgHeader;
  const gatewayCode = gatewayHeader?.errMsg || text.match(/<errMsg>([^<]+)<\/errMsg>/)?.[1] || text.match(/[A-Z_]+_ERROR|SERVICE_KEY_IS_NULL/)?.[0];
  if (gatewayCode && (gatewayHeader || !payload)) {
    const message = GATEWAY_ERRORS[gatewayCode] || `관광정보 API 오류: ${hideKey(gatewayHeader?.returnAuthMsg || gatewayCode)}`;
    throw new HttpError(gatewayCode.startsWith("SERVICE_KEY") ? 401 : 502, message, gatewayCode);
  }

  if (!upstream.ok || !payload) {
    throw new HttpError(502, `관광정보 API가 HTTP ${upstream.status} 오류를 반환했습니다.`);
  }

  // 정상 응답: { response: { header: { resultCode, resultMsg }, body: { items: { item: [...] }, totalCount } } }
  const header = payload.response?.header || payload.header;
  const body = payload.response?.body || payload.body;
  const resultCode = String(header?.resultCode ?? payload.resultCode ?? "");
  if (resultCode && resultCode !== "0000" && resultCode !== "00") {
    const resultMsg = hideKey(header?.resultMsg || payload.resultMsg || "알 수 없는 오류");
    throw new HttpError(502, `관광정보 API 오류: ${resultMsg} (${resultCode})`, resultCode);
  }

  // 결과가 없으면 items가 빈 문자열, 1건이면 item이 객체로 오는 경우가 있어 배열로 맞춥니다.
  let items = body?.items?.item ?? [];
  if (!Array.isArray(items)) items = [items];

  const value = {
    items,
    totalCount: Number(body?.totalCount) || 0,
    pageNo: Number(body?.pageNo) || 1,
    numOfRows: Number(body?.numOfRows) || items.length,
  };

  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
  cache.set(cacheKey, { time: Date.now(), value });
  return value;
}

// ---------- 응답 정리 ----------

// 이미지 주소는 http로 오기도 해서 https로 맞춥니다. (https 페이지에서 깨지지 않게)
function secureUrl(value) {
  const text = String(value || "").trim();
  if (!/^https?:\/\//i.test(text)) return "";
  return text.replace(/^http:\/\//i, "https://");
}

function toNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number !== 0 ? number : null;
}

function formatDate(value) {
  const text = String(value || "").replace(/\D/g, "");
  return text.length >= 8 ? `${text.slice(0, 4)}.${text.slice(4, 6)}.${text.slice(6, 8)}` : "";
}

// 목록 항목: 카드와 지도에 필요한 값만 보냅니다.
function toListItem(item) {
  return {
    id: String(item.contentid || ""),
    typeId: String(item.contenttypeid || ""),
    typeName: CONTENT_TYPES[item.contenttypeid] || "",
    title: String(item.title || "").trim(),
    address: [item.addr1, item.addr2].filter(Boolean).join(" ").trim(),
    tel: String(item.tel || "").replace(/<[^>]*>/g, " ").trim(),
    image: secureUrl(item.firstimage),
    thumbnail: secureUrl(item.firstimage2 || item.firstimage),
    lat: toNumber(item.mapy),
    lng: toNumber(item.mapx),
    distance: item.dist !== undefined ? Number(item.dist) : null,
    eventStart: formatDate(item.eventstartdate),
    eventEnd: formatDate(item.eventenddate),
    eventStartRaw: String(item.eventstartdate || ""),
    eventEndRaw: String(item.eventenddate || ""),
    regionCode: String(item.lDongRegnCd || ""),
    modified: formatDate(item.modifiedtime),
  };
}

// API가 HTML 태그(<br>, <a> 등)를 섞어 보내는 글자를 줄바꿈이 있는 일반 글자로 바꿉니다.
function plainText(value) {
  return String(value ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// 홈페이지 필드는 <a href="...">...</a> 형태로 오므로 주소만 꺼냅니다.
function extractLink(value) {
  const text = String(value || "");
  const href = text.match(/href\s*=\s*["']([^"']+)["']/i)?.[1] || text.match(/https?:\/\/[^\s"'<>]+/i)?.[0] || "";
  return /^https?:\/\//i.test(href) ? href : "";
}

// 소개정보(detailIntro2)에서 타입별로 보여 줄 항목입니다. (명세서 응답 필드 기준)
const INTRO_FIELDS = {
  12: [["infocenter", "문의 및 안내"], ["usetime", "이용 시간"], ["restdate", "쉬는 날"], ["useseason", "이용 시기"], ["parking", "주차"], ["chkbabycarriage", "유모차 대여"], ["chkpet", "반려동물"], ["chkcreditcard", "신용카드"], ["expguide", "체험 안내"], ["expagerange", "체험 가능 연령"], ["accomcount", "수용 인원"]],
  14: [["infocenterculture", "문의 및 안내"], ["usetimeculture", "이용 시간"], ["restdateculture", "쉬는 날"], ["usefee", "이용 요금"], ["spendtime", "관람 소요 시간"], ["parkingculture", "주차"], ["parkingfee", "주차 요금"], ["discountinfo", "할인 정보"], ["chkpetculture", "반려동물"]],
  15: [["eventplace", "행사 장소"], ["playtime", "공연 시간"], ["usetimefestival", "이용 요금"], ["agelimit", "관람 가능 연령"], ["spendtimefestival", "관람 소요 시간"], ["program", "행사 프로그램"], ["subevent", "부대 행사"], ["sponsor1", "주최"], ["sponsor1tel", "주최 연락처"], ["sponsor2", "주관"], ["bookingplace", "예매처"], ["discountinfofestival", "할인 정보"]],
  25: [["distance", "코스 총거리"], ["taketime", "소요 시간"], ["theme", "코스 테마"], ["schedule", "코스 일정"], ["infocentertourcourse", "문의 및 안내"]],
  28: [["infocenterleports", "문의 및 안내"], ["openperiod", "개장 기간"], ["usetimeleports", "이용 시간"], ["restdateleports", "쉬는 날"], ["usefeeleports", "이용 요금"], ["reservation", "예약 안내"], ["parkingleports", "주차"], ["parkingfeeleports", "주차 요금"], ["expagerangeleports", "체험 가능 연령"], ["chkpetleports", "반려동물"]],
  32: [["infocenterlodging", "문의 및 안내"], ["checkintime", "입실 시간"], ["checkouttime", "퇴실 시간"], ["roomcount", "객실 수"], ["roomtype", "객실 유형"], ["reservationlodging", "예약 안내"], ["parkinglodging", "주차"], ["chkcooking", "객실 내 취사"], ["subfacility", "부대시설"], ["pickup", "픽업 서비스"], ["refundregulation", "환불 규정"]],
  38: [["infocentershopping", "문의 및 안내"], ["opentime", "영업 시간"], ["restdateshopping", "쉬는 날"], ["fairday", "장 서는 날"], ["saleitem", "판매 품목"], ["parkingshopping", "주차"], ["shopguide", "매장 안내"], ["restroom", "화장실"], ["chkcreditcardshopping", "신용카드"]],
  39: [["firstmenu", "대표 메뉴"], ["treatmenu", "취급 메뉴"], ["opentimefood", "영업 시간"], ["restdatefood", "쉬는 날"], ["infocenterfood", "문의 및 안내"], ["reservationfood", "예약 안내"], ["parkingfood", "주차"], ["packing", "포장"], ["kidsfacility", "어린이 놀이방"], ["smoking", "금연/흡연"], ["chkcreditcardfood", "신용카드"]],
};

// 0/1로 오는 여부 항목은 "없음/있음"으로 바꿉니다. (예: 음식점 어린이 놀이방)
const FLAG_LABELS = new Set(["어린이 놀이방"]);
function flagText(value) {
  if (value === "0") return "없음";
  if (value === "1") return "있음";
  return value;
}

// ---------- 입력값 검사 ----------

function pickTypeId(value, { required = false } = {}) {
  const text = String(value || "");
  if (!text) {
    if (required) throw new HttpError(400, "관광타입(type)이 필요합니다.");
    return "";
  }
  if (!CONTENT_TYPES[text]) throw new HttpError(400, "지원하지 않는 관광타입입니다.");
  return text;
}

function pickCode(value, maxLength) {
  const text = String(value || "");
  if (!text) return "";
  if (!new RegExp(`^\\d{1,${maxLength}}$`).test(text)) throw new HttpError(400, "지역 코드 형식이 올바르지 않습니다.");
  return text;
}

function pickPage(value) {
  const page = Number(value) || 1;
  return Math.min(Math.max(Math.trunc(page), 1), 500);
}

function pickRows(value, fallback = 12) {
  const rows = Number(value) || fallback;
  return Math.min(Math.max(Math.trunc(rows), 1), 50);
}

// ---------- API 경로 ----------

// 법정동 시도 / 시군구 목록 (ldongCode2)
// 시도 안의 시군구 목록을 가져옵니다. (10분 캐시)
async function loadDistricts(regn) {
  const result = await callTourApi("ldongCode2", { lDongRegnCd: regn, numOfRows: 100, pageNo: 1 });
  return result.items
    .map((item) => ({ code: String(item.code || ""), name: String(item.name || "") }))
    .filter((item) => item.code && item.name);
}

// "수원시" 아래에 "수원시 장안구", "수원시 권선구"처럼 구가 있으면 그 구들의 코드를 돌려줍니다.
// 한국관광공사 데이터는 이런 시의 장소를 구 코드에 저장해서, 시 코드만으로 찾으면 0건이 나옵니다.
function childDistricts(districts, parentCode) {
  const parent = districts.find((district) => district.code === parentCode);
  if (!parent) return [];
  return districts.filter((district) => district.code !== parentCode && district.name.startsWith(`${parent.name} `));
}

// 법정동 시도 / 시군구 목록 (ldongCode2)
async function getRegions(url) {
  const regn = pickCode(url.searchParams.get("regn"), 5);
  if (!regn) {
    const result = await callTourApi("ldongCode2", { numOfRows: 100, pageNo: 1 });
    const regions = result.items
      .map((item) => ({ code: String(item.code || ""), name: String(item.name || "") }))
      .filter((item) => item.code && item.name);
    return { regions };
  }
  const districts = await loadDistricts(regn);
  // 구가 딸린 시는 hasChildren: true 로 표시해 화면에서 "수원시 전체"로 보여 줍니다.
  const regions = districts.map((district) => ({ ...district, hasChildren: childDistricts(districts, district.code).length > 0 }));
  return { regions };
}

// 목록 API 하나를 호출합니다. 키워드가 있으면 searchKeyword2, 축제는 searchFestival2, 나머지는 areaBasedList2
function requestList({ typeId, regn, signgu, keyword, imageOnly, pageNo, numOfRows }) {
  const common = { lDongRegnCd: regn, lDongSignguCd: signgu, pageNo, numOfRows };
  if (keyword) {
    return callTourApi("searchKeyword2", { ...common, keyword, contentTypeId: typeId, arrange: imageOnly ? "Q" : "C" });
  }
  if (typeId === "15") {
    // 오늘 이후에 끝나는(진행 중이거나 예정인) 행사를 가져옵니다.
    return callTourApi("searchFestival2", { ...common, eventStartDate: today(), arrange: imageOnly ? "R" : "D" });
  }
  return callTourApi("areaBasedList2", { ...common, contentTypeId: typeId, arrange: imageOnly ? "Q" : "C" });
}

const MERGE_ROWS = 1000; // 구별로 한 번에 가져올 최대 건수 (구 하나에 1000곳을 넘는 경우는 없음)

async function getList(url) {
  const typeId = pickTypeId(url.searchParams.get("type"));
  const regn = pickCode(url.searchParams.get("regn"), 5);
  const signgu = regn ? pickCode(url.searchParams.get("signgu"), 5) : "";
  const keyword = String(url.searchParams.get("keyword") || "").trim().slice(0, 40);
  const pageNo = pickPage(url.searchParams.get("page"));
  const numOfRows = pickRows(url.searchParams.get("rows"));
  const imageOnly = url.searchParams.get("image") !== "0";
  const query = { typeId, regn, keyword, imageOnly };

  const children = signgu ? childDistricts(await loadDistricts(regn), signgu) : [];
  let rawItems;
  let totalCount;

  if (children.length) {
    // 구가 있는 시: 시 코드 + 각 구 코드를 모두 조회해 합친 뒤, 서버에서 페이지를 나눕니다.
    const codes = [signgu, ...children.map((child) => child.code)];
    const results = await Promise.all(codes.map((code) => requestList({ ...query, signgu: code, pageNo: 1, numOfRows: MERGE_ROWS })));
    const seen = new Set();
    const merged = results.flatMap((result) => result.items).filter((item) => {
      const id = String(item.contentid || "");
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    // API 정렬과 같게: 축제는 등록일순, 나머지는 수정일순 (최신 먼저)
    const sortKey = !keyword && typeId === "15" ? "createdtime" : "modifiedtime";
    merged.sort((a, b) => String(b[sortKey] || "").localeCompare(String(a[sortKey] || "")));
    totalCount = merged.length;
    rawItems = merged.slice((pageNo - 1) * numOfRows, pageNo * numOfRows);
  } else {
    const result = await requestList({ ...query, signgu, pageNo, numOfRows });
    totalCount = result.totalCount;
    rawItems = result.items;
  }

  let items = rawItems.map(toListItem).filter((item) => item.id && item.title);
  // searchKeyword2 명세에는 contentTypeId가 없어서 서버에서 한 번 더 거릅니다.
  if (keyword && typeId) items = items.filter((item) => item.typeId === typeId);

  return {
    items,
    totalCount,
    pageNo,
    numOfRows,
    hasMore: pageNo * numOfRows < totalCount,
  };
}

// 내 주변: locationBasedList2 (반경 최대 20km)
async function getNearby(url) {
  const lat = Number(url.searchParams.get("lat"));
  const lng = Number(url.searchParams.get("lng"));
  if (!(lat > 32 && lat < 39.5 && lng > 124 && lng < 132)) {
    throw new HttpError(400, "국내 위치에서만 주변 검색을 할 수 있습니다.");
  }
  const radius = Math.min(Math.max(Number(url.searchParams.get("radius")) || 5000, 500), 20000);
  const typeId = pickTypeId(url.searchParams.get("type"));
  const pageNo = pickPage(url.searchParams.get("page"));
  const numOfRows = pickRows(url.searchParams.get("rows"));
  const result = await callTourApi("locationBasedList2", {
    mapX: lng.toFixed(6),
    mapY: lat.toFixed(6),
    radius,
    contentTypeId: typeId,
    arrange: "E",
    pageNo,
    numOfRows,
  });
  return {
    items: result.items.map(toListItem).filter((item) => item.id && item.title),
    totalCount: result.totalCount,
    pageNo,
    numOfRows,
    hasMore: pageNo * numOfRows < result.totalCount,
  };
}

// 상세: 공통정보 + 소개정보 + 이미지정보를 한 번에 모읍니다.
async function getDetail(url, contentId) {
  const typeId = pickTypeId(url.searchParams.get("type"), { required: true });

  const [common, intro, images, repeat] = await Promise.allSettled([
    callTourApi("detailCommon2", { contentId }),
    callTourApi("detailIntro2", { contentId, contentTypeId: typeId }),
    callTourApi("detailImage2", { contentId, imageYN: "Y", numOfRows: 20 }),
    // 반복정보: 여행코스는 코스 경로, 그 밖의 타입은 입장료·화장실 같은 추가 안내 (숙박은 객실 정보라 제외)
    typeId === "32" ? Promise.resolve({ items: [] }) : callTourApi("detailInfo2", { contentId, contentTypeId: typeId, numOfRows: 30 }),
  ]);
  if (common.status === "rejected") throw common.reason;

  const base = common.value.items[0];
  if (!base) throw new HttpError(404, "관광정보를 찾을 수 없습니다.");

  const introItem = intro.status === "fulfilled" ? intro.value.items[0] || {} : {};
  const infos = (INTRO_FIELDS[typeId] || [])
    .map(([field, label]) => ({ label, value: plainText(introItem[field]) }))
    .map((info) => (FLAG_LABELS.has(info.label) ? { ...info, value: flagText(info.value) } : info))
    // "----지자체-----"처럼 앞뒤에 장식용 대시가 붙은 값을 정리합니다.
    .map((info) => (/^-{2,}.*-{2,}$/.test(info.value) ? { ...info, value: info.value.replace(/^-+|-+$/g, "").trim() } : info))
    .filter((info) => info.value);

  const repeatItems = repeat.status === "fulfilled" ? repeat.value.items : [];
  let course = [];
  if (typeId === "25") {
    course = repeatItems
      .map((stop) => ({
        order: Number(stop.subnum) || 0,
        id: String(stop.subcontentid || ""),
        name: plainText(stop.subname),
        overview: plainText(stop.subdetailoverview),
        image: secureUrl(stop.subdetailimg),
      }))
      .filter((stop) => stop.name)
      .sort((a, b) => a.order - b.order);
  } else {
    for (const extra of repeatItems) {
      const label = plainText(extra.infoname);
      const value = plainText(extra.infotext);
      // 축제의 '행사소개'는 위 소개(overview)와 내용이 겹치므로 뺍니다.
      if (label === "행사소개" || value === plainText(base.overview)) continue;
      if (label && value && !infos.some((info) => info.label === label)) infos.push({ label, value });
    }
  }

  // 행사 기간은 소개정보에서 가져와 맨 앞에 보여 줍니다.
  if (typeId === "15" && introItem.eventstartdate) {
    infos.unshift({ label: "행사 기간", value: `${formatDate(introItem.eventstartdate)} ~ ${formatDate(introItem.eventenddate)}` });
  }

  const gallery = images.status === "fulfilled"
    ? images.value.items
      .map((image) => ({ src: secureUrl(image.originimgurl), thumb: secureUrl(image.smallimageurl || image.originimgurl), alt: String(image.imgname || "") }))
      .filter((image) => image.src)
    : [];

  return {
    ...toListItem(base),
    homepage: extractLink(base.homepage),
    overview: plainText(base.overview),
    telName: plainText(base.telname),
    zipcode: String(base.zipcode || ""),
    infos,
    gallery,
    course,
  };
}

async function handleApi(url, response) {
  const route = url.pathname;
  let payload;

  if (route === "/api/status") {
    payload = { configured: Boolean(SERVICE_KEY), types: CONTENT_TYPES };
  } else if (route === "/api/regions") {
    payload = await getRegions(url);
  } else if (route === "/api/list") {
    payload = await getList(url);
  } else if (route === "/api/nearby") {
    payload = await getNearby(url);
  } else {
    const detailMatch = route.match(/^\/api\/detail\/(\d{1,12})$/);
    if (!detailMatch) throw new HttpError(404, "요청한 API 경로를 찾을 수 없습니다.");
    payload = await getDetail(url, detailMatch[1]);
  }
  sendJson(response, 200, payload);
}

// public 폴더 안의 파일만 제공합니다. (.env, server.js는 브라우저에서 열 수 없습니다.)
async function serveStatic(url, response) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    throw new HttpError(400, "요청 주소 형식이 올바르지 않습니다.");
  }
  if (pathname.split("/").some((part) => part.startsWith("."))) {
    throw new HttpError(404, "요청한 파일을 찾을 수 없습니다.");
  }
  const filePath = path.resolve(PUBLIC_ROOT, `.${pathname === "/" ? "/index.html" : pathname}`);
  if (!filePath.startsWith(PUBLIC_ROOT + path.sep)) {
    throw new HttpError(403, "요청한 파일에 접근할 수 없습니다.");
  }

  let content;
  try {
    content = await fs.readFile(filePath);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "EISDIR") {
      throw new HttpError(404, "요청한 파일을 찾을 수 없습니다.");
    }
    throw error;
  }
  response.writeHead(200, {
    "Content-Type": MIME_TYPES[path.extname(filePath)] || "application/octet-stream",
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(content);
}

// 요청 하나를 처리합니다. 로컬 서버와 Vercel 함수(../api/week14.js)가 함께 씁니다.
async function handleRequest(request, response) {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  try {
    if (request.method !== "GET") throw new HttpError(405, "GET 요청만 지원합니다.");
    if (url.pathname.startsWith("/api/")) {
      await handleApi(url, response);
    } else {
      await serveStatic(url, response);
    }
  } catch (error) {
    const known = error instanceof HttpError;
    if (!known) console.error("[server] 요청 처리 실패:", hideKey(error.message));
    sendJson(response, known ? error.statusCode : 500, {
      error: known ? error.message : "서버에서 요청을 처리하지 못했습니다.",
      code: known ? error.code : undefined,
    });
  }
}

module.exports = { handleRequest };

// `node server.js`로 직접 실행했을 때만 로컬 서버를 켭니다. (Vercel 함수에서 require 할 때는 켜지 않음)
if (require.main === module) {
  const server = http.createServer(handleRequest);

  server.on("error", (error) => {
    if (error.code === "EADDRINUSE") {
      console.error(`포트 ${PORT}을(를) 이미 사용 중입니다. .env에 PORT=다른번호 를 넣거나 실행 중인 서버를 종료해 주세요.`);
    } else {
      console.error("[server] 서버 오류:", error.message);
    }
    process.exit(1);
  });

  server.listen(PORT, () => {
    console.log(`여행 안내 서버 실행 중: http://localhost:${PORT}`);
    if (!SERVICE_KEY) {
      console.warn("TOUR_API_KEY가 비어 있습니다. .env에 공공데이터포털 인증키를 넣고 서버를 다시 시작하세요.");
    }
  });
}
