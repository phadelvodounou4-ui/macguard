"""Vérifie que la déconnexion ferme réellement la session du routeur."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from macguard.config import Config
from macguard.router import RouterClient
from macguard.router.exceptions import RouterError

cfg = Config.load()
client = RouterClient(cfg.router_url, cfg.router_username, cfg.router_password)

print("1) Connexion...")
client.login()
print(f"   session ouverte, la liste blanche contient "
      f"{len(client.get_whitelist())} entrées")

print("2) Déconnexion (POST /logout.cgi)...")
client.logout()

print("3) Contrôle : une requête brute (sans reconnexion automatique) doit échouer.")
try:
    body = client._get("/html/bbsp/wlanmacfilter/wlanmacfilter.asp",
                       allow_forbidden=True)
    if "txt_Username" in body or "Waiting..." in body:
        print("   ✓ session fermée : le routeur renvoie la page de connexion.")
    else:
        print("   ✗ la session semble encore active.")
        sys.exit(1)
except RouterError as exc:
    print(f"   ✓ session fermée : {exc}")

print("4) Le client peut se reconnecter si besoin :")
client.login()
print(f"   ✓ reconnexion OK ({len(client.get_whitelist())} entrées)")
client.logout()
print("   ✓ session refermée.")
