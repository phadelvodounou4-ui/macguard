#!/usr/bin/env python3
"""Lanceur de l'application MacGuard pour Windows (raccourci Bureau / menu Démarrer).

Responsabilités :
  1. vérifier si le serveur web tourne déjà ; sinon le lancer en arrière-plan ;
  2. attendre qu'il réponde ;
  3. ouvrir MacGuard dans une fenêtre de navigateur « en mode application »
     (sans barre d'adresse ni onglets), comme un vrai logiciel.

Usage :
    pythonw.exe tools/launch_app.py
"""

from __future__ import annotations

import os
import shutil
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HOST = "127.0.0.1"
PORT = 8080
URL = f"http://{HOST}:{PORT}/"

# Navigateursnant en mode application, par ordre de préférence.
BROWSERS = (
    Path(os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)"))
    / "Microsoft/Edge/Application/msedge.exe",
    Path(os.environ.get("PROGRAMFILES", r"C:\Program Files"))
    / "Microsoft/Edge/Application/msedge.exe",
    Path(os.environ.get("LOCALAPPDATA", "")) / "Google/Chrome/Application/chrome.exe",
    Path(os.environ.get("PROGRAMFILES", r"C:\Program Files"))
    / "Google/Chrome/Application/chrome.exe",
)


def port_open() -> bool:
    """Vrai si le port HTTP répond."""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.6)
        return sock.connect_ex((HOST, PORT)) == 0


def server_answers() -> bool:
    """Vrai si le serveur répond correctement sur la page d'accueil."""
    try:
        with urllib.request.urlopen(URL, timeout=2) as response:
            return response.status == 200
    except (urllib.error.URLError, OSError):
        return False


def find_browser() -> Path | None:
    for candidate in BROWSERS:
        if candidate.is_file():
            return candidate
    for name in ("msedge", "chrome"):
        found = shutil.which(name)
        if found:
            return Path(found)
    return None


def start_server() -> None:
    """Démarre le serveur web dans une fenêtre cachée."""
    pythonw = Path(sys.executable).with_name("pythonw.exe")
    launcher = pythonw if pythonw.is_file() else Path(sys.executable)

    creationflags = 0
    if os.name == "nt":
        creationflags = subprocess.CREATE_NO_WINDOW | subprocess.DETACHED_PROCESS

    subprocess.Popen(
        [str(launcher), str(ROOT / "run.py"), "web"],
        cwd=str(ROOT),
        creationflags=creationflags,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def main() -> int:
    # 1. Serveur déjà en route ?
    if not server_answers():
        print("Démarrage du serveur MacGuard…")
        start_server()
        for _ in range(40):  # jusqu'à 20 secondes
            time.sleep(0.5)
            if server_answers():
                break
        else:
            print("Le serveur n'a pas démarré. Lancez : python run.py web")
            return 1

    # 2. Ouverture en mode application.
    browser = find_browser()
    if browser is None:
        # Repli : ouverture dans le navigateur par défaut.
        webbrowser_target = URL
        try:
            import webbrowser

            webbrowser.open(webbrowser_target)
        except Exception:
            print(f"Ouverture manuelle : {URL}")
        return 0

    # --app= ouvre une fenêtre dédiée, sans barre d'adresse ni onglets.
    # --window-size évite un démarrage en 1024x768 par défaut.
    subprocess.Popen([
        str(browser),
        f"--app={URL}",
        "--window-size=1280,900",
        "--no-first-run",
        "--no-default-browser-check",
    ])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
