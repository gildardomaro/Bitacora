/**
 * MASSMARO QUANT DASHBOARD - CLIENT CONTROLLER
 * PANEL INTERACTIVO DE RENDIMIENTO MENSUAL, WIN/LOSS & EXTRACTO DE BITÁCORA
 */

function startDashboard() {
  // Estado global de la aplicación
  const state = {
    activeTerminal: 'PEPPERSTONE',
    activeSymbol: 'XAUUSD',
    equityStrategy: 'real1000',
    tradeAccountFilter: 'ALL',
    selectedMonth: '2026-09',
    allTrades: [],
    monthlyAnalytics: null,
    pollInterval: null
  };

  // Referencias DOM
  const dom = {
    terminalSelector: document.getElementById('terminalSelector'),
    btnManualRefresh: document.getElementById('btnManualRefresh'),
    btnRefreshText: document.getElementById('btnRefreshText'),
    mt5StatusBadge: document.getElementById('mt5StatusBadge'),
    mt5StatusText: document.getElementById('mt5StatusText'),
    syncTimerBadge: document.getElementById('syncTimerBadge'),
    syncTimerText: document.getElementById('syncTimerText'),
    localClock: document.getElementById('localClock'),
    kpiBalance: document.getElementById('kpiBalance'),
    kpiMonthlyAvg: document.getElementById('kpiMonthlyAvg') || document.getElementById('kpiEquity'),
    kpiMonthlyAvgMeta: document.getElementById('kpiMonthlyAvgMeta') || document.getElementById('kpiMarginFree'),
    kpiEquity: document.getElementById('kpiEquity'),
    kpiFloating: document.getElementById('kpiFloating'),
    kpiLot: document.getElementById('kpiLot'),
    kpiWinRate: document.getElementById('kpiWinRate'),
    kpiWinRateMeta: document.getElementById('kpiWinRateMeta'),
    kpiTerminalName: document.getElementById('kpiTerminalName'),
    kpiMarginFree: document.getElementById('kpiMarginFree'),
    kpiOpenPositions: document.getElementById('kpiOpenPositions'),
    lotProgressFill: document.getElementById('lotProgressFill'),
    kpiNextLot: document.getElementById('kpiNextLot'),

    // Panel interactivo & analítica
    panelAccountPill: document.getElementById('panelAccountPill'),
    panelAccountServer: document.getElementById('panelAccountServer'),
    panelAccountSymbol: document.getElementById('panelAccountSymbol'),
    monthFilterSelector: document.getElementById('monthFilterSelector'),
    tagBestMonth: document.getElementById('tagBestMonth'),
    tagWinRatePill: document.getElementById('tagWinRatePill'),
    pieSubtitle: document.getElementById('pieSubtitle'),
    statPieWins: document.getElementById('statPieWins'),
    statPieLosses: document.getElementById('statPieLosses'),
    statPieTotal: document.getElementById('statPieTotal'),
    extractTitle: document.getElementById('extractTitle'),
    extractMonthTrades: document.getElementById('extractMonthTrades'),
    extractMonthCosts: document.getElementById('extractMonthCosts'),
    extractMonthProfit: document.getElementById('extractMonthProfit'),
    monthlyExtractTableBody: document.getElementById('monthlyExtractTableBody'),

    // Bitácora general
    tradesTableBody: document.getElementById('tradesTableBody'),
    tradeSearchInput: document.getElementById('tradeSearchInput'),
    tradeAccountFilter: document.getElementById('tradeAccountFilter'),

    // Curva de equidad
    statInitialBalance: document.getElementById('statInitialBalance'),
    statFinalBalance: document.getElementById('statFinalBalance'),
    statNetReturn: document.getElementById('statNetReturn'),
    statProfitFactor: document.getElementById('statProfitFactor'),
    statTotalTrades: document.getElementById('statTotalTrades'),
    statEquityWinRate: document.getElementById('statEquityWinRate'),
    kpiStrategyName: document.getElementById('kpiStrategyName'),
    btnShowReal1000: document.getElementById('btnShowReal1000'),
    btnShowHector: document.getElementById('btnShowHector'),
    btnShowTito: document.getElementById('btnShowTito'),
    btnShowBot1000: document.getElementById('btnShowBot1000'),
    btnShowGold: document.getElementById('btnShowGold'),
    btnShowMaro: document.getElementById('btnShowMaro'),

    // Radar
    radarGridContainer: document.getElementById('radarGridContainer')
  };

  // Modo estático: file:// local  O  GitHub Pages (sin servidor MT5 local)
  const isLocalServer = window.location.protocol === 'http:' || window.location.protocol === 'https:';
  const isGitHubPages = isLocalServer && (window.location.hostname.endsWith('github.io') || window.location.hostname.endsWith('githubusercontent.com'));
  const isFileMode = window.location.protocol === 'file:' || isGitHubPages;

    // Función reactiva para actualizar el badge con el timestamp exacto
  function updatePublishedBadge() {
    const ts = window.STATIC_DASHBOARD_DATA && window.STATIC_DASHBOARD_DATA.generated_at;
    const badge = document.getElementById('mt5StatusBadge');
    const text  = document.getElementById('mt5StatusText');
    if (!badge || !text) return;
    if (ts) {
      badge.className = 'status-badge sync-timer';
      const d = new Date(ts);
      const fmt = d.toLocaleString('es-MX', { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
      text.textContent = `📡 Datos al: ${fmt}`;
    } else if (isFileMode) {
      text.textContent = '📡 Conectado (Local)';
    }
  }
  updatePublishedBadge();

  // =========================================================================
  // RELOJ DE MERCADO
  // =========================================================================
  function updateClock() {
    const now = new Date();
    dom.localClock.textContent = now.toLocaleTimeString('es-MX', { hour12: false });
  }
  setInterval(updateClock, 1000);
  updateClock();

  // =========================================================================
  // GRÁFICOS CHART.JS (BARRA MENSUAL & PASTEL WIN/LOSS)
  // =========================================================================
  let monthlyBarChartInstance = null;
  let winLossPieChartInstance = null;

  function renderMonthlyBarChart(series) {
    const ctx = document.getElementById('monthlyBarChart');
    if (!ctx) return;

    if (monthlyBarChartInstance) {
      monthlyBarChartInstance.destroy();
    }

    if (!series || series.length === 0) return;

    const labels = series.map(s => {
      const parts = s.month.split('-');
      const monthNames = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
      const mIdx = parseInt(parts[1], 10) - 1;
      return `${monthNames[mIdx] || parts[1]} '${parts[0].slice(2)}`;
    });

    const dataPct = series.map(s => s.profit_pct);
    const bgColors = dataPct.map(v => v >= 0 ? 'rgba(0, 230, 118, 0.75)' : 'rgba(255, 23, 68, 0.75)');
    const borderColors = dataPct.map(v => v >= 0 ? '#00E676' : '#FF1744');

    // Mejor mes
    const maxVal = Math.max(...dataPct);
    if (dom.tagBestMonth) {
      dom.tagBestMonth.textContent = `Mejor: +${maxVal.toFixed(1)}%`;
      dom.tagBestMonth.className = `chart-tag ${maxVal >= 0 ? 'green' : ''}`;
    }

    monthlyBarChartInstance = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [{
          label: '% Ganancia Mensual',
          data: dataPct,
          backgroundColor: bgColors,
          borderColor: borderColors,
          borderWidth: 1.5,
          borderRadius: 6,
          maxBarThickness: 42
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(13, 17, 26, 0.95)',
            titleColor: '#FFFFFF',
            bodyColor: '#94A3B8',
            borderColor: 'rgba(255, 255, 255, 0.15)',
            borderWidth: 1,
            padding: 12,
            displayColors: false,
            callbacks: {
              label: function(context) {
                const idx = context.dataIndex;
                const item = series[idx];
                const baseCap = item.deposit_usd || (state.monthlyAnalytics ? state.monthlyAnalytics.base_capital : 0);
                const commSwap = Number(item.commission_swap_usd || 0);
                const commStr = commSwap !== 0 ? `-$${Math.abs(commSwap).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD` : '$0.00 USD';
                return [
                  ` Rendimiento Neto: ${item.profit_pct >= 0 ? '+' : ''}${item.profit_pct.toFixed(2)}% (s/ Cap. $${Number(baseCap).toLocaleString('en-US')})`,
                  ` Beneficio Neto: ${item.profit_usd >= 0 ? '+' : ''}$${item.profit_usd.toLocaleString('en-US', { minimumFractionDigits: 2 })} USD`,
                  ` Comisión / Swap Broker: ${commStr}`,
                  ` Operaciones: ${item.total_trades} (${item.wins}W / ${item.losses}L)`,
                  ` Win Rate: ${item.win_rate}%`
                ];
              }
            }
          }
        },
        scales: {
          x: {
            grid: { color: 'rgba(255, 255, 255, 0.04)' },
            ticks: { color: '#94A3B8', font: { family: "'JetBrains Mono', monospace", size: 11 } }
          },
          y: {
            grid: { color: 'rgba(255, 255, 255, 0.04)' },
            ticks: {
              color: '#94A3B8',
              font: { family: "'JetBrains Mono', monospace", size: 11 },
              callback: function(value) { return value + '%'; }
            }
          }
        }
      }
    });
  }

  function renderWinLossPieChart(wins, losses) {
    const ctx = document.getElementById('winLossPieChart');
    if (!ctx) return;

    if (winLossPieChartInstance) {
      winLossPieChartInstance.destroy();
    }

    const total = wins + losses;
    const wr = total > 0 ? ((wins / total) * 100).toFixed(1) : '0.0';

    if (dom.tagWinRatePill) dom.tagWinRatePill.textContent = `Win Rate: ${wr}%`;
    if (dom.statPieWins) dom.statPieWins.textContent = wins.toLocaleString();
    if (dom.statPieLosses) dom.statPieLosses.textContent = losses.toLocaleString();
    if (dom.statPieTotal) dom.statPieTotal.textContent = total.toLocaleString();

    winLossPieChartInstance = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: ['Operaciones Ganadas', 'Operaciones Perdidas'],
        datasets: [{
          data: [wins, losses],
          backgroundColor: [
            'rgba(0, 230, 118, 0.85)',
            'rgba(255, 23, 68, 0.85)'
          ],
          borderColor: ['#00E676', '#FF1744'],
          borderWidth: 2,
          hoverOffset: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '68%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: '#94A3B8',
              font: { family: "'Outfit', sans-serif", size: 12 },
              padding: 14,
              usePointStyle: true
            }
          },
          tooltip: {
            backgroundColor: 'rgba(13, 17, 26, 0.95)',
            titleColor: '#FFFFFF',
            bodyColor: '#94A3B8',
            borderColor: 'rgba(255, 255, 255, 0.15)',
            borderWidth: 1,
            padding: 10,
            callbacks: {
              label: function(context) {
                const val = context.raw;
                const pct = total > 0 ? ((val / total) * 100).toFixed(1) : 0;
                return ` ${context.label}: ${val} (${pct}%)`;
              }
            }
          }
        }
      }
    });
  }

  // =========================================================================
  // CARGA DE ANALÍTICA MENSUAL Y EXTRACTO DE BITÁCORA
  // =========================================================================
  async function loadAnalyticsData() {
    let analytics = null;

    if (!isFileMode) {
      try {
        const res = await fetch(`/api/analytics?terminal=${state.activeTerminal}`);
        const data = await res.json();
        if (data && data.success && data.data) {
          analytics = data.data;
        }
      } catch (err) {
        console.warn('Aviso cargando analítica mensual online, usando static_data:', err);
      }
    }

    if (!analytics && window.STATIC_DASHBOARD_DATA && window.STATIC_DASHBOARD_DATA.monthly_analytics) {
      analytics = window.STATIC_DASHBOARD_DATA.monthly_analytics[state.activeTerminal];
    }

    if (!analytics) return;
    state.monthlyAnalytics = analytics;

    // Actualizar los KPIs del mes actual y promedio mensual
    updateCurrentMonthKpi();
    updateMonthlyAverageKpi();

    // Actualizar badges del panel superior
    const termNames = {
      "PEPPERSTONE": "Maro - 51571487",
      "REAL1000": "Vantage REAL (REAL1000)",
      "VANTAGE": "Vantage DEMO (BOT-1000)"
    };
    const termServers = {
      "PEPPERSTONE": "Pepperstone-Edge 01 (51571487)",
      "REAL1000": "VantageMarkets-Live 5 (27497962)",
      "VANTAGE": "Pepperstone-Demo (61587621)"
    };

    if (dom.panelAccountPill) dom.panelAccountPill.textContent = termNames[state.activeTerminal] || analytics.name;
    if (dom.panelAccountServer) dom.panelAccountServer.textContent = termServers[state.activeTerminal] || 'Servidor MT5';
    if (dom.panelAccountSymbol) dom.panelAccountSymbol.textContent = analytics.symbol || 'GBPUSD';

    // Poblar selector de meses disponibles
    populateMonthSelector(analytics.months_available, analytics.current_month);

    // Renderizar gráficos comparativos
    renderMonthlyBarChart(analytics.monthly_series || []);
    renderWinLossPieChart(analytics.total_wins || 0, analytics.total_losses || 0);

    // Renderizar extracto del mes actual seleccionado
    renderMonthlyExtractTable(state.selectedMonth);
  }

  // =========================================================================
  // KPI: % DEL MES ACTUAL PARA LA CUENTA SELECCIONADA
  // =========================================================================
  function updateCurrentMonthKpi() {
    if (!state.monthlyAnalytics) return;

    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const series = state.monthlyAnalytics.monthly_series || [];

    // Buscar el mes actual; si no existe, tomar el ultimo mes disponible
    let monthData = series.find(s => s.month === currentMonth);
    if (!monthData && series.length > 0) {
      monthData = series[series.length - 1];
    }

    if (!monthData) return;

    const pct = monthData.profit_pct;
    const pctStr = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
    const isCurrentMonth = monthData.month === currentMonth;
    const monthLabel = isCurrentMonth ? 'mes actual' : monthData.month;

    if (dom.kpiWinRate) {
      dom.kpiWinRate.textContent = pctStr;
      dom.kpiWinRate.className = `kpi-value ${pct >= 0 ? 'win' : 'negative'}`;
    }
    if (dom.kpiWinRateMeta) {
      const depStr = monthData.deposit_usd
        ? `$${monthData.deposit_usd.toLocaleString('en-US', { minimumFractionDigits: 0 })} dep.`
        : `$${(state.monthlyAnalytics.base_capital || 0).toLocaleString('en-US')} base`;
      dom.kpiWinRateMeta.textContent =
        `${monthData.wins}G / ${monthData.losses}P | WR ${monthData.win_rate}% | sobre ${depStr}`;
    }
  }

  // =========================================================================
  // KPI: PROMEDIO DE GANANCIA MENSUAL (BASADO EN % DE CADA MES)
  // =========================================================================
  function updateMonthlyAverageKpi() {
    if (!state.monthlyAnalytics) return;

    const series = state.monthlyAnalytics.monthly_series || [];
    if (!dom.kpiMonthlyAvg) return;

    if (series.length === 0) {
      dom.kpiMonthlyAvg.textContent = "--%";
      dom.kpiMonthlyAvg.className = "kpi-value neutral";
      if (dom.kpiMonthlyAvgMeta) dom.kpiMonthlyAvgMeta.textContent = "Sin datos mensuales";
      return;
    }

    // Promedio aritmético de los porcentajes de ganancia de cada mes
    const totalPct = series.reduce((sum, item) => sum + (Number(item.profit_pct) || 0), 0);
    const avgPct = totalPct / series.length;
    const avgPctStr = `${avgPct >= 0 ? '+' : ''}${avgPct.toFixed(1)}%`;

    dom.kpiMonthlyAvg.textContent = avgPctStr;
    dom.kpiMonthlyAvg.className = `kpi-value ${avgPct >= 0 ? 'win' : 'negative'}`;

    if (dom.kpiMonthlyAvgMeta) {
      const totalProfitUsd = series.reduce((sum, item) => sum + (Number(item.profit_usd) || 0), 0);
      const avgProfitUsd = totalProfitUsd / series.length;
      const profitUsdSign = avgProfitUsd >= 0 ? '+' : '-';
      const profitUsdStr = `${profitUsdSign}$${Math.abs(avgProfitUsd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD/m`;
      const count = series.length;
      const countLabel = count === 1 ? '1 mes auditado' : `${count} meses auditados`;
      dom.kpiMonthlyAvgMeta.textContent = `${countLabel} | Prom. ${profitUsdStr}`;
    }
  }

  function populateMonthSelector(months, currentMonth) {
    if (!dom.monthFilterSelector || !months || months.length === 0) return;

    dom.monthFilterSelector.innerHTML = '';
    const monthNames = {
      "01": "Enero", "02": "Febrero", "03": "Marzo", "04": "Abril",
      "05": "Mayo", "06": "Junio", "07": "Julio", "08": "Agosto",
      "09": "Septiembre", "10": "Octubre", "11": "Noviembre", "12": "Diciembre"
    };

    // Agregar opción "Todos los meses acumulados"
    const allOpt = document.createElement('option');
    allOpt.value = 'ALL_MONTHS';
    allOpt.textContent = '🌟 Todos los Meses Acumulados';
    dom.monthFilterSelector.appendChild(allOpt);

    // Ordenar de más reciente a más antiguo
    const reversed = [...months].reverse();
    reversed.forEach((m, idx) => {
      const parts = m.split('-');
      const opt = document.createElement('option');
      opt.value = m;
      opt.textContent = `📅 ${monthNames[parts[1]] || parts[1]} ${parts[0]}`;
      if (m === currentMonth || (idx === 0 && !currentMonth)) {
        opt.selected = true;
        state.selectedMonth = m;
      }
      dom.monthFilterSelector.appendChild(opt);
    });
  }

  function renderMonthlyExtractTable(targetMonth) {
    if (!state.monthlyAnalytics || !dom.monthlyExtractTableBody) return;

    const allTradesMap = state.monthlyAnalytics.all_trades_by_month || {};
    let tradesToDisplay = [];

    if (targetMonth === 'ALL_MONTHS') {
      Object.keys(allTradesMap).forEach(m => {
        tradesToDisplay.push(...allTradesMap[m]);
      });
      if (dom.extractTitle) dom.extractTitle.textContent = `📑 Extracto de Bitácora - Historial Completo Acumulado`;
    } else {
      tradesToDisplay = allTradesMap[targetMonth] || [];
      const parts = (targetMonth || '2026-09').split('-');
      const monthNames = {
        "01": "Enero", "02": "Febrero", "03": "Marzo", "04": "Abril",
        "05": "Mayo", "06": "Junio", "07": "Julio", "08": "Agosto",
        "09": "Septiembre", "10": "Octubre", "11": "Noviembre", "12": "Diciembre"
      };
      const label = `${monthNames[parts[1]] || parts[1]} ${parts[0]}`;
      if (dom.extractTitle) dom.extractTitle.textContent = `📑 Extracto de Bitácora del Mes: ${label}`;
    }

    if (!tradesToDisplay || tradesToDisplay.length === 0) {
      dom.monthlyExtractTableBody.innerHTML = '<tr><td colspan="9" class="text-center" style="padding:28px; color:var(--text-muted);">No hay operaciones cerradas registradas en el periodo seleccionado</td></tr>';
      if (dom.extractMonthTrades) dom.extractMonthTrades.textContent = '0';
      if (dom.extractMonthCosts) dom.extractMonthCosts.textContent = '$0.00 USD';
      if (dom.extractMonthProfit) {
        dom.extractMonthProfit.textContent = '$0.00 USD';
        dom.extractMonthProfit.className = 'neutral';
      }
      return;
    }

    // Totales del mes
    let totalProfit = 0;
    let totalCosts = 0;
    let monthWins = 0;
    let monthLosses = 0;

    tradesToDisplay.forEach(t => {
      const p = Number(t.profit || 0);
      const c = Number(t.commission || 0) + Number(t.swap || 0);
      totalProfit += p;
      totalCosts += c;
      if (p >= 0) monthWins++;
      else monthLosses++;
    });

    if (dom.extractMonthTrades) dom.extractMonthTrades.textContent = tradesToDisplay.length.toString();
    if (dom.extractMonthCosts) {
      const costSign = totalCosts < 0 ? '-' : '';
      dom.extractMonthCosts.textContent = `${costSign}$${Math.abs(totalCosts).toFixed(2)} USD`;
    }
    if (dom.extractMonthProfit) {
      dom.extractMonthProfit.textContent = `${totalProfit >= 0 ? '+' : ''}$${totalProfit.toFixed(2)} USD`;
      dom.extractMonthProfit.className = totalProfit >= 0 ? 'green' : 'red';
    }

    // Si se seleccionó un mes específico, actualizar el gráfico de pastel para reflejar ese mes
    if (targetMonth !== 'ALL_MONTHS') {
      renderWinLossPieChart(monthWins, monthLosses);
      if (dom.pieSubtitle) dom.pieSubtitle.textContent = `Distribución de operaciones en ${targetMonth}`;
    } else {
      renderWinLossPieChart(state.monthlyAnalytics.total_wins, state.monthlyAnalytics.total_losses);
      if (dom.pieSubtitle) dom.pieSubtitle.textContent = `Distribución histórica total de operaciones`;
    }

    dom.monthlyExtractTableBody.innerHTML = '';
    // Mostrar del más reciente al más antiguo
    const reversedTrades = [...tradesToDisplay].reverse();

    reversedTrades.forEach(t => {
      const isWin = t.result === 'WIN' || t.profit >= 0;
      const isBuy = (t.type || 'BUY').toUpperCase() === 'BUY';
      const costs = Number(t.commission || 0) + Number(t.swap || 0);
      const costStr = costs !== 0 ? `-$${Math.abs(costs).toFixed(2)}` : '$0.00';
      const priceStr = t.price ? t.price.toFixed(t.symbol && t.symbol.includes('XAU') ? 2 : 5) : '-';

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><strong>${t.date || t.time.split(' ')[0]}</strong></td>
        <td style="font-family:var(--font-mono); color:var(--text-secondary);">${t.hour || (t.time.includes(' ') ? t.time.split(' ')[1] : '-')}</td>
        <td><strong>${t.symbol || 'GBPUSD'}</strong></td>
        <td><span class="badge ${isBuy ? 'buy' : 'sell'}">${t.type || 'BUY'}</span></td>
        <td style="font-family:var(--font-mono);">${Number(t.volume || t.lot || 0).toFixed(2)}</td>
        <td style="font-family:var(--font-mono);">${priceStr}</td>
        <td style="font-family:var(--font-mono); color:var(--text-muted);">${costStr}</td>
        <td class="${isWin ? 'green' : 'red'}" style="font-weight:700; font-family:var(--font-mono);">${t.profit >= 0 ? '+' : ''}$${Number(t.profit).toFixed(2)} USD</td>
        <td><span class="badge ${isWin ? 'win' : 'loss'}">${isWin ? 'WIN' : 'LOSS'}</span></td>
      `;
      dom.monthlyExtractTableBody.appendChild(tr);
    });
  }

  // Listener para el selector de mes del extracto
  if (dom.monthFilterSelector) {
    dom.monthFilterSelector.addEventListener('change', (e) => {
      state.selectedMonth = e.target.value;
      renderMonthlyExtractTable(state.selectedMonth);
    });
  }

  // =========================================================================
  // ACTUALIZACIÓN DE CUENTA Y POSICIONES (POLLING 3S)
  // =========================================================================
  async function updateAccountData() {
    let acc = null;
    if (!isFileMode) {
      try {
        const res = await fetch(`/api/account?terminal=${state.activeTerminal}&_t=${Date.now()}`);
        acc = await res.json();
      } catch (err) {
        console.warn('Error en polling de cuenta online, usando datos locales:', err);
      }
    }
    if (!acc && window.STATIC_DASHBOARD_DATA) {
      if (state.activeTerminal === 'PEPPERSTONE') {
        acc = window.STATIC_DASHBOARD_DATA.account_pepperstone;
      } else if (state.activeTerminal === 'REAL1000') {
        acc = window.STATIC_DASHBOARD_DATA.account_real1000;
      } else {
        acc = window.STATIC_DASHBOARD_DATA.account_pepperstone;
      }
    }

    if (!acc) return;

    if (!acc.connected) {
      dom.mt5StatusBadge.className = 'status-badge offline';
      dom.mt5StatusText.textContent = 'MT5 DESCONECTADO';
      dom.kpiTerminalName.textContent = acc.error || 'Sin conexión';
      return;
    }

    dom.mt5StatusBadge.className = 'status-badge live';
    if (isGitHubPages) {
      dom.mt5StatusBadge.className = 'status-badge sync-timer';
      const ts = window.STATIC_DASHBOARD_DATA && window.STATIC_DASHBOARD_DATA.generated_at;
      if (ts) {
        const d = new Date(ts);
        const fmt = d.toLocaleString('es-MX', { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
        dom.mt5StatusText.textContent = `📡 Datos al: ${fmt}`;
      } else {
        dom.mt5StatusText.textContent = '📡 DATOS PUBLICADOS';
      }
    } else {
      dom.mt5StatusText.textContent = isFileMode ? 'MODO LOCAL (CARPETA)' : 'MT5 EN LÍNEA';
    }
    const nameMap = {
      "PEPPERSTONE": `Maro (Login: ${acc.login || 51571487})`
    };
    dom.kpiTerminalName.textContent = nameMap[state.activeTerminal] || `${acc.terminal} (Login: ${acc.login})`;

    // Formatear valores
    dom.kpiBalance.innerHTML = `$${acc.balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <small>USD</small>`;
    if (dom.kpiEquity && dom.kpiEquity !== dom.kpiMonthlyAvg) {
      dom.kpiEquity.innerHTML = `$${acc.equity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <small>USD</small>`;
    }
    if (dom.kpiMarginFree && dom.kpiMarginFree !== dom.kpiMonthlyAvgMeta) {
      dom.kpiMarginFree.textContent = `Margen Libre: $${acc.margin_free.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
    }
    if (state.monthlyAnalytics) {
      updateMonthlyAverageKpi();
    }

    // Flotante
    const flt = acc.floating;
    dom.kpiFloating.textContent = `${flt >= 0 ? '+' : ''}$${flt.toFixed(2)} USD`;
    dom.kpiFloating.className = `kpi-value ${flt > 0 ? 'positive' : (flt < 0 ? 'negative' : 'neutral')}`;
    dom.kpiOpenPositions.textContent = `${acc.positions_count} posición(es) viva(s)`;

    // Lotaje compuesto (opcional si existe en DOM)
    if (dom.kpiLot && acc.dynamic_lot !== undefined) {
      dom.kpiLot.innerHTML = `${acc.dynamic_lot.toFixed(2)} <small>LOT</small>`;
    }
    if (dom.kpiNextLot && acc.next_lot_balance !== undefined) {
      dom.kpiNextLot.textContent = `Próximo escalón (+0.01 lot): $${acc.next_lot_balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
    }
    if (dom.lotProgressFill && acc.balance !== undefined) {
      const currentStepProgress = ((acc.balance % 100) / 100) * 100;
      dom.lotProgressFill.style.width = `${Math.min(100, Math.max(5, currentStepProgress))}%`;
    }
  }

  // =========================================================================
  // INICIALIZACIÓN GRÁFICO DE CURVA DE EQUIDAD (PESTAÑA 2)
  // =========================================================================
  const equityContainer = document.getElementById('equityChartContainer');
  let equityChart = null;
  let equityAreaSeries = null;

  function initEquityChart() {
    if (!equityContainer || typeof LightweightCharts === 'undefined') return;

    equityContainer.innerHTML = '';
    equityChart = LightweightCharts.createChart(equityContainer, {
      width: equityContainer.clientWidth,
      height: 480,
      layout: {
        background: { color: '#090D14' },
        textColor: '#94A3B8',
        fontSize: 12,
        fontFamily: "'JetBrains Mono', monospace"
      },
      grid: {
        vertLines: { color: 'rgba(255, 255, 255, 0.03)' },
        horzLines: { color: 'rgba(255, 255, 255, 0.03)' }
      },
      rightPriceScale: {
        borderColor: 'rgba(255, 255, 255, 0.08)',
        scaleMargins: { top: 0.08, bottom: 0.08 }
      },
      timeScale: {
        borderColor: 'rgba(255, 255, 255, 0.08)',
        timeVisible: true
      }
    });

    equityAreaSeries = equityChart.addAreaSeries({
      topColor: 'rgba(0, 230, 118, 0.45)',
      bottomColor: 'rgba(0, 230, 118, 0.0)',
      lineColor: '#00E676',
      lineWidth: 2
    });

    window.addEventListener('resize', () => {
      if (equityChart) equityChart.applyOptions({ width: equityContainer.clientWidth });
    });
  }

  async function loadEquityCurves() {
    let data = null;
    if (!isFileMode) {
      try {
        const res = await fetch('/api/equity');
        data = await res.json();
      } catch (err) {
        console.warn('Aviso cargando curva de equidad online, usando datos locales:', err);
      }
    }
    if (!data && window.STATIC_DASHBOARD_DATA) {
      data = window.STATIC_DASHBOARD_DATA.equity;
    }

    if (!data || !equityAreaSeries) return;
    const current = data[state.equityStrategy];
    if (!current || !current.curve) return;

    // Actualizar stats destacados
    if (dom.statInitialBalance) {
      dom.statInitialBalance.textContent = `$${(current.initial_balance || 250).toLocaleString('en-US', { minimumFractionDigits: 2 })} USD`;
    }
    dom.statFinalBalance.textContent = `$${current.final_balance.toLocaleString('en-US', { minimumFractionDigits: 2 })} USD`;
    const netPct = ((current.final_balance - current.initial_balance) / current.initial_balance) * 100;
    dom.statNetReturn.textContent = `${netPct >= 0 ? '+' : ''}${netPct.toLocaleString('en-US', { maximumFractionDigits: 1 })}%`;
    dom.statTotalTrades.textContent = current.total_trades.toLocaleString();
    if (dom.statEquityWinRate) {
      dom.statEquityWinRate.textContent = `${current.win_rate}%`;
    }

    dom.statProfitFactor.textContent = current.profit_factor || '1.78';
    if (dom.kpiStrategyName) dom.kpiStrategyName.textContent = 'Pepperstone-01 (Maro 51571487 | Histórico REAL1000 + Operativa en Vivo)';

    // Mapear datos para TradingView Area Series con timestamps crecientes
    const areaData = [];
    let lastTime = 0;
    const sortedCurve = [...current.curve].sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());

    sortedCurve.forEach(c => {
      let tSec = Math.floor(new Date(c.time).getTime() / 1000);
      if (isNaN(tSec)) return;
      if (tSec <= lastTime) {
        tSec = lastTime + 1;
      }
      lastTime = tSec;
      areaData.push({ time: tSec, value: c.balance });
    });

    equityAreaSeries.setData(areaData);
    equityChart.timeScale().fitContent();
  }

  // =========================================================================
  // BITÁCORA GENERAL DE OPERACIONES (PESTAÑA 3)
  // =========================================================================
  async function loadBitacoraTrades() {
    let trades = null;
    if (!isFileMode) {
      try {
        const filterParam = state.tradeAccountFilter !== 'ALL' ? `?account=${state.tradeAccountFilter}` : '';
        const res = await fetch(`/api/trades${filterParam}`);
        const data = await res.json();
        if (data && data.trades) {
          trades = data.trades;
        }
      } catch (err) {
        console.warn('Aviso cargando trades online, usando fallback local:', err);
      }
    }
    if (!trades && window.STATIC_DASHBOARD_DATA && window.STATIC_DASHBOARD_DATA.real_trades) {
      const all = window.STATIC_DASHBOARD_DATA.real_trades;
      if (state.tradeAccountFilter === 'ALL') {
        trades = all;
      } else {
        trades = all.filter(t => t.account === state.tradeAccountFilter || t.terminal === state.tradeAccountFilter);
      }
    }

    if (!trades) trades = [];
    state.allTrades = trades;
    renderTradesTable(trades);
  }

  const TRADE_NOTES_KEY = 'maro_bitacora_trade_notes_v1';
  const TRADE_NOTE_HEIGHTS_KEY = 'maro_bitacora_trade_note_heights_v1';
  let tradeNotesCache = {};
  let tradeNoteHeights = {};
  try {
    tradeNotesCache = JSON.parse(localStorage.getItem(TRADE_NOTES_KEY) || '{}') || {};
  } catch (_) {
    tradeNotesCache = {};
  }
  try {
    tradeNoteHeights = JSON.parse(localStorage.getItem(TRADE_NOTE_HEIGHTS_KEY) || '{}') || {};
  } catch (_) {
    tradeNoteHeights = {};
  }

  function getTradeNoteKey(t) {
    if (t && t.ticket) return `tk_${t.ticket}`;
    return `tr_${t.account || 'GEN'}_${t.time || ''}_${t.symbol || ''}_${t.type || ''}_${Number(t.profit || 0).toFixed(2)}`;
  }

  function escapeAttr(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  async function loadServerTradeNotes() {
    if (window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') return;
    try {
      const resp = await fetch('/api/notes', { cache: 'no-store' });
      if (!resp.ok) return;
      const data = await resp.json();
      if (data && data.success && data.notes && typeof data.notes === 'object') {
        tradeNotesCache = Object.assign({}, data.notes, tradeNotesCache);
        localStorage.setItem(TRADE_NOTES_KEY, JSON.stringify(tradeNotesCache));
        if (state.allTrades && state.allTrades.length) renderTradesTable(state.allTrades);
      }
    } catch (_) {}
  }

  async function saveTradeNote(key, text, statusEl) {
    const clean = String(text || '').trim();
    if (clean) tradeNotesCache[key] = clean;
    else delete tradeNotesCache[key];
    try {
      localStorage.setItem(TRADE_NOTES_KEY, JSON.stringify(tradeNotesCache));
    } catch (_) {}

    if (statusEl) {
      statusEl.textContent = '✓';
      statusEl.style.opacity = '1';
      setTimeout(() => { statusEl.style.opacity = '0'; }, 1400);
    }

    if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
      try {
        await fetch('/api/notes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key, note: clean })
        });
      } catch (_) {}
    }
  }

  function saveTradeNoteHeight(key, height) {
    const h = Math.min(420, Math.max(30, Math.round(Number(height) || 0)));
    if (!h) return;
    tradeNoteHeights[key] = h;
    try {
      localStorage.setItem(TRADE_NOTE_HEIGHTS_KEY, JSON.stringify(tradeNoteHeights));
    } catch (_) {}
  }

  loadServerTradeNotes();

  function renderTradesTable(trades) {
    if (!trades || trades.length === 0) {
      dom.tradesTableBody.innerHTML = '<tr><td colspan="10" class="text-center" style="padding:24px; color:var(--text-muted);">No se encontraron operaciones registradas</td></tr>';
      return;
    }

    const filterText = (dom.tradeSearchInput ? dom.tradeSearchInput.value : '').toLowerCase();
    const filtered = trades.filter(t => {
      const noteTxt = (tradeNotesCache[getTradeNoteKey(t)] || '').toLowerCase();
      return (t.result && t.result.toLowerCase().includes(filterText)) ||
        (t.time && t.time.toLowerCase().includes(filterText)) ||
        (t.symbol && t.symbol.toLowerCase().includes(filterText)) ||
        (t.account && t.account.toLowerCase().includes(filterText)) ||
        (t.strategy && t.strategy.toLowerCase().includes(filterText)) ||
        String(t.ticket || '').includes(filterText) ||
        noteTxt.includes(filterText);
    });

    dom.tradesTableBody.innerHTML = '';
    const displayList = filtered.slice(-200).reverse();

    displayList.forEach(t => {
      const isWin = t.result === 'WIN' || (t.profit && t.profit > 0);
      const isBuy = (t.type || 'BUY').toUpperCase() === 'BUY';
      const noteKey = getTradeNoteKey(t);
      const savedNote = tradeNotesCache[noteKey] || '';
      
      let accBadge = `<span class="badge" style="background:rgba(255, 171, 0, 0.15); color:#FFAB00; border:1px solid rgba(255,171,0,0.4);">${t.account || 'GENERAL'}</span>`;
      if (t.account === 'REAL1000' || t.account === 'PEPPERSTONE') {
        accBadge = `<span class="badge" style="background:rgba(0, 230, 118, 0.15); color:#00E676; border:1px solid rgba(0,230,118,0.4);">${t.account === 'PEPPERSTONE' ? 'MARO' : 'REAL1000'}</span>`;
      } else if (t.account === 'BOT-1000') {
        accBadge = `<span class="badge" style="background:rgba(187, 134, 252, 0.15); color:#BB86FC; border:1px solid rgba(187,134,252,0.4);">BOT-1000</span>`;
      } else if (t.account === 'SMART+IA') {
        accBadge = `<span class="badge" style="background:rgba(255, 215, 0, 0.15); color:#FFD700; border:1px solid rgba(255,215,0,0.4);">SMART+IA</span>`;
      }

      const tr = document.createElement('tr');
      tr.dataset.ticket = String(t.ticket || '');
      tr.innerHTML = `
        <td>${t.time || '-'}</td>
        <td>${accBadge}</td>
        <td><strong>${t.symbol || 'GBPUSD'}</strong></td>
        <td><span class="badge ${isBuy ? 'buy' : 'sell'}">${t.type || 'BUY'}</span></td>
        <td>${(t.lot || 0.01).toFixed(2)}</td>
        <td><span class="badge ${isWin ? 'win' : 'loss'}">${isWin ? 'WIN' : 'LOSS'}</span></td>
        <td class="${isWin ? 'green' : 'red'}" style="font-weight:600;">${t.profit >= 0 ? '+' : ''}$${(t.profit || 0).toFixed(2)}</td>
        <td><strong>$${(t.balance || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong></td>
        <td><small style="color:var(--text-muted); font-size:11px;">${t.strategy || 'BITACORA REAL'}</small></td>
        <td>
          <div style="display:flex;align-items:flex-start;gap:5px;">
            <textarea class="trade-note-input" data-note-key="${escapeAttr(noteKey)}" rows="1" placeholder="Agregar nota..." title="Arrastra la esquina inferior derecha para cambiar el tamaño" style="border-color:${savedNote ? 'rgba(0,229,255,0.45)' : 'rgba(255,255,255,0.12)'};">${escapeAttr(savedNote)}</textarea>
            <span class="trade-note-saved" style="color:#00e676;font-size:12px;font-weight:700;opacity:0;transition:opacity .25s;">✓</span>
          </div>
        </td>
      `;
      const noteInp = tr.querySelector('.trade-note-input');
      const savedIcon = tr.querySelector('.trade-note-saved');
      if (noteInp) {
        const savedHeight = tradeNoteHeights[noteKey];
        if (savedHeight) noteInp.style.height = savedHeight + 'px';

        noteInp.addEventListener('blur', () => {
          noteInp.style.borderColor = noteInp.value.trim() ? 'rgba(0,229,255,0.45)' : 'rgba(255,255,255,0.12)';
          saveTradeNoteHeight(noteKey, noteInp.offsetHeight);
          saveTradeNote(noteKey, noteInp.value, savedIcon);
        });
        noteInp.addEventListener('mouseup', () => {
          saveTradeNoteHeight(noteKey, noteInp.offsetHeight);
        });
        noteInp.addEventListener('keydown', (ev) => {
          // Enter guarda y sale; Shift+Enter agrega un salto de línea
          if (ev.key === 'Enter' && !ev.shiftKey) {
            ev.preventDefault();
            noteInp.blur();
          }
        });
      }
      dom.tradesTableBody.appendChild(tr);
    });
  }

  if (dom.tradeSearchInput) {
    dom.tradeSearchInput.addEventListener('input', () => {
      renderTradesTable(state.allTrades);
    });
  }

  if (dom.tradeAccountFilter) {
    dom.tradeAccountFilter.addEventListener('change', (e) => {
      state.tradeAccountFilter = e.target.value;
      loadBitacoraTrades();
    });
  }

  // =========================================================================
  // =========================================================================
  // RADAR INSTITUCIONAL & LIQUIDEZ OANDA v20 + CALENDARIO (PESTAÑA 4)
  // =========================================================================
  let radarDataCache = null;
  let activeRadarFilter = 'ALL';
  let activeCalFilter = 'ALL';

  async function loadMarketRadar() {
    try {
      let data = null;
      if (!isFileMode) {
        try {
          const res = await fetch('/api/radar');
          data = await res.json();
        } catch (err) {
          console.warn('Aviso cargando radar online:', err);
        }
      }
      if (!data && window.STATIC_DASHBOARD_DATA) {
        data = window.STATIC_DASHBOARD_DATA.radar;
      }

      if (!data || !data.assets || !dom.radarGridContainer) return;
      radarDataCache = data;

      // Actualizar badges
      const syncBadge = document.getElementById('radarLastSyncBadge');
      if (syncBadge && data.last_sync) {
        syncBadge.textContent = `⏱️ Live: ${data.last_sync.split(' ')[1] || data.last_sync}`;
      }
      const newsCountSpan = document.getElementById('newsTotalCount');
      if (newsCountSpan && data.calendar) {
        newsCountSpan.textContent = data.calendar.length;
      }

      renderRadarAssetCards();
      renderEconomicCalendar();
      setupRadarFilterListeners();
    } catch (err) {
      console.warn('Aviso cargando radar:', err);
    }
  }

  function renderRadarAssetCards() {
    if (!radarDataCache || !radarDataCache.assets || !dom.radarGridContainer) return;
    dom.radarGridContainer.innerHTML = '';

    const filteredAssets = activeRadarFilter === 'ALL' || activeRadarFilter === 'CALENDAR'
      ? radarDataCache.assets
      : radarDataCache.assets.filter(a => a.symbol === activeRadarFilter || a.raw_symbol === activeRadarFilter || a.display.includes(activeRadarFilter));

    filteredAssets.forEach(a => {
      const isBull = a.bias === 'BULLISH';
      const isBear = a.bias === 'BEARISH';
      const pBuy = a.prob_buy || 50;
      const pSell = a.prob_sell || 50;
      const rs = a.retail_sentiment || { long_pct: 50, short_pct: 50, longs_in_loss: 0, shorts_in_loss: 0, summary: '' };
      const ob = a.order_book || { top_bsl: [], top_ssl: [], bsl_target: 0, ssl_target: 0 };
      const smc = a.technical_smc || { trend_h4: '--', trend_h1: '--', trend_m15: '--', zone: '--' };

      const card = document.createElement('div');
      card.className = `radar-card ${isBull ? 'bullish-glow' : (isBear ? 'bearish-glow' : '')}`;
      card.innerHTML = `
        <div class="radar-card-header">
          <div>
            <div class="radar-asset-title">${a.icon || '📊'} ${a.name || a.symbol}</div>
            <small style="font-family:var(--font-mono); color:var(--text-muted);">
              Cotización en Vivo: <strong style="color:#fff;">${a.price.toFixed(a.symbol.includes('XAU') ? 2 : 5)}</strong> | Spread: <span style="color:var(--color-cyan);">${a.spread_pips} pips</span>
            </small>
          </div>
          <span class="radar-bias-pill ${isBull ? 'badge win' : (isBear ? 'badge loss' : 'badge')}">${a.bias_desc || (isBull ? 'SESGO COMPRA' : 'SESGO VENTA')}</span>
        </div>

        <!-- 1. Sentimiento Minorista vs Institucional (Position Book) -->
        <div class="oanda-sentiment-box">
          <div class="sentiment-header">
            <span>👥 Sentimiento Minorista vs Institucional (Order Flow)</span>
            <span style="font-family:var(--font-mono); font-size:11px; color:var(--color-gold);">CONTRARIAN SMART MONEY</span>
          </div>
          <div class="sentiment-bar-track">
            <div class="sentiment-fill-long" style="width: ${rs.long_pct}%;" title="Compradores minoristas: ${rs.long_pct}%"></div>
            <div class="sentiment-fill-short" style="width: ${rs.short_pct}%;" title="Vendedores minoristas: ${rs.short_pct}%"></div>
          </div>
          <div class="sentiment-legend">
            <span class="green">🟢 Longs: ${rs.long_pct}%</span>
            <span class="red">🔴 Shorts: ${rs.short_pct}%</span>
          </div>
          <p class="sentiment-summary-note">💡 ${rs.summary}</p>
          <div class="trapped-row">
            <span>⚠️ Compras atrapadas en pérdida: <strong>${rs.longs_in_loss}%</strong></span>
            <span>⚠️ Ventas atrapadas en pérdida: <strong>${rs.shorts_in_loss}%</strong></span>
          </div>
        </div>

        <!-- 2. Piscinas de Liquidez Institucional (Order Book) -->
        <div class="liquidity-pools-box">
          <div class="sentiment-header">
            <span>💧 Piscinas de Liquidez Institucional (Order Book)</span>
            <span style="font-size:11px; color:var(--color-cyan);">STOP HUNTS PROBABLES</span>
          </div>
          <div class="pool-targets-row">
            <div class="pool-target-card bsl">
              <div class="pool-label">
                <span>🎯 BSL (Buy Stops)</span>
                <span class="green">+${ob.top_bsl && ob.top_bsl[0] ? ob.top_bsl[0].dist_pips : 0}p</span>
              </div>
              <div class="pool-price green">${ob.bsl_target.toFixed(a.symbol.includes('XAU') ? 2 : 5)}</div>
              <div class="pool-density">Densidad: ${ob.top_bsl && ob.top_bsl[0] ? ob.top_bsl[0].density_pct : 0}% de órdenes</div>
            </div>
            <div class="pool-target-card ssl">
              <div class="pool-label">
                <span>🎯 SSL (Sell Stops)</span>
                <span class="red">-${ob.top_ssl && ob.top_ssl[0] ? ob.top_ssl[0].dist_pips : 0}p</span>
              </div>
              <div class="pool-price red">${ob.ssl_target.toFixed(a.symbol.includes('XAU') ? 2 : 5)}</div>
              <div class="pool-density">Densidad: ${ob.top_ssl && ob.top_ssl[0] ? ob.top_ssl[0].density_pct : 0}% de órdenes</div>
            </div>
          </div>
        </div>

        <!-- 3. Matriz Multitemporal & SMC -->
        <div class="multi-tf-row">
          <div class="tf-box">
            <span>H4</span>
            <strong class="${smc.trend_h4.includes('ALCISTA') ? 'green' : 'red'}">${smc.trend_h4.includes('ALCISTA') ? '▲ ALC' : '▼ BAJ'}</strong>
          </div>
          <div class="tf-box">
            <span>H1</span>
            <strong class="${smc.trend_h1.includes('ALCISTA') ? 'green' : 'red'}">${smc.trend_h1.includes('ALCISTA') ? '▲ ALC' : '▼ BAJ'}</strong>
          </div>
          <div class="tf-box">
            <span>M30</span>
            <strong class="${(smc.trend_m30 || smc.trend_h1).includes('ALCISTA') ? 'green' : 'red'}">${(smc.trend_m30 || smc.trend_h1).includes('ALCISTA') ? '▲ ALC' : '▼ BAJ'}</strong>
          </div>
          <div class="tf-box">
            <span>M15</span>
            <strong class="${smc.trend_m15.includes('ALCISTA') ? 'green' : 'red'}">${smc.trend_m15.includes('ALCISTA') ? '▲ ALC' : '▼ BAJ'}</strong>
          </div>
          <div class="tf-box">
            <span>M5</span>
            <strong class="${(smc.trend_m5 || smc.trend_m15).includes('ALCISTA') ? 'green' : 'red'}">${(smc.trend_m5 || smc.trend_m15).includes('ALCISTA') ? '▲ ALC' : '▼ BAJ'}</strong>
          </div>
          <div class="tf-box">
            <span>Zona SMC</span>
            <strong class="accent">${smc.zone.includes('DESCUENTO') ? 'DESCUENTO' : 'PREMIUM'}</strong>
          </div>
        </div>

        <!-- 4. Probabilidad Ponderada Final -->
        <div class="prob-bar-wrapper">
          <div class="prob-labels">
            <span class="green">🟢 Probabilidad Compra: ${pBuy}%</span>
            <span class="red">🔴 Probabilidad Venta: ${pSell}%</span>
          </div>
          <div class="prob-track">
            <div class="prob-fill" style="width: ${pBuy}%;"></div>
          </div>
        </div>
      `;
      dom.radarGridContainer.appendChild(card);
    });
  }

  function renderEconomicCalendar() {
    if (!radarDataCache || !radarDataCache.calendar) return;
    const tbody = document.getElementById('calendarTableBody');
    if (!tbody) return;

    const events = radarDataCache.calendar;
    const countAll = document.getElementById('calCountAll');
    const countHigh = document.getElementById('calCountHigh');
    if (countAll) countAll.textContent = events.length;
    if (countHigh) countHigh.textContent = events.filter(e => e.impact === 'High').length;

    let filtered = events;
    if (activeCalFilter === 'HIGH') {
      filtered = events.filter(e => e.impact === 'High');
    } else if (activeCalFilter === 'USD' || activeCalFilter === 'GBP' || activeCalFilter === 'AUD') {
      filtered = events.filter(e => e.currency === activeCalFilter);
    }

    tbody.innerHTML = '';
    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="text-center" style="color:var(--text-muted); padding:16px;">No hay eventos para el filtro seleccionado.</td></tr>';
      return;
    }

    filtered.forEach(ev => {
      const isHigh = ev.impact === 'High';
      const isMed = ev.impact === 'Medium';
      const badgeCls = isHigh ? 'badge-impact-high' : (isMed ? 'badge-impact-medium' : 'badge-impact-low');
      const impactLabel = isHigh ? '🔴 Alto' : (isMed ? '🟡 Medio' : '⚪ Bajo');

      let timeFmt = ev.datetime_raw || '--';
      try {
        if (ev.datetime_raw) {
          const d = new Date(ev.datetime_raw);
          timeFmt = d.toLocaleDateString('es-MX', { weekday: 'short', day: '2-digit', month: 'short' }) + ' ' + d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false });
        }
      } catch (ex) {}

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td style="font-family:var(--font-mono); font-size:11px; white-space:nowrap;">${timeFmt}</td>
        <td><span class="currency-badge">${ev.currency}</span></td>
        <td><span class="${badgeCls}">${impactLabel}</span></td>
        <td style="font-weight:600; color:var(--text-primary);">${ev.title}</td>
        <td style="font-family:var(--font-mono); color:var(--color-cyan);">${ev.forecast}</td>
        <td style="font-family:var(--font-mono); color:var(--text-muted);">${ev.previous}</td>
      `;
      tbody.appendChild(tr);
    });
  }

  function setupRadarFilterListeners() {
    document.querySelectorAll('[data-radar-filter]').forEach(btn => {
      btn.onclick = () => {
        document.querySelectorAll('[data-radar-filter]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeRadarFilter = btn.getAttribute('data-radar-filter');
        
        const calPanel = document.getElementById('radarCalendarPanel');
        if (activeRadarFilter === 'CALENDAR') {
          if (calPanel) calPanel.scrollIntoView({ behavior: 'smooth' });
        } else {
          renderRadarAssetCards();
        }
      };
    });

    document.querySelectorAll('[data-cal-filter]').forEach(btn => {
      btn.onclick = () => {
        document.querySelectorAll('[data-cal-filter]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeCalFilter = btn.getAttribute('data-cal-filter');
        renderEconomicCalendar();
      };
    });
  }

  // Sincronización en vivo de tarjetas del Radar cuando el Copilot recibe telemetría fresca
  window.addEventListener('radar:asset-updated', (ev) => {
    const detail = ev && ev.detail;
    if (!detail || !detail.asset || !radarDataCache || !Array.isArray(radarDataCache.assets)) return;
    const updated = detail.asset;
    const prefix = (detail.assetKey || updated.symbol || '').split('/')[0];
    const idx = radarDataCache.assets.findIndex(a => a.symbol && a.symbol.includes(prefix));
    if (idx >= 0) {
      radarDataCache.assets[idx] = Object.assign({}, radarDataCache.assets[idx], updated);
      const syncBadge = document.getElementById('radarLastSyncBadge');
      if (syncBadge) {
        syncBadge.textContent = '⏱️ ' + new Date().toLocaleTimeString('es-MX', { hour12: false });
      }
      renderRadarAssetCards();
    }
  });

  // =========================================================================
  // EVENT LISTENERS & TABS
  // =========================================================================
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));

      btn.classList.add('active');
      const targetId = btn.getAttribute('data-tab');
      const pane = document.getElementById(targetId);
      if (pane) pane.classList.add('active');

      if (targetId === 'tab-equity' && equityChart) {
        setTimeout(() => equityChart.applyOptions({ width: equityContainer.clientWidth }), 50);
      }
    });
  });

  // Selector de terminal / bot -> Actualiza panel interactivo, gráficos y cuenta
  dom.terminalSelector.addEventListener('change', (e) => {
    state.activeTerminal = e.target.value;
    state.activeSymbol = 'GBPUSD';
    state.equityStrategy = 'real1000';

    equityButtons.forEach(item => {
      if (item.btn) {
        if (item.key === state.equityStrategy) item.btn.classList.add('active');
        else item.btn.classList.remove('active');
      }
    });

    updateAccountData();
    loadAnalyticsData();
    loadEquityCurves();
  });

  // Toggle de estrategia / cuenta en Curva de Equidad
  const equityButtons = [
    { btn: dom.btnShowReal1000, key: 'real1000' }
  ];

  equityButtons.forEach(item => {
    if (item.btn) {
      item.btn.addEventListener('click', () => {
        equityButtons.forEach(b => b.btn && b.btn.classList.remove('active'));
        item.btn.classList.add('active');
        state.equityStrategy = item.key;
        loadEquityCurves();
      });
    }
  });

  // =========================================================================
  // SECUENCIA DE ARRANQUE
  // =========================================================================
  initEquityChart();

  updateAccountData();
  loadAnalyticsData();
  loadEquityCurves();
  loadBitacoraTrades();
  loadMarketRadar();

  // =========================================================================
  // TEMPORIZADOR Y SINCRONIZACIÓN / REFRESH (ACTIVO EN HTTP Y EN ARCHIVO LOCAL)
  // =========================================================================
  const SYNC_INTERVAL_SEC = 5 * 60; // 5 minutos
  let syncSecondsLeft = SYNC_INTERVAL_SEC;

  function formatCountdown(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `Sinc: ${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

    // Recargar el archivo static_data.js dinámicamente con bypass total de caché (no-store + script tag)
  async function reloadStaticDataScript() {
    const bust = Date.now();
    try {
      const res = await fetch(`static_data.js?_nc=${bust}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' }
      });
      if (res.ok) {
        const jsText = await res.text();
        const runScript = new Function(jsText);
        runScript();
        updatePublishedBadge();
        return true;
      }
    } catch (e) {
      console.warn('Aviso en fetch no-store de static_data.js, intentando fallback de script tag:', e);
    }

    return new Promise((resolve) => {
      const oldScript = document.getElementById('staticDataScript');
      if (oldScript) {
        oldScript.remove();
      }
      const script = document.createElement('script');
      script.id = 'staticDataScript';
      script.src = `static_data.js?_nc=${bust}`;
      script.onload = () => {
        updatePublishedBadge();
        resolve(true);
      };
      script.onerror = () => {
        const fallback = document.createElement('script');
        fallback.id = 'staticDataScript';
        fallback.src = 'static_data.js';
        fallback.onload = () => {
          updatePublishedBadge();
          resolve(true);
        };
        fallback.onerror = () => resolve(false);
        document.body.appendChild(fallback);
      };
      document.body.appendChild(script);
    });
  }

  async function triggerFullDataRefresh() {
    if (dom.btnRefreshText) dom.btnRefreshText.textContent = "Sincronizando...";
    if (dom.btnManualRefresh) dom.btnManualRefresh.disabled = true;
    if (dom.syncTimerText) {
      dom.syncTimerText.textContent = "Sincronizando...";
    }
    const icon = (dom.btnManualRefresh && dom.btnManualRefresh.querySelector('.sync-icon')) || 
                 (dom.syncTimerBadge && dom.syncTimerBadge.querySelector('.sync-icon'));
    if (icon) icon.classList.add('rotating');

    try {
      if (isFileMode) {
        // En modo carpeta directa (file://), recargar static_data.js para obtener los últimos datos guardados
        await reloadStaticDataScript();
      } else {
        // En modo servidor (http://), invocar extracción en MT5 si el servidor lo soporta
        try {
          await fetch('/api/sync');
        } catch (e) {
          console.warn('Aviso al llamar /api/sync:', e);
        }
      }

      // Re-renderizar todos los módulos con la nueva información
      await Promise.all([
        updateAccountData(),
        loadAnalyticsData(),
        loadBitacoraTrades(),
        loadEquityCurves(),
        loadMarketRadar()
      ]);
      updatePublishedBadge();
    } catch (err) {
      console.warn("Aviso en refresco de datos:", err);
    } finally {
      if (icon) icon.classList.remove('rotating');
      if (dom.btnRefreshText) dom.btnRefreshText.textContent = "Refrescar Datos";
      if (dom.btnManualRefresh) dom.btnManualRefresh.disabled = false;
      syncSecondsLeft = SYNC_INTERVAL_SEC;
      if (dom.syncTimerText) {
        dom.syncTimerText.textContent = formatCountdown(syncSecondsLeft);
      }
    }
  }

  // Activar botón de refresco manual
  if (dom.btnManualRefresh) {
    dom.btnManualRefresh.addEventListener('click', () => {
      triggerFullDataRefresh();
    });
  }

  // Activar badge de sincronización inmediata con cursor clickeable y evento click
  if (dom.syncTimerBadge) {
    dom.syncTimerBadge.style.cursor = isGitHubPages ? 'default' : 'pointer';
    dom.syncTimerBadge.title = isGitHubPages
      ? 'Los datos se actualizan automáticamente desde la PC local cada 5 min'
      : isFileMode
        ? 'Clic para refrescar datos desde static_data.js (Auto-actualiza cada 5 min)'
        : 'Clic para sincronizar en vivo con MT5 (Auto-actualiza cada 5 min)';
    if (!isGitHubPages) {
      dom.syncTimerBadge.addEventListener('click', () => {
        triggerFullDataRefresh();
      });
    }
  }

  // Intervalo de 1 segundo para el reloj del temporizador de 5 minutos (siempre activo)
  setInterval(() => {
    syncSecondsLeft--;
    if (syncSecondsLeft <= 0) {
      triggerFullDataRefresh();
    } else if (dom.syncTimerText) {
      dom.syncTimerText.textContent = formatCountdown(syncSecondsLeft);
    }
  }, 1000);

  // Polling en vivo solo si estamos corriendo con el servidor (http://)
  if (!isFileMode) {
    // Balance y flotante en tiempo real (cada 3 segundos)
    state.pollInterval = setInterval(() => {
      updateAccountData();
    }, 3000);
  }
}

// Inicializar cuando el DOM esté listo
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startDashboard);
} else {
  startDashboard();
}
