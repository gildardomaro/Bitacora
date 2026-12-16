/**
 * Vercel Serverless Proxy — OANDA v20 Institutional Flow & Candles
 * Mantiene OANDA_API_TOKEN y OANDA_ACCOUNT_ID exclusivamente en el servidor.
 *
 * Endpoints:
 *   GET /api/oanda?action=flow&instrument=GBP_USD
 *   GET /api/oanda?action=candles&instrument=GBP_USD&tf=M15&count=110
 */

const INSTRUMENTS = {
  GBP_USD: {
    key: "GBP/USD",
    raw: "GBP_USD",
    name: "GBP/USD (Libra / Dólar)",
    display: "GBP/USD",
    icon: "💷",
    digits: 5,
    pipMult: 10000
  },
  EUR_USD: {
    key: "EUR/USD",
    raw: "EUR_USD",
    name: "EUR/USD (Euro / Dólar)",
    display: "EUR/USD",
    icon: "🇪🇺",
    digits: 5,
    pipMult: 10000
  },
  XAU_USD: {
    key: "XAU/USD",
    raw: "XAU_USD",
    name: "XAU/USD (Oro / Dólar)",
    display: "XAU/USD (Oro)",
    icon: "🥇",
    digits: 2,
    pipMult: 100
  },
  AUD_USD: {
    key: "AUD/USD",
    raw: "AUD_USD",
    name: "AUD/USD (Dólar Australiano)",
    display: "AUD/USD",
    icon: "🦘",
    digits: 5,
    pipMult: 10000
  }
};

const ALLOWED_TFS = new Set(["H4", "H1", "M30", "M15", "M5", "M1"]);
const FLOW_CANDLE_COUNT = 95; // Unificado con oanda_market_radar.py (95 velas por TF)

function analyzeCandlesTrend(candles) {
  if (!candles || !candles.length) {
    return { trend: "NEUTRAL ⚪", is_bull: true, ema: 0, high: 0, low: 0 };
  }
  const closes = [];
  const highs = [];
  const lows = [];
  for (const c of candles) {
    if (c && c.mid && c.mid.c !== undefined) {
      closes.push(parseFloat(c.mid.c));
      highs.push(parseFloat(c.mid.h));
      lows.push(parseFloat(c.mid.l));
    }
  }
  if (!closes.length) {
    return { trend: "NEUTRAL ⚪", is_bull: true, ema: 0, high: 0, low: 0 };
  }

  const period = Math.min(20, closes.length);
  const k = 2.0 / (period + 1);
  let ema = closes[0];
  for (let i = 1; i < closes.length; i++) {
    ema = closes[i] * k + ema * (1 - k);
  }

  const lastClose = closes[closes.length - 1];
  const isBull = lastClose >= ema;
  return {
    trend: isBull ? "ALCISTA 🟢" : "BAJISTA 🔴",
    is_bull: isBull,
    ema: Number(ema.toFixed(5)),
    high: Math.max(...highs),
    low: Math.min(...lows),
    last_close: lastClose
  };
}

function parseOhlc(candles, digits) {
  const out = [];
  for (const c of candles || []) {
    if (c && c.mid && c.time) {
      const ts = Math.floor(new Date(c.time).getTime() / 1000);
      if (!Number.isNaN(ts)) {
        out.push({
          time: ts,
          open: Number(parseFloat(c.mid.o).toFixed(digits)),
          high: Number(parseFloat(c.mid.h).toFixed(digits)),
          low: Number(parseFloat(c.mid.l).toFixed(digits)),
          close: Number(parseFloat(c.mid.c).toFixed(digits)),
          // Contratos (ticks) de la vela: lo usa el agente de volumen
          volume: Number(c.volume || 0)
        });
      }
    }
  }
  return out;
}

/* ====================================================================== */
/* Respaldo Yahoo Finance (solo cuando OANDA falla: 401 / sin respuesta)  */
/* ====================================================================== */
const YAHOO_SYMBOLS = { GBP_USD: "GBPUSD=X", AUD_USD: "AUDUSD=X", XAU_USD: "GC=F" };
const YAHOO_TFS = {
  M1: { interval: "1m", range: "2d" },
  M5: { interval: "5m", range: "5d" },
  M15: { interval: "15m", range: "10d" },
  M30: { interval: "30m", range: "15d" },
  H1: { interval: "60m", range: "1mo" },
  H4: { interval: "60m", range: "1mo", agg: 4 }
};
const YAHOO_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36";

function yRound(v, digits) { return Number(Number(v).toFixed(digits)); }

async function yahooRaw(symbol, cfg) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${cfg.interval}&range=${cfg.range}&includePrePost=false`;
  const r = await fetch(url, { headers: { "User-Agent": YAHOO_UA, Accept: "application/json" } });
  if (!r.ok) throw new Error("yahoo_http_" + r.status);
  const j = await r.json();
  const res = j && j.chart && j.chart.result && j.chart.result[0];
  if (!res || !res.timestamp || !res.indicators || !res.indicators.quote || !res.indicators.quote[0]) throw new Error("yahoo_sin_datos");
  return res;
}

function yahooParsed(res, digits) {
  const ts = res.timestamp || [];
  const q = (res.indicators.quote && res.indicators.quote[0]) || {};
  const out = [];
  for (let i = 0; i < ts.length; i++) {
    const o = q.open && q.open[i], h = q.high && q.high[i], l = q.low && q.low[i], c = q.close && q.close[i];
    if ([o, h, l, c].some((v) => v === null || v === undefined || !Number.isFinite(Number(v)))) continue;
    out.push({ time: Math.floor(ts[i]), open: yRound(o, digits), high: yRound(h, digits), low: yRound(l, digits), close: yRound(c, digits), volume: Number((q.volume && q.volume[i]) || 0) });
  }
  return out;
}

function aggregate4h(candles) {
  const map = new Map();
  for (const c of candles) {
    const bucket = Math.floor(c.time / 14400) * 14400;
    const b = map.get(bucket);
    if (!b) map.set(bucket, { time: bucket, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume || 0 });
    else {
      b.high = Math.max(b.high, c.high);
      b.low = Math.min(b.low, c.low);
      b.close = c.close;
      b.volume += c.volume || 0;
    }
  }
  return Array.from(map.values()).sort((a, b) => a.time - b.time);
}

async function goldSpot() {
  try {
    const r = await fetch("https://api.gold-api.com/price/XAU", { headers: { "User-Agent": YAHOO_UA } });
    if (!r.ok) return 0;
    const j = await r.json();
    const p = Number(j && j.price);
    return Number.isFinite(p) && p > 500 ? p : 0;
  } catch (_) {
    return 0;
  }
}

async function yahooCandles(raw, tf, count) {
  const sym = YAHOO_SYMBOLS[raw];
  const inst = INSTRUMENTS[raw];
  if (!sym || !inst) return null;
  const cfg = YAHOO_TFS[tf] || YAHOO_TFS.M15;
  const res = await yahooRaw(sym, cfg);
  let parsed = yahooParsed(res, inst.digits);
  if (cfg.agg === 4) parsed = aggregate4h(parsed);
  let nota = "";
  if (raw === "XAU_USD" && parsed.length) {
    const spot = await goldSpot();
    if (spot) {
      const factor = spot / parsed[parsed.length - 1].close;
      if (factor > 0.9 && factor < 1.1) {
        parsed = parsed.map((c) => ({ time: c.time, open: yRound(c.open * factor, 2), high: yRound(c.high * factor, 2), low: yRound(c.low * factor, 2), close: yRound(c.close * factor, 2), volume: c.volume }));
        nota = "Oro: velas COMEX (GC=F) ajustadas al precio spot";
      } else {
        nota = "Oro: velas COMEX (GC=F), referencia";
      }
    }
  }
  if (raw === "XAU_USD" && parsed.length) {
    // GC=F (futuros) llega con ~10 min de retraso: agregar la vela en curso con el spot actual.
    const spotNow = await goldSpot();
    if (spotNow) {
      const secs = { M1: 60, M5: 300, M15: 900, M30: 1800, H1: 3600, H4: 14400 };
      const sec = secs[tf] || 900;
      const bucket = Math.floor(Date.now() / 1000 / sec) * sec;
      const lastC = parsed[parsed.length - 1];
      if (lastC && lastC.time < bucket) {
        parsed.push({ time: bucket, open: lastC.close, high: Math.max(lastC.close, spotNow), low: Math.min(lastC.close, spotNow), close: spotNow, volume: 0 });
      }
    }
  }
  if (!parsed.length) return null;
  const n = Math.min(500, Math.max(20, count || 300));
  const out = parsed.slice(-n);
  return { candles: out, nota, last: out[out.length - 1].close };
}

async function yahooPrice(raw) {
  const inst = INSTRUMENTS[raw];
  if (!inst) return null;
  if (raw === "XAU_USD") {
    const spot = await goldSpot();
    if (spot) return { price: spot, time: Math.floor(Date.now() / 1000), nota: "Oro spot (gold-api)" };
  }
  const sym = YAHOO_SYMBOLS[raw];
  if (!sym) return null;
  const res = await yahooRaw(sym, { interval: "1m", range: "1d" });
  const meta = res.meta || {};
  let pr = Number(meta.regularMarketPrice);
  if (!Number.isFinite(pr) || pr <= 0) {
    const parsed = yahooParsed(res, inst.digits);
    if (parsed.length) pr = parsed[parsed.length - 1].close;
  }
  if (!Number.isFinite(pr) || pr <= 0) return null;
  const t = meta.regularMarketTime ? Math.floor(Number(meta.regularMarketTime)) : Math.floor(Date.now() / 1000);
  return { price: pr, time: t, nota: "Yahoo Finance (spot FX)" };
}

function trendFromParsed(candles) {
  if (!candles || !candles.length) return { trend: "NEUTRAL ⚪", is_bull: true, ema: 0, high: 0, low: 0 };
  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const period = Math.min(20, closes.length);
  const k = 2.0 / (period + 1);
  let ema = closes[0];
  for (let i = 1; i < closes.length; i++) ema = closes[i] * k + ema * (1 - k);
  const last = closes[closes.length - 1];
  const isBull = last >= ema;
  return { trend: isBull ? "ALCISTA 🟢" : "BAJISTA 🔴", is_bull: isBull, ema: Number(ema.toFixed(5)), high: Math.max(...highs), low: Math.min(...lows), last_close: last };
}

async function yahooFlow(raw) {
  const inst = INSTRUMENTS[raw];
  if (!inst) return null;
  const [quote, rH4, rH1, rM30, rM15, rM5] = await Promise.all([
    yahooPrice(raw),
    yahooCandles(raw, "H4", 95),
    yahooCandles(raw, "H1", 95),
    yahooCandles(raw, "M30", 95),
    yahooCandles(raw, "M15", 95),
    yahooCandles(raw, "M5", 95)
  ]);
  if (!quote || !rM15 || !rM15.candles.length) return null;
  const tH4 = trendFromParsed(rH4 && rH4.candles);
  const tH1 = trendFromParsed(rH1 && rH1.candles);
  const tM30 = trendFromParsed(rM30 && rM30.candles);
  const tM15 = trendFromParsed(rM15 && rM15.candles);
  const tM5 = trendFromParsed(rM5 && rM5.candles);
  const price = yRound(quote.price, inst.digits);
  const spreadPips = raw === "XAU_USD" ? 25 : (raw === "AUD_USD" ? 1.0 : 0.8);
  const half = (spreadPips / inst.pipMult) / 2;
  const bid = yRound(price - half, inst.digits);
  const ask = yRound(price + half, inst.digits);
  const h1High = tH1.high || price;
  const h1Low = tH1.low || price;
  const h1Mid = h1High !== h1Low ? (h1High + h1Low) / 2 : price;
  const isDiscount = price < h1Mid;
  const zone = isDiscount ? "DESCUENTO 🟢 (Busca Compras)" : "PREMIUM 🔴 (Busca Ventas)";
  let sBuy = 50, sSell = 50;
  [tH4, tH1, tM30, tM15, tM5].forEach((t) => { if (t.is_bull) sBuy += 8; else sSell += 8; });
  if (isDiscount) sBuy += 15; else sSell += 15;
  const probBuy = Math.round((sBuy / (sBuy + sSell)) * 100);
  const probSell = 100 - probBuy;
  const bias = probBuy >= 53 ? "BULLISH" : (probSell >= 53 ? "BEARISH" : "NEUTRAL");
  const biasDesc = bias === "BULLISH" ? "SESGO INSTITUCIONAL COMPRA" : (bias === "BEARISH" ? "SESGO INSTITUCIONAL VENTA" : "MERCADO EN RANGO / NEUTRAL");
  const cbt = {
    H4: (rH4 && rH4.candles) || [],
    H1: (rH1 && rH1.candles) || [],
    M30: (rM30 && rM30.candles) || [],
    M15: rM15.candles,
    M5: (rM5 && rM5.candles) || []
  };
  const asset = {
    symbol: inst.key,
    raw_symbol: inst.raw,
    name: inst.name,
    display: inst.display,
    icon: inst.icon,
    price, bid, ask,
    spread_pips: spreadPips,
    bias, bias_desc: biasDesc, prob_buy: probBuy, prob_sell: probSell,
    retail_sentiment: {
      long_pct: 50, short_pct: 50, longs_in_loss: 0, shorts_in_loss: 0,
      summary: "Sentimiento minorista OANDA no disponible (token vencido/revocado)."
    },
    order_book: {
      order_long_pct: 50, order_short_pct: 50, top_bsl: [], top_ssl: [],
      bsl_target: yRound(h1High, inst.digits), ssl_target: yRound(h1Low, inst.digits),
      nota: "Order book OANDA no disponible"
    },
    technical_smc: {
      trend_h4: tH4.trend, trend_h1: tH1.trend, trend_m30: tM30.trend, trend_m15: tM15.trend, trend_m5: tM5.trend,
      zone,
      h1_high: yRound(h1High, inst.digits), h1_low: yRound(h1Low, inst.digits), h1_equilibrium: yRound(h1Mid, inst.digits),
      candles_m15: cbt.M15, candles_by_tf: cbt
    },
    data_source: "yahoo_fallback"
  };
  return { asset, quote };
}

const crypto = require("crypto");

const EXPECTED_AUTH_TOKEN = process.env.RADAR_AUTH_TOKEN ||
  "1a442fdc3e588ede068248fb11cc950266fa3642bc132375d12e354d641cd122";

function isAuthorizedRequest(req) {
  const provided = String((req.headers && (req.headers["x-radar-auth"] || req.headers["X-Radar-Auth"])) || "").trim();
  if (!provided || provided.length !== EXPECTED_AUTH_TOKEN.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(EXPECTED_AUTH_TOKEN));
  } catch (_) {
    return false;
  }
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Radar-Auth");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!isAuthorizedRequest(req)) {
    return res.status(401).json({ success: false, error: "Acceso restringido. Inicia sesión para continuar." });
  }

  const token = process.env.OANDA_API_TOKEN;
  const accountId = process.env.OANDA_ACCOUNT_ID;
  const baseUrl = process.env.OANDA_BASE_URL || "https://api-fxpractice.oanda.com/v3";

  if (!token || !accountId) {
    return res.status(503).json({
      error: "OANDA proxy not configured",
      hint: "Configure OANDA_API_TOKEN and OANDA_ACCOUNT_ID in environment variables."
    });
  }

  const action = String((req.query && req.query.action) || "flow").toLowerCase();
  const rawSymbol = String((req.query && req.query.instrument) || "GBP_USD").toUpperCase().replace("/", "_");
  const inst = INSTRUMENTS[rawSymbol];

  if (!inst) {
    return res.status(400).json({ error: "Unsupported instrument" });
  }

  const headers = { Authorization: `Bearer ${token}` };

  try {
    // --- Precio en vivo (respuesta mínima, para el tick del gráfico) -------
    if (action === "price") {
      const pr = await fetch(
        `${baseUrl}/accounts/${accountId}/pricing?instruments=${inst.raw}`,
        { headers }
      );
      if (!pr.ok) {
        try {
          const yp = await yahooPrice(inst.raw);
          if (yp) {
            const half = (inst.raw === "XAU_USD" ? 25 : 0.8) / inst.pipMult / 2;
            return res.status(200).json({
              success: true,
              symbol: inst.key,
              bid: yRound(yp.price - half, inst.digits),
              ask: yRound(yp.price + half, inst.digits),
              mid: yRound(yp.price, inst.digits),
              time: yp.time,
              tradeable: true,
              source: "yahoo",
              fallback: true,
              oanda_status: pr.status,
              nota: yp.nota
            });
          }
        } catch (_) {}
        return res.status(pr.status).json({ success: false, error: "Upstream pricing failed", source: "oanda" });
      }
      const pj = await pr.json();
      const p = (pj.prices && pj.prices[0]) || null;
      if (!p) {
        return res.status(502).json({ success: false, error: "Sin precio" });
      }
      const bid = parseFloat(p.bids && p.bids[0] && p.bids[0].price);
      const ask = parseFloat(p.asks && p.asks[0] && p.asks[0].price);
      const mid = Number.isFinite(bid) && Number.isFinite(ask) ? (bid + ask) / 2 : null;
      const t = p.time ? Math.floor(new Date(p.time).getTime() / 1000) : Math.floor(Date.now() / 1000);
      return res.status(200).json({
        success: true,
        symbol: inst.key,
        bid,
        ask,
        mid,
        time: t,
        tradeable: p.tradeable !== false
      });
    }

    if (action === "candles") {
      const tf = String((req.query && req.query.tf) || "M15").toUpperCase();
      if (!ALLOWED_TFS.has(tf)) {
        return res.status(400).json({ error: "Unsupported timeframe" });
      }
      const count = Math.min(500, Math.max(20, parseInt((req.query && req.query.count) || "300", 10) || 300));
      const rawTo = req.query && req.query.to ? parseInt(String(req.query.to), 10) : 0;
      let url = `${baseUrl}/instruments/${inst.raw}/candles?count=${count}&granularity=${tf}`;
      if (rawTo && Number.isFinite(rawTo) && rawTo > 946684800) {
        url += `&to=${rawTo}`;
      }
      const r = await fetch(url, { headers });
      if (!r.ok) {
        try {
          const y = await yahooCandles(inst.raw, tf, count);
          if (y && y.candles && y.candles.length >= 5) {
            return res.status(200).json({
              success: true,
              symbol: inst.key,
              tf,
              candles: y.candles,
              has_more: !rawTo && y.candles.length >= 15,
              source: "yahoo",
              fallback: true,
              oanda_status: r.status,
              nota: y.nota
            });
          }
        } catch (_) {}
        return res.status(r.status).json({ error: "Upstream candle fetch failed", source: "oanda" });
      }
      const j = await r.json();
      let parsed = parseOhlc(j.candles, inst.digits);
      if (rawTo && Number.isFinite(rawTo) && rawTo > 946684800) {
        parsed = parsed.filter(c => c.time < rawTo);
      }
      return res.status(200).json({
        success: true,
        symbol: inst.key,
        tf,
        candles: parsed,
        has_more: parsed.length >= 15
      });
    }

    // action === "flow": consulta completa unificada (95 velas por TF)
    const [prRes, pbRes, obRes, h4Res, h1Res, m30Res, m15Res, m5Res] = await Promise.all([
      fetch(`${baseUrl}/accounts/${accountId}/pricing?instruments=${inst.raw}`, { headers }),
      fetch(`${baseUrl}/instruments/${inst.raw}/positionBook`, { headers }),
      fetch(`${baseUrl}/instruments/${inst.raw}/orderBook`, { headers }),
      fetch(`${baseUrl}/instruments/${inst.raw}/candles?count=${FLOW_CANDLE_COUNT}&granularity=H4`, { headers }),
      fetch(`${baseUrl}/instruments/${inst.raw}/candles?count=${FLOW_CANDLE_COUNT}&granularity=H1`, { headers }),
      fetch(`${baseUrl}/instruments/${inst.raw}/candles?count=${FLOW_CANDLE_COUNT}&granularity=M30`, { headers }),
      fetch(`${baseUrl}/instruments/${inst.raw}/candles?count=${FLOW_CANDLE_COUNT}&granularity=M15`, { headers }),
      fetch(`${baseUrl}/instruments/${inst.raw}/candles?count=${FLOW_CANDLE_COUNT}&granularity=M5`, { headers })
    ]);

    // Si OANDA falla (401 / sin respuesta), intentar respaldo Yahoo Finance.
    const oandaCoreFail = [prRes, h4Res, h1Res, m30Res, m15Res, m5Res].some((r) => !r || !r.ok);
    if (oandaCoreFail) {
      try {
        const yf = await yahooFlow(inst.raw);
        if (yf && yf.asset) {
          return res.status(200).json({
            success: true,
            synced_at: new Date().toISOString(),
            asset: yf.asset,
            source: "yahoo",
            fallback: true,
            oanda_status: prRes ? prRes.status : 0,
            warning: "OANDA sin autorizacion (token vencido o revocado): order book y sentimiento no disponibles. Precio y velas desde Yahoo Finance (alternativa en vivo)."
          });
        }
      } catch (_) {}
      if ([prRes, pbRes, obRes, h4Res, h1Res, m30Res, m15Res, m5Res].some((r) => r && r.status === 401)) {
        return res.status(401).json({
          success: false,
          error: "OANDA rechazo las credenciales (token vencido o revocado).",
          code: "OANDA_UNAUTHORIZED"
        });
      }
      return res.status(502).json({ success: false, error: "OANDA no respondio y el respaldo Yahoo no estuvo disponible." });
    }

    const prJson = prRes.ok ? await prRes.json() : {};
    const pObj = (prJson.prices && prJson.prices[0]) || {};
    const bid = parseFloat(pObj.closeoutBid || 0);
    const ask = parseFloat(pObj.closeoutAsk || 0);
    let price = bid && ask ? Number(((bid + ask) / 2).toFixed(inst.digits)) : 0;
    const spread_pips = bid && ask ? Number(((ask - bid) * inst.pipMult).toFixed(1)) : 0;

    const pbJson = pbRes.ok ? ((await pbRes.json()).positionBook || {}) : {};
    if (!price && pbJson.price) price = parseFloat(pbJson.price);
    const pbBuckets = pbJson.buckets || [];
    let tLong = 0, tShort = 0, lLoss = 0, sLoss = 0;
    for (const b of pbBuckets) {
      const lp = parseFloat(b.longCountPercent || 0);
      const sp = parseFloat(b.shortCountPercent || 0);
      const bp = parseFloat(b.price || 0);
      tLong += lp;
      tShort += sp;
      if (bp > price) lLoss += lp;
      if (bp < price) sLoss += sp;
    }
    const totPos = tLong + tShort;
    const long_pct = totPos > 0 ? Number(((tLong / totPos) * 100).toFixed(1)) : 50.0;
    const short_pct = totPos > 0 ? Number(((tShort / totPos) * 100).toFixed(1)) : 50.0;
    const longs_in_loss = Number(lLoss.toFixed(1));
    const shorts_in_loss = Number(sLoss.toFixed(1));

    const obJson = obRes.ok ? ((await obRes.json()).orderBook || {}) : {};
    if (!price && obJson.price) price = parseFloat(obJson.price);
    const obBuckets = obJson.buckets || [];
    let obL = 0, obS = 0;
    const nearBsl = [];
    const nearSsl = [];
    for (const b of obBuckets) {
      const bp = parseFloat(b.price || 0);
      const lp = parseFloat(b.longCountPercent || 0);
      const sp = parseFloat(b.shortCountPercent || 0);
      obL += lp;
      obS += sp;
      if (bp > price && bp <= price * 1.03) {
        nearBsl.push({
          price: Number(bp.toFixed(inst.digits)),
          density_pct: Number(lp.toFixed(2)),
          dist_pips: Number(((bp - price) * inst.pipMult).toFixed(1)),
          label: "Buy Stops / BSL"
        });
      }
      if (bp < price && bp >= price * 0.97) {
        nearSsl.push({
          price: Number(bp.toFixed(inst.digits)),
          density_pct: Number(sp.toFixed(2)),
          dist_pips: Number(((price - bp) * inst.pipMult).toFixed(1)),
          label: "Sell Stops / SSL"
        });
      }
    }
    nearBsl.sort((a, b) => b.density_pct - a.density_pct);
    nearSsl.sort((a, b) => b.density_pct - a.density_pct);
    const top_bsl = nearBsl.slice(0, 3);
    const top_ssl = nearSsl.slice(0, 3);
    const totOb = obL + obS;
    const order_long_pct = totOb > 0 ? Number(((obL / totOb) * 100).toFixed(1)) : 50.0;
    const order_short_pct = totOb > 0 ? Number(((obS / totOb) * 100).toFixed(1)) : 50.0;

    const h4Raw = h4Res.ok ? ((await h4Res.json()).candles || []) : [];
    const h1Raw = h1Res.ok ? ((await h1Res.json()).candles || []) : [];
    const m30Raw = m30Res.ok ? ((await m30Res.json()).candles || []) : [];
    const m15Raw = m15Res.ok ? ((await m15Res.json()).candles || []) : [];
    const m5Raw = m5Res.ok ? ((await m5Res.json()).candles || []) : [];

    const tH4 = analyzeCandlesTrend(h4Raw);
    const tH1 = analyzeCandlesTrend(h1Raw);
    const tM30 = analyzeCandlesTrend(m30Raw);
    const tM15 = analyzeCandlesTrend(m15Raw);
    const tM5 = analyzeCandlesTrend(m5Raw);

    const h1_high = tH1.high || price;
    const h1_low = tH1.low || price;
    const h1_mid = h1_high !== h1_low ? (h1_high + h1_low) / 2.0 : price;
    const is_discount = price < h1_mid;
    const zone = is_discount ? "DESCUENTO 🟢 (Busca Compras)" : "PREMIUM 🔴 (Busca Ventas)";

    let sBuy = 50;
    let sSell = 50;
    if (long_pct > 55.0) sSell += Math.trunc((long_pct - 50) * 0.8);
    else if (short_pct > 55.0) sBuy += Math.trunc((short_pct - 50) * 0.8);
    if (order_long_pct > 55.0) sBuy += 10;
    else if (order_short_pct > 55.0) sSell += 10;
    if (tH4.is_bull) sBuy += 10; else sSell += 10;
    if (tH1.is_bull) sBuy += 10; else sSell += 10;
    if (tM15.is_bull) sBuy += 5; else sSell += 5;
    if (is_discount) sBuy += 15; else sSell += 15;

    const prob_buy = Math.round((sBuy / (sBuy + sSell)) * 100);
    const prob_sell = 100 - prob_buy;
    const bias = prob_buy >= 53 ? "BULLISH" : (prob_sell >= 53 ? "BEARISH" : "NEUTRAL");
    const bias_desc = bias === "BULLISH"
      ? "SESGO INSTITUCIONAL COMPRA"
      : (bias === "BEARISH" ? "SESGO INSTITUCIONAL VENTA" : "MERCADO EN RANGO / NEUTRAL");

    const candles_by_tf = {
      H4: parseOhlc(h4Raw, inst.digits),
      H1: parseOhlc(h1Raw, inst.digits),
      M30: parseOhlc(m30Raw, inst.digits),
      M15: parseOhlc(m15Raw, inst.digits),
      M5: parseOhlc(m5Raw, inst.digits)
    };

    const asset = {
      symbol: inst.key,
      raw_symbol: inst.raw,
      name: inst.name,
      display: inst.display,
      icon: inst.icon,
      price,
      bid,
      ask,
      spread_pips,
      bias,
      bias_desc,
      prob_buy,
      prob_sell,
      retail_sentiment: {
        long_pct,
        short_pct,
        longs_in_loss,
        shorts_in_loss,
        summary: `Minoristas ${long_pct}% Comprados vs ${short_pct}% Vendidos. Contrarian Smart Money favorece ${
          long_pct > 60
            ? "VENTA por exceso de compradores atrapados"
            : (short_pct > 60 ? "COMPRA por exceso de vendedores atrapados" : "equilibrio de flujo")
        }.`
      },
      order_book: {
        order_long_pct,
        order_short_pct,
        top_bsl,
        top_ssl,
        bsl_target: top_bsl[0] ? top_bsl[0].price : Number(h1_high.toFixed(inst.digits)),
        ssl_target: top_ssl[0] ? top_ssl[0].price : Number(h1_low.toFixed(inst.digits))
      },
      technical_smc: {
        trend_h4: tH4.trend,
        trend_h1: tH1.trend,
        trend_m30: tM30.trend,
        trend_m15: tM15.trend,
        trend_m5: tM5.trend,
        zone,
        h1_high: Number(h1_high.toFixed(inst.digits)),
        h1_low: Number(h1_low.toFixed(inst.digits)),
        h1_equilibrium: Number(h1_mid.toFixed(inst.digits)),
        candles_m15: candles_by_tf.M15,
        candles_by_tf
      }
    };

    return res.status(200).json({
      success: true,
      synced_at: new Date().toISOString(),
      asset
    });
  } catch (err) {
    return res.status(502).json({ error: "Error consultando feed institucional", detail: String(err && err.message || err) });
  }
};
