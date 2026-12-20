"""Client HTTP du routeur Huawei HG8145V6 (firmware ZTE).

Le routeur n'a ni API REST ni API RouterOS : on pilote son interface web
historique (pages `.asp` + CGI `add.cgi` / `set.cgi` / `del.cgi`).

Chaîne de session :

1. ``POST /asp/GetRandCount.asp``  -> jeton anti-CSRF de connexion
2. ``POST /login.cgi``              -> UserName + PassWord (base64) + jeton
3. le cookie de session retourné autorise ensuite les pages ``.asp``

La session a une durée de vie limitée : au bout d'un moment le routeur répond
``403 Forbidden`` sur les pages protégées. Le client détecte ce cas et se
reconnecte automatiquement.
"""

from __future__ import annotations

import base64
import http.cookiejar
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Callable, TypeVar

from .exceptions import (
    RouterAuthError,
    RouterConnectionError,
    RouterError,
    RouterParseError,
    RouterSessionError,
)
from .parsing import (
    DeviceTraffic,
    FilterState,
    LanDevice,
    SsidInfo,
    WhitelistEntry,
    extract_log_text,
    parse_filter_state,
    parse_lan_devices,
    parse_traffic_stats,
    parse_onttoken,
    parse_whitelist,
    parse_wlan_info,
)

# Page de gestion du filtrage MAC Wi-Fi.
PAGE_WLAN_MAC_FILTER = "/html/bbsp/wlanmacfilter/wlanmacfilter.asp"
# Page de filtrage MAC côté LAN (câble).
PAGE_LAN_MAC_FILTER = "/html/bbsp/macfilter/macfilter.asp"
# Page de statistiques de trafic réseau par appareil.
PAGE_TRAFFIC_STATS = "/html/bbsp/statistics/statistics.asp"

# Objet TR-069 contenant les entrées de la liste blanche Wi-Fi.
OBJ_WLAN_MAC_FILTER = "InternetGatewayDevice.X_HW_Security.WLANMacFilter"
OBJ_SECURITY = "InternetGatewayDevice.X_HW_Security"

T = TypeVar("T")

# Sources de compteurs de trafic par appareil, par ordre de priorité. La
# première source joignable et exploitant les données est utilisée ; si aucune
# ne fonctionne, l'erreur du dernier essai est remontée.
TRAFFIC_SOURCE_CANDIDATES: tuple[str, ...] = (
    "/html/bbsp/statistics/statistics.asp",
    "/html/bbsp/stat/statistics.asp",
    "/html/bbsp/stats/statistics.asp",
    "/html/bbsp/bandwidth/statistics.asp",
    "/html/bbsp/gigabeam/statistics.asp",
    "/html/bbsp/igm/statistics.asp",
    "/html/bbsp/hw/statistics.asp",
    "/html/bbsp/qos/statistics.asp",
    "/html/bbsp/rate/statistics.asp",
    "/html/bbsp/acc/statistics.asp",
    "/html/bbsp/monitor/statistics.asp",
    "/html/bbsp/data/statistics.asp",
    "/html/bbsp/info/statistics.asp",
    "/html/bbsp/report/statistics.asp",
    "/html/bbsp/realtime/statistics.asp",
    "/html/bbsp/wanstats/wanstats.asp",
    "/html/bbsp/wan/wan2.asp",
    "/html/bbsp/interface/interface.asp",
    "/html/bbsp/interfaces/interfaces.asp",
    "/html/bbsp/flow/flow.asp",
    "/html/bbsp/perf/perf.asp",
    "/html/bbsp/perfstats/perfstats.asp",
    "/html/bbsp/monitor/monitor2.asp",
    "/html/bbsp/diag/diagstat.asp",
    "/html/diag/traffic/traffic.asp",
)


class RouterClient:
    """Client authentifié du routeur."""

    def __init__(
        self,
        url: str,
        username: str,
        password: str,
        timeout: int = 15,
        traffic_stats_url: str = "",
    ) -> None:
        self.url = url.rstrip("/")
        self.username = username
        self.password = password
        self.timeout = timeout
        self.traffic_stats_url = traffic_stats_url or PAGE_TRAFFIC_STATS

        self._jar = http.cookiejar.CookieJar()
        self._opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(self._jar)
        )
        self._opener.addheaders = [
            ("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) MacGuard/1.0"),
            ("Accept", "*/*"),
        ]
        self._logged_in = False
        # Verrou réentrant : le routeur n'accepte qu'une session et le
        # CookieJar n'est pas thread-safe. Toutes les opérations passent par
        # ce verrou, y compris les séquences lecture de jeton -> écriture.
        self._lock = threading.RLock()
        # Cookie applicatif attendu par le firmware (nom de cookie = "Cookie").
        self._app_cookie = "Cookie=body:Language:english:id=-1"

    # ------------------------------------------------------------------ bas niveau

    def _has_session_cookie(self) -> bool:
        """Vrai si le jar contient déjà le cookie de session du firmware."""
        return any(cookie.name == "Cookie" for cookie in self._jar)

    @property
    def is_logged_in(self) -> bool:
        """Vrai si une session d'administration est ouverte."""
        with self._lock:
            return self._logged_in

    def _request(
        self,
        method: str,
        path: str,
        data: dict[str, Any] | None = None,
        extra_headers: dict[str, str] | None = None,
        allow_forbidden: bool = False,
    ) -> str:
        # Une seule requête HTTP à la fois : protège le CookieJar et évite
        # qu'un relogin concurrent ne casse la session d'un autre thread.
        with self._lock:
            return self._request_locked(
                method, path, data=data, extra_headers=extra_headers,
                allow_forbidden=allow_forbidden,
            )

    def _request_locked(
        self,
        method: str,
        path: str,
        data: dict[str, Any] | None = None,
        extra_headers: dict[str, str] | None = None,
        allow_forbidden: bool = False,
    ) -> str:
        url = self.url + path
        body = None
        headers = {
            "Referer": self.url + "/",
            "Accept": "*/*",
        }
        # Avant connexion, le firmware attend un cookie applicatif « body:... ».
        # Après connexion, le jar détient le cookie de session : on ne doit surtout
        # pas l'écraser, sinon le routeur répond 403.
        if not self._has_session_cookie():
            headers["Cookie"] = self._app_cookie
        if extra_headers:
            headers.update(extra_headers)

        if data is not None:
            body = urllib.parse.urlencode(data, encoding="utf-8").encode("utf-8")
            headers["Content-Type"] = "application/x-www-form-urlencoded"

        request = urllib.request.Request(url, data=body, headers=headers, method=method)
        try:
            with self._opener.open(request, timeout=self.timeout) as response:
                return response.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as exc:
            payload = exc.read().decode("utf-8", "replace")
            if exc.code == 403:
                # Le routeur répond 403 quand la session a expiré.
                if allow_forbidden:
                    return payload
                raise RouterSessionError(
                    "Session expirée sur le routeur (HTTP 403) : reconnexion automatique."
                ) from exc
            raise RouterConnectionError(
                f"Erreur HTTP {exc.code} sur {method} {path} : {exc.reason}"
            ) from exc
        except urllib.error.URLError as exc:
            raise RouterConnectionError(
                f"Routeur injoignable sur {self.url} ({exc.reason}). "
                "Vérifiez que le PC est bien sur le même réseau et que ROUTER_URL est correct."
            ) from exc
        except OSError as exc:  # socket.timeout et assimilés
            raise RouterConnectionError(f"Erreur réseau sur {method} {path} : {exc}") from exc

    def _get(self, path: str, allow_forbidden: bool = False) -> str:
        return self._request("GET", path, allow_forbidden=allow_forbidden)

    def _post(self, path: str, data: dict[str, Any] | None = None,
              allow_forbidden: bool = False) -> str:
        return self._request("POST", path, data=data, allow_forbidden=allow_forbidden)

    # ------------------------------------------------------------------ session

    def login(self, force: bool = False) -> None:
        """Ouvre une session authentifiée sur l'interface du routeur."""
        # Toute la séquence jeton -> login -> vérification est atomique.
        with self._lock:
            self._login_locked(force)

    def _login_locked(self, force: bool = False) -> None:
        if self._logged_in and not force:
            return

        try:
            # Le firmware renvoie un BOM UTF-8 devant le jeton : il doit être retiré.
            token = self._post("/asp/GetRandCount.asp").strip().lstrip("﻿").strip()
        except RouterConnectionError:
            raise
        if not token:
            raise RouterAuthError(
                "Le routeur n'a pas renvoyé de jeton de connexion (/asp/GetRandCount.asp). "
                "L'adresse est-elle bien celle du routeur ?"
            )

        payload = {
            "UserName": self.username,
            # Le firmware attend le mot de passe encodé en base64 (et non haché).
            "PassWord": base64.b64encode(self.password.encode("utf-8")).decode("ascii"),
            "Language": "english",
            "x.X_HW_Token": token,
        }
        response = self._post("/login.cgi", payload)

        if "Incorrect User Name/Password" in response or "incorrect user name" in response.lower():
            raise RouterAuthError(
                "Identifiants du routeur refusés (User Name / Password incorrect)."
            )

        # Vérification : on tente de lire une page qui exige une session.
        probe = self._get(PAGE_WLAN_MAC_FILTER, allow_forbidden=True)
        if self._looks_like_login_page(probe):
            raise RouterAuthError(
                "Échec de l'authentification sur le routeur (session non établie). "
                "Vérifiez ROUTER_USERNAME / ROUTER_PASSWORD. Si le routeur a verrouillé "
                "le compte après plusieurs essais, attendez quelques minutes."
            )
        self._logged_in = True

    @staticmethod
    def _looks_like_login_page(body: str) -> bool:
        """Vrai si la réponse est la page de connexion (donc session invalide)."""
        if "Waiting..." in body and "top.location.replace" in body:
            return True
        return 'id="txt_Username"' in body

    def ensure_session(self) -> None:
        """Reconnecte automatiquement si la session a expiré.

        Si une session est déjà active (détenue par un autre processus),
        on s'abstient de reconnecter pour éviter les conflits d'exclusivité
        sur le routeur. Le caller doit gérer le verrou système si nécessaire.
        """
        if not self._logged_in:
            self.login()
            return
        # Si on est déjà connecté, on vérifie que la session est toujours valide
        # sans forcer une nouvelle connexion qui entrerait en conflit.
        try:
            body = self._get(PAGE_WLAN_MAC_FILTER, allow_forbidden=True)
        except RouterSessionError:
            # Session expirée : reconnexion forcée autorisée
            self._logged_in = False
            self.login(force=True)
            return
        if self._looks_like_login_page(body):
            # La session est invalide malgré _logged_in=True → reconnexion
            self._logged_in = False
            self.login(force=True)

    def _run(self, action: Callable[[], T]) -> T:
        """Exécute une opération complète sans qu'un autre thread s'intercale."""
        with self._lock:
            return self._run_locked(action)

    def _run_locked(self, action: Callable[[], T]) -> T:
        """Exécute une opération sur le routeur, en reconnectant si besoin.

        Le routeur chasse les sessions précédentes à chaque nouvelle
        connexion : une requête peut donc échouer en 403 alors que la session
        paraissait valide une milliseconde plus tôt. On réessaie quelques fois
        avec un court délai.
        """
        last_error: Exception | None = None
        for attempt in range(3):
            try:
                self.ensure_session()
                return action()
            except RouterSessionError as exc:
                last_error = exc
                self._logged_in = False
                if attempt < 2:
                    time.sleep(0.5 * (attempt + 1))
                    try:
                        self.login(force=True)
                    except RouterError:
                        pass  # on retentera à l'itération suivante
        raise last_error  # type: ignore[misc]

    # ------------------------------------------------------------------ lecture

    def get_wlan_mac_filter_page(self) -> str:
        """Renvoie le HTML brut de la page de filtrage MAC Wi-Fi."""
        return self._run(lambda: self._get(PAGE_WLAN_MAC_FILTER))

    def get_whitelist(self) -> list[WhitelistEntry]:
        """Liste blanche Wi-Fi actuellement configurée sur le routeur."""
        return parse_whitelist(self.get_wlan_mac_filter_page())

    def get_filter_state(self) -> FilterState:
        """État du filtrage MAC (activé, liste blanche/noire, par SSID)."""
        return parse_filter_state(self.get_wlan_mac_filter_page())

    def get_onttoken(self) -> str:
        """Jeton CSRF de la page courante (renouvelé à chaque écriture)."""
        return parse_onttoken(self.get_wlan_mac_filter_page())

    def get_lan_devices(self) -> list[LanDevice]:
        """Appareils connus du routeur (baux DHCP, table Wi-Fi)."""
        body = self._run(
            lambda: self._post("/html/bbsp/common/GetLanUserDevInfo.asp")
        )
        return parse_lan_devices(body)

    def get_ssids(self) -> list[SsidInfo]:
        """SSID Wi-Fi configurés sur le routeur."""
        body = self._run(lambda: self._get("/html/amp/common/wlan_list.asp"))
        return parse_wlan_info(body)

    def get_debug_log(self) -> str:
        """Journal de débogage du routeur (traces DHCP, WAN, etc.)."""
        body = self._run(lambda: self._get("/html/ssmp/debuglog/debuglogview.asp"))
        return extract_log_text(body)

    def get_user_log(self) -> str:
        """Journal utilisateur du routeur (config, alarmes, run)."""
        body = self._run(lambda: self._get("/html/ssmp/userlog/logview.asp"))
        return extract_log_text(body)

    def get_traffic_stats(self) -> dict[str, DeviceTraffic]:
        """Compteurs de trafic réseau par appareil (octets envoyés / reçus).

        Parcourt les sources alternatives (``TRAFFIC_SOURCE_CANDIDATES`` puis la
        source configurée) et renvoie le premier jeu de compteurs exploitable.
        Le parsing est tolérant : sans donnée exploitable, le résultat est un
        dictionnaire vide.
        """
        sources = [self.traffic_stats_url] + [
            path for path in TRAFFIC_SOURCE_CANDIDATES if path != self.traffic_stats_url
        ]
        last_error: Exception | None = None
        for path in sources:
            try:
                body = self._run(lambda: self._get(path))
                stats = parse_traffic_stats(body)
                if stats:
                    return stats
            except RouterError as exc:
                last_error = exc
        if last_error is not None:
            raise last_error
        return {}

    # ------------------------------------------------------------------ écriture

    def _cgi_write(self, path: str, data: dict[str, Any]) -> str:
        """Exécute un CGI d'écriture et vérifie qu'il n'a pas échoué."""
        token = self.get_onttoken()
        payload = dict(data)
        payload["x.X_HW_Token"] = token
        response = self._run(lambda: self._post(path, payload))

        # Le firmware renvoie un code résultat encodé ; Error = échec.
        if "Result:Error" in response or "Result%3AError" in response:
            raise RouterError(
                "Le routeur a refusé l'écriture : " + response.strip()[:300]
            )
        return response

    def add_whitelist_entry(self, mac: str, ssid: str, device_name: str = "") -> None:
        """Ajoute une entrée (MAC, SSID) à la liste blanche Wi-Fi."""
        self._cgi_write(
            f"/add.cgi?x={OBJ_WLAN_MAC_FILTER}&RequestFile={PAGE_WLAN_MAC_FILTER.lstrip('/')}",
            {
                "x.SourceMACAddress": mac,
                "x.SSIDName": ssid,
                "x.DeviceName": device_name,
                "x.Enable": 1,
            },
        )

    def update_whitelist_entry(
        self, domain: str, mac: str, ssid: str, device_name: str = ""
    ) -> None:
        """Modifie une entrée existante de la liste blanche."""
        self._cgi_write(
            f"/set.cgi?x={domain}&RequestFile={PAGE_WLAN_MAC_FILTER.lstrip('/')}",
            {
                "x.SourceMACAddress": mac,
                "x.SSIDName": ssid,
                "x.DeviceName": device_name,
                "x.Enable": 1,
            },
        )

    def delete_whitelist_entry(self, domain: str) -> None:
        """Supprime une entrée de la liste blanche (identifiée par son domaine)."""
        self._cgi_write(
            f"/del.cgi?RequestFile={PAGE_WLAN_MAC_FILTER.lstrip('/')}",
            {domain: ""},
        )

    def set_filter_enabled(self, enabled: bool) -> None:
        """Active ou désactive globalement le filtrage MAC Wi-Fi."""
        self._cgi_write(
            f"/set.cgi?x={OBJ_SECURITY}&RequestFile={PAGE_WLAN_MAC_FILTER.lstrip('/')}",
            {"x.WlanMacFilterRight": 1 if enabled else 0},
        )

    def set_policy(self, whitelist: bool) -> None:
        """Bascule la politique globale du filtrage MAC Wi-Fi.

        1 = liste blanche (seuls les appareils listés sont autorisés),
        0 = liste noire (les appareils listés sont bloqués).
        """
        self._cgi_write(
            f"/set.cgi?x={OBJ_SECURITY}&RequestFile={PAGE_WLAN_MAC_FILTER.lstrip('/')}",
            {"x.WlanMacFilterPolicy": 1 if whitelist else 0},
        )

    def set_ssid_policy(self, ssid: str, whitelist: bool) -> None:
        """Bascule un SSID en liste blanche ou liste noire.

        Ce réglage par SSID n'est utilisé que par les variantes du firmware
        configurées en « TELECOM2 » ; il est sans effet sur ce routeur, dont la
        politique est globale.
        """
        number = ssid.rsplit("-", 1)[-1]
        domain = f"InternetGatewayDevice.LANDevice.1.WLANConfiguration.{number}.X_HW_AttachConf"
        self._cgi_write(
            f"/set.cgi?x={domain}&RequestFile={PAGE_WLAN_MAC_FILTER.lstrip('/')}",
            {"x.X_HW_MacFilterPolicy": 1 if whitelist else 0},
        )

    # ------------------------------------------------------------------ diversified

    def logout(self) -> bool:
        """Ferme la session d'administration du routeur.

        Le routeur répond ``/logout.cgi`` en coupant la connexion sans
        envoyer de réponse : une erreur réseau est donc *normale* ici et ne
        doit pas être remontée comme un échec.
        """
        try:
            self._post("/logout.cgi")
        except RouterConnectionError:
            pass  # le routeur ferme la connexion : c'est le comportement attendu
        except RouterError:
            pass
        finally:
            self._logged_in = False
            self._jar.clear()
        return True

    def list_entry_domains(self) -> dict[str, str]:
        """Retourne un dictionnaire ``mac|ssid`` -> domaine TR-069."""
        return {
            f"{entry.mac}|{entry.ssid}": entry.domain for entry in self.get_whitelist()
        }
