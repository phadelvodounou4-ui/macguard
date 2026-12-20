"""Tests unitaires du client routeur : analyse des réponses du firmware.

Ces tests n'accèdent pas au routeur : ils vérifient les fonctions de parsing
sur des extraits représentatifs des pages Huawei/ZTE.
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from macguard.router.parsing import (  # noqa: E402
    decode_js_escapes,
    extract_log_text,
    is_valid_mac,
    normalize_mac,
    normalize_ssid,
    parse_filter_state,
    parse_lan_devices,
    parse_mac_from_log,
    parse_onttoken,
    parse_traffic_stats,
    parse_whitelist,
    parse_wlan_info,
    split_js_args,
)
from macguard.router.exceptions import RouterParseError  # noqa: E402


class MacTests(unittest.TestCase):
    def test_normalize_mac(self) -> None:
        self.assertEqual(normalize_mac("aa-bb-cc-dd-ee-ff"), "AA:BB:CC:DD:EE:FF")
        self.assertEqual(normalize_mac("aabbccddeeff"), "AA:BB:CC:DD:EE:FF")
        self.assertEqual(normalize_mac("AA:BB:CC:DD:EE:FF"), "AA:BB:CC:DD:EE:FF")
        self.assertEqual(normalize_mac(""), "")
        # Chaîne incomplète : renvoyée en majuscules sans plantage.
        self.assertEqual(normalize_mac(" aa-bb "), "AA-BB")

    def test_is_valid_mac(self) -> None:
        self.assertTrue(is_valid_mac("AA:BB:CC:DD:EE:FF"))
        self.assertTrue(is_valid_mac("aa-bb-cc-dd-ee-ff"))
        self.assertFalse(is_valid_mac("AA:BB:CC:DD:EE"))
        self.assertFalse(is_valid_mac("GG:BB:CC:DD:EE:FF"))
        self.assertFalse(is_valid_mac(""))

    def test_normalize_ssid(self) -> None:
        self.assertEqual(normalize_ssid("SSID5"), "SSID-5")
        self.assertEqual(normalize_ssid("ssid-3"), "SSID-3")
        self.assertEqual(normalize_ssid("ssid_2"), "SSID-2")
        self.assertEqual(normalize_ssid("Maison"), "Maison")
        self.assertEqual(normalize_ssid(""), "")


class JsHelpersTests(unittest.TestCase):
    def test_decode_js_escapes(self) -> None:
        self.assertEqual(decode_js_escapes(r"aa\x3abb\x2dcc"), "aa:bb-cc")
        self.assertEqual(decode_js_escapes(r"log\[entry\]"), "log[entry]")

    def test_split_js_args(self) -> None:
        self.assertEqual(
            split_js_args('"un,deux", trois, "quatre"'),
            ["un,deux", "trois", "quatre"],
        )
        self.assertEqual(split_js_args(""), [""])


WHITELIST_PAGE = """
<script>
var enableFilter = '1';
var Mode = '1';
new stAttachConf(
  "InternetGatewayDevice.LANDevice.1.WLANConfiguration.5.X_ZTE-COM_WiFiMacFilter", 1);
new stMacFilter(
  "InternetGatewayDevice.LANDevice.1.WLANConfiguration.5.X_ZTE-COM_WiFiMacFilter.1",
  "SSID5", "T\\xe9l\\xe9phone", "aa-bb-cc-dd-ee-ff");
new stMacFilter(
  "InternetGatewayDevice.LANDevice.1.WLANConfiguration.6.X_ZTE-COM_WiFiMacFilter.2",
  "SSID6", "", "11:22:33:44:55:66");
</script>
"""


class WhitelistParsingTests(unittest.TestCase):
    def test_parse_whitelist(self) -> None:
        entries = parse_whitelist(WHITELIST_PAGE)
        self.assertEqual(len(entries), 2)
        first, second = entries
        self.assertEqual(first.mac, "AA:BB:CC:DD:EE:FF")
        self.assertEqual(first.ssid, "SSID-5")
        self.assertEqual(first.device_name, "Téléphone")
        self.assertEqual(first.index, 1)
        self.assertEqual(first.ssid_number, 5)
        self.assertEqual(second.mac, "11:22:33:44:55:66")
        self.assertEqual(second.ssid, "SSID-6")

    def test_parse_whitelist_ignores_invalid_mac(self) -> None:
        page = (
            'new stMacFilter("d.1", "SSID-5", "X", "zz-zz-zz-zz-zz-zz");'
        )
        self.assertEqual(parse_whitelist(page), [])

    def test_parse_filter_state(self) -> None:
        state = parse_filter_state(WHITELIST_PAGE)
        self.assertTrue(state.enabled)
        self.assertEqual(state.policy, "whitelist")
        self.assertTrue(state.is_whitelist)
        self.assertEqual(state.per_ssid_policy.get("SSID-5"), "whitelist")

    def test_parse_filter_state_disabled_blacklist(self) -> None:
        state = parse_filter_state("var enableFilter = '0'; var Mode = '0';")
        self.assertFalse(state.enabled)
        self.assertEqual(state.policy, "blacklist")
        self.assertFalse(state.is_whitelist)

    def test_parse_onttoken(self) -> None:
        page = '<input type="hidden" name="onttoken" value="deadbeef">'
        self.assertEqual(parse_onttoken(page), "deadbeef")
        with self.assertRaises(RouterParseError):
            parse_onttoken("<html></html>")


LAN_PAGE = """
<script>
new USERDevice("InternetGatewayDevice.LANDevice.1.Hosts.Host.1", "192.168.1.10",
  "aa-bb-cc-dd-ee-ff", "SSID5", "Static", "1", "Online", "Ethernet",
  "2026-01-01 10:00:00", "laptop", "1", "1", "Computer", "Mon PC", "1",
  "3600", "aa-bb-cc-dd-ee-ff");
new USERDevice("InternetGatewayDevice.LANDevice.1.Hosts.Host.1", "192.168.1.10",
  "aa-bb-cc-dd-ee-ff", "SSID5", "Static", "1", "Online", "Ethernet",
  "2026-01-01 10:00:00", "laptop", "1", "1", "Computer", "Mon PC", "1",
  "3600", "aa-bb-cc-dd-ee-ff");
</script>
"""


class LanDeviceParsingTests(unittest.TestCase):
    def test_parse_lan_devices(self) -> None:
        devices = parse_lan_devices(LAN_PAGE)
        # Le firmware renvoie parfois la table deux fois : dédoublonnage.
        self.assertEqual(len(devices), 1)
        device = devices[0]
        self.assertEqual(device.mac, "AA:BB:CC:DD:EE:FF")
        self.assertEqual(device.ip_address, "192.168.1.10")
        self.assertEqual(device.ssid, "SSID-5")
        self.assertEqual(device.hostname, "laptop")
        self.assertEqual(device.alias, "Mon PC")
        self.assertTrue(device.is_online)

    def test_parse_lan_devices_ignores_short_entries(self) -> None:
        self.assertEqual(parse_lan_devices('new USERDevice("a", "b");'), [])


WLAN_PAGE = """
<script>
new stWlanInfo("InternetGatewayDevice.LANDevice.1.WLANConfiguration.5", "SSID5",
  "Maison-5G", "1", "1", "5GHz", "0", "0");
new stWlanInfo("InternetGatewayDevice.LANDevice.1.WLANConfiguration.6", "SSID6",
  "Maison-2.4", "1", "0", "2.4GHz", "0", "0");
</script>
"""


class WlanParsingTests(unittest.TestCase):
    def test_parse_wlan_info(self) -> None:
        ssids = parse_wlan_info(WLAN_PAGE)
        self.assertEqual([ssid.internal for ssid in ssids], ["SSID-5", "SSID-6"])
        first, second = ssids
        self.assertEqual(first.visible_name, "Maison-5G")
        self.assertEqual(first.band, "5GHz")
        self.assertTrue(first.enabled)
        self.assertFalse(second.enabled)
        self.assertEqual(second.number, 6)


class TrafficAndLogParsingTests(unittest.TestCase):
    def test_parse_traffic_stats(self) -> None:
        body = (
            "2026-11-13 13:05:37 [Debug][Debug-Log] "
            "mac[b6-98-81-24-56-9d], rx[1024], tx[2048]\n"
        )
        stats = parse_traffic_stats(body)
        self.assertIn("B6:98:81:24:56:9D", stats)
        sample = stats["B6:98:81:24:56:9D"]
        self.assertEqual(sample.rx_bytes, 1024)
        self.assertEqual(sample.tx_bytes, 2048)
        self.assertEqual(sample.total_bytes, 3072)

    def test_parse_traffic_stats_ignores_lines_without_mac(self) -> None:
        self.assertEqual(parse_traffic_stats("rien à voir\n"), {})

    def test_parse_mac_from_log(self) -> None:
        text = (
            "2026-11-12 05:54:37 [Debug][Debug-Log] static:[dhcpd]receive Request, "
            "xid[f8592a93], mac[b6-98-81-24-*-*], requestip[192.168.100.17]\n"
        )
        self.assertEqual(
            parse_mac_from_log(text),
            [("2026-11-12 05:54:37", "B6-98-81")],
        )

    def test_extract_log_text(self) -> None:
        page = "document.getElementById('log').value = 'ligne1\\\\xligne2';"
        # Le contenu doit au moins être extrait sans lever d'exception.
        self.assertIsInstance(extract_log_text(page), str)


if __name__ == "__main__":
    unittest.main()
