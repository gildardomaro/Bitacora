/**
 * Copiloto Bitácora — panel lateral (prototipo local)
 *
 * Habla con /api/agent (servidor local en scratch/copilot/dev_server.js).
 * No guarda nada en el servidor salvo lo que el backend ya expone.
 */

(function () {
  "use strict";
  if (window.__MARO_COPILOT_LOADED__) return;
  window.__MARO_COPILOT_LOADED__ = true;

  const SESSION_KEY = "maro_auth_session_v1";
  const MAX_HISTORY = 6;
  const state = {
    open: false,
    busy: false,
    mode: "fast",
    history: [],
    messages: []
  };

  /* ---------------------------------------------------------------- */
  /* Estilos                                                          */
  /* ---------------------------------------------------------------- */

  const CSS = `
  #mcFab{position:fixed;right:22px;bottom:22px;z-index:9998;display:flex;align-items:center;gap:8px;
    padding:12px 18px;border-radius:999px;border:1px solid rgba(0,229,255,.45);
    background:linear-gradient(135deg,rgba(0,229,255,.18),rgba(0,230,118,.12));
    color:#e2f7ff;font:600 13px/1 "Inter",system-ui,sans-serif;cursor:pointer;
    box-shadow:0 10px 30px rgba(0,0,0,.45),0 0 0 1px rgba(0,229,255,.08) inset;
    backdrop-filter:blur(10px);transition:transform .18s ease,box-shadow .18s ease}
  #mcFab:hover{transform:translateY(-2px);box-shadow:0 14px 36px rgba(0,229,255,.22)}
  #mcFab .mc-fab-dot{width:8px;height:8px;border-radius:50%;background:#00e676;box-shadow:0 0 8px #00e676}

  #mcPanel{position:fixed;top:0;right:0;height:100%;width:430px;z-index:9999;
    display:flex;flex-direction:column;background:rgba(8,13,26,.97);
    border-left:1px solid rgba(0,229,255,.22);box-shadow:-24px 0 60px rgba(0,0,0,.55);
    transform:translateX(105%);transition:transform .26s cubic-bezier(.22,.8,.3,1);
    font-family:"Inter",system-ui,sans-serif;color:#e2e8f0;backdrop-filter:blur(14px)}
  #mcPanel.mc-open{transform:translateX(0)}
  #mcPanel *{box-sizing:border-box}

  .mc-head{display:flex;align-items:center;justify-content:space-between;gap:10px;
    padding:16px 18px 12px;border-bottom:1px solid rgba(255,255,255,.07)}
  .mc-brand{display:flex;align-items:center;gap:10px;min-width:0}
  .mc-orb{width:30px;height:30px;border-radius:50%;flex:0 0 auto;
    background:radial-gradient(circle at 32% 30%,#7ef9ff,#00b8d4 45%,#0b3b52 100%);
    box-shadow:0 0 16px rgba(0,229,255,.55),0 0 40px rgba(0,229,255,.18);
    animation:mcPulse 3.4s ease-in-out infinite}
  @keyframes mcPulse{0%,100%{box-shadow:0 0 14px rgba(0,229,255,.45)}50%{box-shadow:0 0 26px rgba(0,229,255,.8)}}
  .mc-brand h3{margin:0;font-size:14px;letter-spacing:.2px}
  .mc-brand small{display:block;color:#7c8ba1;font-size:10.5px;margin-top:2px}
  .mc-close{background:transparent;border:0;color:#8aa0b8;font-size:18px;cursor:pointer;
    padding:4px 8px;border-radius:8px}
  .mc-close:hover{background:rgba(255,255,255,.06);color:#fff}

  .mc-ctx{display:flex;gap:8px;padding:10px 18px;border-bottom:1px solid rgba(255,255,255,.06);
    background:rgba(15,23,42,.35)}
  .mc-ctx label{flex:1;font-size:9.5px;text-transform:uppercase;letter-spacing:.8px;color:#6f839c}
  .mc-ctx select{width:100%;margin-top:3px;background:rgba(15,23,42,.9);color:#dbeafe;
    border:1px solid rgba(255,255,255,.1);border-radius:7px;padding:5px 7px;font-size:11px;outline:none}
  .mc-ctx select:focus{border-color:rgba(0,229,255,.55)}

  .mc-msgs{flex:1;overflow-y:auto;padding:16px 16px 8px;display:flex;flex-direction:column;gap:12px;
    scrollbar-width:thin;scrollbar-color:rgba(0,229,255,.35) transparent}
  .mc-msgs::-webkit-scrollbar{width:6px}
  .mc-msgs::-webkit-scrollbar-thumb{background:rgba(0,229,255,.28);border-radius:6px}

  .mc-msg{max-width:92%;padding:10px 12px;border-radius:12px;font-size:12.5px;line-height:1.5;
    white-space:normal;overflow-wrap:anywhere}
  .mc-user{align-self:flex-end;background:linear-gradient(135deg,rgba(0,229,255,.2),rgba(0,150,255,.16));
    border:1px solid rgba(0,229,255,.35);color:#eafcff}
  .mc-bot{align-self:flex-start;background:rgba(20,30,50,.85);border:1px solid rgba(255,255,255,.08)}
  .mc-bot p{margin:0 0 8px}
  .mc-bot p:last-child{margin-bottom:0}
  .mc-bot strong{color:#9beeff}
  .mc-bot h4{margin:10px 0 6px;font-size:12px;color:#00e5ff;text-transform:uppercase;letter-spacing:.6px}
  .mc-bot ul{margin:4px 0 8px;padding-left:18px}
  .mc-bot li{margin:2px 0}
  .mc-bot code{background:rgba(0,229,255,.12);border-radius:4px;padding:1px 5px;font-size:11px;color:#a5f3fc}
  .mc-bot table{width:100%;border-collapse:collapse;margin:6px 0;font-size:11px}
  .mc-bot th,.mc-bot td{border-bottom:1px solid rgba(255,255,255,.08);padding:4px 6px;text-align:left}
  .mc-bot th{color:#7dd3fc;font-weight:600}
  .mc-bot hr{border:0;border-top:1px solid rgba(255,255,255,.1);margin:8px 0}

  .mc-ticket{background:rgba(0,229,255,.14);border:1px solid rgba(0,229,255,.4);color:#9beeff;
    border-radius:999px;padding:1px 7px;font-size:10.5px;cursor:pointer;font-family:inherit}
  .mc-ticket:hover{background:rgba(0,229,255,.28)}

  .mc-tools{margin-top:8px;font-size:10.5px;color:#7c8ba1}
  .mc-tools summary{cursor:pointer;list-style:none;display:inline-flex;align-items:center;gap:6px;
    padding:3px 8px;border:1px dashed rgba(255,255,255,.14);border-radius:999px}
  .mc-tools summary::-webkit-details-marker{display:none}
  .mc-tools .mc-tool-row{display:flex;justify-content:space-between;gap:8px;padding:3px 2px;
    border-bottom:1px dotted rgba(255,255,255,.06);font-family:"JetBrains Mono",monospace}
  .mc-tools .mc-tool-row span:last-child{color:#5b6b80}

  .mc-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
  .mc-chip{background:rgba(15,23,42,.9);border:1px solid rgba(0,229,255,.28);color:#bdefff;
    border-radius:999px;padding:5px 10px;font-size:11px;cursor:pointer;font-family:inherit}
  .mc-chip:hover{background:rgba(0,229,255,.16);border-color:rgba(0,229,255,.55)}

  .mc-typing{display:flex;gap:4px;align-items:center;color:#7c8ba1;font-size:11px}
  .mc-typing i{width:5px;height:5px;border-radius:50%;background:#00e5ff;opacity:.4;animation:mcDot 1s infinite}
  .mc-typing i:nth-child(2){animation-delay:.15s}
  .mc-typing i:nth-child(3){animation-delay:.3s}
  @keyframes mcDot{0%,100%{opacity:.25;transform:translateY(0)}50%{opacity:1;transform:translateY(-2px)}}

  .mc-error{border-color:rgba(255,82,82,.5)!important;background:rgba(60,10,20,.5)!important;color:#ffcdd2!important}

  .mc-form{display:flex;gap:8px;align-items:flex-end;padding:10px 14px 6px;border-top:1px solid rgba(255,255,255,.07)}
  .mc-input{flex:1;resize:none;max-height:120px;min-height:38px;background:rgba(15,23,42,.92);
    color:#e2e8f0;border:1px solid rgba(255,255,255,.12);border-radius:10px;padding:9px 11px;
    font:inherit;font-size:12.5px;line-height:1.4;outline:none}
  .mc-input:focus{border-color:rgba(0,229,255,.55)}
  .mc-send{width:38px;height:38px;border-radius:10px;border:1px solid rgba(0,229,255,.4);
    background:linear-gradient(135deg,rgba(0,229,255,.25),rgba(0,230,118,.18));color:#eafcff;
    font-size:16px;cursor:pointer;flex:0 0 auto}
  .mc-send:disabled{opacity:.45;cursor:not-allowed}
  .mc-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;
    padding:0 14px 10px;color:#55657a;font-size:9.5px}
  .mc-mode{display:flex;gap:2px;background:rgba(15,23,42,.9);border:1px solid rgba(255,255,255,.1);
    border-radius:999px;padding:2px}
  .mc-mode button{background:transparent;border:0;color:#7c8ba1;font:600 9.5px/1 inherit;
    padding:4px 8px;border-radius:999px;cursor:pointer}
  .mc-mode button.on{background:rgba(0,229,255,.16);color:#9beeff}

  .mc-flash{animation:mcFlash 2.4s ease}
  @keyframes mcFlash{0%,100%{background:transparent}15%,70%{background:rgba(0,229,255,.14)}}

  @media (max-width:760px){
    #mcPanel{width:100%;height:82%;top:auto;border-left:0;border-top:1px solid rgba(0,229,255,.3);
      border-radius:18px 18px 0 0;transform:translateY(105%)}
    #mcPanel.mc-open{transform:translateY(0)}
    #mcFab{right:14px;bottom:14px;padding:10px 14px}
  }
  `;

  /* ---------------------------------------------------------------- */
  /* Utilidades                                                       */
  /* ---------------------------------------------------------------- */

  function hasSession() {
    try {
      const raw =
        localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY);
      if (!raw) return false;
      const s = JSON.parse(raw);
      return s && s.authenticated === true;
    } catch (_) {
      return false;
    }
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function inline(s) {
    return s
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/#(\d{5,})/g, '<button class="mc-ticket" data-ticket="$1">#$1</button>');
  }

  function mdToHtml(text) {
    const lines = esc(text).split("\n");
    const out = [];
    let list = null;
    let table = null;

    const flush = () => {
      if (list) {
        out.push("<ul>" + list.join("") + "</ul>");
        list = null;
      }
      if (table) {
        out.push(tableHtml(table));
        table = null;
      }
    };

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      const line = raw.trim();
      if (!line) {
        flush();
        continue;
      }
      if (line.startsWith("|")) {
        if (list) flush();
        if (!table) table = [];
        if (/^\|[\s:|-]+\|$/.test(line)) continue;
        table.push(
          line
            .replace(/^\||\|$/g, "")
            .split("|")
            .map((c) => c.trim())
        );
        continue;
      }
      if (table) flush();
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
        if (list) flush();
        out.push("<hr>");
        continue;
      }
      if (/^###\s+/.test(line)) {
        if (list) flush();
        out.push("<h4>" + inline(line.replace(/^###\s+/, "")) + "</h4>");
        continue;
      }
      if (/^[-*•·]\s+/.test(line)) {
        if (!list) list = [];
        list.push("<li>" + inline(line.replace(/^[-*•·]\s+/, "")) + "</li>");
        continue;
      }
      if (/^\d+[.)]\s+/.test(line)) {
        if (!list) list = [];
        list.push("<li>" + inline(line.replace(/^\d+[.)]\s+/, "")) + "</li>");
        continue;
      }
      if (list) flush();
      out.push("<p>" + inline(line) + "</p>");
    }
    flush();
    return out.join("");
  }

  function tableHtml(rows) {
    if (!rows.length) return "";
    const head = rows[0];
    const body = rows.slice(1);
    return (
      "<table><thead><tr>" +
      head.map((c) => "<th>" + inline(c) + "</th>").join("") +
      "</tr></thead><tbody>" +
      body
        .map(
          (r) =>
            "<tr>" + r.map((c) => "<td>" + inline(c) + "</td>").join("") + "</tr>"
        )
        .join("") +
      "</tbody></table>"
    );
  }

  function periodRange(value) {
    const days = Number(value);
    if (!days) return {};
    const hasta = new Date();
    const desde = new Date(hasta.getTime() - days * 86400000);
    const iso = (d) => d.toISOString().slice(0, 10);
    return { desde: iso(desde), hasta: iso(hasta) };
  }

  function currentContext() {
    const acc = document.getElementById("mcAccount");
    const per = document.getElementById("mcPeriod");
    const activeTab = document.querySelector(".tab-btn.active");
    return Object.assign(
      {
        cuenta: acc ? acc.value : "",
        vista: activeTab ? activeTab.textContent.trim() : ""
      },
      periodRange(per ? per.value : "30")
    );
  }

  /* ---------------------------------------------------------------- */
  /* UI                                                               */
  /* ---------------------------------------------------------------- */

  function inject() {
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.appendChild(style);

    const fab = document.createElement("button");
    fab.id = "mcFab";
    fab.type = "button";
    fab.innerHTML = '<span class="mc-fab-dot"></span><span>Copiloto</span>';
    fab.title = "Abrir el Copiloto (Ctrl+J)";

    const panel = document.createElement("aside");
    panel.id = "mcPanel";
    panel.setAttribute("aria-hidden", "true");
    panel.innerHTML = [
      '<div class="mc-head">',
      '  <div class="mc-brand">',
      '    <div class="mc-orb"></div>',
      '    <div><h3>Copiloto · Bitácora</h3><small id="mcStatus">Gemini · 484 operaciones</small></div>',
      "  </div>",
      '  <button class="mc-close" id="mcClose" aria-label="Cerrar">✕</button>',
      "</div>",
      '<div class="mc-ctx">',
      '  <label>Cuenta<select id="mcAccount">',
      '    <option value="">Todas</option>',
      '    <option value="PEPPERSTONE" selected>MARO · Pepperstone</option>',
      '    <option value="REAL1000">REAL1000</option>',
      '    <option value="BOT-1000">BOT-1000</option>',
      '    <option value="SMART+IA">smart+IA</option>',
      "  </select></label>",
      '  <label>Periodo<select id="mcPeriod">',
      '    <option value="7">Últimos 7 días</option>',
      '    <option value="30" selected>Últimos 30 días</option>',
      '    <option value="90">Últimos 90 días</option>',
      '    <option value="0">Histórico completo</option>',
      "  </select></label>",
      "</div>",
      '<div class="mc-msgs" id="mcMsgs"></div>',
      '<form class="mc-form" id="mcForm">',
      '  <textarea class="mc-input" id="mcInput" rows="1" placeholder="Pregunta sobre tus operaciones…"></textarea>',
      '  <button class="mc-send" id="mcSend" type="submit" aria-label="Enviar">➤</button>',
      "</form>",
      '<div class="mc-foot">',
      "  <span>Enter envía · Ctrl+J abre/cierra</span>",
      '  <div class="mc-mode" id="mcMode">',
      '    <button type="button" data-mode="fast" class="on">⚡ Rápido</button>',
      '    <button type="button" data-mode="deep">🧠 Profundo</button>',
      "  </div>",
      "</div>"
    ].join("");

    document.body.appendChild(fab);
    document.body.appendChild(panel);

    fab.addEventListener("click", () => toggle(true));
    panel.querySelector("#mcClose").addEventListener("click", () => toggle(false));

    const form = panel.querySelector("#mcForm");
    const input = panel.querySelector("#mcInput");

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      send();
    });

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        send();
      }
    });

    input.addEventListener("input", () => {
      input.style.height = "auto";
      input.style.height = Math.min(120, input.scrollHeight) + "px";
    });

    panel.querySelector("#mcMode").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-mode]");
      if (!b) return;
      state.mode = b.dataset.mode;
      panel.querySelectorAll("#mcMode button").forEach((x) => {
        x.classList.toggle("on", x === b);
      });
    });

    panel.querySelector("#mcMsgs").addEventListener("click", (e) => {
      const t = e.target.closest(".mc-ticket");
      if (t) {
        jumpToTicket(t.dataset.ticket);
        return;
      }
      const chip = e.target.closest(".mc-chip");
      if (chip && !state.busy) {
        input.value = chip.dataset.q || chip.textContent.trim();
        send();
      }
    });

    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "j" || e.key === "J")) {
        e.preventDefault();
        toggle(!state.open);
      }
      if (e.key === "Escape" && state.open) toggle(false);
    });

    welcome();
  }

  function welcome() {
    const box = document.getElementById("mcMsgs");
    if (!box) return;
    box.innerHTML =
      '<div class="mc-msg mc-bot">' +
      "<p><strong>Listo.</strong> Tengo tus operaciones, sus notas y el calendario del Radar. " +
      "Pregúntame con cifras: puedo comparar meses, buscar patrones y citarte los tickets.</p>" +
      '<div class="mc-chips">' +
      '<button class="mc-chip" data-q="Resume mi rendimiento de los últimos 30 días con win rate, profit factor y drawdown, y dime lo más relevante.">Resumen de 30 días</button>' +
      '<button class="mc-chip" data-q="¿Cuáles son mis 5 peores operaciones de los últimos 90 días y qué tienen en común? Cita los tickets.">5 peores operaciones</button>' +
      '<button class="mc-chip" data-q="¿En qué símbolo, estrategia y día de la semana gano y pierdo más? Usa el histórico completo.">Dónde gano y pierdo</button>' +
      '<button class="mc-chip" data-q="Analiza si estoy sobreoperando o haciendo revenge trading: revisa rachas, operaciones por día y tamaño de lote tras una pérdida.">¿Sobreopero?</button>' +
      "</div></div>";
  }

  function toggle(open) {
    state.open = open;
    const panel = document.getElementById("mcPanel");
    const fab = document.getElementById("mcFab");
    if (!panel || !fab) return;
    panel.classList.toggle("mc-open", open);
    panel.setAttribute("aria-hidden", open ? "false" : "true");
    fab.style.display = open ? "none" : "flex";
    if (open) {
      setTimeout(() => {
        const input = document.getElementById("mcInput");
        if (input) input.focus();
      }, 120);
    }
  }

  function append(role, html, opts) {
    const box = document.getElementById("mcMsgs");
    if (!box) return null;
    const div = document.createElement("div");
    div.className = "mc-msg " + (role === "user" ? "mc-user" : "mc-bot");
    if (opts && opts.error) div.classList.add("mc-error");
    div.innerHTML = html;
    box.appendChild(div);

    if (role === "user" || (opts && opts.bottom)) {
      box.scrollTop = box.scrollHeight;
    } else {
      const top =
        div.getBoundingClientRect().top -
        box.getBoundingClientRect().top +
        box.scrollTop -
        10;
      box.scrollTop = Math.max(0, top);
    }
    return div;
  }

  function setBusy(busy) {
    state.busy = busy;
    const send = document.getElementById("mcSend");
    const input = document.getElementById("mcInput");
    if (send) send.disabled = busy;
    if (input) input.disabled = busy;
  }

  async function send() {
    if (state.busy) return;
    const input = document.getElementById("mcInput");
    const text = input.value.trim();
    if (!text) return;

    input.value = "";
    input.style.height = "auto";
    append("user", "<p>" + esc(text) + "</p>");

    const typing = document.createElement("div");
    typing.className = "mc-msg mc-bot";
    typing.innerHTML =
      '<div class="mc-typing"><i></i><i></i><i></i><span id="mcElapsed">consultando…</span></div>';
    document.getElementById("mcMsgs").appendChild(typing);
    document.getElementById("mcMsgs").scrollTop = 9e9;

    const started = Date.now();
    const timer = setInterval(() => {
      const el = document.getElementById("mcElapsed");
      if (el) el.textContent = "consultando… " + Math.round((Date.now() - started) / 1000) + "s";
    }, 1000);

    setBusy(true);

    try {
      const resp = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          context: currentContext(),
          history: state.history.slice(-MAX_HISTORY),
          mode: state.mode
        })
      });
      const data = await resp.json();
      clearInterval(timer);
      typing.remove();

      if (!resp.ok || !data.success) {
        append(
          "bot",
          "<p><strong>No pude responder.</strong></p><p>" +
            esc(data.error || "Error " + resp.status) +
            "</p><p><small>" +
            esc(data.hint || "Revisa que el servidor local esté corriendo.") +
            '</small></p><div class="mc-chips"><button class="mc-chip" data-q="' +
            esc(text) +
            '">↻ Reintentar</button></div>',
          { error: true }
        );
        return;
      }

      append("bot", buildAnswerHtml(data));
      state.history.push({ role: "user", text: text });
      state.history.push({ role: "assistant", text: data.text });
      addFollowups(data);

      const status = document.getElementById("mcStatus");
      if (status && data.model) {
        const secs = data.ms ? Math.round(data.ms / 100) / 10 + "s" : "ok";
        status.textContent =
          data.model.replace(/^gemini-/, "") + " · " + secs + (data.degraded ? " · alterno" : "");
      }
    } catch (e) {
      clearInterval(timer);
      typing.remove();
      append(
        "bot",
        "<p><strong>Sin conexión con el agente.</strong></p><p>Arranca el servidor local del prototipo:</p>" +
          "<p><code>node scratch/copilot/dev_server.js</code></p>" +
          "<p><small>" + esc(e.message || "") + "</small></p>" +
          '<div class="mc-chips"><button class="mc-chip" data-q="' +
          esc(text) +
          '">↻ Reintentar</button></div>',
        { error: true }
      );
    } finally {
      setBusy(false);
    }
  }

  function buildAnswerHtml(data) {
    let html = mdToHtml(data.text || "");
    if (data.tools && data.tools.length) {
      html +=
        '<details class="mc-tools"><summary>🛠 ' +
        data.tools.length +
        " consulta" +
        (data.tools.length > 1 ? "s" : "") +
        "</summary>" +
        data.tools
          .map(
            (t) =>
              '<div class="mc-tool-row"><span>' +
              esc(t.name) +
              "</span><span>" +
              esc(t.resumen || "") +
              " · " +
              (t.ms || 0) +
              "ms</span></div>"
          )
          .join("") +
        "</details>";
    }
    return html;
  }

  function addFollowups(data) {
    const used = (data.tools || []).map((t) => t.name);
    const suggestions = [];
    if (used.includes("buscar_operaciones")) {
      suggestions.push("Compáralo con el periodo anterior");
      suggestions.push("Dame el detalle de la peor operación");
    }
    if (used.includes("resumen_periodo")) {
      suggestions.push("¿En qué estrategia pierdo más?");
      suggestions.push("¿Cómo voy este mes vs el anterior?");
    }
    if (used.includes("estadisticas_por")) {
      suggestions.push("Muéstrame las operaciones de ese grupo");
      suggestions.push("¿Influye la hora de entrada?");
    }
    if (!suggestions.length) {
      suggestions.push("Resume mi último mes");
      suggestions.push("¿Cuáles son mis 5 peores operaciones?");
    }

    const box = document.getElementById("mcMsgs");
    const div = document.createElement("div");
    div.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;margin:-4px 0 4px 4px;";
    div.innerHTML = suggestions
      .slice(0, 3)
      .map(
        (s) =>
          '<button class="mc-chip" data-q="' + esc(s) + '">' + esc(s) + "</button>"
      )
      .join("");
    box.appendChild(div);
    box.scrollTop = 9e9;
  }

  function jumpToTicket(ticket) {
    const wanted = String(ticket || "").trim();
    if (!wanted) return;
    toggle(false);

    const tab = document.querySelector('[data-tab="tab-trades"]');
    if (tab) tab.click();

    setTimeout(() => {
      let row = document.querySelector(
        '#tradesTableBody tr[data-ticket="' + wanted + '"]'
      );

      // La tabla solo muestra las últimas 200 operaciones: si el ticket es
      // más antiguo, se filtra por él y se vuelve a buscar.
      if (!row) {
        const search = document.getElementById("tradeSearchInput");
        if (search) {
          search.value = wanted;
          search.dispatchEvent(new Event("input", { bubbles: true }));
          row = document.querySelector(
            '#tradesTableBody tr[data-ticket="' + wanted + '"]'
          );
        }
      }
      if (!row) return;

      row.scrollIntoView({ block: "center", behavior: "smooth" });
      row.classList.remove("mc-flash");
      void row.offsetWidth;
      row.classList.add("mc-flash");
      setTimeout(() => row.classList.remove("mc-flash"), 2600);
    }, 220);
  }

  /* ---------------------------------------------------------------- */
  /* Arranque                                                         */
  /* ---------------------------------------------------------------- */

  // El copiloto necesita backend. Si no responde (p. ej. GitHub Pages),
  // no se inyecta nada para no romper el sitio publicado.
  function boot() {
    if (!hasSession()) return;
    if (document.getElementById("mcPanel")) return;

    fetch("/api/health", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((h) => {
        if (!h || h.ok !== true) return;
        inject();
        const status = document.getElementById("mcStatus");
        if (status && h.operaciones) {
          status.textContent = "Gemini · " + h.operaciones + " operaciones";
        }
      })
      .catch(() => {});
  }

  if (hasSession()) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", boot);
    } else {
      boot();
    }
  } else {
    window.addEventListener("maro:auth-changed", (e) => {
      if (e && e.detail && e.detail.authenticated) boot();
    });
  }
})();
