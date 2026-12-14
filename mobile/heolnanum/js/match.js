/* 헌혈증 기부 매칭: 공개된(관리자가 승인한) 기부 요청 목록 + 필터/정렬 + 기부 약속 + 도움 요청 접수
   + 헌혈증 전달: 1:1 직접(요청자가 수락하면 받을 주소가 그 기부자에게만 보임) / 기관(장안대학교)으로 보내기
   (요청 목록·진행률은 로그인 없이도 보이고, 기부 약속·도움 요청은 로그인한 회원만 → db.js) */
var requests = [];      /* 공개된 요청 (got = 모든 회원의 약속 합계) */
var pledges = [];       /* 내 기부 약속 (shipping = 요청자가 알려준 받을 주소, 수락된 것만) */
var myRequests = [];    /* 내가 접수한 요청 */
var incoming = [];      /* 내 요청들에 들어온 약속 (shipping = 내가 알려준 주소) */
var me = null;          /* 로그인한 사용자 (없으면 null) */

var listEl = document.getElementById("request-list");
var pledgeListEl = document.getElementById("pledge-list");
var myReqListEl = document.getElementById("myreq-list");
var msgEl = document.getElementById("match-msg");
var reqGateEl = document.getElementById("req-gate");
var reqForm = document.getElementById("req-form");
var filterRegion = document.getElementById("filter-region");
var filterUrgency = document.getElementById("filter-urgency");
var filterSort = document.getElementById("filter-sort");

var dialog = document.getElementById("donate-dialog");
var donateForm = document.getElementById("donate-form");
var donateTitle = document.getElementById("donate-title");
var donateTarget = document.getElementById("donate-target");
var donateHow = document.getElementById("donate-how");
var donateError = document.getElementById("df-error");
var donateCount = document.getElementById("df-count");
var donateNick = document.getElementById("df-nick");
var donateMsg = document.getElementById("df-msg");
var donateBtn = donateForm.querySelector('button[type="submit"]');
var currentRequestId = null;   /* null 이면 기관 기부 */

var acceptDialog = document.getElementById("accept-dialog");
var acceptForm = document.getElementById("accept-form");
var acceptError = document.getElementById("af-error");
var shipDialog = document.getElementById("ship-dialog");
var shipForm = document.getElementById("ship-form");
var shipError = document.getElementById("sf-error");
var currentPledgeId = null;    /* 수락·보냄 대화상자가 다루는 약속 */

var LOGIN_LINK = '<a href="' + loginHref() + '">로그인</a>';
var LOADING_LI = '<li class="empty" style="display:block">불러오는 중…</li>';
var INST_MAX = 100;

/* 지역 select 채우기 */
var rfRegion = document.getElementById("rf-region");
REGIONS.forEach(function (r) {
  filterRegion.insertAdjacentHTML("beforeend", '<option value="' + r + '">' + r + "</option>");
  rfRegion.insertAdjacentHTML("beforeend", '<option value="' + r + '">' + r + "</option>");
});

/* 기관 주소 */
document.getElementById("inst-addr").innerHTML =
  "<strong>" + escapeHtml(INSTITUTION.name) + "</strong> " + escapeHtml(INSTITUTION.recipient) + "<br>(" +
  escapeHtml(INSTITUTION.zip) + ") " + escapeHtml(INSTITUTION.address);

function findRequest(id) {
  return requests.filter(function (r) { return r.id === id; })[0];
}
function findById(list, id) {
  return list.filter(function (x) { return x.id === id; })[0];
}
function remainOf(req) { return Math.max(0, req.need - req.got); }

function renderRequests() {
  var region = filterRegion.value;
  var urgency = filterUrgency.value;
  var sort = filterSort.value;

  var rows = requests.filter(function (r) {
    return (!region || r.region === region) && (!urgency || r.urgent === (urgency === "high"));
  });
  rows.sort(function (a, b) {
    if (sort === "recent") return b.posted.localeCompare(a.posted);
    if (sort === "remain") return remainOf(a) - remainOf(b);
    return (b.urgent - a.urgent) || b.posted.localeCompare(a.posted);
  });

  listEl.innerHTML = rows.length
    ? rows.map(function (r) { return requestCardHtml(r, "donate", me && me.id); }).join("")
    : '<div class="empty" style="grid-column:1/-1">' +
      (requests.length ? "조건에 맞는 요청이 없어요." : "아직 공개된 기부 요청이 없어요. 도움이 필요하다면 아래에서 요청을 남겨 주세요.") + "</div>";
}

function badgeHtml(p) {
  return '<span class="badge ' + (PLEDGE_BADGE[p.status] || "badge") + '">' + escapeHtml(pledgeStatusLabel(p)) + "</span>";
}
function btnHtml(attr, id, label, outline) {
  return '<button type="button" class="btn btn-small' + (outline ? " btn-outline" : "") + '" ' + attr + '="' + id + '">' + label + "</button>";
}
function addrBlockHtml(s) {
  return '<div class="addr-box addr-private"><div class="addr-label">받을 곳 · 나에게만 보여요</div>' +
    '<div class="addr-text"><strong>' + escapeHtml(s.recipient) + "</strong>" + (s.phone ? " · " + escapeHtml(s.phone) : "") +
    "<br>" + escapeHtml(s.address) + "</div></div>";
}

/* ── 내 기부 약속: 상태별로 다음에 할 일을 보여준다 ── */
function myPledgeHtml(p) {
  var title, detail = "", actions = "";
  if (p.method === "institution") {
    title = "기관 기부 · " + escapeHtml(INSTITUTION.name);
    detail = '<div class="sub">기부번호 <b class="code">' + pledgeCode(p) + "</b>" + (p.tracking ? " · 송장 " + escapeHtml(p.tracking) : "") + "</div>";
    if (p.status === "pledged") {
      detail += '<div class="addr-box"><div class="addr-label">보내실 곳 · 봉투에 기부번호를 적어 주세요</div>' +
        '<div class="addr-text">' + escapeHtml(institutionAddressText()) + "</div></div>";
      actions = btnHtml("data-ship", p.id, "보냈어요") + btnHtml("data-cancel", p.id, "약속 취소", true);
    }
  } else {
    var req = findRequest(p.reqId);
    title = escapeHtml(req ? req.alias : "공개가 끝난 요청");
    if (p.status === "pledged") detail = '<div class="sub">요청자가 수락하면 받을 주소가 여기에 나와요.</div>';
    if (p.status === "accepted" && p.shipping) detail = addrBlockHtml(p.shipping);
    if (p.status === "shipped") detail = '<div class="sub">요청자가 받으면 완료돼요.' + (p.tracking ? " · 송장 " + escapeHtml(p.tracking) : "") + "</div>";
    if (p.status === "declined") detail = '<div class="sub">요청자가 이번 약속은 받지 않기로 했어요. 다른 요청이나 기관 기부로 나눠 주세요.</div>';
    if (p.status === "accepted") actions = btnHtml("data-ship", p.id, "보냈어요");
    if (p.status === "pledged" || p.status === "accepted") actions += btnHtml("data-cancel", p.id, "약속 취소", true);
    if (p.status === "declined") actions = btnHtml("data-cancel", p.id, "목록에서 지우기", true);
  }
  return '<li><div class="grow"><strong>' + title + "</strong> · " + p.count + "장 " + badgeHtml(p) +
    '<div class="sub">' + escapeHtml(p.nick) + (p.msg ? " — " + escapeHtml(p.msg) : "") + " · " + escapeHtml(p.at) + "</div>" +
    detail + "</div>" + actions + "</li>";
}

function renderPledges() {
  if (!pledges.length) {
    pledgeListEl.innerHTML = '<li class="empty" style="display:block">' +
      (me ? "아직 기부 약속이 없어요. 위 목록이나 기관 기부로 나눠 보세요." : "로그인하면 내 기부 약속을 볼 수 있어요. " + LOGIN_LINK) + "</li>";
    return;
  }
  pledgeListEl.innerHTML = pledges.slice().reverse().map(myPledgeHtml).join("");
}

/* ── 내 요청에 들어온 약속: 수락(주소 알려주기) / 거절 / 받았어요 ── */
function incomingHtml(p) {
  var actions = "", detail = "";
  if (p.status === "pledged") actions = btnHtml("data-accept", p.id, "수락하고 주소 알려주기") + btnHtml("data-decline", p.id, "거절", true);
  if (p.status === "accepted") detail = '<div class="sub">주소를 보냈어요. 기부자가 보내면 알려 드려요.</div>';
  if (p.status === "shipped") {
    detail = '<div class="sub">기부자가 보냈어요' + (p.tracking ? " · 송장 " + escapeHtml(p.tracking) : "") + ". 받으면 눌러 주세요.</div>";
    actions = btnHtml("data-confirm", p.id, "받았어요");
  }
  return '<li><div class="grow"><strong>' + escapeHtml(p.nick) + "</strong> · " + p.count + "장 " + badgeHtml(p) +
    (p.msg ? '<div class="sub">“' + escapeHtml(p.msg) + "”</div>" : "") + detail + "</div>" + actions + "</li>";
}

var STATUS_BADGE = { pending: "badge-wait", approved: "badge-ok", rejected: "badge-no" };
function renderMyRequests() {
  if (!myRequests.length) {
    myReqListEl.innerHTML = '<li class="empty" style="display:block">' +
      (me ? "접수한 요청이 없어요." : "로그인하면 내가 접수한 요청을 볼 수 있어요. " + LOGIN_LINK) + "</li>";
    return;
  }
  myReqListEl.innerHTML = myRequests.slice().reverse().map(function (r) {
    var progress = r.status === "approved" ? " · " + Math.min(r.got, r.need) + "/" + r.need + "장 모임" : "";
    var mine = incoming.filter(function (p) { return p.reqId === r.id; });
    var inList = r.status !== "approved" ? "" :
      '<div class="incoming"><div class="incoming-title">받은 기부 약속 ' + mine.length + "건</div>" +
      (mine.length ? '<ul class="simple-list">' + mine.slice().reverse().map(incomingHtml).join("") + "</ul>"
                   : '<p class="sub">아직 들어온 약속이 없어요.</p>') + "</div>";
    return '<li><div class="grow"><strong>' + escapeHtml(r.alias) + "</strong> · " + escapeHtml(r.region) + " · " +
      escapeHtml(r.reason) + " · " + r.need + "장" + (r.urgent ? " · 긴급" : "") +
      '<div class="sub">' + escapeHtml(r.posted) + " 접수" + progress + (r.story ? " — " + escapeHtml(r.story) : "") + "</div></div>" +
      '<span class="badge ' + STATUS_BADGE[r.status] + '">' + REQUEST_STATUS[r.status] + "</span>" +
      '<button type="button" class="btn btn-outline btn-small" data-delreq="' + r.id + '">삭제</button>' + inList + "</li>";
  }).join("");
}

function renderAll() {
  renderRequests();
  renderPledges();
  renderMyRequests();
}

function showMsg(text) {
  msgEl.className = "form-msg";
  msgEl.textContent = text;
}

function setRequestFormEnabled(on) {
  reqForm.querySelectorAll("input, select, textarea, button").forEach(function (el) { el.disabled = !on; });
}

/* 주소는 '수락됨' 상태의 약속에만 붙어 있다 (보내고 받으면 지워짐) */
function attachShipping(list) {
  var ids = list.filter(function (p) { return p.status === "accepted" || p.status === "shipped"; })
    .map(function (p) { return p.id; });
  return dbShippingFor(ids).then(function (map) {
    list.forEach(function (p) { p.shipping = map[p.id] || null; });
  });
}

/* 공개 요청 목록(누구나) + 로그인했다면 내 약속·내 요청·들어온 약속까지 불러온다 (로그아웃하면 다시 호출해 비움) */
function loadAll() {
  requests = [];
  pledges = [];
  myRequests = [];
  incoming = [];
  me = null;
  reqGateEl.innerHTML = "";
  setRequestFormEnabled(false);

  var unavailable = authUnavailableMessage();
  if (unavailable) {
    reqGateEl.innerHTML = noticeHtml(unavailable);
    listEl.innerHTML = '<div class="empty" style="grid-column:1/-1">' + escapeHtml(unavailable) + "</div>";
    renderPledges();
    renderMyRequests();
    return;
  }
  listEl.innerHTML = '<div class="empty" style="grid-column:1/-1">불러오는 중…</div>';
  pledgeListEl.innerHTML = LOADING_LI;
  myReqListEl.innerHTML = LOADING_LI;

  Promise.all([dbListOpenRequests(), currentUser()]).then(function (res) {
    requests = res[0];
    var user = res[1];
    if (!user) {
      reqGateEl.innerHTML = loginNoticeHtml("도움 요청을 남기려면");
      return;
    }
    return Promise.all([dbListPledges(user.id), dbListMyRequests(user.id)]).then(function (mine) {
      var myPledges = mine[0];
      var reqs = mine[1];
      return dbListIncomingPledges(reqs.map(function (r) { return r.id; })).then(function (inc) {
        return Promise.all([attachShipping(myPledges), attachShipping(inc)]).then(function () {
          me = user;
          pledges = myPledges;
          myRequests = reqs;
          incoming = inc;
          setRequestFormEnabled(true);
        });
      });
    });
  }).catch(function (err) {
    reqGateEl.innerHTML = noticeHtml(dbErrorText(err));
    msgEl.className = "form-msg error";
    msgEl.textContent = dbErrorText(err);
  }).then(renderAll);
}

/* 로그인 안 했으면 안내하고 false */
function requireLogin(what) {
  if (me) return true;
  var unavailable = authUnavailableMessage();
  msgEl.className = "form-msg error";
  if (unavailable) msgEl.textContent = unavailable;
  else msgEl.innerHTML = what + "하려면 " + LOGIN_LINK + "이 필요해요.";
  showToast(what + "하려면 로그인이 필요해요");
  return false;
}

/* 기부 약속 대화상자: req 가 없으면 기관 기부 */
function openDonateDialog(req) {
  currentRequestId = req ? req.id : null;
  if (req) {
    var remain = remainOf(req);
    donateTitle.textContent = "헌혈증 기부하기";
    donateTarget.textContent = req.alias + " · " + req.region + " · " + remain + "장 남음";
    donateHow.textContent = "요청자가 수락하면 받을 주소가 '내 기부 약속'에 나에게만 보여요.";
    donateCount.max = remain;
  } else {
    donateTitle.textContent = "기관에 기부하기";
    donateTarget.textContent = institutionAddressText();
    donateHow.textContent = "약속하면 기부번호가 나와요. 봉투에 기부번호를 적어 위 주소로 보내 주세요.";
    donateCount.max = INST_MAX;
  }
  donateCount.value = 1;
  if (!donateNick.value) donateNick.value = ((me.user_metadata && me.user_metadata.nickname) || "").slice(0, 12);
  donateError.textContent = "";
  dialog.showModal();
}

/* ── 이벤트 ── */
[filterRegion, filterUrgency, filterSort].forEach(function (el) {
  el.addEventListener("change", renderRequests);
});

listEl.addEventListener("click", function (e) {
  var btn = e.target.closest("[data-donate]");
  if (!btn || !requireLogin("기부 약속을 남기")) return;
  openDonateDialog(findRequest(btn.getAttribute("data-donate")));
});

document.getElementById("inst-donate").addEventListener("click", function () {
  if (!requireLogin("기관 기부를 약속")) return;
  openDonateDialog(null);
});

document.getElementById("inst-copy").addEventListener("click", function () {
  var text = institutionAddressText();
  var done = function () { showToast("주소를 복사했어요"); };
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, function () { showToast(text); });
  else showToast(text);
});

document.getElementById("donate-cancel").addEventListener("click", function () { dialog.close(); });
[acceptDialog, shipDialog].forEach(function (d) {
  d.querySelector("[data-close]").addEventListener("click", function () { d.close(); });
});

donateForm.addEventListener("submit", function (e) {
  e.preventDefault();
  var req = currentRequestId ? findRequest(currentRequestId) : null;
  var max = req ? remainOf(req) : INST_MAX;
  var nick = donateNick.value.trim();
  var count = parseInt(donateCount.value, 10);
  if (!nick) { donateError.textContent = "닉네임을 입력해 주세요."; return; }
  if (!(count >= 1) || count > max) { donateError.textContent = "기부 장수는 1장 이상, " + max + "장 이하로 입력해 주세요."; return; }

  donateBtn.disabled = true;
  dbAddPledge({
    reqId: req ? req.id : null, method: req ? "direct" : "institution",
    nick: nick, count: count, msg: donateMsg.value.trim()
  }).then(function (p) {
    pledges.push(p);
    if (req) req.got += count;
    dialog.close();
    donateMsg.value = "";
    renderRequests();
    renderPledges();
    showMsg(req
      ? req.alias + "에게 " + count + "장 기부를 약속했어요. 요청자가 수락하면 '내 기부 약속'에 받을 주소가 나와요."
      : "기관 기부를 약속했어요. 봉투에 기부번호 " + pledgeCode(p) + "를 적어 보내 주세요.");
    document.getElementById("my-pledges").scrollIntoView({ behavior: "smooth", block: "start" });
  }).catch(function (err) {
    donateError.textContent = dbErrorText(err);
  }).then(function () {
    donateBtn.disabled = false;
  });
});

/* 내 기부 약속: 취소 / 보냈어요 */
pledgeListEl.addEventListener("click", function (e) {
  var ship = e.target.closest("[data-ship]");
  if (ship) {
    var sp = findById(pledges, ship.getAttribute("data-ship"));
    currentPledgeId = sp.id;
    document.getElementById("ship-target").textContent = sp.method === "institution"
      ? "기부번호 " + pledgeCode(sp) + " · " + sp.count + "장 → " + INSTITUTION.name
      : sp.count + "장 → " + ((findRequest(sp.reqId) || {}).alias || "요청자");
    document.getElementById("sf-tracking").value = "";
    shipError.textContent = "";
    shipDialog.showModal();
    return;
  }
  var btn = e.target.closest("[data-cancel]");
  if (!btn) return;
  var id = btn.getAttribute("data-cancel");
  var p = findById(pledges, id);
  if (p.status === "accepted" && !confirm("요청자가 이미 주소를 알려줬어요. 그래도 약속을 취소할까요? 받은 주소도 함께 지워져요.")) return;
  btn.disabled = true;
  dbDeletePledge(id).then(function () {
    var req = p.method === "direct" && p.status !== "declined" && findRequest(p.reqId);
    if (req) req.got = Math.max(0, req.got - p.count);
    pledges = pledges.filter(function (x) { return x.id !== id; });
    renderRequests();
    renderPledges();
  }).catch(function (err) {
    btn.disabled = false;
    showToast(dbErrorText(err));
  });
});

shipForm.addEventListener("submit", function (e) {
  e.preventDefault();
  var submit = shipForm.querySelector('button[type="submit"]');
  var tracking = document.getElementById("sf-tracking").value.trim();
  submit.disabled = true;
  dbShipPledge(currentPledgeId, tracking).then(function () {
    var p = findById(pledges, currentPledgeId);
    p.status = "shipped";
    p.tracking = tracking;
    shipDialog.close();
    renderPledges();
    showToast(p.method === "institution" ? "기관에서 받으면 수령 완료로 바뀌어요." : "요청자가 받으면 전달 완료로 바뀌어요.");
  }).catch(function (err) {
    shipError.textContent = dbErrorText(err);
  }).then(function () {
    submit.disabled = false;
  });
});

/* 내 요청에 들어온 약속: 수락 / 거절 / 받았어요, 요청 삭제 */
myReqListEl.addEventListener("click", function (e) {
  var acc = e.target.closest("[data-accept]");
  if (acc) {
    var ap = findById(incoming, acc.getAttribute("data-accept"));
    currentPledgeId = ap.id;
    document.getElementById("accept-target").textContent = ap.nick + "님 · " + ap.count + "장";
    acceptError.textContent = "";
    document.getElementById("af-agree").checked = false;
    acceptDialog.showModal();
    return;
  }
  var dec = e.target.closest("[data-decline]");
  if (dec) {
    if (!confirm("이 약속을 거절할까요? 기부자에게 거절됐다고 보여요.")) return;
    var dp = findById(incoming, dec.getAttribute("data-decline"));
    dec.disabled = true;
    dbDeclinePledge(dp.id).then(function () {
      dp.status = "declined";
      var mr = findById(myRequests, dp.reqId);
      if (mr) mr.got = Math.max(0, mr.got - dp.count);
      var pr = findRequest(dp.reqId);
      if (pr && pr !== mr) pr.got = Math.max(0, pr.got - dp.count);
      renderAll();
    }).catch(function (err) { dec.disabled = false; showToast(dbErrorText(err)); });
    return;
  }
  var con = e.target.closest("[data-confirm]");
  if (con) {
    var cp = findById(incoming, con.getAttribute("data-confirm"));
    con.disabled = true;
    dbConfirmPledge(cp.id).then(function () {
      cp.status = "received";
      cp.shipping = null;
      renderMyRequests();
      showToast("받은 걸 확인했어요. 알려주신 주소는 지웠어요.");
    }).catch(function (err) { con.disabled = false; showToast(dbErrorText(err)); });
    return;
  }

  var btn = e.target.closest("[data-delreq]");
  if (!btn || !confirm("이 요청을 삭제할까요? 받은 기부 약속도 함께 사라져요.")) return;
  var id = btn.getAttribute("data-delreq");
  btn.disabled = true;
  dbDeleteRequest(id).then(function () {
    myRequests = myRequests.filter(function (r) { return r.id !== id; });
    requests = requests.filter(function (r) { return r.id !== id; });
    incoming = incoming.filter(function (p) { return p.reqId !== id; });
    renderAll();
  }).catch(function (err) {
    btn.disabled = false;
    showToast(dbErrorText(err));
  });
});

acceptForm.addEventListener("submit", function (e) {
  e.preventDefault();
  var ship = {
    recipient: document.getElementById("af-name").value.trim(),
    phone: document.getElementById("af-phone").value.trim(),
    address: document.getElementById("af-addr").value.trim()
  };
  if (!ship.recipient) { acceptError.textContent = "받는 분을 입력해 주세요."; return; }
  if (ship.address.length < 5) { acceptError.textContent = "받을 주소를 자세히 입력해 주세요."; return; }
  if (!document.getElementById("af-agree").checked) { acceptError.textContent = "주소 공유에 동의해 주세요."; return; }

  var submit = acceptForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  dbAcceptPledge(currentPledgeId, ship).then(function () {
    var p = findById(incoming, currentPledgeId);
    p.status = "accepted";
    p.shipping = ship;
    acceptDialog.close();
    renderMyRequests();
    showToast("수락했어요. 주소는 이 기부자에게만 보여요.");
  }).catch(function (err) {
    acceptError.textContent = dbErrorText(err);
  }).then(function () {
    submit.disabled = false;
  });
});

reqForm.addEventListener("submit", function (e) {
  e.preventDefault();
  if (!me) return;
  var msg = document.getElementById("rf-msg");
  var alias = document.getElementById("rf-alias").value.trim();
  var need = parseInt(document.getElementById("rf-need").value, 10);
  msg.className = "form-msg error";
  if (!alias) { msg.textContent = "표시 이름을 입력해 주세요."; return; }
  if (!(need >= 1 && need <= 100)) { msg.textContent = "필요한 장수는 1~100 사이로 입력해 주세요."; return; }

  var submit = reqForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  dbAddRequest({
    alias: alias, need: need,
    region: rfRegion.value,
    reason: document.getElementById("rf-reason").value,
    urgent: document.getElementById("rf-urgent").value === "high",
    story: document.getElementById("rf-story").value.trim()
  }).then(function (r) {
    myRequests.push(r);
    reqForm.reset();
    renderMyRequests();
    msg.className = "form-msg";
    msg.textContent = "요청이 접수됐어요. 관리자 검수가 끝나면 목록에 공개돼요.";
  }).catch(function (err) {
    msg.className = "form-msg error";
    msg.textContent = dbErrorText(err);
  }).then(function () {
    submit.disabled = !me;
  });
});

document.addEventListener("hn:signout", loadAll);
loadAll();
