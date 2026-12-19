// Ayarlar: her denetim değişince anında kaydeder ve yanında "Kaydedildi" notu gösterir (tek kaydetme modeli).
import { h, temizle } from "../dom.js";
import { gonder } from "../api.js";
import { durum, baglamYenile, dilAd, ozetAl, ozetSil, profilDilleri } from "../durum.js";
import { ZORLUK_AD, UZUNLUK_AD, HEDEF_AD } from "../bicim.js";
import { TEMPO_ETIKET, ILGI_SECENEK } from "../bilesen/profil-form.js";
import { olcumEtiketi } from "./bugun.js";
import { dugme, secimGrubu, cipGrubu, hataKutusu, sayfaBasligi, bolum, iskelet } from "../bilesen/ui.js";
import { temaOku, temaYaz } from "../tema.js";

const HIZLAR = ["-30%", "-20%", "-10%", "+0%", "+10%", "+20%"];
const buyukHarf = (x) => (x ? x.charAt(0).toLocaleUpperCase("tr") + x.slice(1) : x);
const liste = (v) => (Array.isArray(v) ? v : []);
const SES_ONERI = { en: "en-US-AriaNeural", ko: "ko-KR-SunHiNeural", es: "es-ES-ElviraNeural", de: "de-DE-TanjaNeural", fr: "fr-FR-DeniseNeural",
  it: "it-IT-ElsaNeural", ru: "ru-RU-SvetlanaNeural", ar: "ar-SA-ZariyahNeural", ja: "ja-JP-NanamiNeural" };

export default async function ayarlar(kok, ctx) {
  const baslik = () => sayfaBasligi("Ayarlar");
  temizle(kok, baslik(), iskelet(4, "Yükleniyor"));
  try { await baglamYenile(); } catch (e) {
    if (ctx.aktif()) temizle(kok, baslik(), hataKutusu(e, () => ayarlar(kok, ctx)));
    return;
  }
  if (!ctx.aktif()) return;
  const profil = () => durum.baglam.profil;
  const dil = durum.dil;
  const dp = () => (profil().diller || {})[dil] || {};

  // Bir denetimin yanındaki satır içi not: "Kaydediliyor…", "Kaydedildi", hata.
  const notYeri = () => h("span", { sinif: "ayar-not", role: "status", "aria-live": "polite" });
  const kaydet = async (yer, anahtar, deger, hedefDil) => {
    yer.classList.remove("hata"); yer.textContent = "Kaydediliyor…";
    try {
      await gonder("/api/profil/ayar", { anahtar, deger, ...(hedefDil ? { dil: hedefDil } : {}) });
      await baglamYenile(); ozetSil();
      if (durum.kanca && durum.kanca.yenile) await durum.kanca.yenile();
      if (!ctx.aktif()) return true;
      yer.textContent = "Kaydedildi";
      return true;
    } catch (e) {
      yer.classList.add("hata"); yer.textContent = e.message || "Kaydedilemedi";
      return false;
    }
  };
  // Ayar satırı: solda etiket (+ en çok bir kısa ipucu, + kayıt notu), sağda denetim. Telefonda alt alta; geniş denetim (çipler,
  // dikey liste) her genişlikte etiketin altına iner. id verilirse etiket o denetimin label'ı olur.
  const satir = (ad, ipucu, denetim, yer, { genis = false, id = null } = {}) => h("div", { sinif: `ayar-satir${genis ? " genis" : ""}` },
    h("div", { sinif: "ayar-etiket" },
      h("div", { sinif: "ayar-ust" }, id ? h("label", { for: id }, ad) : h("h3", null, ad), yer || null),
      ipucu ? h("p", { sinif: "ayar-ipucu" }, ipucu) : null),
    h("div", { sinif: "ayar-denetim" }, denetim));
  const ayarId = (id, el) => { el.id = id; return el; };
  const deger = (metin) => h("span", { sinif: "ayar-deger" }, metin);

  // ---- Okuma (dil başına) ----
  const okumaBolum = () => {
    const z = notYeri(); const u = notYeri(); const ys = notYeri(); const yk = notYeri();
    return bolum(`Okuma · ${dilAd(dil)}`, {},
      satir("Zorluk", "Yeni hikâyeler için başlangıç zorluğu.", secimGrubu(Object.entries(ZORLUK_AD), dp().zorluk || "rahat", (d) => kaydet(z, "zorluk", d, dil), { etiket: "Zorluk" }), z),
      satir("Uzunluk", null, secimGrubu(Object.entries(UZUNLUK_AD), dp().uzunluk || "kisa", (d) => kaydet(u, "uzunluk", d, dil), { etiket: "Uzunluk" }), u),
      satir("Hikâye başına yeni kelime", "Yeni hikâye isteğinde bu sayıyla açılır; orada değiştirebilirsin.",
        secimGrubu([[0, "Yok"], ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => [n, String(n)])], Number.isInteger(dp().yeni_kelime_sayisi) ? dp().yeni_kelime_sayisi : 3,
          (d) => kaydet(ys, "yeni_kelime_sayisi", d, dil), { etiket: "Hikâye başına yeni kelime", ek: "sarar kelime-adedi" }), ys),
      satir("Kelime kaynağı", "Yeni kelimeler nereden seçilsin.",
        secimGrubu([["havuz", "Kelime havuzumdan"], ["yapay", "Seviyeme göre yapay zekâ"]], dp().yeni_kelime_kaynagi === "yapay" ? "yapay" : "havuz",
          (d) => kaydet(yk, "yeni_kelime_kaynagi", d, dil), { etiket: "Kelime kaynağı", ek: "dikey" }), yk, { genis: true }));
  };

  // ---- Anki ----
  const ankiBolum = () => {
    const o = notYeri(); const sa = notYeri(); const se = notYeri(); const hz = notYeri();
    const otomatik = h("input", { type: "checkbox", id: "ay-anki-oto", checked: profil().anki_otomatik === true,
      onchange: async () => { if (!(await kaydet(o, "anki_otomatik", otomatik.checked))) otomatik.checked = !otomatik.checked; } });
    const sesGiris = h("input", { type: "text", id: "ay-ses", maxlength: "64", autocomplete: "off", spellcheck: "false", value: dp().ses || SES_ONERI[dil] || "",
      onchange: async () => {
        const v = sesGiris.value.trim();
        if (!(await kaydet(se, "ses", v, dil))) return;
        sesGiris.value = v;
      } });
    const hiz = dp().ses_hizi || "-10%";
    const secenek = HIZLAR.includes(hiz) ? HIZLAR : [...HIZLAR, hiz].sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
    return bolum("Anki", {},
      satir("Kaydettiklerini hemen gönder", "Kapalıyken kelimeler bekler, Kelimeler ekranından gönderirsin.", h("span", { sinif: "ayar-onay" }, otomatik), o, { id: "ay-anki-oto" }),
      satir("Kart sesi", null, secimGrubu([["evet", "Açık"], ["hayir", "Kapalı"]], dp().ses_acik === false ? "hayir" : "evet", (d) => kaydet(sa, "ses_acik", d === "evet", dil), { etiket: "Kart sesi" }), sa),
      h("details", { sinif: "ayar-gelismis" }, h("summary", null, "Gelişmiş"),
        satir("Ses adı", "Yeni kartların sesi. Değiştirmen gerekmez.", sesGiris, se, { id: "ay-ses" }),
        satir("Ses hızı", "Yeni kartlar için.", secimGrubu(secenek.map((x) => [x, x.replace("-", "−")]), hiz, (d) => kaydet(hz, "ses_hizi", d, dil), { etiket: "Ses hızı" }), hz),
        satir("Deste", null, deger(dp().deste || "-"))));
  };

  // ---- Tempo ----
  const tempoBolum = () => {
    const t = notYeri(); const g = notYeri();
    const gunYer = h("div");
    const gunCiz = () => gunYer.replaceChildren(secimGrubu([1, 2, 3, 4, 5, 6, 7].map((n) => [n, String(n)]), profil().haftalik_hedef_gun || 4,
      (d) => kaydet(g, "haftalik_hedef_gun", d), { etiket: "Haftalık hedef gün sayısı" }));
    gunCiz();
    return bolum("Tempo", {},
      satir("Günlük tempo", null, secimGrubu(Object.entries(TEMPO_ETIKET), profil().tempo || "dengeli",
        async (d) => { if (await kaydet(t, "tempo", d)) { g.textContent = ""; gunCiz(); } }, { etiket: "Tempo", ek: "dikey" }), t, { genis: true }),
      satir("Haftalık hedef", "Haftada kaç gün. Tempo seçince gelir, sonra değiştirebilirsin.", gunYer, g));
  };

  // ---- İlgi ve hedef ----
  const ilgiHedefBolum = () => {
    const i = notYeri(); const b = notYeri(); const ik = notYeri();
    const ilgi = new Set(liste(profil().ilgi_alanlari));
    const ikincil = new Set(liste(profil().hedef && profil().hedef.ikincil));
    let birincil = (profil().hedef && profil().hedef.birincil) || "genel";
    const ilgiYer = h("div"); const birYer = h("div"); const ikYer = h("div");
    let son = [...ilgi];
    const ilgiKaydet = async () => {
      if (!ilgi.size) { ilgi.clear(); son.forEach((x) => ilgi.add(x)); ilgiCiz(); i.classList.add("hata"); i.textContent = "En az bir ilgi alanı kalmalı."; return; }
      if (await kaydet(i, "ilgi_alanlari", [...ilgi])) { son = [...ilgi]; return; }
      ilgi.clear(); son.forEach((x) => ilgi.add(x)); ilgiCiz();
    };
    function ilgiCiz() {
      const sec = [...new Set([...ILGI_SECENEK, ...ilgi])];
      ilgiYer.replaceChildren(cipGrubu(sec.map((x) => [x, buyukHarf(x)]), ilgi, ilgiKaydet, { etiket: "İlgi alanları" }));
    }
    function ikCiz() {
      ikincil.delete(birincil);
      ikYer.replaceChildren(cipGrubu(Object.entries(HEDEF_AD).filter(([k]) => k !== birincil), ikincil, () => kaydet(ik, "hedef_ikincil", [...ikincil]), { max: 2, etiket: "İkincil hedefler" }));
    }
    function birCiz() {
      birYer.replaceChildren(secimGrubu(Object.entries(HEDEF_AD), birincil, async (d) => {
        const once = ikincil.size; birincil = d; ikCiz();
        if (await kaydet(b, "hedef_birincil", d) && ikincil.size !== once) await kaydet(ik, "hedef_ikincil", [...ikincil]);
      }, { etiket: "Birincil hedef", ek: "sarar" }));
    }
    const serbest = h("input", { type: "text", placeholder: "Başka bir ilgi ekle", "aria-label": "Serbest ilgi alanı", maxlength: "30" });
    const ekle = () => { const v = serbest.value.trim().toLowerCase(); if (!v || v.includes(",")) return; serbest.value = ""; ilgi.add(v); ilgiCiz(); ilgiKaydet(); };
    serbest.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); ekle(); } });
    ilgiCiz(); birCiz(); ikCiz();
    return bolum("İlgi ve hedef", {},
      ayarId("ayar-ilgi", satir("İlgi alanların", "Hikâyelerin konuları bunlardan seçilir.", h("div", null, ilgiYer, h("div", { sinif: "satir-giris" }, serbest, dugme("Ekle", { onclick: ekle }))), i, { genis: true })),
      satir("Birincil hedef", null, birYer, b, { genis: true }),
      satir("İkincil hedefler", "En çok iki tane.", ikYer, ik, { genis: true }));
  };

  // ---- Dil ----
  const dilBolum = () => {
    const a = notYeri();
    const diller = profilDilleri();
    return bolum("Dil", {},
      satir("Etkin dil", "Bugün ve başlangıç ekranı bu dille açılır.",
        secimGrubu(diller.map((k) => [k, dilAd(k)]), profil().aktif_dil || dil, (d) => kaydet(a, "aktif_dil", d), { etiket: "Etkin dil" }), a),
      satir("Diller", diller.map(dilAd).join(", "), dugme("Dil ekle", { ikon: "arti", onclick: () => { location.hash = "#/baslangic/yeni"; } })),
      satir("Açıklama dili", null, deger("Türkçe")));
  };

  const seviyeBolum = (ozet) => bolum(`Seviye · ${dilAd(dil)}`, {},
    satir(olcumEtiketi(ozet), "Seviye yalnız sen onaylarsan değişir.", dugme(ozet && (ozet.kelime_tahmini || ozet.seviye) ? "Yeniden ölç" : "Ölç", { onclick: () => { location.hash = "#/olcum"; } })));

  // ---- Yapay zeka motoru (tek global ayar `motor`): Otomatik, Claude Code, Codex. Yanında hangisinin kullanıldığı. ----
  const MOTOR_AD = { claude: "Claude Code", codex: "Codex" };
  const motorMetni = () => {
    const m = (durum.baglam && durum.baglam.model) || {};
    const kurulu = m.motorlar || {};
    const ad = m.motor ? MOTOR_AD[m.motor] : null;
    const t = !ad ? "Bu bilgisayarda Claude Code da Codex de bulunamadı."
      : kurulu[m.motor] ? `Şu an kullanılan: ${ad}.` : `Seçili: ${ad}, ama bu bilgisayarda bulunamadı.`;
    return m.sahte ? `${t} Deneme modu: yanıtlar sahte.` : t;
  };
  const motorBolum = () => {
    const n = notYeri();
    const bilgi = h("span", { sinif: "motor-bilgi", "aria-live": "polite" }, motorMetni());
    const ayar = () => ((durum.baglam && durum.baglam.model && durum.baglam.model.motor_ayar) || "otomatik");
    const sec = h("select", { id: "ay-motor", onchange: async () => {
      const once = ayar();
      if (await kaydet(n, "motor", sec.value)) bilgi.textContent = motorMetni();
      else sec.value = once;
    } }, [["otomatik", "Otomatik"], ["claude", "Claude Code"], ["codex", "Codex"]].map(([k, ad]) => h("option", { value: k }, ad)));
    sec.value = ayar();
    return bolum("Yapay zeka", {},
      satir("Yapay zeka motoru", ["Hikâyeleri, sözlüğü ve sohbeti yazan araç. Otomatik: Claude Code varsa o, yoksa Codex. ", bilgi], sec, n, { id: "ay-motor" }));
  };

  const gorunumBolum = () => bolum("Görünüm", {},
    satir("Tema", "Yalnız bu tarayıcıda saklanır.", secimGrubu([["sistem", "Sistem"], ["acik", "Açık"], ["koyu", "Koyu"]], temaOku(), (d) => temaYaz(d), { etiket: "Tema" })));

  if (!dil) {
    temizle(kok, baslik(), h("div", { sinif: "ayarlar" },
      bolum("Dil", {}, h("p", { sinif: "soluk" }, "Henüz dil eklemedin."), dugme("Dil ekle", { tur: "birincil", onclick: () => { location.hash = "#/baslangic"; } })),
      motorBolum(), gorunumBolum()));
    return;
  }
  const ozet = await ozetAl(false).catch(() => null);
  if (!ctx.aktif()) return;
  temizle(kok, baslik(), h("div", { sinif: "ayarlar" }, okumaBolum(), ankiBolum(), tempoBolum(), ilgiHedefBolum(), dilBolum(), seviyeBolum(ozet), motorBolum(), gorunumBolum()));
  // Bugün'deki "İlgi alanlarını seç" bağlantısı doğrudan ilgi satırına gelir.
  if (ctx.sorgu && ctx.sorgu.get("ilgi")) { const y = kok.querySelector("#ayar-ilgi"); if (y) { y.scrollIntoView({ block: "start" }); y.querySelector("button, input")?.focus({ preventScroll: true }); } }
}
