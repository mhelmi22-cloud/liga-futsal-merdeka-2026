const STORAGE_CHECKED = "mypa_checked_v1";
const STORAGE_CUSTOM_TASKS = "mypa_custom_tasks_v1";
const STORAGE_NOTES = "mypa_notes_v1";
const STORAGE_FIN_RECORDS = "mypa_fin_records_v1";

const state = {
  data: null,
  activeView: "Dashboard",
  activeBusiness: null,
  priorityFilter: "overdue",
  showAllTasks: false,
  finMode: "perniagaan",
  schedMode: "jadual",
  selectedCalDate: null,
  searchQuery: "",
  checked: loadJson(STORAGE_CHECKED, {}),
  customTasks: loadJson(STORAGE_CUSTOM_TASKS, []),
  notes: loadJson(STORAGE_NOTES, []),
  finRecords: loadJson(STORAGE_FIN_RECORDS, [])
};

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore storage quota errors
  }
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getMytParts() {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  const isoDate = fmt.format(now);
  const full = new Intl.DateTimeFormat("ms-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(now);
  return { isoDate, formattedDate: full + " (MYT)" };
}

function getAllTasks() {
  const base = state.data?.checklist || [];
  return [...state.customTasks, ...base];
}

function diffDaysFromToday(dueIso) {
  if (!dueIso) return null;
  const { isoDate } = getMytParts();
  const a = new Date(isoDate + "T00:00:00+08:00").getTime();
  const b = new Date(dueIso + "T00:00:00+08:00").getTime();
  return Math.round((b - a) / 86400000);
}

function getCountdownBadge(item, isDone) {
  if (isDone) return { text: "Selesai", cls: "done" };
  const diff = diffDaysFromToday(item.dueDate);
  if (diff === null) return { text: item.badge || "Tugasan", cls: "group" };
  if (diff < 0) return { text: diff === -1 ? "Lewat 1 hari" : "Lewat " + Math.abs(diff) + " hari", cls: "overdue" };
  if (diff === 0) return { text: "Hari Ini", cls: "today" };
  if (diff === 1) return { text: "Esok", cls: "today" };
  if (diff <= 7) return { text: "Dalam " + diff + " hari", cls: "soon" };
  return { text: item.badge || ("Dalam " + diff + " hari"), cls: "group" };
}

function classifyTask(item) {
  const done = !!state.checked[item.id];
  if (done) return "done";
  const diff = diffDaysFromToday(item.dueDate);
  if (diff !== null && diff < 0) return "overdue";
  if (diff === 0 || item.urgency === "Segera") return "today";
  if (diff !== null && diff <= 7) return "week";
  return "later";
}

function weatherCodeToIcon(code) {
  if (code === 0) return "☀️";
  if (code <= 2) return "⛅";
  if (code <= 3) return "☁️";
  if (code <= 48) return "🌫️";
  if (code <= 67) return "🌧️";
  if (code <= 82) return "🌦️";
  return "⛈️";
}

function rainStatusText(prob) {
  if (prob < 30) return "Kering";
  if (prob < 60) return "Berisiko lembap";
  return "Kemungkinan hujan";
}

async function renderWeather(data) {
  const setting = data.meta.weatherSetting || { label: "KRTU · 5–7 ptg", hours: [17, 18, 19] };
  const coords = data.meta.weatherCoords || { lat: 3.1289, lon: 101.5514 };
  const cityEl = document.getElementById("weatherCity");
  const tempEl = document.getElementById("weatherTemp");
  const rainEl = document.getElementById("weatherRain");
  const statusEl = document.getElementById("weatherStatus");
  const iconEl = document.getElementById("weatherIcon");
  cityEl.textContent = setting.label;

  const { isoDate } = getMytParts();
  const applyFallback = () => {
    const fb = data.meta.weatherFallback;
    if (fb && fb.date === isoDate) {
      tempEl.textContent = fb.tempC + "°C";
      rainEl.textContent = "Hujan " + fb.precipitationProbability + "%";
      statusEl.textContent = fb.condition || rainStatusText(fb.precipitationProbability);
      iconEl.textContent = weatherCodeToIcon(fb.weatherCode ?? 51);
    } else {
      tempEl.textContent = "—";
      rainEl.textContent = "Ramalan tidak tersedia";
      statusEl.textContent = "";
    }
  };

  applyFallback();
  try {
    const url = "https://api.open-meteo.com/v1/forecast?latitude=" + coords.lat +
      "&longitude=" + coords.lon +
      "&hourly=temperature_2m,precipitation_probability,weather_code&timezone=Asia%2FKuala_Lumpur&forecast_days=1";
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6500);
    const res = await fetch(url, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error("weather fetch failed");
    const w = await res.json();
    const times = w.hourly?.time || [];
    const temps = w.hourly?.temperature_2m || [];
    const probs = w.hourly?.precipitation_probability || [];
    const codes = w.hourly?.weather_code || [];
    const targetHours = setting.hours || [17, 18, 19];
    const picked = [];
    for (let i = 0; i < times.length; i++) {
      const hr = Number(times[i].slice(11, 13));
      if (targetHours.includes(hr)) {
        picked.push({ t: temps[i], p: probs[i], c: codes[i] });
      }
    }
    if (!picked.length) throw new Error("no target hours");
    const avgT = Math.round(picked.reduce((s, x) => s + x.t, 0) / picked.length);
    const maxP = Math.max(...picked.map((x) => x.p));
    const maxC = Math.max(...picked.map((x) => x.c));
    tempEl.textContent = avgT + "°C";
    rainEl.textContent = "Hujan " + maxP + "%";
    statusEl.textContent = rainStatusText(maxP);
    iconEl.textContent = weatherCodeToIcon(maxC);
  } catch {
    applyFallback();
  }
}

function renderHeader(data) {
  const myt = getMytParts();
  const dMob = document.getElementById("dateLine");
  const dDesk = document.getElementById("dateLineDesktop");
  if (dMob) dMob.textContent = myt.formattedDate;
  if (dDesk) dDesk.textContent = myt.formattedDate;
  const upd = data.channelUpdates?.siteLastUpdated || data.meta.lastUpdated;
  const updEl = document.getElementById("siteUpdatedText");
  if (updEl) updEl.textContent = "Kemas kini: " + upd;
  const foot = document.getElementById("footerUpdated");
  if (foot) foot.textContent = "Kemas kini data: " + data.meta.lastUpdated;
  renderWeather(data);
}

function renderKpisAndScore() {
  const data = state.data;
  const tasks = getAllTasks();
  const doneCount = tasks.filter((t) => state.checked[t.id]).length;
  const openCount = tasks.length - doneCount;
  const pct = tasks.length ? Math.round((doneCount / tasks.length) * 100) : 0;

  document.getElementById("kpiProjects").textContent = String((data.projects || []).length);
  document.getElementById("kpiOpenTasks").textContent = String(openCount);
  document.getElementById("kpiNearestDate").textContent = data.kpis.nearestDate;
  document.getElementById("kpiBalance").textContent = data.kpis.balanceValue;

  const urgentCount = tasks.filter((t) => !state.checked[t.id] && (classifyTask(t) === "overdue" || classifyTask(t) === "today")).length;
  document.getElementById("urgentBadge").textContent = String(urgentCount);
  document.getElementById("sideTaskBadge").textContent = String(openCount);
  document.getElementById("sideParkirBadge").textContent = String(data.hospitalParking?.kpis?.unpaidCount ?? 8);

  const notesBadge = document.getElementById("sideNotesBadge");
  if (notesBadge) {
    notesBadge.textContent = String(state.notes.length);
    notesBadge.hidden = state.notes.length === 0;
  }

  // Productivity SVG ring (circumference = 2 * pi * 19 = 119.38)
  const C = 119.38;
  const circle = document.getElementById("scoreRingCircle");
  if (circle) {
    circle.setAttribute("stroke-dashoffset", (C * (1 - pct / 100)).toFixed(2));
  }
  document.getElementById("scoreRingPct").textContent = pct + "%";
  document.getElementById("scoreRingSub").textContent = doneCount + "/" + tasks.length + " tugasan selesai";
}

function renderAiSummary() {
  const data = state.data;
  const tasks = getAllTasks();
  const openTasks = tasks.filter((t) => !state.checked[t.id]);
  const overdue = openTasks.filter((t) => classifyTask(t) === "overdue").length;
  const unpaid = data.hospitalParking?.kpis?.unpaidCount ?? 8;
  const unpaidAmt = data.hospitalParking?.kpis?.unpaidAmount ?? "RM610";
  const nextEv = (data.calendar?.events || []).find((e) => e.date >= getMytParts().isoDate) || data.calendar?.events?.[1];

  const bullets = [
    overdue > 0
      ? overdue + " tindakan lewat / bil perlu disahkan segera (DigitalOcean USD 6.48, CelcomDigi RM109.41)."
      : "Semua tindakan lewat telah ditandakan selesai.",
    "Parkir Selgate Rawang: " + unpaid + " invois belum bayar (" + unpaidAmt + ") & laporan kehadiran Dis menunggu hantar.",
    nextEv ? "Tarikh terdekat: " + nextEv.dayLabel + " — " + nextEv.title + "." : "Tiada acara terdekat.",
    "Komunikasi: Emel mhelmi22 & Fasurefa dikemas kini; WA Personal menunggu sambungan."
  ];

  const ul = document.getElementById("aiSummaryBullets");
  ul.innerHTML = bullets
    .map((b) => '<li><span class="ai-check">✓</span><span>' + escapeHtml(b) + "</span></li>")
    .join("");
}

function renderPriorityCentre() {
  const tasks = getAllTasks();
  const q = state.searchQuery.trim().toLowerCase();

  const counts = { overdue: 0, today: 0, week: 0, done: 0 };
  for (const t of tasks) {
    const c = classifyTask(t);
    if (c in counts) counts[c]++;
  }
  document.getElementById("cntOverdue").textContent = String(counts.overdue);
  document.getElementById("cntToday").textContent = String(counts.today);
  document.getElementById("cntWeek").textContent = String(counts.week);
  document.getElementById("cntDone").textContent = String(counts.done);

  document.querySelectorAll("#priorityFilters .pf-pill").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.pfilter === state.priorityFilter);
  });

  let filtered = tasks.filter((t) => {
    if (q) {
      const hay = (t.title + " " + (t.detail || "") + " " + (t.group || "")).toLowerCase();
      if (!hay.includes(q)) return false;
      return true;
    }
    const c = classifyTask(t);
    if (state.priorityFilter === "week") return c === "week" || c === "today";
    return c === state.priorityFilter;
  });

  const limit = state.showAllTasks || state.activeView === "Tugasan" || q ? 50 : 3;
  const shown = filtered.slice(0, limit);
  const wrap = document.getElementById("priorityList");
  const toggleBtn = document.getElementById("toggleAllTasksBtn");
  if (toggleBtn) {
    toggleBtn.textContent = state.showAllTasks ? "Tunjuk Ringkas" : "Lihat Semua (" + filtered.length + ") ›";
  }

  if (!shown.length) {
    wrap.innerHTML = '<div class="park-row-detail">Tiada tugasan dalam kategori ini.</div>';
    return;
  }

  wrap.innerHTML = "";
  for (const item of shown) {
    const isDone = !!state.checked[item.id];
    const badge = getCountdownBadge(item, isDone);
    const row = document.createElement("label");
    row.className = "task-row" + (isDone ? " done" : "");
    row.innerHTML =
      '<input type="checkbox" class="task-cb" ' + (isDone ? "checked" : "") + ' data-task-id="' + escapeHtml(item.id) + '" />' +
      '<div class="task-body">' +
        '<div class="task-title">' + escapeHtml(item.title) + "</div>" +
        (item.detail ? '<div class="task-detail">' + escapeHtml(item.detail) + "</div>" : "") +
        '<div class="task-badges">' +
          '<span class="t-badge ' + badge.cls + '">' + escapeHtml(badge.text) + "</span>" +
          (item.group ? '<span class="t-badge group">' + escapeHtml(item.group) + "</span>" : "") +
        "</div>" +
      "</div>";
    wrap.appendChild(row);
  }
}

function renderCalendar() {
  const cal = state.data.calendar;
  document.getElementById("calMonthTitle").textContent = cal.monthLabel;
  const grid = document.getElementById("calDaysGrid");
  grid.innerHTML = "";

  const eventMap = {};
  for (const ev of cal.events || []) {
    const day = Number(ev.date.slice(8, 10));
    eventMap[day] = ev;
  }

  // Jan 1, 2027 is Friday -> Monday-first offset = 4
  const firstDay = new Date(cal.year, cal.month - 1, 1).getDay();
  const offset = (firstDay + 6) % 7;
  const daysInMonth = new Date(cal.year, cal.month, 0).getDate();
  const todayIso = getMytParts().isoDate;

  for (let i = 0; i < offset; i++) {
    const empty = document.createElement("div");
    empty.className = "cal-cell empty";
    grid.appendChild(empty);
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const iso = cal.year + "-" + String(cal.month).padStart(2, "0") + "-" + String(d).padStart(2, "0");
    const ev = eventMap[d];
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cal-cell" + (iso === todayIso ? " today" : "") + (iso === state.selectedCalDate ? " selected" : "");
    btn.innerHTML = "<span>" + d + "</span>" + (ev ? '<span class="cal-dot ' + escapeHtml(ev.color || "blue") + '"></span>' : "");
    btn.addEventListener("click", () => {
      state.selectedCalDate = iso;
      renderCalendar();
      const box = document.getElementById("calDetailBox");
      if (ev) {
        box.hidden = false;
        box.innerHTML = "<strong>" + escapeHtml(ev.fullDate) + "</strong><br>" +
          escapeHtml(ev.title) + " · " + escapeHtml(ev.time) + "<br>" +
          '<span style="color:#9aa6c4">' + escapeHtml(ev.detail) + "</span>";
      } else {
        box.hidden = false;
        box.textContent = d + " " + cal.monthLabel + " — Tiada acara direkodkan.";
      }
    });
    grid.appendChild(btn);
  }
}

function renderFinance() {
  const data = state.data;
  const boxes = document.getElementById("finBoxes");
  const breakdown = document.getElementById("finBreakdown");

  document.querySelectorAll("#finModeToggle .seg-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.finmode === state.finMode);
  });

  const localIn = state.finRecords.filter((r) => r.type === "masuk").reduce((s, r) => s + Number(r.amount || 0), 0);
  const localOut = state.finRecords.filter((r) => r.type === "keluar").reduce((s, r) => s + Number(r.amount || 0), 0);

  if (state.finMode === "perniagaan") {
    boxes.innerHTML =
      '<div class="fin-box emerald"><div class="fin-box-lbl">Perlu Kutip / Baki</div><div class="fin-box-val">RM21,610</div><div class="fin-box-sub">Rantau Pjg + 8 invois</div></div>' +
      '<div class="fin-box rose"><div class="fin-box-lbl">Bil Perlu Bayar</div><div class="fin-box-val">RM109.41</div><div class="fin-box-sub">+ USD 6.48 DO</div></div>' +
      '<div class="fin-box blue"><div class="fin-box-lbl">Kutipan Parkir Dis</div><div class="fin-box-val">RM870</div><div class="fin-box-sub">drpd RM1,400</div></div>';

    const rows = [
      { title: data.finance.contract.label, note: data.finance.contract.note, amt: "Baki " + data.finance.contract.balance },
      ...data.finance.billsToCheck.map((b) => ({ title: b.label, note: b.note, amt: b.amount })),
      ...data.finance.otherVerified.map((o) => ({ title: o.label, note: o.status, amt: o.amount }))
    ];
    breakdown.innerHTML = rows
      .map((r) => '<div class="fin-row"><div class="fin-row-left"><div class="fin-row-title">' + escapeHtml(r.title) + '</div><div class="fin-row-note">' + escapeHtml(r.note) + '</div></div><div class="fin-row-amt">' + escapeHtml(r.amt) + "</div></div>")
      .join("");
  } else {
    boxes.innerHTML =
      '<div class="fin-box emerald"><div class="fin-box-lbl">Rekod Masuk</div><div class="fin-box-val">RM' + localIn.toFixed(2) + '</div><div class="fin-box-sub">Input peranti ini</div></div>' +
      '<div class="fin-box rose"><div class="fin-box-lbl">Rekod Keluar</div><div class="fin-box-val">RM' + localOut.toFixed(2) + '</div><div class="fin-box-sub">Input peranti ini</div></div>' +
      '<div class="fin-box blue"><div class="fin-box-lbl">Bil Peribadi Semak</div><div class="fin-box-val">3 item</div><div class="fin-box-sub">PBB · Spotify · ATOME</div></div>';

    const items = state.finRecords.slice(0, 5);
    if (!items.length) {
      breakdown.innerHTML = '<div class="park-row-detail">Tiada rekod peribadi ditambah lagi. Tekan <strong>+ Rekod</strong> untuk catat duit masuk atau perbelanjaan sebenar.</div>';
    } else {
      breakdown.innerHTML = items
        .map((r) => '<div class="fin-row"><div class="fin-row-left"><div class="fin-row-title">' + escapeHtml(r.note) + '</div><div class="fin-row-note">' + escapeHtml(r.at) + '</div></div><div class="fin-row-amt" style="color:' + (r.type === "masuk" ? "#4ade80" : "#fda4af") + '">' + (r.type === "masuk" ? "+RM" : "-RM") + Number(r.amount).toFixed(2) + "</div></div>")
        .join("");
    }
  }
}

function renderProjects() {
  const q = state.searchQuery.trim().toLowerCase();
  let items = state.data.projects || [];
  if (q) {
    items = items.filter((p) => (p.title + " " + p.detail + " " + p.status).toLowerCase().includes(q));
  }
  const limit = state.activeView === "Projek" || q ? 20 : 5;
  const wrap = document.getElementById("projectsList");
  wrap.innerHTML = "";
  for (const p of items.slice(0, limit)) {
    const pct = p.progress ?? 0;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "proj-row";
    btn.innerHTML =
      '<div class="proj-top">' +
        '<span class="proj-title">' + escapeHtml(p.title) + "</span>" +
        '<span class="proj-pill ' + escapeHtml(p.tone || "slate") + '">' + escapeHtml(p.status) + "</span>" +
      "</div>" +
      '<div class="proj-bar-wrap">' +
        '<div class="proj-bar"><div class="proj-bar-fill ' + escapeHtml(p.tone || "blue") + '" style="width:' + pct + '%"></div></div>' +
        '<span class="proj-pct">' + (p.value ? escapeHtml(p.value) : pct + "%") + "</span>" +
      "</div>";
    btn.addEventListener("click", () => openBusinessView(p.business || "fasurefa-enterprise"));
    wrap.appendChild(btn);
  }
}

function renderCommunication() {
  const sources = state.data.channelUpdates?.sources || {};
  const waSvg = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3a8.5 8.5 0 0 0-7.3 12.8L4 21l5.3-1.4A8.5 8.5 0 1 0 12 3Zm0 1.6a6.9 6.9 0 0 1 5.8 10.6l-.3.4.7 2.5-2.6-.7-.4.2A6.9 6.9 0 1 1 12 4.6Zm-2.3 3.3c-.2 0-.5.1-.7.4-.3.3-.9.9-.9 2.1s.9 2.4 1 2.6c.1.2 1.8 2.9 4.5 3.9 2.2.9 2.7.7 3.2.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.6-.3-1.7-.8c-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1-.3-.1-1.1-.4-2.1-1.3-.8-.7-1.3-1.6-1.5-1.8-.1-.3 0-.4.1-.5l.4-.5.2-.4c.1-.2 0-.3 0-.5l-.8-1.8c-.2-.5-.4-.4-.6-.4Z"/></svg>';
  const mailSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/></svg>';

  const defs = [
    { key: "waBusiness", cls: "wa-biz", icon: waSvg },
    { key: "waPersonal", cls: "wa-per", icon: waSvg },
    { key: "emailPersonal", cls: "mail-per", icon: mailSvg },
    { key: "emailFasurefa", cls: "mail-fas", icon: mailSvg }
  ];

  let total = 0;
  const wrap = document.getElementById("commRows");
  wrap.innerHTML = "";
  for (const d of defs) {
    const src = sources[d.key];
    if (!src) continue;
    const count = (src.items || []).length;
    total += count;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "comm-row " + d.cls;
    btn.dataset.source = d.key;
    btn.innerHTML =
      '<span class="comm-ico" aria-hidden="true">' + d.icon + "</span>" +
      '<div class="comm-body">' +
        '<div class="comm-name">' + escapeHtml(src.title) + "</div>" +
        '<div class="comm-time">Kemas kini: ' + escapeHtml(src.lastUpdate || "-") + "</div>" +
      "</div>" +
      '<span class="comm-badge">' + count + "</span>";
    btn.addEventListener("click", () => openUpdateSheet(d.key));
    wrap.appendChild(btn);
  }
  document.getElementById("commTotalPill").textContent = total + " rekod";
  document.getElementById("sideCommBadge").textContent = String(total);
}

function renderScheduleAndUpdates() {
  const tlWrap = document.getElementById("timelineList");
  const updWrap = document.getElementById("recentUpdatesList");
  const titleEl = document.getElementById("schedCardTitle");

  document.querySelectorAll("#schedModeToggle .seg-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.sched === state.schedMode);
  });

  if (titleEl) titleEl.textContent = state.schedMode === "jadual" ? "Jadual Terdekat" : "Kemas Kini Terbaru";
  tlWrap.hidden = state.schedMode !== "jadual";
  updWrap.hidden = state.schedMode !== "terbaru";

  const upcoming = (state.data.calendar?.events || []).filter((e) => e.date >= "2027-01-02").slice(0, 5);
  tlWrap.innerHTML = upcoming
    .map((e) =>
      '<div class="tl-item">' +
        '<span class="tl-dot ' + escapeHtml(e.color || "blue") + '"></span>' +
        '<span class="tl-date">' + escapeHtml(e.dayLabel) + "</span>" +
        '<div><div class="tl-title">' + escapeHtml(e.title) + '</div><div class="tl-sub">' + escapeHtml(e.time) + "</div></div>" +
      "</div>"
    )
    .join("");

  updWrap.innerHTML = (state.data.recentUpdates || [])
    .map((u) =>
      '<div class="upd-item">' +
        '<span class="tl-dot ' + escapeHtml(u.tone || "blue") + '"></span>' +
        '<span class="tl-date">' + escapeHtml(u.date) + "</span>" +
        '<div class="tl-title">' + escapeHtml(u.text) + "</div>" +
      "</div>"
    )
    .join("");
}

function renderImportantDates() {
  const wrap = document.getElementById("importantDatesList");
  wrap.innerHTML = (state.data.importantDates || [])
    .slice(0, 5)
    .map((d) =>
      '<div class="date-item">' +
        '<div class="date-badge ' + escapeHtml(d.tone || "blue") + '"><span class="d-day">' + escapeHtml(d.day) + '</span><span class="d-mon">' + escapeHtml(d.month) + "</span></div>" +
        '<div><div class="tl-title">' + escapeHtml(d.title) + '</div><div class="tl-sub">' + escapeHtml(d.sub) + "</div></div>" +
      "</div>"
    )
    .join("");
}

function renderQuickLinks() {
  const wrap = document.getElementById("quickLinksGrid");
  wrap.innerHTML = (state.data.quickLinks || [])
    .map((l) => '<a class="ql-chip" href="' + escapeHtml(l.url) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(l.name) + " ↗</a>")
    .join("");
}

function renderParking() {
  const p = state.data.hospitalParking;
  if (!p) return;
  document.getElementById("parkingChecked").textContent = "Data disemak " + p.checkedAt;
  document.getElementById("parkUnpaidCount").textContent = String(p.kpis.unpaidCount);
  document.getElementById("parkUnpaidLabel").textContent = "Belum bayar (" + p.kpis.unpaidAmount + ")";
  document.getElementById("parkPaidAmount").textContent = p.payments.december.paidAmount;
  document.getElementById("parkPaidLabel").textContent = "Dis dibayar (" + p.payments.december.paidCount + "/19)";
  document.getElementById("parkRequests").textContent = String(p.kpis.staffRequests);
  document.getElementById("parkNextEvent").textContent = p.kpis.nextEvent;
  document.getElementById("parkNextLabel").textContent = p.kpis.nextEventLabel;
  document.getElementById("parkingSourceNote").textContent = p.sourceNote;

  const dec = p.payments.december;
  const nov = p.payments.november;
  const cl = p.payments.hospitalClaim;
  document.getElementById("parkingPayments").innerHTML = [
    { t: "Disember belum bayar: " + dec.unpaidCount + " orang (" + dec.unpaidAmount + ")", d: "Vendor: " + dec.vendorUnpaidCount + " (" + dec.vendorUnpaidAmount + ") · Outsource: " + dec.outsourceUnpaidCount + " (" + dec.outsourceUnpaidAmount + ")." },
    { t: "Disember dibayar: " + dec.paidCount + " orang (" + dec.paidAmount + " / " + dec.activeAmount + ")", d: "Tarikh akhir bayaran: " + dec.due + "." },
    { t: "November belum bayar: " + nov.unpaidCount + " (" + nov.unpaidAmount + ")", d: nov.note },
    { t: "Claim Parkir Staf Hospital", d: cl.november + " " + cl.december + " " + cl.pendingPasses }
  ].map((x) => '<div class="park-row"><div class="park-row-title">' + escapeHtml(x.t) + '</div><div class="park-row-detail">' + escapeHtml(x.d) + "</div></div>").join("");

  document.getElementById("parkingRequests").innerHTML = (p.requests || [])
    .map((r) => '<div class="park-row"><div class="park-row-head"><span class="park-row-title">' + escapeHtml(r.title) + '</span><span class="proj-pill ' + (r.status === "Selesai" ? "emerald" : "amber") + '">' + escapeHtml(r.status) + '</span></div><div class="park-row-detail">' + escapeHtml(r.site) + " · " + escapeHtml(r.detail) + "</div></div>")
    .join("");

  document.getElementById("parkingSites").innerHTML = (p.sites || [])
    .map((s) => '<div class="park-row"><div class="park-row-head"><span class="park-row-title">' + escapeHtml(s.title) + '</span><span class="proj-pill cyan">' + escapeHtml(s.status) + '</span></div><div class="park-row-detail">' + escapeHtml(s.detail) + "</div></div>")
    .join("");

  document.getElementById("parkingEvents").innerHTML = (p.events || [])
    .map((e) => '<div class="park-row"><div class="park-row-title">' + escapeHtml(e.day + " " + e.month + " · " + e.title) + '</div><div class="park-row-detail">' + escapeHtml(e.detail) + "</div></div>")
    .join("");
}

function openBusinessView(bizId) {
  const biz = (state.data.businesses || []).find((b) => b.id === bizId);
  if (!biz) return;
  state.activeBusiness = bizId;
  setView("Business");

  document.getElementById("bizViewTitle").textContent = biz.name;
  document.getElementById("bizViewSub").textContent = biz.short + " · Data sahih MyPA";
  const relatedProjects = (state.data.projects || []).filter((p) => p.business === bizId);
  const relatedTasks = getAllTasks().filter((t) => t.business === bizId);

  const wrap = document.getElementById("bizDetailContent");
  wrap.innerHTML =
    '<article class="bento-card">' +
      '<div class="card-head"><h2>Ringkasan &amp; Nilai Sahih</h2><span class="proj-pill ' + escapeHtml(biz.tone) + '">' + escapeHtml(biz.short) + "</span></div>" +
      '<div class="park-row"><div class="park-row-title">Status Semasa</div><div class="park-row-detail">' + escapeHtml(biz.summary) + "</div></div>" +
      '<div class="park-row"><div class="park-row-title">Nilai / Metrik Disahkan</div><div class="park-row-detail">' + escapeHtml(biz.verifiedValue) + "</div></div>" +
      '<div class="park-row"><div class="park-row-title">Tindakan Seterusnya</div><div class="park-row-detail">' + escapeHtml(biz.nextAction) + "</div></div>" +
      (bizId === "fasurefa-parking" ? '<button class="ai-cta" type="button" id="jumpParkingFromBiz">Buka Dashboard Parkir Hospital →</button>' : "") +
    "</article>" +
    '<article class="bento-card">' +
      '<div class="card-head"><h2>Projek &amp; Tugasan Berkaitan</h2><span class="card-hint">' + (relatedProjects.length + relatedTasks.length) + " item</span></div>" +
      '<div class="parking-list">' +
        relatedProjects.map((p) => '<div class="park-row"><div class="park-row-head"><span class="park-row-title">' + escapeHtml(p.title) + '</span><span class="proj-pill ' + escapeHtml(p.tone || "blue") + '">' + escapeHtml(p.status) + '</span></div><div class="park-row-detail">' + escapeHtml(p.detail) + "</div></div>").join("") +
        relatedTasks.map((t) => '<div class="park-row"><div class="park-row-head"><span class="park-row-title">' + escapeHtml(t.title) + '</span><span class="proj-pill ' + (state.checked[t.id] ? "emerald" : "amber") + '">' + (state.checked[t.id] ? "Selesai" : escapeHtml(t.badge || "Aktif")) + '</span></div><div class="park-row-detail">' + escapeHtml(t.detail || "") + "</div></div>").join("") +
      "</div>" +
    "</article>";

  const jumpBtn = document.getElementById("jumpParkingFromBiz");
  if (jumpBtn) jumpBtn.addEventListener("click", () => setView("Parkir"));
}

function renderNotes() {
  const wrap = document.getElementById("notesList");
  if (!state.notes.length) {
    wrap.innerHTML = '<div class="park-row"><div class="park-row-title">Belum ada nota pantas</div><div class="park-row-detail">Tekan <strong>+ Nota Baharu</strong> untuk menyimpan catatan ringkas pada peranti ini dan salin untuk Bibik bila perlu.</div></div>';
    return;
  }
  wrap.innerHTML = "";
  for (const n of state.notes) {
    const card = document.createElement("div");
    card.className = "note-card";
    card.innerHTML =
      '<div class="note-head"><span class="park-row-title">' + escapeHtml(n.at) + '</span></div>' +
      '<div class="park-row-detail">' + escapeHtml(n.text) + "</div>" +
      '<div class="note-actions">' +
        '<button class="btn-secondary" type="button" data-copy-note="' + escapeHtml(n.id) + '">Salin untuk Bibik</button>' +
        '<button class="link-btn" type="button" data-del-note="' + escapeHtml(n.id) + '">Padam</button>' +
      "</div>";
    wrap.appendChild(card);
  }
}

function setView(viewName) {
  state.activeView = viewName;
  const isDash = viewName === "Dashboard";
  const isParkir = viewName === "Parkir";
  const isBiz = viewName === "Business";
  const isNotes = viewName === "Nota";
  const isSingleBento = !isDash && !isParkir && !isBiz && !isNotes;

  document.body.classList.toggle("view-dashboard", isDash);
  document.body.classList.toggle("view-single", isSingleBento);

  document.getElementById("kpiStrip").hidden = isParkir || isBiz || isNotes;
  document.getElementById("bentoGrid").hidden = isParkir || isBiz || isNotes;
  document.getElementById("parkingView").hidden = !isParkir;
  document.getElementById("businessView").hidden = !isBiz;
  document.getElementById("notesView").hidden = !isNotes;

  const titleEl = document.getElementById("heroPageTitle");
  if (titleEl) {
    titleEl.textContent = isBiz
      ? ((state.data?.businesses || []).find((b) => b.id === state.activeBusiness)?.name || "Perniagaan")
      : viewName;
  }

  document.querySelectorAll("#bentoGrid .bento-card").forEach((card) => {
    if (isDash) {
      card.classList.remove("hidden-section");
    } else if (isSingleBento) {
      card.classList.toggle("hidden-section", card.dataset.section !== viewName);
    }
  });

  document.querySelectorAll(".side-item[data-view], .nav-item[data-view]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === viewName);
  });
  document.querySelectorAll(".side-item[data-business]").forEach((btn) => {
    btn.classList.toggle("active", isBiz && btn.dataset.business === state.activeBusiness);
  });

  if (isNotes) renderNotes();
  renderPriorityCentre();
  renderProjects();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function openSheet(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.hidden = false;
  document.body.classList.add("sheet-open");
}

function closeAllSheets() {
  ["updateSheet", "aiSheet", "actionSheet", "moreSheet"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.hidden = true;
  });
  document.body.classList.remove("sheet-open");
}

function openUpdateSheet(key) {
  const src = state.data?.channelUpdates?.sources?.[key];
  if (!src) return;
  const items = (src.items || []).slice(0, 15);
  document.getElementById("sheetTitle").textContent = src.title;
  document.getElementById("sheetMeta").textContent = (src.checked || "") + " · " + (items.length ? items.length + " kemas kini" : "Tiada kemas kini");
  const list = document.getElementById("sheetList");
  list.innerHTML = "";
  if (src.note) {
    const p = document.createElement("p");
    p.className = "sheet-note";
    p.textContent = src.note;
    list.appendChild(p);
  }
  for (const item of items) {
    const row = document.createElement("article");
    row.className = "sheet-item";
    row.innerHTML =
      '<div class="sheet-item-top"><span>' + escapeHtml(item.time) + "</span><span>" + escapeHtml(item.from) + "</span></div>" +
      '<div class="sheet-item-title">' + escapeHtml(item.title) + "</div>" +
      '<div class="sheet-item-detail">' + escapeHtml(item.detail) + "</div>";
    list.appendChild(row);
  }
  openSheet("updateSheet");
}

function buildAiBriefText() {
  const tasks = getAllTasks().filter((t) => !state.checked[t.id]);
  const top3 = tasks.slice(0, 3).map((t, i) => (i + 1) + ". " + t.title).join("\n");
  return [
    "Ringkasan MyPA Pro (" + getMytParts().formattedDate + "):",
    "Keutamaan:",
    top3 || "Tiada tugasan terbuka.",
    "Kewangan: Baki Rantau Panjang RM21,000 | Parkir Rawang belum bayar RM610 (8 invois) | Bil perlu semak: CelcomDigi RM109.41 & DigitalOcean USD 6.48.",
    "Tarikh terdekat: 4 Jan Mula beli dokumen tender JPS Sungai Bertam (RM280), 9 Jan SSHR Antenatal, 19 Jan Taklimat Hospital Pasir Gudang."
  ].join("\n\n");
}

function openAiBriefSheet() {
  const tasks = getAllTasks().filter((t) => !state.checked[t.id]);
  const body = document.getElementById("aiSheetBody");
  body.innerHTML =
    '<div class="sheet-item"><div class="sheet-item-title">3 Keutamaan Utama</div><div class="sheet-item-detail">' +
      tasks.slice(0, 3).map((t) => "• " + escapeHtml(t.title)).join("<br>") +
    "</div></div>" +
    '<div class="sheet-item"><div class="sheet-item-title">Bayaran &amp; Kewangan</div><div class="sheet-item-detail">• DigitalOcean (USD 6.48) gagal dicaj 1 Jan.<br>• CelcomDigi (RM109.41) sahkan resit.<br>• Parkir Selgate Rawang: RM870 dibayar, RM610 belum bayar (8 invois).<br>• Baki Kontrak Rantau Panjang: RM21,000.</div></div>' +
    '<div class="sheet-item"><div class="sheet-item-title">Tarikh &amp; Tender Penting</div><div class="sheet-item-detail">• 4 Jan: Mula beli dokumen tender JPS Sungai Bertam (RM280).<br>• 9 Jan: Acara Parkir SSHR (Antenatal Class).<br>• 19 Jan: Taklimat Hospital Pasir Gudang.<br>• 26 Jan: Tutup Tender JPS Sungai Bertam (12:00 tgh hari).</div></div>';
  openSheet("aiSheet");
}

function openQuickAction(mode) {
  document.getElementById("qaMode").value = mode;
  document.getElementById("qaText").value = "";
  document.getElementById("qaAmount").value = "";
  document.getElementById("qaDueDate").value = getMytParts().isoDate;
  document.getElementById("qaStatus").hidden = true;

  const titles = { task: "+ Tugasan Baharu", note: "+ Nota Pantas", expense: "+ Rekod Kewangan" };
  const labels = { task: "Tajuk tugasan", note: "Isi nota untuk Tuan / Bibik", expense: "Perkara / catatan" };
  document.getElementById("actionSheetTitle").textContent = titles[mode] || "Aksi Pantas";
  document.getElementById("qaTextLabel").textContent = labels[mode] || "Catatan";
  document.getElementById("qaAmountWrap").hidden = mode !== "expense";
  document.getElementById("qaDateWrap").hidden = mode !== "task";
  openSheet("actionSheet");
  setTimeout(() => document.getElementById("qaText").focus(), 60);
}

async function copyToClipboard(text, statusEl) {
  try {
    await navigator.clipboard.writeText(text);
    if (statusEl) {
      statusEl.textContent = "Disalin untuk Bibik ✓";
      statusEl.hidden = false;
    }
  } catch {
    if (statusEl) {
      statusEl.textContent = "Sila salin teks secara manual.";
      statusEl.hidden = false;
    }
  }
}

function bindEvents() {
  document.querySelectorAll("[data-view]").forEach((btn) => {
    btn.addEventListener("click", () => setView(btn.dataset.view));
  });
  document.querySelectorAll("[data-jump]").forEach((btn) => {
    btn.addEventListener("click", () => setView(btn.dataset.jump));
  });
  document.querySelectorAll("[data-business]").forEach((btn) => {
    btn.addEventListener("click", () => openBusinessView(btn.dataset.business));
  });
  document.querySelectorAll("[data-quick]").forEach((btn) => {
    btn.addEventListener("click", () => openQuickAction(btn.dataset.quick));
  });
  document.querySelectorAll("[data-close-sheet]").forEach((btn) => {
    btn.addEventListener("click", closeAllSheets);
  });
  ["updateSheet", "aiSheet", "actionSheet", "moreSheet"].forEach((id) => {
    document.getElementById(id).addEventListener("click", (e) => {
      if (e.target.id === id) closeAllSheets();
    });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeAllSheets();
  });

  document.getElementById("menuBtn").addEventListener("click", () => openSheet("moreSheet"));
  document.getElementById("mobileMoreBtn").addEventListener("click", () => openSheet("moreSheet"));
  document.querySelectorAll("[data-more-view]").forEach((b) => {
    b.addEventListener("click", () => { closeAllSheets(); setView(b.dataset.moreView); });
  });
  document.querySelectorAll("[data-more-biz]").forEach((b) => {
    b.addEventListener("click", () => { closeAllSheets(); openBusinessView(b.dataset.moreBiz); });
  });

  document.getElementById("openAiBriefBtn").addEventListener("click", openAiBriefSheet);
  document.getElementById("copyAiBriefBtn").addEventListener("click", () => {
    copyToClipboard(buildAiBriefText());
    document.getElementById("copyAiBriefBtn").textContent = "Disalin ✓";
    setTimeout(() => { document.getElementById("copyAiBriefBtn").textContent = "Salin untuk Bibik"; }, 1800);
  });

  document.getElementById("urgentBellBtn").addEventListener("click", () => {
    state.priorityFilter = "overdue";
    setView("Tugasan");
  });

  document.querySelectorAll("#priorityFilters .pf-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.priorityFilter = btn.dataset.pfilter;
      renderPriorityCentre();
    });
  });
  document.getElementById("toggleAllTasksBtn").addEventListener("click", () => {
    state.showAllTasks = !state.showAllTasks;
    renderPriorityCentre();
  });
  document.getElementById("priorityList").addEventListener("change", (e) => {
    const id = e.target?.dataset?.taskId;
    if (!id) return;
    state.checked[id] = !!e.target.checked;
    saveJson(STORAGE_CHECKED, state.checked);
    renderKpisAndScore();
    renderPriorityCentre();
    renderAiSummary();
  });

  document.querySelectorAll("#finModeToggle .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.finMode = btn.dataset.finmode;
      renderFinance();
    });
  });
  document.querySelectorAll("#schedModeToggle .seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.schedMode = btn.dataset.sched;
      renderScheduleAndUpdates();
    });
  });

  const searchInput = document.getElementById("searchInput");
  const searchClear = document.getElementById("searchClear");
  const banner = document.getElementById("searchBanner");
  const bannerText = document.getElementById("searchBannerText");
  const applySearch = () => {
    state.searchQuery = searchInput.value;
    const active = state.searchQuery.trim().length > 0;
    searchClear.hidden = !active;
    banner.hidden = !active;
    if (active) bannerText.textContent = 'Menapis: "' + state.searchQuery.trim() + '"';
    renderPriorityCentre();
    renderProjects();
  };
  searchInput.addEventListener("input", applySearch);
  const clearSearch = () => { searchInput.value = ""; applySearch(); };
  searchClear.addEventListener("click", clearSearch);
  document.getElementById("clearSearchBannerBtn").addEventListener("click", clearSearch);

  document.getElementById("copyQaBtn").addEventListener("click", () => {
    const text = document.getElementById("qaText").value.trim();
    const status = document.getElementById("qaStatus");
    if (!text) {
      status.textContent = "Sila tulis teks dahulu.";
      status.hidden = false;
      return;
    }
    copyToClipboard(text, status);
  });

  document.getElementById("quickActionForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const mode = document.getElementById("qaMode").value;
    const text = document.getElementById("qaText").value.trim();
    if (!text) return;
    const nowLabel = new Intl.DateTimeFormat("ms-MY", {
      timeZone: "Asia/Kuala_Lumpur",
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit"
    }).format(new Date());

    if (mode === "task") {
      const due = document.getElementById("qaDueDate").value || getMytParts().isoDate;
      state.customTasks.unshift({
        id: "custom-" + Date.now(),
        title: text,
        detail: "Ditambah pada " + nowLabel,
        group: "Tuan",
        urgency: "Segera",
        badge: "Baharu",
        dueDate: due,
        business: "fasurefa-enterprise"
      });
      saveJson(STORAGE_CUSTOM_TASKS, state.customTasks);
      state.priorityFilter = "today";
      renderKpisAndScore();
      renderPriorityCentre();
      renderAiSummary();
    } else if (mode === "note") {
      state.notes.unshift({ id: "note-" + Date.now(), text, at: nowLabel });
      saveJson(STORAGE_NOTES, state.notes);
      renderKpisAndScore();
      if (state.activeView === "Nota") renderNotes();
    } else if (mode === "expense") {
      const amt = Number(document.getElementById("qaAmount").value || 0);
      const type = document.getElementById("qaFinType").value;
      state.finRecords.unshift({ id: "fin-" + Date.now(), amount: amt, type, note: text, at: nowLabel });
      saveJson(STORAGE_FIN_RECORDS, state.finRecords);
      state.finMode = "peribadi";
      renderFinance();
    }
    closeAllSheets();
  });

  document.getElementById("notesList").addEventListener("click", (e) => {
    const copyId = e.target?.dataset?.copyNote;
    const delId = e.target?.dataset?.delNote;
    if (copyId) {
      const note = state.notes.find((n) => n.id === copyId);
      if (note) {
        copyToClipboard(note.text);
        e.target.textContent = "Disalin ✓";
        setTimeout(() => { e.target.textContent = "Salin untuk Bibik"; }, 1600);
      }
    } else if (delId) {
      state.notes = state.notes.filter((n) => n.id !== delId);
      saveJson(STORAGE_NOTES, state.notes);
      renderKpisAndScore();
      renderNotes();
    }
  });
}

async function init() {
  closeAllSheets();
  bindEvents();
  try {
    const res = await fetch("./data.json", { cache: "no-store" });
    if (!res.ok) throw new Error("Gagal muat data.json");
    state.data = await res.json();
    renderHeader(state.data);
    renderKpisAndScore();
    renderAiSummary();
    renderPriorityCentre();
    renderCalendar();
    renderFinance();
    renderProjects();
    renderCommunication();
    renderScheduleAndUpdates();
    renderImportantDates();
    renderQuickLinks();
    renderParking();
    setView("Dashboard");
  } catch (err) {
    console.error(err);
  }
}

init();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./sw.js", { scope: "./", updateViaCache: "none" })
      .catch((err) => console.warn("Service worker MyPA tidak didaftarkan:", err));
  });
}

// Pulihkan tatalan jika PWA dibuka semula dari latar belakang atau cache halaman.
function syncScrollLock() {
  const open = Array.from(document.querySelectorAll(".sheet-backdrop")).some((el) => !el.hidden);
  document.body.classList.toggle("sheet-open", open);
}
window.addEventListener("pageshow", syncScrollLock);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    syncScrollLock();
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.getRegistration("./").then((reg) => reg && reg.update()).catch(() => {});
    }
  }
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    const legacyScope = new URL("../", location.href).href;
    return Promise.all(registrations
      .filter((reg) => reg.scope === legacyScope)
      .map((reg) => reg.unregister()));
  }).then(() => {
    if ("caches" in window) {
      return Promise.all(["mypa-pwa-v1", "mypa-pwa-v2", "mypa-pwa-v3"].map((key) => caches.delete(key)));
    }
  }).catch(() => {});
}
