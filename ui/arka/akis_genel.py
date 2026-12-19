"""Bağlam, özet, kelime listeleri, profil, seviye ve iş uçları (docs/arayuz-plani.md §4.3, §4.4).

GET uçları araç çıktısını aynen taşır; sunucu sayı hesaplamaz.
"""
from __future__ import annotations

import re

from . import arac, girdi, isler, yol
from .arac import ApiHatasi

AYAR_ANAHTARLARI = {"ilgi_alanlari", "hedef_birincil", "hedef_ikincil", "tempo", "aktif_dil", "zorluk", "uzunluk", "ses_acik", "anki_otomatik",
                  "ses", "ses_hizi", "haftalik_hedef_gun", "yeni_kelime_sayisi", "yeni_kelime_kaynagi", "motor"}
DIL_AYARLARI = {"zorluk", "uzunluk", "ses_acik", "ses", "ses_hizi", "yeni_kelime_sayisi", "yeni_kelime_kaynagi"}
HIZ_RE = re.compile(r"^[+-]\d{1,2}%$")
HEDEFLER = {"gunluk_konusma", "seyahat", "is", "akademik", "dizi_film", "kitap", "genel"}
DURUM_SUZGEC = {"yeni", "ogreniyor", "tanidik", "kalici", "zayiflayan", "biliyorsun", "ogreneceklerde", "karta_bekliyor",
                "askida", "bakildi"}


def _q(q, ad, varsayilan=None):
    return (q.get(ad) or [varsayilan])[0]


def _anki(q) -> bool:
    return _q(q, "anki", "0") == "1" and not yol.AYAR.anki_yok


# ---------- GET ----------

def model_durumu(a) -> dict:
    """Bağlamdaki model bilgisi: seçili motor (OKUR_MOTOR > `motor` ayarı > otomatik), öğrencinin ayarı, kurulu olanlar."""
    return {"var": a.model_var, "sahte": bool(a.sahte), "motor": a.secili_motor(), "motor_ayar": a.motor_ayar or "otomatik",
            "motorlar": {"claude": bool(a.claude), "codex": bool(a.codex)}}


def baglam(q):
    a = yol.AYAR
    diller = {k: list(v) for k, v in yol.sabitler()["DILLER"].items()}
    p = girdi.profil()
    girdi.motor_ayari_tazele(p)
    return {"deneme": a.deneme, "deste_kok": a.deste_kok, "veri": yol.goreli(a.veri), "profil": p,
            "diller": diller, "model": model_durumu(a),
            "aktif_isler": [i.id for i in isler.calistirici().aktifler()], "mod": a.mod, "anki_yok": a.anki_yok}


def ozet(q):
    d = _q(q, "dil", "")
    if not isinstance(d, str) or not yol.DIL_RE.match(d):
        girdi.gecersiz("geçersiz dil")
    if d not in (girdi.profil().get("diller") or {}):
        return {"bos": True}
    return girdi.ozet_al(d, _anki(q))


def kelimeler(q):
    d = girdi.dil({"dil": _q(q, "dil", "")})
    args = ["durumlar", "--dil", d]
    durum = _q(q, "durum")
    if durum:
        if durum not in DURUM_SUZGEC:
            girdi.gecersiz("geçersiz durum süzgeci")
        args += ["--durum", durum]
    lemma = _q(q, "lemma")
    if lemma:
        if len(lemma) > 64:
            girdi.gecersiz("lemma en çok 64 karakter")
        args += ["--lemma", lemma]
    if not _anki(q):
        args.append("--anki-yok")
    return arac.json_al("kayit.py", *args, zaman=120)


def kuyruk(q):
    d = girdi.dil({"dil": _q(q, "dil", "")})
    return arac.json_al("kayit.py", "kuyruk", "--dil", d)


def hikaye(q):
    d = girdi.dil({"dil": _q(q, "dil", "")})
    hid = girdi.hikaye_id({"id": _q(q, "id", "")}, d, "id")
    return girdi.hikaye_dosyasi(d, hid)


def is_al(is_id):
    if not yol.IS_RE.match(is_id):
        girdi.gecersiz("geçersiz iş id")
    is_ = isler.calistirici().al(is_id)
    if is_ is None:
        raise ApiHatasi(404, "yok", "İş yok.", {"is_id": is_id})
    return is_.disari()


def isler_al(q):
    c = isler.calistirici()
    if _q(q, "aktif", "0") == "1":
        return {"isler": [i.disari() for i in c.aktifler()]}
    with c.kilit:
        hepsi = list(c.isler.values())
    return {"isler": [i.disari() for i in hepsi][-50:]}


def is_iptal(is_id, g):
    if not yol.IS_RE.match(is_id):
        girdi.gecersiz("geçersiz iş id")
    is_ = isler.calistirici().iptal_istegi(is_id)  # kayıt aşamasında 409 iptal_edilemez
    if is_ is None:
        raise ApiHatasi(404, "yok", "İş yok.", {"is_id": is_id})
    return is_.disari()


# ---------- POST ----------

def profil_dil(g):
    d = girdi.dil(g, profilde=False)
    return arac.json_al("kayit.py", "dil-ekle", "--dil", d, yazar=True)


def profil_ayar(g):
    anahtar = girdi.secim(g, "anahtar", AYAR_ANAHTARLARI)
    deger = g.get("deger")
    d = None
    if anahtar in DIL_AYARLARI:
        d = girdi.dil(g)
    if anahtar in ("ses_acik", "anki_otomatik"):
        if not isinstance(deger, bool):
            girdi.gecersiz("'deger' true/false olmalı")
        deger = "evet" if deger else "hayir"
    elif anahtar == "ses":
        if not isinstance(deger, str) or len(deger) > 64 or not re.match(rf"^{d}-[A-Z]{{2}}-[A-Za-z0-9]+Neural$", deger):
            girdi.gecersiz(f"'deger' bu dile uygun bir ses adı olmalı (ör. {d}-XX-AdNeural)")
    elif anahtar == "ses_hizi":
        if not isinstance(deger, str) or not HIZ_RE.match(deger) or abs(int(deger[:-1])) > 50:
            girdi.gecersiz("'deger' -50% ile +50% arasında olmalı (ör. -10%)")
    elif anahtar == "haftalik_hedef_gun":
        deger = str(girdi.tamsayi({"deger": deger}, "deger", 1, 7))
    elif anahtar == "yeni_kelime_sayisi":
        # kayit.py ayarla dizge bekler ("0".."8"); arayüz sayı gönderir
        deger = str(girdi.tamsayi({"deger": deger}, "deger", 0, 8))
    elif anahtar in ("ilgi_alanlari", "hedef_ikincil"):
        if isinstance(deger, str):
            deger = [x for x in deger.split(",")]
        if not isinstance(deger, list) or not all(isinstance(x, str) for x in deger):
            girdi.gecersiz("'deger' metin listesi olmalı")
        deger = [x.strip() for x in deger if x.strip()]
        if any("," in x or len(x) > 40 for x in deger) or len(deger) > 20:
            girdi.gecersiz("liste öğeleri en çok 40 karakter, virgülsüz; en çok 20 öğe")
        if anahtar == "ilgi_alanlari" and not deger:
            girdi.gecersiz("en az bir ilgi alanı gerekli")
        if anahtar == "hedef_ikincil":
            if len(deger) > 2 or not set(deger) <= HEDEFLER:
                girdi.gecersiz("ikincil hedef en çok 2 tane ve listeden olmalı")
            if not deger:
                deger = [""]
        deger = ",".join(deger)
    else:
        kume = {"yeni_kelime_kaynagi": {"havuz", "yapay"}, "hedef_birincil": HEDEFLER, "tempo": {"hafif", "dengeli", "yogun"}, "zorluk": girdi.ZORLUKLAR,
                "uzunluk": girdi.UZUNLUKLAR}.get(anahtar)
        if anahtar == "aktif_dil":
            deger = girdi.dil({"dil": deger})
        elif anahtar == "motor":
            if deger not in yol.MOTOR_SECENEKLERI:
                girdi.gecersiz(f"'deger' şunlardan biri olmalı: {', '.join(yol.MOTOR_SECENEKLERI)}")
        elif deger not in kume:
            girdi.gecersiz(f"'deger' şunlardan biri olmalı: {', '.join(sorted(kume))}")
    args = ["ayarla", "--anahtar", anahtar, f"--deger={deger}"]
    if d:
        args += ["--dil", d]
    p = arac.json_al("kayit.py", *args, yazar=True)
    if anahtar == "motor":
        girdi.motor_ayari_tazele(p)
    return p


def seviye(g):
    d = girdi.dil(g)
    olay = girdi.secim(g, "olay", {"onay", "ret"})
    sev = girdi.secim(g, "seviye", set(yol.sabitler()["SEVIYELER"]))
    beceri = girdi.secim(g, "beceri", {"okuma", "kelime", "gramer"}, zorunlu=False, varsayilan="kelime")
    return arac.json_al("kayit.py", "seviye", "--dil", d, "--olay", olay, "--seviye", sev, "--beceri", beceri, yazar=True)


GET_UCLAR = {
    "/api/baglam": baglam,
    "/api/ozet": ozet,
    "/api/kelimeler": kelimeler,
    "/api/kuyruk": kuyruk,
    "/api/hikaye": hikaye,
    "/api/isler": isler_al,
}
POST_UCLAR = {
    "/api/profil/dil": profil_dil,
    "/api/profil/ayar": profil_ayar,
    "/api/seviye": seviye,
}
