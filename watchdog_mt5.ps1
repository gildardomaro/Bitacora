# ============================================================================
# MARO · Vigilante de la terminal MT5 (Pepperstone-02 DEMO) y del puente DSHBridge
#
#  - Si la terminal NO esta abierta            -> la abre con mt5_demo_start.ini
#    (login demo + EURUSD M15 con DSHBridge; el perfil restaura los demas EAs)
#  - Si la terminal esta abierta pero el puente lleva > 15 min sin escribir
#    -> la reinicia con la config (enfriamiento de 30 min para no entrar en bucle)
#
#  Se ejecuta desde el Programador de tareas de Windows (no depende de DSH):
#    MARO_MT5_Watchdog  ->  al iniciar sesion (delay 30 s) y cada 5 minutos
# ============================================================================
$ErrorActionPreference = "SilentlyContinue"

$bot    = "C:\Users\gildardo.maro\OneDrive - imssmx\BOT"
$term   = Join-Path $env:APPDATA "Pepperstone-02\terminal64.exe"
$ini    = Join-Path $bot "mt5_demo_start.ini"
$bridge = Join-Path $env:APPDATA "Pepperstone-02\MQL5\Files\dsh_mt5_bridge.json"
$log    = Join-Path $bot "logs\mt5_watchdog.log"
$last   = Join-Path $bot "logs\mt5_watchdog_last.txt"
$STALE  = 900    # segundos sin latido del puente -> se considera caido
$COOLD  = 1800   # segundos minimos entre reinicios

$now = Get-Date
function Log([string]$m) {
  Add-Content -Path $log -Value ("[{0}] {1}" -f $now.ToString("yyyy-MM-dd HH:mm:ss"), $m) -Encoding UTF8
}

$ctrlPath = Join-Path $bot "bot_control.json"

function Sync-News {
  # Mantiene el CSV de noticias de MARO al dia en Common\Files y en el terminal -02.
  # (Python no puede escribir en Common\Files por permisos; PowerShell si.)
  try {
    $src = Join-Path $bot "maro_news_filter.csv"
    if (-not (Test-Path $src)) { return }
    $srct = (Get-Item $src).LastWriteTime
    $targets = @(
      (Join-Path $env:APPDATA "MetaQuotes\Terminal\Common\Files\maro_news_filter.csv"),
      (Join-Path $env:APPDATA "Pepperstone-02\MQL5\Files\maro_news_filter.csv")
    )
    foreach ($dst in $targets) {
      $need = $true
      if (Test-Path $dst) { if ((Get-Item $dst).LastWriteTime -ge $srct) { $need = $false } }
      if ($need) {
        try { Copy-Item $src $dst -Force -ErrorAction Stop; Log ("noticias: CSV actualizado en {0}" -f $dst) } catch { Log ("noticias: no se pudo copiar a {0}: {1}" -f $dst, $_.Exception.Message) }
      }
    }
  } catch { Log ("Sync-News: {0}" -f $_.Exception.Message) }
}

function Ensure-Bots {
  # Restaura automaticamente los bots que deben estar cargados (p.ej. tras un reinicio de Windows).
  try {
    $chartsFile = Join-Path $env:APPDATA "Pepperstone-02\MQL5\Files\dsh_mt5_charts.txt"
    if (-not (Test-Path $chartsFile)) { return }
    $charts = @(Get-Content $chartsFile | Where-Object { $_.Trim() -ne "" })
    $trading = $true; $maro = $true; $smart = $true; $cent = $true
    if (Test-Path $ctrlPath) {
      try {
        $j = Get-Content $ctrlPath -Raw | ConvertFrom-Json
        if ($null -ne $j.trading_enabled) { $trading = [bool]$j.trading_enabled }
        if ($null -ne $j.maro_enabled) { $maro = [bool]$j.maro_enabled }
        if ($null -ne $j.smart_enabled) { $smart = [bool]$j.smart_enabled }
        if ($null -ne $j.centinela_enabled) { $cent = [bool]$j.centinela_enabled }
      } catch {}
    }
    if (-not $trading) { return }
    $deseados = @()
    if ($smart) { $deseados += @{ bot = "SMART_IA"; charts = @("XAUUSD|1|smart+IA") } }
    if ($maro) { $deseados += @{ bot = "MARO"; charts = @("GBPUSD|15|MARO") } }
    if ($cent) { $deseados += @{ bot = "CENTINELA"; charts = @("GBPUSD|5|CENTINELA", "XAUUSD|5|CENTINELA") } }
    foreach ($d in $deseados) {
      $falta = $false
      foreach ($c in $d.charts) { if ($charts -notcontains $c) { $falta = $true } }
      if ($falta) {
        try {
          $body = @{ bot = $d.bot; terminal = "PEPPERSTONE_DEMO"; on = $true; reason = "Auto-restauracion watchdog" } | ConvertTo-Json -Compress
          Invoke-RestMethod -Uri "http://127.0.0.1:8020/api/bots/chart" -Method Post -ContentType "application/json" -Body $body -TimeoutSec 25 | Out-Null
          Log ("bots faltantes -> recargando {0} ({1})" -f $d.bot, ($d.charts -join ", "))
        } catch { Log ("no se pudo recargar {0}: {1}" -f $d.bot, $_.Exception.Message) }
      }
    }
  } catch { Log ("Ensure-Bots: {0}" -f $_.Exception.Message) }
}
function Get-Term {
  # Get-Process devuelve Path vacio en este entorno; CIM si da la ruta real
  Get-CimInstance Win32_Process -Filter "name='terminal64.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.ExecutablePath -like "*Pepperstone-02*" }
}
function Start-Term {
  if (Test-Path $term) {
    Start-Process -FilePath $term -ArgumentList ('/config:"{0}"' -f $ini)
    Log ("terminal iniciada con config: {0}" -f $ini)
  } else {
    Log ("ERROR: no se encontro {0}" -f $term)
  }
}

$t = Get-Term
if (-not $t) {
  Log "terminal NO esta abierta -> iniciando"
  Start-Term
  exit 0
}

$age = 99999
if (Test-Path $bridge) {
  $age = ($now - (Get-Item $bridge).LastWriteTime).TotalSeconds
}
if ($age -le $STALE) { Sync-News; Ensure-Bots; exit 0 }   # todo bien

$lastEpoch = 0
if (Test-Path $last) {
  [double]::TryParse(((Get-Content $last -Raw) -replace "\s", ""), [ref]$lastEpoch) | Out-Null
}
$epoch = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
if (($epoch - $lastEpoch) -lt $COOLD) {
  Log ("puente sin latido {0}s, pero en enfriamiento; no se reinicia" -f [int]$age)
  exit 0
}

Log ("puente sin latido {0}s -> reiniciando terminal con config" -f [int]$age)
Get-Term | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Sleep -Seconds 6
Start-Term
Set-Content -Path $last -Value ([string]$epoch) -Encoding ASCII
exit 0
