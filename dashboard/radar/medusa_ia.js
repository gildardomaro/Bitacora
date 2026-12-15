/* Medusa IA — el centinela animado como avatar del asistente (Radar y Bitácora) */
(function () {
  "use strict";
  if (window.__MEDUSA_IA_LOADED__) return;
  window.__MEDUSA_IA_LOADED__ = true;

  var esRadar = !!document.getElementById("cpFloatAgent");
  var stage = null;
  var auraEl = null;

  function estado(panelAbierto, hablando) {
    if (hablando) return "responding";
    if (panelAbierto) return "thinking";
    return "idle";
  }

  function actualizar() {
    if (!stage || !auraEl) return;
    var hablando = auraEl.classList.contains("talking");
    var panel = esRadar ? document.getElementById("cpFloatAgent") : document.querySelector(".app");
    var abierto = panel ? (esRadar ? panel.classList.contains("cpf-open") : panel.classList.contains("chat-open")) : false;
    var st = estado(abierto, hablando);
    try { stage.setState(st); } catch (_) {}
  }

  function montar() {
    if (!window.SentinelAIStage) { setTimeout(montar, 400); return; }
    var svg = document.querySelector("#cpfLauncher svg.aura-fig, #auraBtn svg.aura-fig");
    if (!svg) { setTimeout(montar, 600); return; }

    var cont = document.createElement("div");
    cont.className = "medusa-av";
    cont.id = esRadar ? "medusaRadar" : "medusaBitacora";
    svg.parentNode.replaceChild(cont, svg);

    stage = new window.SentinelAIStage(cont, {
      state: "idle",
      sentinels: 1,
      showGraph: false,
      showLabels: false,
      showHud: false,
      transparent: true,
      interactive: false,
      compact: true,
      autoOrbit: true,
      scale: 1.3
    });
    window.__MEDUSA = { stage: stage, set: function (s) { try { stage.setState(s); } catch (_) {} }, update: actualizar };

    auraEl = document.getElementById("cpfAura") || document.getElementById("aura");
    if (auraEl) {
      var obs = new MutationObserver(actualizar);
      obs.observe(auraEl, { attributes: true, attributeFilter: ["class"] });

      // Panel abierto / cerrado
      var panel = esRadar ? document.getElementById("cpFloatAgent") : document.querySelector(".app");
      if (panel) obs.observe(panel, { attributes: true, attributeFilter: ["class"] });

      // Hover: escucha
      auraEl.addEventListener("mouseenter", function () {
        if (stage && !auraEl.classList.contains("talking")) {
          var panel2 = esRadar ? document.getElementById("cpFloatAgent") : document.querySelector(".app");
          var abierto2 = panel2 ? (esRadar ? panel2.classList.contains("cpf-open") : panel2.classList.contains("chat-open")) : false;
          if (!abierto2) { try { stage.setState("listening"); } catch (_) {} }
        }
      });
      auraEl.addEventListener("mouseleave", actualizar);
      actualizar();
    }

    // También escucha el estado que expone el copiloto del Radar (si existe)
    if (esRadar && typeof window.__setOrbState === "function") {
      var orig = window.__setOrbState;
      window.__setOrbState = function (s) {
        try { orig(s); } catch (_) {}
        if (stage) {
          if (s === "thinking") { try { stage.setState("thinking"); } catch (_) {} }
          else if (s === "idle") { actualizar(); }
        }
      };
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", montar);
  else montar();
})();
