#!/usr/bin/env python3
"""Point d'entrée pratique : ``python run.py <commande>``.

Permet de lancer MacGuard sans installer le paquet :
    python run.py doctor
    python run.py web
"""

import sys
from pathlib import Path

# Windows console (cp1252) can't print some Unicode symbols used in messages.
if sys.platform == "win32":
    for _stream in (sys.stdout, sys.stderr):
        try:
            _stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

sys.path.insert(0, str(Path(__file__).resolve().parent))

from macguard.cli import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())
