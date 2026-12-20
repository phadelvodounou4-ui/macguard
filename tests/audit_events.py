"""Historique des actions MacGuard (base locale)."""

import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from macguard.config import Config

db = sqlite3.connect(str(Config.load().db_path))
db.row_factory = sqlite3.Row

print("=== 20 derniers événements ===")
for r in db.execute("SELECT ts, action, mac, ssid, name, detail FROM events ORDER BY id DESC LIMIT 20"):
    print(f"  {r['ts']}  {r['action']:<14} {r['mac']:<18} {r['ssid']:<8} "
          f"{(r['name'] or '')[:20]:<20} {(r['detail'] or '')[:58]}")

print("\n=== suppressions / autorisations ===")
for r in db.execute(
    "SELECT ts, action, mac, ssid, name, detail FROM events "
    "WHERE action IN ('removed','allowed','blocked') ORDER BY id DESC LIMIT 16"
):
    print(f"  {r['ts']}  {r['action']:<10} {r['mac']:<18} {r['ssid']:<8} "
          f"{(r['name'] or '')[:18]:<18} {(r['detail'] or '')[:52]}")
