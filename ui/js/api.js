// fetch sarmalayıcı: X-Okur başlığı, hata gövdesini Error'a çevirme, iş yoklayıcı.
import { bekle } from "./dom.js";

export class ApiHata extends Error {
  constructor(govde, durum) {
    super((govde && govde.hata) || "Bir şey ters gitti.");
    this.kod = (govde && govde.kod) || "bilinmiyor";
    this.durum = durum;
    this.ayrinti = (govde && govde.ayrinti) || null;
  }
}

async function istek(yol, secenek) {
  let r;
  try { r = await fetch(yol, secenek); }
  catch { throw new ApiHata({ hata: "Okur sunucusu kapalı görünüyor. Terminalde `python3 ui/sunucu.py` çalışıyor mu?", kod: "baglanti" }, 0); }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new ApiHata(j || { hata: r.statusText }, r.status);
  return j ?? {};
}

export const sorgu = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => [k, String(v)])).toString();
export const al = (yol, o) => istek(o ? `${yol}?${sorgu(o)}` : yol, { cache: "no-store" });
// Okuma süresi (H34): okuma ekranı açılınca zaman saklanır (sekme boyunca, ilk açılış); bitiş isteği `basla` olarak taşır.
const BASLA_ANAHTARI = "okur.okuma.basla.";
const depo = () => { try { return sessionStorage; } catch { return null; } };
export function okumaBasla(hid) {
  const d = depo(); if (!d || !hid) return;
  try { if (!d.getItem(BASLA_ANAHTARI + hid)) d.setItem(BASLA_ANAHTARI + hid, new Date().toISOString()); } catch { /* özel pencere */ }
}
const baslaEkle = (yol, govde) => {
  if (yol !== "/api/okuma/bitir" || !govde || govde.basla || !govde.hikaye_id) return govde;
  const d = depo(); let b = null;
  try { b = d && d.getItem(BASLA_ANAHTARI + govde.hikaye_id); } catch { /* yok say */ }
  return b ? { ...govde, basla: b } : govde;
};
export const gonder = (yol, govde = {}) => istek(yol, {
  method: "POST", headers: { "Content-Type": "application/json", "X-Okur": "1" }, body: JSON.stringify(baslaEkle(yol, govde)),
});

const BITTI = new Set(["bitti", "hata", "iptal", "yarim_kaldi"]);
export const isBittiMi = (is) => BITTI.has(is.durum);

// Yoklama aralığı (H36): ilk 5 sn 250 ms (hızlı iş: sözlük dokunuşu), sonra 1 sn, 30 sn sonra 2 sn.
export const yoklamaAraligi = (gecenMs) => (gecenMs <= 5000 ? 250 : gecenMs > 30000 ? 2000 : 1000);

// İşi bitene kadar yoklar. kontrol.durdu true olursa null döner.
export async function isBekle(id, ilerleme, kontrol = { durdu: false }) {
  const bas = Date.now();
  for (;;) {
    if (kontrol.durdu) return null;
    const is = await al(`/api/is/${id}`);
    if (kontrol.durdu) return null;
    if (ilerleme) ilerleme(is);
    if (isBittiMi(is)) return is;
    await bekle(yoklamaAraligi(Date.now() - bas));
  }
}
