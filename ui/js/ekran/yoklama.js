// Bildiklerimi sına: "Zaten biliyorum" iddialarından en çok 2 kelimeyi 4 şıklı soruyla yoklar (okur-tekrar §3).
// Doğru şık sunucuda kalır; Anki takvimine dokunulmaz. `soruAkisi` içe aktarma kontrolünde de kullanılır.
// "Emin değilim" yanlışla aynı sayılır (sunucu `secim: "emin_degil"`); ekran "yanlış" demez, anlamı gösterir.
import { h, temizle } from "../dom.js";
import { gonder, isBekle } from "../api.js";
import { durum } from "../durum.js";
import { sayi } from "../bicim.js";
import { dugme, secimGrubu, iskelet, hataKutusu, bosDurum, panel, isSuresi, sayfaBasligi, bolum, listeSatiri, satirListesi, odakIlerleme } from "../bilesen/ui.js";
import { ikon } from "../bilesen/ikon.js";
import { kelimeOlayYaz } from "../bilesen/is.js";

// Tek tek soru gösterir. sorular: [{lemma, secenekler}], yoklamaId: baslat sonucundaki id.
// ek(lemma, sonuc): cevap sonrası altına konacak Node (isteğe bağlı). bitti(sonuclar, sayilar): [{lemma, dogru, dogrusu}] ve
// sunucunun son cevaptaki sayıları {soru_sayisi, cevaplanan_sayisi, dogru_sayisi} ile çağrılır (sayı hesabı sunucuda).
export function soruAkisi({ sorular, yoklamaId, ek = null, bitti }) {
  const kap = h("div", { sinif: "soru-akisi" });
  const sonuclar = [];
  let sayilar = null; // her cevapta sunucudan gelir
  const goster = (i) => {
    const s = sorular[i];
    odakIlerleme(i / sorular.length);
    let secim = null;
    const grup = secimGrubu(s.secenekler.map((m, n) => [n, m]), null, (d) => { secim = d; cevapla.disabled = false; },
      { etiket: `${s.lemma} ne demek?`, ek: "dikey soru-secenek" });
    const geri = h("div", { sinif: "soru-geri", "aria-live": "polite" });
    const eylem = h("div", { sinif: "dugme-satir" });
    const baslik = h("h2", { sinif: "soru-kelime", lang: durum.dil, tabindex: "-1" }, s.lemma);
    const cevapVer = async (deger) => {
      cevapla.disabled = true; eminDegil.disabled = true;
      let r;
      try { r = await gonder("/api/tekrar/yoklama/cevap", { dil: durum.dil, yoklama_id: yoklamaId, lemma: s.lemma, secim: deger }); }
      catch (e) { temizle(geri, h("p", { sinif: "hata-metin", role: "alert" }, e.message)); cevapla.disabled = secim === null; eminDegil.disabled = false; return; }
      grup.querySelectorAll("input").forEach((x) => { x.disabled = true; });
      grup.querySelectorAll(".segment-oge").forEach((o) => { // doğru şık işaretlenir; yanlış seçilen ayrıca (renk + simge birlikte)
        const metin = o.querySelector("span").textContent;
        if (metin === r.dogrusu) o.classList.add("dogru");
        else if (o.querySelector("input").checked) o.classList.add("yanlis");
      });
      odakIlerleme((i + 1) / sorular.length);
      sonuclar.push({ lemma: s.lemma, dogru: r.dogru, dogrusu: r.dogrusu });
      sayilar = { soru_sayisi: r.soru_sayisi, cevaplanan_sayisi: r.cevaplanan_sayisi, dogru_sayisi: r.dogru_sayisi };
      const son = i + 1 >= sorular.length;
      temizle(geri, h("p", { sinif: r.dogru ? "soru-dogru" : "soru-yanlis" }, ikon(r.dogru ? "tamam" : "bilgi"), r.dogru ? "Doğru." : `Anlamı: ${r.dogrusu}.`), ek ? ek(s.lemma, r) : null);
      const ileri = dugme(son ? "Bitir" : "Sonraki", { tur: "birincil", onclick: () => (son ? bitti(sonuclar, sayilar) : goster(i + 1)) });
      temizle(eylem, ileri);
      ileri.focus({ preventScroll: true });
    };
    const cevapla = dugme("Cevapla", { tur: "birincil", disabled: true, onclick: () => { if (secim !== null) cevapVer(secim); } });
    const eminDegil = dugme("Emin değilim", { tur: "ucuncul", onclick: () => cevapVer("emin_degil") });
    temizle(eylem, cevapla, eminDegil);
    temizle(kap, h("section", { sinif: "soru" },
      h("p", { sinif: "soru-sayac" }, `Soru ${sayi(i + 1)} / ${sayi(sorular.length)}`),
      baslik, h("p", { sinif: "soru-ipucu" }, "Bu kelime ne demek?"), grup, geri, eylem));
    baslik.focus({ preventScroll: true });
  };
  goster(0);
  return kap;
}

function ogrenSor(lemma, dogrusu) {
  const anlam = h("input", { type: "text", value: dogrusu, maxlength: "200", "aria-label": `${lemma} Türkçe anlamı` });
  const yer = h("div", { sinif: "panel soru-ogren" });
  const ciz = () => temizle(yer,
    h("p", null, "Öğrenmeye başlayalım mı?"),
    h("div", { sinif: "alan" }, anlam),
    h("div", { sinif: "dugme-satir" },
      dugme("Öğrenmeye başla", { onclick: async () => {
        if (!anlam.value.trim()) { anlam.focus(); return; }
        try { await kelimeOlayYaz([{ olay: "ogren", lemma, anlam: anlam.value.trim(), kaynak: "yoklama" }]); } catch { return; }
        temizle(yer, h("p", { sinif: "soluk" }, `${lemma} deftere eklendi.`));
      } }),
      dugme("Şimdi değil", { tur: "ucuncul", onclick: () => yer.remove() })));
  ciz();
  return yer;
}

export default async function yoklama(kok, ctx) {
  const govde = h("div");
  temizle(kok, sayfaBasligi("Bildiklerimi sına", { alt: "Cevapların Anki'deki takvimini değiştirmez." }), govde);
  const kontrol = { durdu: false };
  ctx.kapaninca(() => { kontrol.durdu = true; });

  const bitisEkrani = (sonuclar) => { odakIlerleme(1); temizle(govde,
    bolum("Bitti", {}, satirListesi(sonuclar.map((x) => listeSatiri({ baslik: x.lemma, lang: durum.dil, alt: x.dogru ? "Doğru" : `Anlamı: ${x.dogrusu}` })), { etiket: "Sonuçlar" }),
      h("p", { sinif: "soluk" }, "Cevapların Anki'deki takvimini değiştirmedi."),
      h("div", { sinif: "dugme-satir" },
        h("a", { href: "#/kelimeler", sinif: "dugme birincil bag-dugme" }, "Kelimelere dön"),
        h("a", { href: "#/bugun", sinif: "dugme ucuncul bag-dugme" }, "Bugün'e dön")))); };

  const baslat = async () => {
    temizle(govde, iskelet(3, "Sorular hazırlanıyor"));
    let r, is;
    try {
      r = await gonder("/api/tekrar/yoklama/baslat", { dil: durum.dil, mod: "iddia" });
      is = await isBekle(r.is_id, (j) => {
        if (ctx.aktif()) temizle(govde, iskelet(3, "Sorular hazırlanıyor"), h("p", { sinif: "soluk kucuk", "aria-hidden": "true" }, "Sorular hazırlanıyor ", isSuresi(j)));
      }, kontrol);
    } catch (e) { if (ctx.aktif()) temizle(govde, hataKutusu(e, baslat)); return; }
    if (!is || !ctx.aktif()) return;
    if (is.durum !== "bitti") { temizle(govde, hataKutusu({ message: (is.hata && is.hata.mesaj) || "Sorular hazırlanamadı." }, baslat)); return; }
    const s = is.sonuc;
    if (!s.sorular.length) {
      const kontrol = (s.atlanan || []).some((a) => a.sebep === "kontrol"); // sorular ikinci kontrolden geçmedi: kayıt duruyor
      temizle(govde, bosDurum(kontrol ? "Bu kelimeler için şu an güvenilir bir soru hazırlanamadı; biraz sonra tekrar dene." : "Şu an sınanacak bir 'Zaten biliyorum' kaydı yok.",
        h("a", { href: "#/kelimeler", sinif: "dugme bag-dugme" }, "Kelimelere dön")));
      return;
    }
    const yanlisEk = (lemma, c) => h("div", null, h("p", { sinif: "soluk" }, "Bu kelime artık 'Biliyorsun' sayılmıyor."), ogrenSor(lemma, c.dogrusu));
    temizle(govde,
      soruAkisi({ sorular: s.sorular, yoklamaId: s.yoklama_id, ek: (lemma, c) => (c.dogru ? null : yanlisEk(lemma, c)), bitti: bitisEkrani }),
      h("details", { sinif: "soru-ayrinti" }, h("summary", null, "Ayrıntı"),
        h("p", { sinif: "soluk" }, "Daha önce 'Zaten biliyorum' dediğin kelimelerden bazıları sorulur."),
        h("p", { sinif: "soluk" }, `Sınanabilir kayıt: ${sayi(s.uygun)}`)));
  };
  await baslat();
}
