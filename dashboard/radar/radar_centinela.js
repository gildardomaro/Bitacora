/* =====================================================================
 * PANEL 3D DEL CENTINELA — capa holográfica del Radar
 * Lee /api/centinela y pinta estado, límites, decisiones y bitácora.
 * ===================================================================== */
(function () {
  "use strict";

  const API = "/api/centinela";
  let estado = null;
  let timer = null;

  function el(id) {
    return document.getElementById(id);
  }

  function pct(v, max) {
    return Math.max(0, Math.min(100, (Number(v) || 0) / max * 100));
  }

  async function cargar() {
    try {
      const r = await fetch(API, { cache: "no-store" });
      const j = await r.json();
      if (j && j.success) {
        estado = j.estado;
        pintar();
      }
    } catch (_) {}
  }

  async function controlar(cuerpo) {
    try {
      const r = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cuerpo)
      });
      const j = await r.json();
      if (j && j.success) {
        estado = j.estado;
        pintar();
      }
    } catch (_) {}
    cargar();
  }

  function contenedor() {
    let c = el("radarCentinela");
    if (c) return c;
    c = document.createElement("section");
    c.id = "radarCentinela";
    c.className = "c3d-wrap";
    const auto = el("radarAutoTrade");
    const agentes = el("radarAgentes");
    const ancla = auto || agentes;
    if (ancla && ancla.parentNode) {
      ancla.parentNode.insertBefore(c, ancla.nextSibling);
    } else {
      document.body.insertBefore(c, document.body.firstElementChild);
    }
    return c;
  }

  function arco(etiqueta, valor, max, unidad, color) {
    const p = pct(valor, max);
    return (
      `<div class="c3d-dial">` +
      `<div class="c3d-dial-ring" style="--p:${p};--c:${color}">` +
      `<span>${valor}${unidad || ""}</span></div>` +
      `<small>${etiqueta}</small></div>`
    );
  }

  function pintar() {
    const c = contenedor();
    if (!estado) {
      c.innerHTML = `<div class="c3d-card"><div class="c3d-title">🛰️ CENTINELA</div>
        <div class="c3d-off">conectando…</div></div>`;
      return;
    }

    const on = estado.activo;
    const lim = estado.limites || {};
    const acc = estado.acciones || [];
    const dec = estado.ultimaDecision;
    const dd = estado.balanceInicioDia
      ? Math.max(0, (1 - 1) * 100).toFixed(1)
      : "—";

    c.innerHTML =
      `<div class="c3d-card ${on ? "c3d-on" : "c3d-off-line"}">` +
      `<div class="c3d-glow"></div>` +
      `<div class="c3d-head">` +
      `<div class="c3d-title">🛰️ CENTINELA <span class="c3d-live">${on ? "● EN LÍNEA" : "○ EN ESPERA"}</span></div>` +
      `<div class="c3d-tags">` +
      `<span>motor: ${estado.motor || "servidor"}</span>` +
      `<span>IA: ${estado.iaActiva ? "activa" : "apagada"}</span>` +
      `<span>lote: ${Number(estado.lote || 0).toFixed(2)}</span>` +
      `</div>` +
      `<button class="c3d-btn ${on ? "on" : ""}" id="c3dToggle">${on ? "APAGAR" : "ENCENDER"}</button>` +
      `</div>` +

      `<div class="c3d-body">` +
      arco("Lote máx", Number(lim.loteMax || 0).toFixed(2), 1, "", "#00e5ff") +
      arco("Spread máx", lim.spreadMaxPts || 0, 80, "pts", "#ffb020") +
      arco("DD límite", lim.drawdownDiarioPct || 0, 15, "%", "#ff2d55") +
      arco("Posiciones", lim.maxPosiciones || 1, 5, "", "#00e676") +
      `</div>` +

      `<div class="c3d-decision">` +
      `<div class="c3d-scan"></div>` +
      `<div class="c3d-dlabel">ÚLTIMA DECISIÓN DE LA IA</div>` +
      `<div class="c3d-dvalue">${dec ? (dec.decision || "—").toUpperCase() : "sin análisis aún"}</div>` +
      `<div class="c3d-dmotivo">${dec && dec.motivo ? dec.motivo : "el centinela analiza cada 15 minutos"}</div>` +
      `</div>` +

      `<div class="c3d-log">` +
      `<div class="c3d-dlabel">BITÁCORA</div>` +
      (acc.length
        ? acc.slice(0, 5).map((a) =>
            `<div class="c3d-row"><span class="c3d-h">${(a.hora || "").slice(11, 19)}</span>` +
            `<span class="c3d-a">${a.accion}</span>` +
            `<span class="c3d-m">${(a.motivo || "").slice(0, 70)}</span></div>`
          ).join("")
        : `<div class="c3d-row c3d-muted">Sin acciones ejecutadas. Vigilando sin novedad.</div>`) +
      `</div>` +

      `<div class="c3d-foot">Límites duros en código · acciones en lista blanca · todo se audita</div>` +
      `</div>`;

    const b = el("c3dToggle");
    if (b) b.addEventListener("click", () => controlar({ activo: !estado.activo }));
  }

  function iniciar() {
    contenedor();
    cargar();
    if (timer) clearInterval(timer);
    timer = setInterval(cargar, 10000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", iniciar);
  } else {
    iniciar();
  }
})();
