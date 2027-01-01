const STORAGE_KEY = "mypa_checked_v1";

const state = {
  data: null,
  activeTab: "Dashboard",
  taskFilter: "Semua",
  projectFilter: "Semua",
  siteFilter: "Semua",
  searchQuery: "",
  selectedDate: null,
  checked: loadChecked()
};

function loadChecked() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveChecked() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.checked));
  } catch {
    // ignore storage errors
  }
}

function getMytParts() {
  const now = new Date();
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hour12: false
  });
  const parts = {};
  for (const p of fmt.formatToParts(now)) {
    parts[p.type] = p.value;
  }
  const hour = Number(parts.hour);
  const isoDate = parts.year + "-" + parts.month + "-" + parts.day;

  const malayDays = ["Ahad", "Isnin", "Selasa", "Rabu", "Khamis", "Jumaat", "Sabtu"];
  const malayMonths = [
    "Januari", "Februari", "Mac", "April", "Mei", "Jun",
    "Julai", "Ogos", "September", "Oktober", "November", "Disember"
  ];
  const localRef = new Date(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  const formattedDate =
    malayDays[localRef.getDay()] + ", " +
    Number(parts.day) + " " +
    malayMonths[Number(parts.month) - 1] + " " +
    parts.year + " (MYT)";

  let greeting = "Selamat Pagi";
  if (hour >= 12 && hour < 15) greeting = "Selamat Tengah Hari";
  else if (hour >= 15 && hour < 19) greeting = "Selamat Petang";
  else if (hour >= 19 || hour < 5) greeting = "Selamat Malam";

  return { hour, isoDate, formattedDate, greeting };
}

function weatherCodeToIcon(code) {
  if (code === 0) return "☀️";
  if (code <= 3) return "⛅";
  if (code <= 48) return "🌫️";
  if (code <= 67) return "🌧️";
  if (code <= 82) return "🌦️";
  return "⛈️";
}

async function loadWeather(meta) {
  const pill = document.getElementById("weatherPill");
  const fallback = meta.weatherFallback || {};
  const setting = meta.weatherSetting || {};
  const hours = setting.hours || [17, 18, 19];
  const label = setting.label || "KRTU · 5–7 ptg";
  const today = getMytParts().isoDate;

  const render = (w, isFallback) => {
    document.getElementById("weatherCity").textContent = label;
    const hasData = typeof w.tempC === "number" && typeof w.precipitationProbability === "number";
    const note = document.getElementById("weatherNote");
    note.hidden = !isFallback;
    note.textContent = isFallback
      ? (hasData ? "Data simpanan" + (w.date ? " · " + formatMalayDate(w.date, false) : "") : "Ramalan tidak tersedia")
      : "";
    pill.classList.remove("wx-dry", "wx-risk", "wx-rain", "wx-unknown");

    if (!hasData) {
      document.getElementById("weatherTemp").textContent = "—";
      document.getElementById("weatherIcon").textContent = "⛅";
      document.getElementById("weatherRain").textContent = "";
      document.getElementById("weatherStatus").textContent = "";
      pill.classList.add("wx-unknown");
      return;
    }
    const rain = w.precipitationProbability;
    const status = rain < 30 ? "Kering" : rain < 60 ? "Berisiko lembap" : "Kemungkinan hujan";
    pill.classList.add(rain < 30 ? "wx-dry" : rain < 60 ? "wx-risk" : "wx-rain");
    document.getElementById("weatherTemp").textContent = Math.round(w.tempC) + "°C";
    document.getElementById("weatherIcon").textContent = weatherCodeToIcon(w.weatherCode || 0);
    document.getElementById("weatherRain").textContent = "Hujan " + Math.round(rain) + "%";
    document.getElementById("weatherStatus").textContent = status;
    pill.title = (setting.location || "KRTU, Subang") + " · 5:00 ptg – 7:00 ptg" +
      (w.range ? " · " + w.range : "") + (isFallback ? " · data simpanan" : " · Open-Meteo");
  };

  const useFallback = () => {
    // Do not present an older day's saved forecast as today's weather.
    render(!fallback.date || fallback.date === today ? fallback : {}, true);
  };
  render({}, false);
  document.getElementById("weatherStatus").textContent = "Memuatkan...";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const { lat, lon } = meta.weatherCoords;
    const url = "https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon +
      "&hourly=temperature_2m,precipitation_probability,weather_code&timezone=Asia%2FKuala_Lumpur&forecast_days=1";
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error("Weather API unavailable");
    const json = await res.json();
    const hourly = json.hourly;
    const rows = hours.map((hour) => {
      const key = today + "T" + String(hour).padStart(2, "0") + ":00";
      const i = hourly.time.indexOf(key);
      if (i < 0) throw new Error("Missing forecast hour");
      const row = {
        temp: hourly.temperature_2m[i],
        rain: hourly.precipitation_probability[i],
        code: hourly.weather_code[i],
        time: key.slice(11)
      };
      if (![row.temp, row.rain, row.code].every((n) => typeof n === "number" && Number.isFinite(n))) {
        throw new Error("Incomplete forecast");
      }
      return row;
    });
    const temps = rows.map((r) => r.temp);
    render({
      tempC: temps.reduce((sum, n) => sum + n, 0) / temps.length,
      precipitationProbability: Math.max(...rows.map((r) => r.rain)),
      weatherCode: Math.max(...rows.map((r) => r.code)),
      range: rows.map((r) => r.time + " " + Math.round(r.temp) + "°C / " + Math.round(r.rain) + "%").join(", ")
    }, false);
  } catch {
    useFallback();
  } finally {
    clearTimeout(timer);
  }
}

function formatMalayDate(iso, withYear = true) {
  const [y, m, d] = iso.split("-").map(Number);
  const days = ["Ahad", "Isnin", "Selasa", "Rabu", "Khamis", "Jumaat", "Sabtu"];
  const months = ["Januari", "Februari", "Mac", "April", "Mei", "Jun", "Julai", "Ogos", "September", "Oktober", "November", "Disember"];
  if (!withYear) return d + " " + months[m - 1];
  return days[new Date(y, m - 1, d).getDay()] + ", " + d + " " + months[m - 1] + " " + y;
}

function renderHeader(data) {
  const myt = getMytParts();
  document.getElementById("brandSubtitle").textContent = data.meta.subtitle;
  document.getElementById("ownerAvatar").textContent = data.meta.initials;
  document.getElementById("dateLine").textContent = myt.formattedDate;
  document.getElementById("footerUpdated").textContent = "Kemas kini data: " + data.meta.lastUpdated;

  document.getElementById("kpiProjects").textContent = String(data.projects.length);
  document.getElementById("kpiNearestDate").textContent = data.kpis.nearestDate;
  document.getElementById("kpiBalance").textContent = data.kpis.balanceValue;

  loadWeather(data.meta);
}

function renderCalendar(data) {
  const myt = getMytParts();
  const { year, month, monthLabel, events } = data.calendar;
  document.getElementById("calMonthTitle").textContent = monthLabel;

  const eventMap = new Map();
  for (const ev of events) {
    if (!eventMap.has(ev.date)) eventMap.set(ev.date, []);
    eventMap.get(ev.date).push(ev);
  }

  if (!state.selectedDate) {
    state.selectedDate = eventMap.has(myt.isoDate) ? myt.isoDate : (events[1]?.date || myt.isoDate);
  }

  const firstDay = new Date(year, month - 1, 1);
  const daysInMonth = new Date(year, month, 0).getDate();
  const startOffset = (firstDay.getDay() + 6) % 7; // Monday = 0

  const grid = document.getElementById("calDaysGrid");
  grid.innerHTML = "";

  for (let i = 0; i < startOffset; i++) {
    const empty = document.createElement("div");
    empty.className = "cal-cell empty";
    grid.appendChild(empty);
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const iso = year + "-" + String(month).padStart(2, "0") + "-" + String(d).padStart(2, "0");
    const dayEvents = eventMap.get(iso) || [];
    const btn = document.createElement("button");
    btn.className = "cal-cell";
    if (iso === myt.isoDate) btn.classList.add("is-today");
    if (iso === state.selectedDate) btn.classList.add("is-selected");

    const num = document.createElement("span");
    num.textContent = String(d);
    btn.appendChild(num);

    const dots = document.createElement("span");
    dots.className = "cal-dots";
    for (const ev of dayEvents.slice(0, 3)) {
      const dot = document.createElement("span");
      dot.className = "cal-dot dot-" + (ev.color || "cyan");
      dots.appendChild(dot);
    }
    btn.appendChild(dots);

    btn.addEventListener("click", () => {
      state.selectedDate = iso;
      renderCalendar(data);
    });
    grid.appendChild(btn);
  }

  const detailDateEl = document.getElementById("calDetailDate");
  const detailTextEl = document.getElementById("calDetailText");
  const selectedEvents = eventMap.get(state.selectedDate) || [];
  if (selectedEvents.length > 0) {
    detailDateEl.textContent = selectedEvents[0].fullDate;
    detailTextEl.textContent = selectedEvents.map((e) => e.title + " — " + e.detail).join(" | ");
  } else {
    detailDateEl.textContent = formatMalayDate(state.selectedDate);
    detailTextEl.textContent = "Tiada acara berjadual pada tarikh ini.";
  }
}

function renderTimeline(data) {
  const wrap = document.getElementById("timelineList");
  wrap.innerHTML = "";
  const colorMap = {
    purple: "#c084fc",
    amber: "#fbbf24",
    cyan: "#38bdf8",
    green: "#4ade80",
    rose: "#fb7185"
  };

  let events = data.calendar.events.filter((e) => e.date >= "2027-01-04");
  if (state.activeTab === "Dashboard") events = events.slice(0, 4);
  for (const ev of events) {
    const row = document.createElement("div");
    row.className = "timeline-item";
    row.innerHTML =
      '<span class="tl-dot" style="background:' + (colorMap[ev.color] || "#38bdf8") + ";color:" + (colorMap[ev.color] || "#38bdf8") + '"></span>' +
      '<div class="tl-date">' + escapeHtml(ev.dayLabel) + "</div>" +
      '<div><div class="tl-title">' + escapeHtml(ev.title) + '</div><div class="tl-sub">' + escapeHtml(ev.time + " · " + ev.detail) + "</div></div>";
    wrap.appendChild(row);
  }
}

function renderChecklistAndDonut(data) {
  const all = data.checklist;
  const q = state.searchQuery.trim().toLowerCase();

  let doneCount = 0;
  let urgentOpen = 0;
  let waitingOpen = 0;

  for (const item of all) {
    const isDone = Boolean(state.checked[item.id]);
    if (isDone) doneCount++;
    else if (item.urgency === "Segera") urgentOpen++;
    else waitingOpen++;
  }

  const total = all.length;
  const openCount = total - doneCount;
  const pct = total ? Math.round((doneCount / total) * 100) : 0;

  document.getElementById("kpiOpenTasks").textContent = String(openCount);
  const bellBadge = document.getElementById("urgentBadge");
  bellBadge.textContent = String(urgentOpen);
  bellBadge.style.display = urgentOpen > 0 ? "inline-flex" : "none";

  // Update Donut SVG
  const radius = 54;
  const circ = 2 * Math.PI * radius;
  const doneLen = total ? (doneCount / total) * circ : 0;
  const urgentLen = total ? (urgentOpen / total) * circ : 0;
  const waitLen = total ? (waitingOpen / total) * circ : 0;

  const segDone = document.getElementById("segDone");
  const segUrgent = document.getElementById("segUrgent");
  const segWaiting = document.getElementById("segWaiting");

  segDone.style.strokeDasharray = doneLen + " " + circ;
  segDone.style.strokeDashoffset = "0";

  segUrgent.style.strokeDasharray = urgentLen + " " + circ;
  segUrgent.style.strokeDashoffset = String(-doneLen);

  segWaiting.style.strokeDasharray = waitLen + " " + circ;
  segWaiting.style.strokeDashoffset = String(-(doneLen + urgentLen));

  document.getElementById("donutPct").textContent = pct + "%";
  document.getElementById("donutHeadline").textContent = doneCount + " / " + total + " selesai";
  document.getElementById("statDone").textContent = String(doneCount);
  document.getElementById("statUrgent").textContent = String(urgentOpen);
  document.getElementById("statWaiting").textContent = String(waitingOpen);

  // Filter checklist items
  let filtered = all.filter((item) => {
    const isDone = Boolean(state.checked[item.id]);
    if (state.taskFilter === "Selesai" && !isDone) return false;
    if (state.taskFilter === "Segera" && (isDone || item.urgency !== "Segera")) return false;
    if (state.taskFilter === "Menunggu" && (isDone || item.urgency !== "Menunggu")) return false;
    if (q) {
      const hay = (item.title + " " + item.detail + " " + item.group).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (state.activeTab === "Dashboard" && !q) filtered = filtered.slice(0, 4);

  const wrap = document.getElementById("checklistWrap");
  wrap.innerHTML = "";

  if (filtered.length === 0) {
    wrap.innerHTML = '<div class="empty-state">Tiada tugasan sepadan dengan penapis ini.</div>';
    return;
  }

  for (const item of filtered) {
    const isDone = Boolean(state.checked[item.id]);
    const row = document.createElement("div");
    row.className = "check-item" + (isDone ? " is-done" : "");
    row.setAttribute("role", "checkbox");
    row.setAttribute("aria-checked", String(isDone));
    row.tabIndex = 0;

    let pillClass = "pill-blue";
    let pillText = item.badge || item.group;
    if (isDone) {
      pillClass = "pill-done";
      pillText = "Selesai";
    } else if (item.urgency === "Segera") {
      pillClass = "pill-urgent";
      pillText = "Segera";
    }

    row.innerHTML =
      '<span class="check-box"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg></span>' +
      '<div class="check-body"><div class="check-title">' + escapeHtml(item.title) + '</div><div class="check-detail">' + escapeHtml(item.detail) + "</div></div>" +
      '<span class="pill ' + pillClass + '">' + escapeHtml(pillText) + "</span>";

    const toggle = () => {
      state.checked[item.id] = !state.checked[item.id];
      saveChecked();
      renderChecklistAndDonut(data);
    };

    row.addEventListener("click", toggle);
    row.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggle();
      }
    });
    wrap.appendChild(row);
  }
}

function renderProjects(data) {
  const q = state.searchQuery.trim().toLowerCase();
  let list = data.projects.filter((p) => {
    if (state.projectFilter !== "Semua" && p.category !== state.projectFilter) return false;
    if (q) {
      const hay = (p.title + " " + p.detail + " " + p.category + " " + p.status).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const projectTotal = list.length;
  if (state.activeTab === "Dashboard" && !q && state.projectFilter === "Semua") list = list.slice(0, 4);
  document.getElementById("projectCountMeta").textContent = projectTotal + " aktif";
  const wrap = document.getElementById("projectsList");
  wrap.innerHTML = "";

  if (list.length === 0) {
    wrap.innerHTML = '<div class="empty-state">Tiada projek sepadan dengan penapis ini.</div>';
    return;
  }

  for (const p of list) {
    const el = document.createElement("div");
    el.className = "project-item";
    const barHtml = typeof p.progress === "number"
      ? '<div class="proj-bar-row"><div class="proj-track"><div class="proj-fill" style="width:' + p.progress + '%"></div></div><span class="proj-status-tag">' + p.progress + "% · " + escapeHtml(p.status) + "</span></div>"
      : '<div class="proj-bar-row"><span class="proj-status-tag">Status: ' + escapeHtml(p.status) + "</span></div>";

    el.innerHTML =
      '<div class="proj-top"><span class="proj-title">' + escapeHtml(p.title) + '</span><span class="proj-cat">' + escapeHtml(p.category) + "</span></div>" +
      '<div class="proj-detail">' + escapeHtml(p.detail) + "</div>" +
      barHtml;
    wrap.appendChild(el);
  }
}

function renderImportantDates(data) {
  const wrap = document.getElementById("importantDatesList");
  wrap.innerHTML = "";
  const wanted = new Set(["4", "6", "22", "26"]);
  const dates = state.activeTab === "Dashboard"
    ? data.importantDates.filter((d) => wanted.has(String(d.day)))
    : data.importantDates;
  for (const d of dates) {
    const row = document.createElement("div");
    row.className = "date-card-row";
    row.innerHTML =
      '<div class="date-badge tone-' + escapeHtml(d.tone || "purple") + '"><span class="date-badge-num">' + escapeHtml(d.day) + '</span><span class="date-badge-mon">' + escapeHtml(d.month) + "</span></div>" +
      '<div><div class="date-info-title">' + escapeHtml(d.title) + '</div><div class="date-info-sub">' + escapeHtml(d.sub) + "</div></div>";
    wrap.appendChild(row);
  }
}

function renderFinance(data) {
  const f = data.finance;
  const wrap = document.getElementById("financeWrap");
  const billsSummary = f.billsToCheck.map((b) => b.amount).join(" · ");

  wrap.innerHTML =
    '<div class="fin-pair">' +
      '<div class="fin-box fin-emerald">' +
        '<div class="fin-label">' + escapeHtml(f.contract.label) + "</div>" +
        '<div class="fin-amount">' + escapeHtml(f.contract.total) + "</div>" +
        '<div class="fin-sub">Dibayar ' + escapeHtml(f.contract.paid) + " (" + f.contract.paidPct + "%)</div>" +
      "</div>" +
      '<div class="fin-box fin-rose">' +
        '<div class="fin-label">Bil Perlu Semak</div>' +
        '<div class="fin-amount">' + escapeHtml(billsSummary) + "</div>" +
        '<div class="fin-sub">DigitalOcean &amp; CelcomDigi</div>' +
      "</div>" +
    "</div>" +
    '<div class="fin-banner">' +
      '<div><div class="fin-label">Baki Kontrak Rantau Panjang</div><div class="fin-banner-val">' + escapeHtml(f.contract.balance) + '</div><div class="fin-sub">' + escapeHtml(f.contract.note) + "</div></div>" +
      '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#4ade80" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M17 7h4v4"/></svg>' +
    "</div>" +
    '<div class="fin-list">' +
      f.otherVerified.map((item) =>
        '<div class="fin-row"><div class="fin-row-left"><span class="fin-row-title">' + escapeHtml(item.label) + '</span><span class="fin-row-note">' + escapeHtml(item.status) + '</span></div><span class="fin-row-amt">' + escapeHtml(item.amount) + "</span></div>"
      ).join("") +
      f.billsToCheck.map((b) =>
        '<div class="fin-row"><div class="fin-row-left"><span class="fin-row-title">' + escapeHtml(b.label) + '</span><span class="fin-row-note">' + escapeHtml(b.note) + '</span></div><span class="fin-row-amt">' + escapeHtml(b.amount) + "</span></div>"
      ).join("") +
    "</div>";
}

function getLinkIconSvg(type, color) {
  const icons = {
    drive: '<svg viewBox="0 0 24 24" fill="none" stroke="' + color + '" stroke-width="2"><path d="M8.5 3h7l5.5 9.5-3.5 6h-11L3 12.5 8.5 3z" stroke-linejoin="round"/><path d="M3 12.5h18"/></svg>',
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="' + color + '" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
    gov: '<svg viewBox="0 0 24 24" fill="none" stroke="' + color + '" stroke-width="2"><path d="M3 10h18M5 10v8M10 10v8M14 10v8M19 10v8M2 18h20M12 3l9 7H3l9-7z" stroke-linejoin="round"/></svg>',
    tender: '<svg viewBox="0 0 24 24" fill="none" stroke="' + color + '" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M2 12h20M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
    doc: '<svg viewBox="0 0 24 24" fill="none" stroke="' + color + '" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>',
    cloud: '<svg viewBox="0 0 24 24" fill="none" stroke="' + color + '" stroke-width="2"><path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/></svg>',
    car: '<svg viewBox="0 0 24 24" fill="none" stroke="' + color + '" stroke-width="2"><path d="M5 17H3v-5l2-5h14l2 5v5h-2M5 17a2 2 0 1 0 4 0M15 17a2 2 0 1 0 4 0M9 17h6"/></svg>'
  };
  return icons[type] || icons.doc;
}

function renderQuickLinks(data) {
  const wrap = document.getElementById("quickLinksGrid");
  wrap.innerHTML = "";
  for (const link of data.quickLinks) {
    const a = document.createElement("a");
    a.className = "quick-tile";
    a.href = link.url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.innerHTML =
      '<span class="quick-ico" style="box-shadow:inset 0 0 0 1px ' + link.accent + '44">' + getLinkIconSvg(link.icon, link.accent) + "</span>" +
      '<span class="quick-name">' + escapeHtml(link.name) + "</span>";
    wrap.appendChild(a);
  }
}


function siteMatches(site, filter) {
  if (filter === "Semua") return true;
  return String(site || "").split(/\s{2,}|,/).includes(filter) || String(site || "").includes(filter);
}

function renderParking(data) {
  const hp = data.hospitalParking;
  if (!hp) return;
  const filter = state.siteFilter || "Semua";
  document.getElementById("parkingChecked").textContent = "Disemak " + hp.checkedAt;

  const sites = hp.sites.filter((s) => siteMatches(s.site, filter));
  document.getElementById("pkSites").textContent = String(sites.length);
  document.getElementById("pkSitesLabel").textContent = filter === "Semua" ? "Tapak Aktif / Projek" : filter;

  const unpaidApplies = filter === "Semua" || filter === "Selgate Rawang";
  const unpaidCount = hp.payments.december.unpaidCount + hp.payments.november.unpaidCount;
  document.getElementById("pkUnpaid").textContent = unpaidApplies ? String(unpaidCount) : "—";
  document.getElementById("pkUnpaidLabel").textContent = unpaidApplies
    ? "Belum Bayar · RM" + (530 + 80)
    : "Tiada rekod bayaran";

  const reqs = hp.requests.filter((r) => siteMatches(r.site, filter));
  const openReq = reqs.filter((r) => r.title !== "Tiada permintaan tertunggak direkodkan" && r.status !== "Selesai").length;
  document.getElementById("pkRequests").textContent = String(reqs.filter((r) => r.title.startsWith("Tiada permintaan")).length ? 0 : openReq);

  const events = hp.events.filter((e) => siteMatches(e.site, filter));
  if (events.length) {
    document.getElementById("pkNext").textContent = events[0].day + " " + events[0].month;
    document.getElementById("pkNextLabel").textContent = events[0].title;
  } else {
    document.getElementById("pkNext").textContent = "—";
    document.getElementById("pkNextLabel").textContent = "Tiada acara";
  }

  const pay = document.getElementById("pkPayments");
  if (!unpaidApplies) {
    pay.innerHTML = '<div class="empty-state">Tiada rekod bayaran parkir untuk tapak ini.</div>';
  } else {
    const d = hp.payments.december;
    const n = hp.payments.november;
    pay.innerHTML =
      '<div class="pk-stat"><span>Disember belum bayar</span><strong>' + d.unpaidCount + ' orang · ' + d.unpaidAmount + '</strong></div>' +
      '<div class="pk-line">Vendor ' + d.vendorUnpaidCount + ' · ' + d.vendorUnpaidAmount + ' · Outsource ' + d.outsourceUnpaidCount + ' · ' + d.outsourceUnpaidAmount + '</div>' +
      '<div class="pk-line">Dah bayar ' + d.paidCount + ' orang · ' + d.paidAmount + ' daripada ' + d.activeAmount + '. Akhir ' + d.due + '.</div>' +
      '<div class="pk-stat"><span>November belum bayar</span><strong>' + n.unpaidCount + ' · ' + n.unpaidAmount + '</strong></div>' +
      '<div class="pk-line">' + escapeHtml(n.note) + '</div>' +
      '<div class="pk-stat"><span>Claim hospital</span><strong>Disember belum disediakan</strong></div>' +
      '<div class="pk-line">' + escapeHtml(hp.payments.hospitalClaim.november) + '</div>' +
      '<div class="pk-line">' + escapeHtml(hp.payments.hospitalClaim.december) + '</div>' +
      '<div class="pk-line">' + escapeHtml(hp.payments.hospitalClaim.pendingPasses) + '</div>' +
      '<div class="pk-line">' + escapeHtml(hp.payments.checked) + '</div>';
  }

  const reqWrap = document.getElementById("pkRequestsList");
  reqWrap.innerHTML = "";
  if (!reqs.length) reqWrap.innerHTML = '<div class="empty-state">Tiada permintaan tertunggak direkodkan.</div>';
  for (const r of reqs) {
    const pill = r.status === "Selesai" ? "pill-done" : r.status === "Perlu Tindakan" ? "pill-urgent" : "pill-blue";
    reqWrap.innerHTML += '<div class="pk-item"><div class="pk-item-top"><span class="pk-title">' + escapeHtml(r.title) + '</span><span class="pill ' + pill + '">' + escapeHtml(r.status) + '</span></div><div class="pk-line">' + escapeHtml(r.site + " · " + r.detail) + '</div></div>';
  }

  const siteWrap = document.getElementById("pkSitesList");
  siteWrap.innerHTML = "";
  for (const s of sites) {
    siteWrap.innerHTML += '<div class="pk-item"><div class="pk-item-top"><span class="pk-title">' + escapeHtml(s.title) + '</span><span class="pill pill-blue">' + escapeHtml(s.status) + '</span></div><div class="pk-line">' + escapeHtml(s.detail) + '</div></div>';
  }

  const evWrap = document.getElementById("pkEvents");
  evWrap.innerHTML = "";
  if (!events.length) evWrap.innerHTML = '<div class="empty-state">Tiada acara parkir untuk tapak ini.</div>';
  for (const e of events) {
    evWrap.innerHTML += '<div class="date-card-row"><div class="date-badge tone-purple"><span class="date-badge-num">' + escapeHtml(e.day) + '</span><span class="date-badge-mon">' + escapeHtml(e.month) + '</span></div><div><div class="date-info-title">' + escapeHtml(e.title) + '</div><div class="date-info-sub">' + escapeHtml(e.detail) + '</div></div></div>';
  }

  document.querySelectorAll("#parkingDash .bento-card").forEach((card) => {
    const ok = filter === "Semua" || siteMatches(card.dataset.site, filter);
    card.hidden = !ok;
  });
}

function renderRecentUpdates(data) {
  const wrap = document.getElementById("recentUpdatesList");
  wrap.innerHTML = "";
  const items = (data.recentUpdates || []).slice(0, 5);
  if (!items.length) {
    wrap.innerHTML = '<div class="empty-state">Tiada kemas kini direkodkan.</div>';
    return;
  }
  const allowed = new Set(["purple", "amber", "cyan", "green", "rose"]);
  for (const item of items) {
    const row = document.createElement("div");
    const tone = allowed.has(item.tone) ? item.tone : "cyan";
    row.className = "update-item";
    row.innerHTML =
      '<span class="update-date"><span class="cal-dot dot-' + tone + '"></span>' + escapeHtml(item.date) + '</span>' +
      '<span class="update-text">' + escapeHtml(item.text) + '</span>';
    wrap.appendChild(row);
  }
}


function renderSiteUpdated(data) {
  const text = data.channelUpdates?.siteLastUpdated || "";
  const el = document.getElementById("siteUpdatedText");
  if (el && text) el.innerHTML = "Kemas kini:<br>" + escapeHtml(text);
  const sources = data.channelUpdates?.sources || {};
  const map = {
    srcWaBizTime: sources.waBusiness,
    srcWaPersonalTime: sources.waPersonal,
    srcMailPersonalTime: sources.emailPersonal,
    srcMailFasurefaTime: sources.emailFasurefa
  };
  for (const [id, src] of Object.entries(map)) {
    const node = document.getElementById(id);
    if (node && src) node.textContent = src.lastUpdate || "";
  }
}

function closeUpdateSheet() {
  const sheet = document.getElementById("updateSheet");
  sheet.hidden = true;
  document.body.classList.remove("sheet-open");
}

function openUpdateSheet(key) {
  const src = state.data?.channelUpdates?.sources?.[key];
  if (!src) return;
  const items = (src.items || []).slice(0, 15);
  document.getElementById("sheetTitle").textContent = src.title;
  const count = items.length ? items.length + " kemas kini" : "Tiada kemas kini";
  document.getElementById("sheetMeta").textContent = (src.checked || "") + " · " + count;
  const list = document.getElementById("sheetList");
  list.innerHTML = "";
  if (src.note) {
    const note = document.createElement("p");
    note.className = "sheet-note";
    note.textContent = src.note;
    list.appendChild(note);
  }
  if (!items.length && !src.note) {
    list.innerHTML = '<div class="empty-state">Tiada kemas kini direkodkan.</div>';
  }
  for (const item of items) {
    const row = document.createElement("article");
    row.className = "sheet-item";
    row.innerHTML =
      '<div class="sheet-item-top"><span class="sheet-time">' + escapeHtml(item.time) + '</span><span class="sheet-from">' + escapeHtml(item.from) + '</span></div>' +
      '<div class="sheet-item-title">' + escapeHtml(item.title) + '</div>' +
      '<div class="sheet-item-detail">' + escapeHtml(item.detail) + '</div>';
    list.appendChild(row);
  }
  const sheet = document.getElementById("updateSheet");
  sheet.hidden = false;
  document.body.classList.add("sheet-open");
  document.getElementById("sheetClose").focus();
}

function applyTab(tabName) {
  state.activeTab = tabName;
  document.body.classList.toggle("tab-dashboard", tabName === "Dashboard");
  document.body.classList.toggle("tab-detail", tabName !== "Dashboard" && tabName !== "Parkir");
  document.body.classList.toggle("tab-parkir", tabName === "Parkir");
  const parkingDash = document.getElementById("parkingDash");
  if (parkingDash) parkingDash.hidden = tabName !== "Parkir";
  const kpiGrid = document.querySelector(".kpi-grid:not(.parking-kpis):not(.source-grid)");
  if (kpiGrid) kpiGrid.hidden = tabName === "Parkir";
  const sourceGrid = document.getElementById("sourceGrid");
  if (sourceGrid) sourceGrid.hidden = tabName !== "Dashboard";
  const bento = document.getElementById("bentoGrid");
  if (bento) bento.hidden = tabName === "Parkir";
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });

  const cards = Array.from(document.querySelectorAll("#bentoGrid .bento-card"));
  const visible = [];
  for (const card of cards) {
    const show = tabName !== "Parkir" && (tabName === "Dashboard" || card.dataset.section === tabName);
    card.classList.toggle("hidden-tab", !show);
    card.classList.remove("full-span");
    if (show) visible.push(card);
  }
  if (tabName !== "Dashboard") {
    for (const card of visible) card.classList.add("full-span");
  }
  if (tabName !== "Dashboard") {
    document.getElementById("bentoGrid").scrollIntoView({ behavior: "smooth", block: "start" });
  } else {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  if (state.data) {
    renderTimeline(state.data);
    renderChecklistAndDonut(state.data);
    renderProjects(state.data);
    renderImportantDates(state.data);
  }
}

function updateSearchUi() {
  const q = state.searchQuery.trim();
  const clearBtn = document.getElementById("searchClear");
  const banner = document.getElementById("searchBanner");
  const bannerText = document.getElementById("searchBannerText");

  clearBtn.hidden = !q;
  banner.hidden = !q;
  if (q) {
    bannerText.textContent = 'Menapis tugasan & projek untuk: "' + q + '"';
  }
  if (state.data) {
    renderChecklistAndDonut(state.data);
    renderProjects(state.data);
  }
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function bindEvents() {
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => applyTab(btn.dataset.tab));
  });

  document.querySelectorAll("[data-jump]").forEach((btn) => {
    btn.addEventListener("click", () => applyTab(btn.dataset.jump));
  });

  document.querySelectorAll("[data-source]").forEach((btn) => {
    btn.addEventListener("click", () => openUpdateSheet(btn.dataset.source));
  });
  document.getElementById("sheetClose").addEventListener("click", closeUpdateSheet);
  document.getElementById("updateSheet").addEventListener("click", (e) => {
    if (e.target.id === "updateSheet") closeUpdateSheet();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeUpdateSheet();
  });

  document.getElementById("menuBtn").addEventListener("click", () => applyTab("Pautan"));

  document.getElementById("urgentBellBtn").addEventListener("click", () => {
    state.taskFilter = "Segera";
    document.querySelectorAll("#taskFilterRow .chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.taskFilter === "Segera");
    });
    applyTab("Tugasan");
    if (state.data) renderChecklistAndDonut(state.data);
  });

  document.querySelectorAll("#taskFilterRow .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.taskFilter = btn.dataset.taskFilter;
      document.querySelectorAll("#taskFilterRow .chip").forEach((c) => c.classList.remove("active"));
      btn.classList.add("active");
      if (state.data) renderChecklistAndDonut(state.data);
    });
  });

  document.querySelectorAll("#projectFilterRow .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.projectFilter = btn.dataset.projFilter;
      document.querySelectorAll("#projectFilterRow .chip").forEach((c) => c.classList.remove("active"));
      btn.classList.add("active");
      if (state.data) renderProjects(state.data);
    });
  });

  document.querySelectorAll("#siteFilterRow .chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.siteFilter = btn.dataset.site;
      document.querySelectorAll("#siteFilterRow .chip").forEach((c) => c.classList.remove("active"));
      btn.classList.add("active");
      if (state.data) renderParking(state.data);
    });
  });

  document.getElementById("resetChecksBtn").addEventListener("click", () => {
    state.checked = {};
    saveChecked();
    if (state.data) renderChecklistAndDonut(state.data);
  });

  const searchInput = document.getElementById("quickSearch");
  searchInput.addEventListener("input", () => {
    state.searchQuery = searchInput.value;
    updateSearchUi();
  });

  const clearAllSearch = () => {
    searchInput.value = "";
    state.searchQuery = "";
    updateSearchUi();
  };

  document.getElementById("searchClear").addEventListener("click", clearAllSearch);
  document.getElementById("clearSearchBannerBtn").addEventListener("click", clearAllSearch);
}

async function init() {
  bindEvents();
  try {
    const res = await fetch("data.json", { cache: "no-store" });
    if (!res.ok) throw new Error("Gagal muat data.json");
    const data = await res.json();
    state.data = data;
    renderHeader(data);
    renderCalendar(data);
    renderTimeline(data);
    renderChecklistAndDonut(data);
    renderProjects(data);
    renderImportantDates(data);
    renderFinance(data);
    renderQuickLinks(data);
    renderRecentUpdates(data);
    renderSiteUpdated(data);
    renderParking(data);
    applyTab("Dashboard");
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
