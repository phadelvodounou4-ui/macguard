"""Tests de la sécurité du serveur web de MacGuard.

Couvre :

* la validation de l'en-tête ``Host`` (anti-DNS-rebinding) ;
* la classification des adresses clientes (boucle locale / réseau local) ;
* le masquage des secrets pour les requêtes venant du réseau Wi-Fi.

Ces tests n'ouvrent aucun port : ils appellent directement les fonctions et
méthodes du serveur.
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from macguard.web.server import (  # noqa: E402
    MacGuardHandler,
    _extract_host_only,
    is_allowed_host,
    is_local_client,
    is_loopback_client,
)


class FakeHandler:
    """Handler minimal pour tester les méthodes sans socket réel."""

    def __init__(self, host: str | None = "127.0.0.1", client: str = "127.0.0.1") -> None:
        self.headers = {} if host is None else {"Host": host}
        self.client_address = (client, 50000)
        self.errors: list[tuple[str, object]] = []

    def _error(self, message: str, status: object = None) -> None:
        self.errors.append((message, status))


class ExtractHostOnlyTests(unittest.TestCase):
    def test_removes_port(self) -> None:
        self.assertEqual(_extract_host_only("localhost:8080"), "localhost")
        self.assertEqual(_extract_host_only("192.168.1.10:80"), "192.168.1.10")

    def test_ipv6_brackets(self) -> None:
        self.assertEqual(_extract_host_only("[::1]:8080"), "[::1]")
        self.assertEqual(_extract_host_only("[::1]"), "[::1]")

    def test_plain_host(self) -> None:
        self.assertEqual(_extract_host_only("macguard.local"), "macguard.local")
        self.assertEqual(_extract_host_only(""), "")
        self.assertEqual(_extract_host_only("   "), "")


class AllowedHostTests(unittest.TestCase):
    def test_accepts_local_names(self) -> None:
        for host in (
            "",
            "localhost",
            "localhost:5000",
            "127.0.0.1",
            "127.0.0.1:8000",
            "192.168.1.20:8000",
            "10.0.0.5",
            "172.16.3.4",
            "[::1]:8000",
            "fe80::1",
            "macguard.local",
            "Mon-PC",
        ):
            with self.subTest(host=host):
                self.assertTrue(is_allowed_host(host))

    def test_rejects_suspicious_hosts(self) -> None:
        for host in (
            "evil.example.com/",
            "http://evil.example.com",
            "user@evil.example.com",
            "127.0.0.1@evil.example.com",
            "evil..example",
            "exa mple.com",
        ):
            with self.subTest(host=host):
                self.assertFalse(is_allowed_host(host))


class ClientAddressTests(unittest.TestCase):
    def test_loopback(self) -> None:
        for address in ("127.0.0.1", "::1", "::ffff:127.0.0.1", "127.0.0.1%lo0"):
            with self.subTest(address=address):
                self.assertTrue(is_loopback_client(address))
        for address in ("192.168.1.10", "8.8.8.8", "not-an-ip"):
            with self.subTest(address=address):
                self.assertFalse(is_loopback_client(address))

    def test_local_network(self) -> None:
        for address in ("127.0.0.1", "192.168.1.10", "10.1.2.3", "172.20.0.1", "fe80::1"):
            with self.subTest(address=address):
                self.assertTrue(is_local_client(address))
        for address in ("8.8.8.8", "1.1.1.1", "2001:4860:4860::8888", "bad"):
            with self.subTest(address=address):
                self.assertFalse(is_local_client(address))


class HostHeaderEnforcementTests(unittest.TestCase):
    def test_valid_host_is_accepted(self) -> None:
        handler = FakeHandler(host="localhost:5000")
        self.assertTrue(MacGuardHandler._client_allowed(handler))
        self.assertEqual(handler.errors, [])

    def test_missing_host_is_tolerated(self) -> None:
        handler = FakeHandler(host=None)
        self.assertTrue(MacGuardHandler._client_allowed(handler))

    def test_invalid_host_is_rejected(self) -> None:
        handler = FakeHandler(host="evil.example.com/")
        self.assertFalse(MacGuardHandler._client_allowed(handler))
        self.assertTrue(handler.errors)
        self.assertIn("Host", handler.errors[0][0])

    def test_public_client_is_rejected(self) -> None:
        handler = FakeHandler(host="localhost", client="8.8.8.8")
        self.assertFalse(MacGuardHandler._client_allowed(handler))
        self.assertTrue(handler.errors)


class CredentialsMaskingTests(unittest.TestCase):
    def _handler(self, client: str, loopback_only: bool = False) -> FakeHandler:
        handler = FakeHandler(client=client)
        handler.config = SimpleNamespace(  # type: ignore[attr-defined]
            is_loopback_only=loopback_only,
            web_password="mot-de-passe-web",
            router_username="admin",
            router_password="mot-de-passe-routeur",
        )
        return handler

    def test_loopback_sees_secrets(self) -> None:
        payload = MacGuardHandler._build_credentials(self._handler("127.0.0.1"))
        self.assertEqual(payload["web_password"], "mot-de-passe-web")
        self.assertEqual(payload["router_password"], "mot-de-passe-routeur")
        self.assertFalse(payload["web_password_hidden"])
        self.assertFalse(payload["router_password_hidden"])

    def test_lan_client_gets_masked_secrets(self) -> None:
        payload = MacGuardHandler._build_credentials(self._handler("192.168.1.42"))
        self.assertEqual(payload["web_password"], "")
        self.assertEqual(payload["router_password"], "")
        self.assertTrue(payload["web_password_hidden"])
        self.assertTrue(payload["router_password_hidden"])
        # Le nom d'utilisateur du routeur n'est pas un secret : il reste lisible.
        self.assertEqual(payload["router_username"], "admin")

    def test_loopback_only_server_reveals_secrets(self) -> None:
        payload = MacGuardHandler._build_credentials(
            self._handler("192.168.1.42", loopback_only=True)
        )
        self.assertEqual(payload["web_password"], "mot-de-passe-web")
        self.assertFalse(payload["web_password_hidden"])


if __name__ == "__main__":
    unittest.main()
