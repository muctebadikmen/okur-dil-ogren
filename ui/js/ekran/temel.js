// Temel kelimeler (başlangıç yolu, "Hiç bilmiyorum"): 30 sık kelime 3'erli gruplarla.
// Ders kelime durumunu kendisi değiştirmez; yalnız "Bu üçünü öğrenmeye başla" üç `ogren` olayı yazar
// (kaynak baslangic, cümle = örnek). Anki'ye gönderim Kelimeler ekranından, öğrencinin isteğiyle.
import { h, temizle } from "../dom.js";
import { gonder, isBekle } from "../api.js";
import { durum, ozetSil, ozetAl, baglamYenile } from "../durum.js";
import { olculduMu } from "./bugun.js";
import { sayi, sure } from "../bicim.js";
import { dugme, iskelet, hataKutusu, bosDurum, sayfaBasligi, odakIlerleme } from "../bilesen/ui.js";
import { hikayeBaslat, kelimeOlayYaz } from "../bilesen/is.js";
import { bildir } from "../bilesen/bildirim.js";
import { ekranBayragi } from "../mock/bayrak.js";

const GRUP = 3;

// "Hiç bilmiyorum" kaydı (onay ekranı çağıranda): seviye A0 yazılır, profil ve özet yenilenir.
export async function hicBilmiyorumKaydet() {
  await gonder("/api/olcum/hic-bilmiyorum", { dil: durum.dil, onay: true });
  ozetSil();
  await baglamYenile();
  if (durum.kanca.yenile) await durum.kanca.yenile();
}

const ANAHTAR = () => `okur.temel.${durum.dil}`;
const grupOku = () => { try { return Number(sessionStorage.getItem(ANAHTAR())) || 0; } catch { return 0; } };
const grupYaz = (n) => { try { sessionStorage.setItem(ANAHTAR(), String(n)); } catch { /* oturum depolaması yok: kaldığın yer hatırlanmaz */ } };

export default async function temel(kok, ctx) {
  const kontrol = { durdu: false };
  ctx.kapaninca(() => { kontrol.durdu = true; });
  let kelimeler = [];
  let grup = grupOku();
  let basladi = 0;

  const odak = (...c) => h("div", { sinif: "odak-sayfa" }, ...c);
  const yukle = async () => {
    const bayrak = ekranBayragi("temel"); // yalnız mock: ekran görüntüsü durumları
    if (bayrak === "bekle") { temizle(kok, odak(sayfaBasligi("Temel kelimeler", { alt: "En sık kullanılan 30 kelime hazırlanıyor; birkaç on saniye sürer." }), h("div", { sinif: "bekle" }, iskelet(2, "Kelimeler hazırlanıyor")))); return; }
    if (bayrak === "bos") { temizle(kok, odak(sayfaBasligi("Temel kelimeler"), bosDurum("Gösterilecek kelime yok.", { metin: "Tekrar dene", onclick: yukle }))); return; }
    if (bayrak === "bitis") { basladi = 6; grup = 5; bitis(); return; }
    odakIlerleme(null);
    temizle(kok, odak(sayfaBasligi("Temel kelimeler"), iskelet(3, "Kelimeler hazırlanıyor")));
    try {
      const r = await gonder("/api/olcum/temel", { dil: durum.dil });
      let k = r.kelimeler;
      if (r.is_id) {
        const gecen = h("p", { sinif: "soluk kucuk bekle-sure", role: "status" }, "");
        temizle(kok, odak(sayfaBasligi("Temel kelimeler", { alt: "En sık kullanılan 30 kelime hazırlanıyor; birkaç on saniye sürer." }), h("div", { sinif: "bekle" }, iskelet(2, "Kelimeler hazırlanıyor"), gecen)));
        const is = await isBekle(r.is_id, (i) => { gecen.textContent = `Geçen süre: ${sure(i.gecen_sn)}`; }, kontrol);
        if (!is) return;
        if (is.durum !== "bitti") throw new Error((is.hata && is.hata.mesaj) || "Kelimeler hazırlanamadı. Tekrar deneyebilirsin.");
        k = is.sonuc.kelimeler;
      }
      if (!ctx.aktif()) return;
      kelimeler = Array.isArray(k) ? k : [];
      if (!kelimeler.length) { temizle(kok, odak(sayfaBasligi("Temel kelimeler"), bosDurum("Gösterilecek kelime yok.", { metin: "Tekrar dene", onclick: yukle }))); return; }
      if (grup * GRUP >= kelimeler.length) grup = 0;
      ciz();
    } catch (e) {
      if (!ctx.aktif()) return;
      temizle(kok, odak(sayfaBasligi("Temel kelimeler"), hataKutusu(e, yukle)));
    }
  };

  const grupSayisi = () => Math.ceil(kelimeler.length / GRUP);

  function ciz() {
    if (!ctx.aktif()) return;
    const uc = kelimeler.slice(grup * GRUP, grup * GRUP + GRUP);
    const son = grup + 1 >= grupSayisi();
    const ileri = () => { grup += 1; grupYaz(grup); if (grup >= grupSayisi()) bitis(); else ciz(); };
    let mesgul = false;
    const baslat = dugme("Bu üçünü öğrenmeye başla", { tur: "birincil", buyuk: true, onclick: async () => {
      if (mesgul) return;
      mesgul = true; baslat.disabled = true; baslat.textContent = "Kaydediliyor";
      try {
        await kelimeOlayYaz(uc.map((k) => ({ olay: "ogren", lemma: k.lemma, anlam: k.anlam, cumle: k.ornek, kaynak: "baslangic" })), { bildirimGoster: false });
        basladi += uc.length;
        bildir(`Deftere eklendi: ${uc.map((k) => k.lemma).join(", ")}`);
        ileri();
      } catch (e) {
        mesgul = false; baslat.disabled = false; baslat.textContent = "Bu üçünü öğrenmeye başla";
        hata.textContent = e.message || "Kaydedilemedi. Tekrar dene.";
      }
    } });
    const hata = h("p", { sinif: "hata-metin", role: "alert" });
    odakIlerleme(grup / grupSayisi());
    temizle(kok, odak(
      sayfaBasligi("Temel kelimeler", { alt: `Grup ${sayi(grup + 1)} / ${sayi(grupSayisi())}` }),
      h("ul", { sinif: "temel-liste" }, uc.map((k) => h("li", { sinif: "temel-oge" },
        h("p", { sinif: "temel-lemma", lang: durum.dil }, k.lemma),
        h("p", { sinif: "temel-anlam" }, k.anlam),
        h("p", { sinif: "temel-ornek", lang: durum.dil }, k.ornek),
        h("p", { sinif: "temel-tr" }, k.ornek_tr)))),
      hata,
      h("div", { sinif: "odak-eylem" }, baslat,
        h("div", { sinif: "odak-eylem-alt" },
          son ? null : dugme("Sonraki üç", { tur: "ucuncul", onclick: ileri }),
          dugme("Bugünlük yeter", { tur: "ucuncul", onclick: bitis }))),
      h("p", { sinif: "temel-not" }, "Kelimeler hikâyelerde karşına çıkar. Kelimeler ekranından Anki'ye gönderebilirsin.")));
  }

  async function bitis() {
    if (!ctx.aktif()) return;
    odakIlerleme(null);
    // Seviye hiç ölçülmediyse hikâye sözü verilmez: "Seviyeni ölç" önerilir.
    const olculdu = olculduMu(await ozetAl(false).catch(() => null));
    if (!ctx.aktif()) return;
    temizle(kok, odak(
      sayfaBasligi("Temel kelimeler", { alt: basladi
        ? `Bu oturumda ${sayi(basladi)} kelime öğrenmeye başladın. Kelimeler ekranından Anki'ye gönderebilirsin.`
        : "Bu oturumda kelime eklemedin. İstediğin zaman buraya dönebilirsin." }),
      h("div", { sinif: "odak-eylem" },
        olculdu ? dugme("İlk metnini yazdır", { tur: "birincil", buyuk: true, onclick: () => hikayeBaslat() })
          : dugme("Seviyeni ölç", { tur: "birincil", buyuk: true, onclick: () => { location.hash = "#/olcum"; } }),
        grup < grupSayisi() ? dugme("Kaldığım yerden devam et", { onclick: ciz }) : null,
        h("a", { href: "#/bugun", sinif: "dugme ucuncul" }, "Bugün'e git"))));
  }

  await yukle();
}
