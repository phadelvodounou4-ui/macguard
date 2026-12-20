"""Tests hors ligne des fins d'accès (aucun routeur réel).

Deux volets :

* ``test_apply`` : le service retire réellement l'entrée d'un routeur simulé
  quand la date/heure de fin est atteinte, sans boucle ni doublon ;
* ``test_http`` : l'API ``/api/expiration`` et l'exposition dans ``/api/state``.

Usage :
    python tests/test_expirations.py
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
    print("── Application des fins d'accès ───────────")
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        service, client, db = make_service(
            folder, [WhitelistEntry("dom.1", SSID, "Tablette", MAC)]
        )
        db.upsert_device(MAC, SSID, name="Tablette", status=STATUS_ALLOWED, source="test")

        past = datetime.now(timezone.utc) - timedelta(minutes=5)
        future = datetime.now(timezone.utc) + timedelta(hours=2)

        # Une fin d'accès dans le futur ne coupe rien.
        db.upsert_expiration(MAC, SSID, utc_now(), iso(future))
        service.apply_expirations()
        check(bool(client.entries), "dans le futur : autorisation conservée")

        # Fin atteinte : retrait de la liste blanche.
        db.upsert_expiration(MAC, SSID, utc_now(), iso(past))
        service.apply_expirations()
        check(not client.entries, "fin atteinte : autorisation retirée")
        check(db.get_device(MAC, SSID)["status"] == STATUS_EXPIRED,
              "fin atteinte : statut « expiré »")

        # Pas de suppression en boucle.
        service.apply_expirations()
        check(client.calls.count(("delete", "dom.1", "")) == 1,
              "fin atteinte : pas de suppression en boucle")

        # Suppression de la fin d'accès : l'appareil est rétabli.
        service.delete_expiration(MAC, SSID)
        check(bool(client.entries), "suppression : autorisation rétablie")
        check(db.get_device(MAC, SSID)["status"] == STATUS_ALLOWED,
              "suppression : statut « autorisé »")

        # Une box en liste noire ne doit pas être modifiée.
        client.policy = "blacklist"
        db.upsert_expiration(MAC, SSID, utc_now(), iso(past))
        before = list(client.calls)
        service.apply_expirations()
        check(client.calls == before, "liste noire : aucune modification du routeur")
        client.policy = "whitelist"

        # Validation de la saisie.
        for label, args in (
            ("MAC invalide refusée", ("nope", SSID, iso(future))),
            ("date passée refusée", (MAC, SSID, iso(past))),
            ("date vide refusée", (MAC, SSID, "")),
        ):
            try:
                service.set_expiration(*args)
                check(False, label)
            except ValueError:
                check(True, label)

        # Un appareil inconnu ne peut pas être programmé.
        try:
            service.set_expiration("11:22:33:44:55:66", SSID, iso(future))
            check(False, "appareil inconnu refusé")
        except ValueError:
            check(True, "appareil inconnu refusé")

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
    print("\n── API des fins d'accès ───────────────────")
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        service, client, db = make_service(
            folder, [WhitelistEntry("dom.1", SSID, "Tablette", MAC)]
        )
        db.upsert_device(MAC, SSID, name="Tablette", status=STATUS_ALLOWED, source="test")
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

            status, _ = api_request(
                opener, base + "/api/login", "POST", {"password": "secret-test"}
            )
            check(status == 200, "connexion à l'interface")

            status, data = api_request(opener, base + "/api/state")
            check(status == 200 and data.get("expirations") == [],
                  "aucune fin d'accès au départ")

            future = datetime.now(timezone.utc) + timedelta(hours=3)
            payload = {"mac": MAC, "ssid": SSID, "expires_at": iso(future)}
            status, data = api_request(opener, base + "/api/expiration", "POST", payload)
            check(status == 200 and data.get("expiration", {}).get("mac") == MAC,
                  "programmation d'une fin d'accès")

            status, data = api_request(opener, base + "/api/state")
            check(len(data.get("expirations", [])) == 1,
                  "fin d'accès exposée dans l'état")

            status, error = api_request(
                opener, base + "/api/expiration", "POST",
                {**payload, "expires_at": iso(datetime.now(timezone.utc) - timedelta(hours=1))},
            )
            check(status == 400 and "futur" in error.get("error", "").lower(),
                  "date passée refusée par l'API")

            status, _ = api_request(
                opener, base + "/api/expiration", "POST",
                {**payload, "expires_at": "pas une date"},
            )
            check(status == 400, "date invalide refusée par l'API")

            status, _ = api_request(
                opener, base + "/api/expiration/delete", "POST",
                {"mac": MAC, "ssid": SSID},
            )
            check(status == 200, "suppression de la fin d'accès")
            status, data = api_request(opener, base + "/api/state")
            check(data.get("expirations") == [], "fin d'accès supprimée de l'état")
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
    print("Tous les tests des fins d'accès passent.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
