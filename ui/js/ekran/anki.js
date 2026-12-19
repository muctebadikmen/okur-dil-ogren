// Anki paneli: bağlantı, gönderilmeyi bekleyenler, tekrar (Anki'de yapılır), zayıflayanlar.
// Ekranda tek birincil düğme: kapalıyken "Anki'yi aç"; açıkken bekleyen varsa gönderme, yoksa "Anki'yi aç".
import { h, temizle } from "../dom.js";
import { al, gonder, isBekle } from "../api.js";
import { durum, ozetAl, ozetSil } from "../durum.js";
import { sayi, sure } from "../bicim.js";
import { dugme, hataKutusu, panel, sayiSatiri, iskelet, sayfaBasligi, bolum, listeSatiri, satirListesi } from "../bilesen/ui.js";
import { ankiGonderDugmesi, ankiSonucMetni } from "../bilesen/anki-gonder.js";
import { ankiOneGetir, hikayeBaslat } from "../bilesen/is.js";

// Anki ve AnkiConnect öğrenciye hiçbir yerde anlatılmıyordu (D05). Kart yalnız Anki erişilemezken görünür; "Anladım" ile kapanır.
export const ANKI_KURULUM = {
  kod: "2055492159",
  baslik: "Anki nedir, nasıl kurulur?",
  nedir: "Anki, kelime kartlarını doğru aralıklarla tekrar ettiren ücretsiz bir programdır. Okur kartları Anki'ye ekler; tekrarı Anki'de yaparsın. Okur'un Anki ile konuşabilmesi için AnkiConnect eklentisi gerekir.",
  adimlar: [
    "apps.ankiweb.net adresinden Anki'yi indirip kur ve aç.",
    "Anki'de Araçlar, Eklentiler, Al'ı seç; kod olarak 2055492159 yaz ve Tamam de.",
    "Anki'yi kapatıp yeniden aç, sonra buradaki \"Bağlantıyı dene\" ya da \"Anki'yi aç\" düğmesine bas.",
  ],
  gizle: "Anladım",
};
const KURULUM_ANAHTAR = "okur.ankiKurulumKarti";
const kurulumGorulduMu = () => { try { return localStorage.getItem(KURULUM_ANAHTAR) === "1"; } catch { return false; } };
const kurulumGoruldu = () => { try { localStorage.setItem(KURULUM_ANAHTAR, "1"); } catch { /* depolama yok: kart her açılışta görünür */ } };

// Sunucu mesajındaki geliştirici bayrağı öğrenciye gösterilmez.
export const ankiMetniTemizle = (m) => String(m || "").replace(/\s*\(--anki-yok\)/g, "");

// Tek seferlik kurulum kartı. Kapatılınca bir daha çıkmaz; Anki bağlanınca zaten gerekmez.
export function ankiKurulumKarti() {
  if (kurulumGorulduMu()) return null;
  const kart = h("section", { sinif: "anki-kurulum", "aria-label": ANKI_KURULUM.baslik },
    h("h2", null, ANKI_KURULUM.baslik),
    h("p", null, ANKI_KURULUM.nedir),
    h("ol", null, ANKI_KURULUM.adimlar.map((x) => h("li", null, x))),
    h("div", { sinif: "dugme-satir" }, dugme(ANKI_KURULUM.gizle, { tur: "ucuncul", onclick: () => { kurulumGoruldu(); kart.remove(); } })));
  return kart;
}

export default async function anki(kok, ctx) {
  const kontrol = { durdu: false };
  ctx.kapaninca(() => { kontrol.durdu = true; });
  const yer = h("div");
  let sonKontrol = null; // "Bağlantıyı dene" sonucu: liste yenilenince de görünsün
  let sonGonderim = null; // son gönderme sonucu: ekran yeniden kurulunca da görünsün ({metin, hata})
  const baslikYer = h("div");
  temizle(kok, baslikYer, yer);
  temizle(baslikYer, sayfaBasligi("Anki"));
  temizle(yer, iskelet(3));

  // Hata yutulmaz: null = liste alınamadı (ekran uyarı paneli çizer); boş liste gerçekten boş demektir.
  const liste = async (d, ankiVar = 0) => {
    try { return Object.values((await al("/api/kelimeler", { dil: durum.dil, anki: ankiVar, durum: d })).kelimeler || {}).filter(Boolean); }
    catch { return null; }
  };
  const desteAdi = (a) => a.deste || (durum.baglam && durum.baglam.deste_kok ? `${durum.baglam.deste_kok}::${(durum.baglam.diller[durum.dil] || [])[0] || ""}` : "");

  async function yukle() {
    const [o, bekleyen, bakilan] = await Promise.all([ozetAl(true), liste("karta_bekliyor"), liste("bakildi")]);
    if (!ctx.aktif()) return;
    const acik = o.anki && o.anki.durum === "tamam";
    const zayif = acik ? (await liste("zayiflayan", 1)) || [] : [];
    if (!ctx.aktif()) return;
    ciz(o, bekleyen, bakilan || [], zayif, acik);
  }

  function ciz(o, bekleyen, bakilan, zayif, acik) {
    const a = o.anki || {};
    const n = (o.anki_bekleyen && o.anki_bekleyen.kelime) || 0;
    const birincilGonder = acik && n > 0;
    const kontrolYer = h("div", { role: "status" }, sonKontrol);

    // Bağlantıyı dene / Anki'yi aç: iş Anki kapalıysa açıp bekler (en çok ≈ 40 sn)
    const baglantiBtn = dugme(acik ? "Bağlantıyı dene" : "Anki'yi aç", { tur: acik ? "ucuncul" : "birincil", kucuk: acik, onclick: async () => {
      baglantiBtn.disabled = true;
      const bas = Date.now();
      const etiket = h("span", null, acik ? "Bağlantı deneniyor" : "Anki açılıyor");
      const sureYer = h("span", { sinif: "is-suresi", "aria-live": "off" });
      const tik = () => { sureYer.textContent = ` · ${sure(Math.floor((Date.now() - bas) / 1000))}${acik ? "" : " (en çok ≈ 40 sn)"}`; };
      tik();
      temizle(kontrolYer, h("p", { sinif: "soluk" }, etiket, sureYer), h("div", { sinif: "belirsiz-cizgi", role: "progressbar", "aria-label": "Anki bağlantısı deneniyor" }, h("span")));
      try {
        const r = await gonder("/api/anki/kontrol", {});
        const is = await isBekle(r.is_id, tik, kontrol);
        if (!is) return;
        if (is.durum !== "bitti") throw new Error(is.hata && is.hata.kod === "anki_yok" ? "Anki açılamadı. Anki'yi kendin açıp tekrar dene; kelimelerin kayıtlı." : ankiMetniTemizle(is.hata && is.hata.mesaj) || "Anki'ye bağlanılamadı.");
        const s = is.sonuc || {};
        sonKontrol = [h("p", null, `Bağlantı tamam${s.ankiconnect_surum ? ` (AnkiConnect ${s.ankiconnect_surum})` : ""}${s.profil ? ` · profil: ${s.profil}` : ""}.`),
          h("p", { sinif: "soluk" }, `Okur desteleri: ${(s.okur_desteleri || []).join(", ") || "henüz yok"}. Kart şablonu: ${s.model_var ? "var" : "yok"}.`)];
        temizle(kontrolYer, sonKontrol);
        ozetSil(); yukle();
      } catch (e) {
        sonKontrol = null;
        temizle(kontrolYer, panel("hata", h("p", null, ankiMetniTemizle(e.message)), h("div", { sinif: "dugme-satir" }, dugme("Tekrar dene", { onclick: () => baglantiBtn.click() }))));
      }
      baglantiBtn.disabled = false;
    } });

    const sat = (x) => h("li", { sinif: "anki-kelime" }, h("b", { lang: durum.dil }, x.lemma), x.anlamlar && x.anlamlar.length ? h("span", { sinif: "anki-anlam" }, x.anlamlar[0]) : null);
    const deste = desteAdi(a);
    const altMetin = acik ? `Açık ve bağlı${deste ? ` · ${deste}` : ""}` : a.durum === "erisilemedi" ? "Kapalı. Kelimelerin kayıtlı. Anki’yi açtıktan sonra gönderebilirsin." : a.durum === "kullanilmadi" ? "Anki bu oturumda kullanılmıyor." : "Durumu henüz alınamadı.";
    const bekleyenAlan = n > 0
      ? [bekleyen === null
          ? panel("uyari", h("p", null, "Bekleyen kelimelerin listesi alınamadı."), h("div", { sinif: "dugme-satir" }, dugme("Tekrar dene", { onclick: () => { ozetSil(); yukle(); } })))
          : h("ul", { sinif: "anki-liste" }, bekleyen.map(sat)),
        h("div", { sinif: "anki-eylem" }, ankiGonderDugmesi(n, { tur: birincilGonder ? "birincil" : "ikincil", sonra: (r) => { sonGonderim = { metin: ankiSonucMetni(r), hata: !!(r && r.ozet && r.ozet.hata) }; return yukle(); } }))]
      : h("p", { sinif: "soluk" }, "Bekleyen kelime yok.");

    temizle(baslikYer, sayfaBasligi("Anki", { alt: altMetin, eylem: baglantiBtn }));
    temizle(yer,
      a.durum === "erisilemedi" ? ankiKurulumKarti() : null,
      h("div", { sinif: "anki-baglanti" }, kontrolYer),
      bolum("Gönderilmeyi bekleyenler", {}, bekleyenAlan, sonGonderim ? panel(sonGonderim.hata ? "uyari" : "bilgi", h("p", null, sonGonderim.metin)) : null),
      bakilan.length ? h("div", { sinif: "anki-karar" }, satirListesi([listeSatiri({ ikon: "kelimeler", baslik: "Baktığın ama kaydetmediğin kelimeler", alt: "Her biri için karar verebilirsin; vermezsen olduğu gibi kalır.", href: "#/kelimeler?anki=kaydedilmemis" })], { sirali: false })) : null,
      bolum("Tekrar", { eylem: acik ? dugme("Yenile", { tur: "ucuncul", kucuk: true, ikon: "yenile", onclick: () => { ozetSil(); yukle(); } }) : null },
        acik
          ? sayiSatiri([["Bugün", `${sayi(a.bugun.toplam)} kart`], ["Yeni", a.bugun.yeni], ["Öğrenme", a.bugun.ogrenme], ["Tekrar", a.bugun.tekrar],
            a.bugun.tahmini_dk != null ? ["Süre", `≈ ${sayi(a.bugun.tahmini_dk)} dk`] : null, ["Yarın", a.yarin_vadeli]].filter(Boolean), { ek: "yatay" })
          : h("p", { sinif: "soluk" }, "Anki kapalı; kart sayıları görünmüyor."),
        acik ? h("div", { sinif: "anki-eylem" }, dugme("Anki'yi aç", { tur: !birincilGonder ? "birincil" : "ikincil", onclick: ankiOneGetir })) : null,
        h("details", { sinif: "anki-ayrinti" }, h("summary", null, "Ayrıntı"),
          h("p", { sinif: "soluk" }, deste ? `Anki'de ${deste} destesini aç ve kartları çalış.` : "Anki'de Okur destesini aç ve kartları çalış.", " Cevap düğmeleri: Hatırlamadım · Zor · İyi · Kolay."))),
      acik && zayif.length ? bolum("Zayıflayan kelimeler", {}, h("ul", { sinif: "anki-liste" }, zayif.map(sat)),
        h("div", { sinif: "anki-eylem" }, dugme("Bunlarla bir metin yaz", { tur: "ikincil", onclick: () => hikayeBaslat({ odak: "zayiflayan" }) }))) : null);
  }

  try { await yukle(); }
  catch (e) { temizle(yer, hataKutusu(e, () => { temizle(yer, iskelet(3)); yukle().catch((x) => temizle(yer, hataKutusu(x, () => location.reload()))); })); }
}
