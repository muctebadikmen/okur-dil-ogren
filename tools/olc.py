#!/usr/bin/env python3
"""okur-claude ölçer: "kod ölçer, model yazar".

Komutlar:
  plan       sıradaki hikâyenin parametreleri (uzunluk, kapsama hedefi, hedef kelimeler,
             bilinmeyen bütçesi K, tekrar kelimeleri, kelime bloğu); --yeni-sayi ile hedefler yalnız
             öğrencinin onayladığı kelimelerden
  oneri      hikâye isteğinde yeni kelime önizlemesi: havuz (Öğreneceklerim) ya da yapay zekâ adaylarının süzgeci
  olc        taslak hikâyeyi sayar: kapsama, hedef kullanımı, uzun cümleler, ihlaller;
             --kontrol ile kontrolcü sonucunu doğrular ve düzeltmeleri uygular
  metin      yapıştırılmış kendi metnini taslak hikâye JSON'una çevirir (cümle ve parça bölme)
  merdiven   uyarlanır kelime testi (baslat / cevap / bitir / kovalar); --banka ile kelimeyi
             araç bankadan seçer (arayüz yolu), bankasız Claude seçer (sohbet yolu)
  gramer     kısa gramer testi (baslat / cevap): soruları banka verir, kuralı kod uygular
  gramer-banka  doğrulanmış gramer verisinden (tools/gramer/<dil>.json) seviye testi boşluk soruları (model yok)

Lemmatizasyon: belirteçleri kod çıkarır; çekimli biçim -> lemma eşlemesini ve yeni
lemmaların frekans bandını taslakta model verir (lemmalar, bantlar). Kod sayar ve karar
verir; modelin kapsama beyanı hiçbir yerde kullanılmaz.

Çıkış kodları: 0 kabul/tamam · 1 revize gerekli ya da iş kuralı (banka_bitti, kart/soru numarası
uyuşmuyor, test bitti) · 2 kullanım/veri hatası · 4 bandı bilinmeyen lemma var (taslağa 'bantlar'
ekle, yeniden ölç).

Önbellek: merdiven-<dil>.json ve gramer-<dil>.json $OKUR_CACHE altında (varsayılan .cache/).
"""
from __future__ import annotations

import argparse
import math
import re
import sys
from pathlib import Path

import gramer as gramer_verisi
import ortak

KONTROLLER = ["level", "naturalness", "targets_sense", "coherence", "safety", "orthography", "etiket"]


# ---------- plan ----------

def _kuyruk(dur, bnt, ogrenci_bandi):
    bekleyen, park = [], []
    for L, d in dur.items():
        if d["durum"] != "ogreneceklerde":
            continue
        q = d["kuyruk"]
        oge = {"lemma": L, "anlam": q.get("anlam"), "cumle": q.get("cumle"), "kaynak": q["kaynak"],
               "oncelik": q["oncelik"], "t": q["t"], "bant": bnt.get(L)}
        b = bnt.get(L)
        if b in ortak.BANT_ORTA and ogrenci_bandi and ortak.bant_sira(b) > ortak.bant_sira(ogrenci_bandi) + 1:
            park.append(oge)
        else:
            bekleyen.append(oge)
    # aynı saniyede eklenenler (tek toplu kayıt) lemma sırasıyla: sıra her çalıştırmada aynı (önizleme = plan)
    bekleyen.sort(key=lambda o: (o["oncelik"], ortak.zaman_anahtari(o["t"]), o["lemma"]))
    return bekleyen, park


def _plan_temel(dil, uzunluk=None, zorluk=None, seviye=None, seri=None, anki_kullan=True):
    """plan ve oneri'nin ortak çekirdeği: kelime hedefi, hedef kapsama, alt sınır, kullanım, ham hedef tavanı ve
    havuz (Öğreneceklerim) sırası. Ham tavan 0 olabilir; 'en az 1' kuralını çağıran uygular."""
    dp = ortak.dil_profili(dil)
    sd = ortak.seviye_durumu(dil)
    dur, adurum = ortak.durumlar(dil, anki_kullan)
    bnt = ortak.bantlar(dil)
    tah = ortak.kelime_tahmini(dil, dur, bnt, sd)
    sev = seviye or ((sd["seviye"] or {}).get("okuma")) or "A1"
    onceki = None
    if seri:
        bolumler = [h for h in ortak.hikayeler(dil) if (h.get("seri") or {}).get("id") == seri]
        if not bolumler:
            ortak.hata(f"'{seri}' serisi yok")
        onceki = bolumler[-1]
    uz = uzunluk or (onceki or {}).get("uzunluk") or dp.get("uzunluk", "kisa")
    hiz = ortak.okuma_hizi(dil) or ortak.DAKIKADA_KELIME[sev] * ortak.DIL_CARPAN.get(dil, 1.0)
    kelime = int(round(ortak.UZUNLUK_DK[uz] * hiz))
    if onceki and not zorluk:
        hedef = onceki["olcum"]["hedef_kapsama"]
    else:
        hedef = ortak.kapsama_hedefi(dil, sd, zorluk)
    alt = hedef - (1.5 if kelime < 500 else 1.0)
    kullanim = 3 if kelime >= 500 else 2
    bekleyen, park = _kuyruk(dur, bnt, tah["bant"] if tah else None)
    tavan = math.floor(kelime * (100 - alt) / 100 / kullanim)
    return {"dp": dp, "sd": sd, "dur": dur, "adurum": adurum, "bnt": bnt, "tah": tah, "sev": sev, "onceki": onceki,
            "uz": uz, "kelime": kelime, "hedef": hedef, "alt": alt, "kullanim": kullanim, "bekleyen": bekleyen,
            "park": park, "tavan": tavan}


YENI_KAYNAKLAR = ("havuz", "yapay", "karisik")
HEDEF_KAYNAKLARI = ("havuz", "yapay", "elle")


def _yeni_hedefler(T, kelimeler, hedef_bilgi, yeni_kaynak):
    """--yeni-sayi yolu: hedefler yalnız istenen kelimelerden (kuyruktan otomatik dolum yok), sıra korunur;
    tavanı aşanlar 'kirpilan'. Anlam: hedef_bilgi > kuyruk anlamı. Kaynak: hedef_bilgi > havuzda mı."""
    havuz = {o["lemma"]: o for o in T["bekleyen"] + T["park"]}
    bilgi = {ortak.norm(k): v for k, v in (hedef_bilgi or {}).items() if isinstance(v, dict)}
    istek = list(dict.fromkeys(ortak.norm(L) for L in (kelimeler or []) if L and L.strip()))
    tavan = max(1, T["tavan"]) if istek else T["tavan"]
    hedefler, kirpilan = [], []
    for L in istek:
        if len(hedefler) >= tavan:
            kirpilan.append(L)
            continue
        b = bilgi.get(L) or {}
        kaynak = b.get("kaynak") if b.get("kaynak") in HEDEF_KAYNAKLARI else ("havuz" if L in havuz else "elle")
        anlam = b.get("anlam") if isinstance(b.get("anlam"), str) and b["anlam"].strip() else None
        if anlam is None:
            anlam = (havuz.get(L) or {}).get("anlam")
        hedefler.append({"lemma": L, "anlam": anlam, "kaynak": kaynak})
    if yeni_kaynak not in YENI_KAYNAKLAR:
        k = {h["kaynak"] for h in hedefler} & {"havuz", "yapay"}
        yeni_kaynak = "karisik" if len(k) == 2 else (k.pop() if k else T["dp"].get("yeni_kelime_kaynagi", "havuz"))
    return hedefler, kirpilan, tavan, yeni_kaynak


def plan(dil, uzunluk=None, zorluk=None, seviye=None, kelimeler=None, seri=None, secim=None,
         anki_kullan=True, tekrar_odak=None, yeni_sayi=None, hedef_bilgi=None, yeni_kaynak=None):
    T = _plan_temel(dil, uzunluk, zorluk, seviye, seri, anki_kullan)
    sd, dur, adurum, bnt, tah, sev = T["sd"], T["dur"], T["adurum"], T["bnt"], T["tah"], T["sev"]
    onceki, uz, kelime, hedef, alt, kullanim = T["onceki"], T["uz"], T["kelime"], T["hedef"], T["alt"], T["kullanim"]
    bekleyen, park = T["bekleyen"], T["park"]
    kirpilan = None
    if yeni_sayi is not None:
        hedefler, kirpilan, tavan, yeni_kaynak = _yeni_hedefler(T, kelimeler, hedef_bilgi, yeni_kaynak)
        secilen = {h["lemma"] for h in hedefler}
        kalan = len(bekleyen) - sum(1 for o in bekleyen if o["lemma"] in secilen)
    else:
        tavan = T["tavan"]
        if bekleyen or kelimeler:
            tavan = max(1, tavan)
        hedefler = []
        for L in (kelimeler or []):
            L = ortak.norm(L)
            d = dur.get(L)
            hedefler.append({"lemma": L, "anlam": ((d or {}).get("kuyruk") or {}).get("anlam"), "kaynak": "istek"})
        for o in bekleyen:
            if len(hedefler) >= tavan:
                break
            if o["lemma"] not in {h["lemma"] for h in hedefler}:
                hedefler.append({"lemma": o["lemma"], "anlam": o["anlam"], "kaynak": o["kaynak"]})
        kalan = len(bekleyen) - sum(1 for h in hedefler if h["kaynak"] != "istek")
    K = int(min(30, max(0, round(kelime * (100 - hedef) / 100 - len(hedefler) * kullanim))))
    tekrar = sorted([(min(k["aralik"] for k in d["kartlar"]), L) for L, d in dur.items()
                     if d["durum"] in ("ogreniyor", "tanidik", "kalici", "zayiflayan")
                     and any(k["tur"] == 2 for k in d["kartlar"]) and d.get("vadeli")])[:6]
    if tekrar_odak == "zayiflayan":  # önce Zayıflayan (en çok 6, vade şartsız), sonra mevcut kural; toplam en çok 6
        zayif = sorted((min((k.get("aralik", 0) for k in d["kartlar"]), default=0), L)
                       for L, d in dur.items() if d["durum"] == "zayiflayan")[:6]
        tekrar = (zayif + [x for x in tekrar if x[1] not in {L for _, L in zayif}])[:6]
    bilinmeyen = sorted(L for L, d in dur.items()
                        if L not in {h["lemma"] for h in hedefler}
                        and not ortak.bilinen_mi(L, d, bnt, tah["deger"] if tah else None)[0])
    blok = {"ogrenci_bandi": tah["bant"] if tah else sev, "kelime_tahmini": tah["deger"] if tah else None,
            "kullanma": bilinmeyen[:80]}
    if tah is None or tah["deger"] < 600:
        blok["bilinen_liste"] = sorted(L for L, d in dur.items() if d["durum"] in ortak.BILINEN_DURUMLAR)[:500] + \
            sorted(L for L, b in bnt.items() if b in ortak.BANT_ORTA and tah and ortak.BANT_ORTA[b] <= tah["deger"])[:500]
    son = [h.get("baslik") for h in ortak.hikayeler(dil)][-5:]
    cikti = {
        "dil": dil, "dil_adi": ortak.DILLER.get(dil, (dil,))[0], "seviye": sev, "uzunluk": uz,
        "kelime_hedefi": kelime, "uzunluk_araligi": [int(kelime * 0.85), int(kelime * 1.15)],
        "hedef_kapsama": hedef, "alt_sinir": alt, "hedef_kullanim": kullanim, "hedef_tavani": tavan,
        "hedefler": hedefler, "yeni_butcesi_K": K, "tekrar_kelimeleri": [L for _, L in tekrar],
        "cumle_tavani": ortak.CUMLE_TAVAN[sev], "kelime_blogu": blok,
        "ilgi_alanlari": ortak.profil().get("ilgi_alanlari", []), "hedef": ortak.profil().get("hedef"),
        "son_basliklar": son, "kuyrukta_kalan": kalan,
        "parktaki": [o["lemma"] for o in park], "anki": adurum,
    }
    if yeni_sayi is not None:
        cikti["kirpilan"] = kirpilan
        cikti["yeni_ayar"] = {"istenen": yeni_sayi, "kaynak": yeni_kaynak}
    if onceki:
        cikti["seri"] = {"id": seri, "sonraki_bolum": onceki["seri"]["bolum"] + 1,
                         "onceki_ozet": onceki["seri"].get("ozet_tr"), "secim": secim,
                         "secenekler": onceki.get("secenekler")}
    if tah is None:
        cikti["uyari"] = "Kelime tahmini yok; önce seviye ölçümü (okur-baslangic)."
    return cikti


# ---------- oneri (hikâye isteğinde yeni kelime önizlemesi) ----------

ONERI_SEBEPLER = ("gecersiz", "tekrar", "haric", "islev", "kayitli", "biliniyor", "bant_disi")
YENI_SAYI_UST = 8
YEDEK_EN_COK = 10
HARIC_ORNEK_EN_COK = 300


def _gecerli_lemma(L) -> bool:
    """Kelime ya da en çok 4 parçalı kalıp; her parça KELIME_RE ile tam eşleşir (rakam, noktalama yok)."""
    if not isinstance(L, str):
        return False
    parcalar = L.replace("’", "'").split()
    return 1 <= len(parcalar) <= 4 and all(ortak.KELIME_RE.fullmatch(p) for p in parcalar) and len(L) <= 64


def _bant_penceresi(ogrenci_bandi):
    i = ortak.bant_sira(ogrenci_bandi)
    return ortak.SEVIYELER[i:i + 2]


def _haric_kume(haric):
    return {ortak.norm(h) for h in (haric or []) if isinstance(h, str) and h.strip()}


def _oneri_adaylar(yol_):
    a = ortak.oku_json(Path(yol_))
    if a is None:
        ortak.hata(f"aday dosyası yok ya da okunamadı: {yol_}")
    if isinstance(a, dict):
        a = a.get("kelimeler")
    if not isinstance(a, list):
        ortak.hata("aday biçimi: [{lemma, anlam, bant}] ya da {kelimeler: [..]}")
    return a


def oneri(dil, sayi=None, kaynak=None, uzunluk=None, zorluk=None, seviye=None, seri=None, haric=None,
          hazirlik=False, adaylar=None, anki_kullan=True):
    """Yeni kelime önizlemesi (model yok). havuz: Öğreneceklerim sırası; yapay --hazirlik: model istemi verisi;
    yapay --adaylar: modelin adaylarını kod süzer. İstenen sayı hedef tavanını aşarsa tavana kırpılır."""
    T = _plan_temel(dil, uzunluk, zorluk, seviye, seri, anki_kullan)
    dp, dur, bnt, tah = T["dp"], T["dur"], T["bnt"], T["tah"]
    varsayilan = {"sayi": dp.get("yeni_kelime_sayisi", 3), "kaynak": dp.get("yeni_kelime_kaynagi", "havuz")}
    sayi = varsayilan["sayi"] if sayi is None else sayi
    kaynak = kaynak or varsayilan["kaynak"]
    if not isinstance(sayi, int) or not 0 <= sayi <= YENI_SAYI_UST:
        ortak.hata(f"--sayi 0 ile {YENI_SAYI_UST} arasında olmalı")
    if kaynak not in ("havuz", "yapay"):
        ortak.hata("--kaynak havuz ya da yapay olmalı")
    tavan = max(1, T["tavan"])
    istenen = min(sayi, tavan)
    ust = {"dil": dil, "kaynak": kaynak, "istenen": istenen, "tavan": tavan, "kirpilan": sayi - istenen,
           "varsayilan": varsayilan}
    hk = _haric_kume(haric)
    if kaynak == "havuz":
        havuz = [o for o in T["bekleyen"]] + [o for o in T["park"]]
        park_kume = {o["lemma"] for o in T["park"]}
        liste = [{"lemma": o["lemma"], "anlam": o["anlam"], "bant": o["bant"], "kaynak": "havuz",
                  "park": o["lemma"] in park_kume} for o in havuz if o["lemma"] not in hk]
        kel = liste[:istenen]
        return {**ust, "kelimeler": kel, "yedek": liste[istenen:istenen + YEDEK_EN_COK], "havuz_toplam": len(havuz),
                "eksik": istenen - len(kel)}
    ogrenci_bandi = tah["bant"] if tah else T["sev"]
    pencere = _bant_penceresi(ogrenci_bandi)
    if hazirlik:
        pk = set(pencere)
        kayitli = sorted(dur, key=lambda L: (bnt.get(L) not in pk, L))
        ornek = list(dict.fromkeys(sorted(hk) + kayitli))[:HARIC_ORNEK_EN_COK]
        p = ortak.profil()
        return {**ust, "ogrenci_bandi": ogrenci_bandi, "bant_penceresi": pencere,
                "kelime_tahmini": tah["deger"] if tah else None, "ilgi_alanlari": p.get("ilgi_alanlari", []),
                "hedef": p.get("hedef"), "haric_ornek": ornek, "aday_sayisi": 2 * istenen + 4}
    if adaylar is None:
        ortak.hata("--kaynak yapay için --hazirlik ya da --adaylar gerekli")
    tahmin = tah["deger"] if tah else None
    gorulen, gecen, elenen = set(), [], []
    for a in _oneri_adaylar(adaylar):
        a = a if isinstance(a, dict) else {"lemma": a}
        ham = a.get("lemma")
        L = ortak.norm(ham) if isinstance(ham, str) else str(ham)
        if not _gecerli_lemma(ham):
            elenen.append({"lemma": L, "sebep": "gecersiz"})
            continue
        if L in gorulen:
            elenen.append({"lemma": L, "sebep": "tekrar"})
            continue
        gorulen.add(L)
        b_model = a.get("bant") if a.get("bant") in ortak.BANT_ORTA else None
        b = bnt.get(L) or b_model  # önbellekteki bant modelinkini ezer
        if L in hk:
            sebep = "haric"
        elif b in ortak.OZEL_BANTLAR:
            sebep = "islev"
        elif L in dur:
            sebep = "kayitli"
        elif b in ortak.BANT_ORTA and ortak.bilinen_mi(L, None, {L: b}, tahmin)[0]:
            sebep = "biliniyor"
        elif b not in pencere:
            sebep = "bant_disi"
        else:
            sebep = None
        if sebep:
            elenen.append({"lemma": L, "sebep": sebep})
            continue
        anlam = a.get("anlam") if isinstance(a.get("anlam"), str) and a["anlam"].strip() else None
        gecen.append({"lemma": L, "anlam": anlam, "bant": b, "kaynak": "yapay", "park": False})
    kel = gecen[:istenen]
    return {**ust, "kelimeler": kel, "yedek": gecen[istenen:istenen + YEDEK_EN_COK], "elenen": elenen,
            "ogrenci_bandi": ogrenci_bandi, "bant_penceresi": pencere, "eksik": istenen - len(kel)}


# ---------- ölçüm ----------

def _cumleler(t):
    for pi, p in enumerate(t["paragraflar"], 1):
        for si, c in enumerate(p, 1):
            yield f"p{pi}s{si}", pi, c


def _dogrula_taslak(t):
    for alan in ("dil", "baslik", "paragraflar", "hedef_kelimeler"):
        if alan not in t:
            ortak.hata(f"taslakta '{alan}' alanı yok")
    if not t["paragraflar"] or not all(isinstance(p, list) and p for p in t["paragraflar"]):
        ortak.hata("paragraflar: boş olmayan cümle listelerinin listesi olmalı")
    if t.get("seviye") is not None and t["seviye"] not in ortak.SEVIYELER:
        ortak.hata(f"taslakta seviye şunlardan biri olmalı: {', '.join(ortak.SEVIYELER)} (bulunan: {t['seviye']!r})")


def _kontrol_dogrula(t, kontrol):
    """Kanıt alıntısı metinde yoksa bayrak yok sayılır; karar kodla verilir."""
    metin = "\n".join(c for _, _, c in _cumleler(t))
    sonuc = []
    for k in kontrol.get("kontroller", []):
        if k.get("id") not in KONTROLLER:
            continue
        gecti = bool(k.get("gecti"))
        yok_sayildi = False
        if not gecti and k["id"] != "etiket":
            kanit = (k.get("kanit") or "").strip()
            if not kanit or kanit not in metin:
                gecti, yok_sayildi = True, True
        sonuc.append({"id": k["id"], "gecti": gecti, "kanit": k.get("kanit", ""), "yok_sayildi": yok_sayildi})
    eksik = [i for i in KONTROLLER if i not in {s["id"] for s in sonuc}]
    cumle = {i: c for i, _, c in _cumleler(t)}
    duzeltmeler = [d for d in kontrol.get("duzeltmeler", [])[:5]
                   if cumle.get(d.get("cumle")) == d.get("once") and d.get("sonra")]
    kalan = [s for s in sonuc if not s["gecti"]]
    if eksik:
        karar = "eksik_kontrol"
    elif not kalan:
        karar = "pass"
    elif duzeltmeler or kontrol.get("bant_duzeltmeleri"):
        karar = "fix_inline"
    else:
        karar = "rewrite"
    return {"kontroller": sonuc, "eksik": eksik, "gecerli_duzeltmeler": duzeltmeler,
            "bant_duzeltmeleri": kontrol.get("bant_duzeltmeleri") or {}, "karar": karar}


KONTROL_SINIRI = 2  # kontrolcü en çok 2 kez çağrılır


def kontrol_gecerli(t) -> bool:
    """Kontrolcü bu metni (düzeltmeler uygulanmış hâliyle) onayladı mı?"""
    k = t.get("kontrol") or {}
    return k.get("karar") in ("pass", "fix_inline") and k.get("metin_ozeti") == ortak.metin_ozeti(t)


def olc(t, anki_kullan=True, son_tur=False):
    _dogrula_taslak(t)
    dil = t["dil"]
    sev = t.get("seviye") or "A1"
    dur, adurum = ortak.durumlar(dil, anki_kullan)
    bnt_cache = ortak.bantlar(dil)
    bnt = dict(t.get("bantlar") or {})
    bnt = {ortak.norm(k): v for k, v in bnt.items()}
    # Kural: önbellekteki bant yazarın taslak bandını ezer (ilk atanan kazanır);
    # kontrolcünün bant düzeltmesi ise önbelleği de ezer (bağımsız rol). Çatışmalar raporlanır.
    kontrolcu_bant = {ortak.norm(k): v for k, v in ((t.get("kontrol") or {}).get("bant_duzeltmeleri") or {}).items()}
    catisma = {L: {"taslak": bnt[L], "onbellek": b} for L, b in bnt_cache.items()
               if L in bnt and bnt[L] != b and L not in kontrolcu_bant}
    kontrolcu_ezdi = {L: {"onbellek": bnt_cache[L], "kontrolcu": v} for L, v in kontrolcu_bant.items()
                      if L in bnt_cache and bnt_cache[L] != v}
    bnt.update(bnt_cache)
    bnt.update(kontrolcu_bant)
    # Kontrolcüden geçmiş metinde kalan kapsama/hedef kaçırması kabul edilir (D190, gerçek değer yazılır).
    if kontrol_gecerli(t):
        son_tur = True
    sd = ortak.seviye_durumu(dil)
    tah = ortak.kelime_tahmini(dil, dur, bnt, sd)
    tahmin = tah["deger"] if tah else None
    lem = {ortak.norm(k): ortak.norm(v) for k, v in (t.get("lemmalar") or {}).items()}
    adlar = {ortak.norm(a) for a in t.get("ozel_adlar") or []}
    hedefler = [ortak.norm(h) for h in t["hedef_kelimeler"]]
    hset = set(hedefler)
    plan_ = t.get("plan") or {}
    hedef_kapsama = plan_.get("hedef_kapsama") or ortak.kapsama_hedefi(dil, sd)

    toplam = bilinen = 0
    bilinmeyen: dict = {}
    bandsiz: set = set()
    hedef_say = {h: 0 for h in hedefler}
    ilk_paragraf: dict = {}
    uzun = []
    cumle_bilinmeyen: dict = {}
    son_p = len(t["paragraflar"])
    for cid, pi, c in _cumleler(t):
        bt = ortak.belirtecler(c)
        if len(bt) > ortak.CUMLE_TAVAN[sev]:
            uzun.append({"id": cid, "kelime": len(bt), "tavan": ortak.CUMLE_TAVAN[sev]})
        for y in bt:
            f = ortak.norm(y)
            toplam += 1
            if f in adlar:
                bilinen += 1
                continue
            L = lem.get(f, f)
            if L in hset:
                hedef_say[L] += 1
                ilk_paragraf.setdefault(L, pi)
                ok, sebep = False, "hedef"
            else:
                ok, sebep = ortak.bilinen_mi(L, dur.get(L), bnt, tahmin)
            if ok:
                bilinen += 1
                continue
            if sebep == "bandsiz":
                bandsiz.add(L)
            b = bilinmeyen.setdefault(L, {"lemma": L, "sebep": sebep, "sayi": 0, "bicimler": [], "cumleler": []})
            b["sayi"] += 1
            if y not in b["bicimler"]:
                b["bicimler"].append(y)
            if cid not in b["cumleler"]:
                b["cumleler"].append(cid)
            if sebep != "hedef":
                cumle_bilinmeyen.setdefault(cid, []).append(y)
    if toplam == 0:
        ortak.hata("metinde kelime yok")
    kapsama = round(100 * bilinen / toplam, 1)
    alt = hedef_kapsama - (1.5 if toplam < 500 else 1.0)
    gerekli = 3 if toplam >= 500 else 2
    eksik_hedef = [{"lemma": h, "var": n, "gerekli": gerekli} for h, n in hedef_say.items() if n < gerekli]
    son_paragrafta = [h for h, p in ilk_paragraf.items() if p == son_p and son_p > 1]
    ihlaller = []
    if kapsama < alt:
        ihlaller += [{"id": cid, "sebep": "out_of_list", "bicimler": f} for cid, f in cumle_bilinmeyen.items()]
    ihlaller += [{"id": u["id"], "sebep": "too_hard"} for u in uzun]
    ihlaller += [{"lemma": e["lemma"], "sebep": "target_short", "eksik": e["gerekli"] - e["var"]} for e in eksik_hedef]
    kelime_hedefi = plan_.get("kelime_hedefi")
    if bandsiz:
        karar = "etiket_gerekli"
    elif son_tur or (kapsama >= alt and not eksik_hedef):
        karar = "kabul"
    else:
        karar = "revize"
    return {
        "kelime_sayisi": toplam, "kelime_hedefi": kelime_hedefi,
        "uzunluk_sapma_yuzde": round(100 * (toplam - kelime_hedefi) / kelime_hedefi, 1) if kelime_hedefi else None,
        "kapsama": kapsama, "hedef_kapsama": hedef_kapsama, "alt_sinir": alt, "uyum": ortak.uyum_etiketi(kapsama),
        "bilinen_belirtec": bilinen, "bilinmeyen_belirtec": toplam - bilinen,
        "bilinmeyen_lemmalar": sorted(bilinmeyen.values(), key=lambda b: (b["sebep"] != "hedef", b["lemma"])),
        "yeni_kelime_sayisi": len(bilinmeyen),
        "bandsiz": sorted(bandsiz), "bant_catismasi": catisma, "kontrolcu_bant_duzeltmesi": kontrolcu_ezdi,
        "hedef_kullanim": hedef_say, "hedef_eksik": eksik_hedef, "ilk_kullanim_son_paragrafta": son_paragrafta,
        "uzun_cumleler": uzun, "ihlaller": ihlaller, "karar": karar, "son_tur": son_tur,
        "kelime_tahmini": tahmin, "anki": adurum, "olcum_zamani": ortak.iso(),
        "taslak_ozeti": ortak.taslak_ozeti(t),
    }


def _uygula_duzeltme(t, k):
    for d in k["gecerli_duzeltmeler"]:
        m = re.fullmatch(r"p(\d+)s(\d+)", d["cumle"])
        pi, si = int(m.group(1)) - 1, int(m.group(2)) - 1
        t["paragraflar"][pi][si] = d["sonra"]
    if k["bant_duzeltmeleri"]:
        t.setdefault("bantlar", {}).update(k["bant_duzeltmeleri"])
    k["uygulandi"] = True


# ---------- kendi metni ----------

CUMLE_RE = re.compile(r"(?<=[.!?。？！])\s+")


def metin(dil, dosya, baslik=None, parca_kelime=1500):
    ham = open(dosya, encoding="utf-8").read().replace("\r\n", "\n")
    if len(ham) > 200_000:
        ortak.hata("metin 200.000 karakterden uzun")
    paragraflar = [[c.strip() for c in CUMLE_RE.split(re.sub(r"\s*\n\s*", " ", p.strip())) if c.strip()]
                   for p in re.split(r"\n\s*\n", ham) if p.strip()]
    sayi = sum(len(ortak.belirtecler(c)) for p in paragraflar for c in p)
    if sayi < 40:
        ortak.hata(f"metin çok kısa ({sayi} kelime; en az 40)")
    parcalar, simdiki, n = [], [], 0
    for p in paragraflar:
        k = sum(len(ortak.belirtecler(c)) for c in p)
        if simdiki and n + k > parca_kelime:
            parcalar.append(simdiki)
            simdiki, n = [], 0
        simdiki.append(p)
        n += k
    if simdiki:
        parcalar.append(simdiki)
    b = baslik or " ".join(ortak.belirtecler(paragraflar[0][0])[:6])
    return [{"surum": 1, "dil": dil, "baslik": b if len(parcalar) == 1 else f"{b} · Parça {i}/{len(parcalar)}",
             "tur": "kendi", "parca": [i, len(parcalar)], "konu": None, "seviye": None, "uzunluk": None,
             "hedef_kelimeler": [], "hedef_anlamlar": {}, "tekrar_kelimeleri": [], "paragraflar": p,
             "lemmalar": {}, "ozel_adlar": [], "bantlar": {}, "seri": None, "secenekler": None}
            for i, p in enumerate(parcalar, 1)]


# ---------- merdiven (uyarlanır kelime testi) ----------

def _mdosya(dil):
    return ortak.CACHE / f"merdiven-{dil}.json"


def _cache_ici(yol):
    """Aracın yazacağı banka dosyası önbellek kökünün ($OKUR_CACHE) altında olmalı:
    deneme ve gerçek önbellek karışmasın."""
    y = Path(yol)
    y = (y if y.is_absolute() else Path.cwd() / y).resolve()
    kok = ortak.CACHE.resolve()
    if y != kok and kok not in y.parents:
        ortak.hata(f"banka {kok} altında olmalı: {yol}")
    return y


def _banka_oku(yol, dil):
    b = ortak.oku_json(Path(yol))
    if b is None:
        ortak.hata(f"banka yok: {yol}")
    bicim = "banka biçimi: {dil, kovalar: [{alt, ust, kelimeler: [..]}], sahteler: [..], kullanilan: [..]}"
    if not isinstance(b, dict) or not isinstance(b.get("kovalar"), list) or not b["kovalar"] \
            or not isinstance(b.get("sahteler"), list):
        ortak.hata(bicim)
    if b.get("dil") not in (None, dil):
        ortak.hata(f"banka '{b.get('dil')}' dili için, test '{dil}'")
    for kv in b["kovalar"]:
        if not (isinstance(kv, dict) and isinstance(kv.get("alt"), int) and isinstance(kv.get("ust"), int)
                and kv["alt"] < kv["ust"] and isinstance(kv.get("kelimeler"), list)):
            ortak.hata(bicim)
    if not isinstance(b.get("kullanilan", []), list):
        ortak.hata(bicim)
    b.setdefault("kullanilan", [])
    return b


def _banka_sec(b, rank, sahte, sorulan):
    """Rank'i içeren kovadan bu testte ve 'kullanilan'da olmayan ilk kelime; kova tükenirse
    en yakın kova (log ölçeğinde). Sahte kartta 'sahteler'den. Hiçbiri kalmadıysa None."""
    dolu = {ortak.norm(w) for w in list(b.get("kullanilan") or []) + list(sorulan) if isinstance(w, str)}

    def ilk(liste):
        for w in liste:
            if isinstance(w, str) and w.strip() and ortak.norm(w) not in dolu:
                return w.strip()
        return None

    if sahte:
        return ilk(b["sahteler"])
    kovalar = sorted(b["kovalar"], key=lambda k: k["alt"])
    son = kovalar[-1]

    def uzaklik(k):
        if k["alt"] <= rank < k["ust"] or (k is son and rank >= k["ust"]) or (k is kovalar[0] and rank < k["alt"]):
            return 0.0
        return abs(math.log2(math.sqrt(k["alt"] * k["ust"])) - math.log2(max(1, rank)))

    for k in sorted(kovalar, key=uzaklik):
        w = ilk(k["kelimeler"])
        if w:
            return w
    return None


BANKA_BITTI = "banka_bitti: bankada bu test için sorulmamış kelime kalmadı; banka yeniden üretilmeli"


def _banka_bitti_mesaji(m):
    return BANKA_BITTI + (f"; {m['gercek']} gerçek kart var, 'merdiven bitir' ile bitirilebilir"
                          if m["gercek"] >= 20 else "")


def _sonraki(m, b=None):
    """Sıradaki kart. Banka yoksa (sohbet yolu) rank ve sahte bilgisi döner, kelimeyi Claude seçer.
    Bankayla kelimeyi kod seçer; çıktıda 'sahte' ve 'rank' yoktur (tarayıcıya gidebilir).
    Bankada kelime kalmadıysa None."""
    n = len(m["kartlar"]) + 1
    sahte = n > 5 and n % 6 == 0
    rank = int(round(2 ** m["x"]))
    m["bekleyen"] = {"rank": rank, "sahte": sahte}
    if b is None:
        return {"kart_no": n, "rank": rank, "sahte": sahte,
                "yeterli_mi": m["gercek"] >= 20, "bilgi": "sahte kelime sor (uydurma, dile benzeyen)" if sahte
                else f"sıklık sırası ≈{rank} olan gerçek bir kelime sor"}
    kelime = _banka_sec(b, rank, sahte, [k["kelime"] for k in m["kartlar"]])
    if kelime is None:
        m["bekleyen"] = None
        return None
    m["bekleyen"]["kelime"] = kelime
    return {"kart_no": n, "kelime": kelime, "yeterli_mi": m["gercek"] >= 20}


def _tahmin(m):
    d = m["donusler"][1:] if len(m["donusler"]) >= 4 else m["donusler"]
    ort = sum(d) / len(d) if d else m["x"]
    return ortak.yuvarla10(2 ** ort * max(0.4, 1 - 0.15 * m["sahte_evet"]))


def merdiven(dil, islem, kelime=None, cevap=None, banka=None, kart_no=None):
    yol = _mdosya(dil)
    if islem == "kovalar":
        return {"alt": ortak.MERDIVEN_ALT, "ust": ortak.MERDIVEN_UST, "kova_basina": 12, "sahte": 24,
                "kovalar": [{"alt": k["alt"], "ust": k["ust"]} for k in ortak.merdiven_kovalari()],
                "not": "ust hariç; son kova ust dahil. Kelime: gerçek, yaygın, sözlük biçimi; özel ad, sayı, "
                       "uluslararası ortak kelime yok; İngilizcede işlev kelimeleri (ortak.ISLEV) yok."}
    if islem == "baslat":
        m = {"dil": dil, "x": math.log2(800), "adim": 1.0, "yon": 0, "donusler": [], "kartlar": [],
             "gercek": 0, "sahte_evet": 0, "bitti": False}
        b = None
        if banka:
            by = _cache_ici(banka)
            b = _banka_oku(by, dil)
            m["banka"] = str(by)
        s = _sonraki(m, b)
        if s is None:
            ortak.hata(BANKA_BITTI, ortak.CIKIS_KARAR)
        ortak.yaz_json(yol, m)
        return s
    m = ortak.oku_json(yol)
    if m is None:
        ortak.hata("merdiven başlatılmamış: olc.py merdiven baslat --dil ..")
    if islem == "cevap":
        if m["bitti"]:
            ortak.hata("test bitti; sonuç için: merdiven bitir")
        b = m.get("bekleyen")
        if not b:
            # Banka bu testte tükenmiş: son cevap kayıtlı, sıradaki kart yok. Aynı karta yeniden basış aynı sonucu alır.
            ortak.hata(_banka_bitti_mesaji(m), ortak.CIKIS_KARAR)
        if kart_no is not None and kart_no != len(m["kartlar"]) + 1:
            ortak.hata(f"kart numarası uyuşmuyor: bekleyen kart {len(m['kartlar']) + 1}", ortak.CIKIS_KARAR)
        banka_m = None
        if m.get("banka"):
            if kelime and ortak.norm(kelime) != ortak.norm(b["kelime"]):
                ortak.hata("--kelime bekleyen kelimeyle aynı değil (bankalı testte --kelime verme)")
            kelime = b["kelime"]
            banka_m = _banka_oku(m["banka"], dil)
        elif not kelime:
            ortak.hata("cevap için --kelime ve --cevap gerekli")
        evet = cevap == "evet"
        m["kartlar"].append({"kelime": kelime, "rank": b["rank"], "sahte": b["sahte"], "cevap": cevap})
        if banka_m is not None:
            if ortak.norm(kelime) not in {ortak.norm(w) for w in banka_m["kullanilan"] if isinstance(w, str)}:
                banka_m["kullanilan"].append(kelime)
            ortak.yaz_json(Path(m["banka"]), banka_m)
        if b["sahte"]:
            m["sahte_evet"] += int(evet)
        else:
            m["gercek"] += 1
            yon = 1 if evet else -1
            if m["yon"] and yon != m["yon"]:
                m["donusler"].append(m["x"])
                m["adim"] = max(0.125, m["adim"] / 2)
            m["yon"] = yon
            m["x"] = min(math.log2(ortak.MERDIVEN_UST), max(math.log2(ortak.MERDIVEN_ALT), m["x"] + yon * m["adim"]))
        n = len(m["kartlar"])
        cikti = {}
        if n == 10 and _tahmin(m) < 250:
            cikti["oneri"] = "tahmin 250'nin altında: 'Hiç bilmiyorum' yoluna geçmeyi öner (bir kez)"
        if n >= 30 or (m["adim"] <= 0.125 and m["gercek"] >= 20):
            m["bitti"] = True
            ortak.yaz_json(yol, m)
            cikti.update(bitti=True, sonuc=_sonuc(m))
            return cikti
        s = _sonraki(m, banka_m)
        # Tükenmede de yazılır: cevap hem durumda hem bankanın 'kullanilan'ında kayıtlı kalır (ikisi aynı şeyi söyler),
        # 'bekleyen' None tükenme durumudur; sonraki cevap aynı banka_bitti mesajını alır, 'bitir' bu kartları sayar.
        ortak.yaz_json(yol, m)
        if s is None:
            ortak.hata(_banka_bitti_mesaji(m), ortak.CIKIS_KARAR)
        cikti.update(bitti=False, sonraki=s)
        return cikti
    if islem == "bitir":
        if m["gercek"] < 20 and not m["bitti"]:
            ortak.hata(f"en az 20 gerçek kelime gerekli (şu an {m['gercek']})", ortak.CIKIS_KARAR)
        m["bitti"] = True
        ortak.yaz_json(yol, m)
        return {"bitti": True, "sonuc": _sonuc(m)}
    ortak.hata(f"bilinmeyen işlem: {islem}")


def _sonuc(m):
    tah = _tahmin(m)
    gercek = [k for k in m["kartlar"] if not k["sahte"]]
    return {"kelime_tabani": tah, "kelime_seviyesi": ortak.bant_sayidan(tah), "donusler": m["donusler"],
            "gercek_kart": len(gercek), "sahte_evet": m["sahte_evet"],
            "bilinen_iddialar": [k["kelime"] for k in gercek if k["cevap"] == "evet" and k["rank"] > tah],
            "bilinmeyenler": [k["kelime"] for k in gercek if k["cevap"] == "hayir" and k["rank"] < tah],
            "bantlar": {ortak.norm(k["kelime"]): ortak.bant_sayidan(k["rank"]) for k in gercek}}


# ---------- gramer (kısa seviye testi: soruları banka verir, kuralı kod uygular) ----------

GRAMER_EN_COK = 8
_BOSLUK_RE = re.compile(r"_{3,}")
_SORU_ID_RE = re.compile(r"[A-Za-z0-9_-]{1,32}")
_KURAL_ID_RE = re.compile(r"[A-Za-z0-9_-]{1,64}")
GRAMER_BANKA_ADET = 4


def gramer_banka(dil, seviyeler, adet=GRAMER_BANKA_ADET):
    """Doğrulanmış veriden seviye testi bankası: her seviyeden en çok `adet` boşluk sorusu, kural başına biri, kural
    sırasına yayılmış (sabit seçim). Verisi olmayan dilde çıkış 1 (veri_yok); seviyede soru yoksa o seviye boş kalır."""
    if not seviyeler or any(s not in ortak.GRAMER_SEVIYELERI for s in seviyeler):
        ortak.hata(f"--seviyeler şunlardan olmalı: {', '.join(ortak.GRAMER_SEVIYELERI)}")
    if not isinstance(adet, int) or adet < 1:
        ortak.hata("--adet en az 1 olmalı")
    try:
        v = gramer_verisi.veri(dil)
    except gramer_verisi.GramerHatasi as e:
        ortak.hata(str(e))
    if v is None:
        ortak.hata(f"veri_yok: '{dil}' için doğrulanmış gramer verisi yok", ortak.CIKIS_KARAR)
    sorular = []
    for sev in dict.fromkeys(seviyeler):
        aday = []
        for k in v["kurallar"]:
            q = next((x for x in k["sorular"] if x["tur"] == "bosluk"), None) if k["seviye"] == sev else None
            if q:
                aday.append({"id": q["id"], "seviye": sev, "cumle": q["cumle"], "secenekler": list(q["secenekler"]),
                             "dogru": q["dogru"], "kural_id": k["id"]})
        n = min(adet, len(aday))
        sorular += [aday[i * len(aday) // n] for i in range(n)]
    return {"dil": dil, "sorular": sorular}


def _gdosya(dil):
    return ortak.CACHE / f"gramer-{dil}.json"


def _gramer_banka(yol, dil):
    b = ortak.oku_json(Path(yol))
    if b is None:
        ortak.hata(f"gramer bankası yok: {yol}")
    bicim = ("gramer bankası biçimi: {dil, sorular: [{id?, seviye (A1..C2), cumle (tek ___), "
             "secenekler (≥2 farklı), dogru (0'dan sıra), yapi?}]}")
    sorular = b.get("sorular") if isinstance(b, dict) else None
    if not isinstance(sorular, list) or not sorular:
        ortak.hata(bicim)
    if b.get("dil") not in (None, dil):
        ortak.hata(f"gramer bankası '{b.get('dil')}' dili için, test '{dil}'")
    sayac, temiz, idler = {}, [], set()
    for i, s in enumerate(sorular, 1):
        if not isinstance(s, dict):
            ortak.hata(f"soru {i}: nesne olmalı. {bicim}")
        sev = s.get("seviye")
        if sev not in ortak.GRAMER_SEVIYELERI:
            ortak.hata(f"soru {i}: seviye şunlardan biri olmalı: {', '.join(ortak.GRAMER_SEVIYELERI)}")
        cumle = s.get("cumle")
        if not isinstance(cumle, str) or len(_BOSLUK_RE.findall(cumle)) != 1:
            ortak.hata(f"soru {i}: cumle tam bir '___' boşluğu içermeli")
        sec = s.get("secenekler")
        if not isinstance(sec, list) or len(sec) < 2 or not all(isinstance(x, str) and x.strip() for x in sec) \
                or len({x.strip() for x in sec}) != len(sec):
            ortak.hata(f"soru {i}: secenekler en az 2 farklı, boş olmayan metin olmalı")
        d = s.get("dogru")
        if not isinstance(d, int) or isinstance(d, bool) or not 0 <= d < len(sec):
            ortak.hata(f"soru {i}: dogru 0..{len(sec) - 1} aralığında bir sıra olmalı")
        sayac[sev] = sayac.get(sev, 0) + 1
        sid = s.get("id") or f"{sev.lower()}-{sayac[sev]}"
        if not isinstance(sid, str) or not _SORU_ID_RE.fullmatch(sid) or sid in idler:
            ortak.hata(f"soru {i}: id geçersiz ya da tekrar ediyor ({sid!r})")
        kid = s.get("kural_id")
        if kid is not None and not (isinstance(kid, str) and _KURAL_ID_RE.fullmatch(kid)):
            ortak.hata(f"soru {i}: kural_id geçersiz ({kid!r})")
        idler.add(sid)
        temiz.append({"id": sid, "seviye": sev, "cumle": cumle, "secenekler": [x.strip() for x in sec],
                      "dogru": d, "yapi": s.get("yapi"), "kural_id": kid})
    return temiz


def _alt_seviye(sev):
    return ortak.SEVIYELER[max(0, ortak.bant_sira(sev) - 1)]


def _gramer_soru(m):
    """Bulunduğu seviyede sorulmamış ilk soru; yoksa None."""
    sorulan = {c["id"] for c in m["cevaplar"]}
    for s in m["sorular"]:
        if s["seviye"] == m["seviye"] and s["id"] not in sorulan:
            return s
    return None


def _gramer_cikti(m, s):
    m["bekleyen"] = s["id"]
    return {"bitti": False, "no": len(m["cevaplar"]) + 1,
            "soru": {"id": s["id"], "cumle": s["cumle"], "secenekler": s["secenekler"]}, "en_cok": GRAMER_EN_COK}


def _gramer_bitir(m, sev):
    m["bitti"] = True
    m["bekleyen"] = None
    seviyeler = []
    for c in m["cevaplar"]:
        if not seviyeler or seviyeler[-1]["seviye"] != c["seviye"]:
            seviyeler.append({"seviye": c["seviye"], "soru": 0, "dogru": 0})
        seviyeler[-1]["soru"] += 1
        seviyeler[-1]["dogru"] += int(c["dogru"])
    m["sonuc"] = {"gramer_seviyesi": sev, "seviyeler": seviyeler}
    return {"bitti": True, "sonuc": m["sonuc"]}


def _gramer_yedek(m):
    """Karar çıkmadıysa: geçilen en yüksek seviye, hiç geçilmediyse başlangıcın bir altı."""
    if m["gecilen"]:
        return max(m["gecilen"], key=ortak.bant_sira)
    return _alt_seviye(m["baslangic"])


def gramer(dil, islem, banka=None, seviye=None, soru=None, secim=None):
    """Kural (docs/arayuz-plani.md §3.3, C2 ile): başlangıç seviyesinden sorulur. Bir seviyede 2 yanlış
    (Bilmiyorum yanlış sayılır) -> sonuç bir alt seviye. Bir seviyede ≥3 soru ve doğru oranı ≥ %70 ->
    bir üst seviye (C2'de geçerse sonuç C2). 8 soruda karar çıkmazsa ya da seviyede soru kalmazsa:
    geçilen en yüksek seviye, hiç geçilmediyse başlangıcın bir altı."""
    yol = _gdosya(dil)
    if islem == "baslat":
        sorular = _gramer_banka(banka, dil)
        bas = seviye if seviye in ortak.GRAMER_SEVIYELERI else ("A1" if seviye == "A0" else None)
        if bas is None:
            ortak.hata(f"--seviye şunlardan biri olmalı: {', '.join(ortak.SEVIYELER)}")
        m = {"dil": dil, "banka": str(banka), "baslangic": bas, "seviye": bas, "sorular": sorular,
             "cevaplar": [], "gecilen": [], "bekleyen": None, "bitti": False, "sonuc": None,
             "t": ortak.iso()}
        s = _gramer_soru(m)
        if s is None:
            ortak.hata(f"bankada {bas} seviyesinde soru yok")
        cikti = _gramer_cikti(m, s)
        ortak.yaz_json(yol, m)
        cikti.pop("bitti")
        return cikti
    m = ortak.oku_json(yol)
    if m is None:
        ortak.hata("gramer testi başlatılmamış: olc.py gramer baslat --dil .. --banka .. --seviye ..")
    if islem != "cevap":
        ortak.hata(f"bilinmeyen işlem: {islem}")
    if m["bitti"]:
        ortak.hata("gramer testi bitti", ortak.CIKIS_KARAR)
    if soru != m["bekleyen"]:
        ortak.hata(f"soru uyuşmuyor: bekleyen soru {len(m['cevaplar']) + 1}", ortak.CIKIS_KARAR)
    s = next(x for x in m["sorular"] if x["id"] == soru)
    if secim == "bilmiyorum":
        sec = None
    else:
        try:
            sec = int(secim)
        except (TypeError, ValueError):
            ortak.hata("--secim bir sıra (0'dan) ya da 'bilmiyorum' olmalı")
        if not 0 <= sec < len(s["secenekler"]):
            ortak.hata(f"--secim 0..{len(s['secenekler']) - 1} aralığında olmalı")
    m["cevaplar"].append({"id": soru, "seviye": s["seviye"], "secim": sec, "dogru": sec == s["dogru"],
                          "kural_id": s.get("kural_id")})
    sev = m["seviye"]
    burada = [c for c in m["cevaplar"] if c["seviye"] == sev]
    yanlis = sum(1 for c in burada if not c["dogru"])
    cikti = None
    if yanlis >= 2:
        cikti = _gramer_bitir(m, _alt_seviye(sev))
    elif len(burada) >= 3 and (len(burada) - yanlis) / len(burada) >= 0.7:
        m["gecilen"].append(sev)
        if sev == ortak.GRAMER_SEVIYELERI[-1]:
            cikti = _gramer_bitir(m, sev)
        else:
            m["seviye"] = ortak.GRAMER_SEVIYELERI[ortak.GRAMER_SEVIYELERI.index(sev) + 1]
    if cikti is None and len(m["cevaplar"]) >= GRAMER_EN_COK:
        cikti = _gramer_bitir(m, _gramer_yedek(m))
    if cikti is None:
        s2 = _gramer_soru(m)
        cikti = _gramer_cikti(m, s2) if s2 else _gramer_bitir(m, _gramer_yedek(m))
    ortak.yaz_json(yol, m)
    return cikti


# ---------- komut satırı ----------

def _main():
    ap = argparse.ArgumentParser(prog="olc.py", description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    alt = ap.add_subparsers(dest="komut", required=True)
    p = alt.add_parser("plan", help="sıradaki hikâyenin parametreleri")
    p.add_argument("--dil", required=True)
    p.add_argument("--uzunluk", choices=list(ortak.UZUNLUK_DK))
    p.add_argument("--zorluk", choices=list(ortak.ZORLUK))
    p.add_argument("--seviye", choices=ortak.SEVIYELER, help="seviye önerisini denemek için")
    p.add_argument("--kelimeler", help="virgülle ayrılmış, mutlaka kullanılacak hedef lemmalar")
    p.add_argument("--seri", help="devam edilecek serinin id'si")
    p.add_argument("--secim", help="kararlı hikâyede seçilen seçenek id'si")
    p.add_argument("--tekrar-odak", choices=["zayiflayan"],
                   help="tekrar_kelimeleri önce Zayıflayan lemmalardan (en çok 6, vade şartsız), sonra mevcut kural")
    p.add_argument("--yeni-sayi", type=int, help=f"öğrencinin seçtiği yeni kelime sayısı (0-{YENI_SAYI_UST}): hedefler yalnız "
                                                 "--kelimeler'den, kuyruktan otomatik dolum yok, tavanı aşan 'kirpilan'")
    p.add_argument("--hedef-bilgi", help="--yeni-sayi ile: {lemma: {anlam, kaynak: havuz|yapay|elle}} JSON dosyası")
    p.add_argument("--yeni-kaynak", choices=list(YENI_KAYNAKLAR), help="--yeni-sayi ile: yeni_ayar.kaynak "
                                                                       "(verilmezse hedeflerin kaynağından)")
    p.add_argument("--anki-yok", action="store_true")
    p = alt.add_parser("oneri", help="hikâye isteğinde yeni kelime önizlemesi (model yok)",
                       description="Yeni kelime önizlemesi. --kaynak havuz: Öğreneceklerim sırası {kelimeler, yedek, "
                                   "havuz_toplam, eksik, tavan}. --kaynak yapay --hazirlik: model istemi verisi. "
                                   "--kaynak yapay --adaylar DOSYA: modelin adaylarını kod süzer {kelimeler, yedek, "
                                   "elenen: [{lemma, sebep}], eksik}; sebepler: " + ", ".join(ONERI_SEBEPLER) + ". "
                                   "--sayi/--kaynak verilmezse dil profilindeki yeni_kelime_sayisi/yeni_kelime_kaynagi "
                                   "(varsayılan 3, havuz). Sayı hedef tavanını aşarsa tavana kırpılır (kirpilan).")
    p.add_argument("--dil", required=True)
    p.add_argument("--sayi", type=int, help=f"istenen yeni kelime sayısı (0-{YENI_SAYI_UST})")
    p.add_argument("--kaynak", choices=["havuz", "yapay"])
    p.add_argument("--uzunluk", choices=list(ortak.UZUNLUK_DK))
    p.add_argument("--zorluk", choices=list(ortak.ZORLUK))
    p.add_argument("--seviye", choices=ortak.SEVIYELER, help="tavan bu seviyenin okuma hızıyla hesaplanır")
    p.add_argument("--seri", help="devam edilecek serinin id'si (uzunluk ve kapsama önceki bölümden)")
    p.add_argument("--haric", help="virgülle ayrılmış, önerilmeyecek lemmalar (çıkarılan ya da zaten seçilenler)")
    p.add_argument("--hazirlik", action="store_true", help="yapay: model istemi verisini ver")
    p.add_argument("--adaylar", help="yapay: modelin aday listesi JSON dosyası [{lemma, anlam, bant}]")
    p.add_argument("--anki-yok", action="store_true")
    p = alt.add_parser("olc", help="taslak hikâyeyi ölçer, sonucu taslağın 'olcum' alanına yazar")
    p.add_argument("--taslak", required=True)
    p.add_argument("--kontrol", help="kontrolcü JSON'u: doğrulanır, geçerli düzeltmeler uygulanır")
    p.add_argument("--son-tur", action="store_true", help="2 revize turundan sonra: kapsama kaçırması kabul")
    p.add_argument("--anki-yok", action="store_true")
    p = alt.add_parser("metin", help="kendi metnini taslak JSON'a çevirir (.cache/metin-<dil>-<n>.json)")
    p.add_argument("--dil", required=True)
    p.add_argument("--dosya", required=True)
    p.add_argument("--baslik")
    p = alt.add_parser("merdiven", help="uyarlanır kelime testi",
                       description="Uyarlanır kelime testi. Bankasız (sohbet): baslat rank/sahte verir, kelimeyi "
                                   "Claude seçer, cevap --kelime ister. --banka ile (arayüz): kelimeyi araç seçer, "
                                   "çıktı {kart_no, kelime, yeterli_mi} olur (sahte/rank yok), cevap --kelime istemez. "
                                   "kovalar: banka üretimi için kova sınırları.")
    p.add_argument("islem", choices=["baslat", "cevap", "bitir", "kovalar"])
    p.add_argument("--dil", required=True)
    p.add_argument("--kelime", help="cevap: sorulan kelime (bankasız testte zorunlu; bankalıda verilmez)")
    p.add_argument("--cevap", choices=["evet", "hayir"])
    p.add_argument("--banka", help="baslat: kelime bankası JSON'u ($OKUR_CACHE altında). Biçim: "
                                   "{dil, kovalar: [{alt, ust, kelimeler}], sahteler, kullanilan}")
    p.add_argument("--kart-no", type=int, help="cevap: bekleyen kartın numarası; uyuşmazsa çıkış 1")
    p = alt.add_parser("gramer", help="kısa gramer testi (en çok 8 soru, A1..C2)",
                       description="Kısa gramer testi. Soruları banka verir, kuralı kod uygular. Bir seviyede 2 "
                                   "yanlış: bir alt seviye. ≥3 soru ve ≥%70 doğru: bir üst seviye (C2'de geçerse C2). "
                                   "8 soruda karar yoksa geçilen en yüksek seviye (hiç yoksa başlangıcın bir altı). "
                                   "Çıktıda doğru cevap ve doğru/yanlış bilgisi yoktur; yalnız bitişte sonuc: "
                                   "{gramer_seviyesi, seviyeler}.")
    p.add_argument("islem", choices=["baslat", "cevap"])
    p.add_argument("--dil", required=True)
    p.add_argument("--banka", help="baslat: soru bankası JSON'u {dil, sorular: [{id?, seviye, cumle, secenekler, "
                                   "dogru, yapi?, kural_id?}]}")
    p.add_argument("--seviye", choices=ortak.SEVIYELER, help="baslat: başlangıç seviyesi (kelime seviyesi; "
                                                             "A0 -> A1)")
    p.add_argument("--soru", help="cevap: bekleyen sorunun id'si")
    p.add_argument("--secim", help="cevap: seçilen şıkkın sırası (0'dan) ya da 'bilmiyorum'")
    p = alt.add_parser("gramer-banka", help="doğrulanmış veriden seviye testi boşluk soruları (model yok)",
                       description="Doğrulanmış gramer verisinden (tools/gramer/<dil>.json) seviye testi bankası: "
                                   "{dil, sorular: [{id, seviye, cumle, secenekler, dogru, kural_id}]}. Her seviyeden "
                                   "en çok --adet soru, kural başına biri, kural sırasına yayılmış. Verinin boşluk "
                                   "sorusu olmayan seviyesi (C1, C2) boş kalır. Verisi olmayan dilde çıkış 1 (veri_yok). "
                                   "Çıktı 'gramer baslat --banka' biçimindedir.")
    p.add_argument("--dil", required=True)
    p.add_argument("--seviyeler", required=True, help="virgülle ayrılmış, ör. A1,A2,B1,B2")
    p.add_argument("--adet", type=int, default=GRAMER_BANKA_ADET, help="seviye başına en çok soru (varsayılan 4)")
    a = ap.parse_args()

    if a.komut == "plan":
        kel = [k.strip() for k in a.kelimeler.split(",") if k.strip()] if a.kelimeler else None
        if a.yeni_sayi is None and (a.hedef_bilgi or a.yeni_kaynak):
            ortak.hata("--hedef-bilgi ve --yeni-kaynak yalnız --yeni-sayi ile verilir")
        if a.yeni_sayi is not None and not 0 <= a.yeni_sayi <= YENI_SAYI_UST:
            ortak.hata(f"--yeni-sayi 0 ile {YENI_SAYI_UST} arasında olmalı")
        bilgi = None
        if a.hedef_bilgi:
            bilgi = ortak.oku_json(Path(a.hedef_bilgi))
            if not isinstance(bilgi, dict):
                ortak.hata(f"hedef bilgisi okunamadı ya da nesne değil: {a.hedef_bilgi}")
        ortak.yazdir(plan(a.dil, a.uzunluk, a.zorluk, a.seviye, kel, a.seri, a.secim, not a.anki_yok,
                          a.tekrar_odak, a.yeni_sayi, bilgi, a.yeni_kaynak))
    elif a.komut == "oneri":
        if a.hazirlik and a.adaylar:
            ortak.hata("--hazirlik ve --adaylar birlikte verilmez")
        if (a.hazirlik or a.adaylar) and a.kaynak == "havuz":
            ortak.hata("--hazirlik ve --adaylar yalnız --kaynak yapay ile")
        haric = [k.strip() for k in a.haric.split(",") if k.strip()] if a.haric else None
        kaynak = a.kaynak or ("yapay" if (a.hazirlik or a.adaylar) else None)
        ortak.yazdir(oneri(a.dil, a.sayi, kaynak, a.uzunluk, a.zorluk, a.seviye, a.seri, haric, a.hazirlik,
                           a.adaylar, not a.anki_yok))
    elif a.komut == "olc":
        yol = Path(a.taslak)
        t = ortak.oku_json(yol)
        if t is None:
            ortak.hata(f"taslak yok: {yol}")
        kontrol = None
        if a.kontrol:
            tur = (t.get("kontrol") or {}).get("tur", 0) + 1
            if tur > KONTROL_SINIRI:
                ortak.hata(f"kontrolcü sınırı ({KONTROL_SINIRI} tur) doldu; bu taslak gösterilmez. "
                           "Öğrenciye: 'Hikâye hazırlanamadı. Seçimlerin duruyor; tekrar deneyebilirsin.'",
                           ortak.CIKIS_KARAR)
            kontrol = _kontrol_dogrula(t, ortak.oku_json(Path(a.kontrol), {}))
            if kontrol["karar"] == "fix_inline":
                _uygula_duzeltme(t, kontrol)
            kontrol["tur"] = tur
            kontrol["metin_ozeti"] = ortak.metin_ozeti(t)
            t["kontrol"] = kontrol
        r = olc(t, not a.anki_yok, a.son_tur)
        t["olcum"] = r
        ortak.yaz_json(yol, t)
        ozet = {k: r[k] for k in ("karar", "kapsama", "alt_sinir", "hedef_kapsama", "uyum", "kelime_sayisi",
                                  "kelime_hedefi", "yeni_kelime_sayisi", "hedef_kullanim", "hedef_eksik",
                                  "bandsiz", "ihlaller", "ilk_kullanim_son_paragrafta", "anki",
                                  "bant_catismasi", "kontrolcu_bant_duzeltmesi", "son_tur")}
        ozet["bilinmeyen_lemmalar"] = [f"{b['lemma']} ({b['sebep']})" for b in r["bilinmeyen_lemmalar"]]
        if t.get("kontrol"):
            ozet["kontrol_turu"] = f"{t['kontrol'].get('tur', 1)}/{KONTROL_SINIRI}"
            ozet["kontrol_gecerli"] = kontrol_gecerli(t)
        if kontrol:
            ozet["kontrol_karari"] = kontrol["karar"]
            ozet["kalan_bayraklar"] = [k for k in kontrol["kontroller"] if not k["gecti"]]
        ortak.yazdir(ozet)
        if r["karar"] == "etiket_gerekli":
            sys.exit(ortak.CIKIS_ETIKET)
        if r["karar"] != "kabul" or (kontrol and kontrol["karar"] in ("rewrite", "eksik_kontrol")):
            sys.exit(ortak.CIKIS_KARAR)
    elif a.komut == "metin":
        ortak.CACHE.mkdir(parents=True, exist_ok=True)
        yollar = []
        for i, t in enumerate(metin(a.dil, a.dosya, a.baslik), 1):
            y = ortak.CACHE / f"metin-{a.dil}-{i}.json"
            ortak.yaz_json(y, t)
            yollar.append(str(y))
        ortak.yazdir({"parcalar": yollar})
    elif a.komut == "merdiven":
        if a.islem == "cevap" and not a.cevap:
            ortak.hata("cevap için --kelime ve --cevap gerekli")
        if a.banka and a.islem != "baslat":
            ortak.hata("--banka yalnız baslat ile verilir (sonraki adımlar durum dosyasındaki bankayı kullanır)")
        ortak.yazdir(merdiven(a.dil, a.islem, a.kelime, a.cevap, a.banka, a.kart_no))
    elif a.komut == "gramer":
        if a.islem == "baslat" and not (a.banka and a.seviye):
            ortak.hata("baslat için --banka ve --seviye gerekli")
        if a.islem == "cevap" and not (a.soru and a.secim is not None):
            ortak.hata("cevap için --soru ve --secim gerekli")
        ortak.yazdir(gramer(a.dil, a.islem, a.banka, a.seviye, a.soru, a.secim))
    elif a.komut == "gramer-banka":
        sev = [s.strip() for s in a.seviyeler.split(",") if s.strip()]
        ortak.yazdir(gramer_banka(a.dil, sev, a.adet))


def main():
    return ortak.guvenli(_main)


if __name__ == "__main__":
    main()
