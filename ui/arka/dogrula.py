"""Model çıktısı doğrulayıcıları (docs/arayuz-plani.md §3.2, §3.3, §7.2-7.5).

Stdlib'de JSON Schema kütüphanesi olmadığı için elle yazılmıştır. Her doğrulayıcı temizlenmiş
nesneyi döndürür ya da `Gecersiz(sebep)` fırlatır; sebep modele yeniden denemede söylenir.
Uzunluk ve kapsama burada sayılmaz; onları olc.py ölçer.
"""
from __future__ import annotations

import re
import unicodedata

from . import yol


class Gecersiz(Exception):
    pass


def _g(kosul, sebep):
    if not kosul:
        raise Gecersiz(sebep)


def _tr(s: str) -> str:
    """Türkçe öğrenci metninde uzun tire (U+2014) yok: ", " olur (I15)."""
    return re.sub(r"\s*\u2014\s*", ", ", s)


def _metin(x, ad, en_cok=None, bos_olabilir=False, hedef=False):
    """`hedef=True`: hedef dil metni; uzun tire dokunulmaz. Aksi halde alan Türkçedir ve uzun tire ", " olur."""
    _g(isinstance(x, str), f"'{ad}' metin olmalı")
    x = x.strip()
    if not hedef:
        x = _tr(x)
    if not bos_olabilir:
        _g(bool(x), f"'{ad}' boş olamaz")
    if en_cok is not None:
        _g(len(x) <= en_cok, f"'{ad}' en çok {en_cok} karakter olmalı (şu an {len(x)})")
    return x


def _nesne(x, ad="çıktı"):
    _g(isinstance(x, dict), f"{ad} bir JSON nesnesi olmalı")
    return x


def _metin_sozluk(x, ad, deger_kume=None):
    x = {} if x is None else x
    _g(isinstance(x, dict), f"'{ad}' nesne olmalı")
    c = {}
    for k, v in x.items():
        _g(isinstance(k, str) and k.strip(), f"'{ad}' anahtarları boş olmayan metin olmalı")
        _g(isinstance(v, str) and v.strip(), f"'{ad}' değerleri boş olmayan metin olmalı ({k})")
        if deger_kume is not None:
            _g(v.strip() in deger_kume, f"'{ad}' değeri izinli değil: {k}={v} (izinli: {', '.join(sorted(deger_kume))})")
        c[k.strip()] = v.strip()
    return c


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("’", "'").strip().lower())


# ---------- yazar / revize / yeniden yaz ----------

def _paragraflar(x):
    _g(isinstance(x, list) and 2 <= len(x) <= 30, "'paragraflar' 2-30 paragraflık bir liste olmalı")
    c = []
    for i, p in enumerate(x, 1):
        _g(isinstance(p, list) and p, f"paragraf {i} boş olmayan bir cümle listesi olmalı")
        c.append([_metin(s, f"paragraf {i} cümlesi", 600, hedef=True) for s in p])
    return c


def _dil_alanlari(o, plan, c):
    c["paragraflar"] = _paragraflar(o.get("paragraflar"))
    hedefler = [h["lemma"] for h in (plan or {}).get("hedefler") or []]
    ha = {k: _tr(v) for k, v in _metin_sozluk(o.get("hedef_anlamlar"), "hedef_anlamlar").items()}
    eksik = [h for h in hedefler if not ha.get(h) and not ha.get(_norm(h))]
    _g(not eksik, f"'hedef_anlamlar' her hedef için anlam vermeli; eksik: {', '.join(eksik)}")
    for k, v in ha.items():
        _g(len(v) <= 200, f"'hedef_anlamlar.{k}' en çok 200 karakter")
    c["hedef_anlamlar"] = ha
    c["lemmalar"] = _metin_sozluk(o.get("lemmalar"), "lemmalar")
    c["bantlar"] = _bant_duzelt(_metin_sozluk(o.get("bantlar"), "bantlar", yol.BANTLAR), (plan or {}).get("dil"))
    oa = o.get("ozel_adlar") or []
    _g(isinstance(oa, list) and all(isinstance(a, str) and a.strip() for a in oa), "'ozel_adlar' metin listesi olmalı")
    c["ozel_adlar"] = [a.strip() for a in oa]
    return c


def yazar(o, plan: dict, tur: str):
    o = _nesne(o)
    c = {}
    adim = o.get("plan_adimlari")
    _g(isinstance(adim, list) and 3 <= len(adim) <= 8 and all(isinstance(a, str) and a.strip() for a in adim),
       "'plan_adimlari' 3-8 maddelik bir metin listesi olmalı")
    c["plan_adimlari"] = [_tr(a.strip()) for a in adim]
    c["baslik"] = _metin(o.get("baslik"), "baslik", 200, hedef=True)
    c["konu"] = _metin(o.get("konu") or "", "konu", 200, bos_olabilir=True, hedef=True)
    _dil_alanlari(o, plan, c)
    seri_ozet = o.get("seri_ozet_tr")
    if tur in ("bolumlu", "kararli") or (plan or {}).get("seri"):
        c["seri_ozet_tr"] = _metin(seri_ozet, "seri_ozet_tr", 400)
    else:
        c["seri_ozet_tr"] = None
    sec = o.get("secenekler")
    if tur == "kararli":
        _g(isinstance(sec, list) and 2 <= len(sec) <= 3, "kararlı hikâyede 'secenekler' 2-3 öğe olmalı")
        cs, idler = [], set()
        for i, s in enumerate(sec, 1):
            _g(isinstance(s, dict), f"seçenek {i} nesne olmalı")
            sid = _metin(str(s.get("id") or ""), f"seçenek {i} id", 20)
            _g(sid not in idler, f"seçenek id'si tekrar ediyor: {sid}")
            idler.add(sid)
            cs.append({"id": sid, "etiket": _metin(s.get("etiket"), f"seçenek {i} etiket", 120, hedef=True),
                       "ipucu": _metin(s.get("ipucu") or "", f"seçenek {i} ipucu", 160, bos_olabilir=True, hedef=True)})
        c["secenekler"] = cs
    else:
        c["secenekler"] = None
    return c


def revize(o, plan: dict):
    o = _nesne(o)
    return _dil_alanlari(o, plan, {})


def _bant_duzelt(bantlar: dict, dil):
    """İngilizcede yerleşik `ISLEV` listesinde olmayan lemmaya gelen `islev` içerik kelimesidir: A0 olur (I06).
    Aksi halde kelime kalıcı olarak "bilinen" sayılır ve kapsamadan kaçar."""
    if not dil:
        return bantlar
    islev = yol.sabitler()["ISLEV"].get(dil)
    if dil != "en" or not islev:
        return bantlar
    return {k: ("A0" if v == "islev" and _norm(k) not in islev else v) for k, v in bantlar.items()}


def etiket(o, dil: str | None = None):
    o = _nesne(o)
    return {"bantlar": _bant_duzelt(_metin_sozluk(o.get("bantlar"), "bantlar", yol.BANTLAR), dil),
            "lemmalar": _metin_sozluk(o.get("lemmalar"), "lemmalar")}


# ---------- kontrolcü ----------

KONTROLLER = ["level", "naturalness", "targets_sense", "coherence", "safety", "orthography", "etiket"]


def kontrolcu(o):
    o = _nesne(o)
    ks = o.get("kontroller")
    _g(isinstance(ks, list), "'kontroller' liste olmalı")
    gorulen = {}
    for k in ks:
        _g(isinstance(k, dict), "her kontrol bir nesne olmalı")
        kid = k.get("id")
        _g(kid in KONTROLLER, f"bilinmeyen kontrol id'si: {kid}")
        _g(kid not in gorulen, f"kontrol iki kez verilmiş: {kid}")
        _g(isinstance(k.get("gecti"), bool), f"'{kid}.gecti' true/false olmalı")
        kanit = k.get("kanit") or ""
        _g(isinstance(kanit, str), f"'{kid}.kanit' metin olmalı")
        gorulen[kid] = {"id": kid, "gecti": k["gecti"], "kanit": kanit[:300]}
    eksik = [i for i in KONTROLLER if i not in gorulen]
    _g(not eksik, f"yedi kontrolün her biri tam bir kez olmalı; eksik: {', '.join(eksik)}")
    dz = o.get("duzeltmeler") or []
    _g(isinstance(dz, list) and len(dz) <= 5, "'duzeltmeler' en çok 5 öğelik liste olmalı")
    cd = []
    for d in dz:
        _g(isinstance(d, dict), "her düzeltme bir nesne olmalı")
        cid = d.get("cumle")
        _g(isinstance(cid, str) and yol.CUMLE_RE.match(cid), f"düzeltmede 'cumle' p1s1 biçiminde olmalı: {cid}")
        _g(isinstance(d.get("once"), str) and isinstance(d.get("sonra"), str), "düzeltmede 'once' ve 'sonra' metin olmalı")
        cd.append({"cumle": cid, "once": d["once"], "sonra": d["sonra"]})
    bd = _metin_sozluk(o.get("bant_duzeltmeleri"), "bant_duzeltmeleri", yol.BANTLAR)
    karar = o.get("karar")
    _g(karar in ("pass", "fix_inline", "rewrite"), "'karar' pass, fix_inline ya da rewrite olmalı")
    return {"kontroller": [gorulen[i] for i in KONTROLLER], "duzeltmeler": cd, "bant_duzeltmeleri": bd, "karar": karar}


# ---------- sözlük ----------

BU_CUMLEDE_EN_COK_KELIME = 6


def sozluk(o, lemma_beklenen: str | None = None):
    """`lemma_beklenen` verilirse (okuma sözlüğü) modelin lemması istenenden farklıysa istenen korunur (I02)."""
    o = _nesne(o)
    lemma = _metin(o.get("lemma") or lemma_beklenen or "", "lemma", 64, hedef=True)
    if lemma_beklenen and _norm(lemma) != _norm(lemma_beklenen):
        lemma = lemma_beklenen.strip()
    c = {"lemma": lemma,
         "tur": _metin(o.get("tur") or "", "tur", 40, bos_olabilir=True),
         "bu_cumlede": _metin(o.get("bu_cumlede") or "", "bu_cumlede", 80, bos_olabilir=True)}
    kelimeler = c["bu_cumlede"].split()
    _g(len(kelimeler) <= BU_CUMLEDE_EN_COK_KELIME and not (len(kelimeler) >= 4 and re.search(r"[.!?…]$", c["bu_cumlede"])),
       f"'bu_cumlede' yalnız bu kelimenin Türkçe karşılığı olmalı (en çok {BU_CUMLEDE_EN_COK_KELIME} kelime); "
       "cümleyi çevirme, kelimenin anlamını ver")
    da = o.get("diger_anlamlar") or []
    _g(isinstance(da, list) and len(da) <= 4, "'diger_anlamlar' en çok 4 öğe olmalı")
    c["diger_anlamlar"] = [_metin(x, "diger_anlamlar öğesi", 40) for x in da]
    c["not"] = _metin(o.get("not") or "", "not", 160, bos_olabilir=True)
    _g(isinstance(o.get("ozel_ad", False), bool), "'ozel_ad' true/false olmalı")
    _g(isinstance(o.get("emin", True), bool), "'emin' true/false olmalı")
    c["ozel_ad"] = bool(o.get("ozel_ad", False))
    c["emin"] = bool(o.get("emin", True))
    if not c["ozel_ad"] and c["emin"]:
        _g(bool(c["bu_cumlede"]), "'bu_cumlede' boş olamaz (emin değilsen emin: false ver)")
    return c


def sozluk_toplu(o, lemmalar: list[str]):
    o = _nesne(o)
    liste = o.get("sozluk")
    _g(isinstance(liste, list), "'sozluk' liste olmalı")
    istenen = {_norm(x) for x in lemmalar}
    c = {}
    for i, x in enumerate(liste, 1):
        try:
            s = sozluk(x)
        except Gecersiz as e:
            raise Gecersiz(f"sozluk öğesi {i}: {e}")
        if _norm(s["lemma"]) in istenen:
            c[_norm(s["lemma"])] = s
    _g(c, "istenen lemmalardan hiçbiri yanıtta yok")
    return c


# ---------- yapay zekâ kelime önerisi (hikâye isteği önizlemesi) ----------

ONERI_ANLAM_EN_COK = 60
ONERI_BANTLAR = ("A0", "A1", "A2", "B1", "B2", "C1", "C2")


def kelime_oneri(o, en_cok: int):
    """kelime_oneri çıktısı: {"kelimeler": [{lemma, anlam, bant}]}, en az 1 öğe; `en_cok` (2N+4) sonrası atılır.
    Biçim burada; bilinen, kayıtlı, işlev, bant penceresi ve tekrar süzgeci `olc.py oneri --adaylar`'dadır."""
    o = _nesne(o)
    liste = o.get("kelimeler")
    _g(isinstance(liste, list) and liste, "'kelimeler' boş olmayan bir liste olmalı")
    c = []
    for i, k in enumerate(liste[:max(1, en_cok)], 1):
        _g(isinstance(k, dict), f"kelime {i} nesne olmalı")
        lemma = _metin(k.get("lemma"), f"kelime {i} lemma", 64, hedef=True)
        anlam = _metin(k.get("anlam"), f"kelime {i} anlam", ONERI_ANLAM_EN_COK)
        bant = k.get("bant")
        _g(bant in ONERI_BANTLAR, f"kelime {i}: 'bant' A0, A1, A2, B1, B2, C1 ya da C2 olmalı (şu an {str(bant)[:20]!r})")
        c.append({"lemma": lemma, "anlam": anlam, "bant": bant})
    return c


# ---------- cümle yardımı ----------

ROLLER = {"özne", "fiil", "nesne", "tümleç", "zarf", "bağlaç", "ek/edat", "diğer"}
ZORLUK_TURLERI = {"Kelime", "Gramer", "Fiil çekimi/zaman", "Deyim/kalıp", "Bağlam/kültür"}


def _harfler(s: str) -> str:
    s = unicodedata.normalize("NFC", s).lower()
    return "".join(ch for ch in s if ch.isalnum())


def cumlede_mi(lemma: str, cumle: str) -> bool:
    """Lemma cümlede kendisiyle ya da çekimiyle geçiyor mu: Latin harflerde bir sözcüğün ilk 4 harfi (kısa lemmada
    tamamı) lemmayla başlar; diğer yazılarda gövde (son harf hariç) cümlenin harfleri içinde aranır."""
    l = _harfler(lemma)
    if not l:
        return False
    if l.isascii():
        on = l[:4]
        return any(_harfler(t).startswith(on) for t in cumle.split())
    return l[:max(1, min(4, len(l) - 1))] in _harfler(cumle)


_KISALTMALAR = {"mr", "mrs", "ms", "dr", "st", "vs", "jr", "sr", "mt", "prof", "etc"}


def cumle_sayisi(s: str) -> int:
    """Kaba cümle sayısı: nokta/ünlem/soru sonrası boşluk ve büyük harfle devam eden metin (kısaltma ve baş harf hariç);
    CJK cümle sonu işaretinden sonra devam eden metin."""
    n = 1
    for m in re.finditer(r"([.!?]+)[\"')\]”’]*\s+(?=\S)|[。！？](?=\S)", s):
        if m.group(1) == ".":
            son = re.sub(r"\W+", "", s[:m.start()].split()[-1] if s[:m.start()].split() else "")
            if son.lower() in _KISALTMALAR or (len(son) == 1 and son.isupper()):
                continue
        sonraki = s[m.end():m.end() + 1]
        if sonraki and sonraki.islower():
            continue
        n += 1
    return n


def cumle(o, mod: str, cumle_metni: str):
    o = _nesne(o)
    if mod == "ipucu":
        ks = o.get("kelimeler")
        _g(isinstance(ks, list) and len(ks) <= 6, "'kelimeler' en çok 6 öğelik liste olmalı")
        c = []
        harfler = _harfler(cumle_metni)
        for k in ks:
            _g(isinstance(k, dict), "her kelime bir nesne olmalı")
            oge = {"yuzey": _metin(k.get("yuzey"), "yuzey", 64, hedef=True), "lemma": _metin(k.get("lemma"), "lemma", 64, hedef=True),
                   "anlam": _metin(k.get("anlam"), "anlam", 80)}
            if _harfler(oge["yuzey"]) and _harfler(oge["yuzey"]) in harfler:  # cümlede olmayan yüzey atılır
                c.append(oge)
        return {"kelimeler": c}
    if mod == "ceviri":
        return {"ceviri": _metin(o.get("ceviri"), "ceviri", 400)}
    if mod == "sade":
        sade = _metin(o.get("sade"), "sade", 600, hedef=True)
        _g(_harfler(sade) != _harfler(cumle_metni), "'sade' özgün cümlenin aynısı olmamalı; daha yaygın kelimelerle yeniden söyle")
        _g(cumle_sayisi(sade) == 1, "'sade' tek cümle olmalı")
        return {"sade": sade}
    if mod == "cozumle":
        ps = o.get("parcalar")
        _g(isinstance(ps, list) and ps, "'parcalar' boş olmayan liste olmalı")
        c = []
        for p in ps:
            _g(isinstance(p, dict), "her parça bir nesne olmalı")
            rol = p.get("rol")
            _g(rol in ROLLER, f"'rol' şunlardan biri olmalı: {', '.join(sorted(ROLLER))}")
            c.append({"metin": _metin(p.get("metin"), "metin", 600, hedef=True), "rol": rol, "tr": _metin(p.get("tr") or "", "tr", 200, True)})
        # Parçaların birleşimi cümleye eşit olmalı (boşluk ve noktalama hariç).
        _g(_harfler("".join(p["metin"] for p in c)) == _harfler(cumle_metni),
           "parçaların birleşimi cümlenin kendisine eşit olmalı (sırayla, eksiksiz)")
        return {"parcalar": c, "turkce_sirasi": _metin(o.get("turkce_sirasi") or "", "turkce_sirasi", 400, True),
                "not": _metin(o.get("not") or "", "not", 160, True)}
    if mod == "anlamadim":
        zt = o.get("zorluk_turu")
        _g(zt in ZORLUK_TURLERI, f"'zorluk_turu' şunlardan biri olmalı: {', '.join(sorted(ZORLUK_TURLERI))}")
        de = o.get("deftere_ekle") or []
        _g(isinstance(de, list) and len(de) <= 2, "'deftere_ekle' en çok 2 öğe olmalı")
        oneri = [{"lemma": _metin(d.get("lemma") if isinstance(d, dict) else None, "lemma", 64, hedef=True),
                  "anlam": _metin(d.get("anlam") if isinstance(d, dict) else None, "anlam", 200)} for d in de]
        return {"zorluk_turu": zt, "aciklama": _metin(o.get("aciklama"), "aciklama", 350),
                "ceviri": _metin(o.get("ceviri") or "", "ceviri", 300, True),
                "deftere_ekle": [d for d in oneri if cumlede_mi(d["lemma"], cumle_metni)]}  # cümlede olmayan öneri atılır
    raise Gecersiz(f"bilinmeyen mod: {mod}")


# ---------- test bankaları ----------

def merdiven_kovalari() -> list[dict]:
    """Yarım oktavlık kovalar: k = [2^(k/2), 2^((k+1)/2)), 8 ile 12.000 arası (karar 3)."""
    kovalar, k = [], 6
    while 2 ** (k / 2) < yol.MERDIVEN_UST:
        alt = max(yol.MERDIVEN_ALT, round(2 ** (k / 2)))
        ust = min(yol.MERDIVEN_UST, round(2 ** ((k + 1) / 2)))
        kovalar.append({"k": k, "alt": alt, "ust": ust})
        k += 1
    return kovalar


def _kelime_re(dil: str):
    """Banka kelime biçimi; istem notu (akis_olcum.bicim_notu) aynı sınırı söyler. İngilizcede 2 harf: en sık fiiller ("go")."""
    return re.compile(r"^[a-z]{2,14}$") if dil == "en" else re.compile(r"^[^\W\d_]{2,20}$")


def merdiven_banka(o, dil: str, kullanilan: list | None = None, kovalar: list | None = None):
    o = _nesne(o)
    tanim = {k["k"]: k for k in (kovalar or [dict(k, k=i) for i, k in enumerate(merdiven_kovalari(), 1)])}
    islev = yol.sabitler()["ISLEV"].get(dil, frozenset())
    rx = _kelime_re(dil)
    ks = o.get("kovalar")
    _g(isinstance(ks, list), "'kovalar' liste olmalı")
    gorulen: dict = {}
    tum: set = set()
    for kv in ks:
        _g(isinstance(kv, dict) and isinstance(kv.get("k"), int) and kv["k"] in tanim, "her kova istemdeki 'k' değerini taşımalı")
        _g(kv["k"] not in gorulen, f"kova iki kez verilmiş: k={kv['k']}")
        ham = kv.get("kelimeler")
        _g(isinstance(ham, list), f"kova {kv['k']}: 'kelimeler' liste olmalı")
        temiz = []
        for w in ham:
            _g(isinstance(w, str), f"kova {kv['k']}: kelimeler metin olmalı")
            w = w.strip().lower() if dil == "en" else w.strip()
            _g(rx.match(w), f"kova {kv['k']}: '{w}' kelime biçimine uymuyor")
            _g(w not in islev, f"kova {kv['k']}: '{w}' işlev kelimesi, kullanılmaz")
            _g(w not in tum, f"'{w}' birden çok kez geçiyor (kovalar arası tekrar yok)")
            tum.add(w)
            temiz.append(w)
        _g(len(temiz) >= 12, f"kova {kv['k']}: tam 12 kelime gerekli (şu an {len(temiz)})")
        gorulen[kv["k"]] = temiz[:12]
    eksik = [k for k in tanim if k not in gorulen]
    _g(not eksik, f"eksik kovalar: {', '.join(map(str, eksik))}")
    sh = o.get("sahteler")
    _g(isinstance(sh, list), "'sahteler' liste olmalı")
    sahteler = []
    for w in sh:
        _g(isinstance(w, str), "sahte kelimeler metin olmalı")
        w = w.strip().lower() if dil == "en" else w.strip()
        _g(rx.match(w), f"sahte '{w}' kelime biçimine uymuyor")
        _g(w not in tum and w not in islev, f"sahte '{w}' gerçek listede ya da işlev kelimesi")
        if w not in sahteler:
            sahteler.append(w)
    _g(len(sahteler) >= 24, f"24 farklı sahte kelime gerekli (şu an {len(sahteler)})")
    return {"dil": dil,
            "kovalar": [{"alt": tanim[k]["alt"], "ust": tanim[k]["ust"], "kelimeler": gorulen[k]} for k in sorted(tanim)],
            "sahteler": sahteler[:24], "kullanilan": list(kullanilan or [])}


def gramer_seviyeleri(baslangic: str) -> list[str]:
    s = baslangic if baslangic in yol.GRAMER_SEVIYELERI[:-1] else ("A1" if baslangic in ("A0", None, "") else "C1")
    return yol.GRAMER_SEVIYELERI[yol.GRAMER_SEVIYELERI.index(s):]


def gramer_banka(o, baslangic: str):
    o = _nesne(o)
    sev = gramer_seviyeleri(baslangic)
    ss = o.get("sorular")
    _g(isinstance(ss, list), "'sorular' liste olmalı")
    seviyeye: dict = {s: [] for s in sev}
    for i, q in enumerate(ss, 1):
        _g(isinstance(q, dict), f"soru {i} nesne olmalı")
        s = q.get("seviye")
        if s not in seviyeye:
            continue
        c = _metin(q.get("cumle"), f"soru {i} cumle", 300, hedef=True)
        _g(c.count("___") == 1, f"soru {i}: cümlede tam bir '___' boşluğu olmalı")
        sec = q.get("secenekler")
        _g(isinstance(sec, list) and len(sec) == 3, f"soru {i}: tam 3 seçenek olmalı")
        sec = [_metin(x, f"soru {i} seçenek", 60, hedef=True) for x in sec]
        _g(len({x.lower() for x in sec}) == 3, f"soru {i}: seçenekler birbirinden farklı olmalı")
        d = q.get("dogru")
        _g(isinstance(d, int) and not isinstance(d, bool) and 0 <= d <= 2, f"soru {i}: 'dogru' 0, 1 ya da 2 olmalı")
        seviyeye[s].append({"seviye": s, "cumle": c, "secenekler": sec, "dogru": d,
                            "yapi": _metin(q.get("yapi") or "", f"soru {i} yapi", 80, True, hedef=True)})
    az = [s for s, l in seviyeye.items() if len(l) < 4]
    _g(not az, f"her seviye için 4 soru gerekli; eksik: {', '.join(az)}")
    return {s: l[:4] for s, l in seviyeye.items()}
