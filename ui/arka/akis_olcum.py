"""Seviye ölçümü: kelime bankası, merdiven, gramer, önizleme, onay (docs/arayuz-plani.md §3.2-3.4).

Testin bütün mantığı (rank, sahte zamanlaması, kelime seçimi, gramer kuralı, sonuç) araçtadır
(olc.py merdiven --banka, olc.py gramer; WP-A A6/A7). Sunucu yalnız taşır ve `sahte` bilgisini
tarayıcıya hiç göndermez. Arayüzün ölçüm notları $arayuz/olcum-<dil>.json'da durur
(merdiven sonucu, gramer bankası yolu, gramer sonucu); kayıt değildir.

İkinci kontrol (DUZELTME-PLANI-4 R4, IK): modelin ürettiği kelime bankası ve gramer soruları tek `kontrol2.banka_kontrol`
çağrısıyla kör denetlenir; reddedilen öğe atılır, eksik kalan kova ya da seviye bir kez yeniden üretilir. Verisi olan dilde
A1-B2 gramer soruları doğrulanmış veriden gelir (`olc.py gramer-banka`, model ve kontrol yok).
"""
from __future__ import annotations

import hashlib
import json
import random
import re
import threading
import unicodedata

from . import arac, dogrula, girdi, isler, istem, kontrol2, model, yol
from .arac import ApiHatasi
from .dogrula import Gecersiz

TOPLAM_YAKLASIK = 25  # skill'deki "~25" etiketi, hesap değil
OLCUM_KILIDI = threading.Lock()
GRAMER_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,32}$")


def banka_yolu(d):
    return yol.AYAR.arayuz / "banka" / f"merdiven-{d}.json"


def not_yolu(d):
    return yol.AYAR.arayuz / f"olcum-{d}.json"


def merdiven_durum_yolu(d):
    return yol.AYAR.arac_cache / f"merdiven-{d}.json"


def _not(d) -> dict:
    return girdi.oku_json(not_yolu(d), {})


def _not_yaz(d, **alanlar):
    def fn(v):
        v.update(alanlar)
        return v
    return girdi.guncelle_json(not_yolu(d), fn, {})


def _kart(c: dict) -> dict:
    """Araç kartından tarayıcıya giden alanlar: sahte, rank, bilgi hiç gitmez."""
    return {"no": c.get("kart_no"), "kelime": c.get("kelime"), "yeterli_mi": bool(c.get("yeterli_mi"))}


# ---------- kelime bankası ----------

def banka(g):
    d = girdi.dil(g)
    yenile = girdi.mantik(g, "yenile")
    if banka_yolu(d).exists() and not yenile:
        return {"hazir": True}
    girdi.model_gerekli()
    eski = girdi.oku_json(banka_yolu(d), {}) if yenile else {}
    is_ = isler.Is("merdiven_banka", "uzun", {"dil": d, "yenile": yenile}, lambda i: _banka_isi(i, d, eski.get("kullanilan") or []),
                   anahtar=f"merdiven_banka|{d}", adimlar=[("banka", "Test hazırlanıyor")])
    return _kuyruk(is_)


def _kuyruk(is_):
    try:
        is_ = isler.calistirici().ekle(is_)
    except isler.Mesgul as m:
        raise ApiHatasi(409, "mesgul", "Başka bir hazırlık sürüyor; bitince tekrar dene.", m.ayrinti)
    return 202, {"is_id": is_.id}


def kova_tanimi(d) -> list[dict]:
    """Kova sınırları araçtan (olc.py merdiven kovalar, tek kaynak); yoksa aynı formül (dogrula)."""
    kod, r, _ = arac.calistir("olc.py", "merdiven", "kovalar", "--dil", d)
    if kod == 0 and isinstance(r, dict) and r.get("kovalar"):
        return [{"k": i, "alt": k["alt"], "ust": k["ust"]} for i, k in enumerate(r["kovalar"], 1)]
    return [{"k": i, "alt": k["alt"], "ust": k["ust"]} for i, k in enumerate(dogrula.merdiven_kovalari(), 1)]


def bicim_notu(d) -> str:
    """İstemdeki biçim cümlesi; sınırlar dogrula._kelime_re ile aynı (ikisi birlikte değişir)."""
    return ("İngilizce kelimeler küçük harf, 2-14 harf, yalnız a-z." if d == "en"
            else "Kelimeler yalnız harflerden oluşsun (2-20 harf), sözlük biçiminde.")


KOVA_EN_AZ = 8      # kontrolden sonra kovada bundan az gerçek kelime kalırsa o kova bir kez yeniden üretilir
KOVA_KELIME = 12


def _banka_uret(is_, d, tanim, kullanma):
    dil_adi = yol.sabitler()["DILLER"][d][0]
    kovalar = [{"k": k["k"], "siklik_sirasi": f"{k['alt']}-{k['ust']}"} for k in tanim]
    sistem, govde = istem.doldur("merdiven_banka", dil_adi=dil_adi, bicim_notu=bicim_notu(d),
                                 kovalar=istem.blok("kovalar", kovalar),
                                 kullanma=istem.blok("kullanma", {"daha_once_soruldu": kullanma[-300:]}))
    return model.cagir("merdiven_banka", sistem, govde, lambda o: dogrula.merdiven_banka(o, d, [], tanim), is_=is_,
                       sema=SEMA_MERDIVEN)


def _banka_isi(is_, d, kullanilan):
    is_.asamaya_gec("banka")
    tanim = kova_tanimi(d)
    b = _banka_uret(is_, d, tanim, kullanilan)
    b["kullanilan"] = list(kullanilan)
    gorulen = {w for kv in b["kovalar"] for w in kv["kelimeler"]} | set(b["sahteler"])
    # Kör kontrol (tek çağrı): gerçek etiketli kelime sözlükte yoksa, uydurma etiketli kelime sözlükte varsa atılır.
    var = kontrol2.banka_kontrol(sorted(gorulen), d, is_=is_)
    for kv in b["kovalar"]:
        kv["kelimeler"] = [w for w in kv["kelimeler"] if var.get(w)]
    b["sahteler"] = [w for w in b["sahteler"] if not var.get(w)]
    sinir = {(kv["alt"], kv["ust"]): kv for kv in b["kovalar"]}
    eksik = [t for t in tanim if len(sinir[(t["alt"], t["ust"])]["kelimeler"]) < KOVA_EN_AZ]
    if eksik:  # bir kez: yalnız eksik kovalar yeniden üretilir, yalnız yeni adaylar kontrol edilir; yine azsa kalanla sürer
        y = _banka_uret(is_, d, eksik, list(kullanilan) + sorted(gorulen))
        aday = [(kv, w) for kv in y["kovalar"] for w in kv["kelimeler"] if w not in gorulen]
        var = kontrol2.banka_kontrol([w for _, w in aday], d, is_=is_) if aday else {}
        for kv, w in aday:
            hedef = sinir[(kv["alt"], kv["ust"])]["kelimeler"]
            if var.get(w) and len(hedef) < KOVA_KELIME:
                hedef.append(w)
    isler.yaz_json(banka_yolu(d), b)
    return {"hazir": True}


SEMA_MERDIVEN = {"type": "object", "required": ["kovalar", "sahteler"], "properties": {
    "kovalar": {"type": "array", "items": {"type": "object", "required": ["k", "kelimeler"], "properties": {
        "k": {"type": "integer"}, "kelimeler": {"type": "array", "items": {"type": "string"}}}}},
    "sahteler": {"type": "array", "items": {"type": "string"}}}}
SEMA_GRAMER = {"type": "object", "required": ["sorular"], "properties": {"sorular": {"type": "array", "items": {
    "type": "object", "required": ["seviye", "cumle", "secenekler", "dogru"], "properties": {
        "seviye": {"type": "string"}, "cumle": {"type": "string"}, "secenekler": {"type": "array", "items": {"type": "string"}},
        "dogru": {"type": "integer"}, "yapi": {"type": "string"}}}}}}


# ---------- merdiven ----------

BANKA_BITTI_METNI = "Bu test için sorulmamış kelime kalmadı."


def _merdiven_al(d, *args, gercek_oku: bool):
    """olc.py merdiven çağrısı. Banka tükendiyse (araç mesajı `banka_bitti` ile başlar) 409 `banka_bitti`:
    ayrıntıda bu testin gerçek kart sayısı (araç durum dosyasından) ve aracın 'bitirilebilir' dediği."""
    try:
        return arac.json_al("olc.py", "merdiven", *args, "--dil", d, yazar=True)
    except ApiHatasi as e:
        if e.kod != "is_kurali" or not str(e.hata).startswith("banka_bitti"):
            raise
        gercek = 0
        if gercek_oku:
            m = girdi.oku_json(merdiven_durum_yolu(d), {}) or {}
            gercek = m.get("gercek") if isinstance(m.get("gercek"), int) else 0
        raise ApiHatasi(409, "banka_bitti", BANKA_BITTI_METNI,
                        {"gercek": gercek, "bitirilebilir": "bitirilebilir" in str(e.hata)}) from None

def merdiven_baslat(g):
    d = girdi.dil(g)
    if not banka_yolu(d).exists():
        raise ApiHatasi(409, "banka_yok", "Test hazırlanıyor; kelime bankası henüz yok.")
    with OLCUM_KILIDI:
        c = _merdiven_al(d, "baslat", "--banka", banka_yolu(d), gercek_oku=False)
        _not_yaz(d, merdiven_sonuc=None, gramer_banka=None, gramer_seviyesi=None, onay=None, kisa=None)
    return {"kart": _kart(c), "toplam_yaklasik": TOPLAM_YAKLASIK}


def merdiven_cevap(g):
    d = girdi.dil(g)
    no = girdi.tamsayi(g, "no", 1, 200)
    cevap = girdi.secim(g, "cevap", {"evet", "hayir"})
    with OLCUM_KILIDI:
        # --kart-no: bekleyen kartla eşleşmeyen (çift basış) cevabı araç 1 koduyla reddeder -> 409
        r = _merdiven_al(d, "cevap", "--cevap", cevap, "--kart-no", no, gercek_oku=True)
        if r.get("bitti"):
            _not_yaz(d, merdiven_sonuc=r.get("sonuc"))
            return {"bitti": True, "sonuc": r.get("sonuc")}
    cikti = {"bitti": False, "kart": _kart(r.get("sonraki") or {})}
    if r.get("oneri"):
        cikti["oneri"] = "hic_bilmiyorum"
    return cikti


def merdiven_bitir(g):
    d = girdi.dil(g)
    with OLCUM_KILIDI:
        # 20 gerçek kart yoksa araç 1 koduyla çıkar (iş kuralı) -> 409 is_kurali, mesaj aracın.
        # Başlatılmamış test araçta kullanım hatasıdır (2); sözleşme burada da 409 ister.
        if girdi.oku_json(merdiven_durum_yolu(d), None) is None:
            raise ApiHatasi(409, "is_kurali", "Kelime testi başlatılmamış.")
        r = arac.json_al("olc.py", "merdiven", "bitir", "--dil", d, yazar=True)
        _not_yaz(d, merdiven_sonuc=r.get("sonuc"))
    return {"bitti": True, "sonuc": r.get("sonuc")}


def durum(q):
    """Girişin "Gramer testine devam et" seçeneği: kelime testi bitmiş (araç durumu `bitti`, sonuç notta), gramer
    seviyesi henüz yok. Sayı taşımaz; yalnız hangi adımın beklediğini söyler."""
    d = girdi.dil({"dil": _q(q, "dil")})
    n = _not(d)
    m = girdi.oku_json(merdiven_durum_yolu(d), None)
    bitti = isinstance(m, dict) and bool(m.get("bitti"))
    return {"gramer_devam": bool(n.get("merdiven_sonuc")) and bitti and not n.get("gramer_seviyesi")}


def _q(q, ad):
    v = q.get(ad) if isinstance(q, dict) else None
    return v[0] if isinstance(v, list) and v else v


# ---------- gramer ----------

def gramer_banka(g):
    d = girdi.dil(g)
    girdi.model_gerekli()
    n = _not(d)
    sev = g.get("seviye") or ((n.get("merdiven_sonuc") or {}).get("kelime_seviyesi"))
    if sev not in yol.sabitler()["SEVIYELER"]:
        raise ApiHatasi(409, "is_kurali", "Önce kelime testi bitmeli.")
    bas = dogrula.gramer_seviyeleri(sev)[0]
    is_ = isler.Is("gramer_banka", "uzun", {"dil": d, "seviye": bas}, lambda i: _gramer_isi(i, d, bas),
                   anahtar=f"gramer_banka|{d}", adimlar=[("banka", "Sorular hazırlanıyor")])
    return _kuyruk(is_)


VERI_SEVIYELERI = ("A1", "A2", "B1", "B2")  # doğrulanmış verinin seviye testi soruları (S7); C1/C2 modelden
GRAMER_EN_AZ = 3     # kontrolden sonra seviyede bundan az soru kalırsa model seviyeleri bir kez yeniden üretilir
GRAMER_ADET = 4


def _gramer_veriden(d, seviyeler):
    """olc.py gramer-banka (model yok). Dilin verisi yoksa None."""
    if not seviyeler:
        return []
    kod, r, err = arac.calistir("olc.py", "gramer-banka", "--dil", d, "--seviyeler", ",".join(seviyeler))
    if kod == 1 and "veri_yok" in (err or ""):
        return None
    return list(arac.beklenen((kod, r, err)).get("sorular") or [])


def _gramer_uret(is_, d, seviyeler, onek):
    sistem, govde = istem.doldur("gramer_banka", dil_adi=yol.sabitler()["DILLER"][d][0], seviyeler=", ".join(seviyeler))
    s = model.cagir("gramer_banka", sistem, govde, lambda o: dogrula.gramer_banka(o, seviyeler[0]), is_=is_, sema=SEMA_GRAMER)
    return [dict(q, id=f"{sev.lower()}-{onek}{i}") for sev in seviyeler for i, q in enumerate(s[sev], 1)]


def _gramer_isi(is_, d, bas):
    is_.asamaya_gec("banka")
    seviyeler = dogrula.gramer_seviyeleri(bas)
    veriden = _gramer_veriden(d, [s for s in seviyeler if s in VERI_SEVIYELERI])
    model_sev = [s for s in seviyeler if s not in VERI_SEVIYELERI] if veriden is not None else seviyeler
    secilen: dict = {s: [] for s in model_sev}
    if model_sev:
        # Modelin ürettiği sorular kelime bankasıyla aynı kör kontrolden geçer (koordinatör eki: kontrol2_banka).
        adaylar = _gramer_uret(is_, d, model_sev, "")
        gecti = kontrol2.banka_kontrol([], d, is_=is_, sorular=adaylar)
        for q in adaylar:
            if gecti.get(q["id"]):
                secilen[q["seviye"]].append(q)
        eksik = [s for s in model_sev if len(secilen[s]) < GRAMER_EN_AZ]
        if eksik:  # bir kez; yine azsa kalanla sürer (olc.py o seviyede durur)
            gorulen = {q["cumle"].lower() for q in adaylar}
            yeni = []
            for q in _gramer_uret(is_, d, model_sev, "y"):
                if q["seviye"] in eksik and q["cumle"].lower() not in gorulen:
                    gorulen.add(q["cumle"].lower())
                    yeni.append(q)
            gecti = kontrol2.banka_kontrol([], d, is_=is_, sorular=yeni) if yeni else {}
            for q in yeni:
                if gecti.get(q["id"]) and len(secilen[q["seviye"]]) < GRAMER_ADET:
                    secilen[q["seviye"]].append(q)
    rnd = random.Random()
    sorular = [{k: q.get(k) for k in ("id", "seviye", "cumle", "secenekler", "dogru", "kural_id")} for q in veriden or []]
    for sev in model_sev:
        for i, q in enumerate(secilen[sev][:GRAMER_ADET], 1):
            sira = list(range(len(q["secenekler"])))
            rnd.shuffle(sira)
            sorular.append({"id": f"{sev.lower()}-{i}", "seviye": sev, "cumle": q["cumle"],
                            "secenekler": [q["secenekler"][j] for j in sira], "dogru": sira.index(q["dogru"]),
                            "yapi": q["yapi"]})
    if not any(q["seviye"] == seviyeler[0] for q in sorular):
        raise isler.IsHatasi("model", "Gramer soruları hazırlanamadı. Biraz sonra tekrar dene.")
    sorular.sort(key=lambda q: seviyeler.index(q["seviye"]))
    p = yol.AYAR.arayuz / "banka" / f"gramer-{d}-{is_.id}.json"
    isler.yaz_json(p, {"dil": d, "baslangic": bas, "sorular": sorular})
    _not_yaz(d, gramer_banka=str(p), gramer_baslangic=bas, gramer_seviyesi=None)
    return {"hazir": True}


def _soru(r: dict) -> dict:
    s = dict(r.get("soru") or {})
    s = {"no": r.get("no"), "id": s.get("id"), "cumle": s.get("cumle"), "secenekler": s.get("secenekler"),
         "en_cok": r.get("en_cok", 8)}
    return s


def gramer_baslat(g):
    d = girdi.dil(g)
    n = _not(d)
    if not n.get("gramer_banka"):
        raise ApiHatasi(409, "banka_yok", "Gramer soruları henüz hazır değil.")
    with OLCUM_KILIDI:
        r = arac.json_al("olc.py", "gramer", "baslat", "--dil", d, "--banka", n["gramer_banka"],
                         "--seviye", n.get("gramer_baslangic") or "B1", yazar=True)
    return {"soru": _soru(r)}


def gramer_cevap(g):
    d = girdi.dil(g)
    sid = g.get("id")
    if not isinstance(sid, str) or not GRAMER_ID_RE.match(sid):
        girdi.gecersiz("geçersiz soru id")
    s = g.get("secim")
    if s != "bilmiyorum" and (not isinstance(s, int) or isinstance(s, bool) or not 0 <= s <= 3):
        girdi.gecersiz("'secim' 0-3 arası bir sıra ya da \"bilmiyorum\" olmalı")  # veriden gelen sorularda 4 şık olabilir
    with OLCUM_KILIDI:
        r = arac.json_al("olc.py", "gramer", "cevap", "--dil", d, "--soru", sid, "--secim", s, yazar=True)
        if r.get("bitti"):
            gs = (r.get("sonuc") or {}).get("gramer_seviyesi")
            _not_yaz(d, gramer_seviyesi=gs)
            return {"bitti": True, "gramer_seviyesi": gs}
    return {"bitti": False, "soru": _soru(r)}


# ---------- önizleme ve onay ----------

def _yerlestirme_args(d):
    args = ["yerlestirme", "--dil", d, "--merdiven", merdiven_durum_yolu(d)]
    gs = _not(d).get("gramer_seviyesi")
    if gs:
        args += ["--gramer", gs]
    return args


def onizleme(g):
    d = girdi.dil(g)
    kisa = girdi.mantik(g, "kisa")
    o = arac.json_al("kayit.py", "ozet", "--dil", d, "--json", "--anki-yok")
    if kisa:
        # Kısa kontrol: gramer testi yok, gramer seviyesi önceki kayıttan. Onay da aynı değerle yazar.
        onceki = (o.get("seviye") or {}).get("gramer")
        if not onceki:
            raise ApiHatasi(409, "is_kurali", "Kısa kontrol için önceki bir ölçüm gerekli; tam ölçümü yap.")
        _not_yaz(d, gramer_seviyesi=onceki, kisa=True)
    yeni = arac.json_al("kayit.py", *_yerlestirme_args(d), "--onizleme")
    eski = {"seviye": o.get("seviye"), "kelime_tahmini": o.get("kelime_tahmini")} if o.get("seviye") else None
    return {"yeni": yeni, "eski": eski}


def _imza(d) -> str:
    try:
        return hashlib.sha1(merdiven_durum_yolu(d).read_bytes() + json.dumps(_not(d).get("gramer_seviyesi")).encode()).hexdigest()
    except OSError:
        return ""


def onayla(g):
    d = girdi.dil(g)
    onay = g.get("onay")
    if not isinstance(onay, bool):
        girdi.gecersiz("'onay' true/false olmalı")
    if not onay:
        return {"yazilmadi": True}
    with OLCUM_KILIDI:
        imza = _imza(d)
        n = _not(d)
        if imza and (n.get("onay") or {}).get("imza") == imza:
            return n["onay"]["sonuc"]  # çift basış: aynı ölçüm ikinci kez yazılmaz
        r = arac.json_al("kayit.py", *_yerlestirme_args(d), "--onay", yazar=True)
        _not_yaz(d, onay={"imza": imza, "sonuc": r})
    return r


def hic_bilmiyorum(g):
    d = girdi.dil(g)
    onay = g.get("onay")
    if not isinstance(onay, bool):
        girdi.gecersiz("'onay' true/false olmalı")
    if not onay:
        return {"yazilmadi": True}
    return arac.json_al("kayit.py", "yerlestirme", "--dil", d, "--hic-bilmiyorum", "--onay", yazar=True)


# ---------- temel kelimeler (başlangıç yolu, "Hiç bilmiyorum") ----------

TEMEL_SAYI = 30
TEMEL_ORNEK_KELIME = 12
TEMEL_SINIR = {"lemma": 40, "anlam": 60, "ornek": 120, "ornek_tr": 120}
SEMA_TEMEL = {"type": "object", "required": ["kelimeler"], "properties": {"kelimeler": {"type": "array", "items": {
    "type": "object", "required": ["lemma", "anlam", "ornek", "ornek_tr"], "properties": {
        "lemma": {"type": "string"}, "anlam": {"type": "string"}, "ornek": {"type": "string"}, "ornek_tr": {"type": "string"}}}}}}
# Hedef dilin yazısı: harflerin Unicode adı bu öneklerden biriyle başlamalı.
YAZI_ONEKLERI = {"ru": ("CYRILLIC",), "ko": ("HANGUL",), "ja": ("HIRAGANA", "KATAKANA", "CJK"), "ar": ("ARABIC",)}


def yazi_uygun(metin: str, d: str) -> bool:
    harfler = [c for c in metin if c.isalpha()]
    if not harfler:
        return False
    onekler = YAZI_ONEKLERI.get(d, ("LATIN",))
    return all(unicodedata.name(c, "").startswith(onekler) for c in harfler)


def temel_dogrula(o, d: str) -> list[dict]:
    if not isinstance(o, dict) or not isinstance(o.get("kelimeler"), list):
        raise Gecersiz("'kelimeler' liste olmalı")
    liste = o["kelimeler"]
    if len(liste) != TEMEL_SAYI:
        raise Gecersiz(f"tam {TEMEL_SAYI} kelime gerekli (şu an {len(liste)})")
    gorulen, cikti = set(), []
    for i, k in enumerate(liste, 1):
        if not isinstance(k, dict):
            raise Gecersiz(f"kelime {i} nesne olmalı")
        c = {}
        for alan, en_cok in TEMEL_SINIR.items():
            v = k.get(alan)
            if not isinstance(v, str) or not v.strip():
                raise Gecersiz(f"kelime {i}: '{alan}' boş olmayan metin olmalı")
            v = v.strip()
            if len(v) > en_cok:
                raise Gecersiz(f"kelime {i}: '{alan}' en çok {en_cok} karakter olmalı (şu an {len(v)})")
            c[alan] = dogrula._tr(v) if alan in ("anlam", "ornek_tr") else v  # Türkçe alanlarda uzun tire yok
        anahtar = c["lemma"].lower()
        if anahtar in gorulen:
            raise Gecersiz(f"'{c['lemma']}' birden çok kez geçiyor; {TEMEL_SAYI} kelime birbirinden farklı olmalı")
        gorulen.add(anahtar)
        if not yazi_uygun(c["lemma"].replace("'", "").replace("-", ""), d):
            raise Gecersiz(f"kelime {i}: '{c['lemma']}' hedef dilin yazısıyla yazılmalı")
        if not yazi_uygun(c["ornek"], d):
            raise Gecersiz(f"kelime {i}: örnek cümle hedef dilin yazısıyla yazılmalı")
        if not dogrula.cumlede_mi(c["lemma"], c["ornek"]):
            raise Gecersiz(f"kelime {i}: örnek cümle '{c['lemma']}' kelimesini sözlük biçiminde (ya da ilk 4 harfi aynı kalan çekimde) içermeli")
        if len(c["ornek"].split()) > TEMEL_ORNEK_KELIME:
            raise Gecersiz(f"kelime {i}: örnek cümle en çok {TEMEL_ORNEK_KELIME} kelime olmalı")
        cikti.append(c)
    return cikti


def temel_yolu(d):
    return yol.AYAR.arayuz / f"temel-{d}.json"


TEMEL_VERI = yol.ARACLAR / "temel"  # sabit başlangıç listeleri (tools/temel/<dil>.json); olan dilde model çağrılmaz


def _temel_isi(is_, d):
    is_.asamaya_gec("temel")
    dil_adi = yol.sabitler()["DILLER"][d][0]
    sistem, govde = istem.doldur("temel_kelimeler", dil_adi=dil_adi, sayi=TEMEL_SAYI)
    k = model.cagir("temel_kelimeler", sistem, govde, lambda o: temel_dogrula(o, d), is_=is_, sema=SEMA_TEMEL)
    isler.yaz_json(temel_yolu(d), {"dil": d, "kelimeler": k})
    return {"kelimeler": k}


def temel(g):
    """Sabit liste (tools/temel/<dil>.json) varsa 200 {kelimeler}, model yok. Yoksa: önbellek varsa 200; yoksa model işi
    (202) ve sonuçta {kelimeler}. `yenile` önbelleği yeniler."""
    d = girdi.dil(g)
    sabit = girdi.oku_json(TEMEL_VERI / f"{d}.json", None)
    if isinstance(sabit, dict) and isinstance(sabit.get("kelimeler"), list):
        return {"kelimeler": sabit["kelimeler"]}
    yenile = girdi.mantik(g, "yenile")
    onb = girdi.oku_json(temel_yolu(d), None)
    if not yenile and isinstance(onb, dict) and isinstance(onb.get("kelimeler"), list) and len(onb["kelimeler"]) == TEMEL_SAYI:
        return {"kelimeler": onb["kelimeler"]}
    girdi.model_gerekli()
    is_ = isler.Is("temel_kelimeler", "kisa", {"dil": d}, lambda i: _temel_isi(i, d),
                   anahtar=f"temel_kelimeler|{d}", adimlar=[("temel", "Temel kelimeler hazırlanıyor")])
    return _kuyruk(is_)


GET_UCLAR = {"/api/olcum/durum": durum}
POST_UCLAR = {
    "/api/olcum/banka": banka,
    "/api/olcum/merdiven/baslat": merdiven_baslat,
    "/api/olcum/merdiven/cevap": merdiven_cevap,
    "/api/olcum/merdiven/bitir": merdiven_bitir,
    "/api/olcum/gramer/banka": gramer_banka,
    "/api/olcum/gramer/baslat": gramer_baslat,
    "/api/olcum/gramer/cevap": gramer_cevap,
    "/api/olcum/onizleme": onizleme,
    "/api/olcum/onayla": onayla,
    "/api/olcum/hic-bilmiyorum": hic_bilmiyorum,
    "/api/olcum/temel": temel,
}
