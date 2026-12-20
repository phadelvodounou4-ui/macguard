#!/usr/bin/env python3
"""Installe l'application MacGuard sur le Bureau et dans le menu Démarrer.

Crée :
  * un raccourci « MacGuard » sur le Bureau (icône dédiée) ;
  * un raccourci dans le menu Démarrer (retrouvable par « MacGuard ») ;
  * éventuellement, une entrée dans le dossier « Démarrage » pour que le
    serveur web soit disponible dès l'allumage du PC.

Usage :
    python tools/install_desktop.py            # installation
    python tools/install_desktop.py --remove   # désinstallation
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ICON = ROOT / "macguard" / "web" / "static" / "icon.ico"
LAUNCHER = ROOT / "tools" / "launch_app.py"
APP_NAME = "MacGuard"


def _shell() -> "object":
    """Instance COM de WScript.Shell (pour créer des raccourcis .lnk)."""
    import win32com.client  # type: ignore  # noqa: F401  (optionnel)

    return win32com.client.Dispatch("WScript.Shell")


def _create_shortcut_with_powershell(link: Path, target: str, args: str,
                                     icon: str, description: str) -> None:
    """Crée un raccourci Windows via PowerShell (aucun module Python requis)."""
    script = f"""
$ws = New-Object -ComObject WScript.Shell
$s = $ws.CreateShortcut('{link}')
$s.TargetPath = '{target}'
$s.Arguments = '{args}'
$s.WorkingDirectory = '{ROOT}'
$s.IconLocation = '{icon}'
$s.Description = '{description}'
$s.Save()
"""
    subprocess.run(
        ["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
        check=True,
        capture_output=True,
        text=True,
    )


def pythonw_path() -> str:
    """Chemin de l'interpréteur Python sans console."""
    candidate = Path(sys.executable).with_name("pythonw.exe")
    if candidate.is_file():
        return str(candidate)
    return sys.executable


def install() -> int:
    desktop = Path(os.path.expandvars(r"%USERPROFILE%\Desktop"))
    start_menu = Path(os.path.expandvars(r"%APPDATA%\Microsoft\Windows\Start Menu\Programs"))
    startup = Path(os.path.expandvars(r"%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"))

    if not ICON.is_file():
        print(f"✗ Icône absente : {ICON}")
        print("  Lancez d'abord : python tools/make_icons.py")
        return 1

    target = pythonw_path()
    arguments = f'"{LAUNCHER}"'

    shortcuts = [
        (desktop / f"{APP_NAME}.lnk", "Bureau"),
        (start_menu / f"{APP_NAME}.lnk", "menu Démarrer"),
    ]
    for link, label in shortcuts:
        link.parent.mkdir(parents=True, exist_ok=True)
        _create_shortcut_with_powershell(
            link, target, arguments, str(ICON), "MacGuard — filtrage MAC du routeur"
        )
        print(f"  ✓ {label} : {link}")

    # Démarrage automatique du serveur (facultatif, demandé par --startup).
    if "--startup" in sys.argv:
        startup.mkdir(parents=True, exist_ok=True)
        link = startup / f"{APP_NAME}-serveur.lnk"
        _create_shortcut_with_powershell(
            link, target, arguments, str(ICON),
            "MacGuard — serveur web (démarrage automatique)",
        )
        print(f"  ✓ démarrage automatique : {link}")

    print(f"\n✓ {APP_NAME} est installé. Lancez-le depuis le Bureau.")
    print("  La fenêtre s'ouvre en mode application (sans barre de navigateur).")
    return 0


def remove() -> int:
    desktop = Path(os.path.expandvars(r"%USERPROFILE%\Desktop"))
    start_menu = Path(os.path.expandvars(r"%APPDATA%\Microsoft\Windows\Start Menu\Programs"))
    startup = Path(os.path.expandvars(r"%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"))

    removed = 0
    for link in (desktop / f"{APP_NAME}.lnk",
                 start_menu / f"{APP_NAME}.lnk",
                 startup / f"{APP_NAME}-serveur.lnk"):
        if link.is_file():
            link.unlink()
            print(f"  ✓ supprimé : {link}")
            removed += 1
    if not removed:
        print("  Aucun raccourci MacGuard trouvé.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Installation de MacGuard sur le Bureau.")
    parser.add_argument("--remove", action="store_true", help="Supprime les raccourcis.")
    parser.add_argument("--startup", action="store_true",
                        help="Démarre le serveur automatiquement à l'allumage du PC.")
    args = parser.parse_args()

    if args.remove:
        return remove()
    return install()


if __name__ == "__main__":
    raise SystemExit(main())
