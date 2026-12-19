// "Sor" asistanı (DUZELTME-PLANI-4 AS): her ekranda aynı düğme ve panel. Tek uç: POST /api/asistan.
// Konuşma yalnız sayfa belleğinde durur; rota değişince sıfırlanır. Kayıt yazmaz, depoya yazmaz.
// Ekranlar yalnız bağlamı bildirir: asistanBaglami({ hikaye_id, cumle_id }) ya da asistanBaglami({ kural_id }).
import { kapatHepsi } from "./popover.js";
import { h, temizle } from "../dom.js";
import { gonder, isBekle } from "../api.js";
import { durum } from "../durum.js";
import { ikon } from "./ikon.js";
import { ogrenciHataMetni } from "./ui.js";

// Öğrencinin cevap sızdırmaması gereken ekranlar (seviye testi ve "Bildiklerimi sına").
const GIZLI = new Set(["olcum", "yoklama"]);
const GECMIS_KULLANILAN = 8;
const MESAJ_EN_COK = 1000;
const EKRAN_AD = {
  bugun: "Bugün", baslangic: "Başlangıç", hikaye: "Yeni hikâye", hazirlaniyor: "Hikâye hazırlanıyor", oku: "Okuma", bitis: "Bitiş",
  hikayeler: "Hikâyeler", kelimeler: "Kelimeler", gramer: "Gramer", ilerleme: "İlerleme", anki: "Anki", ayarlar: "Ayarlar",
  sohbet: "Sohbet", temel: "Temel kelimeler", metin: "Kendi metnin", "ice-aktar": "Listeni içe aktar",
};

// ---------- durum (yalnız bellek) ----------
let rota = null;
let baglam = {};
let mesajlar = [];
let bekliyor = false;
let kontrol = { durdu: false };
let ui = null; // {kok, dugme, panel, baslik, satir, liste, alan, gonder}

export const gizliMi = (r) => GIZLI.has(r);
export const asistanDurumu = () => ({ rota, baglam: { ...baglam }, mesajlar: mesajlar.map((m) => ({ ...m })) });
export const asistanMesajEkle = (rol, metin) => { mesajlar.push({ rol, metin }); };

export function baglamSatiri() {
  if (baglam.cumle_id) return "Bu cümle";
  if (baglam.hikaye_id) return "Bu hikâye";
  if (baglam.kural_id) return "Bu kural";
  return EKRAN_AD[rota] || rota || "";
}

// Ekran bağlamı bildirir; null/undefined değer o alanı kaldırır. Konuşmayı sıfırlamaz.
export function asistanBaglami(b) {
  for (const [k, v] of Object.entries(b || {})) { if (v === null || v === undefined) delete baglam[k]; else baglam[k] = v; }
  if (ui) bagliCiz();
}

// İstek gövdesi: `ekran` rota adıdır; bağlam alanları yalnız varsa girer; `gecmis` son 8 mesajdır (yeni mesaj hariç).
export function istekGovdesi(dil, mesaj) {
  const g = { dil, ekran: rota };
  if (baglam.hikaye_id) { g.hikaye_id = baglam.hikaye_id; if (baglam.cumle_id) g.cumle_id = baglam.cumle_id; }
  if (baglam.kural_id) g.kural_id = baglam.kural_id;
  g.gecmis = mesajlar.slice(-GECMIS_KULLANILAN).map((m) => ({ rol: m.rol, metin: m.metin }));
  g.mesaj = mesaj;
  return g;
}

// Rota değişti (ya da dil/yeniden çizim): bağlam ve konuşma sıfırlanır, bekleyen cevap bırakılır, panel kapanır.
export function asistanSifirla(yeniRota) {
  rota = yeniRota || null;
  baglam = {};
  mesajlar = [];
  bekliyor = false;
  kontrol.durdu = true;
  kontrol = { durdu: false };
  if (ui) { kapat(false); gorunumGuncelle(); bagliCiz(); mesajlariCiz(); }
}

// ---------- görünüm ----------
function gorunumGuncelle() {
  const gizli = !rota || GIZLI.has(rota);
  ui.dugme.hidden = gizli;
  if (gizli) kapat(false);
}
function bagliCiz() { ui.satir.textContent = baglamSatiri(); }

function mesajlariCiz() {
  const cocuk = mesajlar.map((m) => h("div", { sinif: `sor-mesaj sor-${m.rol}` },
    h("span", { sinif: "sor-kim" }, m.rol === "ben" ? "Sen" : "Sor"), h("p", { sinif: "sor-metin" }, m.metin)));
  if (!mesajlar.length) cocuk.push(h("p", { sinif: "sor-bos" }, "Bu ekranla ilgili aklına takılanı sorabilirsin."));
  if (bekliyor) cocuk.push(h("p", { sinif: "sor-yaziyor", role: "status" }, "Yazıyor…"));
  temizle(ui.liste, ...cocuk);
  ui.liste.scrollTop = ui.liste.scrollHeight;
}

// Okurken yüzen düğme metni örtmesin. Aynı düğmeyi üst satıra taşı.
export function okumaAsistani(ust, ctx) {
  if (!ui) return;
  ust.append(ui.dugme);
  ctx.kapaninca(() => ui.kok.prepend(ui.dugme));
}

function ac() {
  if (!ui || ui.dugme.hidden) return;
  kapatHepsi();
  ui.panel.hidden = false;
  document.body.classList.add("sor-acik");
  ui.dugme.setAttribute("aria-expanded", "true");
  bagliCiz();
  mesajlariCiz();
  ui.alan.focus();
}
function kapat(odak = true) {
  if (!ui || ui.panel.hidden) return;
  ui.panel.hidden = true;
  document.body.classList.remove("sor-acik");
  ui.dugme.setAttribute("aria-expanded", "false");
  if (odak) ui.dugme.focus();
}

async function yolla() {
  const metin = ui.alan.value.trim();
  if (!metin || bekliyor) return;
  const benim = kontrol;
  const govde = istekGovdesi(durum.dil, metin.slice(0, MESAJ_EN_COK));
  asistanMesajEkle("ben", metin);
  ui.alan.value = "";
  bekliyor = true;
  ui.gonder.disabled = true;
  mesajlariCiz();
  let cevap;
  try {
    const r = await gonder("/api/asistan", govde);
    const is = await isBekle(r.is_id, null, benim);
    if (!is) return; // rota değişti: bu konuşma artık yok
    cevap = is.durum === "bitti" && is.sonuc && is.sonuc.metin ? { metin: is.sonuc.metin } : { hata: is.hata && is.hata.mesaj ? is.hata.mesaj : "Şu an cevap alınamadı. Biraz sonra tekrar dene." };
  } catch (e) {
    if (benim.durdu) return;
    cevap = { hata: ogrenciHataMetni(e) };
  }
  if (benim.durdu) return;
  bekliyor = false;
  ui.gonder.disabled = false;
  // Hata konuşmaya girmez (geçmişe gönderilmez): panelde kısa bir uyarı olarak görünür.
  if (cevap.metin) asistanMesajEkle("asistan", cevap.metin);
  mesajlariCiz();
  if (cevap.hata) ui.liste.append(h("p", { sinif: "sor-hata", role: "alert" }, cevap.hata));
  ui.liste.scrollTop = ui.liste.scrollHeight;
  ui.alan.focus();
}

// Bir kez çağrılır (ana.js). Düğme ve panel gövdeye eklenir; her ekranda aynıdır.
export function asistanKur(kok = document.getElementById("asistan") || document.body) {
  if (ui) return;
  const dugme = h("button", { type: "button", sinif: "sor-dugme", "aria-expanded": "false", "aria-controls": "sor-panel", hidden: true }, ikon("sohbet"), h("span", null, "Sor"));
  const satir = h("p", { sinif: "sor-baglam" });
  const alan = h("textarea", { sinif: "sor-alan", rows: 2, maxlength: String(MESAJ_EN_COK), "aria-label": "Sorun", placeholder: "Sorunu yaz" });
  const gonderDugme = h("button", { type: "submit", sinif: "dugme birincil" }, "Gönder");
  const liste = h("div", { sinif: "sor-liste", "aria-live": "polite" });
  const kapatDugme = h("button", { type: "button", sinif: "ikon-dugme", "aria-label": "Kapat", onclick: () => kapat() }, ikon("kapat"));
  const form = h("form", { sinif: "sor-form", onsubmit: (e) => { e.preventDefault(); yolla(); } }, alan, gonderDugme);
  const panel = h("aside", { sinif: "sor-panel", id: "sor-panel", role: "dialog", "aria-label": "Sor", hidden: true },
    h("div", { sinif: "sor-ust" }, h("div", null, h("h2", { sinif: "sor-baslik" }, "Sor"), satir), kapatDugme), liste, form);
  dugme.addEventListener("click", () => (panel.hidden ? ac() : kapat()));
  alan.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); yolla(); } });
  panel.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); kapat(); } });
  kok.append(dugme, panel);
  ui = { kok, dugme, panel, satir, liste, alan, gonder: gonderDugme };
  gorunumGuncelle();
  bagliCiz();
}
