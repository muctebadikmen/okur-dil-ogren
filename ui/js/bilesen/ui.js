// Ortak küçük bileşenler ("Kâğıt"): düğme, sayfa başlığı, bölüm, liste satırı, seçim grubu, çip grubu,
// durum kutuları (iskelet, boş, hata), sayı satırı, panel, iş süresi, odak ilerleme çizgisi.
// API ve sınıf adları: .workflow/kagit-temel.md.
import { h } from "../dom.js";
import { sayi, sure } from "../bicim.js";
import { ikon } from "./ikon.js";

const TURLER = ["birincil", "ikincil", "ucuncul", "tehlike"];
const DUGME_TIPLERI = ["button", "submit", "reset"];

// tur: "birincil" | "ikincil" (varsayılan) | "ucuncul" | "tehlike". Ekranda tek birincil olmalı.
// ikon: ikon.js adı (metnin solunda); ikonSag: metnin sağında (ör. "ileri"). kucuk: sıkı düğme (satır içi).
// Geriye uyum: {birincil: true} = tur "birincil"; tur "submit"/"reset"/"button" eski anlamıyla düğme tipidir.
export function dugme(metin, { tur = null, tip = "button", birincil = false, buyuk = false, kucuk = false, ikon: ik = null, ikonSag = null, onclick, ek = "", disabled = false, ...oz } = {}) {
  let t = tur;
  let tipi = tip;
  if (DUGME_TIPLERI.includes(t)) { tipi = t; t = null; }
  const kind = TURLER.includes(t) ? t : (birincil ? "birincil" : "ikincil");
  const sinif = ["dugme", kind === "ikincil" ? "" : kind, buyuk ? "buyuk" : "", kucuk ? "kucuk-dugme" : "", ek].filter(Boolean).join(" ");
  return h("button", { type: tipi, sinif, onclick, disabled, ...oz }, ik ? ikon(ik) : null, metin, ikonSag ? ikon(ikonSag) : null);
}

// Yalnız ikonlu düğme (Kapat, Aa, Daha fazla). etiket ekran okuyucu ve ipucu içindir.
export function ikonDugme(ad, etiket, { onclick, ek = "", ...oz } = {}) {
  return h("button", { type: "button", sinif: `ikon-dugme ${ek}`.trim(), "aria-label": etiket, title: etiket, onclick, ...oz }, ikon(ad));
}

// Sayfa iskeleti: başlık (h1, serif) + isteğe bağlı tek satır alt yazı + sağda isteğe bağlı eylem(ler).
// sayfaBasligi("Kelimeler", { alt: "İngilizce", eylem: dugme(...) })
export function sayfaBasligi(baslik, { alt = null, eylem = null, ust = null } = {}) {
  return h("header", { sinif: "sayfa-bas" },
    h("div", { sinif: "sayfa-bas-metin" },
      ust ? h("p", { sinif: "ust-etiket" }, ust) : null,
      h("h1", null, baslik),
      alt ? h("p", { sinif: "sayfa-alt" }, alt) : null),
    eylem ? h("div", { sinif: "sayfa-bas-eylem" }, eylem) : null);
}

// Bölüm: kutusuz; başlık (h2, serif 20) + isteğe bağlı sağ eylem + içerik. Ayrım boşlukla yapılır.
export function bolum(baslik, { eylem = null, etiket = null, ek = "" } = {}, ...cocuk) {
  return h("section", { sinif: `bolum ${ek}`.trim(), "aria-label": baslik ? null : etiket },
    baslik || eylem ? h("div", { sinif: "bolum-bas" }, baslik ? h("h2", null, baslik) : null, eylem) : null,
    ...cocuk);
}

// Liste satırı: ince çizgiyle ayrılmış satır. href verilirse <a>, onclick verilirse <button>, yoksa <div>.
// listeSatiri({ ikon: "oku", baslik: "The Last Train", alt: "A2 · 6 yeni kelime", sag: durumEtiketi("yeni"), href: "#/oku/..." })
export function listeSatiri({ ikon: ik = null, baslik, alt = null, sag = null, href = null, onclick = null, lang = null, ek = "" }) {
  const ic = [
    ik ? h("span", { sinif: "satir-ikon" }, ikon(ik)) : null,
    h("span", { sinif: "satir-govde" }, h("span", { sinif: "satir-baslik", lang }, baslik), alt ? h("span", { sinif: "satir-alt" }, alt) : null),
    sag ? h("span", { sinif: "satir-sag" }, sag) : null,
  ];
  const sinif = `liste-satir ${href || onclick ? "etkin" : ""} ${ek}`.replace(/\s+/g, " ").trim();
  if (href) return h("a", { sinif, href }, ...ic);
  if (onclick) return h("button", { type: "button", sinif, onclick }, ...ic);
  return h("div", { sinif }, ...ic);
}
// Satırları saran liste; sirali: ilk açılışta 8 öğeye kadar sırayla belirir.
export const satirListesi = (satirlar, { sirali = true, etiket = null } = {}) =>
  h("ul", { sinif: `satir-listesi ${sirali ? "sirali" : ""}`.trim(), "aria-label": etiket }, satirlar.map((s) => h("li", null, s)));

// Tek seçimli grup: gerçek input[type=radio] + label. Ok tuşları ve odak tarayıcıdan gelir.
// secenekler: [[deger, ad], ...]. kap.deger() seçili değeri verir.
let grupNo = 0;
export function secimGrubu(secenekler, deger, degisince, { etiket = "", ek = "" } = {}) {
  const ad = `secim-${++grupNo}`;
  let su = deger;
  const kap = h("div", { sinif: `segment ${ek}`.trim(), role: "radiogroup", "aria-label": etiket || null },
    secenekler.map(([d, metin]) => h("label", { sinif: "segment-oge" },
      h("input", { type: "radio", name: ad, value: String(d), checked: d === su, onchange: () => { su = d; if (degisince) degisince(d); } }),
      h("span", null, metin))));
  kap.deger = () => su;
  return kap;
}

// Çoklu seçimli çipler. secili: Set. max: üst sınır (isteğe bağlı).
export function cipGrubu(secenekler, secili, degisince, { max = Infinity, etiket = "" } = {}) {
  const kap = h("div", { sinif: "cipler", role: "group", "aria-label": etiket || null });
  const ciz = () => {
    kap.replaceChildren(...secenekler.map(([d, ad]) => h("button", {
      type: "button", sinif: "cip cip-dugme" + (secili.has(d) ? " secili" : ""), "aria-pressed": String(secili.has(d)),
      onclick: () => {
        if (secili.has(d)) secili.delete(d);
        else if (secili.size < max) secili.add(d);
        ciz(); if (degisince) degisince(secili);
      },
    }, ad)));
  };
  ciz();
  return kap;
}

// Yükleniyor: düşük kontrastlı, yavaş nabızlı çubuklar; ekran okuyucuya "Yükleniyor". Özel metin verilirse altında görünür.
export function iskelet(satir = 3, etiket = "Yükleniyor") {
  const cubuklar = Array.from({ length: satir }, () => h("span", { sinif: "iskelet-satir", "aria-hidden": "true" }));
  return h("div", { sinif: "iskelet", role: "status", "aria-label": etiket }, ...cubuklar);
}
export const yukleniyor = (m) => (m ? h("div", null, iskelet(3, m), h("p", { sinif: "soluk kucuk", "aria-hidden": "true" }, m)) : iskelet(3));

// Model yoksa ya da girişsiz ise aynı isteği yinelemek işe yaramaz: "Tekrar dene" gösterilmez.
const TEKRARSIZ_KODLAR = ["model_giris", "model_yok"];
const MODEL_YOK_METNI = "Bu adım için bir yapay zeka aracı gerekli: Claude Code (`claude`) ya da Codex (`codex`); bu bilgisayarda bulunamadı. Kurduysan uygulamayı yeniden başlat ya da yolunu OKUR_CLAUDE / OKUR_CODEX ile ver.";

// Öğrenciye gösterilecek hata metni: sunucunun mesajı aynen; model bulunamadıysa ne yapacağı açıkça söylenir.
export function ogrenciHataMetni(e) {
  if (e && e.kod === "model_yok" && !(e.message || e.mesaj)) return MODEL_YOK_METNI;
  if (e && (e.message || e.mesaj)) return e.message || e.mesaj;
  return String(e);
}
export const tekrarGosterilir = (e) => !(e && TEKRARSIZ_KODLAR.includes(e.kod));

// Tek hata biçimi: ne oldu + isteğe bağlı "Tekrar dene". Kutusuz, ikonlu, sakin.
export const hataKutusu = (e, tekrar) => h("div", { sinif: "hata-kutu", role: "alert" },
  h("span", { sinif: "hata-kutu-ikon" }, ikon("uyari")),
  h("div", { sinif: "hata-kutu-govde" },
    h("h2", null, "Bir sorun oldu"), h("p", { sinif: "soluk" }, ogrenciHataMetni(e)),
    tekrar && tekrarGosterilir(e) ? dugme("Tekrar dene", { ikon: "yenile", onclick: tekrar }) : null));

// Boş durum: kısa olgu cümlesi ve (isteğe bağlı) tek eylem. eylem: Node ya da {metin, onclick, tur?, ikon?}.
export function bosDurum(metin, eylem = null, { ikon: ik = null } = {}) {
  const e = eylem && !(eylem instanceof Node) ? dugme(eylem.metin, { onclick: eylem.onclick, tur: eylem.tur || "ikincil", ikon: eylem.ikon || null }) : eylem;
  return h("div", { sinif: "bos-durum" }, ik ? h("span", { sinif: "bos-ikon" }, ikon(ik)) : null, h("p", null, metin), e);
}

export const bosKart = (...c) => h("div", { sinif: "kart" }, ...c);

// Etiket/değer listesi (dl). Telefonda etiket üstte. Sayılar sayi() ile biçimlenir (0 kaybolmaz).
// ek: "yatay" → geniş ekranda sütunlar hâlinde (etiket üstte, değer altta).
export function sayiSatiri(satirlar, { ek = "" } = {}) {
  const goster = (d) => (d === null || d === undefined ? "-" : typeof d === "number" ? sayi(d) : d);
  return h("dl", { sinif: `sayi-satiri ${ek}`.trim() }, satirlar.map(([etiket, deger]) => h("div", null, h("dt", null, etiket), h("dd", null, goster(deger)))));
}

// Bilgi / uyarı / hata paneli. Hata paneli ekran okuyucuya duyurulur.
export function panel(tur, ...cocuk) {
  const t = ["bilgi", "uyari", "hata"].includes(tur) ? tur : "bilgi";
  return h("div", { sinif: `panel ${t === "bilgi" ? "" : t}`.trim(), role: t === "hata" ? "alert" : null }, ...cocuk);
}

// İş süresi: sunucunun gecen_sn değeri, "12 sn". Ekran okuyucu her saniye okumasın.
export function isSuresi(is) {
  return h("span", { sinif: "is-suresi", "aria-live": "off" }, is && is.gecen_sn !== null && is.gecen_sn !== undefined ? sure(is.gecen_sn) : "");
}

// Odak modu (ölçüm, temel, yoklama) üstündeki ince ilerleme çizgisi. oran 0-1; null gizler.
// Oran ekranın kendi sayacından gelir (ör. soru 7/20); uydurulmaz.
export function odakIlerleme(oran) {
  const c = document.getElementById("odak-ilerleme");
  if (!c) return;
  const gizli = oran === null || oran === undefined || Number.isNaN(Number(oran));
  c.hidden = gizli;
  if (!gizli) c.style.setProperty("--oran", String(Math.max(0, Math.min(1, Number(oran)))));
}
