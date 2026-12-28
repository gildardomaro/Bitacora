/**
 * Agente del Radar — endpoint Vercel Serverless
 *
 *   GET  /api/agent            -> salud: datos cargados, cuenta, herramientas
 *   POST /api/agent            -> { message, mode, context, history, mercado }
 *
 * Mantiene la clave de Gemini solo en el servidor. El cliente nunca la ve.
 * Es de solo lectura: consulta datos, no opera.
 */

const crypto = require("crypto");
const path = require("path");
const fs = require("fs");
const core = require("./_agent_core");

const EXPECTED_AUTH_TOKEN =
  process.env.RADAR_AUTH_TOKEN ||
  "1a442fdc3e588ede068248fb11cc950266fa3642bc132375d12e354d641cd122";

function autorizado(req) {
  const dado = String((req.headers && (req.headers["x-radar-auth"] || req.headers["X-Radar-Auth"])) || "").trim();
  if (!dado || dado.length !== EXPECTED_AUTH_TOKEN.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(dado), Buffer.from(EXPECTED_AUTH_TOKEN));
  } catch (_) {
    return false;
  }
}

/** Clave local para desarrollo: variable de entorno o live_trading_config.json */
function apiKeyLocal() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  const candidatos = [
    path.join(process.cwd(), "live_trading_config.json"),
    path.join(process.cwd(), "..", "live_trading_config.json"),
    path.join(process.cwd(), "..", "..", "live_trading_config.json"),
    path.join(__dirname, "..", "..", "..", "live_trading_config.json")
  ];
  for (const f of candidatos) {
    try {
      const j = JSON.parse(fs.readFileSync(f, "utf8"));
      if (j.api_key) return j.api_key;
    } catch (_) {
      /* siguiente */
    }
  }
  return "";
}

function origen(req) {
  const proto = String(req.headers["x-forwarded-proto"] || "http").split(",")[0].trim();
  const host = req.headers["x-forwarded-host"] || req.headers.host || "";
  return host ? proto + "://" + host : "";
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Radar-Auth");

  if (req.method === "OPTIONS") return res.status(204).end();

  if (!autorizado(req)) {
    return res.status(401).json({ success: false, error: "Acceso restringido. Inicia sesión para continuar." });
  }

  const apiKey = apiKeyLocal();
  const host = origen(req);

  if (req.method === "GET") {
    const q = req.query || {};
    if (String(q.action || "").toLowerCase() === "bot_experts" || q.bots) {
      try {
        const out = await core.botsResumen(host, {
          desde: q.desde,
          hasta: q.hasta,
          simbolo: q.simbolo,
          cuenta: q.cuenta
        });
        return res.status(200).json(Object.assign({ success: true }, out));
      } catch (e) {
        return res.status(502).json({
          success: false,
          error: "No se pudieron calcular los scorecards de bots.",
          hint: String((e && e.message) || e)
        });
      }
    }
    await core.getData(host);
    const salud = core.health(host);
    salud.ok = Boolean(apiKey);
    salud.key_configurada = Boolean(apiKey);
    salud.archivo_datos = (core.getData(host) && core.getData(host).archivo) || null;
    return res.status(200).json(Object.assign({ success: true }, salud));
  }

  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }
  if (!apiKey) {
    return res.status(503).json({
      success: false,
      error: "El agente no tiene clave de IA configurada.",
      hint: "Define GEMINI_API_KEY en Vercel (o en live_trading_config.json en local)."
    });
  }

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch (_) {
      body = {};
    }
  }
  body = body || {};

  const mensaje = String(body.message || "").trim();
  if (!mensaje) return res.status(400).json({ success: false, error: "message requerido" });
  if (mensaje.length > 2000) return res.status(400).json({ success: false, error: "Mensaje demasiado largo" });

  const mercado = body.mercado && typeof body.mercado === "object" ? body.mercado : null;
  const contexto = body.context && typeof body.context === "object" ? body.context : {};
  const historial = Array.isArray(body.history) ? body.history.slice(-6) : [];
  const modo = String(body.mode || "fast").toLowerCase() === "deep" ? "deep" : "fast";
  const bot = String(body.bot || contexto.bot || "").trim().slice(0, 40);

  const t0 = Date.now();
  try {
    const out = await core.runAgent({
      message: mensaje,
      context: contexto,
      history: historial,
      mode: modo,
      mercado,
      origin: host,
      apiKey,
      bot
    });
    return res.status(200).json({
      success: true,
      text: out.text,
      model: out.model,
      degraded: out.degraded,
      tools: out.tools,
      steps: out.steps,
      bot: out.bot || null,
      ms: Date.now() - t0
    });
  } catch (e) {
    const ocupado = e && e.code === "BUSY";
    return res.status(ocupado ? 503 : 502).json({
      success: false,
      error: String((e && e.message) || e),
      hint: ocupado
        ? "El proveedor de IA está saturado. Reintenta en unos segundos."
        : "Revisa la cuota del modelo o que static_data.js esté publicado."
    });
  }
};
