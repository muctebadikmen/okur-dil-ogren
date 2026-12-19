// Sahte API: okuma oturumu, dokunuş, cümle yardımı, anlamadım, bitiş.
"use strict";
import { P, BOS, ANKI_KAPALI, HATA, HIZ, bekle, kopya, simdi, Hata, S, kelimeKur, K, isYarat, isGoster, aktifIsler } from "./cekirdek.js";
import { DILLER, SOZLUK, ONBELLEKLI, LIMAN, TREN, hikayeKur, sozlukObjesi, hikayeBul, hikayeDosyasi, oturum } from "./veri.js";
import { olayUygula } from "./kelime.js";

// Anki ekseni (araçtaki anki_etiket ile aynı kural): bekleyen anlam varsa "gonderilmedi" önceliklidir, yoksa kart varsa "ankide".
const ankiEt = (k) => (k.karta_bekleyen && k.karta_bekleyen.length ? "gonderilmedi" : k.kartlar && k.kartlar.length ? "ankide" : null);
// Sözlük önbelleği (sunucudaki sozluk-<dil>.json karşılığı): "<hikaye>|<cumle>|<lemma>" -> sözlük nesnesi. Dokunulan kelimeler buraya girer.
const ob = () => (S.sozlukOb ||= {});
const hedefMi = (h, lemma) => h.hedef_kelimeler.includes(lemma);
// Önceden yüklenmiş (ONBELLEKLI) kelimeler hikâyenin her cümlesinde anında gelir
function hikayeSozlugu(h) {
  const c = {};
  for (const cum of h.paragraflar.flat()) for (const p of cum.parcalar) {
    if (!p.k || p.ad || hedefMi(h, p.lemma) || !ONBELLEKLI.has(p.lemma)) continue;
    c[`${cum.id}|${p.lemma}`] = sozlukObjesi(p.lemma, cum.metin);
  }
  const on = h.id + "|";
  for (const [k, v] of Object.entries(ob())) if (k.startsWith(on)) c[k.slice(on.length)] = v;
  return c;
}
function kayitlilar(h) {
  const c = {};
  for (const cum of h.paragraflar.flat()) for (const p of cum.parcalar) {
    const k = p.k && !p.ad && S.K[p.lemma];
    if (k && k.durum) c[p.lemma] = { durum: k.durum, anki_etiket: ankiEt(k) };
  }
  return c;
}

export const ADIMLAR = {
  sozluk: [["sozluk", "Anlam aranıyor", 1.2]], cumle: [["cumle", "Yardım hazırlanıyor", 1.2]],
  sozluk_on: [["sozluk_on", "Sözlük ön yükleme", 1.5]],
};

// Bitiş listesi (K9-A; araçtaki ortak.bitis_listesi ile aynı şekil): hedef -> bakildi -> yeni, en çok 25 satır, yalnız "yeni"
// kesilir. Bilinen, karta bekleyen ya da kartlı lemma gelmez. Sahte "yeni" = SOZLUK'taki (seviye üstü sayılan) kaydı olmayan lemma.
const BITIS_DISI = new Set(["biliyorsun", "ogreniyor", "tanidik", "kalici", "zayiflayan", "karta_bekliyor", "yeni", "askida"]);
const disarida = (l) => { const k = S.K[l]; return !!k && (BITIS_DISI.has(k.durum) || (k.karta_bekleyen || []).length > 0 || (k.kartlar || []).length > 0); };
function onbellekOnerisi(h, cid, l) {
  const tam = ob()[`${h.id}|${cid}|${l}`];
  const baska = Object.keys(ob()).find((a) => a.startsWith(h.id + "|") && a.endsWith("|" + l));
  const sz = tam || (baska && ob()[baska]) || (ONBELLEKLI.has(l) ? sozlukObjesi(l) : null);
  return (sz && sz.bu_cumlede) || null;
}
function bitisListesi(h, o) {
  const ilk = new Map();
  for (const cum of h.paragraflar.flat()) for (const p of cum.parcalar) if (p.k && !p.ad && !ilk.has(p.lemma)) ilk.set(p.lemma, { yuzey: p.m, cumle: cum.metin, cumle_id: cum.id });
  const goruldu = new Set();
  const kuyrukAnlami = (l) => (S.K[l] && S.K[l].kuyruk && S.K[l].kuyruk.anlam) || null;
  const satir = (l, kaynak, anlam) => { const x = ilk.get(l); return { lemma: l, kaynak, yuzey: x.yuzey, cumle: x.cumle, cumle_id: x.cumle_id, anlam: anlam || null, anlam_onerisi: onbellekOnerisi(h, x.cumle_id, l) }; };
  const hedef = [], bakildi = [], yeni = [];
  if (h.tur !== "kendi") for (const l of h.hedef_kelimeler) if (ilk.has(l) && !goruldu.has(l) && !disarida(l)) { goruldu.add(l); hedef.push(satir(l, "hedef", h.hedef_anlamlar[l] || kuyrukAnlami(l))); }
  for (const l of ilk.keys()) if (o.bakilanlar.includes(l) && !goruldu.has(l) && !disarida(l)) { goruldu.add(l); bakildi.push(satir(l, "bakildi", kuyrukAnlami(l))); }
  for (const l of ilk.keys()) if (!goruldu.has(l) && SOZLUK[l] && !S.K[l]) { goruldu.add(l); yeni.push(satir(l, "yeni", null)); }
  const yer = Math.max(0, 25 - hedef.length - bakildi.length);
  return { satirlar: [...hedef, ...bakildi, ...yeni.slice(0, yer)], kesilen: Math.max(0, yeni.length - yer) };
}
// Anlamı ve önbellek önerisi olmayan satırlar için 10'luk "sozluk_on" işleri; sonuç sözlük önbelleğine yazılır (GET /api/okuma/sozluk).
function anlamIsleri(h, satirlar) {
  if (HATA === "modelyok") return [];
  const eksik = satirlar.filter((x) => !x.anlam && !onbellekOnerisi(h, x.cumle_id, x.lemma));
  const idler = [];
  for (let i = 0; i < eksik.length; i += 10) {
    const grup = eksik.slice(i, i + 10);
    idler.push(isYarat("sozluk_on", { hikaye_id: h.id, adet: grup.length }, { sonuc: () => { for (const x of grup) ob()[`${h.id}|${x.cumle_id}|${x.lemma}`] = sozlukObjesi(x.lemma, x.cumle); return { tamam: true }; } }));
  }
  return idler;
}
// sunucu gibi: hikâye kimliği "<dil>-" ile başlamıyorsa 400 (girdi.hikaye_id)
const dilKontrol = (dil, id) => { if (typeof id !== "string" || !dil || !id.startsWith(dil + "-")) throw new Hata(400, "gecersiz", "geçersiz hikâye id"); };
export const GET = {
  "/api/okuma": ({ g, q, dil }) => {
      dilKontrol(q.get("dil"), q.get("id"));
      const h = hikayeBul(q.get("id")); const o = oturum(h.id);
      return [200, { hikaye: { ...hikayeDosyasi(h), bitti: o.bitti, ...(h.gramer_kurallar ? { gramer_kurallar: h.gramer_kurallar } : {}) }, oturum: { bakilanlar: [...o.bakilanlar], anlamadim: [...o.anlamadim], bitti: o.bitti, bitis: o.bitis ? (o.bitis.bitis || o.bitis) : null, baktiklarin: (o.bitis && o.bitis.baktiklarin) || [] }, kayitlilar: kayitlilar(h) }];
  },
  "/api/okuma/sozluk": ({ g, q, dil }) => (dilKontrol(q.get("dil"), q.get("id")), [200, { sozluk: hikayeSozlugu(hikayeBul(q.get("id"))) }]),
};
// "Nasıldı?" önerisi (araçtaki S1 kuralı): ardışık aynı cevap ("kolay"/"zor") serisi çift uzunluktaysa tek dokunuşluk öneri; uçta yok.
// Hiçbir şey yazmaz; ayar yalnız öğrenci "Evet" derse /api/profil/ayar ile değişir. "Tam" seriyi bozar, "Geç" (null) bozmaz.
const ZORLUK_MERDIVEN = ["rahat", "orta", "destekli", "zorlayici"];
const ZORLUK_ADI = { rahat: "Rahat", orta: "Orta", destekli: "Destekli", zorlayici: "Zorlayıcı" };
function zorlukOnerisiKur(dil, nasildi) {
  if (nasildi !== "kolay" && nasildi !== "zor" && nasildi !== "tam") return null;
  const seri = S.nasildiSeri && S.nasildiSeri.cevap === nasildi ? S.nasildiSeri.n + 1 : 1;
  S.nasildiSeri = { cevap: nasildi, n: seri };
  if (nasildi === "tam" || seri % 2) return null;
  const d = S.profil.diller[dil] || S.profil.diller[S.profil.aktif_dil];
  const i = ZORLUK_MERDIVEN.indexOf(d && d.zorluk);
  const j = i + (nasildi === "kolay" ? 1 : -1);
  if (i < 0 || j < 0 || j >= ZORLUK_MERDIVEN.length) return null;
  const artir = nasildi === "kolay";
  return { yon: artir ? "artir" : "azalt", once: ZORLUK_MERDIVEN[i], sonra: ZORLUK_MERDIVEN[j],
    metin: `İki hikâyedir '${artir ? "Kolaydı" : "Zordu"}' dedin. Zorluğu ${artir ? "artıralım" : "azaltalım"} mı? (${ZORLUK_ADI[ZORLUK_MERDIVEN[i]]} → ${ZORLUK_ADI[ZORLUK_MERDIVEN[j]]})` };
}

export const POST = {
  "/api/okuma/bak": ({ g, q, dil }) => {
    dilKontrol(g.dil, g.hikaye_id);
    const h = hikayeBul(g.hikaye_id); const o = oturum(h.id);
    const c = h.paragraflar.flat().find((x) => x.id === g.cumle_id);
    const p = c && c.parcalar.find((x) => x.k && x.no === g.no);
    if (!p) throw new Hata(400, "gecersiz", "Belirteç bulunamadı.");
    const yeniMi = !o.bakilanlar.includes(p.lemma);
    let kayit = null, yazildi = false;
    if (yeniMi && !p.ad && g.kayit !== false) { // kayit:false (bitişte "Anlamı bul"): olay ve oturum yazılmaz, yalnız sözlük
      o.bakilanlar.push(p.lemma);
      const kk = K(p.lemma); const once = kk.bakis;
      olayUygula({ olay: "bakildi", lemma: p.lemma, cumle: c.metin });
      yazildi = true;
      kayit = { durum: S.K[p.lemma].durum, onceki_bakis: once, kayitli_mi: !!S.K[p.lemma].durum };
    }
    const k = S.K[p.lemma];
    const cevap = { lemma: p.lemma, yuzey: p.m, cumle: c.metin, ad: !!p.ad, yazildi, kayit, durum: k ? { ...kopya(k), anki_etiket: ankiEt(k) } : null, sozluk: null, is_id: null };
    if (p.ad) { cevap.sozluk = { lemma: p.m, tur: "özel ad", bu_cumlede: "", diger_anlamlar: [], not: "", ozel_ad: true, emin: true }; return [200, cevap]; }
    const hedef = hedefMi(h, p.lemma);
    const anahtar = `${h.id}|${c.id}|${p.lemma}`;
    if (hedef) { cevap.sozluk = sozlukObjesi(p.lemma, c.metin); return [200, cevap]; }
    if (!g.taze) {
      if (ONBELLEKLI.has(p.lemma) || ob()[anahtar]) { cevap.sozluk = ob()[anahtar] || sozlukObjesi(p.lemma, c.metin); return [200, cevap]; }
      // aynı hikâyede aynı lemma başka cümleden: anında, "yaklaşık" (sunucu hızlı yolu)
      const baska = Object.keys(ob()).find((a) => a.startsWith(h.id + "|") && a.endsWith("|" + p.lemma));
      if (baska) { cevap.sozluk = ob()[baska]; cevap.yaklasik = true; return [200, cevap]; }
    }
    if (HATA === "modelyok") { cevap.model_yok = true; return [200, cevap]; }
    // &hata=model: ilk sözlük işi hata verir (iskelet → hata → Tekrar dene), sonraki çalışır
    const hata = HATA === "model" && (S.sayac.sozluk = (S.sayac.sozluk || 0) + 1) === 1;
    cevap.is_id = isYarat("sozluk", { lemma: p.lemma, ...(g.taze ? { taze: true } : {}) }, { hataAdim: hata ? "sozluk" : null, sonuc: () => (ob()[anahtar] = sozlukObjesi(p.lemma, c.metin)) });
    return [200, cevap];
  },
  "/api/okuma/cumle": ({ g, q, dil }) => {
    dilKontrol(g.dil, g.hikaye_id);
    const h = hikayeBul(g.hikaye_id);
    const c = h.paragraflar.flat().find((x) => x.id === g.cumle_id);
    if (!c) throw new Hata(400, "gecersiz", "Cümle bulunamadı.");
    const anahtar = `${h.id}|${c.id}|${g.mod}`;
    if (S.onbellekCumle[anahtar]) return [200, { sonuc: S.onbellekCumle[anahtar] }];
    const uret = () => {
      const tr = h._tr[c.id] || "";
      const kelimeler = c.parcalar.filter((x) => x.k && !x.ad);
      if (g.mod === "ipucu") return { kelimeler: kelimeler.filter((x) => SOZLUK[x.lemma] && !["be", "have"].includes(x.lemma)).slice(0, 4).map((x) => ({ yuzey: x.m, lemma: x.lemma, anlam: SOZLUK[x.lemma][1] })) };
      if (g.mod === "ceviri") return { ceviri: tr };
      if (g.mod === "sade") return { sade: c.metin.split(/[,;]/)[0].replace(/[.!?]?$/, ".") };
      if (g.mod === "cozumle") {
        const k = kelimeler; const roller = ["özne", "fiil", "tümleç"]; const n = Math.max(1, Math.ceil(k.length / 3));
        const parcalar = [];
        for (let i = 0; i < k.length; i += n) { const grp = k.slice(i, i + n); parcalar.push({ metin: grp.map((x) => x.m).join(" "), rol: roller[parcalar.length % 3], tr: grp.map((x) => (SOZLUK[x.lemma] ? SOZLUK[x.lemma][1] : "")).filter(Boolean).join(" ") || "-" }); }
        return { parcalar, turkce_sirasi: tr, not: "Örnek çözümleme (sahte API)." };
      }
      return { zorluk_turu: "Gramer", aciklama: "Bu cümlede iki olay iç içe: biri diğerinden önce olmuş. Kalıp, geçmişte tamamlanmış bir durumu anlatıyor.", ceviri: tr, deftere_ekle: kelimeler.filter((x) => ["platform", "delay", "harbour"].includes(x.lemma)).slice(0, 2).map((x) => ({ lemma: x.lemma, anlam: SOZLUK[x.lemma][1] })) };
    };
    const id = isYarat("cumle", { mod: g.mod }, { hataAdim: HATA === "model" ? "cumle" : null, sonuc: () => (S.onbellekCumle[anahtar] = uret()) });
    return [202, { is_id: id }];
  },
  "/api/okuma/anlamadim": ({ g, q, dil }) => {
    dilKontrol(g.dil, g.hikaye_id);
    const o = oturum(g.hikaye_id);
    o.anlamadim = o.anlamadim.filter((x) => x !== g.cumle_id);
    if (g.isaret) o.anlamadim.push(g.cumle_id);
    return [200, { anlamadim: [...o.anlamadim] }];
  },
  "/api/okuma/bitir": ({ g, q, dil }) => {
    dilKontrol(g.dil, g.hikaye_id);
    const h = hikayeBul(g.hikaye_id); const o = oturum(h.id);
    if (o.bitti && o.bitis) { const { anlam_isleri, ...eski } = kopya(o.bitis); return [200, { ...eski, zaten_bitti: true }]; } // sunucu gibi: yeniden açılışta anlam_isleri yok
    const liste = bitisListesi(h, o);
    const oneri = zorlukOnerisiKur(g.dil, g.nasildi);
    const cevap = {
      bitis: {
        hikaye_id: h.id, baslik: h.baslik, tekrar_okuma: false, sure_dk: g.basla ? Math.max(1, Math.min(90, Math.round((Date.now() - Date.parse(g.basla)) / 60000))) : 4, bakilan: [...o.bakilanlar], anlamadim: [...o.anlamadim], nasildi: g.nasildi || null,
        kart_adaylari: h.hedef_kelimeler.filter((l) => S.K[l] && S.K[l].durum === "ogreneceklerde").map((l) => {
          const cum = h.paragraflar.flat().find((c) => c.parcalar.some((p) => p.lemma === l));
          const anlam = h.hedef_anlamlar[l] || (S.K[l].kuyruk && S.K[l].kuyruk.anlam) || null;
          // sunucu gibi: anlamsız adaya hikâyenin sözlük önbelleğinden öneri (tam anahtar, yoksa aynı hikâyede başka cümle)
          const baska = Object.keys(ob()).find((a) => a.startsWith(h.id + "|") && a.endsWith("|" + l));
          const oneri = ob()[`${h.id}|${cum.id}|${l}`] || (baska && ob()[baska]);
          return { lemma: l, anlam, cumle: cum.metin, yuzey: l, kaynak_id: h.id, ...(anlam ? {} : { anlam_onerisi: oneri ? oneri.bu_cumlede : null }) };
        }),
        bitis_listesi: liste.satirlar, kesilen: liste.kesilen,
        kartlasan_hedefler: [], sayilar: { bakilan: o.bakilanlar.length, anlamadim: o.anlamadim.length }, t: new Date().toISOString(),
        kelime_tabani: { once: 1880, sonra: 1900, alt: 1850, ust: 1950 }, tekrar: ANKI_KAPALI ? undefined : { bugun: 22, yarin: 18 },
        ...(oneri ? { zorluk_onerisi: oneri } : {}),
        ...(h.id !== "en-20261121-101530" && h.meta.kapsama ? { seviye_onerisi: { beceri: "kelime", seviye: "B2", not: "okuma seviyesi = kelime ve gramer seviyesinin düşüğü" } } : {}),
      },
      // sunucu gibi: baktığın her kelime gelir; okurken kaydedilenin `durum`u dolu (bitişte karar sorulmaz, kaydedilenlerde görünür)
      baktiklarin: o.bakilanlar.map((l) => ({ lemma: l, yuzey: l, cumle: ((S.K[l] && S.K[l].baglamlar) || []).slice(-1)[0] || "", durum: (S.K[l] && S.K[l].durum) || null, anlam_onerisi: SOZLUK[l] && ONBELLEKLI.has(l) ? sozlukObjesi(l).bu_cumlede : null })),
      zaten_bitti: false,
    };
    cevap.anlam_isleri = anlamIsleri(h, liste.satirlar);
    if (cevap.bitis.seviye_onerisi) S.oneri = "B2";
    if (ANKI_KAPALI) cevap.anki = "erisilemedi";
    o.bitti = true; o.bitis = kopya(cevap);
    return [200, cevap];
  },
};
