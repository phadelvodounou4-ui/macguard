"""Recherche du fabricant d'une adresse MAC (base OUI de l'IEEE).

La base complète (~35 000 préfixes) est téléchargée une fois puis mise en cache
dans ``data/oui.csv`` sous la forme ``PREFIX,Fabricant``. Sans accès Internet,
le cache local est utilisé tel quel ; si aucun cache n'existe, la recherche
retourne simplement « inconnu » (l'outil reste pleinement fonctionnel).
"""

from __future__ import annotations

import csv
import io
import urllib.request
from pathlib import Path

# Miroirs de la base OUI officielle de l'IEEE (format CSV).
OUI_SOURCES = (
    "https://standards-oui.ieee.org/oui/oui.csv",
    "https://standards-oui.ieee.org/cid/cid.csv",
)

# Préfixes « privé » (locally administered) : l'adresse n'est pas un OUI constructeur.
LOCAL_BIT_MASK = 0x02


class OuiLookup:
    """Recherche de fabricant à partir du préfixe de 3 octets d'une MAC."""

    def __init__(self, cache_path: Path, allow_download: bool = True) -> None:
        self.cache_path = cache_path
        self.allow_download = allow_download
        self._vendors: dict[str, str] | None = None

    # ------------------------------------------------------------------ cache

    @property
    def vendors(self) -> dict[str, str]:
        if self._vendors is None:
            self._vendors = self._load_cache()
        return self._vendors

    def _load_cache(self) -> dict[str, str]:
        if not self.cache_path.is_file():
            if self.allow_download:
                self.refresh()
            return self._vendors or {}

        vendors: dict[str, str] = {}
        with self.cache_path.open("r", encoding="utf-8", errors="replace") as handle:
            for line in handle:
                prefix, _, vendor = line.partition(",")
                vendor = vendor.strip().strip('"')
                if len(prefix) == 6:
                    vendors[prefix.upper()] = vendor
        return vendors

    def refresh(self) -> bool:
        """Télécharge la base OUI et écrit le cache local. Retourne True si OK."""
        for url in OUI_SOURCES:
            try:
                request = urllib.request.Request(
                    url, headers={"User-Agent": "MacGuard/1.0 (+local tool)"}
                )
                with urllib.request.urlopen(request, timeout=60) as response:
                    payload = response.read()
            except OSError:
                continue

            vendors = self._parse_ieee_csv(payload)
            if not vendors:
                continue

            self.cache_path.parent.mkdir(parents=True, exist_ok=True)
            with self.cache_path.open("w", encoding="utf-8") as handle:
                for prefix in sorted(vendors):
                    handle.write(f"{prefix},{vendors[prefix]}\n")
            self._vendors = vendors
            return True
        return False

    @staticmethod
    def _parse_ieee_csv(payload: bytes) -> dict[str, str]:
        """Extrait les préfixes 24 bits du CSV officiel de l'IEEE."""
        vendors: dict[str, str] = {}
        text = payload.decode("utf-8", "replace")
        reader = csv.reader(io.StringIO(text))
        for row in reader:
            if len(row) < 3:
                continue
            assignment = row[1].strip().upper()
            organization = row[2].strip()
            # On ne garde que les préfixes MAC (6 hexa), pas les identifiants
            # d'entreprise (IANA) qui sont des nombres.
            if len(assignment) == 6 and all(c in "0123456789ABCDEF" for c in assignment):
                vendors[assignment] = organization
        return vendors

    # ------------------------------------------------------------------ API

    def lookup(self, mac: str) -> str:
        """Retourne le fabricant d'une MAC, ou une chaîne vide si inconnu."""
        prefix = mac.replace(":", "").replace("-", "").replace(".", "").upper()[:6]
        if len(prefix) != 6:
            return ""
        return self.vendors.get(prefix, "")

    def describe(self, mac: str) -> str:
        """Retourne une description lisible du fabricant (ou « inconnu »)."""
        if is_locally_administered(mac):
            return "Adresse locale/privée (fabriquant non déductible)"
        vendor = self.lookup(mac)
        return vendor or "Inconnu"


def is_locally_administered(mac: str) -> bool:
    """Vrai si la MAC est une adresse « privée » (bit U/L du 1er octet).

    Les téléphones Android/iPhone utilisent ce mécanisme d'« adresse privée »
    et changent d'adresse MAC à chaque réseau : le fabricant n'est alors pas
    déductible et l'adresse change.
    """
    cleaned = mac.replace(":", "").replace("-", "").replace(".", "")
    if len(cleaned) < 2:
        return False
    try:
        first_octet = int(cleaned[:2], 16)
    except ValueError:
        return False
    return bool(first_octet & LOCAL_BIT_MASK)


def looks_randomized(mac: str) -> bool:
    """Vrai si la MAC ressemble à une adresse aléatoire (au-delà du seul bit U/L).

    Heuristique : un constructeur réel produit des OUI registered, tandis
    qu'une adresse private.randomized a souvent un préfixe non enregistré ou
    une distribution atypique. On ne tranche pas : l'indicateur est affiché à
    titre informatif.
    """
    cleaned = mac.replace(":", "").replace("-", "").replace(".", "").upper()
    if len(cleaned) != 12:
        return False
    if not is_locally_administered(mac):
        return False
    # Les adresses private.randomized d'iOS/Android commencent souvent par
    # 02, 06, 0A, 12, 3E, 8A, AA, BE, DA, EA...
    return cleaned[:2] in {"02", "06", "0A", "12", "3E", "8A", "AA", "BE", "DA", "EA", "B6"}
