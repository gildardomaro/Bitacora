/*!
 * Visual Chart Indicators — módulo del Radar MARO
 * Paneles visuales sincronizados con el gráfico principal:
 *   - RSI (14, Wilder)
 *   - Estocástico (14, 3, 3)
 *   - Volumen Delta (tick volume OANDA × presión intrabar; proxy por rango si no hay volumen)
 *   - Contador de tiempo restante de la vela (estilo TradingView)
 *
 * API pública (window.MARO_CHART_INDICATORS):
 *   DEFAULT_CONFIG
 *   compute(candles, overrides) -> { rsi, stoch, delta, config }
 *   drawAll(ctx, params)
 *   candleCountdown(timeframe, nowMs)
 *   drawCountdown(ctx, params)
 */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.MARO_CHART_INDICATORS = api;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";

  const DEFAULT_CONFIG = {
    rsiPeriod: 14,
    rsiOverbought: 70,
    rsiOversold: 30,
    stochPeriod: 14,
    stochSmoothK: 3,
    stochSmoothD: 3,
    stochOverbought: 80,
    stochOversold: 20,
    volMaPeriod: 20,
    volShowMa: true,
    volShowCum: true
  };

  const TF_SECONDS = {
    M1: 60, M5: 300, M15: 900, M30: 1800,
    H1: 3600, H4: 14400, D1: 86400
  };

  function mergeConfig(overrides) {
    const cfg = Object.assign({}, DEFAULT_CONFIG);
    if (overrides && typeof overrides === "object") {
      ["rsiPeriod", "rsiOverbought", "rsiOversold", "stochPeriod", "stochSmoothK", "stochSmoothD", "stochOverbought", "stochOversold", "volMaPeriod"].forEach(function (k) {
        const v = Number(overrides[k]);
        if (isFinite(v) && v >= 1) cfg[k] = Math.floor(v);
      });
      ["volShowMa", "volShowCum"].forEach(function (k) {
        if (typeof overrides[k] === "boolean") cfg[k] = overrides[k];
      });
    }
    return cfg;
  }

  function isNum(v) {
    return typeof v === "number" && isFinite(v);
  }

  // ---------------------------------------------------------------------------
  // Cálculos
  // ---------------------------------------------------------------------------
  function computeRsi(candles, period) {
    const n = candles.length;
    const out = new Array(n).fill(null);
    const p = Math.max(1, Math.floor(period || 14));
    if (n <= p) return out;
    let gain = 0;
    let loss = 0;
    for (let i = 1; i <= p; i++) {
      const diff = candles[i].close - candles[i - 1].close;
      if (diff >= 0) gain += diff;
      else loss -= diff;
    }
    let avgGain = gain / p;
    let avgLoss = loss / p;
    out[p] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    for (let i = p + 1; i < n; i++) {
      const diff = candles[i].close - candles[i - 1].close;
      avgGain = (avgGain * (p - 1) + (diff > 0 ? diff : 0)) / p;
      avgLoss = (avgLoss * (p - 1) + (diff < 0 ? -diff : 0)) / p;
      out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    }
    return out;
  }

  function smaAligned(values, period) {
    const n = values.length;
    const out = new Array(n).fill(null);
    const p = Math.max(1, Math.floor(period || 1));
    let sum = 0;
    let count = 0;
    const queue = [];
    for (let i = 0; i < n; i++) {
      const v = values[i];
      if (!isNum(v)) {
        queue.length = 0;
        sum = 0;
        count = 0;
        continue;
      }
      queue.push(v);
      sum += v;
      count++;
      if (queue.length > p) {
        sum -= queue.shift();
        count = queue.length;
      }
      if (count === p) out[i] = sum / p;
    }
    return out;
  }

  function computeStochastic(candles, period, smoothK, smoothD) {
    const n = candles.length;
    const raw = new Array(n).fill(null);
    const p = Math.max(1, Math.floor(period || 14));
    for (let i = p - 1; i < n; i++) {
      let hh = -Infinity;
      let ll = Infinity;
      for (let j = i - p + 1; j <= i; j++) {
        const c = candles[j];
        if (c.high > hh) hh = c.high;
        if (c.low < ll) ll = c.low;
      }
      const denom = hh - ll;
      raw[i] = denom > 0 ? ((candles[i].close - ll) / denom) * 100 : 50;
    }
    const k = smaAligned(raw, smoothK || 3);
    const d = smaAligned(k, smoothD || 3);
    return { raw: raw, k: k, d: d };
  }

  /**
   * Volumen Delta aproximado por vela.
   * Con tick volume real de OANDA: delta = volumen * (2*close - high - low) / (high - low)
   * (presión de compra menos presión de venta dentro del rango de la vela).
   * Si la fuente no trae volumen (p. ej. respaldo Yahoo), usa un proxy proporcional al rango.
   */
  function computeVolumeDelta(candles, maPeriod) {
    const n = candles.length;
    const deltas = new Array(n).fill(0);
    const cumulative = new Array(n).fill(0);
    const volumes = new Array(n).fill(0);
    let realCount = 0;
    let realVolSum = 0;
    let rangeSum = 0;
    let rangeCount = 0;

    for (let i = 0; i < n; i++) {
      const c = candles[i];
      const range = (isNum(c.high) && isNum(c.low)) ? Math.max(0, c.high - c.low) : 0;
      if (range > 0) { rangeSum += range; rangeCount++; }
      const v = Number(c.volume);
      if (isNum(v) && v > 0) {
        realCount++;
        realVolSum += v;
      }
    }
    const hasRealVolume = realCount > 0;
    const avgRange = rangeCount > 0 ? rangeSum / rangeCount : 0;
    const avgRealVol = realCount > 0 ? realVolSum / realCount : 0;

    let cum = 0;
    for (let i = 0; i < n; i++) {
      const c = candles[i];
      const range = (isNum(c.high) && isNum(c.low)) ? Math.max(0, c.high - c.low) : 0;
      const realVol = Number(c.volume);
      let vol;
      if (isNum(realVol) && realVol > 0) {
        vol = realVol;
      } else if (hasRealVolume && avgRange > 0) {
        vol = avgRealVol * (range / avgRange);
      } else {
        vol = avgRange > 0 ? 1000 * (range / avgRange) : 1000;
      }
      let mul;
      if (range > 0) {
        mul = (2 * c.close - c.high - c.low) / range;
      } else {
        mul = c.close >= c.open ? 1 : -1;
      }
      mul = Math.max(-1, Math.min(1, mul));
      const delta = vol * mul;
      deltas[i] = delta;
      volumes[i] = vol;
      cum += delta;
      cumulative[i] = cum;
    }
    return {
      deltas: deltas,
      cumulative: cumulative,
      volumes: volumes,
      volMa: smaAligned(volumes, maPeriod || 20),
      hasRealVolume: hasRealVolume
    };
  }

  function compute(candles, overrides) {
    const cfg = mergeConfig(overrides);
    const empty = {
      config: cfg,
      rsi: [],
      stoch: { raw: [], k: [], d: [] },
      delta: { deltas: [], cumulative: [], volumes: [], volMa: [], hasRealVolume: false }
    };
    if (!Array.isArray(candles) || !candles.length) return empty;
    return {
      config: cfg,
      rsi: computeRsi(candles, cfg.rsiPeriod),
      stoch: computeStochastic(candles, cfg.stochPeriod, cfg.stochSmoothK, cfg.stochSmoothD),
      delta: computeVolumeDelta(candles, cfg.volMaPeriod)
    };
  }

  // ---------------------------------------------------------------------------
  // Utilidades de dibujo
  // ---------------------------------------------------------------------------
  function fmtNum(v) {
    if (!isNum(v)) return "--";
    const abs = Math.abs(v);
    const sign = v > 0 ? "+" : "";
    if (abs >= 1e9) return sign + (v / 1e9).toFixed(2) + "B";
    if (abs >= 1e6) return sign + (v / 1e6).toFixed(2) + "M";
    if (abs >= 1e3) return sign + (v / 1e3).toFixed(1) + "K";
    if (abs >= 100) return sign + v.toFixed(0);
    if (abs >= 10) return sign + v.toFixed(1);
    return sign + v.toFixed(2);
  }

  function roundedRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function drawLineSeries(ctx, values, params, yForValue, plot) {
    const from = Math.max(0, params.from);
    const to = Math.min(values.length - 1, params.to);
    ctx.save();
    ctx.beginPath();
    ctx.rect(plot.x, plot.top - 1, plot.w, plot.h + 2);
    ctx.clip();
    ctx.beginPath();
    let started = false;
    for (let i = from; i <= to; i++) {
      const v = values[i];
      if (!isNum(v)) { started = false; continue; }
      const x = params.xForIndex(i);
      if (!isNum(x)) { started = false; continue; }
      const y = yForValue(v);
      if (!isNum(y)) { started = false; continue; }
      if (!started) { ctx.moveTo(x, y); started = true; }
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawPanelTitle(ctx, text, subText, x, y, color) {
    ctx.save();
    ctx.font = "bold 10px 'JetBrains Mono', monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = color || "#cbd5e1";
    ctx.fillText(text, x, y);
    if (subText) {
      const w = ctx.measureText(text).width;
      ctx.font = "10px 'JetBrains Mono', monospace";
      ctx.fillStyle = "#94a3b8";
      ctx.fillText(subText, x + w + 8, y);
    }
    ctx.restore();
  }

  function drawGuide(ctx, plot, value, yForValue, label, color) {
    const y = yForValue(value);
    if (!isNum(y)) return;
    ctx.save();
    ctx.strokeStyle = color || "rgba(148,163,184,0.22)";
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(plot.x, Math.round(y) + 0.5);
    ctx.lineTo(plot.x + plot.w, Math.round(y) + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);
    if (label) {
      ctx.font = "9px 'JetBrains Mono', monospace";
      ctx.fillStyle = "#64748b";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(label, plot.x + plot.w + 6, y);
    }
    ctx.restore();
  }

  function lastValid(arr) {
    for (let i = arr.length - 1; i >= 0; i--) {
      if (isNum(arr[i])) return arr[i];
    }
    return null;
  }

  function drawRsiPanel(ctx, pane, candles, analysis, base) {
    const cfg = analysis.config || DEFAULT_CONFIG;
    const topPad = base.noTitles ? 10 : 22;
    const plot = { x: 0, top: pane.y + topPad, w: base.rightEdge, h: pane.h - topPad - 8 };
    const yFor = function (v) { return plot.top + (1 - v / 100) * plot.h; };
    const ob = isNum(cfg.rsiOverbought) ? cfg.rsiOverbought : 70;
    const os = isNum(cfg.rsiOversold) ? cfg.rsiOversold : 30;
    drawGuide(ctx, plot, ob, yFor, String(ob), "rgba(255,51,102,0.28)");
    drawGuide(ctx, plot, 50, yFor, "50", "rgba(148,163,184,0.16)");
    drawGuide(ctx, plot, os, yFor, String(os), "rgba(0,230,118,0.28)");

    // Zonas de sobrecompra / sobreventa
    ctx.save();
    ctx.fillStyle = "rgba(255,51,102,0.055)";
    ctx.fillRect(plot.x, plot.top, plot.w, Math.max(0, yFor(ob) - plot.top));
    ctx.fillStyle = "rgba(0,230,118,0.055)";
    ctx.fillRect(plot.x, yFor(os), plot.w, Math.max(0, plot.top + plot.h - yFor(os)));
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = "#a78bfa";
    ctx.lineWidth = 1.6;
    ctx.lineJoin = "round";
    drawLineSeries(ctx, analysis.rsi, base, yFor, plot);
    ctx.restore();

    if (!base.noTitles) {
      const last = lastValid(analysis.rsi);
      drawPanelTitle(ctx, "RSI (" + cfg.rsiPeriod + "): " + (last === null ? "--" : last.toFixed(1)), null, 10, pane.y + 12, "#a78bfa");
    }
  }

  function drawStochPanel(ctx, pane, candles, analysis, base) {
    const cfg = analysis.config || DEFAULT_CONFIG;
    const topPad = base.noTitles ? 10 : 22;
    const plot = { x: 0, top: pane.y + topPad, w: base.rightEdge, h: pane.h - topPad - 8 };
    const yFor = function (v) { return plot.top + (1 - v / 100) * plot.h; };
    const ob = isNum(cfg.stochOverbought) ? cfg.stochOverbought : 80;
    const os = isNum(cfg.stochOversold) ? cfg.stochOversold : 20;
    drawGuide(ctx, plot, ob, yFor, String(ob), "rgba(255,51,102,0.28)");
    drawGuide(ctx, plot, 50, yFor, "50", "rgba(148,163,184,0.16)");
    drawGuide(ctx, plot, os, yFor, String(os), "rgba(0,230,118,0.28)");

    ctx.save();
    ctx.fillStyle = "rgba(255,51,102,0.055)";
    ctx.fillRect(plot.x, plot.top, plot.w, Math.max(0, yFor(ob) - plot.top));
    ctx.fillStyle = "rgba(0,230,118,0.055)";
    ctx.fillRect(plot.x, yFor(os), plot.w, Math.max(0, plot.top + plot.h - yFor(os)));
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 1.2;
    ctx.lineJoin = "round";
    drawLineSeries(ctx, analysis.stoch.d, base, yFor, plot);
    ctx.strokeStyle = "#22d3ee";
    ctx.lineWidth = 1.6;
    drawLineSeries(ctx, analysis.stoch.k, base, yFor, plot);
    ctx.restore();

    if (!base.noTitles) {
      const kLast = lastValid(analysis.stoch.k);
      const dLast = lastValid(analysis.stoch.d);
      const sub = "%K " + (kLast === null ? "--" : kLast.toFixed(1)) +
        "  %D " + (dLast === null ? "--" : dLast.toFixed(1));
      drawPanelTitle(ctx, "Estocástico (" + cfg.stochPeriod + "," + cfg.stochSmoothK + "," + cfg.stochSmoothD + ")", sub, 10, pane.y + 12, "#22d3ee");
    }
  }

  function drawDeltaPanel(ctx, pane, candles, analysis, base) {
    const cfg = analysis.config || DEFAULT_CONFIG;
    const topPad = base.noTitles ? 10 : 22;
    const plot = { x: 0, top: pane.y + topPad, w: base.rightEdge, h: pane.h - topPad - 8 };
    const mid = plot.top + plot.h / 2;
    const d = analysis.delta;
    const from = Math.max(0, base.from);
    const to = Math.min(candles.length - 1, base.to);

    // Escala de las barras visible
    let maxAbs = 0;
    let maxVol = 0;
    for (let i = from; i <= to; i++) {
      const v = Math.abs(d.deltas[i] || 0);
      if (v > maxAbs) maxAbs = v;
      const vol = Number(d.volumes && d.volumes[i]);
      if (isNum(vol) && vol > maxVol) maxVol = vol;
      const ma = Number(d.volMa && d.volMa[i]);
      if (isNum(ma) && ma > maxVol) maxVol = ma;
    }
    if (maxAbs <= 0) maxAbs = 1;

    // Escala de la línea acumulada visible
    let cumMin = Infinity, cumMax = -Infinity;
    for (let i = from; i <= to; i++) {
      const v = d.cumulative[i];
      if (!isNum(v)) continue;
      if (v < cumMin) cumMin = v;
      if (v > cumMax) cumMax = v;
    }
    if (!isFinite(cumMin) || !isFinite(cumMax)) { cumMin = -1; cumMax = 1; }
    if (cumMax === cumMin) { cumMax += 1; cumMin -= 1; }
    const yForCum = function (v) {
      const pad = 6;
      return plot.top + pad + (1 - (v - cumMin) / (cumMax - cumMin)) * (plot.h - pad * 2);
    };
    const yForVol = function (v) {
      const usable = Math.max(4, plot.h - 8);
      return plot.top + 4 + (1 - Math.min(1, Math.max(0, v / (maxVol || 1)))) * usable;
    };

    drawGuide(ctx, plot, 0, function () { return mid; }, null, "rgba(148,163,184,0.28)");

    ctx.save();
    ctx.beginPath();
    ctx.rect(plot.x, plot.top, plot.w, plot.h);
    ctx.clip();
    for (let i = from; i <= to; i++) {
      const x = base.xForIndex(i);
      if (!isNum(x)) continue;
      const xNext = base.xForIndex(i + 1);
      let barW = 4;
      if (isNum(xNext) && Math.abs(xNext - x) > 0.2) barW = Math.abs(xNext - x) * 0.62;
      barW = Math.max(1, Math.min(18, barW));
      const value = d.deltas[i] || 0;
      const h = Math.abs(value) / maxAbs * (plot.h / 2 - 2);
      if (h < 0.5) continue;
      ctx.fillStyle = value >= 0 ? "rgba(0,230,118,0.72)" : "rgba(255,51,102,0.72)";
      if (value >= 0) ctx.fillRect(x - barW / 2, mid - h, barW, h);
      else ctx.fillRect(x - barW / 2, mid, barW, h);
    }
    ctx.restore();

    if (cfg.volShowMa !== false && Array.isArray(d.volMa) && maxVol > 0) {
      ctx.save();
      ctx.strokeStyle = "rgba(56,189,248,0.72)";
      ctx.lineWidth = 1.2;
      ctx.lineJoin = "round";
      drawLineSeries(ctx, d.volMa, base, yForVol, plot);
      ctx.restore();
    }

    if (cfg.volShowCum !== false) {
      ctx.save();
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 1.4;
      ctx.lineJoin = "round";
      drawLineSeries(ctx, d.cumulative, base, yForCum, plot);
      ctx.restore();
    }

    if (!base.noTitles) {
      const lastDelta = to >= 0 ? d.deltas[to] : 0;
      const lastCum = to >= 0 ? d.cumulative[to] : 0;
      const src = d.hasRealVolume ? "tick vol" : "proxy rango";
      const sub = "Δ vela: " + fmtNum(lastDelta) +
        (cfg.volShowCum !== false ? "  Δ acum: " + fmtNum(lastCum) : "") +
        "  MA(" + cfg.volMaPeriod + ")  (" + src + ")";
      drawPanelTitle(ctx, "Volumen Delta", sub, 10, pane.y + 12, "#00e676");
    }
  }

  function drawAll(ctx, params) {
    const W = params.width;
    const H = params.height;
    const analysis = params.analysis;
    const candles = params.candles;
    if (!ctx || !W || !H || !analysis || !candles || !candles.length) return;
    const show = params.show || { rsi: true, stoch: true, delta: true };
    const kinds = [];
    if (show.rsi) kinds.push("rsi");
    if (show.stoch) kinds.push("stoch");
    if (show.delta) kinds.push("delta");
    if (!kinds.length) return;

    const rightEdge = params.rightEdge || (W - 70);
    const paneH = H / kinds.length;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#070a10";
    ctx.fillRect(0, 0, W, H);

    const base = {
      xForIndex: params.xForIndex,
      rightEdge: rightEdge,
      noTitles: Boolean(params.noTitles),
      from: params.visibleFrom != null ? Math.floor(params.visibleFrom) - 1 : 0,
      to: params.visibleTo != null ? Math.ceil(params.visibleTo) + 1 : candles.length - 1
    };

    kinds.forEach(function (kind, idx) {
      const pane = { y: idx * paneH, h: paneH };
      if (idx > 0) {
        ctx.save();
        ctx.strokeStyle = "rgba(255,255,255,0.08)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, Math.round(pane.y) + 0.5);
        ctx.lineTo(W, Math.round(pane.y) + 0.5);
        ctx.stroke();
        ctx.restore();
      }
      if (kind === "rsi") drawRsiPanel(ctx, pane, candles, analysis, base);
      else if (kind === "stoch") drawStochPanel(ctx, pane, candles, analysis, base);
      else if (kind === "delta") drawDeltaPanel(ctx, pane, candles, analysis, base);
    });
  }

  // ---------------------------------------------------------------------------
  // Contador de cierre de vela (estilo TradingView)
  // ---------------------------------------------------------------------------
  function candleCountdown(timeframe, nowMs) {
    const tfSec = TF_SECONDS[String(timeframe || "M15").toUpperCase()] || 900;
    const nowSec = Math.floor((nowMs != null ? nowMs : Date.now()) / 1000);
    let rem = tfSec - (nowSec % tfSec);
    if (rem <= 0) rem = tfSec;
    const h = Math.floor(rem / 3600);
    const m = Math.floor((rem % 3600) / 60);
    const s = rem % 60;
    const p2 = function (v) { return String(v).padStart(2, "0"); };
    return {
      remaining: rem,
      text: h > 0 ? (h + ":" + p2(m) + ":" + p2(s)) : (p2(m) + ":" + p2(s)),
      label: "⏳ Cierre " + String(timeframe || "M15").toUpperCase() + ": " + (h > 0 ? (h + ":" + p2(m) + ":" + p2(s)) : (p2(m) + ":" + p2(s)))
    };
  }

  function drawCountdown(ctx, params) {
    if (!ctx || !params) return;
    const info = candleCountdown(params.timeframe, params.nowMs);
    const rightEdge = params.rightEdge || (params.width - 70);
    const text = info.label;
    ctx.save();
    ctx.font = "bold 10px 'JetBrains Mono', monospace";
    const tw = ctx.measureText(text).width;
    const padX = 8;
    const h = 22;
    const w = tw + padX * 2;
    // Esquina inferior izquierda del gráfico (sobre la zona del eje de tiempo),
    // para no chocar con la leyenda SMC (arriba) ni con el panel Imbalance (abajo derecha).
    const x = 10;
    const y = Math.max(8, (params.height || 500) - h - 30);
    roundedRect(ctx, x, y, w, h, 6);
    ctx.fillStyle = "rgba(7, 10, 18, 0.88)";
    ctx.fill();
    ctx.strokeStyle = "rgba(0, 240, 255, 0.45)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = "#00f0ff";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x + padX, y + h / 2 + 0.5);
    ctx.restore();
  }

  return {
    DEFAULT_CONFIG: DEFAULT_CONFIG,
    TF_SECONDS: TF_SECONDS,
    mergeConfig: mergeConfig,
    computeRsi: computeRsi,
    computeStochastic: computeStochastic,
    computeVolumeDelta: computeVolumeDelta,
    compute: compute,
    drawAll: drawAll,
    candleCountdown: candleCountdown,
    drawCountdown: drawCountdown
  };
});
