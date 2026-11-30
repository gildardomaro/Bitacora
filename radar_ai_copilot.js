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
    for (const url of candidates) {
      try {
        const res = await fetch(url, options);
        if (res.ok) {
          const ct = (res.headers.get("content-type") || "").toLowerCase();
          if (ct.includes("application/json")) {
            const data = await res.json();
            return { ok: true, url, data };
          }
        }
      } catch (_) {}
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
      if (!_oandaProxyBase) {
        _oandaProxyBase = r.url.split("?")[0];
      }
      return r.data;
    }
    if (_oandaProxyBase === null) {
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
  let smcAnalysis = { orderBlocks: [], bslSwing: null, sslSwing: null, eqMid: null, markers: [] };
  let showOB = true;
  let showLiq = true;
  let showEQ = true;
  let showEMA = true;
  let isChartExpanded = false;
  let isLoadingOlder = false;
  let hasMoreHistory = true;
  let _syncCanvasSizeFn = null;
  let _lastOlderLoadAt = 0;

  function getActiveInst() {
    return INSTRUMENTS[currentAssetKey] || INSTRUMENTS["GBP/USD"];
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
      grid-template-columns: repeat(4, 1fr);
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
      grid-template-columns: 1fr 370px;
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
    .copilot-master-panel.cp-expanded .cp-strip {
      display: none;
    }
    .copilot-master-panel.cp-expanded .copilot-cockpit-grid {
      flex: 1;
      min-height: 0;
      grid-template-columns: 1fr 355px;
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

        <!-- SELECTOR INTERACTIVO DE ACTIVO (GBP/USD, XAU/USD ORO, AUD/USD) -->
        <div class="cp-asset-selector">
          <span class="cp-asset-selector-label">🎯 Seleccionar Activo para Gráfico e IA:</span>
          <button class="cp-asset-btn active" data-cp-asset="GBP/USD">
            <span>💷</span><span>GBP/USD (Libra / Dólar)</span>
          </button>
          <button class="cp-asset-btn" data-cp-asset="XAU/USD">
            <span>🥇</span><span>XAU/USD (Oro / Gold)</span>
          </button>
          <button class="cp-asset-btn" data-cp-asset="AUD/USD">
            <span>🦘</span><span>AUD/USD (Dólar Australiano)</span>
          </button>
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

          <!-- 4. TENDENCIA H4 HASTA M5 -->
          <div class="cp-metric-card">
            <div class="cp-metric-head">
              <span>4. Tendencia H4 hasta M5</span>
              <span style="color:#00ff88;" id="cpTfSummary">MULTITEMPORAL</span>
            </div>
            <div class="cp-tf-row">
              <div class="cp-tf-badge bull" id="cpTfH4">H4 🟢</div>
              <div class="cp-tf-badge bull" id="cpTfH1">H1 🟢</div>
              <div class="cp-tf-badge bull" id="cpTfM30">M30 🟢</div>
              <div class="cp-tf-badge bull" id="cpTfM15">M15 🟢</div>
              <div class="cp-tf-badge bull" id="cpTfM5">M5 🟢</div>
            </div>
            <div style="font-size:10px; color:#94a3b8; margin-top:5px;" id="cpH1EqTxt">Rango H1: --</div>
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
                <!-- Selector Temporalidad -->
                <button class="cp-tf-btn" data-cp-tf="M1">M1</button>
                <button class="cp-tf-btn" data-cp-tf="M5">M5</button>
                <button class="cp-tf-btn active" data-cp-tf="M15">M15</button>
                <button class="cp-tf-btn" data-cp-tf="M30">M30</button>
                <button class="cp-tf-btn" data-cp-tf="H1">H1</button>
                <button class="cp-tf-btn" data-cp-tf="H4">H4</button>
                <span style="color:#334155;">|</span>
                <!-- Capas Gráficas SMC (SIN FVG) -->
                <button class="cp-layer-btn active" id="btnToggleOB" title="Mostrar/Ocultar Order Blocks">📦 OB</button>
                <button class="cp-layer-btn active" id="btnToggleLiq" title="Mostrar/Ocultar Liquidez BSL y SSL">💧 BSL/SSL</button>
                <button class="cp-layer-btn active" id="btnToggleEQ" title="Mostrar/Ocultar 50% Equilibrium SMC">⚖️ 50% EQ</button>
                <button class="cp-layer-btn active" id="btnToggleEMA" title="Mostrar/Ocultar EMAs 12/26">📈 EMAs</button>
                <span style="color:#334155;">|</span>
                <!-- Historial, Telegram & Pantalla Expandida -->
                <button class="cp-action-btn" id="btnLoadMoreHistory" title="Cargar +300 velas más atrás en el historial">⏮ +Historial</button>
                <button class="cp-action-btn" id="btnScrollLatest" title="Volver a la vela actual en vivo">⏭ Hoy</button>
                <button class="cp-action-btn tg-send-btn" id="btnSendTelegram" title="Enviar señal SMC completa y captura del gráfico a Telegram">📨 Telegram</button>
                <button class="cp-action-btn expand-btn-highlight" id="btnExpandChart" title="Expandir gráfico a pantalla completa manteniendo visible la IA">⛶ Pantalla Completa</button>
              </div>
            </div>

            <div class="cp-chart-stage" id="cpChartStage">
              <div class="cp-smc-legend">
                <div class="cp-leg-pill"><span style="width:10px;height:10px;background:rgba(0,230,118,0.35);border:1px solid #00E676;display:inline-block;"></span><span>OB+ Alcista (Demanda)</span></div>
                <div class="cp-leg-pill"><span style="width:10px;height:10px;background:rgba(255,23,68,0.35);border:1px solid #FF1744;display:inline-block;"></span><span>OB- Bajista (Oferta)</span></div>
                <div class="cp-leg-pill"><span style="color:#FFD700;">---</span><span>BSL / SSL Estructura</span></div>
                <div class="cp-leg-pill"><span style="color:#00E5FF;">━━</span><span>Piscinas Liquidez (BSL/SSL)</span></div>
              </div>
              <button class="cp-float-expand-btn" id="btnExpandChartFloat" title="Expandir o contraer gráfico a pantalla completa (ESC)">⛶ Pantalla Completa</button>
              <div id="cp_lw_chart"></div>
              <canvas id="cp_smc_canvas"></canvas>
            </div>
          </div>

          <div class="cp-orb-box">
            <div class="cp-orb-wrap">
              <canvas id="cpOrbCanvas" width="380" height="380" style="width:100%; height:100%;"></canvas>
            </div>
            <div class="cp-status-pill" id="cpStatusPill">● Analista IA GBP/USD Lista</div>

            <div class="cp-speech-area">
              <div class="cp-user-q" id="cpUserQ"></div>
              <div class="cp-ai-a" id="cpAiA">"Selecciona GBP/USD, Oro o AUD/USD arriba y haz clic en el micrófono o en un botón para escuchar el análisis institucional."</div>
            </div>

            <button class="cp-btn-mic" id="cpBtnMic">
              <span>🎙️</span>
              <span id="cpMicLabel">Hablar con la IA (Voz en Vivo)</span>
            </button>

            <div class="cp-input-row">
              <input type="text" class="cp-text-input" id="cpTextInput" placeholder="Pregunta sobre el activo seleccionado (o menciona Oro, Libra, AUD)..." />
              <button class="cp-btn-send" id="cpBtnSend">Enviar</button>
            </div>

            <div class="cp-quick-list">
              <div class="cp-q-btn" data-cp-q="REPORT">
                <span id="cpQuick1Lbl">💷 Informe Completo del Radar GBP/USD</span><span>🔊</span>
              </div>
              <div class="cp-q-btn" data-cp-q="OB_LIQ">
                <span>📦 Analizar Order Blocks (OB) y BSL/SSL</span><span>🔊</span>
              </div>
              <div class="cp-q-btn" data-cp-q="CONTRACTS">
                <span>💧 Libro de Órdenes y Contratos Compra/Venta</span><span>🔊</span>
              </div>
              <div class="cp-q-btn" data-cp-q="TRENDS">
                <span>📊 Tendencia desde H4 hasta M5</span><span>🔊</span>
              </div>
              <div class="cp-q-btn" data-cp-q="SETUP">
                <span>🧠 ¿Comprar o Vender Ahora? (Setup)</span><span>🔊</span>
              </div>
            </div>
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

    // Actualizar botones del selector
    document.querySelectorAll("[data-cp-asset]").forEach(btn => {
      btn.classList.toggle("active", btn.getAttribute("data-cp-asset") === currentAssetKey);
    });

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
  }

  function mountCopilot() {
    if (_copilotMounted) return;
    const radarHeader = document.querySelector("#tab-radar .radar-header") || document.querySelector(".public-radar-wrapper .radar-header");
    if (!radarHeader) return;
    _copilotMounted = true;

    const wrapper = document.createElement("div");
    wrapper.innerHTML = buildCopilotHTML();
    radarHeader.parentNode.insertBefore(wrapper.firstElementChild, radarHeader);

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
      priceFormat: { type: "price", precision: inst.digits, minMove: inst.minMove }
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
      const h = isChartExpanded ? (stage.clientHeight || container.clientHeight) : (container.clientHeight || 500);
      if (w > 0 && h > 0) {
        tvChart.applyOptions({ width: w, height: h });
        overlay.width = w;
        overlay.height = h;
        overlay.style.width = w + "px";
        overlay.style.height = h + "px";
        drawSmcOverlay();
      }
    }
    _syncCanvasSizeFn = syncCanvasSize;

    window.addEventListener("resize", syncCanvasSize);
    if (window.ResizeObserver) {
      new ResizeObserver(syncCanvasSize).observe(stage);
    }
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

    for (let i = 1; i < n; i++) {
      const c = candles[i].close;
      const pC = candles[i - 1].close;
      const prevEf = eF;
      eF = c * kFast + eF * (1 - kFast);
      eS = c * kSlow + eS * (1 - kSlow);

      if (i > n - 65) {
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
      orderBlocks: [...bullOBs, ...bearOBs],
      bslSwing: maxH,
      sslSwing: minL,
      eqMid: eqMid,
      markers: markers
    };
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

      if (activeData && activeData.order_book) {
        const ob = activeData.order_book;
        (ob.top_bsl || []).slice(0, 2).forEach((b, idx) => {
          drawPriceHorizontalLine(
            b.price,
            "#00E5FF",
            [2, 2],
            `🎯 Pool BSL #${idx + 1}: ${b.price.toFixed(dBox)} (+${b.dist_pips}p | ${b.density_pct}%)`,
            "rgba(4, 22, 32, 0.92)"
          );
        });
        (ob.top_ssl || []).slice(0, 2).forEach((b, idx) => {
          drawPriceHorizontalLine(
            b.price,
            "#FF3366",
            [2, 2],
            `🎯 Pool SSL #${idx + 1}: ${b.price.toFixed(dBox)} (-${b.dist_pips}p | ${b.density_pct}%)`,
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
    if (showEMA && smcAnalysis.markers) {
      candleSeries.setMarkers(smcAnalysis.markers);
    } else {
      candleSeries.setMarkers([]);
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
      statusEl.textContent = `(${inst.shortTitle} ${tf} • ${cleanCandles.length} velas • ${smcAnalysis.orderBlocks.length} OB + BSL/SSL)`;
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
    }

    // 2. Actualizar en vivo desde el proxy seguro del servidor (/api/oanda)
    //    Carga inicial: 300 velas; refresh cada 15s: 120 velas fusionadas sin borrar historial antiguo.
    try {
      const reqCount = (silentUpdate && chartCandles.length > 120) ? 120 : 300;
      const data = await fetchOandaProxy(`action=candles&instrument=${encodeURIComponent(inst.raw)}&tf=${encodeURIComponent(tf)}&count=${reqCount}`);
      if (data && Array.isArray(data.candles) && data.candles.length > 10 && currentAssetKey === requestedKey && currentTf === tf) {
        if (silentUpdate && chartCandles.length > 0) {
          const prevRange = tvChart ? tvChart.timeScale().getVisibleLogicalRange() : null;
          const merged = mergeCandlesLists(chartCandles, data.candles);
          renderCandlesIntoChart(merged, tf, true, prevRange);
        } else {
          renderCandlesIntoChart(data.candles, tf, silentUpdate);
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
  }

  function toggleChartExpanded(forceState) {
    const panel = document.getElementById("gbpCopilotMaster");
    const btn = document.getElementById("btnExpandChart");
    const btnFloat = document.getElementById("btnExpandChartFloat");
    if (!panel) return;
    isChartExpanded = (typeof forceState === "boolean") ? forceState : !isChartExpanded;
    panel.classList.toggle("cp-expanded", isChartExpanded);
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
    const pill = document.getElementById("cpStatusPill");
    if (!pill) return;
    pill.className = "cp-status-pill " + st;
    pill.textContent = label || (
      st === "idle" ? `● Analista IA ${inst.shortTitle} Lista` :
      st === "listening" ? "🎙️ Escuchando tu voz..." :
      st === "thinking" ? `⚡ Analizando ${inst.shortTitle}...` :
      "🔊 Narrando Informe..."
    );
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

  async function askCopilotAI(questionText) {
    // Si menciona otro activo en su pregunta, cambiar automáticamente a ese activo
    const mentioned = detectMentionedAsset(questionText);
    if (mentioned && mentioned !== currentAssetKey) {
      selectActiveAsset(mentioned, false);
    }

    const inst = getActiveInst();
    setOrbState("thinking");
    const uEl = document.getElementById("cpUserQ");
    const aEl = document.getElementById("cpAiA");
    if (uEl) uEl.textContent = `"${questionText}"`;
    if (aEl) aEl.textContent = `Analizando Order Blocks (OB), piscinas BSL/SSL, contratos y tendencias H4-M5 de ${inst.shortTitle}...`;

    let d = getAssetData(currentAssetKey);
    if (!d) {
      d = await refreshSingleAssetFlow(currentAssetKey) || {};
    }

    const rs = d.retail_sentiment || {};
    const ob = d.order_book || {};
    const smc = d.technical_smc || {};
    const dBox = inst.boxDecimals;
    const bslStr = (ob.top_bsl || []).map(b => `${b.price} (${b.dist_pips}p)`).join(", ");
    const sslStr = (ob.top_ssl || []).map(b => `${b.price} (${b.dist_pips}p)`).join(", ");
    const obDesc = (smcAnalysis.orderBlocks || []).map(o => `${o.type === 'BULL' ? 'OB+ Alcista' : 'OB- Bajista'} [${o.bot.toFixed(dBox)}-${o.top.toFixed(dBox)}]`).join(", ");

    // 1. Intentar servidor local (si está corriendo en la PC con voz femenina es-MX-DaliaNeural)
    if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") {
      try {
        const localRes = await fetch("http://localhost:8765/api/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: `${questionText} (Activo: ${inst.title}, Order Blocks en gráfico ${currentTf}: ${obDesc})`,
            symbol: inst.mt5,
            voice: "es-MX-DaliaNeural"
          })
        });
        if (localRes.ok) {
          const lData = await localRes.json();
          if (lData.success && lData.text) {
            const cleanText = sanitizeInstitutionalText(lData.text);
            if (aEl) aEl.textContent = cleanText;
            if (lData.radar) {
              liveAssetsMap[currentAssetKey] = lData.radar;
              renderCopilotTelemetry(lData.radar);
            }
            if (lData.audio) {
              setOrbState("speaking");
              audioPlayer.src = "data:audio/mp3;base64," + lData.audio;
              audioPlayer.play();
              audioPlayer.onended = () => setOrbState("idle");
              return;
            }
          }
        }
      } catch (e) {}
    }

    // 2. Consultar Gemini Cloud API para el activo seleccionado (Sin nombres personales ni mención de OANDA)
    const prompt = `Eres la analista institucional senior de ${inst.title} (${inst.spokenName}) de la mesa cuantitativa.
DATOS EN TIEMPO REAL DEL FLUJO INSTITUCIONAL Y GRÁFICO SMC (${currentTf}) PARA ${inst.title}:
- Precio Actual: ${d.price} (Spread: ${d.spread_pips} pips)
- Order Blocks (OB) dibujados en el gráfico: ${obDesc || "En formación"}
- Liquidez Estructural del Gráfico: BSL=${smcAnalysis.bslSwing}, SSL=${smcAnalysis.sslSwing}, 50% Equilibrium=${smcAnalysis.eqMid}
- Sesgo Radar: ${d.bias_desc} (Probabilidad Compra: ${d.prob_buy}%, Venta: ${d.prob_sell}%)
- Contratos Compra/Venta (Libro de Posiciones): Compradores ${rs.long_pct}% vs Vendedores ${rs.short_pct}%. Compras en pérdida: ${rs.longs_in_loss}%, Ventas en pérdida: ${rs.shorts_in_loss}%.
- Libro de Órdenes: Órdenes Compra ${ob.order_long_pct}% vs Venta ${ob.order_short_pct}%. Piscinas BSL arriba: ${bslStr || ob.bsl_target}. Piscinas SSL abajo: ${sslStr || ob.ssl_target}.
- Tendencias H4 a M5: H4=${smc.trend_h4}, H1=${smc.trend_h1}, M30=${smc.trend_m30}, M15=${smc.trend_m15}, M5=${smc.trend_m5}. Zona SMC: ${smc.zone}.

PREGUNTA: "${questionText}"
REGLAS ESTRICTAS:
1. PROHIBIDO mencionar cualquier nombre de persona (no digas Gildardo) y PROHIBIDO mencionar la palabra OANDA. Refiérete siempre al "libro de órdenes institucional" o "flujo institucional".
2. Responde en español profesional sobre ${inst.spokenName} en máximo 3 oraciones fluidas para ser leídas por voz femenina, integrando los Order Blocks activos, las piscinas BSL/SSL, contratos y tendencias H4 a M5.
3. No uses asteriscos ni formato markdown.`;

    let answerText = null;
    // 2. Consultar proxy seguro del servidor (/api/copilot — Vercel Serverless / servidor local)
    const proxyAi = await fetchCopilotProxy(prompt);
    if (proxyAi && proxyAi.text) {
      answerText = sanitizeInstitutionalText(proxyAi.text);
    }

    // 3. Fallback BYOK opcional (solo si el usuario configuró manualmente su propia clave en localStorage)
    if (!answerText && GEMINI_KEY) {
      for (const model of GEMINI_MODELS) {
        try {
          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_KEY)}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }]
            })
          });
          if (res.ok) {
            const j = await res.json();
            const cand = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts && j.candidates[0].content.parts[0];
            if (cand && cand.text) {
              answerText = sanitizeInstitutionalText(cand.text);
              break;
            }
          }
        } catch (e) {}
      }
    }

    if (!answerText) {
      answerText = sanitizeInstitutionalText(buildLocalSmartResponse(questionText, d));
    }

    if (aEl) aEl.textContent = answerText;
    speakWithBrowserTTS(answerText);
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

    // 1. Selector de Activo en el Copilot (GBP/USD, XAU/USD, AUD/USD)
    document.querySelectorAll("[data-cp-asset]").forEach(btn => {
      btn.addEventListener("click", () => {
        const target = btn.getAttribute("data-cp-asset");
        selectActiveAsset(target, false);
      });
    });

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

    // 4. Botones de Temporalidad del Gráfico SMC
    document.querySelectorAll("[data-cp-tf]").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-cp-tf]").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        currentTf = btn.getAttribute("data-cp-tf");
        chartCandles = [];
        hasMoreHistory = true;
        isLoadingOlder = false;
        const btnHist = document.getElementById("btnLoadMoreHistory");
        if (btnHist) { btnHist.disabled = false; btnHist.textContent = "⏮ +Historial"; }
        loadChartCandles(currentTf, false);
      });
    });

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
        if (id === "btnToggleEMA" && chartCandles.length) {
          const prevRange = tvChart ? tvChart.timeScale().getVisibleLogicalRange() : null;
          renderCandlesIntoChart(chartCandles, currentTf, true, prevRange);
        } else {
          requestAnimationFrame(drawSmcOverlay);
        }
      });
    };
    bindToggle("btnToggleOB",  () => showOB,  v => { showOB = v; });
    bindToggle("btnToggleLiq", () => showLiq, v => { showLiq = v; });
    bindToggle("btnToggleEQ",  () => showEQ,  v => { showEQ = v; });
    bindToggle("btnToggleEMA", () => showEMA, v => { showEMA = v; });

    // 6. Botones rápidos de voz (dinámicos para el activo seleccionado)
    document.querySelectorAll("[data-cp-q]").forEach(btn => {
      btn.addEventListener("click", () => {
        const qCode = btn.getAttribute("data-cp-q");
        askCopilotAI(buildQuickQuestion(qCode));
      });
    });

    // 7. Input de texto
    const inp = document.getElementById("cpTextInput");
    const btnSend = document.getElementById("cpBtnSend");
    if (btnSend && inp) {
      btnSend.addEventListener("click", () => {
        if (inp.value.trim()) {
          askCopilotAI(inp.value.trim());
          inp.value = "";
        }
      });
      inp.addEventListener("keydown", e => {
        if (e.key === "Enter" && inp.value.trim()) {
          askCopilotAI(inp.value.trim());
          inp.value = "";
        }
      });
    }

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

    // 9. Micrófono
    const btnMic = document.getElementById("cpBtnMic");
    const micLbl = document.getElementById("cpMicLabel");
    const uEl = document.getElementById("cpUserQ");

    if ("webkitSpeechRecognition" in window || "SpeechRecognition" in window) {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      recognition = new SR();
      recognition.lang = "es-MX";
      recognition.continuous = false;
      recognition.interimResults = true;

      recognition.onstart = () => {
        isListening = true;
        setOrbState("listening");
        if (btnMic) btnMic.classList.add("recording");
        if (micLbl) micLbl.textContent = "Escuchando... (Habla ahora)";
      };

      recognition.onresult = e => {
        let t = "";
        for (let i = e.resultIndex; i < e.results.length; i++) {
          t += e.results[i][0].transcript;
        }
        if (uEl) uEl.textContent = `"${t}"`;
      };

      recognition.onend = () => {
        isListening = false;
        if (btnMic) btnMic.classList.remove("recording");
        if (micLbl) micLbl.textContent = "Hablar con la IA (Voz en Vivo)";
        const finalQ = uEl ? uEl.textContent.replace(/"/g, "").trim() : "";
        if (finalQ.length > 2) {
          askCopilotAI(finalQ);
        } else {
          setOrbState("idle");
        }
      };

      recognition.onerror = () => {
        isListening = false;
        if (btnMic) btnMic.classList.remove("recording");
        if (micLbl) micLbl.textContent = "Hablar con la IA (Voz en Vivo)";
        setOrbState("idle");
      };
    }

    if (btnMic) {
      btnMic.addEventListener("click", () => {
        if (!recognition) {
          if (inp) inp.focus();
          return;
        }
        if (isListening) recognition.stop();
        else {
          if (uEl) uEl.textContent = "";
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
