// Hikâyeler: ozet.hikayeler listesi, raf dizini gibi: serif başlık, sakin bilgi satırı, durum küçük etiket.
// Süzgeç (Hepsi · Yarım · Bitti), 20'şer sayfalama; yarım kalan satır "Yarım kaldı" etiketi ve "Devam et" adıyla.
import { h, temizle } from "../dom.js";
import { ozetAl, durum } from "../durum.js";
import { sayi, tarih, TUR_AD } from "../bicim.js";
import { dugme, secimGrubu, bosDurum, hataKutusu, sayfaBasligi, iskelet } from "../bilesen/ui.js";
import { ikon } from "../bilesen/ikon.js";
import { olculduMu } from "./bugun.js";

export const SAYFA_BOYU = 20;
const SUZGEC_AD = [["hepsi", "Hepsi"], ["yarim", "Yarım"], ["bitti", "Bitti"]];

// durum: "hepsi" | "yarim" | "bitti"; bilinmeyen değer hepsine düşer.
export function suzHikayeler(liste, suzgec) {
  const l = liste || [];
  if (suzgec === "bitti") return l.filter((x) => x.bitti);
  if (suzgec === "yarim") return l.filter((x) => !x.bitti);
  return l;
}

// Sayfa 1 ilk 20'yi, sayfa 2 ilk 40'ı verir (liste "Daha fazla göster" ile uzar).
export function sayfala(liste, sayfa) {
  return (liste || []).slice(0, SAYFA_BOYU * Math.max(1, sayfa));
}

// Raf satırı: sol serif başlık + bilgi satırı, sağda durum etiketi. Bütün satır bağlantıdır.
function satir(x, dil) {
  const yarim = !x.bitti;
  const meta = [
    h("span", null, tarih(x.olusturma)),
    x.tur && x.tur !== "tek" ? h("span", null, TUR_AD[x.tur] || x.tur) : null,
    x.seviye ? h("span", null, x.seviye) : null,
    x.kapsama !== null && x.kapsama !== undefined ? h("span", null, `≈ %${sayi(x.kapsama)} bilinen`) : null,
    x.seri ? h("span", null, `Bölüm ${sayi(x.seri.bolum)}`) : null,
  ];
  const etiket = yarim
    ? h("span", { sinif: "raf-etiket yarim" }, "Yarım kaldı")
    : h("span", { sinif: "raf-etiket bitti-isaret" }, "Bitti");
  return h("li", null, h("a", { sinif: `raf-satir${yarim ? " yarim" : ""}`, href: `#/oku/${x.id}`, ...(yarim ? { "aria-label": `Devam et: ${x.baslik}` } : {}) },
    h("span", { sinif: "raf-govde" },
      h("span", { sinif: "raf-baslik", lang: dil }, x.baslik),
      h("span", { sinif: "meta" }, meta.filter(Boolean).flatMap((m, i) => (i ? [" ", m] : [m])))),
    h("span", { sinif: "raf-sag" }, etiket, ikon("ileri"))));
}

export default async function hikayeler(kok, ctx) {
  async function yukle() {
    temizle(kok, sayfaBasligi("Hikâyeler"), iskelet(4, "Hikâyeler yükleniyor"));
    let o;
    try { o = await ozetAl(false); }
    catch (e) { if (ctx.aktif()) temizle(kok, sayfaBasligi("Hikâyeler"), hataKutusu(e, yukle)); return; }
    if (!ctx.aktif()) return;
    if (o.bos) { location.replace("#/baslangic"); return; }
    ciz(o);
  }

  function ciz(o) {
    const liste = o.hikayeler.liste;
    const yeni = () => { location.hash = "#/hikaye/yeni"; };
    if (!liste.length) {
      temizle(kok, sayfaBasligi("Hikâyeler"),
        olculduMu(o)
          ? bosDurum("Henüz hikâye yok. İlkini şimdi yazdırabilirsin.", { metin: "İlk hikâyeni yazdır", tur: "birincil", ikon: "arti", onclick: yeni }, { ikon: "hikaye" })
          : bosDurum("Henüz hikâye yok. Hikâye için önce seviyeni ölçelim.", { metin: "Seviyeni ölç", tur: "birincil", ikon: "arti", onclick: () => { location.hash = "#/olcum"; } }, { ikon: "hikaye" }));
      return;
    }
    let suzgec = SUZGEC_AD.some(([d]) => d === ctx.sorgu.get("durum")) ? ctx.sorgu.get("durum") : "hepsi";
    let sayfa = 1;
    const liste_yer = h("div", { sinif: "hikaye-liste" });
    const alt = h("div", { sinif: "dugme-satir raf-alt" });
    const grup = secimGrubu(SUZGEC_AD, suzgec, (d) => {
      suzgec = d; sayfa = 1;
      history.replaceState(null, "", d === "hepsi" ? "#/hikayeler" : `#/hikayeler?durum=${d}`);
      doldur();
    }, { etiket: "Hikâyeleri süz", ek: "kucuk" });

    function doldur() {
      const uygun = suzHikayeler(liste, suzgec);
      const gorunen = sayfala(uygun, sayfa);
      if (!uygun.length) {
        temizle(liste_yer, bosDurum(suzgec === "yarim" ? "Yarım kalan hikâye yok." : "Bitirilmiş hikâye yok.",
          { metin: "Hepsini göster", onclick: () => grup.querySelector('input[value="hepsi"]').click() }));
        temizle(alt);
        return;
      }
      const ul = h("ul", { sinif: "satir-listesi raf sirali" }, gorunen.map((x) => satir(x, durum.dil)));
      temizle(liste_yer, ul);
      temizle(alt, gorunen.length < uygun.length
        ? dugme("Daha fazla göster", { onclick: () => {
          const once = gorunen.length;
          sayfa += 1;
          const sonraki = sayfala(uygun, sayfa);
          ul.append(...sonraki.slice(once).map((x) => satir(x, durum.dil)));
          if (sonraki.length >= uygun.length) temizle(alt);
          const ilkYeni = ul.children[once];
          if (ilkYeni) ilkYeni.firstChild.focus();
        } })
        : null);
    }

    temizle(kok,
      sayfaBasligi("Hikâyeler", { alt: `${sayi(o.hikayeler.toplam)} metin · ${sayi(o.hikayeler.biten)} bitti`, eylem: dugme("Yeni hikâye", { tur: "birincil", ikon: "arti", onclick: yeni }) }),
      h("div", { sinif: "hikaye-suzgec" }, grup),
      liste_yer, alt);
    doldur();
  }

  await yukle();
}
