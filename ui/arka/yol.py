"""Kökler, mod, ortam denetimi ve id regex'leri (docs/arayuz-plani.md §2.2, §2.5, §2.7).

Bütün ayar tek bir `AYAR` nesnesinde durur; `kur()` sunucu açılışında (ya da testte) bir kez
çağrılır. Hiçbir fonksiyon `veri/`'ye yazmaz.
"""
from __future__ import annotations

import hashlib
import os
import re
import shutil
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path

KOK = Path(__file__).resolve().parent.parent.parent
UI = KOK / "ui"
ARACLAR = KOK / "tools"
GERCEK_VERI = KOK / "veri"
KOK_CACHE = KOK / ".cache"
VARSAYILAN_PORT = 8770

DIL_RE = re.compile(r"^[a-z]{2}$")
HIKAYE_RE = re.compile(r"^[a-z]{2}-\d{8}-\d{6}$")
CUMLE_RE = re.compile(r"^p\d{1,3}s\d{1,3}$")
IS_RE = re.compile(r"^is-[0-9a-f]{12}$")

# kayit.py ile aynı kümeler (tools/kayit.py OLAYLAR, KAYNAKLAR); sunucu önden denetler.
OLAYLAR = {"bakildi", "bilmiyorum", "biliyorum", "yeniden_ogren", "yoklama", "sonra", "kuyruktan_cik", "ogren"}
KAYNAKLAR = {"hikaye", "kendi", "sohbet", "test", "kullanici", "ice_aktarma", "bitis", "yoklama",
             "manuel", "hazirlik", "seri", "hedef", "baslangic"}
BANTLAR = {"A0", "A1", "A2", "B1", "B2", "C1", "C2", "islev"}
# Proje sahibinin kararı 3 (2026-11-21): merdiven üst sınırı 12.000, gramer testine C2.
MERDIVEN_ALT = 8
MERDIVEN_UST = 12000
GRAMER_SEVIYELERI = ["A1", "A2", "B1", "B2", "C1", "C2"]

# Yapay zeka motoru (MOTOR): öncelik OKUR_MOTOR > öğrencinin `motor` ayarı > otomatik (claude varsa claude, yoksa codex).
MOTORLAR = ("claude", "codex")
MOTOR_SECENEKLERI = ("otomatik",) + MOTORLAR
MOTOR_AD = {"claude": "Claude Code", "codex": "Codex"}


def motor_sec(ortam_motor, ayar_motor, claude_var: bool, codex_var: bool) -> tuple:
    """(seçilen motor ya da None, kaynak: ortam | ayar | otomatik). Açık seçim kurulu olmasa da korunur (çağrı model_yok verir)."""
    if ortam_motor in MOTORLAR:
        return ortam_motor, "ortam"
    if ayar_motor in MOTORLAR:
        return ayar_motor, "ayar"
    if claude_var:
        return "claude", "otomatik"
    if codex_var:
        return "codex", "otomatik"
    return None, "otomatik"


def program_bul(env: dict, degisken: str, varsayilan: str) -> str | None:
    """OKUR_CLAUDE / OKUR_CODEX (ad ya da dosya yolu) ya da PATH'te varsayılan ad."""
    ad = (env.get(degisken) or "").strip()
    if ad:
        return shutil.which(ad) or (ad if Path(ad).is_file() else None)
    return shutil.which(varsayilan)


class OrtamHatasi(Exception):
    """Sunucu açılmamalı (çıkış 2)."""


@dataclass
class Ayar:
    port: int = VARSAYILAN_PORT
    deneme: bool = False
    veri: Path = GERCEK_VERI
    deste_kok: str = "Okur"
    arac_cache: Path = KOK_CACHE          # araçların önbelleği (OKUR_CACHE ya da .cache)
    arayuz: Path = KOK_CACHE / "arayuz"   # arayüzün geçici dosyaları
    ortam: dict = field(default_factory=dict)
    anki_yok: bool = False                # --anki-yok: araçlara --anki-yok, Anki işleri 503
    anki_yasak: bool = False              # yalnız testler: gerçek anki.py hiç çağrılmaz
    claude: str | None = None
    codex: str | None = None
    claude_yeniden_ara: bool = True       # model_gerekli: açılıştan sonra kurulan claude/codex aranır (testler kapatır)
    motor_ortam: str | None = None        # OKUR_MOTOR (claude | codex); otomatik ya da boşsa None
    motor_ayar: str | None = None         # öğrencinin `motor` ayarı (claude | codex); otomatikse None
    sahte: Path | None = None             # OKUR_MODEL_SAHTE senaryo klasörü
    sahte_gecikme: float = 0.3
    arac_cache_destek: bool = True        # araçlar OKUR_CACHE'i dinliyor mu (açılışta yoklanır)

    @property
    def mod(self) -> str:
        return f"deneme-{self.veri.name}" if self.deneme else "gercek"

    @property
    def model_var(self) -> bool:
        return bool(self.sahte or self.claude or self.codex)

    def motor_secimi(self) -> tuple:
        return motor_sec(self.motor_ortam, self.motor_ayar, bool(self.claude), bool(self.codex))

    def secili_motor(self) -> str | None:
        return self.motor_secimi()[0]

    def motor_yolu(self, motor: str | None) -> str | None:
        return {"claude": self.claude, "codex": self.codex}.get(motor)


AYAR = Ayar()


def _kok_goreli(deger: str) -> Path:
    p = Path(deger)
    return (p if p.is_absolute() else KOK / p).resolve()


def deneme_cache_adi(veri: Path) -> str:
    """OKUR_VERI verilip OKUR_CACHE verilmediğinde önbellek klasörünün adı (tools/ortak.py ile aynı kural):
    proje kökünün hemen altındaki veri klasörü `deneme-<ad>` (ör. veri-deneme), başka yerdeki yol adı +
    tam yolun kısa özeti (aynı adlı iki klasör önbelleği paylaşmasın)."""
    v = Path(veri).resolve()
    if v.parent == KOK.resolve():
        return f"deneme-{v.name}"
    return f"deneme-{v.name}-{hashlib.sha1(str(v).encode('utf-8')).hexdigest()[:8]}"


def _cache_dogrula(p: Path) -> Path:
    try:
        p.relative_to(KOK_CACHE.resolve())
    except ValueError:
        raise OrtamHatasi(f"OKUR_CACHE '{p}' {KOK_CACHE} dışında olamaz")
    return p


def sahte_yolu(deger: str) -> Path:
    """OKUR_MODEL_SAHTE: senaryo adı (ui/test/senaryo/<ad>) ya da klasör yolu."""
    if "/" not in deger and "\\" not in deger:
        return UI / "test" / "senaryo" / deger
    return _kok_goreli(deger)


def kur(ortam: dict | None = None, port: int = VARSAYILAN_PORT, anki_yok: bool = False,
        yokla: bool = True) -> Ayar:
    """Ortam değişkenlerinden ayarı kurar; kural dışıysa OrtamHatasi."""
    env = dict(os.environ if ortam is None else ortam)
    veri_env = (env.get("OKUR_VERI") or "").strip()
    deste = (env.get("OKUR_DESTE_KOK") or "").strip()
    if deste and deste not in ("Okur", "OKUR-TEST"):
        raise OrtamHatasi("OKUR_DESTE_KOK yalnız 'Okur' ya da 'OKUR-TEST' olabilir")
    if veri_env and deste != "OKUR-TEST":
        raise OrtamHatasi("Deneme verisi gerçek desteye yazardı: OKUR_VERI verildiyse OKUR_DESTE_KOK=OKUR-TEST de verilmeli")
    if deste == "OKUR-TEST" and not veri_env:
        raise OrtamHatasi("Gerçek veri deneme destesiyle karışırdı: OKUR_DESTE_KOK=OKUR-TEST ise OKUR_VERI de verilmeli")
    for ad in ("OKUR_VERI", "OKUR_CACHE"):
        v = env.get(ad)
        if v is not None and (not v.strip() or re.search(r"[\s=]", v)):
            raise OrtamHatasi(f"{ad} geçersiz ({v!r}): boşluk ya da '=' içeremez")
    a = Ayar(port=port, anki_yok=anki_yok)
    a.deneme = bool(veri_env)
    a.deste_kok = "OKUR-TEST" if a.deneme else "Okur"
    a.veri = _kok_goreli(veri_env) if a.deneme else GERCEK_VERI
    if a.deneme and a.veri == GERCEK_VERI.resolve():
        raise OrtamHatasi("Deneme modunda OKUR_VERI gerçek veri/ klasörünü gösteremez")
    cache_env = (env.get("OKUR_CACHE") or "").strip()
    if cache_env:
        a.arac_cache = _cache_dogrula(_kok_goreli(cache_env))
    elif a.deneme:
        a.arac_cache = (KOK_CACHE / deneme_cache_adi(a.veri)).resolve()
    else:
        a.arac_cache = KOK_CACHE
    a.arayuz = a.arac_cache / "arayuz"
    a.ortam = dict(env)
    if a.deneme:
        a.ortam["OKUR_VERI"] = str(a.veri)
        a.ortam["OKUR_DESTE_KOK"] = "OKUR-TEST"
    if a.arac_cache != KOK_CACHE:
        a.ortam["OKUR_CACHE"] = str(a.arac_cache)
    a.ortam.pop("OKUR_MODEL_SAHTE", None)
    a.ortam["OKUR_ANKI_ACMA"] = "1"  # anki.py hazirla() Anki'yi kendisi açmaz; açma işi arac.calistir(ortam_ek=...) ile
    sahte = (env.get("OKUR_MODEL_SAHTE") or "").strip()
    if sahte:
        a.sahte = sahte_yolu(sahte)
        if not a.sahte.is_dir():
            raise OrtamHatasi(f"OKUR_MODEL_SAHTE senaryo klasörü yok: {a.sahte}")
    a.claude = program_bul(env, "OKUR_CLAUDE", "claude")
    a.codex = program_bul(env, "OKUR_CODEX", "codex")
    mo = (env.get("OKUR_MOTOR") or "").strip()
    if mo and mo not in MOTOR_SECENEKLERI:
        raise OrtamHatasi("OKUR_MOTOR yalnız 'otomatik', 'claude' ya da 'codex' olabilir")
    a.motor_ortam = mo if mo in MOTORLAR else None
    if yokla:
        a.arac_cache_destek = arac_cache_yokla(a)
    return a


def arac_cache_yokla(a: Ayar) -> bool:
    """Araçlar OKUR_CACHE'i dinliyor mu? (WP-A, A1) Dinlemiyorsa deneme modunda merdiven
    gerçek .cache/merdiven-<dil>.json dosyasına yazardı; o komutlar engellenir."""
    if a.arac_cache == KOK_CACHE:
        return True
    try:
        r = subprocess.run([sys.executable, "-c", "import sys; sys.path.insert(0, 'tools'); import ortak; print(ortak.CACHE)"],
                           cwd=KOK, env=a.ortam, capture_output=True, text=True, encoding="utf-8", timeout=20)
        return r.returncode == 0 and Path(r.stdout.strip()).resolve() == a.arac_cache.resolve()
    except (OSError, subprocess.SubprocessError):
        return False


def yaz_artiklarini_temizle(a: Ayar, yas_sn: int = 60) -> int:
    """Yarım kalmış geçici yazımları (`.yaz-*.json`, tools/ortak.yaz_json) siler: veri ve araç önbelleği altında,
    `yas_sn`'den eski olanlar (yazılmakta olana dokunulmaz). Silinen sayısı döner."""
    import time  # noqa: PLC0415
    sinir = time.time() - yas_sn
    n = 0
    for kok in {a.veri, a.arac_cache}:
        if not kok.is_dir():
            continue
        for p in kok.rglob(".yaz-*.json"):
            try:
                if p.is_file() and p.stat().st_mtime < sinir:
                    p.unlink()
                    n += 1
            except OSError:
                pass
    return n


def ayarla(a: Ayar):
    """Global ayarı değiştirir (sunucu açılışı ve testler)."""
    global AYAR
    AYAR = a
    for alt in ("banka", "okuma", "isler"):
        (a.arayuz / alt).mkdir(parents=True, exist_ok=True)
    return a


def ayar() -> Ayar:
    return AYAR


def goreli(p: Path) -> str:
    try:
        return str(p.resolve().relative_to(KOK))
    except ValueError:
        return str(p)


_SABIT: dict = {}


def sabitler() -> dict:
    """tools/ortak.py'den yalnız sabitler (§2.3 istisnası): DILLER, SEVIYELER, ISLEV."""
    if not _SABIT:
        sys.path.insert(0, str(ARACLAR))
        try:
            import ortak  # noqa: PLC0415  yalnız sabit okunur, fonksiyon çağrılmaz
        finally:
            sys.path.pop(0)
        _SABIT.update(DILLER=dict(ortak.DILLER), SEVIYELER=list(ortak.SEVIYELER),
                      ISLEV={k: frozenset(v) for k, v in ortak.ISLEV.items()},
                      KELIME_RE=ortak.KELIME_RE)
    return _SABIT
