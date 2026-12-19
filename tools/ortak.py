"""okur-claude ortak yardımcıları (yalnız Python standart kütüphanesi).

Bu modül doğrudan çalıştırılmaz; anki.py, olc.py ve kayit.py kullanır.
Tek kaynak ilkesi: kelime durumu, kelime tahmini ve seviye
burada, kayıtlardan hesaplanır. Hiçbir sayı saklanmaz.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import sys
import tempfile
import unicodedata
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

# Windows'ta standart akışlar yerel kod sayfasını (cp1254/cp1252) kullanır; Korece, Arapça vb. metin
# yazdırılırken ya da stdin'den okunurken bozulur. Her zaman utf-8 (macOS/Linux'ta zaten öyle).
for _akis in (sys.stdin, sys.stdout, sys.stderr):
    try:
        _akis.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError, OSError):
        pass

KOK = Path(__file__).resolve().parent.parent
_VERI_ORTAM = os.environ.get("OKUR_VERI")
if _VERI_ORTAM is not None and (not _VERI_ORTAM.strip() or re.search(r"[\s=]", _VERI_ORTAM)):
    print(f"HATA: OKUR_VERI geçersiz ({_VERI_ORTAM!r}): boşluk ya da '=' içeremez, tek bir klasör yolu olmalı "
          "(ör. OKUR_VERI=veri-deneme)", file=sys.stderr)
    sys.exit(2)
VERI = Path(_VERI_ORTAM or (KOK / "veri"))
# Önbellek kökü: OKUR_CACHE (göreli yol KOK'a göre), yoksa OKUR_VERI verilmişse
# KOK/.cache/deneme-<veri yolunun özeti>, yoksa KOK/.cache. Böylece deneme verisiyle çalışan araç gerçek
# merdiven durumunu (.cache/merdiven-en.json) ezmez, farklı deneme klasörleri de önbelleği paylaşmaz.
# ui/arka/yol.py `deneme_cache_adi` aynı kuralı uygular (ui/test/test_arac_saglam.py ikisini karşılaştırır).
_CACHE_KOK = (KOK / ".cache").resolve()
_CACHE_ORTAM = os.environ.get("OKUR_CACHE")
if _CACHE_ORTAM is not None:
    _c = Path(_CACHE_ORTAM)
    _c = (_c if _c.is_absolute() else KOK / _c).resolve()
    if not _CACHE_ORTAM.strip() or re.search(r"[\s=]", _CACHE_ORTAM) or \
            (_c != _CACHE_KOK and _CACHE_KOK not in _c.parents):
        print(f"HATA: OKUR_CACHE geçersiz ({_CACHE_ORTAM!r}): boşluk ya da '=' içeremez ve "
              f"{_CACHE_KOK} altında olmalı (ör. OKUR_CACHE=.cache/deneme-veri-deneme)", file=sys.stderr)
        sys.exit(2)
    CACHE = _c
elif _VERI_ORTAM is not None:
    _v = Path(_VERI_ORTAM).resolve()
    CACHE = _CACHE_KOK / ("deneme-" + (_v.name if _v.parent == KOK.resolve()
                                         else f"{_v.name}-{hashlib.sha1(str(_v).encode('utf-8')).hexdigest()[:8]}"))
else:
    CACHE = KOK / ".cache"
# Deste kökü: "Okur" (gerçek) ya da "OKUR-TEST" (deneme modu: yazma ve okuma yalnız OKUR-TEST::<Dil>)
DESTE_KOK = os.environ.get("OKUR_DESTE_KOK") or "Okur"
if DESTE_KOK not in ("Okur", "OKUR-TEST"):
    print("HATA: OKUR_DESTE_KOK yalnız 'Okur' ya da 'OKUR-TEST' olabilir", file=sys.stderr)
    sys.exit(2)
DENEME_MODU = DESTE_KOK == "OKUR-TEST"

# Çıkış kodları (bütün araçlarda aynı)
CIKIS_TAMAM = 0      # iş yapıldı / kabul
CIKIS_KARAR = 1      # iş kuralı sonucu: revize gerekli, bir kısmı eklenemedi
CIKIS_HATA = 2       # kullanım ya da veri hatası
CIKIS_ANKI_YOK = 3   # Anki'ye ulaşılamadı
CIKIS_ETIKET = 4     # bandı bilinmeyen lemma var, etiket gerekli

DILLER = {
    "en": ("English", "İngilizce"), "ko": ("Korean", "Korece"),
    "es": ("Spanish", "İspanyolca"), "de": ("German", "Almanca"),
    "fr": ("French", "Fransızca"), "it": ("Italian", "İtalyanca"),
    "ru": ("Russian", "Rusça"), "ar": ("Arabic", "Arapça"),
    "ja": ("Japanese", "Japonca"),
}
SEVIYELER = ["A0", "A1", "A2", "B1", "B2", "C1", "C2"]
BANT_ARALIK = {"A0": (0, 250), "A1": (250, 500), "A2": (500, 1000),
               "B1": (1000, 2000), "B2": (2000, 4000), "C1": (4000, 8000),
               "C2": (8000, 12000)}
BANT_ORTA = {b: (lo + hi) / 2 for b, (lo, hi) in BANT_ARALIK.items()}
OZEL_BANTLAR = {"islev"}  # işlev kelimesi: her zaman bilinen sayılır
# Yerleşik işlev kelimeleri (kapalı sınıf: artikel, zamir, edat, bağlaç, yardımcı fiil). Yalnız İngilizce;
# başka dillerde model 'islev' etiketini taslakta verir. bantlar.json'daki kayıt bunu ezer.
ISLEV = {"en": frozenset("""a an the i me my mine myself you your yours yourself yourselves he him his himself she her hers herself
it its itself we us our ours ourselves they them their theirs themselves this that these those who whom whose
which what about above across after against along among around at before behind below beneath beside between
beyond by down during except for from in inside into near of off on onto out outside over past since through
throughout till to toward towards under until up upon with within without and but or nor so yet because although
though if unless while whereas whether than as when where be am is are was were been being have has had having
do does did doing will would shall should can could may might must not there don't doesn't didn't isn't aren't
wasn't weren't can't cannot couldn't won't wouldn't shouldn't mustn't haven't hasn't hadn't i'm you're he's she's
it's we're they're i've you've we've they've i'll you'll he'll she'll it'll we'll they'll i'd you'd he'd she'd
we'd they'd let's that's there's what's who's""".split())}
ZORLUK = {"rahat": 97, "orta": 95, "destekli": 92, "zorlayici": 90}  # ön ayarın alt ucu
UZUNLUK_DK = {"kisa": 3, "orta": 7, "uzun": 12}
DAKIKADA_KELIME = {"A0": 65, "A1": 65, "A2": 80, "B1": 100, "B2": 120, "C1": 145, "C2": 145}
DIL_CARPAN = {"en": 1.0, "es": 1.0, "de": 1.0, "fr": 1.0, "it": 1.0,
              "ru": 0.9, "ar": 0.8, "ja": 0.8, "ko": 0.85}
CUMLE_TAVAN = {"A0": 8, "A1": 10, "A2": 14, "B1": 20, "B2": 25, "C1": 30, "C2": 35}
# edge-tts sesleri (profilde dil başına "ses" ile değiştirilebilir)
SESLER = {"en": "en-US-AriaNeural", "ko": "ko-KR-SunHiNeural", "es": "es-ES-ElviraNeural",
          "de": "de-DE-TanjaNeural", "fr": "fr-FR-DeniseNeural", "it": "it-IT-ElsaNeural",
          "ru": "ru-RU-SvetlanaNeural", "ar": "ar-SA-ZariyahNeural", "ja": "ja-JP-NanamiNeural"}
TEMPO_GUN = {"hafif": 3, "dengeli": 4, "yogun": 5}
# Merdiven (kelime testi) sıklık sırası sınırları. Üst sınır C2 bandının sonu (proje kararı 3, 2026-11-21).
MERDIVEN_ALT = 8
MERDIVEN_UST = 12000
# Gramer testi seviyeleri (A0 yalnız sonuç olabilir: A1'de 2 yanlış). C2 proje kararı 3 ile eklendi.
GRAMER_SEVIYELERI = ["A1", "A2", "B1", "B2", "C1", "C2"]
ANKI_KART_SN = 8  # okur-tekrar kuralı: bir kart ≈ 8 sn
KUYRUK_ONCELIK = {"manuel": 0, "hazirlik": 0.5, "seri": 1, "hedef": 2}
ASAMA_AD = {1: "yeni", 2: "ogreniyor", 3: "tanidik", 4: "kalici"}
BILINEN_DURUMLAR = {"biliyorsun", "ogreniyor", "tanidik", "kalici", "zayiflayan"}

VARSAYILAN_PROFIL = {
    "surum": 1, "aktif_dil": None, "aciklama_dili": "tr",
    "saat_dilimi": "Europe/Istanbul", "gun_donus_saati": 4,
    "tempo": "dengeli", "haftalik_hedef_gun": 4, "ilgi_alanlari": [],
    "hedef": {"birincil": None, "ikincil": []}, "diller": {},
    "anki_otomatik": False,  # arayüz: kaydedilen kelime Anki'ye hemen gönderilsin mi (varsayılan kapalı)
}


# ---------- genel ----------

def hata(mesaj: str, kod: int = CIKIS_HATA):
    print(f"HATA: {mesaj}", file=sys.stderr)
    sys.exit(kod)


def guvenli(main):
    """Bir aracın main()'ini çalıştırır: beklenmeyen istisna iz yerine tek satır HATA + çıkış 2 (CIKIS_HATA).
    Yakalanmayan istisna çıkış 1 verirdi ve arayüz bunu iş kuralı kararı (409) sayardı."""
    try:
        return main()
    except (SystemExit, KeyboardInterrupt):
        raise
    except BrokenPipeError:
        sys.exit(CIKIS_HATA)
    except Exception as e:  # noqa: BLE001
        hata(f"beklenmeyen hata ({type(e).__name__}): {e}", CIKIS_HATA)


def yazdir(veri, json_mod: bool = True):
    if json_mod or not isinstance(veri, str):
        print(json.dumps(veri, ensure_ascii=False, indent=2))
    else:
        print(veri)


def yeni_id() -> str:
    return uuid.uuid4().hex[:12]


# ---------- dosyalar ----------

def oku_json(yol: Path, varsayilan=None):
    if not yol.exists():
        return varsayilan
    try:
        return json.loads(yol.read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        hata(f"{yol} geçersiz JSON: {e}")


def yaz_json(yol: Path, veri):
    yol.parent.mkdir(parents=True, exist_ok=True)
    fd, gecici = tempfile.mkstemp(dir=yol.parent, prefix=".yaz-", suffix=".json")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(veri, f, ensure_ascii=False, indent=2)
        f.write("\n")
    os.replace(gecici, yol)


def oku_jsonl(yol: Path) -> list:
    if not yol.exists():
        return []
    cikti = []
    for i, satir in enumerate(yol.read_text(encoding="utf-8").splitlines(), 1):
        if not satir.strip():
            continue
        try:
            cikti.append(json.loads(satir))
        except json.JSONDecodeError as e:
            hata(f"{yol}: satır {i} geçersiz JSON ({e})")
    return cikti


def ekle_jsonl(yol: Path, kayitlar: list):
    yol.parent.mkdir(parents=True, exist_ok=True)
    with open(yol, "a", encoding="utf-8") as f:
        for k in kayitlar:
            f.write(json.dumps(k, ensure_ascii=False) + "\n")


def profil_yolu() -> Path:
    return VERI / "profil.json"


def profil() -> dict:
    p = oku_json(profil_yolu(), None)
    if p is None:
        p = json.loads(json.dumps(VARSAYILAN_PROFIL))
    return p


def dil_yolu(dil: str) -> Path:
    return VERI / dil


def dil_profili(dil: str) -> dict:
    d = profil().get("diller", {}).get(dil)
    if d is None:
        hata(f"'{dil}' dili profilde yok. Önce: python3 tools/kayit.py dil-ekle --dil {dil}")
    return d


def deste_adi(dil: str) -> str:
    varsayilan = f"{DESTE_KOK}::{DILLER.get(dil, (dil,))[0]}"
    if DENEME_MODU:
        return varsayilan  # deneme modunda profildeki gerçek deste yok sayılır
    d = profil().get("diller", {}).get(dil) or {}
    return d.get("deste") or varsayilan


def ses_ayari(dil: str) -> dict:
    d = profil().get("diller", {}).get(dil) or {}
    return {"acik": d.get("ses_acik", True), "ses": d.get("ses") or SESLER.get(dil, "en-US-AriaNeural"),
            "hiz": d.get("ses_hizi", "-10%")}


# ---------- zaman (gün 04:00'te döner, hafta Pazartesi) ----------

def tz() -> ZoneInfo:
    return ZoneInfo(profil().get("saat_dilimi") or "Europe/Istanbul")


def simdi() -> datetime:
    return datetime.now(tz())


def iso(dt: datetime | None = None) -> str:
    return (dt or simdi()).isoformat(timespec="seconds")


def zaman(s: str) -> datetime:
    dt = datetime.fromisoformat(s)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=tz())
    return dt.astimezone(tz())


def gun(dt: datetime):
    saat = profil().get("gun_donus_saati", 4)
    return (dt.astimezone(tz()) - timedelta(hours=saat)).date()


def hafta_basi(d):
    return d - timedelta(days=d.weekday())


# ---------- metin ----------

KELIME_RE = re.compile(r"[^\W\d_]+(?:['’\-][^\W\d_]+)*")
_TR = str.maketrans("çğıöşüâîûÇĞİÖŞÜÂÎÛ", "cgiosuaiucgiosuaiu")


def belirtecler(metin: str) -> list[str]:
    """Kelime belirteçleri (noktalama ve sayı hariç), yüzey biçimiyle."""
    return [m.group(0).replace("’", "'") for m in KELIME_RE.finditer(metin)]


def norm(s: str) -> str:
    """Lemma/biçim karşılaştırma anahtarı: küçük harf, tek boşluk."""
    return re.sub(r"\s+", " ", s.replace("’", "'").strip().lower())


def anlam_parcasi(anlam: str) -> str:
    """Türkçe anlamın ilk karşılığından ASCII kısa anahtar: 'Koşmak, koşu' -> 'kosmak'."""
    ilk = re.split(r"[,;/(]", anlam.strip())[0]
    s = ilk.translate(_TR).lower()
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s or "anlam"


def anahtar(dil: str, lemma: str, anlam: str) -> str:
    return f"{dil}:{norm(lemma).replace(' ', '-')}:{anlam_parcasi(anlam)}"


# ---------- bant ve seviye ----------

def bant_sayidan(n: float) -> str:
    for b in SEVIYELER:
        if n < BANT_ARALIK[b][1]:
            return b
    return "C2"


def bant_sira(b: str) -> int:
    return SEVIYELER.index(b)


def yuvarla10(x: float) -> int:
    return int(round(x / 10.0) * 10)


def anki_dakika(kart: int) -> int:
    """Bugünkü Anki tekrarının tahmini süresi: kart × 8 sn, dakikaya yuvarlanır; kart > 0 ise en az 1."""
    kart = int(kart or 0)
    return max(1, round(kart * ANKI_KART_SN / 60)) if kart > 0 else 0


def merdiven_kovalari() -> list[dict]:
    """Merdiven kelime bankasının kovaları: yarım oktavlık aralıklar [alt, ust), k = 6.. ,
    ilki MERDIVEN_ALT'ta başlar, sonuncusu MERDIVEN_UST'ta biter (ust dahil)."""
    kovalar = []
    k = 6
    while True:
        alt = int(round(2 ** (k / 2)))
        if alt >= MERDIVEN_UST:
            break
        ust = min(MERDIVEN_UST, int(round(2 ** ((k + 1) / 2))))
        kovalar.append({"k": k, "alt": alt, "ust": ust})
        k += 1
    return kovalar


def bant_dosyasi(dil: str) -> dict:
    """bantlar.json'un kendisi (yazarken bunu kullan)."""
    return oku_json(dil_yolu(dil) / "bantlar.json", {}) or {}


def bantlar(dil: str) -> dict:
    """Okuma için: yerleşik işlev kelimeleri + bantlar.json (dosya kazanır)."""
    return {**{w: "islev" for w in ISLEV.get(dil, ())}, **bant_dosyasi(dil)}


# ---------- kelime kayıtları (yerel) ----------

def kelime_olaylari(dil: str) -> list:
    olaylar = oku_jsonl(dil_yolu(dil) / "kelimeler.jsonl")
    iptal = {o.get("hedef_id") for o in olaylar if o.get("olay") == "iptal"}
    return [o for o in olaylar if o.get("olay") != "iptal" and o.get("id") not in iptal]


def yerel_kayitlar(dil: str) -> dict:
    """lemma -> yerel kayıt. Olaylar sırayla oynatılır."""
    k: dict = {}
    for o in kelime_olaylari(dil):
        L = norm(o["lemma"])
        r = k.setdefault(L, {"lemma": L, "iddia": None, "kuyruk": None, "bakis": 0,
                             "son_bakis": None, "bilmiyorum": False, "bekleyen": {},
                             "kartli": {}, "yoklamalar": [], "baglamlar": [], "anlamlar": {}})
        olay = o.get("olay")
        if olay == "bakildi":
            r["bakis"] += 1
            r["son_bakis"] = o["t"]
        elif olay == "bilmiyorum":
            r["bilmiyorum"] = True
        elif olay == "biliyorum":
            r["iddia"] = {"kaynak": o.get("kaynak", "kullanici"), "t": o["t"]}
            r["kuyruk"] = None
            r["bilmiyorum"] = False
        elif olay == "yeniden_ogren":
            r["iddia"] = None
        elif olay == "yoklama":
            r["yoklamalar"].append({"t": o["t"], "dogru": bool(o.get("dogru"))})
            if not o.get("dogru"):
                r["iddia"] = None
        elif olay == "sonra":
            if r["kuyruk"] is None:
                kay = o.get("kaynak", "manuel")
                r["kuyruk"] = {"t": o["t"], "anlam": o.get("anlam"), "cumle": o.get("cumle"),
                               "kaynak": kay, "oncelik": KUYRUK_ONCELIK.get(kay, 3)}
        elif olay == "kuyruktan_cik":
            r["kuyruk"] = None
        elif olay == "ogren":
            a = o["anahtar"]
            if a not in r["kartli"]:
                r["bekleyen"][a] = o
            r["kuyruk"] = None
            r["bilmiyorum"] = False
            r["iddia"] = None
        elif olay == "kart_eklendi":
            a = o["anahtar"]
            r["kartli"][a] = {"not_id": o.get("not_id"), "t": o["t"], "deste": o.get("deste")}
            r["bekleyen"].pop(a, None)
        if o.get("anlam"):
            r["anlamlar"][anlam_parcasi(o["anlam"])] = o["anlam"]
        if o.get("cumle") and o["cumle"] not in r["baglamlar"] and len(r["baglamlar"]) < 5:
            r["baglamlar"].append(o["cumle"])
    return k


def anki_verisi(dil: str, kullan: bool = True):
    """(lemma -> Anki kart özeti, durum). Anki'ye ulaşılamazsa (None, 'erisilemedi').
    Başarılı okumada kartlı lemmaların aşaması anlık görüntüye yazılır (anki_anlik_yaz)."""
    if not kullan:
        return None, "kullanilmadi"
    import anki  # döngüsel içe aktarmayı önlemek için burada
    try:
        av = anki.kartlar(dil)
    except anki.AnkiYok:
        return None, "erisilemedi"
    anki_anlik_yaz(dil, av)
    return av, "tamam"


# ---------- Anki anlık görüntüsü (AR-2) ----------
# Son başarılı Anki okumasında kartlı lemmaların aşaması .cache/anki-anlik-<dil>.json'a (zaman damgalı) yazılır.
# Anki erişilemezken yalnız kapsama, plan ve tahmin bu görüntüyü kullanır (kapsama_durumu); görünen durum ve
# görünen sayılar değişmez (kart var, aşaması bu okumada bilinmiyor). Başka deste kökünün görüntüsü kullanılmaz.

def anki_anlik_yolu(dil: str) -> Path:
    return CACHE / f"anki-anlik-{dil}.json"


def anki_anlik_yaz(dil: str, av: dict) -> None:
    kayit = {"t": iso(), "deste_kok": DESTE_KOK, "lemmalar": {
        L: {"asama": a.get("asama", 0), "zayiflayan": bool(a.get("zayiflayan")),
            "olgun": any(k.get("aralik", 0) >= 21 for k in a.get("kartlar", []))}
        for L, a in (av or {}).items()}}
    try:
        yaz_json(anki_anlik_yolu(dil), kayit)
    except OSError:
        pass  # görüntü yalnız yedek; yazılamazsa ölçüm bugünkü gibi sürer


def anki_anlik_oku(dil: str) -> dict:
    """{lemma: {asama, zayiflayan, olgun, t}}; görüntü yoksa, bozuksa ya da başka deste kökününse {}."""
    try:
        k = json.loads(anki_anlik_yolu(dil).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    if not isinstance(k, dict) or k.get("deste_kok") != DESTE_KOK or not isinstance(k.get("lemmalar"), dict):
        return {}
    return {L: {**v, "t": k.get("t")} for L, v in k["lemmalar"].items() if isinstance(v, dict)}


def kapsama_durumu(d: dict | None) -> str | None:
    """Kapsama, plan ve tahmin için durum: Anki verisi yokken kartlı lemma ('yeni') anlık görüntüdeki aşamayla."""
    if not d:
        return None
    an = d.get("anki_anlik")
    if d.get("durum") == "yeni" and an:
        if an.get("asama", 0) == 0:
            return "askida"
        if an.get("zayiflayan"):
            return "zayiflayan"
        return ASAMA_AD.get(an["asama"], "yeni")
    return d.get("durum")


def gorunen_durum(r: dict | None, a: dict | None) -> str | None:
    if r and r["iddia"]:
        return "biliyorsun"
    if a:
        if a["asama"] == 0:
            return "askida"
        if a["zayiflayan"]:
            return "zayiflayan"
        return ASAMA_AD[a["asama"]]
    if r and r["kartli"]:
        return "yeni"  # Anki verisi yok; kart var, aşaması bilinmiyor
    if r and r["bekleyen"]:
        return "karta_bekliyor"
    if r and r["kuyruk"]:
        return "ogreneceklerde"
    return None


def anki_etiketi(r: dict | None, a: dict | None) -> str | None:
    """Durumdan bağımsız Anki ekseni: gönderilmeyi bekleyen anlam varsa 'gonderilmedi',
    yoksa kartı varsa 'ankide', hiçbiri yoksa None. (gorunen_durum kartlı lemmanın bekleyen
    ikinci anlamını göstermez; bu alan gösterir.)"""
    if r and r.get("bekleyen"):
        return "gonderilmedi"
    if a or (r and r.get("kartli")):
        return "ankide"
    return None


def anki_bekleyen_sayisi(dur: dict) -> dict:
    """durumlar() çıktısından: gönderilmeyi bekleyen kelime (lemma) ve anlam (anahtar) sayısı."""
    bek = [d for d in dur.values() if d and d.get("karta_bekleyen")]
    return {"kelime": len(bek), "anlam": sum(len(d["karta_bekleyen"]) for d in bek)}


def durumlar(dil: str, anki_kullan: bool = True) -> tuple[dict, str]:
    """lemma -> {durum, ...}. İkinci değer Anki durumu."""
    yerel = yerel_kayitlar(dil)
    av, adurum = anki_verisi(dil, anki_kullan)
    anlik = anki_anlik_oku(dil) if av is None else {}
    cikti = {}
    for L in set(yerel) | set(av or {}):
        r = yerel.get(L)
        a = (av or {}).get(L)
        cikti[L] = {
            "lemma": L,
            "durum": gorunen_durum(r, a),
            "iddia": r["iddia"] if r else None,
            "bakis": r["bakis"] if r else 0,
            "bilmiyorum": r["bilmiyorum"] if r else False,
            "kuyruk": r["kuyruk"] if r else None,
            "karta_bekleyen": list(r["bekleyen"]) if r else [],
            "anlamlar": sorted(set((r["anlamlar"].values() if r else [])) |
                               {k["anlam"] for k in (a["kartlar"] if a else []) if k.get("anlam")}),
            "baglamlar": r["baglamlar"] if r else [],
            "yoklamalar": r["yoklamalar"] if r else [],
            "kartlar": a["kartlar"] if a else [],
            "vadeli": bool(a and a.get("vadeli")),
            "anki_etiket": anki_etiketi(r, a),
        }
        if a is None and r and r["kartli"] and L in anlik:
            cikti[L]["anki_anlik"] = anlik[L]  # yalnız kapsama/plan/tahmin için (kapsama_durumu)
    return cikti, adurum


# ---------- ölçüm kayıtları: seviye, taban ----------

def olcum_olaylari(dil: str) -> list:
    return oku_jsonl(dil_yolu(dil) / "olcumler.jsonl")


def seviye_durumu(dil: str) -> dict:
    taban = None
    seviye = None
    guncelleme = 0
    son_oneri = None
    for o in olcum_olaylari(dil):
        olay = o.get("olay")
        if olay == "yerlestirme":
            taban = o["kelime_tabani"]
            seviye = {"kelime": o["kelime_seviyesi"], "gramer": o["gramer_seviyesi"],
                      "okuma": o["okuma_seviyesi"], "kaynak": "yerlestirme", "t": o["t"]}
        elif olay == "taban_guncelleme":
            taban = o["sonra"]
            guncelleme += 1
        elif olay == "seviye_onay":
            seviye = dict(seviye or {})
            beceri = o.get("beceri", "okuma")
            if beceri == "okuma":
                for b in ("kelime", "gramer", "okuma"):
                    if seviye.get(b) is None or bant_sira(seviye[b]) < bant_sira(o["seviye"]):
                        seviye[b] = o["seviye"]
                seviye["okuma"] = o["seviye"]
            else:
                seviye[beceri] = o["seviye"]
                seviye["okuma"] = min(seviye.get("kelime", "A0"), seviye.get("gramer", "A0"), key=bant_sira)
            seviye.update({"kaynak": "onay", "t": o["t"]})
        elif olay in ("seviye_oneri", "seviye_ret"):
            son_oneri = o["t"]
        # eski "zorluk_ofseti" kayıtları hesaba girmez (karar 14, S2): zorluk yalnız profildeki ayardır
    return {"taban": taban, "seviye": seviye,
            "guncelleme_sayisi": guncelleme, "son_oneri": son_oneri}


def kelime_tahmini(dil: str, dur: dict, bnt: dict, sd: dict | None = None) -> dict | None:
    """Tahmin = taban + taban dışı açık bilinenler + taban dışı olgun kartlar
    - taban içi açık bilinmeyenler. Aralık ±max(%10, %25 - 5*güncelleme)."""
    sd = sd or seviye_durumu(dil)
    taban = sd["taban"]
    if taban is None:
        return None

    def taban_disi(L):
        b = bnt.get(L)
        return b not in BANT_ORTA or BANT_ORTA[b] > taban

    iddia = sum(1 for L, d in dur.items() if d["durum"] == "biliyorsun" and taban_disi(L))
    olgun = sum(1 for L, d in dur.items() if d["durum"] != "biliyorsun"
                and (any(k.get("aralik", 0) >= 21 for k in d["kartlar"]) or (d.get("anki_anlik") or {}).get("olgun"))
                and taban_disi(L))
    eksi = sum(1 for L, d in dur.items() if d["bilmiyorum"] and d["durum"] is None
               and bnt.get(L) in BANT_ORTA and BANT_ORTA[bnt[L]] <= taban)
    deger = max(0, yuvarla10(taban + iddia + olgun - eksi))
    pay = max(0.10, 0.25 - 0.05 * sd["guncelleme_sayisi"])
    parca = [f"ölçümden {int(taban)}"]
    if iddia:
        parca.append(f"+ {iddia} bildiğini söylediğin")
    if olgun:
        parca.append(f"+ {olgun} kalıcı kart")
    if eksi:
        parca.append(f"- {eksi} bilmediğini söylediğin")
    return {"deger": deger, "alt": yuvarla10(deger * (1 - pay)), "ust": yuvarla10(deger * (1 + pay)),
            "aciklama": " ".join(parca) + f" ≈ {deger}", "bant": bant_sayidan(deger)}


def kapsama_hedefi(dil: str, sd: dict | None = None, zorluk: str | None = None) -> int:
    """Kapsama hedefi yalnız zorluk ayarından (profil ya da istekteki). `sd` geriye uyum için kabul edilir."""
    return ZORLUK[zorluk or dil_profili(dil).get("zorluk", "rahat")]


def bilinen_mi(L: str, d: dict | None, bnt: dict, tahmin: float | None) -> tuple[bool, str]:
    """(bilinen mi, sebep). Hedef kelime kontrolü çağıranda yapılır. İşlev kelimesi her durumda bilinen (U02):
    bakış ya da kart yolu (karta_bekliyor, yeni) kapsamayı düşürmez."""
    b = bnt.get(L)
    if b in OZEL_BANTLAR:
        return True, "islev"
    if d:
        durum = kapsama_durumu(d)
        if durum in BILINEN_DURUMLAR:
            return True, durum
        if durum in ("yeni", "karta_bekliyor", "ogreneceklerde", "askida"):
            return False, durum
        if d["bakis"] > 0:
            return False, "bakildi"
        if d["bilmiyorum"]:
            return False, "bilmiyorum"
    if b in BANT_ORTA:
        if tahmin is not None and BANT_ORTA[b] <= tahmin:
            return True, f"bant-{b}"
        return False, f"bant-{b}"
    return False, "bandsiz"


def uyum_etiketi(k: float) -> str:
    if k >= 99:
        return "Çok kolay"
    if k >= 97:
        return "Rahat"
    if k >= 95:
        return "Orta"
    if k >= 92:
        return "Destekli"
    if k >= 90:
        return "Zorlayıcı"
    return "Çok zor"


def zaman_anahtari(s) -> datetime:
    """Sıralama anahtarı: ofsetli/ofsetsiz karışık zaman dizgileri gerçek zamana göre karşılaştırılır;
    boş ya da bozuk değer en eskiye gider."""
    try:
        return zaman(s)
    except (ValueError, TypeError):
        return datetime(1970, 1, 1, tzinfo=timezone.utc)


def hikayeler(dil: str) -> list:
    klasor = dil_yolu(dil) / "hikayeler"
    if not klasor.exists():
        return []
    # ".yaz-*.json" yarım kalmış geçici yazımdır (yaz_json); hikâye değildir.
    cikti = [oku_json(y) for y in sorted(klasor.glob("*.json")) if not y.name.startswith(".")]
    return sorted(cikti, key=lambda h: zaman_anahtari(h.get("olusturma")))


def okuma_olaylari(dil: str) -> list:
    return oku_jsonl(dil_yolu(dil) / "okumalar.jsonl")


# ---------- bitiş listesi (K9-A) ----------

BITIS_LISTESI_EN_COK = 25
# Bitiş listesine hiç girmeyen durumlar: bilinen, karta bekleyen ya da kartlı (Anki verisi yokken "yeni"/"askida").
BITIS_DISI_DURUMLAR = BILINEN_DURUMLAR | {"karta_bekliyor", "yeni", "askida"}


def hikaye_belirtecleri(h: dict) -> list:
    """Hikâyenin belirteçleri metin sırasıyla: [(lemma, yüzey, cümle, cümle_id, özel_ad_mı)].
    Lemma ölçümdeki gibi (lemmalar eşlemesi, yoksa küçük harf); cümle id'si `kayit.py goster --json` ile aynı (p1s1)."""
    lem = {norm(k): norm(v) for k, v in (h.get("lemmalar") or {}).items()}
    adlar = {norm(a) for a in h.get("ozel_adlar") or []}
    cikti = []
    for pi, p in enumerate(h.get("paragraflar") or [], 1):
        for si, c in enumerate(p, 1):
            for y in belirtecler(c):
                f = norm(y)
                cikti.append((f if f in adlar else lem.get(f, f), y, c, f"p{pi}s{si}", f in adlar))
    return cikti


def onceki_bitmis_lemmalar(dil: str, haric: str | None = None) -> set:
    """Bitmiş hikâyelerin (okumalar.jsonl "bitti") lemma kümesi; `haric` hikâyesi sayılmaz. Özel adlar dahil değil."""
    biten = {o.get("hikaye_id") for o in okuma_olaylari(dil) if o.get("olay") == "bitti"} - {haric, None}
    kume: set = set()
    for hid in biten:
        h = oku_json(dil_yolu(dil) / "hikayeler" / f"{hid}.json")
        if h:
            kume |= {L for L, *_, ad in hikaye_belirtecleri(h) if not ad}
    return kume


def islev_mi(dil: str, L: str, bnt: dict) -> bool:
    return L in ISLEV.get(dil, ()) or bnt.get(L) in OZEL_BANTLAR


def bitis_listesi(dil: str, h: dict, bakilan, dur: dict, bnt: dict, tahmin: float | None,
                  onceki: set | None = None, en_cok: int = BITIS_LISTESI_EN_COK) -> tuple[list, int]:
    """Bitişte tek yeni kelime listesi ve kesilen "yeni" sayısı: ([{lemma, kaynak, yuzey, cumle, cumle_id, anlam}], kesilen).

    Sıra ve tekilleştirme: hedef -> bakildi -> yeni (bir lemma ilk grubunda kalır), her grup metin sırasıyla (hedef
    hikâyenin hedef sırasıyla). Hiçbir grupta olmayan: durumu bilinen, karta bekleyen ya da kartlı lemma.
    - hedef: metinde geçen her hedef, kuyrukta olsun ya da hiç kaydı olmasın (kendi metninde hedef grubu yok).
    - bakildi: bu hikâyede bakılan (dokunulan) lemma.
    - yeni (V4): metinde geçen, özel ad ve işlev kelimesi olmayan, tahmine göre bilinmeyen (bant tahminin üstünde ya da
      bantsız), hiç kaydı olmayan (durum, bakış, "bilmiyorum" yok) ve daha önce bitmiş bir hikâyede geçmemiş lemma.
    En çok `en_cok` satır; hedef ve bakılanlar kesilmez, yalnız "yeni" kesilir: sık bant önce kalır (bantsız en son),
    eşitlikte metinde önce geçen; kalanlar metin sırasıyla. `anlam`: hedefte hikâyenin hedef anlamı, yoksa (ve bakılanda)
    Öğrenecekler kaydındaki anlam; "yeni"de null. Hiçbir şey yazmaz."""
    bel = hikaye_belirtecleri(h)
    ilk: dict = {}
    for L, y, c, cid, ad in bel:
        if not ad:
            ilk.setdefault(L, (y, c, cid))
    if onceki is None:
        onceki = onceki_bitmis_lemmalar(dil, h.get("id"))
    hedef_anlam = {norm(k): v for k, v in (h.get("hedef_anlamlar") or {}).items()}
    bakilan = {norm(x) for x in bakilan or []}

    def disarida(L):
        d = dur.get(L)
        return bool(d) and (d.get("durum") in BITIS_DISI_DURUMLAR or bool(d.get("karta_bekleyen")) or bool(d.get("kartlar")))

    def kuyruk_anlami(L):
        return ((dur.get(L) or {}).get("kuyruk") or {}).get("anlam")

    def satir(L, kaynak, anlam):
        y, c, cid = ilk[L]
        return {"lemma": L, "kaynak": kaynak, "yuzey": y, "cumle": c, "cumle_id": cid, "anlam": anlam or None}

    goruldu: set = set()
    hedefler, bakilanlar, yeniler = [], [], []
    if h.get("tur") != "kendi":
        for L in (norm(x) for x in h.get("hedef_kelimeler") or []):
            if L in ilk and L not in goruldu and not disarida(L):
                goruldu.add(L)
                hedefler.append(satir(L, "hedef", hedef_anlam.get(L) or kuyruk_anlami(L)))
    for L in ilk:  # metin sırası
        if L in bakilan and L not in goruldu and not disarida(L):
            goruldu.add(L)
            bakilanlar.append(satir(L, "bakildi", kuyruk_anlami(L)))
    for sira, L in enumerate(ilk):
        if L in goruldu or L in onceki or islev_mi(dil, L, bnt):
            continue
        d = dur.get(L)
        if d and (d.get("durum") or d.get("bakis") or d.get("bilmiyorum") or d.get("iddia") or d.get("kuyruk")
                  or d.get("karta_bekleyen") or d.get("kartlar")):
            continue  # hiç kaydı olmayan
        if bilinen_mi(L, None, bnt, tahmin)[0]:
            continue
        goruldu.add(L)
        yeniler.append((sira, L))
    yer = max(0, en_cok - len(hedefler) - len(bakilanlar))
    kalan = sorted(yeniler, key=lambda x: (bant_sira(bnt[x[1]]) if bnt.get(x[1]) in BANT_ORTA else len(SEVIYELER), x[0]))[:yer]
    kesilen = len(yeniler) - len(kalan)
    yeni_satirlar = [satir(L, "yeni", None) for _, L in sorted(kalan)]
    return hedefler + bakilanlar + yeni_satirlar, kesilen


def medyan(xs):
    xs = sorted(xs)
    if not xs:
        return None
    m = len(xs) // 2
    return xs[m] if len(xs) % 2 else (xs[m - 1] + xs[m]) / 2


def metin_ozeti(t: dict) -> str:
    """Yalnız metnin özeti: kontrolcü onayı bu metne bağlıdır."""
    import hashlib
    return hashlib.sha1(json.dumps(t.get("paragraflar"), ensure_ascii=False).encode()).hexdigest()[:16]


def taslak_ozeti(t: dict) -> str:
    """Ölçülen içeriğin özeti: ölçümden sonra metin değiştiyse kabul reddedilir."""
    import hashlib
    parca = {k: t.get(k) for k in ("paragraflar", "lemmalar", "ozel_adlar", "bantlar", "hedef_kelimeler")}
    return hashlib.sha1(json.dumps(parca, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:16]


def hikaye_kelime_sayisi(h: dict) -> int:
    return sum(len(belirtecler(c)) for p in h.get("paragraflar", []) for c in p)


def okuma_hizi(dil: str) -> float | None:
    """5 bitmiş metinden sonra öğrencinin kendi medyan hızı (kelime/dk)."""
    hk = {h["id"]: h for h in hikayeler(dil)}
    hizlar = []
    for o in okuma_olaylari(dil):
        if o.get("olay") == "bitti" and not o.get("tekrar_okuma") and o.get("sure_dk") and o["hikaye_id"] in hk:
            hizlar.append(hikaye_kelime_sayisi(hk[o["hikaye_id"]]) / max(1, o["sure_dk"]))
    return medyan(hizlar) if len(hizlar) >= 5 else None


__all__ = [n for n in dir() if not n.startswith("_")]
