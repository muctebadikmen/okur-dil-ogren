// Kendi metni ve hazırlık (okur-metin, UI v2 U11).
//   #/metin                 iki bölüm: "Kendi metnini oku" (yapıştır -> iş -> okuma) ve "Bir kaynağa hazırlan" (kelime listesi).
//   #/metin?sekme=hazirlik  hazırlık bölümü açık gelir.
//   #/metin/is/<is_id>      kendi metni işinin ilerleyişi; bitince okuma ekranına geçer.
//   #/metin/sonraki/<hid>   aynı metnin sonraki parçasını hazırlar (okuma bitişindeki "Sonraki parça" buraya gelir).
// Kapsama, parça sayısı ve kelime sayıları araç çıktısıdır; ekran yalnız sayi() ile biçimler. Ham metin sunucuda yalnız önbellekte durur.
import { h, temizle } from "../dom.js";
import { gonder, isBekle } from "../api.js";
import { durum, dilAd, korumaTemizle } from "../durum.js";
import { sayi } from "../bicim.js";
import { dugme, panel, iskelet, hataKutusu, sayfaBasligi, bolum, bosDurum } from "../bilesen/ui.js";
import { kelimeOlayYaz, mesgulMetni, iptalEdilemezMetni } from "../bilesen/is.js";
import { bildir } from "../bilesen/bildirim.js";
import { aktarilanAl } from "../srt.js";

const IS_RE = /^is-[0-9a-f]{12}$/;
const HID_RE = /^[a-z]{2}-\d{8}-\d{6}$/;
const ADIM_AD = { parcala: "Metin parçalanıyor", olc: "Kapsama ölçülüyor", etiket: "Kelime sıklıkları belirleniyor", kabul: "Kaydediliyor", hazirlik: "Kelimeler seçiliyor" };
const ISARET = { bitti: "tamam", calisiyor: "sürüyor", bekliyor: "bekliyor", atlandi: "atlandı" };

// ---------- ortak: meşgul şerit ve metin taslağı ----------
// Uzun şerit doluyken 409 mesgul: iş bir metin hazırlığıysa onun ilerleyişine gidilir; hikâye ya da başka bir işse sayfa
// değişmez, neyin sürdüğü söylenir (başka işin sayfasını açmak o işi bu ekranın işi gibi gösterir, Vazgeç onu iptal ederdi).
const MESGUL_GENEL = "Şu an başka bir hazırlık sürüyor. Bitince tekrar dene.";
const MESGUL_HIKAYE = "Şu an bir hikâye hazırlanıyor. Bitince metnini hazırlayabilirsin.";
const mesgulMu = (e) => !!(e && e.kod === "mesgul" && e.ayrinti && e.ayrinti.is_id);
const mesgulBildirimi = (ayrinti) => mesgulMetni(ayrinti) || (ayrinti && ayrinti.tur === "hikaye" ? MESGUL_HIKAYE : MESGUL_GENEL);
// "Sürene bak" adresi: metin işi kendi ilerleyişine, diğerleri (hikâye, test) yansız hazırlanıyor ekranına.
const isAdresi = (ayrinti) => (ayrinti.tur === "metin" ? `#/metin/is/${ayrinti.is_id}` : `#/hazirlaniyor/${ayrinti.is_id}`);

// Gönderilen metin iş bitene kadar oturum depolamasında durur (hata olursa "Tekrar dene" aynı gövdeyi yollar).
const TASLAK_ANAHTAR = "okur.metin.taslak";
function taslakOku() {
  try { const j = JSON.parse(sessionStorage.getItem(TASLAK_ANAHTAR)); return j && typeof j.metin === "string" ? j : null; } catch { return null; }
}
function taslakYaz(v) { try { sessionStorage.setItem(TASLAK_ANAHTAR, JSON.stringify(v)); } catch { /* oturum depolaması yok: metin yalnız bu ekranda kalır */ } }
function taslakSil() { try { sessionStorage.removeItem(TASLAK_ANAHTAR); } catch { /* özel pencere */ } }

// ---------- ortak: iş ilerleyişi ----------
function adimListesi(is) {
  return h("ol", { sinif: "adimlar" }, (is.adimlar || []).map((a) => h("li", { sinif: `adim ${a.durum}` },
    h("span", { sinif: "adim-simge", "aria-hidden": "true" }),
    h("span", { sinif: "adim-ad" }, ADIM_AD[a.ad] || a.etiket),
    h("span", { sinif: "gizli" }, ISARET[a.durum] || a.durum))));
}

// İşi izler; yer'e adım listesi çizer. Dönüş: bitmiş iş ya da null (ekran kapandı).
// ilkIs: her yoklamada çağrılır; false dönerse ekran çizilmez (çağıran başka bir ekran kurdu).
async function isiIzle(yer, id, ctx, kontrol, ilkIs = null) {
  const ciz = (is) => {
    if (ilkIs && ilkIs(is) === false) return;
    temizle(yer, adimListesi(is), h("p", { sinif: "soluk kucuk", role: "status" }, `Geçen süre: ${sayi(is.gecen_sn)} sn`));
  };
  const is = await isBekle(id, ciz, kontrol);
  return is && ctx.aktif() ? is : null;
}

const hataMesaji = (is) => (is.hata && is.hata.mesaj) || "İşlem tamamlanamadı. Tekrar deneyebilirsin.";

// ---------- #/metin/is/<id> ----------
// Bu numara kendi metni işi değil (ör. hikâye hazırlığı): yansız ekran, Vazgeç yok.
function baskaIsEkrani(kok, id) {
  temizle(kok, sayfaBasligi("Bu iş kendi metnine ait değil", { alt: "Başka bir hazırlık sürüyor olabilir." }),
    h("div", { sinif: "dugme-satir" },
      h("a", { href: `#/hazirlaniyor/${id}`, sinif: "dugme birincil bag-dugme" }, "Sürene bak"),
      h("a", { href: "#/metin", sinif: "dugme ucuncul bag-dugme" }, "Metne dön")));
}

async function ilerleme(kok, ctx, id) {
  if (!IS_RE.test(id)) { temizle(kok, sayfaBasligi("Metin"), panel("hata", h("p", null, "Geçersiz iş numarası."), h("a", { href: "#/metin" }, "Metne dön"))); return; }
  const kontrol = { durdu: false };
  ctx.kapaninca(() => { kontrol.durdu = true; });
  const yer = h("div");
  const vazgec = dugme("Vazgeç", { tur: "ucuncul", onclick: async () => {
    vazgec.disabled = true;
    try { await gonder(`/api/is/${id}/iptal`, {}); }
    catch (e) {
      // Kayıt aşamasında iptal edilemez: metin birazdan açılır; neden durmadığı söylenir. Diğerleri: iş zaten bitmiş olabilir.
      const kayitta = iptalEdilemezMetni(e);
      if (kayitta) temizle(satir, h("p", { sinif: "kucuk", role: "status" }, kayitta));
    }
  } });
  const satir = h("div", { sinif: "dugme-satir" });
  temizle(kok, sayfaBasligi("Metin hazırlanıyor", { alt: "Hazır olunca okuma ekranı açılır." }), yer, satir);
  temizle(yer, iskelet(3, "Metin hazırlanıyor"));
  // İlk yoklama işin türünü söyler: metin değilse Vazgeç hiç çıkmaz (başka işi iptal etmesin).
  let ilk = true;
  const ilkIs = (is) => {
    if (!ilk) return true;
    ilk = false;
    if (is.tur && is.tur !== "metin") { kontrol.durdu = true; baskaIsEkrani(kok, id); return false; }
    satir.append(vazgec);
    return true;
  };
  let is;
  try { is = await isiIzle(yer, id, ctx, kontrol, ilkIs); }
  catch (e) { if (ctx.aktif()) temizle(kok, sayfaBasligi("Metin"), hataKutusu(e, () => ilerleme(kok, ctx, id))); return; }
  if (!is || (is.tur && is.tur !== "metin")) return;
  if (is.durum === "bitti" && is.sonuc && is.sonuc.hikaye_id) { taslakSil(); sonucGoster(kok, is.sonuc); return; }
  if (is.durum === "iptal") {
    temizle(kok, sayfaBasligi("Vazgeçildi", { alt: "Metin kaydedilmedi." }), h("div", { sinif: "dugme-satir" }, dugme("Metne dön", { tur: "birincil", onclick: () => { location.hash = "#/metin"; } })));
    return;
  }
  // Hata: yapıştırılan metin oturum depolamasında duruyorsa aynı gövdeyle yeniden denenebilir.
  const sakli = taslakOku();
  const hataSatiri = h("p", { sinif: "hata-metin", role: "alert" });
  const tekrar = sakli && sakli.is_id === id ? dugme("Tekrar dene", { tur: "birincil", onclick: async () => {
    tekrar.disabled = true;
    hataSatiri.textContent = "";
    try {
      const r = await gonder("/api/metin/hazirla", { dil: sakli.dil, metin: sakli.metin, baslik: sakli.baslik ?? null });
      taslakYaz({ ...sakli, is_id: r.is_id });
      location.hash = `#/metin/is/${r.is_id}`;
    } catch (e) {
      if (!ctx.aktif()) return;
      if (mesgulMu(e) && e.ayrinti.tur === "metin") { location.hash = isAdresi(e.ayrinti); return; }
      hataSatiri.textContent = mesgulMu(e) ? mesgulBildirimi(e.ayrinti) : e.message;
      tekrar.disabled = false;
    }
  } }) : null;
  temizle(kok, sayfaBasligi("Metin hazırlanamadı"), panel("hata", h("p", null, hataMesaji(is))), hataSatiri,
    h("div", { sinif: "dugme-satir" }, tekrar, dugme("Metne dön", { tur: tekrar ? "ucuncul" : "birincil", onclick: () => { location.hash = "#/metin"; } })));
}

// Bitmiş iş: kapsama Destekli altıysa tek olgu cümlesi (okumayı engellemez), değilse doğrudan okuma.
function sonucGoster(kok, sonuc) {
  if (!sonuc.zor) { location.replace(`#/oku/${sonuc.hikaye_id}`); return; }
  temizle(kok, sayfaBasligi("Metin hazır"),
    panel("uyari", h("p", null, `Bu metnin bilinen kelime oranı ≈ %${sayi(sonuc.kapsama)}; zorlayıcı olabilir.`)),
    h("div", { sinif: "dugme-satir" },
      dugme("Okumaya başla", { tur: "birincil", onclick: () => { location.replace(`#/oku/${sonuc.hikaye_id}`); } }),
      h("a", { href: "#/metin", sinif: "dugme ucuncul bag-dugme" }, "Başka bir metin")));
}

// ---------- #/metin/sonraki/<hid> ----------
async function sonrakiParca(kok, ctx, hid) {
  if (!HID_RE.test(hid)) { temizle(kok, sayfaBasligi("Sonraki parça"), panel("hata", h("p", null, "Geçersiz hikâye numarası.")), h("a", { href: "#/hikayeler", sinif: "dugme bag-dugme" }, "Hikâyeler")); return; }
  temizle(kok, sayfaBasligi("Sonraki parça", { alt: "Hazırlanıyor." }), iskelet(3, "Sonraki parça hazırlanıyor"));
  try {
    const r = await gonder("/api/metin/sonraki", { dil: durum.dil, hikaye_id: hid });
    if (!ctx.aktif()) return;
    if (r.hikaye_id) { location.replace(`#/oku/${r.hikaye_id}`); return; }
    location.replace(`#/metin/is/${r.is_id}`);
  } catch (e) {
    if (!ctx.aktif()) return;
    if (mesgulMu(e)) {
      if (e.ayrinti.tur === "metin") { location.replace(`#/metin/is/${e.ayrinti.is_id}`); return; }
      const m = mesgulBildirimi(e.ayrinti);
      bildir(m, { sure: 8000 });
      temizle(kok, sayfaBasligi("Sonraki parça", { alt: "Şu an hazırlanamıyor." }), panel("uyari", h("p", null, m)),
        h("div", { sinif: "dugme-satir" },
          dugme("Hikâyeye dön", { tur: "birincil", onclick: () => { location.hash = `#/oku/${hid}`; } }),
          h("a", { href: isAdresi(e.ayrinti), sinif: "dugme ucuncul bag-dugme" }, "Sürene bak")));
      return;
    }
    const son = e.kod === "son_parca";
    temizle(kok, sayfaBasligi(son ? "Metin bitti" : "Sonraki parça yok", son ? { alt: "Bu metnin son parçasını okudun." } : {}),
      son ? h("div", { sinif: "dugme-satir" }, dugme("Hikâyelere dön", { tur: "birincil", onclick: () => { location.hash = "#/hikayeler"; } }))
        : [panel("hata", h("p", null, e.message)), h("a", { href: "#/metin", sinif: "dugme bag-dugme" }, "Metni yeniden yapıştır")]);
  }
}

// ---------- #/metin: giriş ----------
export default async function metin(kok, ctx) {
  const [alt, ...kalan] = (ctx.arg || "").split("/");
  if (alt === "is") return ilerleme(kok, ctx, kalan[0] || "");
  if (alt === "sonraki") return sonrakiParca(kok, ctx, kalan[0] || "");
  if (alt) { location.replace("#/metin"); return; }

  const kontrol = { durdu: false };
  ctx.kapaninca(() => { kontrol.durdu = true; });
  let sekme = ctx.sorgu.get("sekme") === "hazirlik" ? "hazirlik" : "oku";
  const hedefDil = durum.dil;
  const govde = h("div");
  // Yazılmış ama gönderilmemiş metin: ayrılırken sorulur (yapıştırılan metin başka yerde saklanmaz).
  const taslak = { metin: "", baslik: "", aciklama: "", ornek: "" };
  // Gönderilmiş ama bitmemiş (ya da hata vermiş) metin oturum depolamasından geri gelir.
  const sakli = taslakOku();
  const saklıMetin = sakli && sakli.dil === hedefDil ? sakli : null;
  if (saklıMetin) { taslak.metin = saklıMetin.metin; taslak.baslik = saklıMetin.baslik || ""; }
  // İçe aktarma ekranından gelen altyazı metni (.srt): hazırlık ekranında örnek metin olarak ön doldurulur.
  const altyazi = aktarilanAl();
  if (altyazi) { taslak.ornek = altyazi; sekme = "hazirlik"; }
  // Depolamadaki metinle aynı kalan alan "gönderilmemiş" sayılmaz (zaten saklı).
  const degisti = () => (taslak.metin.trim() && taslak.metin !== (saklıMetin ? saklıMetin.metin : ""))
    || (taslak.baslik.trim() && taslak.baslik !== (saklıMetin ? saklıMetin.baslik || "" : "")) || taslak.aciklama.trim() || taslak.ornek.trim();
  ctx.ayrilirken(() => (degisti() ? "Yazdığın ya da yapıştırdığın metin henüz gönderilmedi. Çıkarsan silinir." : null));

  // Sekmeler: alt çizgili tablist (←/→, Home/End); iki bölüm de aynı kutuda (#metin-panel) çizilir.
  const SEKMELER = [["oku", "Kendi metnini oku"], ["hazirlik", "Bir kaynağa hazırlan"]];
  const sekmeDugmeleri = SEKMELER.map(([k, ad]) => h("button", { type: "button", role: "tab", id: `metin-sekme-${k}`, "aria-controls": "metin-panel", onclick: () => sekmeSec(k) }, ad));
  const sekmeListe = h("div", { sinif: "sekmeler metin-sekmeler", role: "tablist", "aria-label": "Bölüm" }, sekmeDugmeleri);
  sekmeListe.addEventListener("keydown", (e) => {
    const i = SEKMELER.findIndex(([k]) => k === sekme);
    const j = e.key === "ArrowRight" ? (i + 1) % SEKMELER.length : e.key === "ArrowLeft" ? (i + SEKMELER.length - 1) % SEKMELER.length : e.key === "Home" ? 0 : e.key === "End" ? SEKMELER.length - 1 : null;
    if (j === null) return;
    e.preventDefault();
    sekmeSec(SEKMELER[j][0]);
    sekmeDugmeleri[j].focus();
  });
  govde.id = "metin-panel";
  govde.setAttribute("role", "tabpanel");
  function sekmeSec(k) { sekme = k; ciz(); }
  temizle(kok, sayfaBasligi("Kendi metnin"), sekmeListe, govde);
  ciz();

  function ciz() {
    SEKMELER.forEach(([k], i) => { const sec = k === sekme; sekmeDugmeleri[i].setAttribute("aria-selected", String(sec)); sekmeDugmeleri[i].tabIndex = sec ? 0 : -1; });
    govde.setAttribute("aria-labelledby", `metin-sekme-${sekme}`);
    if (sekme === "oku") okuBolumu(); else hazirlikBolumu();
  }

  // ----- Kendi metnini oku -----
  function okuBolumu() {
    const hata = h("p", { sinif: "hata-metin", role: "alert" });
    const alan = h("textarea", { id: "metin-alan", rows: "9", lang: hedefDil, spellcheck: "false", "aria-describedby": "metin-not", placeholder: "Metni buraya yapıştır", value: taslak.metin, oninput: () => { taslak.metin = alan.value; hazirDugme(); } });
    const baslik = h("input", { type: "text", id: "metin-baslik", maxlength: "120", placeholder: "Boşsa metnin ilk kelimelerinden alınır", value: taslak.baslik, oninput: () => { taslak.baslik = baslik.value; } });
    const gonderDugme = dugme("Metni hazırla", { tur: "birincil", buyuk: true, onclick: async () => {
      hata.textContent = "";
      gonderDugme.disabled = true;
      const govdeIstek = { dil: durum.dil, metin: alan.value, baslik: baslik.value.trim() || null };
      try {
        const r = await gonder("/api/metin/hazirla", govdeIstek);
        taslakYaz({ ...govdeIstek, is_id: r.is_id });
        taslak.metin = ""; taslak.baslik = "";
        korumaTemizle();
        location.hash = `#/metin/is/${r.is_id}`;
      } catch (e) {
        if (!ctx.aktif()) return;
        if (mesgulMu(e)) {
          hata.replaceChildren(`${mesgulBildirimi(e.ayrinti)} `, h("a", { href: isAdresi(e.ayrinti) }, "Sürene bak"), ".");
        } else hata.textContent = e.kod === "model_yok" ? "Bu adım için yapay zeka aracı (Claude Code ya da Codex) gerekli; şu an bulunamadı." : e.message;
        hazirDugme();
      }
    } });
    const hazirDugme = () => { gonderDugme.disabled = !alan.value.trim(); };
    hazirDugme();
    temizle(govde, h("div", { sinif: "metin-form" },
      h("label", { sinif: "alan-etiket", for: "metin-alan" }, "Metin"),
      alan,
      h("p", { id: "metin-not", sinif: "soluk kucuk" }, `Metin ${dilAd(hedefDil)} dilinde olmalı · en az 40 kelime.`),
      h("label", { sinif: "alan-etiket", for: "metin-baslik" }, "Başlık (isteğe bağlı)"),
      baslik,
      h("details", { sinif: "metin-ayrinti" }, h("summary", null, "Ayrıntı"),
        h("p", { sinif: "soluk" }, "Uzun metinler parçalara bölünür; parçalar her zamanki okuma ekranında açılır."),
        h("p", { sinif: "soluk" }, "En çok 200.000 karakter. Yalnız yapıştırılmış metin alınır (dosya yok). Ham metin yalnız bu bilgisayarın önbelleğinde durur.")),
      hata,
      h("div", { sinif: "dugme-satir" }, gonderDugme)));
  }

  // ----- Bir kaynağa hazırlan -----
  function hazirlikBolumu() {
    const hata = h("p", { sinif: "hata-metin", role: "alert" });
    const aciklama = h("input", { type: "text", id: "hz-aciklama", maxlength: "300", placeholder: "Örnek: Bir polisiye dizisi izlemek istiyorum", value: taslak.aciklama, oninput: () => { taslak.aciklama = aciklama.value; hazirDugme(); } });
    const ornek = h("textarea", { id: "hz-ornek", rows: "8", lang: hedefDil, spellcheck: "false", value: taslak.ornek, oninput: () => { taslak.ornek = ornek.value; hazirDugme(); } });
    const bul = dugme("Kelimeleri bul", { tur: "birincil", buyuk: true, onclick: async () => {
      hata.textContent = "";
      bul.disabled = true;
      try {
        const r = await gonder("/api/metin/hazirlik", { dil: durum.dil, aciklama: aciklama.value.trim() || null, ornek: ornek.value.trim() || null });
        const geri = { aciklama: taslak.aciklama, ornek: taslak.ornek };
        taslak.aciklama = ""; taslak.ornek = "";
        await isi(r.is_id, geri);
      } catch (e) {
        if (!ctx.aktif()) return;
        hata.textContent = e.kod === "model_yok" ? "Bu adım için yapay zeka aracı (Claude Code ya da Codex) gerekli; şu an bulunamadı." : e.message;
        hazirDugme();
      }
    } });
    const hazirDugme = () => { bul.disabled = !(aciklama.value.trim() || ornek.value.trim()); };
    hazirDugme();
    temizle(govde, h("div", { sinif: "metin-form" },
      h("p", { sinif: "metin-giris" }, "Sık geçen ve henüz bilmediğin kelimeleri bulalım; hangilerini alacağını sen seçersin."),
      h("label", { sinif: "alan-etiket", for: "hz-aciklama" }, "Kısa açıklama"),
      aciklama,
      h("label", { sinif: "alan-etiket", for: "hz-ornek" }, "Örnek metin (isteğe bağlı)"),
      altyazi && taslak.ornek === altyazi ? h("p", { sinif: "bilgi kucuk", role: "status" }, "Altyazı dosyasından alınan metin yerleştirildi; istersen düzenleyebilirsin. Çok uzunsa kelimeler metnin ilk bölümünden seçilir.") : null,
      ornek,
      h("details", { sinif: "metin-ayrinti" }, h("summary", null, "Ayrıntı"),
        h("p", { sinif: "soluk" }, "Bir diziye, sınava ya da kaynağa hazırlanıyorsan konuyu kısaca yaz; istersen o kaynaktan örnek bir metin de yapıştır."),
        h("p", { sinif: "soluk" }, "Örnek metin varsa kelimeler o metinden seçilir; yoksa açıklamandan öneri çıkarılır. Örnek metin hiçbir yere kaydedilmez ve okuma listene eklenmez.")),
      hata,
      h("div", { sinif: "dugme-satir" }, bul)));
  }

  async function isi(id, geri) {
    const yer = h("div");
    temizle(govde, bolum("Kelimeler seçiliyor", {}, yer));
    temizle(yer, iskelet(3, "Kelimeler seçiliyor"));
    let is;
    try { is = await isiIzle(yer, id, ctx, kontrol); }
    catch (e) { if (!ctx.aktif()) return; Object.assign(taslak, geri); temizle(govde, panel("hata", h("p", null, e.message)), h("div", { sinif: "dugme-satir" }, dugme("Geri dön", { tur: "birincil", onclick: () => ciz() }))); return; }
    if (!is) return;
    if (is.durum === "bitti" && is.sonuc) { sonuclar(is.sonuc); return; }
    Object.assign(taslak, geri);
    temizle(govde, panel("hata", h("p", null, hataMesaji(is))), h("div", { sinif: "dugme-satir" }, dugme("Geri dön", { tur: "birincil", onclick: () => ciz() })));
  }

  // ----- hazırlık sonucu -----
  function sonuclar(s) {
    const liste = [...s.adaylar, ...s.bekleyenler];
    if (!liste.length) {
      temizle(govde, bosDurum(s.kaynak === "ornek" ? "Bu metindeki kelimelerin hepsi zaten tanıdık ya da kayıtlı." : "Önerilen kelimelerin hepsi zaten kayıtlı.",
        { metin: "Geri dön", tur: "birincil", onclick: () => ciz() }, { ikon: "tamam" }));
      return;
    }
    const secili = new Set(liste.map((a) => a.lemma));
    const ekle = dugme("Seçilenleri hazırlık listeme al", { tur: "birincil", buyuk: true, onclick: async () => {
      ekle.disabled = true;
      const olaylar = liste.filter((a) => secili.has(a.lemma)).map((a) => ({ olay: "sonra", lemma: a.lemma, ...(a.anlam ? { anlam: a.anlam } : {}), ...(a.cumle ? { cumle: a.cumle.slice(0, 600) } : {}), kaynak: "hazirlik" }));
      try { await kelimeOlayYaz(olaylar, { geriAlDestek: false }); }
      catch { ekle.disabled = false; return; }
      if (!ctx.aktif()) return;
      temizle(govde, bolum("Hazırlık listene eklendi", {},
        h("p", { sinif: "soluk" }, "Kelimeler Öğreneceklerinde bekliyor; sıradaki hikâyelere önce bunlar girer."),
        h("div", { sinif: "dugme-satir" },
          dugme("Öğreneceklerim", { tur: "birincil", onclick: () => { location.hash = "#/kelimeler?sekme=kuyruk"; } }),
          dugme("Yeni hikâye", { tur: "ucuncul", onclick: () => { location.hash = "#/hikaye"; } }))));
    } });
    const guncelle = () => { ekle.disabled = !secili.size; };
    const satir = (a) => {
      const kutu = h("input", { type: "checkbox", checked: true, onchange: () => { if (kutu.checked) secili.add(a.lemma); else secili.delete(a.lemma); guncelle(); } });
      return h("li", { sinif: "hz-satir" }, h("label", { sinif: "hz-etiket" }, kutu,
        h("span", { sinif: "hz-metin" },
          h("span", { sinif: "hz-ust" }, h("b", { lang: hedefDil }, a.lemma), a.bant ? h("span", { sinif: "hz-bant" }, a.bant) : null, h("span", { sinif: "hz-anlam" }, a.anlam || "Anlamı yok")),
          a.cumle ? h("span", { sinif: "hz-cumle", lang: hedefDil }, a.cumle) : null,
          a.cumle_tr ? h("span", { sinif: "hz-cumle-tr" }, a.cumle_tr) : null)));
    };
    const ozet = s.kapsama !== null && s.kapsama !== undefined
      ? h("p", { sinif: "hz-ozet" }, `Örnek metinde tanıdığın kelime oranı ≈ %${sayi(s.kapsama)}.`)
      : h("p", { sinif: "hz-ozet" }, "Açıklamana göre önerilen kelimeler:");
    const hepsi = h("div", { sinif: "hz-secim" },
      dugme("Hepsini seç", { tur: "ucuncul", kucuk: true, onclick: () => { liste.forEach((a) => secili.add(a.lemma)); govdeKutular().forEach((k) => { k.checked = true; }); guncelle(); } }),
      dugme("Hiçbirini seçme", { tur: "ucuncul", kucuk: true, onclick: () => { secili.clear(); govdeKutular().forEach((k) => { k.checked = false; }); guncelle(); } }));
    const govdeKutular = () => [...govde.querySelectorAll(".hz-satir input[type=checkbox]")];
    temizle(govde, bolum("Hazırlık için kelimeler", { eylem: hepsi },
      ozet,
      h("ul", { sinif: "duz hz-liste", "aria-label": "Aday kelimeler" }, s.adaylar.map(satir)),
      s.bekleyenler.length
        ? h("div", { sinif: "hz-bekleyen" }, h("h3", null, "Şimdilik bekleyenler"),
          h("p", { sinif: "soluk kucuk" }, "Bu kelimeler şu anki seviyenden belirgin yüksek. Listeye alırsan park edilir; sıra gelince hikâyelere girer."),
          h("ul", { sinif: "duz hz-liste", "aria-label": "Şimdilik bekleyenler" }, s.bekleyenler.map(satir)))
        : null,
      h("div", { sinif: "dugme-satir" }, ekle, dugme("Geri dön", { tur: "ucuncul", onclick: () => ciz() }))));
  }
}
