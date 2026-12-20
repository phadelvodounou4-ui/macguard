"""Tests d'intégration réels (touchent le routeur, mais de façon réversible).

Usage :
    python tests/test_router.py

Le test ajoute une entrée temporaire sur le routeur, vérifie qu'elle apparaît,
la supprime, puis vérifie qu'elle a disparu. L'état du routeur est inchangé
au terme de l'exécution (sauf en cas d'échec au milieu, où la fonction
`finally` restaure l'état).

Prérequis : un fichier `.env` valide à la racine du projet.
"""

from __future__ import annotations

import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from macguard.config import Config          # noqa: E402
from macguard.router import RouterClient   # noqa: E402

TEST_MAC = "02:00:00:00:00:01"
TEST_NAME = "macguard-test"
TEST_SSID = "SSID-5"

failures: list[str] = []


def check(condition: bool, label: str) -> None:
    status = "OK  " if condition else "ÉCHEC"
    print(f"  [{status}] {label}")
    if not condition:
        failures.append(label)


def main() -> int:
    config = Config.load()
    client = RouterClient(config.router_url, config.router_username, config.router_password)

    print("── Test 1 : connexion ─────────────────────")
    client.login()
    check(True, "session ouverte")

    print("\n── Test 2 : lecture de la liste blanche ───")
    before = client.get_whitelist()
    check(bool(before), f"liste blanche lue ({len(before)} entrées)")
    check(
        all(entry.mac == entry.mac.upper() and ":" in entry.mac for entry in before),
        "les MAC sont normalisées (majuscules, séparateur ':')",
    )

    print("\n── Test 3 : état du filtrage ───────────────")
    state = client.get_filter_state()
    check(state.enabled, "le filtrage MAC est détecté comme actif")
    check(state.policy in ("whitelist", "blacklist"), f"politique lue : {state.policy}")

    print("\n── Test 4 : SSID ───────────────────────────")
    ssids = client.get_ssids()
    check(bool(ssids), f"SSID lus ({len(ssids)})")

    print("\n── Test 5 : reconnexion après expiration ───")
    # On simule l'expiration de session en vidant le jar de cookies.
    client._jar.clear()
    client._logged_in = True
    entries = client.get_whitelist()
    check(len(entries) == len(before), "reconnexion automatique après expiration")

    print("\n── Test 6 : ajout / suppression ───────────")
    existing = next((e for e in before if e.mac == TEST_MAC), None)
    created = False
    try:
        client.add_whitelist_entry(TEST_MAC, TEST_SSID, TEST_NAME)
        created = True
        time.sleep(1.5)
        after = client.get_whitelist()
        entry = next((e for e in after if e.mac == TEST_MAC and e.ssid == TEST_SSID), None)
        check(entry is not None, "l'entrée ajoutée apparaît dans la liste blanche")
        check(
            entry is not None and entry.device_name == TEST_NAME,
            "le nom de l'appareil est enregistré",
        )
        check(
            entry is not None and entry.ssid == TEST_SSID,
            "le SSID est enregistré",
        )
    finally:
        if created:
            entry = next(
                (e for e in client.get_whitelist() if e.mac == TEST_MAC and e.ssid == TEST_SSID),
                None,
            )
            if entry is not None:
                client.delete_whitelist_entry(entry.domain)
                time.sleep(1.5)

    final = client.get_whitelist()
    check(
        not any(e.mac == TEST_MAC and e.ssid == TEST_SSID for e in final),
        "l'entrée temporaire a bien été supprimée",
    )
    check(len(final) == len(before), "la liste blanche est revenue à son état initial")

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
