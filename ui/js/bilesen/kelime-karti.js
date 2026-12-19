// Kelime kartı: dokunulan kelimenin Türkçe anlamı ve üç cevap (Öğrenmeye başla · Zaten biliyorum · Sonra öğren).
// Kart saf bir görünümdür: ağ çağrılarını ekran (okuma.js) yapar, kart yalnız durumu çizer.
//
// Anlam hâlleri (kart.anlam({durum, ...})):
//   yukleniyor  iskelet + "Anlamı aranıyor…" (3 sn sonra geçen süre)
//   hazir       sozluk (+ yaklasik: başka cümleden, "Bu cümleye göre bak"); sozluk.emin === false: "kesin değil"
//   hata        "Anlam şu an alınamadı." + "Tekrar dene"
//   modelyok    yapay zeka aracı yok: anlamı kendin yazıp kaydedebilirsin
// Özel ad (kart.ad) anlam hâllerinden bağımsız: yalnız "özel ad", kayıt yok.
import { h, temizle } from "../dom.js";
import { dugme, iskelet } from "./ui.js";
import { durumEtiketi, ankiEtiketi } from "./etiket.js";
import { DURUM_AD } from "../bicim.js";

let kartNo = 0;

// Üç düğmenin farkı: her birinin altında tek satır (düğmeler "karta çevrilir" ile "bir daha sorulmaz"ı ayırır)
export const KART_DOKUNMA_NOTU = "Dokunduğun kelime bitişteki listene gelir.";
export const KART_ALT_YAZI = { ogren: "Karta çevrilir", biliyorum: "Bir daha sorulmaz", sonra: "Öğreneceklerde bekler, sonraki hikâyede çıkar" };

// girdi: {dil, lemma, yuzey, ad, kayit: {durum, anki_etiket, kartlar}|null, oncekiBakis, yazildi}
// eylem: {kaydet(olay, {anlam}) -> Promise, tekrarDene(), buCumleyeGore(), cumle(), yanlis()}
export function kelimeKarti(girdi, eylem) {
  const no = ++kartNo;
  let anlam = { durum: "yukleniyor" };
  let kayit = girdi.kayit || null;
  let yazildi = !!girdi.yazildi;
  let degistiriliyor = false;       // kayıtlı kelimede "Değiştir" açık mı
  let dokunuldu = false;            // kullanıcı anlam alanına yazdı mı (gelen anlam üzerine yazmasın)
  let formAcik = false;
  let sayac = null;
  let sayacBas = 0;

  const baslikEl = h("h2", { sinif: "kart-baslik", lang: girdi.dil });
  const durumYer = h("div", { sinif: "kart-durum" });
  const anlamYer = h("div", { sinif: "kart-anlam", "aria-live": "polite" });
  const eylemYer = h("div", { sinif: "kart-eylem" });
  const altYer = h("div", { sinif: "kart-alt" });
  const kok = h("div", { sinif: "kelime-karti" }, baslikEl, durumYer, anlamYer, eylemYer, altYer);

  const anlamGiris = h("input", { type: "text", maxlength: "200", "aria-label": "Anlam (bu cümlede)", placeholder: "Türkçe anlamı", id: `kk-anlam-${no}`, "aria-describedby": `kk-yardim-${no}` });
  anlamGiris.addEventListener("input", () => { dokunuldu = true; ekleDurumu(); });
  anlamGiris.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); ekle(); } });
  const yardimMetin = h("p", { sinif: "soluk kucuk", id: `kk-yardim-${no}` });
  let ekleDugme = null;
  let mesgul = false;

  // ---- anlam çözümü ----
  const ozelAd = () => !!girdi.ad || !!(anlam.sozluk && anlam.sozluk.ozel_ad);
  const kesinAnlam = () => {
    if (anlam.durum !== "hazir" || !anlam.sozluk) return "";
    if (anlam.hedefAnlam) return anlam.hedefAnlam;
    return anlam.sozluk.emin !== false ? (anlam.sozluk.bu_cumlede || "") : "";
  };
  const kayitLemma = () => (anlam.sozluk && anlam.sozluk.lemma && !anlam.sozluk.ozel_ad ? anlam.sozluk.lemma : girdi.lemma);

  // ---- başlık ----
  function baslikCiz() {
    const lemma = ozelAd() ? girdi.yuzey : kayitLemma();
    const tur = anlam.sozluk && anlam.sozluk.tur;
    const yuzeyFarkli = !ozelAd() && girdi.yuzey && girdi.yuzey.toLowerCase() !== String(lemma).toLowerCase();
    temizle(baslikEl,
      h("span", { sinif: "kart-lemma" }, lemma),
      yuzeyFarkli || (tur && !ozelAd()) ? h("span", { sinif: "kart-ek", lang: "tr" },
        yuzeyFarkli ? h("span", { sinif: "kart-yuzey", lang: girdi.dil }, girdi.yuzey) : null,
        yuzeyFarkli && tur && !ozelAd() ? " · " : null,
        tur && !ozelAd() ? h("span", { sinif: "kart-tur" }, tur) : null) : null);
  }

  // ---- durum satırı (kayıt) ----
  function durumCiz() {
    if (ozelAd()) { temizle(durumYer); return; }
    if (kayit && kayit.durum && DURUM_AD[kayit.durum]) {
      temizle(durumYer,
        h("div", { sinif: "durum-satiri" },
          h("span", { sinif: "gizli" }, "Durumu:"), durumEtiketi(kayit.durum), ankiEtiketi(kayit.anki_etiket, kayit.kartlar),
          h("button", { type: "button", sinif: "baglanti-dugme kart-degistir", "aria-expanded": String(degistiriliyor), onclick: () => { degistiriliyor = !degistiriliyor; formAcik = false; durumCiz(); eylemCiz(); } }, "Değiştir")));
    } else if (girdi.oncekiBakis >= 1) {
      temizle(durumYer, h("p", { sinif: "kart-not" }, "Daha önce de baktın · Deftere eklemek ister misin?"));
    } else {
      temizle(durumYer, h("p", { sinif: "kart-not" }, "Baktın, kaydetmedin."));
    }
  }

  // ---- anlam alanı ----
  function sayaciDurdur() { if (sayac) { clearInterval(sayac); sayac = null; } }
  function anlamCiz() {
    sayaciDurdur();
    if (ozelAd()) { temizle(anlamYer, h("p", null, "özel ad")); return; }
    const a = anlam;
    if (a.durum === "yukleniyor") {
      const metin = h("span", null, "Anlamı aranıyor…");
      const gecen = h("span", { sinif: "kart-gecen" });
      temizle(anlamYer, iskelet(2, "Anlam aranıyor"), h("p", { sinif: "soluk kucuk", "aria-hidden": "true" }, metin, gecen));
      sayacBas = Date.now();
      sayac = setInterval(() => {
        const sn = Math.floor((Date.now() - sayacBas) / 1000);
        gecen.textContent = sn >= 3 ? ` ${sn} sn` : "";
      }, 1000);
      return;
    }
    if (a.durum === "hata") {
      temizle(anlamYer, h("div", { sinif: "kart-hata", role: "status" },
        h("p", { sinif: "hata-metin" }, "Anlam şu an alınamadı."),
        a.mesaj ? h("p", { sinif: "soluk kucuk" }, a.mesaj) : null,
        dugme("Tekrar dene", { onclick: () => eylem.tekrarDene() })));
      return;
    }
    if (a.durum === "modelyok") {
      temizle(anlamYer, h("p", { sinif: "bilgi kucuk" }, "Sözlük için yapay zeka aracı (Claude Code ya da Codex) bulunamadı. Anlamı kendin yazıp kaydedebilirsin."));
      return;
    }
    const s = a.sozluk || {};
    const k = kesinAnlam();
    const parcalar = [];
    if (k) {
      parcalar.push(h("p", { sinif: "anlam-etiket" }, "bu cümlede"), h("p", { sinif: "anlam-buyuk" }, k));
    } else {
      parcalar.push(h("p", { sinif: "anlam-emin-degil" }, "Bu cümledeki anlamı kesin değil.", s.bu_cumlede ? ` Olası anlam: ${s.bu_cumlede}` : "",
        h("span", { sinif: "soluk kucuk" }, " Aşağıya kendin yazabilirsin.")));
    }
    if (s.diger_anlamlar && s.diger_anlamlar.length) parcalar.push(h("details", null, h("summary", null, "Başka anlamları"), h("p", null, s.diger_anlamlar.join(" · "))));
    if (s.not) parcalar.push(h("p", { sinif: "soluk kucuk" }, s.not));
    if (a.yaklasik) {
      parcalar.push(h("p", { sinif: "soluk kucuk kart-yaklasik" }, "Başka bir cümleden. ",
        dugme("Bu cümleye göre bak", { tur: "ucuncul", onclick: () => eylem.buCumleyeGore() })));
    }
    if (s.lemma && !s.ozel_ad && s.lemma.toLowerCase() !== girdi.lemma.toLowerCase()) parcalar.push(h("p", { sinif: "soluk kucuk" }, `Kayıt şu biçimle yazılır: ${s.lemma}`));
    temizle(anlamYer, ...parcalar);
  }

  // ---- eylemler ----
  async function calistir(f) {
    if (mesgul) return;
    mesgul = true;
    eylemYer.setAttribute("aria-busy", "true");
    eylemYer.querySelectorAll("button, input").forEach((e) => { e.disabled = true; });
    try { await f(); }
    catch { /* hata bildirimi ekranda gösterildi; düğmeler geri açılır */ }
    mesgul = false;
    eylemYer.removeAttribute("aria-busy");
    if (kok.isConnected) { eylemCiz(); }
  }
  const hizliOlay = (olay) => calistir(() => eylem.kaydet(olay, { anlam: kesinAnlam(), lemma: kayitLemma() }));
  const ekle = () => {
    const a = anlamGiris.value.trim();
    if (!a) { anlamGiris.focus(); return; }
    return calistir(() => eylem.kaydet("ogren", { anlam: a, lemma: kayitLemma() }));
  };

  function ekleDurumu() {
    const bos = !anlamGiris.value.trim();
    if (ekleDugme) ekleDugme.disabled = bos || mesgul;
    yardimMetin.textContent = bos ? "Karta yazılacak Türkçe anlamı yaz; boşken ekleyemezsin." : "";
    yardimMetin.hidden = !bos;
  }

  function cevaplar() {
    formAcik = false;
    const oge = (anahtar, ek, d) => h("div", { sinif: `kc-oge ${ek}`.trim() }, d, h("p", { sinif: "kc-not soluk" }, KART_ALT_YAZI[anahtar]));
    temizle(eylemYer, h("div", { sinif: "kart-cevaplar", role: "group", "aria-label": "Bu kelime için" },
      oge("ogren", "kc-ogren", dugme("Öğrenmeye başla", { tur: "birincil", ikon: "arti", onclick: form })),
      oge("biliyorum", "", dugme("Zaten biliyorum", { onclick: () => hizliOlay("biliyorum") })),
      oge("sonra", "", dugme("Sonra öğren", { onclick: () => hizliOlay("sonra") }))),
      h("p", { sinif: "kc-not soluk kc-dokunma" }, KART_DOKUNMA_NOTU));
  }

  function form() {
    formAcik = true;
    anlamGiris.disabled = false;
    if (!dokunuldu) anlamGiris.value = kesinAnlam();
    ekleDugme = dugme("Deftere ekle", { tur: "birincil", onclick: ekle });
    temizle(eylemYer,
      h("label", { sinif: "alan", for: `kk-anlam-${no}` }, h("span", { sinif: "alan-etiket" }, "Karttaki anlam"), anlamGiris),
      yardimMetin,
      h("div", { sinif: "dugme-satir" }, ekleDugme, dugme("Vazgeç", { onclick: () => { formAcik = false; degistiriliyor = false; durumCiz(); eylemCiz(); } })));
    ekleDurumu();
    anlamGiris.focus({ preventScroll: true });
  }

  function eylemCiz() {
    ekleDugme = null;
    if (ozelAd()) { temizle(eylemYer); return; }
    if (kayit && kayit.durum && !degistiriliyor) { temizle(eylemYer); return; }
    if (formAcik) { form(); return; }
    cevaplar();
  }

  function altCiz() {
    temizle(altYer,
      dugme("Bu cümle", { tur: "ucuncul", kucuk: true, onclick: () => eylem.cumle() }),
      yazildi ? dugme("Yanlışlıkla dokundum", { tur: "ucuncul", kucuk: true, onclick: () => eylem.yanlis() }) : null);
  }

  function hepsiniCiz() { baslikCiz(); durumCiz(); anlamCiz(); eylemCiz(); altCiz(); }
  hepsiniCiz();

  return {
    kok,
    // yeni anlam durumu; açık formda kullanıcı yazmadıysa alan yeni anlamla dolar
    anlam(yeni) {
      anlam = yeni;
      baslikCiz(); anlamCiz(); durumCiz();
      if (formAcik) { if (!dokunuldu) anlamGiris.value = kesinAnlam(); ekleDurumu(); }
      else if (!mesgul) eylemCiz();
    },
    kayit(yeni, ek = {}) {
      kayit = yeni && yeni.durum ? yeni : null;
      if (ek.oncekiBakis !== undefined) girdi.oncekiBakis = ek.oncekiBakis;
      durumCiz();
      if (!mesgul && !formAcik) eylemCiz();
    },
    yazildi(v) { yazildi = !!v; altCiz(); },
    temizle() { sayaciDurdur(); },
  };
}
