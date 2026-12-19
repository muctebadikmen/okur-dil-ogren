"""Okuma oturumu, bakış kaydı, sözlük önbelleği, cümle yardımı, bitiş (docs/arayuz-plani.md §3.7, §3.8).

Okuma oturumu ($arayuz/okuma/<hikaye_id>.json) arayüzün kendi notudur: bakılan lemmalar (aynı
hikâyede aynı lemma ikinci kez yazılmasın diye), Anlamadım işaretleri, bitiş sonucu. Kayıtlar
yine yalnız kayit.py ile yazılır. Cümle yardımları kayıt yazmaz.
"""
from __future__ import annotations

import hashlib
import json
import threading
import time
from datetime import datetime

from . import arac, dogrula, girdi, isler, istem, model, yol
from .arac import ApiHatasi

MODLAR = {"ipucu", "ceviri", "sade", "cozumle", "anlamadim"}
OTURUM_KILIDI = threading.RLock()
_ONBELLEK_KILIDI = threading.Lock()
_SOZLUK_SEMA = {"type": "object", "required": ["lemma", "bu_cumlede"], "properties": {
    "lemma": {"type": "string"}, "tur": {"type": "string"}, "bu_cumlede": {"type": "string"},
    "diger_anlamlar": {"type": "array", "items": {"type": "string"}}, "not": {"type": "string"},
    "ozel_ad": {"type": "boolean"}, "emin": {"type": "boolean"}}}
_SOZLUK_TOPLU_SEMA = {"type": "object", "required": ["sozluk"], "properties": {"sozluk": {"type": "array", "items": _SOZLUK_SEMA}}}
_CUMLE_SEMA = {
    "ipucu": {"type": "object", "required": ["kelimeler"], "properties": {"kelimeler": {"type": "array", "items": {"type": "object"}}}},
    "ceviri": {"type": "object", "required": ["ceviri"], "properties": {"ceviri": {"type": "string"}}},
    "sade": {"type": "object", "required": ["sade"], "properties": {"sade": {"type": "string"}}},
    "cozumle": {"type": "object", "required": ["parcalar"], "properties": {"parcalar": {"type": "array", "items": {"type": "object"}},
                                                                            "turkce_sirasi": {"type": "string"}, "not": {"type": "string"}}},
    "anlamadim": {"type": "object", "required": ["zorluk_turu", "aciklama"], "properties": {
        "zorluk_turu": {"type": "string"}, "aciklama": {"type": "string"}, "ceviri": {"type": "string"},
        "deftere_ekle": {"type": "array", "items": {"type": "object"}}}},
}


# ---------- dosyalar ----------

def _oturum_yolu(hid):
    return yol.AYAR.arayuz / "okuma" / f"{hid}.json"


def _bos_oturum():
    return {"bakilanlar": [], "anlamadim": [], "bitti": False, "bitis": None, "ayrinti": {}, "baktiklarin": None}


def oturum(hid) -> dict:
    o = girdi.oku_json(_oturum_yolu(hid), None) or _bos_oturum()
    for k, v in _bos_oturum().items():
        o.setdefault(k, v)
    return o


def _oturum_yaz(hid, o):
    isler.yaz_json(_oturum_yolu(hid), o)


def oturum_disari(o) -> dict:
    return {"bakilanlar": o["bakilanlar"], "anlamadim": o["anlamadim"], "bitti": o["bitti"], "bitis": o["bitis"],
            "baktiklarin": o.get("baktiklarin") or []}


def _onbellek_yolu(tur, d):
    return yol.AYAR.arayuz / f"{tur}-{d}.json"


def onbellek_al(tur, d, anahtar):
    return girdi.oku_json(_onbellek_yolu(tur, d), {}).get(anahtar)


def onbellek_yaz(tur, d, ogeler: dict):
    def fn(v):
        v.update(ogeler)
        return v
    with _ONBELLEK_KILIDI:
        girdi.guncelle_json(_onbellek_yolu(tur, d), fn, {})


def onbellek_hepsi(tur, d) -> dict:
    return girdi.oku_json(_onbellek_yolu(tur, d), {})


def sozluk_anahtarlari(d, hid) -> dict:
    """Bu hikâyenin sözlük önbelleği: {"<cumle_id>|<lemma>": anlam}. Başka hikâyenin anahtarı karışmaz."""
    on = hid + "|"
    return {k[len(on):]: v for k, v in onbellek_hepsi("sozluk", d).items() if k.startswith(on) and isinstance(v, dict)}


def bakilan_bayrak_kaldir(d, hid, lemma):
    """'Yanlışlıkla dokundum' (geri al bir bakışı iptal etti): oturumdan da düşer."""
    with OTURUM_KILIDI:
        o = oturum(hid)
        if lemma in o["bakilanlar"]:
            o["bakilanlar"].remove(lemma)
            o["ayrinti"].pop(lemma, None)
            _oturum_yaz(hid, o)


# ---------- hikâye metni ----------

_goster_kilit = threading.Lock()
_goster: dict = {}


def goster_json(d, hid, taze: bool = False) -> dict:
    """kayit.py goster --json (WP-A, A2). Metin kabulden sonra değişmez; bak/cümle için bellekte tutulur."""
    girdi.hikaye_dosyasi(d, hid)  # yoksa 404
    if not taze:
        with _goster_kilit:
            if (d, hid) in _goster:
                return _goster[(d, hid)]
    h = arac.json_al("kayit.py", "goster", "--dil", d, "--hikaye", hid, "--json")
    hd = girdi.hikaye_dosyasi(d, hid)  # istekte ağırlık verilen kurallar (GRAMER-AKIS); eski hikâyede tek `gramer_kural`
    gk = [k for k in (hd.get("gramer_kurallar") or []) if isinstance(k, str)]
    if not gk and isinstance(hd.get("gramer_kural"), str):
        gk = [hd["gramer_kural"]]
    if gk:
        kod, dur, _ = arac.calistir("gramer.py", "durum", "--dil", d, zaman=30)
        adlar = {k["id"]: k.get("ad") for k in (dur.get("kurallar") or [])} if kod == 0 and isinstance(dur, dict) else {}
        h["gramer_kurallar"] = [{"id": kid, "ad": adlar.get(kid) or kid} for kid in gk]
    with _goster_kilit:
        _goster[(d, hid)] = h
    return h


def _cumle_bul(h, cid):
    for p in h.get("paragraflar") or []:
        for i, s in enumerate(p):
            if s.get("id") == cid:
                return s, p, i
    raise ApiHatasi(404, "yok", "Cümle bulunamadı.", {"cumle_id": cid})


def _komsular(h, cid):
    duz = [s for p in h.get("paragraflar") or [] for s in p]
    i = next((n for n, s in enumerate(duz) if s.get("id") == cid), None)
    if i is None:
        return None, None
    return (duz[i - 1]["metin"] if i > 0 else None), (duz[i + 1]["metin"] if i + 1 < len(duz) else None)


# ---------- uçlar ----------

def _metin_lemmalari(h) -> set:
    return {(p.get("lemma") or p.get("m") or "").lower() for par in h.get("paragraflar") or [] for c in par
            for p in c.get("parcalar") or [] if p.get("k")}


def kayitlilar(h, durumlar: dict) -> dict:
    """Hikâyenin lemmalarından durumu olanlar: {lemma: {durum, anki_etiket}} (araç çıktısı, olduğu gibi)."""
    metin = _metin_lemmalari(h)
    return {L: {"durum": v.get("durum"), "anki_etiket": v.get("anki_etiket")} for L, v in durumlar.items()
            if L in metin and v.get("durum")}


def okuma_al(q):
    d = girdi.dil({"dil": (q.get("dil") or [""])[0]})
    hid = girdi.hikaye_id({"id": (q.get("id") or [""])[0]}, d, "id")
    h = goster_json(d, hid, taze=True)
    dur = arac.json_al("kayit.py", "durumlar", "--dil", d, "--anki-yok").get("kelimeler") or {}
    try:  # eksik anlamlar için ön yükleme (eski hikâyeler de hızlanır); okumayı asla engellemez
        from . import akis_hikaye
        akis_hikaye.on_yukleme(d, hid, h=h, durumlar=dur)
    except Exception:  # noqa: BLE001
        pass
    return {"hikaye": h, "oturum": oturum_disari(oturum(hid)), "kayitlilar": kayitlilar(h, dur)}


def sozluk_al(q):
    """Okuma ekranı açılınca: hikâyenin önbellekteki bütün anlamları (tarayıcı önbelleği bununla dolar)."""
    d = girdi.dil({"dil": (q.get("dil") or [""])[0]})
    hid = girdi.hikaye_id({"id": (q.get("id") or [""])[0]}, d, "id")
    girdi.hikaye_dosyasi(d, hid)  # yoksa 404
    return {"sozluk": sozluk_anahtarlari(d, hid)}


def _seviye(h):
    return h.get("seviye") or ""


def kelime_bandi_metni(bant, tahmin) -> str:
    """İstemlerdeki `$kelime_bandi`: öğrencinin kelime sıklık bandı ("B1 (≈2400 kelime)"). Hikâyenin gramer seviyesinden
    (`$gramer_seviyesi`) ayrıdır; model ikisini karıştırmasın (I16)."""
    if not bant:
        return "belirsiz"
    return f"{bant} (≈{tahmin} kelime)" if tahmin else str(bant)


_BANT_ONBELLEK: dict = {}
BANT_SURE = 60.0


def kelime_bandi(d) -> str:
    """Öğrencinin bugünkü kelime bandı (özetten, Anki'siz); 60 sn önbellekli, hata istemi bozmaz."""
    anahtar = (str(yol.AYAR.veri), d)
    with _ONBELLEK_KILIDI:
        k = _BANT_ONBELLEK.get(anahtar)
        if k and time.monotonic() - k[0] < BANT_SURE:
            return k[1]
    try:
        o = girdi.ozet_al(d, False) or {}
        t = o.get("kelime_tahmini")
        metin = kelime_bandi_metni((o.get("seviye") or {}).get("kelime"), t.get("deger") if isinstance(t, dict) else t)
    except Exception:  # noqa: BLE001
        metin = "belirsiz"
    with _ONBELLEK_KILIDI:
        _BANT_ONBELLEK[anahtar] = (time.monotonic(), metin)
    return metin


def bak(g):
    d = girdi.dil(g)
    hid = girdi.hikaye_id(g, d)
    cid = girdi.cumle_id(g)
    no = girdi.tamsayi(g, "no", 0, 5000)
    taze = girdi.mantik(g, "taze", False)
    kayit = girdi.mantik(g, "kayit", True)  # false: yalnız sözlük (bitişte "Anlamı bul"); olay ve oturum yazılmaz
    h = goster_json(d, hid)
    s, _, _ = _cumle_bul(h, cid)
    p = next((x for x in s.get("parcalar") or [] if isinstance(x, dict) and x.get("k") and x.get("no") == no), None)
    if p is None:
        girdi.gecersiz("Bu cümlede bu numarada kelime yok.")
    yuzey = p.get("m") or ""
    lemma = (p.get("lemma") or yuzey).lower()
    cumle = s.get("metin") or ""
    cikti = {"lemma": lemma, "yuzey": yuzey, "cumle": cumle, "ad": bool(p.get("ad")), "yazildi": False, "kayit": None,
             "durum": None, "sozluk": None, "is_id": None}
    if p.get("ad"):
        cikti["sozluk"] = {"lemma": yuzey, "tur": "özel ad", "bu_cumlede": "", "diger_anlamlar": [], "not": "",
                           "ozel_ad": True, "emin": True}
        return cikti
    # H37: sözlük kaynağı (hedef anlamı, önbellek, iş) bakış kaydından ve durum sorgusundan ÖNCE belirlenir; iş kuyruğa
    # araç süreçleri (kayit.py kelime, durumlar) çalışmadan girer, dokunuş onları beklemez.
    hedefler = {x.lower() for x in h.get("hedef_kelimeler") or []}
    ha = {k.lower(): v for k, v in (h.get("hedef_anlamlar") or {}).items()}
    anahtar = f"{hid}|{cid}|{lemma}"
    if lemma in hedefler and ha.get(lemma):
        cikti["sozluk"] = {"lemma": lemma, "tur": "", "bu_cumlede": ha[lemma], "diger_anlamlar": [], "not": "",
                           "ozel_ad": False, "emin": True}
    else:
        if not taze:
            sz = onbellek_al("sozluk", d, anahtar)
            if sz:
                cikti["sozluk"] = sz
            else:
                baska = _baska_cumleden(d, hid, lemma)
                if baska:  # aynı hikâyede aynı lemma, başka cümleden: anında, "yaklaşık"
                    cikti["sozluk"] = baska
                    cikti["yaklasik"] = True
        if cikti["sozluk"] is None:
            if yol.AYAR.model_var:
                # dokunuş ön yüklemenin (onyukleme şeridi) arkasında beklemez: anlik şeridi, öncelik 0
                is_ = isler.Is("sozluk", "anlik", {"dil": d, "hikaye_id": hid, "cumle_id": cid, "lemma": lemma, **({"taze": True} if taze else {})},
                               lambda i: _sozluk_isi(i, d, anahtar, lemma, yuzey, cumle, _seviye(h)), oncelik=0,
                               anahtar=f"sozluk|{d}|{anahtar}" + ("|taze" if taze else ""))
                cikti["is_id"] = isler.calistirici().ekle(is_).id
            else:
                cikti["model_yok"] = True
    with OTURUM_KILIDI:
        o = oturum(hid)
        if kayit and lemma not in o["bakilanlar"]:
            olay = [{"olay": "bakildi", "lemma": lemma, "yuzey": yuzey, "cumle": cumle, "kaynak": "hikaye", "kaynak_id": hid}]
            r = arac.json_al("kayit.py", "kelime", "--dil", d, "--json", "-", girdi=json.dumps(olay, ensure_ascii=False), yazar=True)
            oge = (r.get("yazilan") or [{}])[0]
            cikti["kayit"] = {k: oge.get(k) for k in ("durum", "onceki_bakis", "kayitli_mi")}
            cikti["yazildi"] = True
            o["bakilanlar"].append(lemma)
            o["ayrinti"][lemma] = {"yuzey": yuzey, "cumle_id": cid, "cumle": cumle}
            _oturum_yaz(hid, o)
            girdi.ozet_sil()
    dur = arac.json_al("kayit.py", "durumlar", "--dil", d, "--lemma", lemma, "--anki-yok")
    cikti["durum"] = (dur.get("kelimeler") or {}).get(lemma)
    return cikti


def _baska_cumleden(d, hid, lemma):
    on, son = hid + "|", "|" + lemma
    for k, v in onbellek_hepsi("sozluk", d).items():
        if k.startswith(on) and k.endswith(son) and isinstance(v, dict) and v:
            return v
    return None


def _dil_adi(d):
    return yol.sabitler()["DILLER"][d][0]


def _sozluk_isi(is_, d, anahtar, lemma, yuzey, cumle, seviye):
    is_.asamaya_gec("sozluk", etiket="Sözlük")
    sistem, govde = istem.doldur("sozluk", dil_adi=_dil_adi(d), gramer_seviyesi=seviye or "belirsiz", kelime_bandi=kelime_bandi(d),
                                 veri=istem.blok("kelime", {"lemma": lemma, "yuzey": yuzey, "cumle": cumle}))
    s = model.cagir("sozluk", sistem, govde, lambda o: dogrula.sozluk(o, lemma), is_=is_, sema=_SOZLUK_SEMA,
                    sahte_baglam={"lemma": lemma, "yuzey": yuzey, "cumle": cumle})
    onbellek_yaz("sozluk", d, {anahtar: s})
    return s


_DENENEN: dict = {}  # ön yükleme anahtarı -> kaç kez istendi ama gelmedi (model yanıtta atladıysa sonsuza dek yeniden denenmez)
ON_YUKLEME_DENEME = 2


def on_yukleme_anahtari(hid, x) -> str:
    return f"{hid}|{x['cumle_id']}|{x['lemma']}"


def on_yukleme_eksikleri(d, hid, adaylar) -> list:
    onb = onbellek_hepsi("sozluk", d)
    with _ONBELLEK_KILIDI:
        return [x for x in adaylar if on_yukleme_anahtari(hid, x) not in onb
                and _DENENEN.get((d, on_yukleme_anahtari(hid, x)), 0) < ON_YUKLEME_DENEME]


def on_yukleme_isi(is_, d, hid, seviye, grup):
    is_.asamaya_gec("sozluk_on", etiket="Sözlük ön yükleme")
    eksik = [x for x in grup if not onbellek_al("sozluk", d, on_yukleme_anahtari(hid, x))]
    if not eksik:
        return {"tamam": True}
    with _ONBELLEK_KILIDI:
        for x in eksik:
            n = (d, on_yukleme_anahtari(hid, x))
            _DENENEN[n] = _DENENEN.get(n, 0) + 1
    sistem, govde = istem.doldur("sozluk_toplu", dil_adi=_dil_adi(d), seviye=seviye,
                                 veri=istem.blok("kelimeler", [{k: x[k] for k in ("lemma", "yuzey", "cumle")} for x in eksik]))
    lemmalar = [x["lemma"] for x in eksik]
    s = model.cagir("sozluk_toplu", sistem, govde, lambda o: dogrula.sozluk_toplu(o, lemmalar), is_=is_,
                    sema=_SOZLUK_TOPLU_SEMA, sahte_baglam={"lemma": lemmalar[0], "yuzey": eksik[0]["yuzey"], "cumle": eksik[0]["cumle"]})
    yaz = {on_yukleme_anahtari(hid, x): s[x["lemma"].lower()] for x in eksik if x["lemma"].lower() in s}
    if yaz:
        onbellek_yaz("sozluk", d, yaz)
    return {"tamam": True}


def cumle(g):
    d = girdi.dil(g)
    hid = girdi.hikaye_id(g, d)
    cid = girdi.cumle_id(g)
    mod = girdi.secim(g, "mod", MODLAR)
    h = goster_json(d, hid)
    s, _, _ = _cumle_bul(h, cid)
    anahtar = f"{hid}|{cid}|{mod}"
    v = onbellek_al("cumle", d, anahtar)
    if v:
        return {"sonuc": v}
    girdi.model_gerekli()
    # cümle yardımı kullanıcı beklerken istenir: ön yükleme (onyukleme şeridi) arkasında beklemez
    is_ = isler.Is("cumle", "anlik", {"dil": d, "hikaye_id": hid, "cumle_id": cid, "mod": mod},
                   lambda i: _cumle_isi(i, d, hid, cid, mod, s.get("metin") or "", h), oncelik=0 if mod != "anlamadim" else 1,
                   anahtar=f"cumle|{d}|{anahtar}")
    return 202, {"is_id": isler.calistirici().ekle(is_).id}


def _cumle_isi(is_, d, hid, cid, mod, metin, h):
    is_.asamaya_gec("cumle", etiket="Cümle yardımı")
    onceki, sonraki = _komsular(h, cid)
    veri = {"cumle": metin}
    if mod == "ipucu":
        olcum = girdi.hikaye_dosyasi(d, hid).get("olcum") or {}
        veri["bilinmeyenler"] = [{"lemma": b["lemma"], "bicimler": b.get("bicimler")} for b in olcum.get("bilinmeyen_lemmalar") or []
                                 if cid in (b.get("cumleler") or [])][:10]
        if not veri["bilinmeyenler"]:  # liste boşsa öğrencinin bu cümlede baktığı kelimeler
            ay = oturum(hid).get("ayrinti") or {}
            bakilan = [{"lemma": L, "yuzey": v.get("yuzey")} for L, v in ay.items() if isinstance(v, dict) and v.get("cumle_id") == cid][:6]
            if bakilan:
                veri["bakilan_kelimeler"] = bakilan
    if mod in ("ceviri", "anlamadim"):
        veri.update(onceki_cumle=onceki, sonraki_cumle=sonraki)
    tur = "anlamadim" if mod == "anlamadim" else f"cumle_{mod}"
    sistem, govde = istem.doldur(tur, dil_adi=_dil_adi(d), seviye=_seviye(h), gramer_seviyesi=_seviye(h) or "belirsiz",
                                 kelime_bandi=kelime_bandi(d), veri=istem.blok("cumle", veri))
    r = model.cagir(tur, sistem, govde, lambda o: dogrula.cumle(o, mod, metin), is_=is_, sema=_CUMLE_SEMA[mod],
                    sahte_baglam={"cumle": metin})
    onbellek_yaz("cumle", d, {f"{hid}|{cid}|{mod}": r})
    return r


def anlamadim(g):
    d = girdi.dil(g)
    hid = girdi.hikaye_id(g, d)
    cid = girdi.cumle_id(g)
    isaret = girdi.mantik(g, "isaret", True)
    _cumle_bul(goster_json(d, hid), cid)
    with OTURUM_KILIDI:
        o = oturum(hid)
        if isaret and cid not in o["anlamadim"]:
            o["anlamadim"].append(cid)
        if not isaret and cid in o["anlamadim"]:
            o["anlamadim"].remove(cid)
        _oturum_yaz(hid, o)
        return {"anlamadim": list(o["anlamadim"])}


BITIS_GRUP = 10  # bitiş listesinin eksik anlamları 10'luk ön yükleme işleriyle (kisa şerit) gelir


def _onbellek_onerisi(sozluk: dict, hid, cid, lemma):
    sz = sozluk.get(f"{hid}|{cid}|{lemma}") if cid else None
    if not isinstance(sz, dict):
        sz = next((v for k, v in sozluk.items() if k.startswith(hid + "|") and k.endswith("|" + lemma)
                   and isinstance(v, dict) and v), None)
    return (sz or {}).get("bu_cumlede") or None


def _bitis_seviyesi(d, hid):
    try:
        return girdi.hikaye_dosyasi(d, hid).get("seviye") or ""
    except ApiHatasi:
        return ""


def bitis_anlam_isleri(d, hid, liste, seviye) -> list:
    """Bitiş listesinde anlamı (`anlam`) ve önbellek önerisi olmayan satırlar için `sozluk_on` işleri ([is_id]).
    Sonuç hikâyenin sözlük önbelleğine yazılır; istemci iş bitince `GET /api/okuma/sozluk` ile `<cumle_id>|<lemma>` okur.
    Önbellekte olan ya da iki kez istenip gelmeyen lemma yeniden istenmez; model yoksa iş kurulmaz."""
    if not yol.AYAR.model_var or not liste:
        return []
    sozluk = onbellek_hepsi("sozluk", d)
    eksik = [{"lemma": x["lemma"], "yuzey": x.get("yuzey") or x["lemma"], "cumle_id": x["cumle_id"], "cumle": x.get("cumle") or ""}
             for x in liste if not x.get("anlam") and x.get("cumle_id")
             and not _onbellek_onerisi(sozluk, hid, x["cumle_id"], x["lemma"])]
    eksik = on_yukleme_eksikleri(d, hid, eksik)
    idler = []
    for i in range(0, len(eksik), BITIS_GRUP):
        grup = eksik[i:i + BITIS_GRUP]
        imza = hashlib.sha1("+".join(on_yukleme_anahtari(hid, x) for x in grup).encode("utf-8")).hexdigest()[:12]
        is_ = isler.Is("sozluk_on", "kisa", {"dil": d, "hikaye_id": hid, "adet": len(grup), "bitis": True},
                       lambda j, grup=grup: on_yukleme_isi(j, d, hid, seviye, grup), oncelik=5,
                       anahtar=f"sozluk_on|{d}|{hid}|{imza}")
        idler.append(isler.calistirici().ekle(is_).id)
    return idler


def bitir(g):
    d = girdi.dil(g)
    hid = girdi.hikaye_id(g, d)
    nasildi = g.get("nasildi")
    if nasildi not in (None, "kolay", "tam", "zor"):
        girdi.gecersiz("'nasildi' kolay, tam, zor ya da null olmalı")
    girdi.hikaye_dosyasi(d, hid)
    basla = g.get("basla")
    if basla is not None:
        if not isinstance(basla, str) or len(basla) > 40:
            girdi.gecersiz("'basla' ISO zaman olmalı")
        try:
            datetime.fromisoformat(basla)
        except ValueError:
            girdi.gecersiz("'basla' ISO zaman olmalı")
    with OTURUM_KILIDI:
        o = oturum(hid)
        if o["bitti"]:
            # yeniden açılış: aynı liste (oturumdaki kayıt, bitis.bitis_listesi); yanıt şekli değişmez (anlam_isleri yok).
            # Sonradan gelen anlamlar GET /api/okuma/sozluk'ta (`<cumle_id>|<lemma>`).
            c = {"bitis": o["bitis"], "baktiklarin": o.get("baktiklarin") or [], "zaten_bitti": True}
            return c
        args = ["okuma-bitir", "--dil", d, "--hikaye", hid]
        if nasildi:
            args += ["--nasildi", nasildi]
        if o["anlamadim"]:
            args += ["--anlamadim", ",".join(o["anlamadim"])]
        if basla:
            args += ["--basla", basla]
        kod, bitis, err = arac.calistir("kayit.py", *args, *arac.anki_bayragi(), yazar=True, zaman=120)
        bitis = arac.beklenen((kod, bitis, err), izin=(0, 3))
        girdi.ozet_sil()
        dur = (arac.json_al("kayit.py", "durumlar", "--dil", d, "--anki-yok").get("kelimeler") or {})
        sozluk = girdi.oku_json(_onbellek_yolu("sozluk", d), {})
        bakt = []
        for L in bitis.get("bakilan") or []:
            ay = o["ayrinti"].get(L) or {}
            dd = dur.get(L)
            cumle_ = ay.get("cumle") or ((dd or {}).get("baglamlar") or [None])[0]
            sz = sozluk.get(f"{hid}|{ay.get('cumle_id')}|{L}") if ay else None
            if sz is None:
                sz = next((v for k, v in sozluk.items() if k.startswith(hid + "|") and k.endswith("|" + L)), None)
            bakt.append({"lemma": L, "yuzey": ay.get("yuzey") or L, "cumle": cumle_, "durum": (dd or {}).get("durum"),
                         "anlam_onerisi": (sz or {}).get("bu_cumlede") or None})
        # Anlamı olmayan adaylar: öneri hikâyenin sözlük önbelleğinden (tam anahtar, yoksa aynı hikâyedeki `*|lemma`).
        cumle_idleri = {c.get("metin"): c.get("id") for p_ in goster_json(d, hid).get("paragraflar") or [] for c in p_}
        for a in bitis.get("kart_adaylari") or []:
            if a.get("anlam"):
                continue
            sz = sozluk.get(f"{hid}|{cumle_idleri.get(a.get('cumle'))}|{a['lemma']}")
            if sz is None:
                sz = next((v for k, v in sozluk.items() if k.startswith(hid + "|") and k.endswith("|" + a["lemma"])), None)
            a["anlam_onerisi"] = (sz or {}).get("bu_cumlede") or None
        # K9-A: tek bitiş listesi; her satıra sözlük önbelleğinden öneri (tam anahtar, yoksa aynı hikâyede `*|lemma`)
        for x in bitis.get("bitis_listesi") or []:
            x["anlam_onerisi"] = _onbellek_onerisi(sozluk, hid, x.get("cumle_id"), x["lemma"])
        o.update(bitti=True, bitis=bitis, baktiklarin=bakt)
        _oturum_yaz(hid, o)
    c = {"bitis": bitis, "baktiklarin": bakt, "zaten_bitti": False,
         "anlam_isleri": bitis_anlam_isleri(d, hid, bitis.get("bitis_listesi") or [], _bitis_seviyesi(d, hid))}
    if kod == 3:
        c["anki"] = "erisilemedi"
    return c


GET_UCLAR = {
    "/api/okuma": okuma_al,
    "/api/okuma/sozluk": sozluk_al,
}
POST_UCLAR = {
    "/api/okuma/bak": bak,
    "/api/okuma/cumle": cumle,
    "/api/okuma/anlamadim": anlamadim,
    "/api/okuma/bitir": bitir,
}
