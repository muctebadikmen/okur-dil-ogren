// Okuma ekranı: tek sütun metin; kelimeye dokun → kart (Türkçe anlam her zaman), cümleye uzun bas / ⋯ → cümle yardımı.
// Okurken hedef kelimeler işaretlenmez. Metindeki işaretler: Anki'de (düz alt çizgi), Anki'ye gönderilmedi (kesik alt çizgi),
// Öğreneceklerde (hafif zemin), kayıtsız bakış (noktalı); "Anlamadım" cümlesi dalgalı çizgi. Klavye: oklarla gez, Enter ile aç.
import { h, temizle, bekle } from "../dom.js";
import { al, gonder, isBekle, isBittiMi, okumaBasla } from "../api.js";
import { durum, profilDilleri } from "../durum.js";
import { sayi, TUR_AD } from "../bicim.js";
import { dugme, secimGrubu, ikonDugme, ogrenciHataMetni, tekrarGosterilir } from "../bilesen/ui.js";
import { ikon } from "../bilesen/ikon.js";
import { ekranBayragi, kelimeBul } from "../mock/bayrak.js";
import { acilirAc, kapatHepsi } from "../bilesen/popover.js";
import { asistanBaglami, okumaAsistani } from "../bilesen/asistan.js";
import { kelimeOlayYaz, geriAl, ankideLemmalar } from "../bilesen/is.js";
import { kelimeKarti } from "../bilesen/kelime-karti.js";
import { ankiGonderDugmesi } from "../bilesen/anki-gonder.js";
import { sozlukOnbellegi, kelimeGezin } from "../bilesen/sozluk.js";
import { temaOku, temaDevir } from "../tema.js";

// ---------- "Aa" okuma ayarı (yalnız bu tarayıcıda) ----------
const AYAR_ANAHTARI = "okur.okuma";
const AYAR_VARSAYILAN = { boyut: null, satir: null, genislik: null, isaret: true };
function ayarOku() {
  try { const a = JSON.parse(localStorage.getItem(AYAR_ANAHTARI) || "{}"); return { ...AYAR_VARSAYILAN, ...(a && typeof a === "object" ? a : {}) }; }
  catch { return { ...AYAR_VARSAYILAN }; }
}
function ayarYaz(a) { try { localStorage.setItem(AYAR_ANAHTARI, JSON.stringify(a)); } catch { /* özel pencere */ } }
function ayarUygula(a) {
  const d = document.body.dataset;
  const koy = (ad, v) => { if (v) d[ad] = v; else delete d[ad]; };
  koy("okumaBoyut", ["kucuk", "orta", "buyuk"].includes(a.boyut) ? a.boyut : null);
  koy("okumaSatir", ["siki", "rahat"].includes(a.satir) ? a.satir : null);
  koy("okumaGenislik", ["dar", "orta", "genis"].includes(a.genislik) ? a.genislik : null);
  koy("okumaIsaret", a.isaret === false ? "kapali" : null);
}
const TEMA_AD = { sistem: "Sistem", acik: "Açık", koyu: "Koyu" };

// kayıt durumundan metindeki işaret
function isaretTuru(k, hedefMi) {
  if (!k || !k.durum || k.durum === "biliyorsun" || k.durum === "askida") return null;
  if (k.durum === "ogreneceklerde") return hedefMi ? null : "ogreneceklerde"; // hedef kelimeler okurken işaretsiz
  if (k.anki_etiket === "gonderilmedi") return "gonderilmedi";
  if (k.anki_etiket === "ankide") return "ankide";
  return null;
}
// ---------- hikâye dili: adresteki kimliğin önekinden (dil değişse de başka dilin hikâyesi açılır) ----------
export function hikayeDili(id) {
  const m = /^([a-z]{2})-\d{8}-\d{6}$/.exec(String(id || ""));
  return m ? m[1] : null;
}
// Etkin dili hikâyenin diline getirir (başlıktaki dil seçici de güncellenir). Profilde yoksa {hata}.
export function etkinDil(id) {
  const hd = hikayeDili(id);
  if (!hd) return { hata: "Geçersiz hikâye numarası." };
  const diller = profilDilleri();
  if (diller.length && !diller.includes(hd)) return { hata: "Bu hikâye profilinde olmayan bir dile ait. Dili ayarlardan ekleyebilirsin." };
  if (durum.dil !== hd) {
    durum.dil = hd;
    if (durum.kanca && durum.kanca.yenile) Promise.resolve(durum.kanca.yenile()).catch(() => {});
  }
  return hd;
}

// ---------- ilk 3 okumada kapatılabilir ipucu (yalnız bu tarayıcıda) ----------
export const IPUCU_METNI = "Bilmediğin kelimeye dokun; cümleye uzun basarsan yardım gelir.";
const IPUCU_ANAHTARI = "okur.okuma.ipucu";
const IPUCU_OKUMA_SAYISI = 3;
function ipucuOku(depo) {
  try { const a = JSON.parse(depo.getItem(IPUCU_ANAHTARI) || "{}"); return a && typeof a === "object" ? a : {}; } catch { return {}; }
}
function ipucuYaz(depo, a) { try { depo.setItem(IPUCU_ANAHTARI, JSON.stringify(a)); } catch { /* özel pencere */ } }
// Her açılış sayılır; ilk 3 açılışta ve kapatılmadıysa true.
export function ipucuAc(depo) {
  const a = ipucuOku(depo);
  const sayi_ = (Number(a.acilis) || 0) + 1;
  ipucuYaz(depo, { ...a, acilis: sayi_ });
  return sayi_ <= IPUCU_OKUMA_SAYISI && !a.kapali;
}
const bosDepo = { getItem: () => null, setItem: () => {} };
const depoAl = () => { try { return window.localStorage || bosDepo; } catch { return bosDepo; } };
export function ipucuKapat(depo) { ipucuYaz(depo, { ...ipucuOku(depo), kapali: true }); }

// cümle yardımı sekmeleri; "ipucu" yalnız bilinmeyen kelimeleri gösterir, tam çeviri ayrı düğme
export const SEKMELER = [["cevir", "İpucu"], ["sade", "Daha sade"], ["cozumle", "Çözümle"]];

const KAYIT_DURUMU = { ogren: "yeni", biliyorum: "biliyorsun", sonra: "ogreneceklerde" };

export default async function okuma(kok, ctx) {
  const id = ctx.arg;
  const dilSonuc = etkinDil(id);
  if (typeof dilSonuc !== "string") { temizle(kok, h("div", { sinif: "bos-durum" }, h("h1", null, "Hikâye bulunamadı"), h("p", null, dilSonuc.hata), h("a", { href: "#/hikayeler" }, "Hikâyeler"))); return; }
  const kontrol = { durdu: false };
  const zamanlar = [];
  const dil = dilSonuc;
  const sozluk = sozlukOnbellegi(id);
  // okuma ve sözlük anlamları birlikte istenir; sözlük hatası okumayı engellemez (anlam dokunuşta istenir)
  const [veri, sz] = await Promise.all([al("/api/okuma", { dil, id }), al("/api/okuma/sozluk", { dil, id }).catch(() => null)]);
  if (!ctx.aktif()) return;
  okumaBasla(id); // okuma süresi bu açılıştan ölçülür (H34)
  if (sz && sz.sozluk) sozluk.doldur(sz.sozluk);
  const hik = veri.hikaye;
  asistanBaglami({ hikaye_id: id }); // "Sor": bu hikâye; cümle seçilince cümle de eklenir
  const bakilan = new Set((veri.oturum && veri.oturum.bakilanlar) || []);
  const anlamadim = new Set((veri.oturum && veri.oturum.anlamadim) || []);
  let kayitlilar = new Map(Object.entries(veri.kayitlilar || {}));
  const hedefSet = new Set((hik.hedef_kelimeler || []).map((x) => String(x).toLowerCase()));
  const hedefAnlam = Object.fromEntries(Object.entries(hik.hedef_anlamlar || {}).map(([k, v]) => [k.toLowerCase(), v]));
  const hedefDil = hik.dil || dil;
  const rtl = hedefDil === "ar";
  const cumleler = new Map();
  const cumleSirasi = new Map();
  for (const p of hik.paragraflar) for (const c of p) { cumleler.set(c.id, c); cumleSirasi.set(c.id, cumleSirasi.size); }

  const ayar = ayarOku();
  ayarUygula(ayar);

  // ---------- metin ----------
  const parcaEl = (c, p) => p.k
    ? h("span", { sinif: "kt", role: "button", tabIndex: -1, "aria-haspopup": "dialog",
      veri: { no: p.no, lemma: String(p.lemma || p.m).toLowerCase(), cumle: c.id, hedef: hedefSet.has(String(p.lemma || p.m).toLowerCase()) ? "1" : null, ad: p.ad ? "1" : null } }, p.m)
    : document.createTextNode(p.m);
  const cumleEl = (c) => h("span", { sinif: "cumle", veri: { id: c.id } },
    c.parcalar.map((p) => parcaEl(c, p)),
    h("button", { type: "button", sinif: "cumle-menu", tabIndex: -1, "aria-label": `Cümle yardımı: ${c.metin.slice(0, 40)}`, title: "Cümle yardımı" }, "⋯"));
  const makale = h("article", { sinif: "metin", lang: hedefDil, dir: rtl ? "rtl" : null, role: "group", "aria-label": "Metin", "aria-describedby": "klavye-ipucu" },
    hik.paragraflar.map((p) => h("p", null, p.map((c, i) => [i ? " " : null, cumleEl(c)]))));
  const kts = [...makale.querySelectorAll(".kt")];
  const ktSira = new Map(kts.map((e, i) => [e, i]));
  const kelimeCumle = kts.map((e) => cumleSirasi.get(e.dataset.cumle));
  if (kts.length) kts[0].tabIndex = 0; // makaleye tek Tab durağı (roving tabindex)

  const ktBul = (cumleId, no) => makale.querySelector(`.kt[data-cumle="${cumleId}"][data-no="${no}"]`);
  const isaretleriGuncelle = () => {
    for (const e of kts) {
      const L = e.dataset.lemma;
      const t = isaretTuru(kayitlilar.get(L), e.dataset.hedef === "1");
      if (t) e.dataset.kayit = t; else delete e.dataset.kayit;
      e.classList.toggle("bakildi", bakilan.has(L));
    }
    makale.querySelectorAll(".cumle").forEach((e) => e.classList.toggle("anlamadim", anlamadim.has(e.dataset.id)));
  };
  isaretleriGuncelle();

  let ankiDugme = null; // Gönderilmeyenleri Anki'ye gönder (N): yalnız N > 0 iken görünür
  async function kayitlariTazele() { // sunucudaki gerçek durumla yeniden eşle (geri alma, Anki sonucu sonrası)
    if (ankiDugme) ankiDugme.yenile();
    try {
      const v = await al("/api/okuma", { dil, id });
      if (kontrol.durdu) return;
      kayitlilar = new Map(Object.entries(v.kayitlilar || {}));
      isaretleriGuncelle();
    } catch { /* işaretler bir sonraki açılışta düzelir */ }
  }

  // ---------- kelime kartı ----------
  async function isiBekle(isId) { // dokunuş işi kısa sürer: sık yokla
    for (let n = 0; ; n++) {
      if (kontrol.durdu) return null;
      const is = await al(`/api/is/${isId}`);
      if (isBittiMi(is)) return is;
      await bekle(n < 25 ? 400 : 1000);
    }
  }

  function kelimeAc(kt) {
    const cid = kt.dataset.cumle;
    asistanBaglami({ cumle_id: cid });
    const lemma = kt.dataset.lemma;
    const no = Number(kt.dataset.no);
    const yuzey = kt.textContent;
    const cumle = (cumleler.get(cid) || {}).metin || "";
    const ad = kt.dataset.ad === "1";
    const hedefMi = kt.dataset.hedef === "1";
    const hedefAn = hedefMi ? hedefAnlam[lemma] || "" : "";
    const yerel = ad ? null : sozluk.ara(cid, lemma);
    let sira = 0;

    makale.querySelectorAll(".kt.acik").forEach((x) => x.classList.remove("acik"));
    kt.classList.add("acik"); // dokunulan kelime: hafif yıkama (120 ms)
    const pop = acilirAc(kt, { etiket: "Kelime kartı", yan: true, kapaninca: () => { kart.temizle(); kt.classList.remove("acik"); } });
    const canli = () => pop.kok.isConnected;
    const kart = kelimeKarti({ dil: hedefDil, lemma, yuzey, ad, kayit: kayitlilar.get(lemma) || null, oncekiBakis: 0, yazildi: false }, {
      tekrarDene: () => coz(true),
      buCumleyeGore: () => coz(true),
      cumle: () => { pop.kapat(); cumleAc(makale.querySelector(`.cumle[data-id="${cid}"]`), kt); },
      yanlis: async () => {
        const g = await geriAl(id);
        if (g) { bakilan.delete(lemma); isaretleriGuncelle(); pop.kapat({ odak: true }); kayitlariTazele(); }
      },
      kaydet: async (olay, { anlam: a, lemma: L }) => {
        const o = { olay, lemma: L || lemma, kaynak: olay === "biliyorum" ? "kullanici" : olay === "ogren" ? "hikaye" : "manuel" };
        if (olay === "ogren") Object.assign(o, { anlam: a, cumle, yuzey, kaynak_id: id });
        if (olay === "sonra") { if (a) o.anlam = a; o.cumle = cumle; }
        const r = await kelimeOlayYaz([o], { sonra: kayitlariTazele }); // hata olursa bildirim gösterilir ve fırlatır
        kaydedildi(olay, o.lemma, r);
        pop.kapat({ odak: true });
      },
    });
    temizle(pop.govde, kart.kok);

    const anlamDurumu = (s, yaklasik) => ({ durum: "hazir", sozluk: s, yaklasik: !!yaklasik, hedefAnlam: hedefAn });
    const hedefSozluk = () => (yerel && yerel.sozluk) || { lemma, tur: "", bu_cumlede: hedefAn, diger_anlamlar: [], not: "", ozel_ad: false, emin: true };

    function kaydedildi(olay, kayitLemma, r) {
      const yazilan = ((r && r.kayit && r.kayit.yazilan) || []).find((y) => y.lemma === kayitLemma);
      const onceki = kayitlilar.get(lemma);
      const k = { durum: (yazilan && yazilan.durum) || KAYIT_DURUMU[olay], anki_etiket: olay === "ogren" ? "gonderilmedi" : (onceki ? onceki.anki_etiket : null) };
      for (const L of new Set([lemma, kayitLemma])) kayitlilar.set(L, k);
      isaretleriGuncelle();
      if (r && r.anki_is_id) {
        isBekle(r.anki_is_id, null, kontrol).then((is) => {
          // "Anki'de" yalnız gönderim sonucunda bu kelimenin kartı eklendiyse ya da zaten varsa (kısmi hatada iş yine "bitti")
          const ankide = is && is.durum === "bitti" ? ankideLemmalar(is.sonuc) : new Set();
          if (ankide.has(String(kayitLemma).toLocaleLowerCase("en"))) { for (const L of new Set([lemma, kayitLemma])) kayitlilar.set(L, { ...k, anki_etiket: "ankide" }); isaretleriGuncelle(); }
        }).catch(() => { /* bildirim is.js'te */ });
      }
      kayitlariTazele();
    }

    function bakisiIsle(r) { // bakış kaydı: işaret, "Yanlışlıkla dokundum", durum satırı
      bakilan.add(lemma);
      if (r.yazildi) kart.yazildi(true);
      const d = r.durum;
      const k = d && d.durum ? { durum: d.durum, anki_etiket: d.anki_etiket || null, kartlar: d.kartlar } : null;
      if (k) kayitlilar.set(lemma, { durum: k.durum, anki_etiket: k.anki_etiket });
      kart.kayit(k, { oncekiBakis: (r.kayit && r.kayit.kayitli_mi === false && r.kayit.onceki_bakis) || 0 });
      isaretleriGuncelle();
    }

    // sunucu: bakışı yazar, anlamı bulur ya da iş açar. `ilk` ve yerel anlam varken anlam yeniden çizilmez.
    async function coz(taze, ilk = false) {
      const n = ++sira;
      const yereldeVar = ilk && (yerel || hedefAn);
      if (!yereldeVar) kart.anlam({ durum: "yukleniyor" });
      let r;
      try { r = await gonder("/api/okuma/bak", { dil, hikaye_id: id, cumle_id: cid, no, ...(taze ? { taze: true } : {}) }); }
      catch (e) { if (canli() && n === sira && !yereldeVar) kart.anlam({ durum: "hata", mesaj: ogrenciHataMetni(e) }); return; }
      if (!canli()) return;
      if (!r.ad) bakisiIsle(r);
      if (n !== sira) return;
      if (r.sozluk) {
        if (!r.yaklasik && !r.sozluk.ozel_ad && !hedefMi) sozluk.ekle(cid, lemma, r.sozluk);
        const yerelYaklasik = yerel && yerel.yaklasik;
        if (!yereldeVar || (yerelYaklasik && !r.yaklasik)) kart.anlam(anlamDurumu(r.sozluk, r.yaklasik));
        return;
      }
      if (yereldeVar) return;
      if (r.model_yok) { kart.anlam({ durum: "modelyok" }); return; }
      if (!r.is_id) { kart.anlam({ durum: "hata" }); return; }
      try {
        const is = await isiBekle(r.is_id);
        if (!is || !canli() || n !== sira) return;
        if (is.durum === "bitti" && is.sonuc) {
          if (!is.sonuc.ozel_ad && !hedefMi) sozluk.ekle(cid, lemma, is.sonuc);
          kart.anlam(anlamDurumu(is.sonuc, false));
        } else kart.anlam({ durum: "hata", mesaj: is.hata && (is.hata.mesaj || is.hata.kod === "model_yok") ? ogrenciHataMetni({ kod: is.hata.kod, message: is.hata.mesaj }) : null });
      } catch (e) { if (canli() && n === sira) kart.anlam({ durum: "hata", mesaj: ogrenciHataMetni(e) }); }
    }

    // ilk çizim: bilinen her şey hemen; yoksa iskelet
    if (ad) {
      kart.anlam({ durum: "hazir", sozluk: { lemma: yuzey, tur: "özel ad", bu_cumlede: "", diger_anlamlar: [], not: "", ozel_ad: true, emin: true } });
      return; // özel ad kaydedilmez, işaretlenmez, sunucuya gidilmez
    }
    if (hedefAn) kart.anlam(anlamDurumu(hedefSozluk(), false));
    else if (yerel) kart.anlam(anlamDurumu(yerel.sozluk, yerel.yaklasik));
    else kart.anlam({ durum: "yukleniyor" });
    coz(false, true);
  }

  // ---------- cümle yardımı (sekmeli: İpucu · Daha sade · Çözümle) ----------
  function cumleAc(cumleDugumu, ankraj) {
    if (!cumleDugumu) return;
    const cid = cumleDugumu.dataset.id;
    asistanBaglami({ cumle_id: cid });
    const c = cumleler.get(cid);
    const pop = acilirAc(ankraj || cumleDugumu, { etiket: "Cümle yardımı", yan: true });
    const canli = () => pop.kok.isConnected;
    const onbellek = {};   // sekme -> çizilmiş sonuç (aynı sekmeye dönünce yeniden istenmez)
    let secili = null;

    const anlamBtn = h("button", { type: "button", sinif: "dugme", "aria-pressed": String(anlamadim.has(cid)) }, "Anlamadım");
    anlamBtn.addEventListener("click", async () => {
      const yeni = !anlamadim.has(cid);
      try {
        const r = await gonder("/api/okuma/anlamadim", { dil, hikaye_id: id, cumle_id: cid, isaret: yeni });
        anlamadim.clear(); r.anlamadim.forEach((x) => anlamadim.add(x)); isaretleriGuncelle();
        anlamBtn.setAttribute("aria-pressed", String(anlamadim.has(cid)));
      } catch (e) { panelYer.prepend(h("p", { sinif: "hata-metin", role: "alert" }, ogrenciHataMetni(e))); }
    });

    async function modIste(mod) {
      const r = await gonder("/api/okuma/cumle", { dil, hikaye_id: id, cumle_id: cid, mod });
      if (r.sonuc) return r.sonuc;
      const is = await isiBekle(r.is_id);
      if (!is) return null;
      if (is.durum !== "bitti") throw new Error("Şu an yardım alınamadı. Biraz sonra tekrar deneyebilirsin.");
      return is.sonuc;
    }

    async function sekmeIste(sekme) {
      secili = sekme;
      sekmeDugmeleri.forEach(([k, b]) => { b.setAttribute("aria-selected", String(k === sekme)); b.tabIndex = k === sekme ? 0 : -1; });
      const yer = panelYer;
      if (onbellek[sekme]) { temizle(yer, onbellek[sekme]); return; }
      temizle(yer, h("p", { sinif: "soluk", role: "status" }, "Hazırlanıyor…"));
      try {
        const kap = h("div");
        if (sekme === "cevir") {
          const s = await modIste("ipucu");
          if (!canli() || secili !== sekme) return;
          const tamYer = h("div");
          const tamDugme = dugme("Tam çeviriyi göster", { onclick: async () => {
            tamDugme.disabled = true;
            temizle(tamYer, h("p", { sinif: "soluk", role: "status" }, "Hazırlanıyor…"));
            try { const t = await modIste("ceviri"); if (canli()) temizle(tamYer, h("p", null, t.ceviri)); }
            catch (e) { if (canli()) { tamDugme.disabled = false; temizle(tamYer, h("p", { sinif: "hata-metin", role: "alert" }, ogrenciHataMetni(e))); } }
          } });
          const k = s.kelimeler || [];
          temizle(kap,
            k.length ? h("ul", { sinif: "duz" }, k.map((x) => h("li", null, h("b", { lang: hedefDil }, x.yuzey), x.lemma && x.lemma !== x.yuzey ? ` (${x.lemma})` : "", ` · ${x.anlam}`)))
              : h("p", { sinif: "soluk" }, "Bu cümlede bilmediğin kelime görünmüyor."),
            tamDugme, tamYer);
        } else if (sekme === "sade") {
          const s = await modIste("sade");
          if (!canli() || secili !== sekme) return;
          temizle(kap, h("p", { lang: hedefDil, dir: rtl ? "rtl" : null }, s.sade));
        } else {
          const s = await modIste("cozumle");
          if (!canli() || secili !== sekme) return;
          temizle(kap,
            h("div", { sinif: "parcalar" }, (s.parcalar || []).map((p) => h("span", { sinif: "parca" }, h("b", { lang: hedefDil }, p.metin), h("span", { sinif: "etiket" }, p.rol), h("span", { sinif: "soluk kucuk" }, p.tr)))),
            s.turkce_sirasi ? h("p", null, h("span", { sinif: "soluk kucuk" }, "Türkçe sırası: "), s.turkce_sirasi) : null,
            s.not ? h("p", { sinif: "soluk kucuk" }, s.not) : null);
        }
        onbellek[sekme] = kap;
        if (canli() && secili === sekme) temizle(yer, kap);
      } catch (e) {
        if (canli() && secili === sekme) temizle(yer, h("p", { sinif: "hata-metin", role: "alert" }, ogrenciHataMetni(e)), tekrarGosterilir(e) ? dugme("Tekrar dene", { onclick: () => sekmeIste(sekme) }) : null);
      }
    }

    const panelYer = h("div", { sinif: "yardim-sonuc", role: "tabpanel", id: "yardim-panel", "aria-live": "polite" }, h("p", { sinif: "soluk kucuk" }, "Bir seçenek seç."));
    const sekmeDugmeleri = SEKMELER.map(([k, ad], i) => [k, h("button", { type: "button", sinif: "dugme sekme-dugme", role: "tab", id: `yardim-sekme-${k}`, "aria-controls": "yardim-panel", "aria-selected": "false", tabIndex: i === 0 ? 0 : -1, onclick: () => sekmeIste(k) }, ad)]);
    const sekmeListe = h("div", { sinif: "dugme-satir yardim-dugmeler", role: "tablist", "aria-label": "Cümle yardımı" }, sekmeDugmeleri.map(([, b]) => b));
    sekmeListe.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      const bt = sekmeDugmeleri.map(([, b]) => b);
      const i = bt.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault();
      const j = (i + (e.key === "ArrowRight" ? 1 : -1) + bt.length) % bt.length;
      bt.forEach((b, n) => { b.tabIndex = n === j ? 0 : -1; });
      bt[j].focus();
    });

    const tokenlar = c.parcalar.filter((p) => p.k);
    const sec = h("details", null, h("summary", null, "Kelime seç"),
      h("div", { sinif: "cipler" }, tokenlar.map((p) => h("button", { type: "button", sinif: "cip-dugme", onclick: () => { pop.kapat(); const e = ktBul(cid, p.no); if (e) kelimeAc(e); } }, p.m))));
    temizle(pop.govde,
      h("p", { sinif: "cumle-alinti", lang: hedefDil, dir: rtl ? "rtl" : null }, c.metin),
      sekmeListe, panelYer,
      h("div", { sinif: "dugme-satir" }, anlamBtn),
      sec);
  }

  // ---------- etkileşim bağlama ----------
  let uzunBasildi = false;
  let uzunZaman = null;
  let bas = null;
  makale.addEventListener("click", (e) => {
    if (uzunBasildi) { uzunBasildi = false; e.preventDefault(); return; }
    const mb = e.target.closest(".cumle-menu");
    if (mb) { cumleAc(mb.closest(".cumle"), mb); return; }
    const kt = e.target.closest(".kt");
    if (!kt) return;
    const sec = window.getSelection && window.getSelection();
    if (sec && !sec.isCollapsed && String(sec).trim()) return; // metin seçiliyor, kart açma
    kelimeAc(kt);
  });
  makale.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse") return;
    const cum = e.target.closest(".cumle");
    if (!cum) return;
    bas = { x: e.clientX, y: e.clientY };
    uzunZaman = setTimeout(() => { uzunBasildi = true; setTimeout(() => { uzunBasildi = false; }, 600); cumleAc(cum, cum); }, 350);
  });
  const iptalUzun = () => { clearTimeout(uzunZaman); bas = null; };
  makale.addEventListener("pointerup", iptalUzun);
  makale.addEventListener("pointercancel", iptalUzun);
  makale.addEventListener("pointermove", (e) => { if (bas && Math.hypot(e.clientX - bas.x, e.clientY - bas.y) > 10) iptalUzun(); });
  makale.addEventListener("contextmenu", (e) => { if (uzunBasildi || e.pointerType === "touch") e.preventDefault(); });

  // klavye: tek Tab durağı (roving tabindex); ←/→ kelime, ↑/↓ cümle, Home/End, Enter/Boşluk kart, ? ya da Shift+F10 cümle yardımı
  const odakKelime = (e) => { kts.forEach((x) => { x.tabIndex = x === e ? 0 : -1; }); };
  makale.addEventListener("focusin", (e) => { const k = e.target.closest && e.target.closest(".kt"); if (k) odakKelime(k); });
  makale.addEventListener("keydown", (e) => {
    const kt = e.target.closest && e.target.closest(".kt");
    if (!kt || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); kelimeAc(kt); return; }
    if (e.key === "?" || (e.key === "F10" && e.shiftKey)) { e.preventDefault(); cumleAc(kt.closest(".cumle"), kt); return; }
    let tus = e.key;
    if (rtl && (tus === "ArrowLeft" || tus === "ArrowRight")) tus = tus === "ArrowLeft" ? "ArrowRight" : "ArrowLeft";
    const hedef = kelimeGezin(ktSira.get(kt), tus, kelimeCumle);
    if (hedef === null || hedef === undefined) return;
    e.preventDefault();
    odakKelime(kts[hedef]);
    kts[hedef].focus();
  });

  // odak modu: aşağı kaydırınca üst çubuk gizlenir
  let son = window.scrollY;
  const kaydir = () => {
    const y = window.scrollY;
    if (y > son && y > 80) document.body.classList.add("ust-gizli");
    else if (y < son) document.body.classList.remove("ust-gizli");
    son = y;
  };
  window.addEventListener("scroll", kaydir, { passive: true });
  ctx.kapaninca(() => {
    kontrol.durdu = true;
    zamanlar.forEach(clearTimeout);
    window.removeEventListener("scroll", kaydir);
    document.body.classList.remove("ust-gizli");
    kapatHepsi();
    ayarUygula({ boyut: null, satir: null, genislik: null, isaret: true });
  });
  // ön yükleme sürerken yeni gelen anlamları birkaç kez daha al (ucuz GET; tarayıcı önbelleği dolsun)
  for (const sn of [6, 15, 30, 60]) {
    zamanlar.push(setTimeout(() => {
      al("/api/okuma/sozluk", { dil, id }).then((s) => { if (!kontrol.durdu && s && s.sozluk) sozluk.doldur(s.sozluk); }).catch(() => {});
    }, sn * 1000));
  }

  // ---------- "Aa" paneli ----------
  function ayarAc(dugmeEl) {
    const pop = acilirAc(dugmeEl, { etiket: "Okuma ayarı", baslik: "Okuma ayarı" });
    const degistir = (alan, deger) => { ayar[alan] = deger; ayarYaz(ayar); ayarUygula(ayar); };
    const grup = (ad, secenekler, alan, varsayilan) => h("div", { sinif: "ayar-grup" }, h("h3", { sinif: "kucuk soluk" }, ad),
      secimGrubu(secenekler, ayar[alan] || varsayilan, (d) => degistir(alan, d), { etiket: ad, ek: "kucuk" }));
    const isaretCek = h("input", { type: "checkbox", checked: ayar.isaret !== false, onchange: (e) => degistir("isaret", e.target.checked) });
    const temaMetin = h("span", null, TEMA_AD[temaOku()]);
    const ornek = (tur, ad, aciklama) => h("div", { sinif: "isaret-satir" }, h("span", { sinif: "isaret-ornek", lang: "tr", veri: tur ? { kayit: tur } : { bakildi: "1" } }, ad), h("span", { sinif: "soluk kucuk" }, aciklama));
    temizle(pop.govde,
      grup("Yazı boyutu", [["kucuk", "Küçük"], ["orta", "Orta"], ["buyuk", "Büyük"]], "boyut", "orta"),
      grup("Satır aralığı", [["siki", "Sıkı"], ["rahat", "Rahat"]], "satir", null),
      grup("Sütun genişliği", [["dar", "Dar"], ["orta", "Orta"], ["genis", "Geniş"]], "genislik", "orta"),
      h("label", { sinif: "onay-satir" }, isaretCek, h("span", null, "Kaydettiklerimi işaretle")),
      h("div", { sinif: "isaret-aciklama", role: "group", "aria-label": "Metindeki işaretler" },
        ornek("ankide", "kelime", "Anki'de"), ornek("gonderilmedi", "kelime", "Anki'ye gönderilmedi"),
        ornek("ogreneceklerde", "kelime", "Öğreneceklerde"), ornek(null, "kelime", "Baktın, kaydetmedin"),
        h("p", { sinif: "soluk kucuk" }, "Biliyorsun dediklerin işaretsiz kalır; hedef kelimeler okurken işaretlenmez.")),
      h("div", { sinif: "dugme-satir" }, dugme("Temayı değiştir", { onclick: () => { temaDevir(); temaMetin.textContent = TEMA_AD[temaOku()]; } }), h("span", { sinif: "soluk kucuk" }, "Şu an: ", temaMetin)));
  }

  // ---------- sayfa: kâğıt üstünde yalın metin; üstte küçük bilgi satırı ----------
  const m = hik.meta || {};
  const meta = [hik.seviye, m.kapsama !== null && m.kapsama !== undefined ? `≈ %${sayi(m.kapsama)} bilinen` : null,
    m.yeni_kelime_sayisi !== null && m.yeni_kelime_sayisi !== undefined ? `${sayi(m.yeni_kelime_sayisi)} yeni kelime` : null,
    hik.parca ? `Parça ${sayi(hik.parca[0])}/${sayi(hik.parca[1])}` : null, hik.seri ? `Bölüm ${sayi(hik.seri.bolum)}` : null,
    TUR_AD[hik.tur] && hik.tur !== "tek" ? TUR_AD[hik.tur] : null].filter(Boolean);
  function ipucuSatiri() {
    if (!ipucuAc(depoAl())) return null;
    const satir = h("p", { sinif: "okuma-ipucu", role: "note" }, h("span", null, IPUCU_METNI),
      h("button", { type: "button", sinif: "okuma-ipucu-kapat", "aria-label": "İpucunu kapat", onclick: () => { ipucuKapat(depoAl()); satir.remove(); } }, "Kapat"));
    return satir;
  }
  ankiDugme = ankiGonderDugmesi(0, { tur: "ucuncul" });
  const hedefTogl = h("input", { type: "checkbox", id: "hedef-goster" });
  hedefTogl.addEventListener("change", () => makale.classList.toggle("hedefler-goster", hedefTogl.checked));
  const aaDugme = ikonDugme("aa", "Okuma ayarı", { ek: "aa-dugme", "aria-haspopup": "dialog", onclick: () => ayarAc(aaDugme) });
  temizle(kok,
    h("div", { sinif: "okuma-ust" },
      h("a", { sinif: "geri", href: "#/hikayeler" }, ikon("geri"), h("span", null, "Hikâyeler")),
      aaDugme),
    h("header", { sinif: "okuma-bas" },
      h("h1", { sinif: "okuma-baslik", lang: hedefDil, dir: rtl ? "rtl" : null }, hik.baslik),
      h("p", { sinif: "meta okuma-meta", lang: "tr" }, meta.map((x) => h("span", null, x))),
      hik.gramer_kurallar && hik.gramer_kurallar.length ? h("p", { sinif: "okuma-gramer", lang: "tr" }, "Bu hikâyede ağırlık verilen gramer: ",
        hik.gramer_kurallar.flatMap((k, i) => [i ? ", " : null, h("a", { href: `#/gramer/${encodeURIComponent(k.id)}` }, k.ad)])) : null),
    Object.keys(hedefAnlam).length ? h("details", { sinif: "once-bak" }, h("summary", null, "Önce kelimelere bak"),
      h("ul", { sinif: "once-bak-liste" }, Object.entries(hedefAnlam).map(([k, v]) => h("li", null, h("b", { lang: hedefDil }, k), h("span", null, v))))) : null,
    hik.bitti ? h("p", { sinif: "okuma-not" }, "Bu hikâyeyi daha önce bitirdin. ", h("label", { for: "hedef-goster" }, hedefTogl, " Hedef kelimeleri işaretle")) : null,
    ipucuSatiri(),
    h("p", { sinif: "klavye-ipucu", id: "klavye-ipucu" }, "Klavye: oklarla gez, Enter ile aç"),
    makale,
    hik.secenekler && hik.secenekler.length ? h("section", { sinif: "okuma-secenek" }, h("h2", null, "Hikâyenin devamında seçenekler"),
      h("ul", null, hik.secenekler.map((s) => h("li", null, s.etiket))), h("p", { sinif: "soluk kucuk" }, "Seçimi bitirdikten sonra yaparsın.")) : null,
    h("div", { sinif: "bitir-satir" }, h("span", { sinif: "bitir-ayrac", "aria-hidden": "true" }), dugme("Bitirdim", { tur: "birincil", buyuk: true, onclick: () => { location.hash = `#/bitis/${id}`; } })),
    h("div", { sinif: "okuma-anki" }, ankiDugme));
  okumaAsistani(aaDugme.parentElement, ctx);
  ankiDugme.yenile();

  // sahte mod: etkileşimli durumların ekran görüntüsü (&dokun=<kelime>, &cumle=<id>, &aa=1; bkz. mock.js)
  const dokun = ekranBayragi("dokun");
  if (dokun) {
    const i = kelimeBul(kts.map((e) => ({ lemma: e.dataset.lemma, metin: e.textContent })), dokun);
    if (i >= 0) kelimeAc(kts[i]);
  } else if (ekranBayragi("cumle")) cumleAc(makale.querySelector(`.cumle[data-id="${ekranBayragi("cumle")}"]`));
  else if (ekranBayragi("aa")) ayarAc(aaDugme);
}
