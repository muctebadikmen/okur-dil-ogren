// Sahte API: profil uçları.
"use strict";
import { P, BOS, ANKI_KAPALI, HATA, HIZ, bekle, kopya, simdi, Hata, S, kelimeKur, K, isYarat, isGoster, aktifIsler } from "./cekirdek.js";
import { DILLER, SOZLUK, ONBELLEKLI, LIMAN, TREN, hikayeKur, sozlukObjesi, hikayeBul, hikayeDosyasi, oturum } from "./veri.js";

export const ADIMLAR = {};
export const GET = {};
export const POST = {
  "/api/profil/dil": ({ g, q, dil }) => {
    if (!DILLER[g.dil]) throw new Hata(400, "gecersiz", "Bilinmeyen dil.");
    S.profil.diller[g.dil] = { asama: "baslangic", zorluk: "rahat", uzunluk: "kisa", deste: `Okur::${DILLER[g.dil][0]}`, ses_acik: true, yeni_kelime_sayisi: 3, yeni_kelime_kaynagi: "havuz" };
    S.profil.aktif_dil ||= g.dil;
    return [200, kopya(S.profil)];
  },
  "/api/profil/ayar": ({ g, q, dil }) => {
    const IZIN = ["ilgi_alanlari", "hedef_birincil", "hedef_ikincil", "tempo", "aktif_dil", "zorluk", "uzunluk", "ses_acik",
      "anki_otomatik", "ses", "ses_hizi", "haftalik_hedef_gun", "yeni_kelime_sayisi", "yeni_kelime_kaynagi", "motor"];
    const DIL_ANAHTAR = ["zorluk", "uzunluk", "ses_acik", "ses", "ses_hizi", "yeni_kelime_sayisi", "yeni_kelime_kaynagi"];
    const TEMPO_GUN = { hafif: 3, dengeli: 4, yogun: 5 };
    const gecersiz = (m) => { throw new Hata(400, "gecersiz", m); };
    if (!IZIN.includes(g.anahtar)) gecersiz("Bu ayar değiştirilemez.");
    const p = S.profil;
    const d = g.dil || p.aktif_dil;
    if (DIL_ANAHTAR.includes(g.anahtar) && !p.diller[d]) gecersiz("Bu dil profilde yok.");
    if (g.anahtar === "anki_otomatik" || g.anahtar === "ses_acik") {
      if (typeof g.deger !== "boolean") gecersiz("Değer true ya da false olmalı.");
    } else if (g.anahtar === "ses") {
      if (typeof g.deger !== "string" || g.deger.length > 64 || !new RegExp(`^${d}-[A-Z]{2}-[A-Za-z0-9]+Neural$`).test(g.deger)) gecersiz(`Ses adı ${d}-XX-AdNeural biçiminde olmalı.`);
    } else if (g.anahtar === "ses_hizi") {
      if (typeof g.deger !== "string" || !/^[+-]\d{1,2}%$/.test(g.deger) || Math.abs(parseInt(g.deger, 10)) > 50) gecersiz("Hız -50% ile +50% arasında olmalı.");
    } else if (g.anahtar === "haftalik_hedef_gun") {
      if (!Number.isInteger(g.deger) || g.deger < 1 || g.deger > 7) gecersiz("Gün sayısı 1 ile 7 arasında olmalı.");
    } else if (g.anahtar === "yeni_kelime_sayisi") {
      if (!Number.isInteger(g.deger) || g.deger < 0 || g.deger > 8) gecersiz("Yeni kelime sayısı 0 ile 8 arasında olmalı.");
    } else if (g.anahtar === "yeni_kelime_kaynagi") {
      if (!["havuz", "yapay"].includes(g.deger)) gecersiz("Kaynak havuz ya da yapay olmalı.");
    } else if (g.anahtar === "motor") {
      if (!["otomatik", "claude", "codex"].includes(g.deger)) gecersiz("Motor otomatik, claude ya da codex olmalı.");
    } else if (g.anahtar === "tempo" && !TEMPO_GUN[g.deger]) gecersiz("Geçersiz tempo.");
    else if (g.anahtar === "aktif_dil" && !p.diller[g.deger]) gecersiz("Bu dil profilde yok.");
    if (g.anahtar === "hedef_birincil") p.hedef.birincil = g.deger;
    else if (g.anahtar === "hedef_ikincil") p.hedef.ikincil = g.deger;
    else if (g.anahtar === "tempo") { p.tempo = g.deger; p.haftalik_hedef_gun = TEMPO_GUN[g.deger]; }
    else if (DIL_ANAHTAR.includes(g.anahtar)) p.diller[d][g.anahtar] = g.deger;
    else p[g.anahtar] = g.deger;
    return [200, kopya(p)];
  },
};
