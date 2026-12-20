"""Interface en ligne de commande de MacGuard."""

from __future__ import annotations

import argparse
import json
import logging
import signal
import socket
import sys
import time
from logging.handlers import RotatingFileHandler
from pathlib import Path
from typing import Any

from .config import Config
from .db import STATUS_PENDING, Database
from .lock import LockBusyError, SessionLock
from .monitor import Monitor
from .oui import OuiLookup
from .router import (
    LimitReachedError,
    RouterClient,
    RouterConnectionError,
    RouterError,
    normalize_mac,
)
from .service import MacGuardService

logger = logging.getLogger("macguard")

# Verrou de session : un seul processus MacGuard peut piloter le routeur.
_session_lock: SessionLock | None = None
_service: MacGuardService | None = None
_cli = type("_cli", (), {"pc_server_cache": None})()  # Cache partagé pour les vérifications lentes


# ------------------------------------------------------------------ Mise en place


def build_context(args: argparse.Namespace) -> tuple[Config, MacGuardService, Database]:
    """Construit la configuration, le client et le service."""
    global _session_lock

    config = Config.load()
    problems = config.validate()
    if problems:
        raise SystemExit(
            "Configuration invalide :\n  - " + "\n  - ".join(problems)
        )

    # Un seul processus MacGuard peut être connecté au routeur à la fois.
    _session_lock = SessionLock(config.db_path.parent / "router.lock")
    if not _session_lock.acquire():
        raise LockBusyError(_session_lock.path)

    database = Database(config.db_path)
    client = RouterClient(
        config.router_url,
        config.router_username,
        config.router_password,
        traffic_stats_url=config.traffic_stats_url,
    )
    oui = OuiLookup(config.oui_cache_path, config.oui_online_fetch)
    service = MacGuardService(config, client, database, oui)
    global _service
    _service = service
    return config, service, database


def connect(service: MacGuardService) -> None:
    """Ouvre la session routeur (message d'erreur lisible en cas d'échec)."""
    try:
        service.client.login()
    except RouterConnectionError as exc:
        raise SystemExit(f"✗ {exc}") from exc
    except RouterError as exc:
        raise SystemExit(f"✗ Authentification impossible : {exc}") from exc


# ------------------------------------------------------------------ Affichage


def _print_table(rows: list[dict[str, Any]], columns: list[tuple[str, str]]) -> None:
    """Affiche un tableau texte simple."""
    if not rows:
        print("(aucun élément)")
        return
    widths = [
        max(len(str(row.get(key, ""))) for row in rows) for _, key in columns
    ]
    widths = [max(widths[i], len(label)) for i, (label, _) in enumerate(columns)]
    header = "  ".join(label.ljust(widths[i]) for i, (label, _) in enumerate(columns))
    print(header)
    print("-" * len(header))
    for row in rows:
        print(
            "  ".join(
                str(row.get(key, "")).ljust(widths[i]) for i, (_, key) in enumerate(columns)
            )
        )


# ------------------------------------------------------------------ Commandes


def cmd_status(args: argparse.Namespace) -> int:
    config, service, database = build_context(args)
    connect(service)

    filter_state = service.get_filter_state()
    limit, router_max = service.effective_limit()
    authorized = service.authorized_devices()
    pending = service.pending_devices()

    # Infos appareil (cached)
    manufacturer = _get_device_manufacturer()
    model = _get_device_model()

    print("── MacGuard ─────────────────────────────")
    print(f"  Plateforme      : {manufacturer} {model}")
    print(f"  URL              : {config.router_url}")
    print(f"  Filtrage MAC     : {'ACTIF' if filter_state.enabled else 'DÉSACTIVÉ'}")
    print(f"  Politique        : {filter_state.policy}")
    print(f"  SSID             : {', '.join(s.internal + '=' + s.visible_name for s in service.get_ssids() if s.enabled)}")
    distinct = len({device.mac for device in authorized})
    print(f"  Limite          : {distinct} / {limit} appareils "
          f"({len(authorized)} entrées, routeur : {router_max} max par SSID)")
    print(f"  En attente       : {len(pending)}")
    print()
    print("── Appareils autorisés ───────────────────")
    _print_table(
        [
            {
                "mac": device.mac,
                "ssid": device.ssid,
                "nom": device.name,
                "etat": "connecté" if device.connected else "déconnecté",
                "ip": device.ip_address or "-",
                "fabricant": device.vendor,
            }
            for device in authorized
        ],
        [("MAC", "mac"), ("SSID", "ssid"), ("Nom", "nom"), ("État", "etat"), ("IP", "ip")],
    )
    if pending:
        print()
        print("── En attente de décision ───────────────")
        _print_table(
            [
                {
                    "mac": candidate.mac,
                    "ssid": candidate.ssid,
                    "nom": candidate.name or "-",
                    "fabricant": candidate.vendor,
                }
                for candidate in pending
            ],
            [("MAC", "mac"), ("SSID", "ssid"), ("Nom", "nom"), ("Fabricant", "fabricant")],
        )
    database.close()
    return 0


def cmd_list(args: argparse.Namespace) -> int:
    _, service, database = build_context(args)
    connect(service)
    _print_table(
        [
            {
                "mac": device.mac,
                "ssid": device.ssid,
                "nom": device.name,
                "etat": "connecté" if device.connected else "déconnecté",
                "ip": device.ip_address or "-",
                "fabricant": device.vendor,
            }
            for device in service.authorized_devices()
        ],
        [("MAC", "mac"), ("SSID", "ssid"), ("Nom", "nom"), ("État", "etat"), ("IP", "ip")],
    )
    database.close()
    return 0


def cmd_pending(args: argparse.Namespace) -> int:
    _, service, database = build_context(args)
    connect(service)
    _print_table(
        [
            {
                "mac": candidate.mac,
                "ssid": candidate.ssid,
                "nom": candidate.name or "-",
                "ip": candidate.ip_address or "-",
                "etat": candidate.status or "-",
                "fabricant": candidate.vendor,
                "privée": "oui" if candidate.is_private_mac else "non",
            }
            for candidate in service.pending_devices()
        ],
        [("MAC", "mac"), ("SSID", "ssid"), ("Nom", "nom"), ("IP", "ip"),
         ("État", "etat"), ("Fabricant", "fabricant"), ("MAC privée", "privée")],
    )
    database.close()
    return 0


def _resolve_ssid(service: MacGuardService, requested: str | None) -> str:
    if requested:
        return requested
    return service.get_default_ssid()


def cmd_allow(args: argparse.Namespace) -> int:
    _, service, database = build_context(args)
    connect(service)
    ssid = _resolve_ssid(service, args.ssid)
    try:
        result = service.authorize(args.mac, ssid, args.name or "")
    except LimitReachedError as exc:
        print(f"✗ {exc}")
        database.close()
        return 1
    except RouterError as exc:
        print(f"✗ Erreur du routeur : {exc}")
        database.close()
        return 1
    if result["status"] == "already_allowed":
        print(f"• {normalize_mac(args.mac)} était déjà autorisé sur {ssid}.")
    else:
        print(f"✓ {normalize_mac(args.mac)} autorisé sur {ssid}.")
    database.close()
    return 0


def cmd_deny(args: argparse.Namespace) -> int:
    _, service, database = build_context(args)
    connect(service)
    ssid = _resolve_ssid(service, args.ssid)
    service.deny(args.mac, ssid, args.reason or "")
    print(f"✓ {normalize_mac(args.mac)} refusé sur {ssid}.")
    database.close()
    return 0


def cmd_remove(args: argparse.Namespace) -> int:
    _, service, database = build_context(args)
    connect(service)
    ssid = _resolve_ssid(service, args.ssid)
    try:
        service.remove(args.mac, ssid)
    except RouterError as exc:
        print(f"✗ Erreur du routeur : {exc}")
        database.close()
        return 1
    print(f"✓ {normalize_mac(args.mac)} retiré de la liste blanche ({ssid}).")
    database.close()
    return 0


def cmd_block(args: argparse.Namespace) -> int:
    _, service, database = build_context(args)
    connect(service)
    ssid = _resolve_ssid(service, args.ssid)
    try:
        service.block(args.mac, ssid)
    except RouterError as exc:
        print(f"✗ Erreur du routeur : {exc}")
        database.close()
        return 1
    print(f"✓ {normalize_mac(args.mac)} bloqué.")
    database.close()
    return 0


def cmd_limit(args: argparse.Namespace) -> int:
    _, service, database = build_context(args)
    connect(service)
    value = service.set_limit(args.value)
    print(f"✓ Limite d'appareils autorisés : {value}")
    database.close()
    return 0


def cmd_discover(args: argparse.Namespace) -> int:
    """Lance une fenêtre de découverte en ligne de commande."""
    _, service, database = build_context(args)
    connect(service)
    seconds = args.seconds
    print(f"⚠ Filtrage MAC désactivé pendant {seconds} s.")
    print("  Les appareils qui se connectent maintenant seront détectés.")
    service.start_discovery(seconds)
    try:
        deadline = time.time() + seconds
        known: dict[str, str] = {}
        while time.time() < deadline:
            try:
                for device in service.get_router_devices():
                    known.setdefault(device.mac, device.hostname or device.alias or "")
            except RouterError as exc:
                print(f"  (erreur : {exc})")
            time.sleep(5)
    except KeyboardInterrupt:
        print("\n→ Interruption : réactivation du filtrage.")
    finally:
        service.stop_discovery()
        print("✓ Filtrage MAC réactivé.")

    print()
    print("Appareils vus pendant la fenêtre :")
    _print_table(
        [
            {"mac": mac, "nom": name or "-"}
            for mac, name in sorted(known.items())
        ],
        [("MAC", "mac"), ("Nom", "nom")],
    )
    database.close()
    return 0


def cmd_oui(args: argparse.Namespace) -> int:
    config = Config.load()
    lookup = OuiLookup(config.oui_cache_path, config.oui_online_fetch)
    print(f"{normalize_mac(args.mac)} → {lookup.describe(args.mac)}")
    return 0


def cmd_doctor(args: argparse.Namespace) -> int:
    """Diagnostic complet : routeur, session, filtrage, journaux."""
    config = Config.load()
    database = Database(config.db_path)
    client = RouterClient(
        config.router_url,
        config.router_username,
        config.router_password,
        traffic_stats_url=config.traffic_stats_url,
    )
    oui = OuiLookup(config.oui_cache_path, config.oui_online_fetch)

    print("── Diagnostic MacGuard ───────────────────")
    print(f"  Configuration   : {config.source_path or 'variables d\'environnement'}")
    print(f"  Routeur         : {config.router_url}")
    try:
        client.login()
        print("  Session         : ✓ ouverte")
    except RouterError as exc:
        print(f"  Session         : ✗ {exc}")
        database.close()
        return 1

    try:
        state = client.get_filter_state()
        print(f"  Filtrage MAC    : {'actif' if state.enabled else 'désactivé'} "
              f"({state.policy})")
        entries = client.get_whitelist()
        print(f"  Liste blanche   : {len(entries)} entrée(s)")
        for entry in entries:
            print(f"      {entry.mac}  {entry.ssid:<8} {entry.device_name}")
        ssids = client.get_ssids()
        print("  SSID            : " + ", ".join(
            f"{s.internal}={s.visible_name}{'' if s.enabled else ' (désactivé)'}" for s in ssids))
        devices = client.get_lan_devices()
        print(f"  Appareils connus: {len(devices)}")
        for device in devices:
            print(f"      {device.mac}  {device.ip_address:<15} {device.ssid:<8} "
                  f"{device.status:<8} {device.hostname}")
        log = client.get_debug_log()
        print(f"  Journal debug   : {len(log.splitlines())} ligne(s)")
        user_log = client.get_user_log()
        print(f"  Journal user    : {len(user_log.splitlines())} ligne(s)")
    except RouterError as exc:
        print(f"  ✗ Erreur : {exc}")
        database.close()
        return 1

    print(f"  Base OUI        : {len(oui.vendors)} préfixe(s) "
          f"({'cache ' + str(config.oui_cache_path) if oui.vendors else 'vide'})")
    print(f"  Base locale     : {config.db_path}")
    database.close()
    return 0


def cmd_logout(args: argparse.Namespace) -> int:
    """Ferme la session d'administration du routeur."""
    _, service, database = build_context(args)
    connect(service)
    service.logout_router()
    print("✓ Session routeur fermée.")
    database.close()
    return 0


def cmd_web(args: argparse.Namespace) -> int:
    """Démarre l'interface web (bloquant)."""
    from .web import create_server

    config, service, database = build_context(args)
    connect(service)
    service.restore_discovery_if_needed()

    monitor = Monitor(service, database, config.poll_interval)
    monitor.start()

    server = create_server(config, service, database, monitor)

    display_host = "127.0.0.1" if config.web_host in ("0.0.0.0", "") else config.web_host
    print("── MacGuard ─────────────────────────────")
    print(f"  Interface web   : http://{display_host}:{config.web_port}/")
    if config.is_network_exposed:
        print("  Depuis le téléphone : utilisez l'IP de ce PC sur le réseau local.")
        print("  ⚠ Interface ouverte au réseau local en HTTP NON chiffré : tout appareil")
        print("    du Wi-Fi peut atteindre la page de connexion. Réseau de confiance")
        print("    uniquement. Pour la fermer : WEB_HOST=127.0.0.1 dans .env.")
    print(f"  Routeur         : {config.router_url}")
    print(f"  Base locale     : {config.db_path}")
    print("  Ctrl+C pour arrêter.")
    print()

    def shutdown(*_: Any) -> None:
        print("\n→ Arrêt de MacGuard...")
        monitor.stop()
        server.shutdown()

    signal.signal(signal.SIGINT, shutdown)
    try:
        server.serve_forever()
    finally:
        server.server_close()
        # Ferme proprement la session d'administration du routeur.
        try:
            service.logout_router()
            print("✓ Session routeur fermée.")
        except Exception as exc:  # pragma: no cover - arrêt au plus propre
            print(f"(déconnexion du routeur impossible : {exc})")
        database.close()
    return 0


def cmd_json(args: argparse.Namespace) -> int:
    """Sort l'état complet au format JSON (prêt à être consommé)."""
    _, service, database = build_context(args)
    connect(service)
    payload = {
        "authorized": [
            {
                "mac": device.mac,
                "ssid": device.ssid,
                "name": device.name,
                "vendor": device.vendor,
                "ip_address": device.ip_address,
                "connected": device.connected,
                "last_seen": device.last_seen,
            }
            for device in service.authorized_devices()
        ],
        "pending": [
            {
                "mac": candidate.mac,
                "ssid": candidate.ssid,
                "name": candidate.name,
                "vendor": candidate.vendor,
                "ip_address": candidate.ip_address,
                "is_private_mac": candidate.is_private_mac,
            }
            for candidate in service.pending_devices()
        ],
        "events": database.list_events(limit=50),
    }
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    database.close()
    return 0


def cmd_traffic(args: argparse.Namespace) -> int:
    """Affiche les compteurs de trafic réseau par appareil."""
    _, service, database = build_context(args)
    connect(service)
    stats = service.get_traffic_stats()
    if not stats:
        print("(aucun compteur de trafic disponible sur ce routeur)")
        database.close()
        return 0
    _print_table(
        [
            {
                "mac": mac,
                "rx_bytes": traffic.rx_bytes,
                "tx_bytes": traffic.tx_bytes,
                "total_bytes": traffic.total_bytes,
            }
            for mac, traffic in sorted(stats.items())
        ],
        [
            ("MAC", "mac"),
            ("RX octets", "rx_bytes"),
            ("TX octets", "tx_bytes"),
            ("Total octets", "total_bytes"),
        ],
    )
    database.close()
    return 0


# ------------------------------------------------------------------ Analyse


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="macguard",
        description="Automatise la gestion du filtrage MAC d'un routeur Wi-Fi.",
    )
    parser.add_argument(
        "-v", "--verbose", action="store_true", help="Affiche les journaux de débogage."
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    subparsers.add_parser("web", help="Démarre l'interface web locale.").set_defaults(func=cmd_web)
    subparsers.add_parser("status", help="Affiche l'état du routeur.").set_defaults(func=cmd_status)
    subparsers.add_parser("list", help="Liste les appareils autorisés.").set_defaults(func=cmd_list)
    subparsers.add_parser("pending", help="Liste les appareils en attente.").set_defaults(func=cmd_pending)
    subparsers.add_parser("doctor", help="Diagnostic complet du routeur.").set_defaults(func=cmd_doctor)
    subparsers.add_parser("json", help="Affiche l'état au format JSON.").set_defaults(func=cmd_json)
    subparsers.add_parser(
        "traffic", help="Affiche les compteurs de trafic par appareil."
    ).set_defaults(func=cmd_traffic)
    subparsers.add_parser(
        "logout", help="Ferme la session d'administration du routeur."
    ).set_defaults(func=cmd_logout)

    allow = subparsers.add_parser("allow", help="Autorise un appareil.")
    allow.add_argument("mac")
    allow.add_argument("--ssid", help="SSID cible (ex. SSID-5).")
    allow.add_argument("--name", help="Nom de l'appareil.")
    allow.set_defaults(func=cmd_allow)

    deny = subparsers.add_parser("deny", help="Refuse un appareil.")
    deny.add_argument("mac")
    deny.add_argument("--ssid")
    deny.add_argument("--reason")
    deny.set_defaults(func=cmd_deny)

    remove = subparsers.add_parser("remove", help="Retire un appareil de la liste blanche.")
    remove.add_argument("mac")
    remove.add_argument("--ssid")
    remove.set_defaults(func=cmd_remove)

    block = subparsers.add_parser("block", help="Retire et marque un appareil comme bloqué.")
    block.add_argument("mac")
    block.add_argument("--ssid")
    block.set_defaults(func=cmd_block)

    limit = subparsers.add_parser("limit", help="Fixe la limite d'appareils autorisés.")
    limit.add_argument("value", type=int)
    limit.set_defaults(func=cmd_limit)

    discover = subparsers.add_parser(
        "discover", help="Ouvre une fenêtre de détection (filtrage désactivé temporairement)."
    )
    discover.add_argument("--seconds", type=int, default=90)
    discover.set_defaults(func=cmd_discover)

    oui = subparsers.add_parser("oui", help="Affiche le fabricant d'une adresse MAC.")
    oui.add_argument("mac")
    oui.set_defaults(func=cmd_oui)

    return parser


def _is_pc_server_running(host: str = "127.0.0.1", port: int = 8080) -> bool:
    """Vérifie si le serveur web PC est déjà en écoute sur le port spécifié."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.settimeout(0.3)  # Timeout court pour ne pas bloquer
            result = sock.connect_ex((host, port))
            return result == 0
    except (OSError, socket.timeout):
        return False


# Cache pour les infos appareil (évite les appel répétés à getprop)
_cli_device_info: dict[str, str] | None = None


def _get_device_manufacturer() -> str:
    """Retourne la marque de l'appareil (via getprop Android)."""
    global _cli_device_info
    if _cli_device_info is None:
        try:
            import subprocess
            result = subprocess.run(
                ["getprop", "ro.product.brand"],
                capture_output=True,
                text=True,
                timeout=5,
            )
            if result.returncode == 0 and result.stdout.strip():
                _cli_device_info = {"manufacturer": result.stdout.strip()}
            else:
                _cli_device_info = {"manufacturer": "Inconnu"}
        except Exception:
            _cli_device_info = {"manufacturer": "Inconnu"}
    return _cli_device_info["manufacturer"]


def _get_device_model() -> str:
    """Retourne le modèle de l'appareil (via getprop Android)."""
    global _cli_device_info
    if _cli_device_info is None:
        try:
            import subprocess
            result = subprocess.run(
                ["getprop", "ro.product.model"],
                capture_output=True,
                text=True,
                timeout=5,
            )
            if result.returncode == 0 and result.stdout.strip():
                _cli_device_info = {"model": result.stdout.strip()}
            else:
                _cli_device_info = {"model": "Inconnu"}
        except Exception:
            _cli_device_info = {"model": "Inconnu"}
    return _cli_device_info.get("model", "Inconnu")


def _log_handlers() -> list[logging.Handler]:
    """Console + fichier de journal (utile quand MacGuard tourne en ``pythonw``)."""
    handlers: list[logging.Handler] = [logging.StreamHandler()]
    try:
        from .config import app_home

        log_dir = app_home() / "data"
        log_dir.mkdir(parents=True, exist_ok=True)
        handlers.append(
            RotatingFileHandler(
                log_dir / "macguard.log",
                maxBytes=5_000_000,
                backupCount=5,
                encoding="utf-8",
            )
        )
    except OSError:  # pragma: no cover - dossier inaccessible
        pass
    return handlers


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
        handlers=_log_handlers(),
    )

    # Vérification au démarrage : avertir si le serveur web PC est déjà en cours d'exécution
    # Le résultat est mis en cache pour éviter les vérifications répétitives lourdes
    if not hasattr(_cli, "pc_server_cache"):
        _cli.pc_server_cache = _is_pc_server_running()
    pc_server_running = _cli.pc_server_cache

    if args.command != "doctor" and pc_server_running:
        print("⚠ Avertissement : le serveur web PC semble déjà en cours d'exécution.")
        print("   Le routeur peut être verrouillé par une autre session d'administration.")
        print("   Arrêtez le serveur (run.py web) avant d'utiliser MacGuard.")
        print()

    try:
        return args.func(args)
    except KeyboardInterrupt:
        return 130
    except LockBusyError as exc:
        print(f"✗ {exc}")
        return 2
    except SystemExit:
        raise
    except RouterConnectionError as exc:
        print(f"✗ {exc}")
        return 1
    except RouterError as exc:
        print(f"✗ {exc}")
        return 1
    finally:
        # Une commande CLI ne doit pas laisser de session ouverte sur le
        # routeur (la commande `web` gère sa propre déconnexion à l'arrêt).
        if _service is not None and getattr(args, "command", "") != "web":
            try:
                _service.logout_router()
            except Exception:  # pragma: no cover - best effort
                pass
        if _session_lock is not None:
            _session_lock.release()
