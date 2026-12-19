// Ortak durum. Sayı tutmaz; yalnız son alınan API yanıtlarını önbellekte tutar.
import { al } from "./api.js";

export const durum = {
  baglam: null,
  dil: null,
  kanca: {},         // ana.js doldurur: izle(is_id), ankiGuncelle(ozet), yenile()
};

// ---------- ayrılma koruması (kaydedilmemiş kararlar) ----------
// Ekran `ctx.ayrilirken(fn)` ile kaydeder. fn: boş/null (sorun yok) | metin | {metin, kaydet?: async () => void}.
// Sayı ekranın metnindedir; burada yalnız çağrılır.
let koruma = null;
export function korumaKur(fn) { koruma = typeof fn === "function" ? fn : null; }
export function korumaTemizle() { koruma = null; }
export function korumaSorgu() {
  if (!koruma) return null;
  const s = koruma();
  if (!s) return null;
  if (typeof s === "string") return { metin: s, kaydet: null };
  return s.metin ? { metin: s.metin, kaydet: typeof s.kaydet === "function" ? s.kaydet : null } : null;
}

// ---------- Anki'li ikinci yanıt dinleyicileri ----------
const ankiDinleyiciler = new Set();
export function ankiDinle(fn) { ankiDinleyiciler.add(fn); return () => ankiDinleyiciler.delete(fn); }

export function dilAd(kod) {
  const d = durum.baglam && durum.baglam.diller && durum.baglam.diller[kod];
  return d ? d[1] : kod;
}

export function profilDilleri() {
  return Object.keys((durum.baglam && durum.baglam.profil && durum.baglam.profil.diller) || {});
}

export async function baglamYenile() {
  durum.baglam = await al("/api/baglam");
  const p = durum.baglam.profil || {};
  const diller = profilDilleri();
  if (!durum.dil || !diller.includes(durum.dil)) durum.dil = diller.includes(p.aktif_dil) ? p.aktif_dil : diller[0] || null;
  return durum.baglam;
}

// Her çağrı yeniden okur (önbellek sunucuda: Anki'li özet 30 sn). Ekranlar açılışta güncel sayıyı alır.
export async function ozetAl(anki = false) {
  const o = await al("/api/ozet", { dil: durum.dil, anki: anki ? 1 : 0 });
  if (anki) {
    if (durum.kanca.ankiGuncelle) durum.kanca.ankiGuncelle(o);
    for (const f of [...ankiDinleyiciler]) { try { f(o); } catch (e) { console.error(e); } }
  }
  return o;
}

export function ozetSil() { /* istemcide önbellek yok; çağrılar uyumluluk için duruyor */ }
