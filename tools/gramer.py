#!/usr/bin/env python3
"""okur-claude gramer: sabit, doğrulanmış kural verisi ve öğrencinin öğrendiği kurallar.

Kurallar `tools/gramer/<dil>.json` dosyasındadır (model kural yazmaz). Kural ya `ogrenilmedi` ya `ogrendim`:
öğrenilmiş sayılmak için kısa testi geçmek (doğru/toplam ≥ %80, "emin değilim" yanlış) ya da "biliyorum" demek yeter.
Tarih, zamanlama, hatırlatma, hikâye sayımı, puan yok; okumak, sohbet ve seviye testi durumu değiştirmez. Durum, kuralın
`veri/<dil>/gramer.jsonl` içindeki son satırıdır (yoksa ogrenilmedi); bu araç yalnız o dosyayı yazar.

Sıradaki kural: çalışma seviyesindeki (gramer seviyesi; yok ya da A0: A1, C2: C1) öğrenilmemiş ilk kural; o seviyede
kalmadıysa üst seviyelerdeki ilk öğrenilmemiş kural; hiç yoksa yok. Her kural her zaman açılabilir.

Komutlar:
  durum   bütün kurallar ve durumları, gramer seviyesi, sıradaki kural, sayılar
  kural   tek kuralın bütün alanları (soruların doğru cevabı olmadan) ve durumu
  olay    biliyorum | geri_al | test (testi araç puanlar; yalnız geçilince ve durum değişince satır yazar)

Çıkış kodları: 0 tamam · 2 kullanım ya da veri hatası (bilinmeyen kural ya da soru, eksik cevap, verisi olmayan dil).
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import ortak

VERI_KLASORU = Path(__file__).resolve().parent / "gramer"
SEVIYELER = ["A1", "A2", "B1", "B2", "C1"]
GECME_ORANI = 0.8
_DIL_RE = re.compile(r"[a-z]{2,3}")
_veri_onbellek: dict = {}


class GramerHatasi(Exception):
    """Kullanım ya da veri hatası (CLI çıkış 2)."""


# ---------- veri ----------

def _dil_denetle(dil):
    if not isinstance(dil, str) or not _DIL_RE.fullmatch(dil):
        raise GramerHatasi(f"geçersiz dil kodu: {dil!r}")


def veri(dil: str) -> dict | None:
    """Dilin kural verisi ya da None (o dil için gramer bölümü yok)."""
    _dil_denetle(dil)
    if dil not in _veri_onbellek:
        yol = VERI_KLASORU / f"{dil}.json"
        _veri_onbellek[dil] = json.loads(yol.read_text(encoding="utf-8")) if yol.exists() else None
    return _veri_onbellek[dil]


def kural_verisi(dil: str, kid: str) -> dict:
    v = veri(dil)
    if v is None:
        raise GramerHatasi(f"'{dil}' için gramer verisi yok")
    for k in v["kurallar"]:
        if k["id"] == kid:
            return k
    raise GramerHatasi(f"bilinmeyen kural: {kid!r}")


def _yol(dil):
    return ortak.dil_yolu(dil) / "gramer.jsonl"


def olaylar(dil: str) -> list:
    return ortak.oku_jsonl(_yol(dil))


# ---------- hesap ----------

def _calisma_seviyesi(gs):
    """Gramer seviyesi -> kuralları çalışılan seviye (A0 ya da ölçüm yok: A1; C2: C1)."""
    if gs in SEVIYELER:
        return gs
    return "C1" if gs == "C2" else "A1"


def _durumlar(dil):
    """{kural_id: kaynak ya da None}: kuralın son satırı ogrendim ise kaynağı, değilse None (öğrenilmedi)."""
    hal = {}
    for o in olaylar(dil):
        if o.get("olay") == "ogrendim":
            hal[o.get("kural_id")] = o.get("kaynak") if o.get("kaynak") in ("test", "biliyorum") else "biliyorum"
        elif o.get("olay") == "geri_al":
            hal[o.get("kural_id")] = None
    return hal


def _siradaki(v, hal, cs):
    sirali = sorted((k for k in v["kurallar"] if not hal.get(k["id"])), key=lambda k: k["sira"])
    aday = (next((k for k in sirali if k["seviye"] == cs), None)
            or next((k for k in sirali if SEVIYELER.index(k["seviye"]) > SEVIYELER.index(cs)), None))
    return None if aday is None else {"id": aday["id"], "ad": aday["ad"], "kalip": aday["kalip"],
                                      "seviye": aday["seviye"]}


def durum(dil: str) -> dict:
    """Bütün gramer durumu. Verisi olmayan dilde {"destek": False}. Seviye yalnız ortak.seviye_durumu gramer alanından."""
    v = veri(dil)
    if v is None:
        return {"destek": False}
    gs = (ortak.seviye_durumu(dil).get("seviye") or {}).get("gramer")
    cs = _calisma_seviyesi(gs)
    hal = _durumlar(dil)
    kurallar = [{"id": k["id"], "seviye": k["seviye"], "sira": k["sira"], "ad": k["ad"], "ad_hedef": k["ad_hedef"],
                 "kalip": k["kalip"], "ozet": k["ozet"], "durum": "ogrendim" if hal.get(k["id"]) else "ogrenilmedi",
                 "kaynak": hal.get(k["id"])} for k in v["kurallar"]]
    return {"destek": True, "seviye": gs, "calisma_seviyesi": cs, "kurallar": kurallar,
            "siradaki": _siradaki(v, hal, cs),
            "sayilar": {"ogrendim": sum(1 for k in kurallar if k["durum"] == "ogrendim"), "toplam": len(kurallar)}}


def kural(dil: str, kid: str) -> dict:
    k = kural_verisi(dil, kid)
    kaynak = _durumlar(dil).get(kid)
    cikti = {a: b for a, b in k.items() if a != "sorular"}
    cikti["sorular"] = [{a: b for a, b in q.items() if a != "dogru"} for q in k["sorular"]]
    cikti.update(durum="ogrendim" if kaynak else "ogrenilmedi", kaynak=kaynak)
    return cikti


def _puanla(k, cevaplar):
    if not isinstance(cevaplar, list):
        raise GramerHatasi("test: 'cevaplar' bir liste olmalı: [{soru_id, secim: int|null}]")
    sorular = {q["id"]: q for q in k["sorular"]}
    secimler = {}
    for c in cevaplar:
        if not isinstance(c, dict) or c.get("soru_id") not in sorular:
            raise GramerHatasi(f"test: bilinmeyen soru: {c!r}")
        if c["soru_id"] in secimler:
            raise GramerHatasi(f"test: soru iki kez cevaplanmış: {c['soru_id']}")
        s = c.get("secim")
        q = sorular[c["soru_id"]]
        if s is not None and (isinstance(s, bool) or not isinstance(s, int) or not 0 <= s < len(q["secenekler"])):
            raise GramerHatasi(f"test: secim 0..{len(q['secenekler']) - 1} ya da null olmalı ({c['soru_id']})")
        secimler[c["soru_id"]] = s
    eksik = [i for i in sorular if i not in secimler]
    if eksik:
        raise GramerHatasi(f"test: cevaplanmamış soru: {', '.join(eksik)}")
    sonuc = [{"soru_id": q["id"], "secim": secimler[q["id"]], "dogru_mu": secimler[q["id"]] == q["dogru"],
              "dogrusu": q["secenekler"][q["dogru"]], "dogru_sira": q["dogru"]} for q in k["sorular"]]
    dogru = sum(1 for s in sonuc if s["dogru_mu"])
    toplam = len(sonuc)
    return sonuc, dogru, toplam, dogru >= GECME_ORANI * toplam


def olay_yaz(dil: str, o) -> dict:
    """Tek olay: {"olay": "biliyorum"|"geri_al", "kural_id"} ya da {"olay": "test", "kural_id", "cevaplar"}.
    Satır yalnız durum değişince yazılır (ogrendim ya da geri_al). Çıktı: biliyorum/geri_al için {kural_id, durum,
    kaynak}; test için {gecti, dogru, toplam, sorular, durum}."""
    if not isinstance(o, dict):
        raise GramerHatasi("olay bir JSON nesnesi olmalı")
    tur = o.get("olay")
    if tur not in ("biliyorum", "geri_al", "test"):
        raise GramerHatasi("olay: biliyorum, geri_al ya da test")
    k = kural_verisi(dil, o.get("kural_id"))
    kid = k["id"]
    simdi = _durumlar(dil).get(kid)
    sorular = None
    if tur == "test":
        sorular, dogru, toplam, gecti = _puanla(k, o.get("cevaplar"))
        yeni = "test" if gecti and not simdi else simdi
    else:
        gecti = None
        yeni = "biliyorum" if tur == "biliyorum" else None
    if yeni != simdi and (yeni or simdi):
        satir = {"id": ortak.yeni_id(), "t": ortak.iso(), "kural_id": kid}
        satir.update(olay="ogrendim", kaynak=yeni) if yeni else satir.update(olay="geri_al")
        ortak.ekle_jsonl(_yol(dil), [satir])
    durum_ad = "ogrendim" if yeni else "ogrenilmedi"
    if tur == "test":
        return {"gecti": gecti, "dogru": dogru, "toplam": toplam, "sorular": sorular, "durum": durum_ad}
    return {"kural_id": kid, "durum": durum_ad, "kaynak": yeni}


# ---------- komut satırı ----------

def _main():
    ap = argparse.ArgumentParser(prog="gramer.py", description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    alt = ap.add_subparsers(dest="komut", required=True)
    p = alt.add_parser("durum", help="bütün gramer durumu (JSON)",
                       description="Çıktı: {destek, seviye, calisma_seviyesi, kurallar: [{id, seviye, sira, ad, "
                                   "ad_hedef, kalip, ozet, durum: ogrenilmedi|ogrendim, kaynak: test|biliyorum|null}], "
                                   "siradaki: {id, ad, kalip, seviye}|null, sayilar: {ogrendim, toplam}}. Verisi "
                                   "olmayan dilde {destek: false}.")
    p.add_argument("--dil", required=True)
    p = alt.add_parser("kural", help="tek kural (soruların doğru cevabı olmadan) ve durumu",
                       description="Kuralın bütün alanları (id, seviye, sira, ad, ad_hedef, kalip, ozet, aciklama, "
                                   "ornekler, fark, onkosul, sorular [dogru yok]) + durum, kaynak.")
    p.add_argument("--dil", required=True)
    p.add_argument("--id", required=True)
    p = alt.add_parser("olay", help="biliyorum | geri_al | test olayı (veri/<dil>/gramer.jsonl)",
                       description='Girdi: {"olay": "biliyorum"|"geri_al", "kural_id"} ya da {"olay": "test", '
                                   '"kural_id", "cevaplar": [{"soru_id", "secim": int|null}]}. Testte kuralın bütün '
                                   'soruları bir kez cevaplanır; null = emin değilim (yanlış sayılır); geçmek ≥ %80. '
                                   'Satır yalnız durum değişince yazılır. Çıktı: biliyorum/geri_al {kural_id, durum, '
                                   'kaynak}; test {gecti, dogru, toplam, sorular: [{soru_id, secim, dogru_mu, dogrusu, '
                                   'dogru_sira}], durum}.')
    p.add_argument("--dil", required=True)
    p.add_argument("--json", required=True, help="olay nesnesi içeren JSON dosyası ya da '-' (stdin)")
    a = ap.parse_args()
    try:
        if a.komut == "durum":
            ortak.yazdir(durum(a.dil))
        elif a.komut == "kural":
            ortak.yazdir(kural(a.dil, a.id))
        elif a.komut == "olay":
            ham = sys.stdin.read() if a.json == "-" else Path(a.json).read_text(encoding="utf-8")
            try:
                o = json.loads(ham)
            except json.JSONDecodeError as e:
                raise GramerHatasi(f"--json geçerli JSON değil: {e}")
            ortak.yazdir(olay_yaz(a.dil, o))
    except GramerHatasi as e:
        ortak.hata(str(e))


def main():
    return ortak.guvenli(_main)


if __name__ == "__main__":
    main()
