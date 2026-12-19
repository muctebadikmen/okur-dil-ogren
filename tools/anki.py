#!/usr/bin/env python3
"""okur-claude AnkiConnect istemcisi (yalnız standart kütüphane).

Kart, takvim ve tekrar geçmişinin sahibi Anki'dir. Bu araç yalnız şunları YAZAR:
createDeck, createModel ("Okur Kelime"), addNotes (edge-tts sesi `audio` ile gömülü). Yazma yalnız "Okur::..." ve
"OKUR-TEST" destelerine yapılır. sync, silme, cevaplama, ayar değiştirme yok
(kod düzeyinde engelli). Okumak SRS'i ilerletmez: bu araç hiçbir kartı cevaplamaz.

Ses: kelime ve bağlam cümlesi edge-tts ile .cache/tts/tts_<dil>_<hash8>.mp3 olarak üretilip
karta gömülür, sonra geçici dosya silinir. Ses üretilemezse kart SESSİZ eklenir, akış durmaz
(sonuçtaki "ses" alanı sebebi söyler). Ses/hız: profilde dil başına "ses", "ses_hizi", "ses_acik".

Çıkış kodları: 0 tamam · 1 bir kısmı eklenemedi · 2 kullanım/veri hatası ·
3 Anki'ye ulaşılamadı (açmayı denedikten sonra).

Ortam: OKUR_ANKI_ACMA=1 ise Anki kapalıyken açmayı denemez ve beklemez (hemen 3 ile çıkar).
"""
from __future__ import annotations

import argparse
import hashlib
import html
import os
import shutil
import json
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime

import ortak

URL = "http://127.0.0.1:8765"
MODEL = "Okur Kelime"
ALANLAR = ["Anahtar", "Kelime", "Cumle", "Anlam", "Lemma", "Dil", "Kaynak", "Not", "Ses"]
TEST_DESTE = "OKUR-TEST"
DENEME_ONEK = "deneme:"  # OKUR_DESTE_KOK=OKUR-TEST modundaki kartların anahtar öneki

OKUMA = {"version", "deckNames", "modelNames", "modelFieldNames", "findNotes", "findCards",
         "notesInfo", "cardsInfo", "getDeckStats", "cardReviews", "canAddNotesWithErrorDetail",
         "getActiveProfile", "getNumCardsReviewedToday"}
YAZMA = {"createDeck", "createModel", "addNotes", "addNote"}

ON = """{{#Cumle}}<div class="cumle">{{Cumle}}</div>{{/Cumle}}
<div class="kelime">{{Kelime}}</div>
{{Ses}}"""
ARKA = """{{FrontSide}}
<hr id=answer>
<div class="anlam">{{Anlam}}</div>
{{#Not}}<div class="not">{{Not}}</div>{{/Not}}
{{#Kaynak}}<div class="kaynak">{{Kaynak}}</div>{{/Kaynak}}"""
CSS = """.card { font-family: -apple-system, "Helvetica Neue", Arial, sans-serif; font-size: 22px;
  line-height: 1.5; text-align: center; color: #1d1d1f; background-color: #ffffff; padding: 12px; }
.cumle { margin: 8px auto 18px; max-width: 34em; }
.cumle b { color: #0a58ca; }
.kelime { font-size: 28px; font-weight: 600; }
.anlam { font-size: 24px; margin-top: 8px; }
.not { font-size: 16px; color: #555555; margin-top: 10px; }
.kaynak { font-size: 13px; color: #888888; margin-top: 14px; }
.nightMode.card, .nightMode .card { color: #eeeeee; background-color: #1e1e1e; }
.nightMode .cumle b { color: #6ea8fe; }
.nightMode .not { color: #bbbbbb; }"""


class AnkiYok(Exception):
    pass


class AnkiHata(Exception):
    pass


def _istek(action: str, **params):
    if action not in OKUMA | YAZMA:
        raise AnkiHata(f"'{action}' bu araçta izinli değil")
    govde = json.dumps({"action": action, "version": 6, "params": params}).encode()
    req = urllib.request.Request(URL, data=govde, headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            cevap = json.load(r)
    except (urllib.error.URLError, ConnectionError, TimeoutError) as e:
        raise AnkiYok(str(e))
    if cevap.get("error"):
        raise AnkiHata(str(cevap["error"]))
    return cevap.get("result")


ANKI_YOK_MESAJ = "Anki kapalı ya da AnkiConnect eklentisi kurulu değil (eklenti kodu 2055492159)."
ANKI_YOK_SURE = 600  # saniye: başarısız açma denemesinden sonra yeniden açma/bekleme yapılmaz


def _bayrak_yolu():
    return ortak.CACHE / "anki-yok"


def _bayrak_taze() -> bool:
    try:
        return time.time() - float(_bayrak_yolu().read_text().strip()) < ANKI_YOK_SURE
    except (OSError, ValueError):
        return False


def _bayrak_yaz():
    try:
        ortak.CACHE.mkdir(parents=True, exist_ok=True)
        _bayrak_yolu().write_text(str(time.time()))
    except OSError:
        pass


def _bayrak_sil():
    try:
        _bayrak_yolu().unlink()
    except OSError:
        pass


def hazirla(ac: bool | None = None, bekle: int = 40) -> int:
    """AnkiConnect cevap veriyorsa sürümü döndürür; yoksa (yalnız macOS'ta) Anki'yi arka planda açıp bekler.
    ac verilmezse ortamdan: OKUR_ANKI_ACMA=1 ise açmaz, beklemez, hemen AnkiYok (arayüzün hızlı yoklaması).
    Açma denemesi başarısız olursa 10 dk boyunca `.cache/anki-yok` bayrağı yeniden açma ve beklemeyi keser."""
    if ac is None:
        ac = os.environ.get("OKUR_ANKI_ACMA") != "1"
    try:
        v = _istek("version")
        _bayrak_sil()
        return v
    except AnkiYok:
        if not ac:
            raise AnkiYok(ANKI_YOK_MESAJ)
    if _bayrak_taze():
        raise AnkiYok(ANKI_YOK_MESAJ)
    if sys.platform == "darwin":
        subprocess.run(["open", "-g", "-a", "Anki"], check=False)
        bitis = time.time() + bekle
        while time.time() < bitis:
            time.sleep(2)
            try:
                v = _istek("version")
                _bayrak_sil()
                return v
            except AnkiYok:
                continue
    _bayrak_yaz()
    raise AnkiYok(ANKI_YOK_MESAJ)


def _deste_izinli(d: str) -> bool:
    return d == TEST_DESTE or d.startswith(TEST_DESTE + "::") or d.startswith("Okur::")


def _ara_kacis(s: str) -> str:
    return re.sub(r'([\\"*_:()])', r"\\\1", s)


def model_kur():
    if MODEL in _istek("modelNames"):
        alanlar = _istek("modelFieldNames", modelName=MODEL)
        if alanlar[: len(ALANLAR)] != ALANLAR:
            raise AnkiHata(f"'{MODEL}' modeli var ama alanları farklı: {alanlar}")
        return False
    _istek("createModel", modelName=MODEL, inOrderFields=ALANLAR, css=CSS, isCloze=False,
           cardTemplates=[{"Name": "Tanıma", "Front": ON, "Back": ARKA}])
    return True


def vurgula(cumle: str, yuzey: str) -> str:
    esc = html.escape(cumle, quote=False)
    if not yuzey:
        return esc
    desen = re.compile(r"(?<!\w)(" + re.escape(html.escape(yuzey, quote=False)) + r")(?!\w)", re.IGNORECASE)
    return desen.sub(r"<b>\1</b>", esc, count=1)


def not_hazirla(dil: str, lemma: str, anlam: str, deste: str, cumle: str = "", yuzey: str = "",
                kaynak: str = "", notu: str = "", etiketler=(), test: bool = False) -> dict:
    if not anlam.strip():
        raise ValueError(f"'{lemma}' için anlam boş; anlamsız kart oluşturulmaz")
    a = ortak.anahtar(dil, lemma, anlam)
    if deste.startswith(TEST_DESTE + "::"):
        a = DENEME_ONEK + a
    elif test:
        a = "test:" + a
    alanlar = {
        "Anahtar": a, "Kelime": html.escape(lemma, quote=False),
        "Cumle": vurgula(cumle, yuzey or lemma) if cumle else "",
        "Anlam": html.escape(anlam.strip(), quote=False), "Lemma": ortak.norm(lemma),
        "Dil": dil, "Kaynak": html.escape(kaynak, quote=False),
        "Not": html.escape(notu, quote=False), "Ses": "",
    }
    tags = ["okur", f"okur-{dil}"] + [re.sub(r"\s+", "-", t) for t in etiketler if t]
    return {"deckName": deste, "modelName": MODEL, "fields": alanlar, "tags": tags,
            "options": {"allowDuplicate": False, "duplicateScope": "collection",
                        "duplicateScopeOptions": {"deckName": None, "checkChildren": False,
                                                  "checkAllModels": False}}}


def _mevcut_not(dil: str, lemma: str, anahtar_: str):
    q = f'"note:{MODEL}" "Dil:{_ara_kacis(dil)}" "Lemma:{_ara_kacis(ortak.norm(lemma))}"'
    ids = _istek("findNotes", query=q)
    ayni, baska = None, []
    for n in _istek("notesInfo", notes=ids) if ids else []:
        a = n["fields"]["Anahtar"]["value"]
        if a == anahtar_:
            ayni = n["noteId"]
        elif a.startswith(DENEME_ONEK) == ortak.DENEME_MODU and not a.startswith("test:"):
            baska.append(n["fields"]["Anlam"]["value"])
    return ayni, baska


# ---------- ses (edge-tts) ----------

def _edge_tts():
    return shutil.which("edge-tts") or next(
        (y for y in [os.path.expanduser("~/.local/bin/edge-tts")] if os.path.exists(y)), None)


def ses_uret(dil: str, metin: str, zaman_asimi: int = 30):
    """edge-tts ile MP3 üretir; (dosya yolu, medya adı) ya da hata metni döner. Asla istisna atmaz."""
    sesler = ortak.ses_ayari(dil)
    if not sesler["acik"]:
        return "kapali"
    exe = _edge_tts()
    if not exe:
        return "edge-tts bulunamadı"
    ozet = hashlib.sha1(f"{sesler['ses']}|{sesler['hiz']}|{metin}".encode()).hexdigest()[:8]
    ad = f"tts_{dil}_{ozet}.mp3"
    klasor = ortak.CACHE / "tts"
    klasor.mkdir(parents=True, exist_ok=True)
    yol = klasor / ad
    try:
        r = subprocess.run([exe, "--voice", sesler["ses"], f"--rate={sesler['hiz']}", "--text", metin,
                            "--write-media", str(yol)], capture_output=True, text=True, encoding="utf-8", errors="replace",
                           timeout=zaman_asimi)
    except (subprocess.TimeoutExpired, OSError) as e:
        return f"edge-tts çalışmadı: {e}"
    if r.returncode != 0 or not yol.exists() or yol.stat().st_size == 0:
        if yol.exists():
            yol.unlink()
        son = ((r.stderr or "").strip().splitlines() or [""])[-1]
        return f"edge-tts hata (çıkış {r.returncode}): {son[:200]}"
    return str(yol), ad


def _duz_metin(alan_html: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", "", alan_html)).strip()


def ses_ekle(n: dict, s: dict, gecici: list):
    """Nota kelime ve (≤300 karakterlik) bağlam cümlesi sesini 'Ses' alanına gömer.
    Başarısızlık kartı engellemez: s['ses'] içine sebep yazılır."""
    f = n["fields"]
    dil = f["Dil"]
    parcalar = [("kelime", _duz_metin(f["Kelime"]))]
    cumle = _duz_metin(f["Cumle"])
    if cumle and len(cumle) <= 300:
        parcalar.append(("cumle", cumle))
    audio, durum = [], []
    for tur, metin in parcalar:
        r = ses_uret(dil, metin)
        if isinstance(r, tuple):
            yol, ad = r
            gecici.append(yol)
            audio.append({"path": yol, "filename": ad, "fields": ["Ses"]})
            durum.append(tur)
        else:
            durum.append(f"{tur}: yok ({r})")
            if r == "kapali":
                break
    if audio:
        n["audio"] = audio
    s["ses"] = durum


def ekle(notlar: list[dict], ses: bool = True) -> list[dict]:
    """Notları ekler. Duplicate (aynı Anahtar) eklenmez, mevcut not id'si döner.
    ses=True ise eklenecek her not için kelime (ve bağlam cümlesi) sesi üretilip gömülür;
    ses üretilemezse kart sessiz eklenir, akış durmaz."""
    hazirla()
    for d in {n["deckName"] for n in notlar}:
        if not _deste_izinli(d):
            raise AnkiHata(f"'{d}' destesine yazma izni yok (yalnız Okur::..., {TEST_DESTE} ve {TEST_DESTE}::...)")
        _istek("createDeck", deck=d)
    model_kur()
    detay = _istek("canAddNotesWithErrorDetail", notes=notlar)
    sonuc = []
    eklenecek = []
    for n, d in zip(notlar, detay):
        f = n["fields"]
        s = {"anahtar": f["Anahtar"], "lemma": f["Lemma"], "anlam": f["Anlam"], "deste": n["deckName"]}
        ayni, baska = _mevcut_not(f["Dil"], f["Lemma"], f["Anahtar"])
        s["ayni_lemma_baska_anlam"] = baska
        if d.get("canAdd"):
            eklenecek.append((n, s))
        elif "duplicate" in str(d.get("error", "")).lower() or ayni:
            s.update(durum="zaten_var", not_id=ayni)
        else:
            s.update(durum="hata", hata=d.get("error"))
        sonuc.append(s)
    gecici = []
    if eklenecek and ses:
        for n, s0 in eklenecek:
            ses_ekle(n, s0, gecici)
    if eklenecek:
        try:
            ids = _istek("addNotes", notes=[n for n, _ in eklenecek])
        except AnkiHata:
            ids = []
            for n, s0 in eklenecek:
                try:
                    ids.append(_istek("addNote", note=n))
                except AnkiHata as e:
                    if n.get("audio"):  # ses yüzünden reddedildiyse sessiz dene
                        n.pop("audio")
                        s0["ses"] = f"gömülemedi ({e}); kart sessiz"
                        try:
                            ids.append(_istek("addNote", note=n))
                            continue
                        except AnkiHata as e2:
                            e = e2
                    ids.append(None)
                    s0["hata"] = str(e)
        for (n, s), i in zip(eklenecek, ids):
            if i:
                s.update(durum="eklendi", not_id=i)
            else:
                s.update(durum="hata", hata=s.get("hata") or "addNotes null döndü")
    for y in gecici:
        try:
            os.remove(y)
        except OSError:
            pass
    return sonuc


def _asama(c: dict) -> int:
    if c["queue"] < 0:
        return 0  # askıda / gömülü
    if c["type"] == 0:
        return 1
    if c["type"] in (1, 3) or c["interval"] < 3:
        return 2
    return 3 if c["interval"] < 21 else 4


def kartlar(dil: str) -> dict:
    """lemma -> {asama (0 askıda,1 yeni,2 öğreniyor,3 tanıdık,4 kalıcı), zayiflayan, kartlar[]}.
    OKUR-TEST destesi hariç. Salt okunur."""
    hazirla()
    q = okur_sorgusu(dil)
    ids = _istek("findCards", query=q)
    try:
        zayif = set(_istek("findCards", query=q + " is:review prop:due<0 prop:r<0.8"))
    except AnkiHata:
        zayif = set(_istek("findCards", query=q + " is:review prop:due<-2"))
    vadeli = set(_istek("findCards", query=q + " is:due -is:new"))
    cikti: dict = {}
    for i in range(0, len(ids), 500):
        for c in _istek("cardsInfo", cards=ids[i:i + 500]):
            f = c["fields"]
            L = ortak.norm(f["Lemma"]["value"])
            a = _asama(c)
            r = cikti.setdefault(L, {"asama": 0, "zayiflayan": False, "vadeli": False, "kartlar": []})
            r["vadeli"] = r["vadeli"] or c["cardId"] in vadeli
            r["kartlar"].append({"kart_id": c["cardId"], "not_id": c["note"], "anahtar": f["Anahtar"]["value"],
                                 "anlam": html.unescape(f["Anlam"]["value"]), "deste": c["deckName"],
                                 "asama": a, "aralik": c["interval"], "tekrar": c["reps"],
                                 "unutma": c["lapses"], "tur": c["type"], "kuyruk": c["queue"]})
            r["asama"] = max(r["asama"], a)
            if c["cardId"] in zayif and a >= 2:
                r["zayiflayan"] = True
    return cikti


def analiz_hesapla(kart_haritasi: dict, en_cok: int = 10) -> dict:
    """Saf işlev (Anki yok): `kartlar()` çıktısından en güçlü ve en zayıf kelimeler. Hiçbir şeyi zamanlamaz.
    Güç: en büyük aralık azalan, eşitlikte unutma artan. Zayıflık puanı: unutma x 2 + (zayıflayan ise 3) +
    (aralık < 3 ve tekrar >= 4 ise 2), azalan; puanı 0 olanlar ve yeni kartlar (hiç tekrarlanmamış) sıralamaya girmez."""
    guclu, zayif, hic_yok, toplam, zayiflayan = [], [], 0, 0, 0
    for lemma, r in kart_haritasi.items():
        k = r["kartlar"]
        toplam += len(k)
        zayiflayan += 1 if r.get("zayiflayan") else 0
        tekrar = sum(c["tekrar"] for c in k)
        if tekrar == 0:
            hic_yok += 1
            continue
        aralik = max(c["aralik"] for c in k)
        unutma = sum(c["unutma"] for c in k)
        satir = {"lemma": lemma, "anlam": next((c["anlam"] for c in k if c["anlam"]), ""),
                 "asama": ({0: "askida"} | ortak.ASAMA_AD)[r["asama"]], "aralik_gun": aralik, "tekrar": tekrar, "unutma": unutma}
        guclu.append((-aralik, unutma, lemma, satir))
        puan = unutma * 2 + (3 if r.get("zayiflayan") else 0) + (2 if aralik < 3 and tekrar >= 4 else 0)
        if puan > 0:
            zayif.append((-puan, aralik, lemma, satir))
    return {"toplam_kart": toplam, "en_guclu": [x[3] for x in sorted(guclu)[:en_cok]],
            "en_zayif": [x[3] for x in sorted(zayif)[:en_cok]], "zayiflayan_sayisi": zayiflayan, "hic_tekrar_yok": hic_yok}


def analiz(dil: str, en_cok: int = 10) -> dict:
    """Salt okunur: Anki'deki kartlardan en güçlü / en zayıf kelimeler."""
    return analiz_hesapla(kartlar(dil), en_cok)


def ilerleme(dil: str, gun_sayisi: int = 30) -> dict:
    """Salt okunur ilerleme: bugünkü kuyruk, aşama sayıları, günlük tekrar geçmişi."""
    hazirla()
    deste = ortak.deste_adi(dil)
    tum = _istek("deckNames")
    desteler = [d for d in tum if d == deste or d.startswith(deste + "::")]
    bugun = {"yeni": 0, "ogrenme": 0, "tekrar": 0}
    if deste in tum:
        # getDeckStats alt destede yalnız yaprak adı döndürür ("English"); tek deste istendiği için ilk değer
        for v in list((_istek("getDeckStats", decks=[deste]) or {}).values())[:1]:
            if v.get("name") == deste.split("::")[-1]:
                bugun = {"yeni": v["new_count"], "ogrenme": v["learn_count"], "tekrar": v["review_count"]}
    bugun["toplam"] = sum(bugun.values())
    q = okur_sorgusu(dil)
    bugun_cozulen = len(_istek("findCards", query=q + " rated:1"))
    yarin = len(_istek("findCards", query=q + " prop:due=1"))
    baslangic = int((time.time() - (gun_sayisi + 1) * 86400) * 1000)
    gunler: dict = {}
    for d in desteler:
        for satir in _istek("cardReviews", deck=d, startID=baslangic) or []:
            zaman_ms, kart, _usn, dugme, *_r, sure_ms, _tip = satir
            g = ortak.gun(datetime.fromtimestamp(zaman_ms / 1000, ortak.tz())).isoformat()
            r = gunler.setdefault(g, {"tekrar": 0, "sure_sn": 0, "kartlar": set(), "dugmeler": [0, 0, 0, 0]})
            r["tekrar"] += 1
            r["sure_sn"] += min(sure_ms, 60000) / 1000
            r["kartlar"].add(kart)
            if 1 <= dugme <= 4:
                r["dugmeler"][dugme - 1] += 1
    gunluk = [{"gun": g, "tekrar": v["tekrar"], "sure_dk": round(v["sure_sn"] / 60, 1),
               "farkli_kart": len(v["kartlar"]), "dugmeler": v["dugmeler"]}
              for g, v in sorted(gunler.items(), reverse=True)]
    asamalar = {"yeni": 0, "ogreniyor": 0, "tanidik": 0, "kalici": 0, "askida": 0, "zayiflayan": 0}
    for r in kartlar(dil).values():
        asamalar["zayiflayan" if r["zayiflayan"] else ({0: "askida"} | ortak.ASAMA_AD)[r["asama"]]] += 1
    return {"deste": deste, "desteler": desteler, "bugun": bugun, "bugun_cozulen_kart": bugun_cozulen, "yarin_vadeli": yarin,
            "kelime_asamalari": asamalar, "gunluk_tekrar": gunluk}


def say(sorgu: str) -> int:
    """Salt okunur: sorguya uyan kart sayısı."""
    hazirla()
    return len(_istek("findCards", query=sorgu))


def okur_sorgusu(dil: str) -> str:
    if ortak.DENEME_MODU:  # yalnız OKUR-TEST::<...> alt desteleri
        return f'"note:{MODEL}" "Dil:{_ara_kacis(dil)}" "deck:{TEST_DESTE}::*"'
    return f'"note:{MODEL}" "Dil:{_ara_kacis(dil)}" -"deck:{TEST_DESTE}"'


# ---------- yerel kayıtlarla bağlantı ----------

def _sesli_mi(s: dict) -> bool:
    """Eklenen notta en az bir ses parçası (kelime ya da cümle) gömülü mü?"""
    ses = s.get("ses")
    return isinstance(ses, list) and any(x in ("kelime", "cumle") for x in ses)


def gonder_ozeti(sonuclar: list[dict]) -> dict:
    """gonder sonuçlarının durum başına sayımı (arayüz rapor satırı için; sayım kodda).
    sessiz: eklenen ama hiç ses gömülemeyen (ya da --sessiz) not sayısı."""
    eklendi = [s for s in sonuclar if s.get("durum") == "eklendi"]
    return {"eklendi": len(eklendi),
            "zaten_var": sum(1 for s in sonuclar if s.get("durum") == "zaten_var"),
            "hata": sum(1 for s in sonuclar if s.get("durum") == "hata"),
            "sessiz": sum(1 for s in eklendi if not _sesli_mi(s))}


def gonder_ses_uyarisi(sonuclar: list[dict], ses: bool) -> dict:
    """edge-tts yüzünden hiçbir eklenen kartın sesi gömülemediyse {"ses": "yok", "uyari": ...}, yoksa {}."""
    if not ses:
        return {}
    eklenen = [s for s in sonuclar if s.get("durum") == "eklendi"]
    if eklenen and all("edge-tts bulunamadı" in str(s.get("ses", "")) for s in eklenen):
        return {"ses": "yok", "uyari": "edge-tts bulunamadı; kartlar sessiz eklendi"}
    return {}


def gonder(dil: str, ses: bool = True) -> dict:
    """kelimeler.jsonl içindeki karta bekleyen 'ogren' olaylarını Anki'ye ekler,
    başarılı olanlar için 'kart_eklendi' olayı yazar."""
    yerel = ortak.yerel_kayitlar(dil)
    bekleyen = [o for r in yerel.values() for o in r["bekleyen"].values()]
    if not bekleyen:
        return {"gonderilen": 0, "sonuclar": [], "ozet": gonder_ozeti([])}
    deste_v = ortak.deste_adi(dil)
    notlar = []
    for o in bekleyen:
        d = o.get("deste") or deste_v
        notlar.append(not_hazirla(dil, o["lemma"], o["anlam"], d, test=d == TEST_DESTE,
                                  cumle=o.get("cumle", ""), yuzey=o.get("yuzey", ""),
                                  kaynak=o.get("kaynak_adi", ""), notu=o.get("not", ""),
                                  etiketler=[f"kaynak-{o.get('kaynak', 'kullanici')}"] +
                                  ([f"hikaye-{o['kaynak_id']}"] if o.get("kaynak_id") else [])))
    sonuclar = ekle(notlar, ses=ses)
    yeni = []
    for o, s in zip(bekleyen, sonuclar):
        if s["durum"] in ("eklendi", "zaten_var") and s.get("not_id"):
            yeni.append({"id": ortak.yeni_id(), "t": ortak.iso(), "olay": "kart_eklendi", "lemma": o["lemma"],
                         "anahtar": o["anahtar"], "not_id": s["not_id"], "deste": s["deste"],
                         "birlesti": s["durum"] == "zaten_var"})
    ortak.ekle_jsonl(ortak.dil_yolu(dil) / "kelimeler.jsonl", yeni)
    return {"gonderilen": len(bekleyen), "sonuclar": sonuclar, "ozet": gonder_ozeti(sonuclar),
            **gonder_ses_uyarisi(sonuclar, ses)}


# ---------- komut satırı ----------

def _main():
    ap = argparse.ArgumentParser(prog="anki.py", description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    alt = ap.add_subparsers(dest="komut", required=True)
    alt.add_parser("durum", help="Anki'yi gerekirse açar; sürüm, profil, Okur desteleri")
    p = alt.add_parser("kartlar", help="dilin kelime kartları ve aşamaları (salt okunur)")
    p.add_argument("--dil", required=True)
    p = alt.add_parser("ilerleme", help="bugünkü kuyruk, aşamalar, günlük tekrar (salt okunur)")
    p.add_argument("--dil", required=True)
    p.add_argument("--gun", type=int, default=30)
    p = alt.add_parser("analiz", help="en güçlü ve en zayıf kelimeler, Anki verisinden (salt okunur, hiçbir şeyi zamanlamaz)")
    p.add_argument("--dil", required=True)
    p.add_argument("--en-cok", type=int, default=10)
    p = alt.add_parser("gonder", help="karta bekleyen kelimeleri Anki'ye ekler (sesli; ses olmazsa sessiz). "
                                      "Çıktı: {gonderilen, sonuclar, ozet: {eklendi, zaten_var, hata, sessiz}}")
    p.add_argument("--dil", required=True)
    p.add_argument("--sessiz", action="store_true", help="ses üretme")
    p = alt.add_parser("ekle", help="tek kart ekler (deneme için; kelimeler.jsonl'e yazmaz)")
    p.add_argument("--dil", required=True)
    p.add_argument("--deste", default=TEST_DESTE)
    p.add_argument("--lemma", required=True)
    p.add_argument("--anlam", required=True)
    p.add_argument("--cumle", default="")
    p.add_argument("--yuzey", default="")
    p.add_argument("--kaynak", default="")
    p.add_argument("--sessiz", action="store_true", help="ses üretme")
    p = alt.add_parser("sorgu", help="Anki arama sorgusunun kart sayısı (salt okunur)")
    p.add_argument("sorgu")
    a = ap.parse_args()
    try:
        if a.komut == "durum":
            s = hazirla()
            desteler = [d for d in _istek("deckNames") if d.startswith("Okur::") or d.startswith(TEST_DESTE)]
            ortak.yazdir({"anki": "tamam", "deste_koku": ortak.DESTE_KOK, "ankiconnect_surum": s, "profil": _istek("getActiveProfile"),
                          "okur_desteleri": desteler, "model_var": MODEL in _istek("modelNames")})
        elif a.komut == "kartlar":
            ortak.yazdir(kartlar(a.dil))
        elif a.komut == "ilerleme":
            ortak.yazdir(ilerleme(a.dil, a.gun))
        elif a.komut == "analiz":
            ortak.yazdir(analiz(a.dil, max(1, a.en_cok)))
        elif a.komut == "gonder":
            r = gonder(a.dil, ses=not a.sessiz)
            ortak.yazdir(r)
            if any(s["durum"] == "hata" for s in r["sonuclar"]):
                sys.exit(ortak.CIKIS_KARAR)
        elif a.komut == "ekle":
            test = a.deste == TEST_DESTE
            n = not_hazirla(a.dil, a.lemma, a.anlam, a.deste, a.cumle, a.yuzey, a.kaynak,
                            etiketler=["okur-test"] if test else [], test=test)
            r = ekle([n], ses=not a.sessiz)
            ortak.yazdir(r)
            if r[0]["durum"] == "hata":
                sys.exit(ortak.CIKIS_KARAR)
        elif a.komut == "sorgu":
            hazirla()
            ortak.yazdir({"sorgu": a.sorgu, "kart_sayisi": len(_istek("findCards", query=a.sorgu))})
    except AnkiYok as e:
        ortak.hata(f"Anki'ye ulaşılamadı: {e} Anki'yi açıp tekrar dene; kayıtlar yerelde duruyor.",
                   ortak.CIKIS_ANKI_YOK)
    except (AnkiHata, ValueError) as e:
        ortak.hata(str(e))


def main():
    return ortak.guvenli(_main)


if __name__ == "__main__":
    main()
