// Ekran görüntüsü için etkileşimli durum bayrakları (ör. `&dokun=station`). Yalnız adreste `mock` varken okunur;
// gerçek kullanımda her zaman null döner. Bayrak listesi: ../mock.js başlığı.
export function ekranBayragi(ad, arama = typeof location !== "undefined" ? location.search : "") {
  const q = new URLSearchParams(arama);
  if (!q.get("mock")) return null;
  const v = q.get(ad);
  return v === null || v === "" ? null : v;
}

// Metindeki kelimelerden bayraktaki kelimeyi bul: önce lemma, sonra yazılış (büyük/küçük harf duyarsız). Yoksa -1.
export function kelimeBul(liste, kelime) {
  const k = String(kelime || "").toLocaleLowerCase("en");
  const i = liste.findIndex((x) => String(x.lemma || "").toLocaleLowerCase("en") === k);
  return i >= 0 ? i : liste.findIndex((x) => String(x.metin || "").toLocaleLowerCase("en") === k);
}
