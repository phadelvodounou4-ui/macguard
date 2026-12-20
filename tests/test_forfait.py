"""Tests hors ligne du forfait « 24 h de connexion valable 48 h ».

Deux volets :

* ``test_apply`` : activation du forfait, accumulation du temps de connexion
  (uniquement quand l'appareil est connecté), épuisement du budget, coupure ;
* ``test_http`` : l'API ``/api/forfait`` et l'exposition dans ``/api/state``.

Usage :
    python tests/test_forfait.py
"""

from __future__ import annotations

import http.cookiejar
import json
import sys
import tempfile
import threading
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from macguard.config import Config  # noqa: E402
from macguard.db import (  # noqa: E402
    STATUS_ALLOWED,
    STATUS_EXPIRED,
    Database,
    utc_now,
)
from macguard.router.parsing import (  # noqa: E402
    FilterState,
    LanDevice,
    SsidInfo,
    WhitelistEntry,
)
from macguard.service import MacGuardService  # noqa: E402
from macguard.web.server import create_server  # noqa: E402

MAC = "AA:BB:CC:DD:EE:FF"
SSID = "SSID-1"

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
    """Routeur simulé : liste blanche en mémoire."""

    is_logged_in = True

    def __init__(self, entries: list[WhitelistEntry] | None = None) -> None:
        self.entries = list(entries or [])
        self.calls: list[tuple[str, str, str]] = []
        self.enabled = True
        self.policy = "whitelist"

    def get_filter_state(self) -> FilterState:
        return FilterState(enabled=self.enabled, policy=self.policy)

    def get_whitelist(self) -> list[WhitelistEntry]:
        return list(self.entries)

    def get_lan_devices(self) -> list[LanDevice]:
        return [
            LanDevice(mac=MAC, ip_address="192.168.1.10", ssid=SSID,
                      hostname="Tablette", status="Online")
        ]

    def get_ssids(self) -> list[SsidInfo]:
        return [SsidInfo(internal=SSID, visible_name="Réseau test",
                         band="2.4GHz", enabled=True)]

    def get_traffic_stats(self) -> dict:
        return {}

    def add_whitelist_entry(self, mac: str, ssid: str, device_name: str = "") -> None:
        self.calls.append(("add", mac, ssid))
        self.entries.append(
            WhitelistEntry(
                domain=f"dom.{len(self.entries) + 1}",
                ssid=ssid,
                device_name=device_name,
                mac=mac,
            )
        )

    def delete_whitelist_entry(self, domain: str) -> None:
        self.calls.append(("delete", domain, ""))
        self.entries = [entry for entry in self.entries if entry.domain != domain]

    def logout(self) -> bool:
        return True


class FakeMonitor:
    last_error = ""
    last_run = 0.0
    interval = 15
    traffic: dict = {}
    last_snapshot: dict = {}

    def stop(self) -> None:
        pass

    def start(self) -> None:
        pass


def make_service(folder: Path, entries=None) -> tuple[MacGuardService, FakeClient, Database]:
    db = Database(folder / "test.db")
    client = FakeClient(entries)
    config = Config(
        router_url="http://127.0.0.1:1",
        web_host="127.0.0.1",
        web_port=8091,
        web_password="secret-test",
        max_devices=5,
    )
    config.db_path = folder / "test.db"
    return MacGuardService(config, client, db, FakeOui()), client, db


def iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).replace(microsecond=0).isoformat()


def test_apply() -> None:
    print("── Application du forfait ───────────────────")
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        service, client, db = make_service(
            folder, [WhitelistEntry("dom.1", SSID, "Tablette", MAC)]
        )
        db.upsert_device(MAC, SSID, name="Tablette", status=STATUS_ALLOWED, source="test")

        forfait = service.set_forfait(MAC, SSID, 86400, 172800)
        check(forfait.get("budget_seconds") == 86400,
              "forfait : budget de 24 h appliqué")
        check(forfait.get("used_seconds") == 0,
              "forfait : temps de connexion initial à zéro")
        check(bool(client.entries), "forfait : autorisation conservée")

        entries = service.get_expirations()
        check(bool(entries) and entries[0].get("forfait") is True,
              "forfait visible dans l'état (liste)")
        check(bool(entries) and entries[0].get("valid") is True,
              "forfait : accès encore valable")

        # Petit budget pour aller vite : 1 h de connexion valable 2 h.
        service.set_forfait(MAC, SSID, 3600, 7200)

        now = datetime.now(timezone.utc)
        service._usage_samples[(MAC, SSID)] = now - timedelta(seconds=1800)
        service.accumulate_usage({(MAC, SSID)}, now)
        check(int((service.get_expiration(MAC, SSID) or {}).get("used_seconds") or 0) == 1800,
              "accumulation : 30 min connectés comptés")

        # Déconnecté : le temps de connexion ne s'accumule pas.
        service.accumulate_usage(set(), now)
        check(int((service.get_expiration(MAC, SSID) or {}).get("used_seconds") or 0) == 1800,
              "déconnecté : pas d'accumulation")

        # Reconnecté : l'accumulation reprend et atteint le budget.
        service._usage_samples[(MAC, SSID)] = now - timedelta(seconds=1800)
        service.accumulate_usage({(MAC, SSID)}, now + timedelta(seconds=1800))
        check(int((service.get_expiration(MAC, SSID) or {}).get("used_seconds") or 0) == 3600,
              "budget de 1 h atteint")

        # Budget épuisé : la coupure est effective.
        service.apply_expirations()
        check(not client.entries, "budget épuisé : autorisation retirée")
        check(db.get_device(MAC, SSID)["status"] == STATUS_EXPIRED,
              "budget épuisé : statut « expiré »")

        # Une nouvelle fin d'accès (sans forfait) réinitialise le budget.
        service.delete_expiration(MAC, SSID)
        check((service.get_expiration(MAC, SSID) or {}).get("budget_seconds") in (None, 0),
              "suppression : budget réinitialisé")

        db.close()


def api_request(opener, url: str, method: str = "GET", payload=None):
    data = json.dumps(payload).encode() if payload is not None else None
    headers = {"Content-Type": "application/json"} if data else {}
    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with opener.open(request, timeout=10) as response:
            return response.status, json.loads(response.read().decode())
    except urllib.error.HTTPError as exc:
        return exc.code, json.loads(exc.read().decode())


def test_http() -> None:
    print("\n── API du forfait ──────────────────────────")
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        service, client, db = make_service(
            folder, [WhitelistEntry("dom.1", SSID, "Tablette", MAC)]
        )
        db.upsert_device(MAC, SSID, name="Tablette", status=STATUS_ALLOWED, source="test")
        db.upsert_device("11:22:33:44:55:66", SSID, name="En attente",
                         status="pending", source="test")
        service.config.web_port = 0
        server = create_server(service.config, service, db, FakeMonitor())
        port = server.server_address[1]
        threading.Thread(target=server.serve_forever, daemon=True).start()

        jar = http.cookiejar.CookieJar()
        opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
        base = f"http://127.0.0.1:{port}"

        try:
            status, _ = api_request(opener, base + "/api/state")
            check(status == 401, "état protégé sans authentification")

            status, _ = api_request(opener, base + "/api/login", "POST", {"password": "secret-test"})
            check(status == 200, "connexion à l'interface")

            status, data = api_request(opener, base + "/api/state")
            check(status == 200 and data.get("expirations") == [],
                  "aucun forfait au départ")

            status, data = api_request(
                opener, base + "/api/forfait", "POST",
                {"mac": MAC, "ssid": SSID, "budget_seconds": 86400, "valid_seconds": 172800},
            )
            check(status == 200 and data.get("forfait", {}).get("budget_seconds") == 86400,
                  "activation d'un forfait via l'API")

            status, data = api_request(opener, base + "/api/state")
            expirations = data.get("expirations") or []
            check(len(expirations) == 1 and expirations[0].get("forfait") is True,
                  "forfait exposé dans l'état")

            status, error = api_request(
                opener, base + "/api/forfait", "POST", {"budget_seconds": 86400}
            )
            check(status == 400, "forfait : MAC et SSID obligatoires")

            status, error = api_request(
                opener, base + "/api/forfait", "POST",
                {"mac": "nope", "ssid": SSID, "budget_seconds": 86400, "valid_seconds": 172800},
            )
            check(status == 400, "forfait : MAC invalide refusé")

            status, error = api_request(
                opener, base + "/api/forfait", "POST",
                {"mac": "11:22:33:44:55:66", "ssid": SSID, "budget_seconds": 86400, "valid_seconds": 172800},
            )
            check(status == 400, "forfait : appareil en attente refusé")
        finally:
            server.shutdown()
            server.server_close()
            db.close()


def main() -> int:
    test_apply()
    test_http()
    print()
    if failures:
        print(f"{len(failures)} test(s) en échec :")
        for failure in failures:
            print(f"  - {failure}")
        return 1
    print("Tous les tests du forfait passent.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
