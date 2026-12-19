// Sahte API örnek verisi: diller, sözlük, hikâyeler, açılış durumu (S.K, S.hikayeler).
"use strict";
import { P, BOS, ANKI_KAPALI, HATA, HIZ, bekle, kopya, simdi, Hata, S, kelimeKur, K, isYarat, isGoster, aktifIsler } from "./cekirdek.js";

export const DILLER = { en: ["English", "İngilizce"], ko: ["Korean", "Korece"], es: ["Spanish", "İspanyolca"], de: ["German", "Almanca"], fr: ["French", "Fransızca"], it: ["Italian", "İtalyanca"], ru: ["Russian", "Rusça"], ar: ["Arabic", "Arapça"], ja: ["Japanese", "Japonca"] };

export const LEMMA = { ran: "run", had: "have", left: "leave", checked: "check", saw: "see", came: "come", was: "be", were: "be", been: "be", drinking: "drink", looked: "look", smiled: "smile", knew: "know", missed: "miss", said: "say", laughed: "laugh", sat: "sit", waited: "wait", waiting: "wait", began: "begin", minutes: "minute", doors: "door", lines: "line", fishermen: "fisherman", nets: "net", eyes: "eye", woke: "wake", walked: "walk", fixing: "fix", wanted: "want", arrived: "arrive", offered: "offer", touched: "touch", rain: "rain" };
export const SOZLUK = {
  run: ["fiil", "koştu", ["yönetmek", "çalışmak"], ""],
  platform: ["isim", "peron", ["platform", "sahne"], "Türkçedeki \"platform\" daha çok tartışma zemini anlamında kullanılır."],
  delay: ["isim", "gecikme", ["ertelemek"], ""],
  leave: ["fiil", "kalktı (ayrıldı)", ["bırakmak", "izin"], ""],
  board: ["isim", "pano", ["kurul", "gemiye binmek"], ""],
  station: ["isim", "istasyon", [], ""], empty: ["sıfat", "boş", [], ""], wind: ["isim", "rüzgâr", [], ""],
  coat: ["isim", "palto", ["kat (boya)"], ""], coffee: ["isim", "kahve", [], ""], ticket: ["isim", "bilet", ["ceza (trafik)"], ""],
  office: ["isim", "gişe (bu bağlamda)", ["ofis", "makam"], ""], miss: ["fiil", "kaçırdı", ["özlemek", "ıskalamak"], ""],
  strange: ["sıfat", "tuhaf", [], ""], bench: ["isim", "bank (oturma)", ["tezgâh"], "Para bankası değil."], clock: ["isim", "saat (duvar)", [], "Kol saati: watch."],
  strike: ["fiil", "çalmak (saat)", ["vurmak", "grev yapmak"], ""], midnight: ["isim", "gece yarısı", [], ""],
  harbour: ["isim", "liman", ["sığınak"], ""], pier: ["isim", "iskele", [], ""], fisherman: ["isim", "balıkçı", [], ""],
  net: ["isim", "ağ", [], ""], captain: ["isim", "kaptan", [], ""], offer: ["fiil", "ikram etti", ["teklif etmek"], ""],
  bay: ["isim", "körfez", [], ""], cross: ["fiil", "karşıya geçmek", ["haç"], ""], arrive: ["fiil", "varmak", [], ""], fix: ["fiil", "onarmak", ["sabitlemek"], ""],
  touch: ["fiil", "dokundu", [], ""],
};
// Yedek sözlük: yaygın kelimeler için kısa Türkçe anlam (demo "kesin değil" ile dolmasın). `somewhere` bilerek yok:
// "Bu cümledeki anlamı kesin değil." durumunu göstermek için tek belirsiz kelime.
export const YEDEK_SOZLUK = {
  the: ["belirteç", "(belirli tanımlık)"], a: ["belirteç", "bir"], to: ["edat", "-e, -a"], in: ["edat", "içinde"], on: ["edat", "üzerinde"], at: ["edat", "-de, -da"],
  of: ["edat", "-in, -ın"], for: ["edat", "için"], by: ["edat", "tarafından"], as: ["bağlaç", "gibi"], if: ["bağlaç", "eğer"], but: ["bağlaç", "ama"],
  because: ["bağlaç", "çünkü"], and: ["bağlaç", "ve"], she: ["zamir", "o (kadın)"], he: ["zamir", "o (erkek)"], her: ["zamir", "ona, onun"], it: ["zamir", "o, bu"],
  you: ["zamir", "sen"], i: ["zamir", "ben"], be: ["fiil", "olmak"], have: ["fiil", "sahip olmak"], come: ["fiil", "gelmek"], see: ["fiil", "görmek"],
  say: ["fiil", "söylemek"], look: ["fiil", "bakmak"], smile: ["fiil", "gülümsemek"], laugh: ["fiil", "gülmek"], know: ["fiil", "bilmek"], drink: ["fiil", "içmek"],
  check: ["fiil", "kontrol etmek"], open: ["sıfat", "açık"], begin: ["fiil", "başlamak"], sit: ["fiil", "oturmak"], wait: ["fiil", "beklemek"], down: ["zarf", "aşağı"],
  airport: ["isim", "havalimanı"], busy: ["sıfat", "yoğun"], noisy: ["sıfat", "gürültülü"], big: ["sıfat", "büyük"], suitcase: ["isim", "bavul"], last: ["sıfat", "son"],
  train: ["isim", "tren"], already: ["zarf", "çoktan"], long: ["sıfat", "uzun"], every: ["belirteç", "her"], line: ["isim", "hat, sıra"], almost: ["zarf", "neredeyse"],
  cold: ["sıfat", "soğuk"], through: ["edat", "içinden"], door: ["isim", "kapı"], man: ["isim", "adam"], grey: ["sıfat", "gri"], near: ["edat", "yakınında"],
  story: ["isim", "hikâye"], two: ["sayı", "iki"], minute: ["isim", "dakika"], day: ["isim", "gün"], morning: ["isim", "sabah"], dark: ["sıfat", "karanlık"],
};
export const BELIRSIZ_KELIME = "somewhere";

export const ONBELLEKLI = new Set(["run", "platform", "delay", "leave", "board", "station", "coffee", "miss", "harbour"]);

// [ingilizce, türkçe]
export const TREN = {
  baslik: "The Last Train", seviye: "B2", hedef: ["platform", "delay"], ad: ["Anna"],
  hedefAnlam: { platform: "peron", delay: "gecikme" },
  paragraflar: [
    [["Anna ran to the platform, but the last train had already left.", "Anna perona koştu ama son tren çoktan kalkmıştı."],
     ["She checked the board and saw a long delay on every line.", "Panoya baktı ve her hatta uzun bir gecikme gördü."],
     ["The station was almost empty, and a cold wind came through the open doors.", "İstasyon neredeyse boştu ve açık kapılardan soğuk bir rüzgâr giriyordu."]],
    [["A man in a grey coat was drinking coffee near the ticket office.", "Gri paltolu bir adam bilet gişesinin yanında kahve içiyordu."],
     ["He looked at her and smiled, as if he already knew her story.", "Ona baktı ve sanki hikâyesini zaten biliyormuş gibi gülümsedi."],
     ["\"You missed it by two minutes,\" he said.", "\"İki dakikayla kaçırdın,\" dedi."]],
    [["Anna laughed, because it had been a long and strange day.", "Anna güldü, çünkü uzun ve tuhaf bir gün olmuştu."],
     ["She sat down on a bench and waited for the morning train.", "Bir banka oturdu ve sabah trenini bekledi."],
     ["Somewhere in the dark, a clock began to strike midnight.", "Karanlıkta bir yerde bir saat gece yarısını çalmaya başladı."]],
  ],
};
export const LIMAN = {
  baslik: "The Harbour at Dawn", seviye: "B2", hedef: ["harbour", "pier"], ad: ["Marta"],
  hedefAnlam: { harbour: "liman", pier: "iskele" },
  paragraflar: [
    [["Marta woke up early and walked to the harbour.", "Marta erken uyandı ve limana yürüdü."],
     ["The fishermen were already fixing their nets.", "Balıkçılar ağlarını çoktan onarıyordu."],
     ["A small boat was waiting at the end of the pier.", "İskelenin ucunda küçük bir tekne bekliyordu."]],
    [["She wanted to cross the bay before the rain arrived.", "Yağmur gelmeden körfezi geçmek istiyordu."],
     ["The captain, an old man with kind eyes, offered her a cup of tea.", "Kaptan, kibar gözlü yaşlı bir adam, ona bir fincan çay ikram etti."],
     ["They left the harbour as the first light touched the water.", "İlk ışık suya dokunurken limandan ayrıldılar."]],
  ],
};
export const ESKI = { baslik: "A Long Morning at the Airport", seviye: "A2", hedef: [], ad: [], hedefAnlam: {}, paragraflar: [[["The airport was busy and noisy.", "Havalimanı kalabalık ve gürültülüydü."], ["Leila had a big suitcase.", "Leila'nın büyük bir bavulu vardı."]]] };

const RE = /[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu;
export function cumleKur(pi, si, metin, ad) {
  const parcalar = []; let son = 0, no = 0;
  for (const m of metin.matchAll(RE)) {
    if (m.index > son) parcalar.push({ m: metin.slice(son, m.index), k: false });
    const y = m[0].toLowerCase();
    parcalar.push({ m: m[0], k: true, no: no++, lemma: LEMMA[y] || y, ad: ad.includes(m[0]) });
    son = m.index + m[0].length;
  }
  if (son < metin.length) parcalar.push({ m: metin.slice(son), k: false });
  return { id: `p${pi}s${si}`, metin, parcalar };
}
export function hikayeKur(id, s, ek = {}) {
  return {
    id, dil: "en", baslik: s.baslik, tur: "tek", seviye: s.seviye, uzunluk: "kisa", parca: null, seri: null, secenekler: null, bitti: false,
    meta: { kapsama: 97.4, uyum: "Rahat", yeni_kelime_sayisi: s.hedef.length + 4 },
    hedef_kelimeler: s.hedef, hedef_anlamlar: s.hedefAnlam,
    paragraflar: s.paragraflar.map((p, pi) => p.map(([en], si) => cumleKur(pi + 1, si + 1, en, s.ad))),
    _tr: Object.fromEntries(s.paragraflar.flatMap((p, pi) => p.map(([, tr], si) => [`p${pi + 1}s${si + 1}`, tr]))),
    olusturma: new Date().toISOString(), ...ek,
  };
}

// ---------------------------------------------------------------- açılış verisi
if (!BOS) {
  const t = new Date().toISOString();
  S.K.island = kelimeKur("island", { durum: "biliyorsun", iddia: { kaynak: "test", t } });
  S.K.coffee = kelimeKur("coffee", { bakis: 1, baglamlar: ["Inside, the shop was warm and full of the smell of coffee."] });
  S.K.suitcase = kelimeKur("suitcase", { durum: "yeni", anlamlar: ["bavul"], baglamlar: ["Leila had a big suitcase, and Tom had only a small bag."], kartlar: [{ asama: 1, aralik: 0 }] });
  S.K.platform = kelimeKur("platform", { durum: "ogreneceklerde", kuyruk: { anlam: "peron", cumle: null, kaynak: "manuel", oncelik: 1, t } });
  S.K.delay = kelimeKur("delay", { durum: "ogreneceklerde", kuyruk: { anlam: null, cumle: null, kaynak: "manuel", oncelik: 2, t } });
  S.K.harbour = kelimeKur("harbour", { durum: "ogreneceklerde", kuyruk: { anlam: "liman", cumle: null, kaynak: "manuel", oncelik: 3, t } });
  S.K.pier = kelimeKur("pier", { durum: "ogreneceklerde", kuyruk: { anlam: null, cumle: null, kaynak: "manuel", oncelik: 4, t } });
  // "The Last Train" metnindeki işaretler: Anki'de (kartlı), Anki'ye gönderilmedi (bekleyen), Öğreneceklerde, Biliyorsun, kayıtsız bakış (coffee)
  S.K.station = kelimeKur("station", { durum: "ogreniyor", anlamlar: ["istasyon"], baglamlar: ["The station was almost empty."], kartlar: [{ asama: 2, aralik: 3 }] });
  S.K.bench = kelimeKur("bench", { durum: "karta_bekliyor", anlamlar: ["bank (oturma)"], baglamlar: ["She sat down on a bench."], karta_bekleyen: ["en:bench:bank (oturma)"] });
  S.K.wind = kelimeKur("wind", { durum: "ogreneceklerde", kuyruk: { anlam: "rüzgâr", cumle: null, kaynak: "manuel", oncelik: 5, t } });
  S.K.coat = kelimeKur("coat", { durum: "biliyorsun", iddia: { kaynak: "test", t } });
  S.K.reluctant = kelimeKur("reluctant", { durum: "zayiflayan", anlamlar: ["isteksiz"], baglamlar: ["He was reluctant to leave."], kartlar: [{ asama: 2, aralik: 2 }] });
  S.hikayeler.push(hikayeKur("en-20261115-044552", ESKI, { bitti: true, olusturma: "2026-11-15T04:45:52+03:00" }));
  S.hikayeler.push(hikayeKur("en-20261121-101530", TREN, { olusturma: new Date(simdi() - 36e5).toISOString() }));
  S.oturum["en-20261115-044552"] = { bakilanlar: [], anlamadim: [], bitti: true, bitis: { bitis: { hikaye_id: "en-20261115-044552", baslik: ESKI.baslik, sure_dk: 1, sayilar: { bakilan: 2, anlamadim: 0 }, bakilan: [], anlamadim: [], kart_adaylari: [], nasildi: "tam" }, baktiklarin: [], zaten_bitti: false } };
}

// ---------------------------------------------------------------- yardımcılar
export function sozlukObjesi(lemma, cumle) {
  const d = SOZLUK[lemma] || (lemma !== BELIRSIZ_KELIME && YEDEK_SOZLUK[lemma] ? [YEDEK_SOZLUK[lemma][0], YEDEK_SOZLUK[lemma][1], [], ""] : null);
  if (!d) return { lemma, tur: "", bu_cumlede: "", diger_anlamlar: [], not: "", ozel_ad: false, emin: false };
  return { lemma, tur: d[0], bu_cumlede: d[1], diger_anlamlar: d[2], not: d[3], ozel_ad: false, emin: true };
}
export function hikayeBul(id) {
  const h = S.hikayeler.find((x) => x.id === id);
  if (!h) throw new Hata(404, "yok", "Hikâye bulunamadı.");
  return h;
}
export const hikayeDosyasi = (h) => { const { _tr, ...d } = h; return d; };
export function oturum(id) { return (S.oturum[id] ||= { bakilanlar: [], anlamadim: [], bitti: false, bitis: null }); }
