/**
 * RADAR — capa de interacción del rediseño (Bitácora 2.0)
 *
 * Añade sin tocar el HTML original:
 *   - Rail lateral fijo con navegación por secciones y scroll-spy.
 *   - Paleta de comandos (Ctrl/Cmd + K).
 *   - Animaciones de entrada por scroll.
 *   - Contadores animados en las tarjetas KPI.
 *   - Atajos de teclado.
 *
 * Todo va protegido: si un elemento no existe, se ignora en silencio.
 */

(function () {
  "use strict";
  if (window.__RADAR_REDISENO_LOADED__) return;
  window.__RADAR_REDISENO_LOADED__ = true;

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function scrollToEl(el) {
    if (!el) return;
    var y = el.getBoundingClientRect().top + window.pageYOffset - 96;
    window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
  }

  /* ------------------------------------------------------------------ */
  /* Secciones navegables                                               */
  /* ------------------------------------------------------------------ */

  function secciones() {
    return [
      { id: "radar", icon: "📡", label: "Radar", short: "Radar", target: function () { return $(".radar-summary-strip"); } },
      { id: "liquidez", icon: "💧", label: "Liquidez", short: "Liquidez", target: function () { return $(".radar-grid") || $(".radar-header"); } },
      { id: "calendario", icon: "📅", label: "Calendario", short: "Calendario", target: function () { return $("#publicCalendarPanel"); } },
      { id: "operar", icon: "⚡", label: "Operar MT5", short: "Operar", target: function () { return $("#mt5ExecPanel") || $(".mt5-exec-panel") || $("#proMultiPanel"); } }
    ];
  }

  /* ------------------------------------------------------------------ */
  /* Rail                                                               */
  /* ------------------------------------------------------------------ */

  function montarRail() {
    if ($("#radarRail")) return;

    var rail = document.createElement("nav");
    rail.id = "radarRail";
    rail.setAttribute("aria-label", "Navegación del Radar");

    var html = '<div class="rail-logo" title="MARO Consultores">M</div>';

    secciones().forEach(function (s) {
      html += '<button class="rail-btn" type="button" data-rail="' + s.id +
        '" data-tip="' + s.label + '">' + s.icon +
        '<span class="rail-lbl">' + (s.short || s.label) + "</span></button>";
    });

    html += '<div class="rail-sep"></div>';
    html += '<a class="rail-btn" id="railAura" data-tip="Aura · agente IA" href="#">✦<span class="rail-lbl">Aura</span></a>';
    html += '<a class="rail-btn" id="railBitacora" data-tip="Bitácora 2.0" href="#">📊<span class="rail-lbl">Bitácora</span></a>';
    html += '<div class="rail-foot"><span class="rail-live" title="Flujo en vivo"></span></div>';

    rail.innerHTML = html;
    document.body.appendChild(rail);

    // Navegación por secciones
    $$(".rail-btn[data-rail]", rail).forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("data-rail");
        var sec = secciones().filter(function (s) { return s.id === id; })[0];
        if (!sec) return;
        var el = sec.target();
        if (id === "radar") {
          window.scrollTo({ top: 0, behavior: "smooth" });
        } else {
          scrollToEl(el);
        }
        marcarActivo(id);
      });
    });

    // Aura: abre su diálogo si está montada
    var auraBtn = $("#railAura", rail);
    if (auraBtn) {
      auraBtn.addEventListener("click", function (e) {
        e.preventDefault();
        if (typeof window.__cpFloatAbrir === "function") {
          window.__cpFloatAbrir();
        } else {
          var launcher = $("#cpfLauncher");
          if (launcher) launcher.click();
        }
      });
    }

    // Bitácora: mismo destino que el botón de la cabecera
    var bit = $("#railBitacora", rail);
    var bitTop = $("#btnBitacora");
    if (bit) {
      bit.href = bitTop ? bitTop.href : "../preview.html";
      bit.addEventListener("click", function (e) {
        // deja que el enlace navegue
        if (!bit.href) e.preventDefault();
      });
    }
  }

  function marcarActivo(id) {
    $$("#radarRail .rail-btn[data-rail]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-rail") === id);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Scroll-spy                                                        */
  /* ------------------------------------------------------------------ */

  function montarScrollSpy() {
    var puntos = secciones().map(function (s) {
      return { id: s.id, el: s.target() };
    }).filter(function (p) { return !!p.el; });

    if (!puntos.length) return;

    var activo = "radar";
    var onScroll = function () {
      var y = window.pageYOffset + 160;
      var actual = puntos[0].id;
      for (var i = 0; i < puntos.length; i++) {
        var el = puntos[i].el;
        if (el && el.getBoundingClientRect().top + window.pageYOffset <= y) actual = puntos[i].id;
      }
      if (actual !== activo) {
        activo = actual;
        marcarActivo(actual);
      }
    };

    var pendiente = false;
    window.addEventListener("scroll", function () {
      if (pendiente) return;
      pendiente = true;
      requestAnimationFrame(function () {
        pendiente = false;
        onScroll();
      });
    }, { passive: true });

    onScroll();
  }

  /* ------------------------------------------------------------------ */
  /* Animación de entrada                                              */
  /* ------------------------------------------------------------------ */

  function montarReveals() {
    var objetivos = $$(".radar-summary-strip .strip-card, .radar-grid .radar-card, .radar-calendar-panel, .copilot-master-panel");
    if (!objetivos.length) return;

    objetivos.forEach(function (el, i) {
      el.classList.add("reveal");
      el.style.transitionDelay = Math.min(i * 45, 320) + "ms";
    });

    if (!("IntersectionObserver" in window)) {
      objetivos.forEach(function (el) { el.classList.add("is-in"); });
      return;
    }

    var io = new IntersectionObserver(function (entradas) {
      entradas.forEach(function (e) {
        if (e.isIntersecting) {
          e.target.classList.add("is-in");
          io.unobserve(e.target);
        }
      });
    }, { threshold: 0.08, rootMargin: "0px 0px -40px 0px" });

    objetivos.forEach(function (el) { io.observe(el); });

    // Red de seguridad: si algo falla, nada puede quedarse invisible.
    setTimeout(function () {
      $$(".reveal:not(.is-in)").forEach(function (el) { el.classList.add("is-in"); });
    }, 1600);
  }

  /* ------------------------------------------------------------------ */
  /* Contadores animados en los KPI                                    */
  /* ------------------------------------------------------------------ */

  function animarNumero(el) {
    if (!el || el.dataset.animado === "1") return;
    var texto = (el.textContent || "").trim();
    var num = parseFloat(texto.replace(/[^\d.-]/g, ""));
    if (!isFinite(num) || num === 0) return;

    // Solo números "de precio": evita tocar porcentajes o conteos
    if (!/^[\d.,]+$/.test(texto)) return;

    el.dataset.animado = "1";
    var decimales = (texto.split(".")[1] || "").replace(/[^\d]/g, "").length;
    var inicio = performance.now();
    var dur = 620;

    function paso(t) {
      var p = Math.min(1, (t - inicio) / dur);
      var suave = 1 - Math.pow(1 - p, 3);
      var valor = num * suave;
      el.textContent = valor.toFixed(decimales);
      if (p < 1) requestAnimationFrame(paso);
      else el.textContent = texto;
    }
    requestAnimationFrame(paso);
  }

  function montarContadores() {
    var ids = ["stripPriceGBP", "stripPriceXAU", "stripPriceAUD"];
    ids.forEach(function (id) {
      var el = document.getElementById(id);
      if (el) setTimeout(function () { animarNumero(el); }, 350);
    });
  }

  /* ------------------------------------------------------------------ */
  /* Paleta de comandos (Ctrl / Cmd + K)                               */
  /* ------------------------------------------------------------------ */

  var palIdx = 0;
  var palItems = [];

  function comandos() {
    var lista = [
      { label: "Ir a Radar", kind: "Ir", run: function () { window.scrollTo({ top: 0, behavior: "smooth" }); marcarActivo("radar"); } },
      { label: "Ir a Liquidez y posicionamiento", kind: "Ir", run: function () { scrollToEl($(".radar-grid") || $(".radar-header")); } },
      { label: "Ir al Calendario macro", kind: "Ir", run: function () { scrollToEl($("#publicCalendarPanel")); } },
      { label: "Abrir a Aura (agente IA)", kind: "Acción", run: function () { window.__cpFloatAbrir && window.__cpFloatAbrir(); } },
      { label: "Abrir Bitácora 2.0", kind: "Enlace", run: function () { var a = document.getElementById("btnBitacora"); if (a) window.open(a.href, "_blank", "noopener"); } }
    ];

    var filtros = $$("[data-radar-filter]");
    filtros.forEach(function (b) {
      var txt = (b.textContent || "").trim();
      if (!txt) return;
      lista.push({ label: txt, kind: "Filtro", run: function () { b.click(); } });
    });

    return lista;
  }

  function montarPaleta() {
    if ($("#radarPalette")) return;

    var ov = document.createElement("div");
    ov.id = "radarPalette";
    ov.innerHTML =
      '<div class="pal-box">' +
      '<input class="pal-input" id="palInput" placeholder="Ir a una sección, cambiar activo o abrir a Aura…" autocomplete="off">' +
      '<ul class="pal-list" id="palList"></ul>' +
      '<div class="pal-foot"><span>↑ ↓ mover</span><span>Enter ejecutar</span><span>Esc cerrar</span></div>' +
      "</div>";
    document.body.appendChild(ov);

    var input = $("#palInput", ov);
    var list = $("#palList", ov);

    function pintar(filtro) {
      var q = String(filtro || "").toLowerCase().trim();
      palItems = comandos().filter(function (c) {
        return !q || c.label.toLowerCase().indexOf(q) !== -1 || c.kind.toLowerCase().indexOf(q) !== -1;
      }).slice(0, 12);
      palIdx = 0;
      list.innerHTML = palItems.map(function (c, i) {
        return '<li class="pal-item' + (i === 0 ? " sel" : "") + '" data-i="' + i + '">' +
          "<span>" + c.label + '</span><span class="pal-kind">' + c.kind + "</span></li>";
      }).join("");
      $$(".pal-item", list).forEach(function (li) {
        li.addEventListener("click", function () { ejecutar(Number(li.getAttribute("data-i"))); });
      });
    }

    function ejecutar(i) {
      var c = palItems[i];
      cerrar();
      if (c && typeof c.run === "function") c.run();
    }

    function mover(delta) {
      if (!palItems.length) return;
      palIdx = (palIdx + delta + palItems.length) % palItems.length;
      $$(".pal-item", list).forEach(function (li, i) {
        li.classList.toggle("sel", i === palIdx);
      });
      var sel = $(".pal-item.sel", list);
      if (sel && sel.scrollIntoView) sel.scrollIntoView({ block: "nearest" });
    }

    function abrir() {
      ov.classList.add("open");
      input.value = "";
      pintar("");
      setTimeout(function () { input.focus(); }, 30);
    }

    function cerrar() {
      ov.classList.remove("open");
    }

    input.addEventListener("input", function () { pintar(input.value); });
    input.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown") { e.preventDefault(); mover(1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); mover(-1); }
      else if (e.key === "Enter") { e.preventDefault(); ejecutar(palIdx); }
      else if (e.key === "Escape") { e.preventDefault(); cerrar(); }
    });
    ov.addEventListener("click", function (e) { if (e.target === ov) cerrar(); });

    document.addEventListener("keydown", function (e) {
      var k = String(e.key || "").toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === "k") {
        e.preventDefault();
        if (ov.classList.contains("open")) cerrar(); else abrir();
      } else if (k === "escape" && ov.classList.contains("open")) {
        cerrar();
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Barra de progreso de lectura                                      */
  /* ------------------------------------------------------------------ */

  function montarProgreso() {
    if ($("#radarProgress")) return;
    var bar = document.createElement("div");
    bar.id = "radarProgress";
    document.body.appendChild(bar);

    var pendiente = false;
    function pintar() {
      var h = document.documentElement.scrollHeight - window.innerHeight;
      var p = h > 0 ? (window.pageYOffset / h) * 100 : 0;
      bar.style.width = Math.max(0, Math.min(100, p)) + "%";
      pendiente = false;
    }
    window.addEventListener("scroll", function () {
      if (pendiente) return;
      pendiente = true;
      requestAnimationFrame(pintar);
    }, { passive: true });
    pintar();
  }

  /* ------------------------------------------------------------------ */
  /* Atajos                                                            */
  /* ------------------------------------------------------------------ */

  function montarAtajos() {
    document.addEventListener("keydown", function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      var tag = (e.target && e.target.tagName) || "";
      if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;

      var k = String(e.key || "").toLowerCase();
      if (k === "a") {
        e.preventDefault();
        if (typeof window.__cpFloatAbrir === "function") window.__cpFloatAbrir();
        else { var l = $("#cpfLauncher"); if (l) l.click(); }
      } else if (k === "r") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else if (k === "c") {
        scrollToEl($("#publicCalendarPanel"));
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Arranque                                                          */
  /* ------------------------------------------------------------------ */

  function iniciar() {
    montarRail();
    montarProgreso();
    montarPaleta();
    montarScrollSpy();
    montarReveals();
    montarContadores();
    montarAtajos();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { setTimeout(iniciar, 260); });
  } else {
    setTimeout(iniciar, 260);
  }

  // Al autenticarse el radar se reconstruye: reintenta una vez
  window.addEventListener("maro:auth-changed", function () {
    setTimeout(function () {
      montarRail();
      montarScrollSpy();
      montarReveals();
    }, 500);
  });
})();
