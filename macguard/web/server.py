"""Serveur web local : interface d'administration de MacGuard.

Sécurité :

* écoute par défaut sur ``127.0.0.1`` (ce PC) ; ``WEB_HOST=0.0.0.0`` ouvre le réseau local ;
* clients publics toujours refusés (seuls PC et réseaux privés sont acceptés) ;
* mot de passe obligatoire, comparaison à temps constant ;
* session par cookie ``HttpOnly`` + ``SameSite=Strict`` ;
* en-têtes de sécurité sur toutes les réponses ;
* aucune requête CORS : l'interface ne peut être pilotée que depuis la page
  servie par le serveur lui-même.
"""

from __future__ import annotations

import hmac
import ipaddress
import json
import logging
import re
import secrets
import threading
import time
from http import HTTPStatus
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlparse

from ..config import Config
from ..db import STATUS_PENDING, Database
from ..monitor import Monitor
from ..router import LimitReachedError, RouterError
from ..service import MacGuardService

logger = logging.getLogger(__name__)

STATIC_DIR = Path(__file__).parent / "static"
# Build de l'interface React (Vite) : dossier copié dans static/app.
APP_DIR = STATIC_DIR / "app"
COOKIE_NAME = "mg_session"

# Origines de l'application Android (Capacitor) autorisées à appeler l'API.
# L'application native s'authentifie par jeton (en-tête Authorization) et non
# par cookie : ces origines n'obtiennent donc jamais les cookies de session.
APP_ORIGINS = frozenset({
    "https://localhost",
    "http://localhost",
    "capacitor://localhost",
})

# Taille maximale acceptée pour un corps JSON (anti-DoS mémoire).
MAX_BODY_BYTES = 64 * 1024

# Cache d'état partagé entre les threads HTTP : évite de marteler le routeur
# quand plusieurs onglets/clients interrogent /api/state simultanément.
# Le cache est invalidé après chaque POST (donc après chaque action).
_STATE_CACHE_LOCK = threading.RLock()
_STATE_CACHE: dict[str, Any] = {"data": None, "at": 0.0}
_STATE_TTL_SECONDS = 2.0


def _invalidate_state_cache() -> None:
    with _STATE_CACHE_LOCK:
        _STATE_CACHE["data"] = None
        _STATE_CACHE["at"] = 0.0

# En-têtes ajoutés à toutes les réponses.
SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": (
        "default-src 'self'; img-src 'self' data:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; "
        "script-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'"
    ),
}



def is_loopback_client(address: str) -> bool:
    """Vrai si la requête provient réellement de ce PC (boucle locale)."""
    try:
        ip = ipaddress.ip_address(address.split("%", 1)[0])
    except ValueError:
        return False
    mapped = getattr(ip, "ipv4_mapped", None)
    if mapped is not None:
        ip = mapped
    return ip.is_loopback


def is_local_client(address: str) -> bool:
    """Vrai si ``address`` est une adresse du PC ou du réseau local.

    Autorisées : boucle locale, réseaux privés (10/8, 172.16/12, 192.168/16,
    fc00::/7) et lien local. Toute adresse publique est refusée, même si le
    serveur écoute sur toutes les interfaces (ex. PC branché directement à
    Internet, partage de connexion mal configuré).
    """
    try:
        ip = ipaddress.ip_address(address.split("%", 1)[0])
    except ValueError:
        return False
    mapped = getattr(ip, "ipv4_mapped", None)
    if mapped is not None:  # ::ffff:192.168.1.5
        ip = mapped
    return ip.is_loopback or ip.is_private or ip.is_link_local


# Hôte simple (nom DNS) autorisé pour l'en-tête Host (anti-DNS-rebinding).
_SIMPLE_HOSTNAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")


def _extract_host_only(host: str) -> str:
    """Extrait le nom d'hôte d'un en-tête ``Host`` (sans port ni ``[...]``)."""
    host = (host or "").strip()
    if host.startswith("["):
        end = host.find("]")
        if end >= 0:
            return host[: end + 1]
    if host.count(":") >= 1:
        host = host.split(":", 1)[0]
    return host


def is_allowed_host(host: str) -> bool:
    """Vrai si le ``Host`` d'une requête est acceptable.

    Une valeur vide (ou absente) est tolérée : les clients qui n'envoient
    pas d'en-tête ``Host`` (curl, clients de test) restent autorisés.
    Sinon le nom d'hôte doit être ``localhost``, une adresse loopback ou
    locale, ou un nom DNS simple.
    """
    host = (host or "").strip()
    if not host:
        return True
    if any(char in host for char in "/\\@ \t"):
        return False
    name = _extract_host_only(host)
    if not name or ".." in name:
        return False
    if name in ("localhost", "127.0.0.1", "::1", "[::1]"):
        return True
    try:
        ip = ipaddress.ip_address(name)
    except ValueError:
        pass
    else:
        return ip.is_loopback or ip.is_private or ip.is_link_local
    if _SIMPLE_HOSTNAME_RE.match(name):
        return True
    return False


MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".map": "application/json; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
    ".webmanifest": "application/manifest+json",
}


class SessionStore:
    """Sessions en mémoire (invalides au redémarrage du serveur)."""

    def __init__(self, ttl_hours: int = 12) -> None:
        self.ttl = ttl_hours * 3600
        self._sessions: dict[str, float] = {}
        self._lock = threading.Lock()

    def create(self) -> str:
        token = secrets.token_urlsafe(32)
        with self._lock:
            self._sessions[token] = time.time() + self.ttl
        return token

    def is_valid(self, token: str) -> bool:
        if not token:
            return False
        with self._lock:
            expiry = self._sessions.get(token)
            if expiry is None:
                return False
            if expiry < time.time():
                self._sessions.pop(token, None)
                return False
            return True

    def destroy(self, token: str) -> None:
        with self._lock:
            self._sessions.pop(token, None)


class LoginThrottle:
    """Limite les tentatives de connexion (anti bruteforce simple)."""

    def __init__(self, max_attempts: int = 8, window: int = 300) -> None:
        self.max_attempts = max_attempts
        self.window = window
        # Compteur par client (adresse IP) : un attaquant ne peut plus
        # verrouiller l'accès de tout le monde en épuisant un quota global.
        self._attempts: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def allow(self, key: str = "") -> bool:
        with self._lock:
            now = time.time()
            attempts = [
                t for t in self._attempts.get(key, []) if now - t < self.window
            ]
            if len(attempts) >= self.max_attempts:
                self._attempts[key] = attempts
                return False
            attempts.append(now)
            self._attempts[key] = attempts
            # Purge des clients inactifs pour éviter une croissance illimitée.
            if len(self._attempts) > 256:
                self._attempts = {
                    client: times
                    for client, times in self._attempts.items()
                    if times and now - times[-1] < self.window
                }
            return True

    def reset(self, key: str = "") -> None:
        with self._lock:
            self._attempts.pop(key, None)


class MacGuardHandler(BaseHTTPRequestHandler):
    """Point d'entrée HTTP."""

    server_version = "MacGuard"
    sys_version = ""

    # -- contexte injecté par create_server ------------------------------
    config: Config
    service: MacGuardService
    database: Database
    monitor: Monitor
    sessions: SessionStore
    throttle: LoginThrottle

    # ------------------------------------------------------------------ utilitaires

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        """Journal d'accès : discret en successes, visible en erreurs."""
        message = format % args
        if '"' in message:
            parts = message.split('"')
            status = parts[2].strip() if len(parts) > 2 else ""
            if status and status[:1] in ("4", "5"):
                logger.warning("%s - %s", self.address_string(), message)
                return
        logger.debug("%s - %s", self.address_string(), message)

    def _send_json(self, payload: Any, status: int = HTTPStatus.OK,
                   cookie: str | None = None) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers = [("Content-Type", "application/json; charset=utf-8"),
                   ("Content-Length", str(len(body))),
                   ("Cache-Control", "no-store")]
        if cookie:
            headers.append(("Set-Cookie", cookie))
        self._respond(status, headers, body)

    def _send_bytes(self, payload: bytes, content_type: str,
                    status: int = HTTPStatus.OK, no_cache: bool = False) -> None:
        headers = [("Content-Type", content_type),
                   ("Content-Length", str(len(payload)))]
        if no_cache:
            # Évite qu'une ancienne version de l'interface reste en cache.
            headers.append(("Cache-Control", "no-store, must-revalidate"))
        self._respond(status, headers, payload)

    def _respond(self, status: int, headers: list[tuple[str, str]], body: bytes) -> None:
        """Envoie la réponse en ignorant les déconnexions du client.

        Le navigateur abandonne régulièrement une requête en cours (il
        recharge la page, ferme un onglet, le téléphone passe en veille...) :
        ce n'est pas une erreur et cela ne doit pas polluer le journal.
        """
        try:
            origin = (self.headers.get("Origin") or "").strip()
            if origin in APP_ORIGINS:
                headers = list(headers) + [
                    ("Access-Control-Allow-Origin", origin),
                    ("Vary", "Origin"),
                ]
            self.send_response(status)
            for key, value in headers:
                self.send_header(key, value)
            for key, value in SECURITY_HEADERS.items():
                self.send_header(key, value)
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError):
            pass

    def _error(self, message: str, status: int = HTTPStatus.BAD_REQUEST) -> None:
        self._send_json({"error": message}, status)

    def _read_json(self) -> dict[str, Any]:
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0:
            return {}
        if length > MAX_BODY_BYTES:
            # On ne lit pas le corps : évite une allocation mémoire abusive.
            # La connexion est fermée pour ne pas laisser de données résiduelles.
            self.close_connection = True
            return {}
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return {}
        return data if isinstance(data, dict) else {}

    def _same_origin(self) -> bool:
        """Vérifie qu'un POST vient bien de l'interface MacGuard.

        Les navigateurs envoient ``Origin`` (ou à défaut ``Referer``) sur les
        POST. On refuse toute origine différente, ce qui bloque les attaques
        CSRF même si un jour le cookie perdait ``SameSite=Strict``.
        Les clients non-navigateur (CLI, curl, tests) n'envoient ni l'un ni
        l'autre : ils restent autorisés.
        """
        host = (self.headers.get("Host") or "").strip()
        if not host:
            return True
        origin = (self.headers.get("Origin") or "").strip()
        referer = (self.headers.get("Referer") or "").strip()
        if origin:
            # Application Android embarquée (Capacitor) : origine locale dédiée.
            if origin in APP_ORIGINS:
                return True
            if origin == "null":
                return False
            parsed = urlparse(origin)
            return parsed.scheme in ("http", "https") and parsed.netloc == host
        if referer:
            parsed = urlparse(referer)
            if f"{parsed.scheme}://{parsed.netloc}" in APP_ORIGINS:
                return True
            return parsed.scheme in ("http", "https") and parsed.netloc == host
        return True

    def _session_token(self) -> str:
        # Jeton d'abord (application Android / clients sans cookies), puis cookie.
        auth = (self.headers.get("Authorization") or "").strip()
        if auth[:7].lower() == "bearer ":
            token = auth[7:].strip()
            if token:
                return token
        header_token = (self.headers.get("X-MacGuard-Token") or "").strip()
        if header_token:
            return header_token
        raw = self.headers.get("Cookie")
        if not raw:
            return ""
        cookie = SimpleCookie()
        try:
            cookie.load(raw)
        except Exception:  # pragma: no cover - cookie malformé
            return ""
        morsel = cookie.get(COOKIE_NAME)
        return morsel.value if morsel else ""

    def _is_authenticated(self) -> bool:
        return self.sessions.is_valid(self._session_token())

    def _require_auth(self) -> bool:
        if self._is_authenticated():
            return True
        self._send_json({"error": "Authentification requise."}, HTTPStatus.UNAUTHORIZED)
        return False

    # ------------------------------------------------------------------ routage

    def _client_allowed(self) -> bool:
        """Refuse les clients hors réseau local (403) avant tout traitement."""
        host = self.headers.get("Host")
        if host is not None and not is_allowed_host(host):
            self._error("Host invalide.", HTTPStatus.FORBIDDEN)
            return False
        if is_local_client(self.client_address[0]):
            return True
        self._error("Accès refusé : réseau non autorisé.", HTTPStatus.FORBIDDEN)
        return False

    def do_GET(self) -> None:  # noqa: N802
        if not self._client_allowed():
            return
        path = urlparse(self.path).path
        if path == "/api/state":
            if not self._require_auth():
                return
            self._send_json(self._build_state())
            return
        if path == "/api/events":
            if not self._require_auth():
                return
            self._send_json({"events": self.database.list_events(limit=200)})
            return
        if path == "/api/traffic":
            if not self._require_auth():
                return
            self._send_json({
                "traffic": {
                    mac: {
                        "mac": entry.mac,
                        "rx_bytes": entry.rx_bytes,
                        "tx_bytes": entry.tx_bytes,
                        "total_bytes": entry.total_bytes,
                    }
                    for mac, entry in self.service.get_traffic_stats().items()
                }
            })
            return
        if path == "/api/credentials":
            if not self._require_auth():
                return
            self._send_json(self._build_credentials())
            return
        if path.startswith("/assets/") or path.startswith("/src/assets/"):
            # Ressources du build React (JS, CSS, polices, images).
            self._serve_app_file(path.lstrip("/"))
            return
        if path.startswith("/static/"):
            self._serve_static(path)
            return
        if path == "/favicon.ico":
            self._serve_file(STATIC_DIR / "icon.ico")
            return
        if path == "/manifest.webmanifest":
            self._serve_file(STATIC_DIR / "manifest.webmanifest")
            return
        if path == "/sw.js":
            # Servi à la racine pour que sa portée soit toute l'origine.
            self._serve_file(STATIC_DIR / "sw.js")
            return
        if path in ("/classic", "/classic.html"):
            self._serve_file(STATIC_DIR / "classic.html")
            return
        if path in ("/v2", "/v2/"):
            # Ancienne interface vanilla (v7), conservée en secours.
            self._serve_file(STATIC_DIR / "index.html")
            return
        if path in ("/", "/index.html"):
            self._serve_index()
            return
        self._error("Page introuvable", HTTPStatus.NOT_FOUND)

    def do_OPTIONS(self) -> None:  # noqa: N802
        """Répond aux pré-vérifications CORS de l'application Android."""
        if not self._client_allowed():
            return
        origin = (self.headers.get("Origin") or "").strip()
        if origin not in APP_ORIGINS:
            self._error("Origine non autorisée.", HTTPStatus.FORBIDDEN)
            return
        self._respond(
            HTTPStatus.NO_CONTENT,
            [
                ("Access-Control-Allow-Methods", "GET, POST, OPTIONS"),
                (
                    "Access-Control-Allow-Headers",
                    "Accept, Content-Type, Authorization, X-MacGuard-Token, Cache-Control, Pragma",
                ),
                ("Access-Control-Max-Age", "600"),
                ("Content-Length", "0"),
            ],
            b"",
        )

    def do_POST(self) -> None:  # noqa: N802
        if not self._client_allowed():
            return
        if not self._same_origin():
            self._error("Origine non autorisée.", HTTPStatus.FORBIDDEN)
            return
        path = urlparse(self.path).path

        if path == "/api/login":
            self._handle_login()
            _invalidate_state_cache()
            return

        if not self._require_auth():
            return

        handlers = {
            "/api/authorize": self._handle_authorize,
            "/api/deny": self._handle_deny,
            "/api/remove": self._handle_remove,
            "/api/block": self._handle_block,
            "/api/rename": self._handle_rename,
            "/api/limit": self._handle_limit,
            "/api/heavy-usage-threshold": self._handle_heavy_usage_threshold,
            "/api/discovery": self._handle_discovery,
            "/api/filter": self._handle_filter,
            "/api/expiration": self._handle_expiration,
            "/api/expiration/delete": self._handle_expiration_delete,
            "/api/forfait": self._handle_forfait,
            "/api/traffic/history": self._handle_traffic_history,
            "/api/router/logout": self._handle_router_logout,
            "/api/router/login": self._handle_router_login,
            "/api/logout": self._handle_logout,
        }
        handler = handlers.get(path)
        if handler is None:
            self._error("Point d'entrée inconnu", HTTPStatus.NOT_FOUND)
            return
        try:
            handler()
        finally:
            # Toute action peut modifier l'état : on ne sert pas un cache périmé
            # au rafraîchissement immédiat déclenché par l'interface.
            _invalidate_state_cache()

    # ------------------------------------------------------------------ pages

    def _serve_index(self) -> None:
        # Interface React (nouveau code) servie à la racine.
        index = APP_DIR / "index.html"
        if not index.is_file():  # pragma: no cover
            index = STATIC_DIR / "index.html"
        if not index.is_file():  # pragma: no cover
            self._error("Interface introuvable", HTTPStatus.NOT_FOUND)
            return
        self._send_bytes(index.read_bytes(), MIME_TYPES[".html"], no_cache=True)

    def _serve_app_file(self, relative: str) -> None:
        """Sert un fichier du build React (dossier static/app)."""
        name = unquote(relative)
        try:
            base = APP_DIR.resolve()
            target = (APP_DIR / name).resolve()
            # Refuse toute sortie du dossier de l'application.
            target.relative_to(base)
        except (ValueError, OSError):
            self._error("Chemin invalide", HTTPStatus.BAD_REQUEST)
            return
        if not target.is_file():
            self._error("Fichier introuvable", HTTPStatus.NOT_FOUND)
            return
        self._serve_file(target)

    def _serve_static(self, path: str) -> None:
        name = unquote(path[len("/static/"):])
        try:
            target = (STATIC_DIR / name).resolve()
            # Refuse toute sortie du dossier statique (traversée de chemin).
            target.relative_to(STATIC_DIR.resolve())
        except (ValueError, OSError):
            self._error("Chemin invalide", HTTPStatus.BAD_REQUEST)
            return
        if not target.is_file():
            self._error("Fichier introuvable", HTTPStatus.NOT_FOUND)
            return
        self._serve_file(target)

    def _serve_file(self, target: Path) -> None:
        """Sert un fichier statique depuis le dossier `static`."""
        if not target.is_file():
            self._error("Fichier introuvable", HTTPStatus.NOT_FOUND)
            return
        self._send_bytes(
            target.read_bytes(),
            MIME_TYPES.get(target.suffix, "text/plain"),
            no_cache=True,
        )

    # ------------------------------------------------------------------ actions

    def _handle_login(self) -> None:
        data = self._read_json()
        password = str(data.get("password", ""))
        client_ip = self.client_address[0]
        if not self.throttle.allow(client_ip):
            self._error(
                "Trop de tentatives. Réessayez dans quelques minutes.",
                HTTPStatus.TOO_MANY_REQUESTS,
            )
            return
        if not hmac.compare_digest(password, self.config.web_password):
            self._error("Mot de passe incorrect.", HTTPStatus.UNAUTHORIZED)
            return

        self.throttle.reset(client_ip)
        token = self.sessions.create()
        cookie = (
            f"{COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Strict; "
            f"Max-Age={self.config.web_session_hours * 3600}"
        )
        # Le jeton est aussi renvoyé dans le corps pour l'application Android,
        # qui ne partage pas les cookies du serveur (en-tête Authorization).
        self._send_json({"ok": True, "token": token}, HTTPStatus.OK, cookie=cookie)

    def _handle_router_logout(self) -> None:
        """Ferme la session d'administration ouverte sur le routeur."""
        try:
            self.service.logout_router()
        except RouterError as exc:
            self._error(f"Erreur du routeur : {exc}", HTTPStatus.BAD_GATEWAY)
            return
        self._send_json({"ok": True})

    def _handle_router_login(self) -> None:
        """Ouvre (ou rouvre) la session d'administration du routeur."""
        try:
            self.service.set_monitoring(True)
            self.service.login_router()
        except RouterError as exc:
            self._error(f"Erreur du routeur : {exc}", HTTPStatus.BAD_GATEWAY)
            return
        self._send_json({"ok": True, "connected": True})

    def _handle_logout(self) -> None:
        token = self._session_token()
        self.sessions.destroy(token)
        cookie = f"{COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"
        self._send_json({"ok": True}, HTTPStatus.OK, cookie=cookie)

    def _handle_authorize(self) -> None:
        data = self._read_json()
        mac = str(data.get("mac", ""))
        ssid = str(data.get("ssid", ""))
        name = str(data.get("name", ""))[:32]
        if not mac or not ssid:
            self._error("MAC et SSID obligatoires.")
            return
        try:
            result = self.service.authorize(mac, ssid, name)
        except LimitReachedError as exc:
            self._error(str(exc), HTTPStatus.CONFLICT)
            return
        except RouterError as exc:
            self._error(f"Erreur du routeur : {exc}", HTTPStatus.BAD_GATEWAY)
            return
        self._send_json({"ok": True, **result})

    def _handle_deny(self) -> None:
        data = self._read_json()
        mac = str(data.get("mac", ""))
        ssid = str(data.get("ssid", ""))
        if not mac or not ssid:
            self._error("MAC et SSID obligatoires.")
            return
        self.service.deny(mac, ssid, str(data.get("reason", "")))
        self._send_json({"ok": True})

    def _handle_remove(self) -> None:
        data = self._read_json()
        mac = str(data.get("mac", ""))
        ssid = str(data.get("ssid", ""))
        try:
            self.service.remove(mac, ssid)
        except RouterError as exc:
            self._error(f"Erreur du routeur : {exc}", HTTPStatus.BAD_GATEWAY)
            return
        self._send_json({"ok": True})

    def _handle_block(self) -> None:
        data = self._read_json()
        mac = str(data.get("mac", ""))
        ssid = str(data.get("ssid", ""))
        try:
            self.service.block(mac, ssid)
        except RouterError as exc:
            self._error(f"Erreur du routeur : {exc}", HTTPStatus.BAD_GATEWAY)
            return
        self._send_json({"ok": True})

    def _handle_rename(self) -> None:
        data = self._read_json()
        mac = str(data.get("mac", ""))
        ssid = str(data.get("ssid", ""))
        name = str(data.get("name", ""))[:32]
        try:
            self.service.rename(mac, ssid, name)
        except RouterError as exc:
            self._error(f"Erreur du routeur : {exc}", HTTPStatus.BAD_GATEWAY)
            return
        self._send_json({"ok": True})

    def _handle_limit(self) -> None:
        data = self._read_json()
        try:
            limit = int(data.get("limit", 0))
        except (TypeError, ValueError):
            self._error("Limite invalide.")
            return
        if limit < 1:
            self._error("La limite doit être supérieure ou égale à 1.")
            return
        self._send_json({"ok": True, "limit": self.service.set_limit(limit)})

    def _handle_heavy_usage_threshold(self) -> None:
        data = self._read_json()
        try:
            threshold = int(data.get("threshold_mb", 0))
        except (TypeError, ValueError):
            self._error("Seuil invalide.")
            return
        if threshold < 1:
            self._error("Le seuil doit être supérieur ou égal à 1 Mo.")
            return
        value = self.service.set_heavy_usage_threshold_mb(threshold)
        self._send_json({"ok": True, "heavy_usage_threshold_mb": value})

    def _handle_discovery(self) -> None:
        data = self._read_json()
        action = str(data.get("action", ""))
        try:
            if action == "start":
                duration = int(data.get("duration", self.config.discovery_window))
                duration = max(10, min(duration, 600))
                self._send_json({"ok": True, **self.service.start_discovery(duration)})
                return
            self.service.stop_discovery()
        except RouterError as exc:
            self._error(f"Erreur du routeur : {exc}", HTTPStatus.BAD_GATEWAY)
            return
        self._send_json({"ok": True, "active": False})

    def _handle_filter(self) -> None:
        data = self._read_json()
        action = str(data.get("action", ""))
        try:
            if action == "enable":
                self.service.set_filter_enabled(True)
            elif action == "disable":
                self.service.set_filter_enabled(False)
            elif action == "whitelist":
                self.service.set_policy(True)
            elif action == "blacklist":
                self.service.set_policy(False)
        except RouterError as exc:
            self._error(f"Erreur du routeur : {exc}", HTTPStatus.BAD_GATEWAY)
            return
        self._send_json({"ok": True})

    def _handle_expiration(self) -> None:
        """Programme (ou modifie) la date/heure de fin d'accès d'un appareil."""
        data = self._read_json()
        mac = str(data.get("mac", ""))
        ssid = str(data.get("ssid", ""))
        if not mac or not ssid:
            self._error("MAC et SSID obligatoires.")
            return
        try:
            expiration = self.service.set_expiration(
                mac, ssid, str(data.get("expires_at", ""))
            )
        except ValueError as exc:
            self._error(str(exc))
            return
        except RouterError as exc:
            self._error(f"Erreur du routeur : {exc}", HTTPStatus.BAD_GATEWAY)
            return
        self._send_json({"ok": True, "expiration": expiration})

    def _handle_forfait(self) -> None:
        """Active un forfait « 24 h de connexion valable 48 h ».

        L'accès de l'appareil est conditionné à un budget de connexion cumulé
        (temps passé connecté) et à une fenêtre de validité. Le temps n'accumule
        que pendant que l'appareil est connecté.
        """
        data = self._read_json()
        mac = str(data.get("mac", ""))
        ssid = str(data.get("ssid", ""))
        if not mac or not ssid:
            self._error("MAC et SSID obligatoires.")
            return
        try:
            budget_seconds = max(60, int(float(data.get("budget_seconds") or 86400)))
            valid_seconds = max(budget_seconds, int(float(data.get("valid_seconds") or 172800)))
            forfait = self.service.set_forfait(mac, ssid, budget_seconds, valid_seconds)
        except ValueError as exc:
            self._error(str(exc))
            return
        except RouterError as exc:
            self._error(f"Erreur du routeur : {exc}", HTTPStatus.BAD_GATEWAY)
            return
        self._send_json({"ok": True, "forfait": forfait})

    def _handle_expiration_delete(self) -> None:
        """Supprime la date/heure de fin d'accès d'un appareil."""
        data = self._read_json()
        mac = str(data.get("mac", ""))
        ssid = str(data.get("ssid", ""))
        if not mac or not ssid:
            self._error("MAC et SSID obligatoires.")
            return
        try:
            self.service.delete_expiration(mac, ssid)
        except RouterError as exc:
            self._error(f"Erreur du routeur : {exc}", HTTPStatus.BAD_GATEWAY)
            return
        self._send_json({"ok": True})

    def _handle_traffic_history(self) -> None:
        """Retourne l'historique de trafic d'un appareil."""
        data = self._read_json()
        mac = str(data.get("mac", ""))
        ssid = str(data.get("ssid", ""))
        hours = data.get("hours")  # optionnel : dernière N heures
        if not mac:
            self._error("MAC obligatoire.")
            return
        try:
            history = self.service.get_traffic_history(mac=mac, ssid=ssid, hours=hours)
        except Exception as exc:
            logger.debug("Historique trafic indisponible : %s", exc)
            history = []
        self._send_json({"ok": True, "history": history})

    # ------------------------------------------------------------------ état

    def _build_credentials(self) -> dict[str, Any]:
        """Mots de passe configurés, pour les afficher dans l'interface.

        Réservé aux sessions authentifiées.

        Les mots de passe ne sont divulgués qu'aux requêtes provenant de la
        boucle locale (le PC lui-même). Un appareil du Wi-Fi, même authentifié,
        ne les reçoit jamais : il ne voit que des champs vides et un indicateur
        ``*_hidden`` à ``True``.
        """
        # Les deux secrets ne sont révélés qu'aux requêtes venant réellement
        # de ce PC. Une interface exposée au réseau local (WEB_HOST=0.0.0.0)
        # reste donc utilisable normalement sur le PC, mais un appareil du
        # Wi-Fi — même authentifié — ne peut pas lire les mots de passe.
        loopback = self.config.is_loopback_only or is_loopback_client(
            self.client_address[0]
        )
        return {
            "web_password": self.config.web_password if loopback else "",
            "web_password_hidden": not loopback,
            "router_username": self.config.router_username,
            "router_password": self.config.router_password if loopback else "",
            "router_password_hidden": not loopback,
        }

    def _traffic_snapshot(self) -> tuple[dict[str, Any], str]:
        """Compteurs de trafic et source utilisee.

        Priorité à la capture locale (interception des paquets) ; sinon le
        dernier relevé du moniteur ; en dernier recours, une lecture directe
        du routeur. Renvoie toujours un dictionnaire JSON-sérialisable.
        """
        def dump(items: dict[str, Any]) -> dict[str, Any]:
            return {
                mac: {
                    "mac": traffic.mac,
                    "rx_bytes": traffic.rx_bytes,
                    "tx_bytes": traffic.tx_bytes,
                    "total_bytes": traffic.total_bytes,
                }
                for mac, traffic in items.items()
            }

        if self.service.capture_running:
            return dump(self.service.captured_traffic()), "capture"

        snapshot = self.monitor.traffic
        if snapshot:
            return dump(snapshot), "routeur"

        try:
            return dump(self.service.get_traffic_stats()), "routeur"
        except Exception as exc:  # pragma: no cover - robustesse
            logger.debug("Lecture des compteurs impossible : %s", exc)
            return {}, "indisponible"

    def _build_state(self) -> dict[str, Any]:
        """Retourne l'état avec un cache très court, partagé entre threads.

        Le but est d'éviter que plusieurs onglets ou clients déclenchent en
        parallèle la même rafale de requêtes vers le routeur. Toute action
        (POST) invalide le cache, donc l'interface voit immédiatement le
        résultat de ce qu'elle vient de faire.
        """
        with _STATE_CACHE_LOCK:
            now = time.monotonic()
            cached = _STATE_CACHE.get("data")
            cached_at = float(_STATE_CACHE.get("at") or 0.0)
            if cached is not None and now - cached_at < _STATE_TTL_SECONDS:
                return cached
            data = self._build_state_now()
            _STATE_CACHE["data"] = data
            _STATE_CACHE["at"] = time.monotonic()
            return data

    def _build_state_now(self) -> dict[str, Any]:
        """Construit l'état complet affiché par l'interface."""
        state: dict[str, Any] = {
            "router": {"connected": False, "error": None, "filter": {}, "ssids": [],
                       "session": "fermée"},
            "limit": {"value": self.service.get_limit()},
            "authorized": [],
            "pending": [],
            "devices": self.database.list_devices(),
            "events": self.database.list_events(limit=50),
            "traffic": {},
            "traffic_source": "indisponible",
            "capture": self.service.capture_diagnostics(),
            "tethering": {
                "active": False,
                "mac": "",
                "name": "",
                "ip_address": "",
                "total_bytes": 0,
                "detail": "",
            },
            "discovery": {
                "active": self.service.discovery_active,
                "remaining": self.service.discovery_remaining(),
            },
            "loopback_only": self.config.is_loopback_only,
            "monitor": {
                "last_error": self.monitor.last_error,
                "last_run": self.monitor.last_run,
                "interval": self.monitor.interval,
                "enabled": self.service.monitoring_enabled,
            },
        }

        monitoring = self.service.monitoring_enabled
        try:
            if not monitoring:
                # Surveillance suspendue : on ne sollicite pas le routeur,
                # ce qui rouvrirait la session que l'utilisateur a fermée.
                raise RouterError("Surveillance suspendue : session routeur fermée.")
            filter_state = self.service.get_filter_state()
            state["router"] = {
                "connected": True,
                "error": None,
                "session": "ouverte",
                "filter": {
                    "enabled": filter_state.enabled,
                    "policy": filter_state.policy,
                },
                "ssids": [
                    {
                        "internal": ssid.internal,
                        "name": ssid.visible_name,
                        "band": ssid.band,
                        "enabled": ssid.enabled,
                    }
                    for ssid in self.service.get_ssids()
                ],
            }
            state["authorized"] = [
                {
                    "mac": device.mac,
                    "ssid": device.ssid,
                    "name": device.name,
                    "vendor": device.vendor,
                    "ip_address": device.ip_address,
                    "connected": device.connected,
                    "last_seen": device.last_seen,
                    "router_domain": device.router_domain,
                }
                for device in self.service.authorized_devices()
            ]
            state["pending"] = [
                {
                    "mac": candidate.mac,
                    "ssid": candidate.ssid,
                    "name": candidate.name,
                    "vendor": candidate.vendor,
                    "ip_address": candidate.ip_address,
                    "status": candidate.status,
                    "source": candidate.source,
                    "is_private_mac": candidate.is_private_mac,
                    "is_randomized": candidate.is_randomized,
                    "authorized_bands": candidate.authorized_bands,
                    "is_roaming": candidate.is_roaming,
                }
                for candidate in self.service.pending_devices()
            ]
            state["traffic"], state["traffic_source"] = self._traffic_snapshot()
        except RouterError as exc:
            state["router"]["error"] = str(exc)
            state["router"]["session"] = "fermée" if not monitoring else "erreur"
            if monitoring:
                state["monitor"]["last_error"] = str(exc)

        limit, router_max = self.service.effective_limit()
        entries_by_ssid: dict[str, int] = {}
        for device in state["authorized"]:
            entries_by_ssid[device["ssid"]] = entries_by_ssid.get(device["ssid"], 0) + 1
        state["limit"] = {
            "value": limit,
            "router_max_per_ssid": router_max,
            "used": len({d["mac"] for d in state["authorized"]}),
            "entries_by_ssid": entries_by_ssid,
        }
        state["heavy_usage_threshold_mb"] = self.service.get_heavy_usage_threshold_mb()
        state["tethering"] = self.service.get_tethering_alert()
        # Enrichit l'alerte avec le nom connu de l'appareil (si disponible).
        if state["tethering"].get("active"):
            mac = state["tethering"].get("mac")
            name = state["tethering"].get("name") or ""
            ip_address = state["tethering"].get("ip_address") or ""
            if not name and mac:
                for device in state.get("devices") or []:
                    if str(device.get("mac") or "").upper() == str(mac).upper():
                        name = device.get("name") or ""
                        break
                if not name:
                    for device in state.get("authorized") or []:
                        if str(device.get("mac") or "").upper() == str(mac).upper():
                            name = device.get("name") or ""
                            ip_address = ip_address or (device.get("ip_address") or "")
                            break
            if not ip_address and mac:
                for device in state.get("authorized") or []:
                    if str(device.get("mac") or "").upper() == str(mac).upper():
                        ip_address = device.get("ip_address") or ""
                        break
            state["tethering"]["name"] = name or mac
            state["tethering"]["ip_address"] = ip_address
        # Fins d'accès : lues en base, donc visibles même box déconnectée.
        try:
            state["expirations"] = self.service.get_expirations()
        except Exception as exc:  # pragma: no cover - robustesse
            logger.debug("Fins d'accès indisponibles : %s", exc)
            state["expirations"] = []
        state["server_time"] = time.strftime("%Y-%m-%dT%H:%M:%S")
        return state


def create_server(
    config: Config,
    service: MacGuardService,
    database: Database,
    monitor: Monitor,
) -> ThreadingHTTPServer:
    """Crée et configure le serveur HTTP."""
    handler = type(
        "BoundMacGuardHandler",
        (MacGuardHandler,),
        {
            "config": config,
            "service": service,
            "database": database,
            "monitor": monitor,
            "sessions": SessionStore(config.web_session_hours),
            "throttle": LoginThrottle(),
        },
    )
    server = ThreadingHTTPServer((config.web_host, config.web_port), handler)
    server.daemon_threads = True
    # Un nouveau serveur (ou un test) ne doit jamais hériter d'un cache périmé.
    _invalidate_state_cache()
    return server
