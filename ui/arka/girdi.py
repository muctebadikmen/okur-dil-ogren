"""Uçlar için ortak girdi doğrulama ve küçük yardımcılar (docs/arayuz-plani.md §2.6, §4.1)."""
from __future__ import annotations

import json
import os
import shutil
import threading
import time
from pathlib import Path

from . import arac, yol
from .arac import ApiHatasi

UZUNLUKLAR = {"kisa", "orta", "uzun"}
ZORLUKLAR = {"rahat", "orta", "destekli", "zorlayici"}

_ozet_kilit = threading.Lock()
_ozet: dict = {}
OZET_SURE = 30


def gecersiz(mesaj: str, ayrinti=None):
    raise ApiHatasi(400, "gecersiz", mesaj, ayrinti)


def profil() -> dict:
    return arac.json_al("kayit.py", "profil")


def dil(g: dict, profilde: bool = True) -> str:
    d = g.get("dil")
    if not isinstance(d, str) or not yol.DIL_RE.match(d) or d not in yol.sabitler()["DILLER"]:
        gecersiz("geçersiz dil")
    if profilde and d not in (profil().get("diller") or {}):
        raise ApiHatasi(404, "yok", "Bu dil profilde yok.", {"dil": d})
    return d


def metin(g: dict, ad: str, en_cok: int, zorunlu: bool = True, varsayilan=None):
    x = g.get(ad)
    if x is None or (isinstance(x, str) and not x.strip()):
        if zorunlu:
            gecersiz(f"'{ad}' gerekli")
        return varsayilan
    if not isinstance(x, str):
        gecersiz(f"'{ad}' metin olmalı")
    x = x.strip()
    if len(x) > en_cok:
        gecersiz(f"'{ad}' en çok {en_cok} karakter olabilir")
    return x


def secim(g: dict, ad: str, kume, zorunlu: bool = True, varsayilan=None):
    x = g.get(ad)
    if x is None:
        if zorunlu:
            gecersiz(f"'{ad}' gerekli")
        return varsayilan
    if x not in kume:
        gecersiz(f"'{ad}' şunlardan biri olmalı: {', '.join(sorted(map(str, kume)))}")
    return x


def hikaye_id(g: dict, d: str, ad: str = "hikaye_id") -> str:
    h = g.get(ad)
    if not isinstance(h, str) or not yol.HIKAYE_RE.match(h) or not h.startswith(d + "-"):
        gecersiz("geçersiz hikâye id")
    return h


def cumle_id(g: dict) -> str:
    c = g.get("cumle_id")
    if not isinstance(c, str) or not yol.CUMLE_RE.match(c):
        gecersiz("geçersiz cümle id")
    return c


def tamsayi(g: dict, ad: str, alt: int, ust: int, zorunlu: bool = True, varsayilan=None):
    x = g.get(ad)
    if x is None and not zorunlu:
        return varsayilan
    if not isinstance(x, int) or isinstance(x, bool) or not alt <= x <= ust:
        gecersiz(f"'{ad}' {alt} ile {ust} arasında tam sayı olmalı")
    return x


def mantik(g: dict, ad: str, varsayilan: bool = False) -> bool:
    x = g.get(ad, varsayilan)
    if x is None:
        return varsayilan
    if not isinstance(x, bool):
        gecersiz(f"'{ad}' true/false olmalı")
    return x


def hikaye_dosyasi(d: str, hid: str) -> dict:
    """Kabul edilmiş hikâye dosyası (salt okunur)."""
    p = yol.AYAR.veri / d / "hikayeler" / f"{hid}.json"
    if not p.exists():
        raise ApiHatasi(404, "yok", "Hikâye yok.", {"hikaye_id": hid})
    return json.loads(p.read_text(encoding="utf-8"))


def model_gerekli():
    if not yol.AYAR.model_var:
        # claude açılıştan sonra kurulmuş olabilir: bir kez daha ara (H02).
        if not yol.AYAR.claude and yol.AYAR.claude_yeniden_ara:
            yol.AYAR.claude = shutil.which(os.environ.get("OKUR_CLAUDE") or "claude")
        if not yol.AYAR.model_var:
            raise ApiHatasi(503, "model_yok", "claude bulunamadı; bu adım model gerektiriyor. "
                            "Kurduysan uygulamayı yeniden başlat ya da OKUR_CLAUDE ile yolunu ver.")


def anki_gerekli():
    if yol.AYAR.anki_yok:
        raise ApiHatasi(503, "anki_yok", "Anki bu oturumda kullanılmıyor.")


# ---------- ozet önbelleği (yalnız anki=1, 30 sn; yazan her POST siler) ----------

def ozet_al(d: str, anki: bool):
    if anki and not yol.AYAR.anki_yok:
        with _ozet_kilit:
            k = _ozet.get(d)
            if k and time.monotonic() - k[0] < OZET_SURE:
                return k[1]
        kod, veri, err = arac.calistir("kayit.py", "ozet", "--dil", d, "--json", zaman=120)
        veri = arac.beklenen((kod, veri, err))
        with _ozet_kilit:
            _ozet[d] = (time.monotonic(), veri)
        return veri
    return arac.json_al("kayit.py", "ozet", "--dil", d, "--json", "--anki-yok")


def ozet_sil():
    with _ozet_kilit:
        _ozet.clear()


# ---------- küçük JSON önbellek dosyaları ----------

_dosya_kilit = threading.Lock()


def oku_json(p: Path, varsayilan):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return varsayilan


def guncelle_json(p: Path, fn, varsayilan):
    """Kilit altında oku-değiştir-yaz (atomik)."""
    from .isler import yaz_json
    with _dosya_kilit:
        v = oku_json(p, varsayilan)
        v = fn(v)
        yaz_json(p, v)
        return v
