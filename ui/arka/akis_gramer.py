"""Gramer uçları (DUZELTME-PLANI-4 G-B): `tools/gramer.py` çıktısını aynen taşır, sayı ve durum hesaplamaz.

GET  /api/gramer?dil          -> gramer.py durum   (iki durum: ogrenilmedi / ogrendim; sıradaki kural; sayılar)
GET  /api/gramer/kural?dil&id -> gramer.py kural   (açıklama, örnekler, sorular; `dogru` yok)
POST /api/gramer/olay         -> gramer.py olay    {dil, kural_id, olay: biliyorum | geri_al | test, cevaplar?}
Model çağrısı yok (açıklama ve sorular sabit veriden gelir, kodla puanlanır). Başka uç yok.
"""
from __future__ import annotations

import json
import re

from . import arac, girdi

KURAL_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
SORU_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
OLAYLAR = {"biliyorum", "geri_al", "test"}
EN_COK_SORU = 30


def _q(q, ad):
    return (q.get(ad) or [""])[0]


def _kural_id(x) -> str:
    if not isinstance(x, str) or not KURAL_RE.match(x):
        girdi.gecersiz("geçersiz kural id")
    return x


def _arac(*args, girdi_=None, yazar=False):
    """Araç çıkış 2 = geçersiz istek (bilinmeyen kural, eksik cevap...): 400 ve aracın cümlesi."""
    kod, veri, err = arac.calistir("gramer.py", *args, girdi=girdi_, yazar=yazar)
    if kod == 2:
        girdi.gecersiz(arac._temiz(err) or "geçersiz istek")
    return arac.beklenen((kod, veri, err))


def durum(q):
    d = girdi.dil({"dil": _q(q, "dil")})
    return _arac("durum", "--dil", d)


def kural(q):
    d = girdi.dil({"dil": _q(q, "dil")})
    return _arac("kural", "--dil", d, "--id", _kural_id(_q(q, "id")))


def olay(g):
    d = girdi.dil(g)
    govde = {"olay": girdi.secim(g, "olay", OLAYLAR), "kural_id": _kural_id(g.get("kural_id"))}
    if govde["olay"] == "test":
        c = g.get("cevaplar")
        if not isinstance(c, list) or not 1 <= len(c) <= EN_COK_SORU:
            girdi.gecersiz("'cevaplar' bir liste olmalı")
        govde["cevaplar"] = []
        for x in c:
            if not isinstance(x, dict) or not isinstance(x.get("soru_id"), str) or not SORU_RE.match(x["soru_id"]):
                girdi.gecersiz("geçersiz soru id")
            s = x.get("secim")
            if s is not None and (isinstance(s, bool) or not isinstance(s, int) or not 0 <= s <= 9):
                girdi.gecersiz("'secim' sayı ya da null olmalı")
            govde["cevaplar"].append({"soru_id": x["soru_id"], "secim": s})
    return _arac("olay", "--dil", d, "--json", "-", girdi_=json.dumps(govde, ensure_ascii=False), yazar=True)


GET_UCLAR = {
    "/api/gramer": durum,
    "/api/gramer/kural": kural,
}
POST_UCLAR = {
    "/api/gramer/olay": olay,
}
