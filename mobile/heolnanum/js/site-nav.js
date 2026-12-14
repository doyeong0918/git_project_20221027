/* 사이트 이동 바: 헌혈나눔(메인)과 11·12·14주차 실습 사이트를 화면 가운데 아래에서 오갈 수 있게 해 준다.
   · 모든 사이트가 이 파일 하나를 불러 쓴다 (헌혈나눔: js/site-nav.js, 다른 사이트: /js/site-nav.js)
   · 다른 사이트의 CSS(Tailwind 등)와 섞이지 않도록 스타일을 직접 넣고 이름 앞에 hn-sitenav 를 붙였다
   · 사이트를 추가하려면 SITES 에 한 줄만 더하면 된다 */
(function () {
  if (document.getElementById("hn-sitenav")) return;

  var SITES = [
    { href: "/", label: "헌혈나눔", week: "메인", icon: "🩸" },
    { href: "/week11/11th/", label: "날씨", week: "11주차", icon: "🌤️" },
    { href: "/week11/11th_2/", label: "영화", week: "11주차", icon: "🎬" },
    { href: "/week12/", label: "경기버스", week: "12주차", icon: "🚌" },
    { href: "/week14/", label: "여행지", week: "14주차", icon: "🧳" }
  ];
  var KEY = "hn_sitenav_min";

  /* 지금 보고 있는 사이트: 가장 길게 맞는 주소 (/ 는 나머지 전부 = 헌혈나눔) */
  var path = location.pathname;
  var current = SITES[0];
  SITES.forEach(function (s) {
    if (s.href !== "/" && path.indexOf(s.href) === 0) current = s;
  });

  var css =
    "#hn-sitenav,#hn-sitenav *{box-sizing:border-box;margin:0;font-family:Pretendard,'Apple SD Gothic Neo','Malgun Gothic',system-ui,sans-serif;line-height:1.2;letter-spacing:0}" +
    "#hn-sitenav{position:fixed;left:50%;bottom:max(14px,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:2147483000;" +
      "display:flex;align-items:center;gap:4px;max-width:calc(100vw - 24px);padding:5px;border-radius:999px;" +
      "background:rgba(24,28,40,.92);box-shadow:0 10px 30px rgba(0,0,0,.28);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}" +
    "#hn-sitenav .hn-sitenav-list{display:flex;gap:2px;overflow-x:auto;scrollbar-width:none;list-style:none;padding:0}" +
    "#hn-sitenav .hn-sitenav-list::-webkit-scrollbar{display:none}" +
    "#hn-sitenav a{display:flex;flex-direction:column;align-items:center;justify-content:center;min-width:64px;padding:6px 12px;border-radius:999px;" +
      "color:#d5d9e3;text-decoration:none;white-space:nowrap;transition:background .15s,color .15s}" +
    "#hn-sitenav a:hover{background:rgba(255,255,255,.12);color:#fff}" +
    "#hn-sitenav a:focus-visible,#hn-sitenav button:focus-visible{outline:3px solid #ffb4be;outline-offset:1px}" +
    "#hn-sitenav a[aria-current=page]{background:#d7263d;color:#fff}" +
    "#hn-sitenav .hn-sitenav-label{font-size:13px;font-weight:800}" +
    "#hn-sitenav .hn-sitenav-week{font-size:10px;font-weight:600;opacity:.75;margin-top:2px}" +
    "#hn-sitenav button{flex:none;display:flex;align-items:center;justify-content:center;width:30px;height:30px;border:0;border-radius:50%;" +
      "background:transparent;color:#aab0be;font-size:16px;cursor:pointer}" +
    "#hn-sitenav button:hover{background:rgba(255,255,255,.12);color:#fff}" +
    "#hn-sitenav.hn-min .hn-sitenav-list{display:none}" +
    "#hn-sitenav.hn-min button{width:auto;height:auto;padding:8px 14px;border-radius:999px;font-size:13px;font-weight:800;color:#fff}" +
    "body.hn-sitenav-on{padding-bottom:84px}" +
    /* 12주차 사이트의 아래쪽 알림(#toast)이 바에 가리지 않게 */
    "body.hn-sitenav-on #toast.fixed{bottom:84px}" +
    /* 폰 화면: 아이콘을 숨겨 다섯 개가 한 줄에 다 들어가게 */
    "@media (max-width:560px){#hn-sitenav a{min-width:0;padding:6px 8px}#hn-sitenav .hn-sitenav-label{font-size:12px}" +
      "#hn-sitenav .hn-sitenav-icon{display:none}#hn-sitenav .hn-sitenav-week{font-size:9px}}" +
    "@media print{#hn-sitenav{display:none}body.hn-sitenav-on{padding-bottom:0}}";

  var style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  var nav = document.createElement("nav");
  nav.id = "hn-sitenav";
  nav.setAttribute("aria-label", "사이트 이동");
  nav.innerHTML =
    '<ul class="hn-sitenav-list">' + SITES.map(function (s) {
      return '<li><a href="' + s.href + '"' + (s === current ? ' aria-current="page"' : "") + ' title="' + s.week + " · " + s.label + '">' +
        '<span class="hn-sitenav-label"><span class="hn-sitenav-icon" aria-hidden="true">' + s.icon + " </span>" + s.label + "</span>" +
        '<span class="hn-sitenav-week">' + s.week + "</span></a></li>";
    }).join("") + "</ul>" +
    '<button type="button"></button>';
  var toggle = nav.querySelector("button");

  function setMin(min) {
    nav.classList.toggle("hn-min", min);
    document.body.classList.toggle("hn-sitenav-on", !min);
    toggle.textContent = min ? "☰ 사이트 이동" : "×";
    toggle.setAttribute("aria-label", min ? "사이트 이동 바 펼치기" : "사이트 이동 바 접기");
    toggle.setAttribute("aria-expanded", String(!min));
    try { sessionStorage.setItem(KEY, min ? "1" : ""); } catch (e) { /* 저장 못 해도 동작은 한다 */ }
  }
  toggle.addEventListener("click", function () { setMin(!nav.classList.contains("hn-min")); });

  var startMin = false;
  try { startMin = sessionStorage.getItem(KEY) === "1"; } catch (e) { /* 무시 */ }
  document.body.appendChild(nav);
  setMin(startMin);
})();
