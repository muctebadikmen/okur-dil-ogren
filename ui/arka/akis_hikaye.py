"""Hikâye işi: plan, yaz, ölç, etiket, revize, kontrol, yeniden yaz, kabul (docs/arayuz-plani.md §3.6).

Kodun kararları (olc.py çıkış kodları ve `kontrol_karari`) akışı yönetir; modelin `karar` alanı
kullanılmaz. Kontrolcü yazardan ayrı bir `claude -p` sürecidir (temiz bağlam, oturum kaydı yok).
Bozuk kontrolcü çıktısı olc.py'ye verilmez (bir kez yeniden çağrılır), böylece kodun 2 turluk
sınırını harcamaz. `veri/`'ye yalnız son adımda `kayit.py hikaye-kabul` yazar; iş başarısızsa
`veri/` değişmemiştir (istekteki "şu kelimeler geçsin" kelimelerinin kuyruğa alınması hariç).
"""
from __future__ import annotations

import hashlib
import json
import re

from . import arac, dogrula, girdi, isler, istem, model, yol
from .akis_kelime import kelime_dogrula
from .arac import ApiHatasi
from .isler import IsHatasi

TURLER = {"tek", "bolumlu", "kararli", "egitici", "bilgilendirici"}
ODAKLAR = {"zayiflayan"}
SECIM_RE = re.compile(r"^[A-Za-z0-9_-]{1,20}$")
KURAL_RE = re.compile(r"^[a-z0-9-]{1,60}$")
ADIMLAR = [("plan", "Plan"), ("yaz", "Hikâye yazılıyor"), ("olc", "Ölçüm"), ("etiket", "Etiket"), ("revize", "Düzeltme"),
           ("kontrol", "Kontrol"), ("yeniden_yaz", "Yeniden yazım"), ("kabul", "Kabul")]
ETIKET_SINIRI = 3
REVIZE_SINIRI = 2
PLAN_ALANLARI = ("seviye", "kelime_hedefi", "uzunluk_araligi", "hedef_kapsama", "alt_sinir", "hedef_kullanim", "hedefler",
                 "yeni_butcesi_K", "tekrar_kelimeleri", "cumle_tavani", "kelime_blogu", "son_basliklar", "seri",
                 "ilgi_alanlari", "hedef")
TUR_NOTU = {
    "tek": "Tür: tek (tam bir hikâye). `seri_ozet_tr` ve `secenekler` null.",
    "bolumlu": "Tür: bolumlu. `seri_ozet_tr`: şimdiye kadarki olayların en çok 400 karakterlik Türkçe özeti (zorunlu); `secenekler` null.",
    "kararli": "Tür: kararli (bir karardan hemen önce bitir). `secenekler`: 2-3 öğe {\"id\": \"a\", \"etiket\": \"<hedef dilde, en çok 120 karakter>\", \"ipucu\": \"<en çok 160 karakter>\"}; `seri_ozet_tr` zorunlu (en çok 400 karakter Türkçe).",
    "egitici": "Tür: egitici (bir şeyi adım adım öğret). `seri_ozet_tr` ve `secenekler` null.",
    "bilgilendirici": "Tür: bilgilendirici (gerçek bilgi, uydurmayı gerçek gibi sunma). `seri_ozet_tr` ve `secenekler` null.",
}

_YAZAR_SEMA = {"type": "object", "required": ["plan_adimlari", "baslik", "paragraflar", "hedef_anlamlar", "lemmalar", "bantlar"],
               "properties": {"plan_adimlari": {"type": "array", "items": {"type": "string"}}, "baslik": {"type": "string"},
                              "konu": {"type": "string"},
                              "paragraflar": {"type": "array", "items": {"type": "array", "items": {"type": "string"}}},
                              "hedef_anlamlar": {"type": "object"}, "lemmalar": {"type": "object"},
                              "ozel_adlar": {"type": "array", "items": {"type": "string"}}, "bantlar": {"type": "object"},
                              "seri_ozet_tr": {"type": ["string", "null"]}, "secenekler": {"type": ["array", "null"]}}}
_REVIZE_SEMA = {"type": "object", "required": ["paragraflar", "lemmalar", "bantlar", "hedef_anlamlar"],
                "properties": {"paragraflar": {"type": "array", "items": {"type": "array", "items": {"type": "string"}}},
                               "lemmalar": {"type": "object"}, "ozel_adlar": {"type": "array", "items": {"type": "string"}},
                               "bantlar": {"type": "object"}, "hedef_anlamlar": {"type": "object"}}}
_KONTROL_SEMA = {"type": "object", "required": ["kontroller", "duzeltmeler", "bant_duzeltmeleri", "karar"],
                 "properties": {"kontroller": {"type": "array", "items": {"type": "object", "required": ["id", "gecti"], "properties": {
                     "id": {"type": "string"}, "gecti": {"type": "boolean"}, "kanit": {"type": "string"}}}},
                     "duzeltmeler": {"type": "array", "items": {"type": "object", "properties": {
                         "cumle": {"type": "string"}, "once": {"type": "string"}, "sonra": {"type": "string"}}}},
                     "bant_duzeltmeleri": {"type": "object"}, "karar": {"type": "string", "enum": ["pass", "fix_inline", "rewrite"]}}}
_ETIKET_SEMA = {"type": "object", "required": ["bantlar"], "properties": {"bantlar": {"type": "object"}, "lemmalar": {"type": "object"}}}


# ---------- uç ----------

YENI_SAYI_UST = 8
YENI_KAYNAKLAR = {"havuz", "yapay", "karisik"}
ONIZLEME_KAYNAKLARI = {"havuz", "yapay"}
ANLAM_EN_COK = 60
HARIC_EN_COK = 50


def _kelime_listesi(g, ad: str, en_cok: int = 10) -> list:
    kel = g.get(ad) or []
    if not isinstance(kel, list) or len(kel) > en_cok or not all(isinstance(k, str) and 0 < len(k.strip()) <= 64 for k in kel):
        girdi.gecersiz(f"'{ad}' en çok {en_cok} kelimelik bir liste olmalı (her biri en çok 64 karakter)")
    for k in kel:
        kelime_dogrula(k)
    return list(dict.fromkeys(k.strip().lower() for k in kel if "," not in k))


def _anlamlar(g, kelimeler: list) -> dict:
    """{lemma: anlam}: anahtarlar `kelimeler`in alt kümesi, anlam en çok 60 karakter Türkçe (uzun tire temizlenir)."""
    a = g.get("anlamlar")
    if a is None:
        return {}
    if not isinstance(a, dict):
        girdi.gecersiz("'anlamlar' {kelime: anlam} nesnesi olmalı")
    kume, c = set(kelimeler), {}
    for k, v in a.items():
        L = k.strip().lower() if isinstance(k, str) else k
        if L not in kume:
            girdi.gecersiz(f"'anlamlar' yalnız 'kelimeler' içindeki kelimeler için verilir: {str(k)[:64]}")
        if not isinstance(v, str) or not v.strip() or len(v.strip()) > ANLAM_EN_COK:
            girdi.gecersiz(f"'anlamlar.{L}' en çok {ANLAM_EN_COK} karakterlik boş olmayan metin olmalı")
        c[L] = dogrula._tr(v.strip())
    return c


def _ortak_secenekler(g, d):
    uz = girdi.secim(g, "uzunluk", girdi.UZUNLUKLAR, zorunlu=False)
    zr = girdi.secim(g, "zorluk", girdi.ZORLUKLAR, zorunlu=False)
    konu = girdi.metin(g, "konu", 200, zorunlu=False)
    seri = g.get("seri")
    if seri is not None:
        seri = girdi.hikaye_id(g, d, "seri")
    sev = girdi.secim(g, "seviye", set(yol.sabitler()["SEVIYELER"]), zorunlu=False)
    return uz, zr, konu, seri, sev


def _oneri_bayraklari(uz=None, zr=None, sev=None, seri=None) -> list:
    args = []
    for bayrak, deger in (("--uzunluk", uz), ("--zorluk", zr), ("--seviye", sev), ("--seri", seri)):
        if deger:
            args += [bayrak, deger]
    return args


def _oneri_arac(d, *args) -> dict:
    """olc.py oneri (model yok, salt okunur). Kullanım hatası 400, diğer araç hatası 500."""
    return arac.json_al("olc.py", "oneri", "--dil", d, *args, *arac.anki_bayragi(), zaman=60)


GRAMER_UST = 3  # bir hikâyede ağırlık verilecek en çok kural (GRAMER-AKIS)


def gramer_kurallari(d: str, g: dict) -> list:
    """İstekteki `gramer_kurallar` (0-3 kimlik). Eski tek `gramer_kural` tek öğeli listeye çevrilir (sohbet yolu, eski istemciler).
    Her kural o dilin verisinde olmalı ve öğrenilmiş olmalı (`gramer.py durum`); yeni kural hikâyede değil Gramer'de öğrenilir."""
    liste = g.get("gramer_kurallar")
    if liste is None:
        liste = []
    elif not isinstance(liste, list):
        girdi.gecersiz("'gramer_kurallar' kural kimliklerinden oluşan bir liste olmalı")
    tek = g.get("gramer_kural")
    if tek is not None:
        liste = [tek, *liste]
    ids = []
    for kid in liste:
        if not isinstance(kid, str) or not KURAL_RE.match(kid):
            girdi.gecersiz("Gramer kuralı geçerli bir kural kimliği olmalı.")
        if kid not in ids:
            ids.append(kid)
    if len(ids) > GRAMER_UST:
        girdi.gecersiz(f"En çok {GRAMER_UST} gramer kuralı seçebilirsin.")
    if not ids:
        return []
    kod, dur, _ = arac.calistir("gramer.py", "durum", "--dil", d, zaman=30)
    if kod != 0 or not isinstance(dur, dict) or not dur.get("destek"):
        girdi.gecersiz("Bu dil için gramer kuralı yok.")
    kurallar = {k["id"]: k for k in dur.get("kurallar") or []}
    for kid in ids:
        k = kurallar.get(kid)
        if not k:
            girdi.gecersiz("Bu dilde böyle bir gramer kuralı yok.")
        if k.get("durum") != "ogrendim":
            girdi.gecersiz(f"'{k.get('ad')}' kuralını henüz öğrenmedin; önce Gramer'den öğren.")
    return ids


def _gramer_plan_blogu(d: str, kid: str) -> dict:
    """Yazara giden kural verisi (`gramer.py kural`): kalıp ve en çok 2 hedef dil örneği (Türkçesi gitmez)."""
    kod, k, err = arac.calistir("gramer.py", "kural", "--dil", d, "--id", kid, zaman=30)
    if kod != 0 or not isinstance(k, dict):
        raise _arac_hatasi(err)
    return {"id": k["id"], "ad_hedef": k.get("ad_hedef"), "kalip": k.get("kalip"),
            "ornekler": [o.get("t") for o in (k.get("ornekler") or [])[:2]]}


def yeni(g):
    d = girdi.dil(g)
    tur = girdi.secim(g, "tur", TURLER, zorunlu=False, varsayilan="tek")
    uz, zr, konu, seri, sev = _ortak_secenekler(g, d)
    kel = _kelime_listesi(g, "kelimeler")
    secim = g.get("secim")
    if secim is not None and (not isinstance(secim, str) or not SECIM_RE.match(secim)):
        girdi.gecersiz("geçersiz seçim id")
    odak = g.get("odak")
    if odak is not None and (not isinstance(odak, str) or odak not in ODAKLAR):
        girdi.gecersiz("'odak' yalnız 'zayiflayan' olabilir")
    gramer = gramer_kurallari(d, g)
    yeni_sayi = girdi.tamsayi(g, "yeni_sayi", 0, YENI_SAYI_UST, zorunlu=False)
    if yeni_sayi is not None:
        kaynak = girdi.secim(g, "kaynak", YENI_KAYNAKLAR, zorunlu=False)
        kendi = _kelime_listesi(g, "kendi")
        anlamlar = _anlamlar(g, kel)
    girdi.model_gerekli()
    if not _olcum_var(d):  # iş açılmadan söyle: öğrenci plan adımında beklemesin
        raise ApiHatasi(409, "olcum_gerekli", "Önce seviyeni ölçelim; kelime tahmini yok.")
    istek = {"dil": d, "tur": tur, "uzunluk": uz, "zorluk": zr, "konu": konu, "kelimeler": kel, "seri": seri,
             "secim": secim, "seviye": sev}
    if odak:
        istek["odak"] = odak
    if gramer:
        istek["gramer_kurallar"] = gramer
    if yeni_sayi is not None:
        tavan = _oneri_arac(d, "--sayi", "0", "--kaynak", "havuz", *_oneri_bayraklari(uz, zr, sev, seri))["tavan"]
        if yeni_sayi > tavan:
            girdi.gecersiz(f"Bu uzunluğa en çok {tavan} yeni kelime sığar.", {"tavan": tavan})
        istek.update({"yeni_sayi": yeni_sayi, "kaynak": kaynak, "anlamlar": anlamlar, "kendi": kendi})
    is_ = isler.Is("hikaye", "uzun", istek, calis, adimlar=ADIMLAR)
    is_.sayaclar = {"revize": f"0/{REVIZE_SINIRI}", "kontrol": "0/2"}
    try:
        is_ = isler.calistirici().ekle(is_)
    except isler.Mesgul as m:
        raise ApiHatasi(409, "mesgul", "Başka bir hazırlık sürüyor; bitince tekrar dene.", m.ayrinti)
    return 202, {"is_id": is_.id}


# ---------- yardımcılar ----------

def _olcum_var(d) -> bool:
    """Kelime tahmini var mı (olc.py plan'ın `uyari` koşuluyla aynı kaynak: ortak.kelime_tahmini; özette kelime_tahmini)."""
    return bool((girdi.ozet_al(d, False) or {}).get("kelime_tahmini"))


def _oku(p):
    return json.loads(p.read_text(encoding="utf-8"))


def _cumleler(t) -> dict:
    return {f"p{pi}s{si}": c for pi, p in enumerate(t["paragraflar"], 1) for si, c in enumerate(p, 1)}


def _dil_adi(d):
    return yol.sabitler()["DILLER"][d][0]


def _arac_hatasi(err) -> IsHatasi:
    return IsHatasi("arac", None, {"stderr": arac._temiz(err)[:300]})


def _kuyruga_al(d, kelimeler):
    """Skill adım 1: "şu kelimelerle yaz" -> önce her kelime kuyruğa (sonra, kaynak manuel)."""
    dur = arac.json_al("kayit.py", "durumlar", "--dil", d, "--anki-yok")
    k = dur.get("kelimeler") or {}
    olaylar = [{"olay": "sonra", "lemma": w, "kaynak": "manuel"} for w in kelimeler if not (k.get(w) or {}).get("durum")]
    if olaylar:
        arac.json_al("kayit.py", "kelime", "--dil", d, "--json", "-", girdi=json.dumps(olaylar, ensure_ascii=False), yazar=True)
        girdi.ozet_sil()


def taslak_kur(plan: dict, ist: dict, c: dict) -> dict:
    """Sunucu taslağı kurar: plan alanları plan.json'dan kopyalanır, yaratıcı alanlar modelden (§3.6 yaz)."""
    seri = None
    if plan.get("seri"):
        seri = {"id": plan["seri"]["id"], "bolum": plan["seri"]["sonraki_bolum"], "ozet_tr": c.get("seri_ozet_tr")}
    elif ist["tur"] in ("bolumlu", "kararli"):
        seri = {"id": None, "bolum": 1, "ozet_tr": c.get("seri_ozet_tr")}
    t = {"surum": 1, "dil": plan["dil"], "baslik": c["baslik"], "tur": ist["tur"], "konu": c.get("konu") or ist.get("konu"),
         "seviye": plan["seviye"], "uzunluk": plan["uzunluk"],
         "plan": {k: plan.get(k) for k in ("kelime_hedefi", "hedef_kapsama", "alt_sinir", "hedef_kullanim", "yeni_butcesi_K")},
         "hedef_kelimeler": [h["lemma"] for h in plan.get("hedefler") or []],
         "hedef_anlamlar": c["hedef_anlamlar"], "tekrar_kelimeleri": plan.get("tekrar_kelimeleri") or [],
         "paragraflar": c["paragraflar"], "lemmalar": {k.lower(): v for k, v in c["lemmalar"].items()},
         "ozel_adlar": c["ozel_adlar"], "bantlar": c["bantlar"], "seri": seri,
         "secenekler": c.get("secenekler") if ist["tur"] == "kararli" else None}
    gk = _istek_kurallari(ist)
    if gk:
        t["gramer_kurallar"] = gk  # yalnız kimlikler; hikaye-kabul olduğu gibi saklar
    ya = plan.get("yeni_ayar")
    if ya:  # öğrencinin isteği (K10-A); taslak_ozeti alanlarına girmez, hikaye-kabul olduğu gibi saklar
        t["yeni_kelime"] = {"istenen": ya.get("istenen"), "kaynak": ya.get("kaynak"),
                            "hedef_kaynaklari": {h["lemma"]: h.get("kaynak") for h in plan.get("hedefler") or []}}
    return t


def _istek_kurallari(ist) -> list:
    """İş kaydındaki kural kimlikleri; eski (G-C) kayıtta tek `gramer_kural` olabilir."""
    gk = list(ist.get("gramer_kurallar") or [])
    if not gk and isinstance(ist.get("gramer_kural"), str):
        gk = [ist["gramer_kural"]]
    return gk


def _istek_blogu(plan, ist):
    b = {"tur": ist["tur"], "konu": ist.get("konu")}
    s = plan.get("seri")
    if s:
        b["onceki_bolum_ozeti"] = s.get("onceki_ozet")
        if s.get("secim"):
            secilen = next((x for x in s.get("secenekler") or [] if x.get("id") == s["secim"]), None)
            b["secilen_secenek"] = secilen or s["secim"]
    return istem.blok("istek", b)


# Öğrencinin hedefi: ham anahtar ("is") modelde İngilizce "is" ile karışır; Türkçe etiket ve tek satır etki gider (I07).
HEDEF_ETKI = {
    "gunluk_konusma": ("Günlük konuşma", "günlük konuşma dili, kısa diyaloglar, sık kullanılan kalıplar"),
    "seyahat": ("Seyahat", "yolculuk, konaklama, yol sorma gibi durumlar ve işe yarar kalıplar"),
    "is": ("İş", "resmî üslup, bilgi verici ya da eğitici öğeler"),
    "akademik": ("Akademik", "açıklayıcı, makale benzeri üslup; kavram ve neden-sonuç anlatımı"),
    "dizi_film": ("Dizi ve film", "diyalog ağırlıklı, konuşma dili, sahne ve duygu"),
    "kitap": ("Kitap", "anlatı ağırlıklı, betimleme ve akıcı kurgu"),
    "genel": ("Genel", "belirli bir üslup yok"),
}


def hedef_blogu(hedef) -> dict | None:
    """profil.hedef -> {"birincil": "İş", "ikincil": ["Seyahat"], "etki": "İş: resmî üslup..."} (hedef yoksa None)."""
    if not isinstance(hedef, dict) or not hedef.get("birincil"):
        return None
    ad = lambda k: HEDEF_ETKI.get(k, (str(k), ""))[0]  # noqa: E731
    b = hedef["birincil"]
    etki = HEDEF_ETKI.get(b)
    cikti = {"birincil": ad(b), "ikincil": [ad(k) for k in hedef.get("ikincil") or []]}
    if etki and b != "genel":
        cikti["etki"] = f"{etki[0]}: {etki[1]}"
    return cikti


def _plan_blogu(plan):
    v = {k: plan.get(k) for k in PLAN_ALANLARI}
    v["hedef"] = hedef_blogu(plan.get("hedef"))
    if plan.get("gramer_kurallar"):  # yazara ipucu (kontrolcüye gitmez)
        v["gramer_kurallar"] = plan["gramer_kurallar"]
    return istem.blok("plan", v)


def _yazar_dogrula(plan, tur):
    return lambda o: dogrula.yazar(o, plan, tur)


# ---------- aşamalar ----------

def _yaz(is_, plan, ist):
    sistem = istem.yazar_sistemi()
    _, govde = istem.doldur("yazar_istek", dil_adi=_dil_adi(plan["dil"]), plan=_plan_blogu(plan),
                            istek=_istek_blogu(plan, ist), tur_notu=TUR_NOTU[ist["tur"]])
    return model.cagir("yazar", sistem, govde, _yazar_dogrula(plan, ist["tur"]), is_=is_, sema=_YAZAR_SEMA)


def _etiket(is_, p):
    is_.asamaya_gec("etiket", etiket="Etiket")
    t = _oku(p)
    o = t.get("olcum") or {}
    cum = _cumleler(t)
    bandsiz = set(o.get("bandsiz") or [])
    veri = [{"lemma": b["lemma"], "bicimler": b.get("bicimler"), "cumleler": [cum.get(c) for c in (b.get("cumleler") or [])[:2]]}
            for b in o.get("bilinmeyen_lemmalar") or [] if b.get("lemma") in bandsiz]
    sistem, govde = istem.doldur("etiket", dil_adi=_dil_adi(t["dil"]), veri=istem.blok("bandsiz", veri))
    dil = t["dil"]
    c = model.cagir("etiket", sistem, govde, lambda o: dogrula.etiket(o, dil), is_=is_, sema=_ETIKET_SEMA)
    t = _oku(p)
    bant = t.setdefault("bantlar", {})
    for k, v in c["bantlar"].items():
        bant.setdefault(k.lower(), v)
    lem = t.setdefault("lemmalar", {})
    for k, v in c["lemmalar"].items():
        lem.setdefault(k.lower(), v)
    isler.yaz_json(p, t)


def revize_birlestir(onceki: list, yeni: list, ihlaller: list) -> list:
    """Revize çıktısını özgün metinle birleştirir (I09): yalnız `ihlaller`de adı geçen cümlelerin yeni hâli alınır,
    ihlalsiz cümleler özgün metinden geri konur. Hedef kısa ihlali (cümle kimliği yok) yeri belirtmez: bu durumda
    hiçbir cümle geri konmaz. Paragraf şekli (cümle sayısı) değiştiyse hizalama yapılamaz: ihlalsiz paragraf bütünüyle
    özgünden, ihlalli paragraf yeni hâliyle alınır."""
    if any(not i.get("id") for i in ihlaller or []):
        return yeni
    izinli = {i["id"] for i in ihlaller or []}
    cikti = []
    for pi in range(1, max(len(onceki), len(yeni)) + 1):
        eski = onceki[pi - 1] if pi <= len(onceki) else None
        par = yeni[pi - 1] if pi <= len(yeni) else None
        ihlalli = any(f"p{pi}s{si}" in izinli for si in range(1, (len(eski) if eski else 0) + 1))
        if eski is None:
            cikti.append(par)
        elif par is None or (len(par) != len(eski) and not ihlalli):
            cikti.append(list(eski))
        elif len(par) != len(eski):
            cikti.append(par)
        else:
            cikti.append([par[si - 1] if f"p{pi}s{si}" in izinli else eski[si - 1] for si in range(1, len(eski) + 1)])
    return cikti


def _revize(is_, plan, p, r):
    is_.asamaya_gec("revize", etiket="Düzeltme")
    t = _oku(p)
    sistem_ek, _ = istem.sablon("revize")
    dil_verisi = {k: t.get(k) for k in ("hedef_kelimeler", "hedef_anlamlar", "lemmalar", "ozel_adlar", "bantlar")}
    _, govde = istem.doldur("revize", plan=_plan_blogu(plan), cumleler=istem.blok("cumleler", _cumleler(t)),
                            ihlaller=istem.blok("ihlaller", r.get("ihlaller") or []),
                            dil_verisi=istem.blok("dil_verisi", dil_verisi))
    c = model.cagir("revize", istem.yazar_sistemi() + "\n\n" + sistem_ek, govde, lambda o: dogrula.revize(o, plan),
                    is_=is_, sema=_REVIZE_SEMA)
    t = _oku(p)
    t["paragraflar"] = revize_birlestir(t["paragraflar"], c["paragraflar"], r.get("ihlaller") or [])
    t["lemmalar"] = {**(t.get("lemmalar") or {}), **{k.lower(): v for k, v in c["lemmalar"].items()}}
    t["bantlar"] = {**(t.get("bantlar") or {}), **c["bantlar"]}
    t["ozel_adlar"] = list(dict.fromkeys((t.get("ozel_adlar") or []) + c["ozel_adlar"]))
    t["hedef_anlamlar"] = {**(t.get("hedef_anlamlar") or {}), **c["hedef_anlamlar"]}
    isler.yaz_json(p, t)


def _olc(is_, p, *ek):
    is_.asamaya_gec("olc", etiket="Ölçüm")
    return arac.calistir("olc.py", "olc", "--taslak", p, *ek, *arac.anki_bayragi(), zaman=120)


def _olc_dongusu(is_, plan, p, durum) -> dict:
    """Skill adım 4: çıkış 4 etiket (revize sayılmaz, en çok 3), çıkış 1 revize (en çok 2, sonra --son-tur)."""
    son_tur = False
    while True:
        kod, r, err = _olc(is_, p, *(["--son-tur"] if son_tur else []))
        if kod == 0:
            return r
        if kod == 4:
            durum["etiket"] += 1
            if durum["etiket"] > ETIKET_SINIRI:
                raise IsHatasi("etiket", None, {"bandsiz": (r or {}).get("bandsiz") if isinstance(r, dict) else None})
            _etiket(is_, p)
            continue
        if kod == 1 and isinstance(r, dict):
            if son_tur:
                raise IsHatasi("olc", None, {"karar": r.get("karar")})
            if durum["revize"] >= REVIZE_SINIRI:
                son_tur = True
                continue
            durum["revize"] += 1
            is_.sayac("revize", f"{durum['revize']}/{REVIZE_SINIRI}")
            _revize(is_, plan, p, r)
            continue
        raise _arac_hatasi(err)


def _kontrolcu_istemi(t, plan=None) -> str:
    """`hedef_anlamlar` taslaktan; `cumle_tavani` ve `ogrenci_bandi` plandan (I08). Çıktı şeması değişmez."""
    o = t.get("olcum") or {}
    veri = {k: t.get(k) for k in ("dil", "baslik", "tur", "seviye", "hedef_kelimeler", "hedef_anlamlar", "tekrar_kelimeleri", "seri",
                                  "secenekler", "lemmalar", "ozel_adlar", "bantlar")}
    plan = plan or {}
    veri["cumle_tavani"] = plan.get("cumle_tavani")
    veri["ogrenci_bandi"] = (plan.get("kelime_blogu") or {}).get("ogrenci_bandi")
    veri["cumleler"] = _cumleler(t)
    veri["olcum"] = {"kapsama": o.get("kapsama"), "uyum": o.get("uyum"),
                     "bilinmeyen_lemmalar": [f"{b['lemma']} ({b['sebep']})" for b in o.get("bilinmeyen_lemmalar") or []],
                     "hedef_kullanim": o.get("hedef_kullanim"), "uzun_cumleler": o.get("uzun_cumleler")}
    _, govde = istem.doldur("kontrolcu_istek", taslak=istem.blok("taslak", veri))
    return govde


def _yeniden_yaz(is_, plan, ist, p, bayraklar):
    is_.asamaya_gec("yeniden_yaz", etiket="Yeniden yazım")
    t = _oku(p)
    sistem_ek, _ = istem.sablon("yeniden_yaz")
    _, govde = istem.doldur("yeniden_yaz", plan=_plan_blogu(plan), istek=_istek_blogu(plan, ist),
                            onceki=istem.blok("onceki_metin", {"baslik": t.get("baslik"), "cumleler": _cumleler(t)}),
                            bayraklar=istem.blok("kalan_bayraklar", [{"id": b.get("id"), "kanit": b.get("kanit")} for b in bayraklar]),
                            tur_notu=TUR_NOTU[ist["tur"]])
    c = model.cagir("yeniden_yaz", istem.yazar_sistemi() + "\n\n" + sistem_ek, govde, _yazar_dogrula(plan, ist["tur"]),
                    is_=is_, sema=_YAZAR_SEMA)
    yeni_t = taslak_kur(plan, ist, c)
    yeni_t["kontrol"] = t.get("kontrol")  # kontrolcü tur sayacı korunur (kod 3. turu reddeder)
    isler.yaz_json(p, yeni_t)


def _notlar(t, kabul) -> list:
    n = []
    bc = (t.get("olcum") or {}).get("bant_catismasi") or {}
    if bc:
        n.append("Ölçüm notu: şu kelimelerin bandı önceden kayıtlı değerle ölçüldü: " + ", ".join(sorted(bc)) + ".")
    kd = kabul.get("kontrolcu_bant_duzeltmesi") or {}
    if kd:
        n.append("Ölçüm notu: kontrolcü şu kelimelerin bandını düzeltti: " +
                 ", ".join(f"{L} ({v.get('once') or 'yok'} yerine {v.get('sonra')})" for L, v in sorted(kd.items())) + ".")
    return n


def calis(is_):
    k = is_.klasor
    k.mkdir(parents=True, exist_ok=True)
    ist = is_.istek
    d = ist["dil"]
    # plan
    is_.asamaya_gec("plan")
    yeni_mod = ist.get("yeni_sayi") is not None
    if yeni_mod:
        # K10-A: yalnız öğrencinin kendi eklediği kelimeler yazımdan önce Öğreneceklerim'e girer (V11);
        # havuzdan ve yapay zekâdan gelen hedefler kaydedilmez (ilk kayıt bitiş listesinde).
        kendi = ist.get("kendi") or []
        if kendi:
            _kuyruga_al(d, kendi)
        hedef_kel = list(dict.fromkeys((ist.get("kelimeler") or []) + kendi))
        anlamlar = ist.get("anlamlar") or {}
        bilgi = {L: {"anlam": anlamlar.get(L),
                     "kaynak": "elle" if L in kendi else ("yapay" if L in anlamlar else "havuz")} for L in hedef_kel}
        isler.yaz_json(k / "hedef-bilgi.json", bilgi)
    elif ist.get("kelimeler"):
        _kuyruga_al(d, ist["kelimeler"])
    args = ["plan", "--dil", d]
    for bayrak, alan in (("--uzunluk", "uzunluk"), ("--zorluk", "zorluk"), ("--seviye", "seviye"),
                         ("--seri", "seri"), ("--secim", "secim")):
        if ist.get(alan):
            args += [bayrak, ist[alan]]
    if yeni_mod:
        args += ["--yeni-sayi", str(ist["yeni_sayi"]), "--hedef-bilgi", k / "hedef-bilgi.json"]
        if hedef_kel:
            args += ["--kelimeler", ",".join(hedef_kel)]
        if ist.get("kaynak"):
            args += ["--yeni-kaynak", ist["kaynak"]]
    elif ist.get("kelimeler"):
        args += ["--kelimeler", ",".join(ist["kelimeler"])]
    if ist.get("odak"):
        args += ["--tekrar-odak", ist["odak"]]
    kod, plan, err = arac.calistir("olc.py", *args, *arac.anki_bayragi(), zaman=120)
    if kod != 0 or not isinstance(plan, dict):
        raise _arac_hatasi(err)
    isler.yaz_json(k / "plan.json", plan)
    if plan.get("uyari"):
        raise IsHatasi("olcum_gerekli", "Önce seviyeni ölçelim; kelime tahmini yok.")
    gk = _istek_kurallari(ist)
    if gk:
        plan["gramer_kurallar"] = [_gramer_plan_blogu(d, kid) for kid in gk]
    # yaz
    is_.asamaya_gec("yaz")
    c = _yaz(is_, plan, ist)
    p = k / "taslak.json"
    isler.yaz_json(p, taslak_kur(plan, ist, c))
    isler.yaz_json(k / "yazar-plan.json", {"plan_adimlari": c.get("plan_adimlari")})
    durum = {"revize": 0, "etiket": 0}
    _olc_dongusu(is_, plan, p, durum)
    # kontrol (ayrı süreç, en çok 2 tur)
    for tur_no in (1, 2):
        is_.asamaya_gec("kontrol", etiket=f"Kontrol {tur_no}/2")
        is_.sayac("kontrol", f"{tur_no}/2")
        t = _oku(p)
        kc = model.cagir("kontrolcu", istem.kontrolcu_sistemi(_dil_adi(d), t.get("seviye") or ""), _kontrolcu_istemi(t, plan),
                         dogrula.kontrolcu, is_=is_, sema=_KONTROL_SEMA)
        kp = k / f"kontrol-{tur_no}.json"
        isler.yaz_json(kp, kc)
        kod, r, err = _olc(is_, p, "--kontrol", kp)
        if not isinstance(r, dict):
            raise _arac_hatasi(err)
        karar = r.get("kontrol_karari")
        bayraklar = r.get("kalan_bayraklar") or []
        guvenlik = any(b.get("id") == "safety" for b in bayraklar)
        if karar in ("pass", "fix_inline") and not guvenlik:
            if kod == 4:
                _olc_dongusu(is_, plan, p, durum)  # yalnız bandsız lemma: etiket, kontrolcü turu sayılmaz
            elif kod != 0:
                raise IsHatasi("kontrol", None, {"karar": karar, "cikis": kod})
            break
        if tur_no == 2 or karar not in ("rewrite", "pass", "fix_inline"):
            raise IsHatasi("kontrol", None, {"karar": karar, "tur": tur_no, "guvenlik": guvenlik})
        durum["revize"] = 0
        is_.sayac("revize", f"0/{REVIZE_SINIRI}")
        _yeniden_yaz(is_, plan, ist, p, bayraklar)
        _olc_dongusu(is_, plan, p, durum)
    # kabul (bu noktadan sonra iptal edilemez: veri/ yazılır)
    with is_._kilit:
        is_.iptal_kontrol()
        is_.iptal_edilemez = True
    is_.asamaya_gec("kabul")
    kod, kabul, err = arac.calistir("kayit.py", "hikaye-kabul", "--taslak", p, yazar=True)
    if kod != 0 or not isinstance(kabul, dict):
        raise IsHatasi("kabul", None, {"stderr": arac._temiz(err)[:300]})
    is_.kabul_kaydet(kabul["id"], {"hikaye_id": kabul["id"]})  # sunucu şimdi kapanırsa iş "bitti" yüklenir
    girdi.ozet_sil()
    t = _oku(p)
    sonuc = {"hikaye_id": kabul["id"], "kapsama": kabul.get("kapsama"), "uyum": kabul.get("uyum"),
             "yeni_kelime_sayisi": kabul.get("yeni_kelime_sayisi"), "notlar": _notlar(t, kabul)}
    is_.kabul_kaydet(kabul["id"], sonuc)
    try:
        on_yukleme(d, kabul["id"], t)
    except Exception:  # noqa: BLE001  ön yükleme hikâyeyi bozmaz
        pass
    return sonuc


# ---------- sözlük ön yükleme (K14-A: onyukleme şeridi, 3 işçi, metin sırası) ----------

ON_YUKLEME_EN_COK = 200
GRUP = 20
ON_YUKLEME_SERIT = "onyukleme"
ON_YUKLEME_ONCELIK = 10  # ilk grubun önceliği; sonraki her grup +1 (metinde önce gelen önce koşar)


def on_yukleme_adaylari(h: dict, durumlar: dict, en_cok: int = ON_YUKLEME_EN_COK) -> list:
    """Ön yüklenecek (lemma, ilk geçtiği cümle) listesi: metindeki ilk geçiş sırasında bütün lemmalar, en çok `en_cok`.
    Dışarıda kalan yalnız özel ad, anlamı bilinen hedef (dokunuşta hikâyedeki anlam gösterilir) ve durumu `biliyorsun`
    olan. İşlev kelimeleri dahildir (öğrenci onlara da dokunuyor: analiz-hiz-maliyet §3).
    h: kayit.py goster --json çıktısı; durumlar: lemma -> kayit.py durumlar kaydı."""
    ha = {str(k).lower(): v for k, v in (h.get("hedef_anlamlar") or {}).items()}
    disarida = {L for L in (str(x).lower() for x in h.get("hedef_kelimeler") or []) if ha.get(L)}
    disarida |= {str(L).lower() for L, v in (durumlar or {}).items() if isinstance(v, dict) and v.get("durum") == "biliyorsun"}
    gorulen, cikti = set(), []
    for par in h.get("paragraflar") or []:
        for c in par:
            for p in c.get("parcalar") or []:
                if not p.get("k") or p.get("ad"):
                    continue
                L = (p.get("lemma") or p.get("m") or "").lower()
                if not L or L in disarida or L in gorulen:
                    continue
                gorulen.add(L)
                cikti.append({"lemma": L, "yuzey": p.get("m") or L, "cumle_id": c.get("id"), "cumle": c.get("metin") or ""})
                if len(cikti) >= en_cok:
                    return cikti
    return cikti


def on_yukleme(d, hid, t=None, h=None, durumlar=None):
    """Eksik anlamları 20'lik gruplar hâlinde `onyukleme` şeridine koyar (3 işçi paralel; ilk grup önce).
    Hikâye kabulünde ve her okuma açılışında çağrılır: önbellekte olanlar ve iki kez istenip gelmeyenler atlanır,
    aynı grup çalışırken tekrar açılmaz (iş anahtarı). `t` eski çağrı uyumu için yok sayılır. Dönüş: [is_id]."""
    if not yol.AYAR.model_var:
        return []
    from . import akis_okuma
    if h is None:
        h = akis_okuma.goster_json(d, hid, taze=True)
    if durumlar is None:
        durumlar = arac.json_al("kayit.py", "durumlar", "--dil", d, "--anki-yok").get("kelimeler") or {}
    adaylar = akis_okuma.on_yukleme_eksikleri(d, hid, on_yukleme_adaylari(h, durumlar))
    seviye = h.get("seviye") or ""
    idler = []
    for n, i in enumerate(range(0, len(adaylar), GRUP)):
        grup = adaylar[i:i + GRUP]
        imza = hashlib.sha1("+".join(akis_okuma.on_yukleme_anahtari(hid, x) for x in grup).encode("utf-8")).hexdigest()[:12]
        is_ = isler.Is("sozluk_on", ON_YUKLEME_SERIT, {"dil": d, "hikaye_id": hid, "adet": len(grup)},
                       lambda j, grup=grup: akis_okuma.on_yukleme_isi(j, d, hid, seviye, grup),
                       oncelik=ON_YUKLEME_ONCELIK + n, anahtar=f"sozluk_on|{d}|{hid}|{imza}")
        idler.append(isler.calistirici().ekle(is_).id)
    return idler


# ---------- yeni kelime önizlemesi (K10-A): yazımdan önce gelecek yeni kelimeler ----------

ONIZLEME_ALANLARI = ("dil", "kaynak", "istenen", "tavan", "kirpilan", "varsayilan", "kelimeler", "yedek", "havuz_toplam",
                     "eksik", "not")
_ONERI_SEMA = {"type": "object", "required": ["kelimeler"],
               "properties": {"kelimeler": {"type": "array", "items": {"type": "object", "required": ["lemma", "anlam", "bant"],
                                                                       "properties": {"lemma": {"type": "string"},
                                                                                      "anlam": {"type": "string"},
                                                                                      "bant": {"type": "string"}}}}}}
SEBEP_ACIKLAMA = {"gecersiz": "tek kelime ya da en çok 4 kelimelik kalıp değil", "tekrar": "listede iki kez",
                  "haric": "öğrenci çıkardı ya da zaten seçili", "islev": "işlev kelimesi",
                  "kayitli": "öğrencinin kayıtlı kelimesi", "biliniyor": "öğrencinin bandının altında, büyük olasılıkla biliyor",
                  "bant_disi": "bant penceresinin dışında (sıklık bandına yeniden bak)"}


def _onizleme(r: dict, kaynak: str, kelimeler: list, yedek: list, havuz_toplam: int, eksik: int, not_=None) -> dict:
    return {"dil": r["dil"], "kaynak": kaynak, "istenen": r["istenen"], "tavan": r["tavan"], "kirpilan": r["kirpilan"],
            "varsayilan": r["varsayilan"], "kelimeler": kelimeler, "yedek": yedek, "havuz_toplam": havuz_toplam,
            "eksik": eksik, "not": not_}


def _oneri_isi(is_, d, p) -> dict:
    """Havuz (gerekirse) + yapay zekâ önerisi: haiku adayları, kod süzer, eksik kalırsa elenme sebepleriyle bir kez daha.
    Hiçbir şey kaydedilmez; adaylar yalnız iş klasöründe."""
    is_.asamaya_gec("oneri")
    bayrak = _oneri_bayraklari(p.get("uzunluk"), p.get("zorluk"), p.get("seviye"), p.get("seri"))
    haric = list(p.get("haric") or [])
    hv = None
    if p["kaynak"] == "havuz":
        hv = _oneri_arac(d, "--sayi", str(p["sayi"]), "--kaynak", "havuz", *bayrak,
                         *(["--haric", ",".join(haric)] if haric else []))
    havuz_k = (hv or {}).get("kelimeler") or []
    haric_y = list(dict.fromkeys(haric + [x["lemma"] for x in havuz_k]))
    hb = ["--haric", ",".join(haric_y)] if haric_y else []
    eksik = (hv["eksik"] if hv else p["sayi"])
    hz = _oneri_arac(d, "--sayi", str(eksik), "--kaynak", "yapay", "--hazirlik", *bayrak, *hb)
    m, adet = hz["istenen"], hz["aday_sayisi"]  # 2m+4 aday
    veri = {k: hz.get(k) for k in ("ogrenci_bandi", "bant_penceresi", "kelime_tahmini", "ilgi_alanlari", "haric_ornek")}
    veri["hedef"] = hedef_blogu(hz.get("hedef"))
    veri["konu"] = p.get("konu")
    veri["istenen"] = m
    tum, s, onceki = [], None, ""
    for deneme in (1, 2):
        sistem, govde = istem.doldur("kelime_oneri", dil_adi=_dil_adi(d), aday_sayisi=adet,
                                     veri=istem.blok("ogrenci", veri), onceki=onceki)
        sistem += "\n\n" + istem.TON
        c = model.cagir("kelime_oneri", sistem, govde, lambda o: dogrula.kelime_oneri(o, adet), is_=is_, sema=_ONERI_SEMA)
        tum += c
        dosya = is_.klasor / f"adaylar-{deneme}.json"
        isler.yaz_json(dosya, {"kelimeler": tum})
        s = _oneri_arac(d, "--sayi", str(m), "--kaynak", "yapay", "--adaylar", dosya, *bayrak, *hb)
        if s["eksik"] <= 0 or deneme == 2:
            break
        onceki = ("Önceki önerilerinden yalnız bir kısmı uygun çıktı. Elenenleri ve sebeplerini aşağıda görüyorsun; "
                  f"bunları tekrar önerme, en az {s['eksik']} yeni uygun kelime bul.\n\n" +
                  istem.blok("onceki_deneme", {"kabul_edilen": [x["lemma"] for x in s["kelimeler"]],
                                               "elenen": s.get("elenen") or [],
                                               "sebep_aciklamalari": SEBEP_ACIKLAMA, "eksik": s["eksik"]}))
    yapay_k = s["kelimeler"]
    if p["kaynak"] == "yapay":
        kaynak, not_ = "yapay", None
    elif havuz_k:
        kaynak = "karisik"
        not_ = f"Öğreneceklerinde {len(havuz_k)} uygun kelime vardı; kalanını yapay zekâ senin seviyene göre seçti."
    else:
        kaynak, not_ = "yapay", "Öğreneceklerin boş; kelimeleri yapay zekâ senin seviyene göre seçti."
    eksik_son = max(0, m - len(yapay_k))
    if eksik_son:
        not_ = ((not_ + " ") if not_ else "") + f"{eksik_son} uygun kelime daha bulunamadı."
    return _onizleme(p["ust"], kaynak, havuz_k + yapay_k, ((hv or {}).get("yedek") or []) + (s.get("yedek") or []),
                     (hv or {}).get("havuz_toplam", p["ust"]["havuz_toplam"]), eksik_son, not_)


def kelime_onizleme(g):
    """POST /api/hikaye/kelime-onizleme {dil, sayi?, kaynak?, uzunluk?, zorluk?, konu?, haric?, seri?, seviye?}.
    havuz ve yeterli → 200 (eşzamanlı, model yok); yapay ya da havuz eksik → 202 {is_id}, iş türü kelime_oneri (kisa şerit)."""
    d = girdi.dil(g)
    sayi = girdi.tamsayi(g, "sayi", 0, YENI_SAYI_UST, zorunlu=False)
    kaynak = girdi.secim(g, "kaynak", ONIZLEME_KAYNAKLARI, zorunlu=False)
    uz, zr, konu, seri, sev = _ortak_secenekler(g, d)
    haric = _kelime_listesi(g, "haric", HARIC_EN_COK)
    if not _olcum_var(d):
        raise ApiHatasi(409, "olcum_gerekli", "Önce seviyeni ölçelim; kelime tahmini yok.")
    bayrak = _oneri_bayraklari(uz, zr, sev, seri)
    hv = _oneri_arac(d, *(["--sayi", str(sayi)] if sayi is not None else []), "--kaynak", "havuz", *bayrak,
                     *(["--haric", ",".join(haric)] if haric else []))
    kaynak = kaynak or hv["varsayilan"]["kaynak"]
    if hv["istenen"] == 0:
        return _onizleme(hv, kaynak, [], hv["yedek"] if kaynak == "havuz" else [], hv["havuz_toplam"], 0)
    if kaynak == "havuz" and hv["eksik"] == 0:
        return _onizleme(hv, "havuz", hv["kelimeler"], hv["yedek"], hv["havuz_toplam"], 0)
    girdi.model_gerekli()
    p = {"dil": d, "sayi": hv["istenen"], "kaynak": kaynak, "uzunluk": uz, "zorluk": zr, "konu": konu, "seri": seri,
         "seviye": sev, "haric": haric,
         "ust": {k: hv[k] for k in ("dil", "istenen", "tavan", "kirpilan", "varsayilan", "havuz_toplam")}}
    imza = hashlib.sha1(json.dumps(p, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()[:12]
    is_ = isler.Is("kelime_oneri", "kisa", p, lambda j: _oneri_isi(j, d, p), oncelik=2,
                   anahtar=f"kelime_oneri|{d}|{imza}", adimlar=[("oneri", "Kelimeler seçiliyor")])
    return 202, {"is_id": isler.calistirici().ekle(is_).id}


GET_UCLAR = {}
POST_UCLAR = {
    "/api/hikaye/yeni": yeni,
    "/api/hikaye/kelime-onizleme": kelime_onizleme,
}
