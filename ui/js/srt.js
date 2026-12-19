// Altyazı (.srt) dosyasını düz metne çevirir ve "Kendi metni > hazırlık" ekranına taşır.
// Yalnız biçim temizliği yapar (sıra numarası, zaman satırı, etiket); kelime ayıklama ve sayı araçta kalır.
const ZAMAN = /^\s*\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}\s*-->\s*\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}/;
const EN_COK_KARAKTER = 200000; // sunucudaki hazırlık örnek metni sınırı

export function srtTemizle(ham) {
  const bloklar = String(ham || "").replace(/^﻿/, "").replace(/\r\n?/g, "\n").split(/\n{2,}/);
  const cikti = [];
  for (const blok of bloklar) {
    const satirlar = blok.split("\n");
    const zaman = satirlar.findIndex((s) => ZAMAN.test(s));
    // Zaman satırı ve ondan önceki sıra numarası atılır; zaman satırı olmayan blok düz metindir, olduğu gibi kalır.
    const metin = (zaman >= 0 ? satirlar.slice(zaman + 1) : satirlar)
      .map((s) => s.replace(/<[^>]*>/g, "").replace(/\{\\[^}]*\}/g, "").trim()).filter(Boolean);
    if (metin.length) cikti.push(metin.join(" "));
  }
  let s = cikti.join("\n");
  if (s.length > EN_COK_KARAKTER) { s = s.slice(0, EN_COK_KARAKTER); s = s.slice(0, s.lastIndexOf("\n") + 1 || undefined).trim(); }
  return s;
}

// Ekranlar arası tek seferlik taşıma (içe aktarma -> metin hazırlığı). Sayfa yenilenirse kaybolur; sorun değil.
let aktarilan = "";
export const aktarilanKoy = (metin) => { aktarilan = String(metin || ""); };
export function aktarilanAl() { const m = aktarilan; aktarilan = ""; return m; }
