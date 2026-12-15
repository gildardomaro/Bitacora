/* =====================================================================
 * EJECUCIÓN AUTOMÁTICA DE SEÑALES (M15 · GBP/USD)
 *
 *  - Señal: cruce EMA 12/26 igual que los marcadores "BUY/SELL Smart+IA"
 *  - Filtro: solo si va a favor de la tendencia H1 (EMA 50)
 *  - SL/TP: los niveles SMC del gráfico (SSL para compras, BSL para ventas)
 *  - Lotaje fijo 0.1
 *  - Break-even cuando la ganancia cubre las comisiones
 * ===================================================================== */
(function () {
  "use strict";

  const AUTH =
    window.MARO_RADAR_AUTH_TOKEN ||
    "1a442fdc3e588ede068248fb11cc950266fa3642bc132375d12e354d641cd122";

  const CFG = {
    symbol: "GBPUSD",
    instrumento: "GBP_USD",
    tf: "M5",
    lotes: 0.2,
    digitos: 5,
    punto: 0.00001,
    // comisión de ida y vuelta por lote (demo Pepperstone: 4 USD por lado)
    comisionLote: 8,
    margenBE: 0.2,          // USD extra antes de mover a BE
    rrMinimo: 1.2,
    auto: false,
    cicloMs: 15000,
    ultimaSenal: 0,
    log: [],
    riesgoPorTicket: {},
    motorServidor: false
  };

  const estado = { bid: 0, ask: 0, posiciones: [], balance: 0, ejecutando: false };

  const api = (u) => "/bitacora/api" + u;
  const apiLocal = (u) => u;

  async function pedir(url, opciones) {
    const r = await fetch(url, Object.assign(
      { headers: Object.assign({ "X-Radar-Auth": AUTH }, (opciones && opciones.headers) || {}), cache: "no-store" },
      opciones || {}
    ));
    return r.json();
  }

  async function velas(tf, count) {
    const j = await pedir(
      `/bitacora/api/oanda?action=candles&instrument=${CFG.instrumento}&tf=${tf}&count=${count}`
    );
    return (j && j.candles) || [];
  }

  function emaSerie(velasArr, periodo) {
    const k = 2 / (periodo + 1);
    let e = velasArr[0].close;
    const salida = [{ ema: e, close: velasArr[0].close, time: velasArr[0].time }];
    for (let i = 1; i < velasArr.length; i++) {
      const prev = e;
      e = velasArr[i].close * k + e * (1 - k);
      salida.push({ ema: e, prevEma: prev, close: velasArr[i].close, prevClose: velasArr[i - 1].close, time: velasArr[i].time });
    }
    return salida;
  }

  /* ------------------------------- señal M15 ------------------------------- */
  function detectarSenal(m15) {
    // Solo velas cerradas: se descarta la que está en formación
    const cerradas = m15.slice(0, -1);
    if (cerradas.length < 40) return null;
    const f = emaSerie(cerradas, 12);
    const s = emaSerie(cerradas, 26);
    const n = cerradas.length;
    const a = { close: f[n - 2].close, emaF: f[n - 2].ema, emaS: s[n - 2].ema };
    const b = { close: f[n - 1].close, emaF: f[n - 1].ema, emaS: s[n - 1].ema, time: f[n - 1].time };

    if (a.close <= a.emaF && b.close > b.emaF && b.emaF > b.emaS) {
      return { dir: "BUY", time: b.time, precio: b.close };
    }
    if (a.close >= a.emaF && b.close < b.emaF && b.emaF < b.emaS) {
      return { dir: "SELL", time: b.time, precio: b.close };
    }
    return null;
  }

  /* --------------------------- tendencia H1 ------------------------------- */
  function tendenciaH1(h1) {
    const cerradas = h1.slice(0, -1);
    if (cerradas.length < 55) return null;
    const e = emaSerie(cerradas, 50);
    const ultima = e[e.length - 1];
    return ultima.close > ultima.ema ? "BUY" : "SELL";
  }

  /* ------------------------- niveles SMC del gráfico ----------------------- */
  function nivelesSMC(m15) {
    const cerradas = m15.slice(0, -1).slice(-60);
    let bsl = -Infinity, ssl = Infinity;
    cerradas.forEach((c) => {
      if (c.high > bsl) bsl = c.high;
      if (c.low < ssl) ssl = c.low;
    });
    // ATR(14) para exigir un stop mínimo razonable
    const ult = cerradas.slice(-15);
    let suma = 0, n = 0;
    for (let i = 1; i < ult.length; i++) {
      suma += Math.max(
        ult[i].high - ult[i].low,
        Math.abs(ult[i].high - ult[i - 1].close),
        Math.abs(ult[i].low - ult[i - 1].close)
      );
      n++;
    }
    const atr = n ? suma / n : 0;
    const eq = (bsl + ssl) / 2;
    return { bsl, ssl, atr, eq };
  }

  function calcularStops(dir, precio, niveles) {
    const margen = 2 * CFG.punto;
    // Stop mínimo: 10 pips o 1.2 ATR (lo que sea mayor) para no morir por ruido
    const minRiesgo = Math.max(0.0010, (niveles.atr || 0) * 1.2);
    const candidatos = [niveles.eq, dir === "BUY" ? niveles.bsl : niveles.ssl];

    for (const objetivo of candidatos) {
      if (!(objetivo > 0)) continue;
      let sl, riesgo, premio;
      if (dir === "BUY") {
        sl = Math.min(niveles.ssl - margen, precio - minRiesgo);
        riesgo = precio - sl;
        premio = objetivo - precio;
      } else {
        sl = Math.max(niveles.bsl + margen, precio + minRiesgo);
        riesgo = sl - precio;
        premio = precio - objetivo;
      }
      if (!(riesgo > 0) || !(premio > 0)) continue;
      const rr = premio / riesgo;
      if (rr >= CFG.rrMinimo) return { sl, tp: objetivo, rr };
    }
    return null;
  }


  /* --------------------------- avisos a Telegram --------------------------- */
  async function notificar(texto) {
    try {
      await fetch("/api/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Radar-Auth": AUTH },
        body: JSON.stringify({ message: texto })
      });
    } catch (_) {}
  }

  function formatoEntrada(dir, stops, precio) {
    return (
      "⚡ *ENTRADA AUTOMÁTICA* ⚡\n" +
      "📊 " + CFG.symbol + " · " + dir + " · " + CFG.lotes.toFixed(2) + " lotes\n" +
      "💵 Entrada: `" + Number(precio).toFixed(CFG.digitos) + "`\n" +
      "🛑 SL: `" + stops.sl.toFixed(CFG.digitos) + "`\n" +
      "🎯 TP: `" + stops.tp.toFixed(CFG.digitos) + "`\n" +
      "⚖️ RR 1:" + stops.rr.toFixed(1) + " · Señal M5 + tendencia H1"
    );
  }

  /* ------------------------------ órdenes ---------------------------------- */
  async function enviarOrden(dir, stops) {
    const cuerpo = {
      terminal: (window.__MARO_MT5 && window.__MARO_MT5.terminal) || "PEPPERSTONE_DEMO",
      symbol: CFG.symbol,
      side: dir,
      lots: CFG.lotes,
      sl: Number(stops.sl.toFixed(CFG.digitos)),
      tp: Number(stops.tp.toFixed(CFG.digitos)),
      comment: "RadarAuto"
    };
    const r = await fetch("/api/mt5/order", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Radar-Auth": AUTH },
      body: JSON.stringify(cuerpo)
    });
    const j = await r.json();
    return j;
  }

  async function moverBE(ticket, nuevoSL, tpActual) {
    const r = await fetch("/api/mt5/modify", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Radar-Auth": AUTH },
      body: JSON.stringify({
        terminal: (window.__MARO_MT5 && window.__MARO_MT5.terminal) || "PEPPERSTONE_DEMO",
        ticket,
        sl: Number(nuevoSL.toFixed(CFG.digitos)),
        tp: Number(tpActual || 0)
      })
    });
    return r.json();
  }

  /* --------------------------- estado de cuenta ---------------------------- */
  async function refrescarCuenta() {
    try {
      const j = await pedir(
        `/api/mt5/status?terminal=${(window.__MARO_MT5 && window.__MARO_MT5.terminal) || "PEPPERSTONE_DEMO"}&symbol=${CFG.symbol}`
      );
      if (j && j.success) {
        estado.bid = Number(j.bid) || 0;
        estado.ask = Number(j.ask) || 0;
        const antes = estado.prev || {};
        const ahora = {};
        (j.positions || []).forEach((p) => {
          if (String(p.comment || "").indexOf("RadarAuto") === -1) return;
          ahora[p.ticket] = { sl: Number(p.sl || 0), tp: Number(p.tp || 0), profit: Number(p.profit || 0) };
        });
        Object.keys(ahora).forEach((tk) => {
          const a = antes[tk];
          const b = ahora[tk];
          if (!a) return;
          if (Math.abs((a.sl || 0) - (b.sl || 0)) > CFG.punto / 2) {
            notificar("🎯 *SL ACTUALIZADO* 🎯\n#" + tk + " " + CFG.symbol + "\nSL: `" + (b.sl || 0).toFixed(CFG.digitos) + "`");
          }
          if (Math.abs((a.tp || 0) - (b.tp || 0)) > CFG.punto / 2) {
            notificar("🎯 *TP ACTUALIZADO* 🎯\n#" + tk + " " + CFG.symbol + "\nTP: `" + (b.tp || 0).toFixed(CFG.digitos) + "`");
          }
        });
        Object.keys(antes).forEach((tk) => {
          if (!ahora[tk]) {
            notificar("📕 *POSICIÓN CERRADA* 📕\n#" + tk + " " + CFG.symbol + "\nÚltimo flotante: " + (antes[tk].profit || 0).toFixed(2) + " USD");
          }
        });
        estado.prev = ahora;
        estado.posiciones = j.positions || [];
        estado.balance = Number(j.balance) || 0;
      }
    } catch (_) {}
  }

  /* ------------------------------ break-even ------------------------------- */
  async function gestionarBE() {
    if (!estado.posiciones.length) return;
    // La comisión y el valor del pip se calculan con el VOLUMEN REAL de cada
    // posición, no con el lote configurado (pueden diferir).
    // Nunca menos de 0.8 pips: el BE debe cubrir la comisión, no empatar exacto.
    const pipsComisionDe = (vol) => {
      const v = Number(vol) || 1;
      const com = (CFG.comisionLote > 0 ? CFG.comisionLote : 8) * v;
      const pipVal = 10 * v;
      return Math.max(0.8, com / pipVal);
    };

    for (const p of estado.posiciones) {
      if (String(p.symbol || "").toUpperCase() !== CFG.symbol) continue;
      if (String(p.comment || "").indexOf("RadarAuto") === -1) continue;
      const compra = String(p.type).toUpperCase() === "BUY";
      const entrada = Number(p.open_price);
      const sl = Number(p.sl || 0);
      // El break-even se activa al 50% del riesgo, nunca antes de cubrir comisiones
      const riesgoPips = CFG.riesgoPorTicket[p.ticket] || 10;
      const pipsComision = pipsComisionDe(p.volume);
      const objetivoPips = Math.max(pipsComision + 2, 0.5 * riesgoPips);
      const actual = Number(p.current_price || entrada);
      const pipsGanados = Math.abs(actual - entrada) / (CFG.punto * 10);
      if (pipsGanados < objetivoPips) continue;

      const offset = pipsComision * CFG.punto * 10;
      const objetivo = compra ? entrada + offset : entrada - offset;
      const yaEnBE = compra ? sl >= objetivo - CFG.punto : (sl > 0 && sl <= objetivo + CFG.punto);
      if (yaEnBE) continue;

      const res = await moverBE(p.ticket, objetivo, p.tp);
      if (res && res.success) {
        notificar(
          "🔒 *BREAK-EVEN* 🔒\n📊 " + CFG.symbol + " #" + p.ticket + "\n" +
          "SL movido a `" + objetivo.toFixed(CFG.digitos) + "` (cubre comisiones)\n" +
          "🎯 TP sigue en `" + Number(p.tp || 0).toFixed(CFG.digitos) + "`"
        );
        if (estado.prev && estado.prev[p.ticket]) estado.prev[p.ticket].sl = objetivo;
      }
      registrar(res && res.success
        ? `🔒 SL a break-even en #${p.ticket} (${objetivo.toFixed(5)})`
        : `⚠️ No se pudo mover a BE #${p.ticket}: ${(res && (res.mensaje || res.error)) || ""}`);
    }
  }

  /* -------------------------------- ciclo ---------------------------------- */
  async function ciclo() {
    if (estado.ejecutando) return;
    estado.ejecutando = true;
    try {
      await refrescarCuenta();
      await gestionarBE();
      pintar();

      if (!CFG.auto) return;

      const [m15, h1] = await Promise.all([velas(CFG.tf, 120), velas("H1", 120)]);
      const senal = detectarSenal(m15);
      if (!senal) return;
      if (senal.time === CFG.ultimaSenal) return;

      const tendencia = tendenciaH1(h1);
      if (!tendencia) return;
      if (tendencia !== senal.dir) {
        CFG.ultimaSenal = senal.time;
        registrar(`⏭ Señal ${senal.dir} descartada: tendencia H1 ${tendencia}`);
        return;
      }

      const abiertas = estado.posiciones.filter(
        (p) => String(p.symbol || "").toUpperCase() === CFG.symbol
      );
      if (abiertas.length > 0) {
        CFG.ultimaSenal = senal.time;
        registrar(`⏭ Señal ${senal.dir}: ya hay ${abiertas.length} posición(es) en ${CFG.symbol}`);
        return;
      }

      const niveles = nivelesSMC(m15);
      const precio = senal.dir === "BUY" ? estado.ask : estado.bid;
      if (!precio) return;
      const stops = calcularStops(senal.dir, precio, niveles);
      if (!stops) {
        CFG.ultimaSenal = senal.time;
        registrar(`⏭ Señal ${senal.dir}: relación riesgo/beneficio insuficiente`);
        return;
      }

      CFG.ultimaSenal = senal.time;
      const res = await enviarOrden(senal.dir, stops);
      if (res && res.success) {
        registrar(
          `✅ ${senal.dir} ${CFG.lotes} ${CFG.symbol} · SL ${stops.sl.toFixed(5)} · TP ${stops.tp.toFixed(5)} · RR 1:${stops.rr.toFixed(1)}`
        );
        CFG.riesgoPorTicket[res.ticket] = Math.abs((res.price || precio) - stops.sl) / CFG.punto / 10;
        notificar(formatoEntrada(senal.dir, stops, res.price || precio));
      } else {
        registrar(`❌ Orden rechazada: ${(res && (res.mensaje || res.error)) || "sin respuesta"}`);
      }
      setTimeout(refrescarCuenta, 2500);
    } catch (err) {
      registrar("⚠️ " + err.message);
    } finally {
      estado.ejecutando = false;
      pintar();
    }
  }

  /* --------------------------------- UI ------------------------------------ */
  function registrar(texto) {
    const hora = new Date().toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    CFG.log.unshift(`[${hora}] ${texto}`);
    CFG.log = CFG.log.slice(0, 6);
    pintar();
  }

  function contenedor() {
    let el = document.getElementById("radarAutoTrade");
    if (el) return el;
    el = document.createElement("section");
    el.id = "radarAutoTrade";
    el.className = "at-card";
    const agentes = document.getElementById("radarAgentes");
    if (agentes && agentes.parentNode) {
      agentes.parentNode.insertBefore(el, agentes.nextSibling);
    } else {
      document.body.insertBefore(el, document.body.firstElementChild);
    }
    return el;
  }

  function pintar() {
    const el = contenedor();
    const señal = CFG.motorServidor ? "MOTOR SERVIDOR" : (CFG.auto ? "ACTIVO" : "APAGADO");
    el.innerHTML =
      `<div class="at-head">` +
      `<span class="at-titulo">⚡ EJECUCIÓN AUTOMÁTICA · M5 GBP/USD</span>` +
      `<button type="button" class="at-sw ${(CFG.auto || CFG.motorServidor) ? "on" : ""}" id="atToggle" ${CFG.motorServidor ? "disabled" : ""}>${señal}</button>` +
      `<span class="at-info">filtro tendencia H1 · BE con comisiones</span>` +
      `</div>` +
      `<div class="at-cfg">` +
      `<label>Lote <input type="number" id="atLotes" min="0.01" max="2" step="0.01" value="${CFG.lotes.toFixed(2)}"></label>` +
      `<label>Comisión ida+vuelta por lote ($) <input type="number" id="atComision" min="0" max="200" step="0.5" value="${CFG.comisionLote}"></label>` +
      `<span class="at-cfg-hint">RR mínimo 1:${CFG.rrMinimo} · stop mínimo 10 pips o 1.2 ATR</span>` +
      `</div>` +
      `<div class="at-log">` +
      (CFG.log.length
        ? CFG.log.map((l) => `<div>${l}</div>`).join("")
        : `<div class="at-vacio">Sin eventos todavía. Actívalo para operar las señales del gráfico.</div>`) +
      `</div>`;

    const inLotes = document.getElementById("atLotes");
    if (inLotes) {
      inLotes.addEventListener("change", () => {
        const v = Math.min(2, Math.max(0.01, Number(inLotes.value) || 0.1));
        CFG.lotes = Math.round(v * 100) / 100;
        try { localStorage.setItem("maro_at_lotes", String(CFG.lotes)); } catch (_) {}
        registrar("⚙️ Lotaje actualizado a " + CFG.lotes.toFixed(2));
      });
    }
    const inCom = document.getElementById("atComision");
    if (inCom) {
      inCom.addEventListener("change", () => {
        const v = Math.max(0, Number(inCom.value) || 0);
        CFG.comisionLote = Math.round(v * 100) / 100;
        try { localStorage.setItem("maro_at_comision", String(CFG.comisionLote)); } catch (_) {}
        registrar("⚙️ Comisión actualizada a $" + CFG.comisionLote.toFixed(2) + " por lote");
      });
    }

    const btn = document.getElementById("atToggle");
    if (btn) {
      btn.addEventListener("click", () => {
        CFG.auto = !CFG.auto;
        try { localStorage.setItem("maro_autotrade", CFG.auto ? "1" : "0"); } catch (_) {}
        registrar(CFG.auto ? "🟢 Ejecución automática ACTIVADA" : "🔴 Ejecución automática APAGADA");
        if (CFG.auto) ciclo();
      });
    }
  }

  async function detectarMotor() {
    try {
      const r = await fetch("/api/centinela", { cache: "no-store" });
      const j = await r.json();
      if (j && j.success && j.estado && j.estado.motor === "servidor") {
        CFG.motorServidor = true;
        CFG.auto = false; // el centinela del servidor ejecuta; el navegador solo muestra
      }
    } catch (_) {}
  }

  function iniciar() {
    detectarMotor();
    try {
      CFG.auto = localStorage.getItem("maro_autotrade") === "1";
      const lotes = Number(localStorage.getItem("maro_at_lotes"));
      if (lotes >= 0.01 && lotes <= 2) CFG.lotes = Math.round(lotes * 100) / 100;
      const com = Number(localStorage.getItem("maro_at_comision"));
      if (isFinite(com) && com >= 0) CFG.comisionLote = com;
    } catch (_) {}
    contenedor();
    pintar();
    ciclo();
    setInterval(ciclo, CFG.cicloMs);
  }

  window.MARO_AUTOTRADE = { CFG, estado, ciclo, detectarSenal, tendenciaH1, calcularStops };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", iniciar);
  } else {
    iniciar();
  }
})();
