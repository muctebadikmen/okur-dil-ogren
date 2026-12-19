// Sahte API: sohbet ve rol oyunu (U14). `?mock=1#/sohbet`; üç tur yazışma, düzeltme önerisi, kelimeye dokun → kart.
// Kişiler yazılan metne göre sabit yanıtlar verir; düzeltme yalnız birkaç bilinen hatada çıkar (en çok bir).
// `&hata=model`: ilk yanıt işi hata verir ("Tekrar dene" çalışır); `&hata=modelyok`: sözlük "model yok" döner.
"use strict";
import { BOS, HATA, Hata, S, K, isYarat, kopya } from "./cekirdek.js";
import { olayUygula, kelimeGibiMi } from "./kelime.js";
import { ekranBayragi } from "./bayrak.js";

export const ADIMLAR = {
  sohbet: [["sohbet", "Yanıt yazılıyor", 1.4]],
  sohbet_duzelt: [["sohbet_duzelt", "Düzeltme bakılıyor", 1.0]],
  sohbet_sozluk: [["sozluk", "Anlam aranıyor", 1.2]],
  sohbet_ceviri: [["ceviri", "Çeviri hazırlanıyor", 1.0]],
};

const KISILER = [
  { id: "emma", ad: "Emma", tanim: "Londra'da kütüphaneci; kitap ve yürüyüş sever." },
  { id: "leo", ad: "Leo", tanim: "Toronto'da aşçı; futbol sever." },
  { id: "maya", ad: "Maya", tanim: "Sidney'de öğrenci; müzik sever." },
];
const ETKINLIKLER = [
  { id: "serbest", ad: "Serbest sohbet", aciklama: "Konuyu sen seçersin, kişi sürdürür." },
  { id: "sorular", ad: "Sana sorular sorsun", aciklama: "Kişi sana kısa sorular sorar." },
  { id: "yirmi", ad: "20 soru", aciklama: "Kişi bir şey düşünür, sen evet ya da hayır soruları sorarsın." },
  { id: "rol", ad: "Rol oyunu", aciklama: "Bir sahnede karşılıklı konuşursunuz." },
];
const SAHNELER = [
  { id: "kafe", ad: "Kafede sipariş", karakter: "Barista", tanim: "Bir kafedesin; karşı taraf barista, öğrenci müşteri. İçecek ve yiyecek siparişi, fiyat, kişiselleştirme." },
  { id: "otel", ad: "Otelde giriş", karakter: "Resepsiyonist", tanim: "Bir otelin resepsiyonu; karşı taraf resepsiyonist, öğrenci misafir. Rezervasyon, oda, kahvaltı saati, anahtar." },
  { id: "yol", ad: "Yol sorma", karakter: "Yoldan geçen", tanim: "Sokakta yol soruluyor; karşı taraf yoldan geçen biri, öğrenci yolu soran. Yön tarifi, mesafe, toplu taşıma." },
  { id: "satis", ad: "Satış görüşmesi provası", karakter: "Müşteri", tanim: "Bir satış görüşmesi provası: karşı taraf yazılım ürünü değerlendiren ABD'li bir şirketin satın alma yetkilisi, öğrenci satıcı. Tanışma, ihtiyacı anlama, ürünü anlatma, itirazı karşılama, bir sonraki adımı kararlaştırma." },
];
const TEMPOLAR = [{ deger: 0, ad: "Yeni kelime yok" }, { deger: 1, ad: "Az (varsayılan)" }, { deger: 2, ad: "Biraz daha" }];

const YANITLAR = {
  serbest: ["Hi! I am Emma. What do you like to read?", "A bakery near the library sounds lovely. Do you go there often?",
    "I love the smell of fresh bread in the morning. What do you eat for breakfast?", "Tea is a good choice. Do you drink it with milk?"],
  sorular: ["Hello! Where do you live? Is it a big city?", "That sounds nice. What is your favourite season?", "I like autumn too. What do you do on the weekend?"],
  yirmi: ["I am thinking of something in the kitchen. Ask me a yes or no question.", "Yes, you can find it in most homes. Next question?", "No, it is not electric. Keep going!"],
  kafe: ["Good morning! What can I get for you today?", "Of course. Would you like that hot or iced?", "That will be four dollars. Anything else with it?"],
  otel: ["Welcome! Do you have a reservation with us?", "Thank you. I have a room on the third floor. Is that fine?", "Breakfast is served from seven to ten. Do you need help with your bags?"],
  yol: ["Hi! Can I help you? You look a little lost.", "The station is two blocks away. Turn left at the bakery.", "It takes about ten minutes to walk. Is that okay?"],
  satis: ["Thanks for making time. I have about twenty minutes. What does your product do?", "That is interesting, but the price seems high for our budget. How does the integration work?",
    "We already use another tool. Why should we switch to yours?", "Okay, send me a short proposal. What is the next step on your side?"],
};

// Bilinen hatalar: [kalıp, düzeltme üreticisi, neden]
const HATALAR = [
  [/\bI like book\b/i, (m) => m.replace(/\bbook\b/i, "books"), "Çoğul isimde -s eksik."],
  [/\bI is\b/, (m) => m.replace(/\bI is\b/, "I am"), "'I' ile 'am' kullanılır."],
  [/\byesterday\b.*\bI go\b|\bI go\b.*\byesterday\b/i, (m) => m.replace(/\bgo\b/, "went"), "Geçmiş zaman: 'go' yerine 'went'."],
  [/\bI go to bakery\b/i, (m) => m.replace(/to bakery/i, "to the bakery"), "'bakery' önünde 'the' gerekir."],
];

const SOZLUK = {
  bakery: ["isim", "fırın (ekmek, pasta)", ["pastane"]], library: ["isim", "kütüphane", []], lovely: ["sıfat", "hoş, güzel", []],
  breakfast: ["isim", "kahvaltı", []], bread: ["isim", "ekmek", []], morning: ["isim", "sabah", []], smell: ["isim", "koku", ["koklamak"]],
  budget: ["isim", "bütçe", []], integration: ["isim", "entegrasyon", ["bütünleşme"]], price: ["isim", "fiyat", []], proposal: ["isim", "teklif (yazılı)", ["öneri"]],
  switch: ["fiil", "geçmek, değiştirmek", ["şalter"]], reservation: ["isim", "rezervasyon", []], station: ["isim", "istasyon", []], iced: ["sıfat", "buzlu", []],
  read: ["fiil", "okumak", []], weekend: ["isim", "hafta sonu", []], autumn: ["isim", "sonbahar", []], kitchen: ["isim", "mutfak", []],
};
const LEMMA = { tickets: "ticket", books: "book", reads: "read", loved: "love", walking: "walk", bags: "bag" };

// SOHBET-K: seçilen yeni kelimeler (sunucudaki gibi 0-5) ve bitiş listesi.
const YENI_UST = 5;
const BITIS_DISI = new Set(["biliyorsun", "ogreniyor", "tanidik", "kalici", "zayiflayan", "karta_bekliyor", "yeni", "askida"]);
function yeniKelimeler(g) {
  const y = g.yeni_kelimeler;
  if (y === undefined || y === null) return null;
  if (!Array.isArray(y) || y.length > YENI_UST) throw new Hata(400, "gecersiz", `'yeni_kelimeler' en çok ${YENI_UST} öğelik bir liste olmalı`);
  const c = [];
  y.forEach((k, i) => {
    if (!k || typeof k !== "object" || Array.isArray(k) || Object.keys(k).some((a) => !["lemma", "anlam"].includes(a))) throw new Hata(400, "gecersiz", `'yeni_kelimeler[${i}]' yalnız lemma ve anlam taşıyan bir nesne olmalı`);
    if (typeof k.lemma !== "string" || !k.lemma.trim() || k.lemma.trim().length > 64 || !kelimeGibiMi(k.lemma)) throw new Hata(400, "gecersiz", `Bu bir kelime gibi görünmüyor: ${String(k.lemma || "").trim().slice(0, 64)}`);
    if (k.anlam !== undefined && k.anlam !== null && (typeof k.anlam !== "string" || !k.anlam.trim() || k.anlam.trim().length > 60)) throw new Hata(400, "gecersiz", `'yeni_kelimeler[${i}].anlam' en çok 60 karakterlik boş olmayan metin olmalı`);
    const L = k.lemma.trim().toLowerCase();
    if (!c.some((x) => x.lemma === L)) c.push({ lemma: L, anlam: k.anlam ? k.anlam.trim() : null });
  });
  return c;
}
const gecisBul = (metinler, L) => {
  const kalip = new RegExp(`(?<![\\p{L}\\p{M}])${kacis(L)}(?:s|es|ed|d|ing)?(?![\\p{L}\\p{M}])`, "iu");
  for (const m of metinler) for (const c of cumleler(m)) { const e = c.match(kalip); if (e) return [e[0], c]; }
  return null;
};
const disarida = (L) => { const k = S.K[L]; return !!k && (BITIS_DISI.has(k.durum) || !!(k.karta_bekleyen && k.karta_bekleyen.length) || !!(k.kartlar && k.kartlar.length)); };
function kelimeListesi(o) {
  const kisi = o.mesajlar.filter((m) => m.rol === "kisi").map((m) => m.metin);
  const anlamK = (L) => ((S.K[L] || {}).kuyruk || {}).anlam || null;
  const liste = [], gorulen = new Set();
  for (const k of o.yeni_kelimeler || []) {
    const g = gecisBul(kisi, k.lemma);
    if (!g || gorulen.has(k.lemma) || disarida(k.lemma)) continue;
    gorulen.add(k.lemma);
    liste.push({ lemma: k.lemma, kaynak: "hedef", yuzey: g[0], cumle: g[1], anlam: k.anlam || anlamK(k.lemma), anlam_onerisi: null });
  }
  for (const [L, v] of Object.entries(o.bakilanlar).sort((a, b) => a[1].mesaj_no - b[1].mesaj_no)) {
    if (gorulen.has(L) || disarida(L)) continue;
    gorulen.add(L);
    liste.push({ lemma: L, kaynak: "bakildi", yuzey: v.yuzey, cumle: v.cumle, anlam: anlamK(L), anlam_onerisi: v.anlam || null });
  }
  return liste;
}
const guncelOzet = (o) => (o.ozet && o.ozet.kelime_listesi ? { ...o.ozet, kelime_listesi: o.ozet.kelime_listesi.filter((x) => !disarida(x.lemma)) } : o.ozet);

const kelimeler = (m) => [...String(m).matchAll(/[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu)].map((e) => e[0]);
const cumleler = (m) => String(m).split(/(?<=[.!?。？！…])\s+/u).map((s) => s.trim()).filter(Boolean);
const kacis = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const cumleBul = (metin, yuzey) => {
  const kalip = new RegExp(`(?<![\\p{L}\\p{M}])${kacis(yuzey)}(?![\\p{L}\\p{M}])`, "iu");
  const l = cumleler(metin);
  const i = l.findIndex((c) => kalip.test(c));
  return i < 0 ? null : [i, l[i]];
};

function oturum() {
  if (!S.sohbet) { S.sohbet = { liste: {}, sayac: 0 }; ornekKur(S.sohbet); }
  return S.sohbet;
}

// Ekran görüntüsü bayrağı `&sohbet=konus|rol|yaziyor|bitti` (yalnız mock'ta): adres `#/sohbet/sohbet-ornek`. Açık sohbet varken
// kurulum ekranı "Süren sohbet" satırını gösterir. Bayrak yoksa hiçbir sohbet kurulmaz.
function ornekKur(t) {
  const b = ekranBayragi("sohbet");
  if (!b) return;
  const rol = b === "rol";
  const ben = (no, metin, duzeltme = null) => ({ no, rol: "ben", metin, t: new Date().toISOString(), duzeltme, duzeltme_durumu: duzeltme ? "var" : "yok" });
  const kisi = (no, metin) => ({ no, rol: "kisi", metin, t: new Date().toISOString(), duzeltme: null, duzeltme_durumu: null });
  const mesajlar = rol
    ? [kisi(1, YANITLAR.kafe[0]), ben(2, "I would like a coffee, please."), kisi(3, YANITLAR.kafe[1]),
      ben(4, "Iced, please. I go to bakery every morning.", { duzeltilmis: "Iced, please. I go to the bakery every morning.", neden: "'bakery' önünde 'the' gerekir." }), kisi(5, YANITLAR.kafe[2])]
    : [kisi(1, YANITLAR.serbest[0]), ben(2, "I like book and I like walking."), kisi(3, YANITLAR.serbest[1]),
      ben(4, "Yes, I go to bakery every morning.", { duzeltilmis: "Yes, I go to the bakery every morning.", neden: "'bakery' önünde 'the' gerekir." }), kisi(5, YANITLAR.serbest[2])];
  if (b === "yaziyor") mesajlar.pop();
  const id = "sohbet-ornek";
  const o = { id, dil: "en", olusturma: new Date().toISOString(), etkinlik: rol ? "rol" : "serbest",
    kisi: rol ? { id: "sahne", ad: "Barista", tanim: "" } : KISILER[0], sahne: rol ? SAHNELER[0] : null, tempo: 0, mesajlar, bitti: false, ozet: null,
    bakilanlar: {}, sozluk: {}, ceviri: {}, bekleyen_yanit: null,
    yeni_kelimeler: rol ? [{ lemma: "iced", anlam: "buzlu" }] : [{ lemma: "smell", anlam: "koku" }, { lemma: "tide", anlam: "gelgit" }] };
  t.liste[id] = o; t.sayac = 1;
  if (b === "yaziyor") { mesajlar.push(ben(5, "Tea, with a little milk.")); o.bekleyen_yanit = yanitKuyrukla(o, "yanit"); }
  if (b === "bitti") {
    olayUygula({ olay: "bakildi", lemma: "bakery", cumle: mesajlar[2].metin });
    o.bakilanlar = { bakery: { yuzey: "bakery", cumle: mesajlar[2].metin, mesaj_no: 3, anlam: "fırın (ekmek, pasta)" }, lovely: { yuzey: "lovely", cumle: mesajlar[2].metin, mesaj_no: 3, anlam: "hoş, güzel" } };
    o.bitti = true;
    o.ozet = { kisi: o.kisi.ad, etkinlik: o.etkinlik, sahne: null, mesaj_sayisi: 2,
      baktiklarin: Object.entries(o.bakilanlar).map(([lemma, v]) => ({ lemma, yuzey: v.yuzey, cumle: v.cumle, durum: (S.K[lemma] || {}).durum || null, anlam_onerisi: v.anlam })),
      duzeltme_sayisi: 1, duzeltmeler: [{ yazdigin: mesajlar[3].metin, ...mesajlar[3].duzeltme }], kelime_listesi: kelimeListesi(o) };
  }
}
function bul(g) {
  const o = oturum().liste[g.sohbet_id];
  if (!o) throw new Hata(404, "yok", "Sohbet yok.", { sohbet_id: g.sohbet_id });
  return o;
}
function disari(o) {
  const { plan, sozluk, ceviri, yeni_kelimeler, ...d } = o;
  return { ...kopya(d), ozet: o.bitti ? guncelOzet(o) : o.ozet, bakilanlar: Object.keys(o.bakilanlar).sort(), bekleyen_yanit: o.bekleyen_yanit,
    yeni_kelimeler: Array.isArray(yeni_kelimeler) ? yeni_kelimeler.map((k) => k.lemma) : null };
}

// Yanıt işi bittiğinde (sonuc çağrısı) mesaj eklenir; iş okunmadan bitmesin diye yoklama sırasında çalışır.
function yanitKuyrukla(o, gorev) {
  const hataVer = HATA === "model" && (S.sayac.sohbet = (S.sayac.sohbet || 0) + 1) === 1;
  const id = isYarat("sohbet", { sohbet_id: o.id }, {
    hataAdim: hataVer ? "sohbet" : null,
    sonuc: () => {
      o.bekleyen_yanit = null;
      const kume = o.sahne ? YANITLAR[o.sahne.id] || YANITLAR.satis : YANITLAR[o.etkinlik] || YANITLAR.serbest;
      const n = o.mesajlar.filter((m) => m.rol === "kisi").length;
      const kisiMetni = o.mesajlar.filter((m) => m.rol === "kisi").map((m) => m.metin);
      const sira = (o.yeni_kelimeler || []).find((k) => !gecisBul(kisiMetni, k.lemma));
      const metin = kume[n % kume.length] + (sira ? ` I thought of the word ${sira.lemma} today.` : "");
      const m = { no: o.mesajlar.length + 1, rol: "kisi", metin, t: new Date().toISOString(), duzeltme: null, duzeltme_durumu: null };
      if (!o.bitti) o.mesajlar.push(m);
      return { mesaj: o.bitti ? null : m };
    },
  });
  o.bekleyen_yanit = id;
  return id;
}

export const GET = {
  "/api/sohbet/secenek": ({ q }) => {
    const o = oturum();
    const acik = Object.values(o.liste).filter((x) => !x.bitti).sort((a, b) => (a.olusturma < b.olusturma ? 1 : -1))[0];
    return [200, { kisiler: KISILER, etkinlikler: ETKINLIKLER, sahneler: SAHNELER.map(({ karakter, ...s }) => s), tempolar: TEMPOLAR, varsayilan_tempo: 1,
      ogrenci: BOS ? null : { bant: "B1", ilgi_alanlari: [...(S.profil.ilgi_alanlari || [])] },
      acik: acik ? { id: acik.id, kisi: acik.kisi.ad, etkinlik: acik.etkinlik, sahne: acik.sahne ? acik.sahne.ad : null, mesaj_sayisi: acik.mesajlar.filter((m) => m.rol === "ben").length, olusturma: acik.olusturma } : null }];
  },
  "/api/sohbet": ({ q }) => {
    if (!q.get("id")) throw new Hata(400, "gecersiz", "geçersiz sohbet id");
    const o = oturum().liste[q.get("id")];
    if (!o) throw new Hata(404, "yok", "Sohbet yok.", { sohbet_id: q.get("id") });
    // yanıt işi okunurken sonuç hesaplanır (isGoster); burada bekleyen iş bittiyse temizlenmiştir
    return [200, { sohbet: disari(o) }];
  },
};

export const POST = {
  "/api/sohbet/baslat": ({ g, dil }) => {
    if (BOS) throw new Hata(404, "yok", "Bu dil profilde yok.");
    const et = ETKINLIKLER.find((e) => e.id === g.etkinlik);
    if (!et) throw new Hata(400, "gecersiz", "'etkinlik' geçersiz.");
    let tempo = g.tempo === undefined || g.tempo === null ? 1 : g.tempo;
    if (![0, 1, 2].includes(tempo)) throw new Hata(400, "gecersiz", "'tempo' 0 ile 2 arasında tam sayı olmalı");
    const yeni = yeniKelimeler(g);
    if (yeni !== null) tempo = 0;
    let kisi = null, sahne = null;
    if (g.kisi_ozel) kisi = { id: "ozel", ad: g.kisi_ozel.ad, tanim: g.kisi_ozel.tanim };
    else if (g.kisi) { kisi = KISILER.find((k) => k.id === g.kisi); if (!kisi) throw new Hata(400, "gecersiz", "Bu dil için böyle bir kişi yok."); }
    if (g.etkinlik === "rol") {
      if (g.sahne_ozel) sahne = { id: "ozel", ad: "Kendi sahnen", karakter: "Karşı taraf", tanim: g.sahne_ozel };
      else sahne = SAHNELER.find((s) => s.id === g.sahne);
      if (!sahne) throw new Hata(400, "gecersiz", "Rol oyunu için bir sahne seç ya da kendi sahneni yaz.");
      kisi ||= { id: "sahne", ad: sahne.karakter, tanim: "" };
    } else if (!kisi) throw new Hata(400, "gecersiz", "Bir kişi seç ya da kendi kişini tarif et.");
    const t = oturum();
    t.sayac += 1;
    const id = `sohbet-${dil}-20261122-1030${String(t.sayac).padStart(2, "0")}-${String(t.sayac).padStart(4, "a")}`;
    const o = { id, dil, olusturma: new Date().toISOString(), etkinlik: g.etkinlik, kisi, sahne, tempo, mesajlar: [], bitti: false, ozet: null, bakilanlar: {}, sozluk: {}, ceviri: {}, bekleyen_yanit: null, yeni_kelimeler: yeni };
    t.liste[id] = o;
    return [202, { sohbet_id: id, is_id: yanitKuyrukla(o, "ac") }];
  },
  "/api/sohbet/yaz": ({ g }) => {
    const o = bul(g);
    const metin = String(g.metin || "").trim();
    if (!metin || metin.length > 600) throw new Hata(400, "gecersiz", "'metin' 1-600 karakter olmalı");
    if (o.bitti) throw new Hata(409, "bitti", "Bu sohbet bitti.");
    if (o.bekleyen_yanit) throw new Hata(409, "mesgul", "Kişi hâlâ yazıyor; yanıtı bekle.", { is_id: o.bekleyen_yanit });
    const no = o.mesajlar.length + 1;
    const m = { no, rol: "ben", metin, t: new Date().toISOString(), duzeltme: null, duzeltme_durumu: "bekliyor" };
    o.mesajlar.push(m);
    const yanit = yanitKuyrukla(o, "yanit");
    const duzelt = isYarat("sohbet_duzelt", { sohbet_id: o.id, mesaj_no: no }, {
      sonuc: () => {
        const h = HATALAR.find(([k]) => k.test(metin));
        if (h) { m.duzeltme = { duzeltilmis: h[1](metin), neden: h[2] }; m.duzeltme_durumu = "var"; }
        else m.duzeltme_durumu = "yok";
        return { no, duzeltme: m.duzeltme, duzeltme_durumu: m.duzeltme_durumu };
      },
    });
    return [202, { mesaj_no: no, is_id: yanit, duzelt_is_id: duzelt }];
  },
  "/api/sohbet/tekrar": ({ g }) => {
    const o = bul(g);
    if (o.bitti) throw new Hata(409, "bitti", "Bu sohbet bitti.");
    if (o.bekleyen_yanit && S.isler[o.bekleyen_yanit] && !S.isler[o.bekleyen_yanit].hataAdim) return [202, { is_id: o.bekleyen_yanit }];
    if (o.mesajlar.length > 0 && o.mesajlar[o.mesajlar.length - 1].rol !== "ben") throw new Hata(400, "gecersiz", "Bekleyen bir yanıt yok.");
    return [202, { is_id: yanitKuyrukla(o, o.mesajlar.length ? "yanit" : "ac") }];
  },
  "/api/sohbet/bak": ({ g, dil }) => {
    const o = bul(g);
    const m = o.mesajlar.find((x) => x.no === g.mesaj_no);
    if (!m) throw new Hata(404, "yok", "Mesaj yok.", { mesaj_no: g.mesaj_no });
    const yuzey = String(g.yuzey || "").trim();
    if (m.rol !== "kisi") throw new Hata(400, "gecersiz", "Yalnız kişinin mesajındaki kelimelere dokunulur.");
    const b = yuzey && cumleBul(m.metin, yuzey);
    if (!b) throw new Hata(400, "gecersiz", "Bu kelime bu mesajda yok.");
    const cumle = b[1];
    const anahtar = `m${m.no}|${yuzey.toLowerCase()}`;
    const bos = { lemma: null, yuzey, cumle, ad: false, sozluk: null, yazildi: false, kayit: null, durum: null, is_id: null };
    const bakis = (s) => {
      const lemma = s.lemma.toLowerCase();
      const c = { ...bos, lemma, sozluk: s };
      if (!o.bakilanlar[lemma]) {
        const kk = K(lemma); const once = kk.bakis;
        olayUygula({ olay: "bakildi", lemma, cumle });
        o.bakilanlar[lemma] = { yuzey, cumle, mesaj_no: m.no, anlam: s.bu_cumlede || null };
        c.yazildi = true;
        c.kayit = { durum: S.K[lemma].durum, onceki_bakis: once, kayitli_mi: !!S.K[lemma].durum };
      }
      const k = S.K[lemma];
      c.durum = k && k.durum ? { ...kopya(k), anki_etiket: k.karta_bekleyen && k.karta_bekleyen.length ? "gonderilmedi" : k.kartlar && k.kartlar.length ? "ankide" : null } : null;
      return c;
    };
    if (o.sozluk[anahtar]) return [200, bakis(o.sozluk[anahtar])];
    if (HATA === "modelyok") return [200, { ...bos, model_yok: true }];
    const uret = () => {
      const l = (LEMMA[yuzey.toLowerCase()] || yuzey.toLowerCase());
      const d = SOZLUK[l];
      const s = d ? { lemma: l, tur: d[0], bu_cumlede: d[1], diger_anlamlar: d[2], not: "", ozel_ad: false, emin: true }
        : { lemma: l, tur: "", bu_cumlede: `(örnek) ${yuzey}`, diger_anlamlar: [], not: "", ozel_ad: false, emin: true };
      o.sozluk[anahtar] = s;
      return bakis(s);
    };
    return [200, { ...bos, is_id: isYarat("sohbet_sozluk", { sohbet_id: o.id, mesaj_no: m.no, yuzey }, { sonuc: uret }) }];
  },
  "/api/sohbet/ceviri": ({ g }) => {
    const o = bul(g);
    const m = o.mesajlar.find((x) => x.no === g.mesaj_no);
    if (!m) throw new Hata(404, "yok", "Mesaj yok.", { mesaj_no: g.mesaj_no });
    if (m.rol !== "kisi") throw new Hata(400, "gecersiz", "Yalnız kişinin mesajındaki kelimelere dokunulur.");
    const b = cumleBul(m.metin, String(g.yuzey || ""));
    if (!b) throw new Hata(400, "gecersiz", "Bu kelime bu mesajda yok.");
    const anahtar = `m${m.no}|c${b[0]}`;
    if (o.ceviri[anahtar]) return [200, { cumle: b[1], ceviri: o.ceviri[anahtar], is_id: null }];
    const id = isYarat("sohbet_ceviri", { sohbet_id: o.id, mesaj_no: m.no }, {
      sonuc: () => { o.ceviri[anahtar] = `(örnek çeviri) ${b[1]}`; return { cumle: b[1], ceviri: o.ceviri[anahtar] }; },
    });
    return [200, { cumle: b[1], ceviri: null, is_id: id }];
  },
  "/api/sohbet/bitir": ({ g }) => {
    const o = bul(g);
    if (o.bitti) return [200, { ozet: guncelOzet(o), zaten_bitti: true }];
    const ben = o.mesajlar.filter((m) => m.rol === "ben");
    const duz = ben.filter((m) => m.duzeltme).map((m) => ({ yazdigin: m.metin, ...m.duzeltme }));
    o.bitti = true;
    o.ozet = {
      kisi: o.kisi.ad, etkinlik: o.etkinlik, sahne: o.sahne ? o.sahne.ad : null, mesaj_sayisi: ben.length,
      baktiklarin: Object.entries(o.bakilanlar).sort((a, b) => a[1].mesaj_no - b[1].mesaj_no).map(([lemma, v]) => ({ lemma, yuzey: v.yuzey, cumle: v.cumle, durum: (S.K[lemma] || {}).durum || null, anlam_onerisi: v.anlam })),
      duzeltme_sayisi: duz.length, duzeltmeler: duz.slice(0, 5), kelime_listesi: kelimeListesi(o),
    };
    return [200, { ozet: o.ozet, zaten_bitti: false }];
  },
};
