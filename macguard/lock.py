"""Verrou d'exclusivité pour la session d'administration du routeur.

Le routeur n'accepte qu'un nombre limité de sessions d'administration et une
nouvelle connexion chasse les précédentes. MacGuard ne doit donc talking qu'au
routeur depuis **un seul processus** à la fois.

Ce module fournit un verrou basé sur le système de fichiers, libéré
automatiquement si le processus s'arrête (crash compris).
"""

from __future__ import annotations

import os
from pathlib import Path

try:  # Windows
    import msvcrt

    def _lock(fd: int) -> bool:
        try:
            msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
            return True
        except OSError:
            return False

    def _unlock(fd: int) -> None:
        try:
            msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)
        except OSError:
            pass

except ImportError:  # POSIX
    import fcntl

    def _lock(fd: int) -> bool:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return True
        except OSError:
            return False

    def _unlock(fd: int) -> None:
        try:
            fcntl.flock(fd, fcntl.LOCK_UN)
        except OSError:
            pass


class SessionLock:
    """Verrou exclusif, Cross-plateforme, libéré à la fermeture du processus."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self._fd: int | None = None

    def acquire(self) -> bool:
        """Tente de prendre le verrou. Retourne False s'il est déjà pris."""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(str(self.path), os.O_RDWR | os.O_CREAT, 0o600)
        if not _lock(fd):
            os.close(fd)
            return False
        os.ftruncate(fd, 0)
        os.write(fd, f"{os.getpid()}\n".encode())
        os.fsync(fd)
        self._fd = fd
        return True

    def release(self) -> None:
        if self._fd is None:
            return
        _unlock(self._fd)
        try:
            os.close(self._fd)
        except OSError:
            pass
        self._fd = None

    @property
    def held(self) -> bool:
        return self._fd is not None

    def __enter__(self) -> "SessionLock":
        self.acquire()
        return self

    def __exit__(self, *_: object) -> None:
        self.release()


class LockBusyError(RuntimeError):
    """Un autre processus MacGuard utilise déjà la session du routeur."""

    def __init__(self, path: Path) -> None:
        self.path = path
        super().__init__(
            "Un autre processus MacGuard utilise déjà la session du routeur.\n"
            "  Le routeur n'accepte qu'une seule session d'administration à la fois :\n"
            "  arrêtez le serveur web (Ctrl+C) avant d'utiliser la CLI, "
            "ou utilisez l'interface web."
        )
