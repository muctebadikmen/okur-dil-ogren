// İlerleme: kayit.py ozet çıktısının alanları olduğu gibi. Ön yüz hesap yapmaz; sayılar sayi() ile biçimlenir.
// Önce Anki'siz özetle çizilir; Anki'li ikinci yanıt yalnız Anki'ye bağlı alanları yerinde günceller.
import { h, temizle } from "../dom.js";
import { ozetAl, durum } from "../durum.js";
import { sayi, tarih, gunAd, DURUM_SIRA, NASILDI_AD, ANKI_AD } from "../bicim.js";
import { siradakiKartlari, siradakiAnahtar } from "../bilesen/siradaki.js";
import { seviyeOneriDugmeleri } from "../bilesen/seviye-oneri.js";
import { durumEtiketi, ankiEtiketi } from "../bilesen/etiket.js";
import { sayiSatiri, panel, iskelet, bosDurum, hataKutusu, dugme, sayfaBasligi, bolum, listeSatiri, satirListesi } from "../bilesen/ui.js";
import { ekranBayragi } from "../mock/bayrak.js";
import { haftaOzeti, gorunurOneriler, olculduMu } from "./bugun.js";

const dk = (x) => `≈ ${sayi(x)} dk`;
const yoksa = (x) => (x === null || x === undefined);
// Anki'den gelen sayılar: araç Anki okunmadıysa null verir; 0 gibi gösterilmez. bekleniyor: Anki'li yanıt gelmedi.
export const kelimeSayisi = (n, bekleniyor = false) => (yoksa(n) ? (bekleniyor ? "…" : "bilinmiyor") : sayi(n));
export const tekrarDk = (x) => (yoksa(x) ? "bilinmiyor" : dk(x));
// Hedef kapsama araçtan gelir (yüzde sayısı); öğrenciye cümleyle söylenir. Aralık tek değere inerse (alt == ust) hiç yazılmaz.
export const kapsamaMetni = (yuzde) => `Hikâyedeki kelimelerin yaklaşık %${sayi(yuzde)}'sini bilmen hedefleniyor`;
export const aralikMetni = (t) => (t && !yoksa(t.alt) && !yoksa(t.ust) && t.alt !== t.ust ? ` · aralık ${sayi(t.alt)}-${sayi(t.ust)}` : "");

function seviyeBolumu(o, yenile) {
  const s = o.seviye, t = o.kelime_tahmini;
  const aralik = aralikMetni(t);
  return bolum("Seviye tahmini", { ek: "rapor" },
    h("p", { sinif: t ? "gosterim" : "soluk" }, t ? `≈ ${sayi(t.deger)}` : "Henüz tahmin yok"),
    t ? h("p", { sinif: "soluk rapor-alt" }, `kelime${aralik}`) : null,
    sayiSatiri([
      ["Okuma seviyesi", s ? s.okuma : "henüz ölçülmedi"],
      s ? ["Kelime · gramer", `${s.kelime} · ${s.gramer}`] : null,
    ].filter(Boolean), { ek: "yatay uc" }),
    h("p", { sinif: "soluk kucuk" }, kapsamaMetni(o.zorluk.kapsama_hedefi)),
    seviyeOneriDugmeleri(o, yenile),
    h("p", { sinif: "rapor-baglanti" }, h("a", { sinif: "eylem-baglanti", href: "#/olcum?yeniden=1" }, olculduMu(o) ? "Seviyeni yeniden ölç" : "Seviyeni ölç")),
    h("details", null, h("summary", null, "Nasıl hesaplanıyor?"),
      t ? h("p", null, t.aciklama) : null,
      h("p", null, "Başlangıç değeri seviye testinden gelir ve okuduğun her hikâyeden sonra baktığın kelimelere göre en çok %10 güncellenir. Üstüne bildiğini söylediğin kelimeler ve Anki'de 21 günden uzun aralıklı kartlar eklenir, testte bilmediğin yaygın kelimeler düşülür. Okuma seviyesi, kelime ve gramer seviyesinin düşük olanıdır; yalnız sen onaylarsan değişir.")));
}

function haftaBolumu(o, tekrarDkYer, tekrarKartYer, haftaYer) {
  const hf = o.bu_hafta;
  return bolum(hf.ilk_hafta ? "İlk haftan" : "Bu hafta", { ek: "rapor" },
    h("p", { sinif: "soluk rapor-alt" }, haftaYer),
    sayiSatiri([
      ["Biten metin", hf.biten_metin],
      ["Okuma", dk(hf.okuma_dk)],
      ["Tekrar", tekrarDkYer],
      ["Tekrar edilen kart", tekrarKartYer],
    ], { ek: "yatay dort" }),
    h("details", null, h("summary", null, "Nasıl hesaplanıyor?"),
      h("p", null, `Okuma ya da tekrar günü: o gün bir metin bitirdin ya da okuma ve tekrar toplamı en az 5 dakika. Hedef, haftalık gün hedefindir (${sayi(hf.hedef_gun)} gün); hedefi tutturamadığın hafta bir şeyi sıfırlamaz.`)));
}

function kelimeSatirlari(o, bekleniyor = false) {
  const k = o.kelimeler;
  const satirlar = DURUM_SIRA.filter((x) => x !== "askida" || k.askida).map((x) => [durumEtiketi(x), kelimeSayisi(k[x], bekleniyor)]);
  const bek = o.anki_bekleyen && o.anki_bekleyen.kelime;
  if (bek) satirlar.push([ankiEtiketi("gonderilmedi"), bek]);
  return [
    sayiSatiri(satirlar, { ek: "yatay dort kelime-durum" }),
    bek ? h("p", { sinif: "kucuk" }, h("a", { sinif: "eylem-baglanti", href: "#/kelimeler?anki=gonderilmedi" }, `${ANKI_AD.gonderilmedi} olanları göster`)) : null,
  ];
}

function ankiKarti(a) {
  if (a.durum === "tamam") {
    return [
      sayiSatiri([
        ["Bugün", a.bugun.toplam], ["Yeni", a.bugun.yeni], ["Öğrenme", a.bugun.ogrenme], ["Tekrar", a.bugun.tekrar],
        ["Bugün çözülen", a.bugun_cozulen_kart], ["Yarın", a.yarin_vadeli],
      ], { ek: "yatay uc" }),
      h("p", { sinif: "soluk kucuk rapor-alt" }, `Deste: ${a.deste} · `, h("a", { href: "#/anki" }, "Anki ekranı")),
    ];
  }
  if (a.durum === "erisilemedi") return [h("p", { sinif: "soluk" }, "Anki kapalı; bugünkü kartlar görünmüyor. ", h("a", { href: "#/anki" }, "Anki'yi aç"))];
  return [h("p", { sinif: "soluk" }, "Anki kullanılmıyor.")];
}

function gunlukTekrar(a) {
  if (a.durum === "erisilemedi") return h("p", { sinif: "soluk" }, "Anki kapalı.");
  if (a.durum !== "tamam") return h("p", { sinif: "soluk" }, "Anki kullanılmıyor.");
  const l = a.gunluk_tekrar || [];
  if (!l.length) return h("p", { sinif: "soluk" }, "Son günlerde Anki'de tekrar yok.");
  return h("table", null,
    h("caption", { sinif: "gizli" }, "Son günlerin Anki tekrarları"),
    h("thead", null, h("tr", null, h("th", { scope: "col" }, "Gün"), h("th", { scope: "col", sinif: "sayi" }, "Tekrar"), h("th", { scope: "col", sinif: "sayi" }, "Dakika"))),
    h("tbody", null, l.slice(0, 14).map((g) => h("tr", null, h("td", null, gunAd(g.gun)), h("td", { sinif: "sayi" }, sayi(g.tekrar)), h("td", { sinif: "sayi" }, sayi(g.sure_dk))))));
}

function gecmis(o) {
  const l = o.okuma_gecmisi || [];
  if (!l.length) {
    return olculduMu(o)
      ? bosDurum("Henüz bitirilmiş metin yok.", { metin: "Yeni hikâye", onclick: () => { location.hash = "#/hikaye/yeni"; } })
      : bosDurum("Henüz bitirilmiş metin yok. Hikâye için önce seviyeni ölçelim.", { metin: "Seviyeni ölç", onclick: () => { location.hash = "#/olcum"; } });
  }
  return satirListesi(l.slice(0, 10).map((r) => listeSatiri({
    baslik: r.baslik || r.hikaye_id, lang: durum.dil, href: `#/oku/${r.hikaye_id}`, ek: "rapor-satir",
    alt: `${tarih(r.bitis)}${r.sure_dk ? ` · ≈ ${sayi(r.sure_dk)} dk` : ""} · baktığın ${sayi(r.bakilan)} kelime${r.nasildi ? ` · ${NASILDI_AD[r.nasildi]}` : ""}${r.tekrar_okuma ? " · tekrar okuma" : ""}`,
  })), { etiket: "Okuma geçmişi" });
}

export default async function ilerleme(kok, ctx) {
  async function yukle() {
    let ilk;
    try { ilk = await ozetAl(false); }
    catch (e) { if (ctx.aktif()) temizle(kok, h("h1", null, "İlerleme"), hataKutusu(e, yukle)); return; }
    if (!ctx.aktif()) return;
    if (ilk.bos) { location.replace("#/baslangic"); return; }

    const notYer = h("div");
    const tekrarDkYer = h("span");
    const tekrarKartYer = h("span");
    const kelimeYer = h("div");
    const ankiYer = h("div");
    const gunlukYer = h("div");
    const siradakiYer = h("div");
    const haftaYer = h("span", null, haftaOzeti(ilk.bu_hafta, true));
    let anahtar = siradakiAnahtar(gorunurOneriler(ilk));

    const ankiKaydi = (ham) => {
      const o = gorunurOneriler(ham);
      const a = o.anki || {};
      temizle(notYer, a.durum === "erisilemedi"
        ? panel("uyari", h("p", null, "Anki kapalı ya da ulaşılamadı: kart sayıları ve aşamalar gösterilemiyor. Anki'yi açınca yeniden bak."), h("a", { href: "#/anki" }, "Anki'yi aç"))
        : null);
      // Tekrar süresi ve kart sayısı Anki'den gelir; Anki okunmadıysa araç null verir: "bilinmiyor" (0 dakika demek olmaz).
      temizle(tekrarDkYer, a.durum === "tamam" ? tekrarDk(o.bu_hafta.tekrar_dk) : "bilinmiyor");
      temizle(tekrarKartYer, a.durum === "tamam" ? kelimeSayisi(o.bu_hafta.tekrar_edilen_kart) : "bilinmiyor");
      temizle(haftaYer, haftaOzeti(o.bu_hafta));
      temizle(kelimeYer, ...kelimeSatirlari(o));
      temizle(ankiYer, ...ankiKarti(a));
      temizle(gunlukYer, gunlukTekrar(a));
      const yeni = siradakiAnahtar(o);
      if (yeni !== anahtar && !siradakiYer.contains(document.activeElement)) {
        anahtar = yeni;
        temizle(siradakiYer, ...siradakiKartlari(o));
      }
    };

    temizle(tekrarDkYer, "-");
    temizle(tekrarKartYer, "-");
    temizle(kelimeYer, ...kelimeSatirlari(ilk, true));
    temizle(ankiYer, iskelet(2, "Anki bilgisi yükleniyor"));
    temizle(gunlukYer, iskelet(2, "Anki bilgisi yükleniyor"));
    temizle(siradakiYer, ...siradakiKartlari(gorunurOneriler(ilk)));

    temizle(kok,
      sayfaBasligi("İlerleme", { alt: `${ilk.dil_adi} · ${tarih(ilk.gun)}` }),
      notYer,
      seviyeBolumu(ilk, yukle),
      haftaBolumu(ilk, tekrarDkYer, tekrarKartYer, haftaYer),
      bolum("Kelimeler", { ek: "rapor" }, kelimeYer,
        h("details", null, h("summary", null, "Nasıl hesaplanıyor?"),
          h("p", null, "Aşamalar Anki'deki kartın aralığından gelir: Öğreniyor 3 günden kısa, Tanıdık 21 günden kısa, Kalıcı 21 gün ve üstü. Zayıflayan: vadesi geçmiş ve hatırlama olasılığı düşük. Biliyorsun ve Öğreneceklerde senin kayıtlarındır."))),
      bolum("Bugün Anki'de", { ek: "rapor" }, ankiYer),
      bolum("Ne yapayım?", { ek: "rapor rapor-siradaki" }, siradakiYer),
      bolum(null, { etiket: "Günlük tekrar", ek: "rapor" }, h("details", { sinif: "gunluk", open: ekranBayragi("ac") === "gunluk" }, h("summary", null, "Günlük tekrar"), gunlukYer)),
      bolum("Okuma geçmişi", { ek: "rapor" }, gecmis(ilk)));

    ctx.ankiGuncel(ankiKaydi);
    ozetAl(true).catch(() => {
      if (!ctx.aktif()) return;
      temizle(ankiYer, panel("uyari", h("p", null, "Anki bilgisi alınamadı."), dugme("Tekrar dene", { onclick: yukle })));
      temizle(gunlukYer, h("p", { sinif: "soluk" }, "Anki bilgisi alınamadı."));
      temizle(kelimeYer, ...kelimeSatirlari(ilk));
      temizle(tekrarDkYer, "bilinmiyor");
      temizle(tekrarKartYer, "bilinmiyor");
      temizle(haftaYer, haftaOzeti(ilk.bu_hafta));
    });
  }

  await yukle();
}
