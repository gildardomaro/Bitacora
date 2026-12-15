/**
 * Centinelas IA — Animación 3D en Canvas inspirada en los agentes bioluminiscentes MEDUSA.
 * Diseñada para integrarse como indicador de IA, fondo interactivo o widget en plataformas web.
 *
 * Uso programático:
 *   const stage = new SentinelAIStage(canvasOrContainer, { state: 'thinking', sentinels: 5 });
 *   stage.setState('responding');
 *
 * Uso como Web Component:
 *   <centinelas-ia state="thinking" sentinels="5" show-graph="true" show-labels="true"></centinelas-ia>
 */
(function (global) {
  'use strict';

  const STATE_PRESETS = {
    idle: {
      code: '01 IDLE · MONITOR',
      subtitle: 'patrullaje pasivo · señales en espera',
      primary: [56, 189, 248],     // cyan hielo
      secondary: [34, 211, 238],   // teal luminoso
      coreWarm: [245, 158, 11],    // ámbar sutil para unidad líder
      speed: 0.55,
      pulseRate: 1.4,
      packetSpeed: 0.35,
      cameraYawAmp: 0.24,
      cameraPitchBase: 0.48,
      sentinelStatus: ['IDLE', 'SEEK', 'IDLE', 'PATROL', 'IDLE'],
      readTags: ['READ velas M5', 'READ liquidez', 'READ SMC', 'READ context · 4.2kB']
    },
    listening: {
      code: '02 LISTENING · INPUT',
      subtitle: 'capturando contexto · sincronizando nodos',
      primary: [96, 165, 250],     // azul eléctrico
      secondary: [56, 189, 248],   // cyan
      coreWarm: [125, 211, 252],   // azul hielo
      speed: 0.78,
      pulseRate: 2.1,
      packetSpeed: 0.6,
      cameraYawAmp: 0.18,
      cameraPitchBase: 0.42,
      sentinelStatus: ['LISTEN', 'SYNC', 'LISTEN', 'STREAM', 'READY'],
      readTags: ['STREAM precio', 'READ velas M5', 'SYNC indicadores', 'LOCK señal']
    },
    thinking: {
      code: '03 QUERY RUNS · ROUTING',
      subtitle: 'analizando rutas · inspeccionando nodos',
      primary: [52, 211, 153],     // esmeralda / verde query
      secondary: [245, 158, 11],   // ámbar de decisión
      coreWarm: [251, 191, 36],    // dorado
      speed: 1.18,
      pulseRate: 2.8,
      packetSpeed: 1.05,
      cameraYawAmp: 0.34,
      cameraPitchBase: 0.56,
      sentinelStatus: ['QUERY', 'SEEK', 'SCAN', 'ROUTE', 'TRACE'],
      readTags: ['VERIFY filtros · 12.4 kB', 'GATE RR · 12.3 kB', 'QUERY velas M5', 'TRACE route_4']
    },
    responding: {
      code: '04 STREAMING · OUTPUT',
      subtitle: 'generando respuesta · flujo continuo activo',
      primary: [34, 211, 238],     // cyan brillante
      secondary: [52, 211, 153],   // verde esmeralda
      coreWarm: [167, 243, 208],   // menta luminoso
      speed: 1.0,
      pulseRate: 2.4,
      packetSpeed: 1.25,
      cameraYawAmp: 0.22,
      cameraPitchBase: 0.44,
      sentinelStatus: ['EMIT', 'STREAM', 'WRITE', 'VERIFY', 'EMIT'],
      readTags: ['EMIT orden MT5', 'WRITE bitacora', 'CHECK SL/TP', 'SYNC Telegram']
    },
    alert: {
      code: '05 ANOMALY FOUND',
      subtitle: '38 ms · inspección profunda · alerta activa',
      primary: [244, 63, 94],      // carmesí / magenta
      secondary: [190, 242, 100],  // lima sonar
      coreWarm: [251, 146, 60],    // naranja alerta
      speed: 1.35,
      pulseRate: 3.4,
      packetSpeed: 1.35,
      cameraYawAmp: 0.3,
      cameraPitchBase: 0.58,
      sentinelStatus: ['ALERT', 'SONAR', 'VERIFY', 'ISOLATE', 'ALERT'],
      readTags: ['READ noticias', 'SONAR liquidez · 38ms', 'FLAG spread', 'CHECK filtros']
    },
    success: {
      code: '06 DEPLOYED · VERIFIED',
      subtitle: '36 de 36 validaciones aprobadas',
      primary: [16, 185, 129],     // esmeralda
      secondary: [250, 204, 21],   // oro
      coreWarm: [253, 224, 71],    // dorado brillante
      speed: 0.65,
      pulseRate: 1.7,
      packetSpeed: 0.7,
      cameraYawAmp: 0.2,
      cameraPitchBase: 0.36,
      sentinelStatus: ['PASS', 'LOCK 99', 'PASS', 'LIVE', 'PASS'],
      readTags: ['PASS RR 1.2', 'APPROVE entrada', 'BE 50%', 'CENTINELA LIVE']
    }
  };

  const GRAPH_NODES_TEMPLATE = [
    { id: 'signal_feed', label: 'EMA 12/26', x: -270, y: -185, w: 112, h: 56, kind: 'wave' },
    { id: 'schema_map', label: 'SMC · BSL/SSL', x: -270, y: -95, w: 112, h: 56, kind: 'bars' },
    { id: 'baseline', label: 'Liquidez OANDA', x: -270, y: -5, w: 112, h: 56, kind: 'wave' },
    { id: 'alerts_open', label: 'Noticias', x: -270, y: 85, w: 112, h: 56, kind: 'radar' },
    { id: 'last_run', label: 'Riesgo · DD 5%', x: -270, y: 175, w: 112, h: 56, kind: 'matrix' },

    { id: 'context', label: 'GBPUSD · M5', x: -85, y: -175, w: 132, h: 62, kind: 'bars' },
    { id: 'plan', label: 'XAUUSD · M5', x: -85, y: -80, w: 132, h: 62, kind: 'nodes' },
    { id: 'score', label: 'Score · sesgo', x: -85, y: 15, w: 132, h: 62, kind: 'wave' },
    { id: 'verify', label: 'Filtros · ventana', x: -85, y: 110, w: 132, h: 62, kind: 'matrix' },
    { id: 'gate', label: 'RR ≥ 1.2', x: -85, y: 200, w: 132, h: 56, kind: 'gauge' },

    { id: 'decide', label: 'Centinela · decide', x: 95, y: -175, w: 132, h: 62, kind: 'bars' },
    { id: 'query', label: 'Consenso IA', x: 95, y: -80, w: 132, h: 62, kind: 'wave' },
    { id: 'transform', label: 'SL / TP', x: 95, y: 15, w: 132, h: 62, kind: 'nodes' },
    { id: 'validate', label: 'BE · 50%', x: 95, y: 110, w: 132, h: 62, kind: 'gauge' },
    { id: 'critic', label: 'Guardia de riesgo', x: 95, y: 200, w: 132, h: 56, kind: 'ekg' },

    { id: 'router', label: 'MT5 · DSHBridge', x: 265, y: -165, w: 116, h: 58, kind: 'code' },
    { id: 'risk', label: 'Riesgo · 1%', x: 265, y: -65, w: 116, h: 56, kind: 'bars' },
    { id: 'alerts', label: 'Telegram', x: 265, y: 25, w: 116, h: 56, kind: 'wave' },
    { id: 'warehouse', label: 'Bitácora', x: 265, y: 115, w: 116, h: 56, kind: 'matrix' },
    { id: 'deploy', label: 'Orden ejecutada', x: 265, y: 200, w: 116, h: 56, kind: 'radar' }
  ];

  const GRAPH_LINKS_TEMPLATE = [
    ['signal_feed', 'context'], ['signal_feed', 'plan'],
    ['schema_map', 'context'], ['schema_map', 'query'],
    ['baseline', 'score'], ['baseline', 'transform'],
    ['alerts_open', 'verify'], ['alerts_open', 'critic'],
    ['last_run', 'gate'], ['last_run', 'validate'],
    ['context', 'decide'], ['context', 'query'],
    ['plan', 'decide'], ['plan', 'transform'],
    ['score', 'transform'], ['score', 'validate'],
    ['verify', 'validate'], ['verify', 'critic'],
    ['gate', 'critic'], ['gate', 'deploy'],
    ['decide', 'router'], ['decide', 'risk'],
    ['query', 'risk'], ['query', 'alerts'],
    ['transform', 'alerts'], ['transform', 'warehouse'],
    ['validate', 'warehouse'], ['validate', 'deploy'],
    ['critic', 'deploy'], ['signal_feed', 'schema_map'],
    ['schema_map', 'baseline'], ['baseline', 'alerts_open'],
    ['alerts_open', 'last_run']
  ];

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function lerpColor(c1, c2, t) {
    return [
      Math.round(lerp(c1[0], c2[0], t)),
      Math.round(lerp(c1[1], c2[1], t)),
      Math.round(lerp(c1[2], c2[2], t))
    ];
  }

  function rgba(rgb, a) {
    return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a.toFixed(3)})`;
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w * 0.5, h * 0.5);
    if (typeof ctx.roundRect === 'function') {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, rad);
      return;
    }
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  class SentinelAIStage {
    constructor(target, options = {}) {
      if (typeof target === 'string') {
        target = document.querySelector(target);
      }
      if (!target) {
        throw new Error('SentinelAIStage: contenedor o canvas no encontrado.');
      }

      if (target.tagName && target.tagName.toLowerCase() === 'canvas') {
        this.canvas = target;
        this.container = target.parentElement || target;
        this._ownsCanvas = false;
      } else {
        this.container = target;
        this.canvas = document.createElement('canvas');
        this.canvas.style.width = '100%';
        this.canvas.style.height = '100%';
        this.canvas.style.display = 'block';
        this.container.appendChild(this.canvas);
        this._ownsCanvas = true;
      }

      this.ctx = this.canvas.getContext('2d');
      this.options = Object.assign(
        {
          state: 'idle',
          sentinels: 5,
          showGraph: true,
          showLabels: true,
          showHud: false,
          transparent: false,
          interactive: true,
          compact: false,
          autoOrbit: true,
          scale: 1
        },
        options
      );

      this.width = 800;
      this.height = 600;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);

      this._preset = STATE_PRESETS[this.options.state] || STATE_PRESETS.idle;
      this._currentPrimary = [...this._preset.primary];
      this._currentSecondary = [...this._preset.secondary];
      this._currentWarm = [...this._preset.coreWarm];
      this._speed = this._preset.speed;
      this._pulseRate = this._preset.pulseRate;

      this.pointer = { x: 0, y: 0, targetX: 0, targetY: 0, active: false };
      this.camera = { yaw: 0, pitch: 0.45, zoom: 1.0 };
      this.time = 0;
      this._lastTs = 0;
      this._rafId = null;
      this._destroyed = false;

      this._initGraph();
      this._initSentinels(this.options.sentinels);
      this._initPackets();
      this._bindEvents();
      this.resize();
      this.start();
    }

    _initGraph() {
      this.nodes = GRAPH_NODES_TEMPLATE.map((n, i) => ({
        ...n,
        z: 0,
        phase: i * 0.6,
        pulse: 0
      }));
      this.nodeMap = {};
      this.nodes.forEach((n) => {
        this.nodeMap[n.id] = n;
      });
      this.links = GRAPH_LINKS_TEMPLATE.map(([a, b], i) => ({
        a: this.nodeMap[a],
        b: this.nodeMap[b],
        idx: i
      }));
    }

    _pickTargetPoint(index) {
      if (this.options.showGraph && this.nodes.length > 0 && !this.options.compact) {
        const node = this.nodes[Math.floor(Math.random() * this.nodes.length)];
        return {
          x: node.x + (Math.random() - 0.5) * 28,
          y: node.y + (Math.random() - 0.5) * 18,
          z: 58 + Math.random() * 44,
          nodeId: node.id
        };
      }
      const angle = (index / Math.max(1, this.options.sentinels)) * Math.PI * 2 + Math.random() * 1.4;
      const rx = this.options.compact ? 95 : 220;
      const ry = this.options.compact ? 70 : 165;
      return {
        x: Math.cos(angle) * (rx * (0.35 + Math.random() * 0.65)),
        y: Math.sin(angle) * (ry * (0.35 + Math.random() * 0.65)),
        z: 45 + Math.random() * 55,
        nodeId: null
      };
    }

    _initSentinels(count) {
      const nCount = clamp(Math.round(count), 1, 10);
      this.sentinels = [];
      for (let i = 0; i < nCount; i++) {
        const start = this._pickTargetPoint(i);
        const end = this._pickTargetPoint(i + 1);
        const tentacleCount = 7;
        const tentacles = [];
        for (let t = 0; t < tentacleCount; t++) {
          const norm = (t / (tentacleCount - 1)) * 2 - 1; // -1..1
          const segs = [];
          for (let s = 0; s < 7; s++) {
            segs.push({ x: 0, y: s * 8 });
          }
          tentacles.push({
            offset: norm,
            length: (0.72 + (1 - Math.abs(norm)) * 0.35) * (0.85 + Math.random() * 0.25),
            phase: Math.random() * Math.PI * 2,
            hasBead: t === 0 || t === tentacleCount - 1 || t % 2 === 0,
            segs
          });
        }

        const isWarm = i === 4 || (nCount >= 3 && i === nCount - 1 && Math.random() > 0.35);
        this.sentinels.push({
          id: `MEDUSA-0${i + 1}`,
          idx: i,
          x: start.x,
          y: start.y,
          z: start.z,
          vx: 0,
          vy: 0,
          from: start,
          to: end,
          ctrl: {
            x: (start.x + end.x) * 0.5 + (Math.random() - 0.5) * 140,
            y: (start.y + end.y) * 0.5 + (Math.random() - 0.5) * 120,
            z: 85 + Math.random() * 45
          },
          progress: Math.random() * 0.6,
          travelDuration: 2.8 + Math.random() * 2.2,
          dwellTimer: 0,
          dwellDuration: 1.0 + Math.random() * 1.4,
          scanning: false,
          sonarTimer: 0,
          readTag: '',
          phaseOffset: Math.random() * Math.PI * 2,
          scale: this.options.compact ? 0.85 : 0.92 + (i % 3) * 0.08,
          isWarm,
          sparkline: Array.from({ length: 12 }, () => 0.2 + Math.random() * 0.7),
          tentacles
        });
      }
    }

    _initPackets() {
      this.packets = Array.from({ length: 28 }, (_, i) => ({
        linkIdx: i % this.links.length,
        t: Math.random(),
        speed: 0.28 + Math.random() * 0.45,
        warm: i % 5 === 0
      }));
    }

    _bindEvents() {
      this._onResize = () => this.resize();
      if (typeof ResizeObserver !== 'undefined') {
        this._ro = new ResizeObserver(this._onResize);
        this._ro.observe(this.container);
      }
      window.addEventListener('resize', this._onResize);

      this._onPointerMove = (e) => {
        if (!this.options.interactive) return;
        const rect = this.canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        this.pointer.targetX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        this.pointer.targetY = ((e.clientY - rect.top) / rect.height) * 2 - 1;
        this.pointer.active = true;
      };
      this._onPointerLeave = () => {
        this.pointer.active = false;
        this.pointer.targetX = 0;
        this.pointer.targetY = 0;
      };
      this.canvas.addEventListener('pointermove', this._onPointerMove);
      this.canvas.addEventListener('pointerleave', this._onPointerLeave);
    }

    resize() {
      const rect = this.container.getBoundingClientRect();
      this.width = Math.max(48, Math.floor(rect.width || this.canvas.clientWidth || 800));
      this.height = Math.max(48, Math.floor(rect.height || this.canvas.clientHeight || 600));
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
    }

    setState(stateName) {
      const preset = STATE_PRESETS[stateName];
      if (!preset) return;
      this.options.state = stateName;
      this._preset = preset;
      if (stateName === 'alert') {
        this.sentinels.forEach((s, idx) => {
          if (idx % 2 === 0) {
            s.sonarTimer = 1.6;
            s.readTag = preset.readTags[idx % preset.readTags.length];
          }
        });
      }
    }

    setSentinelCount(n) {
      this.options.sentinels = clamp(Math.round(n), 1, 10);
      this._initSentinels(this.options.sentinels);
    }

    setOptions(patch) {
      const prevCount = this.options.sentinels;
      const prevCompact = this.options.compact;
      Object.assign(this.options, patch);
      if (patch.state) this.setState(patch.state);
      if (patch.sentinels !== undefined && patch.sentinels !== prevCount) {
        this.setSentinelCount(patch.sentinels);
      } else if (patch.compact !== undefined && patch.compact !== prevCompact) {
        this._initSentinels(this.options.sentinels);
      }
    }

    start() {
      if (this._rafId || this._destroyed) return;
      this._lastTs = performance.now();
      const tick = (now) => {
        if (this._destroyed) return;
        const dt = Math.min(0.05, Math.max(0.001, (now - this._lastTs) / 1000));
        this._lastTs = now;
        this._update(dt);
        this._render();
        this._rafId = requestAnimationFrame(tick);
      };
      this._rafId = requestAnimationFrame(tick);
    }

    stop() {
      if (this._rafId) {
        cancelAnimationFrame(this._rafId);
        this._rafId = null;
      }
    }

    destroy() {
      this._destroyed = true;
      this.stop();
      window.removeEventListener('resize', this._onResize);
      this.canvas.removeEventListener('pointermove', this._onPointerMove);
      this.canvas.removeEventListener('pointerleave', this._onPointerLeave);
      if (this._ro) this._ro.disconnect();
      if (this._ownsCanvas && this.canvas.parentNode) {
        this.canvas.parentNode.removeChild(this.canvas);
      }
    }

    _project(wx, wy, wz) {
      const cosY = Math.cos(this.camera.yaw);
      const sinY = Math.sin(this.camera.yaw);
      const cosP = Math.cos(this.camera.pitch);
      const sinP = Math.sin(this.camera.pitch);

      // Yaw alrededor de Y/Z plano
      const rx = wx * cosY - wy * sinY;
      const ry0 = wx * sinY + wy * cosY;

      // Pitch inclinando el plano DAG hacia atrás
      const ry = ry0 * cosP - wz * sinP;
      const rz = ry0 * sinP + wz * cosP;

      const fov = 760;
      const dist = fov + rz;
      const baseScale = Math.min(this.width, this.height) / (this.options.compact ? 230 : 690);
      const persp = (fov / Math.max(220, dist)) * this.camera.zoom * baseScale * this.options.scale;

      return {
        x: this.width * 0.5 + rx * persp,
        y: this.height * (this.options.compact ? 0.52 : 0.5) + ry * persp,
        scale: persp,
        depth: rz
      };
    }

    _update(dt) {
      this.time += dt;
      const preset = this._preset;

      // Transición suave de colores y velocidades
      const blend = 1 - Math.exp(-dt * 3.5);
      this._currentPrimary = lerpColor(this._currentPrimary, preset.primary, blend);
      this._currentSecondary = lerpColor(this._currentSecondary, preset.secondary, blend);
      this._currentWarm = lerpColor(this._currentWarm, preset.coreWarm, blend);
      this._speed = lerp(this._speed, preset.speed, blend);
      this._pulseRate = lerp(this._pulseRate, preset.pulseRate, blend);

      this.pointer.x = lerp(this.pointer.x, this.pointer.targetX, 1 - Math.exp(-dt * 5));
      this.pointer.y = lerp(this.pointer.y, this.pointer.targetY, 1 - Math.exp(-dt * 5));

      // Órbita 3D cinematográfica como en el video (suave pitch + yaw)
      if (this.options.compact) {
        this.camera.yaw = Math.sin(this.time * 0.35) * 0.14 + this.pointer.x * 0.22;
        this.camera.pitch = 0.22 + Math.cos(this.time * 0.28) * 0.08 + this.pointer.y * 0.16;
        this.camera.zoom = 1.05;
      } else if (this.options.autoOrbit) {
        const wave = Math.sin(this.time * 0.23);
        const targetYaw = wave * preset.cameraYawAmp + this.pointer.x * 0.22;
        const targetPitch = preset.cameraPitchBase + Math.sin(this.time * 0.17 + 1.1) * 0.16 + this.pointer.y * 0.14;
        const targetZoom = 1.02 + Math.sin(this.time * 0.19) * 0.08;
        this.camera.yaw = lerp(this.camera.yaw, targetYaw, blend);
        this.camera.pitch = lerp(this.camera.pitch, targetPitch, blend);
        this.camera.zoom = lerp(this.camera.zoom, targetZoom, blend);
      } else {
        this.camera.yaw = lerp(this.camera.yaw, this.pointer.x * 0.25, blend);
        this.camera.pitch = lerp(this.camera.pitch, 0.42 + this.pointer.y * 0.18, blend);
      }

      // Actualizar paquetes en enlaces
      for (const p of this.packets) {
        p.t += dt * p.speed * (0.6 + preset.packetSpeed);
        if (p.t >= 1) {
          p.t -= 1;
          p.linkIdx = (p.linkIdx + Math.floor(Math.random() * 5) + 1) % this.links.length;
        }
      }

      // Actualizar nodos iluminados
      for (const node of this.nodes) {
        node.pulse = Math.max(0, node.pulse - dt * 0.8);
      }

      // Actualizar centinelas MEDUSA
      for (const s of this.sentinels) {
        if (s.sonarTimer > 0) s.sonarTimer = Math.max(0, s.sonarTimer - dt);

        if (s.dwellTimer > 0) {
          s.dwellTimer -= dt * this._speed;
          s.scanning = true;
          s.vx *= 0.88;
          s.vy *= 0.88;
          if (s.to.nodeId && this.nodeMap[s.to.nodeId]) {
            this.nodeMap[s.to.nodeId].pulse = Math.min(1, this.nodeMap[s.to.nodeId].pulse + dt * 2.2);
          }
          if (s.dwellTimer <= 0) {
            s.scanning = false;
            s.from = { x: s.x, y: s.y, z: s.z, nodeId: s.to.nodeId };
            s.to = this._pickTargetPoint(s.idx);
            s.ctrl = {
              x: (s.from.x + s.to.x) * 0.5 + (Math.random() - 0.5) * 160,
              y: (s.from.y + s.to.y) * 0.5 + (Math.random() - 0.5) * 130,
              z: 75 + Math.random() * 55
            };
            s.progress = 0;
            s.travelDuration = (2.4 + Math.random() * 2.0) / Math.max(0.45, this._speed);
          }
        } else {
          s.progress += dt / s.travelDuration;
          if (s.progress >= 1) {
            s.progress = 1;
            s.dwellTimer = s.dwellDuration;
            s.readTag = preset.readTags[Math.floor(Math.random() * preset.readTags.length)];
            if (this.options.state === 'alert' || Math.random() < 0.35) {
              s.sonarTimer = 1.4;
            }
          }
          const e = easeInOutCubic(s.progress);
          const u = 1 - e;
          const nx = u * u * s.from.x + 2 * u * e * s.ctrl.x + e * e * s.to.x;
          const ny = u * u * s.from.y + 2 * u * e * s.ctrl.y + e * e * s.to.y;
          const nz = u * u * s.from.z + 2 * u * e * s.ctrl.z + e * e * s.to.z;

          // Leve atracción hacia el puntero si el usuario interactúa
          const ptrOffsetX = this.pointer.active ? this.pointer.x * 38 : 0;
          const ptrOffsetY = this.pointer.active ? this.pointer.y * 28 : 0;

          const prevX = s.x;
          const prevY = s.y;
          s.x = nx + ptrOffsetX * (0.3 + s.idx * 0.12);
          s.y = ny + ptrOffsetY * (0.3 + s.idx * 0.12);
          s.z = nz + Math.sin(this.time * this._pulseRate + s.phaseOffset) * 8;
          s.vx = lerp(s.vx, (s.x - prevX) / dt, 0.2);
          s.vy = lerp(s.vy, (s.y - prevY) / dt, 0.2);
        }

        // Sparkline viva en la etiqueta HUD
        if (Math.random() < dt * 7) {
          s.sparkline.shift();
          s.sparkline.push(clamp(0.18 + Math.random() * (s.scanning ? 0.8 : 0.45), 0.1, 1));
        }
      }
    }

    _render() {
      const ctx = this.ctx;
      ctx.save();
      ctx.scale(this.dpr, this.dpr);

      // Fondo abismal o transparente
      if (this.options.transparent) {
        ctx.clearRect(0, 0, this.width, this.height);
      } else {
        const bgGrad = ctx.createRadialGradient(
          this.width * 0.5,
          this.height * 0.45,
          10,
          this.width * 0.5,
          this.height * 0.5,
          Math.max(this.width, this.height) * 0.78
        );
        bgGrad.addColorStop(0, '#09111c');
        bgGrad.addColorStop(0.55, '#050910');
        bgGrad.addColorStop(1, '#030508');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, this.width, this.height);

        this._renderBackgroundGrid(ctx);
      }

      if (this.options.showGraph && !this.options.compact) {
        this._renderLinksAndPackets(ctx);
        this._renderNodes(ctx);
      } else if (this.options.compact) {
        this._renderCompactOrbitRings(ctx);
      }

      // Ordenar centinelas por profundidad para superposición 3D correcta
      const projectedSentinels = this.sentinels
        .map((s) => ({ s, p: this._project(s.x, s.y, s.z) }))
        .sort((a, b) => b.p.depth - a.p.depth);

      for (const item of projectedSentinels) {
        this._renderSentinel(ctx, item.s, item.p);
      }

      if (this.options.showHud && !this.options.compact) {
        this._renderTelemetryHud(ctx);
      }

      ctx.restore();
    }

    _renderBackgroundGrid(ctx) {
      ctx.save();
      const step = 34;
      ctx.fillStyle = rgba(this._currentPrimary, 0.08);
      for (let gx = (this.width % step) * 0.5; gx < this.width; gx += step) {
        for (let gy = (this.height % step) * 0.5; gy < this.height; gy += step) {
          ctx.fillRect(gx, gy, 1.2, 1.2);
        }
      }
      ctx.restore();
    }

    _renderCompactOrbitRings(ctx) {
      ctx.save();
      const cx = this.width * 0.5;
      const cy = this.height * 0.52;
      const rBase = Math.min(this.width, this.height) * 0.34;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.ellipse(
          cx,
          cy,
          rBase * (0.65 + i * 0.22),
          rBase * (0.36 + i * 0.14),
          this.camera.yaw * 0.35,
          0,
          Math.PI * 2
        );
        ctx.strokeStyle = rgba(i === 1 ? this._currentSecondary : this._currentPrimary, 0.14 - i * 0.03);
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();
    }

    _renderLinksAndPackets(ctx) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      for (const link of this.links) {
        const pa = this._project(link.a.x, link.a.y, 0);
        const pb = this._project(link.b.x, link.b.y, 0);
        const mx = (pa.x + pb.x) * 0.5;
        const my = (pa.y + pb.y) * 0.5 - 18 * ((pa.scale + pb.scale) * 0.5);

        const col = link.idx % 3 === 0 ? this._currentSecondary : this._currentPrimary;
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.quadraticCurveTo(mx, my, pb.x, pb.y);
        ctx.strokeStyle = rgba(col, 0.18);
        ctx.lineWidth = Math.max(0.7, 1.25 * pa.scale);
        ctx.stroke();
      }

      // Paquetes luminosos viajando por los enlaces
      for (const pkt of this.packets) {
        const link = this.links[pkt.linkIdx];
        const pa = this._project(link.a.x, link.a.y, 0);
        const pb = this._project(link.b.x, link.b.y, 0);
        const mx = (pa.x + pb.x) * 0.5;
        const my = (pa.y + pb.y) * 0.5 - 18 * ((pa.scale + pb.scale) * 0.5);

        const t = pkt.t;
        const u = 1 - t;
        const px = u * u * pa.x + 2 * u * t * mx + t * t * pb.x;
        const py = u * u * pa.y + 2 * u * t * my + t * t * pb.y;
        const col = pkt.warm ? this._currentWarm : this._currentPrimary;

        ctx.beginPath();
        ctx.arc(px, py, Math.max(1.5, 2.5 * pa.scale), 0, Math.PI * 2);
        ctx.fillStyle = rgba(col, 0.9);
        ctx.fill();
      }

      ctx.restore();
    }

    _renderNodes(ctx) {
      const sorted = this.nodes
        .map((node) => ({ node, p: this._project(node.x, node.y, 0) }))
        .sort((a, b) => b.p.depth - a.p.depth);

      for (const { node, p } of sorted) {
        const nw = node.w * p.scale;
        const nh = node.h * p.scale;
        if (nw < 8 || nh < 6) continue;

        const x0 = p.x - nw * 0.5;
        const y0 = p.y - nh * 0.5;
        const glow = node.pulse;
        const accent = glow > 0.35 ? this._currentSecondary : this._currentPrimary;

        ctx.save();
        // Base tarjeta glassmórfica oscura
        ctx.fillStyle = `rgba(8, 15, 25, ${0.78 + glow * 0.14})`;
        ctx.strokeStyle = rgba(accent, 0.35 + glow * 0.55);
        ctx.lineWidth = Math.max(0.8, (1 + glow * 0.8) * p.scale);

        roundRectPath(ctx, x0, y0, nw, nh, Math.max(2, 5 * p.scale));
        ctx.fill();
        ctx.stroke();

        // Barra superior del nodo
        ctx.fillStyle = rgba(accent, 0.16 + glow * 0.2);
        ctx.fillRect(x0 + 1, y0 + 1, nw - 2, Math.max(4, 12 * p.scale));

        if (nw > 42) {
          ctx.fillStyle = rgba([215, 238, 252], 0.85);
          ctx.font = `${Math.max(7, Math.round(8.5 * p.scale))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
          ctx.textBaseline = 'middle';
          ctx.fillText(node.label, x0 + 6 * p.scale, y0 + 7 * p.scale, nw - 12 * p.scale);
        }

        // Micro-visualización interna del nodo
        const gx = x0 + 6 * p.scale;
        const gy = y0 + 17 * p.scale;
        const gw = nw - 12 * p.scale;
        const gh = nh - 22 * p.scale;
        if (gw > 18 && gh > 8) {
          this._renderNodeMicroViz(ctx, node, gx, gy, gw, gh, accent);
        }
        ctx.restore();
      }
    }

    _renderNodeMicroViz(ctx, node, x, y, w, h, accent) {
      ctx.save();
      if (node.kind === 'bars') {
        const count = 8;
        const bw = (w / count) * 0.68;
        for (let i = 0; i < count; i++) {
          const val = 0.25 + 0.7 * Math.abs(Math.sin(this.time * 2.1 + i * 0.8 + node.phase));
          const bh = h * val;
          ctx.fillStyle = rgba(accent, 0.55);
          ctx.fillRect(x + i * (w / count), y + h - bh, bw, bh);
        }
      } else if (node.kind === 'wave' || node.kind === 'ekg') {
        ctx.beginPath();
        const steps = 16;
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const amp = node.kind === 'ekg' && i % 5 === 2 ? 0.45 : 0.24;
          const wy = y + h * 0.5 + Math.sin(t * 9 + this.time * 3.5 + node.phase) * h * amp;
          if (i === 0) ctx.moveTo(x + t * w, wy);
          else ctx.lineTo(x + t * w, wy);
        }
        ctx.strokeStyle = rgba(node.kind === 'ekg' ? this._currentWarm : accent, 0.85);
        ctx.lineWidth = 1.2;
        ctx.stroke();
      } else if (node.kind === 'matrix') {
        const cols = 6;
        const rows = 3;
        const cw = w / cols;
        const ch = h / rows;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const on = Math.sin(this.time * 2.5 + r * 1.9 + c * 1.3 + node.phase) > -0.1;
            ctx.fillStyle = rgba(on ? accent : [40, 60, 80], on ? 0.75 : 0.25);
            ctx.fillRect(x + c * cw + 1, y + r * ch + 1, Math.max(2, cw - 3), Math.max(2, ch - 3));
          }
        }
      } else if (node.kind === 'gauge' || node.kind === 'radar') {
        const cx = x + w * 0.5;
        const cy = y + h * 0.52;
        const rad = Math.min(w, h) * 0.42;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(accent, 0.25);
        ctx.lineWidth = 1.5;
        ctx.stroke();

        const sweep = (this.time * 2.2 + node.phase) % (Math.PI * 2);
        ctx.beginPath();
        ctx.arc(cx, cy, rad, sweep, sweep + Math.PI * 1.25);
        ctx.strokeStyle = rgba(accent, 0.9);
        ctx.lineWidth = 2;
        ctx.stroke();
      } else {
        // nodes / code lines
        for (let i = 0; i < 3; i++) {
          const lw = w * (0.45 + 0.45 * Math.abs(Math.sin(node.phase + i)));
          ctx.fillStyle = rgba(accent, 0.45);
          ctx.fillRect(x, y + i * (h / 3) + 1, lw, Math.max(2, h / 6));
        }
      }
      ctx.restore();
    }

    _renderSentinel(ctx, s, proj) {
      const sc = proj.scale * s.scale;
      const pulsePhase = this.time * this._pulseRate + s.phaseOffset;
      const pulse = Math.sin(pulsePhase); // -1..1

      const bellW = (24 + pulse * 2.4) * sc;
      const bellH = (17 - pulse * 1.8) * sc;

      // Inclinación sutil en dirección del movimiento
      const tilt = clamp(s.vx * 0.0022, -0.26, 0.26);

      const coreColor = s.isWarm ? this._currentWarm : this._currentPrimary;
      const rimColor = [225, 245, 255];

      // 0. Sonar ping proyectado hacia abajo cuando inspecciona
      if (s.sonarTimer > 0) {
        const sonarProg = 1 - s.sonarTimer / 1.6;
        const ground = this._project(s.x, s.y, 0);
        const sonarCol = this.options.state === 'alert' ? this._currentSecondary : coreColor;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const coneGrad = ctx.createLinearGradient(proj.x, proj.y, ground.x, ground.y);
        coneGrad.addColorStop(0, rgba(sonarCol, 0.35 * (1 - sonarProg)));
        coneGrad.addColorStop(1, rgba(sonarCol, 0.02));
        ctx.fillStyle = coneGrad;
        ctx.beginPath();
        ctx.moveTo(proj.x - bellW * 0.35, proj.y);
        ctx.lineTo(proj.x + bellW * 0.35, proj.y);
        ctx.lineTo(ground.x + 28 * ground.scale, ground.y);
        ctx.lineTo(ground.x - 28 * ground.scale, ground.y);
        ctx.closePath();
        ctx.fill();

        const ringR = (8 + sonarProg * 36) * ground.scale;
        ctx.beginPath();
        ctx.ellipse(ground.x, ground.y, ringR, ringR * 0.48, 0, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(sonarCol, 0.75 * (1 - sonarProg));
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.translate(proj.x, proj.y);
      ctx.rotate(tilt);

      // 1. Halo bioluminiscente externo (bloom)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const glowGrad = ctx.createRadialGradient(0, -bellH * 0.2, 1, 0, 0, bellW * 2.1);
      glowGrad.addColorStop(0, rgba(coreColor, 0.42));
      glowGrad.addColorStop(0.45, rgba(coreColor, 0.14));
      glowGrad.addColorStop(1, rgba(coreColor, 0));
      ctx.fillStyle = glowGrad;
      ctx.beginPath();
      ctx.arc(0, 0, bellW * 2.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 2. Tentáculos articulados con cuentas luminosas en puntas
      const dragX = clamp(-s.vx * 0.09, -16, 16) * sc;
      const tentacleLen = 44 * sc;

      for (const t of s.tentacles) {
        const rootX = t.offset * bellW * 0.78;
        const rootY = bellH * 0.22;
        const len = tentacleLen * t.length;

        ctx.beginPath();
        ctx.moveTo(rootX, rootY);

        let endX = rootX;
        let endY = rootY;
        const steps = 6;
        for (let k = 1; k <= steps; k++) {
          const frac = k / steps;
          const sway =
            Math.sin(this.time * (2.6 + Math.abs(t.offset)) - frac * 3.1 + t.phase) *
            (3.5 + frac * 6.5) *
            sc;
          const px = rootX + sway + dragX * (frac * frac);
          const py = rootY + frac * len;
          ctx.lineTo(px, py);
          endX = px;
          endY = py;
        }

        ctx.strokeStyle = rgba(rimColor, 0.46 - Math.abs(t.offset) * 0.14);
        ctx.lineWidth = Math.max(0.7, (1.15 - Math.abs(t.offset) * 0.25) * sc);
        ctx.stroke();

        // Cuenta/nodo luminoso en la punta
        if (t.hasBead) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.beginPath();
          ctx.arc(endX, endY, Math.max(1.2, 2.0 * sc), 0, Math.PI * 2);
          ctx.fillStyle = rgba(coreColor, 0.9);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(endX, endY, Math.max(0.7, 1.0 * sc), 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
          ctx.restore();
        }
      }

      // 3. Cúpula / Campana segmentada translúcida
      ctx.beginPath();
      ctx.moveTo(-bellW, bellH * 0.25);
      ctx.bezierCurveTo(-bellW * 0.95, -bellH * 1.15, bellW * 0.95, -bellH * 1.15, bellW, bellH * 0.25);
      // Borde festoneado inferior
      const scallops = 6;
      for (let i = scallops - 1; i >= 0; i--) {
        const x1 = -bellW + ((i + 1) / scallops) * (bellW * 2);
        const x0 = -bellW + (i / scallops) * (bellW * 2);
        const xm = (x0 + x1) * 0.5;
        ctx.quadraticCurveTo(xm, bellH * 0.42, x0, bellH * 0.25);
      }
      ctx.closePath();

      const domeFill = ctx.createRadialGradient(0, -bellH * 0.35, 1, 0, -bellH * 0.1, bellW * 1.1);
      domeFill.addColorStop(0, rgba([255, 255, 255], 0.42));
      domeFill.addColorStop(0.42, rgba(coreColor, 0.38));
      domeFill.addColorStop(1, rgba(coreColor, 0.08));
      ctx.fillStyle = domeFill;
      ctx.fill();

      ctx.strokeStyle = rgba(rimColor, 0.78);
      ctx.lineWidth = Math.max(0.8, 1.2 * sc);
      ctx.stroke();

      // Nervaduras / costillas meridianas estilo wireframe bioluminiscente
      const ribs = 7;
      for (let r = 1; r < ribs; r++) {
        const norm = (r / ribs) * 2 - 1;
        ctx.beginPath();
        ctx.moveTo(0, -bellH * 0.78);
        ctx.quadraticCurveTo(norm * bellW * 0.65, -bellH * 0.35, norm * bellW * 0.92, bellH * 0.25);
        ctx.strokeStyle = rgba(rimColor, 0.45);
        ctx.lineWidth = Math.max(0.6, 0.85 * sc);
        ctx.stroke();
      }

      // Núcleo energético interno
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const coreR = (5.2 + pulse * 0.8) * sc;
      const coreGrad = ctx.createRadialGradient(0, -bellH * 0.24, 0, 0, -bellH * 0.24, coreR * 2.2);
      coreGrad.addColorStop(0, 'rgba(255,255,255,0.96)');
      coreGrad.addColorStop(0.35, rgba(coreColor, 0.85));
      coreGrad.addColorStop(1, rgba(coreColor, 0));
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(0, -bellH * 0.24, coreR * 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.restore();

      // 4. Etiqueta flotante HUD (MEDUSA-01 .. MEDUSA-05)
      if (this.options.showLabels && sc > 0.45) {
        this._renderSentinelTag(ctx, s, proj, bellW, bellH, coreColor);
      }
    }

    _renderSentinelTag(ctx, s, proj, bellW, bellH, coreColor) {
      ctx.save();
      const statusList = this._preset.sentinelStatus;
      const statusText = statusList[s.idx % statusList.length];

      const tx = proj.x + bellW + 10;
      const ty = proj.y - bellH * 0.65;
      const pillW = 104;
      const pillH = 26;

      // Línea conectora fina hacia la medusa
      ctx.beginPath();
      ctx.moveTo(proj.x + bellW * 0.72, proj.y - bellH * 0.2);
      ctx.lineTo(tx, ty + pillH * 0.5);
      ctx.strokeStyle = rgba(coreColor, 0.45);
      ctx.lineWidth = 1;
      ctx.stroke();

      // Caja glassmórfica
      ctx.fillStyle = 'rgba(6, 12, 22, 0.84)';
      ctx.strokeStyle = rgba(coreColor, 0.55);
      ctx.lineWidth = 1;
      roundRectPath(ctx, tx, ty, pillW, pillH, 4);
      ctx.fill();
      ctx.stroke();

      // Indicador de estado
      ctx.fillStyle = rgba(coreColor, 0.95);
      ctx.beginPath();
      ctx.arc(tx + 8, ty + 8.5, 2.3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#e2f1ff';
      ctx.font = '600 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textBaseline = 'middle';
      ctx.fillText(s.id, tx + 14, ty + 8.8);

      ctx.fillStyle = rgba(coreColor, 0.95);
      ctx.font = '500 7.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(statusText, tx + 10, ty + 19.5);

      // Mini sparkline en tiempo real
      const sx = tx + 54;
      const sy = ty + 15;
      const sw = 42;
      const sh = 7;
      ctx.beginPath();
      s.sparkline.forEach((v, idx) => {
        const px = sx + (idx / (s.sparkline.length - 1)) * sw;
        const py = sy + sh - v * sh;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = rgba(coreColor, 0.85);
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Micro-badge de lectura al escanear
      if (s.scanning && s.readTag) {
        ctx.fillStyle = 'rgba(8, 17, 29, 0.88)';
        ctx.strokeStyle = rgba(coreColor, 0.4);
        roundRectPath(ctx, tx, ty + pillH + 4, 108, 15, 3);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = 'rgba(196, 232, 255, 0.9)';
        ctx.font = '500 7.2px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(s.readTag, tx + 6, ty + pillH + 11.5);
      }

      ctx.restore();
    }

    _renderTelemetryHud(ctx) {
      ctx.save();
      const pad = 16;
      const tickStr = String(Math.floor(this.time * 30) % 1000).padStart(4, '0');

      ctx.fillStyle = 'rgba(148, 185, 215, 0.72)';
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(
        `SENTINEL-CORE · AGENTS ${this.sentinels.length} · NODES ${this.nodes.length} · LINKS ${this.links.length} · TICK ${tickStr}`,
        pad,
        pad + 10
      );

      ctx.fillStyle = '#f1f5f9';
      ctx.font = '700 15px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(this._preset.code, pad, pad + 32);

      ctx.fillStyle = rgba(this._currentPrimary, 0.88);
      ctx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(this._preset.subtitle, pad, pad + 49);
      ctx.restore();
    }
  }

  // Web Component nativo <centinelas-ia> para incrustar fácilmente en cualquier HTML/React/Vue
  if (typeof customElements !== 'undefined' && !customElements.get('centinelas-ia')) {
    class CentinelasIAElement extends HTMLElement {
      static get observedAttributes() {
        return ['state', 'sentinels', 'show-graph', 'show-labels', 'show-hud', 'transparent', 'compact', 'auto-orbit'];
      }

      connectedCallback() {
        if (!this.style.display) this.style.display = 'block';
        this._stage = new SentinelAIStage(this, this._readAttrs());
      }

      disconnectedCallback() {
        if (this._stage) {
          this._stage.destroy();
          this._stage = null;
        }
      }

      attributeChangedCallback() {
        if (this._stage) {
          this._stage.setOptions(this._readAttrs());
        }
      }

      _readAttrs() {
        const bool = (name, def) => {
          if (!this.hasAttribute(name)) return def;
          const v = this.getAttribute(name);
          return v !== 'false' && v !== '0';
        };
        return {
          state: this.getAttribute('state') || 'idle',
          sentinels: parseInt(this.getAttribute('sentinels') || '5', 10) || 5,
          showGraph: bool('show-graph', true),
          showLabels: bool('show-labels', true),
          showHud: bool('show-hud', false),
          transparent: bool('transparent', false),
          compact: bool('compact', false),
          autoOrbit: bool('auto-orbit', true)
        };
      }

      setState(state) {
        this.setAttribute('state', state);
      }
    }

    customElements.define('centinelas-ia', CentinelasIAElement);
  }

  global.SentinelAIStage = SentinelAIStage;
})(window);
