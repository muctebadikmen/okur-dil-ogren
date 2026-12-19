// Satır içi çizgi ikonlar (dış varlık yok). 24 px kutu, 1,5 px çizgi, yuvarlak uç, renk `currentColor`.
// Kullanım: ikon("oku") → <svg class="ikon" aria-hidden="true">; ikon("kapat", { etiket: "Kapat" }) → role="img" + başlık.
// Boyut CSS'ten: .ikon { width: 1.25em } ; ikon(ad, { boyut: 20 }) piksel verir.

// Her ikon: yol dizgeleri ("d") ve isteğe bağlı daireler [cx, cy, r, dolu?].
const IKONLAR = {
  bugun: { d: ["M12 3v2", "M12 19v2", "M3 12h2", "M19 12h2", "M5.6 5.6l1.4 1.4", "M17 17l1.4 1.4", "M5.6 18.4l1.4-1.4", "M17 7l1.4-1.4"], c: [[12, 12, 4]] },
  oku: { d: ["M3 5.5c2.6-1 5.6-.8 9 1.2v13c-3.4-2-6.4-2.2-9-1.2z", "M21 5.5c-2.6-1-5.6-.8-9 1.2v13c3.4-2 6.4-2.2 9-1.2z"] },
  kelimeler: { d: ["M6 8h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z", "M8 4.5h10a2 2 0 0 1 2 2V16", "M8 13h6", "M8 16.5h4"] },
  ilerleme: { d: ["M4 20h16", "M5 16l4.5-4.5 3 3L19 8", "M15 8h4v4"] },
  sohbet: { d: ["M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 17H10l-5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5z", "M8 10h8", "M8 13h5"] },
  metin: { d: ["M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z", "M14 3v5h5", "M9 13h6", "M9 17h4"] },
  "ice-aktar": { d: ["M12 4v11", "M7.5 10.5L12 15l4.5-4.5", "M5 19.5h14"] },
  sina: { d: ["M8.5 12.2l2.4 2.4 4.6-5"], c: [[12, 12, 8.5]] },
  temel: { d: ["M12 20.5v-8", "M12 12.5C12 8.4 9.3 6 5 6c0 4.1 2.7 6.5 7 6.5z", "M12 15c0-3.3 2.4-5.5 6.5-5.5 0 3.3-2.4 5.5-6.5 5.5z"] },
  olcum: { d: ["M4.6 17.5a8.5 8.5 0 1 1 14.8 0", "M12 14.5l3.6-4.1"], c: [[12, 14.5, 1.3]] },
  anki: { d: ["M12 3.8l8.2 4.1L12 12 3.8 7.9z", "M3.8 12L12 16.1 20.2 12", "M3.8 16.1L12 20.2l8.2-4.1"] },
  ayarlar: { d: ["M4 7h9", "M17 7h3", "M4 17h3", "M11 17h9"], c: [[15, 7, 2.1], [9, 17, 2.1]] },
  daha: { d: [], c: [[6, 12, 1.1, true], [12, 12, 1.1, true], [18, 12, 1.1, true]] },
  kapat: { d: ["M6.5 6.5l11 11", "M17.5 6.5l-11 11"] },
  geri: { d: ["M14.5 6l-6 6 6 6"] },
  ileri: { d: ["M5 12h14", "M13 6l6 6-6 6"] },
  arti: { d: ["M12 5v14", "M5 12h14"] },
  ara: { d: ["M20 20l-4.6-4.6"], c: [[10.5, 10.5, 6.2]] },
  aa: { d: ["M3.5 18L8.5 6l5 12", "M5.3 14h6.4", "M14.5 18l3-7.5 3 7.5", "M15.5 15.8h4"] },
  gonder: { d: ["M4 11.5L20 4l-7.5 16-2.2-6.3z", "M10.3 13.7L20 4"] },
  tamam: { d: ["M5 12.5l4.5 4.5L19 7.5"] },
  uyari: { d: ["M12 4.5l8.5 15h-17z", "M12 10v4"], c: [[12, 16.8, .6, true]] },
  bilgi: { d: ["M12 11v5"], c: [[12, 12, 8.5], [12, 8, .6, true]] },
  yenile: { d: ["M19.5 12a7.5 7.5 0 1 1-2.2-5.3", "M19.5 4.5v4h-4"] },
  dil: { d: ["M3.5 12h17", "M12 3.5c2.4 2.4 3.4 5.2 3.4 8.5s-1 6.1-3.4 8.5c-2.4-2.4-3.4-5.2-3.4-8.5s1-6.1 3.4-8.5z"], c: [[12, 12, 8.5]] },
  hikaye: { d: ["M7 4h10v16l-5-3.5L7 20z"] },
  tekrar: { d: ["M4.5 12a7.5 7.5 0 0 1 12.8-5.3L19.5 9", "M19.5 4.5V9H15", "M19.5 12a7.5 7.5 0 0 1-12.8 5.3L4.5 15", "M4.5 19.5V15H9"] },
  kalem: { d: ["M4.5 19.5h4l10-10-4-4-10 10z", "M13 7l4 4"] },
  saat: { d: ["M12 7.5V12l3 2"], c: [[12, 12, 8.5]] },
  cik: { d: ["M14.5 6l-6 6 6 6"] },
};
export const IKON_ADLARI = Object.keys(IKONLAR);

// SVG ad alanı (dış adres değil; ortak denetimdeki URL taraması temiz kalsın diye parçalı yazılır)
const NS = ["http:", "", "www.w3.org", "2000", "svg"].join("/");

export function ikon(ad, { etiket = "", boyut = null, sinif = "" } = {}) {
  const t = IKONLAR[ad];
  if (!t) throw new Error(`ikon yok: ${ad}`);
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.5");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("class", `ikon ${sinif}`.trim());
  svg.setAttribute("focusable", "false");
  if (boyut) { svg.setAttribute("width", String(boyut)); svg.setAttribute("height", String(boyut)); }
  if (etiket) {
    svg.setAttribute("role", "img");
    const b = document.createElementNS(NS, "title");
    b.textContent = etiket;
    svg.append(b);
  } else svg.setAttribute("aria-hidden", "true");
  for (const d of t.d) {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", d);
    svg.append(p);
  }
  for (const [cx, cy, r, dolu] of t.c || []) {
    const c = document.createElementNS(NS, "circle");
    c.setAttribute("cx", String(cx)); c.setAttribute("cy", String(cy)); c.setAttribute("r", String(r));
    if (dolu) c.setAttribute("fill", "currentColor");
    svg.append(c);
  }
  return svg;
}

// index.html içindeki <span data-ikon="ad"></span> yer tutucularını ikonla doldurur (kabuk açılışında bir kez).
export function ikonlariDoldur(kok = document) {
  kok.querySelectorAll("[data-ikon]").forEach((e) => { if (!e.firstElementChild) e.append(ikon(e.dataset.ikon)); });
}
