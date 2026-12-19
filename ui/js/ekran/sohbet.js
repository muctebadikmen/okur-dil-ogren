// Sohbet ve rol oyunu (okur-sohbet): hedef dilde bir kişiyle ya da bir sahnede yazışma.
//   #/sohbet        kurulum: ne yapalım, kiminle (ya da hangi sahne), yeni kelimeler (sayı, kaynak, önizleme)
//   #/sohbet/<id>   yazışma (sürüyorsa) ya da bitiş özeti (bittiyse)
// Yeni kelimeler hikâye isteğindeki gibi seçilir ve başlamadan önce görünür (`/api/hikaye/kelime-onizleme`); kişi onları
// sohbette doğal biçimde kullanır. Kişinin mesajındaki kelimeye dokununca okumadaki kelime kartı açılır. Her kendi
// mesajının altına en çok bir kısa düzeltme önerisi gelir. Sohbet kartları etkilemez; bitişte okumadaki gibi tek kelime
// listesi gelir, kayıt yalnız Kaydet ile olur (Anki'ye gönderme Kelimeler'de). Sayılar ve kayıtlar sunucudan gelir.
import { h, temizle } from "../dom.js";
import { ikon } from "../bilesen/ikon.js";
import { al, gonder, isBekle } from "../api.js";
import { durum } from "../durum.js";
import { sayi } from "../bicim.js";
import { dugme, secimGrubu, sayfaBasligi, bolum, listeSatiri, satirListesi, hataKutusu, ogrenciHataMetni, tekrarGosterilir } from "../bilesen/ui.js";
import { acilirAc, kapatHepsi } from "../bilesen/popover.js";
import { kelimeOlayYaz, geriAl } from "../bilesen/is.js";
import { kelimeKarti } from "../bilesen/kelime-karti.js";
import { durumEtiketi } from "../bilesen/etiket.js";
import { ekranBayragi } from "../mock/bayrak.js";
import { satirKur, ADAY_SECENEKLERI, kaydetDurumu, anlamsizOgrenler, ayrilisMetni } from "./bitis.js";

// ---------- saf yardımcılar (node ile denenir; sunucudaki kuralla aynı) ----------
const KELIME_RE = /[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu;

// Metni [{m, k}] parçalarına böler: k=true kelime (dokunulur), k=false ayraç. Birleşimi metne eşittir.
export function kelimelereBol(metin) {
  const c = [];
  let son = 0;
  for (const e of String(metin || "").matchAll(KELIME_RE)) {
    if (e.index > son) c.push({ m: metin.slice(son, e.index), k: false });
    c.push({ m: e[0], k: true });
    son = e.index + e[0].length;
  }
  if (son < metin.length) c.push({ m: metin.slice(son), k: false });
  return c;
}

export function cumlelereBol(metin) {
  return String(metin || "").split(/(?<=[.!?。？！…])\s+/u).map((s) => s.trim()).filter(Boolean);
}

// Düzeltme süresi dolunca hâlâ bekleyen mesaj sessizce kaybolmaz: "hata" olur ("Düzeltme alınamadı.").
export function sureDolunca(liste) {
  for (const m of liste) if (m.rol === "ben" && m.duzeltme_durumu === "bekliyor") m.duzeltme_durumu = "hata";
  return liste;
}

// Bugün ekranındaki giriş kartı.
// Bugün'deki sakin giriş satırı (Kâğıt: kutusuz satır, ikon + kısa metin + küçük düğme).
export function sohbetGirisKarti() {
  return h("section", { sinif: "siradaki satir-adim sohbet-giris", "aria-label": "Sohbet" },
    h("span", { sinif: "satir-ikon" }, ikon("sohbet")),
    h("span", { sinif: "siradaki-metin" }, "Yazışma pratiği", h("span", { sinif: "siradaki-alt" }, "Bir kişiyle ya da bir sahnede yaz; her mesajına tek kısa düzeltme.")),
    dugme("Sohbet", { kucuk: true, onclick: () => { location.hash = "#/sohbet"; } }));
}

// ---------- yeni kelimeler (kurulum ve bitiş; saf, node ile denenir) ----------
// Sayı çipleri (hikâye isteğindeki gibi, sohbet için en çok 5). Varsayılan profildeki `yeni_kelime_sayisi`nin en yakını.
export const SAYI_CIPLERI = [[0, "Yok"], [3, "3"], [5, "5"]];
export function yakinSayi(n) {
  if (!Number.isInteger(n)) return 3;
  let en = SAYI_CIPLERI[0][0];
  for (const [d] of SAYI_CIPLERI) if (Math.abs(d - n) < Math.abs(en - n)) en = d;
  return en;
}
// Önizleme gövdesi: hikâye isteğinin ucu; uzunluk "uzun" (tavan sohbetin 5 kelimesini sığdırsın).
export function onizlemeGovdesi(dil, sayi, kaynak, haric) {
  const g = { dil, sayi, kaynak, uzunluk: "uzun" };
  if (haric && haric.length) g.haric = haric.slice(-50);
  return g;
}
// `sohbet/baslat` gövdesinin `yeni_kelimeler` alanı: [{lemma, anlam?}] (anlam yalnız 60 karaktere kadar).
export const yeniKelimeAlani = (liste) => (liste || []).slice(0, 5)
  .map((k) => (k.anlam && String(k.anlam).length <= 60 ? { lemma: k.lemma, anlam: k.anlam } : { lemma: k.lemma }));
// Kişinin öğrenci hakkında bildiği (sunucuda istemin `ogrenci` bloğu).
export function bilirMetni(ad, og) {
  const bant = og && og.bant ? `seviyen (${og.bant})` : "seviyen";
  const ilgi = og && Array.isArray(og.ilgi_alanlari) && og.ilgi_alanlari.length ? `, ilgi alanların (${og.ilgi_alanlari.join(", ")})` : "";
  return `${ad} şunları bilir: ${bant}${ilgi} ve öğrendiğin kelimeler.`;
}

const SOHBET_KAYNAK_AD = { hedef: "Seçtiğin yeni kelime", bakildi: "Dokunduğun" };
// Bitiş listesi satırları (okumadaki satirKur ile): hepsi "Öğren" seçili. Eski özetlerde (liste yokken) kaydedilmemiş bakılanlar.
export function bitisSatirlari(oz) {
  const ham = Array.isArray(oz && oz.kelime_listesi) ? oz.kelime_listesi
    : ((oz && oz.baktiklarin) || []).filter((b) => !b.durum)
      .map((b) => ({ lemma: b.lemma, kaynak: "bakildi", yuzey: b.yuzey, cumle: b.cumle, anlam: null, anlam_onerisi: b.anlam_onerisi }));
  return ham.map((x) => ({ ...satirKur(x), kaynakAd: SOHBET_KAYNAK_AD[x.kaynak] || "" }));
}
// Kaydet olayları (okuma bitişiyle aynı kurallar, kaynak "sohbet"): Öğren+anlam -> ogren; anlamsız Öğren ve Sonra -> sonra
// (Öğreneceklerinde bekler); Biliyorum -> biliyorum (kullanici). `gonder` yok: Anki'ye gönderme Kelimeler'de.
export function sohbetOlaylari(satirlar) {
  return satirlar.map((x) => {
    const anlam = String(x.anlam || "").trim();
    if (x.secim === "biliyorum") return { olay: "biliyorum", lemma: x.lemma, kaynak: "kullanici" };
    if (x.secim === "ogren" && anlam) return { olay: "ogren", lemma: x.lemma, anlam, cumle: x.cumle, yuzey: x.yuzey, kaynak: "sohbet" };
    return { olay: "sonra", lemma: x.lemma, ...(anlam ? { anlam } : {}), cumle: x.cumle, kaynak: "sohbet" };
  });
}

const ETKINLIK_KISA = { serbest: "Serbest sohbet", sorular: "Sana sorular sorsun", yirmi: "20 soru", rol: "Rol oyunu" };

// ---------- giriş ----------
export default async function sohbet(kok, ctx) {
  const dil = durum.dil;
  if (ctx.arg) return yazisma(kok, ctx, dil, ctx.arg);
  return kurulum(kok, ctx, dil);
}

// ---------- kurulum ----------
async function kurulum(kok, ctx, dil) {
  const sn = await al("/api/sohbet/secenek", { dil });
  if (!ctx.aktif()) return;
  const modelVar = !durum.baglam || !durum.baglam.model || durum.baglam.model.var !== false;
  const isHedefi = durum.baglam && durum.baglam.profil && durum.baglam.profil.hedef && durum.baglam.profil.hedef.birincil === "is";
  const sahneler = isHedefi ? [...sn.sahneler].sort((a, b) => (b.id === "satis") - (a.id === "satis")) : sn.sahneler;
  const f = { etkinlik: "serbest", kisi: sn.kisiler[0].id, sahne: sahneler[0].id };
  const kisiAd = h("input", { type: "text", maxlength: "40", id: "sohbet-kisi-ad", "aria-label": "Kişinin adı", placeholder: "Adı (ör. Dan)" });
  const kisiTanim = h("textarea", { rows: 2, maxlength: "240", id: "sohbet-kisi-tanim", "aria-label": "Kişiyi tarif et", placeholder: "Kimdir, ne iş yapar, nelerden hoşlanır?" });
  const sahneOzel = h("textarea", { rows: 3, maxlength: "240", id: "sohbet-sahne-ozel", "aria-label": "Sahneyi tarif et", placeholder: "Nerede, karşındaki kim, sen kimsin?" });
  const hata = h("p", { sinif: "hata-metin", role: "alert", hidden: true });
  const yer = h("div", { sinif: "sohbet-kurulum-ic" });

  const acik = sn.acik;
  const baslaDugme = dugme("Başla", { tur: "birincil", buyuk: true, onclick: baslat, disabled: !modelVar });
  let mesgul = false;

  // Yeni kelimeler: dil profilindeki varsayılan (Ayarlar'dan değişir); bu ekran onu kaydetmez.
  const dp = ((durum.baglam && durum.baglam.profil && durum.baglam.profil.diller) || {})[dil] || {};
  const yk = { sayi: yakinSayi(dp.yeni_kelime_sayisi), kaynak: dp.yeni_kelime_kaynagi === "yapay" ? "yapay" : "havuz",
    liste: [], haric: [], evre: "bos", hata: "", not: "", sira: 0, kontrol: { durdu: false } };

  // Seçim grupları yerinde kalır (klavyeyle ok tuşlarında odak kaybolmasın); yalnız bağlı bölümler yeniden çizilir.
  const etkinlikAciklama = h("p", { sinif: "sohbet-ipucu" });
  const kisiYer = h("section", { sinif: "sohbet-bolum", "aria-labelledby": "sk-2" });
  const tanimYer = h("div");
  const bilirYer = h("p", { sinif: "sohbet-ipucu sohbet-bilir", "aria-live": "polite" });
  const listeYer = h("div", { sinif: "yeni-liste-yer" });
  const notYer = h("p", { sinif: "kucuk soluk yeni-not", "aria-live": "polite" });

  function kisiAdi() {
    if (f.etkinlik === "rol") return f.sahne === "ozel" ? "Karşı taraf" : ((sahneler.find((x) => x.id === f.sahne) || {}).karakter || "Karşı taraf");
    if (f.kisi === "ozel") return kisiAd.value.trim() || "Kişi";
    return (sn.kisiler.find((k) => k.id === f.kisi) || {}).ad || "Kişi";
  }
  const bilirCiz = () => { bilirYer.textContent = bilirMetni(kisiAdi(), sn.ogrenci); };
  kisiAd.addEventListener("input", bilirCiz);

  function tanimCiz() {
    const rol = f.etkinlik === "rol";
    const secili = rol ? sahneler.find((x) => x.id === f.sahne) : sn.kisiler.find((k) => k.id === f.kisi);
    if (rol) {
      temizle(tanimYer, f.sahne === "ozel"
        ? h("label", { sinif: "alan", for: "sohbet-sahne-ozel" }, h("span", { sinif: "soluk kucuk" }, "Sahneyi tarif et"), sahneOzel)
        : h("p", { sinif: "sohbet-ipucu" }, secili ? secili.tanim : ""));
    } else {
      temizle(tanimYer, f.kisi === "ozel"
        ? h("div", null,
          h("label", { sinif: "alan", for: "sohbet-kisi-ad" }, h("span", { sinif: "soluk kucuk" }, "Adı"), kisiAd),
          h("label", { sinif: "alan", for: "sohbet-kisi-tanim" }, h("span", { sinif: "soluk kucuk" }, "Kısa tarif"), kisiTanim))
        : h("p", { sinif: "sohbet-ipucu" }, secili ? secili.tanim : ""));
    }
    bilirCiz();
  }

  function kisiCiz() {
    const rol = f.etkinlik === "rol";
    etkinlikAciklama.textContent = (sn.etkinlikler.find((e) => e.id === f.etkinlik) || {}).aciklama || "";
    temizle(kisiYer,
      h("h2", { id: "sk-2" }, rol ? "Sahne" : "Kiminle?"),
      rol
        ? secimGrubu([...sahneler.map((x) => [x.id, x.ad]), ["ozel", "Kendi sahnem"]], f.sahne, (d) => { f.sahne = d; tanimCiz(); }, { etiket: "Sahne" })
        : secimGrubu([...sn.kisiler.map((k) => [k.id, k.ad]), ["ozel", "Kendi kişim"]], f.kisi, (d) => { f.kisi = d; tanimCiz(); }, { etiket: "Kişi" }),
      tanimYer);
    tanimCiz();
  }

  // ---- yeni kelimeler: önizleme listesi (hikâye isteğindeki uç ve görünüm) ----
  const baslaDurumu = () => { baslaDugme.disabled = !modelVar || mesgul || yk.evre === "yukleniyor"; };
  function listeCiz() {
    let icerik;
    if (yk.evre === "yukleniyor") icerik = h("p", { sinif: "soluk yeni-bos", role: "status" }, "Kelimeler seçiliyor…");
    else if (yk.evre === "hata") icerik = h("div", { "aria-live": "assertive" }, h("p", { sinif: "hata-metin" }, yk.hata),
      h("p", { sinif: "soluk kucuk" }, "İstersen yeni kelime olmadan başlayabilirsin."),
      dugme("Tekrar dene", { tur: "ucuncul", kucuk: true, onclick: () => onizle() }));
    else if (yk.liste.length) icerik = h("ul", { sinif: "yeni-liste" }, yk.liste.map((k) => h("li", { sinif: "yeni-satir" },
      h("div", { sinif: "yeni-kelime" },
        h("span", { sinif: "yeni-lemma", lang: dil }, k.lemma),
        k.anlam ? h("span", { sinif: "yeni-anlam" }, k.anlam) : null),
      h("div", { sinif: "yeni-eylem" },
        dugme("Çıkar", { kucuk: true, tur: "ucuncul", "aria-label": `${k.lemma} kelimesini çıkar`, onclick: () => {
          yk.liste = yk.liste.filter((x) => x.lemma !== k.lemma);
          yk.haric.push(k.lemma);
          listeCiz();
        } })))));
    else icerik = h("p", { sinif: "soluk yeni-bos" }, yk.sayi === 0 ? "Kişi yeni kelime kullanmaz; bildiğin kelimelerle yazar." : "Önerilecek uygun kelime bulunamadı.");
    temizle(listeYer, icerik);
    notYer.textContent = yk.evre === "hazir" ? yk.not : "";
    baslaDurumu();
  }

  // Önizleme: havuz anında, yapay ya da eksik havuz kısa bir iş. Seçenek değişince son istek geçerli kalır.
  async function onizle() {
    const no = ++yk.sira;
    yk.kontrol.durdu = true; yk.kontrol = { durdu: false };
    const benim = yk.kontrol;
    if (yk.sayi === 0) { yk.liste = []; yk.not = ""; yk.evre = "hazir"; listeCiz(); return; }
    yk.evre = "yukleniyor"; listeCiz();
    try {
      let r = await gonder("/api/hikaye/kelime-onizleme", onizlemeGovdesi(dil, yk.sayi, yk.kaynak, yk.haric));
      if (r.is_id) {
        const is = await isBekle(r.is_id, () => { if (!ctx.aktif()) benim.durdu = true; }, benim);
        if (!is) return;
        if (is.durum !== "bitti") throw (is.hata || { mesaj: "Kelimeler seçilemedi." });
        r = is.sonuc;
      }
      if (no !== yk.sira || !ctx.aktif()) return;
      yk.liste = (r.kelimeler || []).slice(0, 5).map((k) => ({ lemma: k.lemma, anlam: k.anlam || null }));
      yk.not = r.not || "";
      yk.evre = "hazir";
    } catch (e) {
      if (no !== yk.sira || !ctx.aktif()) return;
      yk.liste = []; yk.evre = "hata"; yk.hata = ogrenciHataMetni(e) || "Kelimeler seçilemedi.";
    }
    listeCiz();
  }

  function ciz() {
    temizle(yer,
      h("section", { sinif: "sohbet-bolum", "aria-labelledby": "sk-1" },
        h("h2", { id: "sk-1" }, "Ne yapalım?"),
        secimGrubu(sn.etkinlikler.map((e) => [e.id, e.ad]), f.etkinlik, (d) => { f.etkinlik = d; kisiCiz(); }, { etiket: "Etkinlik" }),
        etkinlikAciklama),
      kisiYer,
      h("section", { sinif: "sohbet-bolum iste-yeni", "aria-labelledby": "sk-3" },
        h("h2", { id: "sk-3" }, "Yeni kelimeler"),
        h("p", { sinif: "sohbet-ipucu" }, "Kişi bu kelimeleri sohbette doğal biçimde kullanır; başka yeni kelime katmaz. Başlamadan önce görürsün; kaydedilmezler."),
        h("div", { sinif: "ayar" }, h("p", { sinif: "ayar-ad" }, "Kaç tane"),
          secimGrubu(SAYI_CIPLERI, yk.sayi, (d) => { yk.sayi = d; onizle(); }, { etiket: "Yeni kelime sayısı", ek: "kucuk" })),
        h("div", { sinif: "ayar" }, h("p", { sinif: "ayar-ad" }, "Nereden"),
          secimGrubu([["havuz", "Kelime havuzumdan (Öğreneceklerim)"],
            ["yapay", "Yapay zekâ seçsin (seviyene göre)"]], yk.kaynak, (d) => { yk.kaynak = d; onizle(); }, { etiket: "Kelime kaynağı", ek: "dikey" })),
        listeYer, notYer),
      bilirYer,
      hata,
      h("div", { sinif: "dugme-satir" }, baslaDugme),
      modelVar ? null : h("p", { sinif: "sohbet-ipucu" }, "Sohbet için bu bilgisayarda ", h("code", null, "claude"), " komutu gerekli; şu an bulunamadı."));
    kisiCiz();
  }

  async function baslat() {
    if (mesgul || yk.evre === "yukleniyor") return;
    const rol = f.etkinlik === "rol";
    const govde = { dil, etkinlik: f.etkinlik, yeni_kelimeler: yk.evre === "hazir" ? yeniKelimeAlani(yk.liste) : [] };
    if (rol) {
      if (f.sahne === "ozel") govde.sahne_ozel = sahneOzel.value.trim();
      else govde.sahne = f.sahne;
    } else if (f.kisi === "ozel") govde.kisi_ozel = { ad: kisiAd.value.trim(), tanim: kisiTanim.value.trim() };
    else govde.kisi = f.kisi;
    if ((rol && f.sahne === "ozel" && !govde.sahne_ozel) || (!rol && f.kisi === "ozel" && (!govde.kisi_ozel.ad || !govde.kisi_ozel.tanim))) {
      hata.hidden = false;
      hata.textContent = rol ? "Sahneyi kısaca tarif et." : "Kişinin adını ve kısa bir tarifini yaz.";
      return;
    }
    hata.hidden = true;
    mesgul = true;
    baslaDurumu();
    try {
      const r = await gonder("/api/sohbet/baslat", govde);
      location.hash = `#/sohbet/${r.sohbet_id}`;
    } catch (e) {
      mesgul = false;
      baslaDurumu();
      hata.hidden = false;
      hata.textContent = ogrenciHataMetni(e);
    }
  }

  temizle(kok,
    sayfaBasligi("Sohbet", { alt: "Hedef dilde yaz. Takılırsan Türkçe yazabilirsin. Her mesajına en çok bir kısa düzeltme gelir." }),
    acik ? h("div", { sinif: "sohbet-suren" }, satirListesi([listeSatiri({ ikon: "sohbet", baslik: `Süren sohbet: ${acik.kisi}`,
      alt: `${acik.sahne || ETKINLIK_KISA[acik.etkinlik] || ""}${acik.mesaj_sayisi > 0 ? ` · ${sayi(acik.mesaj_sayisi)} mesajın` : ""}`,
      sag: dugme("Devam et", { kucuk: true, ikonSag: "ileri" }), onclick: () => { location.hash = `#/sohbet/${acik.id}`; } })], { sirali: false, etiket: "Süren sohbet" })) : null,
    h("div", { sinif: "sohbet-kurulum" }, yer));
  ciz();
  onizle();
}

// ---------- yazışma ----------
async function yazisma(kok, ctx, dil, id) {
  let sh;
  try { sh = (await al("/api/sohbet", { dil, id })).sohbet; }
  catch (e) {
    if (e.durum === 404 || e.durum === 400) {
      temizle(kok, sayfaBasligi("Sohbet bulunamadı", { alt: "Bu sohbet artık yok ya da başka bir dile ait." }), dugme("Yeni sohbet", { tur: "birincil", onclick: () => { location.hash = "#/sohbet"; } }));
      return;
    }
    throw e;
  }
  if (!ctx.aktif()) return;
  if (sh.bitti) { ozetCiz(kok, sh.ozet, dil, ctx); return; }

  const kontrol = { durdu: false };
  ctx.kapaninca(() => { kontrol.durdu = true; kapatHepsi(); });
  const rtl = dil === "ar";
  const sahneMi = !!sh.sahne;
  const baslikEk = sahneMi ? sh.sahne.ad : ETKINLIK_KISA[sh.etkinlik];

  const akis = h("div", { sinif: "sohbet-akis", role: "log", "aria-live": "polite", "aria-label": "Yazışma" });
  const durumSatiri = h("div", { sinif: "sohbet-durum", role: "status" });
  const alan = h("textarea", { rows: 2, maxlength: "600", id: "sohbet-metin", "aria-label": "Mesajın", placeholder: "Yaz ve gönder", lang: dil, dir: rtl ? "rtl" : null });
  const gonderDugme = dugme("Gönder", { tur: "birincil", tip: "submit", ikon: "gonder" });
  const form = h("form", { sinif: "sohbet-form", autocomplete: "off" }, alan, gonderDugme);
  const mesajlar = new Map(); // no -> {el, duzeltYer, ceviriYer, ceviriler}
  let bekleyen = false;
  let mesgul = false;

  // ---- mesaj çizimi ----
  function duzeltmeCiz(m) {
    const d = mesajlar.get(m.no);
    if (!d) return;
    if (m.duzeltme) {
      temizle(d.duzeltYer,
        h("p", { sinif: "sohbet-duzeltme" },
          h("span", { sinif: "sohbet-duzeltme-ikon", "aria-hidden": "true" }, ikon("kalem")), h("span", { sinif: "gizli" }, "Düzeltme önerisi: "),
          h("span", { sinif: "sohbet-duzeltme-metin" }, h("b", { lang: dil, dir: rtl ? "rtl" : null }, m.duzeltme.duzeltilmis), h("span", { sinif: "sohbet-neden" }, m.duzeltme.neden))));
    } else if (m.duzeltme_durumu === "bekliyor") {
      temizle(d.duzeltYer, h("p", { sinif: "sohbet-duzeltme bekliyor" }, "Düzeltme bakılıyor…"));
    } else if (m.duzeltme_durumu === "hata") {
      temizle(d.duzeltYer, h("p", { sinif: "sohbet-duzeltme bekliyor" }, "Düzeltme alınamadı."));
    } else temizle(d.duzeltYer);
  }

  function mesajCiz(m) {
    const ben = m.rol === "ben";
    const metin = ben
      ? h("p", { sinif: "sohbet-metin", lang: dil, dir: rtl ? "rtl" : null }, m.metin)
      : h("p", { sinif: "sohbet-metin", lang: dil, dir: rtl ? "rtl" : null, role: "group", "aria-label": `${sh.kisi.ad}: kelimeye dokununca anlamı çıkar` },
        kelimelereBol(m.metin).map((p) => (p.k ? h("span", { sinif: "sohbet-kt", role: "button", tabIndex: -1, "aria-haspopup": "dialog" }, p.m) : document.createTextNode(p.m))));
    const duzeltYer = h("div", { sinif: "sohbet-duzelt" });
    const ceviriYer = h("div", { sinif: "sohbet-ceviri" });
    const el = h("div", { sinif: `sohbet-mesaj ${ben ? "ben" : "kisi"}`, veri: { no: m.no } },
      h("span", { sinif: "gizli" }, ben ? "Sen: " : `${sh.kisi.ad}: `), metin, duzeltYer, ceviriYer);
    const ilk = metin.querySelector(".sohbet-kt");
    if (ilk) ilk.tabIndex = 0; // mesaj başına tek Tab durağı (roving tabindex)
    metin.addEventListener("click", (e) => { const kt = e.target.closest(".sohbet-kt"); if (kt && !(window.getSelection && String(window.getSelection()).trim())) kelimeAc(kt, m); });
    metin.addEventListener("keydown", (e) => {
      const kt = e.target.closest && e.target.closest(".sohbet-kt");
      if (!kt || e.altKey || e.ctrlKey || e.metaKey) return;
      const liste = [...metin.querySelectorAll(".sohbet-kt")];
      const i = liste.indexOf(kt);
      let j = null;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); kelimeAc(kt, m); return; }
      const ileri = rtl ? "ArrowLeft" : "ArrowRight";
      const geri = rtl ? "ArrowRight" : "ArrowLeft";
      if (e.key === ileri) j = Math.min(liste.length - 1, i + 1);
      else if (e.key === geri) j = Math.max(0, i - 1);
      else if (e.key === "Home") j = 0;
      else if (e.key === "End") j = liste.length - 1;
      if (j === null) return;
      e.preventDefault();
      liste.forEach((x, n) => { x.tabIndex = n === j ? 0 : -1; });
      liste[j].focus();
    });
    mesajlar.set(m.no, { el, duzeltYer, ceviriYer, ceviriler: new Map(), m });
    akis.append(el);
    duzeltmeCiz(m);
    return el;
  }

  function mesajEkle(m, { kaydir = true } = {}) {
    if (mesajlar.has(m.no)) return;
    const el = mesajCiz(m);
    if (kaydir) el.scrollIntoView({ block: "nearest" });
  }

  function durumYaz(metin, eylem = null) {
    temizle(durumSatiri, metin ? h("span", { sinif: "sohbet-durum-metin" }, metin) : null, eylem);
  }

  function kilit(acik) {
    bekleyen = !acik;
    alan.disabled = !acik;
    gonderDugme.disabled = !acik;
    const a = document.activeElement;
    if (acik && kok.isConnected && !(a && a.closest && a.closest(".acilir"))) alan.focus({ preventScroll: true });
  }

  // ---- iş izleme ----
  async function yaniti_bekle(isId) {
    kilit(false);
    durumYaz(`${sh.kisi.ad} yazıyor…`);
    try {
      const is = await isBekle(isId, null, kontrol);
      if (!is || kontrol.durdu) return;
      if (is.durum === "bitti" && is.sonuc && is.sonuc.mesaj) { mesajEkle(is.sonuc.mesaj); durumYaz(""); kilit(true); return; }
      if (is.durum === "bitti") { durumYaz(""); return; }
      yanitHatasi(is.hata);
    } catch (e) { if (!kontrol.durdu) yanitHatasi(e); }
  }

  function yanitHatasi(e) {
    kilit(false); // yeni mesaj yazmadan önce yanıt gelmeli: yalnız "Tekrar dene" açık
    const ayrinti = typeof e === "string" ? e : (e ? ogrenciHataMetni(e) : "");
    durumYaz(("Yanıt alınamadı. " + ayrinti).trim(),
      tekrarGosterilir(e) ? dugme("Tekrar dene", { kucuk: true, ikon: "yenile", onclick: tekrarDene }) : null);
  }

  async function tekrarDene() {
    try {
      const r = await gonder("/api/sohbet/tekrar", { dil, sohbet_id: id });
      yaniti_bekle(r.is_id);
    } catch (e) { durumYaz(ogrenciHataMetni(e), dugme("Tekrar dene", { tur: "ikincil", onclick: tekrarDene })); }
  }

  async function duzeltmeyiBekle(isId, m) {
    try {
      const is = await isBekle(isId, null, kontrol);
      if (!is || kontrol.durdu) return;
      if (is.durum === "bitti" && is.sonuc) { m.duzeltme = is.sonuc.duzeltme; m.duzeltme_durumu = is.sonuc.duzeltme_durumu; }
      else m.duzeltme_durumu = "hata";
    } catch { m.duzeltme_durumu = "hata"; }
    if (!kontrol.durdu) duzeltmeCiz(m);
  }

  // ---- gönderme ----
  async function mesajGonder() {
    const metin = alan.value.trim();
    if (!metin || mesgul || bekleyen) return;
    mesgul = true;
    gonderDugme.disabled = true;
    let r;
    try { r = await gonder("/api/sohbet/yaz", { dil, sohbet_id: id, metin }); }
    catch (e) {
      mesgul = false;
      gonderDugme.disabled = false;
      durumYaz(ogrenciHataMetni(e));
      return;
    }
    mesgul = false;
    alan.value = "";
    const m = { no: r.mesaj_no, rol: "ben", metin, duzeltme: null, duzeltme_durumu: "bekliyor" };
    mesajEkle(m);
    duzeltmeyiBekle(r.duzelt_is_id, m);
    yaniti_bekle(r.is_id);
  }
  form.addEventListener("submit", (e) => { e.preventDefault(); mesajGonder(); });
  alan.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); mesajGonder(); }
  });

  // ---- çeviri (kartın "Bu cümle" düğmesi) ----
  async function ceviriGoster(m, yuzey) {
    const d = mesajlar.get(m.no);
    if (!d) return;
    const satir = h("p", { sinif: "sohbet-ceviri-satir", role: "status" }, h("span", { sinif: "sohbet-neden" }, "Çevriliyor…"));
    d.ceviriYer.append(satir);
    satir.scrollIntoView({ block: "nearest" });
    try {
      const r = await gonder("/api/sohbet/ceviri", { dil, sohbet_id: id, mesaj_no: m.no, yuzey });
      const s = r.ceviri !== null && r.ceviri !== undefined ? r : (await isBekle(r.is_id, null, kontrol) || {}).sonuc;
      if (kontrol.durdu) return;
      if (!s || !s.ceviri) throw new Error("Çeviri şu an alınamadı.");
      if (d.ceviriler.has(s.cumle)) { satir.remove(); return; }
      d.ceviriler.set(s.cumle, true);
      temizle(satir, h("span", { sinif: "sohbet-neden" }, "Türkçesi: "), s.ceviri);
    } catch (e) {
      if (!kontrol.durdu) temizle(satir, h("span", { sinif: "hata-metin" }, ogrenciHataMetni(e)));
    }
  }

  // ---- kelime kartı ----
  async function isiBekle(isId) {
    return isBekle(isId, null, kontrol);
  }

  function kelimeAc(kt, m) {
    const yuzey = kt.textContent;
    let sira = 0;
    let lemma = yuzey.toLowerCase();
    const pop = acilirAc(kt, { etiket: "Kelime kartı", kapaninca: () => kart.temizle() });
    const canli = () => pop.kok.isConnected;
    const kacis = yuzey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const kalip = new RegExp(`(?<![\\p{L}\\p{M}])${kacis}(?![\\p{L}\\p{M}])`, "iu");
    const cumle = cumlelereBol(m.metin).find((c) => kalip.test(c)) || m.metin;
    const kart = kelimeKarti({ dil, lemma, yuzey, ad: false, kayit: null, oncekiBakis: 0, yazildi: false }, {
      tekrarDene: () => coz(),
      buCumleyeGore: () => coz(),
      cumle: () => { pop.kapat(); ceviriGoster(m, yuzey); },
      yanlis: async () => { const g = await geriAl(); if (g) pop.kapat({ odak: true }); },
      kaydet: async (olay, { anlam: a, lemma: L }) => {
        const o = { olay, lemma: L || lemma, kaynak: "sohbet" };
        if (olay === "ogren") Object.assign(o, { anlam: a, cumle, yuzey });
        if (olay === "sonra") { if (a) o.anlam = a; o.cumle = cumle; }
        await kelimeOlayYaz([o]); // hata olursa bildirim gösterilir ve fırlatır
        pop.kapat({ odak: true });
      },
    });
    temizle(pop.govde, kart.kok);

    function sonuc(r) {
      if (r.lemma) lemma = r.lemma;
      if (r.yazildi) kart.yazildi(true);
      const d = r.durum;
      const k = d && d.durum ? { durum: d.durum, anki_etiket: d.anki_etiket || null, kartlar: d.kartlar } : null;
      kart.kayit(k, { oncekiBakis: (r.kayit && r.kayit.kayitli_mi === false && r.kayit.onceki_bakis) || 0 });
      kart.anlam({ durum: "hazir", sozluk: r.sozluk, yaklasik: false, hedefAnlam: "" });
    }

    async function coz() {
      const n = ++sira;
      kart.anlam({ durum: "yukleniyor" });
      let r;
      try { r = await gonder("/api/sohbet/bak", { dil, sohbet_id: id, mesaj_no: m.no, yuzey }); }
      catch (e) { if (canli() && n === sira) kart.anlam({ durum: "hata", mesaj: ogrenciHataMetni(e) }); return; }
      if (!canli() || n !== sira) return;
      if (r.model_yok) { kart.anlam({ durum: "modelyok" }); return; }
      if (r.sozluk) { sonuc(r); return; }
      if (!r.is_id) { kart.anlam({ durum: "hata" }); return; }
      try {
        const is = await isiBekle(r.is_id);
        if (!is || !canli() || n !== sira) return;
        if (is.durum === "bitti" && is.sonuc) sonuc(is.sonuc);
        else kart.anlam({ durum: "hata", mesaj: is.hata ? ogrenciHataMetni(is.hata) : null });
      } catch (e) { if (canli() && n === sira) kart.anlam({ durum: "hata", mesaj: ogrenciHataMetni(e) }); }
    }
    coz();
  }

  // ---- bitir ----
  async function bitir(dugmeEl) {
    dugmeEl.disabled = true;
    try {
      const r = await gonder("/api/sohbet/bitir", { dil, sohbet_id: id });
      kontrol.durdu = true;
      kapatHepsi();
      ozetCiz(kok, r.ozet, dil, ctx);
      const b = kok.querySelector("h1");
      b.tabIndex = -1;
      b.focus();
    } catch (e) { dugmeEl.disabled = false; durumYaz(ogrenciHataMetni(e)); }
  }
  const bitirDugme = dugme("Sohbeti bitir", { tur: "ucuncul", kucuk: true, onclick: () => bitir(bitirDugme) });

  // ---- ekran ----
  temizle(kok,
    sayfaBasligi(sh.kisi.ad, { alt: baslikEk, eylem: bitirDugme }),
    h("details", { sinif: "sohbet-ayrinti" }, h("summary", null, "Nasıl çalışır"),
      h("p", null, "Kişinin mesajındaki bir kelimeye dokununca Türkçesi çıkar. Kendi mesajlarına en çok bir kısa düzeltme önerisi gelir. Sohbet kartları etkilemez.")),
    sh.yeni_kelimeler && sh.yeni_kelimeler.length
      ? h("p", { sinif: "sohbet-ipucu sohbet-yeniler" }, "Bu sohbette geçecek yeni kelimeler: ", h("span", { lang: dil }, sh.yeni_kelimeler.join(", ")))
      : null,
    akis, durumSatiri, form);
  for (const m of sh.mesajlar) mesajEkle(m, { kaydir: false });

  // Gönderilmemiş taslak varsa ayrılırken sor.
  ctx.ayrilirken(() => (alan.value.trim() ? "Yazdığın mesaj gönderilmedi." : null));

  // Sayfa yenilenince: yanıt hâlâ yazılıyorsa bekle; "bakılıyor" kalan düzeltmeleri yokla.
  if (sh.bekleyen_yanit) yaniti_bekle(sh.bekleyen_yanit);
  else if (sh.mesajlar.length > 0 && sh.mesajlar[sh.mesajlar.length - 1].rol === "ben") yanitHatasi("");
  else if (sh.mesajlar.length === 0) yanitHatasi("Kişi sohbeti açamadı.");
  else kilit(true);
  if (sh.mesajlar.some((m) => m.duzeltme_durumu === "bekliyor")) duzeltmeleriYokla();
  if (sh.mesajlar.length) window.scrollTo(0, document.body.scrollHeight);
  const dokun = ekranBayragi("dokun"); // ekran görüntüsü bayrağı: kişinin mesajındaki kelimenin kartını açar
  if (dokun) {
    const kt = [...akis.querySelectorAll(".sohbet-mesaj.kisi .sohbet-kt")].find((x) => x.textContent.toLowerCase() === dokun.toLowerCase());
    const m = kt && mesajlar.get(Number(kt.closest(".sohbet-mesaj").dataset.no));
    if (kt) { kt.scrollIntoView({ block: "center" }); kelimeAc(kt, m.m); }
  }

  async function duzeltmeleriYokla() {
    for (let n = 0; n < 15 && !kontrol.durdu; n++) {
      await new Promise((r) => setTimeout(r, 2000));
      try {
        const yeni = (await al("/api/sohbet", { dil, id })).sohbet;
        for (const m of yeni.mesajlar) {
          const d = mesajlar.get(m.no);
          if (d && m.rol === "ben" && m.duzeltme_durumu !== "bekliyor") { Object.assign(d.m, { duzeltme: m.duzeltme, duzeltme_durumu: m.duzeltme_durumu }); duzeltmeCiz(d.m); }
          else if (!d) mesajEkle(m, { kaydir: false });
        }
        if (!yeni.mesajlar.some((m) => m.duzeltme_durumu === "bekliyor")) return;
      } catch { return; }
    }
    sureDolunca([...mesajlar.values()].map((d) => d.m));
    for (const d of mesajlar.values()) duzeltmeCiz(d.m);
  }
}

// ---------- bitiş özeti ----------
const KAYIT_DURUMU = { ogren: "yeni", biliyorum: "biliyorsun", sonra: "ogreneceklerde" };

// Tek kelime listesi "Bu sohbetin yeni kelimeleri" (okuma bitişiyle aynı model): hepsi Öğren seçili, öğrenci bildiklerini
// "Biliyorum" yapar ve Kaydet der. Kaydet'e basmadan hiçbir şey yazılmaz; Anki'ye gönderme Kelimeler'dedir.
function kelimeListesi(yer, satirlar, dil, ctx) {
  if (!satirlar.length) { temizle(yer); return; }
  const rtl = dil === "ar";
  let kaydedildi = false;
  const mesaj = h("p", { sinif: "karar-neden soluk", role: "status", "aria-live": "polite" });
  const kaydet = dugme("Kaydet", { onclick: () => kaydetTikla() });
  function guncelle() {
    const k = kaydetDurumu(satirlar, kaydedildi);
    kaydet.disabled = k.pasif;
    kaydet.classList.toggle("birincil", !k.pasif);
    mesaj.textContent = k.not;
  }
  if (ctx) ctx.ayrilirken(() => (kaydedildi ? null : ayrilisMetni(satirlar.length)));

  const satir = (x) => {
    const giris = h("input", { type: "text", value: x.anlam, maxlength: "200", placeholder: "Türkçe anlamı", "aria-label": `${x.lemma} anlamı` });
    const alan = h("div", { sinif: "alan" }, giris, x.oneri ? h("p", { sinif: "soluk kucuk" }, "Önerilen anlam; istersen düzelt.") : null);
    giris.addEventListener("input", () => { x.anlam = giris.value; guncelle(); });
    const goster = () => { alan.hidden = x.secim !== "ogren"; };
    const g = secimGrubu(ADAY_SECENEKLERI.map(([d, e]) => [d, e]), x.secim, (d) => { x.secim = d; goster(); guncelle(); }, { etiket: `${x.lemma} için karar`, ek: "kucuk" });
    goster();
    return h("li", { sinif: "karar" },
      h("div", null, h("b", { lang: dil, dir: rtl ? "rtl" : null }, x.lemma), x.kaynakAd ? h("span", { sinif: "karar-kaynak soluk kucuk" }, x.kaynakAd) : null),
      x.cumle ? h("div", { sinif: "karar-cumle soluk", lang: dil, dir: rtl ? "rtl" : null }, `“${x.cumle}”`) : null, g, alan);
  };

  async function kaydetTikla() {
    kaydet.disabled = true;
    const olaylar = sohbetOlaylari(satirlar);
    const anlamsiz = anlamsizOgrenler(satirlar).map((x) => x.lemma);
    try { await kelimeOlayYaz(olaylar); } catch { guncelle(); return; } // hata bildirimi kelimeOlayYaz'da
    kaydedildi = true;
    temizle(yer, bolum("Bu sohbetin yeni kelimeleri", {},
      h("ul", { sinif: "satir-listesi" }, olaylar.map((o) => h("li", { sinif: "sohbet-ozet-kelime" },
        h("div", { sinif: "sohbet-ozet-baslik" }, h("b", { sinif: "sohbet-lemma", lang: dil, dir: rtl ? "rtl" : null }, o.lemma),
          o.anlam ? h("span", { sinif: "sohbet-neden", lang: "tr" }, ` · ${o.anlam}`) : null),
        h("span", { sinif: "sohbet-ozet-durum" }, "Kaydedildi: ", durumEtiketi(KAYIT_DURUMU[o.olay]))))),
      anlamsiz.length ? h("p", { sinif: "sohbet-ipucu" }, `Anlamı olmadığı için Öğreneceklerinde bekliyor: ${anlamsiz.join(", ")}.`) : null,
      h("p", { sinif: "sohbet-ipucu" }, "Anki'ye kendiliğinden gitmez; Kelimeler'de \"Gönderilmeyenleri Anki'ye gönder\" ile gönderirsin."),
      h("p", null, h("a", { sinif: "eylem-baglanti", href: "#/kelimeler?anki=gonderilmedi" }, "Kelimeler'de gör"))));
  }

  temizle(yer, bolum("Bu sohbetin yeni kelimeleri", {},
    h("p", { sinif: "sohbet-ipucu" }, "Seçtiğin yeni kelimelerden sohbette geçenler ve dokunduğun kelimeler. Hepsi Öğren seçili; bildiklerini 'Biliyorum' yap, sonra Kaydet."),
    h("ul", { sinif: "secenek-not soluk kucuk" }, ADAY_SECENEKLERI.map(([, e, a]) => h("li", null, h("b", null, e), ` · ${a}`))),
    h("ul", { sinif: "duz" }, satirlar.map(satir)),
    mesaj,
    h("div", { sinif: "dugme-satir" }, kaydet)));
  guncelle();
}

function ozetCiz(kok, oz, dil, ctx) {
  const konu = oz.sahne ? `Rol oyunu: ${oz.sahne}` : ETKINLIK_KISA[oz.etkinlik];
  const listeYer = h("div");
  temizle(kok,
    sayfaBasligi("Sohbet bitti", { alt: `${oz.kisi} · ${konu} · ${sayi(oz.mesaj_sayisi)} mesaj yazdın` }),
    h("div", { sinif: "sohbet-ozet" },
      bolum("Düzeltme önerileri", {},
        oz.duzeltme_sayisi > 0
          ? h("div", null,
            h("p", { sinif: "sohbet-ipucu" }, `${sayi(oz.duzeltme_sayisi)} mesajına öneri geldi${oz.duzeltmeler.length < oz.duzeltme_sayisi ? `; ilk ${sayi(oz.duzeltmeler.length)} tanesi:` : ":"}`),
            h("ul", { sinif: "satir-listesi sohbet-ozet-duzeltme" }, oz.duzeltmeler.map((d) => h("li", null,
              h("p", { sinif: "sohbet-yazdigin", lang: dil }, d.yazdigin),
              h("p", { sinif: "sohbet-duzgun", lang: dil }, h("b", null, d.duzeltilmis)),
              h("p", { sinif: "sohbet-neden" }, d.neden)))))
          : h("p", { sinif: "sohbet-ipucu" }, oz.mesaj_sayisi > 0 ? "Bu sohbette düzeltme önerisi gelmedi." : "Bu sohbette mesaj yazmadın.")),
      listeYer,
      h("div", { sinif: "dugme-satir" },
        dugme("Yeni sohbet", { tur: "birincil", onclick: () => { location.hash = "#/sohbet"; } }),
        dugme("Bugün", { tur: "ucuncul", onclick: () => { location.hash = "#/bugun"; } }))));
  kelimeListesi(listeYer, bitisSatirlari(oz), dil, ctx);
}
