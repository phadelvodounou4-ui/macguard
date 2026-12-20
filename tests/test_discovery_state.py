"""Tests hors ligne du mode découverte (aucun routeur réel).

Vérifie deux régressions :

* une fenêtre de découverte encore en cours survit à un redémarrage : elle
  est reprise en mémoire puis refermée à l'heure prévue, au lieu de laisser
  le filtrage MAC désactivé sans fin ;
* la détection des appareils a lieu *avant* le rétablissement du filtrage,
  pour ne pas perdre un appareil que le routeur retirerait de sa table.

Usage :
    python tests/test_discovery_state.py
"""

from __future__ import annotations

import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from macguard.config import Config  # noqa: E402
from macguard.db import Database  # noqa: E402
from macguard.monitor import Monitor  # noqa: E402
from macguard.router.parsing import FilterState  # noqa: E402
from macguard.service import MacGuardService  # noqa: E402

failures: list[str] = []


def check(condition: bool, label: str) -> None:
    status = "OK  " if condition else "ÉCHEC"
    print(f"  [{status}] {label}")
    if not condition:
        failures.append(label)


class FakeOui:
    vendors: dict[str, str] = {}

    def describe(self, mac: str) -> str:
        return "FakeVendor"


class FakeClient:
    is_logged_in = True

    def __init__(self) -> None:
        self.filter_enabled = True

    def get_filter_state(self) -> FilterState:
        return FilterState(enabled=self.filter_enabled, policy="whitelist")

    def set_filter_enabled(self, enabled: bool) -> None:
        self.filter_enabled = enabled


def make_service(folder: Path) -> tuple[MacGuardService, FakeClient, Database]:
    db = Database(folder / "test.db")
    client = FakeClient()
    config = Config(
        router_url="http://127.0.0.1:1",
        web_host="127.0.0.1",
        web_port=8092,
        web_password="secret-test",
        max_devices=5,
    )
    config.db_path = folder / "test.db"
    service = MacGuardService(config, client, db, FakeOui())
    return service, client, db


def test_restore() -> None:
    print("── Reprise après redémarrage ──────────────")
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)

        # 1. Fenêtre interrompue et déjà expirée : le filtre doit être rétabli.
        service, client, db = make_service(folder)
        client.filter_enabled = False
        db.set_setting("discovery_started_at", time.time() - 120)
        db.set_setting("discovery_duration", 60)
        service.restore_discovery_if_needed()
        check(client.filter_enabled, "fenêtre expirée : filtrage réactivé")
        check(not service.discovery_active, "fenêtre expirée : mode inactif")
        check(db.get_setting("discovery_started_at") is None,
              "fenêtre expirée : état persistant nettoyé")
        db.close()

        # 2. Fenêtre encore en cours : elle doit être reprise en mémoire.
        service, client, db = make_service(folder)
        client.filter_enabled = False
        db.set_setting("discovery_started_at", time.time() - 10)
        db.set_setting("discovery_duration", 60)
        service.restore_discovery_if_needed()
        check(service.discovery_active, "fenêtre en cours : mode repris")
        check(40 <= service.discovery_remaining() <= 50,
              "fenêtre en cours : temps restant conservé")
        check(not client.filter_enabled,
              "fenêtre en cours : filtrage toujours ouvert")
        service.stop_discovery()
        check(client.filter_enabled, "arrêt manuel : filtrage réactivé")
        db.close()


class FakeService:
    """Service minimal pour piloter un cycle de surveillance."""

    monitoring_enabled = True

    def __init__(self) -> None:
        self.order: list[str] = []
        self.discovery_active = True
        self.filter_enabled = False

    def discovery_remaining(self) -> int:
        return 0

    def get_whitelist(self):
        return []

    def get_router_devices(self):
        return []

    def apply_expirations(self, entries=None) -> None:
        pass

    def pending_devices(self):
        self.order.append("detect")
        return []

    def stop_discovery(self) -> None:
        self.order.append("stop")
        self.discovery_active = False
        self.filter_enabled = True

    def refresh_ip_mac_map(self) -> None:
        pass

    @property
    def capture_running(self) -> bool:
        return False

    def get_traffic_stats(self) -> dict:
        return {}

    def update_traffic(self, traffic) -> None:
        pass


class FakeDb:
    def upsert_device(self, *args, **kwargs) -> None:
        pass


def test_detect_before_filter() -> None:
    print("\n── Ordre détection / fermeture ────────────")
    service = FakeService()
    monitor = Monitor(service, FakeDb(), interval=15)  # type: ignore[arg-type]
    monitor.tick()
    check(service.order == ["detect", "stop"],
          "les appareils sont détectés avant la réactivation du filtrage")
    check(service.filter_enabled, "le filtrage est réactivé après la détection")


if __name__ == "__main__":
    test_restore()
    test_detect_before_filter()
    print()
    if failures:
        print(f"ÉCHEC : {len(failures)} vérification(s) en erreur.")
        raise SystemExit(1)
    print("=> Mode découverte : tout est OK.")
