"""Point d'entrée de l'application de bureau MacGuard.

Utilisé par PyInstaller pour produire ``MacGuard.exe`` :

    python build_pc.py

En développement :

    python run_desktop.py
"""

from __future__ import annotations

import sys
from pathlib import Path

# Windows : la console n'est pas toujours disponible (exécutable --windowed).
if sys.platform == "win32":
    for _stream in (sys.stdout, sys.stderr):
        try:
            if _stream is not None:
                _stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

sys.path.insert(0, str(Path(__file__).resolve().parent))

from macguard.desktop import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())
