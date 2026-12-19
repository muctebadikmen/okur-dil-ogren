// Anki'ye gönderme: bekleyen kelimelerin tek düğmeyle gönderilmesi, ilerleme, sonuç ve "Anki kapalı" durumu.
// ankiGonderSeridi({sonra}): bekleyen sayısını kendisi alır ve gösterir (Kelimeler ekranı).
// ankiGonderDugmesi(n, {sonra}): sayı bilinen ekranlar için yalnız düğme (+ ilerleme ve sonuç alanı).
// Akış: hazır → "Anki kontrol ediliyor…" → (açık) gönderiliyor + belirsiz çizgi → sonuç satırı
//                                      → (kapalı) uyarı paneli: "Anki'yi aç ve gönder" · "Şimdi değil".
// Kart başına ilerleme yok (araç ara çıktı vermez): çizgi belirsizdir, süre sayılır.
import { h, temizle } from "../dom.js";
import { ozetAl, ozetSil } from "../durum.js";
import { sayi, sure } from "../bicim.js";
import { dugme, panel, iskelet } from "./ui.js";
import { ankiGonder } from "./is.js";
import { ankiMetniTemizle } from "../ekran/anki.js";

// Sonuç satırı aracın ozet alanından aynen: "Anki'ye eklendi: 3 · zaten vardı: 0 · hata: 0" (+ "sessiz eklenen: 1").
export function ankiSonucMetni(sonuc) {
  const o = (sonuc && sonuc.ozet) || {};
  const parca = [`Anki'ye eklendi: ${sayi(o.eklendi ?? 0)}`, `zaten vardı: ${sayi(o.zaten_var ?? 0)}`, `hata: ${sayi(o.hata ?? 0)}`];
  if (o.sessiz) parca.push(`sessiz eklenen: ${sayi(o.sessiz)}`);
  return parca.join(" · ");
}

const bekleyenSayisi = (o) => (o && o.anki_bekleyen && o.anki_bekleyen.kelime) || 0;

function kur({ n = null, sonra = null, serit = false, tur = "birincil" } = {}) {
  const ust = h("div", { sinif: "anki-gonder-ust" });
  const alt = h("div", { sinif: "anki-gonder-alt", role: "status", "aria-live": "polite", tabindex: "-1" });
  const kok = h("section", { sinif: "anki-gonder" + (serit ? " serit" : ""), "aria-label": "Anki'ye gönderme" }, ust, alt);
  const kontrol = { get durdu() { return !kok.isConnected; } };
  let bekleyen = n;
  let yuklemeHatasi = null;
  let mesgul = false;
  let panelAcik = false;

  const ustCiz = () => {
    kok.classList.toggle("bekliyor", bekleyen > 0);
    if (yuklemeHatasi) {
      temizle(ust, panel("uyari", h("p", null, "Bekleyen kelime sayısı alınamadı."),
        h("div", { sinif: "dugme-satir" }, dugme("Tekrar dene", { onclick: yenile }))));
      return;
    }
    if (bekleyen === null) { temizle(ust, iskelet(1)); return; }
    const d = bekleyen > 0 && !mesgul && !panelAcik
      ? dugme(`Gönderilmeyenleri Anki'ye gönder (${sayi(bekleyen)})`, { tur, onclick: () => baslat(false) })
      : null;
    if (serit) {
      temizle(ust, bekleyen > 0
        ? h("p", { sinif: "anki-gonder-metin" }, `Anki'ye gönderilmedi: ${sayi(bekleyen)} kelime`)
        : h("p", { sinif: "anki-gonder-metin soluk" }, "Anki'ye gönderilmeyi bekleyen kelime yok."), d);
    } else {
      temizle(ust, d);
    }
  };

  async function yenile() {
    yuklemeHatasi = null;
    try { bekleyen = bekleyenSayisi(await ozetAl(false)); }
    catch (e) { if (bekleyen === null) yuklemeHatasi = e; }
    ustCiz();
  }

  const paneliGoster = (p, odak = true) => {
    panelAcik = true;
    temizle(alt, p);
    ustCiz();
    const ilk = alt.querySelector("button");
    if (odak && ilk) ilk.focus();
  };
  const kapat = () => { panelAcik = false; temizle(alt); ustCiz(); };

  const kapaliPaneli = (acilabilir, mesaj) => paneliGoster(panel("uyari",
    h("p", null, acilabilir ? "Anki kapalı. Kelimelerin kayıtlı. Şimdi gönderebilir veya daha sonra Kelimeler ekranından devam edebilirsin." : mesaj),
    h("div", { sinif: "dugme-satir" },
      acilabilir ? dugme("Anki'yi aç ve gönder", { tur: "birincil", onclick: () => baslat(true) }) : null,
      dugme(acilabilir ? "Şimdi değil" : "Kapat", { onclick: kapat }))));

  async function baslat(ac) {
    if (mesgul) return;
    mesgul = true;
    panelAcik = false;
    const n0 = bekleyen;
    let adim = ac ? "anki_ac" : "kontrol";
    let adimBas = Date.now();
    const etiket = h("span", null);
    const sureYer = h("span", { sinif: "is-suresi", "aria-live": "off" });
    const durumCiz = () => {
      const sn = Math.floor((Date.now() - adimBas) / 1000);
      if (adim === "kontrol") { etiket.textContent = "Anki kontrol ediliyor…"; sureYer.textContent = ""; return; }
      if (adim === "anki_ac") { etiket.textContent = "Anki açılıyor"; sureYer.textContent = ` · ${sure(sn)} (en çok ≈ 40 sn)`; return; }
      etiket.textContent = `${sayi(n0)} kelime Anki'ye gönderiliyor`; sureYer.textContent = ` · ${sure(sn)}`;
    };
    durumCiz();
    temizle(alt, h("p", { sinif: "anki-gonder-durum" }, etiket, sureYer),
      h("div", { sinif: "belirsiz-cizgi", role: "progressbar", "aria-label": "Anki'ye gönderiliyor" }, h("span")));
    ustCiz();
    alt.focus({ preventScroll: true });
    try {
      const sonuc = await ankiGonder({
        ac, kontrol,
        ilerleme: (is) => {
          const yeni = is.asama || (ac ? "anki_ac" : "anki");
          if (yeni !== adim) { adim = yeni; adimBas = Date.now(); }
          durumCiz();
        },
      });
      mesgul = false;
      if (sonuc === null) return; // ekran kapandı
      ozetSil();
      const o = sonuc.ozet || {};
      temizle(alt, panel(o.hata ? "uyari" : "bilgi", h("p", null, ankiSonucMetni(sonuc)),
        o.hata ? h("p", { sinif: "kucuk" }, "Gönderilemeyenler kayıtlı kalır; birazdan tekrar deneyebilirsin.") : null));
      await yenile();
      if (sonra) await sonra(sonuc);
    } catch (e) {
      mesgul = false;
      if (e.kod === "anki_yok" && !ac) kapaliPaneli(!!(e.ayrinti && e.ayrinti.acilabilir), ankiMetniTemizle(e.message));
      else if (e.kod === "anki_yok") {
        paneliGoster(panel("uyari", h("p", null, "Anki açılamadı. Anki'yi kendin açıp tekrar dene; kelimelerin kayıtlı."),
          h("div", { sinif: "dugme-satir" }, dugme("Tekrar dene", { tur: "birincil", onclick: () => baslat(true) }), dugme("Şimdi değil", { onclick: kapat }))));
      } else {
        paneliGoster(panel("hata", h("p", null, ankiMetniTemizle(e.message) || "Anki'ye gönderilemedi."),
          h("div", { sinif: "dugme-satir" }, dugme("Tekrar dene", { tur: "birincil", onclick: () => baslat(ac) }), dugme("Kapat", { onclick: kapat }))));
      }
    }
  }

  kok.yenile = yenile;
  if (bekleyen === null) yenile(); else ustCiz();
  return kok;
}

export const ankiGonderSeridi = ({ sonra = null, n = null, tur = "birincil" } = {}) => kur({ n, sonra, serit: true, tur });
// tur: ekranda başka bir birincil düğme varsa "ikincil" verilir (ekranda tek birincil).
export const ankiGonderDugmesi = (n, { sonra = null, tur = "birincil" } = {}) => kur({ n: n ?? 0, sonra, serit: false, tur });
