// Sahte API: kendi metni ve hazırlık (U11). Sunucudaki akis_metin.py ile aynı sözleşme.
//   POST /api/metin/hazirla  {dil, metin, baslik?}      -> 202 {is_id}; iş sonucu {hikaye_id, baslik, parca, sonraki, kapsama, uyum, zor, yeni_kelime_sayisi}
//   POST /api/metin/sonraki  {dil, hikaye_id}           -> 200 {hikaye_id, parca, sonraki} (parça hazırsa) ya da 202 {is_id}; son parça 409 son_parca
//   POST /api/metin/hazirlik {dil, aciklama?, ornek?}   -> 202 {is_id}; sonuç {kaynak, kapsama, adaylar[], bekleyenler[]}
// Mock davranışı: uzun sözcüklerin payı yüksek metin "zorlayıcı" ölçülür (kapsama ≈ 88), diğeri ≈ 95; &hata=metin ilk metin işini ölçüm adımında düşürür.
"use strict";
import { HATA, simdi, Hata, S, isYarat, isGoster } from "./cekirdek.js";
import { hikayeKur, hikayeBul } from "./veri.js";

const MIN_KELIME = 40, EN_COK_KARAKTER = 200000, PARCA_KELIME = 1500;
const KELIME = /[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu;
const sayKelime = (m) => (m.match(KELIME) || []).length;
const pad = (n) => String(n).padStart(2, "0");

export const ADIMLAR = {
  metin: [["parcala", "Metin parçalanıyor", 0.8], ["olc", "Kapsama ölçülüyor", 1.0], ["etiket", "Kelime sıklıkları", 1.2], ["kabul", "Kaydediliyor", 0.6]],
  hazirlik: [["hazirlik", "Kelimeler seçiliyor", 1.8]],
};

let hidSayac = 0;
function yeniHid() {
  const d = new Date(simdi() + 1000 * hidSayac++);
  return `en-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

// Paragraf -> cümleler; parçalar paragraf sınırından ≈ 1.500 kelimede bölünür (olc.py metin gibi).
function bol(metin) {
  const paragraflar = metin.replace(/\r\n/g, "\n").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
    .map((p) => p.replace(/\s*\n\s*/g, " ").split(/(?<=[.!?])\s+/).map((c) => c.trim()).filter(Boolean));
  const parcalar = []; let su = [], n = 0;
  for (const p of paragraflar) {
    const k = p.reduce((a, c) => a + sayKelime(c), 0);
    if (su.length > 0 && n + k > PARCA_KELIME) { parcalar.push(su); su = []; n = 0; }
    su.push(p); n += k;
  }
  if (su.length) parcalar.push(su);
  return parcalar;
}

const zorMu = (metin) => { const k = metin.match(KELIME) || []; return k.length > 0 && k.filter((x) => x.length >= 8).length / k.length > 0.12; };

function parcaHikayesi(m, i) {
  const hid = yeniHid();
  const n = m.parcalar.length;
  const baslik = n === 1 ? m.baslik : `${m.baslik} · Parça ${i}/${n}`;
  const s = { baslik, seviye: null, hedef: [], hedefAnlam: {}, ad: [], paragraflar: m.parcalar[i - 1].map((p) => p.map((c) => [c, "(Çeviri bu sahte API'de yok.)"])) };
  const h = hikayeKur(hid, s, { tur: "kendi", parca: [i, n], uzunluk: null });
  h.meta = { kapsama: m.zor ? 88.4 : 95.1, uyum: m.zor ? "Zorlayıcı" : "Orta", yeni_kelime_sayisi: m.zor ? 31 : 12 };
  S.hikayeler.push(h);
  m.kabul[i] = hid;
  return { hikaye_id: hid, baslik, parca: [i, n], sonraki: i < n, kapsama: h.meta.kapsama, uyum: h.meta.uyum, zor: m.zor, yeni_kelime_sayisi: h.meta.yeni_kelime_sayisi };
}

const metinler = () => (S.metinler ||= []);
const metinBul = (hid) => metinler().find((m) => Object.values(m.kabul).includes(hid));
const calisanMetin = () => Object.keys(S.isler).find((id) => (S.isler[id].tur === "metin" || S.isler[id].serit === "uzun") && ["calisiyor", "bekliyor"].includes(isGoster(id).durum));
const etiketiBul = (id) => { const j = isGoster(id); const a = (j.adimlar || []).find((x) => x.durum === "calisiyor") || (j.adimlar || [])[0] || {}; return a.etiket || null; };
let hazirlaSayac = 0;

// Hazırlık örnek adayları (sıklığa göre); durumu olan kelime aday olmaz (sunucudaki filtre).
const ORNEK = [
  ["episode", "bölüm", "The next episode starts at nine.", "B1", 6], ["season", "sezon", "The second season was much darker.", "B1", 5],
  ["witness", "tanık", "The only witness left the city.", "B2", 5], ["suspect", "şüpheli", "Everyone became a suspect.", "B2", 4],
  ["evidence", "kanıt", "They found new evidence last night.", "B2", 4], ["verdict", "karar (mahkeme)", "The jury read the verdict.", "C1", 3],
  ["alibi", "mazeret", "He had a perfect alibi.", "C1", 3], ["motive", "saik, güdü", "Nobody could find a motive.", "B2", 3],
  ["interrogate", "sorguya çekmek", "They interrogate him for hours.", "C1", 2], ["fugitive", "firari", "The fugitive crossed the border.", "C1", 2],
  ["subpoena", "mahkeme celbi", "She received a subpoena on Monday.", "C2", 2], ["perjury", "yalan yere yemin", "He was charged with perjury.", "C2", 1],
];
const ONERI = [
  ["episode", "bölüm"], ["season", "sezon"], ["character", "karakter"], ["plot", "olay örgüsü"], ["scene", "sahne"], ["director", "yönetmen"],
  ["cast", "oyuncu kadrosu"], ["series", "dizi"], ["subtitle", "altyazı"], ["trailer", "fragman"], ["sequel", "devam filmi"], ["villain", "kötü karakter"],
  ["hero", "kahraman"], ["twist", "sürpriz dönüş"], ["finale", "final"], ["review", "eleştiri"],
];
const bosKelime = (l) => !(S.K[l] && S.K[l].durum);

export const GET = {};
export const POST = {
  "/api/metin/hazirla": ({ g, dil }) => {
    if (typeof g.metin !== "string" || !g.metin.trim()) throw new Hata(400, "gecersiz", "'metin' gerekli");
    if (g.metin.trim().length > EN_COK_KARAKTER) throw new Hata(400, "gecersiz", "'metin' en çok 200000 karakter olabilir");
    if (g.baslik != null && (typeof g.baslik !== "string" || g.baslik.trim().length > 120)) throw new Hata(400, "gecersiz", "'baslik' en çok 120 karakter olabilir");
    const n = sayKelime(g.metin);
    if (n < MIN_KELIME) throw new Hata(400, "gecersiz", `Metin en az ${MIN_KELIME} kelime olmalı (şu an ${n}).`);
    const calisan = calisanMetin();
    if (calisan) throw new Hata(409, "mesgul", "Başka bir hazırlık sürüyor; bitince tekrar dene.", { is_id: calisan, tur: S.isler[calisan].tur, etiket: etiketiBul(calisan) });
    const metin = g.metin.trim();
    const parcalar = bol(metin);
    const ilkCumle = parcalar[0][0][0] || "";
    const baslik = (g.baslik && g.baslik.trim()) || (ilkCumle.match(KELIME) || []).slice(0, 6).join(" ");
    const m = { baslik, parcalar, kabul: {}, zor: zorMu(metin) };
    const hata = HATA === "metin" && hazirlaSayac++ === 0;
    const id = isYarat("metin", { dil, baslik: g.baslik || null }, {
      hataAdim: hata ? "olc" : null,
      sonuc: () => { metinler().push(m); return parcaHikayesi(m, 1); },
    });
    return [202, { is_id: id }];
  },
  "/api/metin/sonraki": ({ g, dil }) => {
    const h = hikayeBul(g.hikaye_id);
    if (h.tur !== "kendi" || !h.parca) throw new Hata(409, "is_kurali", "Bu hikâye kendi metninden bir parça değil.");
    const [i, n] = h.parca;
    if (i >= n) throw new Hata(409, "son_parca", "Bu metnin son parçasındasın.");
    const m = metinBul(h.id);
    if (!m) throw new Hata(404, "yok", "Bu metnin sonraki parçası artık yok (ham metin önbellekten silinmiş). Metni yeniden yapıştırabilirsin.");
    if (m.kabul[i + 1]) return [200, { hikaye_id: m.kabul[i + 1], parca: [i + 1, n], sonraki: i + 1 < n }];
    const calisan = calisanMetin();
    if (calisan) throw new Hata(409, "mesgul", "Başka bir hazırlık sürüyor; bitince tekrar dene.", { is_id: calisan, tur: S.isler[calisan].tur, etiket: etiketiBul(calisan) });
    const id = isYarat("metin", { dil, hikaye_id: h.id, parca: i + 1 }, { sonuc: () => m.kabul[i + 1] ? { hikaye_id: m.kabul[i + 1], parca: [i + 1, n], sonraki: i + 1 < n, kapsama: null, uyum: null, zor: m.zor, yeni_kelime_sayisi: null } : parcaHikayesi(m, i + 1) });
    return [202, { is_id: id }];
  },
  "/api/metin/hazirlik": ({ g, dil }) => {
    const aciklama = typeof g.aciklama === "string" ? g.aciklama.trim() : "";
    const ornek = typeof g.ornek === "string" ? g.ornek.trim() : "";
    if (!aciklama && !ornek) throw new Hata(400, "gecersiz", "Kısa bir açıklama ya da örnek bir metin gerekli.");
    if (aciklama.length > 300) throw new Hata(400, "gecersiz", "'aciklama' en çok 300 karakter olabilir");
    if (ornek && sayKelime(ornek) < MIN_KELIME) throw new Hata(400, "gecersiz", `Örnek metin en az ${MIN_KELIME} kelime olmalı (şu an ${sayKelime(ornek)}).`);
    const id = isYarat("hazirlik", { dil, kaynak: ornek ? "ornek" : "aciklama" }, {
      sonuc: () => {
        if (ornek) {
          const hepsi = ORNEK.filter(([l]) => bosKelime(l)).map(([lemma, anlam, cumle, bant, sayi]) => ({ lemma, anlam, cumle, bant, sayi, uzak: bant === "C2" }));
          return { kaynak: "ornek", kapsama: 93.4, uyum: "Orta", kelime_sayisi: 182, yeni_kelime_sayisi: hepsi.length + 4, adaylar: hepsi.filter((a) => !a.uzak), bekleyenler: hepsi.filter((a) => a.uzak) };
        }
        return { kaynak: "aciklama", kapsama: null, uyum: null, kelime_sayisi: null, yeni_kelime_sayisi: null, bekleyenler: [],
          adaylar: ONERI.filter(([l]) => bosKelime(l)).map(([lemma, anlam]) => ({ lemma, anlam, cumle: `The ${lemma} is here.`, cumle_tr: `${anlam} burada.`, bant: null, sayi: null, uzak: false })) };
      },
    });
    return [202, { is_id: id }];
  },
};
