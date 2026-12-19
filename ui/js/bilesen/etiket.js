// Kelime durumu ve Anki etiketi. İki ayrı eksen: durum (öğrenme aşaması) ve Anki (kart gönderildi mi).
// Metin her zaman yazılır; renk ve şekil (CSS) ikincil ipucudur.
import { h } from "../dom.js";
import { DURUM_AD, ANKI_AD, sayi } from "../bicim.js";

// durum: yeni | ogreniyor | tanidik | kalici | zayiflayan | biliyorsun | ogreneceklerde | askida | karta_bekliyor ("Yeni" gösterilir).
// Bilinmeyen ya da boş durum için etiket çizilmez (kayıtsız bakış durum değildir).
export function durumEtiketi(durum) {
  if (!durum || !DURUM_AD[durum]) return null;
  const anahtar = durum === "karta_bekliyor" ? "yeni" : durum;
  return h("span", { sinif: "durum-etiketi", veri: { durum: anahtar } }, DURUM_AD[durum]);
}

// anki: "ankide" | "gonderilmedi" | boş (etiket yok). kartlar: [{asama, aralik}] varsa "Anki'de" yanına aralık yazılır.
export function ankiEtiketi(anki, kartlar = null) {
  if (!ANKI_AD[anki]) return null;
  let metin = ANKI_AD[anki];
  if (anki === "ankide" && Array.isArray(kartlar) && kartlar.length && kartlar[0] && kartlar[0].aralik !== null && kartlar[0].aralik !== undefined) {
    metin += ` · Anki aralığı ${sayi(kartlar[0].aralik)} gün`;
  }
  return h("span", { sinif: "anki-etiketi", veri: { anki } }, metin);
}
