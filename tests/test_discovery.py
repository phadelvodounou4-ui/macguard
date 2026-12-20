"""Test du mode découverte : désactivation puis rétablissement du filtrage."""

import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from macguard.config import Config
from macguard.db import Database
from macguard.monitor import Monitor
from macguard.oui import OuiLookup
from macguard.router import RouterClient
from macguard.service import MacGuardService

cfg = Config.load()
db = Database(cfg.db_path)
client = RouterClient(cfg.router_url, cfg.router_username, cfg.router_password)
oui = OuiLookup(cfg.oui_cache_path, cfg.oui_online_fetch)
service = MacGuardService(cfg, client, db, oui)
client.login()

before = service.get_filter_state()
print(f"Avant  : actif={before.enabled}  politique={before.policy}")
assert before.enabled, "Le filtrage devrait être actif au départ."

print("\n-> Démarrage d'une fenêtre de découverte de 12 s...")
service.start_discovery(12)
during = service.get_filter_state()
print(f"Pendant: actif={during.enabled}  (doit être False)")
assert not during.enabled, "Le filtrage aurait dû être désactivé."
print(f"   temps restant : {service.discovery_remaining()} s")

print("\n-> Attente de la fermeture automatique (pilotée par le thread de surveillance)...")
monitor = Monitor(service, db, interval=3)
monitor.start()
deadline = time.time() + 40
while time.time() < deadline:
    time.sleep(2)
    if not service.discovery_active:
        break
monitor.stop()
print(f"   fenêtre active : {service.discovery_active}")

after = service.get_filter_state()
print(f"Après  : actif={after.enabled}  politique={after.policy}")
assert after.enabled, "LE FILTRAGE N'A PAS ÉTÉ RÉTABLI !"
assert after.policy == before.policy, "La politique a changé !"
print("\n=> Mode découverte OK (désactivation + rétablissement automatique).")
db.close()
