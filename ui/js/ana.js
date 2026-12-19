// Giriş: yönlendirme, genel durum, tema, iş göstergesi, Anki noktası.
import { al, isBittiMi } from "./api.js";
import { durum, baglamYenile, ozetAl, profilDilleri, dilAd, korumaKur, korumaTemizle, korumaSorgu, ankiDinle } from "./durum.js";
import { h, temizle, bekle } from "./dom.js";
import { hataKutusu, yukleniyor, dugme, odakIlerleme, bosDurum, sayfaBasligi } from "./bilesen/ui.js";
import { ONCE_BASLANGIC } from "./ekran/baslangic.js";
import { ikon, ikonlariDoldur } from "./bilesen/ikon.js";
import { ekranBayragi } from "./mock/bayrak.js";
import { kapatHepsi } from "./bilesen/popover.js";
import { sure } from "./bicim.js";
import { temaBaslat } from "./tema.js";
import { olcumEtiketi } from "./ekran/bugun.js";
import { asistanKur, asistanSifirla } from "./bilesen/asistan.js";

const $ = (s) => document.querySelector(s);

// ---------- tema ve ikonlar ----------
temaBaslat();
ikonlariDoldur();

// ---------- yönlendirme ----------
const ROTALAR = {
  baslangic: () => import("./ekran/baslangic.js"),
  olcum: () => import("./ekran/olcum.js"),
  bugun: () => import("./ekran/bugun.js"),
  hikaye: () => import("./ekran/hikaye-iste.js"),
  hazirlaniyor: () => import("./ekran/hazirlaniyor.js"),
  oku: () => import("./ekran/okuma.js"),
  bitis: () => import("./ekran/bitis.js"),
  hikayeler: () => import("./ekran/hikayeler.js"),
  kelimeler: () => import("./ekran/kelimeler.js"),
  gramer: () => import("./ekran/gramer.js"),
  ilerleme: () => import("./ekran/ilerleme.js"),
  anki: () => import("./ekran/anki.js"),
  ayarlar: () => import("./ekran/ayarlar.js"),
  sohbet: () => import("./ekran/sohbet.js"),
  temel: () => import("./ekran/temel.js"),
  metin: () => import("./ekran/metin.js"),
  "ice-aktar": () => import("./ekran/ice-aktar.js"),
  yoklama: () => import("./ekran/yoklama.js"),
};
// Hangi rota hangi üst bölümün altında görünür (aria-current). Odak modundaki rotalar bölüm almaz.
// Kenar sütununda her rotanın kendi satırı var; okuma akışı "Oku" altında görünür.
const SEKME_ESLE = { hikaye: "hikayeler", oku: "hikayeler", bitis: "hikayeler", hazirlaniyor: "hikayeler" };
// Odak modu: okuma sütunu ve tek işe odaklı ekranlar. `okuma-modu` sınıfı yalnız oku/bitiş (okuma tipografisi);
// `odak-modu` hepsinde. Test kabuğunda (`test-kabugu`) gezinme gizli, tek "Çık" var.
const OKUMA_MODU = new Set(["oku", "bitis"]);
export const ODAK_MODU = new Set(["oku", "bitis", "olcum", "temel", "yoklama"]);
const TEST_KABUGU = new Set(["olcum", "temel", "yoklama"]);
const CIK_METNI = { olcum: "Test yarıda kalır. Çıkmak istiyor musun?", yoklama: "Test yarıda kalır. Çıkmak istiyor musun?", temel: "Ders yarıda kalır. Çıkmak istiyor musun?" };

let cizimNo = 0;
let sonHash = "";
let temizlikler = [];

export function hashCoz() {
  const ham = location.hash.replace(/^#\/?/, "");
  const [yol, q = ""] = ham.split("?");
  const [rota, ...arg] = yol.split("/").filter(Boolean);
  return { rota: rota || "", arg: arg.join("/"), sorgu: new URLSearchParams(q) };
}

async function ciz() {
  const no = ++cizimNo;
  for (const t of temizlikler) { try { t(); } catch { /* ekran kapanırken hata önemsiz */ } }
  temizlikler = [];
  korumaTemizle();
  kapatHepsi();
  dahaKapat();
  odakIlerleme(null);
  document.body.classList.remove("ust-gizli");
  const kok = $("#icerik");
  let { rota, arg, sorgu } = hashCoz();
  if (!durum.baglam) return;
  if (!rota) rota = profilDilleri().length ? "bugun" : "baslangic";
  if (!ROTALAR[rota]) rota = "bugun";
  // Profil yokken menü gizlenmez ve sessizce başka sayfaya atılmaz: profil gerektiren sayfa "Önce başlangıç" boş durumunu gösterir.
  const profilsiz = !profilDilleri().length && rota !== "baslangic" && rota !== "ayarlar";
  const testKabugu = !profilsiz && TEST_KABUGU.has(rota);
  const bolum = profilsiz ? (SEKME_ESLE[rota] || rota) : ODAK_MODU.has(rota) && rota !== "oku" && rota !== "bitis" ? null : (SEKME_ESLE[rota] || rota);
  document.querySelectorAll("[data-bolum]").forEach((a) => { const s = a.dataset.bolum === bolum; a.classList.toggle("aktif", s); if (s) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  document.body.classList.toggle("okuma-modu", !profilsiz && OKUMA_MODU.has(rota));
  document.body.classList.toggle("odak-modu", !profilsiz && ODAK_MODU.has(rota));
  document.body.classList.toggle("test-kabugu", testKabugu);
  document.body.dataset.rota = rota;
  asistanSifirla(profilsiz ? null : rota); // "Sor": konuşma ve bağlam rota başına sıfırlanır; ölçüm ve yoklamada düğme yok
  $("#cik").hidden = !testKabugu;
  $("#cik").dataset.rota = rota;
  $("#marka").tabIndex = testKabugu ? -1 : 0;
  window.scrollTo(0, 0);
  if (profilsiz) {
    temizle(kok, sayfaBasligi("Önce başlangıç"), bosDurum(ONCE_BASLANGIC.metin, { metin: ONCE_BASLANGIC.dugme, tur: "birincil", onclick: () => { location.hash = ONCE_BASLANGIC.href; } }, { ikon: "dil" }));
    sayfaGirisi(kok);
    odakVer(kok);
    ankiNoktasiniGuncelle();
    return;
  }
  temizle(kok, yukleniyor());
  try {
    const modul = await ROTALAR[rota]();
    if (no !== cizimNo) return;
    const ctx = {
      arg, sorgu, aktif: () => no === cizimNo,
      kapaninca: (f) => { if (no === cizimNo) temizlikler.push(f); else f(); },
      // Kaydedilmemiş işi korur: fn() boş döndürürse sorun yok; metin ya da {metin, kaydet} döndürürse çıkışta onay paneli açılır.
      ayrilirken: (fn) => { if (no === cizimNo) korumaKur(fn); },
      // Anki'li ikinci özet geldiğinde yalnız Anki alanlarını güncelleyen işlev (ekran kapanınca kendiliğinden kalkar).
      ankiGuncel: (fn) => { if (no === cizimNo) temizlikler.push(ankiDinle(fn)); },
    };
    const t = await modul.default(kok, ctx);
    if (no !== cizimNo) { if (typeof t === "function") t(); return; }
    if (typeof t === "function") temizlikler.push(t);
    sayfaGirisi(kok);
    odakVer(kok);
  } catch (e) {
    if (no !== cizimNo) return;
    console.error(e);
    temizle(kok, hataKutusu(e, () => ciz()));
    odakVer(kok);
  }
  ankiNoktasiniGuncelle();
}

// ---------- ekran geçişi: içerik 6 px yukarı kayarak belirir (reduced-motion'da kapalı, css/kabuk.css) ----------
function sayfaGirisi(kok) {
  kok.classList.remove("sayfa-gir");
  void kok.offsetWidth; // animasyonu yeniden başlat
  kok.classList.add("sayfa-gir");
}

// ---------- odak ve sayfa başlığı (K7) ----------
function odakVer(kok) {
  const b = kok.querySelector("h1");
  document.title = b && b.textContent.trim() ? `${b.textContent.trim()} · Okur` : "Okur: Dil Öğrenmenin En Kolay Yolu";
  if (b) { b.tabIndex = -1; b.focus({ preventScroll: true }); } else kok.focus({ preventScroll: true });
}

// ---------- uygulama içi onay paneli ----------
// dugmeler: [{metin, tur, deger}]; ilk düğme birincil. Esc ya da dışı = son düğme değeri değil, "kal".
function onayPaneli(metin, dugmeler) {
  return new Promise((coz) => {
    const kutu = h("dialog", { sinif: "onay-paneli", "aria-labelledby": "onay-metin" });
    let sonuc = "kal";
    const kapat = (d) => { sonuc = d; kutu.close(); };
    kutu.append(
      h("p", { id: "onay-metin", sinif: "onay-metin" }, metin),
      h("div", { sinif: "onay-dugmeler" }, ...dugmeler.map((d) => dugme(d.metin, { tur: d.tur, onclick: () => kapat(d.deger), autofocus: d.deger === "kal" }))));
    kutu.addEventListener("close", () => { kutu.remove(); coz(sonuc); });
    document.body.append(kutu);
    kutu.showModal();
  });
}

// Ayrılma onayı: "devam" (gidilebilir) ya da "kal". Koruma yoksa sormaz.
async function ayrilmaOnayi() {
  const k = korumaSorgu();
  if (!k) return "devam";
  const dugmeler = [];
  if (k.kaydet) dugmeler.push({ metin: "Kaydet", tur: "birincil", deger: "kaydet" });
  dugmeler.push({ metin: "Kaydetmeden geç", tur: "ikincil", deger: "gec" }, { metin: "Kal", tur: k.kaydet ? "ucuncul" : "birincil", deger: "kal" });
  const d = await onayPaneli(k.metin, dugmeler);
  if (d === "gec") return "devam";
  if (d === "kaydet") {
    try { await k.kaydet(); } catch (e) { console.error(e); return "kal"; }
    return "devam";
  }
  return "kal";
}

// ---------- Daha fazla menüsü ----------
const dahaMenu = () => $("#daha-menu");
function dahaKapat() {
  const m = dahaMenu();
  if (!m || m.hidden) return;
  m.hidden = true;
  document.querySelectorAll("[data-daha]").forEach((b) => b.setAttribute("aria-expanded", "false"));
}
function dahaAc(dugme_) {
  const m = dahaMenu();
  m.hidden = false;
  document.querySelectorAll("[data-daha]").forEach((b) => b.setAttribute("aria-expanded", b === dugme_ ? "true" : "false"));
  m.querySelector("a").focus();
}
document.querySelectorAll("[data-daha]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); dahaMenu().hidden ? dahaAc(b) : dahaKapat(); }));
document.addEventListener("click", (e) => { if (!e.target.closest("#daha-menu")) dahaKapat(); });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !dahaMenu().hidden) { const b = document.querySelector('[data-daha][aria-expanded="true"]'); dahaKapat(); if (b) b.focus(); }
});

// "İçeriğe geç": hash'i değiştirmeden odağı ana alana ver (yoksa yönlendirme tetiklenir).
$("#atla").addEventListener("click", (e) => { e.preventDefault(); const k = $("#icerik"); const b = k.querySelector("h1"); (b || k).focus(); });

// Test kabuğunda "Çık" ve marka: onaylı.
$("#cik").addEventListener("click", async (e) => {
  e.preventDefault();
  const rota = e.currentTarget.dataset.rota;
  const d = await onayPaneli(CIK_METNI[rota] || "Çıkmak istiyor musun?", [{ metin: "Kal", tur: "birincil", deger: "kal" }, { metin: "Çık", tur: "ikincil", deger: "cik" }]);
  if (d === "cik") { korumaTemizle(); location.hash = "#/bugun"; }
});
$("#marka").addEventListener("click", (e) => { if (document.body.classList.contains("test-kabugu")) e.preventDefault(); });

window.addEventListener("beforeunload", (e) => { if (korumaSorgu()) { e.preventDefault(); e.returnValue = ""; } });

// ---------- "Seviyeni ölç" / "Seviyeni yeniden ölç" etiketi: ölçülmemişken "yeniden" denmez ----------
function olcumEtiketiYaz(ozet) {
  const e = olcumEtiketi(ozet);
  document.querySelectorAll("[data-olcum-etiket]").forEach((n) => { n.textContent = e; });
}

// ---------- Anki noktası ----------
let sonAnki = null;
function ankiNoktasiniGuncelle(ozet) {
  const a = $("#anki-durum");
  if (ozet && ozet.anki && ozet.anki.durum !== "kullanilmadi") sonAnki = ozet.anki.durum;
  if (ozet && "kelime_tahmini" in ozet) olcumEtiketiYaz(ozet);
  const d = sonAnki;
  const ad = d === "tamam" ? "Anki açık" : d === "erisilemedi" ? "Anki kapalı" : "Anki";
  a.replaceChildren(h("span", { sinif: "nokta-kap" }, ikon("anki"), h("span", { sinif: `nokta ${d || ""}`, "aria-hidden": "true" })), h("span", { sinif: "gezin-ad ust-metin" }, ad));
  a.setAttribute("aria-label", d === "tamam" ? "Anki açık" : d === "erisilemedi" ? "Anki kapalı, ayrıntı" : "Anki durumu");
  a.title = d === "tamam" ? "Anki bağlı" : d === "erisilemedi" ? "Anki kapalı; kart sayıları görünmüyor" : "Anki durumunu aç";
}
durum.kanca.ankiGuncelle = ankiNoktasiniGuncelle;

// ---------- iş göstergesi ----------
let izlenen = null; // {id, tur, is, gorulen}
let gostergeDongu = 0;
// Yoklama hatasında artan bekleme: bu kadar denemeden sonra gösterge gizlenir (ağ gelince bir sonraki iş yine izlenir).
export const GOSTERGE_BEKLEME = { normal: 2000, hata: [2000, 4000, 8000, 16000] };
export function gostergeCiz() {
  const g = $("#is-gosterge");
  const { rota, arg } = hashCoz();
  if (!izlenen || !izlenen.is || rota === "hazirlaniyor") {
    // Hata işinin sayfası bir kez açıldıysa gösterge bir daha çıkmaz (öğrenci sebebi gördü).
    if (izlenen && izlenen.is && rota === "hazirlaniyor" && arg === izlenen.is.id && (izlenen.is.durum === "hata" || izlenen.is.durum === "yarim_kaldi")) izlenen.gorulen = true;
    g.hidden = true;
    return;
  }
  const is = izlenen.is;
  // Hazır hikâye bir kez açıldıysa (okuma ya da bitiş) "Hazır · Oku" bir daha çıkmaz.
  if (is.sonuc && is.sonuc.hikaye_id && (rota === "oku" || rota === "bitis") && arg === is.sonuc.hikaye_id) izlenen.gorulen = true;
  if (izlenen.gorulen) { g.hidden = true; return; }
  g.hidden = false;
  if (is.durum === "bitti" && is.sonuc && is.sonuc.hikaye_id) { g.textContent = "Hazır · Oku"; g.href = `#/oku/${is.sonuc.hikaye_id}`; }
  else if (is.durum === "hata" || is.durum === "yarim_kaldi") { g.textContent = "Hikâye hazırlanamadı"; g.href = `#/hazirlaniyor/${is.id}`; }
  else if (is.durum === "iptal") { g.hidden = true; izlenen = null; }
  else { g.textContent = `Hikâye hazırlanıyor · ${sure(is.gecen_sn)}`; g.href = `#/hazirlaniyor/${is.id}`; }
}
export async function izle(id) {
  const benim = ++gostergeDongu;
  izlenen = { id, is: null, gorulen: false };
  let hatali = 0;
  for (;;) {
    if (benim !== gostergeDongu) return;
    try {
      const is = await al(`/api/is/${id}`);
      if (benim !== gostergeDongu) return;
      hatali = 0;
      if (is.tur !== "hikaye") { izlenen = null; gostergeCiz(); return; }
      izlenen.is = is; gostergeCiz();
      if (isBittiMi(is)) return;
      await bekle(GOSTERGE_BEKLEME.normal);
    } catch {
      if (benim !== gostergeDongu) return;
      hatali += 1;
      if (hatali >= GOSTERGE_BEKLEME.hata.length + 1) { izlenen = null; gostergeCiz(); return; }
      await bekle(GOSTERGE_BEKLEME.hata[hatali - 1]);
    }
  }
}
durum.kanca.izle = izle;
durum.kanca.gostergeCiz = gostergeCiz;

// ---------- açılış ----------
// Dil seçici iki yerde: kenar sütunu ve telefonun "Daha fazla" menüsü (ikisi de select[data-dil]).
function dilSecici() {
  const diller = profilDilleri();
  document.querySelectorAll(".dil-sec").forEach((k) => { k.hidden = diller.length < 2; });
  document.querySelectorAll("select[data-dil]").forEach((sec) => sec.replaceChildren(...diller.map((d) => h("option", { value: d, selected: d === durum.dil }, dilAd(d)))));
}

async function basla() {
  try {
    if (new URLSearchParams(location.search).get("mock")) await import("./mock.js");
    await baglamYenile();
  } catch (e) {
    temizle($("#icerik"), hataKutusu(e, () => location.reload()));
    return;
  }
  const denemeler = document.querySelectorAll(".deneme-etiket");
  if (durum.baglam.deneme) {
    denemeler.forEach((d) => { d.hidden = false; d.title = `Veri: ${durum.baglam.veri} · Anki: ${durum.baglam.deste_kok}::…`; });
  }
  if (new URLSearchParams(location.search).get("mock")) denemeler.forEach((d) => { d.hidden = false; d.textContent = "sahte API"; });
  dilSecici();
  asistanKur();
  document.querySelectorAll("select[data-dil]").forEach((sec) => sec.addEventListener("change", async (e) => {
    const yeni = e.target.value, eski = durum.dil;
    if (yeni === eski) return;
    dahaKapat();
    if (await ayrilmaOnayi() === "kal") { e.target.value = eski; return; }
    korumaTemizle(); durum.dil = yeni; dilSecici(); ciz();
  }));
  sonHash = location.hash;
  window.addEventListener("hashchange", async () => {
    const yeni = location.hash;
    if (yeni === sonHash) return;
    if (korumaSorgu()) {
      // adres çubuğu zaten değişti: geri al, sor, onaylanırsa yeniden git
      history.replaceState(null, "", sonHash || "#/");
      if (await ayrilmaOnayi() === "kal") return;
      korumaTemizle();
      location.hash = yeni;
      return;
    }
    sonHash = yeni;
    ciz(); gostergeCiz();
  });
  durum.kanca.yenile = async () => { await baglamYenile(); dilSecici(); };
  // süren hikâye işi varsa göstergeyi aç
  try {
    const r = await al("/api/isler", { aktif: 1 });
    const hik = (r.isler || []).find((i) => i.tur === "hikaye");
    if (hik) izle(hik.id);
  } catch { /* gösterge isteğe bağlı */ }
  await ciz();
  // sahte mod: onay panelinin görünümü (ekran görüntüsü için)
  if (ekranBayragi("onay")) onayPaneli("Kaydedilmemiş 3 karar var.", [{ metin: "Kaydet", tur: "birincil", deger: "kal" }, { metin: "Kaydetmeden geç", tur: "ikincil", deger: "kal" }, { metin: "Kal", tur: "ucuncul", deger: "kal" }]);
  // Anki noktası için Anki'li özeti arka planda al (30 sn önbellekli)
  if (durum.dil) ozetAl(true).catch(() => {});
}
basla();
