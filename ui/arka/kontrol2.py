"""İkinci model kontrolü (DUZELTME-PLANI-4, R4): modelin serbest ürettiği test içeriği, ayrı bir model bağlamında kör
denetlenir. Yalnız iki yer: seviye testi bankası (kelime bankası ve modelin ürettiği gramer soruları, rol `kontrol2_banka`)
ve "Bildiklerimi sına" soruları (rol `kontrol2_soru`). Sözlük, cümle yardımı, sohbet, asistan, kelime önerisi ve veriden gelen
gramer testi kontrol edilmez.

Eşzamanlıdır (çağıranın işi içinde tek çağrı); log, arka plan işi ya da kayıt yok. Denetçiye etiket ve anahtar gitmez:
kelimeler abc sırasıyla, soruların doğru şıkkı olmadan. Model hatası (iki denemede geçersiz çıktı dahil) KontrolYapilamadi:
çağıran içeriği göstermez, öğrenci S10 metnini görür.

Sahte mod: ortak `kontrol2_*-1.json` dosyalarındaki `"$kabul"` yer tutucusu, denetçinin her soruda anahtarla aynı cevabı
verdiği çıktıyla doldurulur (`sahte_baglam`, gerçek modele hiç gitmez; iç içe JSON'u `model.ic_ice_coz` açar).
"""
from __future__ import annotations

import json

from . import istem, model, yol
from .arac import ApiHatasi
from .dogrula import Gecersiz

KONTROL_METNI = "Şu an kontrol edilemedi; biraz sonra tekrar dene."
SEBEPLER = ("cevapsiz", "cevap_farkli", "birden_cok_dogru")
_SEMA_SORULAR = {"type": "array", "items": {"type": "object", "required": ["id", "cevap", "tek_dogru"], "properties": {
    "id": {"type": "string"}, "cevap": {"type": ["integer", "null"]}, "tek_dogru": {"type": "boolean"}}}}
SEMA_BANKA = {"type": "object", "required": ["olmayan", "sorular"], "properties": {
    "olmayan": {"type": "array", "items": {"type": "string"}}, "sorular": _SEMA_SORULAR}}
SEMA_SORU = {"type": "object", "required": ["sorular"], "properties": {"sorular": _SEMA_SORULAR}}


class KontrolYapilamadi(ApiHatasi):
    def __init__(self, ayrinti=None):
        super().__init__(503, "kontrol_yapilamadi", KONTROL_METNI, ayrinti)


def _kor(sorular) -> list[dict]:
    """Denetçinin gördüğü soru: id, soru metni, şıklar; doğru şık yok."""
    return [{"id": str(s["id"]), "soru": s.get("soru") or s.get("cumle"), "secenekler": list(s["secenekler"])} for s in sorular]


def _kabul(sorular) -> str:
    return json.dumps({"sorular": [{"id": str(s["id"]), "cevap": s["dogru"], "tek_dogru": True} for s in sorular]},
                      ensure_ascii=False)


def _cevaplar(o) -> dict:
    """Denetçi çıktısındaki `sorular` -> {id: {cevap, tek_dogru}}; biçim bozuksa Gecersiz (model.cagir bir kez yeniden sorar)."""
    ss = o.get("sorular") if isinstance(o, dict) else None
    if not isinstance(ss, list):
        raise Gecersiz("'sorular' liste olmalı")
    c = {}
    for x in ss:
        if isinstance(x, dict) and isinstance(x.get("id"), str):
            cevap = x.get("cevap")
            c[x["id"]] = {"cevap": cevap if isinstance(cevap, int) and not isinstance(cevap, bool) else None,
                          "tek_dogru": x.get("tek_dogru") is True}
    return c


def _sebep(s, c) -> str | None:
    """Geçerse None; değilse SEBEPLER'den biri."""
    if c is None or c["cevap"] is None:
        return "cevapsiz"
    if c["cevap"] != s["dogru"]:
        return "cevap_farkli"
    if not c["tek_dogru"]:
        return "birden_cok_dogru"
    return None


def _cagir(rol: str, dil: str, bloklar: dict, dogrulayici, sema, is_, kabul: str):
    sistem, govde = istem.doldur(rol, dil_adi=yol.sabitler()["DILLER"][dil][0], **bloklar)
    try:
        return model.cagir(rol, sistem, govde, dogrulayici, is_=is_, sema=sema, sahte_baglam={"kabul": kabul})
    except model.ModelHatasi as e:
        raise KontrolYapilamadi({"kod": e.kod, "sebep": e.mesaj}) from None


def banka_kontrol(kelimeler: list[str], dil: str, is_=None, sorular: list[dict] | None = None) -> dict:
    """Tek `kontrol2_banka` çağrısı. Dönüş: {kelime: sözlükte var mı} ve (sorular verildiyse) {soru id: geçti mi}.
    Kelimelerin gerçek/uydurma etiketi denetçiye gitmez (abc sırası); sorular {id, cumle|soru, secenekler, dogru}."""
    kelimeler = sorted(dict.fromkeys(kelimeler))
    sorular = list(sorular or [])

    def dogrula(o):
        if not isinstance(o, dict) or not isinstance(o.get("olmayan"), list):
            raise Gecersiz("'olmayan' liste olmalı")
        return {str(w).strip().lower() if dil == "en" else str(w).strip() for w in o["olmayan"]}, _cevaplar(o)

    olmayan, cevap = _cagir("kontrol2_banka", dil, {"kelimeler": istem.blok("kelimeler", kelimeler),
                                                     "sorular": istem.blok("sorular", _kor(sorular))},
                            dogrula, SEMA_BANKA, is_, _kabul(sorular))
    sonuc = {w: w not in olmayan for w in kelimeler}
    sonuc.update({str(s["id"]): _sebep(s, cevap.get(str(s["id"]))) is None for s in sorular})
    return sonuc


def soru_kontrol(sorular: list[dict], dil: str, is_=None) -> dict:
    """Tek `kontrol2_soru` çağrısı, kör çözüm. sorular: [{id, soru, secenekler, dogru}] ->
    {"gecen": [id], "kalan": [{id, sebep}]} (sebep: cevapsiz, cevap_farkli, birden_cok_dogru)."""
    cevap = _cagir("kontrol2_soru", dil, {"sorular": istem.blok("sorular", _kor(sorular))},
                   _cevaplar, SEMA_SORU, is_, _kabul(sorular))
    gecen, kalan = [], []
    for s in sorular:
        sebep = _sebep(s, cevap.get(str(s["id"])))
        if sebep is None:
            gecen.append(s["id"])
        else:
            kalan.append({"id": s["id"], "sebep": sebep})
    return {"gecen": gecen, "kalan": kalan}
