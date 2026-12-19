#!/usr/bin/env python3
"""okur-claude yerel arayüz sunucusu (etkileşimli; yalnız Python standart kütüphanesi).

Açma:    python3 ui/sunucu.py                              -> http://127.0.0.1:8770
Deneme:  OKUR_VERI=veri-deneme OKUR_DESTE_KOK=OKUR-TEST python3 ui/sunucu.py --port 8771
Sahte model (ücretsiz, hızlı):  OKUR_MODEL_SAHTE=kabul ... python3 ui/sunucu.py --anki-yok
Kapatma: Ctrl+C (ya da süreci durdur).

Bütün durum değişiklikleri araçlarla (tools/kayit.py, olc.py, anki.py; subprocess). Dil üretimi
yapay zeka motoruyla (`claude -p` ya da `codex exec`), araçsız ve katı JSON (ui/arka/model.py). Motor: OKUR_MOTOR
(otomatik | claude | codex) > Ayarlar'daki `motor` > otomatik (claude varsa claude, yoksa codex); yollar OKUR_CLAUDE, OKUR_CODEX. Sunucu sayı hesaplamaz. Tasarım ve uç
sözleşmesi: docs/arayuz-plani.md §2, §4.

Güvenlik: yalnız 127.0.0.1'e bağlanır; Host başlığı 127.0.0.1:<port> ya da localhost:<port> olmalı;
her POST Content-Type: application/json ve X-Okur: 1 taşımalı, Origin varsa aynı köken olmalı;
OPTIONS (CORS ön kontrolü) cevaplanmaz. Ortam: OKUR_VERI ve OKUR_DESTE_KOK=OKUR-TEST ya ikisi
birden verilir ya hiçbiri (aksi çıkış 2).

Çıkış kodları: 0 normal kapanış · 2 ortam/kullanım hatası ya da port dolu.
"""
from __future__ import annotations

import sys

EN_AZ_PYTHON = (3, 9)


def surum_denetle():
    """Python çok eskiyse (zoneinfo, Path.is_relative_to 3.9 ister) anlaşılır mesajla çıkış 2."""
    if tuple(sys.version_info[:2]) < EN_AZ_PYTHON:
        gerek = ".".join(map(str, EN_AZ_PYTHON))
        simdiki = ".".join(map(str, sys.version_info[:2]))
        print(f"HATA: Python {gerek} ya da yenisi gerekli (bu bilgisayarda {simdiki}). "
              f"Python'u güncelleyip tekrar dene.", file=sys.stderr)
        sys.exit(2)


if __name__ == "__main__":
    surum_denetle()  # arka/ modülleri içe aktarılmadan önce

import argparse  # noqa: E402
import json  # noqa: E402
import re  # noqa: E402
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer  # noqa: E402
from pathlib import Path  # noqa: E402
from urllib.parse import parse_qs, urlparse  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))

from arka import akis_genel, girdi, isler, uclar, yol  # noqa: E402
from arka.arac import ApiHatasi  # noqa: E402

UI = yol.UI
GOVDE_SINIRI = 256 * 1024
STATIK = {"/": "index.html", "/index.html": "index.html", "/stil.css": "stil.css", "/logo.svg": "logo.svg"}
JS_RE = re.compile(r"^/js/(?:[a-z0-9_-]+/)?[a-z0-9_-]+\.js$")
CSS_RE = re.compile(r"^/css/[a-z0-9_-]+\.css$")
TURLER = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml"}
CSP = ("default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; "
       "font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")

# Uç tablosu arka/akis_*.py modüllerindeki GET_UCLAR / POST_UCLAR sözlüklerinden toplanır (uclar.py).
GET, POST = uclar.topla()
IS_GET_RE = re.compile(r"^/api/is/(is-[0-9a-f]{12})$")
IS_IPTAL_RE = re.compile(r"^/api/is/(is-[0-9a-f]{12})/iptal$")


class Isleyici(BaseHTTPRequestHandler):
    server_version = "okur-ui/2"
    sys_version = ""

    def log_message(self, fmt, *args):  # sessiz; yalnız beklenmeyen 500
        if len(args) > 1 and str(args[1]) == "500":
            sys.stderr.write("%s %s\n" % (self.command, fmt % args))

    # --- yanıt ---
    def _gonder(self, kod, govde: bytes, tur="application/json; charset=utf-8", html=False):
        self.send_response(kod)
        self.send_header("Content-Type", tur)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        if html:
            self.send_header("Content-Security-Policy", CSP)
        self.send_header("Content-Length", str(len(govde)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(govde)

    def _json(self, kod, veri):
        self._gonder(kod, json.dumps(veri, ensure_ascii=False).encode("utf-8"))

    def _hata(self, e: ApiHatasi):
        self._json(e.http, e.govde())

    # --- denetimler ---
    def _izinli_hostlar(self):
        p = yol.AYAR.port
        return {f"127.0.0.1:{p}", f"localhost:{p}"}

    def _host_tamam(self) -> bool:
        return (self.headers.get("Host") or "").strip().lower() in self._izinli_hostlar()

    def _post_tamam(self) -> str | None:
        tur = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if tur != "application/json":
            return "Content-Type: application/json gerekli"
        if (self.headers.get("X-Okur") or "").strip() != "1":
            return "X-Okur: 1 başlığı gerekli"
        origin = self.headers.get("Origin")
        if origin is not None and origin.strip().lower() not in {f"http://{h}" for h in self._izinli_hostlar()}:
            return "Origin aynı köken olmalı"
        return None

    def _sonuc(self, r):
        if isinstance(r, tuple):
            self._json(r[0], r[1])
        else:
            self._json(200, r)

    # --- yöntemler ---
    def do_GET(self):
        if not self._host_tamam():
            return self._json(403, {"hata": "Yasak.", "kod": "yasak", "ayrinti": None})
        u = urlparse(self.path)
        try:
            if u.path == "/favicon.ico":
                return self._gonder(204, b"", "image/x-icon")
            if u.path in STATIK or JS_RE.match(u.path) or CSS_RE.match(u.path):
                return self._statik(u.path)
            q = parse_qs(u.query)
            m = IS_GET_RE.match(u.path)
            if m:
                return self._sonuc(akis_genel.is_al(m.group(1)))
            fn = GET.get(u.path)
            if fn is None:
                return self._json(404, {"hata": "Yok.", "kod": "yok", "ayrinti": None})
            return self._sonuc(fn(q))
        except ApiHatasi as e:
            return self._hata(e)
        except Exception as e:  # noqa: BLE001  sunucu çökmesin
            return self._json(500, {"hata": "Beklenmeyen hata.", "kod": "arac", "ayrinti": {"tip": type(e).__name__}})

    do_HEAD = do_GET

    def do_POST(self):
        if not self._host_tamam():
            return self._json(403, {"hata": "Yasak.", "kod": "yasak", "ayrinti": None})
        neden = self._post_tamam()
        if neden:
            return self._json(403, {"hata": "Yasak.", "kod": "yasak", "ayrinti": {"neden": neden}})
        u = urlparse(self.path)
        try:
            n = int(self.headers.get("Content-Length") or 0)
            if n < 0 or n > GOVDE_SINIRI:
                raise ApiHatasi(400, "gecersiz", "İstek gövdesi çok büyük.")
            ham = self.rfile.read(n) if n else b"{}"
            try:
                g = json.loads(ham.decode("utf-8") or "{}")
            except (UnicodeDecodeError, json.JSONDecodeError):
                raise ApiHatasi(400, "gecersiz", "Gövde geçerli JSON değil.")
            if not isinstance(g, dict):
                raise ApiHatasi(400, "gecersiz", "Gövde bir JSON nesnesi olmalı.")
            m = IS_IPTAL_RE.match(u.path)
            if m:
                return self._sonuc(akis_genel.is_iptal(m.group(1), g))
            fn = POST.get(u.path)
            if fn is None:
                return self._json(404, {"hata": "Yok.", "kod": "yok", "ayrinti": None})
            r = fn(g)
            girdi.ozet_sil()
            return self._sonuc(r)
        except ApiHatasi as e:
            return self._hata(e)
        except Exception as e:  # noqa: BLE001
            return self._json(500, {"hata": "Beklenmeyen hata.", "kod": "arac", "ayrinti": {"tip": type(e).__name__}})

    def _yasak_yontem(self):
        # OPTIONS dahil: CORS ön kontrolüne cevap yok (Access-Control-* başlığı gönderilmez).
        self._json(405, {"hata": "Yöntem desteklenmiyor.", "kod": "yasak", "ayrinti": None})

    do_OPTIONS = do_PUT = do_DELETE = do_PATCH = _yasak_yontem

    def _statik(self, yol_):
        ad = STATIK.get(yol_) or yol_.lstrip("/")
        p = (UI / ad).resolve()
        if not p.is_relative_to(UI.resolve()) or not p.is_file():
            return self._json(404, {"hata": "Yok.", "kod": "yok", "ayrinti": None})
        tur = TURLER.get(p.suffix, "application/octet-stream")
        return self._gonder(200, p.read_bytes(), tur, html=p.suffix == ".html")


class Sunucu(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False


def olustur(ayar: yol.Ayar) -> Sunucu:
    """Ayarı uygular, eski işleri yükler ve sunucuyu bağlar (test de bunu kullanır)."""
    yol.ayarla(ayar)
    yol.yaz_artiklarini_temizle(ayar)
    c = isler.calistirici()
    c.eskileri_yukle()
    srv = Sunucu(("127.0.0.1", ayar.port), Isleyici)
    if ayar.port == 0:
        ayar.port = srv.server_address[1]
    return srv


def ana():
    surum_denetle()
    main()


def main():
    ap = argparse.ArgumentParser(prog="sunucu.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=yol.VARSAYILAN_PORT)
    ap.add_argument("--anki-yok", action="store_true", help="yalnız test: araçlara --anki-yok, Anki işleri 503")
    a = ap.parse_args()
    try:
        ayar = yol.kur(port=a.port, anki_yok=a.anki_yok)
    except yol.OrtamHatasi as e:
        print(f"HATA: {e}", file=sys.stderr)
        sys.exit(2)
    try:
        srv = olustur(ayar)
    except OSError as e:
        print(f"HATA: 127.0.0.1:{a.port} açılamadı ({e}). Sunucu zaten açık olabilir.", file=sys.stderr)
        sys.exit(2)
    etiket = []
    if ayar.deneme:
        etiket.append(f"deneme verisi: {yol.goreli(ayar.veri)} · deste kökü {ayar.deste_kok} · önbellek {yol.goreli(ayar.arac_cache)}")
    girdi.motor_ayari_tazele()
    motor = ayar.secili_motor()
    if ayar.sahte:
        etiket.append(f"sahte model: {yol.goreli(ayar.sahte)}")
    elif motor is None:
        etiket.append("yapay zeka aracı bulunamadı (claude ya da codex): model gerektiren adımlar kapalı")
    elif not ayar.motor_yolu(motor):
        etiket.append(f"{yol.MOTOR_AD[motor]} seçili ama bulunamadı: model gerektiren adımlar kapalı")
    else:
        etiket.append(f"yapay zeka motoru: {yol.MOTOR_AD[motor]}")
    if ayar.anki_yok:
        etiket.append("Anki kullanılmıyor (--anki-yok)")
    if ayar.deneme and not ayar.arac_cache_destek:
        etiket.append("uyarı: araçlar OKUR_CACHE'i desteklemiyor, kelime testi kapalı")
    print(f"Okur arayüzü: http://127.0.0.1:{ayar.port}" + ("".join(f"\n  {x}" for x in etiket)), flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    ana()
