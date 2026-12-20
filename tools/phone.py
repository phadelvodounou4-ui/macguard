#!/usr/bin/env python3
"""Assistant « téléphone » : connexion ADB sans fil et installation de MacGuard.

Aucune installation d'Android Studio n'est nécessaire : l'outil utilise
`platform-tools` (adb) embarqué dans `tools/android/`.

Procédure complète, testée sur un Galaxy A07 (Android 17) :

  1. Sur le téléphone :
     Paramètres › À propos du téléphone › toucher 7 fois « Numéro de build » ;
     Paramètres › Options pour les développeurs › Débogage sans fil → ON ;
     toucher « Associer un appareil à l'aide d'un code d'association »
     → noter l'IP:port et le code à 6 chiffres.

  2. Sur le PC :
     python tools/phone.py pair      # IP:port + code d'association
     python tools/phone.py connect   # IP:port de débogage (port différent !)
     python tools/phone.py open      # ouvre MacGuard dans le navigateur
     python tools/phone.py install   # installe le raccourci sur l'écran d'accueil

  3. Sur le téléphone, si `install` ne suffit pas :
     menu ⋮ → « Installer et créer un raccourci » → « Ajouter ».

Note : le raccourci pointe vers l'adresse du PC sur le réseau local
(http://<ip-pc>:8080/). Le serveur MacGuard doit donc écouter sur le réseau
(WEB_HOST=0.0.0.0). Dans ce mode, le mot de passe d'administration du routeur
n'est jamais affiché par l'interface (mesure de sécurité automatique).
"""

from __future__ import annotations

import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ADB_LOCAL = ROOT / "tools" / "android" / "adb.exe"
ADB_POSIX = ROOT / "tools" / "android" / "adb"
CHROME = "com.android.chrome/com.google.android.apps.chrome.Main"


def find_adb() -> str:
    """Localise l'exécutable adb."""
    for candidate in (ADB_LOCAL, ADB_POSIX):
        if candidate.is_file():
            return str(candidate)
    system = shutil.which("adb")
    if system:
        return system
    print(
        "✗ adb introuvable.\n"
        "  Téléchargez platform-tools :\n"
        "  https://developer.android.com/tools/releases/platform-tools\n"
        "  et décompressez-le dans tools/android/.",
        file=sys.stderr,
    )
    raise SystemExit(1)


def adb(*args: str, capture: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(
        [find_adb(), *args],
        capture_output=capture,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=60,
    )


def cmd_pair() -> int:
    """Associe le téléphone (débogage sans fil)."""
    address = input("IP:port d'association (ex. 192.168.100.14:42777) : ").strip()
    if not address:
        print("✗ Adresse vide.")
        return 1
    code = input("Code d'association à 6 chiffres : ").strip()
    if not code:
        print("✗ Code vide.")
        return 1

    result = subprocess.run(
        [find_adb(), "pair", address],
        input=code + "\n",
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=40,
    )
    print((result.stdout or "").strip())
    if result.returncode != 0:
        print((result.stderr or "").strip(), file=sys.stderr)
        print("✗ Association échouée (code expiré ou mauvaise adresse).", file=sys.stderr)
        return result.returncode
    print("✓ Téléphone associé. Étape suivante : connect (port de débogage).")
    return 0


def cmd_connect() -> int:
    """Connecte adb au téléphone en Wi-Fi (port de débogage)."""
    address = input("IP:port de débogage (ex. 192.168.100.14:33157) : ").strip()
    if not address:
        print("✗ Adresse vide.")
        return 1
    print((adb("connect", address).stdout or "").strip())
    # En Wi-Fi, adb découvre aussi le téléphone via mDNS : on tente les deux.
    print("\nDécouverte mDNS :")
    print((adb("mdns", "services").stdout or "").strip())
    print("\nAppareils connectés :")
    print((adb("devices", "-l").stdout or "").strip())
    return 0


def cmd_open(url: str = "") -> int:
    """Ouvre MacGuard dans le navigateur du téléphone."""
    if not url:
        url = input("URL à ouvrir (ex. http://192.168.100.9:8080/) : ").strip()
    adb("shell", "am", "start", "-n", CHROME, "-a", "android.intent.action.VIEW", "-d", url)
    print(f"✓ {url} ouvert sur le téléphone.")
    return 0


def cmd_install() -> int:
    """Instale le raccourci MacGuard sur l'écran d'accueil du téléphone.

    Automatise le parcours Chrome : menu ⋮ → « Installer et créer un
    raccourci » → « Ajouter ». Les coordonnées sont lues sur des captures
    d'écran (le bouton d'installation se trouve en bas du menu, hors écran).
    """
    url = input("URL de MacGuard (ex. http://192.168.100.9:8080/) : ").strip()
    if not url:
        print("✗ URL vide.")
        return 1

    print("→ ouverture de MacGuard dans Chrome…")
    adb("shell", "am", "force-stop", "com.android.chrome")
    time.sleep(2)
    adb("shell", "am", "start", "-n", CHROME, "-a", "android.intent.action.VIEW", "-d", url)
    time.sleep(8)

    print("→ ouverture du menu ⋮…")
    adb("shell", "input", "tap", "675", "117")
    time.sleep(4)

    print("→ défilement du menu (flick)…")
    adb("shell", "input", "swipe", "460", "1350", "460", "1180", "120")
    time.sleep(3)

    shot = ROOT / "data" / "phone_menu.png"
    shot.parent.mkdir(parents=True, exist_ok=True)
    adb("shell", "screencap", "-p", "/sdcard/macguard_menu.png")
    adb("pull", "/sdcard/macguard_menu.png", str(shot))
    adb("shell", "rm", "-f", "/sdcard/macguard_menu.png")
    print(f"  capture du menu : {shot}")
    print("  → touchez « Installer et créer un raccourci », puis « Ajouter ».")
    print("  (ou relancez la commande pour une nouvelle capture.)")
    return 0


def cmd_status() -> int:
    """Liste les appareils connectés."""
    print((adb("devices", "-l").stdout or "").strip())
    return 0


def main() -> int:
    commands = {
        "pair": cmd_pair,
        "connect": cmd_connect,
        "open": cmd_open,
        "install": cmd_install,
        "status": cmd_status,
    }
    if len(sys.argv) < 2 or sys.argv[1] not in commands:
        print(__doc__)
        return 1
    return commands[sys.argv[1]]()


if __name__ == "__main__":
    raise SystemExit(main())
