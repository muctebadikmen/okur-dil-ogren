// Tema: Sistem · Açık · Koyu ("gece kâğıdı"). Varsayılan açık (Kâğıt). Yalnız localStorage'da saklanır.
// Belirteçler `color-scheme` ile değişir (css/temel.css).
// Hata ayıklama: adreste `&tema=koyu|acik` temayı o sayfa için zorlar (saklamaz; ekran görüntüsü içindir).
const GECERLI = ["sistem", "acik", "koyu"];
const VARSAYILAN = "acik";
export function temaUygula(t) {
  const k = document.documentElement;
  if (t === "acik" || t === "koyu") k.dataset.tema = t; else delete k.dataset.tema;
}
export function temaOku() { try { const t = localStorage.getItem("okur-tema"); return GECERLI.includes(t) ? t : VARSAYILAN; } catch { return VARSAYILAN; } }
export function temaYaz(t) { try { localStorage.setItem("okur-tema", t); } catch { /* özel pencere */ } temaUygula(t); }
// Adresteki zorlama (yalnız "acik" / "koyu"); yoksa null.
export function temaZorla(arama = location.search) {
  try { const t = new URLSearchParams(arama).get("tema"); return t === "acik" || t === "koyu" ? t : null; } catch { return null; }
}
// Açılış: adres zorlaması varsa o, yoksa saklanan (ya da varsayılan) tema.
export function temaBaslat() { temaUygula(temaZorla() || temaOku()); }
// Okuma ekranındaki kısayol: açık → koyu → sistem → açık. Yeni değeri döndürür.
export function temaDevir() { const sira = ["acik", "koyu", "sistem"]; const yeni = sira[(sira.indexOf(temaOku()) + 1) % sira.length]; temaYaz(yeni); return yeni; }
