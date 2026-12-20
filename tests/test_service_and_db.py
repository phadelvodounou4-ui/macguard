"""Tests de la base SQLite et de la logique de service (sans routeur).

Couvre les opérations utilisées par l'interface web : appareils, événements,
réglages, fins d'accès (dont forfaits) et historique de trafic.
"""

from __future__ import annotations

import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from macguard.db import (  # noqa: E402
    ACTION_ALLOWED,
    STATUS_ALLOWED,
    STATUS_PENDING,
    Database,
)
from macguard.service import (  # noqa: E402
    Expiration,
    format_moment,
    is_locally_administered,
    looks_randomized,
    normalize_mac,
    parse_moment,
)

MAC = "AA:BB:CC:DD:EE:FF"
SSID = "SSID-5"


class DatabaseTestCase(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.db = Database(Path(self._tmp.name) / "macguard-test.db")
        self.addCleanup(self.db.close)


class DeviceTests(DatabaseTestCase):
    def test_upsert_and_get_device(self) -> None:
        self.db.upsert_device(
            MAC,
            SSID,
            name="Mon PC",
            vendor="Dell",
            status=STATUS_PENDING,
            source="test",
        )
        device = self.db.get_device(MAC, SSID)
        self.assertIsNotNone(device)
        assert device is not None
        self.assertEqual(device["mac"], MAC)
        self.assertEqual(device["ssid"], SSID)
        self.assertEqual(device["name"], "Mon PC")
        self.assertEqual(device["vendor"], "Dell")
        self.assertEqual(device["status"], STATUS_PENDING)

    def test_status_and_name_updates(self) -> None:
        self.db.upsert_device(MAC, SSID, status=STATUS_PENDING)
        self.db.set_device_status(MAC, SSID, STATUS_ALLOWED)
        self.db.set_device_name(MAC, SSID, "Téléphone")
        device = self.db.get_device(MAC, SSID)
        assert device is not None
        self.assertEqual(device["status"], STATUS_ALLOWED)
        self.assertEqual(device["name"], "Téléphone")
        self.assertEqual(self.db.count_by_status(STATUS_ALLOWED), 1)
        self.assertEqual(self.db.count_by_status(STATUS_PENDING), 0)

    def test_list_devices_filters_by_status(self) -> None:
        self.db.upsert_device(MAC, SSID, status=STATUS_ALLOWED)
        self.db.upsert_device("11:22:33:44:55:66", SSID, status=STATUS_PENDING)
        self.assertEqual(len(self.db.list_devices()), 2)
        allowed = self.db.list_devices(STATUS_ALLOWED)
        self.assertEqual([item["mac"] for item in allowed], [MAC])

    def test_delete_device(self) -> None:
        self.db.upsert_device(MAC, SSID, status=STATUS_ALLOWED)
        self.db.delete_device(MAC, SSID)
        self.assertIsNone(self.db.get_device(MAC, SSID))


class EventTests(DatabaseTestCase):
    def test_log_and_list_events(self) -> None:
        self.db.log_event(
            ACTION_ALLOWED, mac=MAC, ssid=SSID, name="Mon PC", detail="test"
        )
        events = self.db.list_events()
        self.assertEqual(len(events), 1)
        event = events[0]
        self.assertEqual(event["action"], ACTION_ALLOWED)
        self.assertEqual(event["mac"], MAC)
        self.assertEqual(event["detail"], "test")

    def test_list_events_limit(self) -> None:
        for index in range(5):
            self.db.log_event(ACTION_ALLOWED, detail=f"n{index}")
        self.assertEqual(len(self.db.list_events(limit=3)), 3)


class SettingTests(DatabaseTestCase):
    def test_set_and_get_setting(self) -> None:
        self.assertIsNone(self.db.get_setting("absent"))
        self.assertEqual(self.db.get_setting("absent", 7), 7)
        self.db.set_setting("limit", 12)
        self.assertEqual(self.db.get_setting("limit"), 12)
        self.db.set_setting("limit", 8)
        self.assertEqual(self.db.get_setting("limit"), 8)


class ExpirationTests(DatabaseTestCase):
    def test_upsert_and_get_expiration(self) -> None:
        start = datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc)
        end = start + timedelta(hours=24)
        self.db.upsert_expiration(
            MAC,
            SSID,
            start.isoformat(),
            end.isoformat(),
            budget_seconds=3600,
        )
        expiration = self.db.get_expiration(MAC, SSID)
        self.assertIsNotNone(expiration)
        assert expiration is not None
        self.assertEqual(expiration["mac"], MAC)
        self.assertEqual(expiration["budget_seconds"], 3600)
        self.assertEqual(expiration["used_seconds"], 0)
        self.assertEqual(len(self.db.list_expirations()), 1)

    def test_update_used_and_delete(self) -> None:
        start = datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc)
        end = start + timedelta(hours=48)
        self.db.upsert_expiration(
            MAC, SSID, start.isoformat(), end.isoformat(), budget_seconds=7200
        )
        self.db.update_expiration_used(MAC, SSID, 900)
        expiration = self.db.get_expiration(MAC, SSID)
        assert expiration is not None
        self.assertEqual(expiration["used_seconds"], 900)
        self.db.delete_expiration(MAC, SSID)
        self.assertIsNone(self.db.get_expiration(MAC, SSID))


class TrafficHistoryTests(DatabaseTestCase):
    def test_upsert_and_read_history(self) -> None:
        stamp = datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc).isoformat()
        self.db.upsert_traffic_history(MAC, SSID, stamp, 100, 50, 150)
        history = self.db.get_traffic_history(MAC, SSID)
        self.assertEqual(len(history), 1)
        self.assertEqual(history[0]["rx_bytes"], 100)
        self.assertEqual(history[0]["tx_bytes"], 50)
        self.assertEqual(history[0]["total_bytes"], 150)
        self.db.delete_traffic_history(MAC, SSID)
        self.assertEqual(self.db.get_traffic_history(MAC, SSID), [])


class ExpirationLogicTests(unittest.TestCase):
    def _expiration(self, **kwargs) -> Expiration:
        start = datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc)
        end = start + timedelta(hours=48)
        return Expiration(
            mac=MAC,
            ssid=SSID,
            authorized_at=start.isoformat(),
            expires_at=end.isoformat(),
            **kwargs,
        )

    def test_fixed_date_expiration(self) -> None:
        expiration = self._expiration()
        before = datetime(2026, 1, 2, 12, 0, tzinfo=timezone.utc)
        after = datetime(2026, 1, 4, 12, 0, tzinfo=timezone.utc)
        self.assertTrue(expiration.is_valid(before))
        self.assertFalse(expiration.is_expired(before))
        self.assertFalse(expiration.is_consumed(before))
        self.assertTrue(expiration.is_expired(after))
        self.assertFalse(expiration.is_valid(after))

    def test_forfait_budget(self) -> None:
        now = datetime(2026, 1, 2, 12, 0, tzinfo=timezone.utc)
        fresh = self._expiration(budget_seconds=3600, used_seconds=0)
        self.assertTrue(fresh.is_valid(now))
        self.assertEqual(fresh.remaining_seconds(now), 3600)

        exhausted = self._expiration(budget_seconds=3600, used_seconds=3600)
        self.assertTrue(exhausted.is_consumed(now))
        self.assertFalse(exhausted.is_valid(now))
        self.assertEqual(exhausted.remaining_seconds(now), 0)

    def test_to_dict_contains_flags(self) -> None:
        payload = self._expiration(budget_seconds=3600, used_seconds=60).to_dict()
        for key in ("mac", "ssid", "expires_at", "remaining_seconds", "expired", "consumed", "forfait"):
            self.assertIn(key, payload)
        self.assertTrue(payload["forfait"])


class HelperTests(unittest.TestCase):
    def test_normalize_mac(self) -> None:
        self.assertEqual(normalize_mac("aa-bb-cc-dd-ee-ff"), MAC)

    def test_private_mac_detection(self) -> None:
        # Adresse localement administrée (2e bit du premier octet à 1).
        self.assertTrue(is_locally_administered("02:11:22:33:44:55"))
        self.assertFalse(is_locally_administered("00:11:22:33:44:55"))
        self.assertTrue(looks_randomized("02:11:22:33:44:55"))

    def test_parse_moment(self) -> None:
        moment = parse_moment("2026-01-02T03:04")
        self.assertIsInstance(moment, datetime)
        self.assertIsNotNone(moment.tzinfo)
        with self.assertRaises(ValueError):
            parse_moment("")

    def test_format_moment(self) -> None:
        text = format_moment("2026-01-02T03:04:05+00:00")
        self.assertIsInstance(text, str)
        self.assertTrue(text)
        self.assertEqual(format_moment(""), "")


if __name__ == "__main__":
    unittest.main()
