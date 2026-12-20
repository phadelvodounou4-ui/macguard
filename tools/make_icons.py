#!/usr/bin/env python3
"""Génère les icônes PNG de l'application (sans aucune dépendance).

Le tracage est fait à la main (formes géométriques) puis encodé en PNG avec
`zlib` + `struct`, modules de la bibliothèque standard uniquement.

Usage :
    python tools/make_icons.py
"""

from __future__ import annotations

import struct
import sys
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "macguard" / "web" / "static"

# Palette de l'interface.
ACCENT_A = (99, 102, 241)    # indigo
ACCENT_B = (168, 85, 247)    # violet
WHITE = (255, 255, 255)


# --------------------------------------------------------------------- Rendu


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def mix(color_a: tuple[int, int, int], color_b: tuple[int, int, int],
        t: float) -> tuple[int, int, int]:
    return tuple(int(round(lerp(color_a[i], color_b[i], t))) for i in range(3))


def in_rounded_rect(x: float, y: float, w: float, h: float, r: float) -> bool:
    """Point dans un rectangle à coins arrondis."""
    if x < 0 or y < 0 or x > w or y > h:
        return False
    cx = min(max(x, r), w - r)
    cy = min(max(y, r), h - r)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r


def in_annulus(x: float, y: float, cx: float, cy: float,
               r_out: float, r_in: float) -> bool:
    """Point dans un anneau (utilisé pour l'anse du cadenas)."""
    distance = ((x - cx) ** 2 + (y - cy) ** 2) ** 0.5
    return r_in <= distance <= r_out


def in_ring_upper(x: float, y: float, cx: float, cy: float,
                  r_out: float, r_in: float) -> bool:
    """Anneau limité au demi-cercle supérieur."""
    if y > cy:
        return False
    return in_annulus(x, y, cx, cy, r_out, r_in)


def in_keyhole(x: float, y: float, cx: float, top: float, scale: float) -> bool:
    """Trou de serrure : un disque surmonté d'un trapèze qui se resserre."""
    if (x - cx) ** 2 + (y - top) ** 2 <= (0.038 * scale) ** 2:
        return True
    stem_top = top
    stem_bottom = top + 0.075 * scale
    if stem_top <= y <= stem_bottom:
        ratio = (y - stem_top) / max(stem_bottom - stem_top, 1e-6)
        half = (0.038 - 0.022 * ratio) * scale
        if abs(x - cx) <= half:
            return True
    return False


def shade(x: float, y: float, size: float) -> tuple[int, int, int, int]:
    """Couleur (R, G, B, A) d'un point, en coordonnées normalisées 0..size."""
    s = size
    # Fond : carré arrondi avec un dégradé diagonal indigo -> violet.
    if not in_rounded_rect(x, y, s, s, s * 0.22):
        return (0, 0, 0, 0)

    gradient = mix(ACCENT_A, ACCENT_B, (x + y) / (2 * s))
    color = gradient

    # Géométrie du cadenas (tout est centré sur x = s/2).
    cx = s * 0.5
    shackle_cy = s * 0.415
    body_x0, body_x1 = s * 0.285, s * 0.715
    body_y0, body_y1 = s * 0.455, s * 0.795
    body_r = s * 0.05

    in_body = in_rounded_rect(x - body_x0, y - body_y0,
                               body_x1 - body_x0, body_y1 - body_y0, body_r)

    # Anse : anneau du demi-cercle supérieur.
    in_shackle = in_ring_upper(x, y, cx, shackle_cy, s * 0.135, s * 0.088)

    if in_shackle or in_body:
        color = WHITE
        # Trou de serrure, au centre du corps.
        if in_body and in_keyhole(x, y, cx, s * 0.575, s):
            color = gradient

    return (color[0], color[1], color[2], 255)


def render(size: int, supersample: int = 3) -> bytes:
    """Rendu de l'icône en octets RGBA, avec anticrénelage."""
    rows: list[bytes] = []
    step = 1.0 / supersample
    for py in range(size):
        row = bytearray()
        for px in range(size):
            r = g = b = a = 0
            for sy in range(supersample):
                for sx in range(supersample):
                    x = px + (sx + 0.5) * step
                    y = py + (sy + 0.5) * step
                    cr, cg, cb, ca = shade(x, y, size)
                    # Prémultiplication pour un mélange correct des bords.
                    r += cr * ca
                    g += cg * ca
                    b += cb * ca
                    a += ca
            samples = supersample * supersample
            if a == 0:
                row += bytes((0, 0, 0, 0))
            else:
                row += bytes((r // a, g // a, b // a, a // samples))
        rows.append(bytes(row))
    return b"".join(rows)


# --------------------------------------------------------------------- PNG


def encode_png(width: int, height: int, pixels: bytes) -> bytes:
    """Encode des pixels RGBA en octets PNG."""

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    raw = b"".join(
        b"\x00" + pixels[y * width * 4: (y + 1) * width * 4] for y in range(height)
    )
    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(raw, 9))
    png += chunk(b"IEND", b"")
    return png


def write_png(path: Path, width: int, height: int, pixels: bytes) -> None:
    """Écrit un fichier PNG (RGBA, 8 bits) à partir des pixels bruts."""
    path.write_bytes(encode_png(width, height, pixels))


def write_ico(path: Path, images: list[tuple[int, bytes]]) -> None:
    """Écrit un fichier .ico Windows contenant plusieurs PNG.

    Windows accepte les PNG à l'intérieur d'un conteneur ICO depuis Vista :
    c'est la méthode la plus simple pour emballer nos icônes générées.
    """
    count = len(images)
    header = struct.pack("<HHH", 0, 1, count)
    offset = 6 + 16 * count
    entries = b""
    payload = b""
    for size, png in images:
        entries += struct.pack(
            "<BBBBHHII",
            0 if size >= 256 else size,   # 0 = 256 pixels
            0 if size >= 256 else size,
            0,          # palette
            0,          # réservé
            1,          # plans de couleur
            32,         # bits par pixel
            len(png),   # taille de l'image
            offset,     # position de l'image
        )
        payload += png
        offset += len(png)
    path.write_bytes(header + entries + payload)


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    pngs: list[tuple[int, bytes]] = []

    for size in (192, 512):
        pixels = render(size)
        png = encode_png(size, size, pixels)
        target = OUT_DIR / f"icon-{size}.png"
        target.write_bytes(png)
        print(f"  {target.name} ({size}x{size}, {target.stat().st_size} octets)")
        pngs.append((size, png))

    # Icône Windows multi-tailles (le fichier .png est réutilisé tel quel).
    ico_pngs = []
    for size in (48, 256):
        if size == 48:
            ico_pngs.append((size, encode_png(size, size, render(size))))
        else:
            ico_pngs.append((size, dict(pngs)[512]))
    ico_path = OUT_DIR / "icon.ico"
    write_ico(ico_path, ico_pngs)
    print(f"  {ico_path.name} ({ico_path.stat().st_size} octets)")

    print("Icônes générées.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
