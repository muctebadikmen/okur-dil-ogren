"""Sor asistanı (DUZELTME-PLANI-4 AS, R5): her ekranda aynı bileşen, sunucuda tek uç.

POST /api/asistan {dil, ekran, hikaye_id?, cumle_id?, kural_id?, gecmis:[{rol, metin}], mesaj} -> 202 {is_id}; sonuç {metin}.
Bağlamı kod kurar (seviyeler ve ekran adı; hikâye ve seçili cümle; gramer kuralı). Kayıt yazmaz, konuşma saklanmaz
(iş kaydının `istek`'i yalnız {dil, ekran}; istem ve mesaj diske yazılmaz). İkinci kontrol yok. Şerit `sohbet`, rol `asistan`.
"""
from __future__ import annotations

import re

from . import akis_gramer, akis_okuma, arac, dogrula, girdi, isler, istem, model
from .arac import ApiHatasi

EKRAN_RE = re.compile(r"^[a-z-]{1,30}$")
ROLLER = {"ben", "asistan"}
MESAJ_EN_COK = 1000
GECMIS_METIN_EN_COK = 1500
GECMIS_KULLANILAN = 8
GECMIS_EN_COK = 60
CEVAP_EN_COK = 1500
_SEMA = {"type": "object", "required": ["metin"], "properties": {"metin": {"type": "string"}}}


def _gecmis(g) -> list:
    x = g.get("gecmis", [])
    if x is None:
        x = []
    if not isinstance(x, list) or len(x) > GECMIS_EN_COK:
        girdi.gecersiz("'gecmis' bir liste olmalı")
    c = []
    for o in x:
        if not isinstance(o, dict) or o.get("rol") not in ROLLER:
            girdi.gecersiz("'gecmis' öğesinin rolü 'ben' ya da 'asistan' olmalı")
        c.append({"rol": o["rol"], "metin": girdi.metin(o, "metin", GECMIS_METIN_EN_COK)})
    return c[-GECMIS_KULLANILAN:]


def _hikaye_metni(h, cumle_id):
    """Hikâyenin düz metni; seçili cümle [[ ]] ile işaretli. Dönüş: (metin, seçili cümle metni)."""
    parcalar, secili = [], None
    for p in h.get("paragraflar") or []:
        satirlar = []
        for s in p:
            m = s.get("metin") or ""
            if cumle_id and s.get("id") == cumle_id:
                secili = m
                m = f"[[{m}]]"
            satirlar.append(m)
        parcalar.append(" ".join(satirlar))
    return "\n\n".join(parcalar), secili


def _baglam(g, d, ekran) -> dict:
    try:
        sev = girdi.ozet_al(d, False).get("seviye")
    except ApiHatasi:
        sev = None
    b = {"ekran": ekran, "seviyeler": sev or "henüz ölçülmedi"}
    hid = g.get("hikaye_id")
    cid = g.get("cumle_id")
    kid = g.get("kural_id")
    if cid is not None and hid is None:
        girdi.gecersiz("'cumle_id' için 'hikaye_id' gerekli")
    if hid is not None:
        hid = girdi.hikaye_id(g, d)
        try:
            h = akis_okuma.goster_json(d, hid)
        except ApiHatasi as e:
            if e.http == 404:
                girdi.gecersiz("hikâye bulunamadı")
            raise
        if cid is not None:
            cid = girdi.cumle_id(g)
            try:
                akis_okuma._cumle_bul(h, cid)
            except ApiHatasi:
                girdi.gecersiz("cümle bulunamadı")
        metin, secili = _hikaye_metni(h, cid)
        b["hikaye"] = {"baslik": h.get("baslik"), "seviye": h.get("seviye"), "metin": metin}
        if secili:
            b["secili_cumle"] = secili
    if kid is not None:
        k = akis_gramer._arac("kural", "--dil", d, "--id", akis_gramer._kural_id(kid))
        b["gramer_kurali"] = {a: k.get(a) for a in ("ad", "kalip", "ozet", "aciklama", "ornekler", "fark")}
    return b


def _cevap_dogrula(o):
    o = dogrula._nesne(o)
    return {"metin": dogrula._metin(o.get("metin"), "metin", CEVAP_EN_COK)}


def sor(g):
    d = girdi.dil(g)
    ekran = g.get("ekran")
    if not isinstance(ekran, str) or not EKRAN_RE.match(ekran):
        girdi.gecersiz("geçersiz ekran adı")
    mesaj = girdi.metin(g, "mesaj", MESAJ_EN_COK)
    gecmis = _gecmis(g)
    baglam = _baglam(g, d, ekran)
    girdi.model_gerekli()
    dil_adi = akis_okuma._dil_adi(d)
    sistem, govde = istem.doldur("asistan", dil_adi=dil_adi, ton=istem.TON, baglam=istem.blok("baglam", baglam),
                                 gecmis=istem.blok("gecmis", gecmis), mesaj=istem.blok("mesaj", mesaj))

    def calis(is_):
        is_.asamaya_gec("asistan", etiket="Yanıt yazılıyor")
        # is_ verilmez: model.cagir istemi (öğrencinin sorusu) iş klasörüne yazardı; konuşma saklanmaz.
        return model.cagir("asistan", sistem, govde, _cevap_dogrula, sema=_SEMA, sahte_baglam={"dil": d})

    is_ = isler.Is("asistan", "sohbet", {"dil": d, "ekran": ekran}, calis, oncelik=0)
    return 202, {"is_id": isler.calistirici().ekle(is_).id}


GET_UCLAR: dict = {}
POST_UCLAR = {"/api/asistan": sor}
