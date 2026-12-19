// Hazırlanıyor: hikâye işinin ilerleyişi. Öğrenciye üç adım gösterilir; sunucunun iç adımları ve sayaçlar "Ayrıntı"da.
// Metin kontrolden önce gösterilmez. Canlı bölge yalnız adım değişince konuşur; geçen süre sessizdir.
import { h, temizle } from "../dom.js";
import { gonder, isBekle } from "../api.js";
import { durum } from "../durum.js";
import { sure } from "../bicim.js";
import { dugme, isSuresi, panel, hataKutusu, sayfaBasligi, ogrenciHataMetni, tekrarGosterilir } from "../bilesen/ui.js";
import { ikon } from "../bilesen/ikon.js";
import { bildir } from "../bilesen/bildirim.js";
import { hikayeBaslat, iptalEdilemezMetni } from "../bilesen/is.js";

// Sunucu adım adı -> öğrenci adımı. Listede olmayan adım bir önceki adımın grubuna katılır.
const GRUPLAR = [
  { ad: "Plan", adimlar: ["plan"] },
  { ad: "Yazılıyor", adimlar: ["yaz", "olc", "etiket", "revize"] },
  { ad: "Kontrol ediliyor", adimlar: ["kontrol", "yeniden_yaz", "kabul"] },
];
const DURUM_METNI = { bitti: "tamam", calisiyor: "sürüyor", bekliyor: "bekliyor" };
const GENEL_HATA = "Hikâye hazırlanamadı. Seçimlerin duruyor; tekrar deneyebilirsin.";

// Sunucu adımlarını üç öğrenci adımına indirger. Grup durumu:
// içinden biri sürüyorsa sürüyor · hepsi bitti/atlandı ise tamam · sonraki bir adım başladıysa tamam
// (hiç çalışmayan iç adımlar grubu bekletmez) · grupta en son bitirilen adım varsa sürüyor · aksi hâlde bekliyor.
export function ogrenciAdimlari(adimlar) {
  const liste = adimlar || [];
  const grupNo = [];
  let son = 0;
  for (const a of liste) {
    const i = GRUPLAR.findIndex((g) => g.adimlar.includes(a.ad));
    son = i >= 0 ? i : son;
    grupNo.push(son);
  }
  let sonEtkin = -1;
  liste.forEach((a, i) => { if (a.durum === "calisiyor" || a.durum === "bitti") sonEtkin = i; });
  return GRUPLAR.map((g, gi) => {
    const idx = liste.map((_, i) => i).filter((i) => grupNo[i] === gi);
    const ic = idx.map((i) => liste[i]);
    const bitenBas = idx.length ? idx[0] : Infinity;
    const bitenSon = idx.length ? idx[idx.length - 1] : -1;
    let d;
    if (ic.some((a) => a.durum === "calisiyor")) d = "calisiyor";
    else if (ic.length > 0 && ic.every((a) => a.durum === "bitti" || a.durum === "atlandi")) d = "bitti";
    else if (sonEtkin > bitenSon) d = "bitti";
    else if (sonEtkin >= bitenBas) d = "calisiyor";
    else d = "bekliyor";
    const sureler = ic.map((a) => a.sure_sn).filter((x) => x !== null && x !== undefined);
    const toplam = d === "bitti" && sureler.length ? sureler.reduce((t, x) => t + x, 0) : null;
    return { ad: g.ad, durum: d, sure_sn: toplam, ayrinti: ic };
  });
}

// Hata metni: sunucunun öğrenciye dönük metni aynen; yalnız model bulunamadıysa neden açıkça söylenir.
export function hataMetni(is) {
  const hata = is && is.hata;
  if (hata && hata.kod === "model_yok") return "Hikâye için bir yapay zeka aracı gerekli: Claude Code (`claude`) ya da Codex (`codex`); şu an bulunamadı. Kurduysan uygulamayı yeniden başlat ya da Ayarlar'da yapay zeka motorunu değiştir.";
  if (hata && hata.mesaj) return ogrenciHataMetni({ kod: hata.kod, message: hata.mesaj });
  return GENEL_HATA;
}

// Adres başka türde bir işe (ör. seviye testi hazırlığı) çıkıyorsa hikâye ilerleyişi ya da hikâye hatası gösterilmez.
export const hikayeIsiDegil = (is) => !!(is && is.tur && is.tur !== "hikaye");

// Hikâye olmayan iş için yansız metin: sürerken neyin sürdüğü, bitince (hata dahil) hikâye isteyebileceği.
export function baskaIsMetni(is) {
  const adim = ((is && is.adimlar) || []).find((a) => a.durum === "calisiyor") || ((is && is.adimlar) || [])[0];
  const ne = adim && adim.etiket ? adim.etiket : "Başka bir hazırlık";
  if (!is || ["bitti", "hata", "iptal", "yarim_kaldi"].includes(is.durum)) {
    return { baslik: "Hazırlık sona erdi", alt: "Bu adres bir hikâye işi değil. Yeni hikâyeni şimdi isteyebilirsin.", bitti: true };
  }
  return { baslik: ne, alt: "Bu bir hikâye işi değil; bitince yeni hikâyeni isteyebilirsin.", bitti: false };
}

const DIL_SAYAC = { revize: "Düzeltme", kontrol: "Kontrol" };

export default async function hazirlaniyor(kok, ctx) {
  const id = ctx.arg;
  let kontrol = { durdu: false };
  ctx.kapaninca(() => { kontrol.durdu = true; });
  const bugunBaglanti = () => h("a", { sinif: "eylem-baglanti", href: "#/bugun" }, "Bugün'e dön");
  if (!/^is-[0-9a-f]{12}$/.test(id)) {
    temizle(kok, sayfaBasligi("Hikâye hazırlanıyor"), h("p", { sinif: "soluk" }, "Bu iş numarası geçersiz."), bugunBaglanti());
    return;
  }
  if (durum.kanca.izle) durum.kanca.izle(id);

  const iptalEdildi = (is) => {
    temizle(kok, sayfaBasligi("Vazgeçildi", { alt: "Hikâye gösterilmedi, hiçbir şey kaydedilmedi." }),
      h("div", { sinif: "dugme-satir hz-son" }, dugme("Tekrar dene", { tur: "birincil", onclick: () => hikayeBaslat(is.istek || {}) }), bugunBaglanti()));
  };
  const basarisiz = (is) => {
    const olcumGerek = is.hata && is.hata.kod === "olcum_gerekli";
    temizle(kok, sayfaBasligi("Hikâye hazırlanamadı"),
      panel("hata", h("p", null, hataMetni(is))),
      h("div", { sinif: "dugme-satir hz-son" },
        olcumGerek ? dugme("Seviyeni ölç", { tur: "birincil", onclick: () => { location.hash = "#/olcum"; } })
          : tekrarGosterilir(is.hata) ? dugme("Tekrar dene", { tur: "birincil", ikon: "yenile", onclick: () => hikayeBaslat(is.istek || {}) }) : null,
        bugunBaglanti()));
  };

  async function calistir() {
    kontrol = { durdu: false };
    const bu = kontrol;
    const adimListesi = h("ol", { sinif: "adimlar" });
    const anons = h("p", { sinif: "gizli", "aria-live": "polite" });
    const sureYer = h("span");
    const ayrintiListe = h("ol", { sinif: "duz ayrinti-liste" });
    const sayacYer = h("p", { sinif: "soluk kucuk" });
    const vazgecAlan = h("div", { sinif: "vazgec-alan" });

    const vazgecDugmesi = () => {
      temizle(vazgecAlan, h("div", { sinif: "dugme-satir" }, dugme("Vazgeç", { tur: "ucuncul", onclick: onayIste })));
    };
    const vazgecYap = async (d) => {
      d.disabled = true;
      try { await gonder(`/api/is/${id}/iptal`, {}); }
      catch (e) {
        // Kayıt aşamasında iptal edilemez: hikâye birazdan açılır; öğrenciye neden durmadığı söylenir.
        const kayitta = iptalEdilemezMetni(e);
        if (kayitta) { temizle(vazgecAlan, h("p", { sinif: "kucuk" }, kayitta)); anons.textContent = kayitta; return; }
        if (e.durum !== 409 && e.durum !== 404) bildir(e.message, { hata: true });
      }
    };
    function onayIste() {
      const devam = dugme("Devam et", { onclick: vazgecDugmesi });
      const evet = dugme("Evet, vazgeç", { tur: "tehlike", onclick: () => vazgecYap(evet) });
      temizle(vazgecAlan,
        h("p", { sinif: "kucuk", id: "vazgec-soru" }, "Hikâye yazımı durdurulsun mu? Şimdiye kadar hazırlanan kaydedilmez."),
        h("div", { sinif: "dugme-satir", role: "group", "aria-labelledby": "vazgec-soru" }, evet, devam));
      devam.focus();
    }
    vazgecDugmesi();

    temizle(kok, sayfaBasligi("Hikâye hazırlanıyor", { alt: "≈ 1-3 dk sürer. Başka ekranlara geçebilirsin; üstte küçük bir gösterge kalır." }),
      adimListesi,
      anons,
      h("p", { sinif: "hz-sure" }, "Geçen süre: ", sureYer),
      h("details", { sinif: "ayrinti" }, h("summary", null, "Ayrıntı"), ayrintiListe, sayacYer),
      vazgecAlan);

    let sonAnons = "", sonBaska = "";
    const baskaGoster = (is) => {
      const m = baskaIsMetni(is);
      const anahtar = `${m.baslik}|${m.bitti}`;
      if (anahtar === sonBaska) return;
      sonBaska = anahtar;
      temizle(kok, sayfaBasligi(m.baslik, { alt: m.alt }),
        h("div", { sinif: "dugme-satir hz-son" },
          m.bitti ? dugme("Yeni hikâye", { tur: "birincil", onclick: () => { location.hash = "#/hikaye/yeni"; } }) : null,
          bugunBaglanti()));
    };
    const ciz = (is) => {
      if (hikayeIsiDegil(is)) { baskaGoster(is); return; }
      const adimlar = ogrenciAdimlari(is.adimlar);
      temizle(adimListesi, adimlar.map((a) => h("li", { sinif: `adim ${a.durum}`, veri: { durum: a.durum } },
        h("span", { sinif: "adim-simge", "aria-hidden": "true" }, a.durum === "bitti" ? ikon("tamam") : null),
        h("span", { sinif: "adim-ad" }, a.ad),
        h("span", { sinif: "adim-durum soluk" }, DURUM_METNI[a.durum] || a.durum),
        a.durum === "bitti" && a.sure_sn !== null ? h("span", { sinif: "soluk kucuk" }, sure(a.sure_sn)) : null)));
      const suruyor = adimlar.find((a) => a.durum === "calisiyor");
      if (suruyor && suruyor.ad !== sonAnons) { sonAnons = suruyor.ad; anons.textContent = `${suruyor.ad}: sürüyor`; }
      temizle(sureYer, isSuresi(is));
      temizle(ayrintiListe, (is.adimlar || []).map((a) => h("li", { sinif: "ayrinti-satir" },
        h("span", null, a.etiket), h("span", { sinif: "soluk" }, DURUM_METNI[a.durum] || (a.durum === "atlandi" ? "atlandı" : a.durum)))));
      const say = is.sayaclar ? Object.entries(is.sayaclar).map(([k, v]) => `${DIL_SAYAC[k] || k} ${v}`).join(" · ") : "";
      sayacYer.textContent = say;
    };

    let is;
    try { is = await isBekle(id, ciz, bu); }
    catch (e) {
      if (bu.durdu) return;
      temizle(kok, sayfaBasligi("Hikâye hazırlanıyor"), hataKutusu(e, calistir), h("p", null, bugunBaglanti()));
      return;
    }
    if (!is || bu.durdu || !ctx.aktif()) return;
    if (hikayeIsiDegil(is)) { baskaGoster(is); return; }
    if (is.durum === "bitti" && is.sonuc && is.sonuc.hikaye_id) { location.replace(`#/oku/${is.sonuc.hikaye_id}`); return; }
    if (is.durum === "iptal") { iptalEdildi(is); return; }
    basarisiz(is);
  }

  // Yoklama arkada sürer: ekran açılır açılmaz kabuk odağı h1'e verebilsin.
  calistir().catch((e) => console.error(e));
}
