// Birden çok ekranda ortak eylemler: hikâye başlatma, Anki gönderme, kelime olayı yazma, geri alma.
import { gonder, isBekle, ApiHata } from "../api.js";
import { durum, ozetSil } from "../durum.js";
import { bildir } from "./bildirim.js";
import { DURUM_AD } from "../bicim.js";
import { ogrenciHataMetni } from "./ui.js";

// Uzun şerit doluyken gelen 409 mesgul: meşgul iş bir hikâye değilse (ör. seviye testi hazırlanıyor) hikâye bekleme
// sayfasına gidilmez; neyin sürdüğü söylenir. Dönüş: hikâye işiyse null (sayfaya gidilir), değilse bildirim metni.
export function mesgulMetni(ayrinti) {
  const a = ayrinti || {};
  if (!a.tur || a.tur === "hikaye") return null;
  const ne = a.etiket ? `${a.etiket.charAt(0).toLocaleLowerCase("tr")}${a.etiket.slice(1)}` : "başka bir hazırlık sürüyor";
  return `Şu an ${ne}. Bitince yeni hikâyeni isteyebilirsin.`;
}

// Her "Yeni hikâye" girişi istek ekranına gider (V12): sayı, kaynak ve önizleme orada seçilir. İstek ekranına taşınan alanlar:
const EKRANA_TASINAN = ["seri", "tur", "secim", "seviye", "odak"];
// Doğrudan POST: ekran kendi isteğini (yeni_sayi ile) ya da "Tekrar dene" kaydedilmiş isteği (dil ile) gönderir.
const dogrudanMi = (ek) => (ek.yeni_sayi !== undefined && ek.yeni_sayi !== null) || ek.dil !== undefined;

export async function hikayeBaslat(ek = {}) {
  if (!dogrudanMi(ek)) {
    const q = EKRANA_TASINAN.filter((k) => ek[k]).map((k) => `${k}=${encodeURIComponent(ek[k])}`).join("&");
    location.hash = `#/hikaye/yeni${q ? `?${q}` : ""}`;
    return;
  }
  const govde = { dil: durum.dil, tur: "tek", uzunluk: null, zorluk: null, konu: null, kelimeler: [], seri: null, secim: null, seviye: null, ...ek };
  try {
    const r = await gonder("/api/hikaye/yeni", govde);
    if (durum.kanca.izle) durum.kanca.izle(r.is_id);
    location.hash = `#/hazirlaniyor/${r.is_id}`;
  } catch (e) {
    if (e.kod === "mesgul" && e.ayrinti && e.ayrinti.is_id) {
      const metin = mesgulMetni(e.ayrinti);
      if (metin) bildir(metin, { sure: 8000 });
      else location.hash = `#/hazirlaniyor/${e.ayrinti.is_id}`;
      return;
    }
    if (e.kod === "olcum_gerekli") { bildir("Önce seviyeni ölçmek gerekiyor.", { hata: true }); location.hash = "#/olcum"; return; }
    bildir(ogrenciHataMetni(e), { hata: true });
  }
}

// Anki rapor satırı: sayılar gonder çıktısının ozet alanından aynen.
export function ankiRapor(sonuc, deste) {
  const o = (sonuc && sonuc.ozet) || {};
  const parca = [`Anki'ye eklendi: ${o.eklendi ?? 0} kart${deste ? ` (${deste}${o.sessiz ? "" : ", sesli"})` : ""}`, `zaten vardı: ${o.zaten_var ?? 0}`, `hata: ${o.hata ?? 0}`];
  if (o.sessiz) parca.push(`sessiz eklenen: ${o.sessiz}`);
  return parca.join(" · ");
}

// Gönderim sonucundan "Anki'de" sayılacak lemmalar (küçük harf): yalnız kartı eklenen ya da zaten var olanlar.
// İşin "bitti" olması tek başına yetmez: çıkış 1'de (bazı kartlar eklenemedi) iş biter ama o kelimeler Anki'de değildir.
export function ankideLemmalar(sonuc) {
  const l = (sonuc && Array.isArray(sonuc.sonuclar)) ? sonuc.sonuclar : [];
  return new Set(l.filter((s) => s && s.lemma && (s.durum === "eklendi" || s.durum === "zaten_var")).map((s) => String(s.lemma).toLocaleLowerCase("en")));
}

// Kısmi hata bildirimi (ozet.hata > 0) ya da null. Sayı gonder çıktısının ozet alanından aynen.
export function ankiKismiMetni(sonuc) {
  const n = (sonuc && sonuc.ozet && sonuc.ozet.hata) || 0;
  return n > 0 ? `${n} kart Anki'ye eklenemedi; kelimelerin kayıtlı, Anki sayfasından yeniden gönderebilirsin.` : null;
}

// "Vazgeç" isteğine 409 iptal_edilemez geldiyse öğrenciye gösterilecek metin, değilse null.
export function iptalEdilemezMetni(e) {
  if (!e || e.kod !== "iptal_edilemez") return null;
  const { kod, message } = e;
  return ogrenciHataMetni({ kod, message: message || "Kaydediliyor; artık durdurulamaz." });
}

// Anki'ye gönderir. ilerleme(is) verilirse çağıran ekran durumu kendisi gösterir: hata yukarı fırlatılır (e.kod, e.ayrinti),
// bildirim açılmaz. Verilmezse (eski kullanım) sonuç ve hata bildirim olarak gösterilir. ac: true Anki'yi açıp gönderir.
// Dönüş: gönderme sonucu; ekran kapanıp iş bırakılırsa ya da hata bildirim olarak gösterildiyse null.
export async function ankiGonder({ ac = false, ilerleme = null, kontrol = undefined } = {}) {
  const ayrintili = typeof ilerleme === "function";
  try {
    const r = await gonder("/api/anki/gonder", { dil: durum.dil, sessiz: false, ac });
    const is = await isBekle(r.is_id, ilerleme, kontrol);
    if (!is) return null;
    ozetSil();
    if (is.durum === "bitti") {
      if (!ayrintili) {
        const deste = durum.baglam && durum.baglam.deste_kok ? `${durum.baglam.deste_kok}::${(durum.baglam.diller[durum.dil] || [])[0] || ""}` : "";
        bildir(ankiRapor(is.sonuc, deste), { sure: 12000 });
      }
      return is.sonuc;
    }
    throw Object.assign(new Error(is.hata ? is.hata.mesaj : "Anki'ye gönderilemedi."), { kod: is.hata ? is.hata.kod : "arac" });
  } catch (e) {
    if (ayrintili) throw e;
    bildir(e.kod === "anki_yok" ? "Anki kapalı; kelimelerin kayıtlı, Anki açılınca gönderebilirsin." : ogrenciHataMetni(e), { hata: e.kod !== "anki_yok" });
  }
  return null;
}

export async function ankiOneGetir() {
  try { await gonder("/api/anki/one-getir", {}); bildir("Anki öne getirildi."); }
  catch (e) { bildir(ogrenciHataMetni(e), { hata: true }); }
}

// Olayları yazar. Yanıt: {kayit:{yazilan:[...]}, anki_is_id}. Geri al düğmeli bildirim gösterilir (tek olay için).
const OLAY_AD = { ogren: "Öğrenmeye başla", biliyorum: "Zaten biliyorum", sonra: "Sonra öğren", kuyruktan_cik: "Öğreneceklerden çıkarıldı", yeniden_ogren: "Aslında bilmiyormuşum" };

export async function geriAl(hikayeId = null) {
  try {
    const r = await gonder("/api/kelime/geri-al", { dil: durum.dil, ...(hikayeId ? { hikaye_id: hikayeId } : {}) });
    ozetSil();
    bildir(r.uyari ? r.uyari : "Son kayıt geri alındı.", { sure: 10000 });
    return r;
  } catch (e) { bildir(ogrenciHataMetni(e), { hata: true }); return null; }
}

export async function kelimeOlayYaz(olaylar, { bildirimGoster = true, geriAlDestek = true, sonra = null } = {}) {
  // `gonder` gönderilmez: Anki'ye hemen gönderme kararı sunucuda profil ayarından (anki_otomatik, varsayılan kapalı) gelir.
  let r;
  try { r = await gonder("/api/kelime/olay", { dil: durum.dil, olaylar }); }
  catch (e) { bildir(ogrenciHataMetni(e), { hata: true }); throw e; }
  ozetSil();
  if (r.anki_is_id) arkaPlandaAnki(r.anki_is_id);
  if (bildirimGoster) {
    const ilk = olaylar[0];
    const metin = olaylar.length === 1
      ? `${ilk.olay === "kuyruktan_cik" ? "Öğreneceklerden çıkarıldı" : "Deftere eklendi"}: ${ilk.lemma} (${OLAY_AD[ilk.olay]})`
      : `Kaydedildi: ${olaylar.length} kelime`;
    bildir(metin, { geriAl: geriAlDestek && olaylar.length === 1 ? async () => { await geriAl(); if (sonra) sonra(); } : null });
  }
  const yaz = (r.kayit && r.kayit.yazilan) || [];
  const diger = [].concat(...yaz.map((y) => (y.bu_lemmanin_diger_anlamlari || []).map((a) => [y.lemma, a])));
  if (diger.length) bildir(`Bu kelimenin '${diger[0][1]}' anlamıyla kartı zaten var.`, { sure: 10000 });
  return r;
}

async function arkaPlandaAnki(id) {
  try {
    const is = await isBekle(id);
    if (is && is.durum !== "bitti") {
      const kapali = is.hata && is.hata.kod === "anki_yok";
      bildir(kapali ? "Anki kapalı; kelimen kayıtlı, Anki açılınca gönderebilirsin." : "Kart Anki'ye gönderilemedi; kelimen kayıtlı, daha sonra gönderebilirsin.", { hata: !kapali, sure: 10000 });
    } else if (is) {
      const kismi = ankiKismiMetni(is.sonuc);
      if (kismi) bildir(kismi, { hata: true, sure: 10000 });
    }
  } catch { /* sessiz: kayıt yazıldı, Anki sayfasından gönderilebilir */ }
}

export { DURUM_AD, ApiHata };
