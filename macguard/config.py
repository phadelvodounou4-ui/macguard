"""Chargement de la configuration depuis le fichier ``.env``.

Aucune dépendance externe : le format ``.env`` supporté est volontairement
minimaliste (``CLE=valeur``, ``#`` pour les commentaires, guillemets optionnels).
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

# Racine du projet (dossier contenant le dossier `macguard/`).
PROJECT_ROOT = Path(__file__).resolve().parent.parent


def app_home() -> Path:
    """Dossier de travail de l'application.

    En ligne de commande, c'est la racine du projet. L'application de bureau
    (exécutable) définit ``MACGUARD_HOME`` sur son propre dossier : le fichier
    ``.env``, la base et les journaux restent ainsi à côté de l'exécutable,
    même si le code est empaqueté dans un sous-dossier technique.
    """
    override = os.environ.get("MACGUARD_HOME")
    if override:
        try:
            return Path(override).expanduser().resolve()
        except OSError:  # pragma: no cover - chemin invalide
            pass
    return PROJECT_ROOT


def parse_env_file(path: Path) -> dict[str, str]:
    """Lit un fichier `.env` et retourne un dictionnaire clef/valeur."""
    values: dict[str, str] = {}
    if not path.is_file():
        return values

    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export "):].strip()
        if "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip()
        # On retire les guillemets englobants éventuels.
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        values[key] = value
    return values


def _as_bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on", "oui"}


def _as_int(value: str | None, default: int) -> int:
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        return default


@dataclass
class Config:
    """Configuration effective de l'outil."""

    router_url: str = "http://192.168.100.1"
    router_username: str = "telecomadmin"
    router_password: str = ""

    # Par défaut : uniquement ce PC. Pour joindre l'interface depuis le téléphone,
    # mettre WEB_HOST=0.0.0.0 dans .env (voir README, section Sécurité).
    web_host: str = "127.0.0.1"
    web_port: int = 8080
    web_password: str = ""
    web_session_hours: int = 12

    # Drapeaux de détection au démarrage
    check_pc_server_at_startup: bool = True

    max_devices: int = 10
    poll_interval: int = 15
    discovery_window: int = 90

    # URL (chemin) de la source des compteurs de trafic réseau par appareil.
    # Vide = source par défaut du client routeur (page de statistiques).
    traffic_stats_url: str = ""

    # Interface réseau utilisée pour l'interception locale du trafic (sniffing).
    capture_interface: str = "any"

    db_path: Path = field(default_factory=lambda: app_home() / "data" / "macguard.db")
    oui_cache_path: Path = field(default_factory=lambda: app_home() / "data" / "oui.csv")
    oui_online_fetch: bool = True

    source_path: Path | None = None

    @classmethod
    def load(cls, env_file: Path | None = None) -> "Config":
        """Construit la configuration.

        Les variables d'environnement réelles ont la priorité sur le fichier
        `.env`, ce qui permet de surcharger ponctuellement (utile en CI).
        """
        env_file = env_file or app_home() / ".env"
        file_values = parse_env_file(env_file)

        def get(key: str, default: str | None = None) -> str | None:
            if key in os.environ:
                return os.environ[key]
            return file_values.get(key, default)

        def resolve_path(raw: str | None, default: Path) -> Path:
            if not raw:
                return default
            path = Path(raw).expanduser()
            return path if path.is_absolute() else (app_home() / path)

        return cls(
            router_url=(get("ROUTER_URL") or "http://192.168.100.1").rstrip("/"),
            router_username=get("ROUTER_USERNAME") or "telecomadmin",
            router_password=get("ROUTER_PASSWORD") or "",
            web_host=get("WEB_HOST") or "127.0.0.1",
            web_port=_as_int(get("WEB_PORT"), 8080),
            web_password=get("WEB_PASSWORD") or "",
            web_session_hours=_as_int(get("WEB_SESSION_HOURS"), 12),
            max_devices=_as_int(get("MAX_DEVICES"), 10),
            poll_interval=_as_int(get("POLL_INTERVAL"), 15),
            discovery_window=_as_int(get("DISCOVERY_WINDOW"), 90),
            traffic_stats_url=get("TRAFFIC_STATS_URL") or "",
            capture_interface=get("CAPTURE_INTERFACE") or "any",
            db_path=resolve_path(get("DB_PATH"), app_home() / "data" / "macguard.db"),
            oui_cache_path=resolve_path(
                get("OUI_CACHE_PATH"), app_home() / "data" / "oui.csv"
            ),
            oui_online_fetch=_as_bool(get("OUI_ONLINE_FETCH"), True),
            source_path=env_file if env_file.is_file() else None,
        )

    @property
    def is_loopback_only(self) -> bool:
        """Vrai si le serveur n'est joignable que depuis ce PC.

        Dans ce cas, l'affichage du mot de passe d'administration du routeur
        est autorisé : personne d'autre sur le réseau ne peut lire l'écran.
        Dès que le serveur écoute sur le réseau local, ce mot de passe n'est
        plus jamais exposé.
        """
        return self.web_host.strip().lower() in {"127.0.0.1", "localhost", "::1"}

    @property
    def is_network_exposed(self) -> bool:
        """Vrai si l'interface est joignable depuis le réseau local (HTTP non chiffré)."""
        return not self.is_loopback_only

    def validate(self) -> list[str]:
        """Retourne la liste des problèmes bloquants (vide si tout est bon)."""
        problems: list[str] = []
        if not self.router_password:
            problems.append(
                "ROUTER_PASSWORD absent. Copiez .env.example vers .env et renseignez "
                "le mot de passe du routeur."
            )
        if not self.web_password:
            problems.append(
                "WEB_PASSWORD absent : l'interface web doit être protégée par un mot "
                "de passe. Copiez .env.example vers .env."
            )
        if self.max_devices < 1:
            problems.append("MAX_DEVICES doit être >= 1.")
        if self.poll_interval < 5:
            problems.append("POLL_INTERVAL doit être >= 5 secondes (politesse envers le routeur).")
        return problems
