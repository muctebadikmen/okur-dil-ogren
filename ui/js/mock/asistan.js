// Sahte API: "Sor" asistanı (sunucu: ui/arka/akis_asistan.py). Tek uç; yanıt bağlama göre sabit kısa metin. Kayıt yazmaz.
// `&asistan=hata`: ilk cevap işi hata ile biter.
"use strict";
import { Hata, S, isYarat } from "./cekirdek.js";

export const ADIMLAR = { asistan: [["asistan", "Yanıt yazılıyor", 1.2]] };

const EKRAN_RE = /^[a-z-]{1,30}$/;
let ilkHata = new URLSearchParams(location.search).get("asistan") === "hata";

function cevap(g) {
  if (g.kural_id) return "Bu kuralın ana fikri kalıpta: önce kalıba bak, sonra örneklerdeki ilk cümleyi kalıba oturt. İstersen bir örnek cümleyi birlikte inceleyebiliriz.";
  if (g.cumle_id) return "Bu cümlede özne önce, fiil hemen arkasından gelir. Önce fiili bul, sonra \"kim\" ve \"neyi\" diye sor; anlam kendiliğinden açılır.";
  if (g.hikaye_id) return "Bu hikâye gündelik bir olayı sade cümlelerle anlatıyor. Takıldığın bir cümle ya da kelime varsa onu seç, oradan açıklayayım.";
  return "Bu ekranda ne yapabileceğini kısaca söyleyebilirim. Takıldığın yeri yaz, açıklayayım.";
}

export const GET = {};
export const POST = {
  "/api/asistan": ({ g, dil }) => {
    if (!dil) throw new Hata(400, "gecersiz", "geçersiz dil");
    if (typeof g.ekran !== "string" || !EKRAN_RE.test(g.ekran)) throw new Hata(400, "gecersiz", "geçersiz ekran adı");
    const m = typeof g.mesaj === "string" ? g.mesaj.trim() : "";
    if (!m || m.length > 1000) throw new Hata(400, "gecersiz", "'mesaj' 1 ile 1000 karakter olmalı");
    if (g.cumle_id && !g.hikaye_id) throw new Hata(400, "gecersiz", "'cumle_id' için 'hikaye_id' gerekli");
    const hata = ilkHata; ilkHata = false;
    return [202, { is_id: isYarat("asistan", { dil, ekran: g.ekran }, { hataAdim: hata ? "asistan" : null, sonuc: () => ({ metin: cevap(g) }) }) }];
  },
};
