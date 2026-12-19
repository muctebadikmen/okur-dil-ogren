"""İş çalıştırıcı (docs/arayuz-plani.md §4.2, §6).

Altı şerit; her biri öncelikli bir sıra, işçi sayısı şeride göre (SERITLER):
  uzun      hikâye, metin, merdiven ve gramer bankası; 1 işçi, aynı anda tek iş (yeni istek 409 mesgul)
  kisa      kelime önerisi, hazırlık, temel kelimeler, bitiş anlam işleri; 1 işçi
  anlik     öğrencinin beklediği kısa işler (dokunuşta sözlük, cümle yardımı, yoklama, sohbet düzeltmesi); 1 işçi
  anki      anki.py durum / gonder; 1 işçi
  onyukleme hikâye hazır olunca toplu sözlük ön yüklemesi (sozluk_on); 3 işçi, öncelik metin sırası (K14-A)
  sohbet    sohbet partnerinin yanıtı ve asistan; 1 işçi (dokunuş sohbet yanıtının arkasında beklemez)
İş durumu bellekte ve her geçişte $arayuz/isler/<id>/is.json'a atomik yazılır. Sunucu açılışında
yarım kalan işler `yarim_kaldi` olur. İş klasörleri 14 gün sonra silinir (yalnız .cache altında).
"""
from __future__ import annotations

import heapq
import itertools
import json
import os
import shutil
import tempfile
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

from . import yol

HIKAYE_RET = "Hikâye hazırlanamadı. Seçimlerin duruyor; tekrar deneyebilirsin."
GENEL_RET = "İş tamamlanamadı; tekrar deneyebilirsin."
OGRENCIYE_ACIK = {"olcum_gerekli", "model_giris", "model_limit", "model_yogun"}  # hikâye işinde mesajı genel ret metniyle değiştirilmeyen, öğrenciye ne yapacağını söyleyen kodlar
AKTIF = ("bekliyor", "calisiyor")
# Yalnız sıradaki (henüz başlamamış) aynı anahtarlı işle birleşen türler: çalışan iş girdisini başta okumuştur (ör. Anki
# gönderimi karta bekleyenleri başta okur), yeni istek onun arkasına yeni iş olarak girer.
YALNIZ_BEKLEYENLE = {"anki_gonder"}
IPTAL_EDILEMEZ_MESAJ = {"hikaye": "Hikâye kaydediliyor; artık durdurulamaz.",
                        "metin": "Metin kaydediliyor; artık durdurulamaz."}
IPTAL_EDILEMEZ_GENEL = "İş kaydediliyor; artık durdurulamaz."
SAKLAMA_GUN = 14
# Şerit adı -> işçi sayısı (sıra sabit; sonraki paketler şerit adlarını buradan okur).
SERITLER = {"uzun": 1, "kisa": 1, "anlik": 1, "anki": 1, "onyukleme": 3, "sohbet": 1}


class IsHatasi(Exception):
    def __init__(self, kod: str, mesaj: str | None = None, ayrinti=None):
        super().__init__(mesaj or kod)
        self.kod, self.mesaj, self.ayrinti = kod, mesaj, ayrinti


class Iptal(Exception):
    pass


class Mesgul(Exception):
    """Uzun şerit dolu. ayrinti: meşgul işin kimliği, türü ve şu anki adımın öğrenciye dönük etiketi (istemci ne çalıştığını söyleyebilsin)."""
    def __init__(self, is_id, tur=None, etiket=None):
        super().__init__(is_id)
        self.is_id = is_id
        self.ayrinti = {"is_id": is_id, "tur": tur, "etiket": etiket}


def _simdi():
    return datetime.now(timezone.utc).astimezone()


def _iso(dt):
    return dt.isoformat(timespec="seconds") if dt else None


def yaz_json(yol_: Path, veri):
    yol_.parent.mkdir(parents=True, exist_ok=True)
    fd, gecici = tempfile.mkstemp(dir=yol_.parent, prefix=".yaz-", suffix=".json")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(veri, f, ensure_ascii=False, indent=2)
        f.write("\n")
    os.replace(gecici, yol_)


class Is:
    def __init__(self, tur: str, serit: str, istek: dict, fn, oncelik: int = 5, anahtar: str | None = None,
                 adimlar: list | None = None):
        self.id = "is-" + uuid.uuid4().hex[:12]
        self.tur, self.serit, self.istek, self.fn = tur, serit, istek, fn
        self.oncelik, self.anahtar = oncelik, anahtar
        self.durum = "bekliyor"
        self.asama = None
        self.adimlar = [{"ad": ad, "etiket": et, "durum": "bekliyor", "sure_sn": None} for ad, et in (adimlar or [])]
        self.sayaclar: dict = {}
        self.baslangic = _simdi()
        self.bitis = None
        self.sonuc = None
        self.hata = None
        self.iptal_olayi = threading.Event()
        self.iptal_edilemez = False
        self.surec = None
        self.model_n = 0
        self.kabul_id = None      # kabul edilen hikâye id'si (veri/'ye yazıldı); sunucu kapanırsa iş bununla "bitti" sayılır
        self.kabul_sonuc = None
        self._adim_bas: dict = {}
        self._kilit = threading.RLock()
        self._kaydet = None

    @property
    def klasor(self) -> Path:
        return yol.AYAR.arayuz / "isler" / self.id

    def disari(self) -> dict:
        with self._kilit:
            son = self.bitis or _simdi()
            return {"id": self.id, "tur": self.tur, "serit": self.serit, "durum": self.durum, "asama": self.asama,
                    "adimlar": [dict(a) for a in self.adimlar], "sayaclar": dict(self.sayaclar),
                    "baslangic": _iso(self.baslangic), "gecen_sn": int((son - self.baslangic).total_seconds()),
                    "istek": self.istek, "sonuc": self.sonuc, "hata": self.hata}

    def kaydet(self):
        d = self.disari()
        d["bitis"] = _iso(self.bitis)
        with self._kilit:
            if self.kabul_id:
                d["kabul_id"], d["kabul_sonuc"] = self.kabul_id, self.kabul_sonuc
        try:
            yaz_json(self.klasor / "is.json", d)
        except OSError:
            pass

    # --- aşama ve adım takibi (iş fonksiyonları çağırır) ---
    def asamaya_gec(self, asama: str, adim: str | None = None, etiket: str | None = None):
        self.iptal_kontrol()
        with self._kilit:
            self.asama = asama
            ad = adim or asama
            for a in self.adimlar:
                if a["durum"] == "calisiyor" and a["ad"] != ad:
                    self._adim_bitir(a)
            hedef = next((a for a in self.adimlar if a["ad"] == ad), None)
            if hedef is None:
                hedef = {"ad": ad, "etiket": etiket or ad, "durum": "bekliyor", "sure_sn": None}
                self.adimlar.append(hedef)
            elif etiket:
                hedef["etiket"] = etiket
            if hedef["durum"] != "calisiyor":
                hedef["durum"] = "calisiyor"
                self._adim_bas[ad] = time.monotonic() - (hedef["sure_sn"] or 0)
        self.kaydet()

    def _adim_bitir(self, a, durum="bitti"):
        bas = self._adim_bas.pop(a["ad"], None)
        if bas is not None:
            a["sure_sn"] = int(time.monotonic() - bas)
        a["durum"] = durum

    def sayac(self, ad: str, deger: str):
        with self._kilit:
            self.sayaclar[ad] = deger
        self.kaydet()

    def iptal_kontrol(self):
        if self.iptal_olayi.is_set() and not self.iptal_edilemez:
            raise Iptal()

    def kabul_kaydet(self, hikaye_id: str, sonuc: dict | None = None):
        """Kabulden hemen sonra çağrılır: hikâye kaydedildi, yan işler (ön yükleme) sürerken sunucu kapanırsa
        `eskileri_yukle` işi bu kayıtla "bitti" yapar."""
        with self._kilit:
            self.kabul_id, self.kabul_sonuc = hikaye_id, sonuc
        self.kaydet()

    def surec_kaydet(self, p):
        with self._kilit:
            self.surec = p
        if p is not None and self.iptal_olayi.is_set():
            surec_oldur(p)

    def _bitir(self, durum: str, sonuc=None, hata=None):
        with self._kilit:
            self.durum, self.sonuc, self.hata = durum, sonuc, hata
            self.bitis = _simdi()
            for a in self.adimlar:
                if a["durum"] == "calisiyor":
                    self._adim_bitir(a, "bitti" if durum == "bitti" else "bekliyor")
                elif a["durum"] == "bekliyor" and durum == "bitti":
                    a["durum"] = "atlandi"
            if durum != "calisiyor":
                self.asama = None if durum == "bitti" else self.asama
        self.kaydet()


def surec_oldur(p):
    """Süreç grubunu önce nazikçe (SIGTERM), 3 sn sonra hâlâ yaşıyorsa zorla durdurur. Platform farkı
    (`os.killpg`/`signal.SIGKILL` yoksa `terminate()`/`kill()`) `arac.surec_sonlandir`'dadır."""
    from .arac import surec_sonlandir
    surec_sonlandir(p, zorla=False)

    def _son():
        time.sleep(3)
        if p.poll() is None:
            surec_sonlandir(p, zorla=True)
    threading.Thread(target=_son, daemon=True).start()


class Serit:
    """Öncelikli sıra + `isci` iş parçacığı. Küçük öncelik önce, eşitlikte ekleme sırası."""

    def __init__(self, ad: str, calistirici, isci: int = 1):
        self.ad = ad
        self.c = calistirici
        self.isci = max(1, int(isci))
        self.sira: list = []
        self.sayac = itertools.count()
        self.kosul = threading.Condition()
        self.aktifler: list = []
        self.tler = [threading.Thread(target=self._dongu, name=f"serit-{ad}-{n}", daemon=True) for n in range(self.isci)]
        self.t = self.tler[0]
        for t in self.tler:
            t.start()

    @property
    def aktif(self):
        """Tek işçili şeritlerde çalışan iş (eski arayüz); yoksa None."""
        with self.kosul:
            return self.aktifler[0] if self.aktifler else None

    def ekle(self, is_: Is):
        with self.kosul:
            heapq.heappush(self.sira, (is_.oncelik, next(self.sayac), is_))
            self.kosul.notify()

    def bekleyenler(self) -> list:
        with self.kosul:
            return [x[2] for x in self.sira]

    def _dongu(self):
        while True:
            with self.kosul:
                while not self.sira:
                    self.kosul.wait()
                _, _, is_ = heapq.heappop(self.sira)
                self.aktifler.append(is_)
            try:
                self.c._calistir(is_)
            finally:
                with self.kosul:
                    self.aktifler.remove(is_)


class Calistirici:
    def __init__(self):
        self.isler: dict[str, Is] = {}
        self.kilit = threading.RLock()
        self.seritler = {ad: Serit(ad, self, isci) for ad, isci in SERITLER.items()}
        self.dinleyiciler: list = []  # iş bitince çağrılır (ör. önbellek temizliği)

    # --- ekleme ---
    def ekle(self, is_: Is) -> Is:
        with self.kilit:
            if is_.anahtar:
                birlesir = ("bekliyor",) if is_.tur in YALNIZ_BEKLEYENLE else AKTIF
                for v in self.isler.values():
                    if v.anahtar == is_.anahtar and v.durum in birlesir:
                        return v
            if is_.serit == "uzun":
                mesgul = next((v for v in self.isler.values() if v.serit == "uzun" and v.durum in AKTIF), None)
                if mesgul:
                    adim = next((a for a in mesgul.adimlar if a["durum"] == "calisiyor"), None) or (mesgul.adimlar or [None])[0]
                    raise Mesgul(mesgul.id, mesgul.tur, adim["etiket"] if adim else None)
            self.isler[is_.id] = is_
        is_.kaydet()
        self.seritler[is_.serit].ekle(is_)
        return is_

    def al(self, is_id: str) -> Is | None:
        with self.kilit:
            return self.isler.get(is_id)

    def aktifler(self) -> list[Is]:
        with self.kilit:
            return [v for v in self.isler.values() if v.durum in AKTIF]

    def iptal(self, is_id: str) -> Is | None:
        is_ = self.al(is_id)
        if is_ is None:
            return None
        with is_._kilit:
            if is_.durum not in AKTIF or is_.iptal_edilemez:
                return is_
            is_.iptal_olayi.set()
            if is_.durum == "bekliyor":
                is_._bitir("iptal", hata={"kod": "iptal", "mesaj": "İş iptal edildi."})
                return is_
            p = is_.surec
        if p is not None:
            surec_oldur(p)
        return is_

    def iptal_istegi(self, is_id: str) -> Is | None:
        """Öğrencinin "Vazgeç" isteği: kayıt aşamasındaki (iptal edilemez) iş için 409 `iptal_edilemez`, aksi hâlde `iptal`.
        Denetim ve iptal aynı kilit altında: akış iptal_edilemez'i de bu kilitle koyar, sessizce yok sayılan iptal kalmaz."""
        is_ = self.al(is_id)
        if is_ is None:
            return None
        with is_._kilit:
            if is_.durum in AKTIF and is_.iptal_edilemez:
                from .arac import ApiHatasi
                raise ApiHatasi(409, "iptal_edilemez", IPTAL_EDILEMEZ_MESAJ.get(is_.tur, IPTAL_EDILEMEZ_GENEL),
                                {"is_id": is_id, "tur": is_.tur})
            return self.iptal(is_id)

    # --- çalıştırma ---
    def _calistir(self, is_: Is):
        if is_.durum != "bekliyor":
            return
        if is_.iptal_olayi.is_set():
            is_._bitir("iptal", hata={"kod": "iptal", "mesaj": "İş iptal edildi."})
            return
        with is_._kilit:
            is_.durum = "calisiyor"
        is_.kaydet()
        ret = HIKAYE_RET if is_.tur == "hikaye" else GENEL_RET
        try:
            sonuc = is_.fn(is_)
            is_._bitir("bitti", sonuc=sonuc)
        except Iptal:
            is_._bitir("iptal", hata={"kod": "iptal", "mesaj": "İş iptal edildi."})
        except IsHatasi as e:
            if is_.iptal_olayi.is_set() and not is_.iptal_edilemez:
                is_._bitir("iptal", hata={"kod": "iptal", "mesaj": "İş iptal edildi."})
            else:
                mesaj = ret if is_.tur == "hikaye" and e.kod not in OGRENCIYE_ACIK else (e.mesaj or ret)
                hata = {"kod": e.kod, "mesaj": mesaj}
                if e.ayrinti is not None:
                    hata["ayrinti"] = e.ayrinti
                is_._bitir("hata", hata=hata)
        except Exception as e:  # noqa: BLE001  iş parçacığı ölmesin
            from .arac import ApiHatasi
            if is_.iptal_olayi.is_set() and not is_.iptal_edilemez:
                # iptal sürerken araç çağrısı zaman aşımına ya da başka bir hataya düştü: sonuç yine iptal
                is_._bitir("iptal", hata={"kod": "iptal", "mesaj": "İş iptal edildi."})
            else:
                if isinstance(e, ApiHatasi):
                    hata = {"kod": e.kod, "mesaj": ret if is_.tur == "hikaye" else e.hata}
                else:
                    hata = {"kod": "arac", "mesaj": ret, "ayrinti": {"tip": type(e).__name__, "metin": str(e)[:300]}}
                is_._bitir("hata", hata=hata)
        for d in list(self.dinleyiciler):
            try:
                d(is_)
            except Exception:  # noqa: BLE001
                pass

    # --- açılış ---
    def eskileri_yukle(self):
        """Önceki süreçten kalan işler: aktif olanlar yarim_kaldi; 14 günden eskiler silinir."""
        kok = yol.AYAR.arayuz / "isler"
        if not kok.is_dir():
            return
        sinir = time.time() - SAKLAMA_GUN * 86400
        for k in sorted(kok.iterdir()):
            if not k.is_dir() or not yol.IS_RE.match(k.name):
                continue
            dosya = k / "is.json"
            try:
                mt = dosya.stat().st_mtime if dosya.exists() else k.stat().st_mtime
            except OSError:
                continue
            if mt < sinir:
                if k.resolve().is_relative_to(yol.AYAR.arayuz.resolve()):
                    shutil.rmtree(k, ignore_errors=True)
                continue
            try:
                d = json.loads(dosya.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            if d.get("durum") in AKTIF and _kabul_duruyor(d):
                # hikâye kabul edilip kaydedilmişti; yalnız yan işler (ön yükleme) yarım kaldı
                d["durum"], d["hata"], d["asama"] = "bitti", None, None
                d["sonuc"] = d.get("kabul_sonuc") or {"hikaye_id": d["kabul_id"]}
                for a in d.get("adimlar") or []:
                    if a.get("durum") == "calisiyor":
                        a["durum"] = "bitti"
                    elif a.get("durum") == "bekliyor":
                        a["durum"] = "atlandi"
                yaz_json(dosya, d)
            elif d.get("durum") in AKTIF:
                d["durum"] = "yarim_kaldi"
                d["hata"] = {"kod": "yarim_kaldi",
                             "mesaj": HIKAYE_RET if d.get("tur") == "hikaye" else "Sunucu yeniden başladı; iş yarım kaldı."}
                for a in d.get("adimlar") or []:
                    if a.get("durum") == "calisiyor":
                        a["durum"] = "bekliyor"
                yaz_json(dosya, d)
            self.isler[d["id"]] = _Eski(d)


def _kabul_duruyor(d: dict) -> bool:
    """İş kaydında kabul id'si var ve o hikâye dosyası veri/<dil>/hikayeler/ altında duruyor mu."""
    hid = d.get("kabul_id")
    if not isinstance(hid, str) or not yol.HIKAYE_RE.match(hid):
        return False
    return (yol.AYAR.veri / hid.split("-", 1)[0] / "hikayeler" / f"{hid}.json").is_file()


class _Eski:
    """Diskten yüklenen bitmiş iş: yalnız okunur."""

    def __init__(self, d):
        self.d = d
        self.id = d["id"]
        self.tur = d.get("tur")
        self.serit = d.get("serit")
        self.durum = d.get("durum")
        self.anahtar = None
        self.iptal_edilemez = True
        self._kilit = threading.RLock()

    def disari(self):
        d = dict(self.d)
        d.pop("bitis", None)
        return d


CALISTIRICI: Calistirici | None = None


def calistirici() -> Calistirici:
    global CALISTIRICI
    if CALISTIRICI is None:
        CALISTIRICI = Calistirici()
    return CALISTIRICI


def yeni_calistirici() -> Calistirici:
    """Testler için: temiz bir çalıştırıcı (eski iş parçacıkları boşta bekler)."""
    global CALISTIRICI
    CALISTIRICI = Calistirici()
    return CALISTIRICI
