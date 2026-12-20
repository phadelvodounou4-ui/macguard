"""Exceptions du client routeur."""

from __future__ import annotations


class RouterError(Exception):
    """Erreur générique liée au routeur."""


class RouterConnectionError(RouterError):
    """Le routeur est injoignable (réseau down, IP changée, pare-feu...)."""


class RouterAuthError(RouterError):
    """Identifiants invalides ou session expirée."""


class RouterSessionError(RouterError):
    """La session HTTP a expiré alors qu'une opération était en cours."""


class RouterParseError(RouterError):
    """La réponse du routeur n'a pas le format attendu (firmware inconnu)."""


class LimitReachedError(RouterError):
    """La limite d'appareils autorisés est atteinte."""
