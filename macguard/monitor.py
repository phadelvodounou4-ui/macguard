"""Surveillance en arrière-plan : interrogatoire périodique du routeur.

Le thread de surveillance :

* interroge la liste des appareils connus du routeur et la liste blanche ;
* enregistre les nouveaux appareils détectés (statut « en attente ») ;
* met à jour la dernière connexion des appareils autorisés ;
* referme automatiquement la fenêtre de « mode découverte » quand elle expire.
"""

from __future__ import annotations

import logging
import threading
import time
import traceback
from datetime import datetime, timezone

from .db import ACTION_DETECTED, STATUS_ALLOWED, STATUS_PENDING, Database
from .service import MacGuardService
from .router import DeviceTraffic

logger = logging.getLogger(__name__)


class Monitor:
    """Boucle de surveillance du routeur."""

    def __init__(self, service: MacGuardService, database: Database, interval: int = 15) -> None:
        self.service = service
        self.db = database
        self.interval = interval
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._last_error: str = ""
        self._last_run: float = 0.0
        self._traffic: dict[str, DeviceTraffic] = {}
        self._traffic_error_logged = False

    # ------------------------------------------------------------------ cycle de vie

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._run, name="macguard-monitor", daemon=True)
        self._thread.start()
        logger.info("Surveillance démarrée (intervalle %ss).", self.interval)
        self.service.start_capture(self.service.config.capture_interface)

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread:
            self._thread.join(timeout=5)
        self._thread = None
        self.service.stop_capture()

    # ------------------------------------------------------------------ état

    @property
    def last_error(self) -> str:
        return self._last_error

    @property
    def last_run(self) -> float:
        return self._last_run

    @property
    def traffic(self) -> dict[str, DeviceTraffic]:
        """Derniers compteurs de trafic par appareil observés."""
        return self._traffic

    # ------------------------------------------------------------------ boucle

    def _run(self) -> None:
        failures = 0
        while not self._stop_event.is_set():
            try:
                self.tick()
                self._last_error = ""
                failures = 0
            except Exception as exc:  # pragma: no cover - robustesse du thread
                failures += 1
                self._last_error = str(exc)
                logger.warning("Erreur pendant la surveillance : %s", exc)
                logger.debug("Trace : %s", traceback.format_exc())

            # Backoff exponentiel : le routeur verrouille le compte après
            # quelques tentatives de connexion échouées. En cas de panne, on
            # espace les tentatives au lieu de hammering l'authentification.
            delay = self.interval if failures == 0 else min(
                self.interval * (2 ** min(failures, 5)), 300
            )
            self._stop_event.wait(delay)

    def tick(self) -> None:
        """Exécute un cycle de synchronisation."""
        self._last_run = time.time()

        # 0. Surveillance suspendue (utilisateur a déconnecté le routeur) :
        #    on ne touche plus au routeur, la session reste fermée.
        if not self.service.monitoring_enabled:
            return

        # 1. Fenêtre de découverte arrivée à son terme : on relève d'abord les
        #    appareils encore visibles, pendant que le filtrage est ouvert. Si
        #    on réactivait le filtre avant la détection, le routeur pourrait
        #    retirer l'appareil inconnu de sa table et il serait perdu.
        closing_discovery = (
            self.service.discovery_active and self.service.discovery_remaining() <= 0
        )
        if closing_discovery:
            self._detect_new()
            logger.info("Fin de la fenêtre de découverte : filtrage MAC réactivé.")
            self.service.stop_discovery()

        # 2. Liste blanche du routeur, lue une seule fois par cycle.
        entries = self.service.get_whitelist()

        # 3. Synchronise les appareils autorisés (état de connexion).
        connected_keys = self._sync_authorized(entries)

        # 3b. Pour les forfaits (« 24 h de connexion valable 48 h ») : on
        #     accumule le temps passé connecté, pause en cas de déconnexion.
        try:
            self.service.accumulate_usage(connected_keys)
        except Exception as exc:  # pragma: no cover - robustesse du thread
            logger.warning("Accumulation du temps de connexion impossible : %s", exc)

        # 4. Coupe les accès arrivés à leur date/heure de fin.
        try:
            self.service.apply_expirations(entries=entries)
        except Exception as exc:  # pragma: no cover - robustesse du thread
            logger.warning("Application des fins d'accès impossible : %s", exc)

        # 5. Détecte les nouveaux appareils connus du routeur (déjà fait
        #    au-dessus quand la fenêtre de découverte vient de se fermer).
        if not closing_discovery:
            self._detect_new()

        # 6. Rafraîchit les compteurs de trafic par appareil (best effort).
        self._sync_traffic()

    # ------------------------------------------------------------------ étapes

    def _sync_traffic(self) -> None:
        """Rafraîchit les compteurs de trafic (capture locale si active, sinon routeur)."""
        try:
            # Table IP -> MAC utilisee par la capture pour attribuer les paquets.
            self.service.refresh_ip_mac_map()
            traffic = (
                self.service.captured_traffic()
                if self.service.capture_running
                else self.service.get_traffic_stats()
            )
            self._traffic = traffic
            # Alerte partage de connexion (tethering) : détection sur les deltas.
            self.service.update_traffic(traffic)
            # Sauvegarde de l'historique de trafic en base (tous les appareils, tous les cycles).
            now_iso = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
            # Une seule lecture des appareils LAN par cycle (au lieu d'une par MAC).
            lan_by_mac = {}
            try:
                lan_by_mac = {
                    device.mac: device
                    for device in self.service.client.get_lan_devices()
                }
            except Exception:
                pass
            for mac, dev in traffic.items():
                dev_info = lan_by_mac.get(mac)
                ssid_val = dev_info.ssid if dev_info else ""
                self.service.db.upsert_traffic_history(
                    mac=mac,
                    ssid=ssid_val,
                    timestamp_iso=now_iso,
                    rx_bytes=dev.rx_bytes,
                    tx_bytes=dev.tx_bytes,
                    total_bytes=dev.total_bytes,
                )
            self._traffic_error_logged = False
        except Exception as exc:  # pragma: no cover - robustesse du thread
            # Le trafic est une fonctionnalité optionnelle : on ne pollue pas
            # le journal à chaque cycle quand la source n'existe pas.
            if self._traffic_error_logged:
                logger.debug("Compteurs de trafic toujours indisponibles : %s", exc)
            else:
                logger.warning("Impossible de lire les compteurs de trafic : %s", exc)
                self._traffic_error_logged = True

    def _sync_authorized(self, entries=None) -> set[tuple[str, str]]:
        if entries is None:
            entries = self.service.get_whitelist()
        devices = {device.mac: device for device in self.service.get_router_devices()}
        connected_keys: set[tuple[str, str]] = set()
        for entry in entries:
            device = devices.get(entry.mac)
            connected = bool(device and device.is_online)
            if connected:
                connected_keys.add((entry.mac, entry.ssid))
            self.db.upsert_device(
                entry.mac,
                entry.ssid,
                name=entry.device_name,
                vendor=self.service.oui.describe(entry.mac),
                status=STATUS_ALLOWED,
                source="routeur",
                router_domain=entry.domain,
                connected=connected,
            )
        return connected_keys

    def _detect_new(self) -> None:
        for candidate in self.service.pending_devices():
            known = self.db.get_device(candidate.mac, candidate.ssid)
            if known and known["status"] in (STATUS_ALLOWED, STATUS_PENDING):
                # Déjà connu : on ne crée pas d'événement en double.
                if known["status"] == STATUS_PENDING:
                    self.db.upsert_device(
                        candidate.mac,
                        candidate.ssid,
                        name=candidate.name or known["name"],
                        vendor=candidate.vendor,
                        status=STATUS_PENDING,
                        source=candidate.source,
                    )
                continue

            self.db.upsert_device(
                candidate.mac,
                candidate.ssid,
                name=candidate.name,
                vendor=candidate.vendor,
                status=STATUS_PENDING,
                source=candidate.source,
            )
            self.db.log_event(
                ACTION_DETECTED,
                mac=candidate.mac,
                ssid=candidate.ssid,
                name=candidate.name,
                detail=(
                    f"{candidate.vendor} — détecté via {candidate.source}"
                    + (
                        f" (déjà autorisé sur "
                        f"{', '.join(candidate.authorized_bands)})"
                        if candidate.authorized_bands else ""
                    )
                ),
            )
            logger.info(
                "Nouvel appareil détecté : %s (%s) sur %s",
                candidate.mac,
                candidate.vendor,
                candidate.ssid,
            )
