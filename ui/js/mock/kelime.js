// Sahte API: kelime olayları ve geri alma.
"use strict";
import { P, BOS, ANKI_KAPALI, HATA, HIZ, bekle, kopya, simdi, Hata, S, kelimeKur, K, isYarat, isGoster, aktifIsler } from "./cekirdek.js";
import { DILLER, SOZLUK, ONBELLEKLI, LIMAN, TREN, hikayeKur, sozlukObjesi, hikayeBul, hikayeDosyasi, oturum } from "./veri.js";
import { ankiGonderSonuc } from "./anki.js";

// Açılış verisine Anki'ye gönderilmeyi bekleyen kelimeler (düğmeyi denemek için): ikisi yeni, biri kartı olup ikinci anlamı bekleyen.
if (!BOS) {
  S.K.lantern = kelimeKur("lantern", { durum: "karta_bekliyor", anlamlar: ["fener"], baglamlar: ["A small lantern hung beside the door."], karta_bekleyen: ["en:lantern:fener"] });
  S.K.anchor = kelimeKur("anchor", { durum: "karta_bekliyor", anlamlar: ["çıpa"], baglamlar: ["The anchor was heavy and cold."], karta_bekleyen: ["en:anchor:çıpa"] });
  if (S.K.suitcase) { S.K.suitcase.anlamlar.push("valiz"); S.K.suitcase.karta_bekleyen = ["en:suitcase:valiz"]; }
}

export function olayUygula(o) {
  const k = K(o.lemma.toLowerCase());
  const once = kopya(k);
  S.geriAl.push({ lemma: k.lemma, once, olay: o.olay });
  const t = new Date().toISOString();
  if (o.olay === "bakildi") { k.bakis++; if (o.cumle) k.baglamlar.push(o.cumle); }
  if (o.olay === "ogren") {
    if (!k.kartlar.length) k.durum = "karta_bekliyor";
    k.kuyruk = null; if (!k.anlamlar.includes(o.anlam)) k.anlamlar.push(o.anlam); if (o.cumle) k.baglamlar.unshift(o.cumle);
    k.karta_bekleyen = [...k.karta_bekleyen, `en:${k.lemma}:${o.anlam}`]; // araç gibi "dil:lemma:anlam" metni
  }
  if (o.olay === "biliyorum") { k.durum = "biliyorsun"; k.iddia = { kaynak: o.kaynak, t }; }
  if (o.olay === "sonra") { k.durum = "ogreneceklerde"; k.kuyruk = { anlam: o.anlam || null, cumle: o.cumle || null, kaynak: o.kaynak, oncelik: Object.keys(S.K).length, t }; if (o.anlam && !k.anlamlar.length) k.anlamlar.push(o.anlam); }
  if (o.olay === "kuyruktan_cik") { k.durum = null; k.kuyruk = null; }
  if (o.olay === "yeniden_ogren") { k.durum = null; k.iddia = null; }
  return { olay: o.olay, lemma: k.lemma, durum: k.durum, once };
}

// Sunucudaki kelime_gibi_mi ile aynı kural: en çok 4 boşluklu parça, her parça KELIME_RE tam eşleşmesi.
export const kelimeGibiMi = (m) => { const p = String(m || "").trim().split(/\s+/).filter(Boolean); return p.length >= 1 && p.length <= 4 && p.every((x) => /^[\p{L}\p{M}]+(?:['’\-][\p{L}\p{M}]+)*$/u.test(x)); };
const GIRIS_OLAYLARI = new Set(["sonra", "ogren", "biliyorum"]);

export const OLAYLAR = new Set(["bakildi", "bilmiyorum", "biliyorum", "yeniden_ogren", "yoklama", "sonra", "kuyruktan_cik", "ogren"]);
export const KAYNAKLAR = new Set(["hikaye", "kendi", "sohbet", "test", "kullanici", "ice_aktarma", "bitis", "yoklama", "manuel", "hazirlik", "seri", "hedef", "baslangic"]);

export const ADIMLAR = {};
export const GET = {};
export const POST = {
  "/api/kelime/olay": ({ g, q, dil }) => {
    if (!Array.isArray(g.olaylar) || !g.olaylar.length) throw new Hata(400, "gecersiz", "Olay listesi boş.");
    for (const o of g.olaylar) {
      if (!OLAYLAR.has(o.olay)) throw new Hata(400, "gecersiz", `Geçersiz olay: ${o.olay}`);
      if (o.kaynak !== undefined && o.kaynak !== null && !KAYNAKLAR.has(o.kaynak)) throw new Hata(400, "gecersiz", `Geçersiz kaynak: ${o.kaynak}`);
      if (GIRIS_OLAYLARI.has(o.olay) && [undefined, null, "kullanici", "manuel"].includes(o.kaynak) && !kelimeGibiMi(o.lemma)) throw new Hata(400, "gecersiz", `Bu bir kelime gibi görünmüyor: ${String(o.lemma || "").trim().slice(0, 64)}`);
      if (o.olay === "ogren" && !(o.anlam || "").trim()) throw new Hata(400, "gecersiz", `'${o.lemma}': kart için bağlamdaki Türkçe anlam gerekli.`);
    }
    const yazilan = g.olaylar.map((o) => {
      const eski = S.K[o.lemma.toLowerCase()] && S.K[o.lemma.toLowerCase()].anlamlar.filter((a) => o.olay === "ogren" && a !== o.anlam);
      const r = olayUygula(o); const s = { olay: o.olay, lemma: r.lemma, id: "k" + Math.random().toString(16).slice(2, 8), durum: r.durum };
      if (o.olay === "ogren" && eski && eski.length) s.bu_lemmanin_diger_anlamlari = eski;
      return s;
    });
    // `gonder` verilmezse profil ayarı (anki_otomatik, varsayılan kapalı) karar verir; Anki kapalıysa iş "anki_yok" ile biter.
    const c = { kayit: { yazilan }, anki_is_id: null };
    const gonder = g.gonder === undefined || g.gonder === null ? !!S.profil.anki_otomatik : g.gonder;
    if (gonder && g.olaylar.some((o) => o.olay === "ogren")) {
      c.anki_is_id = isYarat("anki_gonder", { dil, ac: false }, ANKI_KAPALI ? { hataAdim: "anki", hataKod: "anki_yok" } : { sonuc: ankiGonderSonuc });
    }
    return [200, c];
  },
  "/api/kelime/geri-al": ({ g, q, dil }) => {
    const son = S.geriAl.pop();
    if (!son) throw new Hata(409, "is_kurali", "Geri alınacak kayıt yok.");
    if (son.once.bakis === 0 && !son.once.durum) delete S.K[son.lemma]; else S.K[son.lemma] = son.once;
    if (son.olay === "bakildi" && g.hikaye_id && S.oturum[g.hikaye_id]) S.oturum[g.hikaye_id].bakilanlar = S.oturum[g.hikaye_id].bakilanlar.filter((x) => x !== son.lemma);
    return [200, { iptal_edilen: { olay: son.olay, lemma: son.lemma }, uyari: null }];
  },
};
