"""Uç tablosu toplama (UI v2 planı U2).

Her `arka/akis_*.py` modülü dosya sonunda `GET_UCLAR` ve `POST_UCLAR` sözlüğü tanımlar
({"/api/yol": işlev}). `topla()` bu modülleri alfabetik sırayla yükler ve sözlükleri birleştirir;
aynı yol aynı yöntemde iki kez tanımlıysa RuntimeError. Böylece yeni uç eklemek `sunucu.py`'ye
dokunmadan yapılır.
"""
from __future__ import annotations

import importlib
import pkgutil
from pathlib import Path

ONEK = "akis_"


def modul_adlari() -> list[str]:
    kok = Path(__file__).resolve().parent
    return sorted(m.name for m in pkgutil.iter_modules([str(kok)]) if m.name.startswith(ONEK))


def birlestir(moduller) -> tuple[dict, dict]:
    """moduller: [(ad, GET_UCLAR, POST_UCLAR)]; (GET, POST). Yinelenen yol RuntimeError."""
    get: dict = {}
    post: dict = {}
    sahip: dict = {}
    for ad, g, p in moduller:
        for yontem, hedef, kaynak in (("GET", get, g), ("POST", post, p)):
            for yol_, fn in (kaynak or {}).items():
                anahtar = (yontem, yol_)
                if anahtar in sahip:
                    raise RuntimeError(f"{yontem} {yol_} iki kez tanımlı: {sahip[anahtar]} ve {ad}")
                sahip[anahtar] = ad
                hedef[yol_] = fn
    return get, post


def topla() -> tuple[dict, dict]:
    paket = __package__ or "arka"
    moduller = []
    for ad in modul_adlari():
        m = importlib.import_module(f"{paket}.{ad}")
        moduller.append((ad, getattr(m, "GET_UCLAR", {}), getattr(m, "POST_UCLAR", {})))
    return birlestir(moduller)
