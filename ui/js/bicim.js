// Biçimlendirme. Hesap yok: yalnız gelen değerleri gösterilecek metne çevirir.
export const DURUM_AD = {
  yeni: "Yeni", ogreniyor: "Öğreniyor", tanidik: "Tanıdık", kalici: "Kalıcı",
  zayiflayan: "Zayıflayan", biliyorsun: "Biliyorsun", ogreneceklerde: "Öğreneceklerde",
  karta_bekliyor: "Yeni", askida: "Askıda",
};
// Öğrenme yolu sırası; "dikkat" grubu (Zayıflayan, Öğreneceklerde, Biliyorsun, Askıda) sonda. karta_bekliyor durum değil, Anki ekseni.
export const DURUM_SIRA = ["yeni", "ogreniyor", "tanidik", "kalici", "zayiflayan", "ogreneceklerde", "biliyorsun", "askida"];
// Anki etiketi (durumdan bağımsız ikinci eksen)
export const ANKI_AD = { ankide: "Anki'de", gonderilmedi: "Anki'ye gönderilmedi" };
export const ASAMA_AD = { 0: "Askıda", 1: "Yeni", 2: "Öğreniyor", 3: "Tanıdık", 4: "Kalıcı" };
export const TUR_AD = { tek: "Tek hikâye", bolumlu: "Bölümlü", kararli: "Kararlı", egitici: "Eğitici", bilgilendirici: "Bilgilendirici", kendi: "Kendi metnin" };
export const SEBEP_AD = { hedef: "hedef kelime", bandsiz: "belirsiz", bakildi: "baktığın", yeni: "yeni kart", ogreneceklerde: "Öğreneceklerde", karta_bekliyor: "gönderilmedi", bilmiyorum: "testte bilmiyorum" };
export const NASILDI_AD = { kolay: "Kolaydı", tam: "Tam kıvamında", zor: "Zordu" };
export const ZORLUK_AD = { rahat: "Rahat", orta: "Orta", destekli: "Destekli", zorlayici: "Zorlayıcı" };
export const UZUNLUK_AD = { kisa: "Kısa", orta: "Orta", uzun: "Uzun" };
export const TEMPO_AD = { hafif: "Hafif · 5 dk · 3 gün", dengeli: "Dengeli · 10 dk · 4 gün", yogun: "Yoğun · 20 dk · 5 gün" };
export const HEDEF_AD = { gunluk_konusma: "Günlük konuşma", seyahat: "Seyahat", is: "İş", akademik: "Akademik", dizi_film: "Dizi ve film", kitap: "Kitap", genel: "Genel" };
export const ILGI_LISTE = ["yemek", "seyahat", "spor", "psikoloji", "bilim", "tarih", "teknoloji", "sanat", "polisiye", "fantastik", "doğa", "iş"];

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const sayi = (n) => (n === null || n === undefined ? "-" : Number(n).toLocaleString("tr-TR"));
export const tarih = (iso) => { try { return new Date(iso).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" }); } catch { return iso; } };
export const gunAd = (g) => { try { return new Date(g + "T12:00:00").toLocaleDateString("tr-TR", { weekday: "short", day: "numeric", month: "short" }); } catch { return g; } };
// Tahmin: aralığı araç verir ("≈ 11.110 (8.330-13.890)"); alt/üst yoksa yalnız "≈ 11.110".
export function tahmin(t) {
  if (!t || t.deger === null || t.deger === undefined) return "-";
  const aralik = t.alt !== null && t.alt !== undefined && t.ust !== null && t.ust !== undefined;
  return `≈ ${sayi(t.deger)}` + (aralik ? ` (${sayi(t.alt)}-${sayi(t.ust)})` : "");
}
// 70 -> "1 dk 10 sn" (yalnız saniyeyi göstermek için bölme/mod; hesap sayılmaz, sunucunun gecen_sn değeri biçimlenir)
export function sure(sn) {
  if (sn === null || sn === undefined) return "";
  const dk = Math.floor(sn / 60);
  return dk ? `${dk} dk ${sn % 60} sn` : `${sn} sn`;
}
