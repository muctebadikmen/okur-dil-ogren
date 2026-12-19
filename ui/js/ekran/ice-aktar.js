// Listeni içe aktar: yapıştır ya da dosya seç -> önizleme -> hedef -> tek yazma -> rapor (okur-kelime §4).
// "Zaten biliyorum" hedefinde önce kısa kontrol (yoklama, ice_aktarma modu) yapılır; yanlışlar Öğreneceklere gider.
// Zamanlama kopyalanmaz. Dosya tarayıcıda okunur; sunucuya yalnız metin gider.
// .srt altyazı dosyası liste değildir: temizlenen metin "Kendi metni > Bir kaynağa hazırlan" ekranına örnek metin olarak taşınır (kelimeleri araç bulur).
import { h, temizle } from "../dom.js";
import { gonder, isBekle } from "../api.js";
import { durum, ozetAl, ozetSil } from "../durum.js";
import { sayi } from "../bicim.js";
import { dugme, secimGrubu, iskelet, panel, sayiSatiri, isSuresi, sayfaBasligi, bolum } from "../bilesen/ui.js";
import { bildir } from "../bilesen/bildirim.js";
import { ankiGonderDugmesi, ankiGonderSeridi } from "../bilesen/anki-gonder.js";
import { soruAkisi } from "./yoklama.js";
import { srtTemizle, aktarilanKoy } from "../srt.js";

const EN_COK_DOSYA = 400000;
const EN_COK_SRT = 2000000; // zaman satırları metnin birkaç katı yer tutar
const HEDEF = [["sonra", "Öğreneceklerime ekle"], ["ogren", "Hemen öğrenmeye başla"], ["biliyorum", "Bunları zaten biliyorum"]];
const HEDEF_NOT = {
  sonra: "Sonraki hikâyelere hedef kelime olarak girer; hiçbiri düşmez.",
  ogren: "Anlamı olan satırlar kart olur ve Anki'ye gönderilmeyi bekler. Anlamı olmayan satır yazılmaz; anlamı satırda yazarsan kart olur.",
  biliyorum: "Önce listeden rastgele seçilen kelimelerle kısa bir kontrol yapılır. Yanlış çıkanlar 'Zaten biliyorum' yerine Öğreneceklerine yazılır.",
};

export default async function iceAktar(kok, ctx) {
  const govde = h("div");
  temizle(kok, sayfaBasligi("Listeni içe aktar", { alt: "Her satır bir kelime, ikinci sütun anlam. Zamanlama kopyalanmaz." }), govde);
  const kontrol = { durdu: false };
  ctx.kapaninca(() => { kontrol.durdu = true; });
  const s = { metin: "", onizleme: null, hedef: "sonra", dahil: new Set(), anlam: new Map() };

  // ---------- 1. girdi ----------
  function girdiEkrani(hata = null, dosyaAd = "") {
    const alan = h("textarea", { sinif: "ice-ornek", rows: "10", "aria-label": "Kelime listesi", spellcheck: "false", placeholder: "run\tkoşmak\nwalk\tyürümek\nlamp\tlamba", value: s.metin, oninput: () => { s.metin = alan.value; } });
    const durumYeri = h("p", { sinif: "kucuk " + (hata ? "hata-metin" : "soluk"), role: hata ? "alert" : "status" }, hata || (dosyaAd ? `Okundu: ${dosyaAd}` : ""));
    const dosya = h("input", { type: "file", sinif: "gizli", accept: ".csv,.tsv,.txt,.srt,text/plain,text/csv,text/tab-separated-values", onchange: () => {
      const f = dosya.files && dosya.files[0];
      if (!f) return;
      const srt = /\.srt$/i.test(f.name);
      if (f.size > (srt ? EN_COK_SRT : EN_COK_DOSYA)) { girdiEkrani(srt ? "Altyazı dosyası çok büyük." : "Dosya çok büyük: en çok ≈ 100.000 karakterlik liste alınır. Daha küçük parçalara böl."); return; }
      const oku = new FileReader();
      oku.onload = () => {
        if (!srt) { s.metin = String(oku.result || ""); girdiEkrani(null, f.name); return; }
        const temiz = srtTemizle(String(oku.result || ""));
        if (!temiz) { girdiEkrani("Altyazı dosyasında okunacak metin bulunamadı."); return; }
        aktarilanKoy(temiz);
        location.hash = "#/metin?sekme=hazirlik";
      };
      oku.onerror = () => girdiEkrani("Dosya okunamadı.");
      oku.readAsText(f);
    } });
    const onizleDugme = dugme("Önizle", { tur: "birincil", onclick: async () => {
      s.metin = alan.value;
      if (!s.metin.trim()) { girdiEkrani("Önce bir liste yapıştır ya da dosya seç."); return; }
      onizleDugme.disabled = true; onizleDugme.textContent = "Okunuyor";
      try {
        const r = await gonder("/api/kelime/ice-aktar/onizle", { dil: durum.dil, metin: s.metin });
        if (!ctx.aktif()) return;
        if (!r.toplam) { girdiEkrani(`Listede alınabilecek kelime bulunamadı (atlanan satır: ${sayi(r.atlanan_sayisi)}).`); return; }
        s.onizleme = r; s.hedef = "sonra";
        s.dahil = new Set(r.satirlar.map((x) => x.lemma));
        s.anlam = new Map(r.satirlar.map((x) => [x.lemma, x.anlam]));
        onizlemeEkrani();
      } catch (e) { if (ctx.aktif()) girdiEkrani(e.message); }
    } });
    temizle(govde, h("div", { sinif: "ice-girdi" },
      h("div", { sinif: "alan" }, alan),
      h("div", { sinif: "dugme-satir" },
        onizleDugme,
        h("label", { sinif: "dugme dosya-sec" }, "Dosya seç", dosya)),
      durumYeri,
      h("details", null, h("summary", null, "Hangi biçimler okunur?"),
        h("p", null, "Dosya: .csv, .tsv, .txt ya da .srt."),
        h("p", null, "Ayırıcı sekme, noktalı virgül, virgül ya da ' - ' olabilir; Anki'den dışa aktarılan dosyadaki #separator satırı da tanınır. İlk sütun kelime, ikinci sütun anlamdır. Aralığı 21 gün ve üstü olan ya da known, learned, mature, bilinen yazan satırlar 'bilinen adayı' olarak işaretlenir. En çok 1.000 satır. Altyazı (.srt) dosyası seçersen metni temizlenip 'Bir kaynağa hazırlan' ekranına örnek metin olarak taşınır; orada bilmediğin sık kelimeleri bulursun."))));
  }

  // ---------- 2. önizleme ----------
  function onizlemeEkrani() {
    const r = s.onizleme;
    const anlamOf = (x) => (s.anlam.get(x.lemma) || "").trim();
    const yazilacak = () => r.satirlar.filter((x) => s.dahil.has(x.lemma) && (s.hedef !== "ogren" || anlamOf(x)));
    const pasif = () => (s.hedef === "ogren" ? r.satirlar.filter((x) => s.dahil.has(x.lemma) && !anlamOf(x)).length : 0);
    const eylemMetni = () => {
      const n = sayi(yazilacak().length);
      return s.hedef === "sonra" ? `${n} kelimeyi Öğreneceklerime ekle` : s.hedef === "ogren" ? `${n} kelimeyi öğrenmeye başla` : `${n} kelime için kısa kontrol yap`;
    };
    const not = h("p", { sinif: "soluk kucuk", "aria-live": "polite" });
    const eylem = dugme("", { tur: "birincil", onclick: () => yaz() });
    const guncelle = () => {
      const p = pasif();
      temizle(not, HEDEF_NOT[s.hedef], p ? ` ${sayi(p)} satırda anlam yok; bunlar yazılmayacak.` : "");
      eylem.textContent = eylemMetni();
      eylem.disabled = yazilacak().length === 0;
    };
    const govdeTablo = h("tbody");
    const tabloCiz = () => temizle(govdeTablo, r.satirlar.map((x) => {
      const kutu = h("input", { type: "checkbox", checked: s.dahil.has(x.lemma), "aria-label": `${x.lemma} dahil`, onchange: () => { if (kutu.checked) s.dahil.add(x.lemma); else s.dahil.delete(x.lemma); guncelle(); } });
      const anlamHucre = s.hedef === "ogren" && !x.anlam
        ? h("input", { type: "text", maxlength: "200", value: s.anlam.get(x.lemma) || "", placeholder: "Türkçe anlam", "aria-label": `${x.lemma} anlamı`, oninput: (e) => { s.anlam.set(x.lemma, e.target.value); guncelle(); } })
        : (x.anlam || h("span", { sinif: "soluk" }, "anlam yok"));
      return h("tr", null,
        h("td", { sinif: "ice-kutu" }, kutu),
        h("td", { sinif: "ice-kelime", lang: durum.dil }, x.lemma),
        h("td", { sinif: "ice-anlam" }, anlamHucre),
        h("td", { sinif: "ice-not" }, x.bilinen_adayi ? h("span", { sinif: "etiket" }, "Bilinen adayı") : null,
          x.aralik !== null && x.aralik !== undefined ? h("span", { sinif: "soluk kucuk" }, ` aralık ${sayi(x.aralik)} gün`) : null));
    }));
    const hedefGrubu = secimGrubu(HEDEF, s.hedef, (d) => { s.hedef = d; tabloCiz(); guncelle(); }, { etiket: "Bu kelimelerle ne yapalım?", ek: "dikey" });
    const hepsi = () => { s.dahil = new Set(r.satirlar.map((x) => x.lemma)); tabloCiz(); guncelle(); };
    const adaylar = () => { s.dahil = new Set(r.satirlar.filter((x) => x.bilinen_adayi).map((x) => x.lemma)); tabloCiz(); guncelle(); };
    tabloCiz(); guncelle();
    temizle(govde,
      bolum("Önizleme", {},
        h("div", { sinif: "ice-ozet" }, sayiSatiri([["Okunan kelime", r.toplam], ["Bilinen adayı", r.bilinen_adayi_sayisi], ["Atlanan satır", r.atlanan_sayisi]], { ek: "yatay" })),
        r.atlanan_sayisi ? h("details", null, h("summary", null, "Atlanan satırlar"),
          h("ul", { sinif: "duz" }, r.atlanan.map((a) => h("li", { sinif: "kucuk" }, `satır ${sayi(a.no)}: ${a.metin || "(boş)"} · ${a.sebep}`)))) : null),
      bolum("Bu kelimelerle ne yapalım?", {}, hedefGrubu, not,
        h("div", { sinif: "dugme-satir" }, eylem, dugme("Başka liste", { tur: "ucuncul", onclick: () => girdiEkrani() }))),
      bolum("Kelimeler", { eylem: h("div", { sinif: "ice-secim" },
          r.bilinen_adayi_sayisi ? dugme("Yalnız bilinen adaylarını seç", { tur: "ucuncul", kucuk: true, onclick: adaylar }) : null,
          dugme("Hepsini seç", { tur: "ucuncul", kucuk: true, onclick: hepsi })) },
        h("div", { sinif: "tablo-kap" }, h("table", { sinif: "ice-tablo" },
          h("caption", { sinif: "gizli" }, "İçe aktarılacak kelimeler"),
          h("thead", null, h("tr", null, h("th", null, h("span", { sinif: "gizli" }, "Dahil")), h("th", null, "Kelime"), h("th", null, "Anlam"), h("th", null, h("span", { sinif: "gizli" }, "Not")))),
          govdeTablo))));

    async function yaz() {
      const satirlar = yazilacak().map((x) => ({ lemma: x.lemma, anlam: anlamOf(x) }));
      if (!satirlar.length) return;
      if (s.hedef === "biliyorum") { kontrolBaslat(satirlar); return; }
      eylem.disabled = true;
      try {
        const k = await gonder("/api/kelime/ice-aktar", { dil: durum.dil, hedef: s.hedef, satirlar });
        if (ctx.aktif()) rapor(k.kayit.sayilar || {}, r.atlanan_sayisi + pasif());
      } catch (e) { bildir(e.message, { hata: true }); eylem.disabled = false; }
    }
  }

  // ---------- 3. kısa kontrol ("Zaten biliyorum") ----------
  async function kontrolBaslat(satirlar) {
    temizle(govde, bolum("Kısa kontrol", {}, iskelet(3, "Sorular hazırlanıyor")));
    let is;
    try {
      const r = await gonder("/api/tekrar/yoklama/baslat", { dil: durum.dil, mod: "ice_aktarma", lemmalar: satirlar.map((x) => x.lemma) });
      is = await isBekle(r.is_id, (j) => {
        if (ctx.aktif()) temizle(govde, bolum("Kısa kontrol", {}, iskelet(3, "Sorular hazırlanıyor"), h("p", { sinif: "soluk kucuk", "aria-hidden": "true" }, "Sorular hazırlanıyor ", isSuresi(j), j.sayaclar && j.sayaclar.soru ? ` · ${j.sayaclar.soru}` : "")));
      }, kontrol);
    } catch (e) { is = { durum: "hata", hata: { mesaj: e.message } }; }
    if (!is || !ctx.aktif()) return;
    if (is.durum !== "bitti") {
      temizle(govde, panel("hata", h("p", null, (is.hata && is.hata.mesaj) || "Kontrol soruları hazırlanamadı."),
        h("p", { sinif: "soluk" }, "Kontrol olmadan 'Zaten biliyorum' yazılmaz. İstersen kelimeleri Öğreneceklerine ekleyebilirsin.")),
        h("div", { sinif: "dugme-satir" },
          dugme("Tekrar dene", { tur: "birincil", onclick: () => kontrolBaslat(satirlar) }),
          dugme("Öğreneceklerime ekle", { onclick: () => { s.hedef = "sonra"; onizlemeEkrani(); } }),
          dugme("Geri", { tur: "ucuncul", onclick: () => onizlemeEkrani() })));
      return;
    }
    const sonuc = is.sonuc;
    temizle(govde, bolum("Kısa kontrol", {},
      h("p", { sinif: "soluk ice-kontrol-not" }, "Listeden rastgele seçilen kelimeler soruluyor. Yanlış çıkanlar 'Zaten biliyorum' yerine Öğreneceklerine yazılır."),
      soruAkisi({ sorular: sonuc.sorular, yoklamaId: sonuc.yoklama_id, bitti: (sonuclar, sayilar) => kontrolOzeti(satirlar, sonuclar, sayilar) })));
  }

  function kontrolOzeti(satirlar, sonuclar, sayilar) {
    const yanlis = sonuclar.filter((x) => !x.dogru).map((x) => x.lemma);
    const kaydet = dugme("Listeyi kaydet", { tur: "birincil", onclick: async () => {
      kaydet.disabled = true;
      try {
        const k = await gonder("/api/kelime/ice-aktar", { dil: durum.dil, hedef: "biliyorum", satirlar, yanlislar: yanlis });
        if (ctx.aktif()) rapor(k.kayit.sayilar || {}, s.onizleme.atlanan_sayisi);
      } catch (e) { bildir(e.message, { hata: true }); kaydet.disabled = false; }
    } });
    temizle(govde, bolum("Kontrol bitti", {},
      h("p", null, `${sayi(sayilar.soru_sayisi)} kelimeden ${sayi(sayilar.dogru_sayisi)} doğru.`),
      yanlis.length ? h("p", { sinif: "soluk" }, "Yanlış çıkanlar Öğreneceklerine yazılacak: ", h("span", { lang: durum.dil }, yanlis.join(", ")), ".") : null,
      h("div", { sinif: "dugme-satir" }, kaydet, dugme("Vazgeç", { tur: "ucuncul", onclick: () => onizlemeEkrani() }))));
  }

  // ---------- 4. rapor ----------
  async function rapor(sayilar, atlanan) {
    const kart = sayilar.ogren || 0;
    ozetSil();
    const gonderYer = h("div");
    const gitBag = h("a", { href: "#/kelimeler", sinif: "dugme bag-dugme" + (kart ? "" : " birincil") }, "Kelimelerime git");
    temizle(govde, bolum("Liste kaydedildi", {},
      h("div", { role: "status", sinif: "ice-ozet" }, sayiSatiri([["Öğreneceklere", sayilar.sonra || 0], ["Kart için", kart], ["Biliyorsun", sayilar.biliyorum || 0], ["Atlanan", atlanan]], { ek: "yatay" })),
      kart ? h("p", { sinif: "soluk" }, "Kartlar Anki'ye gönderilmeyi bekliyor.") : null,
      gonderYer,
      h("div", { sinif: "dugme-satir" },
        gitBag,
        dugme("Başka liste", { tur: "ucuncul", onclick: () => { s.metin = ""; s.onizleme = null; girdiEkrani(); } }))));
    // Paylaşılan gönderme bileşeni: bekleyen sayısı araçtan (ozet.anki_bekleyen.kelime); sayı alınamazsa bileşenin kendi şeridi yeniden dener.
    let n = null;
    try { const o = await ozetAl(false); n = (o.anki_bekleyen && o.anki_bekleyen.kelime) || 0; } catch { n = null; }
    if (!ctx.aktif()) return;
    if (n === null) temizle(gonderYer, ankiGonderSeridi());
    else if (n > 0) { temizle(gonderYer, ankiGonderDugmesi(n, { tur: "birincil" })); gitBag.classList.remove("birincil"); } // tek birincil düğme
  }

  girdiEkrani();
}
