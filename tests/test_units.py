"""Tests unitaires (hors ligne) : normalisation, analyse, base OUI.

Usage :
    python tests/test_units.py
"""

from __future__ import annotations

import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from macguard.db import Database  # noqa: E402
from macguard.oui import is_locally_administered, looks_randomized  # noqa: E402
from macguard.service import Expiration, parse_moment  # noqa: E402
from macguard.router.parsing import (                                      # noqa: E402
    decode_js_escapes,
    extract_log_text,
    is_valid_mac,
    normalize_mac,
    normalize_ssid,
    parse_filter_state,
    parse_lan_devices,
    parse_traffic_stats,
    parse_whitelist,
    parse_wlan_info,
)

failures: list[str] = []


def check(condition: bool, label: str) -> None:
    status = "OK  " if condition else "ÉCHEC"
    print(f"  [{status}] {label}")
    if not condition:
        failures.append(label)


def test_normalize_mac() -> None:
    print("── Normalisation des MAC ──────────────────")
    check(normalize_mac("aa-bb-cc-dd-ee-ff") == "AA:BB:CC:DD:EE:FF", "tirets -> ':'")
    check(normalize_mac("5c:5f:67:e8:33:4d") == "5C:5F:67:E8:33:4D", "minuscules -> majuscules")
    check(normalize_mac("B6:98:81:24:56:9D") == "B6:98:81:24:56:9D", "déjà normalisée")
    check(is_valid_mac("AA:BB:CC:DD:EE:FF"), "MAC valide acceptée")
    check(not is_valid_mac("AA:BB:CC:DD:EE"), "MAC trop courte refusée")
    check(not is_valid_mac("ZZ:BB:CC:DD:EE:FF"), "MAC non hexadécimale refusée")


def test_normalize_ssid() -> None:
    print("\n── Normalisation des SSID ──────────────────")
    check(normalize_ssid("SSID5") == "SSID-5", "SSID5 -> SSID-5")
    check(normalize_ssid("SSID-5") == "SSID-5", "SSID-5 inchangé")
    check(normalize_ssid("ssid1") == "SSID-1", "ssid1 -> SSID-1")
    check(normalize_ssid("") == "", "chaîne vide tolérée")


def test_decode_escapes() -> None:
    print("\n── Décodage des échappements JS ───────────")
    check(decode_js_escapes(r"5c\x3a5f\x3a67") == "5c:5f:67", r"\x3a -> ':'")
    check(decode_js_escapes(r"SSID\x2d5") == "SSID-5", r"\x2d -> '-'")


def test_parse_whitelist() -> None:
    print("\n── Analyse de la liste blanche ────────────")
    page = (
        'var MacFilterSrc = new Array('
        'new stMacFilter("InternetGatewayDevice.X_HW_Security.WLANMacFilter.1",'
        '"SSID\\x2d5","DESKTOP\\x2dAMDUFRG","5c\\x3a5f\\x3a67\\x3ae8\\x3a33\\x3a4d"),'
        'new stMacFilter("InternetGatewayDevice.X_HW_Security.WLANMacFilter.2",'
        '"SSID\\x2d1","","B6\\x3a98\\x3a81\\x3a24\\x3a56\\x3a9D"),null)'
    )
    entries = parse_whitelist(page)
    check(len(entries) == 2, "2 entrées extraites")
    check(entries[0].mac == "5C:5F:67:E8:33:4D", "MAC normalisée")
    check(entries[0].ssid == "SSID-5", "SSID normalisé")
    check(entries[0].device_name == "DESKTOP-AMDUFRG", "nom décodé")
    check(entries[1].index == 2, "numéro d'instance extrait")


def test_parse_filter_state() -> None:
    print("\n── Analyse de l'état du filtrage ──────────")
    page = "var enableFilter = '1'; var Mode = '1';"
    state = parse_filter_state(page)
    check(state.enabled, "filtrage actif détecté")
    check(state.is_whitelist, "liste blanche détectée")

    state = parse_filter_state("var enableFilter = '0'; var Mode = '0';")
    check(not state.enabled, "filtrage désactivé détecté")
    check(not state.is_whitelist, "liste noire détectée")


def test_parse_lan_devices() -> None:
    print("\n── Analyse des appareils du LAN ────────────")
    js = (
        'var UserDevinfo = new Array(new USERDevice('
        '"InternetGatewayDevice.LANDevice.1.X_HW_UserDev.1","192\\x2e168\\x2e100\\x2e17",'
        '"b6\\x3a98\\x3a81\\x3a24\\x3a56\\x3a9d","SSID5","DHCP","","Offline","WIFI",'
        '"3\\x3a45","iPhone","1","1","0","","0","47960"),null)'
    )
    devices = parse_lan_devices(js)
    check(len(devices) == 1, "1 appareil extrait")
    check(devices[0].ip_address == "192.168.100.17", "IP décodée")
    check(devices[0].ssid == "SSID-5", "SSID normalisé")
    check(devices[0].hostname == "iPhone", "hostname décodé")
    check(not devices[0].is_online, "statut Offline respecté")


def test_parse_wlan_info() -> None:
    print("\n── Analyse des SSID ───────────────────────")
    js = (
        'var WlanInfo = dealArrayIfEmpty(new Array(new stWlanInfo('
        '"InternetGatewayDevice.LANDevice.1.WLANConfiguration.1","ath0",'
        '"Dieu\\x20voit\\x20tous","1","1","2.4GHz"),null));'
    )
    ssids = parse_wlan_info(js)
    check(len(ssids) == 1, "1 SSID extrait")
    check(ssids[0].internal == "SSID-1", "identifiant interne correct")
    check(ssids[0].visible_name == "Dieu voit tous", "nom visible décodé")
    check(ssids[0].enabled, "SSID actif détecté")


def test_extract_log() -> None:
    print("\n── Extraction du journal ───────────────────")
    # Reproduit fidèlement la fin d'une page de journal du firmware :
    # le contenu est échappé en \xNN et la chaîne se termine par « \' ».
    page = (
        "document.getElementById('logarea').value='Manufacturer\\x3aHuawei\\x20Co\\x2e\\x2c\\x20Ltd\\x3b"
        "\\x0d\\x0a2026\\x2d11\\x2d12\\x2005\\x3a54\\x3a37\\x20[Debug][Debug\\x2dLog]\\x20"
        "mac\\[b6\\x2d98\\x2d81\\x2d\\x5d\\';"
    )
    log = extract_log_text(page)
    check("Manufacturer:Huawei" in log, "journal décodé")
    check("2026-11-12 05:54:37" in log, "horodatage décodé")
    check("mac[b6-98-81-" in log, "trace DHCP décodée")


def test_parse_traffic_stats() -> None:
    print("\n── Analyse du trafic réseau ────────────────")
    stats = parse_traffic_stats("2026-11-13 13:05:37 [Debug][Debug-Log] mac[b6-98-81-24-56-9d], rx[1024], tx[2048]")
    check("B6:98:81:24:56:9D" in stats, "MAC normalisée dans le résultat")
    check(stats["B6:98:81:24:56:9D"].rx_bytes == 1024, "octets reçus (rx) extraits")
    check(stats["B6:98:81:24:56:9D"].tx_bytes == 2048, "octets envoyés (tx) extraits")
    check(stats["B6:98:81:24:56:9D"].total_bytes == 3072, "total (rx+tx) calculé")

    stats = parse_traffic_stats("")
    check(len(stats) == 0, "corps vide -> dict vide")


def test_private_mac() -> None:
    print("\n── Adresses MAC privées ───────────────────")
    check(is_locally_administered("B6:98:81:24:56:9D"), "B6:… est une adresse locale")
    check(is_locally_administered("02:11:22:33:44:55"), "02:… est une adresse locale")
    check(not is_locally_administered("5C:5F:67:E8:33:4D"), "5C:5F… est une MAC constructeur")
    check(
        not is_locally_administered("A0:1B:9E:6C:20:C6"),
        "A0:1B… est une MAC constructeur (Samsung), pas une adresse privée",
    )
    check(looks_randomized("B6:98:81:24:56:9D"), "B6:… ressemble à une MAC aléatoire")
    check(not looks_randomized("A0:1B:9E:6C:20:C6"), "A0:1B… n'est pas une MAC aléatoire")


def test_expiration_window() -> None:
    print("\n── Fins d'accès ───────────────────────────")
    parsed = parse_moment("2026-12-05T22:30")
    check(parsed.tzinfo is not None, "date/heure locale convertie en instant")
    check(parsed.astimezone().strftime("%Y-%m-%d %H:%M") == "2026-12-05 22:30",
          "heure locale conservée")
    try:
        parse_moment("pas une date")
        check(False, "date invalide refusée")
    except ValueError:
        check(True, "date invalide refusée")
    try:
        parse_moment("")
        check(False, "date vide refusée")
    except ValueError:
        check(True, "date vide refusée")

    now = datetime(2026, 12, 5, 22, 0, tzinfo=timezone.utc)
    later = Expiration("AA:BB:CC:DD:EE:FF", "SSID-1", now.isoformat(),
                       (now + timedelta(hours=2)).isoformat())
    check(not later.is_expired(now), "fin future : non expiré")
    check(later.remaining_seconds(now) == 7200, "temps restant calculé")
    check(later.is_expired(now + timedelta(hours=3)), "fin passée : expiré")
    check(later.remaining_seconds(now + timedelta(hours=3)) == 0,
          "temps restant nul une fois expiré")


def test_expiration_db() -> None:
    print("\n── Base des fins d'accès ──────────────────")
    with tempfile.TemporaryDirectory() as folder:
        database = Database(Path(folder) / "test.db")
        database.upsert_expiration(
            "AA:BB:CC:DD:EE:FF", "SSID-1",
            "2026-12-01T10:00:00+00:00", "2026-12-05T21:00:00+00:00",
        )

        row = database.get_expiration("AA:BB:CC:DD:EE:FF", "SSID-1")
        check(row is not None, "fin d'accès enregistrée")
        check(row["expires_at"] == "2026-12-05T21:00:00+00:00", "date conservée")
        check(row["authorized_at"] == "2026-12-01T10:00:00+00:00",
              "date d'autorisation conservée")

        database.upsert_expiration(
            "AA:BB:CC:DD:EE:FF", "SSID-1",
            "2026-12-01T10:00:00+00:00", "2026-12-07T08:00:00+00:00",
        )
        row = database.get_expiration("AA:BB:CC:DD:EE:FF", "SSID-1")
        check(row["expires_at"] == "2026-12-07T08:00:00+00:00", "fin d'accès remplacée")

        check(len(database.list_expirations()) == 1, "une seule fin d'accès listée")
        database.delete_expiration("AA:BB:CC:DD:EE:FF", "SSID-1")
        check(database.get_expiration("AA:BB:CC:DD:EE:FF", "SSID-1") is None,
              "fin d'accès supprimée")
        database.close()


def main() -> int:
    test_normalize_mac()
    test_normalize_ssid()
    test_decode_escapes()
    test_parse_whitelist()
    test_parse_filter_state()
    test_parse_lan_devices()
    test_parse_wlan_info()
    test_extract_log()
    test_parse_traffic_stats()
    test_private_mac()
    test_expiration_window()
    test_expiration_db()

    print("\n── Résultat ───────────────────────────────")
    if failures:
        print(f"{len(failures)} test(s) en échec :")
        for failure in failures:
            print(f"  - {failure}")
        return 1
    print("Tous les tests sont passés.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
