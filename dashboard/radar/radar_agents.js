/* =====================================================================
 * AGENTES DE MERCADO DEL RADAR
 * Cada agente puntúa de 0 a 100 la probabilidad de compra (y su
 * complemento de venta). Se muestran por separado y en un agregado.
 * ===================================================================== */
(function () {
  "use strict";

  const AUTH =
    (window.MARO_RADAR_AUTH_TOKEN || "1a442fdc3e588ede068248fb11cc950266fa3642bc132375d12e354d641cd122");
  const BASE = "";
  const REFRESCO_MS = 20000;

  const PESOS = { noticias: 0.20, volumen: 0.20, liquidez: 0.30, patrones: 0.30 };

  const INSTRUMENTOS = {
    "GBP/USD": { oanda: "GBP_USD", digits: 5, pip: 0.0001, pipPorLote: 10 },
    "XAU/USD": { oanda: "XAU_USD", digits: 2, pip: 0.01, pipPorLote: 1 },
    "AUD/USD": { oanda: "AUD_USD", digits: 5, pip: 0.0001, pipPorLote: 10 },
    "EUR/USD": { oanda: "EUR_USD", digits: 5, pip: 0.0001, pipPorLote: 10 }
  };

  const estado = {
    activo: null,
    activoKey: null,
    riesgoPct: 1.0,
    datos: { noticias: null, volumen: null, liquidez: null, patrones: null, riesgo: null },
    global: { compra: 50, venta: 50, senal: "NEUTRAL" }
  };

  /* ------------------------------- utilidades ------------------------------ */
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pct = (v) => Math.round(clamp(v, 0, 100));

  async function pedir(url) {
    const r = await fetch(BASE + url, {
      headers: { "X-Radar-Auth": AUTH },
      cache: "no-store"
    });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }

  function instActiva() {
    if (estado.activoKey && INSTRUMENTOS[estado.activoKey]) return INSTRUMENTOS[estado.activoKey];
    try {
      const api = window.MARO_RADAR_CHART;
      if (api && api.getActiveInst) {
        const i = api.getActiveInst();
        if (i && i.key && INSTRUMENTOS[i.key]) return INSTRUMENTOS[i.key];
      }
    } catch (_) {}
    return INSTRUMENTOS["GBP/USD"];
  }

  async function velas(instrumento, tf, count) {
    const j = await pedir(
      `/bitacora/api/oanda?action=candles&instrument=${instrumento}&tf=${tf}&count=${count}`
    );
    return (j && j.candles) || [];
  }

  function ema(valores, periodo) {
    if (!valores.length) return 0;
    const k = 2 / (periodo + 1);
    let e = valores[0];
    for (let i = 1; i < valores.length; i++) e = valores[i] * k + e * (1 - k);
    return e;
  }

  function rsi(velasArr, periodo = 14) {
    if (velasArr.length < periodo + 1) return 50;
    let gain = 0, loss = 0;
    for (let i = velasArr.length - periodo; i < velasArr.length; i++) {
      const d = velasArr[i].close - velasArr[i - 1].close;
      if (d >= 0) gain += d; else loss -= d;
    }
    if (loss === 0) return 100;
    const rs = gain / loss;
    return 100 - 100 / (1 + rs);
  }

  /* --------------------------- 1. AGENTE NOTICIAS -------------------------- */
  function agenteNoticias(eventos, inst) {
    const [base, quote] = inst.oanda.split("_");
    const ahora = Date.now();
    const relevantes = (eventos || []).filter(
      (e) => [base, quote].includes(String(e.country || "").toUpperCase()) &&
             /high|medium|alto|medio/i.test(String(e.impact || ""))
    );

    let pendientes = 0, pasados = 0, alto = 0;
    relevantes.forEach((e) => {
      const t = Date.parse(e.date);
      if (!isFinite(t)) return;
      if (t > ahora) pendientes++; else pasados++;
      if (/high|alto/i.test(String(e.impact || ""))) alto++;
    });

    // Las noticias no dan dirección: dan riesgo. Con eventos de alto impacto
    // pendientes el sesgo se neutraliza y baja la confianza del conjunto.
    let compra = 50;
    let motivo = "Sin eventos de alto impacto para el par";
    let precaucion = false;
    if (pendientes > 0) {
      compra = 50;
      motivo = pendientes + " evento(s) por venir";
      precaucion = true;
    } else if (pasados > 0) {
      compra = 50;
      motivo = pasados + " evento(s) ya publicados";
    }
    return { compra, motivo, precaucion, alto, total: relevantes.length };
  }

  /* --------------------------- 2. AGENTE VOLUMEN --------------------------- */
  function agenteVolumen(m1) {
    if (!m1 || m1.length < 30) return { compra: 50, motivo: "Sin datos de volumen" };
    const recientes = m1.slice(-10);
    const previas = m1.slice(-30, -10);
    const suma = (arr) => arr.reduce((a, c) => a + Number(c.volume || 0), 0);
    const volReciente = suma(recientes);
    const volPrevio = suma(previas) || 1;
    const ratio = volReciente / (volPrevio * (recientes.length / (previas.length || 1)));

    // Delta direccional ponderado por volumen
    let delta = 0, volumenTotal = 0;
    m1.slice(-20).forEach((c) => {
      const v = Number(c.volume || 0) || 1;
      delta += (c.close - c.open) * v;
      volumenTotal += v;
    });
    const cuerpoMedio = m1.slice(-20).reduce((a, c) => a + Math.abs(c.close - c.open), 0) / 20 || 0.0001;
    const fuerza = clamp(delta / (cuerpoMedio * volumenTotal), -1, 1);

    let compra = 50 + 35 * fuerza;
    if (ratio > 1.5) compra += fuerza > 0 ? 6 : -6;
    const contratos = Math.round(volReciente);
    return {
      compra: pct(compra),
      motivo: `${contratos} contratos · volumen ${ratio >= 1 ? "+" : ""}${Math.round((ratio - 1) * 100)}% vs media`
    };
  }

  /* -------------------------- 3. AGENTE LIQUIDEZ --------------------------- */
  function agenteLiquidez(m15, precio, pools) {
    if (!m15 || m15.length < 30) return { compra: 50, motivo: "Sin datos de liquidez" };
    const rango = m15.slice(-60);
    const bsl = Math.max.apply(null, rango.map((c) => c.high));
    const ssl = Math.min.apply(null, rango.map((c) => c.low));
    const eq = (bsl + ssl) / 2;
    const alcance = bsl - ssl || 1;
    const pos = (precio - ssl) / alcance;

    let compra = 50 + (0.5 - pos) * 70;
    if (pos < 0.2) compra += 8;
    if (pos > 0.8) compra -= 8;

    // Densidad de las piscinas de liquidez de OANDA: una piscina fuerte
    // por encima atrae el precio hacia arriba; fuerte por debajo, hacia abajo.
    let detalle = "";
    if (pools) {
      const fuertesArriba = (pools.bsl || []).filter(
        (p) => Number(p.density_pct) >= 0.20 && Number(p.price) > precio
      );
      const fuertesAbajo = (pools.ssl || []).filter(
        (p) => Number(p.density_pct) >= 0.20 && Number(p.price) < precio
      );
      if (fuertesArriba.length) {
        const d = Math.min(0.5, Number(fuertesArriba[0].density_pct));
        compra += Math.min(12, 24 * d);
        detalle = ` · BSL fuerte ${fuertesArriba[0].density_pct}% a ${Math.round(fuertesArriba[0].dist_pips)}p arriba`;
      }
      if (fuertesAbajo.length) {
        const d = Math.min(0.5, Number(fuertesAbajo[0].density_pct));
        compra -= Math.min(12, 24 * d);
        detalle = ` · SSL fuerte ${fuertesAbajo[0].density_pct}% a ${Math.round(fuertesAbajo[0].dist_pips)}p abajo`;
      }
    }

    return {
      compra: pct(compra),
      bsl, ssl, eq,
      motivo: `precio en ${Math.round(pos * 100)}% del rango (${pos < 0.5 ? "descuento" : "premium"})` + detalle
    };
  }

  /* -------------------------- 4. AGENTE PATRONES --------------------------- */
  function patronVela(c, prev) {
    if (!prev) return 0;
    const cuerpo = Math.abs(c.close - c.open);
    const rango = c.high - c.low || 0.00001;
    const mechaSup = c.high - Math.max(c.open, c.close);
    const mechaInf = Math.min(c.open, c.close) - c.low;
    let score = 0;

    // Envolvente
    if (c.close > c.open && c.close > prev.high && c.open < prev.low) score += 2;
    if (c.close < c.open && c.close < prev.low && c.open > prev.high) score -= 2;
    // Martillo / estrella fugaz
    if (mechaInf > cuerpo * 2 && mechaSup < cuerpo) score += 1;
    if (mechaSup > cuerpo * 2 && mechaInf < cuerpo) score -= 1;
    // Doji
    if (cuerpo / rango < 0.1) score *= 0.5;
    return score;
  }

  function agentePatrones(m1, m5) {
    if (!m1 || m1.length < 30 || !m5 || m5.length < 30) {
      return { compra: 50, motivo: "Sin datos suficientes" };
    }
    const evaluar = (arr) => {
      const cierres = arr.map((c) => c.close);
      const e9 = ema(cierres.slice(-60), 9);
      const e21 = ema(cierres.slice(-60), 21);
      const prioridad = e9 > e21 ? 1 : -1;
      const r = rsi(arr.slice(-40));
      const p = patronVela(arr[arr.length - 1], arr[arr.length - 2]);
      let s = 0;
      s += prioridad * (Math.abs(e9 - e21) > 0 ? 1 : 0);
      if (r > 62) s += 1; else if (r < 38) s -= 1;
      s += p;
      return clamp(s / 4, -1, 1);
    };
    const s1 = evaluar(m1);
    const s5 = evaluar(m5);
    const conjunto = (s1 + s5) / 2;
    const compra = 50 + conjunto * 40;
    const etiqueta = (v) => (v > 0.25 ? "alcista" : v < -0.25 ? "bajista" : "sin patrón");
    return { compra: pct(compra), motivo: `M1 ${etiqueta(s1)} · M5 ${etiqueta(s5)}` };
  }

  /* --------------------------- 5. AGENTE RIESGO ---------------------------- */
  function agenteRiesgo(inst, precio, slPrecio) {
    const balance = Number((window.__MARO_MT5 && window.__MARO_MT5.balance) || 0) || 1000;
    const riesgo = Number(estado.riesgoPct) || 1;
    let distancia = 0;
    if (slPrecio > 0 && precio > 0) distancia = Math.abs(slPrecio - precio);
    const fallback = inst.digits === 2 ? 3 : 0.0025;
    const slDist = distancia > 0 ? distancia : fallback;
    const slPips = slDist / inst.pip;
    const riesgoUSD = (balance * riesgo) / 100;
    const porPip = inst.pipPorLote;
    let lotes = riesgoUSD / (slPips * porPip);
    lotes = Math.max(0.01, Math.round(lotes * 100) / 100);
    return {
      balance,
      riesgoPct: riesgo,
      slPips: Math.round(slPips * 10) / 10,
      riesgoUSD: Math.round(riesgoUSD * 100) / 100,
      lotes,
      manual: distancia > 0
    };
  }

  /* ------------------------------- agregado -------------------------------- */
  function calcularGlobal() {
    const d = estado.datos;
    let suma = 0, pesos = 0;
    Object.keys(PESOS).forEach((k) => {
      if (d[k] && typeof d[k].compra === "number") {
        suma += d[k].compra * PESOS[k];
        pesos += PESOS[k];
      }
    });
    let compra = pesos > 0 ? suma / pesos : 50;

    // Noticias de alto impacto pendientes: se acerca a 50 (menos confianza)
    if (d.noticias && d.noticias.precaucion) compra = 50 + (compra - 50) * 0.55;

    compra = pct(compra);
    const venta = 100 - compra;
    let senal = "NEUTRAL";
    if (compra >= 60) senal = "COMPRA";
    else if (compra <= 40) senal = "VENTA";
    estado.global = { compra, venta, senal, confianza: Math.abs(compra - 50) * 2 };
    return estado.global;
  }

  /* --------------------------------- render -------------------------------- */
  function panorama(g) {
    const c = Math.round(g.compra);
    const diff = Math.abs(c - 50);
    const fuerza = diff >= 20 ? "FUERTE" : diff >= 10 ? "MODERADO" : "DÉBIL";
    if (c >= 60) return `📈 ALCISTA ${fuerza}`;
    if (c <= 40) return `📉 BAJISTA ${fuerza}`;
    return `⚖️ LATERAL ${fuerza}`;
  }

  function barra(compra) {
    const c = pct(compra);
    return (
      `<div class="ag-barra"><span class="ag-compra" style="width:${c}%"></span>` +
      `<span class="ag-venta" style="width:${100 - c}%"></span></div>`
    );
  }

  function contenedor() {
    let el = document.getElementById("radarAgentes");
    if (el) return el;
    const encabezado = document.querySelector(".public-header");
    el = document.createElement("section");
    el.id = "radarAgentes";
    el.className = "ag-card ag-card-top";
    if (encabezado && encabezado.parentNode) {
      // Primer bloque del área de trabajo: arriba del gráfico
      encabezado.parentNode.insertBefore(el, encabezado.nextSibling);
    } else {
      document.body.insertBefore(el, document.body.firstChild);
    }
    return el;
  }

  function pintar() {
    const el = contenedor();
    const d = estado.datos;
    const g = estado.global;
    const clase = g.senal === "COMPRA" ? "ag-alza" : g.senal === "VENTA" ? "ag-baja" : "ag-neutro";

    const fila = (titulo, clave, extra) => {
      const a = d[clave];
      const c = a && typeof a.compra === "number" ? a.compra : 50;
      return (
        `<div class="ag-fila">` +
        `<span class="ag-nombre">${titulo}</span>` +
        barra(c) +
        `<span class="ag-pct">${Math.round(c)}%</span>` +
        `<span class="ag-motivo">${(a && a.motivo) || "evaluando…"}${extra || ""}</span>` +
        `</div>`
      );
    };

    const r = d.riesgo;
    const riesgoHtml = r
      ? `<div class="ag-riesgo">
           <span>Riesgo ${r.riesgoPct}% de $${r.balance.toFixed(0)} = <b>$${r.riesgoUSD}</b></span>
           <span>SL ${r.slPips} pips ${r.manual ? "(del gráfico)" : "(ATR estimado)"}</span>
           <span class="ag-lotes">→ ${r.lotes.toFixed(2)} lotes</span>
           <button type="button" class="ag-aplicar" id="agAplicarLote">Aplicar lotaje</button>
         </div>`
      : `<div class="ag-riesgo">calculando riesgo…</div>`;

    el.innerHTML =
      `<div class="ag-head">` +
      `<div class="ag-titulo">🤖 AGENTES DE MERCADO</div>` +
      `<label class="ag-activo">Activo ` +
      `<select id="agActivo">` +
      Object.keys(INSTRUMENTOS)
        .map((k) => `<option value="${k}"${k === estado.activoKey ? " selected" : ""}>${k}</option>`)
        .join("") +
      `</select></label>` +
      `<div class="ag-global ${clase}">` +
      `<span class="ag-senal">${g.senal}</span>` +
      `<span class="ag-big">${Math.round(g.compra)}%</span>` +
      `<span class="ag-sub">compra · ${Math.round(g.venta)}% venta</span>` +
      `<span class="ag-sub" style="margin-left:8px">${panorama(g)}</span>` +
      `</div></div>` +
      barra(g.compra) +
      `<div class="ag-lista">` +
      fila("📰 Noticias", "noticias") +
      fila("📊 Contratos/vela", "volumen") +
      fila("💧 Liquidez BSL/SSL", "liquidez") +
      fila("🕯️ Patrones M1/M5", "patrones") +
      `</div>` +
      `<div class="ag-control"><label>Riesgo por operación: ` +
      `<input type="range" id="agRiesgo" min="0.25" max="3" step="0.25" value="${estado.riesgoPct}"> ` +
      `<b id="agRiesgoVal">${estado.riesgoPct}%</b></label></div>` +
      riesgoHtml;

    const combo = document.getElementById("agActivo");
    if (combo) {
      combo.addEventListener("change", () => {
        estado.activoKey = combo.value;
        try {
          if (window.MARO_RADAR_CHART && window.MARO_RADAR_CHART.selectAsset) {
            window.MARO_RADAR_CHART.selectAsset(estado.activoKey);
          }
        } catch (_) {}
        ciclo();
      });
    }

    const slider = document.getElementById("agRiesgo");
    if (slider) {
      slider.addEventListener("input", () => {
        estado.riesgoPct = Number(slider.value);
        const v = document.getElementById("agRiesgoVal");
        if (v) v.textContent = estado.riesgoPct + "%";
        recalcularRiesgo();
        pintar();
      });
    }
    const aplicar = document.getElementById("agAplicarLote");
    if (aplicar) {
      aplicar.addEventListener("click", () => {
        const inp = document.getElementById("mt5InpLots");
        if (inp && estado.datos.riesgo) {
          inp.value = estado.datos.riesgo.lotes.toFixed(2);
          aplicar.textContent = "✓ aplicado";
          setTimeout(() => (aplicar.textContent = "Aplicar lotaje"), 1500);
        }
      });
    }
  }

  function recalcularRiesgo() {
    const inst = instActiva();
    const precio = ultimoPrecio;
    let sl = 0;
    const inp = document.getElementById("mt5InpSl");
    if (inp && inp.value) sl = parseFloat(inp.value) || 0;
    estado.datos.riesgo = agenteRiesgo(inst, precio, sl);
  }

  /* ------------------------------- ciclo ----------------------------------- */
  let ultimoPrecio = 0;

  // Piscinas de liquidez de OANDA (densidad de órdenes por nivel)
  async function poolsLiquidezAgentes(instrumento) {
    try {
      const r = await fetch(BASE + `/bitacora/api/oanda?action=flow&instrument=${instrumento}`, {
        cache: "no-store",
        headers: { "X-Radar-Auth": "1a442fdc3e588ede068248fb11cc950266fa3642bc132375d12e354d641cd122" }
      });
      const j = await r.json();
      const ob = (j && j.order_book) || (j && j.asset && j.asset.order_book);
      return ob ? { bsl: ob.top_bsl || [], ssl: ob.top_ssl || [] } : null;
    } catch (_) {
      return null;
    }
  }

  async function ciclo() {
    try {
      const inst = instActiva();
      const [m1, m5, m15, noticias] = await Promise.all([
        velas(inst.oanda, "M1", 120),
        velas(inst.oanda, "M5", 120),
        velas(inst.oanda, "M15", 120),
        pedir("/api/news").catch(() => ({ eventos: [] }))
      ]);

      if (!m1.length || !m5.length || !m15.length) {
        estado.datos = { noticias: null, volumen: null, liquidez: null, patrones: null, riesgo: null };
        estado.global = { compra: 50, venta: 50, senal: "SIN DATOS" };
        const c0 = contenedor();
        c0.innerHTML =
          `<div class="ag-head"><div class="ag-titulo">🤖 AGENTES DE MERCADO</div>` +
          `<label class="ag-activo">Activo <select id="agActivo">` +
          Object.keys(INSTRUMENTOS).map((k) => `<option value="${k}"${k === estado.activoKey ? " selected" : ""}>${k}</option>`).join("") +
          `</select></label><div class="ag-global ag-neutro"><span class="ag-senal">SIN DATOS</span></div></div>` +
          `<div class="ag-error">No hay velas para ${estado.activoKey}. Revisa que el instrumento esté disponible en OANDA.</div>`;
        const sel0 = document.getElementById("agActivo");
        if (sel0) sel0.addEventListener("change", () => {
          estado.activoKey = sel0.value;
          try { if (window.MARO_RADAR_CHART && window.MARO_RADAR_CHART.selectAsset) window.MARO_RADAR_CHART.selectAsset(estado.activoKey); } catch (_) {}
          ciclo();
        });
        return;
      }
      const precio = m1.length ? m1[m1.length - 1].close : 0;
      ultimoPrecio = precio;
      const instKey = Object.keys(INSTRUMENTOS).find((k) => INSTRUMENTOS[k] === inst);

      estado.datos.noticias = agenteNoticias((noticias && noticias.eventos) || [], inst);
      estado.datos.volumen = agenteVolumen(m1);
      let pools = null;
    try { pools = await poolsLiquidezAgentes((INSTRUMENTOS[estado.activoKey] || {}).oanda || "GBP_USD"); } catch (_) {}
    estado.datos.liquidez = agenteLiquidez(m15, precio, pools);
      estado.datos.patrones = agentePatrones(m1, m5);
      recalcularRiesgo();
      estado.activo = instKey;
      calcularGlobal();
      pintar();
    } catch (err) {
      const el = contenedor();
      if (el && !el.innerHTML) {
        el.innerHTML = `<div class="ag-head"><div class="ag-titulo">🤖 AGENTES DE MERCADO</div></div>` +
          `<div class="ag-error">Sin datos: ${err.message}</div>`;
      }
    }
  }

  function iniciar() {
    contenedor();
    try {
      const i = window.MARO_RADAR_CHART && window.MARO_RADAR_CHART.getActiveInst
        ? window.MARO_RADAR_CHART.getActiveInst() : null;
      if (i && INSTRUMENTOS[i.key]) estado.activoKey = i.key;
    } catch (_) {}
    if (!estado.activoKey) estado.activoKey = "GBP/USD";
    ciclo();
    setInterval(ciclo, REFRESCO_MS);
  }

  window.MARO_AGENTES = {
    iniciar,
    ciclo,
    estado,
    calcularGlobal
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", iniciar);
  } else {
    iniciar();
  }
})();
