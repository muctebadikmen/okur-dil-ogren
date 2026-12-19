"""Sohbet ve rol oyunu (UI v2 U14; kaynak: .claude/skills/okur-sohbet/SKILL.md).

Bir kişi (ya da rol oyunundaki sahne karakteri) hedef dilde, öğrencinin bandında kısa yazışır. Her öğrenci
mesajına tek bir kısa düzeltme önerisi ayrı bir iş olarak gelir; partner mesajındaki kelimeye dokunmak sözlük
işi açar ve bakışı `bakildi` (kaynak `sohbet`) olarak yazar. Sohbet hiçbir kartı cevaplamaz, SRS'e ve Anki'ye
yazmaz. Konuşma geçmişi yalnız `$OKUR_CACHE/arayuz/sohbet/<id>.json` dosyasındadır; `veri/`'ye tek yazılan şey
kayit.py ile `bakildi` kelime olayıdır. Kaydetme (Öğrenmeye başla, Zaten biliyorum, Sonra öğren) mevcut
`/api/kelime/olay` ucuyla yapılır.

Yeni kelimeler (SOHBET-K): kurulumda öğrenci hikâye isteğindeki gibi sayı (Yok/3/5) ve kaynak seçer, kelimeleri
`/api/hikaye/kelime-onizleme` ile önceden görür; `baslat` bunları `yeni_kelimeler` olarak alır, planda saklar ve tempo 0
olur (başka bant dışı kelime girmez). Bitişte tek liste (`ozet.kelime_listesi`): seçilen kelimelerden kişinin
mesajlarında geçenler ve dokunulanlar; bilinen ya da kartlı olanlar girmez. Bitirmek olay yazmaz, Kaydet okumadaki
olayları `/api/kelime/olay` ile yazar.

Bütün sayılar (mesaj sayısı, düzeltme sayısı) kayıttan sayılır; model yalnız dil verir (yanıt, düzeltme,
anlam, çeviri) ve çıktıları sunucuda doğrulanır.
"""
from __future__ import annotations

import json
import re
import threading
from difflib import SequenceMatcher
from datetime import datetime
from uuid import uuid4

from . import akis_okuma, arac, dogrula, girdi, isler, istem, model, yol
from .akis_kelime import kelime_dogrula
from .arac import ApiHatasi
from .dogrula import Gecersiz

KILIT = threading.RLock()

SOHBET_RE = re.compile(r"^sohbet-([a-z]{2})-\d{8}-\d{6}-[0-9a-f]{4}$")
EN_COK_DOSYA = 12            # dil başına saklanan sohbet sayısı (eskiler silinir)
EN_COK_MESAJ = 200
GECMIS_MESAJ = 12            # istemde taşınan son mesaj sayısı
VARSAYILAN_TEMPO = 1         # okur-sohbet: yazılan ≈100 kelimede en çok 1 bant dışı kelime
YANIT_TAVANI = 2             # tek yanıtta en çok 2 bant dışı kelime
YENI_KELIME_UST = 5          # kurulumda en çok 5 seçilmiş yeni kelime (Yok/3/5)
ANLAM_EN_COK = 60
# Bitiş listesine girmeyen durumlar (tools/ortak.py BITIS_DISI_DURUMLAR ile aynı; testte eşitlik denetlenir).
BITIS_DISI_DURUMLAR = {"biliyorsun", "ogreniyor", "tanidik", "kalici", "zayiflayan", "karta_bekliyor", "yeni", "askida"}
TEMPOLAR = [{"deger": 0, "ad": "Yeni kelime yok"}, {"deger": 1, "ad": "Az (varsayılan)"}, {"deger": 2, "ad": "Biraz daha"}]

ETKINLIKLER = [
    {"id": "serbest", "ad": "Serbest sohbet", "aciklama": "Konuyu sen seçersin, kişi sürdürür."},
    {"id": "sorular", "ad": "Sana sorular sorsun", "aciklama": "Kişi sana kısa sorular sorar."},
    {"id": "yirmi", "ad": "20 soru", "aciklama": "Kişi bir şey düşünür, sen evet ya da hayır soruları sorarsın."},
    {"id": "rol", "ad": "Rol oyunu", "aciklama": "Bir sahnede karşılıklı konuşursunuz."},
]
ETKINLIK_METNI = {
    "serbest": "Serbest sohbet: öğrencinin yazdıklarına ve ilgi alanlarına göre sürdür.",
    "sorular": "Öğrenciye kısa sorular soran kişisin: önceki cevabına kısaca tepki ver, sonra yeni bir kısa soru sor; konuları değiştir.",
    "yirmi": ("20 soru oyunu: sen öğrencinin bandında bir kişi, yer ya da nesne düşünüyorsun ve söylemiyorsun. Öğrenci evet ya da "
              "hayır soruları sorar; sen yalnız \"evet\" ya da \"hayır\" ve gerekirse çok kısa bir ipucu ver. Doğru tahminde söyle ve yeni "
              "tur öner; 20 soru dolarsa cevabı söyle."),
    "rol": "Rol oyunu. Sahne: {sahne}. Sahnenin içinde kal; öğrenci kendi rolündedir. Sahne doğal biçimde bitince kısa bir kapanış yap.",
}

KISILER = {
    "en": [
        {"id": "emma", "ad": "Emma", "tanim": "Londra'da kütüphaneci; kitap ve yürüyüş sever."},
        {"id": "leo", "ad": "Leo", "tanim": "Toronto'da aşçı; futbol sever."},
        {"id": "maya", "ad": "Maya", "tanim": "Sidney'de öğrenci; müzik sever."},
    ],
    "ko": [
        {"id": "jimin", "ad": "지민 (Jimin)", "tanim": "Seul'de grafik tasarımcı."},
        {"id": "minho", "ad": "민호 (Minho)", "tanim": "Busan'da balıkçı bir aileden; denizi sever."},
        {"id": "seoyeon", "ad": "서연 (Seoyeon)", "tanim": "Üniversite öğrencisi; dizi ve yemek sever."},
    ],
}
GENEL_KISI = [{"id": "arkadas", "ad": "Sohbet arkadaşı", "tanim": "Hedef dili ana dil olarak konuşan, sıcak ve meraklı biri; yaşadığı şehri ve işini tutarlı tutar."}]

SAHNELER = [
    {"id": "kafe", "ad": "Kafede sipariş", "karakter": "Barista",
     "tanim": "Bir kafedesin; karşı taraf barista, öğrenci müşteri. İçecek ve yiyecek siparişi, fiyat, kişiselleştirme."},
    {"id": "otel", "ad": "Otelde giriş", "karakter": "Resepsiyonist",
     "tanim": "Bir otelin resepsiyonu; karşı taraf resepsiyonist, öğrenci misafir. Rezervasyon, oda, kahvaltı saati, anahtar."},
    {"id": "yol", "ad": "Yol sorma", "karakter": "Yoldan geçen",
     "tanim": "Sokakta yol soruluyor; karşı taraf yoldan geçen biri, öğrenci yolu soran. Yön tarifi, mesafe, toplu taşıma."},
    {"id": "satis", "ad": "Satış görüşmesi provası", "karakter": "Müşteri",
     "tanim": ("Bir satış görüşmesi provası: karşı taraf yazılım ürünü değerlendiren ABD'li bir şirketin satın alma yetkilisi (makul ama "
               "temkinli, fiyat ve entegrasyon konusunda itirazları var), öğrenci satıcı. Tanışma, ihtiyacı anlama, ürünü anlatma, "
               "itirazı karşılama, bir sonraki adımı kararlaştırma.")},
]

_SOHBET_SEMA = {"type": "object", "required": ["mesaj"], "properties": {"mesaj": {"type": "string"}, "gizli": {"type": "string"}}}
_DUZELT_SEMA = {"type": "object", "required": ["gerekli"], "properties": {
    "gerekli": {"type": "boolean"}, "duzeltilmis": {"type": "string"}, "neden": {"type": "string"}}}

CUMLE_BOLME_RE = re.compile(r"(?<=[.!?。？！…])\s+")
KELIME_RE = re.compile(r"[^\W\d_]+(?:['’-][^\W\d_]+)*")


# ---------- yardımcılar ----------

def _simdi() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def kelimeler(metin: str) -> list[str]:
    return KELIME_RE.findall(metin or "")


def cumleler(metin: str) -> list[str]:
    return [s.strip() for s in CUMLE_BOLME_RE.split(metin or "") if s.strip()]


def cumle_bul(metin: str, yuzey: str):
    """Kelimeyi içeren cümle: (sıra, cümle). Kelime mesajda tam sözcük olarak yoksa None."""
    kalip = re.compile(r"(?<![^\W_])" + re.escape(yuzey) + r"(?![^\W_])", re.I)
    liste = cumleler(metin)
    for i, c in enumerate(liste):
        if kalip.search(c):
            return i, c
    return None


def gecis_bul(metinler, lemma: str):
    """Lemmanın kişinin mesajlarındaki ilk geçişi: (yüzey, cümle) ya da None. Basit çekim ekleri (-s, -es, -ed, -d, -ing) de sayılır."""
    kalip = re.compile(r"(?<![^\W_])" + re.escape(lemma) + r"(?:s|es|ed|d|ing)?(?![^\W_])", re.I)
    for metin in metinler:
        for c in cumleler(metin):
            m = kalip.search(c)
            if m:
                return m.group(0), c
    return None


def _yeni_kelimeler(g):
    """`yeni_kelimeler: [{lemma, anlam?}]` (0-5): yoksa None. Lemma diğer kelime girdileri gibi doğrulanır, küçük harfe iner."""
    y = g.get("yeni_kelimeler")
    if y is None:
        return None
    if not isinstance(y, list) or len(y) > YENI_KELIME_UST:
        girdi.gecersiz(f"'yeni_kelimeler' en çok {YENI_KELIME_UST} öğelik bir liste olmalı")
    c, gorulen = [], set()
    for i, k in enumerate(y):
        if not isinstance(k, dict) or set(k) - {"lemma", "anlam"}:
            girdi.gecersiz(f"'yeni_kelimeler[{i}]' yalnız lemma ve anlam taşıyan bir nesne olmalı")
        L = k.get("lemma")
        if not isinstance(L, str) or not L.strip() or len(L.strip()) > 64:
            girdi.gecersiz(f"'yeni_kelimeler[{i}].lemma' en çok 64 karakterlik bir kelime olmalı")
        kelime_dogrula(L)
        a = k.get("anlam")
        if a is not None and (not isinstance(a, str) or not a.strip() or len(a.strip()) > ANLAM_EN_COK):
            girdi.gecersiz(f"'yeni_kelimeler[{i}].anlam' en çok {ANLAM_EN_COK} karakterlik boş olmayan metin olmalı")
        L = L.strip().lower()
        if L not in gorulen:
            gorulen.add(L)
            c.append({"lemma": L, "anlam": dogrula._tr(a.strip()) if a is not None else None})
    return c


def _disarida(dur, L) -> bool:
    d = dur.get(L)
    return bool(d) and (d.get("durum") in BITIS_DISI_DURUMLAR or bool(d.get("karta_bekleyen")) or bool(d.get("kartlar")))


def kelime_listesi(o, dur) -> list:
    """Bitişte tek liste: seçilen yeni kelimelerden kişinin mesajlarında geçenler (kaynak `hedef`), sonra dokunulanlar
    (`bakildi`, dokunma sırasıyla). Bilinen, karta bekleyen ya da kartlı kelime girmez. Hiçbir şey yazmaz."""
    kisi_metni = [m["metin"] for m in o["mesajlar"] if m["rol"] == "kisi"]
    kuyruk_anlami = lambda L: ((dur.get(L) or {}).get("kuyruk") or {}).get("anlam")
    liste, gorulen = [], set()
    for k in o["plan"].get("yeni_kelimeler") or []:
        L = k["lemma"]
        g = gecis_bul(kisi_metni, L)
        if g is None or L in gorulen or _disarida(dur, L):
            continue
        gorulen.add(L)
        liste.append({"lemma": L, "kaynak": "hedef", "yuzey": g[0], "cumle": g[1], "anlam": k.get("anlam") or kuyruk_anlami(L),
                      "anlam_onerisi": None})
    for L, v in sorted(o["bakilanlar"].items(), key=lambda x: x[1]["mesaj_no"]):
        if L in gorulen or _disarida(dur, L):
            continue
        gorulen.add(L)
        liste.append({"lemma": L, "kaynak": "bakildi", "yuzey": v["yuzey"], "cumle": v["cumle"], "anlam": kuyruk_anlami(L),
                      "anlam_onerisi": v.get("anlam")})
    return liste


def _durumlar(d) -> dict:
    return arac.json_al("kayit.py", "durumlar", "--dil", d, "--anki-yok").get("kelimeler") or {}


def _guncel_ozet(o) -> dict:
    """Biten sohbetin özeti; bitiş listesinden o günden beri kaydedilen (bilinen/kartlı) kelimeler düşer."""
    oz = dict(o["ozet"])
    if "kelime_listesi" in oz:
        dur = _durumlar(o["dil"])
        oz["kelime_listesi"] = [x for x in oz["kelime_listesi"] if not _disarida(dur, x["lemma"])]
    return oz


def _kok():
    return yol.AYAR.arayuz / "sohbet"


def _dosya(sid):
    return _kok() / f"{sid}.json"


def _sohbet_id(g, d):
    s = g.get("sohbet_id")
    m = SOHBET_RE.match(s) if isinstance(s, str) else None
    if not m or m.group(1) != d:
        girdi.gecersiz("geçersiz sohbet id")
    return s


def _oku(d, sid) -> dict:
    o = girdi.oku_json(_dosya(sid), None)
    if not isinstance(o, dict) or o.get("dil") != d:
        raise ApiHatasi(404, "yok", "Sohbet yok.", {"sohbet_id": sid})
    return o


def _yaz(o):
    isler.yaz_json(_dosya(o["id"]), o)


def _bekleyen(o):
    """Yanıt işi hâlâ sürüyorsa id'si; sunucu yeniden başladıysa kalmış izi yok sayılır."""
    i = o.get("bekleyen_yanit")
    is_ = isler.calistirici().al(i) if i else None
    return i if is_ is not None and is_.durum in isler.AKTIF else None


def _askidakileri_hataya_cevir(o) -> bool:
    """`bekliyor` olup çalışan düzeltme işi olmayan mesaj (sunucu yeniden başladı) `hata` olur; sonsuza kadar beklemez."""
    isler_ = o.get("duzelt_isleri") or {}
    degisti = False
    for m in o["mesajlar"]:
        if m["rol"] != "ben" or m.get("duzeltme_durumu") != "bekliyor":
            continue
        i = isler_.get(str(m["no"]))
        is_ = isler.calistirici().al(i) if i else None
        if is_ is None or is_.durum not in isler.AKTIF:
            m["duzeltme_durumu"] = "hata"
            degisti = True
    return degisti


def _mesaj_bul(o, no):
    if not isinstance(no, int) or isinstance(no, bool):
        girdi.gecersiz("'mesaj_no' tam sayı olmalı")
    m = next((x for x in o["mesajlar"] if x["no"] == no), None)
    if m is None:
        raise ApiHatasi(404, "yok", "Mesaj yok.", {"mesaj_no": no})
    return m


def disari(o) -> dict:
    """Ön yüze giden biçim: plan anlık görüntüsü (kullanma listesi vb.) ve sözlük önbelleği çıkarılır."""
    yeni = o["plan"].get("yeni_kelimeler")
    return {"id": o["id"], "dil": o["dil"], "olusturma": o["olusturma"], "etkinlik": o["etkinlik"], "kisi": o["kisi"],
            "sahne": o["sahne"], "tempo": o["tempo"], "mesajlar": o["mesajlar"], "bitti": o["bitti"], "ozet": o["ozet"],
            "bakilanlar": sorted(o["bakilanlar"]), "bekleyen_yanit": _bekleyen(o),
            "yeni_kelimeler": [k["lemma"] for k in yeni] if yeni is not None else None}


def _sohbetler(d) -> list:
    if not _kok().is_dir():
        return []
    return sorted(_kok().glob(f"sohbet-{d}-*.json"), reverse=True)


def _buda(d):
    for p in _sohbetler(d)[EN_COK_DOSYA:]:
        try:
            p.unlink()
        except OSError:
            pass


# ---------- seçenekler ----------

def kisiler_dil(d):
    return KISILER.get(d) or GENEL_KISI


def secenek(q):
    d = girdi.dil({"dil": (q.get("dil") or [""])[0]})
    acik = None
    for p in _sohbetler(d):
        o = girdi.oku_json(p, None)
        if isinstance(o, dict) and not o.get("bitti"):
            acik = {"id": o["id"], "kisi": o["kisi"]["ad"], "etkinlik": o["etkinlik"], "sahne": (o["sahne"] or {}).get("ad"),
                    "mesaj_sayisi": sum(1 for m in o["mesajlar"] if m["rol"] == "ben"), "olusturma": o["olusturma"]}
            break
    # Kişinin öğrenci hakkında bildiği (kurulumdaki "şunları bilir" satırı): `baslat` ile aynı kaynak, olc.py plan.
    try:
        p = arac.json_al("olc.py", "plan", "--dil", d, "--anki-yok")
        ogrenci = {"bant": (p.get("kelime_blogu") or {}).get("ogrenci_bandi") or p.get("seviye"),
                   "ilgi_alanlari": p.get("ilgi_alanlari") or []}
    except ApiHatasi:
        ogrenci = None
    return {"kisiler": kisiler_dil(d), "etkinlikler": ETKINLIKLER,
            "sahneler": [{k: s[k] for k in ("id", "ad", "tanim")} for s in SAHNELER],
            "tempolar": TEMPOLAR, "varsayilan_tempo": VARSAYILAN_TEMPO, "acik": acik, "ogrenci": ogrenci}


def sohbet_al(q):
    d = girdi.dil({"dil": (q.get("dil") or [""])[0]})
    sid = _sohbet_id({"sohbet_id": (q.get("id") or [""])[0]}, d)
    with KILIT:
        o = _oku(d, sid)
        if _askidakileri_hataya_cevir(o):
            _yaz(o)
        c = disari(o)
    if o["bitti"] and o.get("ozet"):
        c["ozet"] = _guncel_ozet(o)
    return {"sohbet": c}


# ---------- istem ----------

def _kisi_adi(o):
    return o["kisi"]["ad"]  # rol oyununda kişi verilmediyse sahnenin karakteri


def _istemi_kur(o, gorev: str):
    plan = o["plan"]
    sahne = o["sahne"]
    etkinlik = ETKINLIK_METNI[o["etkinlik"]]
    if o["etkinlik"] == "rol":
        etkinlik = etkinlik.format(sahne="`<kisi>` bloğundaki `sahne`")
    tempo = o["tempo"]
    gecmis = [{"kim": "ogrenci" if m["rol"] == "ben" else "sen", "metin": m["metin"]} for m in o["mesajlar"][-GECMIS_MESAJ:]]
    # Öğrencinin yazdığı kişi ve sahne tanımı sistem isteminde değil, veri bloğunda gider.
    kisi = {"ad": _kisi_adi(o), "tanim": o["kisi"]["tanim"]}
    if sahne:
        kisi["sahne"] = sahne["tanim"]
    ogrenci = {"bant": plan["bant"], "kelime_tahmini": plan["kelime_tahmini"], "ilgi_alanlari": plan.get("ilgi_alanlari") or [],
               "kullanma": plan["kullanma"], "tekrar_kelimeleri": plan["tekrar_kelimeleri"]}
    if plan.get("yeni_kelimeler"):
        kisi_metni = [m["metin"] for m in o["mesajlar"] if m["rol"] == "kisi"]
        ogrenci["yeni_kelimeler"] = [{**k, "gecti": gecis_bul(kisi_metni, k["lemma"]) is not None} for k in plan["yeni_kelimeler"]]
    veri = {"gorev": gorev, "ogrenci": ogrenci, "gecmis": gecmis}
    if gorev == "ac":
        veri["gorev_aciklamasi"] = "Sohbeti sen aç: kısa bir selam ve en çok bir kısa soru."
    if o["etkinlik"] == "yirmi":
        if o.get("gizli"):
            veri["gizli_cevap"] = o["gizli"]
        else:
            veri["gizli_iste"] = "Bu yanıtında `gizli` alanına düşündüğün şeyi yaz (öğrenciye söylenmez, yalnız sunucu saklar)."
    return istem.doldur("sohbet", dil_adi=akis_okuma._dil_adi(o["dil"]), kisi_adi=_kisi_adi(o),
                        etkinlik=etkinlik, bant=plan["bant"], tempo=tempo, yanit_tavani=YANIT_TAVANI if tempo > 0 else 0,
                        veri=istem.blok("konusma", veri) + "\n\n" + istem.blok("kisi", kisi))


def dogrula_yanit(o):
    o = dogrula._nesne(o)
    m = dogrula._metin(o.get("mesaj"), "mesaj", 500)
    if "✎" in m:
        raise Gecersiz("yanıtta düzeltme satırı olamaz; düzeltmeyi başka biri yapıyor")
    g = o.get("gizli")
    if isinstance(g, str) and g.strip():
        return {"mesaj": m, "gizli": dogrula._metin(g, "gizli", 80)}
    return {"mesaj": m}


DUZELTME_ORAN_ALT = 0.6      # düzeltme özgün mesaja bu orandan az benziyorsa baştan yazılmıştır, atılır


def _benzerlik(a: str, b: str) -> float:
    kelime = lambda x: re.findall(r"\w+", x.lower())
    return max(SequenceMatcher(None, kelime(a), kelime(b)).ratio(), SequenceMatcher(None, a.lower(), b.lower()).ratio())


def dogrula_duzelt(o, orijinal: str):
    o = dogrula._nesne(o)
    if not isinstance(o.get("gerekli"), bool):
        raise Gecersiz("'gerekli' true/false olmalı")
    if not o["gerekli"]:
        return {"gerekli": False}
    dz = dogrula._metin(o.get("duzeltilmis"), "duzeltilmis", 700)
    neden = dogrula._metin(o.get("neden"), "neden", 160)
    if dogrula._norm(dz) == dogrula._norm(orijinal):
        return {"gerekli": False}  # aynı metin: düzeltme yok
    if _benzerlik(orijinal, dz) < DUZELTME_ORAN_ALT:
        return {"gerekli": False}  # mesaj baştan yazılmış: tek küçük düzeltme değil
    return {"gerekli": True, "duzeltilmis": dz, "neden": neden}


# ---------- işler ----------

def _yanit_isi(is_, d, sid, gorev):
    is_.asamaya_gec("sohbet", etiket="Yanıt yazılıyor")
    try:
        with KILIT:
            o = _oku(d, sid)
            sistem, govde = _istemi_kur(o, gorev)
        r = model.cagir("sohbet", sistem, govde, dogrula_yanit, is_=is_, sema=_SOHBET_SEMA,
                        sahte_baglam={"kisi": _kisi_adi(o), "dil": d})
        with KILIT:
            o = _oku(d, sid)
            if o["bitti"]:
                return {"mesaj": None}
            m = {"no": len(o["mesajlar"]) + 1, "rol": "kisi", "metin": r["mesaj"], "t": _simdi(), "duzeltme": None, "duzeltme_durumu": None}
            o["mesajlar"].append(m)
            o["bekleyen_yanit"] = None
            if o["etkinlik"] == "yirmi" and r.get("gizli") and not o.get("gizli"):
                o["gizli"] = r["gizli"]
            _yaz(o)
            return {"mesaj": m}
    finally:
        with KILIT:
            try:
                o = _oku(d, sid)
            except ApiHatasi:
                o = None
            if o is not None and o.get("bekleyen_yanit") == is_.id:
                o["bekleyen_yanit"] = None
                _yaz(o)


def _duzelt_isi(is_, d, sid, no, metin, onceki=None):
    is_.asamaya_gec("sohbet_duzelt", etiket="Düzeltme bakılıyor")
    durum, dz = "hata", None
    try:
        sistem, govde = istem.doldur("sohbet_duzelt", dil_adi=akis_okuma._dil_adi(d),
                                     veri=istem.blok("mesaj", {"onceki": onceki, "metin": metin}))
        r = model.cagir("sohbet_duzelt", sistem, govde, lambda x: dogrula_duzelt(x, metin), is_=is_, sema=_DUZELT_SEMA,
                        sahte_baglam={"metin": metin})
        if r["gerekli"]:
            durum, dz = "var", {"duzeltilmis": r["duzeltilmis"], "neden": r["neden"]}
        else:
            durum = "yok"
        return {"no": no, "duzeltme": dz, "duzeltme_durumu": durum}
    finally:
        with KILIT:
            try:
                o = _oku(d, sid)
                m = _mesaj_bul(o, no)
                m["duzeltme"], m["duzeltme_durumu"] = dz, durum
                _yaz(o)
            except ApiHatasi:
                pass


def _yanit_kuyrukla(o, gorev):
    n = len(o["mesajlar"])
    # K14-A: yanıt kendi şeridinde; kelime dokunuşu (anlik) sohbet yanıtının arkasında beklemez
    is_ = isler.Is("sohbet", "sohbet", {"dil": o["dil"], "sohbet_id": o["id"]},
                   lambda i: _yanit_isi(i, o["dil"], o["id"], gorev), oncelik=0, anahtar=f"sohbet|{o['id']}|yanit|{n}")
    is_ = isler.calistirici().ekle(is_)
    o["bekleyen_yanit"] = is_.id
    return is_


# ---------- uçlar ----------

def _kisi_ve_sahne(g, d):
    etkinlik = girdi.secim(g, "etkinlik", {e["id"] for e in ETKINLIKLER})
    kisi_id = g.get("kisi")
    ozel = g.get("kisi_ozel")
    kisi = None
    if ozel is not None:
        if not isinstance(ozel, dict):
            girdi.gecersiz("'kisi_ozel' nesne olmalı")
        kisi = {"id": "ozel", "ad": girdi.metin(ozel, "ad", 40), "tanim": girdi.metin(ozel, "tanim", 240)}
    elif kisi_id is not None:
        kisi = next((k for k in kisiler_dil(d) if k["id"] == kisi_id), None)
        if kisi is None:
            girdi.gecersiz("bu dil için böyle bir kişi yok")
        kisi = dict(kisi)
    sahne = None
    if etkinlik == "rol":
        sid_, sozel = g.get("sahne"), g.get("sahne_ozel")
        if sozel not in (None, ""):
            sahne = {"id": "ozel", "ad": "Kendi sahnen", "karakter": "Karşı taraf", "tanim": girdi.metin(g, "sahne_ozel", 240)}
        elif sid_ is not None:
            s = next((x for x in SAHNELER if x["id"] == sid_), None)
            if s is None:
                girdi.gecersiz("böyle bir sahne yok")
            sahne = dict(s)
        else:
            girdi.gecersiz("Rol oyunu için bir sahne seç ya da kendi sahneni yaz.")
        if kisi is None:
            kisi = {"id": "sahne", "ad": sahne["karakter"], "tanim": ""}
    elif kisi is None:
        girdi.gecersiz("Bir kişi seç ya da kendi kişini tarif et.")
    return etkinlik, kisi, sahne


def baslat(g):
    d = girdi.dil(g)
    etkinlik, kisi, sahne = _kisi_ve_sahne(g, d)
    tempo = girdi.tamsayi(g, "tempo", 0, 2, zorunlu=False, varsayilan=VARSAYILAN_TEMPO)
    yeni = _yeni_kelimeler(g)
    if yeni is not None:
        tempo = 0  # seçilen kelimeler dışında bant dışı kelime girmez
    girdi.model_gerekli()
    p = arac.json_al("olc.py", "plan", "--dil", d, "--anki-yok")
    blok = p.get("kelime_blogu") or {}
    secilen = {k["lemma"] for k in yeni or []}
    sid = f"sohbet-{d}-{datetime.now().strftime('%Y%m%d-%H%M%S')}-{uuid4().hex[:4]}"
    o = {"surum": 1, "id": sid, "dil": d, "olusturma": _simdi(), "etkinlik": etkinlik, "kisi": kisi, "sahne": sahne, "tempo": tempo,
         "plan": {"bant": blok.get("ogrenci_bandi") or p.get("seviye"), "kelime_tahmini": blok.get("kelime_tahmini"),
                  "kullanma": [L for L in (blok.get("kullanma") or []) if L not in secilen][:80],
                  "tekrar_kelimeleri": p.get("tekrar_kelimeleri") or [], "ilgi_alanlari": p.get("ilgi_alanlari") or []},
         "mesajlar": [], "sozluk": {}, "ceviri": {}, "bakilanlar": {}, "bekleyen_yanit": None, "bitti": False, "ozet": None}
    if yeni is not None:
        o["plan"]["yeni_kelimeler"] = yeni
    with KILIT:
        _yanit_kuyrukla(o, "ac")
        _yaz(o)
        _buda(d)
    return 202, {"sohbet_id": sid, "is_id": o["bekleyen_yanit"]}


def yaz(g):
    d = girdi.dil(g)
    sid = _sohbet_id(g, d)
    metin = girdi.metin(g, "metin", 600)
    girdi.model_gerekli()
    with KILIT:
        o = _oku(d, sid)
        if o["bitti"]:
            raise ApiHatasi(409, "bitti", "Bu sohbet bitti.")
        bek = _bekleyen(o)
        if bek:
            raise ApiHatasi(409, "mesgul", "Kişi hâlâ yazıyor; yanıtı bekle.", {"is_id": bek})
        if len(o["mesajlar"]) >= EN_COK_MESAJ:
            raise ApiHatasi(409, "uzun", "Bu sohbet çok uzadı; bitirip yenisini başlatabilirsin.")
        no = len(o["mesajlar"]) + 1
        # düzeltici bağlamı: kişinin son mesajı (öğrencinin cümlesi neye cevap, anlamı ondan anlaşılır)
        onceki = next((m["metin"] for m in reversed(o["mesajlar"]) if m.get("rol") == "kisi"), None)
        o["mesajlar"].append({"no": no, "rol": "ben", "metin": metin, "t": _simdi(), "duzeltme": None, "duzeltme_durumu": "bekliyor"})
        yanit = _yanit_kuyrukla(o, "yanit")
        dz = isler.Is("sohbet_duzelt", "anlik", {"dil": d, "sohbet_id": sid, "mesaj_no": no},
                      lambda i: _duzelt_isi(i, d, sid, no, metin, onceki), oncelik=1, anahtar=f"sohbet|{sid}|duzelt|{no}")
        dz = isler.calistirici().ekle(dz)
        o.setdefault("duzelt_isleri", {})[str(no)] = dz.id
        _yaz(o)
    return 202, {"mesaj_no": no, "is_id": yanit.id, "duzelt_is_id": dz.id}


def tekrar(g):
    """Yanıt gelmediyse (hata, iptal) yeniden dener; kişi hiç yazmadıysa sohbeti açtırır."""
    d = girdi.dil(g)
    sid = _sohbet_id(g, d)
    girdi.model_gerekli()
    with KILIT:
        o = _oku(d, sid)
        if o["bitti"]:
            raise ApiHatasi(409, "bitti", "Bu sohbet bitti.")
        bek = _bekleyen(o)
        if bek:
            return 202, {"is_id": bek}
        if o["mesajlar"] and o["mesajlar"][-1]["rol"] != "ben":
            girdi.gecersiz("Bekleyen bir yanıt yok.")
        is_ = _yanit_kuyrukla(o, "yanit" if o["mesajlar"] else "ac")
        _yaz(o)
    return 202, {"is_id": is_.id}


def _partner_cumlesi(g, d):
    sid = _sohbet_id(g, d)
    yuzey = girdi.metin(g, "yuzey", 64)
    with KILIT:
        o = _oku(d, sid)
        m = _mesaj_bul(o, g.get("mesaj_no"))
    if m["rol"] != "kisi":
        girdi.gecersiz("Yalnız kişinin mesajındaki kelimelere dokunulur.")
    bulunan = cumle_bul(m["metin"], yuzey)
    if bulunan is None:
        girdi.gecersiz("Bu kelime bu mesajda yok.")
    return o, m, yuzey, bulunan[0], bulunan[1]


def _bakis(d, sid, yuzey, cumle, no, s):
    """Sözlük bilindikten sonra: bakışı bir kez yaz, güncel durumu ver."""
    cikti = {"lemma": None, "yuzey": yuzey, "cumle": cumle, "ad": bool(s.get("ozel_ad")), "sozluk": s, "yazildi": False,
             "kayit": None, "durum": None}
    if s.get("ozel_ad"):
        return cikti
    lemma = (s.get("lemma") or yuzey).lower()
    cikti["lemma"] = lemma
    with KILIT:
        o = _oku(d, sid)
        if lemma not in o["bakilanlar"]:
            olay = [{"olay": "bakildi", "lemma": lemma, "yuzey": yuzey, "cumle": cumle, "kaynak": "sohbet"}]
            r = arac.json_al("kayit.py", "kelime", "--dil", d, "--json", "-", girdi=json.dumps(olay, ensure_ascii=False), yazar=True)
            oge = (r.get("yazilan") or [{}])[0]
            cikti["kayit"] = {k: oge.get(k) for k in ("durum", "onceki_bakis", "kayitli_mi")}
            cikti["yazildi"] = True
            o["bakilanlar"][lemma] = {"yuzey": yuzey, "cumle": cumle, "mesaj_no": no, "anlam": s.get("bu_cumlede") or None}
            _yaz(o)
            girdi.ozet_sil()
    dur = arac.json_al("kayit.py", "durumlar", "--dil", d, "--lemma", lemma, "--anki-yok")
    cikti["durum"] = (dur.get("kelimeler") or {}).get(lemma)
    return cikti


def _sozluk_isi(is_, d, sid, anahtar, no, yuzey, cumle):
    is_.asamaya_gec("sozluk", etiket="Sözlük")
    with KILIT:
        plan = _oku(d, sid)["plan"]
    sistem, govde = istem.doldur("sozluk", dil_adi=akis_okuma._dil_adi(d), gramer_seviyesi="belirsiz",
                                 kelime_bandi=akis_okuma.kelime_bandi_metni(plan.get("bant"), plan.get("kelime_tahmini")),
                                 veri=istem.blok("kelime", {"lemma": yuzey.lower(), "yuzey": yuzey, "cumle": cumle}))
    s = model.cagir("sozluk", sistem, govde, dogrula.sozluk, is_=is_, sema=akis_okuma._SOZLUK_SEMA,
                    sahte_baglam={"lemma": yuzey.lower(), "yuzey": yuzey, "cumle": cumle})
    with KILIT:
        o = _oku(d, sid)
        o["sozluk"][anahtar] = s
        _yaz(o)
    return _bakis(d, sid, yuzey, cumle, no, s)


def bak(g):
    d = girdi.dil(g)
    o, m, yuzey, _, cumle = _partner_cumlesi(g, d)
    anahtar = f"m{m['no']}|{yuzey.lower()}"
    s = o["sozluk"].get(anahtar)
    if s:
        c = _bakis(d, o["id"], yuzey, cumle, m["no"], s)
        c["is_id"] = None
        return c
    if not yol.AYAR.model_var:
        return {"lemma": None, "yuzey": yuzey, "cumle": cumle, "ad": False, "sozluk": None, "yazildi": False, "kayit": None,
                "durum": None, "is_id": None, "model_yok": True}
    is_ = isler.Is("sohbet_sozluk", "anlik", {"dil": d, "sohbet_id": o["id"], "mesaj_no": m["no"], "yuzey": yuzey},
                   lambda i: _sozluk_isi(i, d, o["id"], anahtar, m["no"], yuzey, cumle), oncelik=0,
                   anahtar=f"sohbet|{o['id']}|sozluk|{anahtar}")
    return {"lemma": None, "yuzey": yuzey, "cumle": cumle, "ad": False, "sozluk": None, "yazildi": False, "kayit": None,
            "durum": None, "is_id": isler.calistirici().ekle(is_).id}


def _ceviri_isi(is_, d, sid, anahtar, metin, cumle, onceki, sonraki):
    is_.asamaya_gec("ceviri", etiket="Çeviri")
    sistem, govde = istem.doldur("cumle_ceviri", dil_adi=akis_okuma._dil_adi(d),
                                 veri=istem.blok("cumle", {"cumle": cumle, "onceki_cumle": onceki, "sonraki_cumle": sonraki}))
    r = model.cagir("cumle_ceviri", sistem, govde, lambda x: dogrula.cumle(x, "ceviri", cumle), is_=is_,
                    sema=akis_okuma._CUMLE_SEMA["ceviri"], sahte_baglam={"cumle": cumle})
    with KILIT:
        o = _oku(d, sid)
        o["ceviri"][anahtar] = r["ceviri"]
        _yaz(o)
    return {"cumle": cumle, "ceviri": r["ceviri"]}


def ceviri(g):
    d = girdi.dil(g)
    o, m, yuzey, i, cumle = _partner_cumlesi(g, d)
    anahtar = f"m{m['no']}|c{i}"
    var = o["ceviri"].get(anahtar)
    if var:
        return {"cumle": cumle, "ceviri": var, "is_id": None}
    girdi.model_gerekli()
    liste = cumleler(m["metin"])
    is_ = isler.Is("sohbet_ceviri", "anlik", {"dil": d, "sohbet_id": o["id"], "mesaj_no": m["no"]},
                   lambda j: _ceviri_isi(j, d, o["id"], anahtar, m["metin"], cumle, liste[i - 1] if i > 0 else None,
                                         liste[i + 1] if i + 1 < len(liste) else None), oncelik=0,
                   anahtar=f"sohbet|{o['id']}|ceviri|{anahtar}")
    return {"cumle": cumle, "ceviri": None, "is_id": isler.calistirici().ekle(is_).id}


def bitir(g):
    d = girdi.dil(g)
    sid = _sohbet_id(g, d)
    with KILIT:
        o = _oku(d, sid)
        if o["bitti"]:
            return {"ozet": _guncel_ozet(o), "zaten_bitti": True}
        dur = _durumlar(d)
        ben = [m for m in o["mesajlar"] if m["rol"] == "ben"]
        duzeltmeler = [{"yazdigin": m["metin"], **m["duzeltme"]} for m in ben if m.get("duzeltme")]
        baktiklarin = [{"lemma": L, "yuzey": v["yuzey"], "cumle": v["cumle"], "durum": (dur.get(L) or {}).get("durum"),
                        "anlam_onerisi": v.get("anlam")} for L, v in sorted(o["bakilanlar"].items(), key=lambda x: x[1]["mesaj_no"])]
        ozet = {"kisi": o["kisi"]["ad"], "etkinlik": o["etkinlik"], "sahne": (o["sahne"] or {}).get("ad"),
                "mesaj_sayisi": len(ben), "baktiklarin": baktiklarin, "duzeltme_sayisi": len(duzeltmeler),
                "duzeltmeler": duzeltmeler[:5], "kelime_listesi": kelime_listesi(o, dur)}
        o["bitti"], o["ozet"] = True, ozet
        _yaz(o)
        iptal = o.get("bekleyen_yanit")
    if iptal:
        isler.calistirici().iptal(iptal)
    return {"ozet": ozet, "zaten_bitti": False}


GET_UCLAR = {
    "/api/sohbet": sohbet_al,
    "/api/sohbet/secenek": secenek,
}
POST_UCLAR = {
    "/api/sohbet/baslat": baslat,
    "/api/sohbet/yaz": yaz,
    "/api/sohbet/tekrar": tekrar,
    "/api/sohbet/bak": bak,
    "/api/sohbet/ceviri": ceviri,
    "/api/sohbet/bitir": bitir,
}
