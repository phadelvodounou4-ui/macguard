"""Tests hors ligne : exposition réseau de l'interface web.

Usage :
    python tests/test_config.py
"""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from macguard.config import Config  # noqa: E402
from macguard.web.server import is_local_client  # noqa: E402

failures = 0


def check(label: str, condition: bool) -> None:
    global failures
    print(f"  [{'OK  ' if condition else 'FAIL'}] {label}")
    if not condition:
        failures += 1


def load_with(env_text: str) -> Config:
    """Charge la config depuis un .env temporaire, sans variables d'environnement WEB_*."""
    saved = {k: os.environ.pop(k) for k in list(os.environ) if k.startswith("WEB_")}
    try:
        with tempfile.TemporaryDirectory() as tmp:
            env = Path(tmp) / ".env"
            env.write_text(env_text, encoding="utf-8")
            return Config.load(env)
    finally:
        os.environ.update(saved)


print("── Exposition réseau ─────────────────────")
default = load_with("ROUTER_PASSWORD=x\nWEB_PASSWORD=y\n")
check("sans WEB_HOST : écoute sur 127.0.0.1", default.web_host == "127.0.0.1")
check("sans WEB_HOST : non exposé au réseau", not default.is_network_exposed)
check("WEB_HOST vide : retombe sur 127.0.0.1", load_with("WEB_HOST=\n").web_host == "127.0.0.1")

lan = load_with("WEB_HOST=0.0.0.0\n")
check("WEB_HOST=0.0.0.0 reste possible (accès téléphone)", lan.web_host == "0.0.0.0")
check("WEB_HOST=0.0.0.0 : signalé comme exposé", lan.is_network_exposed)
check("Config() brute : 127.0.0.1", Config().web_host == "127.0.0.1")

print("── Filtre des clients ────────────────────")
for ip in ("127.0.0.1", "::1", "192.168.100.9", "10.0.0.5", "172.16.4.2",
           "169.254.10.1", "fd12:3456::1", "::ffff:192.168.1.20", "fe80::1%eth0"):
    check(f"accepté : {ip}", is_local_client(ip))
for ip in ("8.8.8.8", "93.184.216.34", "2001:4860:4860::8888", "::ffff:8.8.8.8", "", "pas-une-ip"):
    check(f"refusé  : {ip or '(vide)'}", not is_local_client(ip))

print()
if failures:
    print(f"{failures} test(s) en échec.")
    sys.exit(1)
print("Tous les tests de configuration réseau passent.")
