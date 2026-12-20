"""Analyse des réponses HTML/JS du routeur Huawei HG8145V6 (firmware ZTE).

Le routeur n'expose pas d'API JSON : les pages web embarquent du JavaScript
contenant les données. Ce module transforme ces blobs bruts en objets Python
stables, en isolant le fragile (regex) du reste du code.
"""

from __future__ import annotations

import html
import re
from dataclasses import dataclass, field

from .exceptions import RouterParseError

# --- Expressions régulières -----------------------------------------------

RE_JS_ESCAPE = re.compile(r"\\x([0-9A-Fa-f]{2})")
# En JavaScript, un antislash devant un caractère qui n'est pas un échappement
# valide est simplement ignoré : "\[" vaut "[". Le firmware s'en sert pour
# échapper les crochets des traces de journal.
RE_JS_LOOSE_ESCAPE = re.compile(r"\\([^xu0-7\\'\"nrtbfv])")
RE_MAC = re.compile(r"([0-9A-Fa-f]{2}(?:[:-][0-9A-Fa-f]{2}){5})")
RE_MAC_FILTER_ENTRY = re.compile(
    r"new\s+stMacFilter\s*\(\s*"
    r"\"(?P<domain>[^\"]+)\"\s*,\s*"
    r"\"(?P<ssid>[^\"]*)\"\s*,\s*"
    r"\"(?P<name>[^\"]*)\"\s*,\s*"
    r"\"(?P<mac>[^\"]*)\"\s*\)"
)
RE_ATTACH_CONF = re.compile(
    r"new\s+stAttachConf\s*\(\s*\"(?P<domain>[^\"]+)\"\s*,\s*\"?(?P<policy>[^\"\)]+)\"?\s*\)"
)
RE_ONTTOKEN = re.compile(
    r"name=[\"']onttoken[\"'][^>]*?value=[\"'](?P<token>[0-9a-fA-F]+)[\"']"
)
RE_USER_DEVICE = re.compile(r"new\s+USERDevice\s*\((?P<args>[^)]*)\)")
RE_WLAN_INFO = re.compile(r"new\s+stWlanInfo\s*\((?P<args>[^)]*)\)")
RE_LOG_BLOB = re.compile(r"\.value\s*=\s*'(?P<blob>[\s\S]{10,}?)\\?'\s*;")

# Champs des objets USERDevice, dans l'ordre du constructeur du firmware.
USER_DEVICE_FIELDS = (
    "domain",
    "ip_addr",
    "mac",
    "port",
    "ip_type",
    "dev_type",
    "status",
    "port_type",
    "last_seen",
    "hostname",
    "ipv4_enabled",
    "ipv6_enabled",
    "device_type",
    "alias",
    "user_device_type",
    "lease_remaining",
    "real_mac",
)


def decode_js_escapes(text: str) -> str:
    """Décode les échappements ``\\xNN`` utilisés par le firmware.

    Le routeur encode la plupart de ses chaînes JavaScript sous la forme
    ``\\x3a`` (``:``), ``\\x2d`` (``-``), ``\\x20`` (espace)... Les caractères
    escapés à la manière JavaScript (``\\[``, ``\\]``…) sont également
    normalisés, comme le ferait le navigateur.
    """
    decoded = RE_JS_ESCAPE.sub(lambda m: chr(int(m.group(1), 16)), text)
    return RE_JS_LOOSE_ESCAPE.sub(r"\1", decoded)


def normalize_mac(mac: str) -> str:
    """Normalise une adresse MAC en majuscules séparées par ``:``.

    >>> normalize_mac("aa-bb-cc-dd-ee-ff")
    'AA:BB:CC:DD:EE:FF'
    """
    if not mac:
        return ""
    cleaned = re.sub(r"[^0-9A-Fa-f]", "", mac)
    if len(cleaned) != 12:
        return mac.strip().upper()
    return ":".join(cleaned[i:i + 2] for i in range(0, 12, 2)).upper()


def normalize_ssid(value: str) -> str:
    """Normalise un identifiant de SSID dans un format unique ``SSID-N``.

    Le firmware est incohérent : la liste blanche utilise ``SSID-5`` alors que
    la table des appareils utilise ``SSID5``. On uniformise pour pouvoir
    comparer les deux sources.
    """
    text = (value or "").strip()
    match = re.fullmatch(r"(?i)ssid[-_ ]?(\d+)", text)
    if match:
        return f"SSID-{int(match.group(1))}"
    return text


def is_valid_mac(mac: str) -> bool:
    """Vrai si la chaîne est une adresse MAC valide (6 octets hexadécimaux)."""
    return bool(RE_MAC.fullmatch(mac.strip())) and len(re.sub(r"[^0-9A-Fa-f]", "", mac)) == 12


def split_js_args(args: str) -> list[str]:
    """Découpe les arguments d'un appel JS en tenant compte des guillemets."""
    values: list[str] = []
    current: list[str] = []
    in_string = False
    quote_char = ""
    escaped = False

    for char in args:
        if escaped:
            current.append(char)
            escaped = False
            continue
        if char == "\\":
            current.append(char)
            escaped = True
            continue
        if in_string:
            if char == quote_char:
                in_string = False
            else:
                current.append(char)
            continue
        if char in "\"'":
            in_string = True
            quote_char = char
            continue
        if char == ",":
            values.append("".join(current).strip())
            current = []
            continue
        current.append(char)

    values.append("".join(current).strip())
    return values


@dataclass
class WhitelistEntry:
    """Une entrée de la liste blanche Wi-Fi du routeur.

    Le routeur filtre par couple (adresse MAC, SSID) : un même téléphone peut
    être autorisé sur un SSID et refusé sur un autre.
    """

    domain: str
    ssid: str
    device_name: str
    mac: str

    @property
    def index(self) -> int:
        """Numéro d'instance TR-069 de l'entrée (1, 2, 3...)."""
        match = re.search(r"\.(\d+)$", self.domain)
        return int(match.group(1)) if match else 0

    @property
    def ssid_number(self) -> int:
        """Numéro du SSID (1..8) extrait de ``SSID-3`` -> 3."""
        match = re.search(r"(\d+)$", self.ssid)
        return int(match.group(1)) if match else 0


@dataclass
class FilterState:
    """État global du filtrage MAC Wi-Fi du routeur."""

    enabled: bool = False
    policy: str = "blacklist"  # "whitelist" (liste blanche) ou "blacklist"
    per_ssid_policy: dict[str, str] = field(default_factory=dict)

    @property
    def is_whitelist(self) -> bool:
        return self.policy == "whitelist"


@dataclass
class LanDevice:
    """Un appareil connu du routeur (bail DHCP / table des appareils Wi-Fi)."""

    mac: str
    ip_address: str = ""
    ssid: str = ""
    hostname: str = ""
    status: str = ""
    last_seen: str = ""
    device_type: str = ""
    alias: str = ""
    port_type: str = ""
    ip_type: str = ""

    @property
    def is_online(self) -> bool:
        return self.status.lower() == "online"


@dataclass
class SsidInfo:
    """Un SSID Wi-Fi du routeur."""

    internal: str          # identifiant technique, ex. "SSID-5"
    visible_name: str      # nom affiché, ex. "HUAWEI-5G-naY3"
    band: str = ""         # "2.4GHz" / "5GHz"
    enabled: bool = False

    @property
    def number(self) -> int:
        match = re.search(r"(\d+)$", self.internal)
        return int(match.group(1)) if match else 0


@dataclass
class DeviceTraffic:
    """Compteurs de trafic réseau d'un appareil (octets envoyés / reçus)."""

    mac: str
    rx_bytes: int = 0
    tx_bytes: int = 0
    total_bytes: int = 0


def extract_log_text(page_html: str) -> str:
    """Extrait le texte d'un journal embarqué dans une page du routeur.

    Le firmware écrit le journal dans une chaîne JavaScript unique, dont le
    contenu est échappé en ``\\xNN`` et qui se termine par ``\\';``.
    """
    chunks: list[str] = []
    for match in RE_LOG_BLOB.finditer(page_html):
        blob = decode_js_escapes(match.group("blob"))
        # La séquence terminatrice ``\\'`` se retrouve dans le texte décodé.
        if blob.endswith("'"):
            blob = blob[:-1]
        chunks.append(blob)
    return "\n".join(chunks)


def parse_whitelist(page_html: str) -> list[WhitelistEntry]:
    """Extrait la liste blanche Wi-Fi de la page ``wlanmacfilter.asp``."""
    decoded = decode_js_escapes(page_html)
    entries: list[WhitelistEntry] = []
    for match in RE_MAC_FILTER_ENTRY.finditer(decoded):
        mac = normalize_mac(match.group("mac"))
        if not is_valid_mac(mac):
            continue
        entries.append(
            WhitelistEntry(
                domain=match.group("domain"),
                ssid=normalize_ssid(match.group("ssid").strip()),
                device_name=html.unescape(match.group("name")).strip(),
                mac=mac,
            )
        )
    return entries


def parse_filter_state(page_html: str) -> FilterState:
    """Extrait l'état (activé / liste blanche ou noire) de la page de filtrage."""
    decoded = decode_js_escapes(page_html)

    match = re.search(r"var\s+enableFilter\s*=\s*['\"](\d)['\"]", decoded)
    enabled = bool(match and match.group(1) == "1")

    match = re.search(r"var\s+Mode\s*=\s*['\"](\d)['\"]", decoded)
    policy = "whitelist" if (match and match.group(1) == "1") else "blacklist"

    # Politique par SSID : InternetGatewayDevice.LANDevice.1.WLANConfiguration.<n>
    per_ssid: dict[str, str] = {}
    for entry in RE_ATTACH_CONF.finditer(decoded):
        domain = entry.group("domain")
        raw_policy = entry.group("policy").strip()
        try:
            value = int(raw_policy)
        except ValueError:
            continue
        inst_match = re.search(r"WLANConfiguration\.(\d+)", domain)
        if not inst_match:
            continue
        per_ssid[f"SSID-{inst_match.group(1)}"] = "whitelist" if value == 1 else "blacklist"

    return FilterState(enabled=enabled, policy=policy, per_ssid_policy=per_ssid)


def parse_onttoken(page_html: str) -> str:
    """Extrait le jeton CSRF embarqué dans la page (``onttoken``)."""
    match = RE_ONTTOKEN.search(page_html)
    if not match:
        raise RouterParseError(
            "Jeton 'onttoken' introuvable dans la page : session expirée ou "
            "firmware inattendu. Reconnectez-vous au routeur et réessayez."
        )
    return match.group("token")


def parse_lan_devices(devinfo_js: str) -> list[LanDevice]:
    """Analyse le JavaScript ``GetLanUserDevInfo.asp`` (appareils du LAN)."""
    decoded = decode_js_escapes(devinfo_js)
    devices: list[LanDevice] = []
    seen: set[tuple[str, str, str]] = set()

    for match in RE_USER_DEVICE.finditer(decoded):
        args = split_js_args(match.group("args"))
        if len(args) < 10:
            continue

        def value(index: int, default: str = "") -> str:
            return args[index].strip() if index < len(args) else default

        mac = normalize_mac(value(2))
        if not is_valid_mac(mac):
            continue

        # Le firmware renvoie parfois la même table deux fois : on dédoublonne.
        key = (mac, value(1), value(3))
        if key in seen:
            continue
        seen.add(key)

        devices.append(
            LanDevice(
                mac=mac,
                ip_address=value(1),
                ssid=normalize_ssid(value(3)),
                ip_type=value(4),
                device_type=value(5),
                status=value(6),
                port_type=value(7),
                last_seen=value(8),
                hostname=value(9),
                alias=value(13),
            )
        )
    return devices


def parse_wlan_info(wlan_list_js: str) -> list[SsidInfo]:
    """Analyse le JavaScript ``wlan_list.asp`` (liste des SSID du routeur).

    Le firmware expose ``WlanInfo`` (instances actives) et ``WlanList``
    (instances 1..16, avec le nom technique ``SSID<n>``).
    """
    decoded = decode_js_escapes(wlan_list_js)
    ssids: dict[str, SsidInfo] = {}

    # Instances actives : domaine, nom interne, nom visible, enable, band...
    for match in RE_WLAN_INFO.finditer(decoded):
        args = split_js_args(match.group("args"))
        if len(args) < 6:
            continue
        domain = args[0].strip()
        visible = html.unescape(args[2].strip())
        band = args[5].strip()
        inst_match = re.search(r"WLANConfiguration\.(\d+)", domain)
        if not inst_match:
            continue
        number = int(inst_match.group(1))
        ssids[f"SSID-{number}"] = SsidInfo(
            internal=f"SSID-{number}",
            visible_name=visible,
            band=band,
            enabled=args[3].strip() == "1" and args[4].strip() == "1",
        )

    # `WlanList` donne le nom technique de toutes les instances (1..16).
    for match in re.finditer(r"WlanList\[\s*(\w+)\s*\]\s*=\s*new\s+stWlanInfo", decoded):
        pass  # INFO : indices calculés par le firmware, non utiles ici.

    return sorted(ssids.values(), key=lambda s: s.number)


def parse_traffic_stats(body: str) -> dict[str, DeviceTraffic]:
    """Extrait les compteurs de trafic par appareil depuis une page du routeur.

    Tolérant : chaque ligne contenant une adresse MAC et des nombres
    d'octets (reçus puis envoyés) est interprétée comme un échantillon de
    trafic pour cette appareil. Renvoie un dictionnaire ``MAC -> DeviceTraffic``.

    Exemple de ligne attendue (format du firmware, à valider) :

        2026-11-13 13:05:37 [Debug][Debug-Log] mac[b6-98-81-24-56-9d], rx[1024], tx[2048]
    """
    stats: dict[str, DeviceTraffic] = {}
    for raw_line in body.splitlines():
        line = decode_js_escapes(raw_line)
        mac_match = RE_MAC.search(line)
        if not mac_match:
            continue
        mac = normalize_mac(mac_match.group(1))
        if not is_valid_mac(mac):
            continue
        numbers = [int(value) for value in re.findall(r"\d+", line[mac_match.end():])]
        rx = numbers[0] if numbers else 0
        tx = numbers[1] if len(numbers) > 1 else 0
        total = rx + tx if (rx or tx) else (numbers[0] if numbers else 0)
        stats[mac] = DeviceTraffic(mac=mac, rx_bytes=rx, tx_bytes=tx, total_bytes=total)
    return stats


def parse_mac_from_log(text: str) -> list[tuple[str, str]]:
    """Extrait les couples (horodatage, MAC) des lignes de journal DHCP.

    Le journal de débogage du routeur contient des lignes de la forme::

        2026-11-12 05:54:37 [Debug][Debug-Log] static:[dhcpd]receive Request,
        xid[f8592a93], mac[b6-98-81-24-*-*], requestip[192.168.100.17]

    Le firmware masque les 3 derniers octets ; on reconstruit au mieux la MAC
    à partir des informations de la table des appareils.
    """
    results: list[tuple[str, str]] = []
    pattern = re.compile(
        r"(?P<ts>\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}).*?mac\[(?P<mac>[0-9a-fA-F]{2}(?:-[0-9a-fA-F]{2}){2})-[^\]]*\]"
    )
    for line in text.splitlines():
        match = pattern.search(line)
        if match:
            results.append((match.group("ts"), normalize_mac(match.group("mac"))))
    return results
