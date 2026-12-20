"""Capture du trafic réseau local pour estimer la consommation par appareil.

MacGuard intercepte le trafic en transit sur l'interface locale (sniffing)
afin de comptabiliser, par adresse MAC, les octets reçus (RX) et envoyés (TX).

Deux modes de capture sont supportés :

* **Linux** : socket ``AF_PACKET`` (Ethernet) — les adresses MAC sources et
  destinations sont extraites directement des trames.
* **Windows** : socket brut ``AF_INET``/``IPPROTO_IP`` placé en mode
  promiscuité via l'ioctl ``SIO_RCVALL`` — la couche IP ne fournit pas les
  adresses MAC : elles sont résolues par :meth:`set_resolver` (table ARP du
  système + table des appareils du routeur).

Le sniffing est best-effort : si le socket ne peut pas être créé (absence de
droits administrateur), ``start()`` retourne ``False`` et la surveillance
continue sans capture.
"""

from __future__ import annotations

import logging
import re
import select
import socket
import struct
import subprocess
import sys
import threading
import time
from typing import Callable, Dict, Optional

from .router.parsing import DeviceTraffic

logger = logging.getLogger(__name__)

# Callback de bord : (src_mac, dst_mac, nbytes) -> None
PacketHandler = Callable[[str, str, int], None]
# Résolveur d'adresse IP vers MAC : (ip) -> mac | None
IpResolver = Callable[[str], Optional[str]]

_SIO_RCVALL = getattr(socket, "SIO_RCVALL", 0x98000001)
_RCVALL_ON = 1
_RCVALL_OFF = 0

_RE_ARP = re.compile(
    r"(?P<ip>\d{1,3}(?:\.\d{1,3}){3})\s+"
    r"(?P<mac>[0-9a-fA-F]{2}(?:[-:][0-9a-fA-F]{2}){5})"
)

_RE_MAC = re.compile(r"\b(?:[0-9A-Fa-f]{2}[-:]){5}[0-9A-Fa-f]{2}\b")
_RE_IPV4 = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")

_NON_ROUTABLE = ("127.", "0.", "224.", "239.", "255.")


def _decode_console(raw: bytes) -> str:
    """Décode la sortie d'une commande Windows (OEM/CP437, jamais UTF-8 strict)."""
    if not raw:
        return ""
    for encoding in ("utf-8", "mbcs", "latin-1"):
        try:
            return raw.decode(encoding, errors="replace")
        except (LookupError, UnicodeDecodeError):
            continue
    return raw.decode("latin-1", errors="replace")


def _local_ip_mac_table() -> Dict[str, str]:
    """Table IP locale -> MAC lue dans ``ipconfig /all`` (indépendant de la langue).

    Chaque bloc d'adaptateur contient l'adresse physique puis l'adresse IPv4
    propre à l'interface ; les adresses suivantes (passerelle, DHCP, DNS)
    n'appartiennent pas à l'interface et sont ignorées.
    """
    try:
        out = subprocess.run(
            ["ipconfig", "/all"], stdout=subprocess.PIPE,
            stderr=subprocess.PIPE, timeout=15,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except Exception:  # pragma: no cover - commande indisponible
        return {}

    text = _decode_console(out.stdout or b"")
    table: Dict[str, str] = {}
    for block in re.split(r"\r?\n\s*\r?\n", text):
        mac_match = _RE_MAC.search(block)
        if not mac_match:
            continue
        mac = _normalize_mac(mac_match.group(0))
        ip_match = _RE_IPV4.search(block, mac_match.end())
        if not ip_match:
            continue
        ip = ip_match.group(0)
        if ip.startswith(_NON_ROUTABLE):
            continue
        table[ip] = mac
    return table


def _is_linux() -> bool:
    return sys.platform.startswith("linux")


class TrafficCapture:
    """Capture des paquets IP sur l'interface locale et cumule par MAC."""

    def __init__(self, interface: str = "any",
                 on_packet: Optional[PacketHandler] = None) -> None:
        self.interface = interface
        self.on_packet = on_packet
        self._sock: Optional[socket.socket] = None
        self._running = False
        self._thread: Optional[threading.Thread] = None
        self._lock = threading.Lock()
        self._rx: Dict[str, int] = {}
        self._tx: Dict[str, int] = {}
        self._resolver: Optional[IpResolver] = None
        self._arp_cache: Dict[str, str] = {}
        self._arp_last: float = 0.0
        self._unknown: Dict[str, int] = {}
        self._seen = 0
        self._resolved = 0

    # ------------------------------------------------------------------ résolution

    def set_resolver(self, resolver: Optional[IpResolver]) -> None:
        """Fixe le résolveur IP -> MAC (fourni par le service MacGuard)."""
        self._resolver = resolver

    def resolve(self, ip: str) -> Optional[str]:
        """Résout une adresse IP en MAC : résolveur externe, puis table ARP."""
        if not ip or ip.startswith(("127.", "0.", "224.", "239.", "255.")):
            return None
        if self._resolver is not None:
            try:
                mac = self._resolver(ip)
            except Exception:  # pragma: no cover - robustesse
                mac = None
            if mac:
                return mac
        with self._lock:
            cached = self._arp_cache.get(ip)
        if cached:
            return cached
        self._refresh_arp()
        with self._lock:
            return self._arp_cache.get(ip)

    def _local_ip(self) -> str:
        """Adresse IPv4 locale de l'interface qui rejoint le réseau (ou le routeur)."""
        preferred = (self.interface or "").strip()
        if _looks_like_ipv4(preferred):
            return preferred
        for target in ("192.168.100.1", "8.8.8.8", "1.1.1.1"):
            probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            try:
                probe.connect((target, 80))
                ip = probe.getsockname()[0]
            except OSError:
                ip = ""
            finally:
                probe.close()
            if ip and not ip.startswith("127."):
                return ip
        try:
            for info in socket.getaddrinfo(socket.gethostname(), None,
                                           socket.AF_INET):
                ip = info[4][0]
                if ip and not ip.startswith("127."):
                    return ip
        except OSError:
            pass
        return ""

    def _refresh_arp(self, force: bool = False) -> None:
        """Recharge la table ARP du système (au plus toutes les 10 s)."""
        now = time.monotonic()
        if not force and now - self._arp_last < 10:
            return
        self._arp_last = now
        table: Dict[str, str] = {}

        # 1. Adresses IP locales -> MAC de cette machine (ipconfig /all).
        #    Indispensable : la machine n'apparait pas dans sa propre table ARP.
        table.update(_local_ip_mac_table())

        # 2. Repli : un seul couple IP locale -> uuid.getnode().
        local_ip = self._local_ip()
        if local_ip and local_ip not in table:
            try:
                import uuid
                node = uuid.getnode()
                table[local_ip] = _normalize_mac(
                    ":".join(f"{(node >> shift) & 0xFF:02X}"
                             for shift in range(40, -1, -8)))
            except Exception:  # pragma: no cover - robustesse
                pass

        # 3. Voisins ARP (autres appareils du LAN).
        try:
            out = subprocess.run(
                ["arp", "-a"], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                timeout=10, creationflags=getattr(
                    subprocess, "CREATE_NO_WINDOW", 0),
            )
        except Exception:
            out = None
        if out is not None:
            text = _decode_console(out.stdout or b"")
            for match in _RE_ARP.finditer(text):
                table[match.group("ip")] = _normalize_mac(match.group("mac"))

        if table:
            with self._lock:
                self._arp_cache.update(table)

    # ------------------------------------------------------------------ cycle de vie

    def start(self) -> bool:
        """Démarre la capture. Retourne True si la capture est active."""
        if self._running:
            return True
        sock: Optional[socket.socket] = None
        rcvall = False
        try:
            if _is_linux():
                sock = socket.socket(socket.AF_PACKET, socket.SOCK_RAW,
                                     socket.htons(0x0003))
                sock.bind((self.interface or "any", 0))
            else:
                # Windows : IPPROTO_IP + SIO_RCVALL -> tous les paquets IP.
                # La doc Microsoft impose de bind() sur une adresse locale
                # explicite avant l'ioctl (INADDR_ANY est refuse en 10022).
                local_ip = self._local_ip()
                sock = socket.socket(socket.AF_INET, socket.SOCK_RAW,
                                     socket.IPPROTO_IP)
                if local_ip:
                    try:
                        sock.bind((local_ip, 0))
                    except OSError as exc:
                        logger.info("bind(%s) impossible : %s", local_ip, exc)
                try:
                    sock.ioctl(_SIO_RCVALL, _RCVALL_ON)
                    rcvall = True
                    logger.info("Promiscuité activée sur %s (SIO_RCVALL).",
                                local_ip or "?")
                except OSError as exc:
                    logger.info("SIO_RCVALL indisponible (%s) : socket simple.", exc)
                self._refresh_arp(force=True)
            sock.setblocking(False)
            self._sock = sock
            self._running = True
            self._thread = threading.Thread(target=self._run,
                                            name="macguard-capture",
                                            daemon=True)
            self._thread.start()
            mode = "Ethernet/Linux" if _is_linux() else "IP/Windows (SIO_RCVALL)"
            logger.info("Capture de trafic démarrée (%s, iface=%s).",
                        mode, self.interface)
            return True
        except OSError as exc:
            logger.warning(
                "Capture de trafic impossible : %s. Lancez MacGuard en "
                "administrateur pour activer l'interception.", exc)
            self._running = False
            if sock is not None:
                try:
                    sock.close()
                except OSError:
                    pass
            return False

    def stop(self) -> None:
        """Arrête la capture et libère le socket."""
        self._running = False
        thread = self._thread
        if thread is not None:
            thread.join(timeout=2)
            self._thread = None
        sock = self._sock
        if sock is not None:
            if not _is_linux():
                try:
                    sock.ioctl(_SIO_RCVALL, _RCVALL_OFF)
                except OSError:
                    pass
            try:
                sock.close()
            except OSError:
                pass
            self._sock = None

    @property
    def running(self) -> bool:
        return self._running

    @property
    def stats(self) -> Dict[str, int]:
        """Statistiques de la capture (paquets, résolus, inconnus)."""
        with self._lock:
            return {
                "packets": self._seen,
                "resolved": self._resolved,
                "unknown": len(self._unknown),
            }

    # ------------------------------------------------------------------ état

    @property
    def counters(self) -> Dict[str, Dict[str, int]]:
        """Compteurs cumulés : MAC -> {"rx": octets, "tx": octets}."""
        with self._lock:
            return {
                mac: {"rx": self._rx.get(mac, 0), "tx": self._tx.get(mac, 0)}
                for mac in set(self._rx) | set(self._tx)
            }

    def current_traffic(self) -> Dict[str, DeviceTraffic]:
        """Compteurs courants au format ``MAC -> DeviceTraffic``."""
        with self._lock:
            result: Dict[str, DeviceTraffic] = {}
            for mac in set(self._rx) | set(self._tx):
                rx = self._rx.get(mac, 0)
                tx = self._tx.get(mac, 0)
                result[mac] = DeviceTraffic(mac=mac, rx_bytes=rx,
                                            tx_bytes=tx, total_bytes=rx + tx)
            return result

    def local_mac(self) -> str | None:
        """MAC de la machine locale (interface qui rejoint le réseau)."""
        local_ip = self._local_ip()
        if not local_ip:
            return None
        with self._lock:
            return self._arp_cache.get(local_ip)

    # ------------------------------------------------------------------ boucle

    def _run(self) -> None:
        while self._running:
            sock = self._sock
            if sock is None:
                break
            try:
                readable, _, _ = select.select([sock], [], [], 0.5)
                if not readable:
                    continue
                data = sock.recv(65535)
            except OSError as exc:
                if self._running:
                    logger.warning("Capture interrompue : %s", exc)
                break
            if not data:
                continue
            parsed = self._parse(data)
            if parsed is None:
                continue
            src, dst, nbytes = parsed
            with self._lock:
                self._seen += 1
            src_mac = self.resolve(src)
            dst_mac = self.resolve(dst)
            with self._lock:
                if dst_mac:
                    self._rx[dst_mac] = self._rx.get(dst_mac, 0) + nbytes
                    self._resolved += 1
                if src_mac:
                    self._tx[src_mac] = self._tx.get(src_mac, 0) + nbytes
                    self._resolved += 1
                if not src_mac and not dst_mac:
                    self._unknown[dst] = self._unknown.get(dst, 0) + 1
            if self.on_packet is not None:
                try:
                    self.on_packet(src_mac or src, dst_mac or dst, nbytes)
                except Exception:  # pragma: no cover - robustesse
                    logger.debug("Erreur callback de capture :", exc_info=True)

    def _parse(self, data: bytes) -> Optional[tuple[str, str, int]]:
        """Extrait (src, dst, nbytes) : MAC sur Linux, IP sur Windows."""
        if _is_linux():
            if len(data) < 14:
                return None
            ethertype = struct.unpack("!H", data[12:14])[0]
            if ethertype != 0x0800:  # IPv4 uniquement
                return None
            ip = data[14:]
            info = _parse_ipv4(ip)
            if info is None:
                return None
            src_ip, dst_ip, nbytes = info
            # Sur Linux on renvoie les MAC directement (pas de résolution).
            return _mac_str(data[6:12]), _mac_str(data[0:6]), nbytes

        info = _parse_ipv4(data)
        if info is None:
            return None
        return info

    # ------------------------------------------------------------------ diagnostics

    def diagnose(self) -> Dict[str, object]:
        """Résumé de l'état de la capture (affichable dans l'interface)."""
        return {
            "running": self._running,
            "interface": self.interface,
            "mode": "Ethernet/Linux" if _is_linux() else "IP/Windows",
            **self.stats,
        }


def _parse_ipv4(ip: bytes) -> Optional[tuple[str, str, int]]:
    """Analyse un paquet IPv4 -> (src, dst, longueur_utile)."""
    if len(ip) < 20:
        return None
    version_ihl = ip[0]
    if version_ihl >> 4 != 4:
        return None
    ihl = (version_ihl & 0x0F) * 4
    if ihl < 20 or len(ip) < ihl:
        return None
    total_len = struct.unpack("!H", ip[2:4])[0]
    nbytes = total_len - ihl if total_len >= ihl else len(ip) - ihl
    if nbytes <= 0:
        nbytes = max(0, len(ip) - ihl)
    src = socket.inet_ntoa(ip[12:16])
    dst = socket.inet_ntoa(ip[16:20])
    return src, dst, nbytes


def _mac_str(raw: bytes) -> str:
    """Convertit 6 octets en MAC « AA:BB:CC:DD:EE:FF »."""
    return ":".join(f"{b:02X}" for b in raw)


def _normalize_mac(value: str) -> str:
    """Normalise une MAC en majuscules séparées par des deux-points."""
    hex_only = re.sub(r"[^0-9A-Fa-f]", "", value)
    if len(hex_only) != 12:
        return value.upper()
    return ":".join(hex_only[i:i + 2] for i in range(0, 12, 2)).upper()


def _looks_like_ipv4(value: str) -> bool:
    """Vrai si la chaîne semble être une adresse IPv4."""
    parts = value.split(".")
    if len(parts) != 4:
        return False
    try:
        return all(0 <= int(part) <= 255 for part in parts)
    except ValueError:
        return False
