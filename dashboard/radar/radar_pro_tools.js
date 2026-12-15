/* ============================================================================
   MARO RADAR PRO TOOLS v1.0
   1) Multi-Selector de Indicadores Técnicos en vivo (EMA 9/21/50/200, SMA 50/200,
      Bollinger Bands 20/2, VWAP, Supertrend 10/3 + lectura live RSI/MACD/ATR)
   2) Vista Multi-Activo simultánea (GBP/USD, XAU/USD y AUD/USD con refresco 1 min)
   3) Panel de Operación MT5 Directa (Pepperstone-02 DEMO / Pepperstone-01 REAL)
   ============================================================================ */
(function () {
  "use strict";

  const IND_STORAGE_KEY = "maro_radar_indicators_v1";
  const MT5_URL_KEY = "maro_radar_mt5_url_v1";
  const MT5_TERM_KEY = "maro_radar_mt5_term_v1";

  const INDICATOR_DEFS = [
    { id: "ema9",   label: "EMA 9",            color: "#22d3ee", width: 1 },
    { id: "ema21",  label: "EMA 21",           color: "#facc15", width: 1.5 },
    { id: "ema50",  label: "EMA 50",           color: "#fb923c", width: 2 },
    { id: "ema200", label: "EMA 200",          color: "#e879f9", width: 2 },
    { id: "sma50",  label: "SMA 50",           color: "#38bdf8", width: 1.5 },
    { id: "sma200", label: "SMA 200",          color: "#f472b6", width: 2 },
    { id: "bb",     label: "Bollinger (20,2)", color: "#818cf8", width: 1 },
    { id: "vwap",   label: "VWAP",             color: "#fde047", width: 2 },
    { id: "st",     label: "Supertrend (10,3)",color: "#34d399", width: 2 }
  ];

  const ASSETS_LIST = [
    { key: "GBP/USD", oanda: "GBP_USD", mt5: "GBPUSD", icon: "💷", digits: 5, minMove: 0.00001 },
    { key: "XAU/USD", oanda: "XAU_USD", mt5: "XAUUSD", icon: "🥇", digits: 2, minMove: 0.01 },
    { key: "AUD/USD", oanda: "AUD_USD", mt5: "AUDUSD", icon: "🦘", digits: 5, minMove: 0.00001 }
  ];

  let activeIndicators = loadSavedIndicators();
  let seriesMap = {}; // id -> LightweightCharts LineSeries or array of series
  let lastCandles = [];
  let lastAssetKey = "GBP/USD";
  let lastDigits = 5;
  let lastAtr = 0;

  let multiChartsOpen = false;
  let multiChartInstances = {}; // key -> { chart, series }
  let multiRefreshTimer = null;

  let mt5PollTimer = null;
  let mt5State = null;

  function loadSavedIndicators() {
    try {
      const raw = JSON.parse(localStorage.getItem(IND_STORAGE_KEY) || "null");
      if (Array.isArray(raw)) return new Set(raw);
    } catch (_) {}
    return new Set(["ema21", "ema50", "vwap"]);
  }

  function saveIndicators() {
    try {
      localStorage.setItem(IND_STORAGE_KEY, JSON.stringify(Array.from(activeIndicators)));
    } catch (_) {}
  }

  function getMt5BaseUrl() {
    const saved = localStorage.getItem(MT5_URL_KEY);
    if (saved) return saved.replace(/\/+$/, "");
    if (window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost") {
      return window.location.origin;
    }
    return "http://127.0.0.1:8080";
  }

  function getMt5Terminal() {
    return localStorage.getItem(MT5_TERM_KEY) || "PEPPERSTONE_DEMO";
  }

  // ==================== CÁLCULO DE INDICADORES ====================
  function calcEMA(candles, period) {
    if (!candles || candles.length < period) return [];
    const k = 2 / (period + 1);
    let sum = 0;
    for (let i = 0; i < period; i++) sum += candles[i].close;
    let ema = sum / period;
    const out = [{ time: candles[period - 1].time, value: ema }];
    for (let i = period; i < candles.length; i++) {
      ema = candles[i].close * k + ema * (1 - k);
      out.push({ time: candles[i].time, value: ema });
    }
    return out;
  }

  function calcSMA(candles, period) {
    if (!candles || candles.length < period) return [];
    const out = [];
    let sum = 0;
    for (let i = 0; i < candles.length; i++) {
      sum += candles[i].close;
      if (i >= period) sum -= candles[i - period].close;
      if (i >= period - 1) out.push({ time: candles[i].time, value: sum / period });
    }
    return out;
  }

  function calcBollinger(candles, period = 20, mult = 2) {
    if (!candles || candles.length < period) return { upper: [], mid: [], lower: [] };
    const upper = [], mid = [], lower = [];
    for (let i = period - 1; i < candles.length; i++) {
      let sum = 0;
      for (let j = i - period + 1; j <= i; j++) sum += candles[j].close;
      const mean = sum / period;
      let vSum = 0;
      for (let j = i - period + 1; j <= i; j++) {
        const d = candles[j].close - mean;
        vSum += d * d;
      }
      const sd = Math.sqrt(vSum / period);
      const t = candles[i].time;
      upper.push({ time: t, value: mean + mult * sd });
      mid.push({ time: t, value: mean });
      lower.push({ time: t, value: mean - mult * sd });
    }
    return { upper, mid, lower };
  }

  function calcVWAP(candles) {
    if (!candles || !candles.length) return [];
    const out = [];
    let cumPV = 0, cumV = 0;
    let lastDay = null;
    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];
      const day = Math.floor(c.time / 86400);
      if (day !== lastDay) {
        cumPV = 0;
        cumV = 0;
        lastDay = day;
      }
      const tp = (c.high + c.low + c.close) / 3;
      const vol = Math.max(0.0001, (c.high - c.low) * 1000 + 1);
      cumPV += tp * vol;
      cumV += vol;
      out.push({ time: c.time, value: cumPV / cumV });
    }
    return out;
  }

  function calcATR(candles, period = 14) {
    if (!candles || candles.length < period + 1) return [];
    const trs = [];
    for (let i = 1; i < candles.length; i++) {
      const h = candles[i].high, l = candles[i].low, pc = candles[i - 1].close;
      trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
    }
    let atr = trs.slice(0, period).reduce((a, b) => a + b, 0) / period;
    const out = [{ time: candles[period].time, value: atr }];
    for (let i = period; i < trs.length; i++) {
      atr = (atr * (period - 1) + trs[i]) / period;
      out.push({ time: candles[i + 1].time, value: atr });
    }
    return out;
  }

  function calcSupertrend(candles, period = 10, mult = 3) {
    const atrArr = calcATR(candles, period);
    if (!atrArr.length) return { line: [], dir: 1 };
    const atrByTime = new Map(atrArr.map(a => [a.time, a.value]));
    const out = [];
    let prevUp = 0, prevDn = 0, dir = 1;
    for (let i = period; i < candles.length; i++) {
      const c = candles[i];
      const atr = atrByTime.get(c.time);
      if (atr === undefined) continue;
      const hl2 = (c.high + c.low) / 2;
      let up = hl2 - mult * atr;
      let dn = hl2 + mult * atr;
      if (out.length > 0) {
        const pc = candles[i - 1].close;
        if (pc > prevUp) up = Math.max(up, prevUp);
        if (pc < prevDn) dn = Math.min(dn, prevDn);
        if (dir === 1 && c.close < prevUp) dir = -1;
        else if (dir === -1 && c.close > prevDn) dir = 1;
      }
      prevUp = up;
      prevDn = dn;
      out.push({
        time: c.time,
        value: dir === 1 ? up : dn,
        color: dir === 1 ? "#00e676" : "#ff3366"
      });
    }
    return { line: out, dir };
  }

  function calcRSI(candles, period = 14) {
    if (!candles || candles.length < period + 1) return null;
    let gains = 0, losses = 0;
    for (let i = 1; i <= period; i++) {
      const diff = candles[i].close - candles[i - 1].close;
      if (diff >= 0) gains += diff; else losses -= diff;
    }
    let avgG = gains / period, avgL = losses / period;
    for (let i = period + 1; i < candles.length; i++) {
      const diff = candles[i].close - candles[i - 1].close;
      avgG = (avgG * (period - 1) + (diff > 0 ? diff : 0)) / period;
      avgL = (avgL * (period - 1) + (diff < 0 ? -diff : 0)) / period;
    }
    if (avgL === 0) return 100;
    const rs = avgG / avgL;
    return 100 - (100 / (1 + rs));
  }

  function calcMACD(candles) {
    const e12 = calcEMA(candles, 12);
    const e26 = calcEMA(candles, 26);
    if (!e12.length || !e26.length) return null;
    const m12 = new Map(e12.map(x => [x.time, x.value]));
    const macdLine = [];
    for (const x of e26) {
      if (m12.has(x.time)) macdLine.push({ time: x.time, close: m12.get(x.time) - x.value });
    }
    if (macdLine.length < 9) return null;
    const sig = calcEMA(macdLine, 9);
    const lastM = macdLine[macdLine.length - 1].close;
    const lastS = sig[sig.length - 1].value;
    return { macd: lastM, signal: lastS, hist: lastM - lastS };
  }

  // ==================== RENDER INDICADORES EN CHART ====================
  function clearIndicatorSeries(chart) {
    if (!chart) return;
    Object.values(seriesMap).forEach(s => {
      try {
        if (Array.isArray(s)) s.forEach(x => chart.removeSeries(x));
        else chart.removeSeries(s);
      } catch (_) {}
    });
    seriesMap = {};
  }

  function renderIndicatorsOnChart() {
    const api = window.MARO_RADAR_CHART;
    if (!api) return;
    const chart = api.getChart();
    const candles = api.getCandles();
    if (!chart || !candles || candles.length < 5) return;

    lastCandles = candles;
    const inst = api.getActiveInst();
    lastAssetKey = api.getAssetKey() || "GBP/USD";
    lastDigits = inst ? inst.digits : 5;

    clearIndicatorSeries(chart);

    const addLine = (color, lineWidth = 1.5, lineStyle = 0) => chart.addLineSeries({
      color,
      lineWidth,
      lineStyle,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false
    });

    if (activeIndicators.has("ema9")) {
      const s = addLine("#22d3ee", 1); s.setData(calcEMA(candles, 9)); seriesMap.ema9 = s;
    }
    if (activeIndicators.has("ema21")) {
      const s = addLine("#facc15", 1.5); s.setData(calcEMA(candles, 21)); seriesMap.ema21 = s;
    }
    if (activeIndicators.has("ema50")) {
      const s = addLine("#fb923c", 2); s.setData(calcEMA(candles, 50)); seriesMap.ema50 = s;
    }
    if (activeIndicators.has("ema200")) {
      const s = addLine("#e879f9", 2); s.setData(calcEMA(candles, 200)); seriesMap.ema200 = s;
    }
    if (activeIndicators.has("sma50")) {
      const s = addLine("#38bdf8", 1.5, 2); s.setData(calcSMA(candles, 50)); seriesMap.sma50 = s;
    }
    if (activeIndicators.has("sma200")) {
      const s = addLine("#f472b6", 2, 2); s.setData(calcSMA(candles, 200)); seriesMap.sma200 = s;
    }
    if (activeIndicators.has("bb")) {
      const bb = calcBollinger(candles, 20, 2);
      const su = addLine("rgba(129,140,248,0.75)", 1, 2); su.setData(bb.upper);
      const sm = addLine("rgba(129,140,248,0.45)", 1, 0); sm.setData(bb.mid);
      const sl = addLine("rgba(129,140,248,0.75)", 1, 2); sl.setData(bb.lower);
      seriesMap.bb = [su, sm, sl];
    }
    if (activeIndicators.has("vwap")) {
      const s = addLine("#fde047", 2); s.setData(calcVWAP(candles)); seriesMap.vwap = s;
    }
    const stRes = calcSupertrend(candles, 10, 3);
    if (activeIndicators.has("st") && stRes.line.length) {
      const s = addLine("#34d399", 2); s.setData(stRes.line); seriesMap.st = s;
    }

    // Actualizar barra live de osciladores (RSI / MACD / ATR / Supertrend)
    const rsi = calcRSI(candles, 14);
    const macd = calcMACD(candles);
    const atrArr = calcATR(candles, 14);
    lastAtr = atrArr.length ? atrArr[atrArr.length - 1].value : 0;

    const elRsi = document.getElementById("proIndRsi");
    const elMacd = document.getElementById("proIndMacd");
    const elAtr = document.getElementById("proIndAtr");
    const elSt = document.getElementById("proIndSt");

    if (elRsi && rsi !== null) {
      const tag = rsi >= 70 ? "SOBRECOMPRA 🔴" : (rsi <= 30 ? "SOBREVENTA 🟢" : "NEUTRAL");
      elRsi.textContent = `RSI(14): ${rsi.toFixed(1)} · ${tag}`;
      elRsi.style.color = rsi >= 70 ? "#ff5252" : (rsi <= 30 ? "#00e676" : "#e2e8f0");
    }
    if (elMacd && macd) {
      const bull = macd.hist >= 0;
      elMacd.textContent = `MACD: ${macd.hist >= 0 ? "+" : ""}${macd.hist.toFixed(lastDigits)} (${bull ? "ALCISTA 🟢" : "BAJISTA 🔴"})`;
      elMacd.style.color = bull ? "#00e676" : "#ff5252";
    }
    if (elAtr) {
      elAtr.textContent = `ATR(14): ${lastAtr.toFixed(lastDigits)}`;
    }
    if (elSt) {
      elSt.textContent = `Supertrend: ${stRes.dir === 1 ? "ALCISTA 🟢" : "BAJISTA 🔴"}`;
      elSt.style.color = stRes.dir === 1 ? "#00e676" : "#ff5252";
    }

    // Sincronizar etiqueta de símbolo en el panel MT5
    const symLbl = document.getElementById("mt5TradeSymBadge");
    if (symLbl && inst) {
      symLbl.textContent = `${inst.icon || ""} ${inst.mt5} (${lastAssetKey})`;
    }
  }

  // ==================== VISTA MULTI-ACTIVO (3 GRÁFICOS EN VIVO) ====================
  async function fetchAssetCandlesForMini(oandaSym, tf) {
    const urls = [
      `/api/oanda?action=candles&instrument=${encodeURIComponent(oandaSym)}&tf=${encodeURIComponent(tf)}&count=90`,
      `https://bitacora-radar.vercel.app/api/oanda?action=candles&instrument=${encodeURIComponent(oandaSym)}&tf=${encodeURIComponent(tf)}&count=90`
    ];
    for (const u of urls) {
      try {
        const r = await fetch(u, { cache: "no-store" });
        if (r.ok) {
          const j = await r.json();
          if (j && j.success && Array.isArray(j.candles) && j.candles.length) return j.candles;
        }
      } catch (_) {}
    }
    return [];
  }

  async function refreshMultiCharts() {
    if (!multiChartsOpen || !window.LightweightCharts) return;
    const tfSel = document.getElementById("proMultiTf");
    const tf = tfSel ? tfSel.value : "M1";

    for (const asset of ASSETS_LIST) {
      const box = document.getElementById(`proMiniChart_${asset.oanda}`);
      const pxEl = document.getElementById(`proMiniPx_${asset.oanda}`);
      if (!box) continue;

      if (!multiChartInstances[asset.key]) {
        box.innerHTML = "";
        const ch = window.LightweightCharts.createChart(box, {
          width: box.clientWidth || 320,
          height: 210,
          layout: { background: { color: "#070b12" }, textColor: "#94a3b8", fontSize: 10, fontFamily: "'JetBrains Mono', monospace" },
          grid: { vertLines: { color: "rgba(255,255,255,0.03)" }, horzLines: { color: "rgba(255,255,255,0.03)" } },
          rightPriceScale: { borderColor: "rgba(255,255,255,0.08)" },
          timeScale: { borderColor: "rgba(255,255,255,0.08)", timeVisible: true, secondsVisible: false }
        });
        const cs = ch.addCandlestickSeries({
          upColor: "#00E676", downColor: "#FF1744",
          borderUpColor: "#00E676", borderDownColor: "#FF1744",
          wickUpColor: "#00E676", wickDownColor: "#FF1744",
          priceFormat: { type: "price", precision: asset.digits, minMove: asset.minMove }
        });
        const ema = ch.addLineSeries({ color: "#facc15", lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false });
        multiChartInstances[asset.key] = { chart: ch, series: cs, ema };
      }

      const candles = await fetchAssetCandlesForMini(asset.oanda, tf);
      if (candles.length) {
        const instObj = multiChartInstances[asset.key];
        instObj.series.setData(candles);
        instObj.ema.setData(calcEMA(candles, 21));
        instObj.chart.timeScale().fitContent();
        const last = candles[candles.length - 1];
        if (pxEl) pxEl.textContent = `${last.close.toFixed(asset.digits)} (${tf})`;
      }
    }
    const syncEl = document.getElementById("proMultiSyncTime");
    if (syncEl) syncEl.textContent = `⏱️ Actualizado: ${new Date().toLocaleTimeString("es-MX", { hour12: false })} (cada 1 min)`;
  }

  function toggleMultiCharts() {
    const panel = document.getElementById("proMultiChartsPanel");
    const btn = document.getElementById("btnProMultiCharts");
    if (!panel) return;
    multiChartsOpen = !multiChartsOpen;
    panel.style.display = multiChartsOpen ? "block" : "none";
    if (btn) btn.classList.toggle("active", multiChartsOpen);
    if (multiChartsOpen) {
      refreshMultiCharts();
      if (!multiRefreshTimer) {
        multiRefreshTimer = setInterval(refreshMultiCharts, 60000);
      }
    } else if (multiRefreshTimer) {
      clearInterval(multiRefreshTimer);
      multiRefreshTimer = null;
    }
  }

  // ==================== CONTROL DE ROBOTS (MARO / SMART+IA) ====================
  let botsState = null;

  async function pollBots() {
    try {
      const r = await fetch(`${getMt5BaseUrl()}/api/bots`, { cache: "no-store" });
      const j = await r.json();
      if (!j.success) return;
      botsState = j.bots;
      renderRobots();
    } catch (_) {}
  }

  function renderRobots() {
    const s = botsState;
    if (!s) return;
    const pintar = (id, encendido) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.classList.toggle("on", Boolean(encendido));
      el.dataset.on = encendido ? "1" : "0";
      el.title = encendido ? "Activo · clic para pausar" : "Pausado · clic para activar";
    };
    pintar("rbAll", s.maestro);
    // El switch de cada robot refleja si el EA está CARGADO en MT5
    const cargados = s.cargados || {};
    pintar("rbMaro", cargados.MARO !== undefined ? cargados.MARO : s.maro_on);
    pintar("rbSmart", cargados.SMART_IA !== undefined ? cargados.SMART_IA : s.smart_on);
    pintar("rbSmart30", cargados.SMART_M30 !== undefined ? cargados.SMART_M30 : false);
    pintar("rbCent", cargados.CENTINELA !== undefined ? cargados.CENTINELA : Boolean(s.maestro));

    const modo = document.getElementById("rbMaroModo");
    if (modo) {
      const auto = s.maro_auto !== false;
      modo.textContent = auto ? "AUTO" : "SEÑALES";
      modo.classList.toggle("senal", !auto);
      modo.title = auto ? "MARO ejecuta órdenes · clic para solo señales" : "MARO solo avisa · clic para auto-trading";
    }
  }

  async function cambiarRobot(bot, enabled, modo) {
    try {
      if (bot === "ALL" || modo) {
        // Interruptor maestro y modo AUTO/SEÑALES: solo archivos de control
        await fetch(`${getMt5BaseUrl()}/api/bots`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bot, enabled, modo, reason: "Panel del Radar" })
        });
      } else {
        // MARO / SMART+IA: carga o retira el EA del gráfico en MT5
        await fetch(`${getMt5BaseUrl()}/api/bots/chart`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bot, on: enabled, reason: "Panel del Radar" })
        });
      }
    } catch (_) {}
    pollBots();
  }

  function montarControlRobots() {
    const alternar = (id, bot) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("click", () => {
        const encendido = el.dataset.on === "1";
        cambiarRobot(bot, !encendido);
      });
    };
    alternar("rbAll", "ALL");
    alternar("rbMaro", "MARO");
    alternar("rbSmart", "SMART_IA");
    alternar("rbSmart30", "SMART_M30");
    alternar("rbCent", "CENTINELA");

    const modo = document.getElementById("rbMaroModo");
    if (modo) {
      modo.addEventListener("click", () => {
        const auto = modo.textContent.trim() === "AUTO";
        cambiarRobot("MARO", true, auto ? "senal" : "auto");
      });
    }
    pollBots();
  }

  // ==================== PANEL DE EJECUCIÓN MT5 ====================
  async function pollMt5Status() {
    const base = getMt5BaseUrl();
    const term = getMt5Terminal();
    const api = window.MARO_RADAR_CHART;
    const inst = api ? api.getActiveInst() : { mt5: "XAUUSD" };
    const sym = inst ? inst.mt5 : "XAUUSD";

    const badge = document.getElementById("mt5ConnBadge");
    const setT = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    try {
      const r = await fetch(`${base}/api/mt5/status?terminal=${encodeURIComponent(term)}&symbol=${encodeURIComponent(sym)}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok || !j.success) throw new Error(j.error || "MT5 no disponible");
      mt5State = j;
      // El gráfico dibuja entrada/SL/TP con estos datos.
      window.__MARO_MT5 = {
        terminal: j.terminal,
        symbol: sym,
        positions: j.positions || [],
        balance: j.balance,
        ts: Date.now()
      };
      try { window.dispatchEvent(new CustomEvent("maro:posiciones", { detail: window.__MARO_MT5 })); } catch (_) {}
      if (badge) {
        const ejecutor = j.ejecutor === false ? " · sin ejecutor" : "";
        badge.textContent = `🟢 #${j.login} ${j.is_real ? "REAL" : "DEMO"}${ejecutor}`;
        badge.style.color = j.is_real ? "#fbbf24" : "#00e676";
        badge.style.borderColor = j.is_real ? "rgba(251,191,36,0.5)" : "rgba(0,230,118,0.45)";
      }
      setT("mt5ValBalance", `$${Number(j.balance).toFixed(2)}`);
      setT("mt5ValEquity", `$${Number(j.equity).toFixed(2)}`);
      const fEl = document.getElementById("mt5ValFloat");
      if (fEl) {
        fEl.textContent = `${j.profit >= 0 ? "+" : ""}$${Number(j.profit).toFixed(2)}`;
        fEl.style.color = j.profit >= 0 ? "#00e676" : "#ff5252";
      }
      setT("mt5ValQuote", `${j.bid.toFixed(j.digits)} / ${j.ask.toFixed(j.digits)} (${j.spread_pts} pts)`);
      renderMt5Positions(j.positions || []);
    } catch (err) {
      mt5State = null;
      window.__MARO_MT5 = { terminal: term, symbol: sym, positions: [], ts: Date.now() };
      try { window.dispatchEvent(new CustomEvent("maro:posiciones", { detail: window.__MARO_MT5 })); } catch (_) {}
      // El puente puede estar arriba y aun así la cuenta no ser operable
      // (sin saldo, sin sincronizar). Se muestra el motivo real, no "offline".
      if (badge) {
        badge.textContent = "🔴 " + (err.message || "MT5 no disponible");
        badge.style.color = "#ff6b8b";
        badge.style.borderColor = "rgba(255,82,82,0.45)";
      }
      ["mt5ValBalance", "mt5ValEquity", "mt5ValFloat", "mt5ValQuote"].forEach((id) => setT(id, "—"));
      renderMt5Positions([]);
    }
  }

  function renderMt5Positions(positions) {
    const tbody = document.getElementById("mt5PositionsBody");
    if (!tbody) return;
    if (!positions.length) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#64748b;padding:10px;">Sin posiciones abiertas en esta terminal.</td></tr>';
      return;
    }
    tbody.innerHTML = positions.map(p => {
      const col = p.profit >= 0 ? "#00e676" : "#ff5252";
      const sideCol = p.type === "BUY" ? "#00e676" : "#ff5252";
      return `<tr>
        <td style="font-family:'JetBrains Mono',monospace;">#${p.ticket}</td>
        <td><strong>${p.symbol}</strong></td>
        <td style="color:${sideCol};font-weight:700;">${p.type}</td>
        <td style="font-family:'JetBrains Mono',monospace;">${p.volume}</td>
        <td style="font-family:'JetBrains Mono',monospace;">${p.open_price} → ${p.current_price}</td>
        <td style="font-family:'JetBrains Mono',monospace;color:${col};font-weight:700;">${p.profit >= 0 ? "+" : ""}$${p.profit.toFixed(2)}</td>
        <td><button type="button" class="pro-close-btn" data-close-ticket="${p.ticket}">✕ Cerrar</button></td>
      </tr>`;
    }).join("");

    tbody.querySelectorAll("[data-close-ticket]").forEach(btn => {
      btn.addEventListener("click", () => closeMt5Position(parseInt(btn.getAttribute("data-close-ticket"), 10)));
    });
  }

  async function sendMt5Order(side) {
    const msgEl = document.getElementById("mt5OrderMsg");
    const term = getMt5Terminal();
    const api = window.MARO_RADAR_CHART;
    const inst = api ? api.getActiveInst() : { mt5: "XAUUSD", digits: 2 };
    const sym = inst ? inst.mt5 : "XAUUSD";
    const lots = parseFloat(document.getElementById("mt5InpLots")?.value || "0.01");
    let sl = parseFloat(document.getElementById("mt5InpSl")?.value || "0") || 0;
    let tp = parseFloat(document.getElementById("mt5InpTp")?.value || "0") || 0;

    // --- Validación de SL/TP: el stop va SIEMPRE del lado del riesgo -----
    // BUY: SL debajo del precio, TP arriba.  SELL: SL arriba, TP debajo.
    const ref = mt5State ? (side === "BUY" ? Number(mt5State.ask) : Number(mt5State.bid)) : 0;
    if (ref > 0 && (sl > 0 || tp > 0)) {
      const slMal = sl > 0 && (side === "BUY" ? sl >= ref : sl <= ref);
      const tpMal = tp > 0 && (side === "BUY" ? tp <= ref : tp >= ref);

      if (slMal && tpMal && sl > 0 && tp > 0) {
        // Los dos están al revés: se pulsó Auto del lado contrario.
        const tmp = sl;
        sl = tp;
        tp = tmp;
        const slInp = document.getElementById("mt5InpSl");
        const tpInp = document.getElementById("mt5InpTp");
        if (slInp) slInp.value = sl.toFixed(inst.digits);
        if (tpInp) tpInp.value = tp.toFixed(inst.digits);
      } else if (slMal || tpMal) {
        const cual = slMal ? "Stop Loss" : "Take Profit";
        const donde = side === "BUY" ? (slMal ? "debajo" : "arriba") : (slMal ? "arriba" : "debajo");
        if (msgEl) {
          msgEl.textContent = `⚠️ ${cual} inválido: en ${side} debe estar ${donde} del precio actual (${ref})`;
          msgEl.style.color = "#ffb020";
        }
        return;
      }
    }

    if (term === "PEPPERSTONE") {
      const ok = window.confirm(`⚠️ CUENTA REAL (Pepperstone-01)\n\n¿Confirmas enviar ${side} ${lots} lotes en ${sym}?\nSL: ${sl || "Sin SL"} | TP: ${tp || "Sin TP"}`);
      if (!ok) return;
    }

    if (msgEl) { msgEl.textContent = `Enviando ${side} ${lots} ${sym}...`; msgEl.style.color = "#00f0ff"; }
    // Se envían también las distancias en puntos: el EA recalcula SL/TP con
    // el precio vivo al ejecutar, así un movimiento entre la validación y el
    // envío no produce el error 10016 ("stops inválidos").
    const punto = Math.pow(10, -Number(inst.digits || 5));
    const slDist = ref > 0 && sl > 0 ? Math.round(Math.abs(sl - ref) / punto) : 0;
    const tpDist = ref > 0 && tp > 0 ? Math.round(Math.abs(tp - ref) / punto) : 0;
    try {
      const r = await fetch(`${getMt5BaseUrl()}/api/mt5/order`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          terminal: term, symbol: sym, side, lots, sl, tp,
          sl_dist: slDist, tp_dist: tpDist, comment: "RadarMARO"
        })
      });
      const j = await r.json();
      if (!r.ok || !j.success) throw new Error(j.mensaje || j.error || "Orden rechazada");
      if (msgEl) {
        msgEl.textContent = `✅ Ejecutada ${j.side} ${j.lots} ${j.symbol} @ ${j.price} (Ticket #${j.ticket})`;
        msgEl.style.color = "#00e676";
      }
      pollMt5Status();
    } catch (err) {
      if (msgEl) { msgEl.textContent = `❌ ${err.message}`; msgEl.style.color = "#ff5252"; }
    }
  }

  async function closeMt5Position(ticket) {
    const msgEl = document.getElementById("mt5OrderMsg");
    try {
      const r = await fetch(`${getMt5BaseUrl()}/api/mt5/close`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ terminal: getMt5Terminal(), ticket })
      });
      const j = await r.json();
      if (!r.ok || !j.success) throw new Error(j.error || "No se pudo cerrar");
      if (msgEl) { msgEl.textContent = `✅ Posición #${ticket} cerrada @ ${j.closed_price}`; msgEl.style.color = "#00e676"; }
      pollMt5Status();
    } catch (err) {
      if (msgEl) { msgEl.textContent = `❌ ${err.message}`; msgEl.style.color = "#ff5252"; }
    }
  }

  function autoFillSlTp(sideHint = "BUY") {
    const px = mt5State ? (sideHint === "BUY" ? mt5State.ask : mt5State.bid) : (lastCandles.length ? lastCandles[lastCandles.length - 1].close : 0);
    if (!px) return;
    const dist = lastAtr > 0 ? lastAtr * 1.5 : (lastDigits === 2 ? 4.0 : 0.0020);
    const sl = sideHint === "BUY" ? px - dist : px + dist;
    const tp = sideHint === "BUY" ? px + dist * 2 : px - dist * 2;
    const slInp = document.getElementById("mt5InpSl");
    const tpInp = document.getElementById("mt5InpTp");
    if (slInp) slInp.value = sl.toFixed(lastDigits);
    if (tpInp) tpInp.value = tp.toFixed(lastDigits);
  }

  // ==================== INYECCIÓN DE ESTILOS Y UI ====================
  function injectStyles() {
    if (document.getElementById("radarProToolsStyle")) return;
    const st = document.createElement("style");
    st.id = "radarProToolsStyle";
    st.textContent = `
      .pro-ind-bar {
        display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
        padding: 8px 12px; background: rgba(10, 15, 26, 0.92);
        border-top: 1px solid rgba(255,255,255,0.07);
        border-bottom: 1px solid rgba(255,255,255,0.07);
        font-size: 11px;
      }
      .pro-ind-chip {
        display: inline-flex; align-items: center; gap: 5px;
        padding: 4px 9px; border-radius: 999px; cursor: pointer;
        border: 1px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.03);
        color: #94a3b8; font-weight: 600; user-select: none; transition: all .15s;
      }
      .pro-ind-chip.active {
        background: rgba(0, 229, 255, 0.14); border-color: rgba(0, 229, 255, 0.55); color: #f8fafc;
      }
      .pro-ind-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
      .pro-osc-strip {
        display: flex; flex-wrap: wrap; gap: 14px; padding: 6px 12px;
        background: #070a10; border-top: 1px solid rgba(255,255,255,0.06);
        font-family: 'JetBrains Mono', monospace; font-size: 11px; color: #cbd5e1;
      }
      .pro-multi-panel {
        margin-top: 12px; padding: 14px; border-radius: 14px;
        background: rgba(11, 16, 28, 0.92); border: 1px solid rgba(0, 229, 255, 0.25);
      }
      .pro-multi-grid {
        display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; margin-top: 10px;
      }
      .pro-mini-card {
        background: #070b12; border: 1px solid rgba(255,255,255,0.09); border-radius: 10px;
        overflow: hidden; cursor: pointer; transition: border-color .15s;
      }
      .pro-mini-card:hover { border-color: #00e5ff; }
      .pro-mini-head {
        display: flex; justify-content: space-between; align-items: center;
        padding: 7px 10px; background: rgba(255,255,255,0.03); font-size: 12px; font-weight: 700;
      }
      .pro-mt5-panel {
        margin-top: 14px; padding: 14px 16px; border-radius: 14px;
        background: rgba(12, 18, 30, 0.92); border: 1px solid rgba(245, 179, 1, 0.28);
      }
      .pro-mt5-head {
        display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px;
        margin-bottom: 10px;
      }
      .pro-mt5-stats {
        display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; margin-bottom: 12px;
      }
      .pro-mt5-stat {
        background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.07);
        border-radius: 8px; padding: 8px 10px;
      }
      .pro-mt5-stat small { display: block; font-size: 10px; color: #94a3b8; text-transform: uppercase; }
      .pro-mt5-stat strong { font-family: 'JetBrains Mono', monospace; font-size: 14px; color: #f8fafc; }
      .pro-mt5-form {
        display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px; margin-bottom: 10px;
      }
      .pro-mt5-field { display: flex; flex-direction: column; gap: 3px; }
      .pro-mt5-field label { font-size: 10px; color: #94a3b8; font-weight: 600; }
      .pro-mt5-field input, .pro-mt5-field select {
        background: #070b12; color: #f8fafc; border: 1px solid rgba(255,255,255,0.16);
        border-radius: 7px; padding: 6px 9px; font-family: 'JetBrains Mono', monospace; font-size: 12px;
      }
      .pro-btn-buy {
        background: linear-gradient(135deg, #00c853, #00e676); color: #04130a; font-weight: 800;
        border: none; border-radius: 8px; padding: 8px 16px; cursor: pointer; font-size: 12px;
      }
      .pro-btn-sell {
        background: linear-gradient(135deg, #d50000, #ff1744); color: #fff; font-weight: 800;
        border: none; border-radius: 8px; padding: 8px 16px; cursor: pointer; font-size: 12px;
      }
      .pro-btn-sec {
        background: rgba(255,255,255,0.06); color: #e2e8f0; border: 1px solid rgba(255,255,255,0.15);
        border-radius: 7px; padding: 7px 11px; cursor: pointer; font-size: 11px; font-weight: 600;
      }
      .pro-btn-sec:hover { border-color: #00e5ff; color: #00e5ff; }
      .pro-close-btn {
        background: rgba(255,82,82,0.16); color: #ff8a80; border: 1px solid rgba(255,82,82,0.4);
        border-radius: 6px; padding: 3px 8px; cursor: pointer; font-size: 11px; font-weight: 700;
      }
      .pro-mt5-table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 6px; }
      .pro-mt5-table th, .pro-mt5-table td {
        padding: 6px 8px; border-bottom: 1px solid rgba(255,255,255,0.06); text-align: left;
      }
      .pro-mt5-table th { color: #94a3b8; font-size: 10px; text-transform: uppercase; }
    `;
    document.head.appendChild(st);
  }

  function mountProUI() {
    const tvBox = document.querySelector(".cp-tv-box");
    const master = document.getElementById("gbpCopilotMaster");
    const assetBar = document.querySelector(".cp-asset-selector");
    if (!tvBox || !master || document.getElementById("proIndBar")) return false;

    injectStyles();

    // 1) Botón "Vista 3 Activos" en la barra de activos
    if (assetBar && !document.getElementById("btnProMultiCharts")) {
      const btn = document.createElement("button");
      btn.id = "btnProMultiCharts";
      btn.className = "cp-asset-btn";
      btn.style.marginLeft = "auto";
      btn.style.borderColor = "rgba(0,229,255,0.45)";
      btn.innerHTML = "<span>📊</span><span>Ver 3 Activos en Vivo</span>";
      btn.addEventListener("click", toggleMultiCharts);
      assetBar.appendChild(btn);
    }

    // 2) Barra Multi-Indicadores justo arriba del canvas del gráfico
    const stage = document.getElementById("cpChartStage");
    if (stage) {
      const bar = document.createElement("div");
      bar.id = "proIndBar";
      bar.className = "pro-ind-bar";
      bar.innerHTML = `
        <span style="color:#f5b301;font-weight:800;margin-right:4px;">📐 Indicadores:</span>
        ${INDICATOR_DEFS.map(d => `
          <span class="pro-ind-chip ${activeIndicators.has(d.id) ? "active" : ""}" data-pro-ind="${d.id}">
            <span class="pro-ind-dot" style="background:${d.color};"></span>${d.label}
          </span>
        `).join("")}
        <button type="button" class="pro-btn-sec" id="proIndAll" style="margin-left:auto;padding:3px 8px;">Todos</button>
        <button type="button" class="pro-btn-sec" id="proIndClear" style="padding:3px 8px;">Limpiar</button>
      `;
      tvBox.insertBefore(bar, stage);

      bar.querySelectorAll("[data-pro-ind]").forEach(chip => {
        chip.addEventListener("click", () => {
          const id = chip.getAttribute("data-pro-ind");
          if (activeIndicators.has(id)) activeIndicators.delete(id);
          else activeIndicators.add(id);
          chip.classList.toggle("active", activeIndicators.has(id));
          saveIndicators();
          renderIndicatorsOnChart();
        });
      });
      document.getElementById("proIndAll")?.addEventListener("click", () => {
        INDICATOR_DEFS.forEach(d => activeIndicators.add(d.id));
        bar.querySelectorAll("[data-pro-ind]").forEach(c => c.classList.add("active"));
        saveIndicators();
        renderIndicatorsOnChart();
      });
      document.getElementById("proIndClear")?.addEventListener("click", () => {
        activeIndicators.clear();
        bar.querySelectorAll("[data-pro-ind]").forEach(c => c.classList.remove("active"));
        saveIndicators();
        renderIndicatorsOnChart();
      });

      // Barra de osciladores en vivo debajo del gráfico
      const osc = document.createElement("div");
      osc.className = "pro-osc-strip";
      osc.innerHTML = `
        <span id="proIndRsi">RSI(14): --</span>
        <span id="proIndMacd">MACD: --</span>
        <span id="proIndAtr">ATR(14): --</span>
        <span id="proIndSt">Supertrend: --</span>
        <span style="margin-left:auto;color:#00e676;">● Tiempo real · precio cada 3 s · velas cada 15 s</span>
      `;
      tvBox.appendChild(osc);
    }

    // 3) Panel Multi-Activo (3 gráficos en simultáneo)
    const multiPanel = document.createElement("div");
    multiPanel.id = "proMultiChartsPanel";
    multiPanel.className = "pro-multi-panel";
    multiPanel.style.display = "none";
    multiPanel.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
        <strong style="color:#00e5ff;font-size:13px;">📊 Vista Simultánea — Los 3 Activos del Radar (clic en un gráfico para enfocarlo)</strong>
        <div style="display:flex;align-items:center;gap:8px;">
          <select id="proMultiTf" style="background:#070b12;color:#f8fafc;border:1px solid rgba(255,255,255,0.16);border-radius:6px;padding:4px 8px;font-size:11px;">
            <option value="M1" selected>M1 (1 min)</option>
            <option value="M5">M5 (5 min)</option>
            <option value="M15">M15 (15 min)</option>
            <option value="H1">H1 (1 hora)</option>
          </select>
          <button type="button" class="pro-btn-sec" id="proMultiRefreshBtn">↻ Actualizar</button>
          <span id="proMultiSyncTime" style="font-size:11px;color:#94a3b8;font-family:'JetBrains Mono',monospace;"></span>
        </div>
      </div>
      <div class="pro-multi-grid">
        ${ASSETS_LIST.map(a => `
          <div class="pro-mini-card" data-focus-asset="${a.key}">
            <div class="pro-mini-head">
              <span>${a.icon} ${a.key}</span>
              <span id="proMiniPx_${a.oanda}" style="color:#00e676;font-family:'JetBrains Mono',monospace;">--</span>
            </div>
            <div id="proMiniChart_${a.oanda}" style="width:100%;height:210px;"></div>
          </div>
        `).join("")}
      </div>
    `;
    master.appendChild(multiPanel);

    document.getElementById("proMultiTf")?.addEventListener("change", refreshMultiCharts);
    document.getElementById("proMultiRefreshBtn")?.addEventListener("click", refreshMultiCharts);
    multiPanel.querySelectorAll("[data-focus-asset]").forEach(card => {
      card.addEventListener("click", () => {
        const key = card.getAttribute("data-focus-asset");
        if (window.MARO_RADAR_CHART) window.MARO_RADAR_CHART.selectAsset(key);
        document.getElementById("cpChartStage")?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    });

    // 4) Panel de Operación MT5 Directa
    const mt5Panel = document.createElement("div");
    mt5Panel.id = "proMt5Panel";
    mt5Panel.className = "pro-mt5-panel";
    mt5Panel.innerHTML = `
      <div class="rb-box">
        <div class="rb-title">🤖 ROBOTS</div>
        <div class="rb-row">
          <span title="Interruptor maestro: pausa todos los robots">Maestro</span>
          <button type="button" class="rb-sw" id="rbAll" title="Activar / pausar todos"></button>
        </div>
        <div class="rb-row">
          <span title="MARO en GBPUSD M15">MARO</span>
          <button type="button" class="rb-sw" id="rbMaro" title="Activar / pausar MARO"></button>
        </div>
        <div class="rb-row rb-modo">
          <span>Modo</span>
          <button type="button" class="rb-modo-btn" id="rbMaroModo" title="Alternar AUTO-TRADING / SOLO SEÑALES">AUTO</button>
        </div>
        <div class="rb-row">
          <span title="SMART+IA Gold Specialist en XAUUSD M1">SMART+IA GOLD</span>
          <button type="button" class="rb-sw" id="rbSmart" title="Activar / pausar SMART+IA Gold Specialist (XAUUSD M1)"></button>
        </div>
        <div class="rb-row">
          <span title="SMART+IA Origen M30 en GBPUSD M30 / XAUUSD M30">SMART+IA M30</span>
          <button type="button" class="rb-sw" id="rbSmart30" title="Activar / pausar SMART+IA Origen M30"></button>
        </div>
        <div class="rb-row">
          <span title="CENTINELA en GBPUSD M5 / XAUUSD M5">CENTINELA</span>
          <button type="button" class="rb-sw" id="rbCent" title="Activar / pausar CENTINELA"></button>
        </div>
      </div>

      <div class="pro-mt5-head">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <strong style="color:#f5b301;font-size:14px;">⚡ Operar Cuenta MT5 desde el Radar</strong>
          <span id="mt5TradeSymBadge" style="background:rgba(0,229,255,0.12);border:1px solid rgba(0,229,255,0.35);color:#00e5ff;padding:3px 9px;border-radius:999px;font-size:11px;font-weight:700;">GBPUSD</span>
          <span id="mt5ConnBadge" style="padding:3px 10px;border-radius:999px;border:1px solid rgba(255,255,255,0.15);font-size:11px;font-weight:700;">Conectando MT5...</span>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <select id="mt5TermSelect" style="background:#070b12;color:#f8fafc;border:1px solid rgba(255,255,255,0.16);border-radius:7px;padding:5px 8px;font-size:11px;">
            <option value="PEPPERSTONE_DEMO">🛡️ Pepperstone-02 (DEMO)</option>
            <option value="PEPPERSTONE">⚠️ Pepperstone-01 (REAL)</option>
          </select>
          <input id="mt5BridgeUrl" type="text" value="${getMt5BaseUrl()}" title="URL del servidor local dashboard_server.py" style="width:170px;background:#070b12;color:#94a3b8;border:1px solid rgba(255,255,255,0.12);border-radius:7px;padding:5px 8px;font-size:11px;font-family:'JetBrains Mono',monospace;" />
          <button type="button" class="pro-btn-sec" id="mt5BtnRefresh">↻ Sync</button>
        </div>
      </div>

      <div class="pro-mt5-stats">
        <div class="pro-mt5-stat"><small>Balance</small><strong id="mt5ValBalance">--</strong></div>
        <div class="pro-mt5-stat"><small>Equity</small><strong id="mt5ValEquity">--</strong></div>
        <div class="pro-mt5-stat"><small>Flotante</small><strong id="mt5ValFloat">--</strong></div>
        <div class="pro-mt5-stat"><small>Bid / Ask (Spread)</small><strong id="mt5ValQuote" style="font-size:12px;">--</strong></div>
      </div>

      <div class="pro-mt5-form">
        <div class="pro-mt5-field">
          <label>Lotes</label>
          <input id="mt5InpLots" type="number" step="0.01" min="0.01" max="2.00" value="0.01" style="width:82px;" />
        </div>
        <div class="pro-mt5-field">
          <label>Stop Loss (0 = sin SL)</label>
          <input id="mt5InpSl" type="number" step="any" placeholder="0" style="width:120px;" />
        </div>
        <div class="pro-mt5-field">
          <label>Take Profit (0 = sin TP)</label>
          <input id="mt5InpTp" type="number" step="any" placeholder="0" style="width:120px;" />
        </div>
        <button type="button" class="pro-btn-sec" id="mt5AutoBuySlTp" title="Calcular SL (1.5x ATR) y TP (3x ATR) para COMPRA">⚡ Auto BUY</button>
        <button type="button" class="pro-btn-sec" id="mt5AutoSellSlTp" title="Calcular SL (1.5x ATR) y TP (3x ATR) para VENTA">⚡ Auto SELL</button>
        <button type="button" class="pro-btn-buy" id="mt5BtnBuy">🟢 COMPRAR (BUY)</button>
        <button type="button" class="pro-btn-sell" id="mt5BtnSell">🔴 VENDER (SELL)</button>
      </div>
      <div id="mt5OrderMsg" style="font-size:12px;font-family:'JetBrains Mono',monospace;min-height:18px;margin-bottom:6px;"></div>

      <div style="overflow-x:auto;">
        <table class="pro-mt5-table">
          <thead>
            <tr><th>Ticket</th><th>Símbolo</th><th>Tipo</th><th>Lotes</th><th>Apertura → Actual</th><th>PnL</th><th>Acción</th></tr>
          </thead>
          <tbody id="mt5PositionsBody">
            <tr><td colspan="7" style="text-align:center;color:#64748b;padding:8px;">Esperando conexión con dashboard_server.py...</td></tr>
          </tbody>
        </table>
      </div>
    `;
    // El panel de operación se acopla a la derecha del gráfico, DENTRO de la
    // misma tarjeta del chart SMC. Se envuelve el escenario en una fila.
    mt5Panel.classList.add("mt5-rail");
    const mt5Stage = document.getElementById("cpChartStage");
    const mt5Box = mt5Stage ? mt5Stage.parentElement : null;
    if (mt5Stage && mt5Box) {
      const mt5Fila = document.createElement("div");
      mt5Fila.className = "cp-chart-row";
      mt5Box.insertBefore(mt5Fila, mt5Stage);
      mt5Fila.appendChild(mt5Stage);
      mt5Fila.appendChild(mt5Panel);
      // el gráfico recalcula su ancho (ResizeObserver + evento)
      window.dispatchEvent(new Event("resize"));
    } else {
      master.appendChild(mt5Panel);
    }

    const sel = document.getElementById("mt5TermSelect");
    if (sel) {
      sel.value = getMt5Terminal();
      sel.addEventListener("change", () => {
        localStorage.setItem(MT5_TERM_KEY, sel.value);
        pollMt5Status();
      });
    }
    const urlInp = document.getElementById("mt5BridgeUrl");
    if (urlInp) {
      urlInp.addEventListener("change", () => {
        localStorage.setItem(MT5_URL_KEY, urlInp.value.trim());
        pollMt5Status();
      });
    }
    montarControlRobots();
    document.getElementById("mt5BtnRefresh")?.addEventListener("click", pollMt5Status);
    document.getElementById("mt5AutoBuySlTp")?.addEventListener("click", () => autoFillSlTp("BUY"));
    document.getElementById("mt5AutoSellSlTp")?.addEventListener("click", () => autoFillSlTp("SELL"));
    document.getElementById("mt5BtnBuy")?.addEventListener("click", () => sendMt5Order("BUY"));
    document.getElementById("mt5BtnSell")?.addEventListener("click", () => sendMt5Order("SELL"));

    pollMt5Status();
    if (!mt5PollTimer) mt5PollTimer = setInterval(() => { pollMt5Status(); pollBots(); }, 10000);
    // El gráfico puede pedir un refresco inmediato (tras mover SL/TP o cerrar)
    window.addEventListener("maro:mt5-refresh", () => { pollMt5Status(); });

    return true;
  }

  // Escuchar actualizaciones de velas del gráfico principal
  window.addEventListener("radar:candles-updated", () => {
    mountProUI();
    renderIndicatorsOnChart();
  });

  // Auto-montar en cuanto el Copilot esté listo en el DOM
  const bootTimer = setInterval(() => {
    if (mountProUI()) {
      renderIndicatorsOnChart();
      clearInterval(bootTimer);
    }
  }, 500);
})();
