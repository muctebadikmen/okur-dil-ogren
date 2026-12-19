"""Liste içe aktarma ve abartma yoklaması (UI v2 planı U6; okur-kelime §4, okur-tekrar §3).

İçe aktarma: metin burada ayrıştırılır (önizleme yazmaz); yazma tek `kayit.py kelime` çağrısıdır,
kaynak `ice_aktarma`. Zamanlama kopyalanmaz. Yoklama: sorular `yoklama_soru` işiyle (anlik şerit) hazırlanır;
doğru şık yalnız sunucuda, `$arayuz/yoklama-<dil>.json` içinde durur ve istemciye verilmez. Hiçbir uç
SRS'e dokunmaz, Anki'ye yazmaz; `iddia` modundaki cevap yalnız `yoklama` olayı yazar. Sorular gösterilmeden önce tek
toplu kör kontrolden geçer (`kontrol2.soru_kontrol`, R4); geçmeyen kelime bir kez yeniden üretilir, yine geçmezse
atlanır. "Emin değilim" (`secim: "emin_degil"`) yanlışla aynı kaydı yazar (S8).
"""
from __future__ import annotations

import csv
import html
import json
import random
import re
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from . import akis_kelime, arac, dogrula, girdi, isler, istem, kontrol2, model, yol
from .arac import ApiHatasi
from .dogrula import Gecersiz
from .isler import IsHatasi

EN_COK_KARAKTER = 100_000
EN_COK_SATIR = 1000
KONTROL_KELIME = 15
HEDEFLER = {"sonra", "ogren", "biliyorum"}
MODLAR = {"iddia", "ice_aktarma"}
BILINEN_SOZ = {"known", "learned", "mature", "bilinen"}
BASLIK_KELIME = {"word", "words", "kelime", "front", "lemma", "term", "vocabulary", "vocab"}
BASLIK_ANLAM = {"meaning", "anlam", "back", "translation", "definition", "ceviri", "çeviri", "turkce", "türkçe"}
AYIRICI_AD = {"tab": "\t", "comma": ",", "semicolon": ";", "pipe": "|", "space": " ", "colon": ":"}
TIRE_RE = re.compile(r"\s[-–]\s")
KELIME_PARCA_RE = None

_kilit = threading.Lock()
_SORU_SEMA = {"type": "object", "required": ["dogru", "yanlislar"], "properties": {
    "dogru": {"type": "string"}, "yanlislar": {"type": "array", "items": {"type": "string"}}}}


# ---------- ayrıştırma ----------

def _kalip():
    global KELIME_PARCA_RE
    if KELIME_PARCA_RE is None:
        KELIME_PARCA_RE = re.compile(r"^" + yol.sabitler()["KELIME_RE"].pattern + r"$")
    return KELIME_PARCA_RE


def lemma_norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("’", "'").strip().lower())


def _hucre(c: str) -> str:
    c = html.unescape(re.sub(r"<[^>]+>", "", c)).strip()
    if len(c) >= 2 and c[0] == c[-1] and c[0] in "\"'":
        c = c[1:-1].strip()
    return c


def _ayirici_sec(satirlar: list[str]) -> str:
    sira = ["\t", ";", " - ", ","]
    sayim = {a: sum(1 for s in satirlar if (TIRE_RE.search(s) if a == " - " else a in s)) for a in sira}
    en = max(sayim.values())
    return next(a for a in sira if sayim[a] == en) if en else "\t"


def _bol(satir: str, ayirici: str) -> list[str]:
    if ayirici == " - ":
        parca = TIRE_RE.split(satir, maxsplit=1)
    elif ayirici == "\t":
        parca = satir.split("\t")
    elif ayirici == " ":
        parca = satir.split(" ", 1)
    else:
        try:
            parca = next(csv.reader([satir], delimiter=ayirici))
        except (csv.Error, StopIteration):
            parca = satir.split(ayirici)
    return [_hucre(p) for p in parca]


def ayristir(metin, dil: str) -> dict:
    """Kelime listesi metni -> önizleme. Yazmaz. Sınır aşımı girdi.gecersiz (400)."""
    if not isinstance(metin, str) or not metin.strip():
        girdi.gecersiz("Liste boş.")
    if len(metin) > EN_COK_KARAKTER:
        girdi.gecersiz("Liste en çok 100.000 karakter olabilir; daha küçük parçalara böl.")
    ayirici_basliktan = None
    icerik: list[tuple[int, str]] = []
    for no, ham in enumerate(metin.replace("﻿", "").splitlines(), 1):
        s = ham.strip("\r\n")
        if s.lstrip().startswith("#"):
            m = re.match(r"\s*#separator:\s*(\S+)", s, re.I)
            if m:
                ayirici_basliktan = AYIRICI_AD.get(m.group(1).lower(), ayirici_basliktan)
            continue
        if s.strip():
            icerik.append((no, s))
    if not icerik:
        girdi.gecersiz("Listede kelime satırı yok.")
    if len(icerik) > EN_COK_SATIR:
        girdi.gecersiz(f"Liste en çok 1.000 satır olabilir (şu an {len(icerik)}); parçalara böl.")
    ayirici = ayirici_basliktan or _ayirici_sec([s for _, s in icerik])
    satirlar, atlanan, gorulen = [], [], set()
    baslik = False
    for sira, (no, s) in enumerate(icerik):
        hc = _bol(s, ayirici)
        if sira == 0 and len(hc) >= 2 and hc[0].lower() in BASLIK_KELIME and hc[1].lower() in BASLIK_ANLAM:
            baslik = True
            continue
        kelime = lemma_norm(hc[0]) if hc else ""
        sebep = None
        if not kelime:
            sebep = "kelime boş"
        elif len(kelime) > 64:
            sebep = "kelime çok uzun"
        elif len(kelime.split(" ")) > 3 or not all(_kalip().match(p) for p in kelime.split(" ")):
            sebep = "kelime biçimi geçersiz"
        elif kelime in gorulen:
            sebep = "listede yinelenen"
        if sebep:
            atlanan.append({"no": no, "metin": s[:80], "sebep": sebep})
            continue
        gorulen.add(kelime)
        anlam, aralik, bilinen = "", None, False
        ek = hc[1:]
        if len(ek) == 1 and ek[0].lower() in BILINEN_SOZ:
            bilinen = True
        elif ek:
            anlam = ek[0][:200]
        for c in ek[1:]:
            if c.lower() in BILINEN_SOZ:
                bilinen = True
                continue
            try:
                v = float(c.replace(",", "."))
            except ValueError:
                continue
            if aralik is None:
                aralik = int(v)
        if aralik is not None and aralik >= 21:
            bilinen = True
        satirlar.append({"no": no, "lemma": kelime, "anlam": anlam, "aralik": aralik, "bilinen_adayi": bilinen})
    return {"satirlar": satirlar, "atlanan": atlanan, "toplam": len(satirlar), "atlanan_sayisi": len(atlanan),
            "bilinen_adayi_sayisi": sum(1 for x in satirlar if x["bilinen_adayi"]), "ayirici": ayirici,
            "baslik_atlandi": baslik}


def onizle(g):
    d = girdi.dil(g)
    return ayristir(g.get("metin"), d)


# ---------- içe aktarma (tek araç çağrısı) ----------

def ice_aktar(g):
    d = girdi.dil(g)
    hedef = girdi.secim(g, "hedef", HEDEFLER)
    sat = g.get("satirlar")
    if not isinstance(sat, list) or not 1 <= len(sat) <= EN_COK_SATIR:
        girdi.gecersiz("'satirlar' 1-1.000 öğelik liste olmalı")
    temiz, gorulen = [], set()
    for i, x in enumerate(sat, 1):
        if not isinstance(x, dict) or not isinstance(x.get("lemma"), str) or not x["lemma"].strip():
            girdi.gecersiz(f"satır {i}: 'lemma' gerekli")
        lemma = lemma_norm(x["lemma"])
        if lemma in gorulen:
            girdi.gecersiz(f"satır {i}: '{lemma}' listede iki kez var")
        gorulen.add(lemma)
        anlam = x.get("anlam")
        if anlam is not None and not isinstance(anlam, str):
            girdi.gecersiz(f"satır {i}: 'anlam' metin olmalı")
        temiz.append((lemma, (anlam or "").strip()))
    yanlis = g.get("yanlislar") or []
    if not isinstance(yanlis, list) or not all(isinstance(y, str) for y in yanlis):
        girdi.gecersiz("'yanlislar' metin listesi olmalı")
    yanlis = {lemma_norm(y) for y in yanlis}
    if yanlis and hedef != "biliyorum":
        girdi.gecersiz("'yanlislar' yalnız 'biliyorum' hedefiyle verilir")
    if not yanlis <= gorulen:
        girdi.gecersiz("'yanlislar' satırlarda olmayan kelime içeriyor")
    olaylar = []
    for lemma, anlam in temiz:
        olay = "sonra" if lemma in yanlis else hedef
        o = {"olay": olay, "lemma": lemma, "kaynak": "ice_aktarma"}
        if anlam and olay != "biliyorum":
            o["anlam"] = anlam
        olaylar.append(akis_kelime._olay_dogrula(o, len(olaylar) + 1))
    r = arac.json_al("kayit.py", "kelime", "--dil", d, "--json", "-", girdi=json.dumps(olaylar, ensure_ascii=False), yazar=True)
    girdi.ozet_sil()
    return {"kayit": r}


# ---------- yoklama ----------

SIK_EN_COK = 40  # istem de 40 der


def soru_dogrula(o) -> dict:
    """Model çıktısı: {dogru, yanlislar[3]}; dört anlam birbirinden farklı."""
    if not isinstance(o, dict):
        raise Gecersiz("çıktı bir JSON nesnesi olmalı")
    dogru = o.get("dogru")
    yan = o.get("yanlislar")
    if not isinstance(dogru, str) or not dogru.strip():
        raise Gecersiz("'dogru' boş olmayan metin olmalı")
    if not isinstance(yan, list) or len(yan) != 3 or not all(isinstance(y, str) and y.strip() for y in yan):
        raise Gecersiz("'yanlislar' tam 3 boş olmayan metin olmalı")
    tum = [dogru.strip()] + [y.strip() for y in yan]
    for t in tum:
        if len(t) > SIK_EN_COK:
            raise Gecersiz(f"şık en çok {SIK_EN_COK} karakter olmalı ('{t[:20]}...')")
    if len({dogrula._norm(t) for t in tum}) != 4:
        raise Gecersiz("dört şık birbirinden farklı olmalı")
    return {"dogru": dogrula._tr(tum[0]), "yanlislar": [dogrula._tr(t) for t in tum[1:]]}


def _depo_yolu(d):
    return yol.AYAR.arayuz / f"yoklama-{d}.json"


def _kayitli_bilgi(d, lemma) -> dict:
    """Öğrencinin bu kelime için kaydettiği anlam(lar) ve bağlam cümlesi (araçtan); yoksa boş."""
    try:
        r = arac.json_al("kayit.py", "durumlar", "--dil", d, "--lemma", lemma, "--anki-yok")
    except ApiHatasi:
        return {}
    k = (r.get("kelimeler") or {}).get(lemma) or {}
    bilgi = {}
    if k.get("anlamlar"):
        bilgi["anlamlar"] = [a for a in k["anlamlar"] if isinstance(a, str)][:3]
    if k.get("baglamlar"):
        bilgi["cumle"] = k["baglamlar"][0]
    return {a: v for a, v in bilgi.items() if v}


def _soru_uret(is_, d, lemma, bilgi=None):
    """Model sorusu + kör kontrol biçimi {id, soru, secenekler (karışık), dogru (sıra)}. bilgi: _kayitli_bilgi (yoksa okunur)."""
    if bilgi is None:
        bilgi = _kayitli_bilgi(d, lemma)
    veri = {"lemma": lemma, **bilgi}
    sistem, govde = istem.doldur("yoklama_soru", dil_adi=yol.sabitler()["DILLER"][d][0], veri=istem.blok("kelime", veri))
    s = model.cagir("yoklama_soru", sistem, govde, soru_dogrula, is_=is_, sema=_SORU_SEMA, sahte_baglam={"lemma": lemma})
    sik = [s["dogru"]] + s["yanlislar"]
    random.shuffle(sik)
    soru = lemma + (f" (cümle: {bilgi['cumle']})" if bilgi.get("cumle") else "")
    return {"id": lemma, "soru": soru, "secenekler": sik, "dogru": sik.index(s["dogru"])}


def _yoklama_isi(is_, d, mod, lemmalar, uygun, yid):
    is_.asamaya_gec("soru", etiket="Sorular hazırlanıyor")
    sonuc = {"yoklama_id": yid, "mod": mod, "uygun": uygun, "sorular": [], "atlanan": [], "soru_sayisi": 0}
    if not lemmalar:
        return sonuc
    bilgiler = {}
    bitti = [0]

    def bir(lemma):
        try:
            if lemma not in bilgiler:
                bilgiler[lemma] = _kayitli_bilgi(d, lemma)
            return lemma, _soru_uret(is_, d, lemma, bilgiler[lemma])
        except model.ModelHatasi:
            return lemma, None
        finally:
            bitti[0] += 1
            is_.sayac("soru", f"{bitti[0]}/{len(lemmalar)}")

    def uret(liste):
        with ThreadPoolExecutor(max_workers=5) as havuz:
            r = list(havuz.map(bir, liste))
        is_.iptal_kontrol()
        for lemma, q in r:
            if q is None:
                sonuc["atlanan"].append({"lemma": lemma, "sebep": "model"})
        return [q for _, q in r if q is not None]

    # Kör ikinci kontrol, toplu tek çağrı; kalan kelime bir kez yeniden üretilir ve yine tek çağrıyla kontrol edilir.
    hazir = uret(lemmalar)
    k = kontrol2.soru_kontrol(hazir, d, is_=is_) if hazir else {"gecen": [], "kalan": []}
    gecen = [q for q in hazir if q["id"] in k["gecen"]]
    yeniden = uret([x["id"] for x in k["kalan"]]) if k["kalan"] else []
    if yeniden:
        k = kontrol2.soru_kontrol(yeniden, d, is_=is_)
        gecen += [q for q in yeniden if q["id"] in k["gecen"]]
        sonuc["atlanan"] += [{"lemma": x["id"], "sebep": "kontrol"} for x in k["kalan"]]
    depo = {}
    for lemma in lemmalar:  # öğrencinin gördüğü sıra: seçim sırası
        q = next((x for x in gecen if x["id"] == lemma), None)
        if q is None:
            continue
        depo[lemma] = {"secenekler": q["secenekler"], "dogru": q["secenekler"][q["dogru"]], "cevaplandi": False}
        sonuc["sorular"].append({"lemma": lemma, "secenekler": q["secenekler"]})
    if not depo and not any(a["sebep"] == "kontrol" for a in sonuc["atlanan"]):
        raise IsHatasi("model", "Sorular hazırlanamadı. Biraz sonra tekrar dene.")
    sonuc["soru_sayisi"] = len(sonuc["sorular"])
    simdi = datetime.now(timezone.utc)

    def yaz(v):
        sinir = (simdi - timedelta(days=2)).isoformat()
        v = {k: x for k, x in v.items() if x.get("t", "") >= sinir}
        v[yid] = {"t": simdi.isoformat(), "mod": mod, "sorular": depo}
        for k in sorted(v, key=lambda k: v[k]["t"])[:-30]:
            del v[k]
        return v
    with _kilit:
        girdi.guncelle_json(_depo_yolu(d), yaz, {})
    return sonuc


def baslat(g):
    d = girdi.dil(g)
    mod = girdi.secim(g, "mod", MODLAR)
    if mod == "iddia":
        if g.get("lemmalar") is not None:
            girdi.gecersiz("'iddia' modunda kelimeleri sunucu seçer; 'lemmalar' verilmez")
        r = arac.json_al("kayit.py", "yoklama-adaylari", "--dil", d, "--en-cok", "2")
        lemmalar = [x["lemma"] for x in r.get("secilen") or []]
        uygun = r.get("uygun") or 0
    else:
        ham = g.get("lemmalar")
        if not isinstance(ham, list) or not 1 <= len(ham) <= EN_COK_SATIR or not all(isinstance(x, str) and x.strip() for x in ham):
            girdi.gecersiz("'lemmalar' 1-1.000 öğelik metin listesi olmalı")
        tum = list(dict.fromkeys(lemma_norm(x) for x in ham))
        if any(len(x) > 64 for x in tum):
            girdi.gecersiz("kelime en çok 64 karakter olabilir")
        uygun = len(tum)
        lemmalar = random.sample(tum, min(KONTROL_KELIME, len(tum)))
    if lemmalar:
        girdi.model_gerekli()
    yid = "y-" + uuid.uuid4().hex[:10]
    is_ = isler.Is("yoklama", "anlik", {"dil": d, "mod": mod}, lambda i: _yoklama_isi(i, d, mod, lemmalar, uygun, yid),
                   oncelik=0, anahtar=f"yoklama|{d}|iddia" if mod == "iddia" else None,
                   adimlar=[("soru", "Sorular hazırlanıyor")])
    return 202, {"is_id": isler.calistirici().ekle(is_).id}


def cevap(g):
    d = girdi.dil(g)
    yid = girdi.metin(g, "yoklama_id", 64)
    if not re.fullmatch(r"[A-Za-z0-9_-]+", yid):
        girdi.gecersiz("geçersiz yoklama id")
    lemma = lemma_norm(girdi.metin(g, "lemma", 64))
    emin_degil = g.get("secim") == "emin_degil"  # S8: yanlışla aynı kayıt, yeni alan yok
    secim = None if emin_degil else girdi.tamsayi(g, "secim", 0, 3)
    with _kilit:
        depo = girdi.oku_json(_depo_yolu(d), {})
        y = depo.get(yid)
        s = ((y or {}).get("sorular") or {}).get(lemma)
        if not y or not s:
            raise ApiHatasi(404, "yok", "Bu soru bulunamadı; yoklamayı yeniden başlat.")
        if s["cevaplandi"]:
            raise ApiHatasi(409, "zaten_cevaplandi", "Bu soruyu zaten cevapladın.")
        dogru = not emin_degil and s["secenekler"][secim] == s["dogru"]
        if y["mod"] == "iddia":
            olay = [{"olay": "yoklama", "lemma": lemma, "dogru": dogru, "kaynak": "yoklama"}]
            arac.json_al("kayit.py", "kelime", "--dil", d, "--json", "-", girdi=json.dumps(olay), yazar=True)
            girdi.ozet_sil()

        def isaretle(v):
            v[yid]["sorular"][lemma]["cevaplandi"] = True
            v[yid]["sorular"][lemma]["dogru_mu"] = dogru
            return v
        depo = girdi.guncelle_json(_depo_yolu(d), isaretle, {})
    sorular = ((depo.get(yid) or {}).get("sorular") or {}).values()
    # Ön yüz sayı hesaplamaz: "N kelimeden M doğru" bu alanlardan gelir.
    ek = {"emin_degil": True} if emin_degil else {}
    return {"dogru": dogru, **ek, "dogrusu": s["dogru"], "soru_sayisi": len(sorular),
            "cevaplanan_sayisi": sum(1 for x in sorular if x.get("cevaplandi")), "dogru_sayisi": sum(1 for x in sorular if x.get("dogru_mu"))}


GET_UCLAR = {}
POST_UCLAR = {
    "/api/kelime/ice-aktar/onizle": onizle,
    "/api/kelime/ice-aktar": ice_aktar,
    "/api/tekrar/yoklama/baslat": baslat,
    "/api/tekrar/yoklama/cevap": cevap,
}
