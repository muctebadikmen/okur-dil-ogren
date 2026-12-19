"""Kendi metni ve hazırlık (okur-metin skill'i, UI v2 planı U11).

- `POST /api/metin/hazirla`: yapıştırılan metin (40 kelime - 200.000 karakter) `uzun` şeritte iş olur:
  metin `$OKUR_CACHE/arayuz/metin/<dil>-<zaman>.txt`'ye yazılır, `olc.py metin` parçalar, ilk parça için
  dil verisi (`akis_hikaye._etiket`) eklenir, `olc.py olc --son-tur` ölçer (çıkış 4: bant ekle, yeniden ölç),
  `kayit.py hikaye-kabul` kaydeder. Kendi metninde kontrolcü ve revize yok; kapsama yalnız araç sayımıdır.
- `POST /api/metin/sonraki`: aynı metnin bir sonraki parçası (parça zaten kabul edildiyse iş açmaz).
- `POST /api/metin/hazirlik`: kısa açıklama ve/veya örnek metin; hiçbir hikâye yazmaz, `veri/`'ye hiçbir şey
  yazmaz. Örnek varsa ölçülür (kabul edilmez), `bilinmeyen_lemmalar`'dan en çok 30 aday ve anlamları (`sozluk_toplu`)
  döner; yalnız açıklama varsa `hazirlik_oneri` 15-20 kelime önerir. Kelimeleri kuyruğa almak ön yüzün işidir
  (`/api/kelime/olay`, kaynak `hazirlik`).

Ham metin yalnız `$OKUR_CACHE/arayuz/metin/` altında durur; hazırlık örneği iş biter bitmez silinir.
Parçalar `metin/<kimlik>/parca-<n>.json` olarak saklanır (`olc.py metin` her çağrıda aynı adlara yazdığı için
araç çıktısı hemen buraya taşınır) ve `indeks.json` hangi parçanın hangi hikâye olduğunu tutar.
"""
from __future__ import annotations

import json
import shutil
import threading
import time
import unicodedata
from datetime import datetime
from pathlib import Path

from . import akis_hikaye, akis_okuma, akis_olcum, arac, dogrula, girdi, isler, istem, model, yol
from .arac import ApiHatasi
from .dogrula import Gecersiz
from .isler import IsHatasi

MIN_KELIME = 40
EN_COK_KARAKTER = 200_000
BASLIK_EN_COK = 120
ACIKLAMA_EN_COK = 300
ADAY_EN_COK = 30
ONERI_ALT, ONERI_UST = 15, 20
ZOR_UYUM = ("Zorlayıcı", "Çok zor")  # ortak.uyum_etiketi: kapsama < 92 ("Destekli" altı)
UZAK_FARK = 1  # bandı öğrenci bandından bundan fazla yüksek olan aday "şimdilik bekleyen"
DURUM_ENGELLI = {"ogreneceklerde", "ogreniyor", "tanidik", "kalici", "zayiflayan", "biliyorsun", "karta_bekliyor"}
ADIMLAR_METIN = [("parcala", "Metin parçalanıyor"), ("olc", "Kapsama ölçülüyor"), ("etiket", "Kelime sıklıkları"),
                 ("kabul", "Kaydediliyor")]
ADIMLAR_HAZIRLIK = [("hazirlik", "Kelimeler seçiliyor")]
# `olc.py metin` her çağrıda `<önbellek>/metin-<dil>-<n>.json` yazar; iki iş aynı anda bu adlara dokunmasın.
_ARAC_KILIDI = threading.Lock()

_ONERI_SEMA = {"type": "object", "required": ["kelimeler"], "properties": {"kelimeler": {"type": "array", "items": {
    "type": "object", "required": ["lemma", "anlam", "ornek", "ornek_tr"], "properties": {
        "lemma": {"type": "string"}, "anlam": {"type": "string"}, "ornek": {"type": "string"}, "ornek_tr": {"type": "string"},
        "bant": {"type": "string"}}}}}}
_ONERI_SINIR = {"lemma": 40, "anlam": 60, "ornek": 140, "ornek_tr": 140}
ONERI_ORNEK_KELIME = 14


# ---------- saf yardımcılar ----------

def kelime_say(metin: str) -> int:
    return len(yol.sabitler()["KELIME_RE"].findall(metin))


def dil_uygun(metin: str, d: str) -> bool:
    """Latin yazılı dillerde yazı denetimi yapılmaz (dil ayrımı güvenilmez); Kiril/Hangul/Kana/Arap yazılı hedef dilde
    harflerin en az yarısı o yazıdan olmalı."""
    onekler = akis_olcum.YAZI_ONEKLERI.get(d)
    if not onekler:
        return True
    harfler = [c for c in metin if c.isalpha()]
    if not harfler:
        return False
    uyan = sum(1 for c in harfler if unicodedata.name(c, "").startswith(onekler))
    return uyan * 2 >= len(harfler)


def uzak_mi(bant, ogrenci) -> bool:
    sev = yol.sabitler()["SEVIYELER"]
    if bant not in sev or ogrenci not in sev:
        return False
    return sev.index(bant) - sev.index(ogrenci) > UZAK_FARK


def aday_sec(liste: list, en_cok: int = ADAY_EN_COK) -> list:
    """Sıklığa göre (çok geçen önce, eşitte alfabetik) en çok `en_cok` aday."""
    return sorted(liste, key=lambda a: (-(a.get("sayi") or 0), a["lemma"]))[:en_cok]


def _oku(p: Path):
    return json.loads(p.read_text(encoding="utf-8"))


def _zaman_kimligi(d: str) -> str:
    kok = yol.AYAR.arayuz / "metin"
    kok.mkdir(parents=True, exist_ok=True)
    taban = f"{d}-{datetime.now().strftime('%Y%m%d-%H%M%S')}"
    kimlik, n = taban, 1
    while (kok / f"{kimlik}.txt").exists() or (kok / kimlik).exists():
        n += 1
        kimlik = f"{taban}-{n}"
    return kimlik


def _kok() -> Path:
    return yol.AYAR.arayuz / "metin"


# ---------- girdi ----------

def _metin_al(g: dict, ad: str, d: str) -> str:
    x = girdi.metin(g, ad, EN_COK_KARAKTER)
    n = kelime_say(x)
    if n < MIN_KELIME:
        girdi.gecersiz(f"Metin en az {MIN_KELIME} kelime olmalı (şu an {n}).")
    if not dil_uygun(x, d):
        girdi.gecersiz("Bu metin seçili dilin yazısıyla yazılmış görünmüyor.")
    return x


# ---------- ölçüm (hazırla, sonraki ve hazırlık ortak) ----------

def _parcala(is_, d: str, metin: str, kimlik: str, baslik, yalniz_ilk: bool = False) -> list[Path]:
    """Metni araçla parçalara böler; çıktı dosyalarını bu işe ait klasöre taşır (araç adları ortaktır)."""
    is_.asamaya_gec("parcala")
    kok = _kok()
    kok.mkdir(parents=True, exist_ok=True)
    txt = kok / f"{kimlik}.txt"
    txt.write_text(metin, encoding="utf-8")
    args = ["metin", "--dil", d, "--dosya", txt] + (["--baslik", baslik] if baslik else [])
    hedef = kok / kimlik
    hedef.mkdir(parents=True, exist_ok=True)
    with _ARAC_KILIDI:
        kod, r, err = arac.calistir("olc.py", *args, zaman=60)
        if kod != 0 or not isinstance(r, dict) or not r.get("parcalar"):
            raise IsHatasi("metin", arac._temiz(err) or "Metin parçalanamadı.")
        yollar = []
        for i, kaynak in enumerate(r["parcalar"], 1):
            kaynak = Path(kaynak)
            if yalniz_ilk and i > 1:
                kaynak.unlink(missing_ok=True)
                continue
            yeni = hedef / f"parca-{i}.json"
            shutil.move(str(kaynak), str(yeni))
            yollar.append(yeni)
    return yollar


OLC_MESAJI = "Metindeki bazı kelimeler sınıflanamadı; tekrar deneyebilirsin."


def _olc(is_, p: Path) -> dict:
    """Skill adım 3-4: `olc --son-tur`; çıkış 4'te bandsız lemmalara bant ekle (en çok ETIKET_SINIRI), yeniden ölç."""
    etiket_say = 0
    while True:
        is_.asamaya_gec("olc")
        kod, r, err = arac.calistir("olc.py", "olc", "--taslak", p, "--son-tur", *arac.anki_bayragi(), zaman=120)
        if kod == 0:
            return _oku(p)["olcum"]
        if kod == 4:
            etiket_say += 1
            if etiket_say > akis_hikaye.ETIKET_SINIRI:
                raise IsHatasi("etiket", "Kelime sıklıkları belirlenemedi.", {"bandsiz": (r or {}).get("bandsiz") if isinstance(r, dict) else None})
            try:
                akis_hikaye._etiket(is_, p)
            except IsHatasi as e:
                if e.mesaj:
                    raise
                # mesajsız araç hatası genel "İş tamamlanamadı" olarak gösterilirdi; öğrenciye ne olduğu söylenir
                raise IsHatasi(e.kod, OLC_MESAJI, e.ayrinti) from e
            continue
        h = akis_hikaye._arac_hatasi(err)
        raise IsHatasi(h.kod, OLC_MESAJI, h.ayrinti)


def _kabul(is_, d: str, kimlik: str, i: int, n: int, p: Path) -> dict:
    kok = _kok() / kimlik
    # hikâye kimliği saniye çözünürlüklü: aynı saniyede ikinci kabul ilkinin dosyasını ezmesin
    hik = yol.AYAR.veri / d / "hikayeler"
    if hik.is_dir() and any(f.stat().st_mtime > time.time() - 1.2 for f in hik.glob(f"{d}-*.json")):
        time.sleep(1.2)
    with is_._kilit:
        is_.iptal_kontrol()
        is_.iptal_edilemez = True
    is_.asamaya_gec("kabul")
    kod, kabul, err = arac.calistir("kayit.py", "hikaye-kabul", "--taslak", p, yazar=True)
    if kod != 0 or not isinstance(kabul, dict):
        raise IsHatasi("kabul", "Metin kaydedilemedi.", {"stderr": arac._temiz(err)[:300]})
    is_.kabul_kaydet(kabul["id"], {"hikaye_id": kabul["id"], "parca": [i, n], "sonraki": i < n})  # sunucu şimdi kapanırsa iş "bitti" yüklenir
    girdi.ozet_sil()
    ind_yolu = kok / "indeks.json"
    ind = girdi.oku_json(ind_yolu, {"dil": d, "kimlik": kimlik, "parca_sayisi": n, "kabul": {}})
    ind.setdefault("kabul", {})[str(i)] = kabul["id"]
    isler.yaz_json(ind_yolu, ind)
    t = _oku(p)
    sonuc = {"hikaye_id": kabul["id"], "baslik": t.get("baslik"), "parca": [i, n], "sonraki": i < n,
             "kapsama": kabul.get("kapsama"), "uyum": kabul.get("uyum"), "zor": kabul.get("uyum") in ZOR_UYUM,
             "yeni_kelime_sayisi": kabul.get("yeni_kelime_sayisi")}
    is_.kabul_kaydet(kabul["id"], sonuc)
    try:
        akis_hikaye.on_yukleme(d, kabul["id"])
    except Exception:  # noqa: BLE001  ön yükleme okumayı bozmaz
        pass
    return sonuc


# ---------- uçlar: kendi metni ----------

def _ekle(is_: isler.Is):
    try:
        return isler.calistirici().ekle(is_)
    except isler.Mesgul as m:
        raise ApiHatasi(409, "mesgul", "Başka bir hazırlık sürüyor; bitince tekrar dene.", m.ayrinti)


def _hazirla_isi(is_, d: str, metin: str, baslik):
    kimlik = _zaman_kimligi(d)
    yollar = _parcala(is_, d, metin, kimlik, baslik)
    p = yollar[0]
    _olc(is_, p)
    ind = {"dil": d, "kimlik": kimlik, "parca_sayisi": len(yollar), "kabul": {}}
    isler.yaz_json(_kok() / kimlik / "indeks.json", ind)
    return _kabul(is_, d, kimlik, 1, len(yollar), p)


def hazirla(g):
    d = girdi.dil(g)
    metin = _metin_al(g, "metin", d)
    baslik = girdi.metin(g, "baslik", BASLIK_EN_COK, zorunlu=False)
    girdi.model_gerekli()
    is_ = isler.Is("metin", "uzun", {"dil": d, "baslik": baslik, "kelime": kelime_say(metin)},
                   lambda j: _hazirla_isi(j, d, metin, baslik), adimlar=ADIMLAR_METIN)
    return 202, {"is_id": _ekle(is_).id}


def _indeks_bul(d: str, hid: str):
    """(indeks yolu, indeks) ya da None: bu hikâye hangi metnin kaçıncı parçası."""
    for p in sorted(_kok().glob("*/indeks.json")):
        ind = girdi.oku_json(p, None)
        if isinstance(ind, dict) and ind.get("dil") == d and hid in (ind.get("kabul") or {}).values():
            return p, ind
    return None


def _sonraki_isi(is_, d: str, kimlik: str, i: int, n: int):
    p = _kok() / kimlik / f"parca-{i}.json"
    _olc(is_, p)
    return _kabul(is_, d, kimlik, i, n, p)


def sonraki(g):
    d = girdi.dil(g)
    hid = girdi.hikaye_id(g, d)
    h = girdi.hikaye_dosyasi(d, hid)
    if h.get("tur") != "kendi" or not h.get("parca"):
        raise ApiHatasi(409, "is_kurali", "Bu hikâye kendi metninden bir parça değil.")
    i, n = h["parca"]
    if i >= n:
        raise ApiHatasi(409, "son_parca", "Bu metnin son parçasındasın.")
    bulunan = _indeks_bul(d, hid)
    if bulunan is None:
        raise ApiHatasi(404, "yok", "Bu metnin sonraki parçası artık yok (ham metin önbellekten silinmiş). Metni yeniden yapıştırabilirsin.")
    ind_yolu, ind = bulunan
    kimlik, sonraki_no = ind["kimlik"], i + 1
    var = (ind.get("kabul") or {}).get(str(sonraki_no))
    if var and (yol.AYAR.veri / d / "hikayeler" / f"{var}.json").exists():
        return {"hikaye_id": var, "parca": [sonraki_no, n], "sonraki": sonraki_no < n}
    if not (ind_yolu.parent / f"parca-{sonraki_no}.json").exists():
        raise ApiHatasi(404, "yok", "Bu metnin sonraki parçası artık yok (önbellek silinmiş). Metni yeniden yapıştırabilirsin.")
    girdi.model_gerekli()
    is_ = isler.Is("metin", "uzun", {"dil": d, "hikaye_id": hid, "parca": sonraki_no}, lambda j: _sonraki_isi(j, d, kimlik, sonraki_no, n),
                   anahtar=f"metin|{kimlik}|{sonraki_no}", adimlar=[a for a in ADIMLAR_METIN if a[0] != "parcala"])
    return 202, {"is_id": _ekle(is_).id}


# ---------- uçlar: hazırlık ----------

def oneri_dogrula(o, d: str) -> list[dict]:
    """hazirlik_oneri çıktısı: 15-20 farklı kelime, her alan sınırlı, hedef dilin yazısıyla."""
    if not isinstance(o, dict) or not isinstance(o.get("kelimeler"), list):
        raise Gecersiz("'kelimeler' liste olmalı")
    liste = o["kelimeler"]
    if not ONERI_ALT <= len(liste) <= ONERI_UST:
        raise Gecersiz(f"{ONERI_ALT}-{ONERI_UST} kelime gerekli (şu an {len(liste)})")
    gorulen, cikti = set(), []
    for i, k in enumerate(liste, 1):
        if not isinstance(k, dict):
            raise Gecersiz(f"kelime {i} nesne olmalı")
        c = {}
        for alan, en_cok in _ONERI_SINIR.items():
            v = k.get(alan)
            if not isinstance(v, str) or not v.strip():
                raise Gecersiz(f"kelime {i}: '{alan}' boş olmayan metin olmalı")
            v = v.strip()
            if len(v) > en_cok:
                raise Gecersiz(f"kelime {i}: '{alan}' en çok {en_cok} karakter olmalı (şu an {len(v)})")
            c[alan] = dogrula._tr(v) if alan in ("anlam", "ornek_tr") else v  # Türkçe alanlarda uzun tire yok
        anahtar = c["lemma"].lower()
        if anahtar in gorulen:
            raise Gecersiz(f"'{c['lemma']}' birden çok kez geçiyor; kelimeler birbirinden farklı olmalı")
        gorulen.add(anahtar)
        if not akis_olcum.yazi_uygun(c["lemma"].replace("'", "").replace("-", ""), d) or not akis_olcum.yazi_uygun(c["ornek"], d):
            raise Gecersiz(f"kelime {i}: lemma ve örnek hedef dilin yazısıyla yazılmalı")
        if not dogrula.cumlede_mi(c["lemma"], c["ornek"]):
            raise Gecersiz(f"kelime {i}: örnek cümle '{c['lemma']}' kelimesini sözlük biçimiyle (ya da ilk 4 harfi aynı kalan çekimiyle) içermeli")
        if len(c["ornek"].split()) > ONERI_ORNEK_KELIME:
            raise Gecersiz(f"kelime {i}: örnek cümle en çok {ONERI_ORNEK_KELIME} kelime olmalı")
        bant = k.get("bant")
        if bant is not None and bant not in yol.BANTLAR - {"islev"}:
            raise Gecersiz(f"kelime {i}: 'bant' A0, A1, A2, B1, B2, C1 ya da C2 olmalı (şu an {str(bant)[:20]!r})")
        c["bant"] = bant
        cikti.append(c)
    return cikti


def _durumlar(d: str) -> dict:
    return arac.json_al("kayit.py", "durumlar", "--dil", d, "--anki-yok").get("kelimeler") or {}


def _ogrenci_bandi(d: str):
    o = girdi.ozet_al(d, False)
    return (o.get("seviye") or {}).get("kelime")


def _hazirlik_ornek(is_, d: str, ornek: str) -> dict:
    kimlik = "hazirlik-" + _zaman_kimligi(d)
    kok = _kok()
    txt = kok / f"{kimlik}.txt"
    gecici = kok / kimlik
    try:
        yollar = _parcala(is_, d, ornek, kimlik, None, yalniz_ilk=True)
        p = yollar[0]
        olcum = _olc(is_, p)
        t = _oku(p)
        cum = akis_hikaye._cumleler(t)
        dur = _durumlar(d)
        bant = (t.get("bantlar") or {})
        ogrenci = _ogrenci_bandi(d)
        adaylar = []
        for b in olcum.get("bilinmeyen_lemmalar") or []:
            if not str(b.get("sebep") or "").startswith("bant-") or ((dur.get(b["lemma"]) or {}).get("durum") in DURUM_ENGELLI):
                continue
            adaylar.append({"lemma": b["lemma"], "sayi": b.get("sayi") or 1, "bant": bant.get(b["lemma"]),
                            "yuzey": (b.get("bicimler") or [b["lemma"]])[0],
                            "cumle": cum.get((b.get("cumleler") or [None])[0]) or ""})
        adaylar = aday_sec(adaylar)
        anlamlar = {}
        if adaylar:
            veri = [{"lemma": a["lemma"], "yuzey": a["yuzey"], "cumle": a["cumle"]} for a in adaylar]
            sistem, govde = istem.doldur("sozluk_toplu", dil_adi=akis_hikaye._dil_adi(d), seviye=ogrenci or "", veri=istem.blok("kelimeler", veri))
            lemmalar = [a["lemma"] for a in adaylar]
            anlamlar = model.cagir("sozluk_toplu", sistem, govde, lambda o: dogrula.sozluk_toplu(o, lemmalar), is_=is_,
                                   sema=akis_okuma._SOZLUK_TOPLU_SEMA)
        yakin, uzak = [], []
        for a in adaylar:
            s = anlamlar.get(a["lemma"].lower())
            if s and s.get("ozel_ad"):
                continue
            c = {"lemma": a["lemma"], "anlam": (s or {}).get("bu_cumlede") or None, "cumle": a["cumle"], "bant": a["bant"], "sayi": a["sayi"],
                 "uzak": uzak_mi(a["bant"], ogrenci)}
            (uzak if c["uzak"] else yakin).append(c)
        return {"kaynak": "ornek", "kapsama": olcum.get("kapsama"), "uyum": olcum.get("uyum"), "kelime_sayisi": olcum.get("kelime_sayisi"),
                "yeni_kelime_sayisi": olcum.get("yeni_kelime_sayisi"), "adaylar": yakin, "bekleyenler": uzak}
    finally:  # ham metin saklanmaz
        txt.unlink(missing_ok=True)
        shutil.rmtree(gecici, ignore_errors=True)


def _hazirlik_aciklama(is_, d: str, aciklama: str) -> dict:
    is_.asamaya_gec("hazirlik")
    ogrenci = _ogrenci_bandi(d)
    sistem, govde = istem.doldur("hazirlik_oneri", dil_adi=akis_hikaye._dil_adi(d), kelime_bandi=ogrenci or "belirsiz",
                                 sayi_alt=ONERI_ALT, sayi_ust=ONERI_UST, aciklama=istem.blok("aciklama", aciklama))
    kel = model.cagir("hazirlik_oneri", sistem, govde, lambda o: oneri_dogrula(o, d), is_=is_, sema=_ONERI_SEMA)
    dur = _durumlar(d)
    tum = [{"lemma": k["lemma"], "anlam": k["anlam"], "cumle": k["ornek"], "cumle_tr": k["ornek_tr"], "bant": k.get("bant"), "sayi": None,
            "uzak": uzak_mi(k.get("bant"), ogrenci)} for k in kel if not (dur.get(k["lemma"].lower()) or {}).get("durum")]
    # öğrencinin bandından UZAK_FARK'tan fazla yüksek bantlılar "şimdilik bekleyen"; bandı bilinmeyen öneri aday kalır
    return {"kaynak": "aciklama", "kapsama": None, "uyum": None, "kelime_sayisi": None, "yeni_kelime_sayisi": None,
            "adaylar": [a for a in tum if not a["uzak"]], "bekleyenler": [a for a in tum if a["uzak"]]}


def hazirlik(g):
    d = girdi.dil(g)
    aciklama = girdi.metin(g, "aciklama", ACIKLAMA_EN_COK, zorunlu=False)
    ornek = girdi.metin(g, "ornek", EN_COK_KARAKTER, zorunlu=False)
    if not aciklama and not ornek:
        girdi.gecersiz("Kısa bir açıklama ya da örnek bir metin gerekli.")
    if ornek:
        n = kelime_say(ornek)
        if n < MIN_KELIME:
            girdi.gecersiz(f"Örnek metin en az {MIN_KELIME} kelime olmalı (şu an {n}).")
        if not dil_uygun(ornek, d):
            girdi.gecersiz("Bu metin seçili dilin yazısıyla yazılmış görünmüyor.")
    girdi.model_gerekli()
    fn = (lambda j: _hazirlik_ornek(j, d, ornek)) if ornek else (lambda j: _hazirlik_aciklama(j, d, aciklama))
    adimlar = ADIMLAR_METIN[:3] if ornek else ADIMLAR_HAZIRLIK
    is_ = isler.Is("hazirlik", "kisa", {"dil": d, "kaynak": "ornek" if ornek else "aciklama"}, fn, oncelik=2, adimlar=adimlar)
    return 202, {"is_id": isler.calistirici().ekle(is_).id}


GET_UCLAR = {}
POST_UCLAR = {
    "/api/metin/hazirla": hazirla,
    "/api/metin/sonraki": sonraki,
    "/api/metin/hazirlik": hazirlik,
}
