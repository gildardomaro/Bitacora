/**
 * Vercel Serverless — Calendario / Noticias del Radar
 *
 *   GET /api/news  -> eventos macro de las proximas 36 h (mismo formato que el
 *                     servidor local /api/news).
 *
 * Fuente: news_cache.json (copia de calendar_cache.json que actualiza el
 * sincronizador de noticias de la PC y publica auto_push_github.py).
 */

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const EXPECTED_AUTH_TOKEN =
  process.env.RADAR_AUTH_TOKEN ||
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

function leerCache() {
  const candidatos = [
    path.join(process.cwd(), "news_cache.json"),
    path.join(__dirname, "..", "news_cache.json"),
    path.join(__dirname, "..", "..", "news_cache.json"),
  ];
  for (const f of candidatos) {
    try {
      if (fs.existsSync(f)) {
        const j = JSON.parse(fs.readFileSync(f, "utf8"));
        if (Array.isArray(j)) return j;
      }
    } catch (_) {
      /* siguiente */
    }
  }
  return [];
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Radar-Auth");

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") return res.status(405).json({ success: false, error: "Method not allowed" });
  if (!isAuthorizedRequest(req)) {
    return res.status(401).json({ success: false, error: "Acceso restringido. Inicia sesión para continuar." });
  }

  try {
    const eventos = leerCache();
    const ahora = new Date();
    const inicio = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
    const fin = new Date(inicio.getTime() + 36 * 3600 * 1000);
    const hoy = eventos.filter((e) => {
      const t = Date.parse(e && e.date);
      return Number.isFinite(t) && t >= inicio.getTime() && t <= fin.getTime();
    });
    return res.status(200).json({ success: true, eventos: hoy, total: hoy.length });
  } catch (e) {
    return res.status(200).json({ success: false, eventos: [], total: 0, error: String(e && e.message ? e.message : e) });
  }
};
