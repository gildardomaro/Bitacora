/*!
 * Imbalance Detector — port a JavaScript del indicador "Imbalance Detector [LuxAlgo]"
 * (Pine Script v5, © LuxAlgo, licencia CC BY-NC-SA 4.0)
 * para el gráfico del Radar MARO (Lightweight Charts + canvas overlay).
 *
 * Detecta y dibuja:
 *   - Fair Value Gaps (FVG)      caja rellena al 20% + línea del 50%
 *   - Opening Gaps (OG)          caja rellena al 50% con texto "OG"
 *   - Volume Imbalances (VI)     caja con borde punteado
 * Y calcula las estadísticas de frecuencia y porcentaje de llenado
 * (dashboard) tal como el indicador original.
 *
 * API pública (window.MARO_IMBALANCE):
 *   DEFAULT_CONFIG
 *   mergeConfig(overrides)
 *   calcAtr(candles, period)
 *   compute(candles, overrides)        -> { zones, stats, config, atr }
 *   drawZones(ctx, params)
 *   drawDashboard(ctx, params)
 *   draw(ctx, params)
 */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.MARO_IMBALANCE = api;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";

  // ---------------------------------------------------------------------------
  // Configuración por defecto (equivalente a los inputs del Pine original)
  // ---------------------------------------------------------------------------
  const DEFAULT_CONFIG = {
    fvg: {
      show: true,
      bullColor: "#2157f3",
      bearColor: "#ff1100",
      useWidth: false,     // "Min Width"
      gapWidth: 0,
      method: "Points",    // "Points" | "%" | "ATR"
      extend: 0
    },
    og: {
      show: true,
      bullColor: "#2157f3",
      bearColor: "#ff1100",
      useWidth: false,
      gapWidth: 0,
      method: "Points",
      extend: 0
    },
    vi: {
      show: true,
      bullColor: "#2157f3",
      bearColor: "#ff1100",
      useWidth: false,
      gapWidth: 0,
      method: "Points",
      extend: 5
    },
    dash: {
      show: true,
      location: "Bottom Right", // "Top Right" | "Bottom Right" | "Bottom Left"
      size: "Small"             // "Tiny" | "Small" | "Normal"
    },
    atrPeriod: 200,
    maxBoxes: 500
  };

  function mergeConfig(overrides) {
    const out = {
      fvg: Object.assign({}, DEFAULT_CONFIG.fvg),
      og: Object.assign({}, DEFAULT_CONFIG.og),
      vi: Object.assign({}, DEFAULT_CONFIG.vi),
      dash: Object.assign({}, DEFAULT_CONFIG.dash),
      atrPeriod: DEFAULT_CONFIG.atrPeriod,
      maxBoxes: DEFAULT_CONFIG.maxBoxes
    };
    if (!overrides || typeof overrides !== "object") return out;
    ["fvg", "og", "vi", "dash"].forEach(function (k) {
      if (overrides[k] && typeof overrides[k] === "object") {
        Object.assign(out[k], overrides[k]);
      }
    });
    if (overrides.atrPeriod != null) {
      const p = Number(overrides.atrPeriod);
      out.atrPeriod = isFinite(p) && p >= 1 ? Math.floor(p) : DEFAULT_CONFIG.atrPeriod;
    }
    if (overrides.maxBoxes != null) {
      const m = Number(overrides.maxBoxes);
      out.maxBoxes = isFinite(m) && m >= 1 ? Math.floor(m) : DEFAULT_CONFIG.maxBoxes;
    }
    ["fvg", "og", "vi"].forEach(function (k) {
      const e = Number(out[k].extend);
      out[k].extend = isFinite(e) && e > 0 ? Math.floor(e) : 0;
      const w = Number(out[k].gapWidth);
      out[k].gapWidth = isFinite(w) ? w : 0;
      out[k].useWidth = Boolean(out[k].useWidth);
      const method = String(out[k].method || "Points").toLowerCase();
      out[k].method = method === "%" || method === "pct" || method === "percent"
        ? "%"
        : (method === "atr" ? "ATR" : "Points");
    });
    return out;
  }

  // ---------------------------------------------------------------------------
  // Utilidades
  // ---------------------------------------------------------------------------
  function isNumber(v) {
    return typeof v === "number" && isFinite(v);
  }

  /**
   * ATR de Wilder (equivalente a ta.atr(period) de Pine Script).
   * Devuelve un array alineado a las velas; null mientras no hay historial.
   */
  function calcAtr(candles, period) {
    const n = Array.isArray(candles) ? candles.length : 0;
    const out = new Array(n).fill(null);
    if (!n) return out;
    const p = Math.max(1, Math.floor(Number(period) || 200));
    let sum = 0;
    let count = 0;
    let atr = null;
    for (let i = 0; i < n; i++) {
      const c = candles[i];
      if (!c || !isNumber(c.high) || !isNumber(c.low)) continue;
      let tr;
      if (i === 0 || !candles[i - 1] || !isNumber(candles[i - 1].close)) {
        tr = c.high - c.low;
      } else {
        const pc = candles[i - 1].close;
        tr = Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc));
      }
      count++;
      if (i < p) {
        sum += tr;
        if (count === p) {
          atr = sum / p;
          out[i] = atr;
        }
      } else if (atr !== null) {
        atr = (atr * (p - 1) + tr) / p;
        out[i] = atr;
      }
    }
    return out;
  }

  function makeWidthChecker(cfg, atr) {
    return function (top, bot, i) {
      if (!cfg.useWidth) return true;
      const dist = top - bot;
      const width = Number(cfg.gapWidth) || 0;
      if (cfg.method === "%") {
        return (dist / bot) * 100 > width;
      }
      if (cfg.method === "ATR") {
        const a = atr[i];
        return a !== null && a !== undefined && isFinite(a) && dist > a * width;
      }
      return dist > width;
    };
  }

  function formatPct(filled, count) {
    if (!count) return "—";
    const v = (filled / count) * 100;
    return v.toFixed(2).replace(/\.?0+$/, "") + "%";
  }

  function toRgba(color, alpha) {
    if (typeof color !== "string") return color;
    const s = color.trim();
    let m = /^#([0-9a-f]{3})$/i.exec(s);
    if (m) {
      const h = m[1];
      return "rgba(" +
        parseInt(h[0] + h[0], 16) + "," +
        parseInt(h[1] + h[1], 16) + "," +
        parseInt(h[2] + h[2], 16) + "," + alpha + ")";
    }
    m = /^#([0-9a-f]{6})$/i.exec(s);
    if (m) {
      const h = m[1];
      return "rgba(" +
        parseInt(h.slice(0, 2), 16) + "," +
        parseInt(h.slice(2, 4), 16) + "," +
        parseInt(h.slice(4, 6), 16) + "," + alpha + ")";
    }
    m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(s);
    if (m) return "rgba(" + m[1] + "," + m[2] + "," + m[3] + "," + alpha + ")";
    return color;
  }

  // ---------------------------------------------------------------------------
  // Motor de cálculo (traducción fiel del Pine Script)
  // ---------------------------------------------------------------------------
  function compute(candles, overrides) {
    const cfg = mergeConfig(overrides);
    const stats = {
      fvg: { bullCount: 0, bullFilled: 0, bearCount: 0, bearFilled: 0 },
      og: { bullCount: 0, bullFilled: 0, bearCount: 0, bearFilled: 0 },
      vi: { bullCount: 0, bullFilled: 0, bearCount: 0, bearFilled: 0 }
    };
    const zones = { fvg: [], og: [], vi: [] };
    if (!Array.isArray(candles) || !candles.length) {
      return { zones: zones, stats: stats, config: cfg, atr: [] };
    }

    const n = candles.length;
    const atr = calcAtr(candles, cfg.atrPeriod);
    const widthFvg = makeWidthChecker(cfg.fvg, atr);
    const widthOg = makeWidthChecker(cfg.og, atr);
    const widthVi = makeWidthChecker(cfg.vi, atr);

    // Seguimiento de imbalances pendientes de llenado (bull_filled / bear_filled)
    const trackers = {
      bullFvg: { pending: [], filled: 0 },
      bearFvg: { pending: [], filled: 0 },
      bullOg: { pending: [], filled: 0 },
      bearOg: { pending: [], filled: 0 },
      bullVi: { pending: [], filled: 0 },
      bearVi: { pending: [], filled: 0 }
    };

    function feedBullFilled(tracker, condition, btm, low) {
      if (condition) tracker.pending.unshift(btm);
      for (let k = tracker.pending.length - 1; k >= 0; k--) {
        if (low < tracker.pending[k]) {
          tracker.pending.splice(k, 1);
          tracker.filled += 1;
        }
      }
    }

    function feedBearFilled(tracker, condition, top, high) {
      if (condition) tracker.pending.unshift(top);
      for (let k = tracker.pending.length - 1; k >= 0; k--) {
        if (high > tracker.pending[k]) {
          tracker.pending.splice(k, 1);
          tracker.filled += 1;
        }
      }
    }

    let order = 0;
    let prevBullVi = false;
    let prevBearVi = false;
    let prevBullViBtm = null;
    let prevBearViTop = null;
    let prevBullOg = false;
    let prevBearOg = false;

    for (let i = 0; i < n; i++) {
      const c = candles[i];
      const p1 = i >= 1 ? candles[i - 1] : null;
      const p2 = i >= 2 ? candles[i - 2] : null;

      const bullGapTop = Math.min(c.close, c.open);
      const bullGapBtm = p1 ? Math.max(p1.close, p1.open) : null;
      const bearGapTop = p1 ? Math.min(p1.close, p1.open) : null;
      const bearGapBtm = Math.max(c.close, c.open);

      // ------------------------- Volume Imbalances ---------------------------
      // Bullish
      const bullViCond = Boolean(
        p1 &&
        c.open > p1.close &&
        p1.high > c.low &&
        c.close > p1.close &&
        c.open > p1.open &&
        p1.high < bullGapTop
      );
      const bullVi = Boolean(cfg.vi.show && bullViCond && widthVi(bullGapTop, bullGapBtm, i));
      if (bullVi) {
        stats.vi.bullCount++;
        zones.vi.push({
          kind: "vi", type: "BULL",
          startIdx: i - 1, endIdx: i + cfg.vi.extend,
          top: bullGapTop, bot: bullGapBtm,
          order: order++, startTime: candles[i - 1].time
        });
      }
      feedBullFilled(trackers.bullVi, prevBullVi, prevBullViBtm, c.low);

      // Bearish
      const bearViCond = Boolean(
        p1 &&
        c.open < p1.close &&
        p1.low < c.high &&
        c.close < p1.close &&
        c.open < p1.open &&
        p1.low > bearGapBtm
      );
      const bearVi = Boolean(cfg.vi.show && bearViCond && widthVi(bearGapTop, bearGapBtm, i));
      if (bearVi) {
        stats.vi.bearCount++;
        zones.vi.push({
          kind: "vi", type: "BEAR",
          startIdx: i - 1, endIdx: i + cfg.vi.extend,
          top: bearGapTop, bot: bearGapBtm,
          order: order++, startTime: candles[i - 1].time
        });
      }
      feedBearFilled(trackers.bearVi, prevBearVi, prevBearViTop, c.high);

      // --------------------------- Opening Gaps ------------------------------
      // Bullish
      const bullOg = Boolean(cfg.og.show && p1 && c.low > p1.high && widthOg(bullGapTop, bullGapBtm, i));
      if (bullOg) {
        stats.og.bullCount++;
        zones.og.push({
          kind: "og", type: "BULL",
          startIdx: i - 1, endIdx: i + cfg.og.extend,
          top: bullGapTop, bot: bullGapBtm,
          order: order++, startTime: candles[i - 1].time
        });
      }
      feedBullFilled(trackers.bullOg, bullOg, bullGapBtm, c.low);

      // Bearish
      const bearOg = Boolean(cfg.og.show && p1 && c.high < p1.low && widthOg(bearGapTop, bearGapBtm, i));
      if (bearOg) {
        stats.og.bearCount++;
        zones.og.push({
          kind: "og", type: "BEAR",
          startIdx: i - 1, endIdx: i + cfg.og.extend,
          top: bearGapTop, bot: bearGapBtm,
          order: order++, startTime: candles[i - 1].time
        });
      }
      feedBearFilled(trackers.bearOg, bearOg, bearGapTop, c.high);

      // -------------------------- Fair Value Gaps ----------------------------
      // Bullish
      const bullFvg = Boolean(
        cfg.fvg.show && p2 &&
        c.low > p2.high &&
        p1.close > p2.high &&
        !(bullOg || prevBullOg) &&
        widthFvg(c.low, p2.high, i)
      );
      if (bullFvg) {
        stats.fvg.bullCount++;
        zones.fvg.push({
          kind: "fvg", type: "BULL",
          startIdx: i - 2, endIdx: i + cfg.fvg.extend,
          top: c.low, bot: p2.high,
          avg: (c.low + p2.high) / 2,
          order: order++, startTime: candles[i - 2].time
        });
      }
      feedBullFilled(trackers.bullFvg, bullFvg, p2 ? p2.high : null, c.low);

      // Bearish
      const bearFvg = Boolean(
        cfg.fvg.show && p2 &&
        c.high < p2.low &&
        p1.close < p2.low &&
        !(bearOg || prevBearOg) &&
        widthFvg(p2.low, c.high, i)
      );
      if (bearFvg) {
        stats.fvg.bearCount++;
        zones.fvg.push({
          kind: "fvg", type: "BEAR",
          startIdx: i - 2, endIdx: i + cfg.fvg.extend,
          top: p2.low, bot: c.high,
          avg: (p2.low + c.high) / 2,
          order: order++, startTime: candles[i - 2].time
        });
      }
      feedBearFilled(trackers.bearFvg, bearFvg, p2 ? p2.low : null, c.high);

      // Estado para la siguiente vela (equivalente a los [1] de Pine)
      prevBullVi = bullVi;
      prevBearVi = bearVi;
      prevBullViBtm = bullGapBtm;
      prevBearViTop = bearGapTop;
      prevBullOg = bullOg;
      prevBearOg = bearOg;
    }

    stats.vi.bullFilled = trackers.bullVi.filled;
    stats.vi.bearFilled = trackers.bearVi.filled;
    stats.og.bullFilled = trackers.bullOg.filled;
    stats.og.bearFilled = trackers.bearOg.filled;
    stats.fvg.bullFilled = trackers.bullFvg.filled;
    stats.fvg.bearFilled = trackers.bearFvg.filled;

    return { zones: zones, stats: stats, config: cfg, atr: atr };
  }

  // ---------------------------------------------------------------------------
  // Dibujo sobre el canvas overlay del Radar
  // ---------------------------------------------------------------------------
  function drawZones(ctx, params) {
    const analysis = params && params.analysis;
    if (!analysis || !analysis.zones) return;
    const cfg = params.config || mergeConfig();
    const priceToY = params.priceToY;
    const xForIndex = params.xForIndex;
    const width = params.width;
    const height = params.height;
    const rightEdge = params.rightEdge;
    if (typeof priceToY !== "function" || typeof xForIndex !== "function") return;

    const kinds = ["vi", "og", "fvg"].filter(function (k) {
      return cfg[k] && cfg[k].show;
    });
    if (!kinds.length) return;

    const all = [];
    kinds.forEach(function (k) {
      (analysis.zones[k] || []).forEach(function (z) { all.push(z); });
    });
    if (!all.length) return;
    all.sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
    const maxBoxes = cfg.maxBoxes || 500;
    const selected = all.length > maxBoxes ? all.slice(all.length - maxBoxes) : all;
    const visibleFrom = params.visibleFrom;
    const visibleTo = params.visibleTo;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, rightEdge, height);
    ctx.clip();

    for (let idx = 0; idx < selected.length; idx++) {
      const z = selected[idx];
      if (visibleFrom != null && z.endIdx < visibleFrom - 1) continue;
      if (visibleTo != null && z.startIdx > visibleTo + 1) continue;

      const x1 = xForIndex(z.startIdx);
      const x2 = xForIndex(z.endIdx);
      if (!isNumber(x1) || !isNumber(x2)) continue;
      if (x2 <= x1 || x1 > rightEdge || x2 < 0) continue;
      const y1 = priceToY(z.top);
      const y2 = priceToY(z.bot);
      if (!isNumber(y1) || !isNumber(y2)) continue;
      const boxY = Math.min(y1, y2);
      const boxH = Math.max(1, Math.abs(y2 - y1));
      if (boxY > height || boxY + boxH < 0) continue;

      const isBull = z.type === "BULL";
      const color = isBull ? cfg[z.kind].bullColor : cfg[z.kind].bearColor;

      if (z.kind === "fvg") {
        // bgcolor = color.new(color, 80)  -> 20% de opacidad, sin borde
        ctx.fillStyle = toRgba(color, 0.20);
        ctx.fillRect(x1, boxY, x2 - x1, boxH);
        if (z.avg !== undefined && z.avg !== null) {
          const yAvg = priceToY(z.avg);
          if (isNumber(yAvg)) {
            ctx.save();
            ctx.strokeStyle = toRgba(color, 0.9);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x1, yAvg);
            ctx.lineTo(x2, yAvg);
            ctx.stroke();
            ctx.restore();
          }
        }
      } else if (z.kind === "og") {
        // bgcolor = color.new(color, 50)  -> 50% de opacidad, texto "OG"
        ctx.fillStyle = toRgba(color, 0.50);
        ctx.fillRect(x1, boxY, x2 - x1, boxH);
        if (boxH >= 8 && (x2 - x1) >= 10) {
          ctx.save();
          ctx.fillStyle = "#f8fafc";
          ctx.font = "bold 9px 'JetBrains Mono', monospace";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("OG", (x1 + x2) / 2, boxY + boxH / 2);
          ctx.restore();
        }
      } else if (z.kind === "vi") {
        // borde punteado, sin relleno
        ctx.save();
        ctx.strokeStyle = toRgba(color, 0.9);
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(x1, boxY, Math.max(1, x2 - x1), boxH);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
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

  function drawDashboard(ctx, params) {
    const analysis = params && params.analysis;
    if (!analysis || !analysis.stats) return;
    const cfg = params.config || mergeConfig();
    if (!cfg.dash || !cfg.dash.show) return;
    const kinds = ["fvg", "og", "vi"].filter(function (k) {
      return cfg[k] && cfg[k].show;
    });
    if (!kinds.length) return;

    const labels = { fvg: "FVG", og: "OG", vi: "VI" };
    const sizeName = String(cfg.dash.size || "Small");
    const fs = sizeName === "Tiny" ? 9 : (sizeName === "Normal" ? 11 : 10);
    const rowH = fs + 5;
    const padX = 6;
    const padY = 5;
    const stats = analysis.stats;

    const rows = [];
    rows.push(["", ""].concat(kinds.map(function (k) { return labels[k]; })));
    rows.push(["Bullish", "Frequency"].concat(kinds.map(function (k) { return String(stats[k].bullCount); })));
    rows.push(["", "Filled"].concat(kinds.map(function (k) { return formatPct(stats[k].bullFilled, stats[k].bullCount); })));
    rows.push(["Bearish", "Frequency"].concat(kinds.map(function (k) { return String(stats[k].bearCount); })));
    rows.push(["", "Filled"].concat(kinds.map(function (k) { return formatPct(stats[k].bearFilled, stats[k].bearCount); })));

    ctx.save();
    const fontRegular = fs + "px 'JetBrains Mono', monospace";
    const fontBold = "bold " + fs + "px 'JetBrains Mono', monospace";
    ctx.font = fontRegular;

    const colCount = 2 + kinds.length;
    const colW = new Array(colCount).fill(0);
    rows.forEach(function (row, ri) {
      row.forEach(function (cell, ci) {
        ctx.font = (ri === 0 && ci >= 2) ? fontBold : fontRegular;
        const w = ctx.measureText(cell).width + padX * 2;
        if (w > colW[ci]) colW[ci] = w;
      });
    });
    const totalW = colW.reduce(function (a, b) { return a + b; }, 0);
    const totalH = rows.length * rowH + padY * 2;

    let x;
    let y;
    const loc = String(cfg.dash.location || "Bottom Right");
    if (loc === "Top Right") {
      x = params.rightEdge - 10 - totalW;
      y = 10;
    } else if (loc === "Bottom Left") {
      x = 12;
      y = params.height - 12 - totalH;
    } else {
      x = params.rightEdge - 10 - totalW;
      y = params.height - 12 - totalH;
    }
    x = Math.max(2, x);
    y = Math.max(2, y);

    drawRoundedRect(ctx, x, y, totalW, totalH, 6);
    ctx.fillStyle = "rgba(30, 34, 45, 0.92)";
    ctx.fill();
    ctx.strokeStyle = "#373a46";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    rows.forEach(function (row, ri) {
      let cx = x;
      row.forEach(function (cell, ci) {
        let color = "#f8fafc";
        let font = fontRegular;
        if (ri === 0 && ci >= 2) {
          font = fontBold;
        } else if (ri >= 1 && ci < 2) {
          // Etiquetas Bullish / Bearish / Frequency / Filled (colores Pine)
          color = ri <= 2 ? "#089981" : "#f23645";
        } else if (ri >= 1 && ci >= 2) {
          const kind = kinds[ci - 2];
          color = ri <= 2 ? cfg[kind].bullColor : cfg[kind].bearColor;
        }
        ctx.font = font;
        ctx.fillStyle = color;
        ctx.fillText(cell, cx + padX, y + padY + ri * rowH + rowH / 2);
        cx += colW[ci];
      });
    });
    ctx.restore();
  }

  function draw(ctx, params) {
    drawZones(ctx, params);
    drawDashboard(ctx, params);
  }

  return {
    DEFAULT_CONFIG: DEFAULT_CONFIG,
    mergeConfig: mergeConfig,
    calcAtr: calcAtr,
    compute: compute,
    computeImbalanceDetector: compute,
    drawZones: drawZones,
    drawDashboard: drawDashboard,
    draw: draw,
    formatPct: formatPct
  };
});
