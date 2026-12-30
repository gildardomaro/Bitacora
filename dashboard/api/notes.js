/**
 * Bitacora en Vercel - /api/notes
 *
 * Almacen compartido de notas por operacion/estrategia. Vercel Serverless no
 * tiene disco persistente, por lo que las notas se guardan en una rama
 * dedicada del repositorio de GitHub (por defecto `notes-data`), fuera de
 * `main` para no disparar despliegues ni chocar con auto_push_github.py.
 *
 *   GET  /api/notes              -> { success, notes: { "tk_123": "...", "st_123": "..." } }
 *   POST /api/notes { key, note } -> crea/actualiza (note vacio elimina la clave)
 *
 * Variables de entorno:
 *   GITHUB_NOTES_TOKEN   token con permiso de escritura en el repo (obligatorio en produccion)
 *   GITHUB_NOTES_REPO    por defecto "gildardomaro/Bitacora"
 *   GITHUB_NOTES_BRANCH  por defecto "notes-data"
 *   GITHUB_NOTES_PATH    por defecto "notes.json"
 */

const API = "https://api.github.com";

function getConfig() {
  return {
    token: String(process.env.GITHUB_NOTES_TOKEN || process.env.GITHUB_TOKEN || "").trim(),
    repo: String(process.env.GITHUB_NOTES_REPO || "gildardomaro/Bitacora").trim(),
    branch: String(process.env.GITHUB_NOTES_BRANCH || "notes-data").trim(),
    filePath: String(process.env.GITHUB_NOTES_PATH || "notes.json").replace(/^\/+/, "").trim(),
  };
}

function ghHeaders(token) {
  return {
    Authorization: "Bearer " + token,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "maro-bitacora-notes",
    "Content-Type": "application/json",
  };
}

function fileUrl(cfg) {
  const encodedPath = cfg.filePath.split("/").map(encodeURIComponent).join("/");
  return API + "/repos/" + cfg.repo + "/contents/" + encodedPath;
}

function parseNotesText(txt) {
  try {
    const j = JSON.parse(txt || "{}");
    if (!j || typeof j !== "object" || Array.isArray(j)) return {};
    const out = {};
    for (const k of Object.keys(j)) {
      if (typeof j[k] === "string") out[k] = j[k];
    }
    return out;
  } catch (_) {
    return {};
  }
}

async function readStore(cfg) {
  const url = fileUrl(cfg) + "?ref=" + encodeURIComponent(cfg.branch);
  const r = await fetch(url, { headers: ghHeaders(cfg.token), cache: "no-store" });
  if (r.status === 404) return { notes: {}, sha: null };
  if (!r.ok) {
    const detail = await r.text().catch(() => "");
    throw new Error("GitHub GET " + r.status + ": " + detail.slice(0, 180));
  }
  const j = await r.json();
  const txt = Buffer.from(String(j.content || "").replace(/\n/g, ""), "base64").toString("utf8");
  return { notes: parseNotesText(txt), sha: j.sha || null };
}

async function writeStore(cfg, notes, sha, message) {
  const body = {
    message: message,
    content: Buffer.from(JSON.stringify(notes, null, 2) + "\n", "utf8").toString("base64"),
    branch: cfg.branch,
  };
  if (sha) body.sha = sha;
  const r = await fetch(fileUrl(cfg), {
    method: "PUT",
    headers: ghHeaders(cfg.token),
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    const detail = await r.text().catch(() => "");
    const err = new Error("GitHub PUT " + r.status + ": " + detail.slice(0, 180));
    err.status = r.status;
    throw err;
  }
  return r.json();
}

function isConflict(err) {
  return Boolean(err && (err.status === 409 || err.status === 422));
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(204).end();

  const cfg = getConfig();
  if (!cfg.token || !cfg.repo || !cfg.branch || !cfg.filePath) {
    return res.status(503).json({
      success: false,
      error: "El almacen compartido de notas no esta configurado.",
      hint: "Define GITHUB_NOTES_TOKEN en Vercel para sincronizar las notas entre dispositivos.",
    });
  }

  if (req.method === "GET") {
    try {
      const { notes } = await readStore(cfg);
      return res.status(200).json({ success: true, notes: notes, count: Object.keys(notes).length });
    } catch (e) {
      return res.status(502).json({
        success: false,
        error: "No se pudieron leer las notas compartidas.",
        hint: String((e && e.message) || e),
      });
    }
  }

  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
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

  const key = String(body.key || "").trim();
  if (!key) return res.status(400).json({ success: false, error: "key requerida" });
  if (key.length > 120) return res.status(400).json({ success: false, error: "key demasiado larga" });
  if (!/^(tk|st)_[0-9A-Za-z_-]+$/.test(key)) {
    return res.status(400).json({ success: false, error: "key no valida" });
  }
  const note = String(body.note == null ? "" : body.note).slice(0, 500);

  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { notes, sha } = await readStore(cfg);
      const prev = notes[key];
      if (note) {
        if (prev === note) {
          return res.status(200).json({ success: true, count: Object.keys(notes).length, unchanged: true });
        }
        notes[key] = note;
      } else {
        if (!Object.prototype.hasOwnProperty.call(notes, key)) {
          return res.status(200).json({ success: true, count: Object.keys(notes).length, unchanged: true });
        }
        delete notes[key];
      }
      await writeStore(
        cfg,
        notes,
        sha,
        "chore(notes): " + (note ? "guardar" : "eliminar") + " nota " + key
      );
      return res.status(200).json({ success: true, count: Object.keys(notes).length });
    } catch (e) {
      lastErr = e;
      if (!isConflict(e)) break;
    }
  }

  return res.status(502).json({
    success: false,
    error: "No se pudieron guardar las notas compartidas.",
    hint: String((lastErr && lastErr.message) || lastErr),
  });
};
