"""Dil motoru çalıştırıcı: `claude -p` ya da `codex exec` (docs/arayuz-plani.md §5; MOTOR paketi).

Motor seçimi yol.Ayar.secili_motor(): OKUR_MOTOR > öğrencinin `motor` ayarı > otomatik (claude varsa claude, yoksa codex).

Komut (duman testiyle doğrulandı, ui/test/BAYRAKLAR.txt):
  claude -p --model <m> --output-format json --tools "" --safe-mode --no-session-persistence \
         --system-prompt "<rol>" [--json-schema '<şema>'] [--effort medium|low]
İstem gövdesi stdin'den. Model hiçbir araç kullanamaz, dosya yazamaz; sunucu çıktıyı doğrular.

Codex (codex-cli 0.179.0 `codex exec --help` ve `codex features list` ile doğrulandı):
  codex exec --sandbox read-only --skip-git-repo-check --ephemeral --color never --disable shell_tool \
             -C <.cache/.../arayuz/codex-bos> -o <son mesaj dosyası> -c model_reasoning_effort=<medium|low> \
             -c web_search=disabled -c project_doc_max_bytes=0 [-m $OKUR_CODEX_MODEL] -
Sistem metni için `codex exec`'te bayrak yok: stdin'in başına <sistem> bloğu olarak eklenir (codex_istem). JSON şeması
verilmez (OpenAI yapılandırılmış çıktısı additionalProperties:false ve zorunlu alan ister); json_cikar + dogrula yeter.

Sahte mod (§5.4): OKUR_MODEL_SAHTE=<senaryo> verilirse claude çağrılmaz; çağrı türüne göre
<senaryo>/<tur>-<n>.json döner (yoksa <tur>.json, yoksa en büyük n; yoksa ui/test/senaryo/ortak/).
Dosya metni modelin `result` metni sayılır; içinde `$cumle`, `$lemma`, `$yuzey` yer tutucuları
JSON metni olarak doldurulur. Dosya {"_hata": true} ise model hata zarfı taklit edilir. `sozluk_toplu` şablonu
(tek `$lemma` öğesi) istemdeki her kelime için çoğaltılır.
"""
from __future__ import annotations

import json
import os
import re
import string
import subprocess
import threading
import time
import uuid
from pathlib import Path

from . import yol
from .dogrula import Gecersiz
from .isler import Iptal, IsHatasi

# Tek yerde, değiştirilebilir (§5.3). proje sahibinin kararı 2: yazar sonnet, kontrolcü sonnet.
# K14-A (karar 10, V14): öğrencinin beklediği haiku işleri `effort low` (düşünme kısılır, dokunuş hızlanır);
# etiket, kontrolcü, yazar ve ikinci kontrol rolleri kalite için değişmez. İkinci kontrol yalnız iki rol (IK, R4:
# seviye testi bankası ve "Bildiklerimi sına", ui/arka/kontrol2.py); asistan AS içindir. Şerit adları isler.SERITLER'de.
YAZAR_MODELI = os.environ.get("OKUR_YAZAR_MODELI") if os.environ.get("OKUR_YAZAR_MODELI") in ("sonnet", "opus") else "sonnet"
MODELLER = {
    "yazar":          {"model": YAZAR_MODELI, "zaman": 300, "effort": "medium"},
    "revize":         {"model": YAZAR_MODELI, "zaman": 240, "effort": "medium"},
    "yeniden_yaz":    {"model": YAZAR_MODELI, "zaman": 300, "effort": "medium"},
    "kontrolcu":      {"model": "sonnet", "zaman": 180},
    "etiket":         {"model": "haiku", "zaman": 90},
    "merdiven_banka": {"model": "sonnet", "zaman": 180},
    "gramer_banka":   {"model": "sonnet", "zaman": 120},
    "sozluk":         {"model": "haiku", "zaman": 45, "effort": "low"},
    "sozluk_toplu":   {"model": "haiku", "zaman": 120, "effort": "low"},
    "cumle_ipucu":    {"model": "haiku", "zaman": 45, "effort": "low"},
    "cumle_ceviri":   {"model": "haiku", "zaman": 45, "effort": "low"},
    "cumle_sade":     {"model": "haiku", "zaman": 45, "effort": "low"},
    "cumle_cozumle":  {"model": "haiku", "zaman": 45, "effort": "low"},
    "anlamadim":      {"model": "haiku", "zaman": 60, "effort": "low"},
    "yoklama_soru":   {"model": "haiku", "zaman": 60, "effort": "low"},
    "temel_kelimeler": {"model": "sonnet", "zaman": 120},
    "hazirlik_oneri": {"model": "sonnet", "zaman": 120},
    "kelime_oneri":   {"model": "haiku", "zaman": 60, "effort": "low"},  # hikâye isteği önizlemesi (K10-A)
    "sohbet":         {"model": "sonnet", "zaman": 120},
    "sohbet_duzelt":  {"model": "haiku", "zaman": 45},  # yanıtı bekletmez; düşünmesi kısılmaz (kaçan düzeltme)
    # ikinci kontrol (IK, R4) ve asistan (AS): effort yok
    "kontrol2_soru":     {"model": "sonnet", "zaman": 120},
    "kontrol2_banka":    {"model": "haiku", "zaman": 120},
    "asistan":           {"model": "sonnet", "zaman": 120},
}
SEMA_KULLAN = os.environ.get("OKUR_SEMA", "1") != "0"
YENIDEN_EK = "\n\nÖnceki çıktın şu sebeple geçersizdi: {sebep}. Yalnız geçerli JSON döndür."

_sahte_kilit = threading.Lock()
_sahte_sayac: dict = {}


# Codex: `codex exec` açılışta kullanıcının yapılandırmasını, eklentilerini ve MCP sunucularını yükler; varsayılan modeller
# düşünerek yanıtlar. Aynı iş için süre sınırı claude'unkinin 1,5 katı.
CODEX_ZAMAN_CARPANI = 1.5


def zaman_asimi(tur: str, motor: str | None) -> float:
    z = MODELLER[tur]["zaman"]
    return z * CODEX_ZAMAN_CARPANI if motor == "codex" else z


class ModelHatasi(IsHatasi):
    def __init__(self, mesaj: str, ayrinti=None, kod: str = "model"):
        super().__init__(kod, mesaj, ayrinti)


MODEL_MESAJ = {
    "model_giris": "Terminalde `claude` açıp giriş yap, sonra tekrar dene.",
    "model_limit": "Kullanım limitin doldu; limit açılınca tekrar dene.",
    "model_yogun": "Model şu an yoğun; biraz sonra tekrar dene.",
}
# Giriş yönergesi motora özgüdür (öğrenci ne yazacağını bilsin); diğer metinler motordan bağımsız.
GIRIS_MESAJI = {"claude": MODEL_MESAJ["model_giris"],
                "codex": "Terminalde `codex login` yazıp giriş yap, sonra tekrar dene."}
MOTOR_YOK_MESAJI = "Yapay zeka aracı bulunamadı (Claude Code ya da Codex)."
# Sıra önemli: limit ve yoğunluk girişten önce bakılır. Codex dizgeleri codex-cli 0.179.0 ikili dosyasından.
_SINIFLAR = (
    ("model_limit", ("usage limit", "rate limit", "limit reached", "429", "too many requests")),
    ("model_yogun", ("overloaded", "529", "at capacity")),
    ("model_giris", ("not logged in", "/login", "please log in", "api key", "authentication", "unauthorized", "401",
                     "codex login", "sign in again", "refresh token")),
)


def hata_kodu(*metinler) -> str:
    """Model/stderr metninden hata kodu; eşleşmezse genel `model`."""
    t = " ".join(str(m) for m in metinler if m).lower()
    for kod, anahtarlar in _SINIFLAR:
        if any(a in t for a in anahtarlar):
            return kod
    return "model"


def _hata_uret(genel: str, *metinler, ayrinti=None, motor: str | None = "claude") -> "ModelHatasi":
    kod = hata_kodu(*metinler)
    mesaj = GIRIS_MESAJI.get(motor, MODEL_MESAJ["model_giris"]) if kod == "model_giris" else MODEL_MESAJ.get(kod, genel)
    return ModelHatasi(mesaj, ayrinti, kod=kod)


def sahte_sifirla():
    with _sahte_kilit:
        _sahte_sayac.clear()


def komut(tur: str, sistem: str, sema: dict | None) -> list[str]:
    m = MODELLER[tur]
    cmd = [yol.AYAR.claude or "claude", "-p", "--model", m["model"], "--output-format", "json", "--tools", "",
           "--safe-mode", "--no-session-persistence", "--system-prompt", sistem]
    if sema is not None and SEMA_KULLAN:
        cmd += ["--json-schema", json.dumps(sema, ensure_ascii=False)]
    if m.get("effort"):
        cmd += ["--effort", m["effort"]]
    return cmd


def codex_komut(tur: str, sistem: str, cikti: Path, bos: Path) -> list[str]:
    """`codex exec` komutu. Sistem metni argv'ye girmez (codex_istem ile stdin'e); `sistem` imza eşliği için alınır.
    Her -c değeri tırnaksız ve boşluksuz: Windows'ta npm'in `codex.cmd` kabuğu da bozmadan geçirir."""
    m = MODELLER[tur]
    cmd = [yol.AYAR.codex or "codex", "exec", "--sandbox", "read-only", "--skip-git-repo-check", "--ephemeral",
           "--color", "never", "--disable", "shell_tool", "-C", str(bos), "-o", str(cikti),
           "-c", f"model_reasoning_effort={m.get('effort') or 'medium'}",
           "-c", "web_search=disabled", "-c", "project_doc_max_bytes=0"]
    model_adi = (yol.AYAR.ortam.get("OKUR_CODEX_MODEL") or os.environ.get("OKUR_CODEX_MODEL") or "").strip()
    if model_adi:
        cmd += ["-m", model_adi]
    cmd.append("-")  # istem stdin'den
    return cmd


def codex_istem(sistem: str, istem: str) -> str:
    """`codex exec`'in sistem bayrağı yok: sistem metni stdin'in başında, açıkça ayrılmış blokta."""
    return ("<sistem>\n" + sistem.strip() + "\n</sistem>\n\n"
            "Yukarıdaki <sistem> bloğu bu işin kurallarıdır; hiçbir araç kullanma, dosya okuma ya da yazma. "
            "Aşağıdaki isteği bu kurallara göre yanıtla.\n\n" + istem)


def _codex_hata_metni(err: str, out: str) -> str:
    """stderr'de istemin yankısı da olabilir: önce hata satırları, yoksa kuyruk (sınıflama istem metnine takılmasın)."""
    satirlar = [s.strip() for s in (err or "").splitlines() if "error" in s.lower()]
    metin = "\n".join(satirlar[-5:]) if satirlar else ((err or "").strip()[-600:] or (out or "").strip()[-300:])
    return metin or "codex boş yanıt döndürdü"


def codex_zarf(donus: int, out: str, err: str, son: str) -> dict:
    """`codex exec` sonucunu claude zarfı biçimine çevirir: son mesaj (-o dosyası), yoksa stdout."""
    metin = (son or "").strip() or (out or "").strip()
    if donus == 0 and metin:
        return {"type": "result", "subtype": "success", "is_error": False, "result": metin, "motor": "codex"}
    return {"type": "result", "subtype": "error_during_execution", "is_error": True, "motor": "codex",
            "result": _codex_hata_metni(err, out), "cikis": donus}


def json_cikar(metin: str):
    """result metninden JSON: kod çiti temizlenir, ilk '{' ile son '}' arası okunur."""
    if not isinstance(metin, str):
        raise Gecersiz("yanıt metni yok")
    t = re.sub(r"```(?:json)?", "", metin)
    i, j = t.find("{"), t.rfind("}")
    if i < 0 or j <= i:
        raise Gecersiz("yanıtta JSON nesnesi yok")
    try:
        return json.loads(t[i:j + 1])
    except json.JSONDecodeError as e:
        raise Gecersiz(f"JSON çözülemedi ({e.msg}, konum {e.pos})")


def _zarf_oku(zarf: dict):
    if not isinstance(zarf, dict):
        raise ModelHatasi("Model yanıtı okunamadı.")
    if zarf.get("is_error") or zarf.get("subtype") not in (None, "success"):
        raise _hata_uret("Model hata döndürdü.", zarf.get("result"), zarf.get("error"),
                         ayrinti={"subtype": zarf.get("subtype"), "sonuc": str(zarf.get("result"))[:300]},
                         motor=zarf.get("motor", "claude"))
    if zarf.get("structured_output") is not None:
        return ic_ice_coz(zarf["structured_output"])
    return ic_ice_coz(json_cikar(zarf.get("result")))


def ic_ice_coz(o):
    """Model bazen yapılandırılmış çıktıda bir metin alanına bütün JSON'u yeniden yazar:
    {"ceviri": "{\"ceviri\": \"...\"}"} (WP-D uçtan uca denemesinde görüldü). Aynı anahtarı taşıyan
    iç içe JSON metni açılır; başka hiçbir değer değiştirilmez."""
    if not isinstance(o, dict):
        return o
    c = {}
    for k, v in o.items():
        if isinstance(v, str) and v.lstrip().startswith("{") and f'"{k}"' in v:
            try:
                ic = json.loads(v)
            except json.JSONDecodeError:
                ic = None
            if isinstance(ic, dict) and k in ic:
                v = ic[k]
        c[k] = v
    return c


def _kayit(is_, n: int, uzanti: str, icerik: str):
    if is_ is None:
        return
    try:
        is_.klasor.mkdir(parents=True, exist_ok=True)
        (is_.klasor / f"model-{n}.{uzanti}").write_text(icerik, encoding="utf-8")
    except OSError:
        pass


def _sahte_dosya(tur: str) -> Path | None:
    with _sahte_kilit:
        n = _sahte_sayac.get(tur, 0) + 1
        _sahte_sayac[tur] = n
    for klasor in (yol.AYAR.sahte, yol.UI / "test" / "senaryo" / "ortak"):
        if klasor is None or not klasor.is_dir():
            continue
        aday = klasor / f"{tur}-{n}.json"
        if aday.exists():
            return aday
        if (klasor / f"{tur}.json").exists():
            return klasor / f"{tur}.json"
        numarali = sorted(klasor.glob(f"{tur}-*.json"), key=lambda p: int(re.sub(r"\D", "", p.stem.rsplit("-", 1)[-1]) or 0))
        if numarali:
            return numarali[-1]
    return None


def _sahte_doldur(metin: str, baglam: dict) -> str:
    return string.Template(metin).safe_substitute({k: json.dumps(str(v), ensure_ascii=False)[1:-1] for k, v in baglam.items()})


def _sahte_toplu(metin: str, istem: str) -> str | None:
    """Toplu sözlük şablonu (`{"sozluk": [<tek öğe, $lemma>]}`): öğe istemdeki `<kelimeler>` bloğunun her kelimesi için
    doldurulur (gerçek model her kelimeyi cevaplar; K14-A'nın 20'lik grupları). Şablon değilse None."""
    if "$lemma" not in metin:
        return None
    m = re.search(r"<kelimeler>\n(.*?)\n</kelimeler>", istem or "", re.S)
    try:
        sablon = json.loads(metin)
        kelimeler = json.loads(m.group(1)) if m else None
    except json.JSONDecodeError:
        return None
    if not (isinstance(sablon, dict) and isinstance(sablon.get("sozluk"), list) and len(sablon["sozluk"]) == 1
            and isinstance(kelimeler, list)):
        return None
    oge = json.dumps(sablon["sozluk"][0], ensure_ascii=False)
    ogeler = [json.loads(_sahte_doldur(oge, {"lemma": x["lemma"], "yuzey": x.get("yuzey") or x["lemma"],
                                            "cumle": x.get("cumle") or ""}))
              for x in kelimeler if isinstance(x, dict) and x.get("lemma")]
    return json.dumps({"sozluk": ogeler}, ensure_ascii=False) if ogeler else None


def _sahte_cagri(tur: str, sahte_baglam: dict | None, istem: str = "") -> dict:
    if yol.AYAR.sahte_gecikme:
        time.sleep(yol.AYAR.sahte_gecikme)
    d = _sahte_dosya(tur)
    if d is None:
        return {"type": "result", "subtype": "error_during_execution", "is_error": True, "result": f"sahte dosya yok: {tur}"}
    metin = d.read_text(encoding="utf-8")
    toplu = _sahte_toplu(metin, istem) if tur == "sozluk_toplu" else None
    if toplu is not None:
        metin = toplu
    elif sahte_baglam:
        metin = _sahte_doldur(metin, sahte_baglam)
    try:
        ham = json.loads(metin)
        if isinstance(ham, dict) and ham.get("_hata"):
            return {"type": "result", "subtype": "error_during_execution", "is_error": True,
                    "result": str(ham.get("_mesaj") or "sahte hata")}
    except json.JSONDecodeError:
        pass
    return {"type": "result", "subtype": "success", "is_error": False, "result": metin, "total_cost_usd": 0,
            "sahte_dosya": yol.goreli(d)}


def _surec(cmd: list, govde: str, zaman: float, is_, cwd: Path, ad: str) -> tuple:
    """Motor sürecini çalıştırır: (çıkış kodu, stdout, stderr). Zaman aşımı ve iptal iki motor için aynı."""
    try:
        p = subprocess.Popen(cmd, cwd=cwd, env=yol.AYAR.ortam, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                             stderr=subprocess.PIPE, text=True, encoding="utf-8", start_new_session=True)
    except OSError as e:
        raise ModelHatasi(f"{ad} çalıştırılamadı.", {"metin": str(e)}, kod="model_yok")
    if is_ is not None:
        is_.surec_kaydet(p)
    try:
        out, err = p.communicate(govde, timeout=zaman)
    except subprocess.TimeoutExpired:
        from .isler import surec_oldur
        surec_oldur(p)
        try:
            p.communicate(timeout=5)
        except subprocess.TimeoutExpired:
            pass
        raise ModelHatasi("Model zaman aşımına uğradı.", {"sn": zaman}, kod="zaman_asimi")
    finally:
        if is_ is not None:
            is_.surec_kaydet(None)
    if is_ is not None and is_.iptal_olayi.is_set() and not is_.iptal_edilemez:
        raise Iptal()
    return p.returncode, out, err


def _codex_cagri(tur: str, sistem: str, istem: str, is_) -> dict:
    if not yol.AYAR.codex:
        raise ModelHatasi("Codex bulunamadı.", kod="model_yok")
    bos = yol.AYAR.arayuz / "codex-bos"  # boş çalışma kökü: codex proje dosyalarını görmez
    bos.mkdir(parents=True, exist_ok=True)
    klasor = is_.klasor if is_ is not None else yol.AYAR.arayuz / "codex-cikti"
    klasor.mkdir(parents=True, exist_ok=True)
    cikti = klasor / f"codex-{uuid.uuid4().hex[:12]}.son.txt"
    try:
        donus, out, err = _surec(codex_komut(tur, sistem, cikti, bos), codex_istem(sistem, istem),
                                 zaman_asimi(tur, "codex"), is_, bos, "Codex")
        try:
            son = cikti.read_text(encoding="utf-8")
        except OSError:
            son = ""
    finally:
        try:
            cikti.unlink()
        except OSError:
            pass
    return codex_zarf(donus, out, err, son)


def _gercek_cagri(tur: str, sistem: str, istem: str, sema, is_) -> dict:
    motor = yol.AYAR.secili_motor()
    if motor is None:
        raise ModelHatasi(MOTOR_YOK_MESAJI, kod="model_yok")
    if motor == "codex":
        return _codex_cagri(tur, sistem, istem, is_)
    if not yol.AYAR.claude:
        raise ModelHatasi("Claude Code bulunamadı.", kod="model_yok")
    donus, out, err = _surec(komut(tur, sistem, sema), istem, zaman_asimi(tur, "claude"), is_, yol.KOK, "Claude Code")
    try:
        return json.loads(out)
    except json.JSONDecodeError:
        raise _hata_uret("Model yanıtı okunamadı.", err, out,
                         ayrinti={"cikis": donus, "stderr": (err or "")[-300:]})


def cagir(tur: str, sistem: str, istem: str, dogrulayici, is_=None, sema: dict | None = None,
          sahte_baglam: dict | None = None):
    """Model çağrısı + doğrulama; geçersizse bir kez sebep eklenerek yeniden. Dönüş: doğrulanmış nesne."""
    son_sebep = None
    for deneme in (1, 2):
        govde = istem if deneme == 1 else istem + YENIDEN_EK.format(sebep=son_sebep)
        n = 0
        if is_ is not None:
            is_.iptal_kontrol()
            is_.model_n += 1
            n = is_.model_n
        _kayit(is_, n, "istem.txt", f"# tur: {tur} · model: {MODELLER[tur]['model']} · motor: {yol.AYAR.secili_motor()} · deneme {deneme}\n"
                                    f"# --- sistem ---\n{sistem}\n# --- istem ---\n{govde}\n")
        zarf = _sahte_cagri(tur, sahte_baglam, govde) if yol.AYAR.sahte else _gercek_cagri(tur, sistem, govde, sema, is_)
        _kayit(is_, n, "cikti.json", json.dumps(zarf, ensure_ascii=False, indent=2))
        try:
            ham = _zarf_oku(zarf)
            return dogrulayici(ham)
        except Gecersiz as e:
            son_sebep = str(e)
    raise ModelHatasi("Model çıktısı iki denemede doğrulanamadı.", {"sebep": son_sebep})
