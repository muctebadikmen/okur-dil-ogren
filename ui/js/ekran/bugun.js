// Bugün: tek büyük "sıradaki adım" (tek birincil düğme), altında en çok iki sakin satır, sonra hafta / seviye / Anki özeti.
// Önce Anki'siz özetle çizilir; Anki'li ikinci yanıt yalnız Anki alanlarını (Anki satırı, Anki'ye bağlı öneriler) yerinde günceller.
import { h, temizle } from "../dom.js";
import { durum, ozetAl, dilAd } from "../durum.js";
import { sayi, tarih, tahmin } from "../bicim.js";
import { siradakiKartlari, siradakiAnahtar } from "../bilesen/siradaki.js";
import { sayiSatiri, hataKutusu, sayfaBasligi, dugme } from "../bilesen/ui.js";
import { sohbetGirisKarti } from "./sohbet.js";
import { al } from "../api.js";
import { ikon } from "../bilesen/ikon.js";

const EN_COK_KART = 3;

// "1 gün okuma ya da tekrar · hedef 4": sayılar araç alanlarından. Anki okunmadıysa (aktif_gun_anki_dahil: false)
// yalnız tekrar yapılan günler sayılamadı; bunu söyler. bekleniyor: Anki'li yanıt gelmeden ilk çizim; gün sayısı Anki
// tekrarını içermiyorsa Anki'li yanıtta değişebilir, o yüzden sayı yazılmaz (ANKI-ONCE).
export const haftaMetni = (hf, bekleniyor = false) => (hf.aktif_gun_anki_dahil === false && bekleniyor
  ? `Alınıyor… · hedef ${sayi(hf.hedef_gun)}`
  : `${sayi(hf.aktif_gun)} gün okuma ya da tekrar · hedef ${sayi(hf.hedef_gun)}`
    + (hf.aktif_gun_anki_dahil === false ? " · Anki tekrarı bilinmiyor" : ""));

// Sunucu Anki'siz oturumdaysa (--anki-yok) "Anki'ye gönder" önerisi gösterilmez: düğmesi yalnız hata paneline gider.
// Araç öneriyi tutar (sohbet yolunda --anki-yok "şimdi sorma" demektir); ayıklama yalnız bu oturum içindir.
export function gorunurOneriler(o, ankiYok = !!(durum.baglam && durum.baglam.anki_yok)) {
  if (!ankiYok || !o) return o;
  return { ...o, siradaki: (o.siradaki || []).filter((s) => s.eylem !== "anki_gonder") };
}

// Ölçüm var mı: kelime tahmini ya da kayıtlı seviyesi olan dil ölçülmüştür. Etiketler buna göre: ölçülmemişken "yeniden" denmez, hikâye sözü verilmez.
export const olculduMu = (o) => !!(o && (o.kelime_tahmini || o.seviye));
export const olcumEtiketi = (o) => (olculduMu(o) ? "Seviyeni yeniden ölç" : "Seviyeni ölç");

// İlgi alanı boşsa (Başlangıç yarıda kaldıysa) Bugün'de bir kez önerilir; görüldü bilgisi bu tarayıcıda tutulur.
export const ilgiOnerisiGoster = (profil, goruldu) => !goruldu && !((profil && profil.ilgi_alanlari) || []).length;
const ILGI_ANAHTAR = "okur.ilgiOnerisi";
const ilgiGoruldu = () => { try { return localStorage.getItem(ILGI_ANAHTAR) === "1"; } catch { return false; } };
const ilgiGorulduYaz = () => { try { localStorage.setItem(ILGI_ANAHTAR, "1"); } catch { /* depolama yok: öneri yine görünür */ } };

function ilgiOnerisi() {
  const profil = durum.baglam && durum.baglam.profil;
  if (!ilgiOnerisiGoster(profil, ilgiGoruldu())) return null;
  const kap = h("section", { sinif: "bugun-ilgi", "aria-label": "İlgi alanları" });
  kap.append(h("p", null, "Hikâyelerin konuları ilgi alanlarından seçilir; henüz bir şey seçmedin."),
    h("div", { sinif: "dugme-satir" },
      h("a", { href: "#/ayarlar?ilgi=1", sinif: "dugme ikincil", onclick: ilgiGorulduYaz }, "İlgi alanlarını seç"),
      dugme("Şimdi değil", { tur: "ucuncul", onclick: () => { ilgiGorulduYaz(); kap.remove(); } })));
  return kap;
}

// "Sıradaki" kartlarının altında tek satır: sıradaki gramer kuralı (`GET /api/gramer` `siradaki`). Kural Gramer'de öğrenilir.
// Sıradaki kural yoksa ya da dilin gramer verisi yoksa satır yok.
export function gramerSatiri(r) {
  const sd = r && r.destek && r.siradaki;
  return sd ? { metin: `Sıradaki gramer kuralı: ${sd.ad}`, href: `#/gramer/${encodeURIComponent(sd.id)}`, eylem: "Öğren" } : null;
}
function gramerSatirCiz(yer, r) {
  const g = gramerSatiri(r);
  if (!g) { temizle(yer); return; }
  temizle(yer, h("div", { sinif: "siradaki satir-adim gramer-satir-adim" },
    h("span", { sinif: "satir-ikon" }, ikon("kalem")), h("span", { sinif: "siradaki-metin" }, g.metin),
    h("a", { href: g.href, sinif: "dugme kucuk-dugme bag-dugme" }, g.eylem)));
}

export function haftaOzeti(hf, bekleniyor = false) {
  const sayiYok = bekleniyor && hf.aktif_gun_anki_dahil === false;
  return [haftaMetni(hf, bekleniyor), hf.hedef_gun > 0 && !sayiYok
    ? h("progress", { sinif: "hafta-cizgi", max: hf.hedef_gun, value: hf.aktif_gun, "aria-hidden": "true" })
    : null];
}

function seviyeMetni(o) {
  if (!o.seviye) return h("span", null, "Henüz ölçülmedi · ", h("a", { href: "#/olcum" }, "Seviyeni ölç"));
  const t = o.kelime_tahmini;
  return h("span", null, `Okuma ${o.seviye.okuma}`, t ? h("span", { sinif: "soluk" }, ` · kelime ${tahmin(t)}`) : null);
}

function ankiMetni(a, bekleniyor) {
  if (a.durum === "tamam") return `Bugün ${sayi(a.bugun.toplam)} kart${a.bugun.tahmini_dk !== null && a.bugun.tahmini_dk !== undefined ? ` · ≈ ${sayi(a.bugun.tahmini_dk)} dk` : ""}`;
  if (a.durum === "erisilemedi") return h("span", null, "Anki kapalı · ", h("a", { href: "#/anki" }, "Anki'yi aç"));
  return h("span", { sinif: "soluk" }, bekleniyor ? "Alınıyor…" : "Kullanılmıyor");
}

export default async function bugun(kok, ctx) {
  async function yukle() {
    let ilk;
    try { ilk = await ozetAl(false); }
    catch (e) { if (ctx.aktif()) temizle(kok, sayfaBasligi("Bugün"), hataKutusu(e, yukle)); return; }
    if (!ctx.aktif()) return;
    if (ilk.bos) { location.replace("#/baslangic"); return; }

    const gramerYer = h("div", { sinif: "bugun-gramer" });
    const kartlar = h("section", { sinif: "bugun-siradaki", "aria-label": "Sıradaki" }, ...siradakiKartlari(gorunurOneriler(ilk), { en: EN_COK_KART }), gramerYer);
    al("/api/gramer", { dil: durum.dil }).then((r) => { if (ctx.aktif()) gramerSatirCiz(gramerYer, r); }).catch(() => { /* satır isteğe bağlı: hata olursa görünmez */ });
    let anahtar = siradakiAnahtar(gorunurOneriler(ilk), EN_COK_KART);
    const ankiYer = h("span");
    // Anki'siz oturumda (--anki-yok) ikinci yanıt da Anki'siz: beklenecek bir şey yok, ilk çizim son hâldir.
    const ankiBekleniyor = !(durum.baglam && durum.baglam.anki_yok);
    const haftaYer = h("span", null, haftaOzeti(ilk.bu_hafta, ankiBekleniyor));
    temizle(ankiYer, ankiMetni(ilk.anki || {}, ankiBekleniyor));
    temizle(kok,
      sayfaBasligi("Bugün", { alt: `${dilAd(durum.dil)} · ${tarih(ilk.gun)}` }),
      kartlar,
      ilgiOnerisi(),
      h("section", { sinif: "bugun-ozet", "aria-label": "Durum" }, sayiSatiri([
        [ilk.bu_hafta.ilk_hafta ? "İlk haftan" : "Bu hafta", haftaYer],
        ["Seviye", seviyeMetni(ilk)],
        ["Anki", ankiYer],
      ], { ek: "yatay" })),
      sohbetGirisKarti());

    // Anki'li yanıt: Anki satırı yerinde; öneri sırası değiştiyse (ör. Anki tekrar önerisi eklendiyse) kartlar yenilenir,
    // ama kullanıcı o sırada kartların içindeyse (odak ya da açık gönderme akışı) dokunulmaz.
    ctx.ankiGuncel((ham) => {
      const o = gorunurOneriler(ham);
      temizle(ankiYer, ankiMetni(o.anki || {}, false));
      if (o.bu_hafta) temizle(haftaYer, haftaOzeti(o.bu_hafta));
      const yeni = siradakiAnahtar(o, EN_COK_KART);
      if (yeni !== anahtar && !kartlar.contains(document.activeElement)) {
        anahtar = yeni;
        temizle(kartlar, ...siradakiKartlari(o, { en: EN_COK_KART }), gramerYer);
      }
    });
    ozetAl(true).catch(() => {
      if (!ctx.aktif()) return;
      temizle(ankiYer, h("span", { sinif: "soluk" }, "Alınamadı"));
      temizle(haftaYer, haftaOzeti(ilk.bu_hafta));
    });
  }

  await yukle();
}
