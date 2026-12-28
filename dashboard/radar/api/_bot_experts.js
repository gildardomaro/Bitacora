/**
 * Agentes Expertos por Bot — MARO Consultores
 *
 * Un perfil experto por cada bot instalado. Cada perfil conoce la estrategia
 * real del bot (extraída de su .mq5 / .js / manuales / configuración) y expone
 * herramientas de solo lectura para medir su comportamiento con las
 * operaciones de la Bitácora:
 *
 *   - metricas_bot              : scorecard (win rate, PF, drawdown, rachas...)
 *   - operaciones_bot           : operaciones individuales filtradas
 *   - notas_bot                 : notas del diario asociadas a sus operaciones
 *   - comparar_bot              : compara contra otro bot o contra todo el sistema
 *   - comparar_periodos_bot     : compara dos periodos del mismo bot
 *   - perfil_bot_experto        : ficha técnica completa de la estrategia
 *
 * No opera, no modifica archivos ni parámetros: mide y recomienda.
 */

const fs = require("fs");
const path = require("path");

/* ------------------------------------------------------------------ */
/* Catálogo de bots y conocimiento de su estrategia                   */
/* ------------------------------------------------------------------ */

const BOTS = [
  {
    id: "maro",
    nombre: "MARO",
    icono: "M",
    subtitulo: "EA MT5 · Reversión de momentum M15 (RSI + Bollinger + Estocástico)",
    aliases: ["maro"],
    instrumentos: ["GBP/USD"],
    timeframe: "M15",
    lotaje: "Fijo 0.10 (UseCompoundLot=false en MARO.mq5 actual). En producción se ha operado con 0.03 según configuración vigente.",
    resumen:
      "Expert Advisor de reversión a la media en GBP/USD M15. Busca extremos de RSI junto a bandas de Bollinger y confirmación del estocástico, con filtro ADX para evitar tendencias fuertes. Gestión dinámica de SL/TP, break-even y trailing.",
    entrada: [
      "RSI(14): sobreventa < 29 para compras, sobrecompra > 71 para ventas.",
      "Bollinger(20, 2.0): precio próximo a la banda (proximity_percent = 1.0%).",
      "Estocástico(5, 3, 3) con filtro activo (UseStochFilter=true), niveles 20/80; UseStochHook=false (sin confirmación de giro).",
      "Filtro ADX(14) M15 con umbral 30 (adxMaxLevel=30).",
      "Filtro Estocástico H1 desactivado (UseStochH1Filter=false).",
      "Auto-bloqueo de temporalidad M15: solo permite orden dentro de los primeros 25 s de la vela (MaxBarAgeSeconds=25).",
      "Filtro de noticias GBP/USD alto impacto: pausa ±90 min (UseNewsFilter=true) y ajuste de SL a 35 pips en posiciones vivas.",
      "Sesión institucional 07:00–19:00 UTC (UseSessionFilter=true).",
      "Cooldown de 4 horas tras un Stop Loss (UseCooldownPostLoss=true).",
      "Sin nuevas entradas los viernes después de las 18:00 UTC (BlockFridayEntries=true)."
    ],
    salidas: [
      "TP base 0.18% (~25 pips GBP/USD) y SL base 1.20% (~162 pips).",
      "Take Profit dinámico a 25 pips (UseDynamicTP=true).",
      "Break-Even a +12 pips con 2 pips asegurados (be_trigger_pips/be_lock_pips).",
      "Trailing Stop: disparo 12 pips, distancia 5 pips, paso mínimo 1.5 pips.",
      "Time-stop desactivado (UseMaxHoldingTime=false)."
    ],
    riesgo: [
      "Sin interés compuesto (UseCompoundLot=false).",
      "Una operación por señal; comentario de orden 'MARO v2.3x'.",
      "MagicNumber 221001. En MARO.mq5 local el comentario vigente es 'MARO v2.33'."
    ],
    fuentes: ["MARO.mq5", "ESTRATEGIA_MOTOR_MARO.docx (motor Radar M5/H1: documento complementario)", "estrategias.py", "Bitácora static_data.js"],
    vigilar: [
      "Muestra histórica pequeña: 11 operaciones en Bitácora (varias con comentario MARO v2.30/v2.31 en cuenta real). No sacar conclusiones definitivas sin ampliar la muestra.",
      "Verificar que las operaciones atribuidas a MARO sean realmente del EA y no ejecuciones del Radar (marca 'RadarMARO' se excluye por estrategias.py).",
      "Comparar resultado real vs backtest del documento (WR ~18.6%, PF ~6.1 GBP con lote 0.10): el WR real y la distribución de ganadores/perdedores.",
      "Revisar impacto del filtro de noticias ±90 min y del cooldown de 4 h tras SL en las pérdidas.",
      "Revisar si el SL amplio (~162 pips) y el TP corto (~25 pips) generan baja tasa de acierto con ganadores pequeños."
    ],
    palancas: [
      "rsiOversold / rsiOverbought (29/71)",
      "proximity_percent (1.0%)",
      "UseStochFilter / stoch_k-stoch_d-stoch_smooth (5,3,3) / stoch_oversold-stoch_overbought (20/80)",
      "UseAdxFilter / adxMaxLevel (30)",
      "tp_percent / sl_percent",
      "be_trigger_pips / be_lock_pips / trailing_trigger_pips / trailing_dist_pips",
      "NewsPauseBeforeMin / NewsPauseAfterMin (90/90)",
      "CooldownHoursPostLoss (4.0)"
    ],
    advertencias: [
      "No confundir el EA MARO (M15, RSI/Bollinger/Estocástico) con el motor automático del Radar descrito en ESTRATEGIA_MOTOR_MARO.docx (M5/H1, EMAs 12/26 + consenso de agentes): son dos sistemas distintos.",
      "Las notas 'RadarMARO' corresponden al ejecutor del Radar, no al EA MARO."
    ]
  },
  {
    id: "smart_ia",
    nombre: "smart+IA",
    icono: "S",
    subtitulo: "EA MT5 v2.50 · NAVI 2.0 autónomo, SMC (FVG/OB) + Sniper M1",
    aliases: ["smart+ia", "smart", "smart_ia"],
    instrumentos: ["XAU/USD (principal)", "GBP/USD (minoría)"],
    timeframe: "Multi-TF · Swing SMC (H1/M15) + Sniper M1",
    lotaje: "Fijo 0.03 (FixedLot=0.03, UseVolatilityRiskSizing=false, MaxLotCeiling=0.03); reducción preventiva tras pérdida 0.70x.",
    resumen:
      "EA MT5 autónomo (NAVI 2.0) con dos motores: Swing SMC (Order Blocks y Fair Value Gaps con RR 1:2.5) y Scalper Sniper M1. Incluye filtros de noticias, horarios institucionales de Sinaloa, circuit breakers por rachas y límites diarios de ganancia/pérdida. En la Bitácora la mayoría de sus operaciones son XAUUSD.",
    entrada: [
      "Motor Swing SMC: detección de Order Blocks y FVG (min_fvg_points=50 puntos en oro = $0.50), edad máxima de zona 80 velas, RR objetivo 2.5, SL con buffer 150 puntos y máximo 800 puntos ($8.00).",
      "Motor Scalper Sniper M1 (MagicNumber_Scalp=777002, comentario 'smart+IA Sniper'); EnableSniperOnly=false opera ambos motores.",
      "Modo 100% autónomo (EnableFullAutonomy=true) con auto-calibración.",
      "Filtro de noticias USD alto impacto: pausa ±30 min antes / ±45 min después (UseNewsFilter=true, maro_news_filter.csv).",
      "Cronograma institucional Sinaloa (UTC-7): bloquea Pre-NY 05:30–09:30, rollover/swap 13:00–15:30, cierre Tokio 19:00–21:30 y barridos Pre-Londres 23:00–02:00 (EnableInstitutionalSchedule=true).",
      "Protección viernes: sin Sniper tras 15:00 servidor y sin nuevas entradas tras 19:00; liquida scalps a las 20:00.",
      "Spread máximo 25 puntos ($0.25)."
    ],
    salidas: [
      "Break-even dinámico: +100 puntos (10 pips / $1.00), asegura 30 puntos (3 pips / $0.30).",
      "Trailing stop en cascada: disparo 150 puntos (15 pips), distancia 80 puntos (8 pips).",
      "Time-stop de scalp a 15 minutos en beneficio.",
      "RR Swing 1:2.5; cierres por SL/TP estructurales del motor SMC."
    ],
    riesgo: [
      "Lote fijo 0.03 con techo 0.03; reducción 0.70x tras pérdida (UsePostLossScaleDown).",
      "Cooldown 15 min tras Stop Loss; pausa 60 min tras 2 pérdidas consecutivas.",
      "Máximo 12 operaciones por día.",
      "Tope de ganancia diaria 2% y límite de pérdida diaria 3% (cierra posiciones al tocar el límite).",
      "Comentarios de orden: 'smart+IA SMC' (Magic 777001) y 'smart+IA Sniper' (Magic 777002)."
    ],
    fuentes: ["smart+IA.mq5 (v2.50)", "estrategias.py", "Bitácora static_data.js"],
    vigilar: [
      "Mayoría en XAUUSD (77 de 80 ops históricas): separar métricas de oro y de las 3 ops GBPUSD.",
      "Alta tasa de acierto (~85%) con expectativa a vigilar: comprobar payoff (ganancia media vs pérdida media) y si los SL son pocos pero grandes.",
      "Revisar operaciones en cuenta real vs demo (5 ops reales históricas: validar muestra).",
      "Analizar rendimiento por sesión/hora Sinaloa frente a los bloques horarios configurados.",
      "Revisar comportamiento del Sniper M1 (comentario 'smart+IA Sniper') vs Swing SMC en el campo comentario.",
      "Revisar impacto de los límites diarios y circuit breakers en días de pérdidas."
    ],
    palancas: [
      "FixedLot / MaxLotCeiling / UsePostLossScaleDown / PostLossMultiplier",
      "be_trigger_points / be_secure_points",
      "trail_trigger_pts / trail_distance_pts",
      "min_fvg_points / max_zone_age / rr_ratio / buffer_points / max_sl_points",
      "NewsPauseBeforeMin / NewsPauseAfterMin (30/45)",
      "EnableInstitutionalSchedule y bloques horarios Sinaloa",
      "MaxConsecutiveLosses / ConsecutivePauseMinutes",
      "MaxDailyTrades / DailyProfitCapPct (2%) / DailyLossLimitPct (3%)"
    ],
    advertencias: [
      "No modificar smart+IA.mq5 (v2.50, FixedLot=0.03, UseVolatilityRiskSizing=false) sin aprobación explícita.",
      "Operaciones con comentario 'RadarMARO-close' no son del EA: la estrategia viene del campo strategy de la Bitácora."
    ]
  },
  {
    id: "centinela",
    nombre: "Centinela",
    icono: "C",
    subtitulo: "Motor autónomo · XAU/USD M5, EMAs 12/26 + H1 EMA50 + SMC, consenso ≥60%",
    aliases: ["centinela", "radarmaro", "radarauto"],
    instrumentos: ["XAU/USD (solo oro desde v1.23)"],
    timeframe: "M5 señal · H1 tendencia · H4 contexto",
    lotaje: "0.03 por defecto en oro, máximo 0.05 (1 posición simultánea).",
    resumen:
      "Motor autónomo Node/MT5 (centinela.js) que opera solo XAUUSD. Señal de cruce de EMAs 12/26 en M5 alineada con la tendencia H1 (EMA 50), consenso de 4 agentes de mercado ≥60%, stops estructurales SMC y gestión conservadora con límites duros de riesgo.",
    entrada: [
      "Señal M5: cruce de EMA12 sobre/debajo de EMA26 con pendiente alineada (velas cerradas).",
      "Filtro tendencia H1: precio sobre EMA50 H1 para compras, debajo para ventas.",
      "Consenso de agentes: liquidez SMC 30%, patrones M5 30%, volumen 20%, noticias 20%; fuerza mínima 60%.",
      "Zonas SMC: BSL/SSL, equilibrio 50% y piscinas de liquidez.",
      "Candado SOLO_ORO=true (v1.23): GBP/USD deshabilitado; operaciones GBPUSD históricas son previas al candado."
    ],
    salidas: [
      "SL mínimo: mayor entre 10 pips y 1.2 × ATR, colocado detrás de SSL (compra) o BSL (venta) con margen.",
      "TP: primera piscina de liquidez fuerte, si no el equilibrio 50%, si no el extremo opuesto.",
      "RR mínimo 1:1.2; si no se cumple, no entra.",
      "Break-Even al 50% del riesgo (o comisión + 2 pips, el mayor).",
      "Salida solo por SL, TP o break-even (sin cierre por tiempo)."
    ],
    riesgo: [
      "1 posición simultánea, lote máximo 0.05 en oro.",
      "Spread máximo 80 puntos en oro (40 en GBP legado).",
      "Pausa de entradas al 3% de pérdida flotante; drawdown diario ≥5% cierra todo y pausa bots.",
      "Sin operar ±15 min de noticias de alto impacto.",
      "Reglas duras en código cada 30 s; la IA solo puede mantener, pausar entradas, cerrar todo o ajustar lote (máx 0.05).",
      "Revisión post-operación y detección de patrones (BE rápidos, 3 pérdidas seguidas)."
    ],
    fuentes: ["centinela.js", "ESTRATEGIA_MOTOR_MARO.docx", "BITACORA_OPERACIONES_MARO.md", "Bitácora static_data.js"],
    vigilar: [
      "Histórico de 24 ops: 13 XAUUSD y 11 GBPUSD de la etapa previa al candado solo-oro. Evaluar oro por separado.",
      "Resultado negativo acumulado en la muestra: revisar si los SL son cortos para la volatilidad del oro o si el BE temprano corta ganadores.",
      "Probar sensibilidad a rrMin (1.2), slMinPips/ATR, umbralAgentes (60) y spreadMaxPts (80).",
      "Las 6 ops con comentario 'Centinela' y las marcas '[sl'/'[tp' permiten estimar mezcla de salidas.",
      "Revisar si el precio de oro requiere ajustar margenBE (0.2) y lote (0.03 vs 0.05 máx)."
    ],
    palancas: [
      "rrMin (1.2) / slMinPips (10) / ATR ×1.2 / margenBE",
      "umbralAgentes (60) y pesos de agentes (30/30/20/20)",
      "spreadMaxPts (80 oro)",
      "lote 0.03 / loteMax 0.05",
      "minutosAntesNoticia / minutosDespuesNoticia (15/15)",
      "perdidaFlotantePct (3%) / drawdownDiarioPct (5%)"
    ],
    advertencias: [
      "No alterar la lógica de centinela.js ni el candado SOLO_ORO (v1.23) sin confirmación.",
      "No mezclar operaciones GBPUSD antiguas con el desempeño actual solo-oro."
    ]
  },
  {
    id: "scalping_abs",
    nombre: "SCALPING ABS",
    icono: "A",
    subtitulo: "EA MT5 ScalpingAbsM1 · Absorción M1 en XAU/USD por sesiones",
    aliases: ["scalping abs", "scalping", "scalpm1", "absm1"],
    instrumentos: ["XAU/USD"],
    timeframe: "M1 (gatillo) con filtros M15 y contexto SMC",
    lotaje: "Riesgo 1% del balance por operación (InpRiskPct=1.0), máximo 2.0 lotes, hasta 2 posiciones.",
    resumen:
      "EA de scalping por absorción en XAUUSD M1 (HR/ScalpingAbsM1.mq5, magic 333003, prefijo de comentario ScalpM1). Detecta absorción con mecha mínima y micro-gatillo M1, filtra por sesión (Asia/Londres/NY) con SL/TP específicos por sesión, anclaje a Order Blocks/FVG y protecciones de cuenta.",
    entrada: [
      "Detector de absorción M1: perfil ABS_CLASSIC, mecha mínima 60% (InpAbsWickPct=60); ASIA usa perfil SUGGESTED más relajado.",
      "Probabilidad mínima de señal 70 (InpMinProb=70) y micro-gatillo M1 obligatorio (InpRequireTrigger=true, edad máx 45 s).",
      "Filtros Pro activos: OTE real, FVG cercano, M15 anti-caída y vela mínima (InpProEntryFilters=true).",
      "Alineación M15 / zona 50% EQ (InpAlignM15=true).",
      "Sesiones Asia, Londres y Nueva York habilitadas; bloqueo de rollover (hora servidor ≥20 o <1).",
      "Kill switch de noticias USD alto impacto ±15 min.",
      "Spread máximo 25 puntos y cooldown de 300 s entre entradas del mismo lado."
    ],
    salidas: [
      "SL por sesión (USD de precio, oro): Asia 4.0, Londres 7.0, NY 6.5; multiplicador ATR M15: Asia 0.50, Londres 1.15, NY 0.80.",
      "TP por sesión = SL × RR: Asia 1.0, Londres 1.8, NY 2.0.",
      "Anclaje inteligente SL/TP tras Order Block y recorte de TP antes de BSL/SSL (InpSmartSlTpAnchor=true).",
      "Break-even automático al avanzar o ante absorción contraria (InpAutoBreakeven=true).",
      "Registra MFE/MAE en R por operación en CSV local (InpLogTrades=true), útil para optimizar TP/SL."
    ],
    riesgo: [
      "Riesgo 1% del balance por operación; máx 2 lotes; máx 2 posiciones abiertas.",
      "Anti-tilt: pausa 30 min tras 2 pérdidas consecutivas.",
      "Meta diaria 15%, resguardo 10%, pérdida diaria máxima 3%, bloqueo por drawdown diario 2%.",
      "Comisión modelada 7.0 USD por lote ida y vuelta.",
      "Comentarios de orden con prefijo 'ScalpM1|ASI/LDN/NY'."
    ],
    fuentes: ["HR/ScalpingAbsM1.mq5", "estrategias.py", "Bitácora static_data.js", "Logs MFE/MAE en MQL5\\Files (no expuestos vía API)"],
    vigilar: [
      "94 operaciones históricas, todas XAUUSD en cuenta demo: muestra mediana; segmentar por sesión (ASI/LDN/NY) por el fuerte cambio de RR (1.0/1.8/2.0).",
      "Sesgo de lado: 68 SELL vs 26 BUY; verificar si las ventas rinden peor o si responde a la tendencia del periodo.",
      "Rendimiento por hora y día: el filtro de sesiones y el rollover deben reflejarse en los resultados.",
      "Revisar uso de MFE/MAE en R del CSV (si está disponible en el entorno local) para calibrar TP/SL por sesión.",
      "Analizar el efecto del anti-tilt (2 pérdidas → 30 min) y del bloqueo por pérdida diaria 3%.",
      "Verificar que el comentario permita distinguir sesión (prefijo ScalpM1|ASI/LDN/NY) y no se pierda al sincronizar la Bitácora."
    ],
    palancas: [
      "InpRiskPct / InpMaxLots / InpMaxOpen / InpSameSideCooldownSec",
      "InpMinProb (70) / InpAbsWickPct (60) / InpAbsProfile",
      "InpMaxSlUsdAsia/London/NY y AtrMultSlAsia/London/NY",
      "InpTpRrAsia (1.0) / InpTpRrLondon (1.8) / InpTpRrNY (2.0)",
      "InpRequireTrigger / InpMaxTriggerAgeSec / InpAlignM15 / InpProEntryFilters",
      "InpAntiTiltMinutes / InpAntiTiltLosses / InpDayMaxLossPct",
      "InpSmartSlTpAnchor / InpAutoBreakeven"
    ],
    advertencias: [
      "SCALPING ABS debe seguir detectándose en Bitácora con su origen y controlado por Telegram (incluido EN VIVO).",
      "No cambiar la lógica del EA ni su estado desde este agente; solo recomendar."
    ]
  }
];

const BOT_POR_ID = {};
BOTS.forEach((b) => { BOT_POR_ID[b.id] = b; });

function norm(s) {
  return String(s == null ? "" : s)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function buscarBot(valor) {
  const q = norm(valor);
  if (!q) return null;
  if (BOT_POR_ID[q]) return BOT_POR_ID[q];
  for (const b of BOTS) {
    if (norm(b.nombre) === q || b.id === q) return b;
    if ((b.aliases || []).some((a) => q === norm(a))) return b;
  }
  for (const b of BOTS) {
    if ((b.aliases || []).some((a) => q.includes(norm(a)))) return b;
  }
  return null;
}

function botCoincide(bot, trade) {
  const st = norm(trade && trade.strategy);
  if (!st || st === "entrada manual") return false;
  const ids = [norm(bot.nombre), bot.id, ...(bot.aliases || []).map(norm)];
  return ids.some((a) => a && (st === a || st.startsWith(a)));
}

/* ------------------------------------------------------------------ */
/* Utilidades numéricas                                               */
/* ------------------------------------------------------------------ */

function round(n, d = 2) {
  if (n == null || !isFinite(Number(n))) return null;
  const p = Math.pow(10, d);
  return Math.round(Number(n) * p) / p;
}

function num(v) {
  const n = Number(v);
  return isFinite(n) ? n : 0;
}

function fechaTrade(t) {
  return String((t && (t.date || t.time)) || "").slice(0, 10);
}

function horaTrade(t) {
  if (t && t.hour != null) {
    const h = parseInt(String(t.hour).slice(0, 2), 10);
    if (isFinite(h)) return h;
  }
  const m = String((t && t.time) || "").match(/\s(\d{2}):/);
  return m ? parseInt(m[1], 10) : null;
}

function sesionDeHora(h) {
  if (h == null) return "desconocida";
  if (h <= 7) return "Asia (00-07)";
  if (h <= 12) return "Londres (08-12)";
  if (h <= 20) return "Nueva York (13-20)";
  return "Rollover/Fuera (21-23)";
}

function diaSemana(fecha) {
  const d = new Date(fecha + "T00:00:00Z");
  if (isNaN(d.getTime())) return "?";
  return ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"][d.getUTCDay()];
}

function tipoSalida(t) {
  const c = String((t && t.comment) || "").toLowerCase();
  if (/radarmaro[-_ ]?close/.test(c)) return "Cierre Radar/Manual";
  if (/\[sl\b/.test(c)) return "SL";
  if (/\[tp\b/.test(c)) return "TP";
  if (/\[be\b|breakeven|break-even/.test(c)) return "Break-Even";
  return "Sin marca";
}

/* ------------------------------------------------------------------ */
/* Carga opcional del diario de notas (local)                         */
/* ------------------------------------------------------------------ */

let _notesCache = null;

function cargarNotas() {
  if (_notesCache) return _notesCache;
  const candidatos = [
    path.join(process.cwd(), "trade_notes.json"),
    path.join(process.cwd(), "..", "trade_notes.json"),
    path.join(__dirname, "..", "..", "..", "trade_notes.json"),
    path.join(__dirname, "..", "..", "..", "..", "trade_notes.json")
  ];
  for (const f of candidatos) {
    try {
      if (!fs.existsSync(f)) continue;
      const j = JSON.parse(fs.readFileSync(f, "utf8"));
      if (j && typeof j === "object") {
        _notesCache = j;
        return _notesCache;
      }
    } catch (_) {
      /* siguiente */
    }
  }
  _notesCache = {};
  return _notesCache;
}

/* ------------------------------------------------------------------ */
/* Filtros y métricas                                                 */
/* ------------------------------------------------------------------ */

function filtrarTradesBot(trades, bot, f = {}) {
  const desde = String(f.desde || "").slice(0, 10);
  const hasta = String(f.hasta || "").slice(0, 10);
  const simbolo = norm(f.simbolo || f.symbol || "").replace(/[^a-z]/g, "");
  const cuenta = norm(f.cuenta || f.account || "");
  const resultado = String(f.resultado || f.result || "").toUpperCase();
  const texto = norm(f.texto || "");

  return (trades || []).filter((t) => {
    if (bot && !botCoincide(bot, t)) return false;
    const fecha = fechaTrade(t);
    if (desde && fecha && fecha < desde) return false;
    if (hasta && fecha && fecha > hasta) return false;
    if (simbolo) {
      const sy = norm(t.symbol).replace(/[^a-z]/g, "");
      if (sy !== simbolo && !sy.includes(simbolo)) return false;
    }
    if (cuenta && norm(t.account) !== cuenta) return false;
    if (resultado && String(t.result || "").toUpperCase() !== resultado) return false;
    if (texto) {
      const hay = norm([t.strategy, t.comment, t.ticket, t.symbol].join(" "));
      if (!hay.includes(texto)) return false;
    }
    return true;
  });
}

function ordenarPorFecha(list) {
  return [...list].sort((a, b) => {
    const ta = String(a.time || a.date || "");
    const tb = String(b.time || b.date || "");
    if (ta === tb) return num(a.ticket) - num(b.ticket);
    return ta < tb ? -1 : 1;
  });
}

function agrupar(list, keyFn) {
  const map = new Map();
  for (const t of list) {
    const k = keyFn(t);
    if (k == null || k === "") continue;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(t);
  }
  const out = [];
  for (const [clave, arr] of map.entries()) {
    const m = metricasBasicas(arr);
    out.push({
      clave,
      operaciones: m.operaciones,
      ganadas: m.ganadas,
      perdidas: m.perdidas,
      win_rate_pct: m.win_rate_pct,
      profit: m.profit_total,
      profit_factor: m.profit_factor,
      expectativa: m.expectativa
    });
  }
  return out.sort((a, b) => (b.profit || 0) - (a.profit || 0));
}

function metricasBasicas(arr) {
  const operaciones = arr.length;
  let ganadas = 0, perdidas = 0, planas = 0;
  let profit = 0, grossProfit = 0, grossLoss = 0;
  let best = null, worst = null;
  for (const t of arr) {
    const p = num(t.profit);
    profit += p;
    if (p > 0) {
      ganadas++;
      grossProfit += p;
      if (!best || p > num(best.profit)) best = t;
    } else if (p < 0) {
      perdidas++;
      grossLoss += p;
      if (!worst || p < num(worst.profit)) worst = t;
    } else {
      planas++;
    }
  }
  const cerradas = ganadas + perdidas;
  const win_rate_pct = cerradas ? round((ganadas / cerradas) * 100, 1) : 0;
  const profit_factor = grossLoss < 0 ? round(grossProfit / Math.abs(grossLoss), 2) : (grossProfit > 0 ? null : 0);
  const avg_win = ganadas ? round(grossProfit / ganadas, 2) : 0;
  const avg_loss = perdidas ? round(grossLoss / perdidas, 2) : 0;
  return {
    operaciones,
    ganadas,
    perdidas,
    planas,
    win_rate_pct,
    profit_total: round(profit, 2),
    gross_profit: round(grossProfit, 2),
    gross_loss: round(grossLoss, 2),
    profit_factor,
    expectativa: operaciones ? round(profit / operaciones, 2) : 0,
    avg_win,
    avg_loss,
    payoff: avg_loss < 0 && avg_win > 0 ? round(avg_win / Math.abs(avg_loss), 2) : null,
    best,
    worst
  };
}

function resumenTrade(t) {
  if (!t) return null;
  return {
    ticket: t.ticket,
    fecha: t.time || t.date,
    simbolo: t.symbol,
    tipo: t.type,
    lote: t.lot,
    profit: round(t.profit),
    resultado: t.result,
    estrategia: t.strategy,
    comentario: t.comment || null
  };
}

function calcularMetricas(list) {
  const arr = ordenarPorFecha(list);
  const base = metricasBasicas(arr);
  const días = [...new Set(arr.map(fechaTrade).filter(Boolean))];
  const spanDias = días.length
    ? Math.max(1, Math.round((new Date(días[días.length - 1] + "T00:00:00Z") - new Date(días[0] + "T00:00:00Z")) / 86400000) + 1)
    : 0;

  // Curva acumulada y drawdown máximo en USD
  let acum = 0, pico = 0, maxDD = 0;
  for (const t of arr) {
    acum += num(t.profit);
    if (acum > pico) pico = acum;
    const dd = pico - acum;
    if (dd > maxDD) maxDD = dd;
  }

  // Rachas
  let maxPerdidas = 0, rachaPerdidas = 0, maxGanadas = 0, rachaGanadas = 0;
  for (const t of arr) {
    const p = num(t.profit);
    if (p < 0) {
      rachaPerdidas++;
      rachaGanadas = 0;
      if (rachaPerdidas > maxPerdidas) maxPerdidas = rachaPerdidas;
    } else if (p > 0) {
      rachaGanadas++;
      rachaPerdidas = 0;
      if (rachaGanadas > maxGanadas) maxGanadas = rachaGanadas;
    }
  }
  const ult = arr.length ? num(arr[arr.length - 1].profit) : 0;
  const rachaActual = ult < 0 ? -rachaPerdidas : (ult > 0 ? rachaGanadas : 0);

  const porHora = agrupar(arr, (t) => {
    const h = horaTrade(t);
    return h == null ? "?" : String(h).padStart(2, "0") + ":00";
  }).sort((a, b) => String(a.clave).localeCompare(String(b.clave)));

  const notas = cargarNotas();
  const conNotas = arr.filter((t) => notas["tk_" + t.ticket] || notas["st_" + t.ticket]).length;

  const resumen = {
    operaciones: base.operaciones,
    ganadas: base.ganadas,
    perdidas: base.perdidas,
    planas: base.planas,
    win_rate_pct: base.win_rate_pct,
    profit_total: base.profit_total,
    gross_profit: base.gross_profit,
    gross_loss: base.gross_loss,
    profit_factor: base.profit_factor,
    expectativa: base.expectativa,
    avg_win: base.avg_win,
    avg_loss: base.avg_loss,
    payoff: base.payoff,
    max_drawdown_usd: round(maxDD, 2),
    max_perdidas_consecutivas: maxPerdidas,
    max_ganadas_consecutivas: maxGanadas,
    racha_actual: rachaActual,
    lote_promedio: arr.length ? round(arr.reduce((s, t) => s + num(t.lot), 0) / arr.length, 3) : 0,
    dias_con_operaciones: días.length,
    span_dias: spanDias || null,
    ops_por_dia_activo: días.length ? round(arr.length / días.length, 2) : 0,
    primera_operacion: días[0] || null,
    ultima_operacion: días[días.length - 1] || null
  };

  const best = base.best ? resumenTrade(base.best) : null;
  const worst = base.worst ? resumenTrade(base.worst) : null;

  return {
    resumen,
    salidas: base.best || base.worst
      ? { mejor: best, peor: worst }
      : { mejor: null, peor: null },
    por_simbolo: agrupar(arr, (t) => t.symbol || "?"),
    por_sesion: agrupar(arr, (t) => sesionDeHora(horaTrade(t))),
    por_hora: porHora,
    por_dia_semana: agrupar(arr, (t) => diaSemana(fechaTrade(t))),
    por_mes: agrupar(arr, (t) => String(t.month || fechaTrade(t).slice(0, 7) || "?")),
    por_lado: agrupar(arr, (t) => String(t.type || "?").toUpperCase()),
    por_cuenta: agrupar(arr, (t) => t.account || "?"),
    por_salida: agrupar(arr, (t) => tipoSalida(t)),
    notas_disponibles: conNotas,
    ultimas_operaciones: arr.slice(-5).reverse().map(resumenTrade)
  };
}

function hallazgosDe(bot, m) {
  const s = m.resumen;
  const out = [];
  if (!s.operaciones) {
    out.push("No hay operaciones de " + bot.nombre + " en la Bitácora para el filtro consultado.");
    return out;
  }
  if (s.operaciones < 30) {
    out.push("Muestra reducida (" + s.operaciones + " operaciones): cualquier conclusión es preliminar y debe validarse con más datos.");
  }
  if (s.profit_factor != null) {
    if (s.profit_factor >= 1.5) out.push("Profit factor " + s.profit_factor + ": el sistema es rentable en la muestra.");
    else if (s.profit_factor >= 1) out.push("Profit factor " + s.profit_factor + ": rentabilidad ajustada, vigilar consistencia.");
    else out.push("Profit factor " + s.profit_factor + ": el sistema pierde dinero en la muestra.");
  } else if (s.profit_total > 0) {
    out.push("Sin pérdidas registradas en la muestra; profit factor no calculable.");
  }
  if (s.win_rate_pct < 45 && s.profit_total > 0) {
    out.push("Gana con tasa de acierto baja (" + s.win_rate_pct + "%) y payoff " + (s.payoff || "?") + ": depende de pocos ganadores grandes.");
  }
  if (s.win_rate_pct >= 60 && s.profit_factor != null && s.profit_factor < 1.3) {
    out.push("Tasa de acierto alta (" + s.win_rate_pct + "%) pero profit factor bajo (" + s.profit_factor + "): las pérdidas pesan casi tanto como los aciertos.");
  }
  if (m.por_simbolo.length > 1) {
    const top = m.por_simbolo[0];
    const pctOps = s.operaciones ? Math.round((top.operaciones / s.operaciones) * 100) : 0;
    if (pctOps >= 75 && top.operaciones < s.operaciones) {
      out.push("Concentración: " + pctOps + "% de las operaciones están en " + top.clave + "; el resto en otros símbolos.");
    }
  }
  if (m.por_lado.length === 2) {
    const a = m.por_lado[0], b = m.por_lado[1];
    const total = a.operaciones + b.operaciones;
    const mayor = a.operaciones >= b.operaciones ? a : b;
    const pct = Math.round((mayor.operaciones / total) * 100);
    if (pct >= 65) {
      const dif = Math.abs((a.profit || 0) - (b.profit || 0));
      out.push("Sesgo direccional: " + pct + "% de las entradas son " + mayor.clave + " (P&L " + a.clave + ": " + a.profit + " USD vs " + b.clave + ": " + b.profit + " USD).");
    }
  }
  if (m.por_sesion.length > 1) {
    const peor = [...m.por_sesion].sort((x, y) => (x.profit || 0) - (y.profit || 0))[0];
    if (peor && peor.profit < 0) {
      out.push("Peor franja horaria: " + peor.clave + " con " + peor.profit + " USD en " + peor.operaciones + " ops (WR " + peor.win_rate_pct + "%).");
    }
  }
  if (m.por_salida.length) {
    const sl = m.por_salida.find((x) => x.clave === "SL");
    const tp = m.por_salida.find((x) => x.clave === "TP");
    if (sl || tp) {
      out.push("Mezcla de salidas por comentario: TP " + (tp ? tp.operaciones : 0) + " · SL " + (sl ? sl.operaciones : 0) + " (el resto sin marca o cierre manual/Radar).");
    }
  }
  if (s.max_perdidas_consecutivas >= 3) {
    out.push("Racha máxima de pérdidas consecutivas: " + s.max_perdidas_consecutivas + " (revisar circuit breakers/anti-tilt).");
  }
  if (s.max_drawdown_usd > 0) {
    out.push("Drawdown máximo realizado en la muestra: " + s.max_drawdown_usd + " USD.");
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Herramientas del experto                                           */
/* ------------------------------------------------------------------ */

const TOOL_DEFS_BOT = [
  {
    name: "perfil_bot_experto",
    description:
      "Ficha técnica completa de la estrategia del bot experto: resumen, reglas de entrada, salidas, riesgo, parámetros, fuentes, puntos a vigilar, palancas de mejora y advertencias.",
    parameters: { type: "OBJECT", properties: {} }
  },
  {
    name: "metricas_bot",
    description:
      "Scorecard del bot en la Bitácora: operaciones, win rate, profit, profit factor, expectativa, payoff, drawdown, rachas y desglose por símbolo, sesión, hora, día, mes, lado, cuenta y tipo de salida. Devuelve hallazgos automáticos.",
    parameters: {
      type: "OBJECT",
      properties: {
        desde: { type: "STRING", description: "YYYY-MM-DD (opcional)" },
        hasta: { type: "STRING", description: "YYYY-MM-DD (opcional)" },
        simbolo: { type: "STRING", description: "XAUUSD, GBPUSD... (opcional)" },
        cuenta: { type: "STRING", description: "Cuenta exacta (opcional)" }
      }
    }
  },
  {
    name: "operaciones_bot",
    description:
      "Lista operaciones individuales del bot con ticket, fecha, símbolo, tipo, lote, profit, comentario y notas del diario. Úsala para citar ejemplos concretos y patrones de entrada/salida.",
    parameters: {
      type: "OBJECT",
      properties: {
        desde: { type: "STRING", description: "YYYY-MM-DD (opcional)" },
        hasta: { type: "STRING", description: "YYYY-MM-DD (opcional)" },
        simbolo: { type: "STRING", description: "Símbolo (opcional)" },
        cuenta: { type: "STRING", description: "Cuenta exacta (opcional)" },
        resultado: { type: "STRING", description: "WIN o LOSS (opcional)" },
        orden: { type: "STRING", description: "peores, mejores o recientes (default recientes)" },
        limite: { type: "INTEGER", description: "1 a 30 (default 10)" }
      }
    }
  },
  {
    name: "notas_bot",
    description:
      "Operaciones del bot que tienen nota escrita por el trader en el diario (clave tk_ticket o st_ticket), con el texto de la nota. Úsala como evidencia cualitativa si está disponible.",
    parameters: {
      type: "OBJECT",
      properties: {
        resultado: { type: "STRING", description: "WIN o LOSS (opcional)" },
        limite: { type: "INTEGER", description: "1 a 30 (default 15)" }
      }
    }
  },
  {
    name: "comparar_bot",
    description:
      "Compara el desempeño del bot experto contra otro bot de la casa (MARO, smart+IA, Centinela, SCALPING ABS) o contra todo el sistema ('sistema') en un rango de fechas.",
    parameters: {
      type: "OBJECT",
      properties: {
        contra: { type: "STRING", description: "Nombre o id del otro bot, o 'sistema'" },
        desde: { type: "STRING", description: "YYYY-MM-DD (opcional)" },
        hasta: { type: "STRING", description: "YYYY-MM-DD (opcional)" }
      },
      required: ["contra"]
    }
  },
  {
    name: "comparar_periodos_bot",
    description:
      "Compara dos periodos del mismo bot (operaciones, win rate, profit, profit factor, drawdown y expectativa) y su diferencia.",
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
  }
];

/* Herramientas transversales para el Agente Líder (sin bot fijo). */
const TOOL_DEFS_BOTS_GENERAL = [
  {
    name: "resumen_bots",
    description:
      "Scorecard comparativo de TODOS los bots instalados (MARO, smart+IA, Centinela, SCALPING ABS) con win rate, profit, profit factor, expectativa, drawdown, desglose por sesión/lado/símbolo, hallazgos y ranking. Úsala para preguntas sobre el conjunto de bots o para elegir a qué bot consultar.",
    parameters: {
      type: "OBJECT",
      properties: {
        desde: { type: "STRING", description: "YYYY-MM-DD (opcional)" },
        hasta: { type: "STRING", description: "YYYY-MM-DD (opcional)" },
        simbolo: { type: "STRING", description: "Símbolo (opcional)" },
        cuenta: { type: "STRING", description: "Cuenta exacta (opcional)" }
      }
    }
  },
  {
    name: "perfil_bot",
    description:
      "Ficha técnica completa de la estrategia de un bot concreto: reglas de entrada, salidas, riesgo, parámetros, fuentes, puntos a vigilar, palancas de mejora y advertencias.",
    parameters: {
      type: "OBJECT",
      properties: {
        bot: { type: "STRING", description: "Nombre o id del bot: MARO, smart+IA, Centinela o SCALPING ABS" }
      },
      required: ["bot"]
    }
  },
  {
    name: "comparar_bots",
    description:
      "Compara dos bots concretos de la casa en un rango de fechas: operaciones, win rate, profit, profit factor, expectativa, payoff y drawdown, con su diferencia.",
    parameters: {
      type: "OBJECT",
      properties: {
        bot_a: { type: "STRING", description: "Primer bot (nombre o id)" },
        bot_b: { type: "STRING", description: "Segundo bot (nombre o id)" },
        desde: { type: "STRING", description: "YYYY-MM-DD (opcional)" },
        hasta: { type: "STRING", description: "YYYY-MM-DD (opcional)" }
      },
      required: ["bot_a", "bot_b"]
    }
  }
];

function perfilPublico(bot) {
  return {
    id: bot.id,
    nombre: bot.nombre,
    subtitulo: bot.subtitulo,
    instrumentos: bot.instrumentos,
    timeframe: bot.timeframe,
    lotaje: bot.lotaje,
    resumen: bot.resumen,
    entrada: bot.entrada,
    salidas: bot.salidas,
    riesgo: bot.riesgo,
    fuentes: bot.fuentes,
    vigilar: bot.vigilar,
    palancas: bot.palancas,
    advertencias: bot.advertencias
  };
}

function ejecutarHerramientaBot(nombre, args, ctx) {
  const bot = ctx && ctx.bot;
  const trades = (ctx && ctx.data && ctx.data.trades) || [];
  args = args || {};
  if (!bot) return { error: "No hay bot experto activo en el contexto." };

  switch (nombre) {
    case "perfil_bot_experto":
      return perfilPublico(bot);

    case "metricas_bot": {
      const list = filtrarTradesBot(trades, bot, args);
      const m = calcularMetricas(list);
      return {
        bot: { id: bot.id, nombre: bot.nombre },
        filtros: {
          desde: args.desde || null,
          hasta: args.hasta || null,
          simbolo: args.simbolo || null,
          cuenta: args.cuenta || null
        },
        ...m,
        hallazgos: hallazgosDe(bot, m)
      };
    }

    case "operaciones_bot": {
      const list = filtrarTradesBot(trades, bot, args);
      const orden = String(args.orden || "recientes").toLowerCase();
      const limite = Math.max(1, Math.min(30, Number(args.limite) || 10));
      const ordenada = [...list].sort((a, b) => {
        if (orden === "peores") return num(a.profit) - num(b.profit);
        if (orden === "mejores") return num(b.profit) - num(a.profit);
        const ta = String(a.time || a.date || "");
        const tb = String(b.time || b.date || "");
        return ta < tb ? 1 : -1;
      });
      const notas = cargarNotas();
      return {
        total_coincidencias: list.length,
        operaciones: ordenada.slice(0, limite).map((t) => ({
          ...resumenTrade(t),
          nota: notas["tk_" + t.ticket] || notas["st_" + t.ticket] || null
        }))
      };
    }

    case "notas_bot": {
      const notas = cargarNotas();
      const resultado = String(args.resultado || "").toUpperCase();
      const limite = Math.max(1, Math.min(30, Number(args.limite) || 15));
      const list = filtrarTradesBot(trades, bot, {}).filter((t) => {
        if (resultado && String(t.result || "").toUpperCase() !== resultado) return false;
        return Boolean(notas["tk_" + t.ticket] || notas["st_" + t.ticket]);
      });
      if (!Object.keys(notas).length) {
        return {
          disponible: false,
          mensaje: "El diario de notas (trade_notes.json) no está disponible en este entorno."
        };
      }
      return {
        disponible: true,
        total: list.length,
        notas: ordenarPorFecha(list).reverse().slice(0, limite).map((t) => ({
          ticket: t.ticket,
          fecha: t.time || t.date,
          simbolo: t.symbol,
          profit: round(t.profit),
          resultado: t.result,
          nota: notas["tk_" + t.ticket] || "",
          nota_estrategia: notas["st_" + t.ticket] || ""
        }))
      };
    }

    case "comparar_bot": {
      const contra = norm(args.contra);
      let otro = null;
      let listOtro = [];
      let nombreOtro = "";
      if (contra === "sistema" || contra === "todo" || contra === "general") {
        listOtro = filtrarTradesBot(trades, null, { desde: args.desde, hasta: args.hasta });
        nombreOtro = "Sistema (todas las estrategias)";
      } else {
        otro = buscarBot(args.contra);
        if (!otro) return { error: "Bot no encontrado: " + args.contra + ". Bots disponibles: " + BOTS.map((b) => b.nombre).join(", ") + "." };
        listOtro = filtrarTradesBot(trades, otro, { desde: args.desde, hasta: args.hasta });
        nombreOtro = otro.nombre;
      }
      const mine = filtrarTradesBot(trades, bot, { desde: args.desde, hasta: args.hasta });
      const a = metricasBasicas(mine);
      const b = metricasBasicas(listOtro);
      const mA = calcularMetricas(mine).resumen;
      const mB = calcularMetricas(listOtro).resumen;
      return {
        bot: bot.nombre,
        contra: nombreOtro,
        rango: [args.desde || "inicio", args.hasta || "hoy"],
        bot_actual: mA,
        comparado: mB,
        diferencia: {
          operaciones: (mA.operaciones || 0) - (mB.operaciones || 0),
          win_rate_pct: round((mA.win_rate_pct || 0) - (mB.win_rate_pct || 0), 1),
          profit_total: round((mA.profit_total || 0) - (mB.profit_total || 0), 2),
          profit_factor: a.profit_factor != null && b.profit_factor != null ? round(a.profit_factor - b.profit_factor, 2) : null,
          expectativa: round((mA.expectativa || 0) - (mB.expectativa || 0), 2)
        }
      };
    }

    case "comparar_periodos_bot": {
      const aList = filtrarTradesBot(trades, bot, {
        desde: args.desde_a, hasta: args.hasta_a, simbolo: args.simbolo
      });
      const bList = filtrarTradesBot(trades, bot, {
        desde: args.desde_b, hasta: args.hasta_b, simbolo: args.simbolo
      });
      const a = calcularMetricas(aList).resumen;
      const b = calcularMetricas(bList).resumen;
      return {
        bot: bot.nombre,
        periodo_a: { rango: [args.desde_a, args.hasta_a], ...a },
        periodo_b: { rango: [args.desde_b, args.hasta_b], ...b },
        diferencia: {
          operaciones: (a.operaciones || 0) - (b.operaciones || 0),
          win_rate_pct: round((a.win_rate_pct || 0) - (b.win_rate_pct || 0), 1),
          profit_total: round((a.profit_total || 0) - (b.profit_total || 0), 2),
          profit_factor: a.profit_factor != null && b.profit_factor != null ? round(a.profit_factor - b.profit_factor, 2) : null
        }
      };
    }

    default:
      return { error: "Herramienta de bot desconocida: " + nombre };
  }
}

function resumirHerramientaBot(nombre, resultado) {
  if (!resultado || resultado.error) return "sin datos";
  if (nombre === "metricas_bot") {
    const s = resultado.resumen || {};
    return (s.operaciones || 0) + " ops · WR " + (s.win_rate_pct || 0) + "% · " + (s.profit_total || 0) + " USD";
  }
  if (nombre === "operaciones_bot") return (resultado.operaciones || []).length + " de " + (resultado.total_coincidencias || 0);
  if (nombre === "notas_bot") return resultado.disponible ? (resultado.total || 0) + " notas" : "sin diario";
  if (nombre === "comparar_bot") return "vs " + (resultado.contra || "?");
  if (nombre === "comparar_periodos_bot") return "2 periodos";
  if (nombre === "perfil_bot_experto") return (resultado.nombre || "perfil");
  return "ok";
}

function scorecardCompacto(bot, m) {
  const s = m.resumen;
  return {
    id: bot.id,
    nombre: bot.nombre,
    subtitulo: bot.subtitulo,
    instrumentos: bot.instrumentos,
    timeframe: bot.timeframe,
    tiene_datos: s.operaciones > 0,
    resumen: s,
    por_simbolo: m.por_simbolo,
    por_sesion: m.por_sesion,
    por_lado: m.por_lado,
    por_salida: m.por_salida,
    hallazgos: hallazgosDe(bot, m)
  };
}

function ejecutarHerramientaGeneral(nombre, args, ctx) {
  const trades = (ctx && ctx.data && ctx.data.trades) || [];
  args = args || {};

  switch (nombre) {
    case "resumen_bots": {
      const filtros = {
        desde: args.desde,
        hasta: args.hasta,
        simbolo: args.simbolo,
        cuenta: args.cuenta
      };
      const bots = BOTS.map((bot) => {
        const list = filtrarTradesBot(trades, bot, filtros);
        return scorecardCompacto(bot, calcularMetricas(list));
      });
      const conDatos = bots.filter((b) => b.tiene_datos);
      const ranking_profit = [...conDatos]
        .sort((a, b) => (b.resumen.profit_total || 0) - (a.resumen.profit_total || 0))
        .map((b) => ({ id: b.id, nombre: b.nombre, profit_total: b.resumen.profit_total }));
      const ranking_profit_factor = [...conDatos]
        .filter((b) => b.resumen.profit_factor != null)
        .sort((a, b) => b.resumen.profit_factor - a.resumen.profit_factor)
        .map((b) => ({ id: b.id, nombre: b.nombre, profit_factor: b.resumen.profit_factor }));
      const todos = filtrarTradesBot(trades, null, filtros);
      return {
        filtros,
        bots,
        ranking_profit,
        ranking_profit_factor,
        sistema: metricasBasicas(todos),
        generado_en: new Date().toISOString()
      };
    }

    case "perfil_bot": {
      const bot = buscarBot(args.bot);
      if (!bot) {
        return {
          error:
            "Bot no encontrado: " + (args.bot || "(vacío)") +
            ". Bots disponibles: " + BOTS.map((b) => b.nombre).join(", ") + "."
        };
      }
      return perfilPublico(bot);
    }

    case "comparar_bots": {
      const a = buscarBot(args.bot_a);
      const b = buscarBot(args.bot_b);
      if (!a || !b) {
        return {
          error:
            "Bot no encontrado. Bots disponibles: " + BOTS.map((x) => x.nombre).join(", ") + "."
        };
      }
      const mf = { desde: args.desde, hasta: args.hasta };
      const ma = calcularMetricas(filtrarTradesBot(trades, a, mf)).resumen;
      const mb = calcularMetricas(filtrarTradesBot(trades, b, mf)).resumen;
      return {
        rango: [args.desde || "inicio", args.hasta || "hoy"],
        bot_a: { id: a.id, nombre: a.nombre, ...ma },
        bot_b: { id: b.id, nombre: b.nombre, ...mb },
        diferencia: {
          operaciones: (ma.operaciones || 0) - (mb.operaciones || 0),
          win_rate_pct: round((ma.win_rate_pct || 0) - (mb.win_rate_pct || 0), 1),
          profit_total: round((ma.profit_total || 0) - (mb.profit_total || 0), 2),
          profit_factor: ma.profit_factor != null && mb.profit_factor != null
            ? round(ma.profit_factor - mb.profit_factor, 2)
            : null,
          expectativa: round((ma.expectativa || 0) - (mb.expectativa || 0), 2)
        }
      };
    }

    default:
      return { error: "Herramienta general de bots desconocida: " + nombre };
  }
}

function resumirHerramientaGeneral(nombre, resultado) {
  if (!resultado || resultado.error) return "sin datos";
  if (nombre === "resumen_bots") {
    return (resultado.bots || []).filter((b) => b.tiene_datos).length + " bots con datos";
  }
  if (nombre === "perfil_bot") return resultado.nombre || "perfil";
  if (nombre === "comparar_bots") {
    return (resultado.bot_a && resultado.bot_a.nombre) + " vs " + (resultado.bot_b && resultado.bot_b.nombre);
  }
  return "ok";
}

/* Catálogo compacto que se inyecta al Agente Líder (modo general). */
function construirBloqueCatalogoBots() {
  const fichas = BOTS.map((b) =>
    "- " + b.nombre + " (id=" + b.id + "): " + b.subtitulo +
    " | Instrumentos: " + (b.instrumentos || []).join(", ") +
    " | TF: " + b.timeframe +
    " | Riesgo/lote: " + b.lotaje +
    " | Palancas clave: " + (b.palancas || []).slice(0, 8).join("; ")
  ).join("\n");

  return [
    "===== AGENTE LÍDER: BOTS INSTALADOS Y SUS ESTRATEGIAS =====",
    "Eres también el Agente Líder de los bots de la casa. Conoces la estrategia de cada bot y puedes consultar sus métricas reales con resumen_bots, comparar_bots y perfil_bot; si el usuario pide análisis profundo de un bot concreto, indícale que lo seleccione como Experto o entrega el análisis con las herramientas generales.",
    "Usa resumen_bots para cualquier pregunta comparativa o de estado del conjunto; usa perfil_bot antes de opinar sobre reglas o parámetros de un bot; usa comparar_bots para duelos entre dos bots. Todo número debe salir de una herramienta.",
    "",
    fichas,
    "",
    "Reglas de evidencia: distingue EVIDENCIA (dato medido) de HIPÓTESIS; si un bot tiene menos de 30 operaciones dilo explícitamente. No operas ni modificas bots: solo mides y recomiendas palancas concretas y la métrica de validación.",
    "Fuera de las consultas de bots, mantén tu rol de analista institucional del Radar."
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/* Prompt del agente experto                                          */
/* ------------------------------------------------------------------ */

function lista(lineas) {
  return (lineas || []).map((x) => "- " + x).join("\n");
}

function construirSystemPromptBot(bot, ctx) {
  const data = (ctx && ctx.data) || {};
  const meta = data.meta || {};
  const context = (ctx && ctx.context) || {};
  const mercado = (ctx && ctx.mercado) || {};
  const activo = (mercado.activo && mercado.activo.symbol) || context.activo || "GBP/USD";
  const hora = new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC";
  const ctxPanel = [];
  if (context.cuenta) ctxPanel.push("cuenta=" + context.cuenta);
  if (context.desde) ctxPanel.push("desde=" + context.desde);
  if (context.hasta) ctxPanel.push("hasta=" + context.hasta);
  if (context.simbolo) ctxPanel.push("simbolo=" + context.simbolo);
  if (context.resultado) ctxPanel.push("resultado=" + context.resultado);

  return [
    "Eres el Agente Experto en " + bot.nombre + " de Maro Consultores. " + bot.subtitulo + ".",
    "Tu misión es analizar las entradas y resultados reales de " + bot.nombre + ", medir su comportamiento con datos de la Bitácora y proponer mejoras accionables basadas en evidencia.",
    "",
    "===== CONOCIMIENTO DE LA ESTRATEGIA DE " + bot.nombre.toUpperCase() + " =====",
    bot.resumen,
    "Instrumentos: " + (bot.instrumentos || []).join(", ") + " · Temporalidad: " + bot.timeframe + " · Lotaje/riesgo: " + bot.lotaje,
    "Reglas de entrada:",
    lista(bot.entrada),
    "Reglas de salida:",
    lista(bot.salidas),
    "Riesgo y protecciones:",
    lista(bot.riesgo),
    "Puntos a vigilar:",
    lista(bot.vigilar),
    "Palancas de mejora (parámetros reales):",
    lista(bot.palancas),
    "Advertencias:",
    lista(bot.advertencias),
    "Fuentes: " + (bot.fuentes || []).join(", "),
    "",
    "===== REGLAS ESTRICTAS =====",
    "1. Todo número que menciones debe venir de una herramienta. Nunca inventes cifras ni niveles.",
    "2. Antes de diagnosticar llama a metricas_bot; para citar entradas concretas usa operaciones_bot y notas_bot; si necesitas comparar usa comparar_bot o comparar_periodos_bot. Usa perfil_bot_experto si necesitas revisar la ficha completa.",
    "3. Distingue EVIDENCIA (dato medido, con cifra/ticket) de HIPÓTESIS a validar. Si la muestra es pequeña (<30 ops) dilo explícitamente.",
    "4. No operas, no ejecutas órdenes y no modificas archivos ni parámetros del bot: solo analizas y recomiendas. No des asesoría financiera personalizada.",
    "5. Cada mejora sugerida debe indicar el parámetro o regla concreta a tocar (de los listados arriba) y la métrica con la que se validará el cambio.",
    "6. Cita tickets (#123456) cuando hables de operaciones concretas.",
    "7. Máximo 7 llamadas a herramientas; si ya tienes lo necesario, responde.",
    "8. Español profesional y directo. Sin markdown complejo; viñetas cortas permitidas. Estructura por defecto: Diagnóstico · Evidencia · Entradas/patrones · Mejoras sugeridas (priorizadas) · Siguiente experimento. Máximo 420 palabras salvo que pidan un informe completo.",
    "9. Si el usuario pide 'scorecard' responde con un resumen numérico compacto; si pide 'sugerir mejoras' prioriza recomendaciones accionables y su métrica de validación.",
    "",
    "Datos de Bitácora disponibles: operaciones del " + (meta.from || "?") + " al " + (meta.to || "?") +
      ", cuentas: " + (meta.accounts || []).join(", ") +
      ", símbolos: " + (meta.symbols || []).join(", ") + ".",
    "Filtros del panel: " + (ctxPanel.length ? ctxPanel.join(", ") : "ninguno") + ".",
    "Activo en pantalla: " + activo + " · Hora de la consulta: " + hora + "."
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/* Scorecards para UI / API                                           */
/* ------------------------------------------------------------------ */

function resumenBots(trades, filtros = {}) {
  return BOTS.map((bot) => {
    const list = filtrarTradesBot(trades, bot, filtros);
    const m = calcularMetricas(list);
    return {
      id: bot.id,
      nombre: bot.nombre,
      icono: bot.icono,
      subtitulo: bot.subtitulo,
      instrumentos: bot.instrumentos,
      timeframe: bot.timeframe,
      resumen: bot.resumen,
      tiene_datos: m.resumen.operaciones > 0,
      scorecard: {
        ...m,
        hallazgos: hallazgosDe(bot, m)
      }
    };
  });
}

module.exports = {
  BOTS,
  TOOL_DEFS_BOT,
  TOOL_DEFS_BOTS_GENERAL,
  buscarBot,
  botCoincide,
  filtrarTradesBot,
  calcularMetricas,
  hallazgosDe,
  ejecutarHerramientaBot,
  resumirHerramientaBot,
  ejecutarHerramientaGeneral,
  resumirHerramientaGeneral,
  construirBloqueCatalogoBots,
  construirSystemPromptBot,
  resumenBots,
  perfilPublico,
  cargarNotas
};
