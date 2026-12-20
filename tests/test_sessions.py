"""Expérience : le routeur accepte-t-il plusieurs sessions d'administration ?"""

import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from macguard.config import Config
from macguard.router import RouterClient
from macguard.router.exceptions import RouterError

cfg = Config.load()


def client(tag):
    return RouterClient(cfg.router_url, cfg.router_username, cfg.router_password)


a = client("A")
b = client("B")

print("1) Connexion de A...")
a.login()
print("   A lit la page :", len(a.get_wlan_mac_filter_page()), "caractères")

print("\n2) Connexion de B (deuxième session)...")
b.login()
print("   B lit la page :", len(b.get_wlan_mac_filter_page()), "caractères")

print("\n3) A relit-il toujours la page ?")
try:
    print("   A lit la page :", len(a.get_wlan_mac_filter_page()), "caractères")
except RouterError as exc:
    print(f"   A est déconnecté : {exc}")

print("\n4) B relit-il toujours la page ?")
try:
    print("   B lit la page :", len(b.get_wlan_mac_filter_page()), "caractères")
except RouterError as exc:
    print(f"   B est déconnecté : {exc}")

print("\n5) A se reconnecte-t-il tout seul ?")
try:
    a.login(force=True)
    print("   A reconnecté :", len(a.get_wlan_mac_filter_page()), "caractères")
except RouterError as exc:
    print(f"   échec : {exc}")
