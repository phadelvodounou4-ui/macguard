"""Retrouve dans le journal de configuration du routeur ce qui a modifié la liste."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from macguard.config import Config
from macguard.router import RouterClient

cfg = Config.load()
client = RouterClient(cfg.router_url, cfg.router_username, cfg.router_password)
client.login()

log = client.get_user_log()
lines = [line for line in log.splitlines() if "WLANMacFilter" in line or "MacFilter" in line]
print(f"{len(lines)} ligne(s) touchant le filtre MAC :\n")
for line in lines[-40:]:
    print(" ", line.strip()[:260])

client.logout()
