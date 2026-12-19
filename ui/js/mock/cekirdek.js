// Sahte API çekirdeği: bayraklar, durum (S), hata sınıfı, iş yaratma/gösterme. Alan modülleri bunu kullanır.
// Adres bayrakları: bkz. ../mock.js. Yeni: &ankiac=1 (Anki kapalı başlar, `ac: true` ile açılan işte açılır; ankiAc()).
"use strict";

export const P = new URLSearchParams(location.search);
export const BOS = P.get("mock") === "bos";
export const ANKI_AC_BAYRAGI = P.has("ankiac");
export let ANKI_KAPALI = P.has("ankikapali") || ANKI_AC_BAYRAGI;
export const ankiAc = () => { ANKI_KAPALI = false; };
export const HATA = P.get("hata");
export const HIZ = P.has("hizli") ? 4 : 1;
export const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
export const kopya = (x) => JSON.parse(JSON.stringify(x));
export const simdi = () => Date.now();

export class Hata extends Error {
  constructor(durum, kod, hata, ayrinti = null) { super(hata); this.durum = durum; this.kod = kod; this.ayrinti = ayrinti; }
}

// ---------------------------------------------------------------- durum
export const S = {
  profil: BOS
    ? { surum: 1, aktif_dil: null, aciklama_dili: "tr", tempo: "dengeli", haftalik_hedef_gun: 4, ilgi_alanlari: [], hedef: { birincil: "genel", ikincil: [] }, diller: {} }
    : { surum: 1, aktif_dil: "en", aciklama_dili: "tr", tempo: "dengeli", haftalik_hedef_gun: 4, ilgi_alanlari: ["yemek", "seyahat"], hedef: { birincil: "is", ikincil: ["gunluk_konusma"] },
        diller: { en: { asama: "okur", zorluk: "rahat", uzunluk: "kisa", deste: "Okur::English", ses_acik: true, yeni_kelime_sayisi: 3, yeni_kelime_kaynagi: "havuz" } } },
  seviye: BOS ? null : { kelime: "B1", gramer: "A2", okuma: "A2" },
  taban: BOS ? null : { deger: 1880, alt: 1500, ust: 2260 },
  oneri: null,
  hikayeler: [],
  oturum: {},
  K: {},
  geriAl: [],
  isler: {},
  onbellekCumle: {},
  bankaHazir: !BOS, bankaIs: null, grBankaHazir: false,
  sayac: { hikaye: 0, banka: 0, istek: 0 },
};

export function kelimeKur(lemma, o = {}) {
  return { lemma, durum: null, iddia: null, bakis: 0, bilmiyorum: false, kuyruk: null, karta_bekleyen: [], anlamlar: [], baglamlar: [], yoklamalar: [], kartlar: [], vadeli: false, ...o };
}

// ---------------------------------------------------------------- işler
// Alan modüllerinin ADIMLAR tabloları mock.js'te buraya birleştirilir.
export const ADIM_TABLOSU = {};
const MODEL_HATA_BAYRAKLARI = {
  model_giris: "Terminalde `claude` açıp giriş yap, sonra tekrar dene.",
  model_limit: "Kullanım limitin doldu; limit açılınca tekrar dene.",
  model_yogun: "Model şu an yoğun; biraz sonra tekrar dene.",
  kontrol_yapilamadi: "Şu an kontrol edilemedi; biraz sonra tekrar dene.",
};
export function isYarat(tur, istek, { sonuc, hataAdim = null, hataKod = "model" } = {}) {
  // &hata=model_giris | model_limit | model_yogun: hikâye işi yazım adımında bu hatayla biter.
  if (tur === "hikaye" && MODEL_HATA_BAYRAKLARI[HATA]) { hataAdim = "yaz"; hataKod = HATA; }
  const id = "is-" + [...Array(12)].map(() => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");
  S.isler[id] = { id, tur, serit: tur === "hikaye" || tur.endsWith("banka") ? "uzun" : tur.startsWith("anki") ? "anki" : "kisa", baslangic: simdi(), istek, sonucFn: sonuc, hataAdim, hataKod, iptal: false, sonucDeger: undefined };
  return id;
}
export function isGoster(id) {
  const j = S.isler[id];
  if (!j) throw new Hata(404, "yok", "İş bulunamadı.");
  const gecen = (simdi() - j.baslangic) / 1000 * HIZ;
  let t = 0, durum = "calisiyor", asama = null, hata = null;
  const adimlar = ADIM_TABLOSU[j.tur].map(([ad, etiket, sure]) => {
    const bas = t, bit = t + sure; t = bit;
    let d = "bekliyor";
    if (sure === 0) d = "bekliyor"; else if (gecen >= bit) d = "bitti"; else if (gecen >= bas) d = "calisiyor";
    return { ad, etiket, durum: d, sure_sn: d === "bitti" ? Math.max(1, Math.round(sure)) : null, _bas: bas, _bit: bit };
  });
  if (j.iptal) durum = "iptal";
  else if (j.hataAdim) {
    const a = adimlar.find((x) => x.ad === j.hataAdim);
    if (gecen >= a._bas + (a._bit - a._bas) * 0.5) {
      durum = "hata";
      hata = { kod: j.hataKod, mesaj: MODEL_HATA_BAYRAKLARI[j.hataKod] || (j.tur === "hikaye" ? "Hikâye hazırlanamadı. Seçimlerin duruyor; tekrar deneyebilirsin." : "Model şu an cevap veremedi.") };
      for (const x of adimlar) if (x._bas >= a._bas) x.durum = x === a ? "calisiyor" : "bekliyor";
    }
  } else if (gecen >= t) durum = "bitti";
  if (durum === "bitti") for (const x of adimlar) if (x.durum === "bekliyor") x.durum = "atlandi";
  if (durum === "bitti" && j.sonucDeger === undefined) j.sonucDeger = j.sonucFn ? j.sonucFn(j) : { tamam: true };
  const cal = adimlar.find((x) => x.durum === "calisiyor");
  asama = durum === "calisiyor" && cal ? cal.ad : null;
  const adim = (ad) => adimlar.find((x) => x.ad === ad) || {};
  const sayaclar = j.tur === "hikaye" ? { revize: adim("revize").durum === "bekliyor" ? "0/2" : "1/2", kontrol: adim("kontrol").durum === "bekliyor" ? "0/2" : "1/2" } : {};
  return {
    id, tur: j.tur, serit: j.serit, durum, asama, adimlar: adimlar.map(({ _bas, _bit, ...x }) => x), sayaclar, baslangic: new Date(j.baslangic).toISOString(),
    gecen_sn: Math.floor(gecen), istek: j.istek, sonuc: durum === "bitti" ? j.sonucDeger : null, hata,
  };
}
export const aktifIsler = () => Object.keys(S.isler).filter((id) => ["calisiyor", "bekliyor"].includes(isGoster(id).durum));

export function K(l) { return (S.K[l] ||= kelimeKur(l)); }
export function durumKuru(k) { return k.durum; }
