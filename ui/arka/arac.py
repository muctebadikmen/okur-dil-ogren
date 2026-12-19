"""Araçları (tools/*.py) subprocess olarak çağırma (docs/arayuz-plani.md §2.3, §2.4, §4.1).

`calistir()` aracı `cwd=KOK` ve sunucunun ortamıyla çalıştırır; kayıt yazan komutlar tek bir
global `YAZMA_KILIDI` altında sırayla koşar. Sunucu sayı hesaplamaz, çıktıyı taşır.
"""
from __future__ import annotations

import json
import os
import signal
import subprocess
import sys
import threading

from . import yol

YAZMA_KILIDI = threading.Lock()

# Testler için kanca: "kayit.py goster" gibi anahtara bir fonksiyon (args, girdi) -> (kod, stdout, stderr)
# ya da None (gerçek araca bırak). Üretimde boştur.
TAKLIT: dict = {}

# Deneme modunda araçlar OKUR_CACHE'i dinlemiyorsa bu komutlar gerçek .cache/'e yazardı.
CACHE_YAZAN = {("olc.py", "merdiven"), ("olc.py", "gramer"), ("olc.py", "metin")}


class ApiHatasi(Exception):
    def __init__(self, http: int, kod: str, hata: str, ayrinti=None):
        super().__init__(hata)
        self.http, self.kod, self.hata, self.ayrinti = http, kod, hata, ayrinti

    def govde(self):
        return {"hata": self.hata, "kod": self.kod, "ayrinti": self.ayrinti}


def _temiz(err: str) -> str:
    satirlar = [s for s in (err or "").strip().splitlines() if s.strip()]
    son = satirlar[-1] if satirlar else ""
    return son[6:].strip() if son.startswith("HATA: ") else son.strip()


def _ozle(stdout: str):
    try:
        return json.loads(stdout)
    except (json.JSONDecodeError, TypeError):
        return stdout


def surec_sonlandir(p, zorla: bool = True):
    """Süreci (ve varsa grubunu) durdurur. POSIX'te `killpg` (start_new_session ile ayrı grup); `killpg` ya da
    SIGKILL olmayan platformda (Windows) `kill()`/`terminate()`."""
    killpg = getattr(os, "killpg", None)
    sinyal = getattr(signal, "SIGKILL", signal.SIGTERM) if zorla else signal.SIGTERM
    if killpg is not None:
        try:
            killpg(p.pid, sinyal)
            return
        except OSError:
            pass
    try:
        (p.kill if zorla else p.terminate)()
    except OSError:
        pass


def _gercek(arac: str, args: list, girdi, zaman: int, ortam_ek: dict | None = None):
    cmd = [sys.executable, str(yol.ARACLAR / arac), *args]
    ortam = {**yol.AYAR.ortam, **{str(k): str(v) for k, v in ortam_ek.items()}} if ortam_ek else yol.AYAR.ortam
    p = subprocess.Popen(cmd, cwd=yol.KOK, env=ortam, stdin=subprocess.PIPE if girdi is not None else subprocess.DEVNULL,
                         stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8",
                         start_new_session=True)
    try:
        out, err = p.communicate(girdi, timeout=zaman)
    except subprocess.TimeoutExpired:
        surec_sonlandir(p)
        p.communicate()
        raise ApiHatasi(504, "zaman_asimi", "İşlem zaman aşımına uğradı.", {"arac": arac, "komut": args[:1]})
    return p.returncode, out, err


def calistir(arac: str, *args, girdi: str | None = None, yazar: bool = False, zaman: int = 90,
             ortam_ek: dict | None = None):
    """(çıkış kodu, json ya da metin, stderr). Zaman aşımında ApiHatasi 504.
    ortam_ek: yalnız bu çağrının alt sürecine eklenen ortam değişkenleri (yol.AYAR.ortam değişmez)."""
    args = [str(a) for a in args]
    anahtar = f"{arac} {args[0]}" if args else arac
    a = yol.AYAR
    fn = TAKLIT.get(anahtar)
    if fn is not None:
        r = fn(args, girdi)
        if r is not None:
            kod, out, err = r
            return kod, _ozle(out), err
    if arac == "anki.py" and a.anki_yasak:
        raise ApiHatasi(503, "anki_yok", "Testte gerçek Anki aracı çağrılmaz.")
    if a.deneme and not a.arac_cache_destek and (arac, args[0] if args else "") in CACHE_YAZAN:
        raise ApiHatasi(503, "arac", "Araçlar OKUR_CACHE ayarını henüz desteklemiyor; deneme modunda bu komut "
                                     "gerçek önbelleğe yazardı.", {"arac": anahtar})
    if yazar:
        with YAZMA_KILIDI:
            kod, out, err = _gercek(arac, args, girdi, zaman, ortam_ek)
    else:
        kod, out, err = _gercek(arac, args, girdi, zaman, ortam_ek)
    return kod, _ozle(out), err


def beklenen(sonuc, izin=(0,), anki_kosul: bool = False):
    """Çıkış kodunu §4.1 tablosuna göre çevirir; izinliyse json'u döndürür.
    anki_kosul=True: çıkış 3 bir hatadır (503 anki_yok); değilse 3 izin listesindeyse geçer."""
    kod, veri, err = sonuc
    if kod in izin:
        return veri
    mesaj = _temiz(err)
    if kod == 1:
        raise ApiHatasi(409, "is_kurali", mesaj or "İş kuralı reddetti.")
    if kod == 2:
        kullanim = "usage:" in (err or "") or "error: argument" in (err or "") or "invalid choice" in (err or "")
        if kullanim:
            raise ApiHatasi(400, "gecersiz", mesaj or "Geçersiz istek.")
        raise ApiHatasi(500, "arac", mesaj or "Araç hata verdi.")
    if kod == 3:
        raise ApiHatasi(503, "anki_yok", mesaj or "Anki'ye ulaşılamadı.")
    raise ApiHatasi(500, "arac", mesaj or f"Araç beklenmeyen çıkış kodu verdi ({kod}).")


def json_al(arac: str, *args, izin=(0,), **kw):
    return beklenen(calistir(arac, *args, **kw), izin)


def anki_bayragi() -> list:
    return ["--anki-yok"] if yol.AYAR.anki_yok else []
