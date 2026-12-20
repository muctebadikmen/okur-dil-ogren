// Kelimeler: Anki'ye gönderme şeridi, süzülebilir liste (satır açılır), Öğreneceklerim kuyruğu, kelime ekleme.
// Süzgeç adres çubuğunda: #/kelimeler?durum=&anki=&sekme=. Arama yazarken liste yeniden kurulmaz, odak yerinde kalır.
import { h, temizle } from "../dom.js";
import { al } from "../api.js";
import { durum } from "../durum.js";
import { DURUM_AD, DURUM_SIRA, ASAMA_AD, sayi, tarih } from "../bicim.js";
import { dugme, secimGrubu, iskelet, hataKutusu, bosDurum, panel, sayfaBasligi } from "../bilesen/ui.js";
import { ikon } from "../bilesen/ikon.js";
import { ekranBayragi } from "../mock/bayrak.js";
import { durumEtiketi, ankiEtiketi } from "../bilesen/etiket.js";
import { ankiGonderSeridi } from "../bilesen/anki-gonder.js";
import { kelimeOlayYaz } from "../bilesen/is.js";

const SAYFA = 50;
const ANKI_SECENEK = [["", "Hepsi"], ["ankide", "Anki'de"], ["gonderilmedi", "Gönderilmedi"], ["kaydedilmemis", "Kaydedilmemiş"]];
// "Gönderilmedi" çipi bekleyen sayısını taşır: sayı yoksa yalnız ad.
export const gonderilmediEtiketi = (n) => (n > 0 ? `Gönderilmedi (${sayi(n)})` : "Gönderilmedi");
const SEKMELER = [["tumu", "Tümü"], ["kuyruk", "Öğreneceklerim"]];

// Durum süzgeci için tek anahtar: Anki'ye gönderilmemiş yeni kelime de "yeni"dir.
const durumAnahtar = (d) => (d.durum === "karta_bekliyor" ? "yeni" : d.durum || "");
const kaydedilmemis = (d) => !d.durum && d.bakis > 0;
const sira = (d) => { const i = DURUM_SIRA.indexOf(durumAnahtar(d)); return i < 0 ? 100 : i; };

let satirNo = 0;

// Anki okunmadığında not (ANKI-ONCE): araç kartlı kelimelerin durumunu son Anki okumasının anlık görüntüsünden verdiyse
// (`anki_anlik.t`) bunu tarihiyle söyler; görüntü yoksa ve Anki'ye ulaşılamadıysa aşamalar görünmez. Anki okunduysa not yok.
export function anlikNotu(ankiDurum, anlik) {
  if (ankiDurum === "tamam") return null;
  if (anlik && anlik.t) return `${ankiDurum === "erisilemedi" ? "Anki'ye ulaşılamadı; k" : "K"}art aşamaları son Anki okumasından (${tarih(anlik.t)}).`;
  return ankiDurum === "erisilemedi" ? "Anki'ye ulaşılamadı; kart aşamaları görünmüyor." : null;
}

// Giriş denetimi sunucudakiyle aynı kural (ortak.KELIME_RE tam eşleşme, en çok 4 boşluklu parça).
const KELIME_PARCA = /^[\p{L}\p{M}]+(?:['’\-][\p{L}\p{M}]+)*$/u;
export function kelimeGecerliMi(m) {
  const p = String(m || "").trim().split(/\s+/).filter(Boolean);
  return p.length >= 1 && p.length <= 4 && p.every((x) => KELIME_PARCA.test(x));
}
export const KELIME_HATA = (m) => `Bu bir kelime gibi görünmüyor: ${String(m).trim().slice(0, 64)}`;

// Öğreneceklerim satırı: öğrenci isterse kelimeyi kuyruktan çıkarır (sistem kuyruktan kelime düşürmez).
export function kuyrukOgesi(x, cikar) {
  return h("li", { sinif: "kuyruk-oge" },
    h("div", { sinif: "kuyruk-oge-ust" },
      h("div", { sinif: "kuyruk-oge-metin" },
        h("b", { lang: durum.dil }, x.lemma), x.anlam ? ` · ${x.anlam}` : h("span", { sinif: "soluk" }, " · anlam yok"),
        x.cumle ? h("div", { sinif: "soluk kucuk", lang: durum.dil }, `“${x.cumle}”`) : null),
      dugme("Öğreneceklerden çıkar", { tur: "ucuncul", kucuk: true, "aria-label": `${x.lemma} kelimesini öğreneceklerden çıkar`, onclick: () => cikar(x) })));
}

export default async function kelimeler(kok, ctx) {
  // eski bağlantılar: ?durum=bakildi, ?durum=karta_bekliyor
  let suz = ctx.sorgu.get("durum") || "", ankiSuz = ctx.sorgu.get("anki") || "";
  if (suz === "bakildi") { suz = ""; ankiSuz = "kaydedilmemis"; }
  if (suz === "karta_bekliyor") { suz = ""; ankiSuz = "gonderilmedi"; }
  if (!ANKI_SECENEK.some(([k]) => k === ankiSuz)) ankiSuz = "";
  if (suz && !DURUM_SIRA.includes(suz)) suz = "";
  let sekme = ctx.sorgu.get("sekme") === "kuyruk" ? "kuyruk" : "tumu";
  let ara = "", sayfa = 1;
  let veri = null, ankiDurum = "kullanilmadi", anlik = null, kuyruk = null, kuyrukHata = null;
  let istekNo = 0;
  const kayit = new Map();   // lemma -> {kok, guncelle, ac}
  const acik = new Set();    // açık satırlar yenilemede açık kalır

  const urlYaz = () => {
    const q = new URLSearchParams();
    if (suz) q.set("durum", suz);
    if (ankiSuz) q.set("anki", ankiSuz);
    if (sekme === "kuyruk") q.set("sekme", "kuyruk");
    const s = q.toString();
    try { history.replaceState(null, "", `#/kelimeler${s ? `?${s}` : ""}`); } catch { /* adres çubuğu isteğe bağlı */ }
  };

  // ---------- iskelet (bir kez kurulur; yalnız içerikler güncellenir) ----------
  const ankiUyari = h("div");
  const liste = h("ul", { sinif: "kelime-liste" });
  const listeAlt = h("div", { sinif: "kelime-liste-alt" });
  const listeYeri = h("div", { sinif: "kelime-liste-yeri" }, liste, listeAlt);
  const yukleme = h("div", null, iskelet(3));
  const kuyrukYeri = h("div");
  const ekleKap = h("section", { sinif: "kart kelime-ekle", id: "kelime-ekle-form", hidden: true, "aria-label": "Kelime ekle" });
  let ilkCizim = true; // satırlar yalnız ilk açılışta sırayla belirir

  const tazele = async () => { await yenile(); if (serit.yenile) serit.yenile(); };
  const serit = ankiGonderSeridi({ sonra: () => yenile(), tur: "birincil" });

  // ---------- veri ----------
  async function yenile() {
    const no = ++istekNo;
    try {
      const v = await al("/api/kelimeler", { dil: durum.dil });
      if (!ctx.aktif() || no !== istekNo) return;
      veri = v.kelimeler || {};
      ankiDurum = "kullanilmadi";
      listeCiz();
    } catch (e) {
      if (!ctx.aktif() || no !== istekNo) return;
      if (!veri) { temizle(listeYeri, hataKutusu(e, () => { temizle(listeYeri, yukleme); yenile(); })); return; }
    }
    if (sekme === "kuyruk") kuyrukYukle();
    // Anki'li hâl gelince yalnız satır içerikleri yerinde güncellenir
    try {
      const v = await al("/api/kelimeler", { dil: durum.dil, anki: 1 });
      if (!ctx.aktif() || no !== istekNo) return;
      veri = v.kelimeler || {};
      ankiDurum = v.anki;
      anlik = v.anki_anlik || null;
    } catch {
      if (!ctx.aktif() || no !== istekNo) return;
      ankiDurum = "erisilemedi";
    }
    ankiUyariCiz();
    listeCiz();
  }

  function ankiUyariCiz() {
    const n = anlikNotu(ankiDurum, anlik);
    temizle(ankiUyari, !n ? null : ankiDurum === "erisilemedi" ? panel("uyari", n) : h("p", { sinif: "soluk kucuk" }, n));
  }

  async function kuyrukYukle() {
    kuyrukHata = null;
    try { kuyruk = await al("/api/kuyruk", { dil: durum.dil }); } catch (e) { kuyrukHata = e; }
    if (ctx.aktif()) kuyrukCiz();
  }

  // ---------- satır ----------
  function satirKur(ilk) {
    const no = ++satirNo;
    const ayrintiId = `kelime-ayrinti-${no}`;
    let d = ilk, eylemAnahtar = null;
    const bas = h("button", { type: "button", sinif: "kelime-ac", "aria-expanded": "false", "aria-controls": ayrintiId });
    const bilgi = h("div", { sinif: "kelime-bilgi" });
    const eylemKap = h("div", { sinif: "kelime-eylem" });
    const ayrinti = h("div", { sinif: "kelime-ayrinti", id: ayrintiId, hidden: true }, bilgi, eylemKap);
    const satir = h("li", { sinif: "kelime-satir" }, bas, ayrinti);

    const ac = (a) => {
      bas.setAttribute("aria-expanded", String(a));
      ayrinti.hidden = !a;
      if (a) acik.add(d.lemma); else acik.delete(d.lemma);
    };
    bas.addEventListener("click", () => ac(ayrinti.hidden));

    const basCiz = () => {
      const anlam = d.anlamlar && d.anlamlar.length ? d.anlamlar.join(" · ") : null;
      temizle(bas,
        h("span", { sinif: "kelime-ana" },
          h("span", { sinif: "lemma", lang: durum.dil }, d.lemma),
          anlam ? h("span", { sinif: "anlam" }, anlam) : h("span", { sinif: "anlam yok" }, "anlam kaydı yok")),
        h("span", { sinif: "durum-satiri" },
          durumEtiketi(d.durum) || (kaydedilmemis(d) ? h("span", { sinif: "kelime-not" }, "Baktın · kaydedilmedi") : null),
          ankiEtiketi(d.anki_etiket, d.kartlar)),
        h("span", { sinif: "kelime-ok" }, ikon("geri")));
    };
    const bilgiCiz = () => {
      const kart = (d.kartlar || []).map((k) => `${ASAMA_AD[k.asama] || "Kart"} · aralık ${sayi(k.aralik)} gün`).join(", ");
      temizle(bilgi,
        d.baglamlar && d.baglamlar.length ? h("blockquote", { sinif: "baglam", lang: durum.dil }, d.baglamlar[0]) : null,
        kart ? h("p", { sinif: "soluk kucuk" }, `Anki kartı: ${kart}`) : null,
        d.anki_etiket === "gonderilmedi" ? h("p", { sinif: "soluk kucuk" }, "Bu kelimenin gönderilmeyi bekleyen bir kartı var.") : null);
    };

    // eylemler (mevcut kurallar): kayıtsız ve Öğreneceklerde kelimeler karar bekler; Biliyorsun geri alınabilir
    const yaz = async (olay, ek = {}) => {
      try {
        await kelimeOlayYaz([{ olay, lemma: d.lemma, kaynak: olay === "ogren" || olay === "sonra" ? "manuel" : "kullanici", ...ek }], { sonra: tazele });
        await tazele();
      } catch { /* bildirim gösterildi */ }
    };
    const ogrenFormu = () => {
      const anlam = h("input", { type: "text", value: (d.anlamlar && d.anlamlar[0]) || (d.kuyruk && d.kuyruk.anlam) || "", maxlength: "200", "aria-label": `${d.lemma} anlamı`, placeholder: "Türkçe anlamı" });
      temizle(eylemKap, h("div", { sinif: "alan" }, anlam), h("div", { sinif: "dugme-satir" },
        dugme("Kartı ekle", { onclick: () => { if (!anlam.value.trim()) { anlam.focus(); return; } yaz("ogren", { anlam: anlam.value.trim(), cumle: (d.baglamlar && d.baglamlar[0]) || undefined }); } }),
        dugme("Vazgeç", { tur: "ucuncul", onclick: eylemCiz })));
      anlam.focus();
    };
    function eylemCiz() {
      const dur = d.durum;
      const b = [];
      if (!dur) b.push(dugme("Öğrenmeye başla", { onclick: ogrenFormu }), dugme("Zaten biliyorum", { onclick: () => yaz("biliyorum") }),
        dugme("Sonra öğren", { onclick: () => yaz("sonra", { anlam: (d.anlamlar && d.anlamlar[0]) || undefined, cumle: (d.baglamlar && d.baglamlar[0]) || undefined }) }));
      else if (dur === "ogreneceklerde") b.push(dugme("Öğrenmeye başla", { onclick: ogrenFormu }), dugme("Zaten biliyorum", { onclick: () => yaz("biliyorum") }), dugme("Öğreneceklerden çıkar", { onclick: () => yaz("kuyruktan_cik") }));
      else if (dur === "biliyorsun") b.push(dugme("Aslında bilmiyormuşum", { onclick: async () => {
        try { await kelimeOlayYaz([{ olay: "yeniden_ogren", lemma: d.lemma, kaynak: "kullanici" }], { geriAlDestek: false }); } catch { return; }
        temizle(eylemKap, h("p", { sinif: "soluk kucuk" }, "Şimdi ne yapmak istersin?"), h("div", { sinif: "dugme-satir" },
          dugme("Öğrenmeye başla", { onclick: ogrenFormu }), dugme("Sonra öğren", { onclick: () => yaz("sonra") })));
      } }));
      temizle(eylemKap, b.length ? h("div", { sinif: "dugme-satir" }, b) : null);
    }

    const guncelle = (yeni) => {
      d = yeni;
      basCiz(); bilgiCiz();
      const a = d.durum || (d.bakis ? "bakildi" : "");
      if (a !== eylemAnahtar) { eylemAnahtar = a; eylemCiz(); }
    };
    guncelle(ilk);
    if (acik.has(ilk.lemma)) ac(true);
    return { kok: satir, guncelle, bas };
  }

  // ---------- liste ----------
  function suzulmus() {
    const q = ara.trim().toLocaleLowerCase("tr");
    return Object.values(veri || {}).filter(Boolean)
      .filter((d) => (!suz || durumAnahtar(d) === suz)
        && (!ankiSuz || (ankiSuz === "kaydedilmemis" ? kaydedilmemis(d) : d.anki_etiket === ankiSuz))
        && (!q || d.lemma.toLocaleLowerCase("tr").includes(q) || (d.anlamlar || []).some((a) => a.toLocaleLowerCase("tr").includes(q))))
      .sort((a, b) => sira(a) - sira(b) || a.lemma.localeCompare(b.lemma, "tr"));
  }

  function listeCiz(odakSonKelime = null) {
    if (!veri) return;
    if (yukleme.parentNode === listeYeri) temizle(listeYeri, liste, listeAlt);
    const hepsi = Object.keys(veri).length;
    const gonderilmedi = ankiSec.querySelector('option[value="gonderilmedi"]');
    if (gonderilmedi) gonderilmedi.textContent = gonderilmediEtiketi(Object.values(veri).filter((d) => d.anki_etiket === "gonderilmedi").length);
    const l = suzulmus();
    const gorunen = l.slice(0, sayfa * SAYFA);
    const sirali = gorunen.map((d) => {
      let r = kayit.get(d.lemma);
      if (!r) { r = satirKur(d); kayit.set(d.lemma, r); } else r.guncelle(d);
      return r;
    });
    const yeni = sirali.map((r) => r.kok);
    const mevcut = [...liste.children];
    if (mevcut.length !== yeni.length || mevcut.some((e, i) => e !== yeni[i])) {
      const odak = document.activeElement;
      liste.classList.toggle("sirali", ilkCizim);
      ilkCizim = false;
      liste.replaceChildren(...yeni);
      if (odak && odak !== document.body && liste.contains(odak)) odak.focus({ preventScroll: true });
    }
    const alt = [];
    if (!l.length) {
      alt.push(hepsi
        ? bosDurum("Bu süzgece uyan kelime yok.", { metin: "Süzgeci temizle", onclick: suzgecTemizle })
        : bosDurum("Henüz kayıtlı kelime yok. Okurken dokunduğun kelimeler burada görünür.", { metin: "Kelime ekle", ikon: "arti", onclick: () => eklePaneli(true) }, { ikon: "kelimeler" }));
    } else if (l.length > gorunen.length) {
      alt.push(dugme("Daha fazla göster", { onclick: () => { sayfa++; listeCiz(gorunen.length); } }));
    }
    temizle(listeAlt, alt);
    if (odakSonKelime !== null && sirali[odakSonKelime]) sirali[odakSonKelime].bas.focus();
  }

  function suzgecTemizle() {
    suz = ""; ankiSuz = ""; ara = ""; sayfa = 1;
    arama.value = ""; durumSec.value = ""; ankiSec.value = "";
    urlYaz(); listeCiz();
  }

  // ---------- süzgeç çubuğu ----------
  const arama = h("input", { type: "search", placeholder: "Kelime veya anlam ara", "aria-label": "Kelime ya da anlam ara", value: ara,
    oninput: (e) => { ara = e.target.value; sayfa = 1; listeCiz(); } });
  const durumSec = h("select", { "aria-label": "Duruma göre süz", onchange: (e) => { suz = e.target.value; sayfa = 1; urlYaz(); listeCiz(); } },
    h("option", { value: "" }, "Durum: Hepsi"), DURUM_SIRA.map((x) => h("option", { value: x, selected: x === suz }, DURUM_AD[x])));
  durumSec.value = suz;
  const ankiSec = h("select", { "aria-label": "Anki durumuna göre süz", onchange: (e) => {
    ankiSuz = e.target.value; sayfa = 1; urlYaz(); listeCiz();
  } }, ANKI_SECENEK.map(([k, ad]) => h("option", { value: k }, k ? ad : "Anki: Hepsi")));
  ankiSec.value = ankiSuz;
  const suzgec = h("div", { sinif: "kelime-suzgec" },
    h("label", { sinif: "kelime-arama" }, ikon("ara"), arama),
    h("div", { sinif: "kelime-suzgec-sira" }, durumSec, ankiSec));

  // ---------- kuyruk ----------
  function kuyrukCiz() {
    if (kuyrukHata) { temizle(kuyrukYeri, hataKutusu(kuyrukHata, () => { temizle(kuyrukYeri, iskelet(3)); kuyrukYukle(); })); return; }
    if (!kuyruk) { temizle(kuyrukYeri, iskelet(3)); return; }
    const oge = (x) => kuyrukOgesi(x, async (k) => {
      try { await kelimeOlayYaz([{ olay: "kuyruktan_cik", lemma: k.lemma, kaynak: "kullanici" }], { sonra: () => { kuyrukYukle(); } }); await kuyrukYukle(); } catch { /* bildirim gösterildi */ }
    });
    temizle(kuyrukYeri,
      kuyruk.bekleyen.length ? h("section", { sinif: "bolum" }, h("h2", null, "Sırada"), h("ol", { sinif: "duz kuyruk-liste" }, kuyruk.bekleyen.map(oge))) : bosDurum("Öğreneceklerinde bekleyen kelime yok.", null, { ikon: "kelimeler" }),
      kuyruk.simdilik_bekleyenler.length ? h("section", { sinif: "bolum" }, h("h2", null, "Şimdilik bekleyenler"), h("p", { sinif: "soluk kucuk" }, "Bandı şu an uzak, sonra açılır."), h("ul", { sinif: "duz kuyruk-liste" }, kuyruk.simdilik_bekleyenler.map(oge))) : null);
  }

  // ---------- kelime ekle ----------
  const eklePaneli = (a) => {
    ekleKap.hidden = !a;
    ekleDugme.setAttribute("aria-expanded", String(a));
    if (a) { sekmeSec("tumu"); ekleLemma.focus(); }
  };
  const ekleLemma = h("input", { type: "text", maxlength: "64", "aria-label": "Kelime", placeholder: "Kelime" });
  const ekleAnlam = h("input", { type: "text", maxlength: "200", "aria-label": "Anlam", placeholder: "Türkçe anlamı" });
  const ekleHata = h("p", { sinif: "hata-metin", role: "alert" });
  const ekleKarar = secimGrubu([["ogren", "Öğrenmeye başla"], ["biliyorum", "Zaten biliyorum"], ["sonra", "Sonra öğren"]], "sonra", null, { etiket: "Karar" });
  temizle(ekleKap, h("h2", null, "Kelime ekle"),
    h("div", { sinif: "alan" }, ekleLemma), h("div", { sinif: "alan" }, ekleAnlam), ekleKarar, ekleHata,
    h("div", { sinif: "dugme-satir" },
      dugme("Ekle", { onclick: async () => {
        const olay = ekleKarar.deger(), l = ekleLemma.value.trim();
        if (!l) { ekleHata.textContent = "Bir kelime yaz."; ekleLemma.focus(); return; }
        if (olay === "ogren" && !ekleAnlam.value.trim()) { ekleHata.textContent = "Kart için Türkçe anlam gerekli."; ekleAnlam.focus(); return; }
        if (!kelimeGecerliMi(l)) { ekleHata.textContent = KELIME_HATA(l); ekleLemma.focus(); return; }
        ekleHata.textContent = "";
        const o = { olay, lemma: l, kaynak: olay === "biliyorum" ? "kullanici" : "manuel" };
        if (ekleAnlam.value.trim() && olay !== "biliyorum") o.anlam = ekleAnlam.value.trim();
        try { await kelimeOlayYaz([o], { sonra: tazele }); ekleLemma.value = ekleAnlam.value = ""; ekleLemma.focus(); await tazele(); } catch { /* bildirim gösterildi */ }
      } }),
      dugme("Kapat", { tur: "ucuncul", onclick: () => { eklePaneli(false); ekleDugme.focus(); } })));
  const ekleDugme = dugme("Kelime ekle", { ikon: "arti", "aria-expanded": "false", "aria-controls": "kelime-ekle-form", onclick: () => eklePaneli(ekleKap.hidden) });

  // ---------- sekmeler (tablist örüntüsü: ←/→, Home/End) ----------
  const sekmeDugmeleri = SEKMELER.map(([k, ad]) => h("button", { type: "button", role: "tab", id: `kel-sekme-${k}`, "aria-controls": `kel-panel-${k}`, sinif: "kelime-sekme", onclick: () => sekmeSec(k) }, ad));
  const sekmeListe = h("div", { sinif: "sekmeler", role: "tablist", "aria-label": "Kelime listeleri" }, sekmeDugmeleri);
  sekmeListe.addEventListener("keydown", (e) => {
    const i = SEKMELER.findIndex(([k]) => k === sekme);
    let j = null;
    if (e.key === "ArrowRight") j = (i + 1) % SEKMELER.length;
    else if (e.key === "ArrowLeft") j = (i + SEKMELER.length - 1) % SEKMELER.length;
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = SEKMELER.length - 1;
    if (j === null) return;
    e.preventDefault();
    sekmeSec(SEKMELER[j][0]);
    sekmeDugmeleri[j].focus();
  });
  const panelTumu = h("div", { role: "tabpanel", id: "kel-panel-tumu", "aria-labelledby": "kel-sekme-tumu", tabindex: "-1" }, suzgec, ankiUyari, listeYeri);
  const panelKuyruk = h("div", { role: "tabpanel", id: "kel-panel-kuyruk", "aria-labelledby": "kel-sekme-kuyruk", tabindex: "-1" }, kuyrukYeri);

  function sekmeSec(k) {
    sekme = k;
    SEKMELER.forEach(([ad], i) => {
      const s = ad === k;
      sekmeDugmeleri[i].setAttribute("aria-selected", String(s));
      sekmeDugmeleri[i].tabIndex = s ? 0 : -1;
      sekmeDugmeleri[i].classList.toggle("secili", s);
    });
    panelTumu.hidden = k !== "tumu";
    panelKuyruk.hidden = k !== "kuyruk";
    urlYaz();
    if (k === "kuyruk") { if (!kuyruk) { kuyrukCiz(); kuyrukYukle(); } else kuyrukCiz(); }
  }

  // ---------- sayfa ----------
  temizle(kok,
    sayfaBasligi("Kelimeler", { eylem: ekleDugme }),
    serit, ekleKap, sekmeListe, panelTumu, panelKuyruk,
    h("nav", { sinif: "baska-yol kelime-baska", "aria-label": "Başka yollar" },
      h("a", { href: "#/ice-aktar", sinif: "eylem-baglanti" }, ikon("ice-aktar"), "Listeyi içe aktar"),
      h("a", { href: "#/yoklama", sinif: "eylem-baglanti" }, ikon("sina"), "Bildiklerimi sına")));
  temizle(listeYeri, yukleme);
  sekmeSec(sekme);
  if (ekranBayragi("ekle")) eklePaneli(true);
  await yenile();
  // sahte mod: bir satırı açık getir (&ac=<lemma>; bkz. mock.js)
  const acilacak = ekranBayragi("ac");
  if (acilacak && kayit.get(acilacak)) kayit.get(acilacak).bas.click();
}
