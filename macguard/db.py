"""Base de données locale (SQLite) : historique et état des appareils.

Contient :
  * ``devices``      : les appareils connus (autorisés, en attente, refusés) ;
  * ``events``       : le journal des actions (autorisation, refus, erreurs...) ;
  * ``settings``     : quelques réglages persistants (limite, SSID de référence) ;
  * ``expirations``  : la date/heure de fin d'accès de chaque appareil.
"""

from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator

SCHEMA = """
CREATE TABLE IF NOT EXISTS devices (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    mac             TEXT    NOT NULL,
    ssid            TEXT    NOT NULL,
    name            TEXT    NOT NULL DEFAULT '',
    vendor          TEXT    NOT NULL DEFAULT '',
    status          TEXT    NOT NULL DEFAULT 'pending',
    first_seen      TEXT    NOT NULL,
    last_seen       TEXT,
    last_connected  TEXT,
    authorized_at   TEXT    NOT NULL DEFAULT '',
    source          TEXT    NOT NULL DEFAULT 'routeur',
    router_domain   TEXT    NOT NULL DEFAULT '',
    notes           TEXT    NOT NULL DEFAULT '',
    UNIQUE (mac, ssid)
);

CREATE TABLE IF NOT EXISTS events (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    ts      TEXT NOT NULL,
    action  TEXT NOT NULL,
    mac     TEXT NOT NULL DEFAULT '',
    ssid    TEXT NOT NULL DEFAULT '',
    name    TEXT NOT NULL DEFAULT '',
    detail  TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_events_ts ON events (ts DESC);
CREATE INDEX IF NOT EXISTS idx_devices_status ON devices (status);

CREATE TABLE IF NOT EXISTS settings (
    key    TEXT PRIMARY KEY,
    value  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS expirations (
    mac           TEXT NOT NULL,
    ssid          TEXT NOT NULL,
    authorized_at TEXT NOT NULL,
    expires_at    TEXT NOT NULL,
    budget_seconds INTEGER NOT NULL DEFAULT 0,
    used_seconds INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (mac, ssid)
);

CREATE TABLE IF NOT EXISTS traffic_history (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    mac             TEXT    NOT NULL,
    ssid            TEXT    NOT NULL,
    timestamp_iso   TEXT    NOT NULL,
    rx_bytes        INTEGER NOT NULL DEFAULT 0,
    tx_bytes        INTEGER NOT NULL DEFAULT 0,
    total_bytes     INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_traffic_mac_ts ON traffic_history (mac, timestamp_iso DESC);
CREATE INDEX IF NOT EXISTS idx_traffic_ts ON traffic_history (timestamp_iso DESC);
"""

# Statuts possibles d'un appareil.
STATUS_PENDING = "pending"    # détecté, en attente de décision
STATUS_ALLOWED = "allowed"    # autorisé (présent dans la liste blanche)
STATUS_DENIED = "denied"      # refusé explicitement
STATUS_BLOCKED = "blocked"    # bloqué (présent dans une liste noire)
STATUS_REMOVED = "removed"    # retiré de la liste blanche par l'utilisateur
STATUS_EXPIRED = "expired"    # autorisation arrivée à sa date/heure de fin

# Statuts qui ne sont plus proposés à l'utilisateur.
CLOSED_STATUSES = (STATUS_DENIED, STATUS_BLOCKED, STATUS_REMOVED)

# Statuts qu'il ne faut pas remonter comme « nouveaux appareils à valider » :
# un appareil expiré a déjà été autorisé par l'utilisateur.
NON_PENDING_STATUSES = CLOSED_STATUSES + (STATUS_EXPIRED,)

# Actions journalisées.
ACTION_DETECTED = "detected"
ACTION_ALLOWED = "allowed"
ACTION_DENIED = "denied"
ACTION_REMOVED = "removed"
ACTION_BLOCKED = "blocked"
ACTION_LIMIT = "limit_reached"
ACTION_ERROR = "error"
ACTION_INFO = "info"
ACTION_TETHERING = "tethering"


def utc_now() -> str:
    """Horodatage ISO 8601 en UTC (secondes de précision)."""
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


class Database:
    """Enveloppe légère autour de SQLite."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._connection = sqlite3.connect(str(path), check_same_thread=False)
        self._connection.row_factory = sqlite3.Row
        self._connection.execute("PRAGMA journal_mode=WAL")
        self._connection.execute("PRAGMA foreign_keys=ON")
        with self._connection:
            self._connection.executescript(SCHEMA)
            self._migrate()

    def _migrate(self) -> None:
        """Ajoute les colonnes manquantes aux bases existantes (sans perte)."""
        columns = {
            row["name"]
            for row in self._connection.execute("PRAGMA table_info(devices)")
        }
        if "authorized_at" not in columns:
            self._connection.execute(
                "ALTER TABLE devices ADD COLUMN authorized_at TEXT NOT NULL DEFAULT ''"
            )
            # Approximation pour les appareils déjà autorisés : on reprend la
            # date de première détection, faute de mieux.
            self._connection.execute(
                "UPDATE devices SET authorized_at = first_seen "
                "WHERE authorized_at = '' AND status = 'allowed'"
            )

        # Colonnes du forfait « 24 h de connexion valable 48 h » (ajoutées aux
        # bases existantes : budget de connexion et temps déjà consommé).
        expiration_columns = {
            row["name"]
            for row in self._connection.execute("PRAGMA table_info(expirations)")
        }
        if "budget_seconds" not in expiration_columns:
            self._connection.execute(
                "ALTER TABLE expirations ADD COLUMN budget_seconds INTEGER NOT NULL DEFAULT 0"
            )
        if "used_seconds" not in expiration_columns:
            self._connection.execute(
                "ALTER TABLE expirations ADD COLUMN used_seconds INTEGER NOT NULL DEFAULT 0"
            )

    def close(self) -> None:
        self._connection.close()

    @contextmanager
    def cursor(self) -> Iterator[sqlite3.Cursor]:
        with self._connection:
            yield self._connection.cursor()

    # ------------------------------------------------------------------ devices

    def upsert_device(
        self,
        mac: str,
        ssid: str,
        *,
        name: str | None = None,
        vendor: str | None = None,
        status: str | None = None,
        source: str | None = None,
        router_domain: str | None = None,
        connected: bool | None = None,
        authorized_at: str | None = None,
    ) -> int:
        """Insère ou met à jour un appareil. Retourne son identifiant."""
        now = utc_now()
        row = self._connection.execute(
            "SELECT id FROM devices WHERE mac = ? AND ssid = ?", (mac, ssid)
        ).fetchone()

        if row is None:
            final_status = status or STATUS_PENDING
            authorized = authorized_at
            if authorized is None:
                authorized = now if final_status == STATUS_ALLOWED else ""
            cursor = self._connection.execute(
                """
                INSERT INTO devices (mac, ssid, name, vendor, status, first_seen,
                                     last_seen, last_connected, authorized_at,
                                     source, router_domain)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    mac,
                    ssid,
                    name or "",
                    vendor or "",
                    final_status,
                    now,
                    now,
                    now if connected else None,
                    authorized,
                    source or "routeur",
                    router_domain or "",
                ),
            )
            self._connection.commit()
            return int(cursor.lastrowid)

        fields: list[str] = ["last_seen = ?"]
        values: list[Any] = [now]
        if name is not None:
            fields.append("name = ?")
            values.append(name)
        if vendor is not None:
            fields.append("vendor = ?")
            values.append(vendor)
        if status is not None:
            fields.append("status = ?")
            values.append(status)
        if source is not None:
            fields.append("source = ?")
            values.append(source)
        if router_domain is not None:
            fields.append("router_domain = ?")
            values.append(router_domain)
        if connected:
            fields.append("last_connected = ?")
            values.append(now)
        if authorized_at is not None:
            fields.append("authorized_at = ?")
            values.append(authorized_at)

        values.extend([row["id"]])
        self._connection.execute(
            f"UPDATE devices SET {', '.join(fields)} WHERE id = ?", values
        )
        self._connection.commit()
        return int(row["id"])

    def set_device_status(self, mac: str, ssid: str, status: str) -> None:
        with self.cursor() as cursor:
            cursor.execute(
                "UPDATE devices SET status = ? WHERE mac = ? AND ssid = ?",
                (status, mac, ssid),
            )

    def set_device_name(self, mac: str, ssid: str, name: str) -> None:
        with self.cursor() as cursor:
            cursor.execute(
                "UPDATE devices SET name = ? WHERE mac = ? AND ssid = ?",
                (name, mac, ssid),
            )

    def get_device(self, mac: str, ssid: str) -> dict[str, Any] | None:
        row = self._connection.execute(
            "SELECT * FROM devices WHERE mac = ? AND ssid = ?", (mac, ssid)
        ).fetchone()
        return dict(row) if row else None

    def list_devices(self, status: str | None = None) -> list[dict[str, Any]]:
        if status:
            rows = self._connection.execute(
                "SELECT * FROM devices WHERE status = ? ORDER BY name COLLATE NOCASE, mac",
                (status,),
            ).fetchall()
        else:
            rows = self._connection.execute(
                "SELECT * FROM devices ORDER BY status, name COLLATE NOCASE, mac"
            ).fetchall()
        return [dict(row) for row in rows]

    def delete_device(self, mac: str, ssid: str) -> None:
        with self.cursor() as cursor:
            cursor.execute("DELETE FROM devices WHERE mac = ? AND ssid = ?", (mac, ssid))

    def count_by_status(self, status: str) -> int:
        row = self._connection.execute(
            "SELECT COUNT(*) AS n FROM devices WHERE status = ?", (status,)
        ).fetchone()
        return int(row["n"])

    # ------------------------------------------------------------------ events

    def log_event(
        self,
        action: str,
        *,
        mac: str = "",
        ssid: str = "",
        name: str = "",
        detail: str = "",
    ) -> None:
        with self.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO events (ts, action, mac, ssid, name, detail)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (utc_now(), action, mac, ssid, name, detail),
            )

    def list_events(self, limit: int = 100) -> list[dict[str, Any]]:
        rows = self._connection.execute(
            "SELECT * FROM events ORDER BY id DESC LIMIT ?", (limit,)
        ).fetchall()
        return [dict(row) for row in rows]

    # ------------------------------------------------------------------ settings

    def get_setting(self, key: str, default: Any = None) -> Any:
        row = self._connection.execute(
            "SELECT value FROM settings WHERE key = ?", (key,)
        ).fetchone()
        if row is None:
            return default
        try:
            return json.loads(row["value"])
        except json.JSONDecodeError:
            return row["value"]

    def set_setting(self, key: str, value: Any) -> None:
        with self.cursor() as cursor:
            cursor.execute(
                "INSERT INTO settings (key, value) VALUES (?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (key, json.dumps(value)),
            )

    # ------------------------------------------------------------------ expirations

    def upsert_expiration(
        self,
        mac: str,
        ssid: str,
        authorized_at: str,
        expires_at: str,
        *,
        budget_seconds: int = 0,
        used_seconds: int = 0,
    ) -> None:
        """Crée ou remplace la fin d'accès d'un couple (MAC, SSID).

        ``budget_seconds`` (forfait) : si supérieur à 0, l'accès est conditionné
        à un temps de connexion cumulé de ``budget_seconds`` secondes, valable
        pendant ``expires_at``. ``used_seconds`` : temps déjà consommé.
        """
        with self.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO expirations (mac, ssid, authorized_at, expires_at, budget_seconds, used_seconds)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(mac, ssid) DO UPDATE SET
                    authorized_at = excluded.authorized_at,
                    expires_at = excluded.expires_at,
                    budget_seconds = excluded.budget_seconds,
                    used_seconds = excluded.used_seconds
                """,
                (mac, ssid, authorized_at, expires_at, budget_seconds, used_seconds),
            )

    def update_expiration_used(self, mac: str, ssid: str, used_seconds: int) -> None:
        """Enregistre le temps de connexion déjà consommé par un forfait."""
        with self.cursor() as cursor:
            cursor.execute(
                """
                UPDATE expirations
                SET used_seconds = ?
                WHERE mac = ? AND ssid = ?
                """,
                (max(0, int(used_seconds)), mac, ssid),
            )

    def upsert_traffic_history(
        self,
        mac: str,
        ssid: str,
        timestamp_iso: str,
        rx_bytes: int,
        tx_bytes: int,
        total_bytes: int,
    ) -> None:
        """Enregistre un relevé de trafic dans l'historique."""
        with self.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO traffic_history (mac, ssid, timestamp_iso, rx_bytes, tx_bytes, total_bytes)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (mac, ssid, timestamp_iso, rx_bytes, tx_bytes, total_bytes),
            )

    def get_traffic_history(
        self, mac: str | None = None, ssid: str | None = None, hours: int | None = None
    ) -> list[dict[str, Any]]:
        """Retourne l'historique de trafic, filtré le cas échéant."""
        q = "SELECT mac, ssid, timestamp_iso, rx_bytes, tx_bytes, total_bytes FROM traffic_history"
        params: list[Any] = []
        where: list[str] = []
        if mac:
            where.append("mac = ?")
            params.append(mac)
        if ssid:
            where.append("ssid = ?")
            params.append(ssid)
        if hours is not None:
            cutoff = (datetime.now(timezone.utc) - timedelta(hours=hours)).isoformat()
            where.append("timestamp_iso >= ?")
            params.append(cutoff)
        if where:
            q += " WHERE " + " AND ".join(where)
        q += " ORDER BY timestamp_iso DESC"
        rows = self._connection.execute(q, params).fetchall()
        return [dict(row) for row in rows]

    def delete_traffic_history(self, mac: str, ssid: str | None = None) -> None:
        """Nettoie l'historique d'un appareil (ou de tous les appareils d'un SSID)."""
        q = "DELETE FROM traffic_history WHERE mac = ?"
        params: list[Any] = [mac]
        if ssid:
            q += " AND ssid = ?"
            params.append(ssid)
        with self.cursor() as cursor:
            cursor.execute(q, params)

    def get_expiration(self, mac: str, ssid: str) -> dict[str, Any] | None:
        row = self._connection.execute(
            "SELECT * FROM expirations WHERE mac = ? AND ssid = ?", (mac, ssid)
        ).fetchone()
        return dict(row) if row else None

    def list_expirations(self) -> list[dict[str, Any]]:
        rows = self._connection.execute(
            "SELECT * FROM expirations ORDER BY expires_at, mac, ssid"
        ).fetchall()
        return [dict(row) for row in rows]

    def delete_expiration(self, mac: str, ssid: str) -> None:
        with self.cursor() as cursor:
            cursor.execute(
                "DELETE FROM expirations WHERE mac = ? AND ssid = ?", (mac, ssid)
            )
