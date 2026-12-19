// Seviye ölçümü: kelime testi (dokunmatik kartlar) · gramer testi · sonuç + açık onay.
// Test sırasında doğru/yanlış gösterilmez. Sayılar (kart no, toplam, sonuç) API yanıtından aynen.
// Girişler: #/olcum (ilk ölçüm; kayıt varsa yeniden ölçüm seçenekleri) · #/olcum?yeniden=1 (İlerleme, Ayarlar).
// "Sıfırdan başla" seçeneğini yalnız kayıtlı bir ölçüm gizler (ölçülmemişken ?yeniden=1 de gösterir).
// Kelime testi bitip gramer adımı kaldıysa girişte "Gramer testine devam et" (GET /api/olcum/durum).
// Gramer ve sonuç adımının hatasında "Tekrar dene" yalnız o adımı dener; kelime testi sonucu sunucuda durur.
import { h, temizle } from "../dom.js";
import { al, gonder, isBekle } from "../api.js";
import { durum, ozetAl, ozetSil, dilAd } from "../durum.js";
import { sayi, sure, tahmin } from "../bicim.js";
import { dugme, secimGrubu, sayiSatiri, iskelet, sayfaBasligi, hataKutusu, odakIlerleme } from "../bilesen/ui.js";
import { ekranBayragi } from "../mock/bayrak.js";
import { hikayeBaslat } from "../bilesen/is.js";
import { hicBilmiyorumKaydet } from "./temel.js";

const KILIT_MS = 400; // cevaptan sonra yeni karta gelen ilk 400 ms girişi yok sayılır (çift basış, basılı tutma)

// Klavye cevabı yalnız tek, çıplak ok tuşuyla verilir (P0-2): değiştirici tuş, tekrar eden olay ve giriş alanı sayılmaz.
export function tusCevapMi(e, odak = document.activeElement) {
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || e.isComposing) return null;
  if (odak && (["INPUT", "TEXTAREA", "SELECT"].includes(odak.tagName) || odak.isContentEditable)) return null;
  if (e.key === "ArrowLeft") return "hayir";
  if (e.key === "ArrowRight") return "evet";
  return null;
}

// Sayaç: tahmini toplamı aşınca "≈" düşer, yalnız kart numarası kalır.
export function sayacMetni(no, toplam) {
  return Number(no) > Number(toplam) ? `Kart ${sayi(no)}` : `${sayi(no)} / ≈ ${sayi(toplam)}`;
}

// Kelime tahmini: aracın aralığı; iki ucu eşitse "(10-10)" yerine tek sayı.
export function tahminMetni(t) {
  if (t && t.alt !== null && t.alt !== undefined && t.alt === t.ust) return tahmin({ deger: t.deger });
  return tahmin(t);
}

// Kelime bankası testin ortasında tükenince: araç "bitirilebilir" dediyse (≥ 20 gerçek kart) testi bitir,
// değilse yeni kelimeler hazırlanır ve test baştan başlar.
export function bankaBittiEylemi(a) {
  const x = a || {};
  const bitir = typeof x.bitirilebilir === "boolean" ? x.bitirilebilir : Number(x.gercek) >= 20;
  return bitir ? "bitir" : "yenile";
}

// Gramer bankası uzun şeritte sıra beklerken (409 mesgul): neyin sürdüğü, sunucunun adım etiketinden.
export function gramerMesgulMetni(a) {
  const e = a && a.etiket;
  const ne = e ? `${e.charAt(0).toLocaleLowerCase("tr")}${e.slice(1)}` : "başka bir hazırlık sürüyor";
  return `Şu an ${ne}; bitince gramer testine geçersin.`;
}

export default async function olcum(kok, ctx) {
  const kontrol = { durdu: false };
  let tusDinleyici = null;
  let mesgul = false;
  let kilitSon = 0;
  let kisa = false; // kısa kontrol: yalnız kelime testi, gramer önceki kayıttan
  const tusuBirak = () => { if (tusDinleyici) { document.removeEventListener("keydown", tusDinleyici); tusDinleyici = null; } };
  ctx.kapaninca(() => { kontrol.durdu = true; tusuBirak(); });
  const kilitli = () => mesgul || performance.now() < kilitSon;

  const odak = (...c) => h("div", { sinif: "odak-sayfa" }, ...c);
  const hataGoster = (e, geri) => { tusuBirak(); odakIlerleme(null); temizle(kok, odak(hataKutusu(e, geri || giris))); };

  async function bekleEkrani(baslik, is_id, alt = "Birkaç dakikadan kısa sürer; bitince test başlar.") {
    tusuBirak();
    odakIlerleme(null);
    const gecen = h("p", { sinif: "soluk kucuk bekle-sure", role: "status" }, "");
    temizle(kok, odak(sayfaBasligi(baslik, { alt }), h("div", { sinif: "bekle" }, iskelet(2, baslik), gecen)));
    if (!is_id) return false; // yalnız ekran görüntüsü (mock) için: iş yok, ekran açık kalır
    const is = await isBekle(is_id, (i) => { gecen.textContent = `Geçen süre: ${sure(i.gecen_sn)}`; }, kontrol);
    if (!is) return false;
    if (is.durum !== "bitti") throw new Error((is.hata && is.hata.mesaj) || "Test hazırlanamadı. Tekrar deneyebilirsin.");
    return true;
  }

  async function bankaHazirla(yol, baslik, ek = {}, alt) {
    const r = await gonder(yol, { dil: durum.dil, ...ek });
    if (r.is_id) return bekleEkrani(baslik, r.is_id, alt);
    return true;
  }

  // ---------- giriş ----------
  async function giris() {
    tusuBirak();
    odakIlerleme(null);
    temizle(kok, odak(sayfaBasligi(`${dilAd(durum.dil)}: seviye ölçümü`), iskelet(2)));
    const [o, od] = await Promise.all([ozetAl(false).catch(() => null), al("/api/olcum/durum", { dil: durum.dil }).catch(() => null)]);
    if (!ctx.aktif()) return;
    const mevcut = ekranBayragi("adim") === "giris-ilk" ? null : o && o.seviye;
    const gramerDevam = !!(od && od.gramer_devam);
    const NOT = {
      tam: "Kelime testi, sonra kısa bir gramer testi (≈\u00a03\u00a0dk). Kaydetmeden hiçbir şey değişmez.",
      kisa: "Yalnız kelime testi; gramer önceki kayıttan alınır. Kaydetmeden hiçbir şey değişmez.",
    };
    kisa = false;
    const alt = h("p", { sinif: "sayfa-alt" }, NOT.tam);
    const tur = mevcut ? secimGrubu([["tam", "Tam ölçüm"], ["kisa", "Kısa kontrol"]], "tam", (d) => {
      kisa = d === "kisa"; alt.textContent = NOT[d];
    }, { etiket: "Ölçüm türü" }) : null;
    temizle(kok, odak(
      h("header", { sinif: "sayfa-bas" }, h("div", { sinif: "sayfa-bas-metin" },
        h("h1", null, mevcut ? `${dilAd(durum.dil)}: seviyeni yeniden ölç` : `${dilAd(durum.dil)}: seviyeni ölçelim`), alt)),
      mevcut ? h("div", { sinif: "giris-kayit" }, h("p", { sinif: "giris-etiket" }, "Şimdiki kayıt"),
        sayiSatiri([["Okuma seviyesi", mevcut.okuma], ["Kelime", o.kelime_tahmini ? `${tahminMetni(o.kelime_tahmini)} · ${mevcut.kelime}` : mevcut.kelime], ["Gramer", mevcut.gramer]])) : null,
      gramerDevam ? h("p", { sinif: "giris-devam" }, "Kelime testini bitirdin; gramer testi kaldı. Kaldığın yerden sürdürebilirsin.") : null,
      tur && !gramerDevam ? h("div", { sinif: "giris-tur" }, tur) : null,
      h("details", { sinif: "giris-ayrinti" }, h("summary", null, "Nasıl işler?"),
        h("p", null, "Her kelime için biliyorsan Biliyorum, bilmiyorsan ya da emin değilsen Bilmiyorum de. Bazı kelimeler uydurmadır; tanımıyorsan Bilmiyorum de. Sonra kısa bir gramer testi gelir.")),
      h("div", { sinif: "odak-eylem" },
        gramerDevam ? dugme("Gramer testine devam et", { tur: "birincil", buyuk: true, onclick: () => { kisa = false; gramerBaslat(); } }) : null,
        dugme(gramerDevam ? "Teste baştan başla" : "Teste başla", gramerDevam ? { tur: "ucuncul", onclick: () => baslat() } : { tur: "birincil", buyuk: true, onclick: () => baslat() }),
        mevcut ? null : dugme("Hiç bilmiyorum, sıfırdan başlayacağım", { tur: "ucuncul", onclick: hicBilmiyorumSor }))));
  }

  // yenilendi: banka az önce yenilendi; yine tükenmişse yeniden yenilenmez (döngü yok), hata gösterilir.
  async function baslat(yenilendi = false) {
    try {
      let r;
      try { r = await gonder("/api/olcum/merdiven/baslat", { dil: durum.dil }); }
      catch (e) {
        if (e.kod === "banka_bitti" && !yenilendi) return bankaYenile();
        if (e.kod !== "banka_yok") throw e;
        if (!(await bankaHazirla("/api/olcum/banka", "Kelime testi hazırlanıyor"))) return;
        r = await gonder("/api/olcum/merdiven/baslat", { dil: durum.dil });
      }
      if (!ctx.aktif()) return;
      kelimeKarti(r.kart, r.toplam_yaklasik, null);
    } catch (e) { hataGoster(e); }
  }

  // Bankada bu test için kelime kalmadı: yeni kelimeler hazırlanır (daha önce sorulanlar yine sorulmaz), test baştan başlar.
  async function bankaYenile() {
    try {
      if (!(await bankaHazirla("/api/olcum/banka", "Yeni kelimeler hazırlanıyor", { yenile: true },
        "Bu testte sorulacak kelime kalmadı. Yeni kelimeler hazır olunca test baştan başlar."))) return;
      if (ctx.aktif()) await baslat(true);
    } catch (e) { if (ctx.aktif()) hataGoster(e, () => bankaYenile()); }
  }

  // Testin ortasında banka tükendi (409 banka_bitti): yeterli kart varsa testi bitirme seçeneği, yoksa yenileme.
  function bankaBitti(a) {
    if (bankaBittiEylemi(a) === "yenile") return bankaYenile();
    tusuBirak();
    odakIlerleme(null);
    const hata = h("p", { sinif: "hata-metin", role: "alert" });
    const bitir = dugme("Testi bitir", { tur: "birincil", buyuk: true, onclick: async () => {
      bitir.disabled = true; hata.textContent = "";
      try { await gonder("/api/olcum/merdiven/bitir", { dil: durum.dil }); if (ctx.aktif()) kelimeBitti(); }
      catch (e) { bitir.disabled = false; hata.textContent = e.message; }
    } });
    temizle(kok, odak(sayfaBasligi("Testte sorulacak kelime kalmadı", { alt: "Cevapladığın kartlar sonuç için yeterli; test burada biter." }),
      h("div", { sinif: "odak-eylem" }, bitir, dugme("Yeni kelimelerle baştan başla", { tur: "ucuncul", onclick: () => bankaYenile() })), hata));
  }

  // Kelime testi bitince: tam ölçümde gramer testi, kısa kontrolde doğrudan sonuç.
  const kelimeBitti = () => (kisa ? onizleme() : gramerBaslat());

  // ---------- kelime testi ----------
  function kelimeKarti(kart, toplam, oneri, hata) {
    let dugmeler = [];
    const cevapla = async (c, tiklanan) => {
      if (kilitli()) return;
      mesgul = true;
      dugmeler.forEach((b) => { b.disabled = true; });
      if (tiklanan) tiklanan.textContent = "Kaydediliyor";
      try {
        const r = await gonder("/api/olcum/merdiven/cevap", { dil: durum.dil, no: kart.no, cevap: c });
        mesgul = false;
        if (!ctx.aktif()) return;
        if (r.bitti) return kelimeBitti();
        kelimeKarti(r.kart, toplam, r.oneri || null);
      } catch (e) {
        mesgul = false;
        if (!ctx.aktif()) return;
        if (e.kod === "banka_bitti") return bankaBitti(e.ayrinti);
        kelimeKarti(kart, toplam, oneri, e.message);
      }
    };
    const bitir = async () => {
      if (kilitli()) return;
      mesgul = true;
      try { await gonder("/api/olcum/merdiven/bitir", { dil: durum.dil }); mesgul = false; if (ctx.aktif()) kelimeBitti(); }
      catch (e) { mesgul = false; if (ctx.aktif()) kelimeKarti(kart, toplam, oneri, e.message); }
    };
    tusuBirak();
    tusDinleyici = (e) => {
      const c = tusCevapMi(e);
      if (!c) return;
      e.preventDefault();
      cevapla(c, c === "evet" ? dugmeler[1] : dugmeler[0]);
    };
    document.addEventListener("keydown", tusDinleyici);
    const bilmiyorum = h("button", { type: "button", sinif: "dugme buyuk test-dugme", onclick: (e) => cevapla("hayir", e.currentTarget) }, "Bilmiyorum");
    const biliyorum = h("button", { type: "button", sinif: "dugme buyuk test-dugme", onclick: (e) => cevapla("evet", e.currentTarget) }, "Biliyorum");
    odakIlerleme(Math.min(1, Number(kart.no) / Number(toplam)));
    dugmeler = [bilmiyorum, biliyorum];
    const kap = h("div", { sinif: "test", tabindex: "-1" },
      oneri === "hic_bilmiyorum" ? h("div", { sinif: "test-oneri" }, h("p", null, "Çoğu kelimeyi bilmiyor gibisin. Başlangıç yolundan başlamak ister misin?"),
        h("div", { sinif: "dugme-satir" }, dugme("Evet, sıfırdan başla", { kucuk: true, onclick: hicBilmiyorumSor }), dugme("Teste devam", { kucuk: true, tur: "ucuncul", onclick: () => kelimeKarti(kart, toplam, null) }))) : null,
      h("div", { sinif: "test-kart" },
        h("p", { sinif: "test-sayac", role: "status" }, sayacMetni(kart.no, toplam)),
        h("div", { sinif: "test-kelime", lang: durum.dil }, kart.kelime)),
      h("div", { sinif: "test-dugmeler" }, bilmiyorum, biliyorum),
      hata ? h("p", { sinif: "hata-metin", role: "alert" }, hata) : null,
      kart.yeterli_mi ? h("p", { sinif: "test-bitir" }, dugme("Yeter, testi bitir", { tur: "ucuncul", onclick: bitir })) : null,
      h("p", { sinif: "soluk kucuk klavye-ipucu" }, "Klavyede: ← Bilmiyorum, → Biliyorum"));
    temizle(kok, kap);
    kilitSon = performance.now() + KILIT_MS;
    kap.focus({ preventScroll: true });
  }

  function hicBilmiyorumSor() {
    tusuBirak();
    const hata = h("p", { sinif: "hata-metin", role: "alert" });
    const kaydet = dugme("Kaydet ve başla", { tur: "birincil", buyuk: true, onclick: async () => {
      kaydet.disabled = true; kaydet.textContent = "Kaydediliyor"; hata.textContent = "";
      try { await hicBilmiyorumKaydet(); location.hash = "#/temel"; }
      catch (e) { kaydet.disabled = false; kaydet.textContent = "Kaydet ve başla"; hata.textContent = e.message; }
    } });
    odakIlerleme(null);
    temizle(kok, odak(sayfaBasligi("Sıfırdan başla", { alt: "Seviyen en baştan olarak kaydedilecek. Sonra en sık 30 kelimeyi 3'erli gruplarla görürsün." }),
      h("div", { sinif: "odak-eylem" }, kaydet, dugme("Vazgeç", { tur: "ucuncul", onclick: giris })), hata));
  }

  // ---------- gramer testi ----------
  // Bu ölçümün gramer soruları hazırsa (ör. yarıda kalan gramer testi) yeniden üretilmez; yoksa banka işi açılır.
  async function gramerBaslat() {
    try {
      let r;
      try { r = await gonder("/api/olcum/gramer/baslat", { dil: durum.dil }); }
      catch (e) {
        if (e.kod !== "banka_yok") throw e;
        if (!(await bankaHazirla("/api/olcum/gramer/banka", "Gramer testi hazırlanıyor", {}, "Birkaç dakikadan kısa sürer; bitince gramer testi başlar."))) return;
        r = await gonder("/api/olcum/gramer/baslat", { dil: durum.dil });
      }
      if (ctx.aktif()) soruGoster(r.soru);
    } catch (e) {
      if (!ctx.aktif()) return;
      if (e.kod === "mesgul") return gramerSirada(e.ayrinti);
      hataGoster(e, gramerBaslat);
    }
  }

  // Uzun şeritte başka bir iş sürüyor: o iş bitince gramer testi kendiliğinden başlar; kelime testi sonucu duruyor.
  async function gramerSirada(a) {
    const metin = gramerMesgulMetni(a);
    if (!a || !a.is_id) return hataGoster(new Error(metin), gramerBaslat);
    tusuBirak();
    odakIlerleme(null);
    temizle(kok, odak(sayfaBasligi("Gramer testi sırada", { alt: metin }), h("div", { sinif: "bekle" }, iskelet(2, "Gramer testi sırada"))));
    try {
      const is = await isBekle(a.is_id, null, kontrol);
      if (is && ctx.aktif()) gramerBaslat();
    } catch (e) { if (ctx.aktif()) hataGoster(e, gramerBaslat); }
  }

  function soruGoster(soru, hata) {
    tusuBirak();
    let dugmeler = [];
    const sec = async (secim, tiklanan) => {
      if (kilitli()) return;
      mesgul = true;
      dugmeler.forEach((b) => { b.disabled = true; });
      if (tiklanan) tiklanan.textContent = "Kaydediliyor";
      try {
        const r = await gonder("/api/olcum/gramer/cevap", { dil: durum.dil, id: soru.id, secim });
        mesgul = false;
        if (!ctx.aktif()) return;
        if (r.bitti) return onizleme();
        soruGoster(r.soru);
      } catch (e) { mesgul = false; if (ctx.aktif()) soruGoster(soru, e.message); }
    };
    const [once, sonra] = String(soru.cumle).split("___");
    dugmeler = soru.secenekler.map((s, i) => h("button", { type: "button", sinif: "dugme buyuk", lang: durum.dil, onclick: (e) => sec(i, e.currentTarget) }, s));
    dugmeler.push(h("button", { type: "button", sinif: "dugme buyuk bilmiyorum", onclick: (e) => sec("bilmiyorum", e.currentTarget) }, "Bilmiyorum"));
    odakIlerleme(Number(soru.no) / Number(soru.en_cok));
    const kap = h("div", { sinif: "test test-gramer", tabindex: "-1" },
      h("div", { sinif: "test-kart" },
        h("p", { sinif: "test-sayac", role: "status" }, `${sayi(soru.no)} / en çok ${sayi(soru.en_cok)}`),
        h("p", { sinif: "gramer-cumle", lang: durum.dil }, once, h("span", { sinif: "bosluk", role: "img", "aria-label": "boşluk" }), sonra)),
      h("div", { sinif: "gramer-secenekler" }, dugmeler),
      hata ? h("p", { sinif: "hata-metin", role: "alert" }, hata) : null);
    temizle(kok, kap);
    kilitSon = performance.now() + KILIT_MS;
    kap.focus({ preventScroll: true });
  }

  // ---------- sonuç ve onay ----------
  async function onizleme() {
    tusuBirak();
    odakIlerleme(null);
    temizle(kok, odak(sayfaBasligi("Sonuç hazırlanıyor"), iskelet(2)));
    try {
      const r = await gonder("/api/olcum/onizleme", kisa ? { dil: durum.dil, kisa: true } : { dil: durum.dil });
      if (!ctx.aktif()) return;
      sonuc(r);
    } catch (e) { if (ctx.aktif()) hataGoster(e, onizleme); }
  }

  const tabanMetni = (y) => tahminMetni(y.kelime_tahmini || { deger: y.kelime_tabani });

  const SATIR_AD = ["Okuma seviyesi", "Kelime", "Gramer"];
  const kelimeHucre = (t, sev) => [h("span", { sinif: "k-sev" }, sev), t ? h("span", { sinif: "k-tah" }, tahminMetni(t)) : null];

  function sonuc(r) {
    const y = r.yeni.onizleme || r.yeni, e = String(ekranBayragi("adim")).endsWith("-ilk") ? null : r.eski;
    const eskiSeviye = e && e.seviye;
    const yeniDeger = [y.okuma_seviyesi, `${tabanMetni(y)} · ${y.kelime_seviyesi}`, y.gramer_seviyesi];
    const yeniHucre = [y.okuma_seviyesi, kelimeHucre(y.kelime_tahmini || { deger: y.kelime_tabani }, y.kelime_seviyesi), y.gramer_seviyesi];
    const eskiHucre = eskiSeviye ? [eskiSeviye.okuma, kelimeHucre(e.kelime_tahmini, eskiSeviye.kelime), eskiSeviye.gramer] : null;
    const kaydet = dugme("Sonucu kaydet", { tur: "birincil", buyuk: true, ek: "kaydet-dugme" });
    const cik = dugme("Kaydetmeden çık", { tur: "ucuncul", onclick: () => { location.hash = eskiSeviye ? "#/ilerleme" : "#/bugun"; } });
    const hata = h("p", { sinif: "hata-metin", role: "alert" });
    kaydet.addEventListener("click", async () => {
      kaydet.disabled = true; cik.disabled = true; kaydet.textContent = "Kaydediliyor"; hata.textContent = "";
      try {
        const s = await gonder("/api/olcum/onayla", { dil: durum.dil, onay: true });
        ozetSil();
        if (durum.kanca.yenile) await durum.kanca.yenile();
        if (!ctx.aktif()) return;
        if (s.yazilmadi) { location.hash = "#/bugun"; return; }
        temizle(kok, odak(sayfaBasligi(eskiSeviye ? "Yeni sonuç kaydedildi" : "Sonuç kaydedildi", { alt: eskiSeviye ? "Seviyen güncellendi." : "Seviyen kaydedildi. İlk hikâyeni yazdırabilirsin." }),
          h("div", { sinif: "odak-eylem" },
            eskiSeviye ? h("a", { href: "#/ilerleme", sinif: "dugme birincil buyuk" }, "İlerleme'ye dön") : dugme("İlk hikâyeni yazdır", { tur: "birincil", buyuk: true, onclick: () => hikayeBaslat() }),
            eskiSeviye ? dugme("Yeni bir hikâye yaz", { tur: "ucuncul", onclick: () => hikayeBaslat() }) : dugme("Şimdi değil", { tur: "ucuncul", onclick: () => { location.hash = "#/bugun"; } }))));
      } catch (er) { kaydet.disabled = false; cik.disabled = false; kaydet.textContent = "Sonucu kaydet"; hata.textContent = er.message; }
    });
    const tablo = eskiSeviye
      ? h("div", { sinif: "karsilastir", role: "table", "aria-label": "Şimdiki kayıt ve yeni sonuç" },
        h("div", { sinif: "karsilastir-bas", role: "row" }, h("span", { role: "columnheader" }, ""), h("span", { role: "columnheader" }, "Şimdiki kayıt"), h("span", { role: "columnheader" }, "Yeni sonuç")),
        SATIR_AD.map((ad, i) => h("div", { sinif: "karsilastir-satir", role: "row" },
          h("span", { sinif: "k-ad", role: "rowheader" }, ad),
          h("span", { sinif: "k-eski", role: "cell", "data-et": "Şimdiki kayıt" }, eskiHucre[i]),
          h("span", { sinif: "k-yeni", role: "cell", "data-et": "Yeni sonuç" }, yeniHucre[i]))))
      : h("div", { sinif: "sonuc-tek" },
        h("p", { sinif: "giris-etiket" }, SATIR_AD[0]), h("p", { sinif: "sonuc-buyuk" }, yeniDeger[0]),
        sayiSatiri([[SATIR_AD[1], yeniDeger[1]], [SATIR_AD[2], yeniDeger[2]]]));
    odakIlerleme(null);
    temizle(kok, odak(
      sayfaBasligi(eskiSeviye ? "Yeni sonuç" : "Sonuç", { alt: kisa ? "Kısa kontrol: gramer seviyesi önceki kayıttan alındı." : null }),
      h("div", { sinif: "kart sonuc-kart" }, tablo),
      h("p", { sinif: "sonuc-kural" }, "Okuma seviyesi kelime ve gramerin düşüğüdür. Sonuç bir tahmindir; kaydetmezsen hiçbir şey değişmez."),
      h("div", { sinif: "odak-eylem" }, kaydet, cik), hata));
  }

  // Ekran görüntüsü için (yalnız mock): &adim=kelime|kelime-ek|kelime-sinir|gramer|bekle|sonuc|kaydedildi|sifirdan|hata|banka-bitti
  const adim = ekranBayragi("adim");
  if (adim) {
    if (adim === "kelime") return baslat();
    if (adim === "kelime-ek") { await bankaHazirla("/api/olcum/banka", "Kelime testi hazırlanıyor"); return kelimeKarti({ no: 7, kelime: "reluctant", yeterli_mi: true }, 25, "hic_bilmiyorum", "Kaydedilemedi. Tekrar dene."); }
    if (adim === "gramer") { await bankaHazirla("/api/olcum/banka", "x"); return gramerBaslat(); }
    if (adim === "bekle") return bekleEkrani("Kelime testi hazırlanıyor", null);
    if (/^(sonuc|kaydedildi)(-ilk)?$/.test(adim)) {
      await onizleme();
      if (adim.startsWith("kaydedildi")) kok.querySelector(".kaydet-dugme").click();
      return;
    }
    if (adim === "kelime-sinir") { await bankaHazirla("/api/olcum/banka", "Kelime testi hazırlanıyor"); return kelimeKarti({ no: 27, kelime: "meticulous", yeterli_mi: true }, 25, null); }
    if (adim === "banka-bitti") return bankaBitti({ gercek: 22, bitirilebilir: true });
    if (adim === "sifirdan") return hicBilmiyorumSor();
    if (adim === "hata") return hataGoster(new Error("Sunucuya ulaşılamadı. Biraz sonra tekrar dene."));
  }
  await giris();
}
