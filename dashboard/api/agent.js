/**
 * Bitácora en Vercel — puente al agente IA del Radar.
 *
 * El copiloto de la Bitácora (Centinela/Aura) llama POST /api/agent sin token.
 * Esta función reenvía la consulta al agente del proyecto Radar
 * (https://bitacora-radar.vercel.app/api/agent) añadiendo el token de servicio
 * desde las variables de entorno. El navegador nunca ve el token.
 */

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST" && req.method !== "GET") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  const target = (process.env.RADAR_AGENT_URL || "https://bitacora-radar.vercel.app/api/agent").trim();
  const token = (process.env.RADAR_AUTH_TOKEN || "").trim();

  let url = target;
  let body = null;
  if (req.method === "GET") {
    const qs = [];
    for (const k of ["action", "bots", "desde", "hasta", "simbolo", "cuenta"]) {
      const v = req.query && req.query[k];
      if (v != null && v !== "") qs.push(encodeURIComponent(k) + "=" + encodeURIComponent(String(v)));
    }
    if (qs.length) url += (url.includes("?") ? "&" : "?") + qs.join("&");
  } else {
    body = req.body;
    if (typeof body === "string") {
      try { body = JSON.parse(body); } catch (_) { body = {}; }
    }
  }

  try {
    const r = await fetch(url, {
      method: req.method,
      headers: {
        "Content-Type": "application/json",
        "X-Radar-Auth": token,
      },
      ...(req.method === "POST" ? { body: JSON.stringify(body || {}) } : {}),
    });
    const txt = await r.text();
    res.status(r.status);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    return res.send(txt);
  } catch (e) {
    return res.status(502).json({
      success: false,
      error: "No se pudo contactar al agente del Radar.",
      hint: String(e && e.message ? e.message : e),
    });
  }
};
