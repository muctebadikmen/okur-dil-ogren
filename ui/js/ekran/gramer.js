// Gramer: kural listesi (#/gramer) ve tek kural (#/gramer/<id>).
// Bir kural ya "öğrenilmedi" ya "öğrendim"dir. Öğrendim: kısa testi geçmek ya da "Bunu zaten biliyorum". Zamanlama ve sayaç yok.
// Sıradaki kural, seviyedeki öğrenilmemiş ilk kuraldır (sunucu söyler); her kural her zaman açılabilir.
// Açıklama ve sorular sabit veriden gelir; metin textContent ile basılır (HTML yorumlanmaz). Sayılar sunucudan gelir.
import { h, temizle } from "../dom.js";
import { al, gonder } from "../api.js";
import { durum } from "../durum.js";
import { sayi } from "../bicim.js";
import { dugme, secimGrubu, iskelet, hataKutusu, bosDurum, panel, sayfaBasligi, bolum, listeSatiri, satirListesi, odakIlerleme } from "../bilesen/ui.js";
import { ikon } from "../bilesen/ikon.js";
import { asistanBaglami } from "../bilesen/asistan.js";

// ---------- küçük saf işlevler (testli) ----------

// Sayıdan sonra gelen iyelik eki (4'ü, 14'ü, 56'sı) ve belirtme hâli (14'ünü). Yalnız 0-99 için okunuşa göre.
const BIRLER = { 0: "ı", 1: "i", 2: "si", 3: "ü", 4: "ü", 5: "i", 6: "sı", 7: "si", 8: "i", 9: "u" };
const ONLAR = { 1: "u", 2: "si", 3: "u", 4: "ı", 5: "si", 6: "ı", 7: "i", 8: "i", 9: "ı" };
export function sayiEki(n, belirtme = false) {
  const k = Math.max(0, Math.trunc(Number(n) || 0)) % 100;
  const ek = k === 0 ? BIRLER[0] : k % 10 ? BIRLER[k % 10] : ONLAR[k / 10];
  return `'${ek}${belirtme ? `n${ek.slice(-1)}` : ""}`;
}
export function ilerlemeMetni(s) {
  if (!s.ogrendim) return `${sayi(s.toplam)} kuralın hiçbirini henüz öğrenmedin`;
  return `${sayi(s.toplam)} kuraldan ${sayi(s.ogrendim)}${sayiEki(s.ogrendim, true)} öğrendin`;
}
export const sonucMetni = (r) => `${sayi(r.toplam)} sorudan ${sayi(r.dogru)}${sayiEki(r.dogru)} doğru`;

// **kalın** işaretini parçalara ayırır; başka hiçbir biçim yorumlanmaz.
function satirParcalari(metin) {
  const out = [];
  String(metin).split(/\*\*(.+?)\*\*/g).forEach((m, i) => { if (m) out.push({ m, kalin: i % 2 === 1 }); });
  return out;
}
// Açıklama metni -> [{tip:"p", parcalar}, {tip:"liste", ogeler:[parcalar]}]. Boş satır paragrafı böler; "- " ile başlayan ardışık satırlar liste olur.
export function aciklamaBloklari(metin) {
  const bloklar = [];
  let liste = null, par = [];
  const parBitir = () => { if (par.length) bloklar.push({ tip: "p", parcalar: satirParcalari(par.join(" ")) }); par = []; };
  const listeBitir = () => { if (liste) bloklar.push({ tip: "liste", ogeler: liste }); liste = null; };
  for (const satir of String(metin || "").split("\n")) {
    if (!satir.trim()) { parBitir(); listeBitir(); continue; }
    if (satir.startsWith("- ")) { parBitir(); (liste ||= []).push(satirParcalari(satir.slice(2))); continue; }
    listeBitir(); par.push(satir.trim());
  }
  parBitir(); listeBitir();
  return bloklar;
}
const parcaDugumu = (parcalar) => parcalar.map((p) => (p.kalin ? h("strong", null, p.m) : p.m));

// Test gönderimi: secimler {soru_id: sıra | "emin_degil"}; cevapsız ve "Emin değilim" -> null.
export function testGovdesi(dil, kuralId, sorular, secimler) {
  return {
    dil, kural_id: kuralId, olay: "test",
    cevaplar: sorular.map((s) => ({ soru_id: s.id, secim: Number.isInteger(secimler[s.id]) ? secimler[s.id] : null })),
  };
}

const soruMetni = (s) => (s.cumle ? s.cumle : "Hangisi doğru?");

// Seviye başlığındaki sayı: araç çıktısındaki `durum` alanlarından sayılır (yeni hesap katmanı değil, liste sayımı).
export function seviyeSayilari(kurallar) {
  const m = new Map();
  for (const k of kurallar || []) {
    if (!m.has(k.seviye)) m.set(k.seviye, { seviye: k.seviye, ogrendim: 0, toplam: 0 });
    const s = m.get(k.seviye);
    s.toplam += 1;
    if (k.durum === "ogrendim") s.ogrendim += 1;
  }
  return [...m.values()];
}
export const seviyeSayiMetni = (s) => `${sayi(s.toplam)} kuraldan ${sayi(s.ogrendim)}${sayiEki(s.ogrendim)}`;

// Listedeki satır: solda durum işareti (dolu onay = Öğrendim, boş daire = Öğrenilmedi; metni ekran okuyucu için de yazılır),
// sıradaki kural "Sıradaki" etiketiyle.
export function satirDurumu(k, siradakiId) {
  const ogrendim = k.durum === "ogrendim";
  return { isaret: ogrendim ? "dolu" : "bos", metin: ogrendim ? "Öğrendim" : "Öğrenilmedi", siradaki: !!siradakiId && k.id === siradakiId };
}

// Hikâye yalnız öğrenilmiş kuralı pekiştirir: "Bu kuralla bir hikâye oku" yalnız Öğrendim'de görünür.
export const hikayeDugmesiVar = (k) => !!k && k.durum === "ogrendim";
const hikayeHref = (id) => `#/hikaye/yeni?gramer=${encodeURIComponent(id)}`;

// Test sonucu düğmeleri: geçtiyse birincil adım bu kuralla hikâye; geçmediyse kuralı yeniden oku / testi yeniden çöz.
export function sonucEylemleri(r, id) {
  return r.gecti
    ? [{ metin: "Bu kuralla bir hikâye oku", href: hikayeHref(id), tur: "birincil" }, { metin: "Gramer'e dön", href: "#/gramer", tur: "ucuncul" }]
    : [{ metin: "Kuralı yeniden oku", tur: "birincil", eylem: "oku" }, { metin: "Testi tekrar çöz", tur: "ikincil", eylem: "test" }];
}

// Daireye dokunma: boş daire -> "Öğrendim" (olay biliyorum), dolu onay -> "Öğrenilmedi" (olay geri_al). Yeni durum ya da kayıt yok.
export function dokunmaEylemi(k) {
  const ogrendim = k.durum === "ogrendim";
  return { olay: ogrendim ? "geri_al" : "biliyorum", basili: ogrendim, etiket: `${k.ad}: ${ogrendim ? "öğrenilmedi" : "öğrendim"} olarak işaretle` };
}
const isaret = (d) => h("span", { sinif: `gramer-isaret ${d.isaret}`, "aria-hidden": "true" }, d.isaret === "dolu" ? ikon("tamam") : null);
// Satır: kapsayıcı div; solda gerçek düğme (daire), yanında kural sayfasını açan bağlantı (<a> içinde <button> olmaz).
function kuralSatiri(k, siradakiId, dokun) {
  const d = satirDurumu(k, siradakiId);
  const e = dokunmaEylemi(k);
  return h("div", { sinif: `liste-satir gramer-satir${d.siradaki ? " siradaki-kural" : ""}` },
    h("button", { type: "button", sinif: "gramer-isaret-dugme", "aria-pressed": String(e.basili), "aria-label": e.etiket, veri: { kural: k.id }, onclick: () => dokun(k) }, isaret(d)),
    h("a", { sinif: "gramer-satir-bag", href: `#/gramer/${k.id}` },
      h("span", { sinif: "satir-govde" },
        h("span", { sinif: "satir-baslik" }, k.ad, h("span", { sinif: "gizli" }, `, ${d.metin}`)),
        k.kalip ? h("span", { sinif: "satir-alt" }, k.kalip) : null),
      d.siradaki ? h("span", { sinif: "satir-sag" }, h("span", { sinif: "etiket gramer-sirada-etiket" }, "Sıradaki")) : null));
}

const cip = () => h("span", { sinif: "etiket gramer-cip" }, ikon("tamam"), "Öğrendim");

// ---------- liste ----------

let dokunuyor = false; // bir istek sürerken ikinci dokunuş yok sayılır

async function liste(kok, ctx) {
  const r = await al("/api/gramer", { dil: durum.dil });
  if (!ctx.aktif()) return;
  ciz(kok, ctx, r);
}

function ciz(kok, ctx, r, { acik = null, hata = null } = {}) {
  if (!r.destek) {
    temizle(kok, sayfaBasligi("Gramer"), bosDurum("Korece için gramer bölümü sonra gelecek.", h("a", { href: "#/bugun", sinif: "dugme bag-dugme" }, "Bugün'e dön")));
    return;
  }
  const seviyeMetni = r.seviye ? `Gramer seviyen: ${r.seviye}` : "Seviye ölçülmedi; A1'den başlıyor";
  const sd = r.siradaki;
  const siradaki = sd
    ? h("section", { sinif: "kart gramer-siradaki", "aria-labelledby": "gramer-sirada" },
      h("p", { sinif: "ust-etiket", id: "gramer-sirada" }, "Sıradaki kural"),
      h("h2", null, sd.ad),
      h("p", { sinif: "gramer-kalip" }, sd.kalip),
      h("div", { sinif: "dugme-satir" }, h("a", { href: `#/gramer/${sd.id}`, sinif: "dugme birincil bag-dugme" }, "Öğren")))
    : h("p", { sinif: "soluk" }, "Öğrenilmemiş kural kalmadı.");
  const sid = sd ? sd.id : null;
  const hataYeri = h("div", { "aria-live": "polite", sinif: "gramer-dokun-hata" });
  if (hata) temizle(hataYeri, panel("hata", hata));
  const dokun = async (k) => {
    if (dokunuyor) return;
    dokunuyor = true;
    kok.querySelectorAll(".gramer-isaret-dugme").forEach((b) => { b.disabled = true; });
    const olay = dokunmaEylemi(k).olay;
    // açık seviyeler ve kaydırma konumu yeniden çizimde korunur
    const acikSev = [...kok.querySelectorAll("details.gramer-seviye")].filter((d) => d.open).map((d) => d.dataset.seviye);
    const y = window.scrollY;
    try {
      await gonder("/api/gramer/olay", { dil: durum.dil, kural_id: k.id, olay });
      const yeni = await al("/api/gramer", { dil: durum.dil });
      if (!ctx.aktif()) return;
      ciz(kok, ctx, yeni, { acik: acikSev });
    } catch (e) {
      if (ctx.aktif()) ciz(kok, ctx, r, { acik: acikSev, hata: e.message });
    } finally { dokunuyor = false; }
    if (!ctx.aktif()) return;
    window.scrollTo(0, y);
    const b = kok.querySelector(`.gramer-isaret-dugme[data-kural="${CSS.escape(k.id)}"]`);
    if (b) b.focus({ preventScroll: true });
  };
  const gruplar = seviyeSayilari(r.kurallar).map((s) => h("details", { sinif: "gramer-seviye", veri: { seviye: s.seviye }, open: acik ? acik.includes(s.seviye) : s.seviye === r.calisma_seviyesi },
    h("summary", null, h("span", { sinif: "gramer-seviye-ad" }, s.seviye), h("span", { sinif: "gramer-seviye-sayi" }, seviyeSayiMetni(s)),
      s.seviye === r.calisma_seviyesi ? h("span", { sinif: "soluk" }, "senin seviyen") : null),
    satirListesi(r.kurallar.filter((k) => k.seviye === s.seviye).map((k) => kuralSatiri(k, sid, dokun)), { sirali: false, etiket: `${s.seviye} kuralları` })));
  temizle(kok,
    sayfaBasligi("Gramer", { alt: seviyeMetni }),
    h("p", { sinif: "gramer-ilerleme" }, ilerlemeMetni(r.sayilar)),
    siradaki,
    bolum("Kurallar", {}, h("p", { sinif: "soluk gramer-ipucu" }, "Bildiğin kuralı daireye dokunarak işaretleyebilirsin."), hataYeri, ...gruplar));
}

// ---------- tek kural ----------

async function kuralEkrani(kok, ctx, id) {
  let k;
  try { k = await al("/api/gramer/kural", { dil: durum.dil, id }); }
  catch (e) { if (ctx.aktif()) temizle(kok, sayfaBasligi("Gramer"), e.durum === 400 ? bosDurum("Bu kural bulunamadı.", h("a", { href: "#/gramer", sinif: "dugme bag-dugme" }, "Gramer'e dön")) : hataKutusu(e, () => kuralEkrani(kok, ctx, id))); return; }
  if (!ctx.aktif()) return;
  asistanBaglami({ kural_id: k.id }); // "Sor": bu kural
  const govde = h("div", { sinif: "gramer-govde" });
  // "(-er" gibi eklerde tire satır sonunda kalmasın: başlıkta bölünmez tire (U+2011)
  const baslik = () => sayfaBasligi(k.ad.replace(/\(-/g, "(\u2011"), {
    ust: `${k.seviye} · ${k.ad_hedef}`,
    eylem: h("div", { sinif: "sor-yeri", veri: { sor: "gramer" } }), // boş yuva (G-B testi ister); "Sor" düğmesi kabukta, bu yuva kullanılmaz
  });
  const geri = h("a", { href: "#/gramer", sinif: "geri" }, ikon("geri"), "Gramer");
  const goster = (...c) => { temizle(govde, ...c); window.scrollTo(0, 0); };

  // --- kuralı oku ---
  const oku = (not = null) => {
    odakIlerleme(null);
    const ogrendim = k.durum === "ogrendim";
    const hata = h("div", { "aria-live": "polite" });
    const isaret = async (olay) => {
      hata.replaceChildren();
      try {
        const r = await gonder("/api/gramer/olay", { dil: durum.dil, kural_id: k.id, olay });
        k.durum = r.durum; k.kaynak = r.kaynak;
        oku(olay === "biliyorum" ? "Bu kural öğrendiklerine eklendi." : "Kural öğrenilmedi olarak işaretlendi.");
      } catch (e) { temizle(hata, panel("hata", e.message)); }
    };
    goster(
      h("div", { sinif: "gramer-durum" },
        ogrendim ? cip() : h("span", { sinif: "soluk" }, "Henüz öğrenilmedi"),
        ogrendim ? h("span", { sinif: "soluk" }, k.kaynak === "test" ? "Testi geçtin." : "Biliyorum dedin.") : null),
      not ? h("p", { sinif: "gramer-not", role: "status" }, not) : null,
      h("p", { sinif: "gramer-kalip" }, k.kalip),
      h("p", { sinif: "gramer-ozet" }, k.ozet),
      bolum("Açıklama", { ek: "gramer-aciklama" }, ...aciklamaBloklari(k.aciklama).map((b) => (b.tip === "liste"
        ? h("ul", null, b.ogeler.map((o) => h("li", null, ...parcaDugumu(o))))
        : h("p", null, ...parcaDugumu(b.parcalar))))),
      k.ornekler && k.ornekler.length ? bolum("Örnekler", {}, satirListesi(k.ornekler.map((o) => listeSatiri({ baslik: o.t, alt: o.tr, lang: durum.dil })), { sirali: false, etiket: "Örnekler" })) : null,
      k.fark ? bolum("Türkçeyle farkı", { ek: "gramer-fark" },
        h("p", null, k.fark.tr), h("p", null, k.fark.hedef),
        k.fark.yanlis ? h("p", { sinif: "gramer-yanlis", lang: durum.dil }, h("span", { sinif: "gramer-etiket" }, "Yanlış"), k.fark.yanlis) : null,
        k.fark.dogru ? h("p", { sinif: "gramer-dogru", lang: durum.dil }, h("span", { sinif: "gramer-etiket" }, "Doğru"), k.fark.dogru) : null) : null,
      hata,
      h("div", { sinif: "dugme-satir gramer-eylem" },
        dugme(`Kısa test (${sayi(k.sorular.length)} soru)`, { tur: "birincil", onclick: () => test() }),
        ogrendim
          ? dugme("Öğrenilmedi olarak işaretle", { tur: "ikincil", onclick: () => isaret("geri_al") })
          : dugme("Bunu zaten biliyorum", { tur: "ikincil", onclick: () => isaret("biliyorum") }),
        hikayeDugmesiVar(k) ? h("a", { href: hikayeHref(k.id), sinif: "dugme ucuncul bag-dugme" }, "Bu kuralla bir hikâye oku") : null));
  };

  // --- kısa test: soru soru, tek gönderim ---
  const test = () => {
    const secimler = {};
    const n = k.sorular.length;
    const soru = (i) => {
      const s = k.sorular[i];
      odakIlerleme(i / n);
      let secili = null;
      const sonraki = () => { if (i + 1 < n) soru(i + 1); else gonderTest(); };
      const ilerle = dugme(i + 1 < n ? "Sonraki" : "Bitir", { tur: "birincil", disabled: true, onclick: () => { secimler[s.id] = secili; sonraki(); } });
      const grup = secimGrubu(s.secenekler.map((m, j) => [j, m]), null, (d) => { secili = d; ilerle.disabled = false; },
        { etiket: soruMetni(s), ek: "dikey soru-secenek" });
      const baslikEl = h("h2", { sinif: "gramer-soru", lang: s.cumle ? durum.dil : null, tabindex: "-1" }, soruMetni(s));
      goster(h("section", { sinif: "soru gramer-test" },
        h("p", { sinif: "soru-sayac" }, `Soru ${sayi(i + 1)} / ${sayi(n)}`),
        baslikEl, grup,
        h("div", { sinif: "dugme-satir" }, ilerle, dugme("Emin değilim", { tur: "ucuncul", onclick: () => { secimler[s.id] = "emin_degil"; sonraki(); } }))));
      baslikEl.focus({ preventScroll: true });
    };
    const gonderTest = async () => {
      odakIlerleme(1);
      goster(iskelet(2, "Cevapların gönderiliyor"));
      let r;
      try { r = await gonder("/api/gramer/olay", testGovdesi(durum.dil, k.id, k.sorular, secimler)); }
      catch (e) { goster(hataKutusu(e, gonderTest), h("div", { sinif: "dugme-satir" }, dugme("Kurala dön", { tur: "ucuncul", onclick: () => oku() }))); return; }
      if (k.durum !== "ogrendim" && r.durum === "ogrendim") k.kaynak = "test";
      k.durum = r.durum;
      sonuc(r);
    };
    soru(0);
  };

  const sonuc = (r) => {
    odakIlerleme(null);
    const sat = r.sorular.map((x) => {
      const s = k.sorular.find((q) => q.id === x.soru_id);
      const cevap = x.secim === null || x.secim === undefined ? "Emin değildin" : `Cevabın: ${s.secenekler[x.secim]}`;
      return h("li", { sinif: `gramer-sonuc-soru ${x.dogru_mu ? "dogru" : "yanlis"}` },
        h("p", { sinif: "gramer-sonuc-soru-metin", lang: s.cumle ? durum.dil : null }, soruMetni(s)),
        h("p", { sinif: "gramer-sonuc-dogrusu", lang: durum.dil }, ikon(x.dogru_mu ? "tamam" : "bilgi"), `Doğrusu: ${x.dogrusu}`),
        x.dogru_mu ? null : h("p", { sinif: "soluk kucuk", lang: x.secim === null ? null : durum.dil }, cevap));
    });
    goster(
      h("h2", { sinif: "gramer-sonuc-baslik", tabindex: "-1" }, sonucMetni(r)),
      h("p", { role: "status" }, r.gecti ? "Bu kural öğrendiklerine eklendi." : "İstersen kuralı yeniden oku ve testi tekrar çöz."),
      h("ul", { sinif: "gramer-sonuc" }, sat),
      h("div", { sinif: "dugme-satir gramer-eylem" }, sonucEylemleri(r, k.id).map((e) => (e.href
        ? h("a", { href: e.href, sinif: `dugme ${e.tur} bag-dugme` }, e.metin)
        : dugme(e.metin, { tur: e.tur, onclick: () => (e.eylem === "oku" ? oku() : test()) })))));
    const b = govde.querySelector(".gramer-sonuc-baslik"); if (b) b.focus({ preventScroll: true });
  };

  temizle(kok, geri, baslik(), govde);
  oku();
}

export default async function gramer(kok, ctx) {
  try {
    if (ctx.arg) await kuralEkrani(kok, ctx, ctx.arg);
    else await liste(kok, ctx);
  } catch (e) {
    if (ctx.aktif()) temizle(kok, sayfaBasligi("Gramer"), hataKutusu(e, () => gramer(kok, ctx)));
  }
}
