/**
 * TEMPORAL — sonda de fuentes alternativas de velas (para ver que se puede
 * alcanzar desde Vercel cuando OANDA falla). Se elimina despues de decidir.
 */
module.exports = async function handler(req, res) {
  const tests = {
    yahoo_gbp: "https://query1.finance.yahoo.com/v8/finance/chart/GBPUSD=X?interval=15m&range=5d",
    yahoo_xau: "https://query1.finance.yahoo.com/v8/finance/chart/XAUUSD=X?interval=15m&range=5d",
    yahoo_gc: "https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=15m&range=5d",
    yahoo_aud: "https://query1.finance.yahoo.com/v8/finance/chart/AUDUSD=X?interval=15m&range=5d",
    stooq_l: "https://stooq.com/q/l/?s=gbpusd&f=sd2t2ohlcv&h&e=csv",
    stooq_d: "https://stooq.com/q/d/l/?s=gbpusd&i=d",
    dukascopy: "https://freeserv.dukascopy.com/2.0/index.php?path=chart/json3&instrument=GBP/USD&offer_side=B&interval=15MIN&splits=true&stocks=true&limit=20",
    twelvedata: "https://api.twelvedata.com/time_series?symbol=GBP/USD&interval=15min&outputsize=10&apikey=demo",
    alphavantage: "https://www.alphavantage.co/query?function=FX_INTRADAY&from_symbol=GBP&to_symbol=USD&interval=15min&apikey=demo",
    goldapi: "https://api.gold-api.com/price/XAU",
    erapi: "https://open.er-api.com/v6/latest/USD",
  };
  const out = {};
  for (const [k, u] of Object.entries(tests)) {
    try {
      const r = await fetch(u, { headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" } });
      const t = await r.text();
      out[k] = { status: r.status, len: t.length, head: t.slice(0, 140) };
    } catch (e) {
      out[k] = { err: String((e && e.message) || e) };
    }
  }
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json(out);
};
