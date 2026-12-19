// Sahte API: liste içe aktarma (önizleme + yazma) ve abartma yoklaması (sunucu: ui/arka/akis_tekrar.py).
"use strict";
import { BOS, HATA, Hata, S, kelimeKur, isYarat } from "./cekirdek.js";
import { olayUygula, OLAYLAR } from "./kelime.js";
import { ekranBayragi } from "./bayrak.js";

export const ADIMLAR = { yoklama: [["soru", "Sorular hazırlanıyor", 2]] };

const gunOnce = (n) => new Date(Date.now() - n * 864e5).toISOString();
// "Zaten biliyorum" iddiası (kaynağı kullanıcı) olan iki kelime: yoklama adayı. Bekleme süresi yok (S8).
if (!BOS) {
  for (const [l, g] of [["anchor", 4], ["desk", 2]]) if (!S.K[l]) S.K[l] = kelimeKur(l, { durum: "biliyorsun", iddia: { kaynak: "kullanici", t: gunOnce(g) } });
}

const ANLAM = { anchor: "çapa", desk: "yazı masası", island: "ada", run: "koşmak", walk: "yürümek", lamp: "lamba", harbour: "liman", clock: "saat", river: "nehir", bench: "bank (oturma)" };
const HAVUZ = ["kapı", "bulut", "defter", "kalem", "nehir", "bardak", "yağmur", "pencere", "merdiven", "sepet", "kayık", "rüzgâr"];

// ---------------------------------------------------------------- ayrıştırma (sunucudaki kuralların özeti)
const BILINEN = new Set(["known", "learned", "mature", "bilinen"]);
const KELIME = /^[\p{L}]+(?:['’-][\p{L}]+)*$/u;
const TIRE = /\s[-–]\s/;
function bol(s, a) {
  if (a === " - ") return s.split(TIRE, 2);
  if (a === "\t") return s.split("\t");
  const out = []; let cur = "", tirnak = false;
  for (const c of s) {
    if (c === '"') tirnak = !tirnak;
    else if (c === a && !tirnak) { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur);
  return out;
}
function ayristir(metin) {
  if (typeof metin !== "string" || !metin.trim()) throw new Hata(400, "gecersiz", "Liste boş.");
  if (metin.length > 100000) throw new Hata(400, "gecersiz", "Liste en çok 100.000 karakter olabilir; daha küçük parçalara böl.");
  let ayirici = null;
  const icerik = [];
  metin.split(/\r?\n/).forEach((s, i) => {
    if (s.trim().startsWith("#")) {
      const m = s.match(/^\s*#separator:\s*(\S+)/i);
      if (m) ayirici = { tab: "\t", comma: ",", semicolon: ";", pipe: "|", space: " ", colon: ":" }[m[1].toLowerCase()] || ayirici;
    } else if (s.trim()) icerik.push([i + 1, s]);
  });
  if (!icerik.length) throw new Hata(400, "gecersiz", "Listede kelime satırı yok.");
  if (icerik.length > 1000) throw new Hata(400, "gecersiz", `Liste en çok 1.000 satır olabilir (şu an ${icerik.length}); parçalara böl.`);
  if (!ayirici) {
    const say = (a) => icerik.filter(([, s]) => (a === " - " ? TIRE.test(s) : s.includes(a))).length;
    const sirali = ["\t", ";", " - ", ","];
    const en = Math.max(...sirali.map(say));
    ayirici = en ? sirali.find((a) => say(a) === en) : "\t";
  }
  const satirlar = [], atlanan = [], gorulen = new Set();
  let baslik = false;
  icerik.forEach(([no, s], sira) => {
    const hc = bol(s, ayirici).map((x) => x.trim());
    if (sira === 0 && hc.length >= 2 && ["word", "kelime", "front", "lemma", "term"].includes(hc[0].toLowerCase()) && ["meaning", "anlam", "back", "translation", "çeviri"].includes(hc[1].toLowerCase())) { baslik = true; return; }
    const k = (hc[0] || "").replace(/\s+/g, " ").toLowerCase();
    const sebep = !k ? "kelime boş" : k.length > 64 ? "kelime çok uzun" : (k.split(" ").length > 3 || !k.split(" ").every((p) => KELIME.test(p))) ? "kelime biçimi geçersiz" : gorulen.has(k) ? "listede yinelenen" : null;
    if (sebep) { atlanan.push({ no, metin: s.slice(0, 80), sebep }); return; }
    gorulen.add(k);
    const ek = hc.slice(1);
    let anlam = "", aralik = null, bilinen = false;
    if (ek.length === 1 && BILINEN.has(ek[0].toLowerCase())) bilinen = true; else if (ek.length) anlam = ek[0].slice(0, 200);
    for (const c of ek.slice(1)) {
      if (BILINEN.has(c.toLowerCase())) { bilinen = true; continue; }
      const v = parseFloat(c.replace(",", "."));
      if (!Number.isNaN(v) && aralik === null) aralik = Math.trunc(v);
    }
    if (aralik !== null && aralik >= 21) bilinen = true;
    satirlar.push({ no, lemma: k, anlam, aralik, bilinen_adayi: bilinen });
  });
  return { satirlar, atlanan, toplam: satirlar.length, atlanan_sayisi: atlanan.length, bilinen_adayi_sayisi: satirlar.filter((x) => x.bilinen_adayi).length, ayirici, baslik_atlandi: baslik };
}

// ---------------------------------------------------------------- yoklama
const karistir = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
function soruKur(lemma) {
  const dogru = ANLAM[lemma] || `(${lemma} anlamı)`;
  const yanlis = karistir(HAVUZ.filter((x) => x !== dogru)).slice(0, 3);
  return { secenekler: karistir([dogru, ...yanlis]), dogru, cevaplandi: false };
}
const yoklamalar = () => (S.yoklama ||= {});

export const GET = {};
export const POST = {
  "/api/kelime/ice-aktar/onizle": ({ g }) => [200, ayristir(g.metin)],
  "/api/kelime/ice-aktar": ({ g }) => {
    if (!["sonra", "ogren", "biliyorum"].includes(g.hedef)) throw new Hata(400, "gecersiz", "'hedef' geçersiz.");
    if (!Array.isArray(g.satirlar) || !g.satirlar.length || g.satirlar.length > 1000) throw new Hata(400, "gecersiz", "'satirlar' 1-1.000 öğelik liste olmalı.");
    const yanlis = new Set((g.yanlislar || []).map((x) => x.toLowerCase()));
    const gorulen = new Set();
    for (const x of g.satirlar) {
      const l = (x.lemma || "").trim().toLowerCase();
      if (!l) throw new Hata(400, "gecersiz", "Satırda kelime yok.");
      if (gorulen.has(l)) throw new Hata(400, "gecersiz", `'${l}' listede iki kez var.`);
      gorulen.add(l);
      if (g.hedef === "ogren" && !(x.anlam || "").trim()) throw new Hata(400, "gecersiz", `'${l}': Öğrenmeye başla için Türkçe anlam gerekli.`);
    }
    for (const y of yanlis) if (!gorulen.has(y)) throw new Hata(400, "gecersiz", "'yanlislar' satırlarda olmayan kelime içeriyor.");
    const sayilar = {}, yazilan = [];
    for (const x of g.satirlar) {
      const lemma = x.lemma.trim().toLowerCase();
      const olay = yanlis.has(lemma) ? "sonra" : g.hedef;
      if (!OLAYLAR.has(olay)) continue;
      const r = olayUygula({ olay, lemma, anlam: olay === "biliyorum" ? undefined : (x.anlam || "").trim() || undefined, kaynak: "ice_aktarma" });
      yazilan.push({ olay, lemma: r.lemma, id: "k" + Math.random().toString(16).slice(2, 8), durum: r.durum });
      sayilar[olay] = (sayilar[olay] || 0) + 1;
    }
    return [200, { kayit: { yazilan, sayilar } }];
  },
  "/api/tekrar/yoklama/baslat": ({ g, dil }) => {
    if (!["iddia", "ice_aktarma"].includes(g.mod)) throw new Hata(400, "gecersiz", "'mod' iddia ya da ice_aktarma olmalı.");
    let lemmalar, uygun;
    if (g.mod === "iddia") {
      if (g.lemmalar != null) throw new Hata(400, "gecersiz", "'iddia' modunda kelimeleri sunucu seçer.");
      const aday = Object.values(S.K).filter((k) => k.durum === "biliyorsun" && k.iddia && ["kullanici", "ice_aktarma"].includes(k.iddia.kaynak) && !k.yoklamalar.length)
        .sort((a, b) => Date.parse(a.iddia.t) - Date.parse(b.iddia.t));
      uygun = aday.length; lemmalar = aday.slice(0, 2).map((k) => k.lemma);
    } else {
      if (!Array.isArray(g.lemmalar) || !g.lemmalar.length) throw new Hata(400, "gecersiz", "'lemmalar' boş olamaz.");
      const tum = [...new Set(g.lemmalar.map((x) => x.trim().toLowerCase()))];
      uygun = tum.length; lemmalar = karistir(tum).slice(0, 15);
    }
    const yid = "y-" + Math.random().toString(16).slice(2, 12);
    const is_id = isYarat("yoklama", { dil, mod: g.mod }, {
      hataAdim: HATA === "model" && lemmalar.length ? "soru" : null,
      sonuc: () => {
        const depo = {};
        for (const l of lemmalar) depo[l] = soruKur(l);
        yoklamalar()[yid] = { mod: g.mod, sorular: depo };
        return { yoklama_id: yid, mod: g.mod, uygun, sorular: lemmalar.map((l) => ({ lemma: l, secenekler: depo[l].secenekler })), atlanan: [], soru_sayisi: lemmalar.length };
      },
    });
    return [202, { is_id }];
  },
  "/api/tekrar/yoklama/cevap": ({ g }) => {
    const y = yoklamalar()[g.yoklama_id];
    const s = y && y.sorular[(g.lemma || "").toLowerCase()];
    if (!s) throw new Hata(404, "yok", "Bu soru bulunamadı; yoklamayı yeniden başlat.");
    const eminDegil = g.secim === "emin_degil"; // sunucu gibi: yanlışla aynı kayıt (S8)
    if (!eminDegil && (!Number.isInteger(g.secim) || g.secim < 0 || g.secim > 3)) throw new Hata(400, "gecersiz", "'secim' 0 ile 3 arasında olmalı.");
    if (s.cevaplandi) throw new Hata(409, "zaten_cevaplandi", "Bu soruyu zaten cevapladın.");
    s.cevaplandi = true;
    const zorla = ekranBayragi("yoklama"); // &yoklama=dogru|yanlis: ekran görüntüsü için cevabı sabitler
    const dogru = eminDegil ? false : zorla ? zorla === "dogru" : s.secenekler[g.secim] === s.dogru;
    s.dogruMu = dogru;
    if (y.mod === "iddia") {
      const k = S.K[g.lemma.toLowerCase()];
      if (k) { k.yoklamalar.push({ dogru }); if (!dogru) { k.durum = null; k.iddia = null; } }
    }
    const hepsi = Object.values(y.sorular); // sunucu gibi: sayılar cevapta gelir, ön yüz saymaz
    return [200, { dogru, ...(eminDegil ? { emin_degil: true } : {}), dogrusu: s.dogru, soru_sayisi: hepsi.length, cevaplanan_sayisi: hepsi.filter((x) => x.cevaplandi).length, dogru_sayisi: hepsi.filter((x) => x.dogruMu).length }];
  },
};
