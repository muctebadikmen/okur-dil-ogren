// Seviye önerisi düğmeleri: Dene · Seviyemi X yap · Şimdilik kalsın (Bitiş ve İlerleme'de ortak).
import { h } from "../dom.js";
import { gonder } from "../api.js";
import { durum, ozetSil } from "../durum.js";
import { dugme } from "./ui.js";
import { bildir } from "./bildirim.js";
import { hikayeBaslat } from "./is.js";

export function seviyeOneriDugmeleri(o, yenile, { denemeDugmesi = true } = {}) {
  const s = o.acik_seviye_onerisi;
  if (!s) return h("span");
  const yaz = async (olay, d) => {
    d.disabled = true;
    try {
      await gonder("/api/seviye", { dil: durum.dil, olay, seviye: s, beceri: "kelime" });
      ozetSil();
      bildir(olay === "onay" ? `Kelime seviyen ${s} olarak kaydedildi.` : "Seviye önerisi şimdilik kalsın olarak kaydedildi.");
      if (yenile) yenile();
    } catch (e) { d.disabled = false; bildir(e.message, { hata: true }); }
  };
  // Ekranda tek birincil kuralı: öneri paneli hiçbir düğmeyi birincil yapmaz; "Şimdilik kalsın" üçüncül.
  const onayla = dugme(`Seviyemi ${s} yap`, { onclick: () => yaz("onay", onayla) });
  const kalsin = dugme("Şimdilik kalsın", { tur: "ucuncul", onclick: () => yaz("ret", kalsin) });
  return h("div", { sinif: "bilgi seviye-oneri" },
    h("p", null, denemeDugmesi ? `Okuduklarına göre kelime seviyen ${s} olabilir. Bir hikâyeyle denemek ister misin?` : `Bu seviyeyle yazılmış hikâyeyi okudun. Kelime seviyeni ${s} yapmak ister misin?`),
    h("div", { sinif: "dugme-satir" },
      denemeDugmesi ? dugme("Dene", { onclick: () => hikayeBaslat({ seviye: s }) }) : null,
      onayla, kalsin));
}
