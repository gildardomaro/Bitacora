/**
 * Bitácora en Vercel — /api/health
 * Devuelve el estado y el número de operaciones leyendo static_data.js.
 */

const fs = require("fs");
const path = require("path");

function cargarDatos() {
  const candidatos = [
    path.join(process.cwd(), "static_data.js"),
    path.join(__dirname, "..", "static_data.js"),
    path.join(__dirname, "..", "..", "static_data.js"),
  ];
  for (const f of candidatos) {
    try {
      if (!fs.existsSync(f)) continue;
      const raw = fs.readFileSync(f, "utf8");
      const i = raw.indexOf("{");
      const j = raw.lastIndexOf("}");
      if (i < 0 || j <= i) continue;
      return JSON.parse(raw.slice(i, j + 1));
    } catch (_) {
      /* siguiente */
    }
  }
  return null;
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method === "OPTIONS") return res.status(204).end();
  try {
    const d = cargarDatos();
    if (!d) return res.status(200).json({ ok: true, operaciones: 0, nota: "static_data no disponible" });
    const trades = Array.isArray(d.trades) ? d.trades : (Array.isArray(d.real_trades) ? d.real_trades : []);
    return res.status(200).json({
      ok: true,
      operaciones: trades.length,
      last_sync: d.last_sync || null,
      balance: (d.account_pepperstone && d.account_pepperstone.balance) || null,
    });
  } catch (e) {
    return res.status(200).json({ ok: false, error: String(e && e.message ? e.message : e) });
  }
};
