// Sahte API: kelime bankası, merdiven, gramer, önizleme, onay, ölçüm durumu.
// Bayraklar (bu dosya): &hata=bankabitti (5. karttan sonra banka tükenir, yenileme yolu) · &hata=bankabitti20
// (20 gerçek karttan sonra tükenir, "Testi bitir" yolu) · &hata=gramer (ilk gramer bankası işi hata verir).
// Gramer soruları sunucudaki gibi: A1-B2 doğrulanmış veriden (4 şık, `kural_id` istemciye gitmez), C1/C2 modelden (3 şık,
// ikinci kontrolden geçmiş). Kontrol yapılamazsa sunucuda iş hata verir; mock'ta aynı yol `&hata=banka`.
"use strict";
import { P, BOS, ANKI_KAPALI, HATA, HIZ, bekle, kopya, simdi, Hata, S, kelimeKur, K, isYarat, isGoster, aktifIsler } from "./cekirdek.js";
import { DILLER, SOZLUK, ONBELLEKLI, LIMAN, TREN, hikayeKur, sozlukObjesi, hikayeBul, hikayeDosyasi, oturum } from "./veri.js";

const GERCEK = ["window", "river", "doctor", "kitchen", "market", "journey", "borrow", "ancient", "neighbour", "reluctant", "negotiate", "fragile", "ubiquitous", "meticulous", "ephemeral", "candid", "wander", "scarce", "tangle", "vivid", "pledge", "grim", "hinder", "mellow", "stoic"];
const SAHTE = new Map([[6, "plinder"], [12, "stremble"], [18, "cravish"], [24, "dorniple"]]);
function kartSec(no, M) {
  if (SAHTE.has(no)) return { kelime: SAHTE.get(no), sahte: true };
  return { kelime: GERCEK[M.gercek % GERCEK.length], sahte: false };
}
const GRAMER = [
  ["She ___ to the market every Saturday.", ["go", "goes", "going", "is go"], 1, "en-pl-001"], ["If I ___ known, I would have come.", ["had", "have", "would", "has"], 0, "en-pl-040"],
  ["We ___ dinner when the phone rang.", ["were having", "have", "had had", "are having"], 0, "en-pl-041"], ["The report ___ by the team yesterday.", ["was finished", "finished", "has finish", "is finish"], 0, "en-pl-042"],
  ["He suggested that she ___ the offer.", ["accept", "accepts", "accepted to"], 0, "c1-1"], ["Hardly ___ she arrived when it began to rain.", ["had", "has", "did"], 0, "c1-2"],
];

function gramerSoru(i) {
  const [cumle, secenekler, , id] = GRAMER[i];
  return { no: i + 1, id, cumle, secenekler, en_cok: 8 };
}

const SIRA = ["A0", "A1", "A2", "B1", "B2", "C1", "C2"];
const TEMEL = [["water", "su", "I drink water.", "Su içerim."], ["house", "ev", "The house is big.", "Ev büyük."], ["eat", "yemek yemek", "We eat at home.", "Evde yemek yeriz."],
  ["good", "iyi", "This is a good book.", "Bu iyi bir kitap."], ["day", "gün", "It is a nice day.", "Güzel bir gün."], ["go", "gitmek", "I go to work.", "İşe giderim."],
  ["people", "insanlar", "The people are kind.", "İnsanlar nazik."], ["time", "zaman", "I have time today.", "Bugün zamanım var."], ["work", "iş, çalışmak", "I work in the city.", "Şehirde çalışırım."],
  ["friend", "arkadaş", "She is my friend.", "O benim arkadaşım."], ["want", "istemek", "I want some water.", "Biraz su istiyorum."], ["big", "büyük", "It is a big city.", "Büyük bir şehir."],
  ["food", "yemek, yiyecek", "The food is good.", "Yemek iyi."], ["see", "görmek", "I see a book.", "Bir kitap görüyorum."], ["night", "gece", "The night is long.", "Gece uzun."],
  ["book", "kitap", "I read a book.", "Bir kitap okurum."], ["child", "çocuk", "The child is small.", "Çocuk küçük."], ["come", "gelmek", "Come to my house.", "Evime gel."],
  ["small", "küçük", "It is a small house.", "Küçük bir ev."], ["city", "şehir", "I live in a city.", "Bir şehirde yaşarım."], ["know", "bilmek", "I know her.", "Onu tanırım."],
  ["new", "yeni", "I have a new friend.", "Yeni bir arkadaşım var."], ["family", "aile", "My family is here.", "Ailem burada."], ["make", "yapmak", "I make food.", "Yemek yaparım."],
  ["old", "eski, yaşlı", "The house is old.", "Ev eski."], ["money", "para", "I need money.", "Paraya ihtiyacım var."], ["say", "söylemek", "Say it again.", "Tekrar söyle."],
  ["road", "yol", "The road is long.", "Yol uzun."], ["morning", "sabah", "I eat in the morning.", "Sabahları yemek yerim."], ["think", "düşünmek", "I think so.", "Öyle düşünüyorum."]]
  .map(([lemma, anlam, ornek, ornek_tr]) => ({ lemma, anlam, ornek, ornek_tr }));

export const ADIMLAR = {
  merdiven_banka: [["yaz", "Kelime bankası hazırlanıyor", 3.0]], gramer_banka: [["yaz", "Gramer soruları hazırlanıyor", 2.0]],
  temel_kelimeler: [["temel", "Temel kelimeler hazırlanıyor", 2.0]],
};
export const GET = {
  // Kelime testi bitti, gramer seviyesi yok: girişte "Gramer testine devam et".
  "/api/olcum/durum": ({ g, q, dil }) => [200, { gramer_devam: !!(S.olcumNot && S.olcumNot.kelime && !S.olcumNot.gramer) }],
};
const tukenmeKarti = () => (HATA === "bankabitti" ? 6 : HATA === "bankabitti20" ? 24 : 0);
export const POST = {
  "/api/olcum/banka": ({ g, q, dil }) => {
    if (S.bankaHazir && !g.yenile) return [200, { hazir: true }];
    if (g.yenile) { S.bankaHazir = false; S.bankaIs = null; }
    if (S.bankaIs && ["calisiyor", "bekliyor"].includes(isGoster(S.bankaIs).durum)) return [202, { is_id: S.bankaIs }];
    const hata = HATA === "banka" && S.sayac.banka++ === 0;
    S.bankaIs = isYarat("merdiven_banka", { dil }, { hataAdim: hata ? "yaz" : null, sonuc: () => { S.bankaHazir = true; if (g.yenile) S.bankaYenilendi = true; return { hazir: true }; } });
    return [202, { is_id: S.bankaIs }];
  },
  "/api/olcum/merdiven/baslat": ({ g, q, dil }) => {
    if (!S.bankaHazir) throw new Hata(409, "banka_yok", "Kelime bankası henüz hazır değil.");
    if (tukenmeKarti() && S.sayac.tukendi && !S.bankaYenilendi) throw new Hata(409, "banka_bitti", "Bu test için sorulmamış kelime kalmadı.", { gercek: 0, bitirilebilir: false });
    S.M = { no: 1, gercek: 0, cevaplar: 0 };
    S.olcumNot = { kelime: false, gramer: false }; S.grBankaHazir = false;
    const k = kartSec(1, S.M); S.M.bekleyen = k;
    return [200, { kart: { no: 1, kelime: k.kelime, yeterli_mi: false }, toplam_yaklasik: 25 }];
  },
  "/api/olcum/merdiven/cevap": ({ g, q, dil }) => {
    const M = S.M;
    const bitti = () => new Hata(409, "banka_bitti", "Bu test için sorulmamış kelime kalmadı.", { gercek: M.gercek, bitirilebilir: M.gercek >= 20 });
    if (M && !M.bekleyen) throw bitti(); // tükenmiş test: yeniden basış aynı cevabı alır
    if (!M || g.no !== M.no) throw new Hata(409, "is_kurali", "Cevap bekleyen kartla eşleşmiyor.");
    if (!M.bekleyen.sahte) M.gercek++;
    M.no++;
    if (M.no > 25) { S.olcumNot.kelime = true; return [200, { bitti: true, sonuc: { kelime_tabani: 4200, kelime_seviyesi: "B2", donusler: [], gercek_kart: M.gercek, sahte_evet: 0, bilinen_iddialar: [], bilinmeyenler: [], bantlar: {} } }]; }
    if (M.no === tukenmeKarti() && !S.sayac.tukendi) { S.sayac.tukendi = 1; S.bankaYenilendi = false; M.bekleyen = null; throw bitti(); }
    const k = kartSec(M.no, M); M.bekleyen = k;
    const c = { bitti: false, kart: { no: M.no, kelime: k.kelime, yeterli_mi: M.gercek >= 20 } };
    if (P.has("oneri") && M.no === 10) c.oneri = "hic_bilmiyorum";
    return [200, c];
  },
  "/api/olcum/merdiven/bitir": ({ g, q, dil }) => {
    if (!S.M || S.M.gercek < 20) throw new Hata(409, "is_kurali", `en az 20 gerçek kelime gerekli (şu an ${S.M ? S.M.gercek : 0})`);
    S.olcumNot.kelime = true;
    return [200, { bitti: true, sonuc: { kelime_tabani: 4200, kelime_seviyesi: "B2" } }];
  },
  "/api/olcum/gramer/banka": ({ g, q, dil }) => {
    if (HATA === "gramer" && !S.sayac.gramer) { S.sayac.gramer = 1; return [202, { is_id: isYarat("gramer_banka", { dil }, { hataAdim: "yaz" }) }]; }
    if (S.grBankaHazir) return [202, { is_id: isYarat("gramer_banka", { dil }, { sonuc: () => ({ hazir: true }) }) }];
    return [202, { is_id: isYarat("gramer_banka", { dil }, { sonuc: () => { S.grBankaHazir = true; return { hazir: true }; } }) }];
  },
  "/api/olcum/gramer/baslat": ({ g, q, dil }) => {
    if (!S.grBankaHazir) throw new Hata(409, "banka_yok", "Gramer soruları henüz hazır değil.");
    S.G = 0; return [200, { soru: gramerSoru(0) }];
  },
  "/api/olcum/gramer/cevap": ({ g, q, dil }) => {
    const n = GRAMER[S.G] ? GRAMER[S.G][1].length : 3;
    if (g.secim !== "bilmiyorum" && !(Number.isInteger(g.secim) && g.secim >= 0 && g.secim < Math.min(n, 4))) throw new Hata(400, "gecersiz", "'secim' 0-3 arası bir sıra ya da \"bilmiyorum\" olmalı");
    S.G++;
    if (S.G >= GRAMER.length) { if (S.olcumNot) S.olcumNot.gramer = true; return [200, { bitti: true, gramer_seviyesi: "B2" }]; }
    return [200, { bitti: false, soru: gramerSoru(S.G) }];
  },
  "/api/olcum/onizleme": ({ g, q, dil }) => {
    if (g.kisa !== undefined && typeof g.kisa !== "boolean") throw new Hata(400, "gecersiz", "'kisa' true/false olmalı");
    const eskiSeviye = S.seviye ? { ...S.seviye } : null;
    let gramer = "B2";
    if (g.kisa) {
      if (!eskiSeviye) throw new Hata(409, "is_kurali", "Kısa kontrol için önceki bir ölçüm gerekli; tam ölçümü yap.");
      gramer = eskiSeviye.gramer;
      if (S.olcumNot) S.olcumNot.gramer = true;
    }
    const okuma = SIRA[Math.min(SIRA.indexOf("B2"), SIRA.indexOf(gramer))];
    S.M = { ...(S.M || {}), kisa: !!g.kisa, gramerOnceki: g.kisa ? gramer : null };
    return [200, {
      yeni: { onizleme: { kelime_tabani: 4200, kelime_tahmini: { deger: 4200, alt: 3150, ust: 5250 }, kelime_seviyesi: "B2", gramer_seviyesi: gramer, okuma_seviyesi: okuma, yontem: "merdiven", test_iddialari: 3 }, yazilmadi: true },
      eski: eskiSeviye ? { seviye: eskiSeviye, kelime_tahmini: S.taban ? { ...S.taban } : null } : null,
    }];
  },
  "/api/olcum/onayla": ({ g, q, dil }) => {
    if (!g.onay) return [200, { yazilmadi: true }];
    const gramer = S.M && S.M.kisa ? S.M.gramerOnceki : "B2";
    S.seviye = { kelime: "B2", gramer, okuma: SIRA[Math.min(SIRA.indexOf("B2"), SIRA.indexOf(gramer))] }; S.taban = { deger: 4200, alt: 3700, ust: 4700 }; S.profil.diller[S.profil.aktif_dil].asama = "okur";
    return [200, { yazildi: { olay: "yerlestirme", kelime_tabani: 4200, kelime_seviyesi: "B2", gramer_seviyesi: "B2", okuma_seviyesi: "B2", yontem: "merdiven" }, test_iddialari: 3 }];
  },
  "/api/olcum/hic-bilmiyorum": ({ g, q, dil }) => {
    if (typeof g.onay !== "boolean") throw new Hata(400, "gecersiz", "'onay' true/false olmalı");
    if (!g.onay) return [200, { yazilmadi: true }];
    S.seviye = { kelime: "A0", gramer: "A0", okuma: "A0" }; S.taban = null;
    const d = S.profil.diller[dil || S.profil.aktif_dil];
    if (d) d.asama = "baslangic";
    return [200, { yazildi: { olay: "yerlestirme", kelime_tabani: 0, kelime_seviyesi: "A0", gramer_seviyesi: "A0", okuma_seviyesi: "A0", yontem: "hic_bilmiyorum" }, test_iddialari: 0 }];
  },
  "/api/olcum/temel": ({ g, q, dil }) => {
    if (S.temel && !g.yenile) return [200, { kelimeler: kopya(S.temel) }];
    if (HATA === "temel" && (S.sayac.temel = (S.sayac.temel || 0) + 1) === 1) return [202, { is_id: isYarat("temel_kelimeler", { dil }, { hataAdim: "temel" }) }];
    return [202, { is_id: isYarat("temel_kelimeler", { dil }, { sonuc: () => { S.temel = kopya(TEMEL); return { kelimeler: kopya(TEMEL) }; } }) }];
  },
};
