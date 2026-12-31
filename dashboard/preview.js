/**
 * Bitácora 2.0 — vista previa (solo local)
 *
 * Lee window.STATIC_DASHBOARD_DATA y pinta un layout nuevo encima:
 * KPIs con tendencia, curva con marcadores, mapa de calor, tabla ordenable
 * y copiloto integrado. No toca app.js ni el dashboard publicado.
 */
(function () {
  "use strict";

  /* ================================================================== */
  /* Datos                                                              */
  /* ================================================================== */

  const DATA = window.STATIC_DASHBOARD_DATA || {};
  const ACCOUNT = DATA.account_pepperstone || {};
  const NOTES_KEY = "maro_bitacora_trade_notes_v1";
  const NOTES_PENDING_KEY = NOTES_KEY + "_pending";

  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

  const TRADES = (DATA.trades || DATA.real_trades || [])
    .map((t) => {
      const time = String(t.time || t.date || "");
      return {
        ticket: num(t.ticket || t.order),
        time,
        date: time.slice(0, 10),
        // `account` es imprescindible: el selector de cuentas filtra por este campo.
        account: String(t.account || t.terminal || "GENERAL"),
        terminal: String(t.terminal || t.account || "GENERAL"),
        symbol: String(t.symbol || "").toUpperCase(),
        type: String(t.type || "").toUpperCase(),
        lot: num(t.lot || t.volume),
        profit: num(t.profit),
        result: String(t.result || (num(t.profit) > 0 ? "WIN" : "LOSS")).toUpperCase(),
        strategy: String(t.strategy || "—"),
        comment: String(t.comment || ""),
        sl: t.sl != null ? num(t.sl) : null,
        tp: t.tp != null ? num(t.tp) : null,
        price: t.price != null ? num(t.price) : null,
        balance: t.balance != null ? num(t.balance) : null,
      };
    })
    .sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));

  const LAST_DATE = TRADES.length ? TRADES[TRADES.length - 1].date : new Date().toISOString().slice(0, 10);
  const FIRST_DATE = TRADES.length ? TRADES[0].date : LAST_DATE;

  const EQUITY = (() => {
    const curve = (DATA.equity && DATA.equity.real1000 && DATA.equity.real1000.curve) || [];
    const byDay = new Map();
    for (const p of curve) {
      const day = String(p.time || "").slice(0, 10);
      if (!day) continue;
      byDay.set(day, num(p.balance));
    }
    return [...byDay.entries()]
      .map(([time, value]) => ({ time, value }))
      .sort((a, b) => (a.time < b.time ? -1 : 1));
  })();

  /* ================================================================== */
  /* Utilidades                                                         */
  /* ================================================================== */

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  const esc = (s) =>
    String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const usd = (v, digits = 2) =>
    (v < 0 ? "−" : "") +
    "$" +
    Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

  const signed = (v, digits = 2) => (v > 0 ? "+" : "") + usd(v, digits).replace("$", "$");
  const pct = (v, d = 1) => (v == null ? "—" : v.toFixed(d) + "%");

  function shiftDays(iso, days) {
    const d = new Date(iso + "T12:00:00");
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  }

  const WEEKDAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
  const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const MONTHS_FULL = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

  function monthLabel(ym) {
    const [y, m] = String(ym).split("-");
    return MONTHS[Number(m) - 1] + " " + y.slice(2);
  }

  function monthTitle(ym) {
    const [y, m] = String(ym).split("-");
    return MONTHS_FULL[Number(m) - 1] + " " + y;
  }

  function inRange(t, desde, hasta) {
    return t.date >= desde && t.date <= hasta;
  }

  function metrics(list) {
    let wins = 0, losses = 0, gp = 0, gl = 0, profit = 0;
    let cum = 0, peak = 0, dd = 0;
    for (const t of list) {
      profit += t.profit;
      cum += t.profit;
      if (cum > peak) peak = cum;
      if (peak - cum > dd) dd = peak - cum;
      if (t.profit > 0) { wins++; gp += t.profit; }
      else if (t.profit < 0) { losses++; gl += Math.abs(t.profit); }
    }
    return {
      n: list.length,
      wins,
      losses,
      profit,
      wr: wins + losses ? (wins / (wins + losses)) * 100 : null,
      pf: gl ? gp / gl : null,
      dd,
    };
  }

  /* ================================================================== */
  /* Estado                                                             */
  /* ================================================================== */

  const state = {
    view: "resumen",
    result: "ALL",
    symbol: "ALL",
    month: null,
    text: "",
    date: null,
    sort: { key: "time", dir: -1 },
    page: 0,
    pageSize: 25,
    notes: loadNotes(),
    selected: null,
    co: {
      busy: false,
      mode: "fast",
      history: [],
      bot: (() => {
        try { return localStorage.getItem("MARO_BITACORA_BOT_EXPERT") || ""; } catch (_) { return ""; }
      })(),
    },
    botExperts: null,
    curveDays: 0,
    account: (() => {
      const lista = DATA.cuentas || [];
      const activa = lista.filter((c) => c.activa)[0];
      return (activa && activa.clave) || DATA.cuenta_activa || "ALL";
    })(),
  };

  /** Operaciones de la cuenta seleccionada (o todas). */
  function baseTrades() {
    if (!state.account || state.account === "ALL") return TRADES;
    return TRADES.filter((t) => String(t.account || "") === state.account);
  }

  /** Metadatos de las cuentas disponibles. */
  function listaCuentas() {
    if (Array.isArray(DATA.cuentas) && DATA.cuentas.length) return DATA.cuentas;
    const vistas = [...new Set(TRADES.map((t) => t.account))].filter(Boolean);
    return vistas.map((k) => ({
      clave: k,
      etiqueta: k,
      login: null,
      es_real: k !== "PEPPERSTONE_DEMO",
      activa: k === DATA.cuenta_activa,
      base_capital: 1000,
      balance: null,
      operaciones: TRADES.filter((t) => t.account === k).length,
    }));
  }

  /** Etiqueta visible de una cuenta en el selector. */
  function labelCuenta(c) {
    const icono = c.es_real ? "🔴" : "🧪";
    const ops = c.operaciones != null ? " · " + c.operaciones + " ops" : "";
    return icono + " " + (c.etiqueta || c.clave) + ops;
  }

  /** Curva acumulada a partir del capital base de la cuenta (o de todas). */
  function curvaDeCuenta(list) {
    const cs = listaCuentas();
    let base;
    if (!state.account || state.account === "ALL") {
      base = cs.reduce((s, c) => s + Number(c.base_capital || 1000), 0) || 1000;
    } else {
      const meta = cs.filter((c) => c.clave === state.account)[0] || {};
      base = Number(meta.base_capital || 1000);
    }
    let acumulado = base;
    const porDia = new Map();
    for (const t of list) {
      acumulado += Number(t.profit || 0);
      const d = String(t.time || t.date || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      // un punto por día: el gráfico exige fechas estrictamente crecientes
      porDia.set(d, Math.round(acumulado * 100) / 100);
    }
    return [...porDia.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([time, value]) => ({ time, value }));
  }

  function loadNotes() {
    try {
      return JSON.parse(localStorage.getItem(NOTES_KEY) || "{}") || {};
    } catch (_) {
      return {};
    }
  }

  function loadPending() {
    try {
      const p = JSON.parse(localStorage.getItem(NOTES_PENDING_KEY) || "{}");
      return p && typeof p === "object" ? p : {};
    } catch (_) {
      return {};
    }
  }

  function savePending(p) {
    try {
      localStorage.setItem(NOTES_PENDING_KEY, JSON.stringify(p));
    } catch (_) {}
  }

  async function postNote(key, clean) {
    try {
      const r = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, note: clean }),
      });
      return Boolean(r && r.ok);
    } catch (_) {
      return false;
    }
  }

  const noteOf = (t) => state.notes["tk_" + t.ticket] || "";

  /* Estrategia: la del bot (viene en los datos) o la que escribe el trader. */
  const stratOf = (t) => state.notes["st_" + t.ticket] || t.strategy || "";
  const stratEsBot = (t) => Boolean(t.strategy) && t.strategy !== "Entrada manual";

  async function saveStrategy(ticket, text) {
    const key = "st_" + ticket;
    const clean = String(text || "").trim();
    if (clean) state.notes[key] = clean;
    else delete state.notes[key];
    try {
      localStorage.setItem(NOTES_KEY, JSON.stringify(state.notes));
    } catch (_) {}
    const ok = await postNote(key, clean);
    const pending = loadPending();
    if (ok) delete pending[key];
    else pending[key] = clean;
    savePending(pending);
    renderTable();
    return ok;
  }

  let notesSyncing = false;
  async function syncNotes() {
    if (notesSyncing) return;
    notesSyncing = true;
    try {
      const r = await fetch("/api/notes", { cache: "no-store" });
      if (!r.ok) return;
      const d = await r.json();
      if (!d || !d.success || !d.notes) return;
      const server = Object.assign({}, d.notes);
      const pending = loadPending();

      // 1) Reenvía cambios locales pendientes (hechos sin backend o con red caída).
      for (const key of Object.keys(pending)) {
        const clean = String(pending[key] || "").trim();
        if (await postNote(key, clean)) {
          if (clean) server[key] = clean;
          else delete server[key];
          delete pending[key];
        }
      }

      // 2) Recupera notas que existan solo en este navegador (p. ej. abiertas
      //    en GitHub Pages sin /api/notes) y súbelas al almacén del servidor.
      for (const key of Object.keys(state.notes)) {
        const clean = String(state.notes[key] || "").trim();
        if (!clean || Object.prototype.hasOwnProperty.call(server, key)) continue;
        if (Object.prototype.hasOwnProperty.call(pending, key)) continue;
        if (await postNote(key, clean)) server[key] = clean;
      }

      // 3) El servidor es la fuente compartida; lo pendiente local sigue visible.
      state.notes = Object.assign({}, server);
      for (const key of Object.keys(pending)) {
        const clean = String(pending[key] || "").trim();
        if (clean) state.notes[key] = clean;
        else delete state.notes[key];
      }
      try {
        localStorage.setItem(NOTES_KEY, JSON.stringify(state.notes));
      } catch (_) {}
      savePending(pending);
      renderTable();
    } catch (_) {
    } finally {
      notesSyncing = false;
    }
  }

  async function saveNote(ticket, text) {
    const key = "tk_" + ticket;
    const clean = String(text || "").trim();
    if (clean) state.notes[key] = clean;
    else delete state.notes[key];
    try {
      localStorage.setItem(NOTES_KEY, JSON.stringify(state.notes));
    } catch (_) {}
    const ok = await postNote(key, clean);
    const pending = loadPending();
    if (ok) delete pending[key];
    else pending[key] = clean;
    savePending(pending);
    renderTable();
    return ok;
  }

  /* ================================================================== */
  /* KPIs                                                               */
  /* ================================================================== */

  function sparkline(values, color) {
    if (!values || values.length < 2) return "";
    const w = 120, h = 30, pad = 3;
    const min = Math.min(...values), max = Math.max(...values);
    const span = max - min || 1;
    const step = (w - pad * 2) / (values.length - 1);
    const pts = values.map((v, i) => {
      const x = pad + i * step;
      const y = h - pad - ((v - min) / span) * (h - pad * 2);
      return x.toFixed(1) + "," + y.toFixed(1);
    });
    const id = "g" + Math.random().toString(36).slice(2, 8);
    return (
      '<svg class="spark" viewBox="0 0 ' + w + " " + h + '" preserveAspectRatio="none">' +
      '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="' + color + '" stop-opacity=".28"/>' +
      '<stop offset="100%" stop-color="' + color + '" stop-opacity="0"/>' +
      "</linearGradient></defs>" +
      '<polygon points="' + pts.join(" ") + " " + (w - pad) + "," + h + " " + pad + "," + h + '" fill="url(#' + id + ')"/>' +
      '<path d="M' + pts.join(" L") + '" stroke="' + color + '"/>' +
      "</svg>"
    );
  }

  function deltaChip(value, kind, suffix) {
    if (value == null || !Number.isFinite(value)) return '<span class="delta flat">—</span>';
    const good = kind === "inverse" ? value <= 0 : value >= 0;
    const cls = Math.abs(value) < 0.005 ? "flat" : good ? "" : "down";
    const sign = value > 0 ? "+" : "";
    return '<span class="delta ' + cls + '">' + sign + value.toFixed(1) + (suffix || "") + "</span>";
  }

  function renderKpis() {
    // La ventana de 30 días se mide contra la última operación de la cuenta elegida.
    const ref = (() => {
      const l = baseTrades();
      return l.length ? l[l.length - 1].date : LAST_DATE;
    })();
    const desde = shiftDays(ref, -29);
    const prevDesde = shiftDays(desde, -30);
    const prevHasta = shiftDays(desde, -1);

    const cur = metrics(baseTrades().filter((t) => inRange(t, desde, ref)));
    const prev = metrics(baseTrades().filter((t) => inRange(t, prevDesde, prevHasta)));

    const metaSel = listaCuentas().filter((c) => c.clave === state.account)[0] || null;
    const cuentaUnica = Boolean(state.account && state.account !== "ALL");
    const curvaSel = curvaDeCuenta(baseTrades());

    let balance;
    if (cuentaUnica && metaSel) {
      balance = num(metaSel.balance);
      // Una cuenta con saldo 0 (p. ej. retirado) se muestra con su resultado de capital.
      if (!balance && curvaSel.length) balance = curvaSel[curvaSel.length - 1].value;
      if (!balance) balance = num(metaSel.base_capital);
    } else {
      balance = num(ACCOUNT.balance) || (EQUITY.length ? EQUITY[EQUITY.length - 1].value : 0);
    }
    const balSpark = (cuentaUnica ? curvaSel : EQUITY).slice(-30).map((p) => p.value);

    // Serie mensual para las tendencias de calidad (WR, PF, DD).
    const monthKeys = [...new Set(baseTrades().map((t) => t.date.slice(0, 7)))].sort();
    const monthly = monthKeys.map((m) => ({
      m,
      ...metrics(baseTrades().filter((t) => t.date.slice(0, 7) === m)),
    })).slice(-8);

    const dayMap = new Map();
    for (const t of baseTrades()) {
      if (!inRange(t, desde, ref)) continue;
      dayMap.set(t.date, (dayMap.get(t.date) || 0) + t.profit);
    }
    let acc = 0;
    const pnlSpark = [...dayMap.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, v]) => (acc += v));

    const kpis = [
      {
        label: "Balance",
        value: usd(balance),
        unit: "USD",
        delta: '<span class="delta flat">MT5 · ' + esc((cuentaUnica && metaSel ? metaSel.login : ACCOUNT.login) || "—") + "</span>",
        spark: sparkline(balSpark, "#00e5ff"),
        cls: "cyan",
      },
      {
        label: "P&L 30 días",
        value: usd(cur.profit),
        unit: "",
        delta: deltaChip(cur.profit - prev.profit, "normal", " vs 30d prev"),
        spark: sparkline(pnlSpark.length ? pnlSpark : [0, 0], cur.profit >= 0 ? "#00e676" : "#ff2d55"),
      },
      {
        label: "Win rate",
        value: cur.wr == null ? "—" : cur.wr.toFixed(1),
        unit: "%",
        delta: deltaChip(cur.wr != null && prev.wr != null ? cur.wr - prev.wr : null, "normal", " pp"),
        spark: sparkline(monthly.map((m) => m.wr || 0), "#8b5cf6"),
      },
      {
        label: "Profit factor",
        value: cur.pf == null ? "—" : cur.pf.toFixed(2),
        unit: "",
        delta: deltaChip(cur.pf != null && prev.pf != null ? cur.pf - prev.pf : null, "normal", ""),
        spark: sparkline(monthly.map((m) => m.pf || 0), "#ffd700"),
      },
      {
        label: "Drawdown máx",
        value: usd(cur.dd),
        unit: "",
        delta: deltaChip(cur.dd - prev.dd, "inverse", ""),
        spark: sparkline(monthly.map((m) => m.dd || 0), "#ff2d55"),
      },
    ];

    $("#kpis").innerHTML = kpis
      .map(
        (k) =>
          '<article class="kpi ' + (k.cls || "") + '">' +
          '<div class="kpi-label">' + k.label + "</div>" +
          '<div class="kpi-value">' + k.value + (k.unit ? "<small>" + k.unit + "</small>" : "") + "</div>" +
          '<div class="kpi-row">' + k.delta + "</div>" +
          k.spark +
          "</article>"
      )
      .join("");
  }

  /* ================================================================== */
  /* Curva                                                              */
  /* ================================================================== */

  let chart = null;
  let areaSeries = null;

  function renderChart() {
    const wrap = $("#equityChart");
    if (!wrap || !window.LightweightCharts) return;

    const from = state.curveDays ? shiftDays(LAST_DATE, -state.curveDays + 1) : "";
    // La curva se construye con las operaciones de la cuenta seleccionada.
    const fuente = curvaDeCuenta(baseTrades());
    const series = fuente.filter((p) => !from || p.time >= from);

    if (!chart) {
      chart = LightweightCharts.createChart(wrap, {
        width: wrap.clientWidth,
        height: wrap.clientHeight,
        layout: {
          background: { type: "solid", color: "transparent" },
          textColor: "#7b8aa0",
          fontFamily: "Outfit, sans-serif",
          fontSize: 11,
        },
        grid: {
          vertLines: { color: "rgba(255,255,255,.035)" },
          horzLines: { color: "rgba(255,255,255,.035)" },
        },
        rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.14, bottom: 0.14 } },
        timeScale: {
          borderVisible: false,
          rightOffset: 4,
          fixLeftEdge: true,
          tickMarkFormatter: (time) => {
            const iso =
              typeof time === "string"
                ? time
                : time.year + "-" + String(time.month).padStart(2, "0") + "-" + String(time.day).padStart(2, "0");
            const [y, m, d] = iso.split("-");
            return Number(d) + " " + MONTHS[Number(m) - 1];
          },
        },
        crosshair: {
          mode: LightweightCharts.CrosshairMode.Normal,
          vertLine: { color: "rgba(0,229,255,.28)", labelBackgroundColor: "#0b1019" },
          horzLine: { color: "rgba(0,229,255,.28)", labelBackgroundColor: "#0b1019" },
        },
      });

      areaSeries = chart.addAreaSeries({
        lineColor: "#00e5ff",
        lineWidth: 2,
        topColor: "rgba(0,229,255,.22)",
        bottomColor: "rgba(0,229,255,0)",
        priceLineVisible: false,
        lastValueVisible: true,
      });

      const ro = new ResizeObserver(() => {
        chart.applyOptions({ width: wrap.clientWidth, height: wrap.clientHeight });
      });
      ro.observe(wrap);
    }

    areaSeries.setData(series);

    const fromDate = state.curveDays ? shiftDays(LAST_DATE, -state.curveDays + 1) : FIRST_DATE;
    const inWindow = baseTrades().filter((t) => t.date >= fromDate).sort((a, b) => Math.abs(b.profit) - Math.abs(a.profit)).slice(0, 30);
    areaSeries.setMarkers(
      inWindow.map((t) => ({
        time: t.date,
        position: t.profit >= 0 ? "aboveBar" : "belowBar",
        color: t.profit >= 0 ? "#00e676" : "#ff2d55",
        shape: "circle",
        size: 1,
      }))
    );

    chart.timeScale().fitContent();
  }

  /* ================================================================== */
  /* Alertas                                                            */
  /* ================================================================== */

  function renderAlerts() {
    const all = metrics(baseTrades());
    const byDay = new Map();
    for (const t of baseTrades()) {
      const key = WEEKDAYS[new Date(t.date + "T12:00:00").getDay()];
      const m = byDay.get(key) || { profit: 0, n: 0 };
      m.profit += t.profit;
      m.n++;
      byDay.set(key, m);
    }
    const worstDay = [...byDay.entries()].sort((a, b) => a[1].profit - b[1].profit)[0];

    const byStrat = new Map();
    for (const t of baseTrades()) {
      const m = byStrat.get(stratOf(t)) || [];
      m.push(t);
      byStrat.set(t.strategy, m);
    }
    const worstStrat = [...byStrat.entries()]
      .map(([k, v]) => ({ name: k, ...metrics(v) }))
      .filter((s) => s.n >= 10)
      .sort((a, b) => a.profit - b.profit)[0];

    const worstTrade = baseTrades().reduce((a, b) => (b.profit < a.profit ? b : a), baseTrades()[0]);

    let streak = 0;
    let streakType = null;
    for (let i = baseTrades().length - 1; i >= 0; i--) {
      if (streakType === null) streakType = baseTrades()[i].profit > 0 ? "WIN" : "LOSS";
      if ((baseTrades()[i].profit > 0 ? "WIN" : "LOSS") !== streakType) break;
      streak++;
    }

    const items = [];
    if (worstDay) {
      items.push({
        cls: "bad",
        title: worstDay[0] + ": " + usd(worstDay[1].profit),
        text: worstDay[1].n + " operaciones. Es tu peor día de la semana en el histórico.",
      });
    }
    if (worstStrat) {
      items.push({
        cls: "warn",
        title: worstStrat.name + " · PF " + (worstStrat.pf || 0).toFixed(2),
        text: worstStrat.losses + " pérdidas en " + worstStrat.n + " ops. Pérdida neta " + usd(worstStrat.profit) + ".",
      });
    }
    if (worstTrade) {
      items.push({
        cls: "bad",
        title: "Peor operación: " + usd(worstTrade.profit),
        text: "#" + worstTrade.ticket + " · " + worstTrade.symbol + " · " + worstTrade.date,
      });
    }
    items.push({
      cls: streakType === "LOSS" ? "warn" : "good",
      title: "Racha actual: " + streak + " " + (streakType === "LOSS" ? "pérdidas" : "ganancias"),
      text: "Histórico: " + all.wins + " ganadas / " + all.losses + " perdidas (" + pct(all.wr) + ").",
    });

    $("#alerts").innerHTML = items
      .map(
        (i) =>
          '<li class="' + i.cls + '"><strong>' + esc(i.title) + "</strong><span>" + esc(i.text) + "</span></li>"
      )
      .join("");
  }

  /* ================================================================== */
  /* Mapa de calor                                                      */
  /* ================================================================== */

  function renderHeat() {
    const end = new Date(LAST_DATE + "T12:00:00");
    const dow = (end.getDay() + 6) % 7; // lunes = 0
    const endMonday = new Date(end);
    endMonday.setDate(end.getDate() - dow);

    const weeks = 30;
    const start = new Date(endMonday);
    start.setDate(endMonday.getDate() - (weeks - 1) * 7);

    const dayProfit = new Map();
    for (const t of baseTrades()) {
      dayProfit.set(t.date, (dayProfit.get(t.date) || 0) + t.profit);
    }
    const maxAbs = Math.max(1, ...[...dayProfit.values()].map((v) => Math.abs(v)));

    let html = "";
    for (let i = 0; i < weeks * 7; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const iso = d.toISOString().slice(0, 10);
      if (iso > LAST_DATE) {
        html += '<i class="empty"></i>';
        continue;
      }
      const v = dayProfit.has(iso) ? dayProfit.get(iso) : null;
      let cls = "";
      if (v != null) {
        const level = Math.min(4, Math.max(1, Math.ceil((Math.abs(v) / maxAbs) * 4)));
        cls = v >= 0 ? "g" + level : "r" + level;
      }
      const label = iso + (v == null ? " · sin operaciones" : " · " + usd(v));
      html += '<i class="' + cls + '" data-date="' + iso + '" title="' + esc(label) + '"></i>';
    }

    const heat = $("#heat");
    heat.innerHTML = html;
    heat.onclick = (e) => {
      const cell = e.target.closest("i[data-date]");
      if (!cell) return;
      if (!cell.className) return; // día sin operaciones
      state.date = cell.dataset.date;
      state.page = 0;
      renderTable();
      goTo("operaciones");
    };
  }

  /* ================================================================== */
  /* Rendimiento mensual                                                */
  /* ================================================================== */

  /* Capital inicial del mes cuando no se puede encadenar desde el mes anterior. */
  const CAPITAL_INICIAL_MES = {
    PEPPERSTONE: { "2026-02": 100, "2026-03": 92.28, "2026-04": 113.75, "2026-05": 250, "2026-06": 500, "2026-07": 1000, "2026-08": 1000, "2026-09": 2000, "2026-10": 3000 },
  };
  /* Meses que no se muestran para la cuenta (diciembre real: se operó solo la demo). */
  const MESES_OMITIDOS = {
    PEPPERSTONE: ["2026-12"],
  };

  function redondo2(v) { return Math.round(v * 100) / 100; }

  /* Rendimiento mensual de una cuenta: cada % se calcula sobre el capital inicial del mes. */
  function seriePorCuenta(clave, list, baseCapital) {
    const fuente = (DATA.monthly_analytics || {})[clave];
    const capIni = CAPITAL_INICIAL_MES[clave] || {};
    const omitidos = MESES_OMITIDOS[clave] || [];
    /* Resultado mensual oficial (incluye comisión y swap) cuando la cuenta lo tiene. */
    const oficial = new Map();
    if (fuente && Array.isArray(fuente.monthly_series)) {
      for (const s of fuente.monthly_series) {
        oficial.set(s.month, { profit: Number(s.profit_usd || 0), ops: Number(s.total_trades || 0) });
      }
    }
    const map = new Map();
    for (const t of list) {
      const m = String(t.date || "").slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(m) || omitidos.includes(m) || oficial.has(m)) continue;
      const e = map.get(m) || { profit: 0, ops: 0 };
      e.profit += Number(t.profit || 0);
      e.ops += 1;
      map.set(m, e);
    }
    for (const [m, v] of oficial) if (!omitidos.includes(m)) map.set(m, v);

    let bal = null;
    return [...map.keys()].sort().map((m) => {
      if (capIni[m] != null) bal = capIni[m];
      if (bal == null) bal = baseCapital;
      const inicio = bal;
      const e = map.get(m);
      bal = inicio + e.profit;
      return { month: m, inicio: inicio, profit_usd: redondo2(e.profit), total_trades: e.ops };
    });
  }

  function monthlySeries() {
    // Se calcula por cuenta con sus operaciones; con "Todas las cuentas" se suman
    // el resultado y el capital inicial de cada cuenta por mes.
    const cs = listaCuentas();
    const sel = !state.account || state.account === "ALL" ? cs : cs.filter((c) => c.clave === state.account);
    const agg = new Map();
    let capitalTotal = 0;
    for (const c of sel) {
      const list = TRADES.filter((t) => String(t.account || "") === c.clave);
      const serie = seriePorCuenta(c.clave, list, Number(c.base_capital || 1000));
      if (serie.length) capitalTotal += serie[0].inicio;
      for (const s of serie) {
        const e = agg.get(s.month) || { month: s.month, inicio: 0, profit: 0, ops: 0 };
        e.inicio += s.inicio;
        e.profit += s.profit_usd;
        e.ops += s.total_trades;
        agg.set(s.month, e);
      }
    }

    const series = [...agg.values()]
      .sort((a, b) => (a.month < b.month ? -1 : 1))
      .map((e) => ({
        month: e.month,
        profit_usd: redondo2(e.profit),
        total_trades: e.ops,
        profit_pct: redondo2((e.profit / e.inicio) * 100),
        deposit_usd: redondo2(e.inicio),
      }));

    const totalProfit = series.reduce((s, e) => s + e.profit_usd, 0);
    const total = capitalTotal ? redondo2((totalProfit / capitalTotal) * 100) : 0;
    return { series, total: total, deposits: 0 };
  }

  function renderMonths() {
    const box = $("#months");
    if (!box) return;

    const { series, total } = monthlySeries();
    if (!series.length) {
      box.innerHTML = '<p style="font-size:12px;color:var(--txt-3)">Sin datos mensuales.</p>';
      return;
    }

    const maxAbs = Math.max(1, ...series.map((s) => Math.abs(num(s.profit_pct))));

    box.innerHTML = series
      .map((s) => {
        const v = num(s.profit_pct);
        const ops = num(s.total_trades);
        const dir = v > 0.005 ? "up" : v < -0.005 ? "down" : "flat";
        const width = Math.min(50, (Math.abs(v) / maxAbs) * 50);
        const [y, m] = s.month.split("-");
        const title =
          MONTHS_FULL[Number(m) - 1] + " " + y +
          " · " + (v >= 0 ? "+" : "") + v.toFixed(2) + "%" +
          " · " + usd(num(s.profit_usd)) +
          " · " + ops + " op" + (ops === 1 ? "" : "s") +
          " · capital inicial " + usd(num(s.deposit_usd), 0);
        return (
          '<div class="month-row ' + (ops === 0 ? "noops " : "") + (s.month === state.month ? "now" : "") +
          '" data-month="' + s.month + '" title="' + esc(title) + '">' +
          '<span class="m">' + MONTHS[Number(m) - 1] + " " + y.slice(2) + "</span>" +
          '<span class="mbar"><i class="' + dir + '" style="width:' + width.toFixed(1) + '%"></i></span>' +
          "<b class=\"" + dir + '">' + (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1) + "%</b>" +
          "</div>"
        );
      })
      .join("");

    const best = series.reduce((a, b) => (num(b.profit_pct) > num(a.profit_pct) ? b : a));
    const worst = series.reduce((a, b) => (num(b.profit_pct) < num(a.profit_pct) ? b : a));
    const fmt = (s) => MONTHS[Number(s.month.split("-")[1]) - 1] + " " + (num(s.profit_pct) >= 0 ? "+" : "−") + Math.abs(num(s.profit_pct)).toFixed(1) + "%";
    const totalCls = num(total) > 0 ? "up" : num(total) < 0 ? "down" : "";

    $("#monthsFoot").innerHTML =
      "<span>Mejor <b class=\"up\">" + fmt(best) + "</b></span>" +
      "<span>Peor <b class=\"down\">" + fmt(worst) + "</b></span>" +
      "<span>Acumulado <b class=\"" + totalCls + "\">" + (num(total) >= 0 ? "+" : "−") + Math.abs(num(total)).toFixed(1) + "%</b></span>";

    box.onclick = (e) => {
      const row = e.target.closest(".month-row");
      if (!row) return;
      const m = row.dataset.month;
      state.month = state.month === m ? null : m;
      state.date = null;
      state.page = 0;
      renderTable();
      goTo("operaciones");
    };
  }

  /* ================================================================== */
  /* Desglose                                                           */
  /* ================================================================== */

  function barRow(label, value, max) {
    const width = max ? Math.min(100, (Math.abs(value) / max) * 100) : 0;
    const dir = value >= 0 ? "up" : "down";
    return (
      '<div class="break-row"><span title="' + esc(label) + '">' + esc(label) + "</span>" +
      '<div class="break-track"><div class="break-bar ' + dir + '" style="width:' + width.toFixed(1) + '%"></div></div>' +
      '<em class="' + dir + '">' + (value >= 0 ? "+" : "") + usd(value, 0) + "</em></div>"
    );
  }

  function renderBreakdown() {
    const byStrat = new Map();
    const byDow = new Map();
    for (const t of baseTrades()) {
      // Usar la misma clave (incluye notas personalizadas) para leer y guardar.
      const key = stratOf(t);
      const s = byStrat.get(key) || { p: 0, n: 0 };
      s.p += t.profit;
      s.n++;
      byStrat.set(key, s);

      const d = WEEKDAYS[new Date(t.date + "T12:00:00").getDay()];
      const w = byDow.get(d) || 0;
      byDow.set(d, w + t.profit);
    }

    const strats = [...byStrat.entries()]
      .map(([k, v]) => ({ k, ...v }))
      .sort((a, b) => Math.abs(b.p) - Math.abs(a.p))
      .slice(0, 8);
    const dows = [...byDow.entries()].sort((a, b) => b[1] - a[1]);

    const maxS = Math.max(1, ...strats.map((s) => Math.abs(s.p)));
    const maxD = Math.max(1, ...dows.map((d) => Math.abs(d[1])));

    $("#breakdown").innerHTML =
      '<div class="break-block"><h3>Estrategia</h3>' +
      strats.map((s) => barRow(s.k.length > 18 ? s.k.slice(0, 17) + "…" : s.k, s.p, maxS)).join("") +
      '</div><div class="break-block"><h3>Día de la semana</h3>' +
      dows.map(([k, v]) => barRow(k, v, maxD)).join("") +
      "</div>";
  }

  /* ================================================================== */
  /* Tabla                                                              */
  /* ================================================================== */

  function filteredTrades() {
    const q = state.text.toLowerCase();
    return baseTrades().filter((t) => {
      if (state.symbol !== "ALL" && t.symbol !== state.symbol) return false;
      if (state.result !== "ALL" && t.result !== state.result) return false;
      if (state.month && t.date.slice(0, 7) !== state.month) return false;
      if (state.date && t.date !== state.date) return false;
      if (!q) return true;
      return (
        String(t.ticket).includes(q) ||
        t.symbol.toLowerCase().includes(q) ||
        stratOf(t).toLowerCase().includes(q) ||
        t.result.toLowerCase().includes(q) ||
        t.date.includes(q) ||
        noteOf(t).toLowerCase().includes(q)
      );
    });
  }

  function sortedTrades(list) {
    const { key, dir } = state.sort;
    const copy = list.slice();
    copy.sort((a, b) => {
      let va = a[key], vb = b[key];
      if (key === "strategy") { va = stratOf(a); vb = stratOf(b); }
      if (typeof va === "string") return va < vb ? -dir : va > vb ? dir : 0;
      return (va - vb) * dir;
    });
    return copy;
  }

  function renderTable() {
    const list = sortedTrades(filteredTrades());
    const totalPages = Math.max(1, Math.ceil(list.length / state.pageSize));
    if (state.page >= totalPages) state.page = totalPages - 1;
    const start = state.page * state.pageSize;
    const page = list.slice(start, start + state.pageSize);

    $("#tableSub").textContent =
      list.length + " de " + baseTrades().length + " operaciones" +
      (state.date ? " · " + state.date : "") +
      (state.month ? " · " + monthLabel(state.month) : "") +
      (state.symbol !== "ALL" ? " · " + state.symbol : "") +
      (state.result !== "ALL" ? " · " + (state.result === "WIN" ? "ganadas" : "perdidas") : "");

    $("#tbody").innerHTML = page
      .map((t) => {
        const up = t.profit >= 0;
        const note = noteOf(t);
        return (
          '<tr data-ticket="' + t.ticket + '" class="' + (state.selected === t.ticket ? "sel" : "") + '">' +
          '<td class="date">' + esc(t.time.slice(0, 16)) + "</td>" +
          '<td class="ticket">#' + t.ticket + "</td>" +
          '<td class="sym">' + esc(t.symbol) + "</td>" +
          '<td><span class="tag ' + (t.type === "BUY" ? "buy" : "sell") + '">' + esc(t.type) + "</span></td>" +
          '<td class="num">' + t.lot.toFixed(2) + "</td>" +
          '<td><span class="tag ' + (up ? "win" : "loss") + '">' + (up ? "WIN" : "LOSS") + "</span></td>" +
          '<td class="pnl ' + (up ? "up" : "down") + '">' + (up ? "+" : "") + usd(t.profit) + "</td>" +
          '<td><input class="strat-input' + (stratEsBot(t) ? " is-bot" : "") + '" data-ticket="' + t.ticket +
            '" value="' + esc(stratOf(t)) + '" placeholder="Escribir estrategia…" title="' +
            (stratEsBot(t) ? "Detectada del bot · puedes cambiarla" : "Operación manual · escribe la estrategia") +
            '"></td>' +
          '<td><div class="note-mini ' + (note ? "has" : "none") + '">' + esc(note || "Agregar nota…") + "</div></td>" +
          "</tr>"
        );
      })
      .join("");

    $("#pageInfo").textContent =
      "Página " + (state.page + 1) + " de " + totalPages + " · " + state.pageSize + " por página";
    $("#prevPage").disabled = state.page === 0;
    $("#nextPage").disabled = state.page >= totalPages - 1;

    $$("#tbody tr").forEach((tr) => {
      tr.onclick = () => openDrawer(num(tr.dataset.ticket));
    });

    // Columna Estrategia: celda editable en línea (como la nota)
    $$("#tbody .strat-input").forEach((inp) => {
      inp.addEventListener("click", (e) => e.stopPropagation());
      inp.addEventListener("mousedown", (e) => e.stopPropagation());
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          inp.blur();
        } else if (e.key === "Escape") {
          const tk = num(inp.dataset.ticket);
          const t = baseTrades().filter((x) => x.ticket === tk)[0];
          inp.value = t ? stratOf(t) : "";
          inp.blur();
        }
      });
      inp.addEventListener("blur", () => {
        const tk = num(inp.dataset.ticket);
        const t = baseTrades().filter((x) => x.ticket === tk)[0];
        const antes = t ? stratOf(t) : "";
        if (inp.value.trim() !== antes) saveStrategy(tk, inp.value);
      });
    });

    $$(".trades thead th[data-sort]").forEach((th) => {
      th.style.color = th.dataset.sort === state.sort.key ? "var(--cyan)" : "";
    });

    $$(".month-row").forEach((r) => r.classList.toggle("now", r.dataset.month === state.month));
    coRenderContext();
  }

  /* ================================================================== */
  /* Drawer                                                             */
  /* ================================================================== */

  function openDrawer(ticket) {
    const t = TRADES.find((x) => x.ticket === ticket);
    if (!t) return;
    closeChat();
    state.selected = ticket;
    renderTable();

    $("#dTitle").textContent = "#" + t.ticket;
    const up = t.profit >= 0;
    $("#dBody").innerHTML =
      '<div class="dgrid">' +
      "<div><span>Fecha</span><strong>" + esc(t.time) + "</strong></div>" +
      "<div><span>Símbolo</span><strong>" + esc(t.symbol) + "</strong></div>" +
      "<div><span>Tipo</span><strong>" + esc(t.type) + "</strong></div>" +
      "<div><span>Lote</span><strong>" + t.lot.toFixed(2) + "</strong></div>" +
      "<div><span>Resultado</span><strong class=\"" + (up ? "up" : "down") + "\">" + (up ? "+" : "") + usd(t.profit) + "</strong></div>" +
      "<div><span>Estrategia</span><strong>" + esc(stratOf(t) || "—") + "</strong></div>" +
      "<div><span>Entrada</span><strong>" + (t.price || "—") + "</strong></div>" +
      "<div><span>SL / TP</span><strong>" + (t.sl || "—") + " / " + (t.tp || "—") + "</strong></div>" +
      "</div>" +
      (t.comment ? "<h3>Comentario MT5</h3><p style=\"font-size:12px;color:var(--txt-2)\">" + esc(t.comment) + "</p>" : "") +
      "<h3>Tu nota</h3>" +
      '<textarea class="drawer-note" id="dNote" placeholder="Qué viste, qué hiciste, qué repetirías…">' + esc(noteOf(t)) + "</textarea>" +
      '<div class="drawer-actions">' +
      '<button class="btn-primary" id="dSave">Guardar nota</button>' +
      '<button class="btn-ghost" id="dAsk">Preguntar a Centinela</button>' +
      '<span class="drawer-saved" id="dSaved">✓ guardado</span>' +
      "</div>";

    $("#dSave").onclick = async () => {
      const ok = await saveNote(t.ticket, $("#dNote").value);
      const s = $("#dSaved");
      s.textContent = ok ? "✓ guardado" : "⚠ guardado en este navegador · se sincronizará al reconectar";
      s.style.color = ok ? "" : "#f59e0b";
      s.style.opacity = "1";
      setTimeout(() => (s.style.opacity = "0"), ok ? 1400 : 3200);
    };

    $("#dNote").onkeydown = (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        $("#dSave").click();
      }
    };

    $("#dAsk").onclick = () => {
      closeDrawer();
      askCopilot("Explícame la operación #" + t.ticket + ": qué pasó y qué patrón muestra.");
    };

    $("#drawer").classList.add("open");
    $("#drawerScrim").classList.add("open");
  }

  function closeDrawer() {
    $("#drawer").classList.remove("open");
    $("#drawerScrim").classList.remove("open");
    state.selected = null;
    renderTable();
  }

  /* ================================================================== */
  /* Vistas y navegación                                                */
  /* ================================================================== */

  const VIEW_TITLES = {
    resumen: "Resumen",
    curva: "Curva",
    operaciones: "Operaciones",
    riesgo: "Riesgo",
    radar: "Radar",
  };

  function goTo(view) {
    if (view === "radar") {
      // Ambas páginas viven en el mismo origen: /bitacora.html y /bitacora/radar.html
      const local = window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost";
      window.open(
        local ? "/bitacora/radar.html" : "https://bitacora-radar.vercel.app/",
        "_blank",
        "noopener"
      );
      return;
    }
    state.view = view;
    $("#crumbNow").textContent = VIEW_TITLES[view] || view;
    $$(".rail-item").forEach((b) => b.classList.toggle("active", b.dataset.view === view));

    const target = {
      resumen: $("#main"),
      curva: $("#cardCurva"),
      operaciones: $("#cardOperaciones"),
      riesgo: $("#cardRiesgo"),
    }[view];

    if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  /* ================================================================== */
  /* Copiloto                                                           */
  /* ================================================================== */

  let talkTimer = null;

  function openChat() {
    $(".app").classList.add("chat-open");
    $("#copilot").setAttribute("aria-hidden", "false");
    $("#auraBubble").classList.add("hide");
    posicionarCopiloto();
    requestAnimationFrame(posicionarCopiloto);
    setTimeout(() => $("#coInput").focus(), 260);
  }

  function closeChat() {
    $(".app").classList.remove("chat-open");
    $("#copilot").setAttribute("aria-hidden", "true");
    $("#auraBubble").classList.remove("hide");
    stopSpeech();
  }

  function toggleChat() {
    $(".app").classList.contains("chat-open") ? closeChat() : openChat();
  }

  /* ------------------ Aura flotante: arrastre con el mouse ------------------ */

  const AURA_POS_KEY = "maro_aura_pos_v1";
  const auraDrag = { activo: false, movido: false, x0: 0, y0: 0, ox: 0, oy: 0, suprimirClick: false };

  const clamp = (v, min, max) => Math.min(Math.max(v, min), max);

  /** Coloca el panel del copiloto junto a Aura (a su izquierda, o derecha si no cabe). */
  function posicionarCopiloto() {
    const panel = $("#copilot");
    const aura = $("#aura");
    if (!panel || !aura) return;
    if (!$(".app").classList.contains("chat-open")) return;

    const r = aura.getBoundingClientRect();
    const pw = panel.offsetWidth || 382;
    const ph = panel.offsetHeight || Math.min(664, window.innerHeight - 36);

    let left = r.left - pw - 16;
    if (left < 12) left = r.right + 16;
    left = clamp(left, 12, Math.max(12, window.innerWidth - pw - 12));

    const top = clamp(window.innerHeight - ph - 18, 12, Math.max(12, window.innerHeight - ph - 12));

    panel.style.left = left + "px";
    panel.style.top = top + "px";
    panel.style.right = "auto";
    panel.style.bottom = "auto";
  }

  function guardarPosAura(x, y) {
    const aura = $("#aura");
    if (!aura) return;
    aura.style.left = x + "px";
    aura.style.top = y + "px";
    aura.style.right = "auto";
    aura.style.bottom = "auto";
    aura.classList.add("dragged");
    try {
      localStorage.setItem(AURA_POS_KEY, JSON.stringify({ x: Math.round(x), y: Math.round(y) }));
    } catch (_) {}
    posicionarCopiloto();
  }

  function restaurarPosAura() {
    const aura = $("#aura");
    if (!aura) return;
    let p = null;
    try {
      p = JSON.parse(localStorage.getItem(AURA_POS_KEY) || "null");
    } catch (_) {}
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;

    const w = aura.offsetWidth || 172;
    const h = aura.offsetHeight || 240;
    guardarPosAura(
      clamp(p.x, 2, window.innerWidth - w - 2),
      clamp(p.y, 2, window.innerHeight - h - 2)
    );
  }

  function montarArrastreAura() {
    const aura = $("#aura");
    const btn = $("#auraBtn");
    if (!aura || !btn) return;

    btn.style.touchAction = "none";

    btn.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      auraDrag.activo = true;
      auraDrag.movido = false;
      const r = aura.getBoundingClientRect();
      auraDrag.ox = r.left;
      auraDrag.oy = r.top;
      auraDrag.x0 = e.clientX;
      auraDrag.y0 = e.clientY;
      try { btn.setPointerCapture(e.pointerId); } catch (_) {}
    });

    btn.addEventListener("pointermove", (e) => {
      if (!auraDrag.activo) return;
      const dx = e.clientX - auraDrag.x0;
      const dy = e.clientY - auraDrag.y0;
      if (!auraDrag.movido && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) {
        auraDrag.movido = true;
        aura.classList.add("dragging");
      }
      if (!auraDrag.movido) return;
      e.preventDefault();
      const w = aura.offsetWidth;
      const h = aura.offsetHeight;
      guardarPosAura(
        clamp(auraDrag.ox + dx, 2, window.innerWidth - w - 2),
        clamp(auraDrag.oy + dy, 2, window.innerHeight - h - 2)
      );
    });

    const soltar = () => {
      if (!auraDrag.activo) return;
      auraDrag.activo = false;
      aura.classList.remove("dragging");
      if (auraDrag.movido) {
        // evita que el arrastre dispare el clic que abre/cierra el chat
        auraDrag.suprimirClick = true;
        setTimeout(() => { auraDrag.suprimirClick = false; }, 80);
      }
    };
    btn.addEventListener("pointerup", soltar);
    btn.addEventListener("pointercancel", soltar);

    // Al redimensionar, Aura y el panel se mantienen dentro de la ventana
    window.addEventListener("resize", () => {
      if (!aura.classList.contains("dragged")) return;
      const r = aura.getBoundingClientRect();
      const w = aura.offsetWidth;
      const h = aura.offsetHeight;
      guardarPosAura(
        clamp(r.left, 2, window.innerWidth - w - 2),
        clamp(r.top, 2, window.innerHeight - h - 2)
      );
    });
  }

  /* ------------------------------ Voz de Aura ------------------------------ */

  const VOICE_KEY = "maro_aura_voice_v1";
  const VOICE_PREF = [/sabina/i, /paulina/i, /dalia/i, /elvira/i, /m[oó]nica/i, /helena/i, /laura/i, /sof[ií]a/i, /mujer|female/i];
  let voiceOn = true;
  let auraVoice = null;
  let speechToken = 0;

  function loadVoicePref() {
    try {
      const v = localStorage.getItem(VOICE_KEY);
      return v === null ? true : v === "1";
    } catch (_) {
      return true;
    }
  }

  function pickAuraVoice() {
    if (!("speechSynthesis" in window)) return null;
    const voices = speechSynthesis.getVoices().filter((v) => /^es/i.test(v.lang));
    if (!voices.length) {
      auraVoice = null;
      return null;
    }
    let best = null;
    let bestScore = -1;
    for (const v of voices) {
      const idx = VOICE_PREF.findIndex((re) => re.test(v.name));
      let score = idx < 0 ? 0 : 60 - idx * 4;
      if (/^es-MX/i.test(v.lang)) score += 30;
      else if (/^es-US/i.test(v.lang)) score += 24;
      else if (/^es-ES/i.test(v.lang)) score += 14;
      if (/natural|online/i.test(v.name)) score += 18;
      if (/google/i.test(v.name)) score += 8;
      if (v.localService) score += 2;
      if (score > bestScore) {
        bestScore = score;
        best = v;
      }
    }
    auraVoice = best;
    return best;
  }

  function cleanForSpeech(md) {
    let t = String(md || "");
    t = t.replace(/```[\s\S]*?```/g, " ");
    t = t.replace(/^#{1,4}\s+/gm, "");
    t = t.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\*([^*]+)\*/g, "$1");
    t = t.replace(/`([^`]+)`/g, "$1");
    t = t.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
    t = t.replace(/https?:\/\/\S+/g, " ");
    t = t.replace(/−/g, "-");
    t = t.replace(/\b(20\d{2})-(\d{2})-(\d{2})\b/g, (m, y, mo, d) =>
      Number(d) + " de " + MONTHS_FULL[Number(mo) - 1].toLowerCase() + " de " + y
    );
    t = t.replace(/#\d{5,}/g, " el ticket ");
    t = t.replace(/([+-]?)\$\s?([\d.,]+)\s*(?:USD)?/g, (m, sign, n) =>
      (sign === "-" ? "menos " : "") + n.replace(/,/g, "") + " dólares"
    );
    t = t.replace(/(\d+(?:\.\d+)?)\s*%/g, "$1 por ciento");
    t = t.replace(/\bP&L\b/gi, "pérdidas y ganancias");
    t = t.replace(/[•·▪◦🛠⚡🧠↻✓✨→←↑↓|]/g, " ");
    t = t.replace(/^[\s]*[-*]\s+/gm, "");
    t = t.replace(/\s+/g, " ").trim();
    return t;
  }

  function chunkForSpeech(text, max) {
    const parts = text.split(/(?<=[.!?;:])\s+/);
    const out = [];
    let cur = "";
    for (const p of parts) {
      if (!p) continue;
      if (cur && (cur + " " + p).length > (max || 220)) {
        out.push(cur.trim());
        cur = p;
      } else {
        cur = cur ? cur + " " + p : p;
      }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  function stopSpeech() {
    speechToken++;
    clearTimeout(talkTimer);
    if ("speechSynthesis" in window) {
      try { speechSynthesis.cancel(); } catch (_) {}
    }
    const aura = $("#aura");
    if (aura) aura.classList.remove("talking");
  }

  function speakAnswer(text) {
    if (!voiceOn || !("speechSynthesis" in window)) return false;
    const clean = cleanForSpeech(text);
    if (!clean) return false;

    stopSpeech();
    pickAuraVoice();
    const token = speechToken;
    const chunks = chunkForSpeech(clean);
    let i = 0;

    $("#aura").classList.add("talking");

    const next = () => {
      if (token !== speechToken) return;
      if (i >= chunks.length) {
        $("#aura").classList.remove("talking");
        return;
      }
      const text = chunks[i++];

      const make = (voice) => {
        const u = new SpeechSynthesisUtterance(text);
        if (voice) {
          u.voice = voice;
          u.lang = voice.lang;
        } else {
          u.lang = "es-MX";
        }
        u.rate = 1.04;
        u.pitch = 1.05;
        u.volume = 1;
        u.onend = next;
        u.onerror = () => {
          if (voice && !voice.localService) {
            const local = speechSynthesis
              .getVoices()
              .find((v) => /^es-MX/i.test(v.lang) && v.localService);
            if (local) {
              auraVoice = local;
              speechSynthesis.speak(make(local));
              return;
            }
          }
          next();
        };
        return u;
      };

      speechSynthesis.speak(make(auraVoice));
    };

    next();
    return true;
  }

  function setVoice(on, announce) {
    voiceOn = !!on;
    try { localStorage.setItem(VOICE_KEY, voiceOn ? "1" : "0"); } catch (_) {}

    const btn = $("#voiceBtn");
    if (btn) {
      btn.classList.toggle("on", voiceOn);
      btn.classList.toggle("off", !voiceOn);
      btn.setAttribute("aria-pressed", voiceOn ? "true" : "false");
      btn.title = voiceOn ? "Voz activada · clic para silenciar" : "Voz desactivada · clic para activar";
    }
    const label = $("#voiceLabel");
    if (label) label.textContent = voiceOn ? "Voz ON" : "Voz OFF";

    if (!voiceOn) {
      stopSpeech();
    } else if (announce) {
      speakAnswer("Voz activada. Soy Centinela.");
    }
  }

  function coContext() {
    if (state.date) {
      return { cuenta: $("#accSelect").value === "ALL" ? "" : $("#accSelect").value, desde: state.date, hasta: state.date, vista: state.view };
    }
    if (state.month) {
      const [y, m] = state.month.split("-").map(Number);
      const first = state.month + "-01";
      const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
      return { cuenta: $("#accSelect").value === "ALL" ? "" : $("#accSelect").value, desde: first, hasta: last, vista: state.view };
    }
    return {
      cuenta: $("#accSelect").value === "ALL" ? "" : $("#accSelect").value,
      desde: shiftDays(LAST_DATE, -29),
      hasta: LAST_DATE,
      vista: state.view,
      simbolo: state.symbol !== "ALL" ? state.symbol : "",
      resultado: state.result !== "ALL" ? state.result : "",
    };
  }

  const BOT_EXPERT_NAMES = {
    maro: "MARO",
    smart_ia: "smart+IA",
    centinela: "Centinela",
    scalping_abs: "SCALPING ABS",
  };

  function botExpertNombre(id) {
    return BOT_EXPERT_NAMES[id] || id || "";
  }

  function botExpertPrompt(code, id) {
    const nombre = botExpertNombre(id);
    if (code === "scorecard") {
      return "Dame el scorecard de " + nombre + ": win rate, profit factor, expectativa, drawdown, rachas y desglose por sesion, lado y simbolo, con los hallazgos principales.";
    }
    if (code === "entradas") {
      return "Analiza las entradas de " + nombre + ": cita operaciones concretas con ticket, explica patrones por horario, sesion, lado, simbolo y notas, y que dicen los datos sobre su comportamiento.";
    }
    if (code === "mejoras") {
      return "Sugiere mejoras concretas y priorizadas para " + nombre + " con base en sus datos reales. Para cada mejora indica el parametro exacto a ajustar y la metrica con la que se validaria.";
    }
    if (code === "perfil") {
      return "Resume el perfil de estrategia de " + nombre + ": reglas de entrada, salidas, riesgo, parametros clave y puntos a vigilar.";
    }
    return code;
  }

  function setCoBot(id) {
    const nuevo = BOT_EXPERT_NAMES[id] ? id : "";
    if (state.co.bot === nuevo) return;
    state.co.bot = nuevo;
    state.co.history = [];
    try { localStorage.setItem("MARO_BITACORA_BOT_EXPERT", nuevo); } catch (_) {}
    coRenderContext();
  }

  function coRenderContext() {
    const ctx = coContext();
    const botId = state.co.bot || "";
    const opciones =
      '<option value="">General</option>' +
      Object.keys(BOT_EXPERT_NAMES)
        .map((id) => '<option value="' + id + '"' + (id === botId ? " selected" : "") + ">" + esc(BOT_EXPERT_NAMES[id]) + "</option>")
        .join("");
    $("#coCtx").innerHTML =
      "<span>Cuenta <b>" + esc(ctx.cuenta || "todas") + "</b></span>" +
      "<span>Periodo <b>" + ctx.desde + " → " + ctx.hasta + "</b></span>" +
      "<span><b>" + filteredTrades().length + "</b> ops filtradas</span>" +
      '<span>Experto <select id="coBotSelect" class="co-bot-select" title="Consultar a un agente experto por bot">' +
      opciones + "</select></span>";
  }

  function coWelcome() {
    $("#coMsgs").innerHTML =
      '<div class="msg bot"><p><strong>Soy Centinela.</strong> Tengo tus ' + baseTrades().length + " operaciones, sus notas y el calendario del Radar. " +
      "Puedo comparar meses, buscar patrones y citarte los tickets; haz clic en uno y se abre su ficha. " +
      "Con el botón <strong>Voz ON</strong> te leo las respuestas en voz alta.</p>" +
      '<div class="chips">' +
      '<button class="chip" data-q="Resume mi rendimiento de los últimos 30 días: win rate, profit factor, drawdown y lo más relevante.">Resumen de 30 días</button>' +
      '<button class="chip" data-q="¿Cuáles son mis 5 peores operaciones de los últimos 90 días y qué tienen en común? Cita los tickets.">5 peores operaciones</button>' +
      '<button class="chip" data-q="¿En qué símbolo, estrategia y día de la semana gano y pierdo más? Histórico completo.">Dónde gano y pierdo</button>' +
      '<button class="chip" data-q="¿Estoy sobreoperando? Revisa rachas, operaciones por día y lotaje tras una pérdida.">¿Sobreopero?</button>' +
      "</div></div>";
  }

  function mdToHtml(text) {
    const lines = esc(text).split("\n");
    const out = [];
    let list = null;

    const flush = () => {
      if (list) {
        out.push("<ul>" + list.join("") + "</ul>");
        list = null;
      }
    };

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) { flush(); continue; }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) { flush(); out.push("<hr>"); continue; }
      if (/^#{1,4}\s+/.test(line)) {
        flush();
        out.push("<h4>" + inline(line.replace(/^#{1,4}\s+/, "")) + "</h4>");
        continue;
      }
      if (/^[-*•·]\s+/.test(line)) {
        if (!list) list = [];
        list.push("<li>" + inline(line.replace(/^[-*•·]\s+/, "")) + "</li>");
        continue;
      }
      if (/^\d+[.)]\s+/.test(line)) {
        if (!list) list = [];
        list.push("<li>" + inline(line.replace(/^\d+[.)]\s+/, "")) + "</li>");
        continue;
      }
      flush();
      out.push("<p>" + inline(line) + "</p>");
    }
    flush();
    return out.join("");
  }

  function inline(s) {
    return s
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/#(\d{5,})/g, '<button class="tk" data-ticket="$1">#$1</button>');
  }

  function coAppend(role, html, opts) {
    const box = $("#coMsgs");
    const div = document.createElement("div");
    div.className = "msg " + role + (opts && opts.err ? " err" : "");
    div.innerHTML = html;
    box.appendChild(div);
    if (role === "user") box.scrollTop = box.scrollHeight;
    return div;
  }

  async function askCopilot(text) {
    if (state.co.busy || !text || !text.trim()) return;
    const message = text.trim();
    stopSpeech();
    openChat();
    $("#aura").classList.add("thinking");
    $("#coInput").value = "";
    coAppend("user", "<p>" + esc(message) + "</p>");

    const typing = document.createElement("div");
    typing.className = "msg bot";
    typing.innerHTML = '<div class="typing"><i></i><i></i><i></i><span>consultando…</span></div>';
    $("#coMsgs").appendChild(typing);
    $("#coMsgs").scrollTop = 9e9;

    state.co.busy = true;
    $("#coSend").disabled = true;
    const t0 = Date.now();
    const timer = setInterval(() => {
      const el = typing.querySelector("span");
      if (el) el.textContent = "consultando… " + Math.round((Date.now() - t0) / 1000) + "s";
    }, 1000);

    try {
      const r = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          mode: state.co.mode,
          bot: state.co.bot || undefined,
          context: Object.assign(
            coContext(),
            state.co.bot ? { bot: state.co.bot } : {}
          ),
          history: state.co.history.slice(-6),
        }),
      });
      const raw = await r.text();
      let data = null;
      try {
        data = JSON.parse(raw);
      } catch (_) {
        data = null;
      }
      clearInterval(timer);
      typing.remove();

      if (!data || typeof data !== "object") {
        const snippet = String(raw || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 220);
        const expired = r.status === 504 || r.status === 502 || /an error occurred|timed? out/i.test(snippet);
        coAppend(
          "bot",
          "<p><strong>El agente no respondió a tiempo o devolvió una respuesta inválida.</strong></p>" +
            "<p><small>HTTP " + r.status + " · " + esc(snippet || "respuesta vacía") + "</small></p>" +
            (expired ? '<p><small>El análisis pudo tardar más que el límite del servidor. Intenta de nuevo o usa el modo Rápido.</small></p>' : "") +
            '<div class="chips"><button class="chip" data-q="' + esc(message) + '">↻ Reintentar</button></div>',
          { err: true }
        );
        return;
      }

      if (!r.ok || !data.success) {
        coAppend(
          "bot",
          "<p><strong>No pude responder.</strong></p><p>" + esc(data.error || "Error " + r.status) +
            "</p><p><small>" + esc(data.hint || "") + "</small></p>" +
            '<div class="chips"><button class="chip" data-q="' + esc(message) + '">↻ Reintentar</button></div>',
          { err: true }
        );
        return;
      }

      let html = mdToHtml(data.text || "");
      if (state.co.bot && data.text) {
        try {
          localStorage.setItem(
            "MARO_BOT_EXPERT_LAST_" + state.co.bot,
            JSON.stringify({ at: new Date().toISOString(), model: data.model || "", text: data.text })
          );
        } catch (_) {}
        html +=
          '<div class="be-last" style="margin-top:6px">Informe experto guardado en este navegador · ' +
          esc(botExpertNombre(state.co.bot)) + "</div>";
        actualizarUltimoInforme(state.co.bot);
      }
      if (data.tools && data.tools.length) {
        html +=
          '<details class="tools"><summary>🛠 ' + data.tools.length + " consulta" +
          (data.tools.length > 1 ? "s" : "") + "</summary>" +
          data.tools
            .map((t) => '<div class="tool-row"><span>' + esc(t.name) + "</span><span>" + esc(t.resumen || "") + " · " + (t.ms || 0) + "ms</span></div>")
            .join("") +
          "</details>";
      }
      coAppend("bot", html);

      $("#aura").classList.remove("thinking");
      clearTimeout(talkTimer);
      if (!speakAnswer(data.text)) {
        $("#aura").classList.add("talking");
        talkTimer = setTimeout(
          () => $("#aura").classList.remove("talking"),
          Math.min(6000, 1500 + (data.text || "").length * 12)
        );
      }

      state.co.history.push({ role: "user", text: message });
      state.co.history.push({ role: "assistant", text: data.text });

      $("#coStatus").textContent =
        String(data.model || "").replace(/^gemini-/, "") + " · " +
        (data.ms ? (data.ms / 1000).toFixed(1) + "s" : "ok") +
        (data.degraded ? " · alterno" : "");
    } catch (e) {
      clearInterval(timer);
      typing.remove();
      coAppend(
        "bot",
        "<p><strong>Sin conexión con el agente.</strong></p>" +
          "<p><small>" + esc(e.message || "") + "</small></p>" +
          '<div class="chips"><button class="chip" data-q="' + esc(message) + '">↻ Reintentar</button></div>',
        { err: true }
      );
    } finally {
      state.co.busy = false;
      $("#coSend").disabled = false;
      $("#aura").classList.remove("thinking");
    }
  }

  /* ================================================================== */
  /* Paleta de comandos                                                 */
  /* ================================================================== */

  let palIndex = 0;
  let palItems = [];

  function palCommands() {
    const cmds = [
      { kind: "Ir", label: "Resumen", run: () => goTo("resumen") },
      { kind: "Ir", label: "Curva de capital", run: () => goTo("curva") },
      { kind: "Ir", label: "Operaciones", run: () => goTo("operaciones") },
      { kind: "Ir", label: "Riesgo y mapa de calor", run: () => goTo("riesgo") },
      { kind: "Filtro", label: "Solo GBPUSD", run: () => setSymbol("GBPUSD") },
      { kind: "Filtro", label: "Solo XAUUSD", run: () => setSymbol("XAUUSD") },
      { kind: "Filtro", label: "Solo ganadas", run: () => setResult("WIN") },
      { kind: "Filtro", label: "Solo perdidas", run: () => setResult("LOSS") },
      { kind: "Filtro", label: "Limpiar filtros", run: clearFilters },
      { kind: "Acción", label: "Preguntar a Centinela", run: () => { openChat(); setTimeout(() => $("#coInput").focus(), 280); } },
    ];
    const months = [...new Set(baseTrades().map((t) => t.date.slice(0, 7)))].sort().reverse();
    for (const m of months) {
      cmds.push({
        kind: "Mes",
        label: monthTitle(m),
        run: () => {
          state.month = m;
          state.page = 0;
          renderTable();
          goTo("operaciones");
        },
      });
    }
    return cmds;
  }

  function setSymbol(s) {
    state.symbol = s;
    state.page = 0;
    renderTable();
    goTo("operaciones");
  }

  function setResult(r) {
    state.result = r;
    $$("#resultFilter button").forEach((b) => b.classList.toggle("on", b.dataset.result === r));
    state.page = 0;
    renderTable();
    goTo("operaciones");
  }

  function clearFilters() {
    state.text = "";
    state.symbol = "ALL";
    state.result = "ALL";
    state.month = null;
    state.date = null;
    state.page = 0;
    $("#tableSearch").value = "";
    $$("#resultFilter button").forEach((b) => b.classList.toggle("on", b.dataset.result === "ALL"));
    renderTable();
  }

  function palOpen() {
    const pal = $("#palette");
    pal.classList.add("open");
    pal.setAttribute("aria-hidden", "false");
    $("#palInput").value = "";
    palFilter("");
    setTimeout(() => $("#palInput").focus(), 30);
  }

  function palClose() {
    $("#palette").classList.remove("open");
    $("#palette").setAttribute("aria-hidden", "true");
  }

  function palFilter(q) {
    const query = q.trim().toLowerCase();
    const base = palCommands();
    let items = base.filter((c) => c.label.toLowerCase().includes(query));

    if (/^\d{5,}$/.test(query)) {
      const t = TRADES.find((x) => String(x.ticket).startsWith(query));
      if (t) {
        items = [{
          kind: "Ticket",
          label: "#" + t.ticket + " · " + t.symbol + " · " + usd(t.profit),
          run: () => { palClose(); openDrawer(t.ticket); },
        }, ...items];
      }
    }

    if (!items.length && query) {
      items = [{
        kind: "Copiloto",
        label: "Preguntar: “" + q + "”",
        run: () => { palClose(); askCopilot(q); },
      }];
    }

    palItems = items;
    palIndex = 0;
    $("#palList").innerHTML = items
      .map(
        (c, i) =>
          '<li data-i="' + i + '" class="' + (i === 0 ? "on" : "") + '">' +
          '<span class="kind">' + esc(c.kind) + "</span><span>" + esc(c.label) + "</span></li>"
      )
      .join("");
  }

  function palMove(delta) {
    if (!palItems.length) return;
    palIndex = (palIndex + delta + palItems.length) % palItems.length;
    $$("#palList li").forEach((li, i) => li.classList.toggle("on", i === palIndex));
    const el = $$("#palList li")[palIndex];
    if (el) el.scrollIntoView({ block: "nearest" });
  }

  function palRun(i) {
    const item = palItems[i];
    if (!item) return;
    palClose();
    item.run();
  }

  /* ================================================================== */
  /* Arranque                                                           */
  /* ================================================================== */

  function wire() {
    $("#railNav").addEventListener("click", (e) => {
      const b = e.target.closest(".rail-item");
      if (b) goTo(b.dataset.view);
    });

    $("#cmdBtn").onclick = palOpen;
    $("#palInput").addEventListener("input", (e) => palFilter(e.target.value));
    $("#palette").addEventListener("click", (e) => {
      if (e.target.id === "palette") palClose();
      const li = e.target.closest("#palList li");
      if (li) palRun(num(li.dataset.i));
    });

    document.addEventListener("keydown", (e) => {
      const open = $("#palette").classList.contains("open");

      if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        open ? palClose() : palOpen();
        return;
      }

      if (!open) {
        if (e.key === "Escape") {
          closeDrawer();
          closeChat();
        }
        return;
      }

      if (e.key === "ArrowDown") { e.preventDefault(); palMove(1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); palMove(-1); }
      else if (e.key === "Enter") { e.preventDefault(); palRun(palIndex); }
      else if (e.key === "Escape") { e.preventDefault(); palClose(); }
    });

    $("#tableSearch").addEventListener("input", (e) => {
      state.text = e.target.value;
      state.page = 0;
      renderTable();
      coRenderContext();
    });

    $("#resultFilter").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-result]");
      if (!b) return;
      $$("#resultFilter button").forEach((x) => x.classList.toggle("on", x === b));
      state.result = b.dataset.result;
      state.page = 0;
      renderTable();
    });

    $$(".trades thead th[data-sort]").forEach((th) => {
      th.onclick = () => {
        const key = th.dataset.sort;
        state.sort = { key, dir: state.sort.key === key ? -state.sort.dir : -1 };
        renderTable();
      };
    });

    $("#prevPage").onclick = () => { if (state.page > 0) { state.page--; renderTable(); } };
    $("#nextPage").onclick = () => { state.page++; renderTable(); };
    $("#clearFilters").onclick = clearFilters;

    $("#curveRange").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-days]");
      if (!b) return;
      $$("#curveRange button").forEach((x) => x.classList.toggle("on", x === b));
      state.curveDays = num(b.dataset.days);
      renderChart();
    });

    // Selector de cuentas: lista todas y filtra el panel completo
    const sel = $("#accSelect");
    if (sel) {
      const cs = listaCuentas();
      sel.innerHTML =
        cs.map((c) => '<option value="' + esc(c.clave) + '">' + esc(labelCuenta(c)) + "</option>").join("") +
        '<option value="ALL">Todas las cuentas</option>';
      if (!cs.some((c) => c.clave === state.account)) state.account = cs.length ? cs[0].clave : "ALL";
      sel.value = state.account;
      sel.addEventListener("change", () => {
        state.account = sel.value;
        state.page = 0;
        state.month = null;
        state.date = null;
        renderKpis();
        renderChart();
        renderMonths();
        renderAlerts();
        renderHeat();
        renderBreakdown();
        renderTable();
        coRenderContext();
      });
    }

    $("#coToggle").onclick = closeChat;

    $("#voiceBtn").onclick = () => setVoice(!voiceOn, true);

    // Aura arrastrable; un clic sin arrastre abre/cierra el chat
    montarArrastreAura();
    restaurarPosAura();
    $("#auraBtn").addEventListener("click", (e) => {
      if (auraDrag.suprimirClick) {
        e.preventDefault();
        e.stopPropagation();
        auraDrag.suprimirClick = false;
        return;
      }
      toggleChat();
    });
    $("#auraBubble").onclick = openChat;
    $("#auraBubble").addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openChat();
      }
    });

    $("#coForm").addEventListener("submit", (e) => {
      e.preventDefault();
      askCopilot($("#coInput").value);
    });

    $("#coInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        askCopilot($("#coInput").value);
      }
    });

    $("#coInput").addEventListener("input", (e) => {
      e.target.style.height = "auto";
      e.target.style.height = Math.min(120, e.target.scrollHeight) + "px";
    });

    $("#coMode").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-mode]");
      if (!b) return;
      state.co.mode = b.dataset.mode;
      $$("#coMode button").forEach((x) => x.classList.toggle("on", x === b));
    });

    $("#coCtx").addEventListener("change", (e) => {
      if (e.target && e.target.id === "coBotSelect") setCoBot(e.target.value);
    });

    const gridBots = $("#botExpertsGrid");
    if (gridBots) {
      gridBots.addEventListener("click", (e) => {
        const b = e.target.closest("[data-bot-action]");
        if (!b || state.co.busy) return;
        openBotExpert(b.dataset.bot, b.dataset.botAction);
      });
    }

    $("#coMsgs").addEventListener("click", (e) => {
      const tk = e.target.closest(".tk");
      if (tk) {
        const ticket = num(tk.dataset.ticket);
        state.text = String(ticket);
        $("#tableSearch").value = String(ticket);
        state.date = null;
        state.symbol = "ALL";
        state.result = "ALL";
        state.page = 0;
        renderTable();
        goTo("operaciones");
        openDrawer(ticket);
        return;
      }
      const chip = e.target.closest(".chip");
      if (chip && !state.co.busy) askCopilot(chip.dataset.q || chip.textContent.trim());
    });

    $("#drawerClose").onclick = closeDrawer;
    $("#drawerScrim").onclick = closeDrawer;
  }

  /* ================================================================== */
  /* Agentes expertos por bot                                           */
  /* ================================================================== */

  function fmtMoney(v) {
    const n = num(v);
    return (n > 0 ? "+" : "") + "$" + n.toFixed(2);
  }

  function ultimoInformeTexto(botId) {
    try {
      const raw = localStorage.getItem("MARO_BOT_EXPERT_LAST_" + botId);
      if (!raw) return "";
      const j = JSON.parse(raw);
      if (!j || !j.at) return "";
      const d = new Date(j.at);
      return "Último informe: " +
        (isNaN(d.getTime()) ? String(j.at).slice(0, 16) : d.toLocaleString("es-MX", { dateStyle: "short", timeStyle: "short" }));
    } catch (_) {
      return "";
    }
  }

  function actualizarUltimoInforme(botId) {
    const el = document.querySelector('.be-last[data-bot-last="' + botId + '"]');
    if (el) el.textContent = ultimoInformeTexto(botId);
  }

  function renderBotExperts() {
    const box = $("#botExpertsGrid");
    if (!box) return;
    fetch("/api/agent?action=bot_experts", { cache: "no-store" })
      .then((r) => r.text().then((txt) => {
        try {
          return JSON.parse(txt);
        } catch (_) {
          throw new Error("respuesta no JSON del agente (HTTP " + r.status + ")");
        }
      }))
      .then((data) => {
        if (!data || !data.success || !Array.isArray(data.bots)) {
          throw new Error((data && data.error) || "sin datos");
        }
        state.botExperts = data;
        const hint = $("#botExpertsHint");
        if (hint) {
          const meta = data.meta || {};
          hint.textContent = (meta.to ? "datos al " + meta.to : "scorecards en vivo");
        }
        box.innerHTML = data.bots.map((b) => {
          const sc = b.scorecard || {};
          const r = sc.resumen || {};
          const pf = r.profit_factor == null ? "∞" : String(r.profit_factor);
          const pnlClass = num(r.profit_total) > 0 ? "pos" : num(r.profit_total) < 0 ? "neg" : "";
          const wrClass = num(r.win_rate_pct) >= 50 ? "pos" : "neg";
          const hallazgo = (sc.hallazgos && sc.hallazgos[0]) || b.subtitulo || "";
          const acciones = b.tiene_datos
            ? '<button class="chip" data-bot-action="scorecard" data-bot="' + esc(b.id) + '">Scorecard</button>' +
              '<button class="chip" data-bot-action="entradas" data-bot="' + esc(b.id) + '">Analizar entradas</button>' +
              '<button class="chip" data-bot-action="mejoras" data-bot="' + esc(b.id) + '">Sugerir mejoras</button>'
            : '<button class="chip" data-bot-action="perfil" data-bot="' + esc(b.id) + '">Perfil de estrategia</button>';
          return (
            '<div class="be-card" data-bot="' + esc(b.id) + '">' +
              '<div class="be-top">' +
                '<span class="be-ico">' + esc(b.icono || (b.nombre || "?").slice(0, 1)) + "</span>" +
                '<div class="be-title"><strong>' + esc(b.nombre) + "</strong><small>" + esc(b.subtitulo || "") + "</small></div>" +
              "</div>" +
              '<div class="be-metrics">' +
                '<div class="be-metric"><span>Ops</span><b>' + (r.operaciones || 0) + "</b></div>" +
                '<div class="be-metric"><span>Win rate</span><b class="' + wrClass + '">' + (r.win_rate_pct || 0) + "%</b></div>" +
                '<div class="be-metric"><span>Profit factor</span><b>' + esc(pf) + "</b></div>" +
                '<div class="be-metric"><span>P&amp;L</span><b class="' + pnlClass + '">' + esc(fmtMoney(r.profit_total)) + "</b></div>" +
                '<div class="be-metric"><span>Expectativa</span><b>' + esc(fmtMoney(r.expectativa)) + "</b></div>" +
                '<div class="be-metric"><span>Max DD</span><b>' + esc(fmtMoney(-Math.abs(num(r.max_drawdown_usd)))) + "</b></div>" +
              "</div>" +
              '<div class="be-note">' + esc(hallazgo) + "</div>" +
              '<div class="be-actions">' + acciones + "</div>" +
              '<div class="be-last" data-bot-last="' + esc(b.id) + '">' + esc(ultimoInformeTexto(b.id)) + "</div>" +
            "</div>"
          );
        }).join("");
      })
      .catch((e) => {
        box.innerHTML =
          '<div class="be-loading">No se pudieron cargar los scorecards de los bots (' +
          esc(e && e.message ? e.message : "sin backend") +
          ").</div>";
      });
  }

  function openBotExpert(botId, action) {
    setCoBot(botId);
    openChat();
    askCopilot(botExpertPrompt(action || "scorecard", botId));
  }

  function boot() {
    if (!TRADES.length) {
      document.body.innerHTML = '<p style="padding:40px;font-family:sans-serif">No se encontraron operaciones en static_data.js</p>';
      return;
    }

    $("#railSync").textContent = "sync " + (DATA.last_sync || DATA.generated_at || "").slice(0, 16);
    wire();
    renderKpis();
    renderChart();
    renderMonths();
    renderAlerts();
    renderBotExperts();
    renderHeat();
    renderBreakdown();
    renderTable();
    coRenderContext();
    coWelcome();
    syncNotes();
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) syncNotes();
    });
    window.addEventListener("online", syncNotes);
    setInterval(() => {
      if (!document.hidden) syncNotes();
    }, 60000);

    setVoice(loadVoicePref(), false);
    if ("speechSynthesis" in window) {
      pickAuraVoice();
      speechSynthesis.onvoiceschanged = pickAuraVoice;
    }

    fetch("/api/health").then((r) => r.json()).then((h) => {
      if (h && h.ok) $("#coStatus").textContent = "en línea · " + h.operaciones + " ops";
    }).catch(() => {
      $("#coStatus").textContent = "sin backend";
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
