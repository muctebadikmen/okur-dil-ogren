// Başlangıç: S1 dil seç · S2 profil · S3 nereden başlıyoruz.
import { h, temizle } from "../dom.js";
import { gonder } from "../api.js";
import { durum, baglamYenile, profilDilleri, dilAd } from "../durum.js";
import { dugme, sayfaBasligi } from "../bilesen/ui.js";
import { ikon } from "../bilesen/ikon.js";
import { ekranBayragi } from "../mock/bayrak.js";
import { profilFormu } from "../bilesen/profil-form.js";
import { hicBilmiyorumKaydet } from "./temel.js";

// Profil yokken profil gerektiren sayfaların boş durumu (ana.js çizer). Menü gizlenmez; öğrenci neden başka yere gidemediğini görür.
export const ONCE_BASLANGIC = {
  baslik: "Önce başlangıç",
  metin: "Bu sayfa için önce öğreneceğin dili seçmen gerekiyor. Birkaç adımda bitiyor.",
  dugme: "Başlangıca git",
  href: "#/baslangic",
};

export default async function baslangic(kok, ctx) {
  const bayrak = ekranBayragi("adim"); // yalnız mock: ekran görüntüsü için (profil, onay)
  let adim = bayrak === "profil" ? 2 : profilDilleri().length && ctx.arg !== "yeni" ? 3 : 1;
  const ciz = () => {
    if (!ctx.aktif()) return;
    if (adim === 1) dilAdimi(); else if (adim === 2) profilAdimi(); else nereden();
  };

  function dilAdimi() {
    const var_ = new Set(profilDilleri());
    const hata = h("p", { sinif: "hata-metin", role: "alert" });
    let mesgul = false;
    temizle(kok, h("div", { sinif: "bas-sayfa" }, sayfaBasligi("Hangi dili öğrenmek istiyorsun?"),
      h("ul", { sinif: "dil-liste" }, Object.entries(durum.baglam.diller).filter(([k]) => !var_.has(k)).map(([kod, [en, tr]]) =>
        h("li", null, h("button", { type: "button", sinif: "dil-satir", "aria-label": `${tr} (${en})`, onclick: async (ev) => {
          if (mesgul) return;
          mesgul = true; hata.textContent = "";
          const dugmeEl = ev.currentTarget;
          dugmeEl.disabled = true; dugmeEl.setAttribute("aria-busy", "true");
          try {
            await gonder("/api/profil/dil", { dil: kod });
            await baglamYenile(); durum.dil = kod; if (durum.kanca.yenile) await durum.kanca.yenile();
            adim = 2; ciz();
          } catch (e) { mesgul = false; dugmeEl.disabled = false; dugmeEl.removeAttribute("aria-busy"); hata.textContent = e.message; }
        } }, h("span", { sinif: "dil-ad", "aria-hidden": "true" }, tr), h("span", { sinif: "dil-en", "aria-hidden": "true" }, en))))),
      hata));
  }

  function profilAdimi() {
    temizle(kok, h("div", { sinif: "bas-sayfa" }, sayfaBasligi("Biraz seni tanıyalım", { alt: dilAd(durum.dil) }),
      profilFormu(durum.baglam.profil, { dugmeMetni: "Devam", kaydedilince: () => { adim = 3; ciz(); } })));
  }

  function nereden() {
    const alan = h("div");
    const secenek = (ad, alt, onclick) => h("li", null, h("button", { type: "button", sinif: "secenek", onclick },
      h("span", { sinif: "secenek-metin" }, h("span", { sinif: "secenek-ad" }, ad), h("span", { sinif: "secenek-alt" }, alt)), ikon("ileri")));
    const secenekler = () => temizle(alan,
      h("ul", { sinif: "secenek-liste" },
        secenek("Biraz biliyorum", "Kelime ve gramer testi ≈ 3 dk · önerilen", () => {
          // Kelime bankası (model işi) yalnız test seçilince başlar; hata önemsiz, test ekranı gerekirse yeniden dener.
          gonder("/api/olcum/banka", { dil: durum.dil, yenile: false }).catch(() => {});
          location.hash = "#/olcum";
        }),
        secenek("Sıfırdan başlayacağım", "Hiç bilmiyorum; en sık 30 kelimeyle başlarsın", onay)),
      h("p", { sinif: "bas-not" }, "Sonra değiştirebilirsin."));
    const onay = () => {
      const hata = h("p", { sinif: "hata-metin", role: "alert" });
      const kaydet = dugme("Kaydet ve başla", { tur: "birincil", buyuk: true, onclick: async () => {
        kaydet.disabled = true; kaydet.textContent = "Kaydediliyor"; hata.textContent = "";
        try { await hicBilmiyorumKaydet(); location.hash = "#/temel"; }
        catch (e) { kaydet.disabled = false; kaydet.textContent = "Kaydet ve başla"; hata.textContent = e.message; }
      } });
      temizle(alan, h("p", { sinif: "sayfa-alt" }, "Seviyen en baştan olarak kaydedilecek. Sonra en sık 30 kelimeyi 3'erli gruplarla görürsün."),
        h("div", { sinif: "dugme-satir" }, kaydet, dugme("Vazgeç", { tur: "ucuncul", onclick: secenekler })), hata);
    };
    if (bayrak === "onay") onay(); else secenekler();
    temizle(kok, h("div", { sinif: "bas-sayfa" }, sayfaBasligi("Nereden başlıyoruz?"), alan));
  }
  ciz();
}
