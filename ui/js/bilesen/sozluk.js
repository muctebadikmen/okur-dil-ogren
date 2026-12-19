// Okuma ekranının sözlük önbelleği ve klavye gezinme mantığı. Saf: DOM'a ve ağa dokunmaz (node ile denenir).
//
// Önbellek: Map "<cumle_id>|<lemma>" -> sözlük nesnesi; sessionStorage'a `okur.sozluk.<hikaye_id>` olarak yazılır
// (depo yoksa, dolu ya da bozuksa sessizce yalnız bellekte kalır). `ara`: önce tam anahtar, yoksa aynı hikâyede aynı
// lemmanın başka cümledeki anlamı (yaklaşık: kart "Başka bir cümleden" notu gösterir).

const ON_EK = "okur.sozluk.";

export function tarayiciDeposu() {
  try {
    const s = window.sessionStorage;
    return { oku: (k) => s.getItem(k), yaz: (k, v) => s.setItem(k, v) };
  } catch { return null; }
}

export function sozlukOnbellegi(hikayeId, depo = tarayiciDeposu()) {
  const anahtar = ON_EK + hikayeId;
  const harita = new Map();
  const oku = () => {
    try {
      const ham = depo && depo.oku(anahtar);
      if (!ham) return;
      const nesne = JSON.parse(ham);
      if (nesne && typeof nesne === "object") for (const [k, v] of Object.entries(nesne)) if (v && typeof v === "object") harita.set(k, v);
    } catch { /* bozuk kayıt: yok say */ }
  };
  const yaz = () => {
    try { if (depo) depo.yaz(anahtar, JSON.stringify(Object.fromEntries(harita))); } catch { /* depo dolu ya da kapalı */ }
  };
  const ak = (cid, lemma) => `${cid}|${String(lemma).toLowerCase()}`;
  oku();
  return {
    get boyut() { return harita.size; },
    // sunucudan gelen {"<cid>|<lemma>": sozluk}; boş ya da hatalı öğeler atlanır
    doldur(nesne) {
      if (!nesne || typeof nesne !== "object") return;
      for (const [k, v] of Object.entries(nesne)) if (v && typeof v === "object") harita.set(k, v);
      yaz();
    },
    ekle(cid, lemma, sozluk) { if (sozluk && typeof sozluk === "object") { harita.set(ak(cid, lemma), sozluk); yaz(); } },
    sil(cid, lemma) { if (harita.delete(ak(cid, lemma))) yaz(); },
    // -> {sozluk, yaklasik} | null
    ara(cid, lemma) {
      const tam = harita.get(ak(cid, lemma));
      if (tam) return { sozluk: tam, yaklasik: false };
      const son = `|${String(lemma).toLowerCase()}`;
      for (const [k, v] of harita) if (k.endsWith(son)) return { sozluk: v, yaklasik: true };
      return null;
    },
  };
}

// Klavye gezinmesi (okuma metni, roving tabindex). i: şu anki kelime sırası; cum: her kelimenin cümle sırası (dizi).
// ←/→ kelime, ↓/↑ sonraki/önceki cümlenin ilk kelimesi, Home/End metnin başı/sonu. Tanınmayan tuş: null.
export function kelimeGezin(i, tus, cum) {
  const n = cum.length;
  if (!n) return null;
  const sinir = (x) => Math.max(0, Math.min(n - 1, x));
  switch (tus) {
    case "ArrowRight": return sinir(i + 1);
    case "ArrowLeft": return sinir(i - 1);
    case "Home": return 0;
    case "End": return n - 1;
    case "ArrowDown": {
      const j = cum.findIndex((c) => c > cum[i]);
      return j < 0 ? i : j;
    }
    case "ArrowUp": {
      let k = i;
      while (k >= 0 && cum[k] === cum[i]) k--;
      if (k < 0) return 0;
      let j = k;
      while (j > 0 && cum[j - 1] === cum[k]) j--;
      return j;
    }
    default: return null;
  }
}
