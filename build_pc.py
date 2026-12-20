"""Construit l'application de bureau MacGuard (``MacGuard.exe``).

Utilisation :

    python build_pc.py

Le résultat se trouve dans ``dist/MacGuard/`` : double-cliquez sur
``MacGuard.exe``. Le script conserve ``.env`` et ``data/`` lors des mises à
jour, afin de ne jamais écraser la base ni les mots de passe.
"""

from __future__ import annotations

import shutil
import sqlite3
import subprocess
import sys
from pathlib import Path

if sys.platform == "win32":
    for _stream in (sys.stdout, sys.stderr):
        try:
            _stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / "macguard" / "web" / "static"
STAGE = ROOT / "build" / "pc-dist"
TARGET = ROOT / "dist" / "MacGuard"
WORK = ROOT / "build" / "pc-work"
SPEC = ROOT / "build" / "pc-spec"
APP_NAME = "MacGuard"
PRESERVE = {".env", "data"}


def _version_file() -> Path:
    SPEC.mkdir(parents=True, exist_ok=True)
    path = SPEC / "version_info.txt"
    path.write_text(
        """VSVersionInfo(
  ffi=FixedFileInfo(
    filevers=(1, 4, 0, 0),
    prodvers=(1, 4, 0, 0),
    mask=0x3f,
    flags=0x0,
    OS=0x40004,
    fileType=0x1,
    subtype=0x0,
    date=(0, 0),
  ),
  kids=[
    StringFileInfo([
      StringTable(
        '040C04B0',
        [
          StringStruct('CompanyName', 'MacGuard'),
          StringStruct('FileDescription', 'MacGuard — filtrage MAC du routeur'),
          StringStruct('FileVersion', '1.4.0'),
          StringStruct('InternalName', 'MacGuard'),
          StringStruct('OriginalFilename', 'MacGuard.exe'),
          StringStruct('ProductName', 'MacGuard'),
          StringStruct('ProductVersion', '1.4.0'),
        ],
      )
    ]),
    VarFileInfo([VarStruct('Translation', [1036, 1200])]),
  ],
)
""",
        encoding="utf-8",
    )
    return path


def build() -> None:
    WORK.mkdir(parents=True, exist_ok=True)
    SPEC.mkdir(parents=True, exist_ok=True)
    command = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--windowed",
        "--name",
        APP_NAME,
        "--icon",
        str(STATIC / "icon.ico"),
        "--distpath",
        str(STAGE),
        "--workpath",
        str(WORK),
        "--specpath",
        str(SPEC),
        "--add-data",
        f"{STATIC};macguard/web/static",
        "--collect-data",
        "macguard.web",
        "--hidden-import",
        "webview.platforms.edgechromium",
        "--hidden-import",
        "webview.platforms.winforms",
        "--hidden-import",
        "clr_loader",
        "--hidden-import",
        "pythonnet",
        "--version-file",
        str(_version_file()),
        str(ROOT / "run_desktop.py"),
    ]
    print("Construction de l'exécutable…")
    subprocess.run(command, cwd=ROOT, check=True)


def _copy_database(source: Path, destination: Path) -> None:
    """Copie la base même si le serveur existant l'utilise (WAL)."""
    source_conn = sqlite3.connect(str(source), timeout=10)
    try:
        destination.parent.mkdir(parents=True, exist_ok=True)
        target_conn = sqlite3.connect(str(destination))
        try:
            source_conn.backup(target_conn)
        finally:
            target_conn.close()
    finally:
        source_conn.close()


def sync_files() -> None:
    source = STAGE / APP_NAME
    if not (source / f"{APP_NAME}.exe").is_file():
        raise SystemExit(f"Exécutable introuvable : {source / (APP_NAME + '.exe')}")

    TARGET.mkdir(parents=True, exist_ok=True)
    # Mise à jour : on remplace le programme, jamais les données utilisateur.
    for entry in TARGET.iterdir():
        if entry.name in PRESERVE:
            continue
        if entry.is_dir():
            shutil.rmtree(entry)
        else:
            entry.unlink()

    for entry in source.iterdir():
        destination = TARGET / entry.name
        if entry.is_dir():
            shutil.copytree(entry, destination, dirs_exist_ok=True)
        else:
            shutil.copy2(entry, destination)

    # Configuration : on part de celle du projet au premier lancement.
    env_target = TARGET / ".env"
    env_source = ROOT / ".env"
    if not env_target.exists() and env_source.is_file():
        shutil.copy2(env_source, env_target)

    # Base existante : copie fidèle au premier lancement seulement.
    data_dir = TARGET / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    db_target = data_dir / "macguard.db"
    db_source = ROOT / "data" / "macguard.db"
    if not db_target.exists() and db_source.is_file():
        print("Copie de la base existante…")
        _copy_database(db_source, db_target)
    oui_source = ROOT / "data" / "oui.csv"
    if not (data_dir / "oui.csv").exists() and oui_source.is_file():
        shutil.copy2(oui_source, data_dir / "oui.csv")

    (TARGET / "LIRE-MOI.txt").write_text(
        "MacGuard — application de bureau\n"
        "================================\n\n"
        "Double-cliquez sur MacGuard.exe pour démarrer.\n\n"
        "Le dossier « data » contient la base (appareils, historique) et les\n"
        "journaux. Le fichier « .env » contient la configuration (routeur et\n"
        "mot de passe de l'interface) : gardez-le confidentiel.\n\n"
        "Pour déplacer l'application sur un autre PC, copiez tout le dossier\n"
        "« MacGuard » (les données suivent). Le PC doit être sur le même\n"
        "réseau Wi-Fi que le routeur.\n",
        encoding="utf-8",
    )

    print()
    print(f"Application prête : {TARGET / (APP_NAME + '.exe')}")
    print(f"   Données : {data_dir}")
    print(f"   Configuration : {env_target}")


def make_shortcut() -> None:
    exe = TARGET / f"{APP_NAME}.exe"
    if not exe.is_file():
        return
    # Même nom que l'ancien raccourci : l'utilisateur le retrouve au même endroit.
    script = f"""
$desktop = [Environment]::GetFolderPath('Desktop')
$link = Join-Path $desktop 'MacGuard - filtrage MAC.lnk'
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($link)
$shortcut.TargetPath = '{exe}'
$shortcut.WorkingDirectory = '{TARGET}'
$shortcut.IconLocation = '{exe},0'
$shortcut.Description = 'MacGuard — filtrage MAC du routeur'
$shortcut.Save()
Write-Output $link
"""
    try:
        result = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
            capture_output=True,
            text=True,
            timeout=60,
        )
        link = result.stdout.strip()
        if link:
            print(f"   Raccourci : {link}")
    except Exception as exc:  # pragma: no cover - confort
        print(f"   (raccourci non créé : {exc})")


def main() -> int:
    if not (ROOT / ".env").is_file():
        print("Attention : fichier .env absent, l'application demandera la configuration.")
    build()
    sync_files()
    make_shortcut()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
