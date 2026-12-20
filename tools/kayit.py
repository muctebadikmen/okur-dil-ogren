#!/usr/bin/env python3
"""okur-claude kayıt aracı: proje dosyalarına yazan tek kapı ve ilerleme özeti.

Kayıtlar ekleme yapılan olay dosyalarıdır (veri/<dil>/*.jsonl); durum ve sayılar
her seferinde bu olaylardan (ve Anki'den) hesaplanır, saklanmaz.

Komutlar:
  dil-ekle      dili profile ekler, veri/<dil>/ dosyalarını açar
  profil        profili gösterir           ayarla     profil ayarı değiştirir
  kelime        kelime olayı yazar (bakildi, ogren, biliyorum, sonra, ...)
  geri-al       son kelime olayını iptal eder (iptal olayı yazar, silmez)
  durumlar      kelimelerin görünen durumları        kuyruk    Öğrenecekler kuyruğu
  yoklama-adaylari  "Zaten biliyorum" yoklamasına uygun kelimeler (yazmaz)
  yerlestirme   onaylanan seviye ölçümünü yazar (--onay) ya da yazmadan gösterir (--onizleme)
  seviye        seviye önerisi/onay/ret
  hikaye-kabul  ölçülmüş ve kontrol edilmiş taslağı hikâyelere alır
  goster        hikâyeyi okunacak biçimde yazdırır (--json: cümle id'li ve belirteçlere bölünmüş, arayüz için)
  okuma-bitir   okuma sonu: kayıt, bitiş listesi (bitis_listesi: hedef/bakildi/yeni, kesilen; kelime olayı yazmaz),
                zorluk_onerisi (yazmaz), tahmin güncellemesi (--basla ISO: okuma süresi = şimdi - basla, 1..90 dk)
  ozet          ilerleme özeti (UI bu komutun --json çıktısını okur)

Çıkış kodları: 0 tamam · 1 iş kuralı reddi (ör. ölçülmemiş taslak) · 2 kullanım/veri hatası ·
3 Anki'ye ulaşılamadı (yerel kayıt yine de yazıldı).
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import timedelta
from pathlib import Path

import ortak

OLAYLAR = {"bakildi", "bilmiyorum", "biliyorum", "yeniden_ogren", "yoklama", "sonra", "kuyruktan_cik", "ogren"}
KAYNAKLAR = {"hikaye", "kendi", "sohbet", "test", "kullanici", "ice_aktarma", "bitis", "yoklama",
             "manuel", "hazirlik", "seri", "hedef", "baslangic"}


def _dil_dosyalari(dil):
    k = ortak.dil_yolu(dil)
    (k / "hikayeler").mkdir(parents=True, exist_ok=True)
    for ad in ("kelimeler.jsonl", "okumalar.jsonl", "olcumler.jsonl"):
        (k / ad).touch(exist_ok=True)
    if not (k / "bantlar.json").exists():
        ortak.yaz_json(k / "bantlar.json", {})


def dil_ekle(dil):
    if dil not in ortak.DILLER:
        ortak.hata(f"desteklenen diller: {', '.join(ortak.DILLER)}")
    p = ortak.profil()
    if dil not in p["diller"]:
        p["diller"][dil] = {"eklenme": ortak.iso(), "asama": "okur", "zorluk": "rahat", "uzunluk": "kisa",
                            "deste": f"{ortak.DESTE_KOK}::{ortak.DILLER[dil][0]}",
                            "ses_acik": True, "ses": ortak.SESLER.get(dil), "ses_hizi": "-10%",
                            "yeni_kelime_sayisi": YENI_KELIME_VARSAYILAN, "yeni_kelime_kaynagi": "havuz"}
    p["aktif_dil"] = p.get("aktif_dil") or dil
    ortak.yaz_json(ortak.profil_yolu(), p)
    _dil_dosyalari(dil)
    return p


YENI_KELIME_VARSAYILAN = 3  # dil-ekle varsayılanı; okuyanlar .get("yeni_kelime_sayisi", 3) ile aynı

GLOBAL_AYAR = {"aktif_dil", "tempo", "haftalik_hedef_gun", "ilgi_alanlari", "hedef_birincil", "hedef_ikincil",
               "aciklama_dili", "anki_otomatik", "motor"}
MOTOR_SECENEKLERI = ("otomatik", "claude", "codex")  # yapay zeka motoru; yoksa otomatik (ui/arka/yol.py ile aynı)
DIL_AYAR = {"zorluk": set(ortak.ZORLUK), "uzunluk": set(ortak.UZUNLUK_DK), "deste": None,
            "asama": {"baslangic", "okur"}, "ses": None, "ses_hizi": None, "ses_acik": {"evet", "hayir"},
            "yeni_kelime_sayisi": {str(n) for n in range(0, 9)}, "yeni_kelime_kaynagi": {"havuz", "yapay"}}


def ayarla(anahtar, deger, dil=None):
    p = ortak.profil()
    if anahtar in DIL_AYAR:
        if not dil or dil not in p["diller"]:
            ortak.hata("bu ayar dil başınadır: --dil verilmeli ve dil profilde olmalı")
        izin = DIL_AYAR[anahtar]
        if izin and deger not in izin:
            ortak.hata(f"{anahtar} değerleri: {', '.join(sorted(izin))}")
        if anahtar == "deste" and not deger.startswith("Okur::"):
            ortak.hata("deste adı 'Okur::' ile başlamalı")
        if anahtar == "ses_acik":
            deger = deger == "evet"
        elif anahtar == "yeni_kelime_sayisi":
            deger = int(deger)  # hikâye başına yeni kelime (K9-A/K10): 0-8 tam sayı
        p["diller"][dil][anahtar] = deger
    elif anahtar in GLOBAL_AYAR:
        if anahtar == "tempo":
            if deger not in ortak.TEMPO_GUN:
                ortak.hata("tempo: hafif, dengeli, yogun")
            p["tempo"] = deger
            p["haftalik_hedef_gun"] = ortak.TEMPO_GUN[deger]
        elif anahtar == "haftalik_hedef_gun":
            try:
                p[anahtar] = max(1, min(7, int(deger)))
            except ValueError:
                ortak.hata(f"{anahtar} bir tam sayı olmalı (1-7), verilen: {deger!r}")
        elif anahtar == "ilgi_alanlari":
            p[anahtar] = [x.strip() for x in deger.split(",") if x.strip()]
        elif anahtar == "hedef_birincil":
            p["hedef"]["birincil"] = deger
        elif anahtar == "hedef_ikincil":
            p["hedef"]["ikincil"] = [x.strip() for x in deger.split(",") if x.strip()][:2]
        elif anahtar == "anki_otomatik":
            if deger not in ("evet", "hayir"):
                ortak.hata("anki_otomatik değerleri: evet, hayir")
            p[anahtar] = deger == "evet"
        elif anahtar == "motor":
            if deger not in MOTOR_SECENEKLERI:
                ortak.hata(f"motor değerleri: {', '.join(MOTOR_SECENEKLERI)}")
            p[anahtar] = deger
        elif anahtar == "aktif_dil":
            if deger not in p["diller"]:
                ortak.hata(f"'{deger}' profilde yok; önce dil-ekle")
            p[anahtar] = deger
        else:
            p[anahtar] = deger
    else:
        ortak.hata(f"bilinmeyen ayar: {anahtar}")
    ortak.yaz_json(ortak.profil_yolu(), p)
    return p


# ---------- kelime olayları ----------

def _hikaye(dil, hid):
    if not hid:
        return None
    return ortak.oku_json(ortak.dil_yolu(dil) / "hikayeler" / f"{hid}.json")


def kelime_olayi_hazirla(dil, o: dict) -> dict:
    olay = o.get("olay")
    if olay not in OLAYLAR:
        ortak.hata(f"olay şunlardan biri olmalı: {', '.join(sorted(OLAYLAR))}")
    if not (o.get("lemma") or "").strip():
        ortak.hata("lemma boş olamaz")
    kay = o.get("kaynak") or {"sonra": "manuel", "biliyorum": "kullanici", "bakildi": "hikaye"}.get(olay, "kullanici")
    if kay not in KAYNAKLAR:
        ortak.hata(f"kaynak şunlardan biri olmalı: {', '.join(sorted(KAYNAKLAR))}")
    k = {"id": ortak.yeni_id(), "t": ortak.iso(), "olay": olay, "lemma": ortak.norm(o["lemma"]), "kaynak": kay}
    for alan in ("yuzey", "anlam", "cumle", "kaynak_id", "not", "deste"):
        if o.get(alan):
            k[alan] = str(o[alan]).strip()
    if olay == "ogren":
        if not k.get("anlam"):
            ortak.hata(f"'{k['lemma']}': ogren için bağlamdaki Türkçe anlam gerekli (anlamsız kart oluşmaz)")
        k["anahtar"] = ortak.anahtar(dil, k["lemma"], k["anlam"])
        k.setdefault("deste", ortak.deste_adi(dil))
        h = _hikaye(dil, k.get("kaynak_id"))
        if h:
            k["kaynak_adi"] = h.get("baslik", "")
    if olay == "yoklama":
        if "dogru" not in o:
            ortak.hata("yoklama için dogru (true/false) gerekli")
        k["dogru"] = bool(o["dogru"])
    return k


def kelime_yaz(dil, olaylar: list[dict]) -> dict:
    ortak.dil_profili(dil)
    once = ortak.yerel_kayitlar(dil)
    kayitlar = [kelime_olayi_hazirla(dil, o) for o in olaylar]
    ortak.ekle_jsonl(ortak.dil_yolu(dil) / "kelimeler.jsonl", kayitlar)
    sonra = ortak.yerel_kayitlar(dil)
    cikti = []
    for k in kayitlar:
        r = sonra.get(k["lemma"])
        s = {"olay": k["olay"], "lemma": k["lemma"], "id": k["id"],
             "durum": ortak.gorunen_durum(r, None)}
        if k["olay"] == "bakildi":
            s["onceki_bakis"] = (once.get(k["lemma"]) or {}).get("bakis", 0)
            s["kayitli_mi"] = bool(r and (r["iddia"] or r["kartli"] or r["bekleyen"] or r["kuyruk"]))
        if k["olay"] == "ogren":
            s["anahtar"] = k["anahtar"]
            baska = [a for a in (r["anlamlar"].values() if r else []) if ortak.anlam_parcasi(a) != ortak.anlam_parcasi(k["anlam"])]
            if baska:
                s["bu_lemmanin_diger_anlamlari"] = baska
        cikti.append(s)
    sayilar: dict = {}
    for k in kayitlar:
        sayilar[k["olay"]] = sayilar.get(k["olay"], 0) + 1
    return {"yazilan": cikti, "sayilar": sayilar}


def geri_al(dil):
    olaylar = ortak.oku_jsonl(ortak.dil_yolu(dil) / "kelimeler.jsonl")
    iptal = {o.get("hedef_id") for o in olaylar if o.get("olay") == "iptal"}
    for o in reversed(olaylar):
        if o["olay"] in ("iptal", "kart_eklendi") or o["id"] in iptal:
            continue
        uyari = None
        if o["olay"] == "ogren" and o["anahtar"] in ortak.yerel_kayitlar(dil).get(o["lemma"], {}).get("kartli", {}):
            uyari = ("Kayıt geri alındı ama kart Anki'ye zaten gönderilmişti: araç kart silmez, kart Anki'de "
                     "kalır ve kelime 'Yeni' görünmeye devam eder. İstersen Anki'de kartı silebilir ya da askıya alabilirsin.")
        ortak.ekle_jsonl(ortak.dil_yolu(dil) / "kelimeler.jsonl",
                         [{"id": ortak.yeni_id(), "t": ortak.iso(), "olay": "iptal", "hedef_id": o["id"],
                           "lemma": o["lemma"]}])
        return {"iptal_edilen": {k: o[k] for k in ("olay", "lemma", "t")}, "uyari": uyari}
    ortak.hata("geri alınacak olay yok", ortak.CIKIS_KARAR)


YOKLAMA_KAYNAKLARI = {"kullanici", "ice_aktarma"}


def yoklama_adaylari(dil, en_cok=2):
    """'Zaten biliyorum' yoklamasına uygun kelimeler: Biliyorsun, iddia kaynağı kullanici/ice_aktarma, hiç
    yoklanmamış (her iddia en çok bir kez). Bekleme yok (R0: uygulama zamanlamaz). En eski iddia önce. Yazmaz."""
    ortak.dil_profili(dil)
    dur, _ = ortak.durumlar(dil, anki_kullan=False)
    uygun = sorted(((ortak.zaman(d["iddia"]["t"]), L, d["iddia"]["t"]) for L, d in dur.items()
                    if d["durum"] == "biliyorsun" and d["iddia"]
                    and d["iddia"].get("kaynak") in YOKLAMA_KAYNAKLARI and not d["yoklamalar"]))
    return {"uygun": len(uygun), "secilen": [{"lemma": L, "iddia_t": t} for _, L, t in uygun[:max(0, en_cok)]]}


# ---------- ölçüm ve seviye ----------

def _yerlestirme_hesapla(dil, merdiven_yolu=None, gramer=None, hic_bilmiyorum=False):
    """(olay alanları, yeni bantlar, test kelime olayları). Hiçbir şey yazmaz."""
    ortak.dil_profili(dil)
    olay = {}
    yeni_bant = {}
    kelime_olaylari = []
    if hic_bilmiyorum:
        olay.update(kelime_tabani=0, kelime_seviyesi="A0", gramer_seviyesi="A0", okuma_seviyesi="A0",
                    yontem="hic_bilmiyorum")
    else:
        m = ortak.oku_json(Path(merdiven_yolu))
        if not m or not m.get("bitti"):
            ortak.hata("merdiven testi bitmemiş", ortak.CIKIS_KARAR)
        import olc
        s = olc._sonuc(m)
        gr = gramer or s["kelime_seviyesi"]
        okuma = min(s["kelime_seviyesi"], gr, key=ortak.bant_sira)
        olay.update(kelime_tabani=s["kelime_tabani"], kelime_seviyesi=s["kelime_seviyesi"], gramer_seviyesi=gr,
                    okuma_seviyesi=okuma, yontem="merdiven", donusler=s["donusler"], sahte_evet=s["sahte_evet"],
                    gercek_kart=s["gercek_kart"])
        yeni_bant = s["bantlar"]
        kelime_olaylari = [{"olay": "biliyorum", "lemma": w, "kaynak": "test"} for w in s["bilinen_iddialar"]] + \
                          [{"olay": "bilmiyorum", "lemma": w, "kaynak": "test"} for w in s["bilinmeyenler"]]
    return olay, yeni_bant, kelime_olaylari


def yerlestirme_onizleme(dil, merdiven_yolu=None, gramer=None, hic_bilmiyorum=False):
    """Onaydan önce gösterilecek sonuç; hiçbir dosyaya yazmaz."""
    olay, _, kelime_olaylari = _yerlestirme_hesapla(dil, merdiven_yolu, gramer, hic_bilmiyorum)
    # Yalnız ölçümden gelen tahmin (taban dışı iddialar yok): aralık kelime_tahmini ile aynı kuraldan.
    sd = {"taban": olay["kelime_tabani"], "guncelleme_sayisi": ortak.seviye_durumu(dil)["guncelleme_sayisi"]}
    tah = ortak.kelime_tahmini(dil, {}, {}, sd)
    return {"onizleme": {k: olay[k] for k in ("kelime_tabani", "kelime_seviyesi", "gramer_seviyesi",
                                               "okuma_seviyesi", "yontem")}
            | {"test_iddialari": len(kelime_olaylari), "kelime_tahmini": {k: tah[k] for k in ("deger", "alt", "ust")}},
            "yazilmadi": True}


def yerlestirme(dil, merdiven_yolu=None, gramer=None, hic_bilmiyorum=False):
    hesap, yeni_bant, kelime_olaylari = _yerlestirme_hesapla(dil, merdiven_yolu, gramer, hic_bilmiyorum)
    olay = {"id": ortak.yeni_id(), "t": ortak.iso(), "olay": "yerlestirme", **hesap}
    ayarla("asama", "baslangic" if hic_bilmiyorum else "okur", dil)
    ortak.ekle_jsonl(ortak.dil_yolu(dil) / "olcumler.jsonl", [olay])
    if kelime_olaylari:
        kelime_yaz(dil, kelime_olaylari)
    if yeni_bant:
        b = ortak.bant_dosyasi(dil)
        for L, v in yeni_bant.items():
            b.setdefault(L, v)
        ortak.yaz_json(ortak.dil_yolu(dil) / "bantlar.json", b)
    return {"yazildi": olay, "test_iddialari": len(kelime_olaylari)}


def seviye(dil, olay, sev, beceri="okuma"):
    if olay not in ("oneri", "onay", "ret"):
        ortak.hata("olay: oneri, onay, ret")
    sd = ortak.seviye_durumu(dil)
    k = {"id": ortak.yeni_id(), "t": ortak.iso(), "olay": f"seviye_{olay}", "beceri": beceri, "seviye": sev,
         "once": (sd["seviye"] or {}).get(beceri)}
    ortak.ekle_jsonl(ortak.dil_yolu(dil) / "olcumler.jsonl", [k])
    return {"yazildi": k, "seviye_simdi": ortak.seviye_durumu(dil)["seviye"]}


ZORLUK_AD = {"rahat": "Rahat", "orta": "Orta", "destekli": "Destekli", "zorlayici": "Zorlayıcı"}


def zorluk_onerisi(dil):
    """"Nasıldı?" önerisi (karar 14, S1). Cevaplı okumalar (yeniden okuma, kendi metni ve "Geç" sayılmaz) aynı cevapla
    ("kolay"/"zor") bitiyor ve seri uzunluğu çiftse tek öneri; uçta yok. Hiçbir şey yazmaz: kabul öğrencinin
    `ayarla --anahtar zorluk` cevabıdır. Döner: {yon, once, sonra, metin} ya da None."""
    kendi = {h["id"] for h in ortak.hikayeler(dil) if h.get("tur") == "kendi"}
    cevaplar = [o["nasildi"] for o in ortak.okuma_olaylari(dil) if o.get("olay") == "bitti" and o.get("nasildi")
                and not o.get("tekrar_okuma") and o.get("hikaye_id") not in kendi]
    if not cevaplar or cevaplar[-1] not in ("kolay", "zor"):
        return None
    son = cevaplar[-1]
    seri = next((i for i, c in enumerate(reversed(cevaplar)) if c != son), len(cevaplar))
    if seri % 2:
        return None
    merdiven = list(ortak.ZORLUK)  # rahat → orta → destekli → zorlayici
    once = ortak.dil_profili(dil).get("zorluk", "rahat")
    i = merdiven.index(once) + (1 if son == "kolay" else -1)
    if not 0 <= i < len(merdiven):
        return None
    sonra = merdiven[i]
    yon, cevap, fiil = ("artir", "Kolaydı", "artıralım") if son == "kolay" else ("azalt", "Zordu", "azaltalım")
    return {"yon": yon, "once": once, "sonra": sonra,
            "metin": f"İki hikâyedir '{cevap}' dedin. Zorluğu {fiil} mı? ({ZORLUK_AD[once]} → {ZORLUK_AD[sonra]})"}


# ---------- hikâye ----------

def hikaye_kabul(taslak_yolu):
    t = ortak.oku_json(Path(taslak_yolu))
    if t is None:
        ortak.hata(f"taslak yok: {taslak_yolu}")
    o = t.get("olcum")
    if not o or o.get("karar") != "kabul":
        ortak.hata("taslak ölçülmemiş ya da ölçüm kabul vermedi (olc.py olc)", ortak.CIKIS_KARAR)
    if o.get("taslak_ozeti") != ortak.taslak_ozeti(t):
        ortak.hata("taslak ölçümden sonra değişmiş; yeniden ölç", ortak.CIKIS_KARAR)
    if t.get("tur") != "kendi":
        k = t.get("kontrol")
        if not k or k.get("karar") not in ("pass", "fix_inline"):
            ortak.hata("kontrolcü onayı yok (olc.py olc --kontrol); kontrolden geçmeyen hikâye gösterilmez",
                       ortak.CIKIS_KARAR)
        if k.get("metin_ozeti") and k["metin_ozeti"] != ortak.metin_ozeti(t):
            ortak.hata("metin kontrolcüden sonra değişmiş; kontrolcüyü yeniden çağır (en çok 2 tur)",
                       ortak.CIKIS_KARAR)
    dil = t["dil"]
    ortak.dil_profili(dil)
    simdi = ortak.simdi()
    klasor = ortak.dil_yolu(dil) / "hikayeler"
    # id saniye çözünürlüklüdür (kalıp değişmez): aynı saniyede ikinci kabul ilkini ezmesin diye saniye ilerletilir.
    while (klasor / f"{dil}-{simdi.strftime('%Y%m%d-%H%M%S')}.json").exists():
        simdi += timedelta(seconds=1)
    t["id"] = f"{dil}-{simdi.strftime('%Y%m%d-%H%M%S')}"
    t["olusturma"] = ortak.iso(simdi)
    if t.get("seri") and not t["seri"].get("id"):
        t["seri"]["id"] = t["id"]
    yol = klasor / f"{t['id']}.json"
    ortak.yaz_json(yol, t)
    b = ortak.bant_dosyasi(dil)
    for L, v in (t.get("bantlar") or {}).items():
        b.setdefault(ortak.norm(L), v)
    duzeltilen = {}
    for L, v in ((t.get("kontrol") or {}).get("bant_duzeltmeleri") or {}).items():
        L = ortak.norm(L)
        if b.get(L) != v:
            duzeltilen[L] = {"once": b.get(L), "sonra": v}
            b[L] = v  # kontrolcü düzeltmesi önbelleği ezer (docs/tasarim.md §5)
    ortak.yaz_json(ortak.dil_yolu(dil) / "bantlar.json", b)
    return {"id": t["id"], "dosya": str(yol), "kapsama": o["kapsama"], "uyum": o["uyum"],
            "yeni_kelime_sayisi": o["yeni_kelime_sayisi"], "kontrolcu_bant_duzeltmesi": duzeltilen}


def _bitenler(dil):
    return {o["hikaye_id"] for o in ortak.okuma_olaylari(dil) if o.get("olay") == "bitti"}


def yarim_hikaye(dil):
    biten = _bitenler(dil)
    for h in reversed(ortak.hikayeler(dil)):
        if h["id"] not in biten:
            return h
    return None


def _goster_hikaye(dil, hid=None):
    h = _hikaye(dil, hid) if hid else (yarim_hikaye(dil) or (ortak.hikayeler(dil) or [None])[-1])
    if not h:
        ortak.hata("gösterilecek hikâye yok", ortak.CIKIS_KARAR)
    return h


def _parcalar(cumle, lem, adlar):
    """Cümleyi ölçümle aynı belirteçlere böler. Birleşim cümleye birebir eşittir; k: true olanlar
    ortak.belirtecler sırasıdır (no 0'dan). lemma ölçümdeki gibi: lemmalar eşlemesi, yoksa küçük harf."""
    out, son, no = [], 0, 0
    for mt in ortak.KELIME_RE.finditer(cumle):
        if mt.start() > son:
            out.append({"m": cumle[son:mt.start()], "k": False})
        y = mt.group(0)
        f = ortak.norm(y)
        out.append({"m": y, "k": True, "no": no, "lemma": f if f in adlar else lem.get(f, f), "ad": f in adlar})
        no += 1
        son = mt.end()
    if son < len(cumle):
        out.append({"m": cumle[son:], "k": False})
    return out


def goster_json(dil, hid=None):
    """Arayüzün okuma ekranı için: cümle id'li, belirteçlere bölünmüş metin. Kapsama dışında sayı yok."""
    h = _goster_hikaye(dil, hid)
    o = h.get("olcum") or {}
    lem = {ortak.norm(k): ortak.norm(v) for k, v in (h.get("lemmalar") or {}).items()}
    adlar = {ortak.norm(a) for a in h.get("ozel_adlar") or []}
    return {
        "id": h["id"], "dil": h.get("dil", dil), "baslik": h["baslik"], "tur": h.get("tur"),
        "seviye": h.get("seviye"), "uzunluk": h.get("uzunluk"), "parca": h.get("parca"), "seri": h.get("seri"),
        "secenekler": h.get("secenekler"), "bitti": h["id"] in _bitenler(dil),
        "meta": {"kapsama": o.get("kapsama"), "uyum": o.get("uyum"), "yeni_kelime_sayisi": o.get("yeni_kelime_sayisi")},
        "hedef_kelimeler": h.get("hedef_kelimeler", []), "hedef_anlamlar": h.get("hedef_anlamlar") or {},
        "paragraflar": [[{"id": f"p{pi}s{si}", "metin": c, "parcalar": _parcalar(c, lem, adlar)}
                         for si, c in enumerate(p, 1)] for pi, p in enumerate(h["paragraflar"], 1)],
    }


def goster(dil, hid=None, idli=False):
    h = _goster_hikaye(dil, hid)
    o = h.get("olcum", {})
    sat = [f"# {h['baslik']}", ""]
    meta = []
    if h.get("seviye"):
        meta.append(h["seviye"])
    if o.get("kapsama") is not None:
        meta.append(f"≈ %{o['kapsama']:g} bilinen")
        meta.append(f"{o.get('yeni_kelime_sayisi', 0)} yeni kelime")
    if h.get("parca"):
        meta.append(f"Parça {h['parca'][0]}/{h['parca'][1]}")
    if h.get("seri"):
        meta.append(f"Bölüm {h['seri']['bolum']}")
    sat += [" · ".join(meta), ""]
    for pi, p in enumerate(h["paragraflar"], 1):
        if idli:
            sat.append(" ".join(f"[p{pi}s{si}] {c}" for si, c in enumerate(p, 1)))
        else:
            sat.append(" ".join(p))
        sat.append("")
    if h.get("secenekler"):
        sat.append("Seçenekler:")
        sat += [f"- ({s['id']}) {s['etiket']}" for s in h["secenekler"]]
    sat.append(f"(hikâye id: {h['id']})")
    return "\n".join(sat)


def _ilk_cumle(h, lemma):
    lem = {ortak.norm(k): ortak.norm(v) for k, v in (h.get("lemmalar") or {}).items()}
    for p in h["paragraflar"]:
        for c in p:
            for y in ortak.belirtecler(c):
                if lem.get(ortak.norm(y), ortak.norm(y)) == lemma:
                    return c, y
    return "", ""


def okuma_bitir(dil, hid, anlamadim=None, nasildi=None, anki_kullan=True, basla=None):
    h = _hikaye(dil, hid)
    if not h:
        ortak.hata(f"hikâye yok: {hid}")
    tekrar = hid in _bitenler(dil)
    simdi = ortak.simdi()
    gecen = (simdi - ortak.zaman(h["olusturma"])).total_seconds() / 60
    if basla:  # okuma ekranının açılışı (W4-A): gerçek okuma süresi; yoksa kabulden geçen süre
        try:
            okunan = (simdi - ortak.zaman(basla)).total_seconds() / 60
        except (ValueError, TypeError):
            ortak.hata(f"--basla geçerli bir zaman değil: {basla}")
        sure = None if tekrar else max(1, min(90, round(okunan)))
    else:
        sure = None if tekrar or gecen > 180 else max(1, min(90, round(gecen)))
    hedefler = [ortak.norm(x) for x in h.get("hedef_kelimeler", [])]
    bakilan = sorted({o["lemma"] for o in ortak.kelime_olaylari(dil)
                      if o["olay"] == "bakildi" and o.get("kaynak_id") == hid})
    cikti = {"hikaye_id": hid, "baslik": h["baslik"], "tekrar_okuma": tekrar, "sure_dk": sure,
             "bakilan": bakilan, "anlamadim": anlamadim or [], "nasildi": nasildi,
             "sayilar": {"bakilan": len(bakilan), "anlamadim": len(anlamadim or [])}}
    # Hedef kelimeler kendiliğinden karta DÖNMEZ (proje sahibi kararı 2026-11-15: "Hayır, önce sor").
    # Kuyrukta olan ve metinde geçen hedefler aday olarak listelenir; kart yalnız öğrencinin açık
    # "Öğrenmeye başla" cevabıyla (kayit.py kelime --olay ogren + anki.py gonder) oluşur.
    kartlasan, adaylar = [], []
    if h.get("tur") != "kendi":
        dur, _ = ortak.durumlar(dil, anki_kullan=False)
        kullanim = (h.get("olcum") or {}).get("hedef_kullanim", {})
        for L in hedefler:
            d = dur.get(L)
            if not d or d["durum"] != "ogreneceklerde" or not kullanim.get(L):
                continue
            c, y = _ilk_cumle(h, L)
            adaylar.append({"lemma": L, "anlam": (h.get("hedef_anlamlar") or {}).get(L) or (d["kuyruk"] or {}).get("anlam"),
                            "cumle": c, "yuzey": y, "kaynak_id": hid})
    cikti["kartlasan_hedefler"] = kartlasan  # geriye uyum: artık hep boş
    cikti["kart_adaylari"] = adaylar  # geriye uyum (K9-A): yerini bitis_listesi aldı
    # Bitişte tek yeni kelime listesi (K9-A): hedef -> bakıldı -> yeni; hiçbir şey yazmaz, Kaydet öğrencinin cevabıdır.
    dur_b, _ = ortak.durumlar(dil, anki_kullan=False)
    bnt_b = {**{ortak.norm(k): v for k, v in (h.get("bantlar") or {}).items()}, **ortak.bantlar(dil)}
    tah_b = ortak.kelime_tahmini(dil, dur_b, bnt_b)
    cikti["bitis_listesi"], cikti["kesilen"] = ortak.bitis_listesi(dil, h, bakilan, dur_b, bnt_b,
                                                                    tah_b["deger"] if tah_b else None)
    # Zorluk yalnız öğrencinin ayarı (karar 14): okuma sonu zorluk kaydı yazmaz; öneri aşağıda, okuma kaydından sonra.
    o = h.get("olcum") or {}
    sd = ortak.seviye_durumu(dil)
    # kelime tabanı sürekli güncelleme (D188): yalnız AI hikâyesi, ilk okuma
    if not tekrar and h.get("tur") != "kendi" and sd["taban"]:
        dur, _ = ortak.durumlar(dil, anki_kullan=False)
        bnt = ortak.bantlar(dil)
        adlar = {ortak.norm(a) for a in h.get("ozel_adlar") or []}
        lem = {ortak.norm(k): ortak.norm(v) for k, v in (h.get("lemmalar") or {}).items()}
        lemmalar = {lem.get(ortak.norm(y), ortak.norm(y)) for p in h["paragraflar"] for c in p
                    for y in ortak.belirtecler(c) if ortak.norm(y) not in adlar} - set(hedefler)
        if len(lemmalar) >= 40:
            # Beklenen ve gözlenen aynı kümeden (AR-1): taban üstü ya da bantsız, işlev/özel bant değil,
            # bilinen durumda değil, hedef değil. Bant içi ya da işlev kelimesine bakış kanıt sayılmaz.
            kume = {L for L in lemmalar if bnt.get(L) not in ortak.OZEL_BANTLAR
                    and (bnt.get(L) not in ortak.BANT_ORTA or ortak.BANT_ORTA[bnt[L]] > sd["taban"])
                    and ortak.kapsama_durumu(dur.get(L)) not in ortak.BILINEN_DURUMLAR}
            beklenen_b = len(kume)
            gozlenen = len(set(bakilan) & kume)
            k = (gozlenen + 1) / (beklenen_b + 1)
            carpan = min(1.1, max(0.9, k ** -0.6))
            yeni_taban = ortak.yuvarla10(sd["taban"] * carpan)
            if yeni_taban != sd["taban"]:
                ortak.ekle_jsonl(ortak.dil_yolu(dil) / "olcumler.jsonl", [{
                    "id": ortak.yeni_id(), "t": ortak.iso(), "olay": "taban_guncelleme", "sebep": "okuma",
                    "hikaye_id": hid, "once": sd["taban"], "sonra": yeni_taban, "carpan": round(carpan, 3),
                    "gozlenen": gozlenen, "beklenen": beklenen_b}])
                # aralık tahminle aynı kural: ±max(%10, %25 - 5 × güncelleme), bu güncelleme dahil
                pay = max(0.10, 0.25 - 0.05 * (sd["guncelleme_sayisi"] + 1))
                cikti["kelime_tabani"] = {"once": sd["taban"], "sonra": yeni_taban,
                                          "alt": ortak.yuvarla10(yeni_taban * (1 - pay)),
                                          "ust": ortak.yuvarla10(yeni_taban * (1 + pay))}
    # okuma kaydı
    ortak.ekle_jsonl(ortak.dil_yolu(dil) / "okumalar.jsonl", [{
        "id": ortak.yeni_id(), "t": ortak.iso(simdi), "olay": "bitti", "hikaye_id": hid, "sure_dk": sure,
        "bakilan": bakilan, "anlamadim": anlamadim or [], "nasildi": nasildi, "tekrar_okuma": tekrar,
        "kartlasan": kartlasan, "kart_adaylari": [a["lemma"] for a in adaylar], "kapsama": o.get("kapsama")}])
    if not tekrar and h.get("tur") != "kendi" and nasildi in ("kolay", "zor"):
        zo = zorluk_onerisi(dil)
        if zo:
            cikti["zorluk_onerisi"] = zo
    # seviye önerisi (kanıt yeterse, son öneri/retten 14 gün sonra)
    sd = ortak.seviye_durumu(dil)
    dur, adurum = ortak.durumlar(dil, anki_kullan)
    tah = ortak.kelime_tahmini(dil, dur, ortak.bantlar(dil), sd)
    kel_sev = (sd["seviye"] or {}).get("kelime")
    if tah and kel_sev and ortak.bant_sira(tah["bant"]) > ortak.bant_sira(kel_sev) and \
            (not sd["son_oneri"] or simdi - ortak.zaman(sd["son_oneri"]) >= timedelta(days=14)):
        sonraki = ortak.SEVIYELER[ortak.bant_sira(kel_sev) + 1]
        seviye(dil, "oneri", sonraki, beceri="kelime")
        cikti["seviye_onerisi"] = {"beceri": "kelime", "seviye": sonraki,
                                   "not": "okuma seviyesi = kelime ve gramer seviyesinin düşüğü"}
    # bugünkü tekrar (salt okunur; okuma sonu Anki'ye yazmaz)
    if anki_kullan:
        import anki
        try:
            il = anki.ilerleme(dil, 1)
            cikti["tekrar"] = {"bugun": il["bugun"]["toplam"], "yarin": il["yarin_vadeli"]}
        except anki.AnkiYok:
            cikti["anki"] = "erisilemedi; bugünkü tekrar sayısı gösterilemiyor"
    return cikti


# ---------- ilerleme özeti ----------

ANKI_ASAMALARI = ("yeni", "ogreniyor", "tanidik", "kalici", "zayiflayan", "askida")


def ozet(dil, anki_kullan=True):
    p = ortak.profil()
    dp = ortak.dil_profili(dil)
    sd = ortak.seviye_durumu(dil)
    dur, adurum = ortak.durumlar(dil, anki_kullan)
    bnt = ortak.bantlar(dil)
    tah = ortak.kelime_tahmini(dil, dur, bnt, sd)
    simdi = ortak.simdi()
    bugun = ortak.gun(simdi)
    hb = ortak.hafta_basi(bugun)
    sayac = {k: 0 for k in ("yeni", "ogreniyor", "tanidik", "kalici", "zayiflayan", "biliyorsun",
                            "ogreneceklerde", "karta_bekliyor", "askida")}
    for d in dur.values():
        if d["durum"] in sayac:
            sayac[d["durum"]] += 1
    hk = ortak.hikayeler(dil)
    hmap = {h["id"]: h for h in hk}
    okumalar = [o for o in ortak.okuma_olaylari(dil) if o.get("olay") == "bitti"]
    biten = {o["hikaye_id"] for o in okumalar}
    anki_il = None
    if anki_kullan and adurum == "tamam":
        import anki
        try:
            anki_il = anki.ilerleme(dil, 60)
            anki_il["bugun"]["tahmini_dk"] = ortak.anki_dakika(anki_il["bugun"]["toplam"])
            anki_il["hafta_farkli_kart"] = anki.say(anki.okur_sorgusu(dil) + f" rated:{(bugun - hb).days + 1}")
        except anki.AnkiYok:
            adurum = "erisilemedi"
    anki_tam = adurum == "tamam"
    if not anki_tam:
        # Aşama sayıları Anki'den gelir: Anki okunmadıysa bilinmiyor (null), 0 değil (AR-3)
        for a in ANKI_ASAMALARI:
            sayac[a] = None
    # günlük etkinlik: okuma dakikası + tekrar dakikası
    gunler: dict = {}
    for o in okumalar:
        g = ortak.gun(ortak.zaman(o["t"]))
        r = gunler.setdefault(g, {"okuma_dk": 0, "tekrar_dk": 0.0, "biten": 0})
        r["okuma_dk"] += o.get("sure_dk") or 0
        r["biten"] += 0 if o.get("tekrar_okuma") else 1
    for gt in (anki_il or {}).get("gunluk_tekrar", []):
        from datetime import date
        g = date.fromisoformat(gt["gun"])
        gunler.setdefault(g, {"okuma_dk": 0, "tekrar_dk": 0.0, "biten": 0})["tekrar_dk"] += gt["sure_dk"]
    aktif = {g for g, r in gunler.items() if r["biten"] > 0 or r["okuma_dk"] + r["tekrar_dk"] >= 5}
    hedef_gun = p.get("haftalik_hedef_gun", 4)
    haftalar: dict = {}
    for g in aktif:
        haftalar[ortak.hafta_basi(g)] = haftalar.get(ortak.hafta_basi(g), 0) + 1
    ritim = sum(1 for n in haftalar.values() if n >= hedef_gun)
    bu_hafta_gunleri = {g: r for g, r in gunler.items() if g >= hb}
    baslangic = ortak.gun(ortak.zaman(dp["eklenme"]))
    yarim = yarim_hikaye(dil)
    acik_oneri = None
    for o in ortak.olcum_olaylari(dil):
        if o["olay"] == "seviye_oneri":
            acik_oneri = o["seviye"]
        elif o["olay"] in ("seviye_onay", "seviye_ret"):
            acik_oneri = None
    siradaki = []
    if dp.get("asama") == "baslangic":
        siradaki.append({"eylem": "baslangic", "metin": "Temel kelimelerle başla (başlangıç yolu)"})
    if sd["taban"] is None and dp.get("asama") != "baslangic":
        siradaki.append({"eylem": "olcum", "metin": "Seviyeni ölçelim (≈ 3 dk)"})
    if yarim:
        siradaki.append({"eylem": "yarim_hikaye", "metin": f"Yarım kalan metni bitir: {yarim['baslik']}",
                         "hikaye_id": yarim["id"]})
    if anki_il and anki_il["bugun"]["toplam"]:
        n = anki_il["bugun"]["toplam"]
        siradaki.append({"eylem": "anki_tekrar", "metin": f"Anki'de bugünkü tekrar: {n} kart · ≈ {ortak.anki_dakika(n)} dk"})
    anki_bek = ortak.anki_bekleyen_sayisi(dur)
    if anki_bek["kelime"]:
        siradaki.append({"eylem": "anki_gonder", "metin": f"{anki_bek['kelime']} kelime Anki'ye gönderilmeyi bekliyor"})
    if acik_oneri:
        siradaki.append({"eylem": "seviye_dene", "metin": f"Seviye önerisi: {acik_oneri}'i bir hikâyeyle dene"})
    siradaki.append({"eylem": "yeni_hikaye", "metin": f"Yeni hikâye (Öğreneceklerde {sayac['ogreneceklerde']} kelime)"})
    return {
        "surum": 1, "dil": dil, "dil_adi": ortak.DILLER[dil][1], "olusturma": ortak.iso(simdi),
        "gun": bugun.isoformat(), "hafta_basi": hb.isoformat(),
        "seviye": sd["seviye"], "kelime_tahmini": tah,
        "zorluk": {"on_ayar": dp.get("zorluk"), "kapsama_hedefi": ortak.kapsama_hedefi(dil)},
        "kelimeler": sayac, "anki_bekleyen": anki_bek, "toplam_kayitli_kelime": sum(1 for d in dur.values() if d["durum"]),
        "anki": {"durum": adurum, **({k: anki_il[k] for k in ("deste", "bugun", "bugun_cozulen_kart", "yarin_vadeli",
                                                               "kelime_asamalari", "gunluk_tekrar", "hafta_farkli_kart")}
                                       if anki_il else {})},
        "bu_hafta": {"aktif_gun": sum(1 for g in aktif if g >= hb), "hedef_gun": hedef_gun,
                     "biten_metin": sum(r["biten"] for r in bu_hafta_gunleri.values()),
                     "okuma_dk": sum(r["okuma_dk"] for r in bu_hafta_gunleri.values()),
                     "tekrar_dk": round(sum(r["tekrar_dk"] for r in bu_hafta_gunleri.values()), 1) if anki_tam else None,
                     "aktif_gun_anki_dahil": anki_tam,
                     "tekrar_edilen_kart": (anki_il or {}).get("hafta_farkli_kart"),
                     "ilk_hafta": baslangic >= hb},
        "ritim_hafta": ritim,
        "hikayeler": {"toplam": len(hk), "biten": len(biten & set(hmap)),
                      "yarim": yarim["id"] if yarim else None,
                      "liste": [{"id": h["id"], "baslik": h["baslik"], "tur": h.get("tur"), "seviye": h.get("seviye"),
                                 "kapsama": (h.get("olcum") or {}).get("kapsama"), "olusturma": h["olusturma"],
                                 "bitti": h["id"] in biten, "seri": h.get("seri")} for h in reversed(hk)]},
        "okuma_gecmisi": [{"hikaye_id": o["hikaye_id"], "baslik": hmap.get(o["hikaye_id"], {}).get("baslik"),
                           "bitis": o["t"], "sure_dk": o.get("sure_dk"), "bakilan": len(o.get("bakilan", [])),
                           "nasildi": o.get("nasildi"), "tekrar_okuma": o.get("tekrar_okuma", False),
                           "kapsama": o.get("kapsama")} for o in reversed(okumalar)][:50],
        "acik_seviye_onerisi": acik_oneri,
        "siradaki": siradaki[:3],
    }


def _dk(x):
    """Öğrenciye dönük dakika: tam sayıysa tam, değilse ondalık virgülle (≈ 1,5)."""
    x = round(float(x or 0), 1)
    return str(int(x)) if x == int(x) else str(x).replace(".", ",")


def ozet_metni(o):
    s = [f"{o['dil_adi']} · {o['gun']}"]
    sv = o["seviye"]
    t = o["kelime_tahmini"]
    s.append(f"Okuma seviyesi: {sv['okuma']}" if sv else "Seviye: henüz ölçülmedi")
    s.append(f"Kelime: ≈ {t['deger']} ({t['alt']}-{t['ust']}) · nasıl hesaplandı: {t['aciklama']}" if t else "Kelime: henüz tahmin yok")
    k = o["kelimeler"]
    bek = f" · Anki'ye gönderilmeyi bekleyen {o['anki_bekleyen']['kelime']}" if o["anki_bekleyen"]["kelime"] else ""
    if k["kalici"] is None:  # Anki okunmadı: aşama sayıları bilinmiyor, 0 yazılmaz
        s.append(f"Kelimeler: Biliyorsun {k['biliyorsun']} · Öğreneceklerde {k['ogreneceklerde']}{bek}"
                 " · Yeni, Öğreniyor, Tanıdık, Kalıcı, Zayıflayan: bilinmiyor (Anki okunmadı)")
    else:
        s.append(f"Kelimeler: Yeni {k['yeni']} · Öğreniyor {k['ogreniyor']} · Tanıdık {k['tanidik']} · Kalıcı {k['kalici']}"
                 f" · Zayıflayan {k['zayiflayan']} · Biliyorsun {k['biliyorsun']} · Öğreneceklerde {k['ogreneceklerde']}{bek}")
    a = o["anki"]
    if a["durum"] == "tamam":
        s.append(f"Bugün tekrar: {a['bugun']['toplam']} · yarın {a['yarin_vadeli']}")
    elif a["durum"] == "erisilemedi":
        s.append("Anki: ulaşılamadı (kart aşamaları ve tekrar bilinmiyor)")
    else:
        s.append("Anki: bu özette okunmadı (kart aşamaları ve tekrar bilinmiyor)")
    h = o["bu_hafta"]
    gun = f"{h['aktif_gun']}/{h['hedef_gun']} gün" + ("" if h.get("aktif_gun_anki_dahil", True) else " (Anki tekrarı hariç)")
    tekrar = f"tekrar ≈ {_dk(h['tekrar_dk'])} dk" if h["tekrar_dk"] is not None else "tekrar bilinmiyor"
    s.append(("İlk haftan: " if h["ilk_hafta"] else "Bu hafta: ") +
             f"{gun} · {h['biten_metin']} metin · okuma ≈ {_dk(h['okuma_dk'])} dk · {tekrar}")
    s.append(f"Ritim: {o['ritim_hafta']} hafta")
    s.append("Sıradaki: " + " · ".join(x["metin"] for x in o["siradaki"]))
    return "\n".join(s)


def _anlik_uygula(dur):
    """`durumlar` komutu (ANKI-ONCE): Anki okunmadıysa kartlı kelimenin görünen durumu son başarılı Anki okumasının
    anlık görüntüsündeki aşamadan gelir (kapsama, plan ve tahminle aynı eşleme: ortak.kapsama_durumu). Uygulandıysa
    {t, kelime} döner (görüntünün zamanı, durumu görüntüden gelen kelime sayısı); yoksa None, durumlar değişmez."""
    n, t = 0, None
    for d in dur.values():
        if d and d.get("anki_anlik") and d.get("durum") == "yeni":
            d["durum"] = ortak.kapsama_durumu(d)
            n += 1
            t = t or d["anki_anlik"].get("t")
    return {"t": t, "kelime": n} if n else None


# ---------- komut satırı ----------

def _main():
    ap = argparse.ArgumentParser(prog="kayit.py", description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    alt = ap.add_subparsers(dest="komut", required=True)
    p = alt.add_parser("dil-ekle")
    p.add_argument("--dil", required=True)
    alt.add_parser("profil")
    p = alt.add_parser("ayarla")
    p.add_argument("--anahtar", required=True)
    p.add_argument("--deger", required=True)
    p.add_argument("--dil")
    p = alt.add_parser("kelime", help="tek olay (bayraklarla) ya da --json ile liste")
    p.add_argument("--dil", required=True)
    p.add_argument("--json", help="olay listesi içeren JSON dosyası ya da '-' (stdin)")
    p.add_argument("--olay", choices=sorted(OLAYLAR))
    p.add_argument("--lemma")
    for f in ("yuzey", "anlam", "cumle", "kaynak", "kaynak-id", "not", "deste"):
        p.add_argument(f"--{f}")
    p.add_argument("--dogru", choices=["evet", "hayir"])
    p = alt.add_parser("geri-al")
    p.add_argument("--dil", required=True)
    p = alt.add_parser("durumlar")
    p.add_argument("--dil", required=True)
    p.add_argument("--lemma")
    p.add_argument("--durum", help="yalnız bu durumdakiler (ör. ogreneceklerde, bakildi; karta_bekliyor: "
                                   "gönderilmeyi bekleyen anlamı olan her kelime; çıktıya ayrıca anki_bekleyen: {kelime, anlam})")
    p.add_argument("--anki-yok", action="store_true")
    p = alt.add_parser("yoklama-adaylari", help="yoklamaya uygun 'Zaten biliyorum' kelimeleri: {uygun, secilen: "
                                                "[{lemma, iddia_t}]} (yazmaz)")
    p.add_argument("--dil", required=True)
    p.add_argument("--en-cok", type=int, default=2)
    p = alt.add_parser("kuyruk")
    p.add_argument("--dil", required=True)
    p = alt.add_parser("yerlestirme")
    p.add_argument("--dil", required=True)
    p.add_argument("--merdiven", help=".cache/merdiven-<dil>.json")
    p.add_argument("--gramer", choices=ortak.SEVIYELER)
    p.add_argument("--hic-bilmiyorum", action="store_true")
    p.add_argument("--onay", action="store_true", help="öğrenci sonucu onayladı: yazar")
    p.add_argument("--onizleme", action="store_true",
                   help="sonucu yazmadan gösterir: {onizleme: {kelime_tabani, kelime_seviyesi, gramer_seviyesi, "
                        "okuma_seviyesi, yontem, test_iddialari, kelime_tahmini {deger, alt, ust}}, yazilmadi: true}")
    p = alt.add_parser("seviye")
    p.add_argument("--dil", required=True)
    p.add_argument("--olay", required=True, choices=["oneri", "onay", "ret"])
    p.add_argument("--seviye", required=True, choices=ortak.SEVIYELER)
    p.add_argument("--beceri", default="okuma", choices=["okuma", "kelime", "gramer"])
    p = alt.add_parser("hikaye-kabul")
    p.add_argument("--taslak", required=True)
    p = alt.add_parser("goster")
    p.add_argument("--dil", required=True)
    p.add_argument("--hikaye")
    p.add_argument("--idli", action="store_true", help="cümle id'leriyle (p1s1)")
    p.add_argument("--json", action="store_true",
                   help="arayüz biçimi: {id, dil, baslik, tur, seviye, uzunluk, parca, seri, secenekler, bitti, meta, "
                        "hedef_kelimeler, hedef_anlamlar, paragraflar: [[{id, metin, parcalar: [{m, k, no, lemma, ad}]}]]}")
    p = alt.add_parser("okuma-bitir")
    p.add_argument("--dil", required=True)
    p.add_argument("--hikaye", required=True)
    p.add_argument("--anlamadim", help="virgülle cümle id'leri")
    p.add_argument("--nasildi", choices=["kolay", "tam", "zor"])
    p.add_argument("--basla", help="okuma ekranının açıldığı zaman (ISO); verilirse sure_dk = şimdi - basla (1..90)")
    p.add_argument("--anki-yok", action="store_true")
    p = alt.add_parser("ozet")
    p.add_argument("--dil")
    p.add_argument("--json", action="store_true")
    p.add_argument("--anki-yok", action="store_true")
    a = ap.parse_args()

    k = a.komut
    if k == "dil-ekle":
        ortak.yazdir(dil_ekle(a.dil))
    elif k == "profil":
        ortak.yazdir(ortak.profil())
    elif k == "ayarla":
        ortak.yazdir(ayarla(a.anahtar, a.deger, a.dil))
    elif k == "kelime":
        if a.json:
            ham = sys.stdin.read() if a.json == "-" else Path(a.json).read_text(encoding="utf-8")
            try:
                olaylar = json.loads(ham)
            except json.JSONDecodeError as e:
                ortak.hata(f"--json geçerli JSON değil: {e}")
            if not isinstance(olaylar, list):
                ortak.hata("--json bir liste olmalı")
            if not all(isinstance(o, dict) for o in olaylar):
                ortak.hata("--json listesinin her öğesi bir olay nesnesi olmalı")
        else:
            if not (a.olay and a.lemma):
                ortak.hata("--olay ve --lemma gerekli (ya da --json)")
            olaylar = [{"olay": a.olay, "lemma": a.lemma, "yuzey": a.yuzey, "anlam": a.anlam, "cumle": a.cumle,
                        "kaynak": a.kaynak, "kaynak_id": a.kaynak_id, "not": getattr(a, "not"),
                        "deste": a.deste, **({"dogru": a.dogru == "evet"} if a.dogru else {})}]
        ortak.yazdir(kelime_yaz(a.dil, olaylar))
    elif k == "geri-al":
        ortak.yazdir(geri_al(a.dil))
    elif k == "durumlar":
        ortak.dil_profili(a.dil)
        dur, adurum = ortak.durumlar(a.dil, not a.anki_yok)
        anlik = _anlik_uygula(dur)
        anki_bek = ortak.anki_bekleyen_sayisi(dur)
        if a.lemma:
            dur = {ortak.norm(a.lemma): dur.get(ortak.norm(a.lemma))}
        if a.durum == "karta_bekliyor":
            dur = {L: d for L, d in dur.items() if d and d["karta_bekleyen"]}
        elif a.durum:
            dur = {L: d for L, d in dur.items() if d and (d["durum"] == a.durum or
                                                           (a.durum == "bakildi" and d["bakis"] and not d["durum"]))}
        ortak.yazdir({"anki": adurum, "kelimeler": dur, **({"anki_anlik": anlik} if anlik else {}),
                      **({"anki_bekleyen": anki_bek} if a.durum == "karta_bekliyor" else {})})
    elif k == "yoklama-adaylari":
        ortak.yazdir(yoklama_adaylari(a.dil, a.en_cok))
    elif k == "kuyruk":
        import olc
        ortak.dil_profili(a.dil)
        dur, _ = ortak.durumlar(a.dil, anki_kullan=False)
        bnt = ortak.bantlar(a.dil)
        tah = ortak.kelime_tahmini(a.dil, dur, bnt)
        bek, park = olc._kuyruk(dur, bnt, tah["bant"] if tah else None)
        ortak.yazdir({"bekleyen": bek, "simdilik_bekleyenler": park})
    elif k == "yerlestirme":
        if a.onay and a.onizleme:
            ortak.hata("--onay ve --onizleme birlikte verilemez")
        if not (a.onay or a.onizleme):
            ortak.hata("--onay ya da --onizleme gerekli")
        if not a.hic_bilmiyorum and not a.merdiven:
            ortak.hata("--merdiven ya da --hic-bilmiyorum gerekli")
        if a.onizleme:
            ortak.yazdir(yerlestirme_onizleme(a.dil, a.merdiven, a.gramer, a.hic_bilmiyorum))
        else:
            ortak.yazdir(yerlestirme(a.dil, a.merdiven, a.gramer, a.hic_bilmiyorum))
    elif k == "seviye":
        ortak.yazdir(seviye(a.dil, a.olay, a.seviye, a.beceri))
    elif k == "hikaye-kabul":
        ortak.yazdir(hikaye_kabul(a.taslak))
    elif k == "goster":
        if a.json:
            ortak.yazdir(goster_json(a.dil, a.hikaye))
        else:
            print(goster(a.dil, a.hikaye, a.idli))
    elif k == "okuma-bitir":
        an = [x.strip() for x in a.anlamadim.split(",") if x.strip()] if a.anlamadim else []
        r = okuma_bitir(a.dil, a.hikaye, an, a.nasildi, not a.anki_yok, a.basla)
        ortak.yazdir(r)
        if "anki" in r:
            sys.exit(ortak.CIKIS_ANKI_YOK)
    elif k == "ozet":
        dil = a.dil or ortak.profil().get("aktif_dil")
        if not dil:
            ortak.hata("profilde dil yok; önce başlangıç (dil-ekle)")
        o = ozet(dil, not a.anki_yok)
        ortak.yazdir(o if a.json else ozet_metni(o), a.json)


def main():
    return ortak.guvenli(_main)


if __name__ == "__main__":
    main()
