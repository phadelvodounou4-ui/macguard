"""Logique métier : synchronisation, détection, autorisation, refus, limites.

C'est la couche qui fait le lien entre le routeur (source de vérité pour la
liste blanche) et la base locale (historique et décisions de l'utilisateur).
"""

from __future__ import annotations

import logging
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any

from .capture import TrafficCapture
from .config import Config
from .db import (
    ACTION_ALLOWED,
    ACTION_BLOCKED,
    ACTION_DENIED,
    ACTION_DETECTED,
    ACTION_ERROR,
    ACTION_INFO,
    ACTION_LIMIT,
    ACTION_TETHERING,
    ACTION_REMOVED,
    CLOSED_STATUSES,
    NON_PENDING_STATUSES,
    STATUS_ALLOWED,
    STATUS_BLOCKED,
    STATUS_DENIED,
    STATUS_EXPIRED,
    STATUS_PENDING,
    STATUS_REMOVED,
    Database,
    utc_now,
)
from .oui import OuiLookup, is_locally_administered, looks_randomized
from .router import (
    DeviceTraffic,
    FilterState,
    LanDevice,
    LimitReachedError,
    RouterClient,
    RouterError,
    WhitelistEntry,
    normalize_mac,
)
from .router.parsing import is_valid_mac

logger = logging.getLogger(__name__)

# Limite technique du routeur : 8 entrées de liste blanche par SSID
# (constante `maxRuleCount` du firmware, voir `getMaxRuleCount()`).
ROUTER_MAX_ENTRIES_PER_SSID = 8


@dataclass
class Candidate:
    """Un appareil détecté qui n'est pas (encore) dans la liste blanche."""

    mac: str
    ssid: str
    name: str
    vendor: str
    ip_address: str = ""
    status: str = ""
    last_seen: str = ""
    hostname: str = ""
    source: str = "routeur"
    is_private_mac: bool = False
    is_randomized: bool = False
    # Bandes sur lesquelles cet appareil est DÉJÀ autorisé (roaming 5 GHz -> 2,4 GHz).
    authorized_bands: list[str] = field(default_factory=list)

    @property
    def is_roaming(self) -> bool:
        """Vrai si l'appareil est déjà autorisé, mais sur une autre bande."""
        return bool(self.authorized_bands)


@dataclass
class AuthorizedDevice:
    """Un appareil autorisé, avec son état côté routeur."""

    mac: str
    ssid: str
    name: str
    vendor: str
    ip_address: str = ""
    connected: bool = False
    last_seen: str = ""
    router_domain: str = ""


_MOMENT_FORMATS = ("%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M")


def parse_moment(value: str | None) -> datetime:
    """Analyse une date/heure locale (saisie ``datetime-local``).

    Le résultat est un instant conscient du fuseau, converti en UTC. Lève
    ``ValueError`` avec un message en français si la valeur est invalide.
    """
    text = str(value or "").strip()
    if not text:
        raise ValueError("Renseignez la date et l'heure de fin.")
    text = text.replace(" ", "T") if "T" not in text else text
    moment: datetime | None = None
    for fmt in _MOMENT_FORMATS:
        try:
            moment = datetime.strptime(text, fmt)
            break
        except ValueError:
            continue
    if moment is None:
        try:
            moment = datetime.fromisoformat(text)
        except ValueError:
            raise ValueError(
                "Date/heure invalide : utilisez le format date et heure."
            ) from None
    if moment.tzinfo is None:
        moment = moment.astimezone()
    return moment.astimezone(timezone.utc).replace(microsecond=0)


def format_moment(value: str) -> str:
    """Formate un horodatage stocké pour l'affichage (heure locale du PC)."""
    text = str(value or "").strip()
    if not text:
        return ""
    try:
        moment = datetime.fromisoformat(text)
    except ValueError:
        return text
    if moment.tzinfo is not None:
        moment = moment.astimezone()
    return moment.strftime("%d/%m/%Y à %H:%M")


@dataclass
class Expiration:
    """Date/heure de fin d'accès d'un couple (MAC, SSID).

    ``budget_seconds > 0`` : mode « forfait » (ex. 24 h de connexion valable
    48 h). L'accès est alors conditionné à un temps de connexion cumulé
    (``used_seconds``) et à une fenêtre de validité (``expires_at``).
    """

    mac: str
    ssid: str
    authorized_at: str
    expires_at: str
    budget_seconds: int = 0
    used_seconds: int = 0

    def _expires(self) -> datetime:
        moment = datetime.fromisoformat(self.expires_at)
        if moment.tzinfo is None:
            moment = moment.replace(tzinfo=timezone.utc)
        return moment

    def _authorized(self) -> datetime:
        moment = datetime.fromisoformat(self.authorized_at)
        if moment.tzinfo is None:
            moment = moment.replace(tzinfo=timezone.utc)
        return moment

    def is_expired(self, now: datetime | None = None) -> bool:
        """Vrai si la date/heure de fin est atteinte."""
        current = now or datetime.now(timezone.utc)
        return self._expires() <= current

    def is_consumed(self, now: datetime | None = None) -> bool:
        """Vrai si le budget de connexion (temps autorisé) est épuisé.

        Réservé au mode forfait : en temps calendaire classique, un budget
        nul signifie « sans limite » et ne consomme rien.
        """
        current = now or datetime.now(timezone.utc)
        if self.budget_seconds <= 0:
            return False
        return self.used_seconds >= self.budget_seconds

    def is_valid(self, now: datetime | None = None) -> bool:
        """Vrai si l'accès peut encore fonctionner à ``now``.

        Mode classique : non expiré. Mode forfait : non expiré ET budget de
        connexion non épuisé.
        """
        current = now or datetime.now(timezone.utc)
        if self.is_expired(current):
            return False
        if self.is_consumed(current):
            return False
        return True

    def remaining_seconds(self, now: datetime | None = None) -> int:
        """Secondes restantes avant la coupure (0 si déjà expiré/consommé).

        Mode forfait : temps de connexion encore disponible. Mode classique :
        durée restante avant la date/heure de fin.
        """
        current = now or datetime.now(timezone.utc)
        if self.budget_seconds > 0:
            return max(0, int(self.budget_seconds - self.used_seconds))
        return max(0, int((self._expires() - current).total_seconds()))

    def to_dict(self, now: datetime | None = None) -> dict[str, Any]:
        return {
            "mac": self.mac,
            "ssid": self.ssid,
            "authorized_at": self.authorized_at,
            "expires_at": self.expires_at,
            "budget_seconds": self.budget_seconds,
            "used_seconds": self.used_seconds,
            "forfait": self.budget_seconds > 0,
            "expired": self.is_expired(now),
            "consumed": self.is_consumed(now),
            "valid": self.is_valid(now),
            "remaining_seconds": self.remaining_seconds(now),
        }



class MacGuardService:
    """Facade principale utilisée par l'interface web et la CLI."""

    # Seuil de détection d'un partage de connexion : un appareil qui absorbe
    # Seuil par défaut de détection d'une consommation élevée (Mo par intervalle).
    DEFAULT_HEAVY_USAGE_THRESHOLD_MB = 10

    def __init__(
        self,
        config: Config,
        client: RouterClient,
        database: Database,
        oui: OuiLookup | None = None,
    ) -> None:
        self.config = config
        self.client = client
        self.db = database
        self.oui = oui or OuiLookup(config.oui_cache_path, config.oui_online_fetch)
        self._discovery_started_at: float | None = None
        self._discovery_duration: int = 0
        # Forfaits « 24 h de connexion valable 48 h » : dernier relevé horodaté
        # d'un appareil connecté (pour accumuler le temps de connexion).
        self._usage_samples: dict[tuple[str, str], datetime] = {}
        self._capture: TrafficCapture | None = None
        self._ip_lock = threading.Lock()
        self._ip_mac_map: dict[str, str] = {}
        self._expiration_lock = threading.Lock()
        self._expiration_errors: dict[tuple[str, str], str] = {}
        self._traffic_last: dict[str, DeviceTraffic] = {}
        self._traffic_initialized: bool = False
        self._traffic_prev: dict[str, DeviceTraffic] = {}
        self._last_tethering_mac: str | None = None
        self._tethering_alert: dict[str, Any] = {
            "active": False,
            "mac": "",
            "name": "",
            "ip_address": "",
            "total_bytes": 0,
            "detail": "",
        }
        stored_monitoring = self.db.get_setting("monitoring_enabled")
        self._monitoring_enabled = bool(stored_monitoring) if isinstance(
            stored_monitoring, bool) else True

    # ------------------------------------------------------------------ réglages

    def get_limit(self) -> int:
        """Limite d'appareils autorisés choisie par l'utilisateur."""
        stored = self.db.get_setting("max_devices")
        if isinstance(stored, int):
            return stored
        return self.config.max_devices

    def set_limit(self, limit: int) -> int:
        """Change la limite d'appareils autorisés (persistée)."""
        limit = max(1, int(limit))
        self.db.set_setting("max_devices", limit)
        self.db.log_event(ACTION_INFO, detail=f"Limite d'appareils autorisés : {limit}")
        return limit

    def get_heavy_usage_threshold_mb(self) -> int:
        """Seuil d'alerte de consommation élevée (Mo par intervalle de scrutation)."""
        stored = self.db.get_setting("heavy_usage_threshold_mb")
        if isinstance(stored, int) and stored > 0:
            return stored
        return self.DEFAULT_HEAVY_USAGE_THRESHOLD_MB

    def set_heavy_usage_threshold_mb(self, threshold_mb: int) -> int:
        """Change le seuil d'alerte de consommation élevée (persisté)."""
        threshold_mb = max(1, int(threshold_mb))
        self.db.set_setting("heavy_usage_threshold_mb", threshold_mb)
        self.db.log_event(
            ACTION_INFO,
            detail=f"Seuil d'alerte consommation élevée : {threshold_mb} Mo / intervalle",
        )
        return threshold_mb

    def get_default_ssid(self) -> str:
        """SSID proposé par défaut (celui de la première entrée autorisée)."""
        stored = self.db.get_setting("default_ssid")
        if isinstance(stored, str) and stored:
            return stored
        try:
            entries = self.client.get_whitelist()
        except RouterError:
            return "SSID-1"
        if entries:
            return entries[0].ssid
        return "SSID-1"

    def set_default_ssid(self, ssid: str) -> None:
        self.db.set_setting("default_ssid", ssid)

    # ------------------------------------------------------------------ lecture

    def get_whitelist(self) -> list[WhitelistEntry]:
        return self.client.get_whitelist()

    def get_filter_state(self) -> FilterState:
        return self.client.get_filter_state()

    def get_router_devices(self) -> list[LanDevice]:
        return self.client.get_lan_devices()

    def get_ssids(self):
        return self.client.get_ssids()

    def get_traffic_stats(self) -> dict[str, DeviceTraffic]:
        """Compteurs de trafic réseau par appareil (MAC -> octets envoyés/reçus)."""
        return self.client.get_traffic_stats()

    # ------------------------------------------------------------------ partage de connexion

    @property
    def local_mac(self) -> str | None:
        """MAC locale de cette machine (pour exclure notre propre trafic)."""
        if self._capture is None:
            return None
        return self._capture.local_mac()

    def update_traffic(self, traffic: dict[str, DeviceTraffic]) -> None:
        """Consigne un nouveau relevé de trafic et recalcule l'alerte partage.

        Compare les deltas de consommation par appareil sur rapport à l'intervalle
        précédent : un volume anormalment important indique qu'un appareil agit
        comme relai de partage de connexion (tethering / hotspot).
        """
        first_sample = not self._traffic_initialized
        previous_traffic = self._traffic_prev if hasattr(self, "_traffic_prev") else {}
        self._traffic_prev = dict(traffic)
        self._traffic_initialized = True
        if first_sample:
            # Premier relevé : on le mémorise sans déduire de delta.
            return
        self._tethering_alert = self._detect_tethering(traffic, previous_traffic)
        alert = self._tethering_alert
        if alert.get("active") and alert.get("mac") != self._last_tethering_mac:
            self._last_tethering_mac = alert.get("mac")
            try:
                self.db.log_event(
                    ACTION_TETHERING,
                    mac=str(alert.get("mac") or ""),
                    name="",
                    detail=str(alert.get("detail") or "Partage de connexion suspecté."),
                )
            except Exception:  # pragma: no cover - journal indisponible
                logger.debug("Journal de l'alerte partage impossible", exc_info=True)
        if not alert.get("active"):
            self._last_tethering_mac = None

    def get_tethering_alert(self) -> dict[str, Any]:
        """Alerte de partage de connexion en cours (``{"active": ...}``)."""
        return dict(self._tethering_alert)

    # --- détection ------------------------------------------------------------

    def _detect_tethering(self, traffic: dict[str, DeviceTraffic],
                          previous_traffic: dict[str, DeviceTraffic] | None = None) -> dict[str, Any]:
        """Détecte un appareil avec une consommation anormalement élevée."""
        alert: dict[str, Any] = {
            "active": False,
            "mac": "",
            "name": "",
            "ip_address": "",
            "total_bytes": 0,
            "detail": "",
        }
        if not traffic:
            return alert

        threshold_bytes = self.get_heavy_usage_threshold_mb() * 1024 * 1024
        local_mac = self.local_mac
        previous_traffic = previous_traffic or {}
        suspects: list[tuple[DeviceTraffic, float]] = []
        for mac, device in traffic.items():
            previous = previous_traffic.get(mac)
            before = previous.total_bytes if previous is not None else 0
            delta = max(0, (device.total_bytes or 0) - before)
            if delta < threshold_bytes:
                continue
            if local_mac and normalize_mac(mac) == local_mac:
                continue
            suspects.append((device, delta))

        if not suspects:
            return alert

        device, delta = max(suspects, key=lambda item: item[1])
        delta_mb = delta / (1024 * 1024)
        return {
            "active": True,
            "mac": device.mac,
            "name": "",
            "ip_address": "",
            "total_bytes": device.total_bytes or 0,
            "detail": f"{device.mac} : +{delta_mb:.1f} Mo en un intervalle (seuil {self.get_heavy_usage_threshold_mb()} Mo).",
        }

    # ------------------------------------------------------------------ capture locale

    def start_capture(self, interface: str = "any") -> bool:
        """Démarre la capture du trafic réseau local (estimation par MAC)."""
        if self._capture is None:
            self._capture = TrafficCapture(interface, self._on_packet)
            self._capture.set_resolver(self._resolve_ip)
        self.refresh_ip_mac_map()
        return self._capture.start()

    def stop_capture(self) -> None:
        """Arrête la capture du trafic local."""
        if self._capture is not None:
            self._capture.stop()
            self._capture = None

    @property
    def capture_running(self) -> bool:
        """Vrai si la capture locale du trafic est active."""
        return self._capture is not None and self._capture.running

    def captured_traffic(self) -> dict[str, DeviceTraffic]:
        """Compteurs capturés localement : MAC -> DeviceTraffic."""
        if self._capture is None:
            return {}
        return self._capture.current_traffic()

    def capture_diagnostics(self) -> dict[str, object]:
        """Etat de la capture locale (paquets, resolution, mode)."""
        if self._capture is None:
            return {"running": False}
        return self._capture.diagnose()

    def refresh_ip_mac_map(self) -> None:
        """Met a jour la table IP -> MAC a partir de la liste des appareils."""
        try:
            devices = self.client.get_lan_devices()
        except Exception as exc:  # pragma: no cover - robustesse
            logger.debug("Table IP->MAC indisponible : %s", exc)
            return
        mapping: dict[str, str] = {}
        for device in devices:
            ip = str(getattr(device, "ip", "") or "").strip()
            mac = str(getattr(device, "mac", "") or "").strip()
            if ip and mac and ip not in mapping:
                mapping[ip] = mac
        if mapping:
            with self._ip_lock:
                self._ip_mac_map = mapping

    def _resolve_ip(self, ip: str) -> str | None:
        """Resout une adresse IP locale en MAC (table du routeur)."""
        with self._ip_lock:
            return self._ip_mac_map.get(ip)

    def _on_packet(self, src_mac: str, dst_mac: str, nbytes: int) -> None:
        """Callback de bord de la capture : notifie l'activite de trafic."""
        logger.debug("Trafic cape : %s -> %s (%d octets)", src_mac, dst_mac, nbytes)

    def effective_limit(self) -> tuple[int, int]:
        """Retourne (limite utilisateur, limite imposée par le routeur par SSID)."""
        return self.get_limit(), ROUTER_MAX_ENTRIES_PER_SSID

    def authorized_devices(self) -> list[AuthorizedDevice]:
        """Liste des appareils autorisés, avec leur état de connexion."""
        entries = self.client.get_whitelist()
        devices = {device.mac: device for device in self.client.get_lan_devices()}

        result: list[AuthorizedDevice] = []
        for entry in entries:
            device = devices.get(entry.mac)
            name = entry.device_name or (device.hostname if device else "") or entry.mac
            result.append(
                AuthorizedDevice(
                    mac=entry.mac,
                    ssid=entry.ssid,
                    name=name,
                    vendor=self.oui.describe(entry.mac),
                    ip_address=device.ip_address if device else "",
                    connected=bool(device and device.is_online),
                    last_seen=(device.last_seen if device else ""),
                    router_domain=entry.domain,
                )
            )
        return result

    def pending_devices(self) -> list[Candidate]:
        """Appareils détectés par le routeur mais absents de la liste blanche.

        Le routeur applique le filtrage au moment de l'association Wi-Fi : un
        appareil totalement inconnu ne devient donc jamais visible. En
        revanche, cette détection couvre :
          * un appareil dont l'adresse MAC a changé (adresse privée) ;
          * un appareil autorisé sur un autre SSID uniquement ;
          * un appareil connecté en filaire alors que seule la liste Wi-Fi
            est configurée ;
          * un appareil retiré de la liste blanche.
        """
        entries = self.client.get_whitelist()
        whitelisted = {(entry.mac, entry.ssid) for entry in entries}
        whitelisted_macs = {entry.mac for entry in entries}

        # Bandes sur lesquelles chaque MAC est déjà autorisé (pour signaler
        # un simple roaming 5 GHz -> 2,4 GHz).
        ssid_bands = {ssid.internal: ssid.band for ssid in self.client.get_ssids()}
        authorized_bands: dict[str, list[str]] = {}
        for entry in entries:
            if entry.mac in authorized_bands:
                authorized_bands[entry.mac].append(entry.ssid)
            else:
                authorized_bands[entry.mac] = [entry.ssid]

        candidates: list[Candidate] = []
        for device in self.client.get_lan_devices():
            # On ne remonte que les appareils connus d'au moins un SSID.
            ssid = device.ssid or "SSID-1"
            if (device.mac, ssid) in whitelisted:
                continue
            known = self.db.get_device(device.mac, ssid)
            if known and known["status"] in NON_PENDING_STATUSES:
                continue

            other_ssids = authorized_bands.get(device.mac, [])
            candidates.append(
                Candidate(
                    mac=device.mac,
                    ssid=ssid,
                    name=device.alias or device.hostname or "",
                    vendor=self.oui.describe(device.mac),
                    ip_address=device.ip_address,
                    status=device.status,
                    last_seen=device.last_seen,
                    hostname=device.hostname,
                    source="routeur",
                    is_private_mac=is_locally_administered(device.mac),
                    is_randomized=looks_randomized(device.mac),
                    authorized_bands=other_ssids,
                )
            )

        # Les appareils « en attente » déjà connus (issus d'une session
        # précédente) sont également remontés.
        for row in self.db.list_devices(STATUS_PENDING):
            if any(candidate.mac == row["mac"] for candidate in candidates):
                continue
            candidates.append(
                Candidate(
                    mac=row["mac"],
                    ssid=row["ssid"],
                    name=row["name"],
                    vendor=row["vendor"] or self.oui.describe(row["mac"]),
                    source=row["source"],
                    is_private_mac=is_locally_administered(row["mac"]),
                    is_randomized=looks_randomized(row["mac"]),
                    authorized_bands=authorized_bands.get(row["mac"], []),
                )
            )
        return candidates

    # ------------------------------------------------------------------ écriture

    def _count_authorized_devices(self) -> int:
        """Nombre d'appareils distincts réellement présents dans la liste blanche."""
        return len({entry.mac for entry in self.client.get_whitelist()})

    def _count_entries_for_ssid(self, ssid: str) -> int:
        return sum(1 for entry in self.client.get_whitelist() if entry.ssid == ssid)

    def authorize(self, mac: str, ssid: str, name: str = "") -> dict[str, Any]:
        """Autorise un appareil : l'ajoute à la liste blanche du routeur.

        Refuse l'opération si la limite utilisateur est atteinte ou si le
        routeur n'a plus de place pour ce SSID.
        """
        mac = normalize_mac(mac)
        entries = self.client.get_whitelist()

        # Doublon exact (même MAC + même SSID) : on met juste à jour le nom.
        existing = next(
            (e for e in entries if e.mac == mac and e.ssid == ssid), None
        )
        if existing:
            # Une autorisation explicite rend l'accès permanent : l'ancienne
            # date de fin éventuelle est oubliée.
            self.db.delete_expiration(mac, ssid)
            if name and name != existing.device_name:
                self.client.update_whitelist_entry(
                    existing.domain, mac, ssid, name
                )
                self.db.set_device_name(mac, ssid, name)
                self.db.log_event(
                    ACTION_ALLOWED, mac=mac, ssid=ssid, name=name, detail="Renommage"
                )
            else:
                self.db.set_device_status(mac, ssid, STATUS_ALLOWED)
                self.db.log_event(
                    ACTION_ALLOWED, mac=mac, ssid=ssid, name=name,
                    detail="Déjà autorisé (aucune modification)",
                )
            return {"status": "already_allowed", "mac": mac, "ssid": ssid}

        limit, router_limit = self.effective_limit()
        authorized_devices = self._count_authorized_devices()
        if authorized_devices >= limit:
            message = (
                f"Limite atteinte : {authorized_devices}/{limit} appareils autorisés. "
                "Augmentez la limite ou retirez un appareil."
            )
            self.db.log_event(
                ACTION_LIMIT, mac=mac, ssid=ssid, name=name, detail=message
            )
            raise LimitReachedError(message)

        if self._count_entries_for_ssid(ssid) >= router_limit:
            message = (
                f"Le routeur accepte au maximum {router_limit} entrées par SSID "
                f"({ssid}). Supprimez une entrée ou utilisez un autre SSID."
            )
            self.db.log_event(
                ACTION_LIMIT, mac=mac, ssid=ssid, name=name, detail=message
            )
            raise LimitReachedError(message)

        self.client.add_whitelist_entry(mac, ssid, name)
        # Une autorisation explicite rend l'accès permanent.
        self.db.delete_expiration(mac, ssid)
        self.db.upsert_device(
            mac,
            ssid,
            name=name,
            vendor=self.oui.describe(mac),
            status=STATUS_ALLOWED,
            source="manuel",
            router_domain=self._domain_for(mac, ssid),
            connected=True,
            authorized_at=utc_now(),
        )
        self.db.log_event(
            ACTION_ALLOWED, mac=mac, ssid=ssid, name=name,
            detail="Ajouté à la liste blanche du routeur",
        )
        return {"status": "allowed", "mac": mac, "ssid": ssid}

    def deny(self, mac: str, ssid: str, reason: str = "") -> None:
        """Refuse un appareil : il n'est pas ajouté à la liste blanche."""
        mac = normalize_mac(mac)
        # Un refus explicite annule toute fin d'accès programmée.
        self.db.delete_expiration(mac, ssid)
        self.db.upsert_device(
            mac,
            ssid,
            status=STATUS_DENIED,
            vendor=self.oui.describe(mac),
            source="manuel",
        )
        self.db.log_event(
            ACTION_DENIED, mac=mac, ssid=ssid, detail=reason or "Refusé par l'utilisateur"
        )

    def remove(self, mac: str, ssid: str) -> None:
        """Retire un appareil autorisé de la liste blanche du routeur.

        L'appareil n'est pas oublié : il est marqué « retiré » et ne sera
        plus proposé comme nouvel appareil à valider (sinon il réapparaît
        immédiatement dans la liste des nouveaux appareils).
        """
        mac = normalize_mac(mac)
        entry = next(
            (e for e in self.client.get_whitelist() if e.mac == mac and e.ssid == ssid),
            None,
        )
        if entry:
            self.client.delete_whitelist_entry(entry.domain)
        name = entry.device_name if entry else ""
        # Un retrait manuel annule aussi la fin d'accès programmée.
        self.db.delete_expiration(mac, ssid)
        self.db.upsert_device(
            mac,
            ssid,
            name=name,
            vendor=self.oui.describe(mac),
            status=STATUS_REMOVED,
        )
        self.db.log_event(
            ACTION_REMOVED, mac=mac, ssid=ssid, name=name,
            detail="Retiré de la liste blanche",
        )

    def block(self, mac: str, ssid: str) -> None:
        """Bloque un appareil : il est retiré de la liste blanche et marqué bloqué.

        Le routeur n'expose pas de liste noire Wi-Fi dans ce firmware ; le
        blocage consiste donc à retirer l'autorisation et à mémoriser la
        décision pour ne plus proposer l'appareil.
        """
        mac = normalize_mac(mac)
        entry = next(
            (e for e in self.client.get_whitelist() if e.mac == mac and e.ssid == ssid),
            None,
        )
        if entry:
            self.client.delete_whitelist_entry(entry.domain)
        # Le blocage est une décision forte : il supprime la fin d'accès.
        self.db.delete_expiration(mac, ssid)
        self.db.upsert_device(
            mac, ssid, status=STATUS_BLOCKED, vendor=self.oui.describe(mac)
        )
        self.db.log_event(
            ACTION_BLOCKED, mac=mac, ssid=ssid,
            detail="Autorisation retirée, appareil marqué comme bloqué",
        )

    def rename(self, mac: str, ssid: str, name: str) -> None:
        """Renomme un appareil (sur le routeur et en base locale)."""
        mac = normalize_mac(mac)
        entry = next(
            (e for e in self.client.get_whitelist() if e.mac == mac and e.ssid == ssid),
            None,
        )
        if entry:
            self.client.update_whitelist_entry(entry.domain, mac, ssid, name)
        self.db.set_device_name(mac, ssid, name)
        self.db.log_event(
            ACTION_ALLOWED, mac=mac, ssid=ssid, name=name, detail="Renommé"
        )

    def login_router(self) -> None:
        """Ouvre (ou rouvre) la session d'administration du routeur."""
        self.client.login()
        self.db.log_event(ACTION_INFO, detail="Session routeur ouverte (connexion)")

    def logout_router(self) -> None:
        """Ferme la session d'administration ouverte sur le routeur.

        Bonne pratique : le routeur conserve la session ouverte jusqu'à
        expiration ; la fermer libère immédiatement l'accès pour d'autres
        (et évite qu'une session traîne).

        La surveillance est également suspendue : sinon elle rouvrirait la
        session quelques secondes plus tard.

        Si une fenêtre de découverte est ouverte, on la referme d'abord : sans
        cela, couper la session laisserait le filtrage MAC désactivé, et plus
        personne ne pourrait le rétablir puisque la surveillance est arrêtée.
        """
        if self.discovery_active:
            try:
                self.stop_discovery()
            except RouterError as exc:
                logger.warning(
                    "Impossible de refermer la découverte avant déconnexion : %s", exc
                )
        self.set_monitoring(False)
        self.client.logout()
        self.db.log_event(ACTION_INFO, detail="Session routeur fermée (déconnexion)")

    def set_monitoring(self, enabled: bool) -> None:
        """Active ou suspend la surveillance automatique du routeur."""
        self.db.set_setting("monitoring_enabled", bool(enabled))
        self._monitoring_enabled = bool(enabled)

    @property
    def monitoring_enabled(self) -> bool:
        """Vrai si la surveillance automatique tourne."""
        stored = self.db.get_setting("monitoring_enabled")
        if isinstance(stored, bool):
            return stored
        return True

    @property
    def router_connected(self) -> bool:
        """Vrai si une session d'administration est actuellement ouverte."""
        return self.client.is_logged_in

    def set_filter_enabled(self, enabled: bool) -> None:
        """Active ou désactive le filtrage MAC du routeur."""
        self.client.set_filter_enabled(enabled)
        self.db.log_event(
            ACTION_INFO,
            detail=f"Filtrage MAC {'activé' if enabled else 'désactivé'} sur le routeur",
        )

    def set_policy(self, whitelist: bool) -> None:
        """Bascule le routeur en liste blanche ou en liste noire."""
        self.client.set_policy(whitelist)
        self.db.log_event(
            ACTION_INFO,
            detail=f"Politique du routeur : {'liste blanche' if whitelist else 'liste noire'}",
        )

    def _domain_for(self, mac: str, ssid: str) -> str:
        """Retrouve le domaine TR-069 d'une entrée (vide si elle n'existe pas)."""
        for entry in self.client.get_whitelist():
            if entry.mac == mac and entry.ssid == ssid:
                return entry.domain
        return ""

    # ------------------------------------------------------------------ fins d'accès

    def get_expirations(self) -> list[dict[str, Any]]:
        """Toutes les fins d'accès, enrichies du nom/fabricant connu."""
        result: list[dict[str, Any]] = []
        now = datetime.now(timezone.utc)
        for row in self.db.list_expirations():
            device = self.db.get_device(row["mac"], row["ssid"]) or {}
            expiration = Expiration(
                mac=row["mac"],
                ssid=row["ssid"],
                authorized_at=row["authorized_at"],
                expires_at=row["expires_at"],
                budget_seconds=int(row.get("budget_seconds") or 0),
                used_seconds=int(row.get("used_seconds") or 0),
            )
            payload = expiration.to_dict(now)
            payload["name"] = device.get("name") or ""
            payload["vendor"] = device.get("vendor") or self.oui.describe(row["mac"])
            result.append(payload)
        return result
    def get_expiration(self, mac: str, ssid: str) -> dict[str, Any] | None:
        return self.db.get_expiration(normalize_mac(mac), ssid)

    def set_expiration(self, mac: str, ssid: str, expires_at: str) -> dict[str, Any]:
        """Programme (ou modifie) la date/heure de fin d'accès d'un appareil.

        Lève ``ValueError`` si la date est invalide, passée, ou si l'appareil
        n'est pas dans un état autorisé.
        """
        mac = normalize_mac(mac)
        if not is_valid_mac(mac):
            raise ValueError("Adresse MAC invalide.")
        ssid = str(ssid or "").strip()
        if not ssid:
            raise ValueError("Le réseau Wi-Fi (SSID) est obligatoire.")

        device = self.db.get_device(mac, ssid)
        if device is None or device["status"] not in (STATUS_ALLOWED, STATUS_EXPIRED):
            raise ValueError(
                "Seul un appareil autorisé (ou expiré) peut recevoir une fin d'accès."
            )

        moment = parse_moment(expires_at)
        if moment <= datetime.now(timezone.utc):
            raise ValueError("La date de fin doit être dans le futur.")

        previous = self.db.get_expiration(mac, ssid) or {}
        authorized_at = (
            previous.get("authorized_at")
            or device.get("authorized_at")
            or utc_now()
        )
        self.db.upsert_expiration(mac, ssid, authorized_at, moment.isoformat())
        self.db.log_event(
            ACTION_INFO,
            mac=mac,
            ssid=ssid,
            name=device.get("name") or "",
            detail=f"Fin d'accès programmée le {format_moment(moment.isoformat())}",
        )
        self.apply_expirations(force_allow=[(mac, ssid)])
        return self.get_expiration(mac, ssid) or {}

    def set_forfait(self, mac: str, ssid: str, budget_seconds: int, valid_seconds: int) -> dict[str, Any]:
        """Active un forfait « 24 h de connexion valable 48 h ».

        L'accès est ensuite conditionné par un budget de connexion cumulé
        (temps passé connecté) et par une fenêtre de validité. Le temps
        n'accumule que pendant que l'appareil est connecté.

        ``budget_seconds`` : durée maximale de connexion (24 h = 86400).
        ``valid_seconds`` : durée de validité de la durée de connexion
        (48 h = 172800, à partir du moment de l'autorisation).
        """
        mac = normalize_mac(mac)
        if not is_valid_mac(mac):
            raise ValueError("Adresse MAC invalide.")
        ssid = str(ssid or "").strip()
        if not ssid:
            raise ValueError("Le réseau Wi-Fi (SSID) est obligatoire.")
        budget = max(60, int(budget_seconds))
        valid = max(budget, int(valid_seconds))

        device = self.db.get_device(mac, ssid)
        if device is None or device["status"] not in (STATUS_ALLOWED, STATUS_EXPIRED):
            raise ValueError(
                "Seul un appareil autorisé (ou expiré) peut recevoir un forfait."
            )

        previous = self.db.get_expiration(mac, ssid) or {}
        authorized_at = (
            previous.get("authorized_at")
            or device.get("authorized_at")
            or utc_now()
        )
        authorized_moment = datetime.fromisoformat(str(authorized_at))
        if authorized_moment.tzinfo is None:
            authorized_moment = authorized_moment.replace(tzinfo=timezone.utc)
        expires_at = (authorized_moment.astimezone(timezone.utc) + timedelta(seconds=valid)).replace(
            microsecond=0
        ).isoformat()

        self.db.upsert_expiration(
            mac,
            ssid,
            authorized_at=str(authorized_at),
            expires_at=expires_at,
            budget_seconds=budget,
            used_seconds=0,
        )
        self.db.log_event(
            ACTION_INFO,
            mac=mac,
            ssid=ssid,
            name=device.get("name") or "",
            detail=(
                f"Forfait activé : {int(budget)} s ({(budget / 3600):g} h) de connexion "
                f"valables pendant {int(valid)} s ({(valid / 3600):g} h)"
            ),
        )
        self.apply_expirations(force_allow=[(mac, ssid)])
        return self.get_expiration(mac, ssid) or {}

    def accumulate_usage(
        self, connected_keys: set[tuple[str, str]], now: datetime | None = None
    ) -> None:
        """Accumule le temps de connexion pour les forfaits en cours.

        Pour chaque forfait actif, le temps écoulé depuis le dernier relevé
        (tics toutes les ~15 s) est ajouté au budget consommé — mais seulement
        si l'appareil est bien connecté. Si l'appareil se déconnecte, l'accumulation
        est suspendue jusqu'à sa reconnexion.
        """
        if not self.monitoring_enabled:
            return
        current = now or datetime.now(timezone.utc)
        budgets = [
            row
            for row in self.db.list_expirations()
            if int(row.get("budget_seconds") or 0) > 0
        ]
        for row in budgets:
            mac = str(row.get("mac") or "")
            ssid = str(row.get("ssid") or "")
            key = (mac, ssid)
            if key not in connected_keys:
                # Pause : on ne compte pas le temps d'une absence.
                self._usage_samples.pop(key, None)
                continue
            previous = self._usage_samples.get(key)
            if previous is not None:
                elapsed = max(0.0, (current - previous).total_seconds())
                if elapsed > 0:
                    used = float(int(row.get("used_seconds") or 0)) + elapsed
                    budget = int(row.get("budget_seconds") or 0)
                    self.db.update_expiration_used(mac, ssid, min(budget, int(round(used))))
            self._usage_samples[key] = current

    def delete_expiration(self, mac: str, ssid: str) -> None:
        """Supprime la fin d'accès : l'appareil redevient autorisé sans limite."""
        mac = normalize_mac(mac)
        self.db.delete_expiration(mac, ssid)
        self._expiration_errors.pop((mac, ssid), None)
        self.db.log_event(
            ACTION_INFO, mac=mac, ssid=ssid, detail="Fin d'accès supprimée"
        )
        device = self.db.get_device(mac, ssid)
        if device and device["status"] == STATUS_EXPIRED:
            # L'appareil avait été coupé : on le rétablit immédiatement.
            self.apply_expirations(force_allow=[(mac, ssid)])

    def apply_expirations(
        self,
        now: datetime | None = None,
        force_allow: list[tuple[str, str]] | None = None,
        entries: list[WhitelistEntry] | None = None,
    ) -> None:
        """Coupe les accès arrivés à leur date/heure de fin.

        ``entries`` permet de réutiliser la liste blanche déjà lue pendant le
        cycle de surveillance (une seule lecture routeur par cycle).
        ``force_allow`` rétablit explicitement un appareil (prolongation ou
        suppression de la fin d'accès).
        Best-effort : une erreur routeur n'interrompt pas la surveillance.
        """
        rows = self.db.list_expirations()
        forced = list(force_allow or [])
        if not rows and not forced:
            return
        if not self.monitoring_enabled:
            return

        with self._expiration_lock:
            if entries is None:
                try:
                    entries = self.client.get_whitelist()
                except RouterError as exc:
                    logger.debug("Fins d'accès : routeur indisponible (%s).", exc)
                    return

            by_key = {(entry.mac, entry.ssid): entry for entry in entries}
            present = set(by_key)
            mac_counts: dict[str, int] = {}
            ssid_counts: dict[str, int] = {}
            for entry in entries:
                mac_counts[entry.mac] = mac_counts.get(entry.mac, 0) + 1
                ssid_counts[entry.ssid] = ssid_counts.get(entry.ssid, 0) + 1

            current = now or datetime.now(timezone.utc)
            to_cut: list[tuple[Expiration, WhitelistEntry]] = []
            to_mark: list[Expiration] = []
            to_restore: list[tuple[str, str, str, str]] = []

            for row in rows:
                expiration = Expiration(
                    mac=row["mac"],
                    ssid=row["ssid"],
                    authorized_at=row["authorized_at"],
                    expires_at=row["expires_at"],
                    budget_seconds=int(row.get("budget_seconds") or 0),
                    used_seconds=int(row.get("used_seconds") or 0),
                )
                key = (expiration.mac, expiration.ssid)
                device = self.db.get_device(expiration.mac, expiration.ssid)
                if device and device["status"] in CLOSED_STATUSES:
                    # Décision explicite de l'utilisateur : on ne la contredit pas.
                    continue
                if not expiration.is_valid(current):
                    # Fin de validité absolue ou forfait (24 h de connexion)
                    # épuisé : la coupure est due.
                    if not expiration.is_expired(current) and not expiration.is_consumed(current):
                        continue
                    if key in present:
                        to_cut.append((expiration, by_key[key]))
                    elif device and device["status"] == STATUS_ALLOWED:
                        # Déjà absent de la liste blanche : on reflète l'état réel.
                        to_mark.append(expiration)

            # Rétablissements demandés (prolongation / fin d'accès supprimée).
            for mac, ssid in forced:
                key = (mac, ssid)
                if key in present:
                    continue
                device = self.db.get_device(mac, ssid)
                if device and device["status"] in CLOSED_STATUSES:
                    continue
                to_restore.append((
                    mac,
                    ssid,
                    (device or {}).get("name") or "",
                    "Fin d'accès modifiée : autorisation rétablie",
                ))
                present.add(key)

            if not (to_cut or to_mark or to_restore):
                # Rien à changer sur la box : inutile d'interroger le filtrage.
                return

            # Le filtrage doit être en liste blanche pour que le retrait coupe
            # réellement l'appareil.
            try:
                filter_state = self.client.get_filter_state()
            except RouterError as exc:
                logger.debug("Fins d'accès : routeur indisponible (%s).", exc)
                return
            if filter_state.policy != "whitelist":
                self._expiration_log_error(
                    ("", ""), "ignoré : la box n'est pas en liste blanche."
                )
                return

            # Retraits d'abord : cela libère d'éventuelles places par SSID.
            for expiration, entry in to_cut:
                if self._cut_access(expiration, entry, mac_counts, ssid_counts):
                    present.discard((expiration.mac, expiration.ssid))
            for mac, ssid, name, detail in to_restore:
                if self._restore_access(mac, ssid, name, detail,
                                        mac_counts, ssid_counts):
                    present.add((mac, ssid))
            for expiration in to_mark:
                self.db.set_device_status(
                    expiration.mac, expiration.ssid, STATUS_EXPIRED
                )

    def _cut_access(self, expiration: Expiration, entry: WhitelistEntry,
                    mac_counts: dict[str, int],
                    ssid_counts: dict[str, int]) -> bool:
        """Retire l'autorisation d'un appareil arrivé à sa date de fin."""
        key = (expiration.mac, expiration.ssid)
        try:
            self.client.delete_whitelist_entry(entry.domain)
        except RouterError as exc:
            self._expiration_log_error(key, f"retrait impossible ({exc}).")
            return False

        self._expiration_errors.pop(key, None)
        self.db.upsert_device(
            expiration.mac,
            expiration.ssid,
            name=entry.device_name,
            vendor=self.oui.describe(expiration.mac),
            status=STATUS_EXPIRED,
            source="expiration",
        )
        self.db.log_event(
            ACTION_INFO,
            mac=expiration.mac,
            ssid=expiration.ssid,
            name=entry.device_name,
            detail=(
                "Accès expiré : autorisation retirée "
                f"(fin le {format_moment(expiration.expires_at)})"
            ),
        )
        mac_counts[expiration.mac] = max(0, mac_counts.get(expiration.mac, 1) - 1)
        ssid_counts[expiration.ssid] = max(0, ssid_counts.get(expiration.ssid, 1) - 1)
        logger.info(
            "Fin d'accès : %s retiré de %s.",
            expiration.mac, expiration.ssid,
        )
        return True

    def _restore_access(self, mac: str, ssid: str, name: str, detail: str | None,
                        mac_counts: dict[str, int],
                        ssid_counts: dict[str, int]) -> bool:
        """Rétablit l'autorisation d'un appareil (avec contrôles de limite)."""
        key = (mac, ssid)
        limit = self.get_limit()
        if mac_counts.get(mac, 0) == 0:
            distinct = sum(1 for count in mac_counts.values() if count > 0)
            if distinct >= limit:
                self._expiration_log_error(
                    key,
                    f"limite de {limit} appareils atteinte, autorisation impossible.",
                )
                return False
        if ssid_counts.get(ssid, 0) >= ROUTER_MAX_ENTRIES_PER_SSID:
            self._expiration_log_error(
                key,
                f"la box n'a plus de place sur {ssid} "
                f"({ROUTER_MAX_ENTRIES_PER_SSID} entrées maximum).",
            )
            return False

        try:
            self.client.add_whitelist_entry(mac, ssid, name)
        except RouterError as exc:
            self._expiration_log_error(key, f"ajout impossible ({exc}).")
            return False

        self._expiration_errors.pop(key, None)
        self.db.upsert_device(
            mac,
            ssid,
            name=name,
            vendor=self.oui.describe(mac),
            status=STATUS_ALLOWED,
            source="expiration",
            connected=False,
            authorized_at=utc_now(),
        )
        if self.db.get_expiration(mac, ssid) and self.db.get_expiration(mac, ssid).get("budget_seconds"):
            # Forfait : le temps de connexion repart de zéro à la réactivation.
            self.db.update_expiration_used(mac, ssid, 0)
            self._usage_samples.pop((mac, ssid), None)
        self.db.log_event(
            ACTION_ALLOWED,
            mac=mac,
            ssid=ssid,
            name=name,
            detail=detail or "Autorisation rétablie",
        )
        mac_counts[mac] = mac_counts.get(mac, 0) + 1
        ssid_counts[ssid] = ssid_counts.get(ssid, 0) + 1
        logger.info("Fin d'accès : %s réautorisé sur %s.", mac, ssid)
        return True

    def _expiration_log_error(self, key: tuple[str, str], message: str) -> None:
        """Journalise une erreur de fin d'accès une seule fois."""
        previous = self._expiration_errors.get(key)
        if previous == message:
            return
        self._expiration_errors[key] = message
        mac, ssid = key
        self.db.log_event(
            ACTION_ERROR, mac=mac, ssid=ssid, detail=f"Fin d'accès : {message}"
        )


    # ------------------------------------------------------------------ découverte

    def start_discovery(self, duration: int | None = None) -> dict[str, Any]:
        """Démarre une fenêtre de découverte.

        Pendant la fenêtre, le filtrage MAC est temporairement désactivé : les
        appareils inconnus peuvent alors s'associer et apparaître dans la table
        du routeur. C'est la seule façon d'auto-détecter un appareil qui n'a
        jamais été associé, car le routeur applique le filtre dès
        l'association Wi-Fi.
        """
        duration = duration or self.config.discovery_window
        self.client.set_filter_enabled(False)
        self._discovery_started_at = time.time()
        self._discovery_duration = duration
        self.db.set_setting("discovery_started_at", self._discovery_started_at)
        self.db.set_setting("discovery_duration", duration)
        self.db.log_event(
            ACTION_INFO,
            detail=f"Mode découverte activé pendant {duration}s "
                   "(filtrage MAC temporairement désactivé)",
        )
        return {
            "active": True,
            "until": self._discovery_started_at + duration,
            "duration": duration,
        }

    def stop_discovery(self) -> None:
        """Met fin à la fenêtre de découverte et rétablit le filtrage."""
        self.client.set_filter_enabled(True)
        self._discovery_started_at = None
        self._discovery_duration = 0
        self.db.set_setting("discovery_started_at", None)
        self.db.set_setting("discovery_duration", 0)
        self.db.log_event(
            ACTION_INFO, detail="Mode découverte terminé, filtrage MAC réactivé"
        )

    @property
    def discovery_active(self) -> bool:
        return self._discovery_started_at is not None

    def discovery_remaining(self) -> int:
        if self._discovery_started_at is None:
            return 0
        duration = self._discovery_duration or self.config.discovery_window
        return max(0, int(duration - (time.time() - self._discovery_started_at)))

    def restore_discovery_if_needed(self) -> None:
        """Au démarrage : reprend ou referme une fenêtre de découverte.

        Deux cas, pour ne jamais laisser le filtrage MAC désactivé :

        * la fenêtre est arrivée à son terme : on réactive le filtrage ;
        * la fenêtre est encore en cours : on la restaure en mémoire afin que
          la surveillance la referme automatiquement à l'heure prévue. Sans
          cela, un redémarrage pendant la découverte faisait croire à
          l'interface que le mode était inactif : le filtre restait ouvert
          indéfiniment, sans possibilité de le refermer depuis l'écran.
        """
        started = self.db.get_setting("discovery_started_at")
        if not isinstance(started, (int, float)):
            self._discovery_started_at = None
            self._discovery_duration = 0
            return
        duration = self.db.get_setting("discovery_duration")
        if not isinstance(duration, (int, float)) or duration <= 0:
            duration = self.config.discovery_window
        remaining = int(duration - (time.time() - started))
        if remaining <= 0:
            logger.warning(
                "Une fenêtre de découverte avait été interrompue : "
                "le filtrage MAC est réactivé."
            )
            self.client.set_filter_enabled(True)
            self._discovery_started_at = None
            self._discovery_duration = 0
            self.db.set_setting("discovery_started_at", None)
            self.db.set_setting("discovery_duration", 0)
            return

        self._discovery_started_at = float(started)
        self._discovery_duration = int(duration)
        logger.warning(
            "Fenêtre de découverte reprise après redémarrage : "
            "le filtrage MAC sera rétabli dans %ss.", remaining
        )
