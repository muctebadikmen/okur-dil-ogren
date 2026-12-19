"""Kelime olayları, geri al, Anki işleri (docs/arayuz-plani.md §3.7 A5, §3.9, §3.10).

Durum değiştiren her olay bir düğme basışından gelir; sunucu izinli olay/kaynak kümesini ve
`ogren` için anlam zorunluluğunu önden denetler, yazmayı kayit.py yapar. Anki'ye yalnız
anki.py gonder (izin listeli) yazar; kart silme, cevaplama, sync yok.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys

from . import arac, girdi, isler, yol
from .arac import ApiHatasi

ALANLAR = {"olay", "lemma", "yuzey", "anlam", "cumle", "kaynak", "kaynak_id", "not", "dogru"}
SINIR = {"lemma": 64, "yuzey": 64, "anlam": 200, "cumle": 600, "not": 200}


_KELIME_TAM = None
GIRIS_OLAYLARI = {"sonra", "ogren", "biliyorum"}
GIRIS_KAYNAKLARI = {None, "kullanici", "manuel"}  # öğrencinin elle girdiği kaynaklar (okuma/bitiş akışları lemmayı zaten koddan alır)


def kelime_gibi_mi(m) -> bool:
    """En çok 4 boşluklu parça; her parça ortak.KELIME_RE ile tam eşleşir (içe aktarmadakiyle aynı kural)."""
    global _KELIME_TAM
    if _KELIME_TAM is None:
        _KELIME_TAM = re.compile(r"^(?:" + yol.sabitler()["KELIME_RE"].pattern + r")$")
    p = str(m).split()
    return 1 <= len(p) <= 4 and all(_KELIME_TAM.match(x) for x in p)


def kelime_dogrula(m):
    if not kelime_gibi_mi(m):
        girdi.gecersiz(f"Bu bir kelime gibi görünmüyor: {str(m).strip()[:64]}")


def _olay_dogrula(o, i):
    if not isinstance(o, dict):
        girdi.gecersiz(f"olay {i} nesne olmalı")
    fazla = set(o) - ALANLAR
    if fazla:
        girdi.gecersiz(f"olay {i}: izinsiz alan: {', '.join(sorted(fazla))}")
    if o.get("olay") not in yol.OLAYLAR:
        girdi.gecersiz(f"olay {i}: 'olay' şunlardan biri olmalı: {', '.join(sorted(yol.OLAYLAR))}")
    c = {"olay": o["olay"]}
    for alan, en_cok in SINIR.items():
        v = o.get(alan)
        if v is None or v == "":
            continue
        if not isinstance(v, str) or len(v.strip()) > en_cok:
            girdi.gecersiz(f"olay {i}: '{alan}' en çok {en_cok} karakterlik metin olmalı")
        c[alan] = v.strip()
    if not c.get("lemma"):
        girdi.gecersiz(f"olay {i}: 'lemma' gerekli")
    k = o.get("kaynak")
    if k is not None:
        if k not in yol.KAYNAKLAR:
            girdi.gecersiz(f"olay {i}: 'kaynak' şunlardan biri olmalı: {', '.join(sorted(yol.KAYNAKLAR))}")
        c["kaynak"] = k
    kid = o.get("kaynak_id")
    if kid is not None:
        if not isinstance(kid, str) or not yol.HIKAYE_RE.match(kid):
            girdi.gecersiz(f"olay {i}: 'kaynak_id' hikâye id'si olmalı")
        c["kaynak_id"] = kid
    if c["olay"] in GIRIS_OLAYLARI and c.get("kaynak") in GIRIS_KAYNAKLARI:
        kelime_dogrula(c["lemma"])
    if c["olay"] == "ogren" and not c.get("anlam"):
        girdi.gecersiz(f"'{c['lemma']}': Öğrenmeye başla için bu cümledeki Türkçe anlam gerekli")
    if c["olay"] == "yoklama":
        if not isinstance(o.get("dogru"), bool):
            girdi.gecersiz(f"olay {i}: yoklama için 'dogru' true/false gerekli")
        c["dogru"] = o["dogru"]
    return c


def olay(g):
    d = girdi.dil(g)
    ol = g.get("olaylar")
    if not isinstance(ol, list) or not 1 <= len(ol) <= 50:
        girdi.gecersiz("'olaylar' 1-50 öğelik liste olmalı")
    temiz = [_olay_dogrula(o, i) for i, o in enumerate(ol, 1)]
    # `gonder` verilmezse profildeki `anki_otomatik` (varsayılan kapalı) karar verir; açık değer her zaman üstündür.
    acik_istek = g.get("gonder") is not None
    gonder = girdi.mantik(g, "gonder", False) if acik_istek else None
    r = arac.json_al("kayit.py", "kelime", "--dil", d, "--json", "-", girdi=json.dumps(temiz, ensure_ascii=False), yazar=True)
    girdi.ozet_sil()
    anki_is = None
    ogren_var = any(o["olay"] == "ogren" for o in temiz)
    if ogren_var and not yol.AYAR.anki_yok:
        if gonder is None:
            gonder = bool(girdi.profil().get("anki_otomatik"))
        if gonder:
            anki_is = gonder_isi_ekle(d, sessiz=False).id
    return {"kayit": r, "anki_is_id": anki_is}


def geri_al(g):
    d = girdi.dil(g)
    hid = g.get("hikaye_id")
    if hid is not None:
        hid = girdi.hikaye_id(g, d)
    r = arac.json_al("kayit.py", "geri-al", "--dil", d, yazar=True)
    girdi.ozet_sil()
    ip = (r or {}).get("iptal_edilen") or {}
    if hid and ip.get("olay") == "bakildi" and ip.get("lemma"):
        from .akis_okuma import bakilan_bayrak_kaldir
        bakilan_bayrak_kaldir(d, hid, ip["lemma"])
    return r


# ---------- Anki ----------

ACMA_ORTAMI = {"OKUR_ANKI_ACMA": "0"}  # bu ortam değişkeni anki.py'ye Anki'yi açıp beklemesini söyler (varsayılan: açmaz)

def _anki_kontrol_isi(is_):
    is_.asamaya_gec("anki", etiket="Anki bağlantısı")
    # "Bağlantıyı dene" / "Anki'yi aç" düğmeleri: Anki kapalıysa açar ve en çok ≈ 40 sn bekler.
    kod, r, err = arac.calistir("anki.py", "durum", zaman=75, ortam_ek=ACMA_ORTAMI)
    if kod == 3:
        raise isler.IsHatasi("anki_yok", "Anki'ye ulaşılamadı. Anki'yi açıp tekrar dene; kayıtlar yerelde duruyor.")
    if kod != 0:
        raise isler.IsHatasi("arac", arac._temiz(err) or "Anki aracı hata verdi.")
    return r


def anki_kontrol(g):
    girdi.anki_gerekli()
    is_ = isler.Is("anki_kontrol", "anki", {}, _anki_kontrol_isi, anahtar="anki_kontrol",
                   adimlar=[("anki", "Anki bağlantısı")])
    return 202, {"is_id": isler.calistirici().ekle(is_).id}


def _gonder_isi(is_, d, sessiz, ac=False):
    ek = ACMA_ORTAMI if ac else None
    if ac:
        is_.asamaya_gec("anki_ac", etiket="Anki açılıyor")
        kod, _, err = arac.calistir("anki.py", "durum", zaman=75, ortam_ek=ek)
        if kod == 3:
            raise isler.IsHatasi("anki_yok", "Anki açılamadı. Anki'yi kendin açıp tekrar dene; kelimelerin kayıtlı.")
        if kod != 0:
            raise isler.IsHatasi("arac", arac._temiz(err) or "Anki aracı hata verdi.")
    is_.asamaya_gec("anki", etiket="Anki'ye gönderiliyor")
    kod, r, err = arac.calistir("anki.py", "gonder", "--dil", d, *(["--sessiz"] if sessiz else []), yazar=True,
                                zaman=120 if ac else 300, ortam_ek=ek)
    if kod == 3:
        raise isler.IsHatasi("anki_yok", "Anki kapalı; kelimelerin kayıtlı, Anki açılınca gönderilebilir.")
    # çıkış 1 yalnız bazı kartlar eklenemediyse (ozet.hata > 0) sonuçtur: sonuç kelime bazında (sonuclar[].durum),
    # istemci "Anki'de" etiketini yalnız eklendi/zaten_var lemmaya koyar ve hatayı bildirir
    kismi = kod == 1 and isinstance(r, dict) and ((r.get("ozet") or {}).get("hata") or 0) > 0
    if (kod != 0 and not kismi) or not isinstance(r, dict):
        girdi.ozet_sil()
        raise isler.IsHatasi("arac", arac._temiz(err) or "Anki aracı hata verdi.")
    girdi.ozet_sil()
    return r


def gonder_isi_ekle(d, sessiz=False, ac=False):
    adimlar = ([("anki_ac", "Anki açılıyor")] if ac else []) + [("anki", "Anki'ye gönderiliyor")]
    is_ = isler.Is("anki_gonder", "anki", {"dil": d, "sessiz": sessiz, "ac": ac}, lambda i: _gonder_isi(i, d, sessiz, ac),
                   anahtar=f"anki_gonder|{d}|{int(sessiz)}|{int(ac)}", adimlar=adimlar)
    return isler.calistirici().ekle(is_)


def anki_gonder(g):
    girdi.anki_gerekli()
    d = girdi.dil(g)
    sessiz = girdi.mantik(g, "sessiz", False)
    ac = girdi.mantik(g, "ac", False)
    if not ac:
        # Hızlı yoklama: Anki'yi açmaz, beklemez (OKUR_ANKI_ACMA=1). Kapalıysa arayüz hemen "Anki'yi aç ve gönder" sunar.
        kod, veri, err = arac.calistir("anki.py", "durum", zaman=15)
        if kod == 3:
            raise ApiHatasi(503, "anki_yok", "Anki kapalı. Kelimelerin kayıtlı; Anki açılınca gönderilir.", {"acilabilir": True})
        arac.beklenen((kod, veri, err))
    return 202, {"is_id": gonder_isi_ekle(d, sessiz, ac).id}


def anki_one_getir(g):
    girdi.anki_gerekli()
    if yol.AYAR.anki_yasak:
        raise ApiHatasi(503, "anki_yok", "Testte Anki açılmaz.")
    yok = ApiHatasi(503, "anki_yok", "Anki açılamadı. Anki'yi kendin açıp tekrar dene.")
    if sys.platform != "darwin":
        raise yok
    try:
        r = subprocess.run(["open", "-a", "Anki"], check=False, timeout=15, capture_output=True)
    except (FileNotFoundError, subprocess.TimeoutExpired, OSError):
        raise yok
    if r.returncode != 0:
        raise yok
    return {"tamam": True}


GET_UCLAR = {}
POST_UCLAR = {
    "/api/kelime/olay": olay,
    "/api/kelime/geri-al": geri_al,
    "/api/anki/kontrol": anki_kontrol,
    "/api/anki/gonder": anki_gonder,
    "/api/anki/one-getir": anki_one_getir,
}
