// Küçük DOM yardımcıları. Bütün metin textContent ile basılır (model ve kayıt metni güvenli).
const OZELLIK = new Set(["value", "checked", "disabled", "hidden", "selected", "placeholder", "type", "href", "rows", "name", "id", "title", "tabIndex"]);

export function h(etiket, oz, ...cocuk) {
  const e = document.createElement(etiket);
  if (oz) {
    for (const [k, v] of Object.entries(oz)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "sinif") e.className = v;
      else if (k === "stil") e.style.cssText = v;
      else if (k === "veri") { for (const [a, b] of Object.entries(v)) if (b !== null && b !== undefined) e.dataset[a] = b; }
      else if (k.startsWith("on")) e.addEventListener(k.slice(2).toLowerCase(), v);
      else if (OZELLIK.has(k)) e[k] = v;
      else e.setAttribute(k, v === true ? "" : v);
    }
  }
  ekle(e, cocuk);
  return e;
}

export function ekle(ebeveyn, cocuk) {
  for (const c of cocuk.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    ebeveyn.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return ebeveyn;
}

export function temizle(e, ...cocuk) {
  e.replaceChildren();
  ekle(e, cocuk);
  return e;
}

export const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
