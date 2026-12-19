// Sahte API: bağlam, özet, kelime/kuyruk listeleri, hikâye dosyası, işler, seviye, zorluk.
"use strict";
import { P, BOS, ANKI_KAPALI, HATA, HIZ, bekle, kopya, simdi, Hata, S, kelimeKur, K, isYarat, isGoster, aktifIsler } from "./cekirdek.js";
import { DILLER, SOZLUK, ONBELLEKLI, LIMAN, TREN, hikayeKur, sozlukObjesi, hikayeBul, hikayeDosyasi, oturum } from "./veri.js";
import { ekranBayragi } from "./bayrak.js";
import { ankiBlok, ankiEtiketi, ankiBekleyen } from "./anki.js";

// Hikâye listesi bayrakları (U9): &hikayeler=cok (27 eski metin, sayfalama) · &hikayeler=bos (profil var, hikâye yok).
// &hata=ozet: ilk /api/ozet isteği hata verir (Tekrar dene çalışır).
const HIKAYELER = P.get("hikayeler");
if (!BOS && HIKAYELER === "bos") {
  S.hikayeler.length = 0;
  for (const k of Object.keys(S.oturum)) delete S.oturum[k];
} else if (!BOS && HIKAYELER === "cok") {
  const eski = Array.from({ length: 27 }, (_, i) => {
    const no = String(i + 1).padStart(2, "0");
    const t = new Date(Date.UTC(2026, 9, 1 + i, 9, 0, 0)).toISOString();
    const hid = `en-202610${no}-090000`;
    S.oturum[hid] = { bakilanlar: [], anlamadim: [], bitti: i % 3 !== 0, bitis: i % 3 !== 0 ? { bitis: { t, nasildi: "tam" } } : null };
    return hikayeKur(hid, LIMAN, { baslik: `Liman günlüğü ${no}`, olusturma: t, tur: i % 5 === 4 ? "bolumlu" : "tek", bitti: false });
  });
  S.hikayeler.unshift(...eski);
}

// &seviyeoneri=B2: açık seviye önerisi (İlerleme ve Bitiş panelleri; ekran görüntüsü bayrağı).
if (!BOS && ekranBayragi("seviyeoneri")) S.oneri = ekranBayragi("seviyeoneri");

export function sayilar() {
  const say = { yeni: 0, ogreniyor: 0, tanidik: 0, kalici: 0, zayiflayan: 0, biliyorsun: 0, ogreneceklerde: 0, karta_bekliyor: 0, askida: 0 };
  for (const k of Object.values(S.K)) if (k.durum in say) say[k.durum]++;
  return say;
}
// Gerçek araç gibi (karar 14): zorluk yalnız profildeki ayar, kapsama hedefi ortak.ZORLUK'tan; ofset yok.
const KAPSAMA_HEDEFI = { rahat: 97, orta: 95, destekli: 92, zorlayici: 90 };
const zorlukAyari = () => (S.profil.diller.en && S.profil.diller.en.zorluk) || "rahat";
export function ozet(anki) {
  if (!Object.keys(S.profil.diller).length) return { bos: true };
  const k = sayilar();
  const liste = [...S.hikayeler].reverse().map((h) => ({ id: h.id, baslik: h.baslik, tur: h.tur, seviye: h.seviye, kapsama: h.meta.kapsama, olusturma: h.olusturma, bitti: !!(S.oturum[h.id] && S.oturum[h.id].bitti), seri: h.seri }));
  const yarim = liste.find((h) => !h.bitti) || null;
  const a = ankiBlok(anki);
  const sd = [];
  if (!S.seviye) sd.push({ eylem: "olcum", metin: "Seviyeni ölçelim (≈ 3 dk)" });
  if (yarim) sd.push({ eylem: "yarim_hikaye", metin: `Yarım kalan metni bitir: ${yarim.baslik}`, hikaye_id: yarim.id });
  if (a.durum === "tamam") sd.push({ eylem: "anki_tekrar", metin: `Anki'de bugünkü tekrar: ${a.bugun.toplam} kart · ≈ ${a.bugun.tahmini_dk} dk` });
  const ab = ankiBekleyen();
  if (ab.kelime) sd.push({ eylem: "anki_gonder", metin: `${ab.kelime} kelime Anki'ye gönderilmeyi bekliyor` });
  if (S.oneri) sd.push({ eylem: "seviye_dene", metin: `Seviye önerisi: ${S.oneri}'i bir hikâyeyle dene` });
  sd.push({ eylem: "yeni_hikaye", metin: `Yeni hikâye (Öğreneceklerde ${k.ogreneceklerde} kelime)` });
  // Gerçek araç gibi: Anki okunmadıysa aşama sayıları ve tekrar süresi bilinmiyor (null, 0 değil)
  const ankiTam = a.durum === "tamam";
  if (!ankiTam) for (const x of ["yeni", "ogreniyor", "tanidik", "kalici", "zayiflayan", "askida"]) k[x] = null;
  const biten = liste.filter((h) => h.bitti);
  return {
    surum: 1, dil: "en", dil_adi: "İngilizce", olusturma: new Date().toISOString(), gun: new Date().toISOString().slice(0, 10), hafta_basi: "2026-11-16",
    seviye: S.seviye ? { ...S.seviye, kaynak: "yerlestirme", t: "2026-11-15T04:17:06+03:00" } : null,
    kelime_tahmini: S.taban ? { ...S.taban, aciklama: `ölçümden ${S.taban.deger} + 1 bildiğini söylediğin ≈ ${S.taban.deger}`, bant: S.seviye.kelime } : null,
    zorluk: { on_ayar: zorlukAyari(), kapsama_hedefi: KAPSAMA_HEDEFI[zorlukAyari()] }, kelimeler: k, toplam_kayitli_kelime: Object.keys(S.K).length,
    anki: a, anki_bekleyen: ab,
    bu_hafta: { aktif_gun: 1, hedef_gun: 4, biten_metin: biten.length, okuma_dk: 3, tekrar_dk: ankiTam ? 8 : null, aktif_gun_anki_dahil: ankiTam, tekrar_edilen_kart: ankiTam ? 31 : null, ilk_hafta: false },
    ritim_hafta: 2,
    hikayeler: { toplam: liste.length, biten: biten.length, yarim: yarim ? yarim.id : null, liste },
    okuma_gecmisi: biten.map((h) => ({ hikaye_id: h.id, baslik: h.baslik, bitis: (S.oturum[h.id].bitis && S.oturum[h.id].bitis.bitis.t) || "2026-11-15T04:45:59+03:00", sure_dk: 1, bakilan: 2, nasildi: "tam", tekrar_okuma: false, kapsama: h.kapsama })),
    acik_seviye_onerisi: S.oneri, siradaki: sd.slice(0, 3),  // gerçek araç da 3'e keser
  };
}

export const ADIMLAR = {};
export const GET = {
  "/api/baglam": ({ g, q, dil }) => [200, { deneme: false, deste_kok: "Okur", veri: "veri", profil: kopya(S.profil), diller: DILLER, model: { var: true, sahte: true, motor: ["claude", "codex"].includes(S.profil.motor) ? S.profil.motor : "claude", motor_ayar: S.profil.motor || "otomatik", motorlar: { claude: true, codex: true } }, aktif_isler: aktifIsler(), mod: "gercek", anki_yok: false }],
  "/api/ozet": ({ g, q, dil }) => {
    if (HATA === "ozet" && !S.sayac.ozet) { S.sayac.ozet = 1; throw new Hata(500, "arac", "Özet şu an okunamadı."); }
    return [200, ozet(q.get("anki") === "1")];
  },
  "/api/kelimeler": ({ g, q, dil }) => {
      const anki = q.get("anki") === "1";
      let l = Object.values(S.K);
      const d = q.get("durum");
      // karta_bekliyor süzgeci araçtaki gibi: gönderilmeyi bekleyen anlamı olan her kelime
      if (d === "bakildi") l = l.filter((k) => !k.durum && k.bakis > 0); else if (d === "karta_bekliyor") l = l.filter((k) => k.karta_bekleyen.length); else if (d) l = l.filter((k) => k.durum === d);
      if (q.get("lemma")) l = l.filter((k) => k.lemma === q.get("lemma"));
      const asamaVar = anki && !ANKI_KAPALI;  // kart aşaması ve aralığı yalnız Anki'li okumada gelir
      return [200, { anki: anki ? (ANKI_KAPALI ? "erisilemedi" : "tamam") : "kullanilmadi", kelimeler: Object.fromEntries(l.map((k) => [k.lemma, { ...kopya(k), kartlar: asamaVar ? kopya(k.kartlar) : [], anki_etiket: ankiEtiketi(k) }])) }];
  },
  "/api/kuyruk": ({ g, q, dil }) => {
      const l = Object.values(S.K).filter((k) => k.durum === "ogreneceklerde").sort((a, b) => a.kuyruk.oncelik - b.kuyruk.oncelik)
        .map((k) => ({ lemma: k.lemma, anlam: k.kuyruk.anlam, cumle: k.kuyruk.cumle, kaynak: k.kuyruk.kaynak, oncelik: k.kuyruk.oncelik, t: k.kuyruk.t, bant: "B2" }));
      return [200, { bekleyen: l.slice(0, -1), simdilik_bekleyenler: l.slice(-1) }];
  },
  "/api/hikaye": ({ g, q, dil }) => [200, hikayeDosyasi(hikayeBul(q.get("id")))],
  "/api/isler": ({ g, q, dil }) => [200, { isler: q.get("aktif") ? aktifIsler().map(isGoster) : Object.keys(S.isler).map(isGoster) }],
};
export const POST = {
  "/api/seviye": ({ g, q, dil }) => {
    if (!["onay", "ret"].includes(g.olay)) throw new Hata(400, "gecersiz", "'olay' onay ya da ret olmalı.");
    if (g.olay === "onay") { S.seviye = { ...S.seviye, kelime: g.seviye, okuma: g.seviye }; }
    S.oneri = null;
    return [200, { seviye: g.olay, deger: g.seviye }];
  },
};
