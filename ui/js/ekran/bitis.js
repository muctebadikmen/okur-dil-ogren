// Bitiş: bir bölümün son sayfası gibi. Nasıldı? · özet · "Bu hikâyenin yeni kelimeleri" (tek liste) · kaydedilenler + Anki · isteğe bağlı çalışmalar.
// Listede her kelime "Öğren" seçili gelir; öğrenci bildiklerini "Biliyorum" yapar, sonra Kaydet. Hiçbir şey kendiliğinden Anki'ye gitmez.
// İlke: bitirmek hiçbir kartı cevaplamaz; kayıt yalnız öğrencinin Kaydet'iyle olur (olay `gonder` taşımaz, Anki gönderimi ayrı düğme).
import { h, temizle } from "../dom.js";
import { al, gonder, isBekle } from "../api.js";
import { durum, ozetAl, ozetSil } from "../durum.js";
import { sayi, tahmin, NASILDI_AD, ZORLUK_AD } from "../bicim.js";
import { dugme, secimGrubu, panel, sayiSatiri, iskelet, hataKutusu, sayfaBasligi, bolum, ogrenciHataMetni } from "../bilesen/ui.js";
import { ekranBayragi } from "../mock/bayrak.js";
import { etkinDil } from "./okuma.js";
import { durumEtiketi, ankiEtiketi } from "../bilesen/etiket.js";
import { ankiGonderDugmesi } from "../bilesen/anki-gonder.js";
import { bildir } from "../bilesen/bildirim.js";
import { hikayeBaslat, kelimeOlayYaz } from "../bilesen/is.js";
import { seviyeOneriDugmeleri } from "../bilesen/seviye-oneri.js";

// ---------- saf karar mantığı (ekrandan bağımsız, test edilir) ----------
const anlamMetni = (o) => String((o && typeof o === "object" ? o.bu_cumlede : o) || "");

// Küçük kaynak etiketi (araçtaki `kaynak` alanı): hedef | bakildi | yeni.
export const KAYNAK_AD = { hedef: "Hikâyenin kelimesi", bakildi: "Dokunduğun", yeni: "İlk kez gördüğün" };

// Bitiş listesi satırı (araç satırı + anlam_onerisi): her satır "Öğren" seçili; anlam alanı kayıtlı anlamla, yoksa öneriyle dolu.
export function satirKur(s) {
  const kayit = String(s.anlam || "");
  const oneri = anlamMetni(s.anlam_onerisi);
  return { lemma: s.lemma, kaynak: s.kaynak, kaynakAd: KAYNAK_AD[s.kaynak] || "", yuzey: s.yuzey || s.lemma, cumle: s.cumle || "", cumleId: s.cumle_id || "",
    anlam: kayit || oneri, oneri: !kayit && !!oneri, secim: "ogren" };
}
export const listeKur = (liste) => (liste || []).map(satirKur);

// Karar seçenekleri: [iç değer, etiket, tek satır açıklama]. "Karar verme" yok: üç seçenekten biri hep seçili.
const OGREN = ["ogren", "Öğren", "Karta çevrilir; anlamını yazarsın."];
const BILIYORUM = ["biliyorum", "Biliyorum", "Bir daha sorulmaz."];
export const ADAY_SECENEKLERI = [OGREN, BILIYORUM, ["sonra", "Sonra", "Öğreneceklerinde bekler, sonraki hikâyede çıkar."]];
// Eski sözleşme (okurken bakılan kelimeye "Karar verme"): yeni bitiş kullanmaz, eski testler okur.
export const BAKTIK_SECENEKLERI = [...ADAY_SECENEKLERI, ["hicbiri", "Karar verme", "Hiçbir şey kaydedilmez."]];

// Olaylar (V1-V3): Öğren+anlam -> ogren (hedef/yeni kaynak "bitis", bakılan "hikaye"); Öğren ama anlamsız -> sonra (anlamsız kart oluşmaz);
// Biliyorum -> biliyorum (kullanici); Sonra -> sonra (manuel). `gonder` yok: Anki gönderimi öğrencinin ayrı düğmesi.
export function olaylariUret(satirlar, hikayeId) {
  const olaylar = [];
  for (const x of satirlar) {
    const anlam = String(x.anlam || "").trim();
    if (x.secim === "biliyorum") olaylar.push({ olay: "biliyorum", lemma: x.lemma, kaynak: "kullanici" });
    else if (x.secim === "ogren" && anlam) olaylar.push({ olay: "ogren", lemma: x.lemma, anlam, cumle: x.cumle, yuzey: x.yuzey, kaynak: x.kaynak === "bakildi" ? "hikaye" : "bitis", kaynak_id: hikayeId });
    else olaylar.push({ olay: "sonra", lemma: x.lemma, ...(anlam ? { anlam } : {}), cumle: x.cumle, kaynak: "manuel" });
  }
  return olaylar;
}
export const anlamsizOgrenler = (satirlar) => satirlar.filter((x) => x.secim === "ogren" && !String(x.anlam || "").trim());

// Kaydet: liste varken ve kaydedilmemişken etkin (varsayılan seçimle de). Anlamsız "Öğren" satırı engellemez, Öğreneceklerinde bekler.
export function kaydetDurumu(satirlar, kaydedildi = false) {
  const anlamsiz = anlamsizOgrenler(satirlar).length;
  return { pasif: !!kaydedildi || !satirlar.length, anlamsiz, not: kaydedildi || !anlamsiz ? "" : `Anlamı olmayan ${sayi(anlamsiz)} kelime Öğreneceklerinde bekleyecek.` };
}
export const ayrilisMetni = (n) => (n > 0 ? `Kaydedilmemiş ${sayi(n)} kelime var.` : null);
export const kesilenNotu = (n) => (n > 0 ? `${sayi(n)} kelime daha vardı; sonraki hikâyelerde çıkar.` : null);

// ---- eski saf işlevler (K9-B öncesi karar modeli; okuma_bitis3 testleri okur) ----
const ANLAM_GEREKLI = "Öğrenmek istediğin her kelime için Türkçe anlam gerekli.";
export const bekleyenKararlar = (adaylar, baktik) => [...adaylar, ...baktik].filter((x) => x.secim !== x.varsayilan);
export const eksikAnlamlar = (adaylar, baktik) => [...adaylar, ...baktik].filter((x) => x.secim === "ogren" && !String(x.anlam).trim());
export function kaydetNedeni(adaylar, baktik, kaydedildi = false) {
  if (kaydedildi) return "";
  if (eksikAnlamlar(adaylar, baktik).length) return ANLAM_GEREKLI;
  if (!bekleyenKararlar(adaylar, baktik).length) return "Kaydetmek için bir kelimede seçim yap.";
  return "";
}

// "Kelime tahmini" satırı: araç aralık verdiyse "≈ 1.900 (1.850-1.950)", vermediyse yalnız "≈ 1.900".
export const kelimeTahmini = (kt) => tahmin({ deger: kt && kt.sonra, alt: kt && kt.alt, ust: kt && kt.ust });

// Kayıtlı sayılan kelime: durumu var ve yalnız kuyrukta (Öğreneceklerde) değil; hedef aday kuyrukta kalırsa hâlâ karar bekler.
const kayitliMi = (kayitlilar, L) => { const d = (kayitlilar || {})[L]; return !!(d && d.durum && d.durum !== "ogreneceklerde"); };

// Bu okumada zaten kaydedilmiş kelimeler (okurken karttan kaydedilenler dahil): bitişte durum + Anki etiketiyle gösterilir.
// Baktığın kelimede sunucu `durum` verdiyse kayıtlıdır (kuyruktakiler dahil); kart adayı yalnız kayıtlıysa sayılır.
export function kaydedilenKelimeler(baktiklarin, kartAdaylari, kayitlilar) {
  const l = [];
  for (const x of baktiklarin || []) if (x.durum || kayitliMi(kayitlilar, x.lemma)) l.push(x.lemma);
  for (const a of kartAdaylari || []) if (kayitliMi(kayitlilar, a.lemma)) l.push(a.lemma);
  return [...new Set(l)];
}

// Kendi metninden bir parça ve sonrası varsa sonraki parçanın bağlantısı; yoksa null.
export function sonrakiParcaBaglantisi(hik) {
  const p = hik && hik.tur === "kendi" && Array.isArray(hik.parca) ? hik.parca : null;
  return p && p[0] < p[1] ? `#/metin/sonraki/${hik.id}` : null;
}

// "Şimdi değil" oturum boyunca kalır (sayfa yenilense de).
const simdiAnahtar = (id) => `okur.bitis.simdi.${id}`;
const simdiOku = (id) => { try { return sessionStorage.getItem(simdiAnahtar(id)) === "1"; } catch { return false; } };
const simdiYaz = (id, v) => { try { if (v) sessionStorage.setItem(simdiAnahtar(id), "1"); else sessionStorage.removeItem(simdiAnahtar(id)); } catch { /* özel pencere */ } };

// "Nasıldı?" önerisi (araç `zorluk_onerisi`): zorluk yalnız öğrencinin ayarı; öneri tek dokunuşla kabul edilir ya da kapatılır.
export function zorlukOnerisi(r) {
  const o = r && (r.zorluk_onerisi || (r.bitis && r.bitis.zorluk_onerisi));
  return o && o.metin && o.sonra ? o : null;
}
export const zorlukKabulIstegi = (dil, o) => ({ dil, anahtar: "zorluk", deger: o.sonra });
export const zorlukKabulMetni = (o) => `Zorluk ayarın: ${ZORLUK_AD[o.sonra] || o.sonra}. Ayarlar'dan değiştirebilirsin.`;

export default async function bitis(kok, ctx) {
  const id = ctx.arg;
  const dil = etkinDil(id); // dil, adresteki hikâye kimliğinin önekinden
  if (typeof dil !== "string") { temizle(kok, sayfaBasligi("Bitiş"), h("p", { sinif: "soluk" }, dil.hata)); return; }
  const kontrol = { durdu: false };
  ctx.kapaninca(() => { kontrol.durdu = true; });
  const veri = await al("/api/okuma", { dil, id });
  if (!ctx.aktif()) return;
  const hik = veri.hikaye;
  const kayitlilar = veri.kayitlilar || {};
  const cumleler = new Map();
  const ilkGecis = new Map(); // lemma -> {cid, no}: "Anlamını bul" için hikâyedeki ilk cümle
  for (const p of hik.paragraflar) for (const c of p) {
    cumleler.set(c.id, c.metin);
    for (const t of c.parcalar || []) {
      const L = String(t.lemma || t.m || "").toLowerCase();
      if (t.k && !t.ad && L && !ilkGecis.has(L)) ilkGecis.set(L, { cid: c.id, no: t.no });
    }
  }

  // Kayıtlı özeti açarken de bu üç değer çizimden önce hazır olmalı.
  let ankiBekleyenN = 0;          // sıfırdan büyükse bu düğme ekranın birincili olur ("Sıradaki metin" ikincil kalır)
  let ankiTur = () => "ikincil";  // kararlar() kurulunca: Kaydet işi bitince birincil
  let karRef = null;

  if (veri.oturum && veri.oturum.bitti && veri.oturum.bitis) {
    const kayit = veri.oturum.bitis; // sunucuda doğrudan bitiş nesnesi; sarmalı biçim de kabul edilir
    ozetCiz({ bitis: kayit.bitis || kayit, baktiklarin: veri.oturum.baktiklarin || kayit.baktiklarin || [], anki: null }, true);
    return;
  }

  // ---------- Nasıldı? ----------
  temizle(kok, sayfaBasligi("Nasıldı?", { alt: h("span", { sinif: "bitis-ad", lang: durum.dil }, hik.baslik) }),
    h("div", { sinif: "nasildi" }, Object.entries(NASILDI_AD).map(([k, ad]) => dugme(ad, { buyuk: true, onclick: () => bitir(k) }))),
    h("p", { sinif: "nasildi-gec" }, dugme("Geç", { tur: "ucuncul", onclick: () => bitir(null) })));
  const nasildiBayrak = ekranBayragi("nasildi");
  if (nasildiBayrak) bitir(nasildiBayrak === "gec" ? null : nasildiBayrak);

  async function bitir(nasildi) {
    temizle(kok, sayfaBasligi("Okuma bitiyor"), iskelet(2, "Kaydediliyor"));
    try {
      const r = await gonder("/api/okuma/bitir", { dil, hikaye_id: id, nasildi });
      ozetSil();
      if (ctx.aktif()) ozetCiz(r, r.zaten_bitti);
    } catch (e) {
      if (ctx.aktif()) temizle(kok, sayfaBasligi("Okuma bitmedi"), hataKutusu(e, () => bitir(nasildi)));
    }
  }

  // ---------- özet ----------
  function ozetCiz(r, zatenBitti) {
    const b = r.bitis || r;
    const sy = b.sayilar || {};
    const okuma = [];
    if (b.sure_dk !== null && b.sure_dk !== undefined) okuma.push(["Süre", `≈ ${sayi(b.sure_dk)} dk`]);
    okuma.push(["Baktığın kelime", sy.bakilan ?? 0], ["Anlamadığın yer", sy.anlamadim ?? 0]);
    const sonra = [];
    if (b.kelime_tabani) sonra.push(["Kelime tahmini", kelimeTahmini(b.kelime_tabani)]);
    if (b.tekrar) sonra.push(["Bugün tekrar", b.tekrar.bugun], ["Yarın tekrar", b.tekrar.yarin]);
    const ozetKart = h("section", { sinif: "bitis-ozet", "aria-label": "Özet" }, sayiSatiri(okuma, { ek: "yatay uc" }), sonra.length ? sayiSatiri(sonra, { ek: "yatay uc" }) : null);
    if (!b.tekrar && r.anki === "erisilemedi") ozetKart.append(h("p", { sinif: "soluk kucuk" }, "Anki kapalı; tekrar sayıları görünmüyor."));
    const oneri = zorlukOnerisi(r);
    if (oneri && !zatenBitti) {
      const kutu = h("div", { sinif: "bitis-zorluk", role: "group", "aria-label": "Zorluk önerisi" });
      const soru = h("p", null, oneri.metin);
      const dugmeler = h("p", { sinif: "bitis-zorluk-dugme" });
      const evet = dugme("Evet", { tur: "birincil", kucuk: true, onclick: async () => {
        evet.disabled = true; hayir.disabled = true;
        try { await gonder("/api/profil/ayar", zorlukKabulIstegi(dil, oneri)); ozetSil(); temizle(kutu, h("p", null, zorlukKabulMetni(oneri))); }
        catch (err) { evet.disabled = false; hayir.disabled = false; bildir(ogrenciHataMetni(err), { hata: true }); }
      } });
      const hayir = dugme("Hayır", { tur: "ucuncul", kucuk: true, onclick: () => kutu.remove() });
      dugmeler.append(evet, " ", hayir);
      kutu.append(soru, dugmeler);
      ozetKart.append(kutu);
    }
    const seviyeYer = h("div");
    const kararYer = h("div");
    const secenekYer = h("div");
    temizle(kok, sayfaBasligi("Okuma bitti", { alt: h("span", { sinif: "bitis-ad", lang: durum.dil }, `${hik.baslik}${zatenBitti ? " · daha önce kaydedilmişti" : ""}`) }),
      ozetKart, seviyeYer, kararYer, secenekYer);

    ozetAl(false).then((o) => {
      if (!ctx.aktif() || !o.acik_seviye_onerisi) return;
      const denendi = hik.seviye === o.acik_seviye_onerisi;
      if (denendi || b.seviye_onerisi) seviyeYer.replaceWith(seviyeOneriDugmeleri(o, () => { location.hash = "#/bugun"; }, { denemeDugmesi: !denendi }));
    }).catch(() => {});

    const kar = kararlar(kararYer, b, r.baktiklarin || [], r.anlam_isleri || []);
    karRef = kar;
    secenekler(secenekYer, b, kar, devamEt);
    if (ekranBayragi("bitisonay") && kar.bekleyen()) kar.onayAc(kar.bekleyen(), () => {});

    // Sıradaki metin / bölüm için bekleyen karar varsa aynı onay (ctx.ayrilirken ile aynı seçenekler).
    function devamEt(fn) {
      const n = kar.bekleyen();
      if (!n) { fn(); return; }
      kar.onayAc(n, fn);
    }
  }

  // ---------- kaydedilenler: durum + Anki etiketi, "Gönderilmeyenleri Anki'ye gönder" ve Kelimeler bağlantısı ----------
  // Bekleyen sayısı araç çıktısından (ozet.anki_bekleyen.kelime). Gönderme öğrencinin açık düğmesiyle olur, kendiliğinden değil.
  async function kaydedilenleriYaz(kutu, liste) {
    if (liste.length) { kutu.hidden = false; temizle(kutu, h("h2", null, "Kaydedilenler"), iskelet(2, "Kayıtlar yükleniyor")); }
    let kay = {}, ozet = null, hata = null;
    try {
      const [o, oz] = await Promise.all([al("/api/okuma", { dil, id }), ozetAl(false)]);
      kay = o.kayitlilar || {}; ozet = oz;
    } catch (e) { hata = e; }
    if (!ctx.aktif()) return;
    const n = ozet && ozet.anki_bekleyen ? ozet.anki_bekleyen.kelime : null;
    ankiBekleyenN = n || 0;
    temizle(kutu, liste.length ? h("h2", null, "Kaydedilenler") : null,
      liste.length ? h("ul", { sinif: "satir-listesi kaydedilenler" }, liste.map((k) => {
        const d = kay[k.lemma] || {};
        return h("li", { sinif: "kaydedilen" },
          h("span", { sinif: "kaydedilen-ad" }, h("b", { lang: durum.dil }, k.lemma), k.anlam ? h("span", { sinif: "soluk" }, k.anlam) : null),
          h("span", { sinif: "etiketler" }, durumEtiketi(d.durum), ankiEtiketi(d.anki_etiket)));
      })) : null,
      hata ? panel("uyari", h("p", null, "Kelimelerin durumu ve Anki bilgisi şu an alınamadı."), h("div", { sinif: "dugme-satir" }, dugme("Tekrar dene", { onclick: () => kaydedilenleriYaz(kutu, liste) }))) : null,
      n ? ankiGonderDugmesi(n, { tur: ankiTur(), sonra: () => kaydedilenleriYaz(kutu, liste) }) : null,
      liste.length || n ? h("p", { sinif: "bitis-kelimeler" }, h("a", { sinif: "eylem-baglanti", href: "#/kelimeler?anki=gonderilmedi" }, "Kelimeler'de gör")) : null);
    kutu.hidden = !kutu.firstChild; // gösterecek şey yoksa boş kart çizilmez
    if (karRef && karRef.birincilYenile) karRef.birincilYenile();
  }

  // ---------- kelime listesi ----------
  function kararlar(yer, b, baktiklarin, anlamIsleri) {
    // Zaten kaydedilmiş (kayitlilar'da durumu olan) kelimeler tekrar sorulmaz; Öğreneceklerde olan hedef kelime listede kalır.
    const kayitli = (L) => kayitliMi(kayitlilar, L);
    const hepsi = listeKur(b.bitis_listesi);
    const satirlar = hepsi.filter((x) => !kayitli(x.lemma));
    const durumu = { kaydedildi: false, bekleyen: () => 0, onayAc: () => {}, birincil: () => {} };
    const onceden = [...new Set([...kaydedilenKelimeler(baktiklarin, b.kart_adaylari, kayitlilar), ...hepsi.filter((x) => kayitli(x.lemma)).map((x) => x.lemma)])];
    // Kaydedilenler bölümü listeden bağımsız: her zaman çizilir (önceden kaydedilenler + gönderme, bekleyen > 0 ise).
    const kayitYer = h("section", { sinif: "bitis-bolum bitis-kayit", "aria-label": "Kaydedilenler", hidden: true });
    kaydedilenleriYaz(kayitYer, onceden.map((lemma) => ({ lemma, anlam: "" })));
    if (!satirlar.length) { temizle(yer, kayitYer); return durumu; } // her şey okurken ya da önceden kaydedilmiş

    let kaydedildi = false;
    const mesaj = h("p", { sinif: "karar-neden soluk", role: "status", "aria-live": "polite" });
    const onayYer = h("div");
    const kaydet = dugme("Kaydet", { onclick: () => kaydetTikla() });
    const bekleyen = () => (kaydedildi ? 0 : satirlar.length);
    durumu.bekleyen = bekleyen;
    ankiTur = () => (bekleyen() === 0 ? "birincil" : "ikincil");

    // Kaydedilmemiş listeyle ayrılırken uyarı (U7 sözleşmesi); "Kaydet" burada da aynı kaydı yapar. Kaydet'e basmadan ayrılmak hiçbir şey yazmaz.
    ctx.ayrilirken(() => {
      const m = ayrilisMetni(bekleyen());
      return m ? { metin: m, kaydet: async () => { await kaydetYap(); } } : null;
    });

    function guncelle() {
      const k = kaydetDurumu(satirlar, kaydedildi);
      kaydet.disabled = k.pasif;
      kaydet.classList.toggle("birincil", !k.pasif);
      mesaj.textContent = k.not;
      durumu.birincil(k.pasif);
    }
    durumu.guncelle = guncelle;

    async function kaydetYap() {
      const olaylar = olaylariUret(satirlar, id);
      if (!olaylar.length) return false;
      const bekleyenler = anlamsizOgrenler(satirlar).map((x) => x.lemma);
      await kelimeOlayYaz(olaylar);
      kaydedildi = true;
      durumu.kaydedildi = true;
      simdiYaz(id, false);
      guncelle();
      kaydedilenleriCiz(olaylar, bekleyenler);
      return true;
    }
    async function kaydetTikla() {
      kaydet.disabled = true;
      try { await kaydetYap(); } catch { guncelle(); }
    }

    durumu.onayAc = (n, fn) => {
      const kal = dugme("Kal", { tur: "ucuncul", onclick: () => { temizle(onayYer); const ilk = yer.querySelector("input[type=radio]:checked"); if (ilk) ilk.focus(); } });
      temizle(onayYer, panel("uyari", h("p", null, ayrilisMetni(n)),
        h("div", { sinif: "dugme-satir" },
          dugme("Kaydet ve devam", { tur: "birincil", onclick: async () => { try { await kaydetYap(); fn(); } catch { temizle(onayYer); } } }),
          dugme("Kaydetmeden devam", { onclick: () => { ctx.ayrilirken(() => null); fn(); } }),
          kal)));
      const ilk = onayYer.querySelector("button");
      if (ilk) ilk.focus();
    };

    // ----- satırlar -----
    const anlamBekleyen = new Set(); // anlam_isleri sürerken boş alanlar "hazırlanıyor" der
    async function anlamBul(x, giris, bulDugme, not) {
      const g = ilkGecis.get(String(x.lemma).toLowerCase());
      if (!g) { not.textContent = "Bu kelime metinde bulunamadı; anlamı kendin yazabilirsin."; giris.focus(); return; }
      bulDugme.disabled = true;
      not.textContent = "Anlam aranıyor…";
      try {
        const r = await gonder("/api/okuma/bak", { dil, hikaye_id: id, cumle_id: g.cid, no: g.no, kayit: false }); // yalnız sözlük: yeni bakış kaydı yazılmaz
        let s = r.sozluk;
        if (!s && r.is_id) {
          const is = await isBekle(r.is_id, null, kontrol);
          if (!is) return;
          if (is.durum === "bitti") s = is.sonuc;
        }
        const anlam = anlamMetni(s);
        if (anlam) { giris.value = anlam; x.anlam = anlam; x.dokunuldu = true; not.textContent = "Önerilen anlam; istersen düzelt."; bulDugme.hidden = true; guncelle(); }
        else { not.textContent = r.model_yok ? "Sözlük için yapay zeka aracı (Claude Code ya da Codex) gerekli; anlamı kendin yazabilirsin." : "Anlam bulunamadı; kendin yazabilirsin."; bulDugme.disabled = false; giris.focus(); }
      } catch (e) { not.textContent = `${ogrenciHataMetni(e)} Anlamı kendin yazabilirsin.`; bulDugme.disabled = false; }
    }

    const satir = (x) => {
      const giris = h("input", { type: "text", value: x.anlam, maxlength: "200", placeholder: "Türkçe anlamı", "aria-label": `${x.lemma} anlamı` });
      const not = h("p", { sinif: "soluk kucuk", role: "status", "aria-live": "polite" }, x.oneri ? "Önerilen anlam; istersen düzelt." : "");
      const bul = dugme("Anlamını bul", { tur: "ucuncul", onclick: () => anlamBul(x, giris, bul, not) });
      const alan = h("div", { sinif: "alan", hidden: true }, giris, h("div", { sinif: "dugme-satir" }, bul), not);
      const bulGoster = () => { bul.hidden = !!giris.value.trim() || anlamBekleyen.has(x.lemma); };
      giris.addEventListener("input", () => { x.anlam = giris.value; x.dokunuldu = true; bulGoster(); guncelle(); });
      if (!x.anlam && anlamIsleri.length) { anlamBekleyen.add(x.lemma); not.textContent = "Anlam hazırlanıyor…"; }
      bulGoster();
      // anlam_isleri bitince sözlük önbelleğinden gelen öneri; öğrencinin yazdığı ya da dolu alan ezilmez
      x.oneriVer = (m) => {
        anlamBekleyen.delete(x.lemma);
        if (m && !x.anlam.trim() && !x.dokunuldu) { x.anlam = m; x.oneri = true; giris.value = m; not.textContent = "Önerilen anlam; istersen düzelt."; }
        else if (!x.anlam.trim() && not.textContent === "Anlam hazırlanıyor…") not.textContent = "";
        bulGoster(); guncelle();
      };
      const goster = () => { alan.hidden = x.secim !== "ogren"; };
      const g = secimGrubu(ADAY_SECENEKLERI.map(([d, e]) => [d, e]), x.secim, (d) => { x.secim = d; goster(); guncelle(); }, { etiket: `${x.lemma} için karar`, ek: "kucuk" });
      goster();
      return h("li", { sinif: "karar" },
        h("div", null, h("b", { lang: durum.dil }, x.lemma), x.kaynakAd ? h("span", { sinif: "karar-kaynak soluk kucuk" }, x.kaynakAd) : null),
        x.cumle ? h("div", { sinif: "karar-cumle soluk", lang: durum.dil }, `“${x.cumle}”`) : null, g, alan);
    };

    const kutu = h("section", { sinif: "bitis-bolum", "aria-label": "Yeni kelimeler" });
    // her seçeneğin tek satır açıklaması (bir kez)
    const secenekAciklamasi = h("ul", { sinif: "secenek-not soluk kucuk" }, ADAY_SECENEKLERI.map(([, e, a]) => h("li", null, h("b", null, e), ` · ${a}`)));
    const kesilmis = kesilenNotu(b.kesilen);

    function listeyiCiz() {
      temizle(kutu,
        h("div", { sinif: "karar-grup" }, h("h2", null, "Bu hikâyenin yeni kelimeleri"),
          h("p", { sinif: "soluk kucuk karar-not" }, "Hepsi Öğren seçili. Bildiklerini 'Biliyorum' yap, sonra Kaydet."), secenekAciklamasi,
          h("ul", { sinif: "duz" }, satirlar.map(satir))),
        kesilmis ? h("p", { sinif: "soluk kucuk karar-kesilen" }, kesilmis) : null,
        mesaj,
        h("div", { sinif: "dugme-satir" }, kaydet, dugme("Şimdi değil", { tur: "ucuncul", onclick: () => { simdiYaz(id, true); ertelenmisCiz(); } })));
      guncelle();
    }
    function ertelenmisCiz() {
      const n = bekleyen();
      temizle(kutu, h("p", { sinif: "soluk" }, n ? `Kelime listen bekliyor (${sayi(n)} kelime).` : "Kelime listesini sonraya bıraktın."),
        dugme("Listeyi aç", { onclick: () => { simdiYaz(id, false); listeyiCiz(); } }));
      guncelle();
    }

    // anlam_isleri bitince hikâyenin sözlük önbelleğinden öneriler (iş sonucu yalnız {tamam}); yeniden açılışta bir kez bakılır.
    async function oneriler() {
      const eksik = () => satirlar.filter((x) => !x.anlam.trim());
      if (!eksik().length) return;
      try {
        if (anlamIsleri.length) for (const iid of anlamIsleri) { const is = await isBekle(iid, null, kontrol); if (!is) return; }
        const r = await al("/api/okuma/sozluk", { dil, id });
        if (!ctx.aktif()) return;
        const sz = r.sozluk || {};
        for (const x of satirlar) if (x.oneriVer) x.oneriVer(anlamMetni(sz[`${x.cumleId}|${x.lemma}`]));
      } catch { if (ctx.aktif()) for (const x of satirlar) if (x.oneriVer) x.oneriVer(""); }
    }

    // ----- Kaydetten sonra: önceden ve şimdi kaydedilen her kelime durum + Anki etiketiyle, ve gönderme -----
    function kaydedilenleriCiz(olaylar, anlamsizlar) {
      const yeniler = (olaylar || []).map((o) => ({ lemma: o.lemma, anlam: o.anlam || "" }));
      const liste = [...yeniler, ...onceden.filter((L) => !yeniler.some((k) => k.lemma === L)).map((lemma) => ({ lemma, anlam: "" }))];
      temizle(kutu, anlamsizlar.length ? h("p", { sinif: "soluk kucuk" }, `Anlamı olmadığı için Öğreneceklerinde bekliyor: ${anlamsizlar.join(", ")}.`) : null);
      kutu.hidden = !anlamsizlar.length;
      kaydedilenleriYaz(kayitYer, liste);
    }

    temizle(yer, kutu, kayitYer, onayYer);
    if (ekranBayragi("simdi")) simdiYaz(id, true);
    if (simdiOku(id)) ertelenmisCiz(); else listeyiCiz();
    oneriler();
    if (ekranBayragi("kaydet")) kaydetTikla();
    return durumu;
  }

  // ---------- isteğe bağlı ----------
  function secenekler(yer, b, kar, devam) {
    const anlamadim = b.anlamadim || [];
    const sonuc = h("div");
    const dugmeler = [];
    if (anlamadim.length) dugmeler.push(dugme(`Anlamadığın yerler (${sayi((b.sayilar || {}).anlamadim ?? 0)})`, { onclick: (e) => { e.currentTarget.disabled = true; anlamadimAc(sonuc, anlamadim); } }));
    const sonraki = [];
    if (hik.seri) {
      sonraki.push(dugme("Sonraki bölüm", { onclick: () => devam(() => hikayeBaslat({ tur: hik.tur, seri: hik.seri.id })) }));
      if (hik.secenekler) for (const s of hik.secenekler) dugmeler.push(dugme(s.etiket, { onclick: () => devam(() => hikayeBaslat({ tur: hik.tur, seri: hik.seri.id, secim: s.id })), title: s.ipucu || "" }));
    }
    const siradaki = dugme("Sıradaki metin", { onclick: () => devam(() => hikayeBaslat({})) });
    const parcaBag = sonrakiParcaBaglantisi(hik);
    if (parcaBag) sonraki.push(dugme("Sonraki parça", { onclick: () => devam(() => { location.hash = parcaBag; }) }));
    // Ekranda tek birincil: bekleyen karar varken "Kaydet", yoksa devam düğmesi.
    const devamDugmesi = sonraki[0] || siradaki;
    dugmeler.push(...sonraki, siradaki);
    // Kaydet bekliyorsa Kaydet; kaydedildiyse ve gönderilmeyen kelime varsa "Gönderilmeyenleri Anki'ye gönder"; yoksa devam düğmesi.
    kar.birincil = (acik) => devamDugmesi.classList.toggle("birincil", acik && !ankiBekleyenN);
    kar.birincilYenile = () => kar.birincil(kar.bekleyen() === 0);
    kar.birincilYenile();
    temizle(yer, h("section", { sinif: "bitis-sonra" }, h("h2", null, "İstersen"), h("div", { sinif: "dugme-satir dikey-dar" }, dugmeler), sonuc),
      h("p", { sinif: "bitis-don" }, h("a", { sinif: "eylem-baglanti", href: "#/bugun" }, "Bugün'e dön")));
    if (ekranBayragi("anlamadim") && anlamadim.length) dugmeler[0].click();
  }

  // Tek ilerleme satırı: "Hazırlanıyor: 2 / 5"; kartlar hazır oldukça eklenir.
  async function anlamadimAc(yer, idler) {
    const ilerleme = h("p", { sinif: "soluk", role: "status", "aria-live": "polite" });
    const liste = h("div");
    temizle(yer, ilerleme, liste);
    let hazir = 0;
    const say = () => { ilerleme.textContent = hazir < idler.length ? `Hazırlanıyor: ${sayi(hazir)} / ${sayi(idler.length)}` : ""; };
    say();
    for (const cid of idler) {
      const kart = h("div", { sinif: "anlamadim-oge" });
      liste.append(kart);
      await cumleyiYukle(cid, kart);
      if (kontrol.durdu) return;
      hazir += 1;
      say();
    }
  }

  async function cumleyiYukle(cid, kart) {
    const alinti = () => h("p", { sinif: "cumle-alinti", lang: durum.dil }, cumleler.get(cid) || cid);
    try {
      const r = await gonder("/api/okuma/cumle", { dil, hikaye_id: id, cumle_id: cid, mod: "anlamadim" });
      let s = r.sonuc;
      if (!s) {
        const is = await isBekle(r.is_id, null, kontrol);
        if (!is) return;
        if (is.durum !== "bitti") throw new Error("Şu an açıklama alınamadı.");
        s = is.sonuc;
      }
      temizle(kart, alinti(), h("p", null, h("span", { sinif: "etiket" }, s.zorluk_turu)), h("p", null, s.aciklama),
        s.ceviri ? h("p", { sinif: "soluk" }, s.ceviri) : null, (s.deftere_ekle || []).map((x) => deftereSatiri(x, cumleler.get(cid))));
    } catch (e) {
      temizle(kart, alinti(), h("p", { sinif: "hata-metin", role: "alert" }, ogrenciHataMetni(e)), dugme("Tekrar dene", { onclick: () => { temizle(kart, alinti(), iskelet(1, "Hazırlanıyor")); cumleyiYukle(cid, kart); } }));
    }
  }

  function deftereSatiri(x, cumle) {
    const yer = h("div", { sinif: "karar" });
    const anlam = h("input", { type: "text", value: x.anlam || "", maxlength: "200", "aria-label": `${x.lemma} anlamı` });
    const yaz = async (olay) => {
      if (olay === "ogren" && !anlam.value.trim()) { anlam.focus(); return; }
      const o = { olay, lemma: x.lemma, kaynak: olay === "biliyorum" ? "kullanici" : "manuel" };
      if (olay !== "biliyorum") { if (anlam.value.trim()) o.anlam = anlam.value.trim(); o.cumle = cumle; }
      if (olay === "ogren") { o.kaynak = "hikaye"; o.kaynak_id = id; }
      try { await kelimeOlayYaz([o]); temizle(yer, h("span", { sinif: "soluk" }, `${x.lemma}: kaydedildi`)); } catch { /* bildirim gösterildi */ }
    };
    temizle(yer, h("b", { lang: durum.dil }, x.lemma), h("div", { sinif: "alan" }, anlam),
      h("div", { sinif: "dugme-satir dugme-3" }, dugme("Öğren", { onclick: () => yaz("ogren") }), dugme("Biliyorum", { onclick: () => yaz("biliyorum") }), dugme("Sonra", { onclick: () => yaz("sonra") })));
    return yer;
  }
}
