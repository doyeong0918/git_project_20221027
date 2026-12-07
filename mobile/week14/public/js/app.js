"use strict";

// 카테고리(관광타입) 목록입니다. id는 한국관광공사 API의 contentTypeId입니다.
const TYPES = [
  { id: "", label: "전체", icon: "🧭" },
  { id: "12", label: "관광지", icon: "🏞️" },
  { id: "15", label: "축제·행사", icon: "🎉" },
  { id: "14", label: "문화시설", icon: "🏛️" },
  { id: "25", label: "여행코스", icon: "🗺️" },
  { id: "28", label: "레포츠", icon: "🚴" },
  { id: "32", label: "숙박", icon: "🏨" },
  { id: "39", label: "음식점", icon: "🍜" },
  { id: "38", label: "쇼핑", icon: "🛍️" },
];
const TYPE_BY_ID = Object.fromEntries(TYPES.map((type) => [type.id, type]));
const PAGE_ROWS = 12;

const state = {
  configured: false,
  type: "12",
  regn: "",
  regnName: "",
  signgu: "",
  signguName: "",
  keyword: "",
  imageOnly: true,
  view: "grid",
  page: 1,
  items: [],
  totalCount: 0,
  hasMore: false,
  loading: false,
  nearby: null, // { lat, lng } 이면 내 주변 모드
  featured: null,
  requestId: 0,
};

const $ = (selector) => document.querySelector(selector);
const el = {
  status: $("#status-pill"),
  notices: $("#notice-area"),
  form: $("#search-form"),
  region: $("#region-select"),
  district: $("#district-select"),
  keyword: $("#keyword-input"),
  chips: $("#type-chips"),
  heroImage: $("#hero-image"),
  featuredSection: $("#featured-section"),
  featuredCard: $("#featured-card"),
  featuredNext: $("#featured-next"),
  summary: $("#results-summary"),
  imageOnly: $("#image-only"),
  mapPanel: $("#map-panel"),
  listMap: $("#list-map"),
  grid: $("#result-grid"),
  more: $("#more-button"),
  nearby: $("#nearby-button"),
  dialog: $("#detail-dialog"),
  detailBody: $("#detail-body"),
  detailClose: $("#detail-close"),
};

// ---------- 도우미 ----------

// 태그를 만들고 글자는 textContent로 넣습니다. (API 값이 HTML로 해석되지 않게)
function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false || child === "") continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

// SVG 아이콘은 직접 쓴 고정 문자열만 사용합니다.
function icon(path, className = "size-4") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", className);
  const shape = document.createElementNS("http://www.w3.org/2000/svg", "path");
  shape.setAttribute("stroke-linecap", "round");
  shape.setAttribute("stroke-linejoin", "round");
  shape.setAttribute("d", path);
  svg.append(shape);
  return svg;
}
const ICONS = {
  pin: "M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  phone: "M4 5c0-1 .8-2 2-2h2l2 5-2.5 1.5a11 11 0 0 0 5 5L14 12l5 2v2c0 1.2-1 2-2 2A15 15 0 0 1 4 5Z",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  calendar: "M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z",
  map: "M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Zm0 0v14m6-12v14",
  copy: "M9 9h10v10H9zM5 15V5h10",
};

async function getJson(url) {
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    // 아래에서 오류로 처리합니다.
  }
  if (!response.ok || !payload) {
    const error = new Error(payload?.error || `서버 응답 오류 (HTTP ${response.status})`);
    error.code = payload?.code;
    throw error;
  }
  return payload;
}

function todayCompact() {
  const now = new Date();
  return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
}

// 축제 기간으로 진행 상태를 계산합니다.
function eventStatus(item) {
  if (!item.eventStartRaw) return null;
  const today = todayCompact();
  if (item.eventEndRaw && item.eventEndRaw < today) return { text: "종료", class: "bg-slate-800/80 text-white" };
  if (item.eventStartRaw <= today) return { text: "진행 중", class: "bg-coral-500 text-white" };
  return { text: "예정", class: "bg-white/90 text-slate-800" };
}

function kakaoMapLink(item) {
  if (item.lat && item.lng) return `https://map.kakao.com/link/map/${encodeURIComponent(item.title)},${item.lat},${item.lng}`;
  return `https://map.kakao.com/link/search/${encodeURIComponent(item.address || item.title)}`;
}

function shortAddress(address) {
  return String(address || "").split(" ").slice(0, 3).join(" ");
}

// 사진이 없을 때 보여 줄 그림 (카테고리 이모지 + 그라데이션)
function imagePlaceholder(item, extraClass = "") {
  const type = TYPE_BY_ID[item.typeId] || TYPE_BY_ID[""];
  return h("div", { class: `grid size-full place-items-center bg-gradient-to-br from-brand-100 via-brand-50 to-white text-5xl ${extraClass}`, "aria-hidden": "true" }, type.icon);
}

function photo(item, src, className) {
  if (!src) return imagePlaceholder(item);
  const img = h("img", { src, alt: item.title, loading: "lazy", decoding: "async", class: className, referrerpolicy: "no-referrer" });
  img.addEventListener("error", () => img.replaceWith(imagePlaceholder(item)), { once: true });
  return img;
}

// ---------- 안내 ----------

function notice(kind, title, message) {
  const styles = {
    error: "border-red-200 bg-red-50 text-red-800",
    warn: "border-amber-200 bg-amber-50 text-amber-900",
    info: "border-brand-200 bg-brand-50 text-brand-900",
  };
  const box = h("div", { class: `rounded-2xl border px-4 py-3 text-sm ${styles[kind]}`, role: kind === "error" ? "alert" : "status" },
    h("strong", { class: "block font-bold", text: title }),
    message && h("p", { class: "mt-0.5 leading-relaxed", text: message }));
  el.notices.append(box);
  return box;
}

function clearNotices() {
  el.notices.replaceChildren();
}

function setStatus(text, kind) {
  const styles = { live: "bg-brand-50 text-brand-700", warn: "bg-amber-50 text-amber-700", error: "bg-red-50 text-red-700" };
  el.status.textContent = text;
  el.status.className = `hidden rounded-full px-3 py-1 text-xs font-bold sm:inline-flex ${styles[kind] || ""}`;
}

// 인증키가 없을 때 보여 주는 설정 안내 카드
function renderSetupGuide() {
  const step = (number, title, body) => h("li", { class: "flex gap-4" },
    h("span", { class: "grid size-8 shrink-0 place-items-center rounded-full bg-brand-600 text-sm font-bold text-white", text: number }),
    h("div", {}, h("p", { class: "font-bold text-slate-900", text: title }), h("p", { class: "mt-1 text-sm leading-relaxed text-slate-600" }, body)));
  const code = (text) => h("code", { class: "rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] text-slate-800", text });

  el.grid.replaceChildren(h("div", { class: "col-span-full rounded-3xl border border-slate-200 bg-white p-6 shadow-soft sm:p-8" },
    h("div", { class: "flex items-center gap-3" },
      h("span", { class: "grid size-12 place-items-center rounded-2xl bg-amber-100 text-2xl", text: "🔑" }),
      h("div", {},
        h("h3", { class: "text-lg font-extrabold text-slate-900", text: "인증키를 넣으면 여행지가 나타나요" }),
        h("p", { class: "text-sm text-slate-500", text: "서버는 정상 실행 중이에요. 관광정보 API 인증키만 설정하면 됩니다." }))),
    h("ol", { class: "mt-6 space-y-5" },
      step(1, "공공데이터포털에서 활용신청", [h("a", { class: "font-semibold text-brand-700 underline", href: "https://www.data.go.kr/data/15101578/openapi.do", target: "_blank", rel: "noopener", text: "한국관광공사_국문 관광정보 서비스_GW" }), " 페이지에서 활용신청을 하고, 마이페이지에서 일반 인증키를 확인합니다."]),
      step(2, ".env 파일에 키 넣기", ["week14 폴더의 ", code(".env"), " 파일에 ", code("TOUR_API_KEY=발급받은키"), " 형태로 적습니다. (Decoding/Encoding 키 모두 됩니다)"]),
      step(3, "서버 다시 시작", ["터미널에서 ", code("Ctrl + C"), "로 서버를 끄고 ", code("npm start"), "로 다시 실행한 뒤 새로고침합니다."]))));
}

// ---------- 지역 ----------

async function loadRegions() {
  try {
    const { regions } = await getJson("/api/regions");
    el.region.replaceChildren(h("option", { value: "", text: "전국" }), ...regions.map((region) => h("option", { value: region.code, text: region.name })));
  } catch (error) {
    notice("warn", "지역 목록을 불러오지 못했습니다.", error.message);
  }
}

async function loadDistricts(regn) {
  el.district.replaceChildren(h("option", { value: "", text: "시군구 전체" }));
  el.district.disabled = true;
  if (!regn) return;
  try {
    const { regions } = await getJson(`/api/regions?regn=${encodeURIComponent(regn)}`);
    // 세종특별자치시(36110)처럼 시군구가 없는 곳은 자기 자신만 돌아오므로 빼고, 남는 게 없으면 선택을 막습니다.
    const districts = regions.filter((region) => region.code !== regn);
    // 구가 딸린 시(예: 수원시)는 "수원시 전체"로 보여 줍니다. 서버가 아래 구들을 모두 합쳐서 찾아 줍니다.
    el.district.append(...districts.map((region) => h("option", { value: region.code, text: region.hasChildren ? `${region.name} 전체` : region.name })));
    el.district.disabled = districts.length === 0;
  } catch (error) {
    notice("warn", "시군구 목록을 불러오지 못했습니다.", error.message);
  }
}

// ---------- 카테고리 ----------

function renderChips() {
  el.chips.replaceChildren(...TYPES.map((type) => h("button", {
    type: "button",
    class: "chip",
    "aria-pressed": String(state.type === type.id),
    onclick: () => {
      if (state.type === type.id && !state.nearby) return;
      state.type = type.id;
      renderChips();
      loadList({ reset: true });
    },
  }, h("span", { "aria-hidden": "true", text: type.icon }), type.label)));
}

// ---------- 목록 ----------

function skeletons(count) {
  return Array.from({ length: count }, () => h("div", { class: "overflow-hidden rounded-3xl border border-slate-100 bg-white" },
    h("div", { class: "aspect-[4/3] animate-pulse bg-slate-200" }),
    h("div", { class: "space-y-2 p-4" },
      h("div", { class: "h-4 w-2/3 animate-pulse rounded bg-slate-200" }),
      h("div", { class: "h-3 w-1/2 animate-pulse rounded bg-slate-100" }))));
}

function card(item) {
  const type = TYPE_BY_ID[item.typeId];
  const status = eventStatus(item);
  return h("article", { class: "group relative overflow-hidden rounded-3xl border border-slate-200/70 bg-white shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-lift" },
    h("button", { type: "button", class: "block w-full text-left focus:outline-none", onclick: () => openDetail(item), "aria-label": `${item.title} 자세히 보기` },
      h("div", { class: "relative aspect-[4/3] overflow-hidden bg-slate-100" },
        photo(item, item.image || item.thumbnail, "size-full object-cover transition duration-500 group-hover:scale-105"),
        h("div", { class: "absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3" },
          type && h("span", { class: "rounded-full bg-white/90 px-2.5 py-1 text-xs font-bold text-slate-800 shadow-sm backdrop-blur", text: `${type.icon} ${item.typeName || type.label}` }),
          status && h("span", { class: `rounded-full px-2.5 py-1 text-xs font-bold shadow-sm ${status.class}`, text: status.text })),
        item.distance !== null && h("span", { class: "absolute bottom-3 left-3 rounded-full bg-slate-900/75 px-2.5 py-1 text-xs font-bold text-white backdrop-blur", text: item.distance >= 1000 ? `${(item.distance / 1000).toFixed(1)}km` : `${Math.round(item.distance)}m` })),
      h("div", { class: "p-4" },
        h("h3", { class: "line-clamp-1 text-base font-bold text-slate-900", text: item.title }),
        h("p", { class: "mt-1 flex items-center gap-1 text-sm text-slate-500" }, icon(ICONS.pin, "size-3.5 shrink-0"), h("span", { class: "line-clamp-1", text: shortAddress(item.address) || "주소 정보 없음" })),
        item.eventStart && h("p", { class: "mt-1.5 flex items-center gap-1 text-xs font-semibold text-coral-500" }, icon(ICONS.calendar, "size-3.5"), `${item.eventStart} ~ ${item.eventEnd}`))));
}

function updateSummary() {
  const type = TYPE_BY_ID[state.type];
  let where;
  if (state.nearby) where = "내 주변 10km";
  else where = [state.regnName || "전국", state.signguName].filter(Boolean).join(" ");
  const parts = [where, type.label];
  if (state.keyword) parts.push(`“${state.keyword}”`);
  el.summary.textContent = `${parts.join(" · ")} — ${state.totalCount.toLocaleString()}곳`;
}

async function loadList({ reset = false } = {}) {
  if (!state.configured) return;
  if (reset) {
    state.page = 1;
    state.items = [];
    state.featured = null;
    el.grid.replaceChildren(...skeletons(8));
    el.more.classList.add("hidden");
  }
  const requestId = ++state.requestId;
  state.loading = true;
  el.more.disabled = true;
  el.more.textContent = "불러오는 중…";

  const params = new URLSearchParams({ type: state.type, page: String(state.page), rows: String(PAGE_ROWS) });
  let endpoint = "/api/list";
  if (state.nearby) {
    endpoint = "/api/nearby";
    params.set("lat", String(state.nearby.lat));
    params.set("lng", String(state.nearby.lng));
    params.set("radius", "10000");
  } else {
    if (state.regn) params.set("regn", state.regn);
    if (state.signgu) params.set("signgu", state.signgu);
    if (state.keyword) params.set("keyword", state.keyword);
    if (!state.imageOnly) params.set("image", "0");
  }

  try {
    const data = await getJson(`${endpoint}?${params}`);
    if (requestId !== state.requestId) return; // 더 최근 요청이 있으면 무시
    state.items = state.items.concat(data.items);
    state.totalCount = data.totalCount;
    state.hasMore = data.hasMore;
    renderResults();
    if (reset) pickFeatured();
  } catch (error) {
    if (requestId !== state.requestId) return;
    if (reset) {
      el.grid.replaceChildren(h("div", { class: "col-span-full rounded-3xl border border-red-200 bg-red-50 p-8 text-center" },
        h("p", { class: "text-3xl", text: "😥" }),
        h("p", { class: "mt-2 font-bold text-red-800", text: "여행지를 불러오지 못했습니다." }),
        h("p", { class: "mt-1 text-sm text-red-700", text: error.message }),
        h("button", { type: "button", class: "btn btn-ghost mt-4", onclick: () => loadList({ reset: true }), text: "다시 시도" })));
      el.summary.textContent = "";
      el.featuredSection.classList.add("hidden");
      updateMap();
    } else {
      notice("error", "더 불러오지 못했습니다.", error.message);
    }
    if (error.code && String(error.code).startsWith("SERVICE_KEY")) setStatus("인증키 확인 필요", "error");
  } finally {
    if (requestId === state.requestId) {
      state.loading = false;
      el.more.disabled = false;
      el.more.textContent = "더 보기";
    }
  }
}

function renderResults() {
  updateSummary();
  if (!state.items.length) {
    el.grid.replaceChildren(h("div", { class: "col-span-full rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center" },
      h("p", { class: "text-4xl", text: "🔍" }),
      h("p", { class: "mt-3 font-bold text-slate-800", text: "조건에 맞는 곳이 없어요" }),
      h("p", { class: "mt-1 text-sm text-slate-500", text: state.imageOnly && !state.nearby ? "‘사진 있는 곳만’을 끄거나 지역·검색어를 바꿔 보세요." : "지역이나 카테고리, 검색어를 바꿔 보세요." })));
  } else {
    el.grid.replaceChildren(...state.items.map(card));
  }
  el.more.classList.toggle("hidden", !state.hasMore);
  updateMap();
}

// ---------- 오늘의 추천 ----------

function pickFeatured(next = false) {
  const candidates = state.items.filter((item) => item.image);
  if (!candidates.length) {
    el.featuredSection.classList.add("hidden");
    return;
  }
  let pool = candidates;
  if (next && state.featured && candidates.length > 1) pool = candidates.filter((item) => item.id !== state.featured.id);
  state.featured = pool[Math.floor(Math.random() * pool.length)];
  renderFeatured();
}

function renderFeatured() {
  const item = state.featured;
  el.featuredSection.classList.remove("hidden");
  const status = eventStatus(item);
  el.featuredCard.replaceChildren(h("button", { type: "button", class: "group relative block w-full overflow-hidden rounded-[2rem] text-left shadow-lift focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-300", onclick: () => openDetail(item) },
    h("div", { class: "aspect-[16/11] sm:aspect-[21/8]" }, photo(item, item.image, "size-full object-cover transition duration-700 group-hover:scale-105")),
    h("div", { class: "absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/25 to-transparent" }),
    h("div", { class: "absolute inset-x-0 bottom-0 p-5 sm:p-8" },
      h("div", { class: "flex flex-wrap gap-2" },
        h("span", { class: "rounded-full bg-white/20 px-3 py-1 text-xs font-bold text-white backdrop-blur", text: item.typeName || "여행지" }),
        status && h("span", { class: `rounded-full px-3 py-1 text-xs font-bold ${status.class}`, text: status.text })),
      h("h3", { class: "mt-2 text-2xl font-extrabold tracking-tight text-white sm:text-4xl", text: item.title }),
      h("p", { class: "mt-1 flex items-center gap-1 text-sm text-white/85" }, icon(ICONS.pin, "size-4"), item.address || ""),
      h("span", { class: "mt-4 inline-flex items-center gap-1 rounded-full bg-white px-4 py-2 text-sm font-bold text-slate-900 transition group-hover:bg-brand-50", text: "자세히 보기 →" }))));

  // 히어로 배경도 추천 사진으로 바꿉니다.
  if (el.heroImage.dataset.src !== item.image) {
    el.heroImage.dataset.src = item.image;
    el.heroImage.classList.remove("opacity-40");
    el.heroImage.onload = () => el.heroImage.classList.add("opacity-40");
    el.heroImage.src = item.image;
  }
}

// ---------- 지도 ----------

let listMap = null;
let markerLayer = null;

function makeMap(container, center = [36.4, 127.8], zoom = 7) {
  if (!window.L) {
    container.replaceChildren(h("div", { class: "grid h-full place-items-center p-6 text-center text-sm text-slate-500", text: "지도 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요." }));
    return null;
  }
  const map = L.map(container, { scrollWheelZoom: false }).setView(center, zoom);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  return map;
}

function markerIcon(item) {
  const type = TYPE_BY_ID[item.typeId] || TYPE_BY_ID[""];
  return L.divIcon({
    className: "",
    html: `<div class="grid size-9 place-items-center rounded-full border-2 border-white bg-brand-600 text-base shadow-lg">${type.icon}</div>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
}

function updateMap() {
  if (state.view !== "map") return;
  if (!listMap) {
    listMap = makeMap(el.listMap);
    if (!listMap) return;
    markerLayer = L.featureGroup().addTo(listMap);
  }
  markerLayer.clearLayers();
  const points = state.items.filter((item) => item.lat && item.lng);
  for (const item of points) {
    const popup = h("div", { class: "w-48" },
      item.thumbnail && h("img", { src: item.thumbnail, alt: "", class: "mb-2 aspect-[4/3] w-full rounded-lg object-cover", referrerpolicy: "no-referrer" }),
      h("strong", { class: "block text-sm text-slate-900", text: item.title }),
      h("span", { class: "block text-xs text-slate-500", text: shortAddress(item.address) }),
      h("button", { type: "button", class: "mt-2 text-xs font-bold text-brand-700", onclick: () => openDetail(item), text: "자세히 보기 →" }));
    L.marker([item.lat, item.lng], { icon: markerIcon(item), title: item.title }).bindPopup(popup).addTo(markerLayer);
  }
  if (state.nearby) {
    L.circle([state.nearby.lat, state.nearby.lng], { radius: 10000, color: "#1fa58a", weight: 1, fillOpacity: 0.06 }).addTo(markerLayer);
  }
  setTimeout(() => {
    listMap.invalidateSize();
    if (markerLayer.getLayers().length) listMap.fitBounds(markerLayer.getBounds(), { padding: [40, 40], maxZoom: 14 });
  }, 50);
}

function setView(view) {
  state.view = view;
  document.querySelectorAll(".view-toggle").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.view === view)));
  el.mapPanel.classList.toggle("hidden", view !== "map");
  updateMap();
}

// ---------- 상세 ----------

let detailMap = null;
let detailRequest = 0;

function openDetail(item) {
  const requestId = ++detailRequest;
  el.detailBody.replaceChildren(detailHeader(item, [item.image].filter(Boolean)),
    h("div", { class: "space-y-3 p-5" }, ...[1, 2, 3, 4].map(() => h("div", { class: "h-4 animate-pulse rounded bg-slate-100" }))));
  if (!el.dialog.open) el.dialog.showModal();
  if (detailMap) { detailMap.remove(); detailMap = null; }

  const type = item.typeId || "12";
  getJson(`/api/detail/${encodeURIComponent(item.id)}?type=${encodeURIComponent(type)}`)
    .then((detail) => { if (requestId === detailRequest) renderDetail(detail); })
    .catch((error) => {
      if (requestId !== detailRequest) return;
      el.detailBody.replaceChildren(detailHeader(item, [item.image].filter(Boolean)),
        h("div", { class: "p-5" }, h("div", { class: "rounded-2xl bg-red-50 p-4 text-sm text-red-800" },
          h("strong", { class: "block", text: "상세 정보를 불러오지 못했습니다." }), error.message)));
    });
}

// 상세 사진 갤러리: 좌우 화살표 버튼, 아래 점(인디케이터), 키보드 ←/→, 손가락으로 밀기 모두 지원합니다.
let galleryStep = null; // 현재 열린 갤러리를 키보드로 넘길 때 사용
function buildGallery(item, images) {
  if (!images.length) {
    galleryStep = null;
    return h("div", { class: "aspect-[16/8]" }, imagePlaceholder(item));
  }

  const track = h("div", { class: "flex snap-x snap-mandatory overflow-x-auto scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" },
    images.map((src, index) => h("div", { class: "relative aspect-[16/10] w-full shrink-0 snap-center snap-always bg-slate-100" },
      photo(item, src, "size-full object-cover"),
      h("span", { class: "sr-only", text: `${index + 1}번째 사진` }))));

  if (images.length === 1) {
    galleryStep = null;
    return h("div", { class: "relative overflow-hidden" }, track);
  }

  const counter = h("span", { class: "rounded-full bg-slate-900/70 px-2.5 py-1 text-xs font-bold text-white backdrop-blur", "aria-live": "polite" });
  const dots = images.map((_, index) => h("button", {
    type: "button",
    class: "size-2 rounded-full bg-white/60 transition-all aria-[current=true]:w-5 aria-[current=true]:bg-white",
    "aria-label": `${index + 1}번째 사진 보기`,
    onclick: () => goTo(index),
  }));
  const arrowClass = "absolute top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-slate-800 shadow-lg ring-1 ring-black/5 backdrop-blur transition hover:bg-white disabled:pointer-events-none disabled:opacity-0";
  const prev = h("button", { type: "button", class: `${arrowClass} left-3`, "aria-label": "이전 사진", onclick: () => goTo(index - 1) }, icon("M15 5l-7 7 7 7", "size-5"));
  const next = h("button", { type: "button", class: `${arrowClass} right-3`, "aria-label": "다음 사진", onclick: () => goTo(index + 1) }, icon("M9 5l7 7-7 7", "size-5"));

  // 지금 보고 있는 사진 번호(0부터)를 따로 기억합니다.
  // 버튼을 빠르게 여러 번 눌러도 넘어가는 도중의 위치가 아니라 이 값을 기준으로 계산합니다.
  let index = 0;
  function render() {
    counter.textContent = `${index + 1} / ${images.length}`;
    prev.disabled = index === 0;
    next.disabled = index === images.length - 1;
    dots.forEach((dot, dotIndex) => dot.setAttribute("aria-current", String(dotIndex === index)));
  }
  function goTo(target) {
    index = Math.min(Math.max(target, 0), images.length - 1);
    track.scrollTo({ left: index * track.clientWidth, behavior: "smooth" });
    render();
  }
  // 손가락으로 밀어서 넘긴 경우: 스크롤이 멈추면 위치로 번호를 다시 맞춥니다.
  let settleTimer;
  const settle = () => {
    index = Math.round(track.scrollLeft / Math.max(track.clientWidth, 1));
    render();
  };
  track.addEventListener("scroll", () => {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, 120);
  }, { passive: true });
  render();
  galleryStep = (direction) => goTo(index + direction);

  return h("div", { class: "relative overflow-hidden" },
    track,
    prev,
    next,
    h("div", { class: "pointer-events-none absolute inset-x-0 bottom-3 flex items-center justify-center" },
      h("div", { class: "pointer-events-auto flex max-w-[70%] flex-wrap justify-center gap-1.5 rounded-full bg-slate-900/40 px-2.5 py-1.5 backdrop-blur" }, dots)),
    h("div", { class: "absolute bottom-3 left-3" }, counter));
}

function detailHeader(item, images) {
  const gallery = buildGallery(item, images);
  const type = TYPE_BY_ID[item.typeId];
  return h("div", {},
    gallery,
    h("div", { class: "px-5 pt-5" },
      h("div", { class: "flex flex-wrap gap-2" },
        type && h("span", { class: "rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-700", text: `${type.icon} ${item.typeName || type.label}` }),
        eventStatus(item) && h("span", { class: "rounded-full bg-coral-500 px-3 py-1 text-xs font-bold text-white", text: eventStatus(item).text })),
      h("h2", { id: "detail-title", class: "mt-2 text-2xl font-extrabold tracking-tight text-slate-900", text: item.title }),
      item.address && h("p", { class: "mt-1 text-sm text-slate-500", text: item.address })));
}

function renderDetail(detail) {
  const images = [detail.image, ...detail.gallery.map((image) => image.src)].filter((src, index, list) => src && list.indexOf(src) === index);
  const actions = h("div", { class: "grid grid-cols-2 gap-2 sm:grid-cols-4" },
    h("a", { class: "btn btn-primary", href: kakaoMapLink(detail), target: "_blank", rel: "noopener" }, icon(ICONS.map), "길찾기"),
    detail.tel && h("a", { class: "btn btn-ghost", href: `tel:${detail.tel.split(/[,~/]/)[0].replace(/[^0-9+]/g, "")}` }, icon(ICONS.phone), "전화"),
    detail.homepage && h("a", { class: "btn btn-ghost", href: detail.homepage, target: "_blank", rel: "noopener noreferrer" }, icon(ICONS.link), "홈페이지"),
    detail.address && h("button", {
      type: "button",
      class: "btn btn-ghost",
      onclick: async (event) => {
        const button = event.currentTarget;
        try {
          await navigator.clipboard.writeText(detail.address);
          button.lastChild.textContent = "복사됨!";
        } catch {
          button.lastChild.textContent = "복사 실패";
        }
        setTimeout(() => { button.lastChild.textContent = "주소 복사"; }, 1500);
      },
    }, icon(ICONS.copy), h("span", { text: "주소 복사" })));

  const infoRows = [
    detail.tel && { label: "전화", value: detail.telName ? `${detail.tel} (${detail.telName})` : detail.tel },
    ...detail.infos,
  ].filter(Boolean);

  const sections = [
    actions,
    detail.overview && h("section", {},
      h("h3", { class: "mb-2 text-base font-bold text-slate-900", text: "소개" }),
      h("p", { class: "text-[15px] leading-7 whitespace-pre-line text-slate-700", text: detail.overview })),
    detail.course && detail.course.length && h("section", {},
      h("h3", { class: "mb-3 text-base font-bold text-slate-900", text: `코스 경로 · ${detail.course.length}곳` }),
      h("ol", { class: "relative space-y-4 border-l-2 border-dashed border-brand-200 pl-6" },
        detail.course.map((stop, index) => h("li", { class: "relative" },
          h("span", { class: "absolute top-0 -left-[2.15rem] grid size-7 place-items-center rounded-full bg-brand-600 text-xs font-bold text-white ring-4 ring-white", text: String(index + 1) }),
          h("div", { class: "flex gap-3" },
            stop.image && h("img", { src: stop.image, alt: "", loading: "lazy", referrerpolicy: "no-referrer", class: "size-16 shrink-0 rounded-xl object-cover", onerror: (event) => event.currentTarget.remove() }),
            h("div", { class: "min-w-0" },
              h("p", { class: "font-bold text-slate-900", text: stop.name }),
              stop.overview && h("p", { class: "mt-0.5 line-clamp-3 text-sm leading-6 text-slate-600", text: stop.overview }))))))),
    infoRows.length && h("section", {},
      h("h3", { class: "mb-1 text-base font-bold text-slate-900", text: "이용 안내" }),
      h("dl", { class: "rounded-2xl bg-slate-50 px-4" },
        infoRows.map((row) => h("div", { class: "info-row" },
          h("dt", { class: "font-semibold text-slate-500", text: row.label }),
          h("dd", { class: "whitespace-pre-line text-slate-800", text: row.value }))))),
    detail.lat && detail.lng && h("section", {},
      h("h3", { class: "mb-2 text-base font-bold text-slate-900", text: "위치" }),
      h("div", { id: "detail-map", class: "h-56 overflow-hidden rounded-2xl border border-slate-200" })),
    h("p", { class: "text-xs text-slate-400", text: `최종 수정 ${detail.modified || "-"} · 출처 한국관광공사` }),
  ].filter(Boolean);

  el.detailBody.replaceChildren(detailHeader(detail, images), h("div", { class: "space-y-6 p-5 pb-8" }, sections));
  el.detailBody.scrollTop = 0;

  const mapBox = el.detailBody.querySelector("#detail-map");
  if (mapBox) {
    detailMap = makeMap(mapBox, [detail.lat, detail.lng], 15);
    if (detailMap) {
      L.marker([detail.lat, detail.lng], { icon: markerIcon(detail) }).addTo(detailMap);
      setTimeout(() => detailMap && detailMap.invalidateSize(), 100);
    }
  }
}

function closeDetail() {
  el.dialog.close();
}

// ---------- 내 주변 ----------

function startNearby() {
  if (!state.configured) return;
  if (!navigator.geolocation) {
    notice("warn", "위치 정보를 사용할 수 없는 브라우저입니다.");
    return;
  }
  el.nearby.disabled = true;
  el.nearby.lastElementChild.textContent = "위치 확인 중…";
  navigator.geolocation.getCurrentPosition((position) => {
    el.nearby.disabled = false;
    el.nearby.lastElementChild.textContent = "내 주변";
    state.nearby = { lat: position.coords.latitude, lng: position.coords.longitude };
    clearNotices();
    const box = notice("info", "📍 내 주변 10km 안의 여행지를 보여 드리고 있어요.", "");
    box.append(h("button", { type: "button", class: "mt-2 text-sm font-bold text-brand-700 underline", text: "지역 검색으로 돌아가기", onclick: () => { state.nearby = null; clearNotices(); loadList({ reset: true }); } }));
    loadList({ reset: true });
  }, (error) => {
    el.nearby.disabled = false;
    el.nearby.lastElementChild.textContent = "내 주변";
    const reason = error.code === 1
      ? "위치 권한이 거부되었습니다. 브라우저 설정에서 위치 권한을 허용해 주세요. (휴대폰에서 http://IP주소로 접속하면 위치 기능이 막힐 수 있습니다)"
      : "현재 위치를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.";
    notice("warn", "내 주변 검색을 할 수 없습니다.", reason);
  }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
}

// ---------- 이벤트 ----------

el.region.addEventListener("change", async () => {
  state.regn = el.region.value;
  state.regnName = state.regn ? el.region.selectedOptions[0].textContent : "";
  state.signgu = "";
  state.signguName = "";
  state.nearby = null;
  clearNotices();
  loadDistricts(state.regn);
  loadList({ reset: true });
});

el.district.addEventListener("change", () => {
  state.signgu = el.district.value;
  state.signguName = state.signgu ? el.district.selectedOptions[0].textContent : "";
  state.nearby = null;
  loadList({ reset: true });
});

el.form.addEventListener("submit", (event) => {
  event.preventDefault();
  state.keyword = el.keyword.value.trim();
  state.nearby = null;
  clearNotices();
  el.keyword.blur();
  loadList({ reset: true });
  document.querySelector("#results-title").scrollIntoView({ behavior: "smooth", block: "start" });
});

// 검색어를 지우면(×) 바로 전체 목록으로 돌아갑니다.
el.keyword.addEventListener("search", () => {
  if (!el.keyword.value && state.keyword) {
    state.keyword = "";
    loadList({ reset: true });
  }
});

el.imageOnly.addEventListener("change", () => {
  state.imageOnly = el.imageOnly.checked;
  loadList({ reset: true });
});

document.querySelectorAll(".view-toggle").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));
el.more.addEventListener("click", () => {
  if (state.loading) return;
  state.page += 1;
  loadList();
});
el.featuredNext.addEventListener("click", () => pickFeatured(true));
el.nearby.addEventListener("click", startNearby);
el.detailClose.addEventListener("click", closeDetail);
// 바깥(어두운 배경)을 누르면 닫습니다.
el.dialog.addEventListener("click", (event) => {
  if (event.target === el.dialog) closeDetail();
});
// 상세 창이 열려 있을 때 키보드 ←/→로 사진을 넘깁니다.
el.dialog.addEventListener("keydown", (event) => {
  if (!galleryStep || event.target.closest("input, textarea")) return;
  if (event.key === "ArrowLeft") { event.preventDefault(); galleryStep(-1); }
  if (event.key === "ArrowRight") { event.preventDefault(); galleryStep(1); }
});
el.dialog.addEventListener("close", () => {
  galleryStep = null;
  if (detailMap) { detailMap.remove(); detailMap = null; }
});

// ---------- 시작 ----------

async function init() {
  renderChips();
  let status;
  try {
    status = await getJson("/api/status");
  } catch {
    setStatus("서버 연결 안 됨", "error");
    notice("error", "서버에 연결할 수 없습니다.", "week14 폴더에서 npm start로 서버를 실행한 뒤 http://localhost:3014 로 접속해 주세요. (index.html 파일을 직접 열면 동작하지 않습니다.)");
    el.grid.replaceChildren();
    return;
  }

  state.configured = status.configured;
  if (!status.configured) {
    setStatus("인증키 필요", "warn");
    notice("warn", "인증키가 설정되지 않았습니다.", ".env 파일의 TOUR_API_KEY에 공공데이터포털 인증키를 넣고 서버를 다시 시작하면 여행지 정보가 표시됩니다.");
    el.summary.textContent = "인증키를 설정하면 여행지가 표시됩니다.";
    [el.region, el.keyword, el.nearby, el.imageOnly].forEach((control) => { control.disabled = true; });
    el.form.querySelector("button[type=submit]").disabled = true;
    renderSetupGuide();
    return;
  }

  setStatus("관광정보 API 연결됨", "live");
  loadRegions();
  loadList({ reset: true });
}

init();
