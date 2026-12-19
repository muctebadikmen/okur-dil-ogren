"""Uçlar için ortak girdi doğrulama ve küçük yardımcılar (docs/arayuz-plani.md §2.6, §4.1)."""
from __future__ import annotations

import json
import os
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


def motor_ayari_tazele(p: dict | None = None):
    """Öğrencinin `motor` ayarını profilden AYAR'a alır (ayar sohbetten de değişebilir). Okunamazsa otomatik."""
    if p is None:
        try:
            p = profil()
        except Exception:  # noqa: BLE001  profil okunamazsa otomatik seçim
            p = {}
    m = (p or {}).get("motor")
    yol.AYAR.motor_ayar = m if m in yol.MOTORLAR else None


def model_gerekli():
    """Model gerektiren adımdan önce: seçili motor (OKUR_MOTOR > `motor` ayarı > otomatik) bu bilgisayarda var mı?"""
    if yol.AYAR.sahte:
        return
    motor_ayari_tazele()
    a = yol.AYAR
    if a.claude_yeniden_ara:
        # claude ya da codex açılıştan sonra kurulmuş olabilir: bir kez daha ara (H02).
        if not a.claude:
            a.claude = yol.program_bul(os.environ, "OKUR_CLAUDE", "claude")
        if not a.codex:
            a.codex = yol.program_bul(os.environ, "OKUR_CODEX", "codex")
    motor = a.secili_motor()
    if motor and a.motor_yolu(motor):
        return
    if motor is None:
        mesaj = ("Bu adım için bir yapay zeka aracı gerekli: Claude Code (`claude`) ya da Codex (`codex`); bu bilgisayarda "
                 "bulunamadı. Kurduysan uygulamayı yeniden başlat ya da yolunu OKUR_CLAUDE / OKUR_CODEX ile ver.")
    else:
        ad = yol.MOTOR_AD[motor]
        mesaj = (f"{ad} seçili ama bu bilgisayarda bulunamadı (`{motor}`). Kurduysan uygulamayı yeniden başlat, "
                 f"yolunu OKUR_{motor.upper()} ile ver ya da Ayarlar'da yapay zeka motorunu değiştir.")
    raise ApiHatasi(503, "model_yok", mesaj)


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
