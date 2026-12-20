"""Application de bureau MacGuard.

Lance le serveur local puis l'affiche dans une **fenêtre native** (WebView2),
sans barre d'adresse ni terminal. Tout est rangé à côté de l'exécutable :

* ``.env``          : configuration (routeur, mot de passe de l'interface) ;
* ``data/``         : base de données, journaux, cache des fabricants ;
* ``data/webview2/``: stockage de la fenêtre (session conservée).

Le mode « navigateur » reste disponible : le serveur écoute selon ``WEB_HOST``
et ``WEB_PORT``, donc le téléphone peut continuer à ouvrir l'interface.
"""

from __future__ import annotations

import ctypes
import logging
import os
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from logging.handlers import RotatingFileHandler
from pathlib import Path
from typing import Any

APP_NAME = "MacGuard"
WINDOW_TITLE = "MacGuard — filtrage MAC"
TITLE_FLAGS = 0x00000040  # MB_ICONINFORMATION
ERROR_FLAGS = 0x00000010  # MB_ICONERROR

logger = logging.getLogger("macguard.desktop")


# ------------------------------------------------------------------ utilitaires


def app_home() -> Path:
    """Dossier de l'application (à côté de l'exécutable)."""
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent.parent


def _static_dir() -> Path:
    return Path(__file__).resolve().parent / "web" / "static"


def _message(text: str, *, error: bool = False) -> None:
    """Boîte de dialogue Windows (l'exécutable n'a pas de console)."""
    flags = ERROR_FLAGS if error else TITLE_FLAGS
    try:
        ctypes.windll.user32.MessageBoxW(None, text, APP_NAME, flags)
    except Exception:  # pragma: no cover - plateforme sans Win32
        print(text)


def _setup_logging(home: Path) -> None:
    handlers: list[logging.Handler] = []
    try:
        log_dir = home / "data"
        log_dir.mkdir(parents=True, exist_ok=True)
        handlers.append(
            RotatingFileHandler(
                log_dir / "macguard.log",
                maxBytes=5_000_000,
                backupCount=5,
                encoding="utf-8",
            )
        )
    except OSError:
        pass
    if sys.stderr is not None:  # exécution depuis les sources
        handlers.append(logging.StreamHandler())
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
        handlers=handlers,
        force=True,
    )


class _Rect(ctypes.Structure):
    _fields_ = [
        ("left", ctypes.c_long),
        ("top", ctypes.c_long),
        ("right", ctypes.c_long),
        ("bottom", ctypes.c_long),
    ]


def _dpi_scale() -> float:
    """Facteur de mise à l'échelle Windows (125 % → 1.25)."""
    try:
        dpi = int(ctypes.windll.user32.GetDpiForSystem())
        if dpi > 0:
            return dpi / 96.0
    except Exception:
        pass
    try:
        dc = ctypes.windll.user32.GetDC(0)
        dpi = int(ctypes.windll.gdi32.GetDeviceCaps(dc, 88))  # LOGPIXELSX
        ctypes.windll.user32.ReleaseDC(0, dc)
        if dpi > 0:
            return dpi / 96.0
    except Exception:
        pass
    return 1.0


def _work_area() -> tuple[int, int, int, int]:
    """Zone utile de l'écran, en pixels logiques (sans la barre des tâches).

    pywebview attend des dimensions logiques et les convertit lui-même selon
    le DPI : lui donner des pixels physiques crée une fenêtre trop grande.
    """
    rect = _Rect()
    try:
        if ctypes.windll.user32.SystemParametersInfoW(0x0030, 0, ctypes.byref(rect), 0):
            scale = _dpi_scale()
            return (
                int(rect.left / scale),
                int(rect.top / scale),
                int((rect.right - rect.left) / scale),
                int((rect.bottom - rect.top) / scale),
            )
    except Exception:
        pass
    width, height = 1280, 760
    return 0, 0, width, height


def _window_geometry() -> tuple[int, int, int, int]:
    left, top, screen_w, screen_h = _work_area()
    width = max(960, min(1360, screen_w - 80))
    height = max(620, min(900, screen_h - 80))
    x = left + max(0, (screen_w - width) // 2)
    y = top + max(0, (screen_h - height) // 2)
    return x, y, width, height


def server_url(config: Any) -> str:
    """Adresse à ouvrir dans la fenêtre (toujours joignable en local)."""
    host = (config.web_host or "").strip()
    if host in ("", "0.0.0.0", "::", "[::]"):
        host = "127.0.0.1"
    return f"http://{host}:{config.web_port}/"


def _is_macguard_running(url: str) -> bool:
    """Vrai si le serveur MacGuard répond déjà sur cette adresse."""
    probe = url.rstrip("/") + "/api/state"
    try:
        with urllib.request.urlopen(probe, timeout=1.5) as response:
            body = response.read(64)
            return body.lstrip().startswith(b"{")
    except urllib.error.HTTPError as exc:
        # 401 = interface MacGuard protégée par mot de passe.
        return exc.code == 401
    except Exception:
        return False


def _probe_port(host: str, port: int) -> bool:
    try:
        with socket.create_connection((host, port), timeout=1.0):
            return True
    except OSError:
        return False


# ------------------------------------------------------------------ icône de notification


# Demandé par le menu « Quitter MacGuard » : la prochaine fermeture de la
# fenêtre doit vraiment quitter (et non la cacher).
_quit_requested = threading.Event()


def _tray_image() -> Any:
    """Image de l'icône près de l'horloge (réutilise l'icône de MacGuard)."""
    import warnings

    from PIL import Image, ImageDraw

    icon = _static_dir() / "icon.ico"
    if icon.is_file():
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                return Image.open(icon).convert("RGBA").resize((64, 64))
        except OSError:
            pass

    image = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.ellipse((2, 2, 62, 62), fill=(32, 205, 170, 255))
    draw.rounded_rectangle((18, 30, 46, 52), radius=5, fill=(15, 18, 32, 255))
    draw.arc((20, 12, 44, 40), 180, 360, fill=(15, 18, 32, 255), width=6)
    return image


class _TrayController:
    """Icône près de l'horloge : MacGuard reste actif fenêtre fermée.

    La surveillance des appareils et les fins d'accès ne doivent pas
    s'interrompre quand on ferme la fenêtre : elle est donc seulement cachée.
    L'icône permet de rouvrir la fenêtre ou de quitter complètement.
    """

    def __init__(self, window: Any, shutdown: Any) -> None:
        self.window = window
        self.shutdown = shutdown
        self.icon: Any = None
        self.ready = False

    def start(self) -> None:
        if self.icon is not None:
            return
        try:
            import pystray

            image = _tray_image()
        except Exception as exc:  # pystray/Pillow absents
            logger.warning("Icône de notification indisponible : %s", exc)
            return

        menu = pystray.Menu(
            pystray.MenuItem("Ouvrir MacGuard", self._show, default=True),
            pystray.MenuItem("Quitter MacGuard", self._quit),
        )
        self.icon = pystray.Icon(
            "MacGuard",
            image,
            "MacGuard — surveillance active",
            menu,
        )
        self.ready = True
        threading.Thread(target=self._run, name="macguard-tray", daemon=True).start()
        logger.info("Icône de notification démarrée (MacGuard reste actif fenêtre fermée).")

    def _run(self) -> None:
        try:
            self.icon.run()
        except Exception as exc:  # pragma: no cover - dépend de Windows
            self.ready = False
            logger.warning("Icône de notification arrêtée : %s", exc)

    def _show(self, *_args: Any) -> None:
        try:
            self.window.show()
            self.window.restore()
        except Exception as exc:
            logger.debug("Réouverture de la fenêtre impossible : %s", exc)

    def _quit(self, *_args: Any) -> None:
        self.shutdown()

    def notify_hidden(self) -> None:
        if self.icon is None:
            return
        try:
            self.icon.notify(
                "MacGuard continue de surveiller le réseau.\n"
                "Cliquez sur l'icône MacGuard près de l'horloge pour rouvrir la "
                "fenêtre, ou choisissez « Quitter MacGuard ».",
                "MacGuard",
            )
        except Exception:
            pass

    def stop(self) -> None:
        icon, self.icon = self.icon, None
        self.ready = False
        if icon is not None:
            try:
                icon.stop()
            except Exception:
                pass


# ------------------------------------------------------------------ fenêtre


def _show_signal(home: Path) -> Path:
    return home / "data" / "show-window"


def _request_show(home: Path, timeout: float = 2.0) -> bool:
    """Demande à l'instance déjà lancée de réafficher sa fenêtre.

    Vrai si elle a traité la demande (le fichier a disparu) ; faux si aucune
    instance ne surveille (ancienne version, par exemple).
    """
    signal = _show_signal(home)
    try:
        signal.parent.mkdir(parents=True, exist_ok=True)
        signal.write_text(str(time.time()), encoding="utf-8")
    except OSError:
        return False
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if not signal.exists():
            return True
        time.sleep(0.1)
    try:
        signal.unlink()
    except OSError:
        pass
    return False


def _watch_show_requests(window: Any, home: Path) -> None:
    """Réaffiche la fenêtre quand un deuxième lancement le demande."""
    signal = _show_signal(home)
    try:
        signal.unlink()
    except OSError:
        pass
    while not window.events.closed.wait(0.8):
        if not signal.exists():
            continue
        try:
            signal.unlink()
        except OSError:
            pass
        try:
            window.show()
            window.restore()
        except Exception as exc:
            logger.debug("Réaffichage de la fenêtre impossible : %s", exc)


def _open_native_window(url: str, home: Path, *, tray: bool = True) -> None:
    """Ouvre la fenêtre WebView2 (bloque jusqu'à sa fermeture).

    Avec ``tray``, fermer la fenêtre la cache : MacGuard continue de
    surveiller en arrière-plan. Sans ``tray`` (deuxième lancement, la
    surveillance tourne déjà), fermer la fenêtre ferme ce processus.
    """
    import webview  # import tardif : l'application reste utilisable sans lui

    x, y, width, height = _window_geometry()
    window = webview.create_window(
        WINDOW_TITLE,
        url=url,
        x=x,
        y=y,
        width=width,
        height=height,
        min_size=(960, 620),
        text_select=True,
        background_color="#0f1220",
    )

    shutdown_done = threading.Event()

    def shutdown() -> None:
        """Ferme vraiment l'application (menu « Quitter » ou test)."""
        if shutdown_done.is_set():
            return
        shutdown_done.set()
        _quit_requested.set()
        try:
            window.destroy()
        except Exception as exc:
            logger.debug("Fermeture de la fenêtre impossible : %s", exc)

    controller = _TrayController(window, shutdown) if tray else None

    def on_closing() -> bool:
        """Fermer la fenêtre = la cacher, sauf demande de sortie explicite."""
        if _quit_requested.is_set() or controller is None or not controller.ready:
            return True
        try:
            window.hide()
        except Exception as exc:
            logger.debug("Mise en arrière-plan impossible : %s", exc)
            return True
        controller.notify_hidden()
        return False

    window.events.closing += on_closing

    autoclose = os.environ.get("MACGUARD_AUTOCLOSE_SECONDS")
    if autoclose:
        try:
            delay = max(1.0, float(autoclose))
        except ValueError:
            delay = 5.0
        threading.Timer(delay, shutdown).start()

    icon = _static_dir() / "icon.ico"

    def after_start() -> None:
        if controller is not None:
            controller.start()

    if tray:
        threading.Thread(
            target=_watch_show_requests,
            args=(window, home),
            name="macguard-show-watch",
            daemon=True,
        ).start()

    try:
        webview.start(
            func=after_start,
            private_mode=False,
            storage_path=str(home / "data" / "webview2"),
            icon=str(icon) if icon.is_file() else None,
        )
    finally:
        if controller is not None:
            controller.stop()


def _edge_paths() -> list[Path]:
    roots = [
        os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)"),
        os.environ.get("PROGRAMFILES", r"C:\Program Files"),
        os.environ.get("LOCALAPPDATA", ""),
    ]
    candidates: list[Path] = []
    for root in roots:
        if not root:
            continue
        candidates.append(Path(root) / "Microsoft" / "Edge" / "Application" / "msedge.exe")
        candidates.append(
            Path(root) / "Microsoft" / "EdgeWebView" / "Application" / "msedge.exe"
        )
    return [path for path in candidates if path.is_file()]


def _open_edge_app(url: str, home: Path) -> bool:
    """Repli sans dépendance : fenêtre Edge dédiée (sans barre d'adresse)."""
    for exe in _edge_paths():
        try:
            profile = home / "data" / "browser"
            profile.mkdir(parents=True, exist_ok=True)
            process = subprocess.Popen(
                [
                    str(exe),
                    f"--app={url}",
                    f"--user-data-dir={profile}",
                    "--no-first-run",
                    "--no-default-browser-check",
                    "--disable-background-mode",
                    "--window-size=1280,860",
                ]
            )
            process.wait()
            return True
        except OSError:
            continue
    return False


def _open_window(url: str, home: Path, *, tray: bool = True) -> None:
    try:
        _open_native_window(url, home, tray=tray)
        return
    except Exception as exc:  # WebView2 absent/indisponible
        logger.exception("Fenêtre native indisponible (%s) : repli sur Edge.", exc)

    if not _open_edge_app(url, home):
        webbrowser.open(url)
        _message(
            "MacGuard a démarré, mais aucune fenêtre dédiée n'a pu être ouverte.\n\n"
            f"L'interface est accessible à l'adresse :\n{url}\n\n"
            "Fermez cette boîte de dialogue pour arrêter MacGuard.",
        )


# ------------------------------------------------------------------ démarrage


def _seed_missing_files(home: Path) -> None:
    """Crée un ``.env`` minimal si l'utilisateur a déplacé l'exécutable seul."""
    env_file = home / ".env"
    if env_file.is_file():
        return
    env_file.write_text(
        "# MacGuard — configuration minimale.\n"
        "# Renseignez les deux mots de passe, puis relancez MacGuard.\n"
        "ROUTER_URL=http://192.168.100.1\n"
        "ROUTER_USERNAME=telecomadmin\n"
        "ROUTER_PASSWORD=\n"
        "WEB_HOST=0.0.0.0\n"
        "WEB_PORT=8080\n"
        "WEB_PASSWORD=\n"
        "MAX_DEVICES=10\n"
        "POLL_INTERVAL=15\n"
        "DISCOVERY_WINDOW=90\n",
        encoding="utf-8",
    )


def main(argv: list[str] | None = None) -> int:
    home = app_home()
    os.environ["MACGUARD_HOME"] = str(home)
    _setup_logging(home)
    _seed_missing_files(home)

    # Interface nette sur les écrans à mise à l'échelle (125 %, 150 %…).
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(1)
    except Exception:
        pass

    try:
        from .config import Config
        from .db import Database
        from .lock import SessionLock
        from .monitor import Monitor
        from .oui import OuiLookup
        from .router import RouterClient
        from .service import MacGuardService
        from .web import create_server
    except Exception as exc:  # pragma: no cover - installation incomplète
        logger.exception("Imports impossibles")
        _message(f"MacGuard ne peut pas démarrer :\n\n{exc}", error=True)
        return 1

    try:
        config = Config.load()
    except Exception as exc:  # pragma: no cover
        logger.exception("Configuration illisible")
        _message(f"Configuration illisible :\n\n{exc}", error=True)
        return 1

    url = server_url(config)

    # Déjà lancé : on ouvre simplement une nouvelle fenêtre sur l'existant.
    # Déjà lancé : on réaffiche la fenêtre existante (cachée près de
    # l'horloge) au lieu d'ouvrir un deuxième navigateur.
    if _is_macguard_running(url):
        logger.info("MacGuard déjà démarré : réaffichage de la fenêtre (%s)", url)
        if _request_show(home):
            return 0
        logger.info("Instance existante sans fenêtre joignable : nouvelle fenêtre.")
        _open_window(url, home, tray=False)
        return 0

    host = (config.web_host or "").strip()
    probe_host = "127.0.0.1" if host in ("", "0.0.0.0", "::") else host
    if _probe_port(probe_host, config.web_port):
        _message(
            "Le port "
            f"{config.web_port} est déjà utilisé par un autre programme.\n\n"
            "Fermez ce programme ou changez WEB_PORT dans le fichier .env.",
            error=True,
        )
        return 1

    problems = config.validate()
    if problems:
        _message(
            "La configuration de MacGuard est incomplète :\n\n- "
            + "\n- ".join(problems)
            + f"\n\nFichier à compléter :\n{home / '.env'}",
            error=True,
        )
        return 1

    lock = SessionLock(config.db_path.parent / "router.lock")
    if not lock.acquire():
        _message(
            "MacGuard est déjà en cours d'exécution.\n\n"
            "Fermez l'autre fenêtre MacGuard, puis réessayez.",
            error=True,
        )
        return 1

    database = None
    service = None
    monitor = None
    server = None
    http_started = False
    try:
        database = Database(config.db_path)
        client = RouterClient(
            config.router_url,
            config.router_username,
            config.router_password,
            traffic_stats_url=config.traffic_stats_url,
        )
        oui = OuiLookup(config.oui_cache_path, config.oui_online_fetch)
        service = MacGuardService(config, client, database, oui)

        # Le routeur peut être momentanément injoignable : l'interface doit
        # quand même s'ouvrir, la surveillance réessaiera toute seule.
        try:
            service.restore_discovery_if_needed()
        except Exception as exc:
            logger.warning("Restauration de la découverte impossible : %s", exc)

        monitor = Monitor(service, database, config.poll_interval)
        monitor.start()

        server = create_server(config, service, database, monitor)
        threading.Thread(
            target=server.serve_forever,
            name="macguard-http",
            daemon=True,
        ).start()
        http_started = True
        logger.info("MacGuard démarré : %s (données : %s)", url, home)

        _open_window(url, home)
        return 0
    except OSError as exc:
        logger.exception("Démarrage du serveur impossible")
        _message(
            "Impossible d'ouvrir l'interface MacGuard :\n\n"
            f"{exc}\n\nVérifiez que le port {config.web_port} est libre.",
            error=True,
        )
        return 1
    except Exception as exc:  # pragma: no cover - erreur inattendue
        logger.exception("Erreur au démarrage")
        _message(f"MacGuard n'a pas pu démarrer :\n\n{exc}", error=True)
        return 1
    finally:
        if monitor is not None:
            monitor.stop()
        if server is not None and http_started:
            server.shutdown()
            server.server_close()
        if service is not None:
            # On referme la session du routeur, mais sans suspendre la
            # surveillance : sinon chaque fermeture de l'application laisserait
            # MacGuard « déconnecté » au prochain démarrage, sans surveillance
            # ni application des fins d'accès. ``logout_router`` sert à la
            # déconnexion volontaire depuis l'interface.
            try:
                if service.discovery_active:
                    service.stop_discovery()
            except Exception as exc:
                logger.debug("Fermeture de la découverte impossible : %s", exc)
            try:
                service.client.logout()
            except Exception as exc:
                logger.debug("Déconnexion du routeur impossible : %s", exc)
        if database is not None:
            database.close()
        lock.release()
        logger.info("MacGuard arrêté.")


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
