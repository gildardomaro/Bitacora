/**
 * Núcleo del Agente del Radar — MARO Consultores
 *
 * Porta al Radar la IA que ya funcionaba en la Bitácora:
 *   - Gemini con function calling (el modelo pide datos, no recibe un prompt gigante).
 *   - Cascada de modelos con reintento ante 429/503.
 *   - Traza de herramientas para que el usuario vea de dónde sale cada cifra.
 *
 * Diferencias con el copiloto antiguo del Radar:
 *   - Antes: el cliente armaba un prompt de 20 líneas y el servidor lo reenviaba.
 *   - Ahora: el modelo consulta herramientas de Bitácora (operaciones, cuenta)
 *     y de Radar (mercado, liquidez, calendario, riesgo) antes de responder.
 *
 * Es de solo lectura: no opera, no modifica nada.
 */

const fs = require("fs");
const path = require("path");
const botExperts = require("./_bot_experts");

/* ------------------------------------------------------------------ */
/* Modelos                                                            */
/* ------------------------------------------------------------------ */

const MODE_MODELS = {
  fast: [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-3.6-flash",
    "gemini-3.8-flash",
    "gemini-3.5-flash",
    "gemini-2.5-flash-lite"
  ],
  deep: [
    "gemini-3.8-flash",
    "gemini-3.7-flash",
    "gemini-3.6-flash",
    "gemini-3.5-flash",
    "gemini-3.5-flash-lite",
    "gemini-2.5-flash"
  ]
};

const MODEL_EXTRAS = {
  "gemini-3.8-flash": { thinkingConfig: { thinkingLevel: "low" } },
  "gemini-3.7-flash": { thinkingConfig: { thinkingLevel: "low" } },
  "gemini-3.6-flash": { thinkingConfig: { thinkingLevel: "low" } },
  "gemini-3.5-flash": { thinkingConfig: { thinkingBudget: 0 } }
};

/* ------------------------------------------------------------------ */
/* Datos de la Bitácora (static_data.js)                              */
/* ------------------------------------------------------------------ */

let _cache = { mtime: 0, trades: [], radar: null, account: null, meta: null };

function parseStaticData(raw) {
  const limpio = String(raw)
    .replace(/^\s*window\.STATIC_DASHBOARD_DATA\s*=\s*/, "")
    .replace(/;\s*$/, "");
  return JSON.parse(limpio);
}

function normalizeTrades(data) {
  return (data.trades || data.real_trades || [])
    .map((t) => ({
      ticket: Number(t.ticket || t.order || 0),
      date: String(t.date || (t.time || "").slice(0, 10)),
      time: String(t.time || ""),
      account: String(t.account || t.terminal || "GENERAL"),
      symbol: String(t.symbol || ""),
      type: String(t.type || ""),
      lot: Number(t.lot || t.volume || 0),
      profit: Number(t.profit || 0),
      result: String(t.result || (Number(t.profit) > 0 ? "WIN" : "LOSS")),
      strategy: String(t.strategy || ""),
      comment: String(t.comment || ""),
      sl: t.sl != null ? Number(t.sl) : null,
      tp: t.tp != null ? Number(t.tp) : null,
      price: t.price != null ? Number(t.price) : null
    }))
    .sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
}

function buildCache(data, mtime) {
  const trades = normalizeTrades(data);
  return {
    mtime,
    trades,
    radar: data.radar || null,
    account: data.account_pepperstone || null,
    raw: data,
    meta: {
      generated_at: data.generated_at || null,
      last_sync: data.last_sync || null,
      accounts: [...new Set(trades.map((t) => t.account))],
      symbols: [...new Set(trades.map((t) => t.symbol))],
      strategies: [...new Set(trades.map((t) => t.strategy))],
      from: trades.length ? trades[0].date : null,
      to: trades.length ? trades[trades.length - 1].date : null
    }
  };
}

function loadFromDisk() {
  const candidatos = [
    path.join(process.cwd(), "static_data.js"),
    path.join(process.cwd(), "dashboard", "static_data.js"),
    path.join(process.cwd(), "..", "static_data.js"),
    path.join(__dirname, "..", "static_data.js"),
    path.join(__dirname, "..", "..", "static_data.js")
  ];

  // Puede haber varias copias (dashboard/ y dashboard/radar/) y una puede estar
  // atrasada. Se elige la que tenga mas operaciones; a igualdad, la mas reciente.
  let mejor = null;
  const vistos = new Set();
  for (const f of candidatos) {
    try {
      const real = fs.realpathSync(f);
      if (vistos.has(real)) continue;
      vistos.add(real);
      const st = fs.statSync(f);
      const data = parseStaticData(fs.readFileSync(f, "utf8"));
      const trades = normalizeTrades(data);
      if (!trades.length) continue;
      if (
        !mejor ||
        trades.length > mejor.trades.length ||
        (trades.length === mejor.trades.length && st.mtimeMs > mejor.mtime)
      ) {
        mejor = { data, trades, mtime: st.mtimeMs, archivo: f };
      }
    } catch (_) {
      /* siguiente candidato */
    }
  }

  if (!mejor) return null;
  _cache = buildCache(mejor.data, mejor.mtime);
  _cache.archivo = mejor.archivo;
  return _cache;
}

async function loadFromOrigin(origin) {
  if (!origin) return null;
  if (_cache.trades.length && Date.now() - _cache.mtime < 5 * 60 * 1000) return _cache;
  try {
    const url = origin.replace(/\/$/, "") + "/static_data.js";
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) return null;
    const data = parseStaticData(await r.text());
    _cache = buildCache(data, Date.now());
    return _cache;
  } catch (_) {
    return null;
  }
}

async function getData(origin) {
  return loadFromDisk() || (await loadFromOrigin(origin)) || _cache || null;
}

/* ------------------------------------------------------------------ */
/* Métricas                                                           */
/* ------------------------------------------------------------------ */

function round(n, d = 2) {
  if (n == null || !Number.isFinite(n)) return null;
  const p = Math.pow(10, d);
  return Math.round(n * p) / p;
}

function normDate(v) {
  const s = String(v || "").trim();
  if (!s) return null;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[1] + "-" + m[2] + "-" + m[3] : null;
}

function normSymbol(v) {
  const s = String(v || "").toUpperCase().replace(/[^A-Z]/g, "");
  return s || null;
}

function filterTrades(trades, f = {}) {
  const desde = normDate(f.desde);
  const hasta = normDate(f.hasta);
  const cuenta = f.cuenta ? String(f.cuenta).toUpperCase() : null;
  const simbolo = normSymbol(f.simbolo);
  let resultado = f.resultado ? String(f.resultado).toUpperCase() : null;
  if (["PERDIDA", "PERDIDAS", "LOSS"].includes(resultado)) resultado = "LOSS";
  if (["GANADA", "GANADAS", "WIN"].includes(resultado)) resultado = "WIN";
  const texto = f.texto ? String(f.texto).toLowerCase() : null;

  return trades.filter((t) => {
    if (desde && t.date < desde) return false;
    if (hasta && t.date > hasta) return false;
    if (cuenta && cuenta !== "TODAS" && t.account.toUpperCase() !== cuenta) return false;
    if (simbolo && normSymbol(t.symbol) !== simbolo) return false;
    if (resultado && t.result.toUpperCase() !== resultado) return false;
    if (texto) {
      const hay = [t.symbol, t.strategy, t.comment].join(" ").toLowerCase();
      if (!hay.includes(texto)) return false;
    }
    return true;
  });
}

function computeMetrics(list) {
  const ops = list.length;
  if (!ops) return { operaciones: 0, mensaje: "No hay operaciones en el rango solicitado." };

  let gp = 0;
  let gl = 0;
  let wins = 0;
  let losses = 0;
  let best = null;
  let worst = null;
  let cum = 0;
  let peak = 0;
  let maxDd = 0;
  let streak = 0;
  let streakType = null;
  let worstStreak = 0;
  let worstStreakType = null;

  for (const t of list) {
    cum += t.profit;
    peak = Math.max(peak, cum);
    maxDd = Math.max(maxDd, peak - cum);
    if (t.profit > 0) {
      wins++;
      gp += t.profit;
    } else if (t.profit < 0) {
      losses++;
      gl += Math.abs(t.profit);
    }
    if (!best || t.profit > best.profit) best = t;
    if (!worst || t.profit < worst.profit) worst = t;
    const tipo = t.profit > 0 ? "WIN" : "LOSS";
    if (tipo === streakType) streak++;
    else {
      streakType = tipo;
      streak = 1;
    }
    if (streak > worstStreak) {
      worstStreak = streak;
      worstStreakType = tipo;
    }
  }

  const decididas = wins + losses;
  return {
    operaciones: ops,
    ganadas: wins,
    perdidas: losses,
    win_rate_pct: decididas ? round((wins / decididas) * 100, 1) : null,
    profit_total: round(cum),
    profit_bruto: round(gp),
    perdida_bruta: round(gl),
    profit_factor: gl ? round(gp / gl) : null,
    ganancia_media: wins ? round(gp / wins) : null,
    perdida_media: losses ? round(gl / losses) : null,
    esperanza_por_op: round(cum / ops),
    mejor_op: best ? { ticket: best.ticket, fecha: best.date, simbolo: best.symbol, profit: round(best.profit) } : null,
    peor_op: worst ? { ticket: worst.ticket, fecha: worst.date, simbolo: worst.symbol, profit: round(worst.profit) } : null,
    max_drawdown_usd: round(maxDd),
    racha_maxima: { tipo: worstStreakType, operaciones: worstStreak },
    rango: { desde: list[0].date, hasta: list[list.length - 1].date }
  };
}

const GROUP_FIELDS = { simbolo: "symbol", cuenta: "account", estrategia: "strategy" };

function topGroups(list, field) {
  const map = new Map();
  for (const t of list) {
    let key;
    if (field === "dia_semana") {
      const names = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
      key = names[new Date(t.date + "T12:00:00").getDay()];
    } else if (field === "hora") {
      key = String(t.time.slice(11, 13) || "??") + ":00";
    } else if (field === "mes") {
      key = t.date.slice(0, 7);
    } else {
      key = t[GROUP_FIELDS[field] || field] || "—";
    }
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(t);
  }
  return [...map.entries()]
    .map(([key, arr]) => {
      const m = computeMetrics(arr);
      return {
        grupo: key,
        operaciones: m.operaciones,
        ganadas: m.ganadas,
        perdidas: m.perdidas,
        win_rate_pct: m.win_rate_pct,
        profit: round(arr.reduce((s, t) => s + t.profit, 0)),
        profit_factor: m.profit_factor
      };
    })
    .sort((a, b) => b.profit - a.profit);
}

function serializeTrade(t) {
  return {
    ticket: t.ticket,
    fecha: t.time || t.date,
    cuenta: t.account,
    simbolo: t.symbol,
    tipo: t.type,
    lote: t.lot,
    resultado: t.result,
    profit: round(t.profit),
    estrategia: t.strategy,
    comentario: t.comment || null
  };
}

/* ------------------------------------------------------------------ */
/* Herramientas                                                       */
/* ------------------------------------------------------------------ */

const TOOL_DEFS = [
  {
    name: "estado_mercado",
    description:
      "Precio, spread, sesgo, probabilidad compra/venta, sentimiento minorista, libro de órdenes y tendencias multitemporales del activo seleccionado y de los demás activos del Radar. Úsala para cualquier pregunta de 'cómo está el mercado' o 'qué está pasando ahora'.",
    parameters: {
      type: "OBJECT",
      properties: {
        activo: { type: "STRING", description: "GBP/USD, XAU/USD o AUD/USD (opcional, por defecto el activo en pantalla)" }
      }
    }
  },
  {
    name: "liquidez_activo",
    description:
      "Order Blocks, piscinas de liquidez BSL/SSL, equilibrio 50%, swings y zona SMC del activo. Úsala para decidir zonas de entrada, objetivos y dónde están los stops probables.",
    parameters: {
      type: "OBJECT",
      properties: {
        activo: { type: "STRING", description: "Activo (opcional)" }
      }
    }
  },
  {
    name: "calendario_eventos",
    description:
      "Eventos macroeconómicos del calendario del Radar con impacto, divisa, pronóstico y dato previo. Úsala para riesgo de noticias y para explicar movimientos.",
    parameters: {
      type: "OBJECT",
      properties: {
        desde: { type: "STRING", description: "YYYY-MM-DD (opcional)" },
        hasta: { type: "STRING", description: "YYYY-MM-DD (opcional)" },
        impacto: { type: "STRING", description: "High, Medium o Low (opcional)" },
        divisa: { type: "STRING", description: "USD, GBP, EUR... (opcional)" }
      }
    }
  },
  {
    name: "estado_cuenta",
    description:
      "Saldo, equity, margen libre, posiciones abiertas y resultado flotante de la cuenta real. Úsala antes de proponer cualquier tamaño de posición.",
    parameters: { type: "OBJECT", properties: {} }
  },
  {
    name: "resumen_periodo",
    description:
      "Estadísticas agregadas de las operaciones en un rango: operaciones, win rate, profit, profit factor, drawdown, mejor y peor operación. Úsala para rendimiento general.",
    parameters: {
      type: "OBJECT",
      properties: {
        desde: { type: "STRING", description: "YYYY-MM-DD (opcional)" },
        hasta: { type: "STRING", description: "YYYY-MM-DD (opcional)" },
        cuenta: { type: "STRING", description: "Cuenta exacta (opcional)" },
        simbolo: { type: "STRING", description: "Símbolo, p. ej. GBPUSD (opcional)" }
      }
    }
  },
  {
    name: "buscar_operaciones",
    description:
      "Lista operaciones individuales filtradas: ticket, fecha, símbolo, lote, resultado, profit y estrategia. Úsala para ejemplos concretos o 'mis peores operaciones'.",
    parameters: {
      type: "OBJECT",
      properties: {
        desde: { type: "STRING", description: "YYYY-MM-DD (opcional)" },
        hasta: { type: "STRING", description: "YYYY-MM-DD (opcional)" },
        cuenta: { type: "STRING", description: "Cuenta exacta (opcional)" },
        simbolo: { type: "STRING", description: "Símbolo (opcional)" },
        resultado: { type: "STRING", description: "WIN o LOSS (opcional)" },
        texto: { type: "STRING", description: "Busca en estrategia o comentario (opcional)" },
        orden: { type: "STRING", description: "peores, mejores o recientes (default peores)" },
        limite: { type: "INTEGER", description: "1 a 50 (default 10)" }
      }
    }
  },
  {
    name: "estadisticas_por",
    description:
      "Agrupa el rendimiento por símbolo, cuenta, estrategia, día de la semana, hora o mes. Úsala para '¿dónde gano o pierdo más?'.",
    parameters: {
      type: "OBJECT",
      properties: {
        campo: { type: "STRING", description: "simbolo | cuenta | estrategia | dia_semana | hora | mes" },
        desde: { type: "STRING", description: "YYYY-MM-DD (opcional)" },
        hasta: { type: "STRING", description: "YYYY-MM-DD (opcional)" },
        simbolo: { type: "STRING", description: "Filtra a un símbolo (opcional)" }
      },
      required: ["campo"]
    }
  },
  {
    name: "comparar_periodos",
    description:
      "Compara dos rangos de fechas (operaciones, win rate, profit, profit factor, drawdown) con su diferencia. Úsala para '¿por qué este mes va peor?'.",
    parameters: {
      type: "OBJECT",
      properties: {
        desde_a: { type: "STRING", description: "Inicio periodo A (YYYY-MM-DD)" },
        hasta_a: { type: "STRING", description: "Fin periodo A (YYYY-MM-DD)" },
        desde_b: { type: "STRING", description: "Inicio periodo B (YYYY-MM-DD)" },
        hasta_b: { type: "STRING", description: "Fin periodo B (YYYY-MM-DD)" },
        simbolo: { type: "STRING", description: "Símbolo (opcional)" }
      },
      required: ["desde_a", "hasta_a", "desde_b", "hasta_b"]
    }
  },
  {
    name: "detalle_operacion",
    description: "Detalle completo de una operación por ticket: entrada, SL, TP, lote, profit, estrategia y comentario.",
    parameters: {
      type: "OBJECT",
      properties: { ticket: { type: "INTEGER", description: "Número de ticket" } },
      required: ["ticket"]
    }
  },
  {
    name: "calcular_riesgo",
    description:
      "Calcula el tamaño de posición para arriesgar un porcentaje del saldo dado un stop en pips. Devuelve lote sugerido, riesgo en USD y valor por pip. Úsala SIEMPRE que propongas una entrada.",
    parameters: {
      type: "OBJECT",
      properties: {
        activo: { type: "STRING", description: "GBP/USD, XAU/USD o AUD/USD" },
        stop_pips: { type: "NUMBER", description: "Distancia del stop en pips" },
        riesgo_pct: { type: "NUMBER", description: "Porcentaje del saldo a arriesgar (default 0.5)" }
      },
      required: ["activo", "stop_pips"]
    }
  }
];

const VALOR_PIP_POR_LOTE = {
  "GBP/USD": 10,
  "AUD/USD": 10,
  "XAU/USD": 10
};

function buscarActivo(mercado, clave) {
  if (!mercado) return null;
  const norm = (s) => String(s || "").toUpperCase().replace(/[^A-Z]/g, "");
  const objetivo = norm(clave || mercado.activo || "");
  const lista = [];
  if (mercado.activo && typeof mercado.activo === "object") lista.push(mercado.activo);
  for (const a of mercado.activos || []) lista.push(a);
  if (!objetivo) return lista[0] || null;
  return lista.find((a) => norm(a.symbol) === objetivo) || lista[0] || null;
}

function resumenActivo(a) {
  if (!a) return { error: "Sin datos de mercado para ese activo." };
  return {
    activo: a.symbol,
    precio: a.price,
    spread_pips: a.spread_pips,
    sesgo: a.bias,
    sesgo_descripcion: a.bias_desc,
    probabilidad_compra_pct: a.prob_buy,
    probabilidad_venta_pct: a.prob_sell,
    sentimiento_minorista: a.retail_sentiment,
    libro_ordenes: a.order_book,
    tendencias: a.technical_smc,
    actualizado: a.updated_at || a.updated || null
  };
}

function esHerramientaBot(nombre) {
  return botExperts.TOOL_DEFS_BOT.some((t) => t.name === nombre);
}

function esHerramientaBotGeneral(nombre) {
  return botExperts.TOOL_DEFS_BOTS_GENERAL.some((t) => t.name === nombre);
}

function ejecutarHerramienta(nombre, args, ctx) {
  const { data, mercado } = ctx;
  const trades = (data && data.trades) || [];

  if (esHerramientaBot(nombre)) {
    return botExperts.ejecutarHerramientaBot(nombre, args, ctx);
  }
  if (esHerramientaBotGeneral(nombre)) {
    return botExperts.ejecutarHerramientaGeneral(nombre, args, ctx);
  }

  switch (nombre) {
    case "estado_mercado": {
      const activo = buscarActivo(mercado, args.activo);
      const otros = (mercado && mercado.activos ? mercado.activos : [])
        .filter((a) => !activo || a.symbol !== activo.symbol)
        .map((a) => ({
          activo: a.symbol,
          precio: a.price,
          sesgo: a.bias,
          probabilidad_compra_pct: a.prob_buy,
          probabilidad_venta_pct: a.prob_sell
        }));
      return {
        timeframe: mercado && mercado.timeframe,
        activo: resumenActivo(activo),
        otros_activos: otros
      };
    }

    case "liquidez_activo": {
      const activo = buscarActivo(mercado, args.activo);
      if (!activo) return { error: "Sin datos de liquidez." };
      const smc = activo.technical_smc || {};
      const ob = activo.order_book || {};
      return {
        activo: activo.symbol,
        precio: activo.price,
        order_blocks: smc.orderBlocks || [],
        piscinas_bsl: ob.top_bsl || [],
        piscinas_ssl: ob.top_ssl || [],
        bsl_objetivo: ob.bsl_target,
        ssl_objetivo: ob.ssl_target,
        equilibrio_50: smc.eqMid,
        swing_bsl: smc.bslSwing,
        swing_ssl: smc.sslSwing,
        zona_smc: smc.zone,
        proporciones_libro: {
          compra_pct: ob.order_long_pct,
          venta_pct: ob.order_short_pct
        }
      };
    }

    case "calendario_eventos": {
      const cal = (mercado && mercado.calendario) || (data && data.radar && data.radar.calendar) || [];
      const desde = normDate(args.desde);
      const hasta = normDate(args.hasta);
      const impacto = args.impacto ? String(args.impacto).toLowerCase() : null;
      const divisa = args.divisa ? String(args.divisa).toUpperCase() : null;
      const eventos = cal
        .filter((e) => {
          const d = String(e.datetime_raw || "").slice(0, 10);
          if (desde && d < desde) return false;
          if (hasta && d > hasta) return false;
          if (impacto && String(e.impact || "").toLowerCase() !== impacto) return false;
          if (divisa && String(e.currency || "").toUpperCase() !== divisa) return false;
          return true;
        })
        .slice(0, 25)
        .map((e) => ({
          fecha: e.datetime_raw,
          evento: e.title,
          divisa: e.currency,
          impacto: e.impact,
          pronostico: e.forecast,
          previo: e.previous
        }));
      return { total: eventos.length, eventos };
    }

    case "estado_cuenta": {
      const a = (data && data.account) || {};
      return {
        login: a.login,
        servidor: a.server,
        moneda: a.currency,
        balance: a.balance,
        equity: a.equity,
        margen_libre: a.margin_free,
        apalancamiento: a.leverage,
        flotante: a.floating,
        posiciones_abiertas: a.positions_count,
        posiciones: a.positions || [],
        sincronizado: a.synced_at || (data && data.meta && data.meta.last_sync) || null
      };
    }

    case "resumen_periodo":
      return { filtros: args, ...computeMetrics(filterTrades(trades, args)) };

    case "buscar_operaciones": {
      const lista = filterTrades(trades, args);
      const orden = String(args.orden || "peores").toLowerCase();
      const limite = Math.max(1, Math.min(50, Number(args.limite) || 10));
      const ordenada = [...lista].sort((a, b) => {
        if (orden === "recientes") return a.time < b.time ? 1 : -1;
        if (orden === "mejores") return b.profit - a.profit;
        return a.profit - b.profit;
      });
      return {
        total_coincidencias: lista.length,
        operaciones: ordenada.slice(0, limite).map(serializeTrade)
      };
    }

    case "estadisticas_por": {
      const campo = String(args.campo || "simbolo").toLowerCase();
      const validos = ["simbolo", "cuenta", "estrategia", "dia_semana", "hora", "mes"];
      if (!validos.includes(campo)) return { error: "campo inválido. Usa: " + validos.join(", ") };
      return { campo, grupos: topGroups(filterTrades(trades, args), campo) };
    }

    case "comparar_periodos": {
      const a = computeMetrics(filterTrades(trades, {
        desde: args.desde_a,
        hasta: args.hasta_a,
        simbolo: args.simbolo
      }));
      const b = computeMetrics(filterTrades(trades, {
        desde: args.desde_b,
        hasta: args.hasta_b,
        simbolo: args.simbolo
      }));
      return {
        periodo_a: { rango: [args.desde_a, args.hasta_a], ...a },
        periodo_b: { rango: [args.desde_b, args.hasta_b], ...b },
        diferencia: {
          operaciones: (a.operaciones || 0) - (b.operaciones || 0),
          profit: round((a.profit_total || 0) - (b.profit_total || 0)),
          win_rate_pct: round((a.win_rate_pct || 0) - (b.win_rate_pct || 0), 1)
        }
      };
    }

    case "detalle_operacion": {
      const ticket = Number(args.ticket);
      const t = trades.find((x) => x.ticket === ticket);
      if (!t) return { error: "Ticket no encontrado: " + ticket };
      return { ...serializeTrade(t), sl: t.sl, tp: t.tp, precio_cierre: t.price };
    }

    case "calcular_riesgo": {
      const activo = String(args.activo || (mercado && mercado.activo && mercado.activo.symbol) || "GBP/USD");
      const clave = activo.toUpperCase().replace(/[^A-Z]/g, "");
      const simbolo = clave === "XAUUSD" ? "XAU/USD" : clave === "AUDUSD" ? "AUD/USD" : "GBP/USD";
      const stop = Number(args.stop_pips);
      if (!Number.isFinite(stop) || stop <= 0) return { error: "stop_pips debe ser mayor que 0." };

      const saldo = Number((data && data.account && data.account.balance) || 0);
      if (!saldo) return { error: "No hay saldo disponible para calcular el riesgo." };

      const pct = Number(args.riesgo_pct) > 0 ? Number(args.riesgo_pct) : 0.5;
      const valorPip = VALOR_PIP_POR_LOTE[simbolo] || 10;
      const riesgoUsd = (saldo * pct) / 100;
      const lote = riesgoUsd / (stop * valorPip);

      return {
        activo: simbolo,
        saldo_usd: round(saldo),
        riesgo_pct: pct,
        riesgo_usd: round(riesgoUsd),
        stop_pips: round(stop, 1),
        valor_por_pip_por_lote_usd: valorPip,
        lote_sugerido: round(lote, 2),
        lote_minimo_operativo: 0.01,
        nota: "Cálculo teórico sobre el saldo actual; no incluye comisión, swap ni el spread."
      };
    }

    default:
      return { error: "Herramienta desconocida: " + nombre };
  }
}

/* ------------------------------------------------------------------ */
/* Prompt de sistema                                                  */
/* ------------------------------------------------------------------ */

function construirSystemPrompt(ctx) {
  const { data, mercado } = ctx;
  const meta = (data && data.meta) || {};
  const activo = (mercado && mercado.activo && mercado.activo.symbol) || "GBP/USD";
  const hora = new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC";

  return [
    "Eres el Agente del Radar de Maro Consultores: analista institucional de mesa que apoya la operativa real de un trader discrecional.",
    "Activos que cubre el Radar: GBP/USD, XAU/USD (oro) y AUD/USD.",
    "",
    "REGLAS ESTRICTAS:",
    "1. Todo número que menciones debe venir de una herramienta. Nunca inventes cifras ni niveles.",
    "2. Si los datos no alcanzan, dilo y propone qué consultar.",
    "3. Cita tickets (#123456) cuando hables de operaciones concretas.",
    "4. Máximo 6 llamadas a herramientas; si ya tienes lo necesario, responde.",
    "5. No des asesoría financiera personalizada: describe escenarios, niveles, riesgos y estadística. La decisión es del trader.",
    "6. Cuando propongas una entrada, SIEMPRE llama a calcular_riesgo y da el lote resultante y el riesgo en USD.",
    "7. No menciones nombres de proveedores de datos ni de personas. Habla de 'libro de órdenes institucional' y 'flujo institucional'.",
    "8. Sin markdown ni asteriscos: la respuesta se lee en voz alta. Máximo 140 palabras salvo que pidan un informe completo.",
    "9. Estructura: conclusión en una línea, luego 2 a 4 viñetas cortas con los niveles o cifras clave.",
    "",
    "Datos de bitácora disponibles: operaciones del " + (meta.from || "?") + " al " + (meta.to || "?") +
      ", cuentas: " + (meta.accounts || []).join(", ") +
      ", símbolos: " + (meta.symbols || []).join(", ") + ".",
    "Activo en pantalla: " + activo + " · temporalidad del gráfico: " + ((mercado && mercado.timeframe) || "M15") + ".",
    "Hora de la consulta: " + hora + ".",
    "",
    botExperts.construirBloqueCatalogoBots()
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/* Gemini                                                             */
/* ------------------------------------------------------------------ */

function extractParts(json) {
  const cand = json && json.candidates && json.candidates[0];
  const content = cand && cand.content;
  return (content && content.parts) || [];
}

async function callGemini(model, apiKey, body, timeoutMs) {
  const url =
    "https://generativelanguage.googleapis.com/v1beta/models/" +
    encodeURIComponent(model) +
    ":generateContent?key=" +
    encodeURIComponent(apiKey);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
    const text = await r.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch (_) {
      /* respuesta no JSON */
    }
    return { ok: r.ok, status: r.status, json, text };
  } catch (e) {
    const abortado = e && (e.name === "AbortError" || /abort/i.test(String(e.message)));
    return {
      ok: false,
      status: 0,
      json: null,
      text: abortado ? "timeout tras " + timeoutMs + "ms" : String((e && e.message) || e)
    };
  } finally {
    clearTimeout(timer);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function esTransitorio(res) {
  if (!res || res.ok) return false;
  if ([429, 500, 503].includes(res.status)) return true;
  return /high demand|overloaded|try again|quota|temporarily/i.test(res.text || "");
}

function resumirHerramienta(nombre, resultado) {
  if (!resultado || resultado.error) return "sin datos";
  if (esHerramientaBot(nombre)) return botExperts.resumirHerramientaBot(nombre, resultado);
  if (esHerramientaBotGeneral(nombre)) return botExperts.resumirHerramientaGeneral(nombre, resultado);
  if (nombre === "resumen_periodo") {
    return (resultado.operaciones || 0) + " ops · " + (resultado.profit_total || 0) + " USD";
  }
  if (nombre === "buscar_operaciones") {
    return (resultado.operaciones || []).length + " de " + (resultado.total_coincidencias || 0);
  }
  if (nombre === "estadisticas_por") return (resultado.grupos || []).length + " grupos";
  if (nombre === "comparar_periodos") return "2 periodos";
  if (nombre === "detalle_operacion") return resultado.ticket ? "#" + resultado.ticket : "sin datos";
  if (nombre === "calendario_eventos") return (resultado.total || 0) + " eventos";
  if (nombre === "estado_mercado") return (resultado.activo && resultado.activo.activo) || "mercado";
  if (nombre === "liquidez_activo") return (resultado.order_blocks || []).length + " OB";
  if (nombre === "estado_cuenta") return "saldo " + (resultado.balance || 0);
  if (nombre === "calcular_riesgo") return "lote " + (resultado.lote_sugerido || 0);
  return "ok";
}

async function runAgent({ message, context = {}, history = [], mode, mercado = null, origin = null, apiKey, bot: botRef = null }) {
  const prompt = String(message || "").trim();
  if (!prompt) throw new Error("Mensaje vacío");
  if (prompt.length > 2000) throw new Error("Mensaje demasiado largo");

  if (!apiKey) {
    const err = new Error("GEMINI_API_KEY no configurada");
    err.code = "NO_KEY";
    throw err;
  }

  const data = await getData(origin);
  const bot = botExperts.buscarBot(botRef || (context && (context.bot || context.bot_id)) || "");
  const ctx = { data, mercado, context, bot };
  const toolDefs = bot
    ? TOOL_DEFS.concat(botExperts.TOOL_DEFS_BOT)
    : TOOL_DEFS.concat(botExperts.TOOL_DEFS_BOTS_GENERAL);
  const maxSteps = 7;

  const profundo = String(mode || "").toLowerCase() === "deep";
  let modelos = (profundo ? MODE_MODELS.deep : MODE_MODELS.fast).slice();
  if (process.env.GEMINI_MODELS) {
    modelos = process.env.GEMINI_MODELS.split(",").map((s) => s.trim()).filter(Boolean);
  }

  const callTimeout = profundo ? 26000 : 12000;
  const plazo = Date.now() + (profundo ? 70000 : 32000);

  const contents = [];
  for (const h of (Array.isArray(history) ? history.slice(-6) : [])) {
    const rol = h && h.role === "assistant" ? "model" : "user";
    const txt = String((h && h.text) || "").slice(0, 1200);
    if (txt) contents.push({ role: rol, parts: [{ text: txt }] });
  }
  contents.push({ role: "user", parts: [{ text: prompt }] });

  const traza = [];
  let ultimoError = null;

  for (const modelo of modelos) {
    if (Date.now() > plazo) break;

    const generationConfig = Object.assign({ temperature: 0.25, maxOutputTokens: 1200 }, MODEL_EXTRAS[modelo] || {});
    const body = {
      systemInstruction: {
        parts: [
          {
            text: bot
              ? botExperts.construirSystemPromptBot(bot, ctx)
              : construirSystemPrompt(ctx)
          }
        ]
      },
      contents: JSON.parse(JSON.stringify(contents)),
      tools: [{ functionDeclarations: toolDefs }],
      generationConfig
    };

    try {
      let texto = "";
      for (let paso = 0; paso < maxSteps; paso++) {
        if (Date.now() > plazo) break;

        let res = await callGemini(modelo, apiKey, body, callTimeout);
        if (esTransitorio(res)) {
          await sleep(700);
          res = await callGemini(modelo, apiKey, body, callTimeout);
        }
        if (!res.ok) {
          ultimoError = (res.status ? res.status + " " : "") + (res.text || "").slice(0, 160);
          break;
        }

        const parts = extractParts(res.json);
        const llamadas = parts.filter((p) => p.functionCall);
        const textos = parts.filter((p) => p.text).map((p) => p.text);
        if (textos.length) texto += (texto ? "\n" : "") + textos.join("\n");

        if (!llamadas.length) {
          if (texto.trim()) {
            return {
              text: texto.trim(),
              model: modelo,
              degraded: modelo !== modelos[0],
              tools: traza,
              steps: paso + 1,
              bot: bot ? { id: bot.id, nombre: bot.nombre } : null
            };
          }
          ultimoError = "Respuesta vacía";
          break;
        }

        body.contents.push({ role: "model", parts });
        const respuestas = [];
        for (const c of llamadas) {
          const nombre = c.functionCall.name;
          const args = c.functionCall.args || {};
          const t0 = Date.now();
          let resultado;
          try {
            resultado = ejecutarHerramienta(nombre, args, ctx);
          } catch (e) {
            resultado = { error: String((e && e.message) || e) };
          }
          traza.push({
            name: nombre,
            args,
            ms: Date.now() - t0,
            ok: !resultado.error,
            resumen: resumirHerramienta(nombre, resultado)
          });
          respuestas.push({ functionResponse: { name: nombre, response: { result: resultado } } });
        }
        body.contents.push({ role: "user", parts: respuestas });
      }

      if (texto.trim()) {
        return {
          text: texto.trim(),
          model: modelo,
          degraded: modelo !== modelos[0],
          tools: traza,
          steps: maxSteps,
          bot: bot ? { id: bot.id, nombre: bot.nombre } : null
        };
      }
    } catch (e) {
      ultimoError = String((e && e.message) || e);
    }
  }

  const err = new Error("El agente no pudo responder. " + (ultimoError || ""));
  err.code = /429|503|high demand|overloaded|quota|timeout|abort/i.test(ultimoError || "") ? "BUSY" : "AGENT";
  throw err;
}

function health(origin) {
  const data = _cache && _cache.trades.length ? _cache : null;
  return {
    ok: Boolean(process.env.GEMINI_API_KEY || process.env.DASH_GEMINI_KEY),
    data_loaded: Boolean(data),
    trades: data ? data.trades.length : 0,
    desde: data ? data.meta.from : null,
    hasta: data ? data.meta.to : null,
    cuenta: data && data.account ? { login: data.account.login, balance: data.account.balance } : null,
    tools: TOOL_DEFS.map((t) => t.name),
    bots: botExperts.BOTS.map((b) => ({ id: b.id, nombre: b.nombre }))
  };
}

/** Scorecards determinísticos por bot + catálogo experto (sin llamar a IA). */
async function botsResumen(origin, filtros = {}) {
  const data = await getData(origin);
  const f = {
    desde: filtros.desde || undefined,
    hasta: filtros.hasta || undefined,
    simbolo: filtros.simbolo || undefined,
    cuenta: filtros.cuenta || undefined
  };
  const bots = botExperts.resumenBots((data && data.trades) || [], f);
  return {
    bots,
    filtros: f,
    generado: new Date().toISOString(),
    archivo: (data && data.archivo) || null,
    meta: (data && data.meta) || null
  };
}

module.exports = {
  runAgent,
  ejecutarHerramienta,
  computeMetrics,
  filterTrades,
  getData,
  health,
  botsResumen,
  botExperts,
  TOOL_DEFS
};
