"""
AUTO PUSH GITHUB — MARO CONSULTORES
====================================
Genera static_data.js desde MT5 y hace git push al repo gildardomaro/Bitacora.
Ejecución blindada contra colisiones de procesos, estados huérfanos de Git y micro-cortes.
"""

import os
import sys
import subprocess
import time
import datetime
import json
import shutil
import re

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
if hasattr(sys.stderr, 'reconfigure'):
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')

# ── Configuración ─────────────────────────────────────────────────────────────
BOT_DIR    = os.path.dirname(os.path.abspath(__file__))
DASH_DIR   = os.path.join(BOT_DIR, "dashboard")
STATIC_JS  = os.path.join(DASH_DIR, "static_data.js")
LOCK_FILE  = os.path.join(BOT_DIR, ".auto_push.lock")
INTERVAL   = 5 * 60           # 5 minutos en segundos (300s)
GIT_REMOTE = "origin"
GIT_BRANCH = "main"
# ──────────────────────────────────────────────────────────────────────────────

def log(msg: str):
    ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    try:
        print(f"[{ts}] {msg}", flush=True)
    except Exception:
        safe_msg = msg.encode('ascii', errors='replace').decode('ascii')
        print(f"[{ts}] {safe_msg}", flush=True)


class SingleInstanceLock:
    """Barrera contra procesos superpuestos o duplicados."""
    def __init__(self, lock_file=LOCK_FILE):
        self.lock_file = lock_file
        self.handle = None

    def acquire(self) -> bool:
        try:
            import msvcrt
            self.handle = open(self.lock_file, "a+")
            msvcrt.locking(self.handle.fileno(), msvcrt.LK_NBLCK, 1)
            self.handle.seek(0)
            self.handle.truncate()
            self.handle.write(f"{os.getpid()}\n{datetime.datetime.now().isoformat()}\n")
            self.handle.flush()
            return True
        except (IOError, OSError, PermissionError):
            if self.handle:
                try:
                    self.handle.close()
                except Exception:
                    pass
                self.handle = None
            return False

    def release(self):
        if self.handle:
            try:
                import msvcrt
                self.handle.seek(0)
                msvcrt.locking(self.handle.fileno(), msvcrt.LK_UNLCK, 1)
                self.handle.close()
            except Exception:
                pass
            self.handle = None
            try:
                if os.path.exists(self.lock_file):
                    os.remove(self.lock_file)
            except Exception:
                pass


def get_git_cmd() -> str:
    """Obtiene el comando o ruta completa de git."""
    user_home = os.path.expanduser("~")
    cand1 = os.path.join(user_home, "AppData", "Local", "Programs", "Git", "cmd", "git.exe")
    if os.path.isfile(cand1):
        return cand1
    cand2 = r"C:\Program Files\Git\cmd\git.exe"
    if os.path.isfile(cand2):
        return cand2
    return "git"


def run_git(args: list, cwd: str = BOT_DIR) -> tuple[int, str, str]:
    """Ejecuta un comando git y devuelve (returncode, stdout, stderr)."""
    git_bin = get_git_cmd()
    try:
        result = subprocess.run(
            [git_bin] + args,
            cwd=cwd,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=90
        )
        return result.returncode, result.stdout.strip(), result.stderr.strip()
    except subprocess.TimeoutExpired:
        log(f"⚠️ Git timeout (90s) ejecutando: git {' '.join(args[:3])}")
        return 1, "", "Git timeout expired"
    except Exception as ex:
        log(f"⚠️ Excepción ejecutando git: {ex}")
        return 1, "", str(ex)


def repair_git_state():
    """Barrera de auto-sanación: Detecta y remueve locks huérfanos, carpetas de rebase atascadas
    y configura flags resilientes para ejecuciones desatendidas."""
    git_dir = os.path.join(BOT_DIR, ".git")
    if not os.path.isdir(git_dir):
        return

    # 1. Eliminar locks huérfanos generados por caídas o OneDrive
    lock_items = [
        os.path.join(git_dir, "index.lock"),
        os.path.join(git_dir, "HEAD.lock"),
        os.path.join(git_dir, "refs", "heads", "main.lock"),
        os.path.join(git_dir, "rebase-merge"),
        os.path.join(git_dir, "rebase-apply")
    ]
    for li in lock_items:
        if os.path.isfile(li):
            try:
                os.remove(li)
                log(f"🧹 [BARRERA ACTIVA] Lock huérfano eliminado: {os.path.basename(li)}")
            except Exception as e:
                log(f"Aviso eliminando {li}: {e}")
        elif os.path.isdir(li):
            try:
                shutil.rmtree(li, ignore_errors=True)
                log(f"🧹 [BARRERA ACTIVA] Carpeta de rebase atascada eliminada: {os.path.basename(li)}")
            except Exception as e:
                log(f"Aviso eliminando carpeta {li}: {e}")

    # 2. Si git está en rebase o merge residual, abortarlo limpiamente
    try:
        run_git(["rebase", "--abort"])
    except Exception:
        pass
    try:
        run_git(["merge", "--abort"])
    except Exception:
        pass

    # 3. Forzar configuraciones no-interactivas para evitar prompts
    run_git(["config", "core.autocrlf", "false"])
    run_git(["config", "pull.rebase", "false"])
    run_git(["config", "core.fileMode", "false"])


def ensure_git_repo():
    """Inicializa y verifica la salud del repositorio."""
    git_dir = os.path.join(BOT_DIR, ".git")
    if not os.path.isdir(git_dir):
        log("Repo git no encontrado. Inicializando...")
        rc, out, err = run_git(["init", "-b", "main"])
        if rc != 0:
            run_git(["init"])
            run_git(["checkout", "-b", "main"])
        log(f"git init: {out or err}")

        run_git(["remote", "add", GIT_REMOTE, "https://github.com/gildardomaro/Bitacora.git"])
        log("Descargando historial existente del repo...")
        # pull desactivado: puede revertir archivos locales no confirmados
    else:
        repair_git_state()


def sync_mt5_data():
    """Refresca static_data.js desde el puente DSHBridge (sin IPC de MT5).

    Antes se apoyaba en dashboard_server.sync_all_data_from_mt5(), que reconstruia
    la lista de operaciones desde cero y, al no poder conectar con la terminal,
    publicaba una bitacora truncada (236 operaciones hasta septiembre).
    bitacora_refresh.py solo ANEXA lo que falta: nunca borra historial.
    """
    import subprocess
    script = os.path.join(BOT_DIR, "bitacora_refresh.py")
    if not os.path.exists(script):
        log("Aviso: no existe bitacora_refresh.py; no se refresca la bitacora.")
        return False
    try:
        res = subprocess.run(
            [sys.executable, script, "--apply"],
            capture_output=True, text=True, timeout=180, cwd=BOT_DIR
        )
        salida = (res.stdout or "").strip().splitlines()
        if salida:
            log("bitacora_refresh: " + salida[-1])
        if res.returncode != 0:
            log("Aviso: bitacora_refresh salio con codigo %s" % res.returncode)
            err = (res.stderr or "").strip().splitlines()
            if err:
                log("  " + err[-1])
            return False
        return True
    except Exception as exc:
        log(f"Error ejecutando bitacora_refresh: {exc}")
        return False


def atomic_write(filepath: str, content: str):
    """Escritura atómica con archivo temporal para evitar que el navegador
    o Git lean un archivo a medio escribir o truncado."""
    tmp_path = filepath + f".tmp_{os.getpid()}"
    try:
        with open(tmp_path, "w", encoding="utf-8") as f:
            f.write(content)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_path, filepath)
    except Exception as e:
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except Exception:
                pass
        raise e


def add_timestamp_to_static_data():
    """Inyecta/actualiza el campo generated_at en static_data.js."""
    ts = datetime.datetime.utcnow().isoformat() + "Z"
    new_field = f'  "generated_at": "{ts}",'

    static_targets = [
        STATIC_JS,
        os.path.join(BOT_DIR, "static_data.js")
    ]

    for st in static_targets:
        if os.path.isfile(st):
            try:
                with open(st, "r", encoding="utf-8", errors="replace") as f:
                    content = f.read()

                if '"generated_at":' in content or 'generated_at:' in content:
                    content = re.sub(r'  "?generated_at"?: ".*?",', new_field, content)
                else:
                    content = content.replace(
                        "window.STATIC_DASHBOARD_DATA = {",
                        f"window.STATIC_DASHBOARD_DATA = {{\n{new_field}",
                        1
                    )
                atomic_write(st, content)
            except Exception as e:
                log(f"Aviso actualizando timestamp en {st}: {e}")

    log(f"Timestamp inyectado en todos los dashboards: {ts}")




def sincronizar_noticias():
    """Copia calendar_cache.json (PC) a dashboard/radar/news_cache.json.

    El Radar en Vercel sirve /api/news leyendo ese archivo; se actualiza cuando
    el sincronizador de noticias de la PC refresca el calendario.
    """
    src = os.path.join(BOT_DIR, "calendar_cache.json")
    dst = os.path.join(DASH_DIR, "radar", "news_cache.json")
    if not os.path.isfile(src):
        return False
    try:
        raw = open(src, "r", encoding="utf-8", errors="replace").read()
        cur = open(dst, "r", encoding="utf-8", errors="replace").read() if os.path.isfile(dst) else None
        if cur != raw:
            atomic_write(dst, raw)
            log("Noticias: news_cache.json actualizado para el Radar")
            return True
    except Exception as exc:  # noqa: BLE001
        log(f"Aviso sincronizando noticias: {exc}")
    return False


def noticias_sin_cambios() -> bool:
    """True si news_cache.json no cambio respecto a lo publicado."""
    rel = "dashboard/radar/news_cache.json"
    actual = os.path.join(BOT_DIR, rel)
    rc, head, _ = run_git(["show", "HEAD:" + rel])
    if rc != 0 or not os.path.isfile(actual):
        return False
    try:
        return open(actual, "r", encoding="utf-8", errors="replace").read() == head
    except Exception:
        return False


def sync_files_to_root():
    """Copia los archivos actualizados del dashboard y subcarpetas (HR, TITO)
    para que GitHub Pages muestre exactamente los mismos datos en tiempo real."""
    files_to_copy = [
        "static_data.js",
        "index.html",
        "preview.html",
        "preview.js",
        "preview.css",
        "centinelas-ia.js",
        "medusa_ia.js",
        "app.js",
        "auth.js",
        "styles.css",
        "chart.umd.min.js",
        "lightweight-charts.standalone.production.js",
        "logo_maro.jpg",
        "radar_ai_copilot.js"
    ]
    for fn in files_to_copy:
        src = os.path.join(DASH_DIR, fn)
        dst = os.path.join(BOT_DIR, fn)
        if os.path.isfile(src):
            try:
                shutil.copy2(src, dst)
            except Exception as e:
                log(f"Error copiando {fn} a la raíz: {e}")

    # Sincronizar recursos también dentro de radar/ y dashboard/radar/ para despliegues de Vercel con Root Directory = radar
    radar_dirs = [
        os.path.join(BOT_DIR, "radar"),
        os.path.join(DASH_DIR, "radar")
    ]
    radar_assets = [
        "static_data.js",
        "auth.js",
        "styles.css",
        "logo_maro.jpg",
        "lightweight-charts.standalone.production.js",
        "radar_ai_copilot.js"
    ]
    for r_dir in radar_dirs:
        os.makedirs(r_dir, exist_ok=True)
        for fn in radar_assets:
            src_f = os.path.join(BOT_DIR, fn)
            if os.path.isfile(src_f):
                try:
                    shutil.copy2(src_f, os.path.join(r_dir, fn))
                except Exception:
                    pass
        rcache = os.path.join(BOT_DIR, "radar_data_cache.json")
        if os.path.isfile(rcache):
            try:
                shutil.copy2(rcache, os.path.join(r_dir, "radar_data_cache.json"))
            except Exception:
                pass
    # Asegurar que dashboard/radar/index.html sea idéntico a radar/index.html
    r_idx = os.path.join(BOT_DIR, "radar", "index.html")
    d_r_idx = os.path.join(DASH_DIR, "radar", "index.html")
    if os.path.isfile(r_idx):
        try:
            shutil.copy2(r_idx, d_r_idx)
        except Exception:
            pass

    # Sincronizar Vercel Serverless Functions (radar/api/ -> api/ y dashboard/radar/api/)
    r_api_dir = os.path.join(BOT_DIR, "radar", "api")
    if os.path.isdir(r_api_dir):
        for target_api_dir in [os.path.join(BOT_DIR, "api"), os.path.join(DASH_DIR, "radar", "api")]:
            os.makedirs(target_api_dir, exist_ok=True)
            for fn in os.listdir(r_api_dir):
                src_api = os.path.join(r_api_dir, fn)
                if os.path.isfile(src_api):
                    try:
                        shutil.copy2(src_api, os.path.join(target_api_dir, fn))
                    except Exception:
                        pass

    log("Archivos del dashboard sincronizados a la raíz y subcarpeta radar/ (GitHub Pages & Vercel).")




def _norm_static(txt: str) -> str:
    """Quita solo las marcas de tiempo para comparar datos reales."""
    return re.sub(r'"(generated_at|last_sync|synced_at)":"[^"]*"', '', txt)


def datos_sin_cambios() -> bool:
    """True si las operaciones/cuentas no cambiaron respecto a lo publicado.

    Evita commits cada 30 min cuando lo unico que cambio es la hora de sync.
    """
    rutas = [
        "dashboard/static_data.js",
        "static_data.js",
        "dashboard/radar/static_data.js",
        "radar/static_data.js",
    ]
    for rel in rutas:
        actual = os.path.join(BOT_DIR, rel)
        rc, head, _ = run_git(["show", "HEAD:" + rel])
        if rc != 0 or not os.path.isfile(actual):
            return False
        try:
            a = _norm_static(open(actual, "r", encoding="utf-8", errors="replace").read())
            b = _norm_static(head)
        except Exception:
            return False
        if a != b:
            return False
    return True


def git_push():
    """Stage -> Commit -> Fetch & Safe Merge -> Push al repositorio de GitHub."""
    repair_git_state()
    sync_files_to_root()

    if "--force" not in sys.argv and datos_sin_cambios() and noticias_sin_cambios():
        log("Datos sin cambios reales (solo marcas de tiempo). No se publica.")
        return True

    # Stage selectivo de archivos de visualización
    files_to_stage = [
        "auto_push_github.py",
        "dashboard/",
        "api/",
        "index.html",
        "preview.html",
        "preview.js",
        "preview.css",
        "centinelas-ia.js",
        "medusa_ia.js",
        "static_data.js",
        "app.js",
        "auth.js",
        "styles.css",
        "chart.umd.min.js",
        "lightweight-charts.standalone.production.js",
        "logo_maro.jpg",
        "radar/",
        "radar_data_cache.json",
        "radar_ai_copilot.js",
        "vercel.json",
        "VER_DASHBOARD_LOCAL.html"
    ]
    
    # Filtrar solo archivos que existen realmente
    valid_stage = [f for f in files_to_stage if os.path.exists(os.path.join(BOT_DIR, f))]
    rc, out, err = run_git(["add"] + valid_stage)
    if rc != 0:
        log(f"Error en git add: {err}")
        return False

    # Status de los archivos staged
    rc, out, _ = run_git(["diff", "--cached", "--name-only"])
    if not out:
        log("Sin cambios de datos pendientes de commit en dashboard/ ni raíz.")
        # Verificar si hay commits previos no pusheados
        rc_rev, out_rev, _ = run_git(["rev-list", f"{GIT_REMOTE}/{GIT_BRANCH}..HEAD", "--count"])
        if rc_rev == 0 and out_rev.isdigit() and int(out_rev) > 0:
            log(f"Encontrados {out_rev} commit(s) locales pendientes de push.")
        else:
            return True

    if out:
        ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
        msg = f"Auto-update: datos de trading {ts}"
        rc, out, err = run_git(["commit", "-m", msg])
        if rc != 0:
            log(f"Error en git commit: {err}")
            return False
        log(f"Commit creado: {msg}")

    # Sincronizar cambios remotos sin rebase destructivo
    run_git(["fetch", GIT_REMOTE, GIT_BRANCH])
    rc_merge, out_merge, err_merge = run_git([
        "merge", f"{GIT_REMOTE}/{GIT_BRANCH}",
        "-m", "Merge remote-tracking branch [auto-sync]",
        "-X", "ours",
        "--no-edit"
    ])
    if rc_merge != 0:
        log(f"Aviso en merge remoto: {err_merge or out_merge}. Auto-sanando...")
        repair_git_state()

    # Push
    log(f"Pusheando a {GIT_REMOTE}/{GIT_BRANCH}...")
    rc, out, err = run_git(["push", GIT_REMOTE, GIT_BRANCH])
    if rc != 0:
        log(f"Primer push rechazado ({err}). Reintentando con reconciliación rápida...")
        repair_git_state()
        run_git(["fetch", GIT_REMOTE, GIT_BRANCH])
        run_git(["merge", f"{GIT_REMOTE}/{GIT_BRANCH}", "-m", "Merge remote retry", "-X", "ours", "--no-edit"])
        rc, out, err = run_git(["push", GIT_REMOTE, GIT_BRANCH])
        if rc != 0:
            log(f"Error en git push: {err}")
            return False

    log("Push exitoso. Dashboard disponible en: https://gildardomaro.github.io/Bitacora")
    return True


def run_once():
    """Ejecuta un ciclo protegido con barrera de exclusión mutua."""
    lock = SingleInstanceLock()
    if not lock.acquire():
        log("🔒 [BARRERA ACTIVA] Ya existe otra instancia de auto_push_github en ejecución. Omitiendo turno.")
        return

    try:
        log("=" * 60)
        log("INICIANDO CICLO DE PUBLICACION Y AUDITORIA (BLINDADO)")
        log("=" * 60)
        # Barrera de seguridad: Sanitizar terminal.ini para evitar modo segundo plano en MT5
        try:
            from guard_terminals_gui import sanitize_all_terminals
            res = sanitize_all_terminals()
            log(f"Auditoría visual de terminales MT5: {res}")
        except Exception as ex_guard:
            log(f"Aviso en guard_terminals_gui: {ex_guard}")

        ensure_git_repo()
        sync_mt5_data()
        add_timestamp_to_static_data()
        git_push()
        log("CICLO COMPLETADO EXITOSAMENTE")
        log("")
    finally:
        lock.release()


def run_watch():
    """Corre en bucle cada INTERVAL segundos."""
    log(f"Modo WATCH activado — publicando cada {INTERVAL//60} minutos.")
    log("Presiona Ctrl+C para detener.")
    while True:
        run_once()
        next_run = datetime.datetime.now() + datetime.timedelta(seconds=INTERVAL)
        log(f"Próxima publicación: {next_run.strftime('%H:%M:%S')}")
        time.sleep(INTERVAL)


if __name__ == "__main__":
    if "--watch" in sys.argv:
        run_watch()
    else:
        run_once()
