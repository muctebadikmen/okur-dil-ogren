// Hikâye isteği: tek düğme "Yaz" yeter; söylenmeyen her şey varsayılandır.
// Ekranda tek birincil: yarım kalan hikâye varken "Onu bitir", yoksa (ya da "Yeni yaz" denince) "Yaz".
import { h, temizle } from "../dom.js";
import { ozetAl, durum } from "../durum.js";
import { TUR_AD, ZORLUK_AD, UZUNLUK_AD } from "../bicim.js";
import { dugme, secimGrubu, sayfaBasligi } from "../bilesen/ui.js";
import { hikayeBaslat } from "../bilesen/is.js";
import { ikon } from "../bilesen/ikon.js";
import { al, gonder, isBekle } from "../api.js";
import { kelimeGecerliMi, KELIME_HATA } from "./kelimeler.js";

// Seçili türün / zorluğun tek satır açıklaması (zorluk yüzdeleri bilinen kelime oranı, ≈).
export const TUR_ACIKLAMA = {
  tek: "Tek parça, kendi içinde biten bir hikâye.",
  bolumlu: "Bölüm bölüm ilerleyen bir seri; her bölüm öncekinin devamıdır.",
  kararli: "Sonunda 2-3 seçenek çıkar; seçtiğin yol sonraki bölümü belirler.",
  egitici: "Bir konuyu öğretir; anlatım düz ve açıktır.",
  bilgilendirici: "Gerçek bilgiye dayanan, makale tadında bir metin.",
};
export const ZORLUK_ACIKLAMA = {
  "": "Zorluk ayarlarındaki seçimden gelir.",
  rahat: "Kelimelerin ≈ %97-98'i tanıdık; akıcı okursun.",
  orta: "Kelimelerin ≈ %95-96'sı tanıdık; arada yeni kelime çıkar.",
  destekli: "Kelimelerin ≈ %92-94'ü tanıdık; daha çok yeni kelime ve biraz daha çaba.",
  zorlayici: "Kelimelerin ≈ %90'ı tanıdık; zor ama ulaşılabilir.",
};


// ---- Yeni kelimeler: önizleme listesi (saf işlevler; ekran bunları çağırır) ----
export const YENI_UST = 8;
export const KAYNAK_AD = { havuz: "Havuzundan", yapay: "Yapay zekâ", kendi: "Senin eklediğin" };

// Sayı çipleri: [değer, etiket, pasif]. Tavanın üstü pasif.
export function cipler(tavan) {
  return [[0, "Yok"], [3, "3"], [5, "5"], [8, "8"]].map(([d, m]) => [d, m, d > tavan]);
}

// Önizleme yanıtından (kelime-onizleme sonucu) düzenlenebilir model.
export function modelKur(r) {
  return {
    liste: (r.kelimeler || []).map((k) => ({ ...k })), yedek: (r.yedek || []).map((k) => ({ ...k })), haric: new Set(),
    tavan: r.tavan, kaynak: r.kaynak, not: r.not || null, kirpilan: r.kirpilan || 0, havuzToplam: r.havuz_toplam,
  };
}
export function cikar(m, lemma) { m.liste = m.liste.filter((k) => k.lemma !== lemma); m.haric.add(lemma); }
// Kelimeyi ilk yedekle değiştirir; yedek kalmadıysa false.
export function degistir(m, lemma) {
  const i = m.liste.findIndex((k) => k.lemma === lemma);
  if (i < 0 || !m.yedek.length) return false;
  m.haric.add(lemma);
  m.liste[i] = m.yedek.shift();
  return true;
}
// `hikaye/yeni` gövdesinin yeni kelime alanları. kendi: öğrencinin elle eklediği kelimeler (sayıya girer).
export function istekAlanlari(m, kendi) {
  const anlamlar = {};
  for (const k of m.liste) if (k.kaynak === "yapay" && k.anlam) anlamlar[k.lemma] = k.anlam;
  const havuz = m.liste.some((k) => k.kaynak === "havuz"), yapay = m.liste.some((k) => k.kaynak === "yapay");
  const kaynak = havuz && yapay ? "karisik" : (yapay ? "yapay" : (havuz ? "havuz" : (m.kaynak === "yapay" ? "yapay" : "havuz")));
  return { yeni_sayi: m.liste.length + kendi.length, kaynak, kelimeler: m.liste.map((k) => k.lemma), anlamlar, kendi: [...kendi] };
}

// ---- Gramer: ağırlık verilecek kurallar (isteğe bağlı, 0-3, yalnız öğrenilmiş): saf işlevler ----
// Yeni kural burada öğrenilmez (Gramer sayfasında öğrenilir); hikâye yalnız öğrenilmiş kuralları pekiştirir.
export const GRAMER_UST = 3;
const KURAL_KIMLIK = /^[a-z0-9-]{1,60}$/;
// Seçilebilir kurallar: yalnız "Öğrendim"; önce öğrencinin çalışma seviyesindekiler, sonra diğerleri veri sırasıyla.
export function ogrenilenKurallar(r) {
  const liste = ((r && r.kurallar) || []).filter((k) => k.durum === "ogrendim");
  const sev = r && r.calisma_seviyesi;
  return [...liste.filter((k) => k.seviye === sev), ...liste.filter((k) => k.seviye !== sev)];
}
// Bölümün hâli: "gizli" (dilin gramer verisi yok ya da liste alınamadı), "bos" (öğrenilmiş kural yok), "secim".
export function gramerBolumu(r) {
  if (!r || !r.destek) return "gizli";
  return ogrenilenKurallar(r).length ? "secim" : "bos";
}
// Kural ekle/çıkar; en çok GRAMER_UST (dolunca yeni kural eklenmez).
export function gramerDegistir(secili, id) {
  if (secili.includes(id)) return secili.filter((x) => x !== id);
  return secili.length >= GRAMER_UST ? [...secili] : [...secili, id];
}
// `hikaye/yeni` gövdesine eklenen alan: seçim yoksa alan hiç yok.
export function gramerAlani(secili) { return secili && secili.length ? { gramer_kurallar: [...secili] } : {}; }
// Sorgudaki `?gramer=<id>` (Gramer'deki "Bu kuralla bir hikâye oku"): liste varsa yalnız öğrenilmiş kural seçili gelir;
// liste henüz yoksa biçimce geçerli kimlik bekletilir.
export function ilkGramer(kurallar, id) {
  if (!id || !KURAL_KIMLIK.test(id)) return [];
  if (!Array.isArray(kurallar)) return [id];
  return kurallar.some((k) => k.id === id && k.durum === "ogrendim") ? [id] : [];
}
const GRAMER_ILK_GORUNEN = 6;  // uzun listede ilk bu kadar kural, kalanı "Hepsini göster" ile

// "Başka yol" bağlantıları: aralarında görünmez ayırıcı olmadan da ayrı okunur.
export function baskaYol() {
  return h("div", { sinif: "baska-yol" },
    h("a", { sinif: "eylem-baglanti", href: "#/metin" }, "Kendi metnini oku"),
    h("span", { sinif: "baska-yol-ayrac", "aria-hidden": "true" }, "·"),
    h("a", { sinif: "eylem-baglanti", href: "#/metin?sekme=hazirlik" }, "Bir kaynağa hazırlan"));
}

export default async function hikayeIste(kok, ctx) {
  if (ctx.arg && ctx.arg !== "yeni") { location.replace(`#/oku/${ctx.arg}`); return; }
  const o = await ozetAl(false).catch(() => null);
  if (!ctx.aktif()) return;
  const q = ctx.sorgu;
  const yarimId = o && o.hikayeler && o.hikayeler.yarim;
  const yarim = yarimId ? { id: yarimId, baslik: ((o.hikayeler.liste || []).find((x) => x.id === yarimId) || {}).baslik } : null;
  let tur = q.get("tur") || "tek", uzunluk = "", zorluk = "";

  // Yeni kelime ayarı: dil profilindeki varsayılan (Ayarlar'dan değişir); bu ekran onu kaydetmez.
  const dp = ((durum.baglam && durum.baglam.profil && durum.baglam.profil.diller) || {})[durum.dil] || {};
  let sayi = Number.isInteger(dp.yeni_kelime_sayisi) ? dp.yeni_kelime_sayisi : 3;
  let kaynak = dp.yeni_kelime_kaynagi === "yapay" ? "yapay" : "havuz";
  let tavan = YENI_UST;              // ilk önizlemeden sonra sunucunun hesapladığı değer
  let model = null;                  // son önizleme (düzenlenebilir)
  let evre = "bos";                  // bos | yukleniyor | hazir | hata
  let hataMetni = "";
  const kendi = [];
  let gramerYanit = null;            // GET /api/gramer (yüklenince); bölüm isteğe bağlı
  let gramerHepsi = false;           // "Hepsini göster" açıldı mı
  let gramerSecili = ilkGramer(null, q.get("gramer"));
  const haricEk = new Set();         // öğrencinin çıkardığı ya da değiştirdiği kelimeler: yeniden seçimde gelmez
  for (const k of (q.get("kelimeler") || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean)) if (kelimeGecerliMi(k) && !kendi.includes(k) && kendi.length < YENI_UST) kendi.push(k);
  let sira = 0, kontrol = { durdu: false };
  const toplam = () => (model ? model.liste.length : 0) + kendi.length;

  const konu = h("input", { type: "text", id: "hi-konu", maxlength: "200", "aria-describedby": "hi-konu-yardim" });
  const kelimeler = h("input", { type: "text", id: "hi-kelimeler", lang: durum.dil, autocomplete: "off", "aria-describedby": "hi-kelime-yardim" });
  const kolay = h("input", { type: "checkbox", id: "hi-kolay" });
  const kolayNot = h("p", { sinif: "kucuk soluk kolay-not", hidden: true }, "Bugün kolay olsun açıkken zorluk Rahat olarak alınır.");
  const zorlukGrubu = secimGrubu([["", "Varsayılan"], ...Object.entries(ZORLUK_AD)], zorluk, (d) => { zorluk = d; zorAc.goster(d); onizle(); }, { etiket: "Zorluk" });
  kolay.addEventListener("change", () => {
    zorlukGrubu.querySelectorAll("input").forEach((i) => { i.disabled = kolay.checked; });
    zorlukGrubu.classList.toggle("pasif", kolay.checked);
    kolayNot.hidden = !kolay.checked;
    onizle();
  });

  const kelimeHata = h("p", { sinif: "hata-metin", "aria-live": "assertive" });
  const aciklama = (harita, ilk) => { const p = h("p", { sinif: "secenek-aciklama kucuk soluk", "aria-live": "polite" }, harita[ilk] || ""); p.goster = (k) => { p.textContent = harita[k] || ""; }; return p; };
  const turAc = aciklama(TUR_ACIKLAMA, tur), zorAc = aciklama(ZORLUK_ACIKLAMA, zorluk);

  const olculmedi = !!o && !o.kelime_tahmini;  // ölçüm yoksa sunucu hikâyeyi reddeder: düğme ölçüme götürür
  const yaz = dugme(olculmedi ? "Önce seviyeni ölç" : "Yaz", { tip: "submit", tur: yarim ? "ikincil" : "birincil", buyuk: true });
  const yazDurumu = () => { yaz.disabled = !olculmedi && (evre === "yukleniyor" || evre === "hata"); };

  // ---- Yeni kelimeler bölümü ----
  const cipYer = h("div", { sinif: "yeni-cipler" });
  const kaynakYer = h("div");
  const notYer = h("p", { sinif: "kucuk soluk yeni-not", "aria-live": "polite" });
  const listeYer = h("div", { sinif: "yeni-liste-yer" });
  const havuzSayisi = o && o.kelimeler ? o.kelimeler.ogreneceklerde : null;
  const kaynakGrubu = () => secimGrubu([
    ["havuz", Number.isInteger(havuzSayisi) ? `Kelime havuzumdan (Öğreneceklerim, ${havuzSayisi} kelime)` : "Kelime havuzumdan (Öğreneceklerim)"],
    ["yapay", "Seviyeme göre yapay zekâ seçsin"],
  ], kaynak, (d) => { kaynak = d; onizle(); }, { etiket: "Kelime kaynağı", ek: "dikey" });
  kaynakYer.append(kaynakGrubu());

  // ---- Gramer: ağırlık verilecek kurallar (isteğe bağlı, 0-3, yalnız öğrenilmiş) ----
  const gramerYer = h("section", { sinif: "iste-yeni iste-gramer", "aria-labelledby": "hi-gramer-ad", hidden: true });
  function gramerCiz() {
    const hal = gramerBolumu(gramerYanit);
    if (hal === "gizli") { temizle(gramerYer); gramerYer.hidden = true; return; }
    gramerYer.hidden = false;
    const baslik = h("h2", { id: "hi-gramer-ad", sinif: "iste-bolum-ad" }, "Ağırlık verilecek gramer kuralları (isteğe bağlı)");
    if (hal === "bos") {
      temizle(gramerYer, baslik, h("p", { sinif: "kucuk soluk" }, h("a", { href: "#/gramer" }, "Önce Gramer'den bir kural öğren"),
        "; öğrendiğin kurallar burada seçilebilir."));
      return;
    }
    const liste = ogrenilenKurallar(gramerYanit);
    const gorunen = gramerHepsi ? liste : liste.filter((k, i) => i < GRAMER_ILK_GORUNEN || gramerSecili.includes(k.id));
    const dolu = gramerSecili.length >= GRAMER_UST;
    const sec = (id) => { gramerSecili = gramerDegistir(gramerSecili, id); gramerCiz(); };
    temizle(gramerYer, baslik,
      h("p", { sinif: "kucuk soluk" }, `Seçtiğin kurallar hikâyede birkaç kez geçer. En çok ${GRAMER_UST} kural; boş bırakabilirsin.`),
      h("div", { sinif: "gramer-secim", role: "group", "aria-label": "Öğrendiğin gramer kuralları" },
        gorunen.map((k) => {
          const secili = gramerSecili.includes(k.id);
          return h("button", { type: "button", sinif: `cip cip-dugme${secili ? " secili" : ""}`, "aria-pressed": String(secili),
            disabled: !secili && dolu, onclick: () => sec(k.id) }, secili ? ikon("tamam") : null, k.ad);
        })),
      gorunen.length < liste.length ? dugme(`Hepsini göster (${liste.length})`, { tur: "ucuncul", kucuk: true, onclick: () => { gramerHepsi = true; gramerCiz(); } }) : null,
      h("p", { sinif: "kucuk soluk gramer-secim-not", "aria-live": "polite" }, dolu ? `${GRAMER_UST} kural seçtin; başka kural eklemek için birini çıkar.` : ""));
  }
  al("/api/gramer", { dil: durum.dil }).then((r) => {
    if (!ctx.aktif()) return;
    gramerYanit = r || null;
    gramerSecili = gramerBolumu(gramerYanit) === "secim" ? gramerSecili.filter((id) => ilkGramer(gramerYanit.kurallar, id).length) : [];
    gramerCiz();
  }).catch(() => { if (ctx.aktif()) { gramerYanit = null; gramerSecili = []; gramerCiz(); } });

  const sayiAyarla = (n) => { sayi = Math.max(0, Math.min(n, tavan, YENI_UST)); if (sayi < kendi.length) kendi.length = sayi; onizle(); };
  function cipCiz() {
    const ad = "yeni-sayi";
    const cipSatir = h("div", { sinif: "segment kucuk", role: "radiogroup", "aria-label": "Yeni kelime sayısı" },
      cipler(tavan).map(([d, m, pasif]) => h("label", { sinif: `segment-oge${pasif ? " pasif" : ""}` },
        h("input", { type: "radio", name: ad, value: String(d), checked: d === sayi, disabled: pasif, onchange: () => sayiAyarla(d) }),
        h("span", null, m))));
    temizle(cipYer, cipSatir,
      h("div", { sinif: "yeni-adim" },
        h("button", { type: "button", sinif: "dugme ikincil kucuk-dugme", "aria-label": "Bir azalt", disabled: sayi <= 0, onclick: () => sayiAyarla(sayi - 1) }, "−"),
        h("output", { sinif: "yeni-sayi", "aria-live": "polite" }, String(sayi)),
        h("button", { type: "button", sinif: "dugme ikincil kucuk-dugme", "aria-label": "Bir artır", disabled: sayi >= Math.min(tavan, YENI_UST), onclick: () => sayiAyarla(sayi + 1) }, "+")));
  }

  const satirCiz = (k, kendiMi) => h("li", { sinif: "yeni-satir" },
    h("div", { sinif: "yeni-kelime" },
      h("span", { sinif: "yeni-lemma", lang: durum.dil }, k.lemma),
      k.anlam ? h("span", { sinif: "yeni-anlam" }, k.anlam) : null,
      h("span", { sinif: "yeni-kaynak" }, KAYNAK_AD[kendiMi ? "kendi" : k.kaynak] || "")),
    h("div", { sinif: "yeni-eylem" },
      !kendiMi && model && model.yedek.length ? dugme("Değiştir", { kucuk: true, tur: "ucuncul", "aria-label": `${k.lemma} yerine başka kelime`, onclick: () => { degistir(model, k.lemma); listeCiz(); } }) : null,
      dugme("Çıkar", { kucuk: true, tur: "ucuncul", "aria-label": `${k.lemma} kelimesini çıkar`, onclick: () => {
        if (kendiMi) kendi.splice(kendi.indexOf(k.lemma), 1); else cikar(model, k.lemma);
        sayi = toplam(); haricEk.add(k.lemma); cipCiz(); listeCiz();
      } })));

  function listeCiz() {
    const satirlar = [...(model ? model.liste : []).map((k) => satirCiz(k, false)), ...kendi.map((l) => satirCiz({ lemma: l, anlam: null, kaynak: "kendi" }, true))];
    let icerik;
    if (evre === "yukleniyor") icerik = h("p", { sinif: "soluk yeni-bos", role: "status" }, "Kelimeler seçiliyor…");
    else if (evre === "hata") icerik = h("div", { "aria-live": "assertive" }, h("p", { sinif: "hata-metin" }, hataMetni), dugme("Tekrar dene", { tur: "ucuncul", kucuk: true, onclick: () => onizle() }));
    else if (satirlar.length) icerik = h("ul", { sinif: "yeni-liste" }, satirlar);
    else icerik = h("p", { sinif: "soluk yeni-bos" }, sayi === 0 ? "Yeni kelime olmadan yazılır." : "Önerilecek uygun kelime bulunamadı.");
    temizle(listeYer, icerik);
    const kesildi = model && model.kirpilan > 0 ? `Bu uzunluğa en çok ${tavan} yeni kelime sığar.` : "";
    notYer.textContent = [evre === "hazir" && model ? model.not : "", kesildi].filter(Boolean).join(" ");
    yazDurumu();
  }

  // Önizleme: havuz anında, yapay ya da eksik havuz kısa bir iş. Seçenekler değişince son istek geçerli kalır.
  async function onizle() {
    cipCiz();
    const no = ++sira;
    kontrol.durdu = true; kontrol = { durdu: false };
    const benim = kontrol;
    if (olculmedi) { evre = "bos"; listeCiz(); return; }
    const istenen = Math.max(0, sayi - kendi.length);
    evre = "yukleniyor"; listeCiz();
    const govde = { dil: durum.dil, sayi: istenen, kaynak };
    if (uzunluk) govde.uzunluk = uzunluk;
    const z = kolay.checked ? "rahat" : zorluk;
    if (z) govde.zorluk = z;
    if (q.get("seri")) govde.seri = q.get("seri");
    if (q.get("seviye")) govde.seviye = q.get("seviye");
    const haric = [...haricEk, ...kendi].slice(-50);
    if (haric.length) govde.haric = haric;
    try {
      let r = await gonder("/api/hikaye/kelime-onizleme", govde);
      if (r.is_id) {
        const is = await isBekle(r.is_id, () => { if (!ctx.aktif()) benim.durdu = true; }, benim);
        if (!is) return;
        if (is.durum !== "bitti") throw new Error((is.hata && is.hata.mesaj) || "Kelimeler seçilemedi.");
        r = is.sonuc;
      }
      if (no !== sira || !ctx.aktif()) return;
      model = modelKur(r); tavan = Number.isInteger(r.tavan) ? r.tavan : tavan;
      if (sayi > tavan) sayi = tavan;
      evre = "hazir";
    } catch (e) {
      if (no !== sira || !ctx.aktif()) return;
      model = null; evre = "hata"; hataMetni = e.message || "Kelimeler seçilemedi.";
    }
    cipCiz(); listeCiz();
  }

  function kendiEkle() {
    const liste = kelimeler.value.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
    const kotu = liste.find((x) => !kelimeGecerliMi(x));
    if (kotu) { kelimeHata.textContent = KELIME_HATA(kotu); kelimeler.focus(); return false; }
    const yeniler = liste.filter((x, i) => !kendi.includes(x) && liste.indexOf(x) === i && !(model && model.liste.some((k) => k.lemma === x)));
    if (toplam() + yeniler.length > Math.min(tavan, YENI_UST)) { kelimeHata.textContent = `Bu uzunluğa en çok ${Math.min(tavan, YENI_UST)} yeni kelime sığar.`; return false; }
    kelimeHata.textContent = "";
    kendi.push(...yeniler); kelimeler.value = "";
    sayi = toplam(); cipCiz(); listeCiz();
    return true;
  }
  kelimeler.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); kendiEkle(); } });

  const form = h("form", { sinif: "iste-form", novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (olculmedi) { location.hash = "#/olcum"; return; }
    if (yaz.disabled) return;
    if (kelimeler.value.trim() && !kendiEkle()) return;
    yaz.disabled = true;
    await hikayeBaslat({
      tur, uzunluk: uzunluk || null, zorluk: kolay.checked ? "rahat" : (zorluk || null),
      konu: konu.value.trim() || null,
      ...(model ? istekAlanlari(model, kendi) : { yeni_sayi: kendi.length, kaynak: "havuz", kelimeler: [], anlamlar: {}, kendi: [...kendi] }),
      seri: q.get("seri"), secim: q.get("secim"), seviye: q.get("seviye"),
      ...(q.get("odak") ? { odak: q.get("odak") } : {}),
      ...gramerAlani(gramerSecili),
    });
    yazDurumu();
  } });

  const yarimKutu = h("div");
  if (yarim) {
    temizle(yarimKutu, h("section", { sinif: "kart iste-yarim", "aria-label": "Yarım kalan hikâye" },
      h("p", { sinif: "ust-etiket" }, "Yarım kalan"),
      h("p", { sinif: "iste-yarim-ad", lang: durum.dil }, yarim.baslik || yarim.id),
      h("div", { sinif: "dugme-satir" },
        dugme("Onu bitir", { tur: "birincil", ikon: "oku", onclick: () => { location.hash = `#/oku/${yarim.id}`; } }),
        dugme("Yeni yaz", { tur: "ucuncul", onclick: () => { yarimKutu.replaceChildren(); yaz.classList.add("birincil"); yaz.focus(); } }))));
  }

  const ayarVar = ["tur", "seri", "secim", "seviye"].some((k) => q.get(k));
  const ayar = (ad, ...c) => h("div", { sinif: "ayar" }, h("p", { sinif: "ayar-ad" }, ad), ...c);
  temizle(form,
    h("section", { sinif: "iste-yeni", "aria-labelledby": "hi-yeni-ad" },
      h("h2", { id: "hi-yeni-ad", sinif: "iste-bolum-ad" }, "Yeni kelimeler"),
      h("p", { sinif: "kucuk soluk" }, "Hikâyede geçmesini istediğin kelimeleri seç. Bu liste kaydedilmez."),
      h("div", { sinif: "ayar" }, h("p", { sinif: "ayar-ad" }, "Kaç tane"), cipYer),
      h("div", { sinif: "ayar" }, h("p", { sinif: "ayar-ad" }, "Nereden"), kaynakYer),
      listeYer, notYer,
      h("div", { sinif: "alan yeni-ekle" },
        h("label", { for: "hi-kelimeler", sinif: "alan-etiket" }, "Kendin ekle"),
        h("div", { sinif: "satir-giris" }, kelimeler, dugme("Ekle", { onclick: kendiEkle })),
        h("p", { id: "hi-kelime-yardim", sinif: "alan-ipucu kucuk soluk" }, "Birden fazla kelimeyi virgülle ayır."), kelimeHata)),
    gramerYer,
    h("details", { sinif: "iste-ayar", open: ayarVar }, h("summary", null, "Tür, uzunluk, zorluk ve konu"),
      ayar("Tür", secimGrubu(Object.entries(TUR_AD).filter(([k]) => k !== "kendi"), tur, (d) => { tur = d; turAc.goster(d); }, { etiket: "Tür", ek: "kucuk" }), turAc),
      ayar("Uzunluk", secimGrubu([["", "Varsayılan"], ...Object.entries(UZUNLUK_AD)], uzunluk, (d) => { uzunluk = d; onizle(); }, { etiket: "Uzunluk", ek: "kucuk" })),
      ayar("Zorluk", zorlukGrubu, zorAc,
        h("label", { sinif: "onay-satir", for: "hi-kolay" }, kolay, " Bugün kolay olsun"), kolayNot),
      h("div", { sinif: "alan" },
        h("label", { for: "hi-konu", sinif: "alan-etiket" }, "Konu"), konu,
        h("p", { id: "hi-konu-yardim", sinif: "alan-ipucu kucuk soluk" }, "Boşsa ilgi alanlarından seçilir."))),
    h("div", { sinif: "dugme-satir iste-yaz" }, yaz),
    baskaYol());

  const notlar = [];
  if (q.get("seri")) notlar.push("Bu istek bir serinin devamı olarak gönderilecek.");
  if (q.get("seviye")) notlar.push(`Seviye denemesi: ${q.get("seviye")}`);
  temizle(kok, sayfaBasligi("Yeni hikâye", { alt: notlar.length ? notlar.join(" ") : "Değiştirmediğin seçenekler için kayıtlı ayarların kullanılır." }), yarimKutu, form);
  cipCiz();
  onizle();
}
