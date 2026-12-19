// Sahte API: Anki blokları ve gönderme uçları.
"use strict";
import { P, BOS, ANKI_KAPALI, ANKI_AC_BAYRAGI, ankiAc, HATA, HIZ, bekle, kopya, simdi, Hata, S, kelimeKur, K, isYarat, isGoster, aktifIsler } from "./cekirdek.js";

export function ankiBlok(anki) {
  if (!anki) return { durum: "kullanilmadi" };
  if (ANKI_KAPALI) return { durum: "erisilemedi" };
  return {
    durum: "tamam", deste: "Okur::English", bugun: { yeni: 5, ogrenme: 3, tekrar: 14, toplam: 22, tahmini_dk: 3 }, yarin_vadeli: 18, bugun_cozulen_kart: 7,
    gunluk_tekrar: [{ gun: "2026-11-21", tekrar: 7, sure_dk: 2 }, { gun: "2026-11-20", tekrar: 24, sure_dk: 6 }, { gun: "2026-11-19", tekrar: 0, sure_dk: 0 }],
  };
}

// Anki ekseni (araçtaki anki_etiket): bekleyen anlam varsa "gonderilmedi" önceliklidir, yoksa kart varsa "ankide".
export const ankiEtiketi = (k) => (k.karta_bekleyen.length ? "gonderilmedi" : k.kartlar.length ? "ankide" : null);
export const bekleyenKelimeler = () => Object.values(S.K).filter((k) => k.karta_bekleyen.length);
export function ankiBekleyen() {
  const l = bekleyenKelimeler();
  return { kelime: l.length, anlam: l.reduce((t, k) => t + k.karta_bekleyen.length, 0) };
}

// karta_bekleyen dolu her kelimeyi gönderir (kartı olup ikinci anlamı bekleyen kelime dahil).
export function ankiGonderSonuc() {
  const bekleyen = bekleyenKelimeler();
  const anlam = ankiBekleyen().anlam;
  for (const k of bekleyen) {
    if (k.durum === "karta_bekliyor") k.durum = "yeni";
    k.karta_bekleyen = [];
    if (!k.kartlar.length) k.kartlar = [{ asama: 1, aralik: 0 }];
  }
  return { gonderilen: bekleyen.length, sonuclar: bekleyen.map((k) => ({ durum: "eklendi", lemma: k.lemma, ses: ["kelime", "cumle"] })), ozet: { eklendi: anlam, zaten_var: 0, hata: 0, sessiz: 0 } };
}

export const ADIMLAR = {
  anki_kontrol: [["anki", "Anki bağlantısı", 1.5]], anki_kontrol_ac: [["anki", "Anki açılıyor", 6]],
  anki_gonder: [["anki", "Anki'ye gönderiliyor", 3]],
  anki_gonder_ac: [["anki_ac", "Anki açılıyor", 6], ["anki", "Anki'ye gönderiliyor", 3]],
};
const KAPALI_MESAJ = "Anki kapalı. Kelimelerin kayıtlı; Anki açılınca gönderilir.";
export const GET = {};
export const POST = {
  // Gerçek sunucuda da iş açılır: Anki kapalıysa iş açmayı dener (&ankiac=1 ile açılır, &ankikapali=1 ile açılamaz).
  "/api/anki/kontrol": ({ g, q, dil }) => {
    const ac = { anki: "tamam", deste_koku: "Okur", ankiconnect_surum: 6, profil: "Kullanıcı 1", okur_desteleri: ["Okur::English"], model_var: true };
    if (!ANKI_KAPALI) return [202, { is_id: isYarat("anki_kontrol", {}, { sonuc: () => ac }) }];
    if (ANKI_AC_BAYRAGI) return [202, { is_id: isYarat("anki_kontrol_ac", {}, { sonuc: () => { ankiAc(); return ac; } }) }];
    return [202, { is_id: isYarat("anki_kontrol_ac", {}, { hataAdim: "anki", hataKod: "anki_yok" }) }];
  },
  "/api/anki/gonder": ({ g, q, dil }) => {
    if (g.ac) {
      if (ANKI_KAPALI && !ANKI_AC_BAYRAGI) return [202, { is_id: isYarat("anki_gonder_ac", { dil, ac: true }, { hataAdim: "anki_ac", hataKod: "anki_yok" }) }];
      return [202, { is_id: isYarat("anki_gonder_ac", { dil, ac: true }, { sonuc: () => { ankiAc(); return ankiGonderSonuc(); } }) }];
    }
    if (ANKI_KAPALI) throw new Hata(503, "anki_yok", KAPALI_MESAJ, { acilabilir: true });
    return [202, { is_id: isYarat("anki_gonder", { dil, ac: false }, { sonuc: ankiGonderSonuc }) }];
  },
  "/api/anki/one-getir": ({ g, q, dil }) => [200, { tamam: true }],
};
