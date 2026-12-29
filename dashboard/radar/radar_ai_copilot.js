/**
 * RADAR AI COPILOT — MULTI-ASSET INSTITUTIONAL TERMINAL (GBP/USD, XAU/USD, AUD/USD)
 * ==================================================================================
 * 1. Selector interactivo de activo: GBP/USD (Libra), XAU/USD (Oro) y AUD/USD (Australiano)
 *    sincronizado con las tarjetas y filtros del Radar.
 * 2. Gráfico TradingView SMC Engine (Lightweight Charts + Overlay Canvas 60FPS):
 *    - Dibuja gráficamente Order Blocks (OB+ Alcistas y OB- Bajistas) SIN FVG
 *    - Dibuja líneas y piscinas de liquidez BSL (Buy Stops) y SSL (Sell Stops)
 *    - Dibuja línea 50% Equilibrium (Zona Premium vs Descuento), EMAs 12/26 y señales Smart+IA
 * 3. Análisis de Libro de Órdenes, Contratos Compra/Venta y Tendencia H4->M5 para los 3 activos
 * 4. Interacción de IA 100% Institucional:
 *    - Sin mención de nombres personales ni de brokers/proveedores externos
 *    - Voz Femenina Permanente en Español
 */
(function () {
  if (window.__RADAR_AI_COPILOT_LOADED__) return;
  window.__RADAR_AI_COPILOT_LOADED__ = true;

  // Proxy seguro del servidor (Vercel Serverless / dashboard_server.py local)
  // Sin tokens ni API keys embebidos en el cliente; protegido con sesión MaroAuth.
  let _oandaProxyBase = null;    // null = sin probar, "" = no disponible (hosting estático)
  let _copilotProxyBase = null;  // null = sin probar, "" = no disponible

  function isUserAuthenticated() {
    if (window.MaroAuth && typeof window.MaroAuth.isAuthenticated === "function") {
      return window.MaroAuth.isAuthenticated();
    }
    return true;
  }

  function getAuthHeaders(extra) {
    const h = Object.assign({}, extra || {});
    if (window.MaroAuth && typeof window.MaroAuth.getAuthToken === "function") {
      const tok = window.MaroAuth.getAuthToken();
      if (tok) h["X-Radar-Auth"] = tok;
    }
    return h;
  }

  async function fetchJsonFromCandidates(candidates, options) {
    window.__MARO_LAST_HTTP_STATUS = 0;
    window.__MARO_LAST_NET_ERR = 0;
    for (const url of candidates) {
      try {
        const res = await fetch(url, options);
        if (res.ok) {
          const ct = (res.headers.get("content-type") || "").toLowerCase();
          if (ct.includes("application/json")) {
            const data = await res.json();
            return { ok: true, url, data };
          }
        } else {
          window.__MARO_LAST_HTTP_STATUS = res.status || 0;
        }
      } catch (_) {
        window.__MARO_LAST_NET_ERR = 1;
      }
    }
    return { ok: false, url: null, data: null };
  }

  async function fetchOandaProxy(queryString) {
    if (!isUserAuthenticated()) return null;
    if (_oandaProxyBase === "") return null;
    const candidates = _oandaProxyBase
      ? [`${_oandaProxyBase}?${queryString}`]
      : [`api/oanda?${queryString}`, `../api/oanda?${queryString}`];
    const r = await fetchJsonFromCandidates(candidates, {
      headers: getAuthHeaders()
    });
    if (r.ok && r.data && r.data.success) {
      window.__MARO_LAST_OANDA_ERR = r.data.fallback ? (r.data.oanda_status || 401) : 0;
      if (!_oandaProxyBase) {
        _oandaProxyBase = r.url.split("?")[0];
      }
      return r.data;
    }
    window.__MARO_LAST_OANDA_ERR =
      window.__MARO_LAST_HTTP_STATUS || (window.__MARO_LAST_NET_ERR ? -1 : 0);
    // Solo deshabilitar el proxy si no existe el endpoint (hosting estatico).
    // Ante 401/502/red se reintenta en el siguiente ciclo (asi se recupera solo al renovar OANDA).
    if (_oandaProxyBase === null && (window.__MARO_LAST_HTTP_STATUS === 404 || window.__MARO_LAST_NET_ERR)) {
      _oandaProxyBase = "";
    }
    return null;
  }

  async function fetchCopilotProxy(prompt) {
    if (!isUserAuthenticated()) return null;
    if (_copilotProxyBase === "") return null;
    const candidates = _copilotProxyBase
      ? [_copilotProxyBase]
      : ["api/copilot", "../api/copilot"];
    const r = await fetchJsonFromCandidates(candidates, {
      method: "POST",
      headers: getAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ prompt })
    });
    if (r.ok && r.data && r.data.success && r.data.text) {
      if (!_copilotProxyBase) {
        _copilotProxyBase = r.url;
      }
      return r.data;
    }
    if (_copilotProxyBase === null) {
      _copilotProxyBase = "";
    }
    return null;
  }

  // Catálogo de los 3 activos institucionales
  const INSTRUMENTS = {
    "GBP/USD": {
      key: "GBP/USD",
      raw: "GBP_USD",
      mt5: "GBPUSD",
      title: "GBP/USD (Libra / Dólar)",
      shortTitle: "GBP/USD",
      spokenName: "la libra dólar",
      icon: "💷",
      digits: 5,
      boxDecimals: 4,
      pipMult: 10000,
      minMove: 0.00001,
      obMinBody: 0.00008
    },
    "XAU/USD": {
      key: "XAU/USD",
      raw: "XAU_USD",
      mt5: "XAUUSD",
      title: "XAU/USD (Oro / Dólar)",
      shortTitle: "XAU/USD (Oro)",
      spokenName: "el oro",
      icon: "🥇",
      digits: 2,
      boxDecimals: 2,
      pipMult: 100,
      minMove: 0.01,
      obMinBody: 0.35
    },
    "AUD/USD": {
      key: "AUD/USD",
      raw: "AUD_USD",
      mt5: "AUDUSD",
      title: "AUD/USD (Dólar Australiano)",
      shortTitle: "AUD/USD",
      spokenName: "el dólar australiano",
      icon: "🦘",
      digits: 5,
      boxDecimals: 4,
      pipMult: 10000,
      minMove: 0.00001,
      obMinBody: 0.00006
    }
  };

  let currentAssetKey = "GBP/USD";
  const liveAssetsMap = {
    "GBP/USD": null,
    "XAU/USD": null,
    "AUD/USD": null
  };

  // Clave Gemini opcional BYOK (solo si el usuario la guarda manualmente en localStorage; nunca hardcodeada)
  const GEMINI_KEY = localStorage.getItem("MARO_GEMINI_KEY") || "";
  const GEMINI_MODELS = [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemma-4-31b-it",
    "gemma-4-26b-a4b-it",
    "gemini-3.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-2.5-flash"
  ];
  const ASSET_KEYS = ["GBP/USD", "XAU/USD", "AUD/USD"];
  let _bgRotateIdx = 0;

  let orbState = "idle"; // idle | listening | thinking | speaking
  let isListening = false;
  let recognition = null;
  let autoTimer = null;
  let audioPlayer = new Audio();

  // Estado del Gráfico SMC TradingView
  let tvChart = null;
  let candleSeries = null;
  let emaFastSeries = null;
  let emaSlowSeries = null;
  let currentTf = "M15";
  let chartCandles = [];
  // Entradas reales ejecutadas por el motor (marcadores CENTINELA)
  let centinelaEntradas = [];

  async function cargarEntradasCentinela() {
    try {
      const r = await fetch("/api/centinela/entradas", { cache: "no-store" });
      const j = await r.json();
      centinelaEntradas = (j && j.entradas) || [];
    } catch (_) {
      centinelaEntradas = [];
    }
    try { drawSmcOverlay(); } catch (_) {}
  }

  function marcadoresCentinela() {
    const sym = (currentAssetKey || "").replace("/", "").toUpperCase();
    const SEG = { M1: 60, M5: 300, M15: 900, M30: 1800, H1: 3600, H4: 14400 };
    const tfSeg = SEG[String(currentTf || "M5").toUpperCase()] || 300;
    const tiempos = new Set((chartCandles || []).map((c) => Number(c.time)));
    const salida = [];
    centinelaEntradas
      .filter((e) => !e.symbol || sym.indexOf(String(e.symbol).toUpperCase().slice(0, 3)) === 0)
      .filter((e) => e.epoch > 0)
      .forEach((e) => {
        let t = Math.floor(e.epoch / tfSeg) * tfSeg;
        if (!tiempos.has(t)) {
          if (tiempos.has(t - tfSeg)) t = t - tfSeg;
          else if (tiempos.has(t + tfSeg)) t = t + tfSeg;
          else return;   // la entrada cae fuera del histórico visible
        }
        salida.push({
          time: t,
          position: e.type === "BUY" ? "belowBar" : "aboveBar",
          color: e.type === "BUY" ? "#00e676" : "#ff2d55",
          shape: e.type === "BUY" ? "arrowUp" : "arrowDown",
          text: "CENTINELA " + e.type
        });
      });
    return salida;
  }

  let smcAnalysis = { orderBlocks: [], bslSwing: null, sslSwing: null, eqMid: null, markers: [] };
  let imbAnalysis = null;
  let chartIndAnalysis = null;
  let showOB = true;
  let showLiq = true;
  let showEQ = true;
  let showEMA = true;
  let showIMB = true;

  // Paneles visuales configurables (estilo TradingView):
  // visibilidad, altura independiente y parámetros persistidos por navegador.
  const IND_UI_KEY = "maro_radar_ind_ui_v1";
  const IND_UI_ORDER = ["rsi", "stoch", "delta"];
  const IND_UI_META = {
    rsi: { title: "RSI", color: "#a78bfa", btnId: "btnToggleRSI", icon: "📉" },
    stoch: { title: "Estocástico", color: "#22d3ee", btnId: "btnToggleStoch", icon: "📈" },
    delta: { title: "Volumen", color: "#00e676", btnId: "btnToggleDelta", icon: "📊" }
  };
  function indDefaultPaneHeight() {
    return (typeof window !== "undefined" && window.innerWidth <= 720) ? 48 : 76;
  }
  function indDefaultConfig() {
    const mod = window.MARO_CHART_INDICATORS;
    if (mod && mod.DEFAULT_CONFIG) return Object.assign({}, mod.DEFAULT_CONFIG);
    return {
      rsiPeriod: 14, rsiOverbought: 70, rsiOversold: 30,
      stochPeriod: 14, stochSmoothK: 3, stochSmoothD: 3,
      stochOverbought: 80, stochOversold: 20,
      volMaPeriod: 20, volShowMa: true, volShowCum: true
    };
  }
  function loadIndUiState() {
    const h = indDefaultPaneHeight();
    const cfg = indDefaultConfig();
    const state = {
      show: { rsi: true, stoch: true, delta: true },
      heights: { rsi: h, stoch: h, delta: h },
      config: cfg
    };
    try {
      const raw = JSON.parse(localStorage.getItem(IND_UI_KEY) || "null");
      if (raw && typeof raw === "object") {
        IND_UI_ORDER.forEach((k) => {
          if (raw.show && typeof raw.show[k] === "boolean") state.show[k] = raw.show[k];
          const hv = Number(raw.heights && raw.heights[k]);
          if (isFinite(hv) && hv >= 40) state.heights[k] = Math.min(360, Math.round(hv));
        });
        if (raw.config && typeof raw.config === "object") {
          const mod = window.MARO_CHART_INDICATORS;
          state.config = mod && mod.mergeConfig
            ? mod.mergeConfig(Object.assign({}, cfg, raw.config))
            : Object.assign({}, cfg, raw.config);
        }
      }
    } catch (_) {}
    return state;
  }
  const indUiState = loadIndUiState();
  let showRSI = indUiState.show.rsi;
  let showStoch = indUiState.show.stoch;
  let showVolDelta = indUiState.show.delta;
  let isChartExpanded = false;
  let isLoadingOlder = false;
  let hasMoreHistory = true;
  let _syncCanvasSizeFn = null;
  let _lastOlderLoadAt = 0;

  function getActiveInst() {
    return INSTRUMENTS[currentAssetKey] || INSTRUMENTS["GBP/USD"];
  }

  function getImbalanceConfig() {
    if (!window.MARO_IMBALANCE) return null;
    return window.MARO_IMBALANCE.mergeConfig(window.MARO_IMB_CONFIG || {});
  }

  function getChartIndicatorsConfig() {
    if (!window.MARO_CHART_INDICATORS) return null;
    return window.MARO_CHART_INDICATORS.mergeConfig(
      Object.assign({}, window.MARO_IND_CONFIG || {}, indUiState.config || {})
    );
  }

  function saveIndUiState() {
    try {
      localStorage.setItem(IND_UI_KEY, JSON.stringify(indUiState));
    } catch (_) {}
  }

  // Sanitizador estricto: elimina cualquier mención del nombre del usuario o de OANDA
  function sanitizeInstitutionalText(text) {
    if (!text) return "";
    return String(text)
      .replace(/[*#_`]/g, "")
      .replace(/\bGildardo\b\s*[,:]?\s*/gi, "")
      .replace(/\bde\s+OANDA\s+v20\b/gi, "del flujo institucional")
      .replace(/\bde\s+OANDA\b/gi, "del mercado institucional")
      .replace(/\ben\s+OANDA\b/gi, "en el libro institucional")
      .replace(/\bOANDA\s+v20\b/gi, "flujo institucional")
      .replace(/\bOANDA\b/gi, "flujo institucional")
      .replace(/\s{2,}/g, " ")
      .trim()
      .replace(/^[,.\s]+/, "")
      .replace(/^([a-záéíóúñ])/, m => m.toUpperCase());
  }

  // Inyectar estilos del Copilot y Controles SMC Multi-Activo
  const styleEl = document.createElement("style");
  styleEl.textContent = `
    .copilot-master-panel {
      background: linear-gradient(145deg, rgba(11, 16, 28, 0.96), rgba(7, 10, 18, 0.99));
      border: 1px solid rgba(0, 240, 255, 0.24);
      border-radius: 18px;
      padding: 20px;
      margin-bottom: 26px;
      box-shadow: 0 16px 45px rgba(0, 0, 0, 0.6), 0 0 25px rgba(0, 240, 255, 0.06);
      color: #f0f4f8;
      font-family: 'Inter', 'Outfit', sans-serif;
    }
    .copilot-top-bar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
      padding-bottom: 14px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      margin-bottom: 14px;
    }
    .copilot-brand {
      display: flex;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .copilot-badge {
      background: linear-gradient(135deg, #00f0ff, #7000ff);
      color: #fff;
      font-size: 11px;
      font-weight: 800;
      padding: 4px 10px;
      border-radius: 6px;
      letter-spacing: 0.8px;
    }
    .copilot-brand h3 {
      margin: 0;
      font-size: 18px;
      font-weight: 800;
      color: #fff;
    }
    .cp-asset-selector {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      margin-bottom: 16px;
      padding: 10px 14px;
      background: rgba(255, 255, 255, 0.02);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 14px;
    }
    .cp-asset-selector-label {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      color: #8e9bb0;
      margin-right: 6px;
      letter-spacing: 0.6px;
    }
    .cp-asset-btn {
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.12);
      color: #cbd5e1;
      padding: 8px 16px;
      border-radius: 30px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      transition: all 0.2s ease;
    }
    .cp-asset-btn:hover {
      background: rgba(0, 240, 255, 0.12);
      border-color: rgba(0, 240, 255, 0.4);
      color: #fff;
      transform: translateY(-1px);
    }
    .cp-asset-btn.active {
      background: linear-gradient(135deg, rgba(0, 240, 255, 0.22), rgba(112, 0, 255, 0.28));
      border-color: #00f0ff;
      color: #00f0ff;
      box-shadow: 0 0 18px rgba(0, 240, 255, 0.25);
    }
    .cp-select {
      background: rgba(7, 10, 18, 0.94);
      border: 1px solid rgba(0, 240, 255, 0.35);
      color: #e2e8f0;
      padding: 7px 12px;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 700;
      font-family: 'JetBrains Mono', monospace;
      cursor: pointer;
      outline: none;
      transition: all 0.15s ease;
    }
    .cp-select:hover, .cp-select:focus {
      border-color: #00f0ff;
      color: #fff;
      box-shadow: 0 0 10px rgba(0, 240, 255, 0.18);
    }
    .cp-select option { background: #0b1220; color: #e2e8f0; }
    .cp-select.cp-toolbar-select { padding: 4px 8px; font-size: 11px; border-radius: 6px; }
    .cp-ind-dropdown { position: relative; display: inline-block; }
    .cp-ind-menu {
      display: none;
      position: absolute;
      top: calc(100% + 6px);
      right: 0;
      min-width: 250px;
      max-height: min(75vh, 560px);
      overflow-y: auto;
      background: rgba(8, 12, 20, 0.98);
      border: 1px solid rgba(0, 240, 255, 0.35);
      border-radius: 10px;
      padding: 10px;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.65);
      z-index: 200;
    }
    .cp-ind-dropdown.open .cp-ind-menu { display: block; }
    .cp-ind-dropdown.open #cpIndicatorsBtn {
      background: rgba(0, 240, 255, 0.18);
      border-color: #00f0ff;
      color: #00f0ff;
    }
    .cp-ind-group-title {
      font-size: 10px;
      text-transform: uppercase;
      color: #8e9bb0;
      margin: 6px 0 5px;
      letter-spacing: 0.5px;
      font-weight: 700;
    }
    .cp-ind-menu-list { display: flex; flex-direction: column; gap: 5px; }
    .cp-ind-menu .cp-layer-btn,
    .cp-ind-menu .pro-ind-chip {
      width: 100%;
      box-sizing: border-box;
      display: flex;
      align-items: center;
      justify-content: flex-start;
      gap: 6px;
      text-align: left;
      padding: 6px 9px;
      border-radius: 6px;
    }
    .cp-ind-menu .cp-layer-btn.active { border-color: rgba(0, 230, 118, 0.5); }
    .cp-ind-menu-actions { display: flex; gap: 6px; margin-top: 6px; }
    .cp-ind-menu-actions .pro-btn-sec { flex: 1; padding: 4px 8px; }
    .cp-trend-bar {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      padding: 7px 14px;
      background: rgba(10, 15, 26, 0.9);
      border-bottom: 1px solid rgba(255, 255, 255, 0.07);
      font-size: 11px;
      font-family: 'JetBrains Mono', monospace;
      color: #cbd5e1;
    }
    .cp-trend-bar-label { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; font-weight: 700; }
    .cp-trend-bar .cp-tf-row { margin-top: 0; gap: 5px; }
    .cp-trend-bar .cp-tf-badge { flex: none; min-width: 46px; padding: 3px 9px; }
    .cp-trend-bar-meta { margin-left: auto; font-size: 10px; color: #94a3b8; }
    .cp-visual-panels {
      display: flex;
      flex-direction: column;
      flex: 0 0 auto;
      background: #070a10;
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 10px;
      overflow: hidden;
    }
    .cp-vp-pane {
      position: relative;
      flex: 0 0 auto;
      min-height: 40px;
      background: #070a10;
      overflow: visible;
    }
    .cp-vp-pane + .cp-vp-pane { border-top: 1px solid rgba(255, 255, 255, 0.09); }
    .cp-vp-pane canvas { display: block; width: 100%; height: 100%; }
    .cp-vp-head {
      position: absolute; top: 3px; left: 7px; right: 62px; z-index: 3;
      display: flex; align-items: center; gap: 5px;
      pointer-events: none; white-space: nowrap; overflow: hidden;
      font-family: 'JetBrains Mono', monospace; font-size: 10px; line-height: 1.1;
      color: #cbd5e1; text-shadow: 0 1px 3px rgba(0, 0, 0, 0.8);
    }
    .cp-vp-dot {
      width: 6px; height: 6px; border-radius: 50%; flex: 0 0 auto;
      box-shadow: 0 0 6px currentColor;
    }
    .cp-vp-title { font-weight: 700; color: #e2e8f0; }
    .cp-vp-param { color: #94a3b8; font-weight: 400; margin-left: 3px; }
    .cp-vp-values { color: #94a3b8; margin-left: 4px; overflow: hidden; text-overflow: ellipsis; }
    .cp-vp-tools { position: absolute; top: 2px; right: 3px; z-index: 4; display: flex; gap: 1px; }
    .cp-vp-btn {
      width: 22px; height: 20px; padding: 0; display: grid; place-items: center;
      background: rgba(8, 12, 20, 0.72); border: 1px solid transparent; border-radius: 5px;
      color: #94a3b8; font: 600 12px 'JetBrains Mono', monospace; cursor: pointer;
    }
    .cp-vp-btn:hover {
      color: #fff; border-color: rgba(0, 240, 255, 0.45); background: rgba(0, 240, 255, 0.12);
    }
    .cp-vp-btn[data-act="remove"]:hover {
      color: #ff8fa3; border-color: rgba(255, 51, 102, 0.5); background: rgba(255, 51, 102, 0.12);
    }
    .cp-vp-resize {
      position: absolute; left: 0; right: 0; bottom: 0; height: 7px;
      cursor: ns-resize; z-index: 6; touch-action: none;
    }
    .cp-vp-resize::after {
      content: ""; position: absolute; left: 50%; bottom: 1px; width: 28px; height: 2px;
      margin-left: -14px; border-radius: 2px; background: rgba(148, 163, 184, 0.28);
      opacity: 0; transition: opacity 0.15s ease;
    }
    .cp-vp-pane:hover .cp-vp-resize::after,
    .cp-vp-pane.resizing .cp-vp-resize::after { opacity: 1; background: rgba(0, 240, 255, 0.78); }
    .cp-vp-pane.resizing { z-index: 7; }
    .cp-ind-settings-overlay {
      position: fixed; inset: 0; z-index: 100010; display: none;
      align-items: center; justify-content: center; padding: 14px;
      background: rgba(2, 6, 12, 0.72); backdrop-filter: blur(4px);
    }
    .cp-ind-settings-overlay.open { display: flex; }
    .cp-ind-settings-card {
      width: min(390px, 100%); max-height: calc(100dvh - 28px); overflow: auto;
      background: linear-gradient(180deg, #0c1422, #070b12);
      border: 1px solid rgba(0, 240, 255, 0.35); border-radius: 14px;
      box-shadow: 0 24px 70px rgba(0, 0, 0, 0.7); color: #e2e8f0;
      font-family: 'Outfit', sans-serif;
    }
    .cp-ind-settings-head {
      display: flex; align-items: center; justify-content: space-between;
      padding: 12px 14px; border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      font-weight: 700; font-size: 14px;
    }
    .cp-ind-settings-head button {
      background: transparent; border: 0; color: #94a3b8; font-size: 16px;
      cursor: pointer; padding: 2px 6px; border-radius: 6px;
    }
    .cp-ind-settings-head button:hover { color: #fff; background: rgba(255, 255, 255, 0.08); }
    .cp-ind-settings-body { padding: 12px 14px; display: flex; flex-direction: column; gap: 9px; }
    .cp-ind-setting-row {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      font-size: 12px; color: #cbd5e1;
    }
    .cp-ind-setting-row input[type="number"] {
      width: 90px; background: rgba(255, 255, 255, 0.04); color: #e2e8f0;
      border: 1px solid rgba(255, 255, 255, 0.14); border-radius: 7px;
      padding: 6px 8px; font: 12px 'JetBrains Mono', monospace; outline: none;
    }
    .cp-ind-setting-row input[type="number"]:focus { border-color: #00f0ff; }
    .cp-ind-setting-row input[type="checkbox"] { width: 18px; height: 18px; accent-color: #00f0ff; }
    .cp-ind-settings-foot {
      display: flex; gap: 8px; justify-content: flex-end; padding: 10px 14px 14px;
      border-top: 1px solid rgba(255, 255, 255, 0.08);
    }
    .cp-ind-settings-foot button {
      border: 1px solid rgba(255, 255, 255, 0.14); background: rgba(255, 255, 255, 0.04);
      color: #cbd5e1; border-radius: 8px; padding: 7px 12px; cursor: pointer;
      font: 600 12px 'Outfit', sans-serif;
    }
    .cp-ind-settings-foot button:hover { color: #fff; border-color: rgba(0, 240, 255, 0.45); }
    .cp-ind-settings-foot button.primary {
      background: rgba(0, 240, 255, 0.14); border-color: rgba(0, 240, 255, 0.5); color: #9beeff;
    }
    .copilot-pills {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      font-family: 'JetBrains Mono', monospace;
      font-size: 12px;
    }
    .cp-pill {
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.1);
      padding: 5px 12px;
      border-radius: 30px;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .cp-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #00ff88;
      box-shadow: 0 0 8px #00ff88;
    }
    .cp-strip {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
      margin-bottom: 16px;
    }
    @media (max-width: 1100px) {
      .cp-strip { grid-template-columns: repeat(2, 1fr); }
    }
    @media (max-width: 640px) {
      .cp-strip { grid-template-columns: 1fr; }
    }
    .cp-metric-card {
      background: rgba(255, 255, 255, 0.025);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 12px;
      padding: 12px 14px;
    }
    .cp-metric-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 10px;
      text-transform: uppercase;
      font-weight: 700;
      color: #8e9bb0;
      margin-bottom: 6px;
    }
    .cp-metric-val {
      font-size: 15px;
      font-weight: 800;
      font-family: 'JetBrains Mono', monospace;
      color: #fff;
    }
    .cp-mini-bar {
      height: 7px;
      background: #1a2234;
      border-radius: 4px;
      display: flex;
      overflow: hidden;
      margin: 6px 0 4px;
    }
    .cp-fill-long { background: #00ff88; transition: width 0.4s ease; }
    .cp-fill-short { background: #ff3366; transition: width 0.4s ease; }
    .cp-tf-row {
      display: flex;
      gap: 5px;
      margin-top: 6px;
    }
    .cp-tf-badge {
      flex: 1;
      text-align: center;
      padding: 4px 2px;
      border-radius: 6px;
      font-size: 10px;
      font-weight: 700;
      font-family: 'JetBrains Mono', monospace;
      background: rgba(255, 255, 255, 0.03);
      border: 1px solid rgba(255, 255, 255, 0.08);
    }
    .cp-tf-badge.bull { color: #00ff88; border-color: rgba(0, 255, 136, 0.35); background: rgba(0, 255, 136, 0.08); }
    .cp-tf-badge.bear { color: #ff3366; border-color: rgba(255, 51, 102, 0.35); background: rgba(255, 51, 102, 0.08); }

    .copilot-cockpit-grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 16px;
    }
    @media (max-width: 1024px) {
      .copilot-cockpit-grid { grid-template-columns: 1fr; }
    }
    .cp-tv-box {
      background: #070a10;
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 14px;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      min-height: 550px;
    }
    .cp-tv-head {
      position: relative;
      z-index: 30;
      padding: 9px 14px;
      background: rgba(15, 22, 36, 0.9);
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 12px;
      font-weight: 600;
      color: #cbd5e1;
    }
    .cp-tv-toolbar {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .cp-tf-btn, .cp-layer-btn {
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.12);
      color: #94a3b8;
      padding: 4px 9px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 700;
      font-family: 'JetBrains Mono', monospace;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .cp-tf-btn:hover, .cp-layer-btn:hover {
      background: rgba(0, 240, 255, 0.12);
      color: #fff;
    }
    .cp-tf-btn.active {
      background: rgba(0, 240, 255, 0.2);
      border-color: #00f0ff;
      color: #00f0ff;
    }
    .cp-layer-btn.active {
      background: rgba(0, 230, 118, 0.16);
      border-color: rgba(0, 230, 118, 0.5);
      color: #00e676;
    }
    .cp-action-btn {
      background: rgba(0, 240, 255, 0.1);
      border: 1px solid rgba(0, 240, 255, 0.35);
      color: #00f0ff;
      padding: 4px 10px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 700;
      font-family: 'JetBrains Mono', monospace;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .cp-action-btn:hover {
      background: rgba(0, 240, 255, 0.22);
      color: #fff;
      box-shadow: 0 0 12px rgba(0, 240, 255, 0.25);
    }
    .cp-action-btn:disabled {
      opacity: 0.45;
      cursor: wait;
    }
    .cp-action-btn.expand-btn-highlight {
      background: linear-gradient(135deg, rgba(0, 240, 255, 0.22), rgba(112, 0, 255, 0.32));
      border: 1px solid #00f0ff;
      color: #ffffff;
      padding: 5px 12px;
      box-shadow: 0 0 12px rgba(0, 240, 255, 0.28);
    }
    .cp-action-btn.expand-active {
      background: rgba(255, 51, 102, 0.25);
      border-color: #ff3366;
      color: #ff6b8b;
      box-shadow: 0 0 14px rgba(255, 51, 102, 0.35);
    }
    .cp-action-btn.tg-send-btn {
      background: linear-gradient(135deg, rgba(34, 158, 217, 0.26), rgba(0, 136, 204, 0.36));
      border: 1px solid #29b6f6;
      color: #e0f7ff;
      padding: 5px 12px;
      box-shadow: 0 0 12px rgba(41, 182, 246, 0.28);
    }
    .cp-action-btn.tg-send-btn:hover {
      background: linear-gradient(135deg, rgba(34, 158, 217, 0.44), rgba(0, 136, 204, 0.56));
      color: #ffffff;
      box-shadow: 0 0 16px rgba(41, 182, 246, 0.48);
    }
    .cp-action-btn.tg-send-btn.tg-ok {
      background: rgba(0, 230, 118, 0.28);
      border-color: #00e676;
      color: #00ff88;
    }
    .cp-action-btn.tg-send-btn.tg-err {
      background: rgba(255, 51, 102, 0.28);
      border-color: #ff3366;
      color: #ff6b8b;
    }
    .cp-float-expand-btn {
      position: absolute;
      bottom: 36px;
      left: 12px;
      z-index: 20;
      background: rgba(7, 10, 18, 0.88);
      border: 1px solid rgba(0, 240, 255, 0.55);
      color: #00f0ff;
      padding: 6px 12px;
      border-radius: 8px;
      font-size: 11px;
      font-weight: 800;
      font-family: 'JetBrains Mono', monospace;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.65);
      backdrop-filter: blur(6px);
      transition: all 0.18s ease;
    }
    .cp-float-expand-btn:hover {
      background: rgba(0, 240, 255, 0.22);
      color: #ffffff;
      transform: translateY(-1px);
    }
    /* MODO PANTALLA EXPANDIDA (GRÁFICO GIGANTE + IA SIEMPRE VISIBLE AL LADO) */
    .copilot-master-panel.cp-expanded {
      position: fixed;
      inset: 0;
      z-index: 9999;
      margin: 0;
      border-radius: 0;
      border: none;
      padding: 10px 14px;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      background: #06090f;
      box-shadow: none;
    }
    .copilot-master-panel.cp-expanded .copilot-top-bar {
      padding-bottom: 8px;
      margin-bottom: 8px;
    }
    .copilot-master-panel.cp-expanded .copilot-brand h3 {
      font-size: 15px;
    }
    .copilot-master-panel.cp-expanded .cp-asset-selector {
      margin-bottom: 8px;
      padding: 6px 10px;
    }
    .copilot-master-panel.cp-expanded .cp-asset-btn {
      padding: 5px 12px;
      font-size: 12px;
    }
    .copilot-master-panel.cp-expanded .cp-select {
      padding: 4px 10px;
      font-size: 11px;
    }
    .copilot-master-panel.cp-expanded .cp-trend-bar {
      padding: 5px 14px;
    }
    .copilot-master-panel.cp-expanded .cp-strip {
      display: none;
    }
    .copilot-master-panel.cp-expanded .copilot-cockpit-grid {
      flex: 1;
      min-height: 0;
      grid-template-columns: 1fr;
      gap: 12px;
    }
    .copilot-master-panel.cp-expanded .cp-tv-box {
      height: 100%;
      min-height: 0;
    }
    .copilot-master-panel.cp-expanded .cp-chart-stage {
      min-height: 0;
      height: 100%;
    }
    .copilot-master-panel.cp-expanded #cp_lw_chart {
      height: 100% !important;
    }
    .copilot-master-panel.cp-expanded .cp-orb-box {
      height: 100%;
      min-height: 0;
      overflow-y: auto;
      padding: 12px;
      justify-content: flex-start;
    }
    .copilot-master-panel.cp-expanded .cp-orb-wrap {
      width: 112px;
      height: 112px;
      flex-shrink: 0;
    }
    .copilot-master-panel.cp-expanded .cp-speech-area {
      max-height: 150px;
      overflow-y: auto;
    }
    @media (max-width: 960px) {
      .copilot-master-panel.cp-expanded .copilot-cockpit-grid {
        grid-template-columns: 1fr;
        grid-template-rows: 1fr minmax(210px, 34vh);
      }
      .copilot-master-panel.cp-expanded .cp-orb-wrap {
        width: 72px;
        height: 72px;
      }
    }
    .cp-chart-stage {
      position: relative;
      flex: 1;
      width: 100%;
      min-height: 500px;
      background: #070a10;
    }
    #cp_lw_chart {
      width: 100%;
      height: 500px;
    }
    #cp_smc_canvas {
      position: absolute;
      top: 0;
      left: 0;
      pointer-events: none;
      z-index: 10;
    }
    .cp-smc-legend {
      position: absolute;
      top: 10px;
      left: 12px;
      z-index: 15;
      pointer-events: none;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 11px;
      font-family: 'JetBrains Mono', monospace;
    }
    .cp-leg-pill {
      background: rgba(7, 10, 16, 0.84);
      border: 1px solid rgba(255, 255, 255, 0.12);
      padding: 3px 8px;
      border-radius: 5px;
      display: flex;
      align-items: center;
      gap: 5px;
      backdrop-filter: blur(4px);
    }
    .cp-orb-box {
      background: rgba(15, 20, 32, 0.85);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 14px;
      padding: 16px;
      display: flex;
      flex-direction: column;
      align-items: center;
    }
    .cp-orb-wrap {
      width: 175px;
      height: 175px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .cp-status-pill {
      margin-top: 8px;
      background: rgba(0, 240, 255, 0.1);
      border: 1px solid rgba(0, 240, 255, 0.3);
      color: #00f0ff;
      padding: 4px 12px;
      border-radius: 30px;
      font-size: 11px;
      font-weight: 700;
    }
    .cp-status-pill.listening {
      background: rgba(0, 255, 136, 0.15);
      border-color: #00ff88;
      color: #00ff88;
    }
    .cp-status-pill.speaking {
      background: rgba(168, 85, 247, 0.18);
      border-color: #a855f7;
      color: #d8b4fe;
    }
    .cp-speech-area {
      margin-top: 10px;
      text-align: center;
      min-height: 58px;
      width: 100%;
      padding: 8px 10px;
      background: rgba(0, 0, 0, 0.25);
      border-radius: 10px;
      border: 1px solid rgba(255, 255, 255, 0.05);
    }
    .cp-user-q {
      font-size: 11px;
      color: #94a3b8;
      font-style: italic;
      margin-bottom: 4px;
    }
    .cp-ai-a {
      font-size: 13px;
      font-weight: 500;
      line-height: 1.42;
      color: #f1f5f9;
    }
    .cp-btn-mic {
      width: 100%;
      margin-top: 10px;
      background: linear-gradient(135deg, #00f0ff, #0077ff);
      color: #040914;
      border: none;
      padding: 11px 16px;
      border-radius: 40px;
      font-size: 13px;
      font-weight: 800;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      box-shadow: 0 6px 20px rgba(0, 240, 255, 0.3);
      transition: all 0.2s ease;
    }
    .cp-btn-mic:hover {
      transform: translateY(-1px);
      box-shadow: 0 8px 25px rgba(0, 240, 255, 0.45);
    }
    .cp-btn-mic.recording {
      background: linear-gradient(135deg, #ff3366, #ff0044);
      color: #fff;
      box-shadow: 0 0 22px rgba(255, 51, 102, 0.65);
    }
    .cp-input-row {
      display: flex;
      gap: 6px;
      width: 100%;
      margin-top: 8px;
    }
    .cp-text-input {
      flex: 1;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 20px;
      padding: 8px 12px;
      color: #fff;
      font-size: 12px;
      outline: none;
    }
    .cp-text-input:focus {
      border-color: #00f0ff;
    }
    .cp-btn-send {
      background: rgba(0, 240, 255, 0.15);
      border: 1px solid rgba(0, 240, 255, 0.35);
      color: #00f0ff;
      border-radius: 20px;
      padding: 0 12px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .cp-quick-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
      width: 100%;
      margin-top: 10px;
    }
    .cp-q-btn {
      background: rgba(255, 255, 255, 0.03);
      border: 1px solid rgba(255, 255, 255, 0.08);
      color: #cbd5e1;
      padding: 7px 11px;
      border-radius: 8px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      justify-content: space-between;
      align-items: center;
      transition: all 0.2s ease;
    }
    .cp-q-btn:hover {
      background: rgba(0, 240, 255, 0.1);
      color: #00f0ff;
      border-color: rgba(0, 240, 255, 0.3);
      padding-left: 14px;
    }
    .radar-card, .strip-card {
      cursor: pointer;
      transition: transform 0.18s ease, box-shadow 0.18s ease;
    }
    .radar-card:hover, .strip-card:hover {
      transform: translateY(-2px);
    }
  `;
  document.head.appendChild(styleEl);

  function buildCopilotHTML() {
    return `
      <div class="copilot-master-panel" id="gbpCopilotMaster">
        <div class="copilot-top-bar">
          <div class="copilot-brand">
            <span class="copilot-badge">SMART+IA SMC ENGINE • ORDER FLOW</span>
            <h3 id="cpHeaderTitle">💷 Agente Institucional en Vivo — GBP/USD (Libra / Dólar)</h3>
          </div>
          <div class="copilot-pills">
            <div class="cp-pill"><span class="cp-dot"></span><span id="cpLiveState">Libro de Órdenes: EN VIVO</span></div>
            <div class="cp-pill" id="cpPricePill">GBP/USD: --</div>
            <div class="cp-pill" id="cpSpreadPill">Spread: --</div>
            <button class="cp-pill" id="cpBtnAuto" style="cursor:pointer; color:#00f0ff;">⏱️ Narradora Auto: OFF</button>
          </div>
        </div>

        <!-- SELECTOR DESPLEGABLE DE ACTIVO (GBP/USD, XAU/USD ORO, AUD/USD) -->
        <div class="cp-asset-selector">
          <span class="cp-asset-selector-label">🎯 Activo para Gráfico e IA:</span>
          <select id="cpAssetSelect" class="cp-select" title="Seleccionar activo para gráfico e IA">
            <option value="GBP/USD" data-cp-asset="GBP/USD" selected>💷 GBP/USD (Libra / Dólar)</option>
            <option value="XAU/USD" data-cp-asset="XAU/USD">🥇 XAU/USD (Oro / Gold)</option>
            <option value="AUD/USD" data-cp-asset="AUD/USD">🦘 AUD/USD (Dólar Australiano)</option>
          </select>
        </div>

        <!-- CINTA DE 4 PILARES DEL ACTIVO SELECCIONADO -->
        <div class="cp-strip">
          <!-- 1. INFORME RADAR & SESGO -->
          <div class="cp-metric-card">
            <div class="cp-metric-head">
              <span id="cpPillar1Title">1. Informe Radar GBP/USD</span>
              <span id="cpBiasTag" style="color:#00f0ff;">NEUTRAL</span>
            </div>
            <div class="cp-metric-val" id="cpBiasDesc" style="font-size:13px; color:#00f0ff;">CARGANDO FLUJO...</div>
            <div style="font-size:11px; color:#94a3b8; margin-top:4px;" id="cpProbTxt">Probabilidad: 50% Compra / 50% Venta</div>
          </div>

          <!-- 2. CONTRATOS COMPRA/VENTA (POSITION BOOK) -->
          <div class="cp-metric-card">
            <div class="cp-metric-head">
              <span>2. Contratos Compra vs Venta</span>
              <span style="color:#fbbf24;" id="cpContrarianTag">CONTRARIAN</span>
            </div>
            <div class="cp-mini-bar">
              <div class="cp-fill-long" id="cpBarLong" style="width:50%;"></div>
              <div class="cp-fill-short" id="cpBarShort" style="width:50%;"></div>
            </div>
            <div style="display:flex; justify-content:space-between; font-size:11px; font-family:'JetBrains Mono';">
              <span style="color:#00ff88;" id="cpLongPct">🟢 Compras: 50%</span>
              <span style="color:#ff3366;" id="cpShortPct">🔴 Ventas: 50%</span>
            </div>
            <div style="font-size:10px; color:#94a3b8; margin-top:3px;" id="cpTrappedTxt">⚠️ Atrapados en pérdida: --</div>
          </div>

          <!-- 3. LIBRO DE ÓRDENES (ORDER BOOK) -->
          <div class="cp-metric-card">
            <div class="cp-metric-head">
              <span>3. Libro de Órdenes (BSL / SSL)</span>
              <span style="color:#00f0ff;" id="cpObRatio">50% L / 50% S</span>
            </div>
            <div style="display:flex; justify-content:space-between; font-family:'JetBrains Mono'; font-size:12px; margin-top:4px;">
              <span style="color:#00f0ff;" id="cpBslTarget">🎯 BSL: --</span>
              <span style="color:#ff3366;" id="cpSslTarget">🎯 SSL: --</span>
            </div>
            <div style="font-size:11px; color:#94a3b8; margin-top:5px;" id="cpZoneTxt">Zona SMC: --</div>
          </div>

        </div>

        <!-- COCKPIT: GRÁFICO TRADINGVIEW SMC (OB + BSL + SSL, SIN FVG) + ORBE DE VOZ FEMENINA -->
        <div class="copilot-cockpit-grid">
          <div class="cp-tv-box">
            <div class="cp-tv-head">
              <div style="display:flex; align-items:center; gap:8px;">
                <span>📈 <strong id="cpChartTitle">Smart+IA SMC Chart — GBP/USD</strong></span>
                <span style="font-size:11px; color:#00e676; font-family:'JetBrains Mono';" id="cpChartStatus">(OB + BSL + SSL Activos)</span>
              </div>
              <div class="cp-tv-toolbar">
                <!-- Selector Temporalidad (Combo Box) -->
                <select id="cpTfSelect" class="cp-select cp-toolbar-select" title="Temporalidad del gráfico">
                  <option value="M1">⏱️ M1</option>
                  <option value="M5">⏱️ M5</option>
                  <option value="M15" selected>⏱️ M15</option>
                  <option value="M30">⏱️ M30</option>
                  <option value="H1">⏱️ H1</option>
                  <option value="H4">⏱️ H4</option>
                </select>
                <!-- Todos los indicadores y EMAs agrupados en un desplegable -->
                <div class="cp-ind-dropdown" id="cpIndicatorsDropdown">
                  <button type="button" class="cp-layer-btn" id="cpIndicatorsBtn" title="Mostrar/Ocultar indicadores, capas SMC y EMAs">📐 Indicadores ▾</button>
                  <div class="cp-ind-menu" id="cpIndicatorsMenu">
                    <div class="cp-ind-group-title">Capas SMC</div>
                    <div class="cp-ind-menu-list">
                      <button type="button" class="cp-layer-btn active" id="btnToggleOB" title="Mostrar/Ocultar Order Blocks">📦 OB — Order Blocks</button>
                      <button type="button" class="cp-layer-btn active" id="btnToggleLiq" title="Mostrar/Ocultar Liquidez BSL y SSL">💧 BSL/SSL — Liquidez</button>
                      <button type="button" class="cp-layer-btn active" id="btnToggleEQ" title="Mostrar/Ocultar 50% Equilibrium SMC">⚖️ 50% EQ — Equilibrium</button>
                      <button type="button" class="cp-layer-btn active" id="btnToggleEMA" title="Mostrar/Ocultar EMAs 12/26">📈 EMAs 12/26</button>
                      <button type="button" class="cp-layer-btn active" id="btnToggleIMB" title="Mostrar/Ocultar Imbalance Detector (FVG / OG / VI) y su panel de frecuencias">▦ IMB — FVG / OG / VI</button>
                    </div>
                    <div class="cp-ind-group-title">Indicadores Técnicos y EMAs</div>
                    <div class="cp-ind-menu-list" id="cpProIndList"></div>
                    <div class="cp-ind-group-title">Paneles Visuales</div>
                    <div class="cp-ind-menu-list">
                      <button type="button" class="cp-layer-btn active" id="btnToggleRSI" title="Mostrar/Ocultar panel visual RSI (14)">📉 RSI (14)</button>
                      <button type="button" class="cp-layer-btn active" id="btnToggleStoch" title="Mostrar/Ocultar panel visual Estocástico (14,3,3)">📈 Estocástico (14,3,3)</button>
                      <button type="button" class="cp-layer-btn active" id="btnToggleDelta" title="Mostrar/Ocultar panel visual Volumen Delta">📊 Volumen Delta</button>
                    </div>
                  </div>
                </div>
                <span style="color:#334155;">|</span>
                <!-- Historial & Pantalla Expandida -->
                <button class="cp-action-btn" id="btnLoadMoreHistory" title="Cargar +300 velas más atrás en el historial">⏮ +Historial</button>
                <button class="cp-action-btn" id="btnScrollLatest" title="Volver a la vela actual en vivo">⏭ Hoy</button>
                <button class="cp-action-btn expand-btn-highlight" id="btnExpandChart" title="Expandir gráfico a pantalla completa manteniendo visible la IA">⛶ Pantalla Completa</button>
              </div>
            </div>

            <!-- Tendencias H4→M5 junto al gráfico (visible también en pantalla completa) -->
            <div class="cp-trend-bar" id="cpTrendBar">
              <span class="cp-trend-bar-label">📊 Tendencia H4 → M5 <span style="color:#00ff88;" id="cpTfSummary">MULTITEMPORAL</span></span>
              <div class="cp-tf-row">
                <div class="cp-tf-badge bull" id="cpTfH4">H4 🟢</div>
                <div class="cp-tf-badge bull" id="cpTfH1">H1 🟢</div>
                <div class="cp-tf-badge bull" id="cpTfM30">M30 🟢</div>
                <div class="cp-tf-badge bull" id="cpTfM15">M15 🟢</div>
                <div class="cp-tf-badge bull" id="cpTfM5">M5 🟢</div>
              </div>
              <span class="cp-trend-bar-meta" id="cpH1EqTxt">Rango H1: --</span>
            </div>

            <div class="cp-chart-stage" id="cpChartStage">
              <div class="cp-smc-legend">
                <div class="cp-leg-pill"><span style="width:10px;height:10px;background:rgba(0,230,118,0.35);border:1px solid #00E676;display:inline-block;"></span><span>OB+ Alcista (Demanda)</span></div>
                <div class="cp-leg-pill"><span style="width:10px;height:10px;background:rgba(255,23,68,0.35);border:1px solid #FF1744;display:inline-block;"></span><span>OB- Bajista (Oferta)</span></div>
                <div class="cp-leg-pill"><span style="color:#FFD700;">---</span><span>BSL / SSL Estructura</span></div>
                <div class="cp-leg-pill"><span style="color:#00E5FF;">━━</span><span>Piscinas Liquidez (BSL/SSL)</span></div>
                <div class="cp-leg-pill" id="cpLegIMB"><span style="width:10px;height:10px;background:rgba(33,87,243,0.45);border:1px solid #2157f3;display:inline-block;"></span><span style="width:10px;height:10px;background:rgba(255,17,0,0.45);border:1px solid #ff1100;display:inline-block;"></span><span>FVG / OG / VI (Imbalance)</span></div>
              </div>
              <button class="cp-float-expand-btn" id="btnExpandChartFloat" title="Expandir o contraer gráfico a pantalla completa (ESC)">⛶ Pantalla Completa</button>
              <div id="cp_lw_chart"></div>
              <canvas id="cp_smc_canvas"></canvas>
            </div>
            <div class="cp-visual-panels" id="cpVisualPanels" title="Paneles visuales: RSI, Estocástico y Volumen Delta"></div>
          </div>

        </div>
      </div>
    `;
  }

  // Cambiar de activo activo (GBP/USD, XAU/USD, AUD/USD) y actualizar gráfico, 4 pilares y contexto de IA
  function selectActiveAsset(assetKey, speakAnnouncement) {
    let targetKey = "GBP/USD";
    const norm = String(assetKey || "").toUpperCase();
    if (norm.includes("XAU") || norm.includes("ORO") || norm.includes("GOLD")) {
      targetKey = "XAU/USD";
    } else if (norm.includes("AUD")) {
      targetKey = "AUD/USD";
    } else if (norm.includes("GBP") || norm.includes("LIBRA")) {
      targetKey = "GBP/USD";
    } else {
      return;
    }

    const changed = (currentAssetKey !== targetKey);
    currentAssetKey = targetKey;
    const inst = getActiveInst();

    // Actualizar combo box del selector de activo
    const assetSelect = document.getElementById("cpAssetSelect");
    if (assetSelect) assetSelect.value = currentAssetKey;

    // Actualizar títulos dinámicos
    const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    setTxt("cpHeaderTitle", `${inst.icon} Agente Institucional en Vivo — ${inst.title}`);
    setTxt("cpPillar1Title", `1. Informe Radar ${inst.shortTitle}`);
    setTxt("cpChartTitle", `Smart+IA SMC Chart — ${inst.shortTitle}`);
    setTxt("cpQuick1Lbl", `${inst.icon} Informe Completo del Radar ${inst.shortTitle}`);
    if (orbState === "idle") {
      setTxt("cpStatusPill", `● Analista IA ${inst.shortTitle} Lista`);
    }

    // Ajustar formato de decimales de la serie de velas en TradingView LightweightCharts
    if (candleSeries) {
      candleSeries.applyOptions({
        priceFormat: { type: "price", precision: inst.digits, minMove: inst.minMove }
      });
    }

    // Actualizar telemetría de los 4 pilares y recargar velas + Order Blocks + BSL/SSL del activo
    const activeData = getAssetData(currentAssetKey);
    if (activeData) {
      renderCopilotTelemetry(activeData);
    } else {
      refreshSingleAssetFlow(currentAssetKey);
    }

    if (changed || !chartCandles.length) {
      chartCandles = [];
      hasMoreHistory = true;
      isLoadingOlder = false;
      const btnHist = document.getElementById("btnLoadMoreHistory");
      if (btnHist) { btnHist.disabled = false; btnHist.textContent = "⏮ +Historial"; }
      loadChartCandles(currentTf, false);
    }

    if (speakAnnouncement) {
      askCopilotAI(`Dame el informe situacional completo del Radar para ${inst.shortTitle} con sus Order Blocks y liquidez.`);
    }
  }

  let _copilotMounted = false;
  let _telemetryStarted = false;

  function startCopilotLiveFeeds() {
    if (!isUserAuthenticated()) return;
    _oandaProxyBase = null;
    _copilotProxyBase = null;
    loadChartCandles(currentTf, false);
    refreshAllAssetsTelemetry();
    if (!_telemetryStarted) {
      _telemetryStarted = true;
      setInterval(() => {
        if (isUserAuthenticated()) refreshAllAssetsTelemetry();
      }, 14000);
      setInterval(() => {
        if (isUserAuthenticated()) loadChartCandles(currentTf, true);
      }, 15000);
    }
    iniciarTickTiempoReal();
  }

  /* ---------------- Tick en tiempo real del gráfico -------------------
     Cada 3 s pide SOLO el precio (respuesta de ~200 bytes) y actualiza la
     vela en curso. No vuelve a pedir las 300 velas: eso sigue cada 15 s. */
  const CPF_TF_SEGUNDOS = { M1: 60, M5: 300, M15: 900, M30: 1800, H1: 3600, H4: 14400 };
  // Intervalo del tick de precio: FIJO en 3 s (decisión del trader).
  // No se expone en la interfaz para que no se cambie por accidente.
  const CPF_TICK_MS = 3000;
  let _cpfTickTimer = null;
  let _cpfTickBusy = false;
  let _cpfNuevaVela = null;

  async function tickTiempoReal() {
    if (_cpfTickBusy || document.hidden || !isUserAuthenticated()) return;
    if (!candleSeries || !chartCandles.length) return;

    _cpfTickBusy = true;
    try {
      const inst = getActiveInst();
      const d = await fetchOandaProxy("action=price&instrument=" + encodeURIComponent(inst.raw));
      if (!d || !d.success) return;
      const precio = Number(d.mid);
      if (!Number.isFinite(precio)) return;

      const ahora = Number(d.time) || Math.floor(Date.now() / 1000);
      const seg = CPF_TF_SEGUNDOS[currentTf] || 60;
      const inicioVela = Math.floor(ahora / seg) * seg;
      const ultima = chartCandles[chartCandles.length - 1];

      const pill = document.getElementById("cpPricePill");
      if (pill) pill.textContent = inst.shortTitle + ": " + precio.toFixed(inst.digits);

      if (ultima && ultima.time === inicioVela) {
        const vela = {
          time: ultima.time,
          open: ultima.open,
          high: Math.max(ultima.high, precio),
          low: Math.min(ultima.low, precio),
          close: precio
        };
        chartCandles[chartCandles.length - 1] = vela;
        try { candleSeries.update(vela); } catch (_) {}
      } else if (ultima && inicioVela > ultima.time) {
        // Cambio de vela: crearla de inmediato con el precio actual (el refresco de 15 s la completa)
        const vela = {
          time: inicioVela,
          open: ultima.close,
          high: Math.max(ultima.close, precio),
          low: Math.min(ultima.close, precio),
          close: precio
        };
        chartCandles.push(vela);
        try { candleSeries.update(vela); } catch (_) {}
      }
    } catch (_) {
      /* silencioso: el refresco de 15 s mantiene el gráfico al día */
    } finally {
      _cpfTickBusy = false;
    }
  }

  function iniciarTickTiempoReal() {
    if (_cpfTickTimer) return;
    _cpfTickTimer = setInterval(tickTiempoReal, CPF_TICK_MS);
    tickTiempoReal();
  }

  let _agentBase = null;
  let agentHistory = [];
  let cpfBot = "";
  let _botExpertsData = null;
  try {
    cpfBot = localStorage.getItem("MARO_RADAR_BOT_EXPERT") || "";
  } catch (_) {}

  function botExpertNombre(id) {
    const sel = document.getElementById("cpBotSelect");
    if (sel) {
      const opt = [...sel.options].find((o) => o.value === id);
      if (opt) return opt.textContent;
    }
    return id || "";
  }

  function botExpertPrompt(code) {
    const nombre = botExpertNombre(cpfBot);
    if (code === "scorecard") {
      return `Dame el scorecard de ${nombre}: win rate, profit factor, expectativa, drawdown, rachas y desglose por sesion, lado y simbolo, con los hallazgos principales.`;
    }
    if (code === "entradas") {
      return `Analiza las entradas de ${nombre}: cita operaciones concretas con ticket, explica patrones por horario, sesion, lado, simbolo y notas, y que dicen los datos sobre su comportamiento.`;
    }
    if (code === "mejoras") {
      return `Sugiere mejoras concretas y priorizadas para ${nombre} con base en sus datos reales. Para cada mejora indica el parametro exacto a ajustar y la metrica con la que se validaria.`;
    }
    if (code === "perfil") {
      return `Resume el perfil de estrategia de ${nombre}: reglas de entrada, salidas, riesgo, parametros clave y puntos a vigilar.`;
    }
    return code;
  }

  function pintarBotExpertBar() {
    const sel = document.getElementById("cpBotSelect");
    const bar = document.getElementById("cpBotBar");
    const badge = document.getElementById("cpBotBadge");
    if (!sel) return;
    sel.value = cpfBot || "";
    if (bar) bar.classList.toggle("cp-bot-on", Boolean(cpfBot));
    if (!badge) return;
    if (!cpfBot) {
      badge.textContent = "";
      return;
    }
    const b = _botExpertsData && (_botExpertsData.bots || []).find((x) => x.id === cpfBot);
    if (b && b.scorecard && b.scorecard.resumen) {
      const r = b.scorecard.resumen;
      badge.textContent = r.operaciones + " ops · WR " + (r.win_rate_pct || 0) + "% · " + (r.profit_total || 0) + " USD";
    } else {
      badge.textContent = "experto activo";
    }
  }

  async function cargarBotExpertsRadar() {
    if (!isUserAuthenticated()) return;
    if (_agentBase === "") return;
    const candidatos = _agentBase
      ? [_agentBase + "?action=bot_experts"]
      : ["api/agent?action=bot_experts", "../api/agent?action=bot_experts"];
    try {
      const r = await fetchJsonFromCandidates(candidatos, { headers: getAuthHeaders(), cache: "no-store" });
      if (r.ok && r.data && r.data.success) {
        if (!_agentBase) _agentBase = r.url.split("?")[0];
        _botExpertsData = r.data;
        pintarBotExpertBar();
      }
    } catch (_) {}
  }

  let _botExpertBound = false;
  function initBotExpertUI() {
    const sel = document.getElementById("cpBotSelect");
    if (!sel) return;
    pintarBotExpertBar();
    if (!_botExpertBound) {
      _botExpertBound = true;
      sel.addEventListener("change", () => {
        cpfBot = sel.value || "";
        try { localStorage.setItem("MARO_RADAR_BOT_EXPERT", cpfBot); } catch (_) {}
        agentHistory = [];
        pintarBotExpertBar();
        auraCtx();
        if (cpfBot) {
          const nombre = botExpertNombre(cpfBot);
          auraSetStatus("experto " + nombre + " activo");
        } else {
          auraSetStatus("agente general");
        }
      });
      const quick = document.getElementById("cpBotQuick");
      if (quick) {
        quick.addEventListener("click", (e) => {
          const b = e.target.closest("[data-bot-q]");
          if (!b || !cpfBot) return;
          askCopilotAI(botExpertPrompt(b.getAttribute("data-bot-q")));
        });
      }
    }
    cargarBotExpertsRadar();
  }

  /** Foto compacta del estado del Radar que el agente usa como datos frescos. */
  function buildMercadoSnapshot() {
    const lista = [];
    Object.keys(liveAssetsMap).forEach((k) => {
      if (liveAssetsMap[k]) lista.push(liveAssetsMap[k]);
    });
    const base = getAssetData(currentAssetKey) || lista[0] || null;
    const activo = base
      ? Object.assign({}, base, {
          technical_smc: Object.assign({}, base.technical_smc || {}, smcAnalysis || {})
        })
      : null;
    const cal = (typeof radarData !== "undefined" && radarData && radarData.calendar) || [];
    return {
      activo: activo,
      activos: lista,
      timeframe: currentTf,
      calendario: cal,
      actualizado: new Date().toISOString()
    };
  }

  /** Pregunta al agente del Radar con function calling. */
  async function askRadarAgent(questionText) {
    if (!isUserAuthenticated()) return null;
    if (_agentBase === "") return null;
    const candidatos = _agentBase ? [_agentBase] : ["api/agent", "../api/agent"];
    const modo = cpfModo === "deep" ? "deep" : "fast";
    const r = await fetchJsonFromCandidates(candidatos, {
      method: "POST",
      headers: getAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        message: questionText,
        mode: modo,
        bot: cpfBot || undefined,
        context: Object.assign(
          { activo: currentAssetKey, timeframe: currentTf, vista: "radar" },
          cpfBot ? { bot: cpfBot } : {}
        ),
        history: agentHistory.slice(-6),
        mercado: buildMercadoSnapshot()
      })
    });
    if (r.ok && r.data && r.data.success && r.data.text) {
      if (!_agentBase) _agentBase = r.url;
      agentHistory.push({ role: "user", text: questionText });
      agentHistory.push({ role: "assistant", text: r.data.text });
      if (agentHistory.length > 12) agentHistory = agentHistory.slice(-12);
      return r.data;
    }
    if (_agentBase === null) _agentBase = "";
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* Aura — agente flotante del Radar                                    */
  /* Diseño portado tal cual de la Bitacora 2.0 (preview.html/css)       */
  /* ------------------------------------------------------------------ */

  let cpfAbierto = false;
  let cpfVozOn = true;
  let cpfModo = "fast";
  let _auraTalkTimer = null;

  try {
    cpfVozOn = localStorage.getItem("MARO_AURA_VOZ") !== "0";
    cpfModo = localStorage.getItem("MARO_AURA_MODO") === "deep" ? "deep" : "fast";
  } catch (_) {}

  function auraEsc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function auraInline(s) {
    return s
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/#(\d{5,})/g, '<button class="tk" data-ticket="$1">#$1</button>');
  }

  function auraMd(text) {
    const lines = auraEsc(text).split("\n");
    const out = [];
    let list = null;
    const flush = () => {
      if (list) { out.push("<ul>" + list.join("") + "</ul>"); list = null; }
    };
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) { flush(); continue; }
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) { flush(); out.push("<hr>"); continue; }
      if (/^#{1,4}\s+/.test(line)) {
        flush();
        out.push("<h4>" + auraInline(line.replace(/^#{1,4}\s+/, "")) + "</h4>");
        continue;
      }
      if (/^[-*•·]\s+/.test(line) || /^\d+[.)]\s+/.test(line)) {
        if (!list) list = [];
        list.push("<li>" + auraInline(line.replace(/^[-*•·]\s+/, "").replace(/^\d+[.)]\s+/, "")) + "</li>");
        continue;
      }
      flush();
      out.push("<p>" + auraInline(line) + "</p>");
    }
    flush();
    return out.join("");
  }

  function auraSetStatus(txt) {
    const el = document.getElementById("coStatus");
    if (el) el.textContent = txt;
  }

  function auraCtx() {
    const el = document.getElementById("coCtx");
    if (!el) return;
    const inst = getActiveInst();
    const d = getAssetData(currentAssetKey) || {};
    const precio = d.price != null ? Number(d.price).toFixed(inst.digits) : "—";
    const botNombre = cpfBot ? ((document.getElementById("cpBotSelect") && document.getElementById("cpBotSelect").selectedOptions[0] || {}).textContent || cpfBot) : "";
    el.innerHTML =
      "<span>Activo <b>" + auraEsc(inst.shortTitle) + "</b></span>" +
      "<span>Temporalidad <b>" + auraEsc(currentTf) + "</b></span>" +
      "<span>Precio <b>" + precio + "</b></span>" +
      (cpfBot ? "<span>Experto <b>" + auraEsc(botNombre) + "</b></span>" : "");
  }

  function auraScroll() {
    const box = document.getElementById("coMsgs");
    if (box) box.scrollTop = box.scrollHeight;
  }

  function auraAppend(role, html, opts) {
    const box = document.getElementById("coMsgs");
    if (!box) return null;
    const div = document.createElement("div");
    div.className = "msg " + role + (opts && opts.err ? " err" : "");
    div.innerHTML = html;
    box.appendChild(div);
    if (role === "user") auraScroll();
    return div;
  }

  function auraTyping(label) {
    const el = auraAppend("bot", '<div class="typing"><i></i><i></i><i></i><span>' + auraEsc(label || "consultando…") + "</span></div>");
    auraScroll();
    return el;
  }

  function auraChips() {
    return (
      '<div class="chips">' +
      '<button class="chip" data-cp-q="REPORT">Informe del Radar</button>' +
      '<button class="chip" data-cp-q="SETUP">¿Comprar o vender?</button>' +
      '<button class="chip" data-cp-q="OB_LIQ">Order Blocks y liquidez</button>' +
      '<button class="chip" data-cp-q="TRENDS">Tendencias H4-M5</button>' +
      '<button class="chip" data-cp-q="CONTRACTS">Libro de órdenes</button>' +
      "</div>"
    );
  }

  function auraBienvenida() {
    const box = document.getElementById("coMsgs");
    if (!box) return;
    box.innerHTML =
      '<div class="msg bot"><p>Hola, soy <strong>Centinela</strong>. Consulto el mercado del Radar, tu cuenta y tus operaciones antes de responder.</p>' +
      "<p>Pregúntame por niveles, liquidez, riesgo o rendimiento.</p>" +
      auraChips() +
      "</div>";
  }

  function auraEl() {
    return document.getElementById("cpfAura");
  }

  /** Voz con el personaje animado (boca y balanceo mientras habla). */
  function auraHablar(texto) {
    auraDetenerVoz(false);
    if (!cpfVozOn) return;
    const arena = auraEl();
    if (arena) arena.classList.add("talking");
    try {
      speakWithBrowserTTS(texto);
    } catch (_) {}
    const fin = () => {
      const speaking = "speechSynthesis" in window && (window.speechSynthesis.speaking || window.speechSynthesis.pending);
      if (!speaking) {
        if (arena) arena.classList.remove("talking");
        clearInterval(_auraTalkTimer);
        _auraTalkTimer = null;
      }
    };
    clearInterval(_auraTalkTimer);
    _auraTalkTimer = setInterval(fin, 400);
    setTimeout(fin, Math.min(20000, 2500 + String(texto || "").length * 70));
  }

  function auraDetenerVoz(silenciar) {
    clearInterval(_auraTalkTimer);
    _auraTalkTimer = null;
    const arena = auraEl();
    if (arena) arena.classList.remove("talking");
    if (silenciar && "speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }
  }

  function auraSetVoz(on) {
    cpfVozOn = !!on;
    try { localStorage.setItem("MARO_AURA_VOZ", cpfVozOn ? "1" : "0"); } catch (_) {}
    const btn = document.getElementById("voiceBtn");
    if (btn) {
      btn.classList.toggle("on", cpfVozOn);
      btn.classList.toggle("off", !cpfVozOn);
      btn.setAttribute("aria-pressed", cpfVozOn ? "true" : "false");
      btn.title = cpfVozOn ? "Voz activada · clic para silenciar" : "Voz desactivada · clic para activar";
    }
    const lbl = document.getElementById("voiceLabel");
    if (lbl) lbl.textContent = cpfVozOn ? "Voz ON" : "Voz OFF";
    if (!cpfVozOn) auraDetenerVoz(true);
  }

  function auraSetModo(modo) {
    cpfModo = modo === "deep" ? "deep" : "fast";
    try { localStorage.setItem("MARO_AURA_MODO", cpfModo); } catch (_) {}
    const box = document.getElementById("coMode");
    if (box) {
      box.querySelectorAll("button").forEach((b) => {
        b.classList.toggle("on", b.getAttribute("data-mode") === cpfModo);
      });
    }
  }

  /** Estado del personaje: idle | thinking | listening | speaking */
  function auraEstado(st) {
    const arena = auraEl();
    if (!arena) return;
    arena.classList.toggle("thinking", st === "thinking" || st === "listening");
    if (st !== "speaking") arena.classList.remove("talking");
  }


  /* ---------- barra de estado del centinela dentro del panel ---------- */
  async function refrescarEstadoPanel() {
    try {
      const r = await fetch("/api/centinela", { cache: "no-store" });
      const j = await r.json();
      const e = j && j.estado;
      if (!e) return;
      const set = (id, txt, color) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.textContent = txt;
        if (color) el.style.color = color;
      };
      set("cpfEMotor", e.activo ? "ACTIVO" : "PAUSADO", e.activo ? "#00e676" : "#ff5252");
      const g = (e.spread && e.spread.GBPUSD) || {};
      const o = (e.spread && e.spread.XAUUSD) || {};
      set("cpfESpread", `GBP ${g.mediana ?? "?"}→${g.limite ?? "?"} · Oro ${o.mediana ?? "?"}→${o.limite ?? "?"}`, "#9ff3ff");
      set("cpfEIA", e.iaActiva ? "encendida" : "apagada", e.iaActiva ? "#00e676" : "#ffb020");
      const d = e.ultimaDecision;
      set("cpfEUlt", d ? `${d.decision}` : "sin análisis", "#cfe9ff");
    } catch (_) {}
  }

  function auraAbrir(abrir) {
    const wrap = document.getElementById("cpFloatAgent");
    if (!wrap) return;
    cpfAbierto = abrir === undefined ? !wrap.classList.contains("cpf-open") : !!abrir;
    wrap.classList.toggle("cpf-open", cpfAbierto);
    if (cpfAbierto) {
      wrap.classList.remove("cpf-news");
      const bubble = document.getElementById("cpfBubble");
      if (bubble) bubble.classList.add("hide");
      auraCtx();
      setTimeout(() => {
        const inp = document.getElementById("cpTextInput");
        if (inp) inp.focus({ preventScroll: true });
      }, 120);
    } else {
      auraDetenerVoz(true);
    }
  }

  function mountFloatingAgent() {
    cargarEntradasCentinela();
    refrescarEstadoPanel();
    setInterval(refrescarEstadoPanel, 15000);
    setInterval(cargarEntradasCentinela, 60000);
    if (document.getElementById("cpFloatAgent")) return;

    const style = document.createElement("style");
    style.textContent = `
      /* ===================== contenedor ===================== */
      #cpFloatAgent { position: fixed; right: 14px; bottom: 0; z-index: 99999;
        width: 172px; font-family: 'Outfit', system-ui, sans-serif; }

      /* ===================== Aura (personaje) ===================== */
      .aura { position: relative; width: 100%; pointer-events: none; }
      .aura::before {
        content: ""; position: absolute; inset: -24px -16px -10px;
        background: radial-gradient(closest-side at 55% 48%, rgba(4,8,14,.92), rgba(4,8,14,.55) 62%, transparent 80%);
        filter: blur(4px); z-index: -1; pointer-events: none; }
      .aura-btn { position: relative; display: block; width: 100%; padding: 0;
        border: 0; background: none; cursor: grab; pointer-events: auto; touch-action: none; }
      .aura-btn:active { cursor: grabbing; }
      .aura-fig { width: 100%; height: auto; display: block; overflow: visible;
        animation: aura-float 4.6s ease-in-out infinite; transform-origin: 50% 90%;
        filter: drop-shadow(0 20px 26px rgba(0,229,255,.16)); transition: filter .2s ease; }
      .aura-btn:hover .aura-fig { filter: drop-shadow(0 20px 36px rgba(0,229,255,.34)); }
      .aura-btn:focus-visible { outline: 2px solid rgba(0,229,255,.6); outline-offset: 4px; border-radius: 24px; }
      .aura-glow { animation: aura-glow 3.4s ease-in-out infinite; }
      .aura-hair { animation: aura-hair 5.6s ease-in-out infinite; transform-origin: 100px 78px; }
      .aura-eye { transform-box: fill-box; transform-origin: center; animation: aura-blink 5.4s infinite; }
      .aura-mouth { transform-box: fill-box; transform-origin: center; }
      .aura.talking .aura-fig { animation: aura-float 4.6s ease-in-out infinite, aura-bob .9s ease-in-out infinite; }
      .aura.talking .aura-mouth { animation: aura-talk .26s ease-in-out infinite alternate; }
      .aura-dots { position: absolute; left: 50%; top: -4px; transform: translateX(-50%);
        display: none; gap: 4px; align-items: center; padding: 6px 10px; border-radius: 999px;
        background: rgba(8,13,21,.94); border: 1px solid rgba(0,229,255,.35);
        box-shadow: 0 8px 22px rgba(0,0,0,.5); }
      .aura.thinking .aura-dots { display: flex; }
      .aura-dots i { width: 5px; height: 5px; border-radius: 50%; background: #00e5ff; animation: aura-dot 1s infinite; }
      .aura-dots i:nth-child(2) { animation-delay: .15s; }
      .aura-dots i:nth-child(3) { animation-delay: .3s; }

      .aura-bubble { position: absolute; right: 120px; bottom: 136px; width: 238px;
        pointer-events: none; cursor: pointer;
        background: linear-gradient(180deg, rgba(13,20,32,.98), rgba(8,12,20,.98));
        border: 1px solid rgba(0,229,255,.32); border-radius: 14px; padding: 11px 13px;
        box-shadow: 0 18px 46px rgba(0,0,0,.55);
        opacity: 0; transform: translateY(8px);
        transition: opacity .2s ease, transform .2s ease; }
      .aura:hover .aura-bubble:not(.hide),
      .aura:focus-within .aura-bubble:not(.hide) {
        opacity: 1; transform: translateY(0); pointer-events: auto;
      }
      #cpFloatAgent.cpf-open .aura-bubble {
        opacity: 0 !important; pointer-events: none !important;
      }
      .aura-bubble::after { content: ""; position: absolute; right: -13px; bottom: 28px;
        border: 6px solid transparent; border-left-color: rgba(0,229,255,.32); }
      .aura-bubble strong { display: flex; align-items: center; gap: 6px; font-size: 12px;
        color: #d9fbff; margin-bottom: 3px; }
      .aura-bubble strong i { width: 6px; height: 6px; border-radius: 50%; background: #00e676;
        box-shadow: 0 0 8px #00e676; }
      .aura-bubble p { font-size: 11.5px; line-height: 1.45; color: #b6cede; margin: 0; }
      .aura-bubble em { display: block; margin-top: 6px; font-style: normal; font-size: 10px; color: #00e5ff; }
      .aura-bubble.hide { opacity: 0; transform: translateY(8px); pointer-events: none; }
      #cpFloatAgent.cpf-news .aura-bubble:not(.hide) strong i { animation: aura-dot 1s infinite; }

      @keyframes aura-float { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-9px)} }
      @keyframes aura-bob { 0%,100%{transform:translateY(0) rotate(0)} 50%{transform:translateY(-3px) rotate(-.6deg)} }
      @keyframes aura-glow { 0%,100%{opacity:.5} 50%{opacity:1} }
      @keyframes aura-hair { 0%,100%{transform:rotate(0)} 50%{transform:rotate(-1.1deg)} }
      @keyframes aura-blink { 0%,91%,100%{transform:scaleY(1)} 94%{transform:scaleY(.08)} }
      @keyframes aura-talk { from{transform:scaleY(.45)} to{transform:scaleY(1.6)} }
      @keyframes aura-dot { 0%,100%{opacity:.25;transform:translateY(0)} 50%{opacity:1;transform:translateY(-2px)} }
      @media (prefers-reduced-motion: reduce) {
        .aura-fig,.aura-glow,.aura-hair,.aura-eye,.aura-mouth { animation: none !important; } }

      /* ===================== panel de chat ===================== */
      .cpf-estado {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px 10px;
    padding: 8px 12px;
    border-bottom: 1px solid rgba(0, 255, 102, .18);
    background: linear-gradient(180deg, rgba(0, 255, 102, .07), rgba(0, 0, 0, 0));
    font-family: 'JetBrains Mono', monospace;
    font-size: 9.5px;
  }
  .cpf-e-row { display: flex; justify-content: space-between; gap: 6px; }
  .cpf-e-k { color: #4d6b5c; letter-spacing: .08em; }
  .cpf-e-v { color: #9ff3ff; font-weight: 700; text-align: right; }
  .cpf-panel { position: absolute; right: 0; bottom: calc(100% + 6px);
        width: 384px; height: min(620px, calc(100vh - 190px));
        display: none; flex-direction: column; overflow: hidden;
        border: 1px solid rgba(0,229,255,.28); border-radius: 18px;
        background: linear-gradient(180deg, #0a1019, #060a11);
        box-shadow: 0 30px 80px rgba(0,0,0,.66), 0 0 0 1px rgba(0,229,255,.06);
        animation: cpfIn .22s ease-out; }
      #cpFloatAgent.cpf-open .cpf-panel { display: flex; }
      #cpFloatAgent.cpf-open.cpf-flip .cpf-panel { bottom: auto; top: calc(100% + 10px); }

      .co-head { display: flex; align-items: center; justify-content: space-between;
        padding: 13px 13px 11px; border-bottom: 1px solid rgba(255,255,255,.08); flex: 0 0 auto;
        background: linear-gradient(180deg, rgba(0,229,255,.07), transparent); }
      .co-brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
      .co-brand strong { display: block; font-size: 13.5px; color: #eaf6ff; }
      .co-brand small { display: block; font-size: 10px; color: #64869b; margin-top: 2px;
        font-family: 'JetBrains Mono', monospace; }
      .co-ava { width: 38px; height: 38px; border-radius: 50%; flex: 0 0 auto; overflow: hidden;
        border: 1px solid rgba(0,229,255,.4);
        background: radial-gradient(circle at 50% 30%, #123 0%, #060b14 75%);
        box-shadow: 0 0 16px rgba(0,229,255,.28); }
      .co-ava svg { width: 100%; height: 100%; display: block; }
      .co-head-actions { display: flex; align-items: center; gap: 5px; }
      .co-ico { height: 30px; min-width: 30px; display: flex; align-items: center; justify-content: center;
        gap: 6px; padding: 0 9px; background: rgba(255,255,255,.03);
        border: 1px solid rgba(255,255,255,.1); border-radius: 8px; color: #64869b;
        cursor: pointer; font: inherit; font-size: 10px; letter-spacing: .03em; }
      .co-ico:hover { color: #b9ecff; border-color: rgba(0,229,255,.4); }
      .co-ico.on { color: #9beeff; border-color: rgba(0,229,255,.42);
        background: rgba(0,229,255,.1); box-shadow: 0 0 14px rgba(0,229,255,.16); }
      .co-ico.off svg .wave { display: none; }
      .co-ico.off svg .slash { display: inline; }
      .co-close { background: transparent; border: 0; color: #64869b; font-size: 15px;
        cursor: pointer; padding: 4px 8px; border-radius: 7px; }
      .co-close:hover { background: rgba(255,255,255,.06); color: #eaf6ff; }

      .co-ctx { flex: 0 0 auto; display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center;
        padding: 8px 14px; border-bottom: 1px solid rgba(255,255,255,.07);
        font-size: 10px; color: #64869b; background: rgba(255,255,255,.015); }
      .co-ctx b { color: #a9c4d4; font-weight: 500; font-family: 'JetBrains Mono', monospace; font-size: 9.5px; }

      .cp-bot-bar { flex: 0 0 auto; padding: 8px 12px; border-bottom: 1px solid rgba(255,255,255,.07);
        background: rgba(0,229,255,.035); display: flex; flex-direction: column; gap: 7px; }
      .cp-bot-row { display: flex; align-items: center; gap: 7px; }
      .cp-bot-row label { font-size: 9px; letter-spacing: .12em; color: #64869b; font-family: 'JetBrains Mono', monospace; }
      .cp-bot-select { flex: 1; min-width: 0; height: 28px; background: rgba(8,14,24,.95); color: #d9fbff;
        border: 1px solid rgba(0,229,255,.28); border-radius: 8px; padding: 0 7px; font: inherit; font-size: 11px; outline: none; }
      .cp-bot-select:focus { border-color: rgba(0,229,255,.65); }
      .cp-bot-badge { font-size: 9.5px; color: #7fc6d8; font-family: 'JetBrains Mono', monospace; white-space: nowrap; }
      .cp-bot-quick { display: none; flex-wrap: wrap; gap: 5px; }
      .cp-bot-bar.cp-bot-on .cp-bot-quick { display: flex; }
      .cp-bot-quick .chip { padding: 4px 8px; font-size: 10px; }
      .bot-report-meta { margin-top: 6px; font-size: 9.5px; color: #5f8aa0; font-family: 'JetBrains Mono', monospace; }

      .co-msgs { flex: 1; overflow-y: auto; padding: 14px 12px 6px;
        display: flex; flex-direction: column; gap: 10px;
        scrollbar-width: thin; scrollbar-color: rgba(0,229,255,.3) transparent; }
      .co-msgs::-webkit-scrollbar { width: 6px; }
      .co-msgs::-webkit-scrollbar-thumb { background: rgba(0,229,255,.25); border-radius: 6px; }

      .msg { max-width: 94%; padding: 9px 11px; border-radius: 11px; font-size: 12.5px;
        line-height: 1.5; overflow-wrap: anywhere; }
      .msg.user { align-self: flex-end; background: rgba(0,229,255,.13);
        border: 1px solid rgba(0,229,255,.3); color: #eafcff; }
      .msg.bot { align-self: flex-start; background: rgba(255,255,255,.035);
        border: 1px solid rgba(255,255,255,.08); color: #cfe4f0; }
      .msg.bot p { margin: 0 0 7px; }
      .msg.bot p:last-child { margin-bottom: 0; }
      .msg.bot strong { color: #a9f2ff; }
      .msg.bot h4 { font-size: 11px; text-transform: uppercase; letter-spacing: .07em;
        color: #00e5ff; margin: 9px 0 5px; }
      .msg.bot ul { margin: 3px 0 7px; padding-left: 16px; }
      .msg.bot li { margin: 2px 0; }
      .msg.bot code { background: rgba(0,229,255,.12); color: #a5f3fc; padding: 1px 4px;
        border-radius: 4px; font-size: 11px; }
      .msg.bot hr { border: 0; border-top: 1px solid rgba(255,255,255,.09); margin: 8px 0; }
      .msg.err { border-color: rgba(255,45,85,.45); background: rgba(60,8,20,.45); }

      .tk { background: rgba(0,229,255,.13); border: 1px solid rgba(0,229,255,.35);
        color: #9beeff; border-radius: 999px; padding: 1px 6px; font-size: 10.5px;
        font-family: 'JetBrains Mono', monospace; cursor: pointer; }
      .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 9px; }
      .chip { background: rgba(255,255,255,.04); border: 1px solid rgba(0,229,255,.25);
        color: #b9ecff; border-radius: 999px; padding: 5px 9px; font: inherit;
        font-size: 11px; cursor: pointer; }
      .chip:hover { background: rgba(0,229,255,.12); border-color: rgba(0,229,255,.5); }
      .tools { margin-top: 8px; font-size: 10px; color: #64869b; }
      .tools summary { cursor: pointer; list-style: none; display: inline-flex; gap: 5px;
        padding: 2px 7px; border: 1px dashed rgba(255,255,255,.16); border-radius: 999px; }
      .tools summary::-webkit-details-marker { display: none; }
      .tool-row { display: flex; justify-content: space-between; gap: 8px; padding: 2px 0;
        font-family: 'JetBrains Mono', monospace; border-bottom: 1px dotted rgba(255,255,255,.06); }
      .typing { display: flex; gap: 4px; align-items: center; font-size: 11px; color: #64869b; }
      .typing i { width: 5px; height: 5px; border-radius: 50%; background: #00e5ff;
        opacity: .4; animation: cpfBlink 1s infinite; }
      .typing i:nth-child(2) { animation-delay: .15s; }
      .typing i:nth-child(3) { animation-delay: .3s; }

      .co-form { flex: 0 0 auto; display: flex; gap: 7px; align-items: flex-end;
        padding: 10px 12px 6px; border-top: 1px solid rgba(255,255,255,.08); }
      .co-form textarea { flex: 1; resize: none; min-height: 38px; max-height: 110px;
        background: rgba(255,255,255,.04); color: #eaf6ff;
        border: 1px solid rgba(255,255,255,.14); border-radius: 9px;
        padding: 9px 10px; font: inherit; font-size: 12.5px; outline: none; }
      .co-form textarea:focus { border-color: rgba(0,229,255,.5); }
      .co-form button { width: 38px; height: 38px; border-radius: 9px; cursor: pointer;
        border: 1px solid rgba(0,229,255,.4);
        background: linear-gradient(135deg, rgba(0,229,255,.25), rgba(0,230,118,.15));
        color: #eafcff; font-size: 15px; }
      .co-form button:disabled { opacity: .4; cursor: default; }
      .co-foot { flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between;
        padding: 0 12px 10px; font-size: 9.5px; color: #64869b; }
      .co-mode { display: flex; gap: 2px; background: rgba(255,255,255,.04);
        border: 1px solid rgba(255,255,255,.1); border-radius: 999px; padding: 2px; }
      .co-mode button { background: transparent; border: 0; color: #64869b; font: inherit;
        font-size: 9.5px; padding: 4px 8px; border-radius: 999px; cursor: pointer; }
      .co-mode button.on { background: rgba(0,229,255,.15); color: #a9f2ff; }

      @keyframes cpfIn { from{opacity:0;transform:translateY(10px)} to{opacity:1;transform:none} }
      @keyframes cpfBlink { 0%,100%{opacity:.25;transform:translateY(0)} 50%{opacity:1;transform:translateY(-2px)} }
      body.cp-chart-expanded #cpFloatAgent { opacity: 0; pointer-events: none; }

      /* ================= MÓVIL: terminal y agente Aura ================= */
      @media (max-width: 900px) {
        .copilot-master-panel {
          padding: 14px 12px !important;
          border-radius: 16px !important;
          margin-bottom: 18px !important;
        }
        .copilot-top-bar {
          gap: 8px;
          padding-bottom: 10px;
          margin-bottom: 10px;
        }
        .copilot-brand { gap: 8px; }
        .copilot-badge { font-size: 9.5px; padding: 3px 8px; }
        .copilot-brand h3 { font-size: 15px; line-height: 1.25; }
        .copilot-pills { gap: 6px; font-size: 11px; width: 100%; }
        .cp-pill { padding: 4px 9px; font-size: 10.5px; }
        .cp-asset-selector { padding: 8px 10px; margin-bottom: 10px; gap: 6px; }
        .cp-asset-selector-label { display: none; }
        #cpAssetSelect {
          flex: 1;
          width: 100%;
          min-height: 42px;
          font-size: 16px !important;
          padding: 6px 10px !important;
        }

        /* 3 pilares en carrusel horizontal táctil */
        .cp-strip {
          display: flex !important;
          gap: 8px;
          overflow-x: auto;
          margin-bottom: 12px;
          padding-bottom: 3px;
          scroll-snap-type: x mandatory;
          -webkit-overflow-scrolling: touch;
          scrollbar-width: none;
        }
        .cp-strip::-webkit-scrollbar { display: none; }
        .cp-metric-card {
          flex: 0 0 86%;
          min-width: 0;
          padding: 10px 12px;
          scroll-snap-align: start;
        }

        .copilot-cockpit-grid { gap: 10px; }
        .cp-tv-box { border-radius: 12px; min-height: 0; }
        .cp-tv-head { padding: 8px 10px; gap: 6px; }
        .cp-tv-head > div:first-child { flex-wrap: wrap; gap: 4px 8px; }
        .cp-tv-toolbar { width: 100%; gap: 5px; }
        .cp-tv-toolbar .cp-select.cp-toolbar-select { min-height: 36px; font-size: 14px; padding: 4px 8px; }
        .cp-tv-toolbar .cp-layer-btn,
        .cp-tv-toolbar .cp-action-btn { min-height: 36px; padding: 6px 9px; font-size: 11px; }
        .cp-tv-toolbar > span { display: none; }
        .cp-tv-toolbar #btnExpandChart { flex: 1 1 100%; justify-content: center; }
        .cp-ind-dropdown { position: static; flex: 0 0 auto; }
        .cp-ind-menu {
          position: fixed !important;
          left: 8px !important;
          right: 8px !important;
          top: auto !important;
          bottom: calc(70px + env(safe-area-inset-bottom, 0px)) !important;
          min-width: 0 !important;
          width: auto !important;
          max-height: min(62vh, 520px) !important;
          padding: 8px;
          overflow-y: auto;
          z-index: 100000;
          box-shadow: 0 -12px 40px rgba(0, 0, 0, .6);
        }
        .cp-ind-menu .cp-layer-btn,
        .cp-ind-menu .pro-ind-chip { min-height: 36px; padding: 7px 9px; font-size: 12px; }
        .cp-ind-menu-actions .pro-btn-sec { min-height: 36px; }

        .cp-trend-bar { padding: 6px 10px; gap: 6px 8px; font-size: 10px; }
        .cp-trend-bar-label { flex: 1 1 100%; font-size: 10px; }
        .cp-trend-bar .cp-tf-row { flex: 1 1 auto; gap: 4px; margin: 0; }
        .cp-trend-bar .cp-tf-badge { min-width: 0; padding: 3px 4px; font-size: 9px; }
        .cp-trend-bar-meta { margin-left: 0; flex-basis: 100%; font-size: 9px; }

        .cp-chart-row { padding: 6px; gap: 6px; }
        .cp-chart-row .cp-chart-stage { height: 340px; min-height: 340px; border-radius: 8px; }
        .cp-smc-legend {
          top: 4px;
          left: 5px;
          gap: 3px;
          max-width: calc(100% - 10px);
        }
        .cp-leg-pill { padding: 2px 4px; gap: 2px; border-radius: 4px; }
        .cp-leg-pill span:last-child { display: none; }
        .cp-visual-panels { height: auto !important; min-height: 0 !important; border-radius: 8px; }
        .cp-vp-head { font-size: 9.5px; right: 66px; }
        .cp-vp-btn { width: 26px; height: 24px; font-size: 13px; }
        .cp-vp-resize { height: 14px; }
        .cp-vp-resize::after { bottom: 2px; width: 36px; margin-left: -18px; height: 3px; opacity: 0.55; }
        .cp-ind-setting-row input[type="number"] { font-size: 16px; min-height: 38px; }
        .cp-ind-settings-foot button { min-height: 38px; }

        .pro-osc-strip {
          display: flex !important;
          flex-wrap: wrap;
          gap: 4px 10px !important;
          padding: 7px 10px !important;
          font-size: 10px !important;
          line-height: 1.35;
        }
        .pro-osc-strip span:last-child { margin-left: 0 !important; flex-basis: 100%; }

        .mt5-rail {
          margin: 0 !important;
          padding: 10px !important;
          border-radius: 10px !important;
          gap: 8px !important;
          overflow: visible !important;
        }
        .mt5-rail .pro-mt5-head { flex-direction: row !important; flex-wrap: wrap; align-items: center; gap: 6px !important; }
        .mt5-rail .pro-mt5-stats { grid-template-columns: 1fr 1fr !important; gap: 6px !important; }
        .mt5-rail .pro-mt5-field input,
        .mt5-rail .pro-mt5-field select {
          font-size: 16px !important;
          height: 40px;
          padding: 6px 8px !important;
        }
        .mt5-rail .pro-mt5-form { gap: 7px !important; }
        .mt5-rail .pro-btn-buy,
        .mt5-rail .pro-btn-sell { min-height: 42px; font-size: 12px !important; }
        .mt5-rail .pro-btn-sec { min-height: 36px; font-size: 11px !important; }
        .mt5-rail .pro-mt5-table {
          display: block;
          overflow-x: auto;
          white-space: nowrap;
          -webkit-overflow-scrolling: touch;
        }

        /* Pantalla completa móvil del gráfico: scroll interno y gráfico utilizable */
        .copilot-master-panel.cp-expanded {
          padding: 8px 8px calc(78px + env(safe-area-inset-bottom, 0px)) !important;
          overflow-y: auto !important;
          -webkit-overflow-scrolling: touch;
        }
        .copilot-master-panel.cp-expanded .copilot-brand h3 { font-size: 13px; }
        .copilot-master-panel.cp-expanded .cp-asset-selector { display: none; }
        .copilot-master-panel.cp-expanded .cp-strip { display: none !important; }
        .copilot-master-panel.cp-expanded .copilot-cockpit-grid {
          display: flex !important;
          flex-direction: column;
          flex: 0 0 auto !important;
          gap: 10px;
        }
        .copilot-master-panel.cp-expanded .cp-tv-box {
          height: auto !important;
          min-height: 0;
          flex: 0 0 auto;
          overflow: visible !important;
        }
        .copilot-master-panel.cp-expanded .cp-chart-row { flex: 0 0 auto !important; }
        .copilot-master-panel.cp-expanded .cp-chart-row .cp-chart-stage {
          flex: 0 0 auto !important;
          height: 44vh !important;
          min-height: 280px !important;
          max-height: 460px;
        }
        .copilot-master-panel.cp-expanded .cp-chart-row #cp_lw_chart {
          height: 44vh !important;
          min-height: 280px !important;
          max-height: 460px;
        }
        .copilot-master-panel.cp-expanded .cp-orb-box {
          height: auto !important;
          max-height: 42vh;
          flex: 0 0 auto;
          overflow-y: auto;
        }
      }

      @media (max-width: 640px) {
        #cpFloatAgent {
          width: 116px;
          right: 8px;
          bottom: calc(62px + env(safe-area-inset-bottom, 0px));
        }
        #cpFloatAgent .aura-btn {
          width: 220px !important;
          margin-left: -104px;
        }
        .medusa-av { height: 150px; }
        .cpf-panel {
          position: fixed !important;
          left: 8px !important;
          right: 8px !important;
          top: auto !important;
          bottom: calc(70px + env(safe-area-inset-bottom, 0px)) !important;
          width: auto !important;
          height: min(68vh, 560px) !important;
          max-height: calc(100dvh - 86px - env(safe-area-inset-bottom, 0px));
          border-radius: 14px;
        }
        #cpFloatAgent.cpf-open.cpf-flip .cpf-panel {
          top: auto !important;
          bottom: calc(70px + env(safe-area-inset-bottom, 0px)) !important;
        }
        #cpFloatAgent.cpf-open .aura { opacity: 0; pointer-events: none; }
        .cpf-estado { grid-template-columns: 1fr; gap: 4px; font-size: 10px; }
        .cpf-e-v { overflow-wrap: anywhere; }
        .cpf-panel .co-form textarea {
          min-height: 64px;
          line-height: 1.35;
          padding: 9px 10px;
        }
        .aura-bubble { display: none; }
        .co-form textarea,
        .cp-bot-select,
        .cp-text-input,
        .cp-input-row input,
        .cp-text-input:focus { font-size: 16px !important; }
        .co-form button { width: 44px; height: 44px; }
        .co-ico { height: 36px; min-width: 36px; }
        .co-close { min-width: 38px; min-height: 38px; }
        .cp-bot-quick .chip,
        .chips .chip { min-height: 34px; padding: 7px 10px; font-size: 11px; }
        .co-mode button { min-height: 32px; padding: 6px 10px; }
        .co-ctx { padding: 7px 10px; }
        .co-msgs { padding: 12px 10px 6px; }
      }
    `;
    document.head.appendChild(style);

    const wrap = document.createElement("div");
    wrap.id = "cpFloatAgent";
    wrap.innerHTML = `
      <div class="cpf-panel" id="cpfPanel" role="dialog" aria-label="Centinela del motor">
        <div class="cpf-estado" id="cpfEstado">
          <div class="cpf-e-row"><span class="cpf-e-k">MOTOR</span><span class="cpf-e-v" id="cpfEMotor">…</span></div>
          <div class="cpf-e-row"><span class="cpf-e-k">SPREAD</span><span class="cpf-e-v" id="cpfESpread">…</span></div>
          <div class="cpf-e-row"><span class="cpf-e-k">IA</span><span class="cpf-e-v" id="cpfEIA">…</span></div>
          <div class="cpf-e-row"><span class="cpf-e-k">ÚLTIMA</span><span class="cpf-e-v" id="cpfEUlt">…</span></div>
        </div>
        <div class="co-head" id="cpfHead">
          <div class="co-brand">
            <div class="co-ava">
              <svg viewBox="0 0 60 60" aria-hidden="true">
                <rect width="60" height="60" fill="#04120a" />
                <path d="M30 12c-9 0-14 7-14 16 0 4 1 7 3 9l-4 11h30l-4-11c2-2 3-5 3-9 0-9-5-16-14-16z" fill="#0b2416" stroke="#00ff66" stroke-width="1.2" />
                <ellipse cx="25" cy="28" rx="2.6" ry="1.6" fill="#8dffb0" />
                <ellipse cx="35" cy="28" rx="2.6" ry="1.6" fill="#8dffb0" />
                <path d="M25 34q5 3 10 0" stroke="rgba(0,255,102,.7)" stroke-width="1.4" fill="none" stroke-linecap="round" />
                <rect x="8" y="6" width="1.6" height="16" fill="rgba(0,255,102,.5)" />
                <rect x="50" y="2" width="1.6" height="20" fill="rgba(0,255,102,.4)" />
              </svg>
            </div>
            <div>
              <strong>Aura</strong>
              <small id="coStatus">conectando…</small>
            </div>
          </div>
          <div class="co-head-actions">
            <button class="co-ico" id="cpBtnMic" type="button" title="Hablar con Aura (voz)">🎙️</button>
            <button class="co-ico on" id="voiceBtn" type="button" aria-pressed="true" title="Voz activada · clic para silenciar">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
                <path d="M4 9v6h4l5 4V5L8 9H4z" />
                <path class="wave" d="M16 8.5a5 5 0 0 1 0 7" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linecap="round" />
                <path class="wave" d="M18.4 6a8.6 8.6 0 0 1 0 12" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linecap="round" />
                <path class="slash" d="M4 4l16 16" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" />
              </svg>
              <span id="voiceLabel">Voz ON</span>
            </button>
            <button class="co-close" id="cpfClose" type="button" title="Cerrar">✕</button>
          </div>
        </div>

        <div class="co-ctx" id="coCtx"></div>
        <div class="cp-bot-bar" id="cpBotBar">
          <div class="cp-bot-row">
            <label for="cpBotSelect">EXPERTO</label>
            <select id="cpBotSelect" class="cp-bot-select" title="Elige un bot para consultar a su agente experto">
              <option value="">Agente general</option>
              <option value="maro">MARO</option>
              <option value="smart_ia">smart+IA</option>
              <option value="centinela">Centinela</option>
              <option value="scalping_abs">SCALPING ABS</option>
            </select>
            <span class="cp-bot-badge" id="cpBotBadge"></span>
          </div>
          <div class="cp-bot-quick" id="cpBotQuick">
            <button type="button" class="chip" data-bot-q="scorecard">Scorecard</button>
            <button type="button" class="chip" data-bot-q="entradas">Analizar entradas</button>
            <button type="button" class="chip" data-bot-q="mejoras">Sugerir mejoras</button>
            <button type="button" class="chip" data-bot-q="perfil">Perfil de estrategia</button>
          </div>
        </div>
        <div class="co-msgs" id="coMsgs"></div>

        <form class="co-form" id="coForm">
          <textarea id="cpTextInput" rows="1" placeholder="Pregúntame por tus operaciones, tus notas o el mercado…"></textarea>
          <button type="submit" id="cpBtnSend" title="Enviar">➤</button>
        </form>

        <div class="co-foot">
          <div class="co-mode" id="coMode">
            <button type="button" data-mode="fast">⚡ Rápido</button>
            <button type="button" data-mode="deep">🧠 Profundo</button>
          </div>
          <span>Enter envía</span>
        </div>
      </div>

      <div class="aura" id="cpfAura">
        <div class="aura-bubble" id="cpfBubble" role="button" tabindex="0">
          <strong><i></i> Centinela</strong>
          <p>Guardián del motor. Pregúntame por qué no entró una señal, cómo va el día o qué ajustes hay pendientes.</p>
          <em>Toca para interrogar al centinela →</em>
        </div>

        <button class="aura-btn" id="cpfLauncher" type="button" aria-label="Hablar con el centinela" title="Arrastra para mover · clic para hablar">
          <span class="aura-dots"><i></i><i></i><i></i></span>
          <svg class="aura-fig" viewBox="0 0 200 260" role="img" aria-label="Centinela del motor">
            <defs>
              <linearGradient id="mRobe" x1="0" y1="0" x2="0.35" y2="1">
                <stop offset="0%" stop-color="#0f2b1a" />
                <stop offset="45%" stop-color="#07160d" />
                <stop offset="100%" stop-color="#020704" />
              </linearGradient>
              <linearGradient id="mCode" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#00ff66" stop-opacity="0" />
                <stop offset="25%" stop-color="#00ff66" stop-opacity=".9" />
                <stop offset="100%" stop-color="#00ff66" stop-opacity=".05" />
              </linearGradient>
              <linearGradient id="mEdge" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="rgba(0,255,102,.85)" />
                <stop offset="100%" stop-color="rgba(0,255,102,.1)" />
              </linearGradient>
              <radialGradient id="mGlow2">
                <stop offset="0%" stop-color="rgba(0,255,102,.60)" />
                <stop offset="100%" stop-color="rgba(0,255,102,0)" />
              </radialGradient>
              <filter id="mSoft"><feGaussianBlur stdDeviation="1.4" /></filter>
            </defs>

            <ellipse cx="100" cy="248" rx="60" ry="12" fill="url(#mGlow2)" />
            <ellipse cx="100" cy="249" rx="42" ry="5" fill="none" stroke="rgba(0,255,102,.45)" stroke-width="1.1" />

            <g opacity=".55" fill="url(#mCode)">
              <rect x="30" y="0" width="2.2" height="70">
                <animate attributeName="y" values="-70;260" dur="3.1s" repeatCount="indefinite" />
              </rect>
              <rect x="62" y="0" width="1.6" height="46">
                <animate attributeName="y" values="-46;260" dur="2.2s" repeatCount="indefinite" />
              </rect>
              <rect x="150" y="0" width="2.2" height="82">
                <animate attributeName="y" values="-82;260" dur="2.7s" repeatCount="indefinite" />
              </rect>
              <rect x="176" y="0" width="1.4" height="52">
                <animate attributeName="y" values="-52;260" dur="1.9s" repeatCount="indefinite" />
              </rect>
            </g>

            <path d="M100 44c-30 0-46 22-46 52 0 16 4 28 10 37l-16 45c-4 12 2 22 14 22h76c12 0 18-10 14-22l-16-45c6-9 10-21 10-37 0-30-16-52-46-52z" fill="url(#mRobe)" />
            <path d="M100 44c-30 0-46 22-46 52 0 16 4 28 10 37l-16 45c-4 12 2 22 14 22h76c12 0 18-10 14-22l-16-45c6-9 10-21 10-37 0-30-16-52-46-52z" fill="none" stroke="url(#mEdge)" stroke-width="1.6" />
            <path d="M64 100c6-22 18-34 36-34s30 12 36 34c-8-12-20-19-36-19s-28 7-36 19z" fill="#0a1f12" opacity=".9" />
            <path d="M100 116l-24 46h48z" fill="#03100a" opacity=".85" />

            <g filter="url(#mSoft)">
              <ellipse cx="84" cy="97" rx="7" ry="3.6" fill="#8dffb0" opacity=".95" />
              <ellipse cx="116" cy="97" rx="7" ry="3.6" fill="#8dffb0" opacity=".95" />
            </g>
            <ellipse cx="84" cy="97" rx="3" ry="3" fill="#eafff2" />
            <ellipse cx="116" cy="97" rx="3" ry="3" fill="#eafff2" />

            <path d="M74 128c8 8 17 12 26 12s18-4 26-12" stroke="rgba(0,255,102,.55)" stroke-width="1.6" fill="none" stroke-linecap="round" />
            <path d="M88 158h24v10h-24z" fill="rgba(0,255,102,.18)" />
            <path d="M92 161v4M97 160v6M102 161v4M107 160v6" stroke="rgba(141,255,176,.8)" stroke-width="1.1" />
          </svg>
        </button>
      </div>`;
    document.body.appendChild(wrap);

    /* ---------------- posicion arrastrable persistente ---------------- */
    const guardarPos = (x, y) => {
      wrap.style.left = x + "px";
      wrap.style.top = y + "px";
      wrap.style.right = "auto";
      wrap.style.bottom = "auto";
      try { localStorage.setItem("MARO_CPF_POS", JSON.stringify({ x, y })); } catch (_) {}
    };

    const margenInferior = () => (window.innerWidth <= 640 ? 74 : 2);
    const ajustarPos = (x, y) => {
      const w = wrap.offsetWidth || 116;
      const h = wrap.offsetHeight || 150;
      const maxX = Math.max(2, window.innerWidth - w - 2);
      const maxY = Math.max(2, window.innerHeight - h - margenInferior());
      return { x: Math.min(Math.max(2, x), maxX), y: Math.min(Math.max(2, y), maxY) };
    };

    try {
      const p = JSON.parse(localStorage.getItem("MARO_CPF_POS") || "null");
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
        const q = ajustarPos(p.x, p.y);
        guardarPos(q.x, q.y);
      }
    } catch (_) {}

    document.getElementById("cpfClose").addEventListener("click", (e) => {
      e.stopPropagation();
      auraAbrir(false);
    });
    const bubble = document.getElementById("cpfBubble");
    const abrirDesdeBurbuja = () => {
      bubble.classList.add("hide");
      auraAbrir(true);
    };
    bubble.addEventListener("click", abrirDesdeBurbuja);
    bubble.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); abrirDesdeBurbuja(); }
    });

    /* --------------------------- arrastre ---------------------------- */
    const launcher = document.getElementById("cpfLauncher");
    let arrastrando = false;
    let movido = false;
    let x0 = 0, y0 = 0, ox = 0, oy = 0;

    const iniciarArrastre = (e) => {
      arrastrando = true;
      movido = false;
      const r = wrap.getBoundingClientRect();
      ox = r.left;
      oy = r.top;
      x0 = e.clientX;
      y0 = e.clientY;
      if (launcher.setPointerCapture) {
        try { launcher.setPointerCapture(e.pointerId); } catch (_) {}
      }
    };

    const moverArrastre = (e) => {
      if (!arrastrando) return;
      const dx = e.clientX - x0;
      const dy = e.clientY - y0;
      if (!movido && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) movido = true;
      if (!movido) return;
      e.preventDefault();
      const w = wrap.offsetWidth;
      const h = wrap.offsetHeight;
      const x = Math.min(Math.max(2, ox + dx), window.innerWidth - w - 2);
      const y = Math.min(Math.max(2, oy + dy), window.innerHeight - h - 2);
      guardarPos(x, y);
    };

    const soltarArrastre = () => {
      if (!arrastrando) return;
      arrastrando = false;
      if (!movido) abrirDesdeBurbuja();
    };

    launcher.addEventListener("pointerdown", iniciarArrastre);
    launcher.addEventListener("pointermove", moverArrastre);
    launcher.addEventListener("pointerup", soltarArrastre);
    launcher.addEventListener("pointercancel", soltarArrastre);

    const head = document.getElementById("cpfHead");
    head.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      iniciarArrastre(e);
      try { head.setPointerCapture(e.pointerId); } catch (_) {}
    });
    head.addEventListener("pointermove", moverArrastre);
    head.addEventListener("pointerup", soltarArrastre);

    window.addEventListener("resize", () => {
      const r = wrap.getBoundingClientRect();
      const q = ajustarPos(r.left, r.top);
      guardarPos(q.x, q.y);
    });

    /* ---------------- voz, modo y formulario ---------------- */
    auraSetVoz(cpfVozOn);
    auraSetModo(cpfModo);
    document.getElementById("voiceBtn").addEventListener("click", () => auraSetVoz(!cpfVozOn));

    const coMode = document.getElementById("coMode");
    coMode.querySelectorAll("button").forEach((b) => {
      b.addEventListener("click", () => auraSetModo(b.getAttribute("data-mode")));
    });

    const form = document.getElementById("coForm");
    const input = document.getElementById("cpTextInput");
    if (form) {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const q = String(input ? input.value : "").trim();
        if (!q) return;
        if (input) { input.value = ""; input.style.height = "auto"; }
        askCopilotAI(q);
      });
    }
    if (input) {
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          const q = input.value.trim();
          if (!q) return;
          input.value = "";
          askCopilotAI(q);
        }
      });
      input.addEventListener("input", () => {
        input.style.height = "auto";
        input.style.height = Math.min(110, input.scrollHeight) + "px";
      });
    }

    auraBienvenida();
    auraCtx();
    initBotExpertUI();

    // El rail y los accesos del panel abren a Aura con este gancho.
    window.__cpFloatAbrir = function () {
      var burbuja = document.getElementById("cpfBubble");
      if (burbuja) burbuja.classList.add("hide");
      auraAbrir(true);
    };
  }

  function mountCopilot() {
    if (_copilotMounted) return;
    const radarHeader = document.querySelector("#tab-radar .radar-header") || document.querySelector(".public-radar-wrapper .radar-header");
    if (!radarHeader) return;
    _copilotMounted = true;

    const wrapper = document.createElement("div");
    wrapper.innerHTML = buildCopilotHTML();
    radarHeader.parentNode.insertBefore(wrapper.firstElementChild, radarHeader);

    mountFloatingAgent();
    initOrbAnimation();
    ensureLightweightChartsLoaded(() => {
      initSmcTradingViewChart();
      if (isUserAuthenticated()) {
        loadChartCandles(currentTf);
        let retries = 0;
        const wd = setInterval(() => {
          retries++;
          if (chartCandles.length > 10 || retries > 15 || !isUserAuthenticated()) {
            clearInterval(wd);
          } else {
            loadChartCandles(currentTf, true);
          }
        }, 600);
      }
    });
    bindCopilotEvents();

    if (isUserAuthenticated()) {
      startCopilotLiveFeeds();
    }

    window.addEventListener("maro:auth-changed", (ev) => {
      const authed = Boolean(ev && ev.detail && ev.detail.authenticated);
      if (authed) {
        startCopilotLiveFeeds();
      } else {
        if (isChartExpanded) toggleChartExpanded(false);
        if (autoTimer) {
          clearInterval(autoTimer);
          autoTimer = null;
        }
        if ("speechSynthesis" in window) window.speechSynthesis.cancel();
      }
    });
  }

  function ensureLightweightChartsLoaded(cb) {
    if (typeof window.LightweightCharts !== "undefined") {
      cb();
      return;
    }
    const s = document.createElement("script");
    s.src = "lightweight-charts.standalone.production.js";
    s.onload = cb;
    s.onerror = () => {
      const sParent = document.createElement("script");
      sParent.src = "../lightweight-charts.standalone.production.js";
      sParent.onload = cb;
      sParent.onerror = () => {
        const s2 = document.createElement("script");
        s2.src = "https://unpkg.com/lightweight-charts@4.1.3/dist/lightweight-charts.standalone.production.js";
        s2.onload = cb;
        document.head.appendChild(s2);
      };
      document.head.appendChild(sParent);
    };
    document.head.appendChild(s);
  }

  // =========================================================================
  // MOTOR GRÁFICO SMART+IA SMC (ORDER BLOCKS + BSL + SSL — SIN FVG)
  // =========================================================================
  function initSmcTradingViewChart() {
    const container = document.getElementById("cp_lw_chart");
    const stage = document.getElementById("cpChartStage");
    const overlay = document.getElementById("cp_smc_canvas");
    if (!container || !window.LightweightCharts) return;

    const inst = getActiveInst();
    container.innerHTML = "";
    tvChart = window.LightweightCharts.createChart(container, {
      width: container.clientWidth || 800,
      height: 500,
      layout: {
        background: { color: "#070a10" },
        textColor: "#94a3b8",
        fontSize: 11,
        fontFamily: "'JetBrains Mono', monospace"
      },
      grid: {
        vertLines: { color: "rgba(255, 255, 255, 0.03)" },
        horzLines: { color: "rgba(255, 255, 255, 0.03)" }
      },
      crosshair: {
        mode: window.LightweightCharts.CrosshairMode.Normal
      },
      rightPriceScale: {
        borderColor: "rgba(255, 255, 255, 0.1)",
        scaleMargins: { top: 0.1, bottom: 0.1 }
      },
      timeScale: {
        borderColor: "rgba(255, 255, 255, 0.1)",
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 10,
        barSpacing: 9
      }
    });

    candleSeries = tvChart.addCandlestickSeries({
      upColor: "#00E676",
      downColor: "#FF1744",
      borderUpColor: "#00E676",
      borderDownColor: "#FF1744",
      wickUpColor: "#00E676",
      wickDownColor: "#FF1744",
      priceFormat: { type: "price", precision: inst.digits, minMove: inst.minMove },
      // La escala incluye SIEMPRE el SL y el TP de las posiciones abiertas,
      // para que sus líneas no queden fuera del rango visible.
      autoscaleInfoProvider: (original) => {
        let res = null;
        try {
          res = original();
        } catch (_) {}
        const pos = typeof _posicionesActivas === "function" ? _posicionesActivas() : [];
        if (!pos.length) return res;
        let min = res && res.priceRange ? res.priceRange.minValue : null;
        let max = res && res.priceRange ? res.priceRange.maxValue : null;
        for (const p of pos) {
          [Number(p.sl || 0), Number(p.tp || 0), Number(p.open_price || 0)].forEach((v) => {
            if (!(v > 0)) return;
            min = min === null ? v : Math.min(min, v);
            max = max === null ? v : Math.max(max, v);
          });
        }
        if (min === null || max === null || !(max > min)) return res;
        const pad = (max - min) * 0.08;
        return {
          priceRange: { minValue: min - pad, maxValue: max + pad },
          margins: { above: 12, below: 12 }
        };
      }
    });

    emaFastSeries = tvChart.addLineSeries({
      color: "rgba(0, 230, 118, 0.85)",
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false
    });

    emaSlowSeries = tvChart.addLineSeries({
      color: "rgba(0, 229, 255, 0.75)",
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false
    });

    function syncCanvasSize() {
      if (!overlay || !container || !stage) return;
      const w = stage.clientWidth || container.clientWidth;
      // El alto lo manda el contenedor del gráfico: así no queda espacio
      // muerto debajo cuando la tarjeta es más alta que las 500 px base.
      const h = stage.clientHeight || container.clientHeight || 500;
      if (w > 0 && h > 0) {
        tvChart.applyOptions({ width: w, height: h });
        overlay.width = w;
        overlay.height = h;
        overlay.style.width = w + "px";
        overlay.style.height = h + "px";
        syncVisualPanelsSize();
        drawSmcOverlay();
      }
    }
    montarArrastrePosiciones();
    _syncCanvasSizeFn = syncCanvasSize;

    window.addEventListener("resize", syncCanvasSize);
    if (window.ResizeObserver) {
      new ResizeObserver(syncCanvasSize).observe(stage);
      const vp = document.getElementById("cpVisualPanels");
      if (vp) new ResizeObserver(() => requestAnimationFrame(drawSmcOverlay)).observe(vp);
    }
    // Refrescar el contador de cierre de vela cada segundo
    setInterval(() => {
      if (document.hidden || !chartCandles.length || !tvChart) return;
      requestAnimationFrame(drawSmcOverlay);
    }, 1000);
    document.querySelectorAll('[data-tab="tab-radar"]').forEach(tabBtn => {
      tabBtn.addEventListener("click", () => {
        [30, 120, 300].forEach(ms => setTimeout(() => {
          syncCanvasSize();
          if (tvChart) tvChart.timeScale().fitContent();
          requestAnimationFrame(drawSmcOverlay);
        }, ms));
      });
    });
    syncCanvasSize();

    tvChart.timeScale().subscribeVisibleLogicalRangeChange((logicalRange) => {
      requestAnimationFrame(drawSmcOverlay);
      // Auto-carga progresiva hacia atrás al arrastrar cerca del borde izquierdo
      if (
        logicalRange &&
        logicalRange.from < 12 &&
        chartCandles.length >= 20 &&
        hasMoreHistory &&
        !isLoadingOlder &&
        (Date.now() - _lastOlderLoadAt) > 1200
      ) {
        loadOlderCandles(true);
      }
    });
    tvChart.subscribeCrosshairMove(() => {
      requestAnimationFrame(drawSmcOverlay);
    });
  }

  function computeSmcZones(candles) {
    if (!candles || candles.length < 15) {
      return { orderBlocks: [], bslSwing: null, sslSwing: null, eqMid: null, markers: [] };
    }

    const inst = getActiveInst();
    const minBody = inst.obMinBody || 0.00008;
    const n = candles.length;
    const rawOBs = [];

    for (let i = 1; i < n; i++) {
      const prev = candles[i - 1];
      const curr = candles[i];
      const prevBody = Math.abs(prev.close - prev.open);
      const currBody = Math.abs(curr.close - curr.open);

      const isObBull = (prev.close < prev.open) && (curr.close > curr.open) &&
                       (curr.close > prev.high) && (currBody > 1.32 * Math.max(prevBody, minBody));

      const isObBear = (prev.close > prev.open) && (curr.close < curr.open) &&
                       (curr.close < prev.low) && (currBody > 1.32 * Math.max(prevBody, minBody));

      if (isObBull) {
        rawOBs.push({
          type: "BULL",
          top: prev.high,
          bot: prev.low,
          startTime: prev.time,
          startIdx: i - 1
        });
      }
      if (isObBear) {
        rawOBs.push({
          type: "BEAR",
          top: prev.high,
          bot: prev.low,
          startTime: prev.time,
          startIdx: i - 1
        });
      }
    }

    const activeOBs = [];
    rawOBs.forEach(ob => {
      let broken = false;
      for (let j = ob.startIdx + 2; j < n; j++) {
        if (ob.type === "BULL" && candles[j].close < ob.bot) { broken = true; break; }
        if (ob.type === "BEAR" && candles[j].close > ob.top) { broken = true; break; }
      }
      if (!broken) activeOBs.push(ob);
    });

    const bullOBs = activeOBs.filter(o => o.type === "BULL").slice(-3);
    const bearOBs = activeOBs.filter(o => o.type === "BEAR").slice(-3);

    let maxH = -Infinity, minL = Infinity, maxIdx = n - 1, minIdx = n - 1;
    for (let i = Math.max(0, n - 90); i < n; i++) {
      if (candles[i].high > maxH) { maxH = candles[i].high; maxIdx = i; }
      if (candles[i].low < minL)  { minL = candles[i].low;  minIdx = i; }
    }
    if (bullOBs.length === 0 && minIdx >= 0) {
      const c = candles[minIdx];
      bullOBs.push({ type: "BULL", top: c.high, bot: c.low, startTime: c.time, startIdx: minIdx });
    }
    if (bearOBs.length === 0 && maxIdx >= 0) {
      const c = candles[maxIdx];
      bearOBs.push({ type: "BEAR", top: c.high, bot: c.low, startTime: c.time, startIdx: maxIdx });
    }

    const eqMid = (maxH + minL) / 2.0;

    const markers = [];
    const kFast = 2 / 13, kSlow = 2 / 27;
    let eF = candles[0].close, eS = candles[0].close;
    let lastSig = 0;

    // Solo velas CERRADAS: así la señal del gráfico coincide exactamente
    // con la que ejecuta el motor automático (y no se repinta).
    for (let i = 1; i < n - 1; i++) {
      const c = candles[i].close;
      const pC = candles[i - 1].close;
      const prevEf = eF;
      eF = c * kFast + eF * (1 - kFast);
      eS = c * kSlow + eS * (1 - kSlow);

      if (i > 2) {
        if (pC <= prevEf && c > eF && eF > eS && lastSig !== 1) {
          lastSig = 1;
          markers.push({
            time: candles[i].time,
            position: "belowBar",
            color: "#00E676",
            shape: "arrowUp",
            text: "BUY Smart+IA"
          });
        } else if (pC >= prevEf && c < eF && eF < eS && lastSig !== -1) {
          lastSig = -1;
          markers.push({
            time: candles[i].time,
            position: "aboveBar",
            color: "#FF1744",
            shape: "arrowDown",
            text: "SELL Smart+IA"
          });
        }
      }
    }

    return {
      // Solo los Order Blocks MÁS FUERTES: demanda en los mínimos y oferta
      // en los máximos del rango (los que provocan rechazo o impulso).
      orderBlocks: (function () {
        const rango = (maxH - minL) || 1;
        const fuertesBull = bullOBs
          .filter((ob) => (ob.top - minL) / rango <= 0.40)
          .sort((a, b) => b.startTime - a.startTime)
          .slice(0, 2)
          .map((ob) => Object.assign({}, ob, { fuerte: true }));
        const fuertesBear = bearOBs
          .filter((ob) => (maxH - ob.bot) / rango <= 0.40)
          .sort((a, b) => b.startTime - a.startTime)
          .slice(0, 2)
          .map((ob) => Object.assign({}, ob, { fuerte: true }));
        // Si un lado no tiene OB en zona extrema, se conserva el más reciente
        return [
          ...(fuertesBull.length ? fuertesBull : bullOBs.slice(-1)),
          ...(fuertesBear.length ? fuertesBear : bearOBs.slice(-1))
        ];
      })(),
      bslSwing: maxH,
      sslSwing: minL,
      eqMid: eqMid,
      markers: markers
    };
  }

  /* ===================================================================== */
  /* POSICIONES ABIERTAS EN EL GRÁFICO (estilo MT5)                        */
  /*  - Entrada, SL y TP dibujados sobre las velas                          */
  /*  - SL/TP se arrastran con el mouse; se confirma al soltar              */
  /*  - Botón ✕ junto a la entrada para cerrar la operación                 */
  /* ===================================================================== */

  let _posZonas = [];   // zonas clicables recalculadas en cada dibujo
  let _posDrag = null;  // { ticket, tipo: "sl"|"tp", precio }

  const POS_URL_KEY = "maro_radar_mt5_url_v1";
  const POS_TERM_KEY = "maro_radar_mt5_term_v1";

  function _mt5Base() {
    try {
      const guardado = localStorage.getItem(POS_URL_KEY);
      if (guardado) return String(guardado).replace(/\/+$/, "");
    } catch (_) {}
    return window.location.origin;
  }

  function _mt5Terminal() {
    try {
      return localStorage.getItem(POS_TERM_KEY) || "PEPPERSTONE_DEMO";
    } catch (_) {
      return "PEPPERSTONE_DEMO";
    }
  }

  function _pedirPosiciones() {
    try {
      window.dispatchEvent(new CustomEvent("maro:mt5-refresh"));
    } catch (_) {}
  }

  async function modificarSLTP(ticket, sl, tp) {
    try {
      const r = await fetch(_mt5Base() + "/api/mt5/modify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ terminal: _mt5Terminal(), ticket, sl, tp })
      });
      const j = await r.json();
      if (!j.success) {
        console.warn("No se pudo modificar SL/TP:", j.error);
        _avisarGrafico(j.error || "No se pudo modificar SL/TP");
      } else {
        _avisarGrafico("SL/TP actualizados · #" + ticket, true);
      }
      _pedirPosiciones();
      return j;
    } catch (e) {
      _avisarGrafico("Error de conexión con MT5");
      return null;
    }
  }

  async function cerrarPosicionDesdeGrafico(ticket) {
    if (!window.confirm("¿Cerrar la posición #" + ticket + " a mercado?")) return;
    try {
      const r = await fetch(_mt5Base() + "/api/mt5/close", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ terminal: _mt5Terminal(), ticket })
      });
      const j = await r.json();
      if (j.success) _avisarGrafico("Posición #" + ticket + " cerrada", true);
      else _avisarGrafico(j.error || "No se pudo cerrar la posición");
      _pedirPosiciones();
    } catch (_) {
      _avisarGrafico("Error de conexión con MT5");
    }
  }

  /** Mensaje efímero en la esquina del gráfico. */
  function _avisarGrafico(texto, ok) {
    const stage = document.getElementById("cpChartStage");
    if (!stage) return;
    let el = document.getElementById("cpPosToast");
    if (!el) {
      el = document.createElement("div");
      el.id = "cpPosToast";
      el.className = "cp-pos-toast";
      stage.appendChild(el);
    }
    el.textContent = texto;
    el.classList.toggle("ok", Boolean(ok));
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("show"), 2600);
  }

  /** Posiciones abiertas del activo que se está mostrando. */
  function _posicionesActivas() {
    const mt5 = window.__MARO_MT5;
    if (!mt5 || !Array.isArray(mt5.positions)) return [];
    const inst = getActiveInst();
    const sym = String(inst.mt5 || "").toUpperCase();
    return mt5.positions.filter((p) => String(p.symbol || "").toUpperCase() === sym);
  }

  /** Dibuja entrada, SL y TP de cada posición. Se llama desde drawSmcOverlay. */
  function dibujarPosiciones(ctx, H, chartRightEdge) {
    _posZonas = [];
    const posiciones = _posicionesActivas();
    if (!posiciones.length || !candleSeries) return;

    const inst = getActiveInst();
    const d = inst.digits;

    for (const p of posiciones) {
      const ticket = Number(p.ticket);
      const compra = String(p.type || "").toUpperCase() === "BUY";
      const entrada = Number(p.open_price);
      let sl = Number(p.sl || 0);
      let tp = Number(p.tp || 0);

      if (_posDrag && _posDrag.ticket === ticket) {
        if (_posDrag.tipo === "sl") sl = _posDrag.precio;
        if (_posDrag.tipo === "tp") tp = _posDrag.precio;
      }

      // ---- línea de entrada con etiqueta y botón de cierre ----
      const yE = candleSeries.priceToCoordinate(entrada);
      if (yE != null && yE > 2 && yE < H - 2) {
        const color = compra ? "#00e676" : "#ff5252";
        ctx.save();
        ctx.setLineDash([2, 3]);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(24, yE);
        ctx.lineTo(chartRightEdge, yE);
        ctx.stroke();
        ctx.restore();

        const pnl = Number(p.profit || 0);
        const txt =
          (compra ? "BUY " : "SELL ") + Number(p.volume).toFixed(2) + " @ " + entrada.toFixed(d) +
          "   " + (pnl >= 0 ? "+" : "") + pnl.toFixed(2) + " USD";
        ctx.font = "bold 10.5px 'JetBrains Mono', monospace";
        const tw = ctx.measureText(txt).width;
        const px = Math.max(26, Math.min(28, chartRightEdge - tw - 40));
        const py = yE - 16;

        ctx.fillStyle = "rgba(6, 10, 16, 0.92)";
        ctx.fillRect(px, py, tw + 12, 15);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.strokeRect(px, py, tw + 12, 15);
        ctx.fillStyle = color;
        ctx.fillText(txt, px + 6, py + 11);

        // ✕ cerrar
        const bx = px + tw + 16;
        const by = py + 1;
        ctx.fillStyle = "rgba(255, 82, 82, 0.18)";
        ctx.fillRect(bx, by, 13, 13);
        ctx.strokeStyle = "rgba(255, 82, 82, 0.6)";
        ctx.strokeRect(bx, by, 13, 13);
        ctx.fillStyle = "#ff8a80";
        ctx.font = "bold 10px 'JetBrains Mono', monospace";
        ctx.fillText("✕", bx + 3.5, by + 10);
        _posZonas.push({ tipo: "close", ticket, x0: bx - 2, x1: bx + 15, y0: by - 2, y1: by + 15 });
      }

      // ---- SL ----
      if (sl > 0) {
        const y = candleSeries.priceToCoordinate(sl);
        if (y != null) {
          if (y > 2 && y < H - 2) {
            _lineaStop(ctx, y, chartRightEdge, "#ff2d55", "SL " + sl.toFixed(d),
              _posDrag && _posDrag.ticket === ticket && _posDrag.tipo === "sl");
            _posZonas.push({ tipo: "sl", ticket, y, precio: sl });
          } else {
            _nivelFueraDeVista(ctx, H, chartRightEdge, "#ff2d55", "SL " + sl.toFixed(d), y < 0);
          }
        }
      }

      // ---- TP ----
      if (tp > 0) {
        const y = candleSeries.priceToCoordinate(tp);
        if (y != null) {
          if (y > 2 && y < H - 2) {
            _lineaStop(ctx, y, chartRightEdge, "#00e676", "TP " + tp.toFixed(d),
              _posDrag && _posDrag.ticket === ticket && _posDrag.tipo === "tp");
            _posZonas.push({ tipo: "tp", ticket, y, precio: tp });
          } else {
            _nivelFueraDeVista(ctx, H, chartRightEdge, "#00e676", "TP " + tp.toFixed(d), y < 0);
          }
        }
      }
    }
  }

  function _lineaStop(ctx, y, chartRightEdge, color, texto, activa) {
    ctx.save();
    ctx.setLineDash(activa ? [] : [5, 4]);
    ctx.strokeStyle = color;
    ctx.lineWidth = activa ? 2.2 : 1.4;
    ctx.beginPath();
    ctx.moveTo(24, y);
    ctx.lineTo(chartRightEdge, y);
    ctx.stroke();
    ctx.restore();

    // etiqueta
    ctx.font = "bold 10px 'JetBrains Mono', monospace";
    const tw = ctx.measureText(texto).width;
    const px = chartRightEdge - tw - 10;
    const py = y - 14;
    ctx.fillStyle = "rgba(6, 10, 16, 0.9)";
    ctx.fillRect(px - 4, py, tw + 8, 13);
    ctx.fillStyle = color;
    ctx.fillText(texto, px, py + 10);

    // asa de arrastre
    const hx = chartRightEdge - 3;
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(hx, y, activa ? 6 : 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,.55)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }


  /** Aviso en el borde cuando un SL/TP queda fuera del rango visible. */
  function _nivelFueraDeVista(ctx, H, chartRightEdge, color, texto, arriba) {
    const yy = arriba ? 16 : H - 8;
    ctx.save();
    ctx.font = "bold 10px 'JetBrains Mono', monospace";
    const etiqueta = (arriba ? "▲ " : "▼ ") + texto;
    const tw = ctx.measureText(etiqueta).width;
    const px = chartRightEdge - tw - 12;
    ctx.fillStyle = "rgba(6, 10, 16, 0.92)";
    ctx.fillRect(px - 5, yy - 12, tw + 10, 15);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.strokeRect(px - 5, yy - 12, tw + 10, 15);
    ctx.fillStyle = color;
    ctx.fillText(etiqueta, px, yy - 1);
    ctx.restore();
  }

  /** Arrastre con el mouse sobre el escenario del gráfico. */
  function montarArrastrePosiciones() {
    const stage = document.getElementById("cpChartStage");
    if (!stage || stage.dataset.posDrag === "1") return;
    stage.dataset.posDrag = "1";

    const coords = (e) => {
      const r = stage.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    const zonaEn = (pt) => {
      for (const z of _posZonas) {
        if (z.tipo === "close") {
          if (pt.x >= z.x0 && pt.x <= z.x1 && pt.y >= z.y0 && pt.y <= z.y1) return z;
        } else if (pt.x >= 30 && Math.abs(pt.y - z.y) <= 7) {
          return z;
        }
      }
      return null;
    };

    stage.addEventListener("pointerdown", (e) => {
      const z = zonaEn(coords(e));
      if (!z) return;
      e.preventDefault();
      e.stopPropagation();
      if (z.tipo === "close") {
        cerrarPosicionDesdeGrafico(z.ticket);
        return;
      }
      _posDrag = { ticket: z.ticket, tipo: z.tipo, precio: z.precio };
      try { stage.setPointerCapture(e.pointerId); } catch (_) {}
      stage.style.cursor = "ns-resize";
      drawSmcOverlay();
    }, true);

    stage.addEventListener("pointermove", (e) => {
      const pt = coords(e);
      if (_posDrag) {
        e.preventDefault();
        e.stopPropagation();
        const precio = candleSeries && candleSeries.coordinateToPrice(pt.y);
        if (precio != null) {
          const inst = getActiveInst();
          const paso = Math.pow(10, -inst.digits);
          _posDrag.precio = Math.round(precio / paso) * paso;
          drawSmcOverlay();
        }
        return;
      }
      const z = zonaEn(pt);
      stage.style.cursor = z ? (z.tipo === "close" ? "pointer" : "ns-resize") : "";
    }, true);

    const soltar = async (e) => {
      if (!_posDrag) return;
      const d = _posDrag;
      _posDrag = null;
      stage.style.cursor = "";
      try { stage.releasePointerCapture(e.pointerId); } catch (_) {}

      const p = _posicionesActivas().filter((x) => Number(x.ticket) === d.ticket)[0] || {};
      const sl = d.tipo === "sl" ? d.precio : Number(p.sl || 0);
      const tp = d.tipo === "tp" ? d.precio : Number(p.tp || 0);
      if (!sl && !tp) return;
      await modificarSLTP(d.ticket, sl, tp);
      drawSmcOverlay();
    };

    stage.addEventListener("pointerup", soltar, true);
    stage.addEventListener("pointercancel", soltar, true);

    // Posiciones nuevas o modificadas -> repintar
    window.addEventListener("maro:posiciones", () => {
      if (typeof drawSmcOverlay === "function") drawSmcOverlay();
    });
  }



  function drawSmcOverlay() {
    const overlay = document.getElementById("cp_smc_canvas");
    if (!overlay || !tvChart || !candleSeries || !chartCandles.length) return;
    const ctx = overlay.getContext("2d");
    const W = overlay.width;
    const H = overlay.height;
    ctx.clearRect(0, 0, W, H);

    const inst = getActiveInst();
    const dBox = inst.boxDecimals;
    const dFull = inst.digits;
    const chartRightEdge = W - 70;
    const ts = tvChart.timeScale();

    // 0. IMBALANCE DETECTOR (FVG / OG / VI) como capa de fondo
    let imbParams = null;
    const imbCfg = showIMB ? getImbalanceConfig() : null;
    if (showIMB && imbAnalysis && imbCfg && window.MARO_IMBALANCE) {
      const vr = ts.getVisibleLogicalRange();
      const lastIdx = chartCandles.length - 1;
      let spacing = 9;
      if (lastIdx >= 0) {
        const xLastSpacing = ts.timeToCoordinate(chartCandles[lastIdx].time);
        if (xLastSpacing !== null && xLastSpacing !== undefined && lastIdx >= 1) {
          const xPrev = ts.timeToCoordinate(chartCandles[lastIdx - 1].time);
          if (xPrev !== null && xPrev !== undefined && xLastSpacing > xPrev) {
            spacing = xLastSpacing - xPrev;
          }
        } else if (vr && vr.to > vr.from) {
          spacing = chartRightEdge / (vr.to - vr.from);
        }
      }
      const xForIndex = (idx) => {
        if (idx >= 0 && idx <= lastIdx) {
          const x = ts.timeToCoordinate(chartCandles[idx].time);
          if (x !== null && x !== undefined && isFinite(x)) return x;
        }
        const xLast = lastIdx >= 0 ? ts.timeToCoordinate(chartCandles[lastIdx].time) : null;
        if (xLast !== null && xLast !== undefined && isFinite(xLast)) {
          return xLast + (idx - lastIdx) * spacing;
        }
        if (vr) return (idx - vr.from) * spacing;
        return null;
      };
      imbParams = {
        candles: chartCandles,
        analysis: imbAnalysis,
        config: imbCfg,
        width: W,
        height: H,
        rightEdge: chartRightEdge,
        priceToY: (p) => candleSeries.priceToCoordinate(p),
        xForIndex,
        visibleFrom: vr ? Math.floor(vr.from) : null,
        visibleTo: vr ? Math.ceil(vr.to) : null
      };
      try {
        window.MARO_IMBALANCE.drawZones(ctx, imbParams);
      } catch (err) {
        console.warn("No se pudo dibujar Imbalance Detector:", err);
      }
    }

    // 0b. Contador de tiempo restante de la vela (estilo TradingView)
    if (window.MARO_CHART_INDICATORS) {
      try {
        window.MARO_CHART_INDICATORS.drawCountdown(ctx, {
          width: W,
          height: H,
          rightEdge: chartRightEdge,
          timeframe: currentTf,
          nowMs: Date.now()
        });
      } catch (_) {}
    }

    // 1. DIBUJAR ORDER BLOCKS (OB+ Alcistas y OB- Bajistas — SIN FVG)
    if (showOB && smcAnalysis.orderBlocks && smcAnalysis.orderBlocks.length) {
      smcAnalysis.orderBlocks.forEach(ob => {
        const yTop = candleSeries.priceToCoordinate(ob.top);
        const yBot = candleSeries.priceToCoordinate(ob.bot);
        if (yTop === null || yBot === null) return;

        let xStart = ts.timeToCoordinate(ob.startTime);
        if (xStart === null) xStart = 20;
        xStart = Math.max(0, Math.min(xStart, chartRightEdge - 40));

        const boxX = xStart;
        const boxY = Math.min(yTop, yBot);
        const boxW = Math.max(30, chartRightEdge - boxX);
        const boxH = Math.max(10, Math.abs(yBot - yTop));

        const isBull = ob.type === "BULL";
        ctx.fillStyle = isBull ? "rgba(0, 230, 118, 0.17)" : "rgba(255, 23, 68, 0.17)";
        ctx.fillRect(boxX, boxY, boxW, boxH);

        ctx.strokeStyle = isBull ? "rgba(0, 230, 118, 0.85)" : "rgba(255, 23, 68, 0.85)";
        ctx.lineWidth = 1.4;
        ctx.strokeRect(boxX, boxY, boxW, boxH);

        const yMid = boxY + boxH / 2;
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = isBull ? "rgba(0, 230, 118, 0.45)" : "rgba(255, 23, 68, 0.45)";
        ctx.beginPath();
        ctx.moveTo(boxX, yMid);
        ctx.lineTo(boxX + boxW, yMid);
        ctx.stroke();
        ctx.restore();

        ctx.font = "bold 11px 'JetBrains Mono', monospace";
        ctx.fillStyle = isBull ? "#00E676" : "#FF5252";
        const label = isBull
          ? `📦 OB+ Alcista (${ob.bot.toFixed(dBox)} - ${ob.top.toFixed(dBox)})`
          : `📦 OB- Bajista (${ob.bot.toFixed(dBox)} - ${ob.top.toFixed(dBox)})`;
        ctx.fillText(label, Math.max(boxX + 6, chartRightEdge - 255), boxY + Math.min(boxH - 4, 14));
      });
    }

    function drawPriceHorizontalLine(price, color, dashArr, labelText, pillBg) {
      if (!price) return;
      const y = candleSeries.priceToCoordinate(price);
      if (y === null || y < 5 || y > H - 25) return;

      ctx.save();
      ctx.setLineDash(dashArr);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(25, y);
      ctx.lineTo(chartRightEdge, y);
      ctx.stroke();
      ctx.restore();

      ctx.font = "bold 11px 'JetBrains Mono', monospace";
      const textW = ctx.measureText(labelText).width;
      const px = Math.max(30, chartRightEdge - textW - 22);
      const py = y - 18;

      ctx.fillStyle = pillBg || "rgba(7, 10, 16, 0.88)";
      ctx.fillRect(px, py, textW + 14, 17);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.strokeRect(px, py, textW + 14, 17);

      ctx.fillStyle = color;
      ctx.fillText(labelText, px + 7, py + 12);
    }

    const activeData = getAssetData(currentAssetKey);

    // 2. DIBUJAR LÍNEAS DE LIQUIDEZ BSL Y SSL
    if (showLiq) {
      if (smcAnalysis.bslSwing) {
        drawPriceHorizontalLine(
          smcAnalysis.bslSwing,
          "#FFD700",
          [6, 4],
          `💧 BSL Liquidez Compradora (${smcAnalysis.bslSwing.toFixed(dFull)})`,
          "rgba(20, 16, 5, 0.9)"
        );
      }
      if (smcAnalysis.sslSwing) {
        drawPriceHorizontalLine(
          smcAnalysis.sslSwing,
          "#FFD700",
          [6, 4],
          `💧 SSL Liquidez Vendedora (${smcAnalysis.sslSwing.toFixed(dFull)})`,
          "rgba(20, 16, 5, 0.9)"
        );
      }

      // Clasifica la fuerza de una piscina de liquidez según su densidad
      const fuerzaPool = (densidad) => {
        const d = Number(densidad) || 0;
        if (d >= 0.35) return "FUERTE";
        if (d >= 0.15) return "MEDIA";
        return "DÉBIL";
      };

      if (activeData && activeData.order_book) {
        const ob = activeData.order_book;
        (ob.top_bsl || []).slice(0, 2).forEach((b, idx) => {
          drawPriceHorizontalLine(
            b.price,
            "#00E5FF",
            [2, 2],
            `🎯 BSL #${idx + 1} · ${fuerzaPool(b.density_pct)} · ${b.density_pct}% (+${b.dist_pips}p)`,
            "rgba(4, 22, 32, 0.92)"
          );
        });
        (ob.top_ssl || []).slice(0, 2).forEach((b, idx) => {
          drawPriceHorizontalLine(
            b.price,
            "#FF3366",
            [2, 2],
            `🎯 SSL #${idx + 1} · ${fuerzaPool(b.density_pct)} · ${b.density_pct}% (-${b.dist_pips}p)`,
            "rgba(32, 6, 16, 0.92)"
          );
        });
      }
    }

    // 3. DIBUJAR LÍNEA 50% EQUILIBRIUM (ZONA PREMIUM vs DESCUENTO)
    if (showEQ && smcAnalysis.eqMid) {
      drawPriceHorizontalLine(
        smcAnalysis.eqMid,
        "#38BDF8",
        [3, 3],
        `⚖️ 50% Equilibrium SMC (${smcAnalysis.eqMid.toFixed(dFull)}) — Premium / Descuento`,
        "rgba(8, 20, 38, 0.9)"
      );
    }
    // 4. POSICIONES ABIERTAS (estilo MT5)
    dibujarPosiciones(ctx, H, chartRightEdge);

    // 5. DASHBOARD IMBALANCE DETECTOR (frecuencia y % de llenado)
    if (imbParams) {
      try {
        window.MARO_IMBALANCE.drawDashboard(ctx, imbParams);
      } catch (err) {
        console.warn("No se pudo dibujar el panel Imbalance Detector:", err);
      }
    }

    // 6. PANELES VISUALES: RSI · ESTOCÁSTICO · VOLUMEN DELTA
    drawVisualPanels();
  }

  // =========================================================================
  // PANELES VISUALES SINCRONIZADOS (RSI, ESTOCÁSTICO, VOLUMEN DELTA)
  // =========================================================================
  const IND_SETTINGS_DEFS = {
    rsi: [
      { key: "rsiPeriod", label: "Periodo RSI", type: "number", min: 1, max: 200, step: 1 },
      { key: "rsiOverbought", label: "Nivel de sobrecompra", type: "number", min: 50, max: 100, step: 1 },
      { key: "rsiOversold", label: "Nivel de sobreventa", type: "number", min: 0, max: 50, step: 1 }
    ],
    stoch: [
      { key: "stochPeriod", label: "Periodo %K", type: "number", min: 1, max: 200, step: 1 },
      { key: "stochSmoothK", label: "Suavizado %K", type: "number", min: 1, max: 50, step: 1 },
      { key: "stochSmoothD", label: "Suavizado %D", type: "number", min: 1, max: 50, step: 1 },
      { key: "stochOverbought", label: "Nivel de sobrecompra", type: "number", min: 50, max: 100, step: 1 },
      { key: "stochOversold", label: "Nivel de sobreventa", type: "number", min: 0, max: 50, step: 1 }
    ],
    delta: [
      { key: "volMaPeriod", label: "Periodo media de volumen", type: "number", min: 1, max: 200, step: 1 },
      { key: "volShowMa", label: "Mostrar media de volumen", type: "checkbox" },
      { key: "volShowCum", label: "Mostrar delta acumulado", type: "checkbox" }
    ]
  };
  let indSettingsKind = "rsi";

  function syncVisualPanelsSize() {
    // El tamaño de cada panel se sincroniza dentro de drawVisualPanels().
  }

  function indLastValid(arr) {
    if (!Array.isArray(arr)) return null;
    for (let i = arr.length - 1; i >= 0; i--) {
      if (arr[i] != null && isFinite(arr[i])) return arr[i];
    }
    return null;
  }

  function indFmtNum(v) {
    if (v == null || !isFinite(v)) return "--";
    const abs = Math.abs(v);
    const sign = v > 0 ? "+" : "";
    if (abs >= 1e9) return sign + (v / 1e9).toFixed(2) + "B";
    if (abs >= 1e6) return sign + (v / 1e6).toFixed(2) + "M";
    if (abs >= 1e3) return sign + (v / 1e3).toFixed(1) + "K";
    if (abs >= 100) return sign + v.toFixed(0);
    if (abs >= 10) return sign + v.toFixed(1);
    return sign + v.toFixed(2);
  }

  function syncVisualMenuState() {
    IND_UI_ORDER.forEach((kind) => {
      const meta = IND_UI_META[kind];
      const btn = meta && document.getElementById(meta.btnId);
      if (btn) btn.classList.toggle("active", Boolean(indUiState.show[kind]));
    });
    showRSI = Boolean(indUiState.show.rsi);
    showStoch = Boolean(indUiState.show.stoch);
    showVolDelta = Boolean(indUiState.show.delta);
  }

  function updateIndMenuLabels() {
    const cfg = getChartIndicatorsConfig() || indUiState.config || indDefaultConfig();
    const rsiBtn = document.getElementById("btnToggleRSI");
    const stochBtn = document.getElementById("btnToggleStoch");
    const deltaBtn = document.getElementById("btnToggleDelta");
    if (rsiBtn) {
      rsiBtn.textContent = "📉 RSI (" + cfg.rsiPeriod + ")";
      rsiBtn.title = "Mostrar/Ocultar panel visual RSI (" + cfg.rsiPeriod + ")";
    }
    if (stochBtn) {
      stochBtn.textContent = "📈 Estocástico (" + cfg.stochPeriod + "," + cfg.stochSmoothK + "," + cfg.stochSmoothD + ")";
      stochBtn.title = "Mostrar/Ocultar panel visual Estocástico (" + cfg.stochPeriod + "," + cfg.stochSmoothK + "," + cfg.stochSmoothD + ")";
    }
    if (deltaBtn) {
      deltaBtn.textContent = "📊 Volumen Δ (MA " + cfg.volMaPeriod + ")";
      deltaBtn.title = "Mostrar/Ocultar panel visual Volumen Delta (MA " + cfg.volMaPeriod + ")";
    }
  }

  function applyVisualPaneLayout() {
    const panel = document.getElementById("cpVisualPanels");
    if (!panel) return;
    let any = false;
    IND_UI_ORDER.forEach((kind) => {
      const pane = panel.querySelector('.cp-vp-pane[data-ind="' + kind + '"]');
      if (!pane) return;
      const visible = Boolean(indUiState.show[kind]);
      pane.style.display = visible ? "" : "none";
      if (visible) {
        any = true;
        const h = Math.max(40, Math.min(360, Number(indUiState.heights[kind]) || indDefaultPaneHeight()));
        indUiState.heights[kind] = h;
        pane.style.height = h + "px";
      }
    });
    panel.style.display = any ? "" : "none";
  }

  function setVisualIndicatorVisible(kind, visible) {
    if (!IND_UI_META[kind]) return;
    indUiState.show[kind] = Boolean(visible);
    saveIndUiState();
    syncVisualMenuState();
    applyVisualPaneLayout();
    if (_syncCanvasSizeFn) _syncCanvasSizeFn();
    else requestAnimationFrame(drawSmcOverlay);
  }

  function initVisualIndicatorUI() {
    const panel = document.getElementById("cpVisualPanels");
    if (!panel || panel.dataset.indUiReady === "1") return;
    panel.dataset.indUiReady = "1";
    panel.innerHTML = "";
    IND_UI_ORDER.forEach((kind) => {
      const meta = IND_UI_META[kind];
      const pane = document.createElement("div");
      pane.className = "cp-vp-pane";
      pane.dataset.ind = kind;
      pane.innerHTML =
        '<canvas class="cp-vp-canvas"></canvas>' +
        '<div class="cp-vp-head">' +
          '<span class="cp-vp-dot" style="background:' + meta.color + ';color:' + meta.color + '"></span>' +
          '<span class="cp-vp-title"></span>' +
          '<span class="cp-vp-values"></span>' +
        '</div>' +
        '<div class="cp-vp-tools">' +
          '<button type="button" class="cp-vp-btn" data-act="settings" title="Configuración de ' + meta.title + '" aria-label="Configuración de ' + meta.title + '">⚙</button>' +
          '<button type="button" class="cp-vp-btn" data-act="remove" title="Eliminar ' + meta.title + ' del gráfico" aria-label="Eliminar ' + meta.title + '">✕</button>' +
        '</div>' +
        '<div class="cp-vp-resize" title="Arrastra para cambiar el tamaño"></div>';
      panel.appendChild(pane);

      pane.addEventListener("click", (ev) => {
        const btn = ev.target.closest(".cp-vp-btn");
        if (!btn) return;
        ev.preventDefault();
        ev.stopPropagation();
        const act = btn.getAttribute("data-act");
        if (act === "remove") setVisualIndicatorVisible(kind, false);
        else if (act === "settings") openIndSettings(kind);
      });

      const handle = pane.querySelector(".cp-vp-resize");
      if (handle) {
        handle.addEventListener("pointerdown", (ev) => {
          if (ev.button != null && ev.button !== 0) return;
          ev.preventDefault();
          ev.stopPropagation();
          const startY = ev.clientY;
          const startH = pane.offsetHeight;
          pane.classList.add("resizing");
          try { handle.setPointerCapture(ev.pointerId); } catch (_) {}
          const onMove = (mv) => {
            const dy = mv.clientY - startY;
            const nextH = Math.max(40, Math.min(360, Math.round(startH + dy)));
            indUiState.heights[kind] = nextH;
            pane.style.height = nextH + "px";
            drawVisualPanels();
          };
          const onUp = () => {
            pane.classList.remove("resizing");
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onUp);
            try { handle.releasePointerCapture(ev.pointerId); } catch (_) {}
            saveIndUiState();
            drawVisualPanels();
          };
          window.addEventListener("pointermove", onMove, { passive: false });
          window.addEventListener("pointerup", onUp);
          window.addEventListener("pointercancel", onUp);
        });
      }
    });
    syncVisualMenuState();
    updateIndMenuLabels();
    applyVisualPaneLayout();
  }

  function updateVisualPaneLegends() {
    const panel = document.getElementById("cpVisualPanels");
    if (!panel || !chartIndAnalysis) return;
    const cfg = chartIndAnalysis.config || indDefaultConfig();
    const setLegend = (kind, titleHtml, values) => {
      const pane = panel.querySelector('.cp-vp-pane[data-ind="' + kind + '"]');
      if (!pane) return;
      const t = pane.querySelector(".cp-vp-title");
      const v = pane.querySelector(".cp-vp-values");
      if (t) t.innerHTML = titleHtml;
      if (v) v.textContent = values;
    };
    const rsiLast = indLastValid(chartIndAnalysis.rsi);
    setLegend("rsi",
      'RSI<span class="cp-vp-param">' + cfg.rsiPeriod + '</span>',
      rsiLast == null ? "--" : rsiLast.toFixed(1)
    );
    const kLast = indLastValid(chartIndAnalysis.stoch && chartIndAnalysis.stoch.k);
    const dLast = indLastValid(chartIndAnalysis.stoch && chartIndAnalysis.stoch.d);
    setLegend("stoch",
      'Estocástico<span class="cp-vp-param">' + cfg.stochPeriod + " " + cfg.stochSmoothK + " " + cfg.stochSmoothD + '</span>',
      "%K " + (kLast == null ? "--" : kLast.toFixed(1)) + " · %D " + (dLast == null ? "--" : dLast.toFixed(1))
    );
    const d = chartIndAnalysis.delta || {};
    const lastIdx = Math.max(0, (chartCandles || []).length - 1);
    const lastDelta = d.deltas && d.deltas.length ? d.deltas[lastIdx] : 0;
    const lastCum = d.cumulative && d.cumulative.length ? d.cumulative[lastIdx] : 0;
    const src = d.hasRealVolume ? "tick vol" : "proxy rango";
    let volVals = "Δ " + indFmtNum(lastDelta);
    if (cfg.volShowCum !== false) volVals += " · Acum " + indFmtNum(lastCum);
    volVals += " · " + src;
    setLegend("delta",
      'Volumen<span class="cp-vp-param">Δ · MA ' + cfg.volMaPeriod + '</span>',
      volVals
    );
  }

  function recomputeVisualIndicators() {
    if (!window.MARO_CHART_INDICATORS || !chartCandles || !chartCandles.length) return;
    try {
      const cfg = getChartIndicatorsConfig();
      chartIndAnalysis = cfg ? window.MARO_CHART_INDICATORS.compute(chartCandles, cfg) : null;
    } catch (err) {
      console.warn("No se pudieron recalcular los paneles visuales:", err);
    }
    updateIndMenuLabels();
    if (_syncCanvasSizeFn) _syncCanvasSizeFn();
    else requestAnimationFrame(drawSmcOverlay);
  }

  function closeIndSettings() {
    const ov = document.getElementById("cpIndSettingsOverlay");
    if (ov) ov.classList.remove("open");
  }

  function applyIndSettings() {
    const ov = document.getElementById("cpIndSettingsOverlay");
    if (!ov) return;
    const defs = IND_SETTINGS_DEFS[indSettingsKind] || [];
    defs.forEach((f) => {
      const input = ov.querySelector('[data-ind-field="' + f.key + '"]');
      if (!input) return;
      if (f.type === "checkbox") {
        indUiState.config[f.key] = Boolean(input.checked);
      } else {
        let val = Number(input.value);
        if (!isFinite(val)) val = Number(indDefaultConfig()[f.key] || 1);
        if (f.min != null) val = Math.max(f.min, val);
        if (f.max != null) val = Math.min(f.max, val);
        indUiState.config[f.key] = Math.round(val);
      }
    });
    const mod = window.MARO_CHART_INDICATORS;
    indUiState.config = mod && mod.mergeConfig
      ? mod.mergeConfig(Object.assign({}, indDefaultConfig(), indUiState.config))
      : indUiState.config;
    saveIndUiState();
    closeIndSettings();
    recomputeVisualIndicators();
  }

  function openIndSettings(kind) {
    if (!IND_UI_META[kind]) return;
    indSettingsKind = kind;
    let ov = document.getElementById("cpIndSettingsOverlay");
    if (!ov) {
      ov = document.createElement("div");
      ov.id = "cpIndSettingsOverlay";
      ov.className = "cp-ind-settings-overlay";
      ov.innerHTML =
        '<div class="cp-ind-settings-card" role="dialog" aria-modal="true" aria-labelledby="cpIndSettingsTitle">' +
          '<div class="cp-ind-settings-head"><span id="cpIndSettingsTitle">Configuración</span>' +
            '<button type="button" id="cpIndSettingsClose" aria-label="Cerrar">✕</button></div>' +
          '<div class="cp-ind-settings-body" id="cpIndSettingsBody"></div>' +
          '<div class="cp-ind-settings-foot">' +
            '<button type="button" id="cpIndSettingsReset">Restaurar</button>' +
            '<button type="button" class="primary" id="cpIndSettingsApply">Aplicar</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(ov);
      ov.addEventListener("click", (ev) => { if (ev.target === ov) closeIndSettings(); });
      ov.querySelector("#cpIndSettingsClose").addEventListener("click", closeIndSettings);
      ov.querySelector("#cpIndSettingsReset").addEventListener("click", () => {
        const defaults = indDefaultConfig();
        const defs = IND_SETTINGS_DEFS[indSettingsKind] || [];
        defs.forEach((f) => {
          const input = ov.querySelector('[data-ind-field="' + f.key + '"]');
          if (!input) return;
          if (f.type === "checkbox") input.checked = Boolean(defaults[f.key]);
          else input.value = defaults[f.key];
        });
      });
      ov.querySelector("#cpIndSettingsApply").addEventListener("click", applyIndSettings);
      ov.addEventListener("click", (ev) => { ev.stopPropagation(); });
    }
    const meta = IND_UI_META[kind];
    const title = ov.querySelector("#cpIndSettingsTitle");
    if (title) title.textContent = "Configuración · " + meta.title;
    const body = ov.querySelector("#cpIndSettingsBody");
    if (body) {
      const cfg = getChartIndicatorsConfig() || indDefaultConfig();
      body.innerHTML = (IND_SETTINGS_DEFS[kind] || []).map((f) => {
        const id = "cpIndField_" + f.key;
        if (f.type === "checkbox") {
          return '<label class="cp-ind-setting-row" for="' + id + '"><span>' + f.label + '</span>' +
            '<input type="checkbox" id="' + id + '" data-ind-field="' + f.key + '"' + (cfg[f.key] !== false ? " checked" : "") + '></label>';
        }
        const val = cfg[f.key] != null ? cfg[f.key] : indDefaultConfig()[f.key];
        return '<label class="cp-ind-setting-row" for="' + id + '"><span>' + f.label + '</span>' +
          '<input type="number" id="' + id + '" data-ind-field="' + f.key + '" value="' + val + '"' +
          (f.min != null ? ' min="' + f.min + '"' : '') +
          (f.max != null ? ' max="' + f.max + '"' : '') +
          ' step="' + (f.step || 1) + '"></label>';
      }).join("");
    }
    ov.classList.add("open");
  }

  function drawVisualPanels() {
    const panel = document.getElementById("cpVisualPanels");
    if (!panel) return;
    if (panel.dataset.indUiReady !== "1") initVisualIndicatorUI();
    applyVisualPaneLayout();
    const kinds = IND_UI_ORDER.filter((k) => indUiState.show[k]);
    if (!kinds.length) return;
    const mod = window.MARO_CHART_INDICATORS;
    if (!mod || !chartIndAnalysis || !chartCandles.length || !tvChart) return;
    const ts = tvChart.timeScale();
    const vr = ts.getVisibleLogicalRange();
    const lastIdx = chartCandles.length - 1;
    const panelW = panel.clientWidth || 0;
    if (!panelW) return;
    let spacing = 9;
    const xLast = lastIdx >= 0 ? ts.timeToCoordinate(chartCandles[lastIdx].time) : null;
    if (xLast !== null && xLast !== undefined && lastIdx >= 1) {
      const xPrev = ts.timeToCoordinate(chartCandles[lastIdx - 1].time);
      if (xPrev !== null && xPrev !== undefined && xLast > xPrev) spacing = xLast - xPrev;
    } else if (vr && vr.to > vr.from) {
      spacing = panelW / (vr.to - vr.from);
    }
    const xForIndex = (idx) => {
      if (idx >= 0 && idx <= lastIdx) {
        const x = ts.timeToCoordinate(chartCandles[idx].time);
        if (x !== null && x !== undefined && isFinite(x)) return x;
      }
      if (xLast !== null && xLast !== undefined && isFinite(xLast)) {
        return xLast + (idx - lastIdx) * spacing;
      }
      if (vr) return (idx - vr.from) * spacing;
      return null;
    };

    kinds.forEach((kind) => {
      const pane = panel.querySelector('.cp-vp-pane[data-ind="' + kind + '"]');
      if (!pane) return;
      const canvas = pane.querySelector("canvas");
      if (!canvas) return;
      const w = pane.clientWidth || panelW;
      const h = pane.clientHeight || 0;
      if (!w || !h) return;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      try {
        mod.drawAll(ctx, {
          width: w,
          height: h,
          analysis: chartIndAnalysis,
          candles: chartCandles,
          show: { rsi: kind === "rsi", stoch: kind === "stoch", delta: kind === "delta" },
          rightEdge: w - 70,
          xForIndex,
          visibleFrom: vr ? Math.floor(vr.from) : null,
          visibleTo: vr ? Math.ceil(vr.to) : null,
          noTitles: true
        });
      } catch (err) {
        console.warn("No se pudieron dibujar los paneles visuales:", err);
      }
    });
    updateVisualPaneLegends();
  }

  function getRadarSourceAssets() {
    if (window.RADAR_LIVE_DATA && Array.isArray(window.RADAR_LIVE_DATA.assets)) {
      return window.RADAR_LIVE_DATA.assets;
    }
    if (window.STATIC_DASHBOARD_DATA && window.STATIC_DASHBOARD_DATA.radar && Array.isArray(window.STATIC_DASHBOARD_DATA.radar.assets)) {
      return window.STATIC_DASHBOARD_DATA.radar.assets;
    }
    return [];
  }

  function getAssetData(assetKey) {
    if (liveAssetsMap[assetKey]) return liveAssetsMap[assetKey];
    const sourceAssets = getRadarSourceAssets();
    if (sourceAssets.length) {
      const prefix = assetKey.split("/")[0];
      const found = sourceAssets.find(a => a.symbol && a.symbol.includes(prefix));
      if (found) {
        liveAssetsMap[assetKey] = found;
        return found;
      }
    }
    return null;
  }

  function getCachedCandlesForTf(assetKey, tf) {
    const assetObj = getAssetData(assetKey);
    if (assetObj && assetObj.technical_smc) {
      const smc = assetObj.technical_smc;
      if (smc.candles_by_tf && smc.candles_by_tf[tf] && smc.candles_by_tf[tf].length > 10) {
        return smc.candles_by_tf[tf];
      }
      if (tf === "M15" && smc.candles_m15 && smc.candles_m15.length > 10) {
        return smc.candles_m15;
      }
    }
    // Respaldo: static_data.radar si la cache principal no trae esa temporalidad
    try {
      const sa = window.STATIC_DASHBOARD_DATA && window.STATIC_DASHBOARD_DATA.radar && window.STATIC_DASHBOARD_DATA.radar.assets;
      if (Array.isArray(sa)) {
        const prefix = assetKey.split("/")[0];
        const found = sa.find(a => a.symbol && a.symbol.includes(prefix));
        const smc = found && found.technical_smc;
        if (smc) {
          if (smc.candles_by_tf && smc.candles_by_tf[tf] && smc.candles_by_tf[tf].length > 10) return smc.candles_by_tf[tf];
          if (tf === "M15" && smc.candles_m15 && smc.candles_m15.length > 10) return smc.candles_m15;
        }
      }
    } catch (_) {}
    return [];
  }

  function mergeCandlesLists(existing, incoming) {
    const mapByTime = new Map();
    (existing || []).forEach(c => {
      if (c && typeof c.time === "number" && !isNaN(c.open) && !isNaN(c.close)) {
        mapByTime.set(c.time, c);
      }
    });
    (incoming || []).forEach(c => {
      if (c && typeof c.time === "number" && !isNaN(c.open) && !isNaN(c.close)) {
        mapByTime.set(c.time, c);
      }
    });
    return Array.from(mapByTime.values()).sort((a, b) => a.time - b.time);
  }

  function renderCandlesIntoChart(candles, tf, silentUpdate, preserveRange) {
    if (!candleSeries || !candles || !candles.length) return;
    const inst = getActiveInst();
    const cleanCandles = mergeCandlesLists([], candles);
    if (cleanCandles.length < 5) return;

    chartCandles = cleanCandles;
    candleSeries.setData(cleanCandles);
    window.MARO_RADAR_CHART = {
      getChart: () => tvChart,
      getCandleSeries: () => candleSeries,
      getCandles: () => chartCandles,
      getActiveInst: () => getActiveInst(),
      getImbalance: () => imbAnalysis,
      getVisualIndicators: () => chartIndAnalysis,
      getAssetKey: () => currentAssetKey,
      getCurrentTf: () => currentTf,
      selectAsset: (key) => selectAsset(key, false),
      reloadCandles: () => loadChartCandles(currentTf, true)
    };
    window.dispatchEvent(new CustomEvent("radar:candles-updated", {
      detail: { candles: cleanCandles, asset: currentAssetKey, tf: currentTf, inst: getActiveInst() }
    }));

    const ema12 = [], ema26 = [];
    const k12 = 2 / 13, k26 = 2 / 27;
    let e12 = cleanCandles[0].close, e26 = cleanCandles[0].close;
    cleanCandles.forEach(c => {
      e12 = c.close * k12 + e12 * (1 - k12);
      e26 = c.close * k26 + e26 * (1 - k26);
      ema12.push({ time: c.time, value: Number(e12.toFixed(inst.digits)) });
      ema26.push({ time: c.time, value: Number(e26.toFixed(inst.digits)) });
    });

    emaFastSeries.setData(showEMA ? ema12 : []);
    emaSlowSeries.setData(showEMA ? ema26 : []);

    smcAnalysis = computeSmcZones(cleanCandles);
    try {
      const imbCfg = getImbalanceConfig();
      imbAnalysis = imbCfg && window.MARO_IMBALANCE ? window.MARO_IMBALANCE.compute(cleanCandles, imbCfg) : null;
    } catch (err) {
      console.warn("No se pudo calcular Imbalance Detector:", err);
      imbAnalysis = null;
    }
    try {
      const indCfg = getChartIndicatorsConfig();
      chartIndAnalysis = indCfg && window.MARO_CHART_INDICATORS
        ? window.MARO_CHART_INDICATORS.compute(cleanCandles, indCfg)
        : null;
    } catch (err) {
      console.warn("No se pudieron calcular los paneles visuales:", err);
      chartIndAnalysis = null;
    }
    {
      const centinela = marcadoresCentinela();
      const emas = showEMA && smcAnalysis.markers ? smcAnalysis.markers : [];
      const todos = emas.concat(centinela);
      todos.sort((a, b) => (Number(a.time) || 0) - (Number(b.time) || 0));
      candleSeries.setMarkers(todos);
    }

    if (_syncCanvasSizeFn) {
      _syncCanvasSizeFn();
    } else {
      const container = document.getElementById("cp_lw_chart");
      const overlay = document.getElementById("cp_smc_canvas");
      if (container && overlay && container.clientWidth > 0) {
        tvChart.applyOptions({ width: container.clientWidth, height: container.clientHeight || 500 });
        overlay.width = container.clientWidth;
        overlay.height = container.clientHeight || 500;
      }
    }

    if (preserveRange && typeof preserveRange.from === "number" && typeof preserveRange.to === "number") {
      try {
        tvChart.timeScale().setVisibleLogicalRange(preserveRange);
      } catch (_) {}
    } else if (!silentUpdate) {
      // Mostrar las últimas ~110 velas en zoom cómodo dejando el resto del historial listo al deslizar a la izquierda
      if (cleanCandles.length > 115) {
        try {
          tvChart.timeScale().setVisibleLogicalRange({
            from: cleanCandles.length - 110,
            to: cleanCandles.length + 8
          });
        } catch (_) {
          tvChart.timeScale().fitContent();
        }
      } else {
        tvChart.timeScale().fitContent();
      }
    }
    const statusEl = document.getElementById("cpChartStatus");
    if (statusEl) {
      if (window.__MARO_LAST_CANDLES_SOURCE === "yahoo") {
        statusEl.textContent = `⚠ Velas en vivo: Yahoo Finance (alternativa; OANDA sin autorización) · ${inst.shortTitle} ${tf}`;
        statusEl.style.color = "#ffca28";
      } else {
        const imbTxt = (showIMB && imbAnalysis)
          ? ` • IMB: ${imbAnalysis.zones.fvg.length} FVG / ${imbAnalysis.zones.og.length} OG / ${imbAnalysis.zones.vi.length} VI`
          : "";
        statusEl.textContent = `(${inst.shortTitle} ${tf} • ${cleanCandles.length} velas • ${smcAnalysis.orderBlocks.length} OB + BSL/SSL${imbTxt})`;
        statusEl.style.color = "";
      }
    }
    requestAnimationFrame(drawSmcOverlay);
    setTimeout(() => requestAnimationFrame(drawSmcOverlay), 120);
  }

  async function loadOlderCandles(isAutoScroll) {
    if (!candleSeries || !chartCandles.length || isLoadingOlder || !hasMoreHistory) return;
    if (chartCandles.length >= 3000) {
      hasMoreHistory = false;
      return;
    }
    const inst = getActiveInst();
    const requestedKey = currentAssetKey;
    const requestedTf = currentTf;
    const oldestTime = chartCandles[0].time;
    const prevCount = chartCandles.length;
    const prevRange = tvChart ? tvChart.timeScale().getVisibleLogicalRange() : null;

    isLoadingOlder = true;
    _lastOlderLoadAt = Date.now();
    const btnHist = document.getElementById("btnLoadMoreHistory");
    if (btnHist) {
      btnHist.disabled = true;
      btnHist.textContent = "⏳ Cargando...";
    }

    try {
      const data = await fetchOandaProxy(
        `action=candles&instrument=${encodeURIComponent(inst.raw)}&tf=${encodeURIComponent(requestedTf)}&count=300&to=${oldestTime}`
      );
      if (
        data &&
        Array.isArray(data.candles) &&
        data.candles.length > 0 &&
        currentAssetKey === requestedKey &&
        currentTf === requestedTf
      ) {
        const merged = mergeCandlesLists(data.candles, chartCandles);
        const addedCount = merged.length - prevCount;
        if (addedCount > 0) {
          let nextRange = null;
          if (prevRange) {
            // Si el usuario dio clic al botón, desplazar un poco hacia el pasado para que vea de inmediato las velas nuevas
            const extraShift = isAutoScroll ? 0 : -Math.min(80, addedCount);
            nextRange = {
              from: prevRange.from + addedCount + extraShift,
              to: prevRange.to + addedCount + extraShift
            };
          }
          renderCandlesIntoChart(merged, requestedTf, true, nextRange);
        } else {
          hasMoreHistory = false;
        }
        if (data.has_more === false) {
          hasMoreHistory = false;
        }
      } else if (data && Array.isArray(data.candles) && data.candles.length === 0) {
        hasMoreHistory = false;
      }
    } catch (_) {}

    isLoadingOlder = false;
    if (btnHist) {
      btnHist.disabled = false;
      btnHist.textContent = hasMoreHistory ? "⏮ +Historial" : "⏮ Inicio";
    }
  }

  async function loadChartCandles(tf, silentUpdate) {
    if (!candleSeries) return;
    const inst = getActiveInst();
    const requestedKey = currentAssetKey;
    const statusEl = document.getElementById("cpChartStatus");
    if (!silentUpdate && statusEl) statusEl.textContent = `(Cargando ${inst.shortTitle} ${tf}...)`;

    // 1. Renderizar de inmediato desde caché pre-sincronizado solo si aún no hay velas cargadas
    const cached = getCachedCandlesForTf(requestedKey, tf);
    if (cached.length > 10 && !chartCandles.length) {
      renderCandlesIntoChart(cached, tf, silentUpdate);
      if (statusEl) {
        statusEl.textContent = `(Mostrando caché ${inst.shortTitle} ${tf} · conectando con OANDA…)`;
        statusEl.style.color = "#ffca28";
      }
    }

    // 2. Actualizar en vivo desde el proxy seguro del servidor (/api/oanda)
    //    Carga inicial: 300 velas; refresh cada 15s: 120 velas fusionadas sin borrar historial antiguo.
    try {
      const reqCount = (silentUpdate && chartCandles.length > 120) ? 120 : 300;
      const data = await fetchOandaProxy(`action=candles&instrument=${encodeURIComponent(inst.raw)}&tf=${encodeURIComponent(tf)}&count=${reqCount}`);
      if (data && Array.isArray(data.candles) && data.candles.length > 10 && currentAssetKey === requestedKey && currentTf === tf) {
        const src = (data.source === "yahoo" || data.fallback) ? "yahoo" : "oanda";
        window.__MARO_LAST_CANDLES_SOURCE = src;
        if (silentUpdate && chartCandles.length > 0) {
          const prevRange = tvChart ? tvChart.timeScale().getVisibleLogicalRange() : null;
          const merged = mergeCandlesLists(chartCandles, data.candles);
          renderCandlesIntoChart(merged, tf, true, prevRange);
        } else {
          renderCandlesIntoChart(data.candles, tf, silentUpdate);
        }
        if (src === "yahoo" && statusEl) {
          statusEl.textContent = `⚠ Velas en vivo: Yahoo Finance (alternativa; OANDA sin autorización) · ${inst.shortTitle} ${tf}`;
          statusEl.style.color = "#ffca28";
        }
        return;
      }
    } catch (e) {}

    if (currentAssetKey === requestedKey && !chartCandles.length) {
      const retryCached = getCachedCandlesForTf(requestedKey, tf);
      if (retryCached.length > 10) {
        renderCandlesIntoChart(retryCached, tf, silentUpdate);
      }
    }

    // Sin velas en vivo (OANDA caido o token vencido): avisar en el grafico y usar cache si existe.
    if (currentAssetKey === requestedKey && statusEl) {
      const errCode = window.__MARO_LAST_OANDA_ERR || 0;
      if (errCode !== 0 || !chartCandles.length) {
        const motivo = (errCode === 401 || errCode === 403)
          ? "OANDA sin autorización (token vencido o revocado)"
          : (errCode === 503 ? "OANDA no configurado en el servidor"
            : (errCode === -1 ? "sin conexión con OANDA" : "OANDA no responde"));
        if (chartCandles.length) {
          statusEl.textContent = `⚠ ${motivo} · mostrando última caché`;
        } else {
          statusEl.textContent = `⚠ No se pudo cargar el gráfico: ${motivo}`;
        }
        statusEl.style.color = "#ffca28";
      }
    }
  }

  function toggleChartExpanded(forceState) {
    const panel = document.getElementById("gbpCopilotMaster");
    const btn = document.getElementById("btnExpandChart");
    const btnFloat = document.getElementById("btnExpandChartFloat");
    if (!panel) return;
    isChartExpanded = (typeof forceState === "boolean") ? forceState : !isChartExpanded;
    panel.classList.toggle("cp-expanded", isChartExpanded);
    document.body.classList.toggle("cp-chart-expanded", isChartExpanded);
    document.body.style.overflow = isChartExpanded ? "hidden" : "";
    if (btn) {
      btn.textContent = isChartExpanded ? "✕ Salir Pantalla Completa" : "⛶ Pantalla Completa";
      btn.classList.toggle("expand-active", isChartExpanded);
      btn.title = isChartExpanded ? "Salir de pantalla completa (ESC)" : "Expandir gráfico a pantalla completa manteniendo visible la IA";
    }
    if (btnFloat) {
      btnFloat.textContent = isChartExpanded ? "✕ Salir Pantalla Completa (ESC)" : "⛶ Pantalla Completa";
    }
    [20, 90, 220].forEach(ms => setTimeout(() => {
      if (_syncCanvasSizeFn) _syncCanvasSizeFn();
      requestAnimationFrame(drawSmcOverlay);
    }, ms));
  }

  // --- ANIMACIÓN DEL ORBE 3D ---
  function initOrbAnimation() {
    const canvas = document.getElementById("cpOrbCanvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    let angle = 0;

    function draw() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const cx = canvas.width / 2;
      const cy = canvas.height / 2;
      const baseR = 76;
      angle += 0.03;

      let pulse = Math.sin(angle * 2) * 5;
      let c1 = "#00f0ff", c2 = "#7000ff", glow = "rgba(0, 240, 255, 0.35)";

      if (orbState === "listening") {
        pulse = Math.sin(angle * 6) * 14;
        c1 = "#00ff88"; c2 = "#00d0ff"; glow = "rgba(0, 255, 136, 0.55)";
      } else if (orbState === "thinking") {
        pulse = Math.sin(angle * 8) * 10;
        c1 = "#a855f7"; c2 = "#ec4899"; glow = "rgba(168, 85, 247, 0.6)";
      } else if (orbState === "speaking") {
        pulse = Math.sin(angle * 5) * 16 + (Math.random() * 5);
        c1 = "#38bdf8"; c2 = "#818cf8"; glow = "rgba(56, 189, 248, 0.65)";
      }

      const r = baseR + pulse;
      const gGlow = ctx.createRadialGradient(cx, cy, r * 0.35, cx, cy, r * 1.6);
      gGlow.addColorStop(0, glow);
      gGlow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = gGlow;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.6, 0, Math.PI * 2);
      ctx.fill();

      const grad = ctx.createRadialGradient(
        cx - r * 0.3 * Math.cos(angle),
        cy - r * 0.3 * Math.sin(angle),
        r * 0.1, cx, cy, r
      );
      grad.addColorStop(0, "#ffffff");
      grad.addColorStop(0.35, c1);
      grad.addColorStop(0.85, c2);
      grad.addColorStop(1, "#050a18");

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.lineWidth = 2;
      ctx.strokeStyle = c1;
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * 1.25, r * 0.4, angle * 0.8, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = c2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * 1.25, r * 0.4, -angle * 0.8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1.0;

      requestAnimationFrame(draw);
    }
    draw();
  }

  function setOrbState(st, label) {
    orbState = st;
    const inst = getActiveInst();
    const texto = label || (
      st === "idle" ? `● Analista IA ${inst.shortTitle} Lista` :
      st === "listening" ? "🎙️ Escuchando tu voz..." :
      st === "thinking" ? `⚡ Analizando ${inst.shortTitle}...` :
      "🔊 Narrando informe..."
    );
    const pill = document.getElementById("cpStatusPill");
    if (pill) {
      pill.className = "cp-status-pill " + st;
      pill.textContent = texto;
    }
    // En la interfaz de Aura el estado se refleja en la cabecera y el personaje.
    if (st === "thinking" || st === "listening") {
      auraSetStatus(texto.replace(/^[^\w]+/, "").trim());
    }
    if (st !== "speaking") auraEstado(st);
  }

  function calcCandleTrend(candles) {
    if (!candles || !candles.length) return { trend: "NEUTRAL ⚪", is_bull: true, high: 0, low: 0 };
    const closes = candles.map(c => parseFloat(c.mid.c));
    const highs  = candles.map(c => parseFloat(c.mid.h));
    const lows   = candles.map(c => parseFloat(c.mid.l));
    const k = 2 / (Math.min(20, closes.length) + 1);
    let ema = closes[0];
    for (let i = 1; i < closes.length; i++) ema = closes[i] * k + ema * (1 - k);
    const isBull = closes[closes.length - 1] >= ema;
    return {
      trend: isBull ? "ALCISTA 🟢" : "BAJISTA 🔴",
      is_bull: isBull,
      high: Math.max(...highs),
      low: Math.min(...lows)
    };
  }

  function notifyAssetUpdated(assetKey, asset) {
    if (!asset) return;
    liveAssetsMap[assetKey] = asset;
    if (window.RADAR_LIVE_DATA && Array.isArray(window.RADAR_LIVE_DATA.assets)) {
      const prefix = assetKey.split("/")[0];
      const idx = window.RADAR_LIVE_DATA.assets.findIndex(a => a.symbol && a.symbol.includes(prefix));
      if (idx >= 0) window.RADAR_LIVE_DATA.assets[idx] = asset;
    }
    try {
      window.dispatchEvent(new CustomEvent("radar:asset-updated", {
        detail: { assetKey, asset, syncedAt: new Date().toISOString() }
      }));
    } catch (_) {}
  }

  function mostrarAvisoOanda() {
    const err = window.__MARO_LAST_OANDA_ERR || 0;
    const csrc = window.__MARO_LAST_CANDLES_SOURCE || "";
    const lb = document.getElementById('liveBadge');
    if (lb) {
      if (err) {
        lb.classList.remove('live');
        lb.style.borderColor = 'rgba(255,202,40,.6)';
        lb.innerHTML = csrc === "yahoo"
          ? '<span class="pulse-dot" style="background:#ffca28"></span> Velas Yahoo · OANDA caído'
          : '<span class="pulse-dot" style="background:#ffca28"></span> OANDA sin conexión';
      } else {
        lb.classList.add('live');
        lb.style.borderColor = '';
        lb.innerHTML = '<span class="pulse-dot"></span> Flujo en Vivo';
      }
    }
    let el = document.getElementById("maroOandaAlert");
    if (!err) {
      if (el) el.remove();
      return;
    }
    const motivo = (err === 401 || err === 403)
      ? "OANDA rechazó las credenciales (token vencido o revocado)"
      : (err === 503 ? "OANDA no está configurado en el servidor" : "sin conexión con OANDA");
    const msg = csrc === "yahoo"
      ? "⚠ OANDA sin autorización (token vencido o revocado): order book y sentimiento no disponibles. Precio y velas del gráfico: Yahoo Finance (alternativa en vivo; oro = COMEX ajustado a spot)."
      : "⚠ Datos de mercado: " + motivo + ". Se muestra la última caché disponible; el gráfico en vivo no puede actualizarse.";
    if (!el) {
      el = document.createElement("div");
      el.id = "maroOandaAlert";
      el.style.cssText = "margin:0 0 14px;padding:11px 15px;border:1px solid rgba(255,202,40,.55);background:rgba(255,202,40,.10);color:#ffe082;border-radius:12px;font-size:12.5px;line-height:1.5;";
      const grid = document.getElementById("publicRadarGrid");
      if (grid && grid.parentNode) grid.parentNode.insertBefore(el, grid);
      else {
        const wrap = document.querySelector(".public-radar-wrapper") || document.body;
        wrap.prepend(el);
      }
    }
    el.textContent = msg;
  }

  async function fetchDirectAssetFlow(assetKey) {
    const inst = INSTRUMENTS[assetKey] || INSTRUMENTS["GBP/USD"];
    // 1. Proxy seguro del servidor (/api/oanda — usa 95 velas H1 unificadas con Python)
    const proxyRes = await fetchOandaProxy(`action=flow&instrument=${encodeURIComponent(inst.raw)}`);
    if (proxyRes && proxyRes.asset && proxyRes.asset.price) {
      return proxyRes.asset;
    }

    // 2. Fallback para hosting estático (GitHub Pages): recargar radar_data_cache.json actualizado cada 5 min
    const cacheRes = await fetchJsonFromCandidates([
      "radar_data_cache.json?v=" + Date.now(),
      "../radar_data_cache.json?v=" + Date.now()
    ]);
    if (cacheRes.ok && cacheRes.data && Array.isArray(cacheRes.data.assets)) {
      window.RADAR_LIVE_DATA = cacheRes.data;
      cacheRes.data.assets.forEach(a => {
        if (a.symbol && a.symbol.includes("GBP")) liveAssetsMap["GBP/USD"] = a;
        if (a.symbol && a.symbol.includes("XAU")) liveAssetsMap["XAU/USD"] = a;
        if (a.symbol && a.symbol.includes("AUD")) liveAssetsMap["AUD/USD"] = a;
      });
      return liveAssetsMap[assetKey] || null;
    }
    return null;
  }

  async function refreshSingleAssetFlow(assetKey) {
    try {
      const direct = await fetchDirectAssetFlow(assetKey);
      if (direct && direct.price) {
        notifyAssetUpdated(assetKey, direct);
        if (currentAssetKey === assetKey) {
          renderCopilotTelemetry(direct);
          requestAnimationFrame(drawSmcOverlay);
        }
        return direct;
      }
    } catch (e) {}

    const fallback = getAssetData(assetKey);
    if (fallback && currentAssetKey === assetKey) {
      renderCopilotTelemetry(fallback);
      requestAnimationFrame(drawSmcOverlay);
    }
    return fallback;
  }

  async function refreshAllAssetsTelemetry() {
    // 1. Sembrar desde window.RADAR_LIVE_DATA o window.STATIC_DASHBOARD_DATA.radar
    const sourceAssets = getRadarSourceAssets();
    if (sourceAssets.length) {
      sourceAssets.forEach(a => {
        if (a.symbol && a.symbol.includes("GBP") && !liveAssetsMap["GBP/USD"]) liveAssetsMap["GBP/USD"] = a;
        if (a.symbol && a.symbol.includes("XAU") && !liveAssetsMap["XAU/USD"]) liveAssetsMap["XAU/USD"] = a;
        if (a.symbol && a.symbol.includes("AUD") && !liveAssetsMap["AUD/USD"]) liveAssetsMap["AUD/USD"] = a;
      });
      const cur = getAssetData(currentAssetKey);
      if (cur) renderCopilotTelemetry(cur);
    }

    // 2. Actualizar el activo seleccionado en vivo y rotar 1 secundario para mantener sincronizadas todas las tarjetas
    await refreshSingleAssetFlow(currentAssetKey);
    const others = ASSET_KEYS.filter(k => k !== currentAssetKey);
    if (others.length && _oandaProxyBase !== "") {
      const nextKey = others[_bgRotateIdx % others.length];
      _bgRotateIdx++;
      await refreshSingleAssetFlow(nextKey);
    }
    mostrarAvisoOanda();
  }

  function renderCopilotTelemetry(d) {
    if (!d) return;
    const inst = getActiveInst();
    const setTxt = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };

    const priceFmt = inst.key === "XAU/USD" ? `$${Number(d.price).toFixed(2)}` : Number(d.price).toFixed(5);
    setTxt("cpPricePill", `${inst.shortTitle}: ${priceFmt}`);
    setTxt("cpSpreadPill", `Spread: ${d.spread_pips} pips`);
    setTxt("cpBiasDesc", d.bias_desc || "MERCADO EN RANGO");
    setTxt("cpBiasTag", d.bias === "BULLISH" ? "COMPRA 🟢" : (d.bias === "BEARISH" ? "VENTA 🔴" : "NEUTRAL ⚪"));
    setTxt("cpProbTxt", `Probabilidad: ${d.prob_buy}% Compra / ${d.prob_sell}% Venta`);

    const rs = d.retail_sentiment || {};
    const barL = document.getElementById("cpBarLong");
    const barS = document.getElementById("cpBarShort");
    if (barL) barL.style.width = (rs.long_pct || 50) + "%";
    if (barS) barS.style.width = (rs.short_pct || 50) + "%";
    setTxt("cpLongPct", `🟢 Compras: ${rs.long_pct || 50}%`);
    setTxt("cpShortPct", `🔴 Ventas: ${rs.short_pct || 50}%`);
    setTxt("cpTrappedTxt", `⚠️ Compras en pérdida: ${rs.longs_in_loss || 0}% | Ventas en pérdida: ${rs.shorts_in_loss || 0}%`);
    setTxt("cpContrarianTag", (rs.long_pct || 50) > 55 ? "CONTRARIAN VENTA" : ((rs.short_pct || 50) > 55 ? "CONTRARIAN COMPRA" : "EQUILIBRIO"));

    const ob = d.order_book || {};
    setTxt("cpObRatio", `${ob.order_long_pct || 50}% C / ${ob.order_short_pct || 50}% V`);
    const bsl0 = ob.top_bsl && ob.top_bsl[0];
    const ssl0 = ob.top_ssl && ob.top_ssl[0];
    const dBox = inst.boxDecimals;
    setTxt("cpBslTarget", bsl0 ? `🎯 BSL: ${bsl0.price.toFixed(dBox)} (${bsl0.dist_pips}p)` : `🎯 BSL: ${Number(ob.bsl_target || 0).toFixed(dBox)}`);
    setTxt("cpSslTarget", ssl0 ? `🎯 SSL: ${ssl0.price.toFixed(dBox)} (${ssl0.dist_pips}p)` : `🎯 SSL: ${Number(ob.ssl_target || 0).toFixed(dBox)}`);

    const smc = d.technical_smc || {};
    setTxt("cpZoneTxt", `Zona SMC: ${smc.zone || "--"}`);
    if (smc.h1_low && smc.h1_high) {
      setTxt("cpH1EqTxt", `Rango H1: ${Number(smc.h1_low).toFixed(inst.digits)} - ${Number(smc.h1_high).toFixed(inst.digits)}`);
    }

    const paintTf = (id, name, val) => {
      const el = document.getElementById(id);
      if (!el) return;
      const bull = String(val || "ALCISTA").includes("ALCISTA") || String(val).includes("🟢");
      el.className = "cp-tf-badge " + (bull ? "bull" : "bear");
      el.textContent = `${name} ${bull ? "🟢" : "🔴"}`;
    };
    paintTf("cpTfH4", "H4", smc.trend_h4);
    paintTf("cpTfH1", "H1", smc.trend_h1);
    paintTf("cpTfM30", "M30", smc.trend_m30 || smc.trend_h1);
    paintTf("cpTfM15", "M15", smc.trend_m15);
    paintTf("cpTfM5", "M5", smc.trend_m5 || smc.trend_m15);
  }

  // --- GENERADOR DE RESPUESTA LOCAL INTELIGENTE PARA CUALQUIERA DE LOS 3 ACTIVOS ---
  function buildLocalSmartResponse(question, d) {
    const inst = getActiveInst();
    if (!d) return `Sincronizando el flujo institucional del libro de órdenes para ${inst.spokenName}.`;
    const q = (question || "").toLowerCase();
    const rs = d.retail_sentiment || {};
    const ob = d.order_book || {};
    const smc = d.technical_smc || {};
    const clean = s => String(s || "").replace(/[🟢🔴⚪]/g, "").trim();
    const dBox = inst.boxDecimals;

    const bullObs = (smcAnalysis.orderBlocks || []).filter(o => o.type === "BULL");
    const bearObs = (smcAnalysis.orderBlocks || []).filter(o => o.type === "BEAR");
    const obSummary = `En el gráfico de ${currentTf} de ${inst.spokenName} se observa ${bullObs.length ? 'un Order Block alcista de demanda entre ' + bullObs[bullObs.length - 1].bot.toFixed(dBox) + ' y ' + bullObs[bullObs.length - 1].top.toFixed(dBox) : 'demanda estructural en ' + Number(smcAnalysis.sslSwing || d.price).toFixed(dBox)}, y ${bearObs.length ? 'un Order Block bajista de oferta entre ' + bearObs[bearObs.length - 1].bot.toFixed(dBox) + ' y ' + bearObs[bearObs.length - 1].top.toFixed(dBox) : 'oferta en ' + Number(smcAnalysis.bslSwing || d.price).toFixed(dBox)}.`;

    const bslList = (ob.top_bsl || []).map(b => `${b.price.toFixed(dBox)} a ${b.dist_pips} pips`).join(", ");
    const sslList = (ob.top_ssl || []).map(b => `${b.price.toFixed(dBox)} a ${b.dist_pips} pips`).join(", ");

    if (q.includes("order block") || q.includes("ob") || q.includes("dibujad")) {
      return `Analizando los niveles institucionales dibujados en el gráfico de ${currentTf} para ${inst.spokenName}: ${obSummary} La liquidez estructural BSL se ubica en ${Number(smcAnalysis.bslSwing || ob.bsl_target).toFixed(dBox)} y la SSL abajo en ${Number(smcAnalysis.sslSwing || ob.ssl_target).toFixed(dBox)}, mientras las piscinas del libro de órdenes apuntan a ${bslList || ob.bsl_target} por arriba y ${sslList || ob.ssl_target} por abajo.`;
    }
    if (q.includes("libro") || q.includes("contrato")) {
      return `En el libro de posiciones institucional para ${inst.spokenName} se registra un ${rs.long_pct}% de contratos en compra frente a un ${rs.short_pct}% en venta, con un ${rs.longs_in_loss}% de compradores atrapados en pérdida. En el libro de órdenes pendientes hay ${ob.order_long_pct}% de órdenes compradoras y ${ob.order_short_pct}% vendedoras, con piscinas de Buy Stops en ${bslList || ob.bsl_target} y Sell Stops abajo en ${sslList || ob.ssl_target}.`;
    }
    if (q.includes("tendencia") || q.includes("h4") || q.includes("m5") || q.includes("temporal")) {
      return `El barrido multitemporal de ${inst.spokenName} desde H4 hasta M5 muestra la siguiente alineación: H4 ${clean(smc.trend_h4)}, H1 ${clean(smc.trend_h1)}, M30 ${clean(smc.trend_m30 || smc.trend_h1)}, M15 ${clean(smc.trend_m15)} y M5 ${clean(smc.trend_m5 || smc.trend_m15)}. Actualmente el precio de ${d.price.toFixed(inst.digits)} opera en zona ${clean(smc.zone)} con equilibrio del 50 por ciento en ${Number(smcAnalysis.eqMid || d.price).toFixed(dBox)}.`;
    }
    return `Informe situacional del Radar para ${inst.spokenName} cotizando en ${d.price.toFixed(inst.digits)}. El modelo cuantitativo marca ${d.bias_desc} con ${d.prob_buy}% de probabilidad de compra y ${d.prob_sell}% de venta en zona ${clean(smc.zone)}. ${obSummary} En el posicionamiento de contratos el ${rs.long_pct}% de participantes minoristas están comprados y los objetivos de liquidez apuntan a BSL en ${Number(ob.bsl_target || 0).toFixed(dBox)} y SSL en ${Number(ob.ssl_target || 0).toFixed(dBox)}.`;
  }

  // --- SELECCIÓN ESTRICTA DE VOZ FEMENINA EN ESPAÑOL ---
  function pickSpanishFemaleVoice() {
    if (!("speechSynthesis" in window)) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    const esVoices = voices.filter(v => v.lang && v.lang.toLowerCase().startsWith("es"));
    if (!esVoices.length) return null;

    const malePatterns = /jorge|raul|raúl|pablo|alvaro|álvaro|diego|tomas|tomás|emilio|gerardo|lorenzo|andres|andrés|carlos|juan|miguel|pedro|male|hombre/i;
    const femalePriority = /dalia|sabina|helena|paulina|paloma|elvira|laura|lucia|lucía|monica|mónica|mia|mía|francisca|salome|salomé|camila|elena|sofia|sofía|valeria|catalina|belen|belén|female|mujer/i;

    const nonMale = esVoices.filter(v => !malePatterns.test(v.name));
    const naturalFemale = nonMale.find(v => femalePriority.test(v.name) && /natural|online|neural/i.test(v.name));
    if (naturalFemale) return naturalFemale;

    const explicitFemale = nonMale.find(v => femalePriority.test(v.name));
    if (explicitFemale) return explicitFemale;

    const googleEs = nonMale.find(v => /google/i.test(v.name));
    if (googleEs) return googleEs;

    return nonMale[0] || esVoices[0];
  }

  function speakWithBrowserTTS(rawText) {
    const text = sanitizeInstitutionalText(rawText);
    if (!("speechSynthesis" in window)) {
      setOrbState("idle");
      return;
    }
    window.speechSynthesis.cancel();

    function launchUtterance() {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "es-MX";
      utter.rate = 1.03;
      utter.pitch = 1.08;

      const femVoice = pickSpanishFemaleVoice();
      if (femVoice) utter.voice = femVoice;

      utter.onstart = () => setOrbState("speaking");
      utter.onend   = () => setOrbState("idle");
      utter.onerror = () => setOrbState("idle");
      window.speechSynthesis.speak(utter);
    }

    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) {
      window.speechSynthesis.onvoiceschanged = () => {
        window.speechSynthesis.onvoiceschanged = null;
        launchUtterance();
      };
      setTimeout(launchUtterance, 250);
    } else {
      launchUtterance();
    }
  }

  // Detectar si el usuario mencionó un activo específico en su pregunta ("oro", "xau", "aud", "australiano", "libra", "gbp")
  function detectMentionedAsset(questionText) {
    const q = String(questionText || "").toLowerCase();
    if (/\b(oro|xau|xauusd|gold)\b/.test(q)) return "XAU/USD";
    if (/\b(aud|audusd|australiano)\b/.test(q)) return "AUD/USD";
    if (/\b(gbp|gbpusd|libra)\b/.test(q)) return "GBP/USD";
    return null;
  }

  /** Pinta una respuesta del agente en el chat de Aura. */
  function renderAuraAnswer(out) {
    const texto = sanitizeInstitutionalText(out.text || "");
    let html = auraMd(texto);
    if (out.tools && out.tools.length) {
      const n = out.tools.length;
      html +=
        '<details class="tools"><summary>🛠 ' + n + " consulta" + (n > 1 ? "s" : "") + "</summary>" +
        out.tools
          .map(
            (t) =>
              '<div class="tool-row"><span>' + auraEsc(t.name) + "</span><span>" +
              auraEsc(t.resumen || "") + " · " + (t.ms || 0) + "ms</span></div>"
          )
          .join("") +
        "</details>";
    }
    if (cpfBot && out.text) {
      try {
        localStorage.setItem(
          "MARO_BOT_EXPERT_LAST_" + cpfBot,
          JSON.stringify({ at: new Date().toISOString(), model: out.model || "", text: out.text })
        );
      } catch (_) {}
      html += '<div class="bot-report-meta">Informe experto guardado en este navegador \u00b7 ' + auraEsc(botExpertNombre(cpfBot)) + "</div>";
    }
    auraAppend("bot", html);
    auraScroll();

    const seg = out.ms ? (out.ms / 1000).toFixed(1) + "s" : "ok";
    auraSetStatus(
      String(out.model || "").replace(/^gemini-/, "") + " · " + seg + (out.degraded ? " · alterno" : "")
    );
    setOrbState("idle");
    auraHablar(texto);

    const wrap = document.getElementById("cpFloatAgent");
    if (wrap && !cpfAbierto) wrap.classList.add("cpf-news");
  }


  /* ---------- Aura como VOZ del centinela: respuestas con datos reales ---------- */
  async function respuestaCentinela(pregunta) {
    const q = String(pregunta || "").toLowerCase();
    let est = null;
    try { est = (await (await fetch("/api/centinela", { cache: "no-store" })).json()).estado; } catch (_) {}
    if (!est) return null;

    const spread = est.spread || {};
    const gbp = spread.GBPUSD || {}; const oro = spread.XAUUSD || {};
    const cons = est.ultimoConsenso;
    const acciones = est.acciones || [];

    if (/por qu[eé] no (entr|se ejecut)|no entr[oó]|por qu[eé] no oper|bloque/.test(q)) {
      const partes = [];
      if (est.ventanaBloqueo) partes.push(`ventana de *${est.ventanaBloqueo}* (sin operar en ese horario)`);
      if (cons && cons.fuerza < (est.umbralAgentes || 60)) partes.push(`consenso de agentes en *${cons.fuerza}% ${cons.dir}* (mínimo ${est.umbralAgentes}%)`);
      const ult = acciones.filter((a) => a.origen === "regla" || a.origen === "IA").slice(0, 1)[0];
      if (ult) partes.push(`última acción: *${ult.accion}* — ${ult.motivo}`);
      const motivo = partes.length ? partes.join("; ") : "no hubo señal válida (cruce EMA + tendencia H1 no coincidieron)";
      return `No entró porque: ${motivo}.`;
    }

    if (/estado|resumen|c[oó]mo va/.test(q)) {
      return [
        `Centinela *${est.activo ? "ACTIVO" : "APAGADO"}* · IA ${est.iaActiva ? "encendida" : "apagada"} · lote ${est.lote}.`,
        `Spread: GBP ${gbp.mediana ?? "?"} pts (límite ${gbp.limite ?? "?"}) · Oro ${oro.mediana ?? "?"} pts (límite ${oro.limite ?? "?"}).`,
        est.ventanaBloqueo ? `Ahora mismo hay ventana activa: *${est.ventanaBloqueo}*.` : "Sin ventanas de bloqueo ahora.",
        cons ? `Último consenso: *${cons.fuerza}% ${cons.dir}* (umbral ${est.umbralAgentes}%).` : "Aún sin señales evaluadas con el filtro actual."
      ].join("\n");
    }

    if (/(ajust|revis|sugerenc)/.test(q)) {
      const rev = acciones.filter((a) => a.accion === "revision").slice(0, 3);
      if (!rev.length) return "No hay revisiones pendientes: ninguna operación se ha cerrado desde que el motor opera con datos del broker.";
      return "Últimas revisiones:\n" + rev.map((r) => `• ${r.motivo}`).join("\n");
    }

    if (/^(pausa|pausar|det[eé]n|detener)/.test(q.trim())) {
      await fetch("/api/centinela", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ activo: false }) });
      return "Motor *pausado*. El centinela sigue vigilando el riesgo, pero no abrirá operaciones.";
    }
    if (/^(reanuda|activar|arranca|encender)/.test(q.trim())) {
      await fetch("/api/centinela", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ activo: true }) });
      return "Motor *reactivado*. Volverá a evaluar señales en el próximo ciclo (~30 s).";
    }
    return null;
  }

  async function askCopilotAI(questionText) {
    const pregunta = String(questionText || "").trim();
    if (!pregunta) return;

    // Si menciona otro activo en su pregunta, cambiar automáticamente a ese activo
    const mentioned = detectMentionedAsset(pregunta);
    if (mentioned && mentioned !== currentAssetKey) {
      selectActiveAsset(mentioned, false);
    }

    auraAbrir(true);
    auraCtx();
    setOrbState("thinking");
    auraAppend("user", "<p>" + auraEsc(pregunta) + "</p>");
    auraScroll();
    auraSetStatus("consultando…");

    const typing = auraTyping("analizando el mercado");
    const t0 = Date.now();
    const timer = setInterval(() => {
      const s = typing && typing.querySelector("span");
      if (s) s.textContent = "analizando… " + Math.round((Date.now() - t0) / 1000) + "s";
    }, 1000);

    let d = getAssetData(currentAssetKey);
    if (!d) {
      d = (await refreshSingleAssetFlow(currentAssetKey)) || {};
    }

    // 0. Respuestas deterministas del centinela (con datos reales, sin inventar)
    //    No aplican cuando hay un bot experto seleccionado.
    if (!cpfBot) {
      try {
        const directa = await respuestaCentinela(pregunta);
        if (directa) {
          clearInterval(timer);
          if (typing) typing.remove();
          auraAppend("bot", "<p>" + auraMd(directa) + "</p>");
          auraScroll();
          auraSetStatus("centinela");
          return;
        }
      } catch (_) {}
    }

    // 1a. Agente experto de un bot concreto (sin respaldo genérico para no inventar)
    if (cpfBot) {
      try {
        const agentOut = await askRadarAgent(pregunta);
        if (agentOut && agentOut.text) {
          clearInterval(timer);
          if (typing) typing.remove();
          renderAuraAnswer(agentOut);
          return;
        }
      } catch (_) {}
      clearInterval(timer);
      if (typing) typing.remove();
      auraAppend(
        "bot",
        "<p><strong>No pude consultar al experto de " + auraEsc(botExpertNombre(cpfBot)) + ".</strong></p>" +
          "<p>Revisa la conexi\u00f3n con el agente o reintenta en unos segundos.</p>",
        { err: true }
      );
      auraScroll();
      auraSetStatus("sin respuesta");
      setOrbState("idle");
      return;
    }

    // 1. Agente con herramientas: bitacora + mercado + cuenta + riesgo
    try {
      const agentOut = await askRadarAgent(pregunta);
      if (agentOut && agentOut.text) {
        clearInterval(timer);
        if (typing) typing.remove();
        renderAuraAnswer(agentOut);
        return;
      }
    } catch (e) {
      /* cae al respaldo */
    }

    clearInterval(timer);
    if (typing) typing.remove();

    // 2. Respaldo: proxy del servidor con un prompt compacto
    let answerText = null;
    try {
      const rs = d.retail_sentiment || {};
      const ob = d.order_book || {};
      const smc = d.technical_smc || {};
      const inst = getActiveInst();
      const promptRespaldo =
        "Eres la analista institucional senior de " + inst.title + ". Responde en espanol, maximo 3 frases, sin markdown.\n" +
        "Precio: " + d.price + " | Spread: " + d.spread_pips + " pips | Sesgo: " + d.bias_desc +
        " (compra " + d.prob_buy + "% / venta " + d.prob_sell + "%)\n" +
        "Contratos: compradores " + rs.long_pct + "% vs vendedores " + rs.short_pct + "%\n" +
        "Libro: compra " + ob.order_long_pct + "% / venta " + ob.order_short_pct +
        "% | BSL " + (ob.bsl_target || "-") + " | SSL " + (ob.ssl_target || "-") + "\n" +
        "Tendencias: H4 " + smc.trend_h4 + ", H1 " + smc.trend_h1 + ", M15 " + smc.trend_m15 + ", M5 " + smc.trend_m5 + "\n" +
        'PREGUNTA: "' + pregunta + '"';
      const proxyAi = await fetchCopilotProxy(promptRespaldo);
      if (proxyAi && proxyAi.text) answerText = sanitizeInstitutionalText(proxyAi.text);
    } catch (e) {
      /* siguiente respaldo */
    }

    if (!answerText) {
      answerText = sanitizeInstitutionalText(buildLocalSmartResponse(pregunta, d));
    }

    renderAuraAnswer({ text: answerText, model: "respaldo", tools: [], ms: Date.now() - t0 });
  }

  function buildQuickQuestion(code) {
    const inst = getActiveInst();
    if (code === "REPORT") return `Dame el informe situacional completo del Radar para ${inst.shortTitle} con Order Blocks y liquidez.`;
    if (code === "OB_LIQ") return `Analiza los Order Blocks activos y las piscinas BSL y SSL dibujadas en el gráfico de ${inst.shortTitle}.`;
    if (code === "CONTRACTS") return `Analiza el libro de órdenes y el número de contratos de compra y venta para ${inst.shortTitle}.`;
    if (code === "TRENDS") return `Analiza la alineación de tendencia desde H4 hasta M5 en ${inst.shortTitle}.`;
    if (code === "SETUP") return `¿Recomiendas comprar o vender ${inst.shortTitle} ahora mismo según los Order Blocks y el flujo institucional?`;
    return code;
  }

  function bindCopilotEvents() {
    // 0. Cuando radar/index.html termina de cargar radar_data_cache.json, sembrar de inmediato el Copilot y el gráfico
    window.addEventListener("radar:data-loaded", () => {
      const sourceAssets = getRadarSourceAssets();
      sourceAssets.forEach(a => {
        if (a.symbol && a.symbol.includes("GBP") && !liveAssetsMap["GBP/USD"]) liveAssetsMap["GBP/USD"] = a;
        if (a.symbol && a.symbol.includes("XAU") && !liveAssetsMap["XAU/USD"]) liveAssetsMap["XAU/USD"] = a;
        if (a.symbol && a.symbol.includes("AUD") && !liveAssetsMap["AUD/USD"]) liveAssetsMap["AUD/USD"] = a;
      });
      const cur = getAssetData(currentAssetKey);
      if (cur) renderCopilotTelemetry(cur);
      if (!chartCandles.length) loadChartCandles(currentTf, false);
    });

    // 1. Selector desplegable de Activo en el Copilot (GBP/USD, XAU/USD, AUD/USD)
    const assetSelect = document.getElementById("cpAssetSelect");
    if (assetSelect) {
      assetSelect.value = currentAssetKey;
      assetSelect.addEventListener("change", () => {
        selectActiveAsset(assetSelect.value, false);
      });
    }

    // 1b. Desplegable de todos los indicadores y EMAs
    const indDropdown = document.getElementById("cpIndicatorsDropdown");
    const indBtn = document.getElementById("cpIndicatorsBtn");
    if (indDropdown && indBtn) {
      indBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        indDropdown.classList.toggle("open");
      });
      document.addEventListener("click", (e) => {
        if (!indDropdown.contains(e.target)) indDropdown.classList.remove("open");
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") indDropdown.classList.remove("open");
      });
    }

    // 2. Sincronizar con los botones de filtro del Radar ([data-radar-filter])
    document.querySelectorAll("[data-radar-filter]").forEach(btn => {
      btn.addEventListener("click", () => {
        const fVal = btn.getAttribute("data-radar-filter");
        if (fVal && (fVal.includes("GBP") || fVal.includes("XAU") || fVal.includes("AUD"))) {
          selectActiveAsset(fVal, false);
        }
      });
    });

    // 3. Sincronizar al hacer clic sobre cualquier tarjeta del Radar (.radar-card o .strip-card)
    document.addEventListener("click", e => {
      const card = e.target.closest(".radar-card, .strip-card");
      if (!card) return;
      const txt = card.textContent || "";
      if (txt.includes("XAU/USD") || txt.includes("Oro")) {
        selectActiveAsset("XAU/USD", false);
      } else if (txt.includes("AUD/USD") || txt.includes("Australiano")) {
        selectActiveAsset("AUD/USD", false);
      } else if (txt.includes("GBP/USD") || txt.includes("Libra")) {
        selectActiveAsset("GBP/USD", false);
      }
    });

    // 4. Combo Box de Temporalidad del Gráfico SMC
    const tfSelect = document.getElementById("cpTfSelect");
    if (tfSelect) {
      tfSelect.value = currentTf;
      tfSelect.addEventListener("change", () => {
        const nextTf = tfSelect.value;
        if (!nextTf || nextTf === currentTf) return;
        currentTf = nextTf;
        chartCandles = [];
        hasMoreHistory = true;
        isLoadingOlder = false;
        const btnHist = document.getElementById("btnLoadMoreHistory");
        if (btnHist) { btnHist.disabled = false; btnHist.textContent = "⏮ +Historial"; }
        loadChartCandles(currentTf, false);
      });
    }

    // 4b. Botones de Historial Profundo y Pantalla Expandida
    const btnHist = document.getElementById("btnLoadMoreHistory");
    if (btnHist) {
      btnHist.addEventListener("click", () => loadOlderCandles(false));
    }
    const btnLatest = document.getElementById("btnScrollLatest");
    if (btnLatest) {
      btnLatest.addEventListener("click", () => {
        if (tvChart && chartCandles.length > 10) {
          tvChart.timeScale().setVisibleLogicalRange({
            from: Math.max(0, chartCandles.length - 110),
            to: chartCandles.length + 8
          });
          requestAnimationFrame(drawSmcOverlay);
        }
      });
    }
    const btnExpand = document.getElementById("btnExpandChart");
    if (btnExpand) {
      btnExpand.addEventListener("click", () => toggleChartExpanded());
    }
    const btnExpandFloat = document.getElementById("btnExpandChartFloat");
    if (btnExpandFloat) {
      btnExpandFloat.addEventListener("click", () => toggleChartExpanded());
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && isChartExpanded) {
        toggleChartExpanded(false);
      }
    });

    // 5. Interruptores de Capas SMC
    const bindToggle = (id, getter, setter) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.addEventListener("click", () => {
        setter(!getter());
        btn.classList.toggle("active", getter());
        if ((id === "btnToggleEMA" || id === "btnToggleIMB") && chartCandles.length) {
          const prevRange = tvChart ? tvChart.timeScale().getVisibleLogicalRange() : null;
          renderCandlesIntoChart(chartCandles, currentTf, true, prevRange);
        } else {
          if (id === "btnToggleRSI" || id === "btnToggleStoch" || id === "btnToggleDelta") {
            if (_syncCanvasSizeFn) _syncCanvasSizeFn();
          }
          requestAnimationFrame(drawSmcOverlay);
        }
      });
    };
    bindToggle("btnToggleOB",  () => showOB,  v => { showOB = v; });
    bindToggle("btnToggleLiq", () => showLiq, v => { showLiq = v; });
    bindToggle("btnToggleEQ",  () => showEQ,  v => { showEQ = v; });

    bindToggle("btnToggleEMA", () => showEMA, v => { showEMA = v; });
    bindToggle("btnToggleIMB", () => showIMB, v => { showIMB = v; });
    // Paneles visuales configurables: el botón del menú y la ✕ del panel
    // comparten el mismo estado persistido (localStorage).
    [
      ["btnToggleRSI", "rsi"],
      ["btnToggleStoch", "stoch"],
      ["btnToggleDelta", "delta"]
    ].forEach(([id, kind]) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.addEventListener("click", () => {
        setVisualIndicatorVisible(kind, !indUiState.show[kind]);
      });
    });

    // 6. Botones rápidos de voz (dinámicos para el activo seleccionado)
    document.querySelectorAll("[data-cp-q]").forEach(btn => {
      btn.addEventListener("click", () => {
        const qCode = btn.getAttribute("data-cp-q");
        askCopilotAI(buildQuickQuestion(qCode));
      });
    });

    // 7. Input de texto: lo gestiona el formulario del agente flotante (Aura).

    // 8. Narradora automática cada 2 min
    const btnAuto = document.getElementById("cpBtnAuto");
    if (btnAuto) {
      btnAuto.addEventListener("click", () => {
        if (autoTimer) {
          clearInterval(autoTimer);
          autoTimer = null;
          btnAuto.textContent = "⏱️ Narradora Auto: OFF";
          btnAuto.style.background = "rgba(255,255,255,0.04)";
        } else {
          btnAuto.textContent = "⏱️ Narradora Auto: CADA 2 MIN";
          btnAuto.style.background = "rgba(0,255,136,0.15)";
          askCopilotAI(buildQuickQuestion("REPORT"));
          autoTimer = setInterval(() => {
            if (orbState === "idle") {
              askCopilotAI(buildQuickQuestion("REPORT"));
            }
          }, 120000);
        }
      });
    }

    // 9. Micrófono: el dictado se escribe en el input de Aura y se envía a la IA
    const btnMic = document.getElementById("cpBtnMic");
    const inpMic = document.getElementById("cpTextInput");
    let ultimaFrase = "";

    if ("webkitSpeechRecognition" in window || "SpeechRecognition" in window) {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      recognition = new SR();
      recognition.lang = "es-MX";
      recognition.continuous = false;
      recognition.interimResults = true;

      recognition.onstart = () => {
        isListening = true;
        setOrbState("listening");
        auraSetStatus("🎙️ escuchando tu voz…");
        if (btnMic) btnMic.classList.add("recording");
      };

      recognition.onresult = e => {
        let t = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          t += e.results[i][0].transcript;
        }
        ultimaFrase = t;
        if (inpMic) inpMic.value = t;
      };

      recognition.onend = () => {
        isListening = false;
        if (btnMic) btnMic.classList.remove("recording");
        const finalQ = String(ultimaFrase || "").trim();
        ultimaFrase = "";
        if (finalQ.length > 2) {
          if (inpMic) inpMic.value = "";
          askCopilotAI(finalQ);
        } else {
          setOrbState("idle");
        }
      };

      recognition.onerror = () => {
        isListening = false;
        if (btnMic) btnMic.classList.remove("recording");
        setOrbState("idle");
      };
    }

    if (btnMic) {
      btnMic.addEventListener("click", () => {
        if (!recognition) {
          if (inpMic) inpMic.focus();
          return;
        }
        if (isListening) recognition.stop();
        else {
          ultimaFrase = "";
          auraAbrir(true);
          recognition.start();
        }
      });
    }

    // 10. Envío de Señal SMC + Captura del Gráfico a Telegram
    const btnSendTelegram = document.getElementById("btnSendTelegram");
    if (btnSendTelegram) {
      btnSendTelegram.addEventListener("click", () => {
        sendSignalToTelegram();
      });
    }
  }

  // ==================== ENVÍO DE SEÑALES SMC A TELEGRAM (VERCEL /api/telegram) ====================
  function escapeHtmlTg(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function computeLastEmas(candles) {
    if (!candles || candles.length < 2) return { ema12: null, ema26: null, atr: 0 };
    const kFast = 2 / 13, kSlow = 2 / 27;
    let eF = candles[0].close;
    let eS = candles[0].close;
    let trSum = 0;
    const atrWin = Math.min(14, candles.length - 1);
    for (let i = 1; i < candles.length; i++) {
      const c = candles[i];
      const p = candles[i - 1];
      eF = c.close * kFast + eF * (1 - kFast);
      eS = c.close * kSlow + eS * (1 - kSlow);
      if (i >= candles.length - atrWin) {
        const tr = Math.max(
          c.high - c.low,
          Math.abs(c.high - p.close),
          Math.abs(c.low - p.close)
        );
        trSum += tr;
      }
    }
    return {
      ema12: eF,
      ema26: eS,
      atr: atrWin > 0 ? trSum / atrWin : 0
    };
  }

  function buildTelegramSmcSignal() {
    const inst = getActiveInst();
    const digits = inst.digits || 5;
    const fmt = (v) => (typeof v === "number" && isFinite(v)) ? v.toFixed(digits) : "--";
    const radar = getActiveAssetRadar() || {};
    const candles = Array.isArray(chartCandles) ? chartCandles : [];
    const lastC = candles.length ? candles[candles.length - 1] : null;
    const price = lastC ? lastC.close : (typeof radar.price === "number" ? radar.price : null);

    const { ema12, ema26, atr } = computeLastEmas(candles);
    const emaBull = (ema12 !== null && ema26 !== null) ? ema12 > ema26 : null;

    const eqMid = (smcAnalysis && typeof smcAnalysis.eqMid === "number") ? smcAnalysis.eqMid : null;
    const bslSwing = (smcAnalysis && typeof smcAnalysis.bslSwing === "number") ? smcAnalysis.bslSwing : null;
    const sslSwing = (smcAnalysis && typeof smcAnalysis.sslSwing === "number") ? smcAnalysis.sslSwing : null;
    const bslPool = (radar.order_book && typeof radar.order_book.bsl_price === "number") ? radar.order_book.bsl_price : bslSwing;
    const sslPool = (radar.order_book && typeof radar.order_book.ssl_price === "number") ? radar.order_book.ssl_price : sslSwing;

    const obs = (smcAnalysis && Array.isArray(smcAnalysis.orderBlocks)) ? smcAnalysis.orderBlocks : [];
    const bullOBs = obs.filter(o => o.type === "BULL");
    const bearOBs = obs.filter(o => o.type === "BEAR");
    const nearBullOB = bullOBs.length ? bullOBs[bullOBs.length - 1] : null;
    const nearBearOB = bearOBs.length ? bearOBs[bearOBs.length - 1] : null;

    // Detectar barrido de liquidez en las últimas 10 velas
    let sweepTxt = "Sin barrido reciente (estructura en formación)";
    if (candles.length >= 12 && bslSwing !== null && sslSwing !== null) {
      const recent = candles.slice(-10);
      const sweptHigh = recent.some(c => c.high >= bslSwing * 0.99995 && c.close < bslSwing);
      const sweptLow  = recent.some(c => c.low  <= sslSwing * 1.00005 && c.close > sslSwing);
      if (sweptLow && !sweptHigh) sweepTxt = "Barrido SSL (Liquidez inferior tomada)";
      else if (sweptHigh && !sweptLow) sweepTxt = "Barrido BSL (Liquidez superior tomada)";
      else if (sweptHigh && sweptLow) sweepTxt = "Barrido doble BSL/SSL (alta volatilidad)";
    }

    // Detectar toque / mitigación de Order Block
    let obTouchTxt = "Precio entre zonas OB";
    if (price !== null && nearBullOB && price <= nearBullOB.top && price >= nearBullOB.bot) {
      obTouchTxt = `Testeando OB+ Demanda (${fmt(nearBullOB.bot)} - ${fmt(nearBullOB.top)})`;
    } else if (price !== null && nearBearOB && price >= nearBearOB.bot && price <= nearBearOB.top) {
      obTouchTxt = `Testeando OB- Oferta (${fmt(nearBearOB.bot)} - ${fmt(nearBearOB.top)})`;
    }

    // Determinar dirección del Setup SMC
    const radarBias = String(radar.bias || "").toUpperCase();
    let score = 0;
    if (emaBull === true) score += 1;
    else if (emaBull === false) score -= 1;
    if (radarBias.includes("ALCISTA") || radarBias.includes("COMPRA") || radarBias.includes("BULL")) score += 1;
    else if (radarBias.includes("BAJISTA") || radarBias.includes("VENTA") || radarBias.includes("BEAR")) score -= 1;
    if (price !== null && eqMid !== null) {
      if (price < eqMid) score += 0.5; // Zona Descuento
      else if (price > eqMid) score -= 0.5; // Zona Premium
    }

    let dir = "COMPRA";
    let dirEmoji = "🟢";
    if (score < 0) {
      dir = "VENTA";
      dirEmoji = "🔴";
    } else if (score === 0) {
      dir = emaBull === false ? "VENTA" : "COMPRA";
      dirEmoji = dir === "COMPRA" ? "🟢" : "🔴";
    }

    // Calcular Entrada, SL, TP1, TP2 y R:R
    const step = Math.max(atr || 0, price ? price * 0.0012 : 0.001);
    let entry = price;
    let sl = null, tp1 = null, tp2 = null;

    if (price !== null) {
      if (dir === "COMPRA") {
        const obSl = nearBullOB && nearBullOB.bot < price ? (nearBullOB.bot - step * 0.35) : (price - step * 1.4);
        sl = Math.min(obSl, price - step * 0.8);
        const risk = Math.max(price - sl, step * 0.5);
        tp1 = (eqMid && eqMid > price + risk * 0.6) ? eqMid : (price + risk * 1.5);
        tp2 = (bslPool && bslPool > tp1) ? bslPool : (price + risk * 2.5);
      } else {
        const obSl = nearBearOB && nearBearOB.top > price ? (nearBearOB.top + step * 0.35) : (price + step * 1.4);
        sl = Math.max(obSl, price + step * 0.8);
        const risk = Math.max(sl - price, step * 0.5);
        tp1 = (eqMid && eqMid < price - risk * 0.6) ? eqMid : (price - risk * 1.5);
        tp2 = (sslPool && sslPool < tp1) ? sslPool : (price - risk * 2.5);
      }
    }

    const rr2 = (entry !== null && sl !== null && tp2 !== null && Math.abs(entry - sl) > 0)
      ? (Math.abs(tp2 - entry) / Math.abs(entry - sl)).toFixed(2)
      : "--";

    const zoneLabel = (price !== null && eqMid !== null)
      ? (price < eqMid ? "Descuento (&lt;50% EQ)" : "Premium (&gt;50% EQ)")
      : "--";
    const emaLabel = emaBull === true
      ? `Alcista (EMA12 ${fmt(ema12)} &gt; EMA26 ${fmt(ema26)})`
      : emaBull === false
        ? `Bajista (EMA12 ${fmt(ema12)} &lt; EMA26 ${fmt(ema26)})`
        : "--";

    const nowStr = new Date().toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

    const rawMsg = [
      `📡 <b>SEÑAL INSTITUCIONAL SMART+IA SMC</b>`,
      `${dirEmoji} <b>${escapeHtmlTg(currentAssetKey)} · ${escapeHtmlTg(currentTf)} — ${dir}</b>`,
      `🕒 Hora: <code>${escapeHtmlTg(nowStr)}</code> | Precio: <code>${fmt(price)}</code>`,
      ``,
      `🎯 <b>PLAN OPERATIVO</b>`,
      `• Entrada: <code>${fmt(entry)}</code>`,
      `• Stop Loss (SL): <code>${fmt(sl)}</code>`,
      `• TP1: <code>${fmt(tp1)}</code> | TP2: <code>${fmt(tp2)}</code> (R:R 1:${rr2})`,
      ``,
      `📦 <b>CONFLUENCIA SMC</b>`,
      `• Liquidez: ${escapeHtmlTg(sweepTxt)}`,
      `• BSL: <code>${fmt(bslPool)}</code> | SSL: <code>${fmt(sslPool)}</code>`,
      `• OB+ Demanda: <code>${nearBullOB ? `${fmt(nearBullOB.bot)} - ${fmt(nearBullOB.top)}` : "--"}</code>`,
      `• OB- Oferta: <code>${nearBearOB ? `${fmt(nearBearOB.bot)} - ${fmt(nearBearOB.top)}` : "--"}</code>`,
      `• Estado OB: ${escapeHtmlTg(obTouchTxt)}`,
      `• EMAs 12/26: ${emaLabel}`,
      `• Zona 50% EQ: <code>${fmt(eqMid)}</code> (${zoneLabel})`
    ].join("\n");

    const cleanMsg = sanitizeInstitutionalText(rawMsg);
    const shortCap = sanitizeInstitutionalText(
      `📡 <b>${escapeHtmlTg(currentAssetKey)} · ${escapeHtmlTg(currentTf)} — ${dirEmoji} ${dir}</b> | Precio: <code>${fmt(price)}</code>`
    );

    return {
      message: cleanMsg,
      caption: shortCap,
      dir: dir,
      priceStr: fmt(price),
      nowStr: nowStr
    };
  }

  function captureSmcChartDataUrl(signalMeta) {
    try {
      if (!tvChart || typeof tvChart.takeScreenshot !== "function") return null;
      // Asegurar que el overlay SMC esté recién dibujado antes de capturar
      drawSmcOverlay();
      const chartShot = tvChart.takeScreenshot();
      if (!chartShot || !chartShot.width || !chartShot.height) return null;

      const overlay = document.getElementById("cp_smc_canvas");
      const headerH = 44;
      const out = document.createElement("canvas");
      out.width = chartShot.width;
      out.height = chartShot.height + headerH;
      const ctx = out.getContext("2d");

      // Fondo oscuro + barra superior institucional
      ctx.fillStyle = "#070a10";
      ctx.fillRect(0, 0, out.width, out.height);

      ctx.fillStyle = "#0d1322";
      ctx.fillRect(0, 0, out.width, headerH);
      ctx.strokeStyle = "rgba(0, 240, 255, 0.35)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, headerH - 0.5);
      ctx.lineTo(out.width, headerH - 0.5);
      ctx.stroke();

      const dirColor = signalMeta && signalMeta.dir === "VENTA" ? "#ff3366" : "#00e676";
      ctx.fillStyle = "#00f0ff";
      ctx.font = "bold 15px 'JetBrains Mono', Consolas, monospace";
      const headerLeft = `SMART+IA SMC  |  ${currentAssetKey} · ${currentTf}  |  Precio: ${signalMeta ? signalMeta.priceStr : "--"}`;
      ctx.fillText(headerLeft, 14, 27);

      if (signalMeta && signalMeta.dir) {
        ctx.fillStyle = dirColor;
        const rightTxt = `${signalMeta.dir}  ·  ${signalMeta.nowStr || ""}`;
        const tw = ctx.measureText(rightTxt).width;
        ctx.fillText(rightTxt, Math.max(14, out.width - tw - 16), 27);
      }

      // Dibujar el gráfico base de LightweightCharts
      ctx.drawImage(chartShot, 0, headerH);

      // Componer encima el canvas SMC (OB+, OB-, BSL, SSL, 50% EQ)
      if (overlay && overlay.width > 0 && overlay.height > 0) {
        ctx.drawImage(overlay, 0, 0, overlay.width, overlay.height, 0, headerH, chartShot.width, chartShot.height);
      }

      return out.toDataURL("image/jpeg", 0.88);
    } catch (e) {
      console.warn("No se pudo capturar el gráfico SMC:", e);
      return null;
    }
  }

  async function sendSignalToTelegram() {
    const btn = document.getElementById("btnSendTelegram");
    const statusPill = document.getElementById("cpStatusPill");
    if (!btn || btn.disabled) return;

    const origLabel = "📨 Telegram";
    btn.disabled = true;
    btn.classList.remove("tg-ok", "tg-err");
    btn.textContent = "⏳ Enviando...";

    try {
      const sig = buildTelegramSmcSignal();
      const imageBase64 = captureSmcChartDataUrl(sig);

      const endpoints = isLocalHost()
        ? ["http://127.0.0.1:8080/api/telegram", "/api/telegram", "api/telegram"]
        : ["/api/telegram", "api/telegram", "../api/telegram"];

      let lastErr = "No se pudo conectar con /api/telegram";
      let sent = false;

      for (const ep of endpoints) {
        try {
          const resp = await fetch(ep, {
            method: "POST",
            headers: getAuthHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({
              message: sig.message,
              caption: sig.caption,
              imageBase64: imageBase64 || "",
              parseMode: "HTML"
            })
          });
          const data = await resp.json().catch(() => ({}));
          if (resp.ok && data.success) {
            sent = true;
            break;
          }
          lastErr = data.error || data.hint || `HTTP ${resp.status}`;
          if (resp.status === 401 || resp.status === 503) break;
        } catch (err) {
          lastErr = err.message || String(err);
        }
      }

      if (sent) {
        btn.classList.add("tg-ok");
        btn.textContent = "✅ Enviado";
        if (statusPill) {
          statusPill.textContent = `✅ Señal ${currentAssetKey} (${currentTf}) enviada a Telegram`;
        }
      } else {
        btn.classList.add("tg-err");
        btn.textContent = "⚠️ Error TG";
        if (statusPill) {
          statusPill.textContent = `⚠️ Telegram: ${lastErr}`;
        }
      }
    } catch (e) {
      btn.classList.add("tg-err");
      btn.textContent = "⚠️ Error TG";
      if (statusPill) {
        statusPill.textContent = `⚠️ Error Telegram: ${e.message || e}`;
      }
    } finally {
      setTimeout(() => {
        btn.disabled = false;
        btn.classList.remove("tg-ok", "tg-err");
        btn.textContent = origLabel;
      }, 3200);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountCopilot);
  } else {
    mountCopilot();
  }
})();
