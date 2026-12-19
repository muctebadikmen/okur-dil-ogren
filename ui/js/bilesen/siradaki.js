// "Sıradaki" adımlar: sırayı ve metni kod verir (ozet.siradaki); burada yalnız eyleme bağlanır.
// İlk adım büyük ana kart (tek birincil düğme), sonrakiler ince çizgili sakin satırlar (ikincil, küçük düğme).
import { h } from "../dom.js";
import { dugme } from "./ui.js";
import { ikon } from "./ikon.js";
import { hikayeBaslat, ankiOneGetir } from "./is.js";
import { ankiGonderDugmesi } from "./anki-gonder.js";
import { sayi } from "../bicim.js";
import { ozetAl } from "../durum.js";

export const kartTuru = (sira) => (sira === 0 ? "birincil" : "ikincil");

const bekleyenKelime = (ozet) => (ozet.anki_bekleyen && ozet.anki_bekleyen.kelime) || 0;

// Kartın sıra anahtarı: Anki'li ikinci yanıt sırayı değiştirdiyse ekran yalnız o zaman yeniden çizer.
export const siradakiAnahtar = (ozet, en = 99) => (ozet.siradaki || []).slice(0, en).map((s) => s.eylem + (s.hikaye_id || "")).join("|");

const IKON = { baslangic: "temel", olcum: "olcum", yarim_hikaye: "oku", anki_tekrar: "anki", anki_gonder: "gonder", seviye_dene: "ilerleme", yeni_hikaye: "hikaye" };

// Kelime tahmini yoksa hikâye isteği sunucuda 409 olcum_gerekli ile döner; düğme baştan ölçüme götürür.
const OLCUM_ETIKET = "Önce seviyeni ölç";
export const olculmedi = (ozet) => !ozet || !ozet.kelime_tahmini;

export function siradakiKartlari(ozet, { en = 99 } = {}) {
  return (ozet.siradaki || []).slice(0, en).map((s, sira) => {
    const tur = kartTuru(sira);
    const ana = sira === 0;
    const git = (hash) => () => { location.hash = hash; };
    const d = (metin, onclick) => dugme(metin, { tur, kucuk: !ana, ikonSag: ana ? "ileri" : null, onclick });
    let eylem = null;
    let sinif = ana ? "siradaki ana" : "siradaki satir-adim";
    const metin = h("span", { sinif: "siradaki-metin" }, s.metin);
    switch (s.eylem) {
      case "baslangic": eylem = d("Temel kelimelerle başla", git("#/temel")); break;
      case "olcum": eylem = d("Ölçüme başla", git("#/olcum")); break;
      case "yarim_hikaye": eylem = d("Devam et", git(`#/oku/${s.hikaye_id}`)); break;
      case "anki_tekrar": eylem = d("Anki'yi aç", ankiOneGetir); break;
      case "anki_gonder": {
        // Gönderme akışı (Anki kapalı paneli, ilerleme, sonuç) bileşende; kart yalnız onu barındırır.
        sinif += " anki-karti";
        eylem = ankiGonderDugmesi(bekleyenKelime(ozet), {
          tur,
          sonra: async () => {
            try {
              const kalan = bekleyenKelime(await ozetAl(false));
              metin.textContent = kalan > 0 ? `${sayi(kalan)} kelime Anki'ye gönderilmeyi bekliyor` : "Kaydettiğin bütün kelimeler Anki'de.";
            } catch { /* metin olduğu gibi kalır; sonuç satırı bileşende görünüyor */ }
          },
        });
        break;
      }
      case "seviye_dene": eylem = olculmedi(ozet) ? d(OLCUM_ETIKET, git("#/olcum")) : d("Dene", () => hikayeBaslat({ seviye: ozet.acik_seviye_onerisi })); break;
      case "yeni_hikaye": eylem = olculmedi(ozet) ? d(OLCUM_ETIKET, git("#/olcum")) : d("Yeni hikâye", git("#/hikaye/yeni")); break;
      default: break;
    }
    if (ana) {
      const baslik = s.eylem === "yarim_hikaye" && ozet.hikayeler?.liste?.find((x) => x.id === s.hikaye_id)?.baslik;
      if (baslik) metin.textContent = baslik;
      return h("div", { sinif: `kart ${sinif}` },
        h("p", { sinif: "ust-etiket siradaki-ust" }, ikon(IKON[s.eylem] || "ileri"), baslik ? "Kaldığın yerden" : "Sıradaki"),
        metin, eylem ? h("div", { sinif: "siradaki-eylem" }, eylem) : null);
    }
    return h("div", { sinif },
      h("span", { sinif: "satir-ikon" }, ikon(IKON[s.eylem] || "ileri")), metin, eylem);
  });
}
