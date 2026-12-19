#!/usr/bin/env python3
"""Okur kurulum denetimi: bu bilgisayar hazır mı?

  python3 kontrol.py              insan okuyacak özet (her denetim için bir satır)
  python3 kontrol.py --json       aynı bilgi, makine okuyacak JSON
  python3 kontrol.py --anki-yok   Anki bağlantısını denemez (ağsız)

Yalnız okur: model çağırmaz, hiçbir şey kurmaz, hiçbir şey yazmaz. Anahtar gibi gizli değerleri asla yazdırmaz,
yalnız tanımlı mı değil mi söyler; Codex giriş dosyasının yalnız var olup olmadığına bakar, içini okumaz.
Çıkış 0: Okur çalışabilir. Çıkış 1: Python, seçili yapay zeka aracı (Claude Code ya da Codex) ya da zaman dilimi eksik.
Yapay zeka motoru: OKUR_MOTOR > profildeki `motor` ayarı > otomatik (claude varsa claude, yoksa codex).
Yalnız Python standart kütüphanesi (macOS ve Windows).
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import socket
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

KOK = Path(__file__).resolve().parent
VARSAYILAN_PORT = 8770
ANKI_URL = "http://127.0.0.1:8765"
ANKI_DURUMLARI = ("acik", "eklenti_yok", "kapali", "anahtar_gerekli", "atlandi")
MOTORLAR = ("claude", "codex")  # ui/arka/yol.py ile aynı kural


def python_durumu() -> dict:
    v = sys.version_info
    return {"surum": f"{v[0]}.{v[1]}.{v[2]}", "tamam": (v[0], v[1]) >= (3, 9)}


def zoneinfo_var() -> bool:
    try:
        from zoneinfo import ZoneInfo
        ZoneInfo("Europe/Istanbul")
        return True
    except Exception:
        return False


def program_bul(env, degisken: str, varsayilan: str):
    """OKUR_CLAUDE / OKUR_CODEX (ad ya da dosya yolu) ya da PATH'te varsayılan ad."""
    ad = (env.get(degisken) or "").strip()
    yol_ = env.get("PATH")
    if ad:
        return shutil.which(ad, path=yol_) or (ad if Path(ad).is_file() else None)
    return shutil.which(varsayilan, path=yol_)


def claude_durumu(env) -> dict:
    yol = program_bul(env, "OKUR_CLAUDE", "claude")
    safe = False
    if yol:
        try:
            r = subprocess.run([yol, "--help"], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=20)
            safe = "--safe-mode" in (r.stdout or "") + (r.stderr or "")
        except Exception:
            safe = False
    return {"yol": yol, "safe_mode": safe}


def codex_durumu(env) -> dict:
    """Codex: yol, `codex --version` satırı (çalışmazsa None), giriş var mı (auth.json yalnız var mı diye bakılır)."""
    yol = program_bul(env, "OKUR_CODEX", "codex")
    surum = None
    if yol:
        try:
            r = subprocess.run([yol, "--version"], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=20)
            if r.returncode == 0:
                surum = ((r.stdout or "").strip().splitlines() or [""])[0].strip()
        except Exception:
            surum = None
    ev = (env.get("CODEX_HOME") or "").strip() or str(Path(env.get("HOME") or Path.home()) / ".codex")
    giris = (Path(ev) / "auth.json").exists() or bool((env.get("CODEX_API_KEY") or "").strip())
    return {"yol": yol, "surum": surum, "giris_var": giris}


def motor_sec(ortam_motor, ayar_motor, claude_var: bool, codex_var: bool) -> tuple:
    if ortam_motor in MOTORLAR:
        return ortam_motor, "ortam"
    if ayar_motor in MOTORLAR:
        return ayar_motor, "ayar"
    if claude_var:
        return "claude", "otomatik"
    if codex_var:
        return "codex", "otomatik"
    return None, "otomatik"


def motor_ayari(veri: Path) -> str:
    try:
        m = json.loads((Path(veri) / "profil.json").read_text(encoding="utf-8")).get("motor")
    except Exception:
        m = None
    return m if m in MOTORLAR else "otomatik"


def motor_durumu(env, veri: Path, claude: dict, codex: dict) -> dict:
    ayar = motor_ayari(veri)
    secilen, kaynak = motor_sec((env.get("OKUR_MOTOR") or "").strip(), ayar, bool(claude["yol"]), bool(codex["yol"]))
    hazir = bool((secilen == "claude" and claude["yol"] and claude["safe_mode"])
                 or (secilen == "codex" and codex["yol"] and codex["surum"] is not None))
    return {"ayar": ayar, "secilen": secilen, "kaynak": kaynak, "hazir": hazir}


def edge_tts_var() -> bool:
    if shutil.which("edge-tts"):
        return True
    yerel = Path.home() / ".local" / "bin" / "edge-tts"
    if yerel.exists():
        return True
    try:
        import importlib.util
        return importlib.util.find_spec("edge_tts") is not None
    except Exception:
        return False


def anki_calisiyor() -> bool:
    """Anki programı açık mı (yalnız ipucu; yanılırsa 'kapali' denir)."""
    try:
        if sys.platform == "darwin":
            return subprocess.run(["pgrep", "-x", "Anki"], capture_output=True, timeout=5).returncode == 0
        if sys.platform.startswith("win"):
            r = subprocess.run(["tasklist"], capture_output=True, text=True, errors="replace", timeout=10)
            return "anki.exe" in r.stdout.lower()
    except Exception:
        pass
    return False


def anki_durumu(url: str = ANKI_URL, calisiyor=anki_calisiyor) -> str:
    """AnkiConnect'e yalnız `version` (okuma) sorar."""
    istek = urllib.request.Request(url, data=json.dumps({"action": "version", "version": 6}).encode(),
                                   headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(istek, timeout=3) as r:
            govde = json.loads(r.read().decode("utf-8", "replace"))
    except urllib.error.HTTPError:
        return "anahtar_gerekli"
    except (urllib.error.URLError, OSError, ValueError):
        return "eklenti_yok" if calisiyor() else "kapali"
    hata = str(govde.get("error") or "") if isinstance(govde, dict) else ""
    if "api key" in hata.lower():
        return "anahtar_gerekli"
    if isinstance(govde, dict) and govde.get("result") is not None:
        return "acik"
    return "eklenti_yok"


def port_durumu(port: int) -> str:
    """Portu denemek için bağlanmaz, yalnız bağlanabilir mi diye bakar: bağlanamıyorsa 'dolu'."""
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        s.bind(("127.0.0.1", port))
        return "bos"
    except OSError:
        return "dolu"
    finally:
        s.close()


def diller(veri: Path) -> list:
    try:
        p = json.loads((veri / "profil.json").read_text(encoding="utf-8"))
        return sorted((p.get("diller") or {}).keys())
    except Exception:
        return []


def denetle(anki_yok: bool = False, port: int = VARSAYILAN_PORT, env=None, veri: Path | None = None) -> dict:
    env = os.environ if env is None else env
    if veri is None:
        veri = Path(env.get("OKUR_VERI") or KOK / "veri")
    claude, codex = claude_durumu(env), codex_durumu(env)
    return {
        "python": python_durumu(),
        "zoneinfo": zoneinfo_var(),
        "claude": claude,
        "codex": codex,
        "motor": motor_durumu(env, Path(veri), claude, codex),
        "api_anahtari_tanimli": bool((env.get("ANTHROPIC_API_KEY") or "").strip()),
        "edge_tts": edge_tts_var(),
        "anki": "atlandi" if anki_yok else anki_durumu(),
        "port": {str(port): port_durumu(port)},
        "profil": {"diller": diller(Path(veri))},
        "isletim_sistemi": sys.platform,
    }


def satirlar(d: dict) -> list:
    """(işaret, metin): OK, ! uyarı (Okur yine çalışır), X eksik (çalışmaz)."""
    L = []
    py = d["python"]
    L.append(("OK", f"Python {py['surum']}") if py["tamam"] else
             ("X", f"Python {py['surum']} çok eski. Python 3.9 ya da yenisini kur: python.org/downloads"))
    L.append(("OK", "Zaman dilimi verisi var") if d["zoneinfo"] else
             ("X", "Zaman dilimi verisi yok. Windows'ta terminale şunu yaz: python -m pip install tzdata"))
    L.append(motor_satiri(d))
    if d["api_anahtari_tanimli"]:
        L.append(("!", "ANTHROPIC_API_KEY tanımlı. Kullanımın abonelikten değil API hesabından faturalanır. İstemiyorsan terminalde tanımını kaldır."))
    else:
        L.append(("OK", "ANTHROPIC_API_KEY tanımlı değil (abonelikle çalışır)"))
    L.append(("OK", "edge-tts kurulu (kartlarda ses olur)") if d["edge_tts"] else
             ("!", "edge-tts kurulu değil. Kartların sesi olmaz; isteğe bağlı, kurulumu BASLA.md'de."))
    anki = {
        "acik": ("OK", "Anki ve AnkiConnect hazır"),
        "atlandi": ("OK", "Anki denetimi atlandı"),
        "kapali": ("!", "Anki kapalı. Kelime kartları için Anki'yi aç; hikâye okumak için gerekmez."),
        "eklenti_yok": ("!", "Anki açık ama AnkiConnect eklentisi yok. Anki'de Araçlar, Eklentiler, Eklenti Al: 2055492159 yaz, Anki'yi yeniden başlat."),
        "anahtar_gerekli": ("!", "AnkiConnect bir API anahtarı istiyor. Eklenti ayarında `apiKey` alanını boş bırak, Anki'yi yeniden başlat."),
    }[d["anki"]]
    L.append(anki)
    (p, durum), = d["port"].items()
    L.append(("OK", f"Port {p} boş") if durum == "bos" else
             ("!", f"Port {p} dolu. Okur zaten açık olabilir; tarayıcıda http://127.0.0.1:{p} dene."))
    dl = d["profil"]["diller"]
    L.append(("OK", "Profil var: " + ", ".join(dl)) if dl else
             ("OK", "Profil henüz yok: ilk açılışta seviyeni ölçeceksin"))
    return L


def motor_satiri(d: dict) -> tuple:
    """Yapay zeka motoru için tek satır: seçilen motorun durumu."""
    m, c, x = d["motor"], d["claude"], d["codex"]
    degis = " Başka bir araç kullanmak için: python3 tools/kayit.py ayarla --anahtar motor --deger <claude|codex|otomatik>"
    if m["secilen"] is None:
        return ("X", "Yapay zeka aracı bulunamadı. Claude Code (claude.com/code) ya da Codex (developers.openai.com/codex) kur, "
                     "terminalde giriş yap (`claude` ya da `codex login`), sonra bunu yeniden çalıştır.")
    if m["secilen"] == "claude":
        if not c["yol"]:
            return ("X", "Claude Code seçili ama bulunamadı. claude.com/code adresinden kur, terminalde `claude` yazıp giriş yap." + degis)
        if not c["safe_mode"]:
            return ("X", "Claude Code eski. Güncelle: terminalde `claude update` yaz." + (degis if x["yol"] else ""))
        ek = " Codex de kurulu: Ayarlar'da yapay zeka motorundan seçebilirsin." if x["yol"] and m["kaynak"] == "otomatik" else ""
        return ("OK", "Claude Code kurulu (giriş yaptığından emin ol: terminalde `claude` yaz)" + ek)
    if not x["yol"]:
        return ("X", "Codex seçili ama bulunamadı. developers.openai.com/codex adresinden kur, terminalde `codex login` yaz." + degis)
    if x["surum"] is None:
        return ("X", "Codex çalışmadı (`codex --version` hata verdi). Codex'i yeniden kur ya da güncelle." + (degis if c["yol"] else ""))
    if not x["giris_var"]:
        return ("!", "Codex kurulu ama giriş yapılmamış görünüyor: terminalde `codex login` yaz, sonra bunu yeniden çalıştır.")
    return ("OK", f"Codex kurulu ({x['surum']}); yapay zeka motoru: Codex")


def tamam_mi(d: dict) -> bool:
    return bool(d["python"]["tamam"] and d["zoneinfo"] and d["motor"]["hazir"])


def main(argv=None) -> int:
    for akis in (sys.stdout, sys.stderr):
        try:
            akis.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass
    ap = argparse.ArgumentParser(prog="kontrol.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--json", action="store_true", help="makine okuyacak çıktı")
    ap.add_argument("--anki-yok", action="store_true", help="Anki bağlantısını deneme")
    ap.add_argument("--port", type=int, default=VARSAYILAN_PORT)
    a = ap.parse_args(argv)
    d = denetle(anki_yok=a.anki_yok, port=a.port)
    if a.json:
        print(json.dumps(d, ensure_ascii=False, indent=2))
    else:
        for isaret, metin in satirlar(d):
            print(f"[{isaret}] {metin}")
        print("Hazır." if tamam_mi(d) else "Eksikler var: yukarıdaki [X] satırlarını düzelt, sonra yeniden çalıştır.")
    return 0 if tamam_mi(d) else 1


if __name__ == "__main__":
    sys.exit(main())
