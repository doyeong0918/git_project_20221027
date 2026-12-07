// 경기버스 실시간 — 클라이언트 (해시 라우팅 SPA)
// 모든 API 호출은 같은 서버의 /api/* 로만 보냅니다. (인증키는 서버에만 있음)

const $ = (sel, el = document) => el.querySelector(sel);
const app = $("#app");
const REFRESH_SEC = 30;

/* ───────────────────────── 유틸 ───────────────────────── */

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const str = (v) => (v == null ? "" : String(v).trim());
const num = (v) => {
  if (v == null || String(v).trim() === "") return null; // API는 정보 없음을 ""로 보냄
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

async function api(path, params = {}) {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`/api/${path}${qs ? `?${qs}` : ""}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `요청 실패 (HTTP ${res.status})`);
  return data;
}

function toast(msg) {
  const el = $("#toast");
  $("p", el).textContent = msg;
  el.classList.remove("opacity-0");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.add("opacity-0"), 2200);
}

const store = {
  get(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  },
};

/* ───────────────────────── 코드 표 ───────────────────────── */

// 노선 유형별 색상 (Tailwind가 인식하도록 클래스는 문자열 그대로 작성)
const ROUTE_TYPES = {
  11: ["직행좌석", "bg-red-500"],
  12: ["좌석", "bg-sky-600"],
  13: ["일반", "bg-emerald-500"],
  14: ["광역급행", "bg-red-700"],
  15: ["따복", "bg-violet-500"],
  16: ["경기순환", "bg-orange-500"],
  21: ["농어촌직행", "bg-red-400"],
  22: ["농어촌좌석", "bg-sky-500"],
  23: ["농어촌", "bg-emerald-600"],
  30: ["마을", "bg-amber-500"],
  41: ["고속", "bg-indigo-600"],
  42: ["시외좌석", "bg-indigo-500"],
  43: ["시외일반", "bg-indigo-400"],
  51: ["공항리무진", "bg-slate-700"],
  52: ["공항좌석", "bg-slate-600"],
  53: ["공항일반", "bg-slate-500"],
};
const routeType = (cd) => ROUTE_TYPES[num(cd)] ?? ["버스", "bg-slate-500"];
// 좌석형 노선만 빈자리 수가 의미 있음 (일반버스는 0으로 내려옴)
const isSeatRoute = (cd) => [11, 12, 14, 21, 22, 41, 42, 51, 52].includes(num(cd));

const CROWDED = {
  1: ["여유", "text-emerald-600 bg-emerald-50"],
  2: ["보통", "text-sky-700 bg-sky-50"],
  3: ["혼잡", "text-orange-600 bg-orange-50"],
  4: ["매우혼잡", "text-red-600 bg-red-50"],
};

/* ───────────────────────── 즐겨찾기 / 최근 검색 ───────────────────────── */

const favs = {
  all: () => store.get("favs", []),
  has: (type, id) => favs.all().some((f) => f.type === type && f.id === id),
  toggle(item) {
    let list = favs.all();
    if (favs.has(item.type, item.id)) {
      list = list.filter((f) => !(f.type === item.type && f.id === item.id));
      toast("즐겨찾기에서 삭제했어요");
    } else {
      list.unshift(item);
      toast("즐겨찾기에 추가했어요");
    }
    store.set("favs", list.slice(0, 30));
  },
};

function addRecent(mode, keyword) {
  const list = store.get("recent", []).filter((r) => !(r.mode === mode && r.keyword === keyword));
  list.unshift({ mode, keyword });
  store.set("recent", list.slice(0, 8));
}

/* ───────────────────────── 공통 UI 조각 ───────────────────────── */

const card = (inner, extra = "") => `<section class="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 ${extra}">${inner}</section>`;

const sectionTitle = (text, right = "") =>
  `<div class="mb-2 mt-6 flex items-center justify-between px-1"><h2 class="text-sm font-bold text-slate-500">${text}</h2>${right}</div>`;

const loading = (text = "불러오는 중…") => `
  <div class="flex flex-col items-center gap-3 py-16 text-slate-400">
    <div class="size-8 animate-spin rounded-full border-4 border-slate-200 border-t-brand-500"></div>
    <p class="text-sm">${esc(text)}</p>
  </div>`;

const empty = (text, icon = "🔍") => `
  <div class="flex flex-col items-center gap-2 py-14 text-center text-slate-400">
    <span class="text-4xl">${icon}</span>
    <p class="text-sm">${esc(text)}</p>
  </div>`;

const errorBox = (msg) => `
  <div class="rounded-2xl bg-red-50 p-4 text-sm text-red-700 ring-1 ring-red-200">
    <p class="font-semibold">불러오지 못했어요</p>
    <p class="mt-1 break-keep">${esc(msg)}</p>
  </div>`;

const routeBadge = (cd, name, size = "text-sm") => {
  const [label, color] = routeType(cd);
  return `<span class="inline-flex shrink-0 items-center rounded-md ${color} px-2 py-0.5 ${size} font-bold text-white" title="${esc(label)}">${esc(name)}</span>`;
};

const starIcon = (on) =>
  `<svg class="size-6 ${on ? "fill-amber-400 text-amber-400" : "fill-none text-slate-300"}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linejoin="round" d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/></svg>`;

/* ───────────────────────── 자동 새로고침 ───────────────────────── */

const refresher = {
  timer: null,
  left: 0,
  start(fn) {
    this.stop();
    this.left = REFRESH_SEC;
    this.timer = setInterval(() => {
      this.left -= 1;
      const el = $("#countdown");
      if (el) el.textContent = `${this.left}초 후 갱신`;
      if (this.left <= 0) {
        this.left = REFRESH_SEC;
        if (document.visibilityState === "visible") fn();
      }
    }, 1000);
  },
  stop() {
    clearInterval(this.timer);
    this.timer = null;
  },
};

const refreshBar = () => `
  <div class="flex items-center gap-2 text-xs text-slate-400">
    <span id="countdown">${REFRESH_SEC}초 후 갱신</span>
    <button id="refreshBtn" type="button" class="grid size-8 place-items-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200" title="새로고침">
      <svg class="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>
    </button>
  </div>`;

/* ───────────────────────── 검색 폼 ───────────────────────── */

let mode = store.get("mode", "station");
const searchInput = $("#searchInput");

function setMode(m) {
  mode = m;
  store.set("mode", m);
  document.querySelectorAll(".mode-btn").forEach((b) => {
    const on = b.dataset.mode === m;
    b.classList.toggle("bg-white", on);
    b.classList.toggle("text-brand-600", on);
    b.classList.toggle("text-white", !on);
    b.setAttribute("aria-selected", on);
  });
  searchInput.placeholder = m === "station" ? "정류소명 또는 정류소 번호 (예: 수원역)" : "버스 번호 (예: 7770)";
}

document.querySelectorAll(".mode-btn").forEach((b) =>
  b.addEventListener("click", () => {
    setMode(b.dataset.mode);
    searchInput.focus();
  }),
);

$("#searchForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const kw = searchInput.value.trim();
  if (!kw) return searchInput.focus();
  searchInput.blur();
  location.hash = `#/search/${mode}/${encodeURIComponent(kw)}`;
});

/* ───────────────────────── 화면: 홈 ───────────────────────── */

function renderHome() {
  const list = favs.all();
  const recent = store.get("recent", []);

  const favHtml = list.length
    ? `<ul class="divide-y divide-slate-100">${list
        .map((f) =>
          f.type === "station"
            ? `<li><a href="#/station/${esc(f.id)}?name=${encodeURIComponent(f.name)}&no=${encodeURIComponent(f.no || "")}" class="flex items-center gap-3 py-3">
                 <span class="grid size-9 place-items-center rounded-full bg-brand-50 text-brand-600">🚏</span>
                 <span class="min-w-0 flex-1"><span class="block truncate font-semibold">${esc(f.name)}</span>
                 <span class="text-xs text-slate-400">${esc(f.no || "번호 없음")}</span></span>
                 <span class="text-slate-300">›</span></a></li>`
            : `<li><a href="#/route/${esc(f.id)}" class="flex items-center gap-3 py-3">
                 ${routeBadge(f.typeCd, f.name)}
                 <span class="min-w-0 flex-1 truncate text-sm text-slate-500">${esc(f.region || "")}</span>
                 <span class="text-slate-300">›</span></a></li>`,
        )
        .join("")}</ul>`
    : `<p class="py-6 text-center text-sm text-slate-400">정류소나 노선 화면에서 ☆ 를 눌러 추가하세요.</p>`;

  const recentHtml = recent.length
    ? `<div class="flex flex-wrap gap-2">${recent
        .map(
          (r) =>
            `<a href="#/search/${r.mode}/${encodeURIComponent(r.keyword)}" class="rounded-full bg-white px-3 py-1.5 text-sm shadow-sm ring-1 ring-slate-200 hover:bg-slate-50">
               <span class="mr-1 text-xs text-slate-400">${r.mode === "station" ? "정류소" : "버스"}</span>${esc(r.keyword)}</a>`,
        )
        .join("")}</div>`
    : "";

  app.innerHTML = `
    <button id="nearbyBtn" type="button" class="flex w-full items-center gap-3 rounded-2xl bg-white p-4 text-left shadow-sm ring-1 ring-slate-200/70 hover:bg-brand-50">
      <span class="grid size-11 place-items-center rounded-xl bg-brand-500 text-xl text-white">📍</span>
      <span class="flex-1"><span class="block font-bold">내 주변 정류소</span>
      <span class="text-sm text-slate-500">현재 위치 기준 가까운 정류소를 찾아요</span></span>
      <span class="text-slate-300">›</span>
    </button>
    ${sectionTitle("즐겨찾기")}
    ${card(favHtml, "py-1")}
    ${recent.length ? sectionTitle("최근 검색", `<button id="clearRecent" class="text-xs text-slate-400 hover:text-slate-600">지우기</button>`) + recentHtml : ""}
  `;

  $("#nearbyBtn").addEventListener("click", () => (location.hash = "#/nearby"));
  $("#clearRecent")?.addEventListener("click", () => {
    store.set("recent", []);
    renderHome();
  });
}

/* ───────────────────────── 화면: 검색 결과 ───────────────────────── */

const stationRow = (s) => {
  const no = str(s.mobileNo);
  const dist = num(s.distance);
  return `<li><a href="#/station/${esc(s.stationId)}?name=${encodeURIComponent(str(s.stationName))}&no=${encodeURIComponent(no)}" class="flex items-center gap-3 px-1 py-3 hover:bg-slate-50">
    <span class="grid size-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-600">🚏</span>
    <span class="min-w-0 flex-1">
      <span class="block truncate font-semibold">${esc(s.stationName)}</span>
      <span class="text-xs text-slate-400">${esc(no || "번호 없음")} · ${esc(s.regionName || "")}${str(s.centerYn) === "Y" ? " · 중앙차로" : ""}</span>
    </span>
    ${dist != null ? `<span class="shrink-0 text-sm font-semibold text-brand-600">${dist}m</span>` : `<span class="text-slate-300">›</span>`}
  </a></li>`;
};

async function renderSearch(m, keyword) {
  setMode(m);
  searchInput.value = keyword;
  addRecent(m, keyword);
  app.innerHTML = loading("검색 중…");

  try {
    if (m === "station") {
      const { items } = await api("stations", { keyword });
      app.innerHTML =
        sectionTitle(`정류소 검색 결과 <span class="text-brand-600">${items.length}</span>`) +
        (items.length ? card(`<ul class="divide-y divide-slate-100">${items.map(stationRow).join("")}</ul>`, "py-1") : empty("검색 결과가 없어요."));
    } else {
      const { items } = await api("routes", { keyword });
      app.innerHTML =
        sectionTitle(`버스 검색 결과 <span class="text-brand-600">${items.length}</span>`) +
        (items.length
          ? card(
              `<ul class="divide-y divide-slate-100">${items
                .map(
                  (r) => `<li><a href="#/route/${esc(r.routeId)}" class="flex items-center gap-3 px-1 py-3 hover:bg-slate-50">
                    ${routeBadge(r.routeTypeCd, r.routeName, "text-base")}
                    <span class="min-w-0 flex-1 text-sm">
                      <span class="block truncate text-slate-700">${r.startStationName ? `${esc(r.startStationName)} ↔ ${esc(r.endStationName || "")}` : esc(routeType(r.routeTypeCd)[0])}</span>
                      <span class="text-xs text-slate-400">${esc(r.regionName || "")}${r.adminName ? ` · ${esc(r.adminName)}` : ""}</span>
                    </span>
                    <span class="text-slate-300">›</span></a></li>`,
                )
                .join("")}</ul>`,
              "py-1",
            )
          : empty("검색 결과가 없어요.", "🚌"));
    }
  } catch (err) {
    app.innerHTML = errorBox(err.message);
  }
}

/* ───────────────────────── 화면: 내 주변 ───────────────────────── */

function renderNearby() {
  app.innerHTML = loading("현재 위치를 확인하는 중…");
  if (!navigator.geolocation) {
    app.innerHTML = errorBox("이 브라우저는 위치 정보를 지원하지 않아요.");
    return;
  }
  navigator.geolocation.getCurrentPosition(
    async ({ coords }) => {
      app.innerHTML = loading("주변 정류소를 찾는 중…");
      try {
        const { items } = await api("stations/nearby", { x: coords.longitude.toFixed(7), y: coords.latitude.toFixed(7) });
        items.sort((a, b) => (num(a.distance) ?? 1e9) - (num(b.distance) ?? 1e9));
        app.innerHTML =
          sectionTitle(`내 주변 정류소 <span class="text-brand-600">${items.length}</span>`) +
          (items.length
            ? card(`<ul class="divide-y divide-slate-100">${items.map(stationRow).join("")}</ul>`, "py-1")
            : empty("반경 내 경기도 정류소가 없어요.", "📍"));
      } catch (err) {
        app.innerHTML = errorBox(err.message);
      }
    },
    (err) => {
      app.innerHTML = errorBox(
        err.code === 1 ? "위치 권한이 거부됐어요. 브라우저 설정에서 위치 접근을 허용해 주세요." : "현재 위치를 가져오지 못했어요.",
      );
    },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
  );
}

/* ───────────────────────── 화면: 정류소 도착정보 ───────────────────────── */

function arrivalText(min, loc, flag) {
  const m = num(min);
  if (m == null) return str(flag) === "WAIT" ? `<span class="text-slate-500">회차지 대기</span>` : `<span class="text-slate-400">도착 정보 없음</span>`;
  const head = m <= 1 ? `<span class="text-red-500">곧 도착</span>` : `<span class="text-brand-600">${m}분</span>`;
  const l = num(loc);
  return `${head}${l != null ? ` <span class="text-xs font-normal text-slate-400">${l}번째 전</span>` : ""}`;
}

function busMeta(seat, crowded, low, typeCd) {
  const parts = [];
  const s = isSeatRoute(typeCd) ? num(seat) : null;
  if (s != null && s >= 0) parts.push(`<span class="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">빈자리 ${s}</span>`);
  const c = CROWDED[num(crowded)];
  if (c) parts.push(`<span class="rounded px-1.5 py-0.5 ${c[1]}">${c[0]}</span>`);
  if (num(low) === 1) parts.push(`<span class="rounded bg-blue-50 px-1.5 py-0.5 text-blue-600">저상</span>`);
  return parts.length ? `<span class="flex flex-wrap gap-1 text-[11px] font-medium">${parts.join("")}</span>` : "";
}

async function renderStation(stationId, params) {
  const name = params.get("name") || "정류소";
  const no = params.get("no") || "";
  const favItem = { type: "station", id: stationId, name, no };

  app.innerHTML = `
    ${card(`
      <div class="flex items-start gap-3">
        <div class="min-w-0 flex-1">
          <p class="text-xs font-medium text-brand-600">정류소${no ? ` · ${esc(no)}` : ""}</p>
          <h1 class="mt-0.5 text-xl font-bold break-keep">${esc(name)}</h1>
        </div>
        <button id="favBtn" type="button" class="-m-1 p-1" aria-label="즐겨찾기">${starIcon(favs.has("station", stationId))}</button>
      </div>
      <div class="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
        <p id="updatedAt" class="text-xs text-slate-400"></p>
        ${refreshBar()}
      </div>`)}
    <div id="arrivals" class="mt-4">${loading("도착 정보를 불러오는 중…")}</div>`;

  $("#favBtn").addEventListener("click", (e) => {
    favs.toggle(favItem);
    e.currentTarget.innerHTML = starIcon(favs.has("station", stationId));
  });

  // 경유 노선 목록은 한 번만 불러와 도착정보 없는 노선도 표시합니다.
  const viaPromise = api("stations/routes", { stationId })
    .then((d) => d.items)
    .catch(() => []);

  async function load() {
    const box = $("#arrivals");
    if (!box) return;
    try {
      const [{ items: arrivals }, via] = await Promise.all([api("arrivals", { stationId }), viaPromise]);
      if (!$("#arrivals")) return; // 다른 화면으로 이동함

      const byRoute = new Map();
      for (const v of via) byRoute.set(str(v.routeId), { ...v });
      for (const a of arrivals) byRoute.set(str(a.routeId), { ...byRoute.get(str(a.routeId)), ...a, hasArrival: true });

      const rows = [...byRoute.values()].sort((a, b) => {
        const ta = num(a.predictTime1) ?? 999;
        const tb = num(b.predictTime1) ?? 999;
        return ta - tb || str(a.routeName).localeCompare(str(b.routeName), "ko", { numeric: true });
      });

      box.innerHTML = rows.length
        ? card(
            `<ul class="divide-y divide-slate-100">${rows
              .map(
                (r) => `<li>
              <a href="#/route/${esc(r.routeId)}?focus=${esc(stationId)}" class="flex gap-3 px-1 py-3.5 hover:bg-slate-50">
                <div class="w-24 shrink-0">
                  ${routeBadge(r.routeTypeCd, r.routeName || r.routeId)}
                  <p class="mt-1 truncate text-[11px] text-slate-400">${r.routeDestName ? `${esc(r.routeDestName)} 방면` : ""}</p>
                </div>
                <div class="min-w-0 flex-1 space-y-1.5">
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-1 font-bold">${arrivalText(r.predictTime1, r.locationNo1, r.flag)} ${busMeta(r.remainSeatCnt1, r.crowded1, r.lowPlate1, r.routeTypeCd)}</div>
                  ${r.stationNm1 ? `<p class="truncate text-[11px] text-slate-400">현재 ${esc(r.stationNm1)}</p>` : ""}
                  ${num(r.predictTime2) != null ? `<div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-slate-500"><span class="text-[11px] font-normal text-slate-400">다음</span> ${arrivalText(r.predictTime2, r.locationNo2)} ${busMeta(r.remainSeatCnt2, r.crowded2, r.lowPlate2, r.routeTypeCd)}</div>` : ""}
                </div>
              </a></li>`,
              )
              .join("")}</ul>`,
            "py-1",
          )
        : empty("이 정류소에 도착 예정인 버스가 없어요.", "🚏");

      $("#updatedAt").textContent = `${new Date().toLocaleTimeString("ko-KR")} 기준`;
    } catch (err) {
      box.innerHTML = errorBox(err.message);
    }
  }

  $("#refreshBtn").addEventListener("click", () => {
    refresher.left = REFRESH_SEC;
    load();
  });
  await load();
  refresher.start(load);
}

/* ───────────────────────── 화면: 노선 + 실시간 위치 ───────────────────────── */

async function renderRoute(routeId, params) {
  const focus = params.get("focus") || "";
  app.innerHTML = loading("노선 정보를 불러오는 중…");

  let info, stations;
  try {
    [{ item: info }, { items: stations }] = await Promise.all([api("routes/info", { routeId }), api("routes/stations", { routeId })]);
  } catch (err) {
    app.innerHTML = errorBox(err.message);
    return;
  }
  info ??= {};
  stations.sort((a, b) => num(a.stationSeq) - num(b.stationSeq));

  const name = str(info.routeName) || routeId;
  const [typeLabel, typeColor] = routeType(info.routeTypeCd);
  const favItem = { type: "route", id: routeId, name, typeCd: info.routeTypeCd, region: str(info.regionName) };
  const time = (a, b) => (a || b ? `${esc(a || "-")} ~ ${esc(b || "-")}` : "-");
  const interval = info.peekAlloc || info.nPeekAlloc ? `출퇴근 ${esc(info.peekAlloc ?? "-")}분 / 평시 ${esc(info.nPeekAlloc ?? "-")}분` : "-";

  app.innerHTML = `
    <section class="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
      <div class="${typeColor} px-4 py-4 text-white">
        <div class="flex items-start gap-3">
          <div class="min-w-0 flex-1">
            <p class="text-xs font-medium opacity-90">${esc(typeLabel)} · ${esc(info.regionName || "")}</p>
            <h1 class="text-2xl font-extrabold">${esc(name)}</h1>
            <p class="mt-1 text-sm break-keep opacity-95">${esc(info.startStationName || "?")} ↔ ${esc(info.endStationName || "?")}</p>
          </div>
          <button id="favBtn" type="button" class="-m-1 rounded-full bg-white/90 p-1.5" aria-label="즐겨찾기">${starIcon(favs.has("route", routeId))}</button>
        </div>
      </div>
      <dl class="grid grid-cols-2 gap-x-4 gap-y-2 p-4 text-sm">
        <div><dt class="text-xs text-slate-400">기점 첫차~막차</dt><dd class="font-medium">${time(info.upFirstTime, info.upLastTime)}</dd></div>
        <div><dt class="text-xs text-slate-400">종점 첫차~막차</dt><dd class="font-medium">${time(info.downFirstTime, info.downLastTime)}</dd></div>
        <div class="col-span-2"><dt class="text-xs text-slate-400">배차 간격</dt><dd class="font-medium">${interval}</dd></div>
        ${info.companyName ? `<div class="col-span-2"><dt class="text-xs text-slate-400">운수사</dt><dd class="font-medium">${esc(info.companyName)}${info.companyTel ? ` · ${esc(info.companyTel)}` : ""}</dd></div>` : ""}
      </dl>
      <div class="flex items-center justify-between border-t border-slate-100 px-4 py-3">
        <p class="text-sm"><span class="text-slate-400">운행 중</span> <b id="busCount" class="text-brand-600">-</b><b class="text-brand-600">대</b></p>
        ${refreshBar()}
      </div>
    </section>
    ${sectionTitle(`경유 정류소 <span class="text-brand-600">${stations.length}</span>`)}
    <section class="rounded-2xl bg-white py-2 shadow-sm ring-1 ring-slate-200/70">
      <ol id="stationList" class="relative">
        ${stations
          .map((s, i) => {
            const isFocus = str(s.stationId) === focus;
            const turn = str(s.turnYn) === "Y";
            return `<li data-seq="${esc(s.stationSeq)}" class="relative flex items-stretch ${isFocus ? "bg-amber-50" : ""}">
              <div class="relative w-14 shrink-0">
                <span class="absolute left-1/2 w-1 -translate-x-1/2 ${typeColor} opacity-30 ${i === 0 ? "top-1/2" : "top-0"} ${i === stations.length - 1 ? "bottom-1/2" : "bottom-0"}"></span>
                <span class="absolute top-1/2 left-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white ${turn ? "bg-slate-800" : typeColor} shadow"></span>
                <span class="bus-slot absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"></span>
              </div>
              <a href="#/station/${esc(s.stationId)}?name=${encodeURIComponent(str(s.stationName))}&no=${encodeURIComponent(str(s.mobileNo))}" class="min-w-0 flex-1 border-b border-slate-100 py-3 pr-4">
                <p class="truncate ${isFocus ? "font-bold text-amber-700" : "font-medium"}">${esc(s.stationName)}${turn ? ` <span class="ml-1 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-white">회차</span>` : ""}</p>
                <p class="text-xs text-slate-400">${esc(str(s.mobileNo) || "번호 없음")}<span class="bus-info"></span></p>
              </a>
            </li>`;
          })
          .join("")}
      </ol>
    </section>`;

  $("#favBtn").addEventListener("click", (e) => {
    favs.toggle(favItem);
    e.currentTarget.innerHTML = starIcon(favs.has("route", routeId));
  });

  const focusEl = $(`#stationList li.bg-amber-50`);
  if (focusEl) focusEl.scrollIntoView({ block: "center" });

  async function loadBuses() {
    const list = $("#stationList");
    if (!list) return;
    try {
      const { items } = await api("locations", { routeId });
      if (!$("#stationList")) return;
      list.querySelectorAll(".bus-slot").forEach((el) => (el.innerHTML = ""));
      list.querySelectorAll(".bus-info").forEach((el) => (el.innerHTML = ""));
      for (const b of items) {
        const li = list.querySelector(`li[data-seq="${CSS.escape(str(b.stationSeq))}"]`);
        if (!li) continue;
        $(".bus-slot", li).innerHTML = `<span class="grid size-7 place-items-center rounded-full bg-brand-600 text-sm shadow-md ring-2 ring-white" title="${esc(b.plateNo)}">🚌</span>`;
        const seat = isSeatRoute(b.routeTypeCd) ? num(b.remainSeatCnt) : null;
        const c = CROWDED[num(b.crowded)];
        // 같은 정류소에 버스가 여러 대면 이어서 표시합니다.
        $(".bus-info", li).innerHTML +=
          ` · <span class="font-semibold text-brand-600">${esc(str(b.plateNo).slice(-4))}</span>` +
          (seat != null && seat >= 0 ? ` · 빈자리 ${seat}` : "") +
          (c ? ` · ${c[0]}` : "") +
          (num(b.lowPlate) === 1 ? " · 저상" : "") +
          (num(b.endBus) === 1 ? ` · <span class="font-semibold text-red-500">막차</span>` : "");
      }
      $("#busCount").textContent = items.length;
    } catch (err) {
      $("#busCount").textContent = "?";
      toast(err.message);
    }
  }

  $("#refreshBtn").addEventListener("click", () => {
    refresher.left = REFRESH_SEC;
    loadBuses();
  });
  await loadBuses();
  refresher.start(loadBuses);
}

/* ───────────────────────── 라우터 ───────────────────────── */

function router() {
  refresher.stop();
  const raw = location.hash.slice(1) || "/";
  const [path, query = ""] = raw.split("?");
  const params = new URLSearchParams(query);
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  window.scrollTo(0, 0);

  if (parts[0] === "search" && (parts[1] === "station" || parts[1] === "route") && parts[2]) return renderSearch(parts[1], parts[2]);
  if (parts[0] === "station" && /^\d+$/.test(parts[1] || "")) return renderStation(parts[1], params);
  if (parts[0] === "route" && /^\d+$/.test(parts[1] || "")) return renderRoute(parts[1], params);
  if (parts[0] === "nearby") return renderNearby();
  searchInput.value = "";
  renderHome();
}

/* ───────────────────────── API 키 상태 ───────────────────────── */

$("#keyStatusBtn").addEventListener("click", async () => {
  const dlg = $("#statusDialog");
  const ul = $("#statusList");
  ul.innerHTML = `<li class="text-slate-400">확인 중…</li>`;
  dlg.showModal();
  try {
    const status = await api("status");
    ul.innerHTML = Object.values(status)
      .map(
        (s) => `<li class="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
          <span>${esc(s.name)}</span>
          <span class="font-semibold ${s.configured ? "text-emerald-600" : "text-red-500"}">${s.configured ? "설정됨" : "미설정"}</span></li>`,
      )
      .join("");
  } catch (err) {
    ul.innerHTML = `<li class="text-red-500">${esc(err.message)}</li>`;
  }
});

setMode(mode);
window.addEventListener("hashchange", router);
router();
