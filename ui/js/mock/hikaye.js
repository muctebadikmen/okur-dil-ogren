// Sahte API: hikâye isteği.
"use strict";
import { P, BOS, ANKI_KAPALI, HATA, HIZ, bekle, kopya, simdi, Hata, S, kelimeKur, K, isYarat, isGoster, aktifIsler } from "./cekirdek.js";
import { ekranBayragi } from "./bayrak.js";
import { kelimeGibiMi } from "./kelime.js";
import { kuralBul, ogrenildiMi } from "./gramer.js";
import { DILLER, SOZLUK, ONBELLEKLI, LIMAN, TREN, hikayeKur, sozlukObjesi, hikayeBul, hikayeDosyasi, oturum } from "./veri.js";

export const ADIMLAR = {
  hikaye: [["plan", "Plan", 1.0], ["yaz", "Hikâye yazılıyor", 2.4], ["olc", "Ölçüm", 1.0], ["etiket", "Etiket", 0], ["revize", "Düzeltme", 1.2], ["kontrol", "Kontrol 1/2", 1.6], ["yeniden_yaz", "Yeniden yazım", 0], ["kabul", "Kabul", 0.6]],
  kelime_oneri: [["oneri", "Kelimeler seçiliyor", 1.2]],
};

// K10-A: yeni kelime önizlemesi. Sunucudaki gibi: havuz yetiyorsa 200, yapay ya da havuz eksikse 202 (kelime_oneri işi).
// Tavan: kısa 5, orta/uzun 9 (sunucuda olc.py hesaplar); sayı 0-8.
const YENI_UST = 8;
const TAVAN = { kisa: 5, orta: 9, uzun: 9 };
const YAPAY = [["lantern", "fener"], ["drift", "sürüklenmek"], ["anchor", "çapa"], ["tide", "gelgit"], ["cliff", "uçurum"],
  ["glimpse", "bir anlık bakış"], ["wander", "dolaşmak"], ["shelter", "sığınak"], ["harvest", "hasat"], ["beacon", "işaret ateşi"]];
const tavanAl = (g) => TAVAN[g.uzunluk || (S.profil.diller[g.dil] || {}).uzunluk || "kisa"] || 5;
const tamMi = (x, alt, ust) => Number.isInteger(x) && x >= alt && x <= ust;
const listeMi = (x, ust) => Array.isArray(x) && x.length <= ust && x.every((k) => typeof k === "string" && kelimeGibiMi(k));
function onizlemeKur(g) {
  const dp = S.profil.diller[g.dil] || {};
  const varsayilan = { sayi: dp.yeni_kelime_sayisi ?? 3, kaynak: dp.yeni_kelime_kaynagi || "havuz" };
  const sayi = g.sayi ?? varsayilan.sayi, kaynak = g.kaynak || varsayilan.kaynak, tavan = tavanAl(g);
  const istenen = Math.min(sayi, tavan);
  const haric = new Set((g.haric || []).map((k) => k.trim().toLowerCase()));
  const havuz = Object.values(S.K).filter((k) => k.durum === "ogreneceklerde" && !haric.has(k.lemma))
    .sort((a, b) => a.kuyruk.oncelik - b.kuyruk.oncelik)
    .map((k) => ({ lemma: k.lemma, anlam: k.kuyruk.anlam || null, bant: null, kaynak: "havuz", park: false }));
  const ust = { dil: g.dil, istenen, tavan, kirpilan: sayi - istenen, varsayilan, havuz_toplam: Object.values(S.K).filter((k) => k.durum === "ogreneceklerde").length };
  return { ust, kaynak, havuz: kaynak === "havuz" ? havuz : [], haric };
}
function yapayKelimeler(haric, n) {
  return YAPAY.filter(([l]) => !S.K[l] && !haric.has(l)).map(([lemma, anlam]) => ({ lemma, anlam, bant: "B2", kaynak: "yapay", park: false })).slice(0, n + 4);
}
// GRAMER-AKIS: ağırlık verilecek 0-3 öğrenilmiş kural (`gramer_kurallar`); eski tek `gramer_kural` listeye çevrilir.
// Sunucudaki denetimin aynısı: biçim, kuralın varlığı ve "Öğrendim" durumu (mock/gramer.js).
const GRAMER_UST = 3;
function gramerKurallari(g) {
  let liste = g.gramer_kurallar === undefined || g.gramer_kurallar === null ? [] : g.gramer_kurallar;
  if (!Array.isArray(liste)) throw new Hata(400, "gecersiz", "'gramer_kurallar' kural kimliklerinden oluşan bir liste olmalı");
  if (g.gramer_kural !== undefined && g.gramer_kural !== null) liste = [g.gramer_kural, ...liste];
  const ids = [];
  for (const id of liste) {
    if (typeof id !== "string" || !/^[a-z0-9-]{1,60}$/.test(id)) throw new Hata(400, "gecersiz", "Gramer kuralı geçerli bir kural kimliği olmalı.");
    if (!ids.includes(id)) ids.push(id);
  }
  if (ids.length > GRAMER_UST) throw new Hata(400, "gecersiz", `En çok ${GRAMER_UST} gramer kuralı seçebilirsin.`);
  if (ids.length && g.dil !== "en") throw new Hata(400, "gecersiz", "Bu dil için gramer kuralı yok.");
  for (const id of ids) {
    const k = kuralBul(id);
    if (!k) throw new Hata(400, "gecersiz", "Bu dilde böyle bir gramer kuralı yok.");
    if (!ogrenildiMi(id)) throw new Hata(400, "gecersiz", `'${k.ad}' kuralını henüz öğrenmedin; önce Gramer'den öğren.`);
  }
  return ids;
}
export const GET = {};
export const POST = {
  "/api/hikaye/kelime-onizleme": ({ g }) => {
    if (g.sayi !== undefined && g.sayi !== null && !tamMi(g.sayi, 0, YENI_UST)) throw new Hata(400, "gecersiz", `'sayi' 0 ile ${YENI_UST} arasında tam sayı olmalı`);
    if (g.kaynak !== undefined && g.kaynak !== null && !["havuz", "yapay"].includes(g.kaynak)) throw new Hata(400, "gecersiz", "'kaynak' şunlardan biri olmalı: havuz, yapay");
    if (g.haric !== undefined && g.haric !== null && !listeMi(g.haric, 50)) throw new Hata(400, "gecersiz", "'haric' en çok 50 kelimelik bir liste olmalı");
    if (!S.seviye) throw new Hata(409, "olcum_gerekli", "Önce seviyeni ölçelim; kelime tahmini yok.");
    const { ust, kaynak, havuz, haric } = onizlemeKur(g);
    const sekil = (k, kelimeler, yedek, eksik, not) => ({ dil: ust.dil, kaynak: k, istenen: ust.istenen, tavan: ust.tavan, kirpilan: ust.kirpilan, varsayilan: ust.varsayilan, kelimeler, yedek, havuz_toplam: ust.havuz_toplam, eksik, not });
    if (ust.istenen === 0) return [200, sekil(kaynak, [], [], 0, null)];
    if (kaynak === "havuz" && havuz.length >= ust.istenen) return [200, sekil("havuz", havuz.slice(0, ust.istenen), havuz.slice(ust.istenen, ust.istenen + 10), 0, null)];
    const secilen = havuz.slice(0, ust.istenen);
    const m = ust.istenen - secilen.length;
    const id = isYarat("kelime_oneri", { dil: g.dil, sayi: ust.istenen, kaynak }, {
      sonuc: () => {
        const ys = yapayKelimeler(new Set([...haric, ...secilen.map((k) => k.lemma)]), m);
        const k = kaynak === "yapay" ? "yapay" : (secilen.length ? "karisik" : "yapay");
        const not = kaynak === "yapay" ? null : (secilen.length ? `Öğreneceklerinde ${secilen.length} uygun kelime vardı; kalanını yapay zekâ senin seviyene göre seçti.` : "Öğreneceklerin boş; kelimeleri yapay zekâ senin seviyene göre seçti.");
        return sekil(k, [...secilen, ...ys.slice(0, m)], ys.slice(m), Math.max(0, m - ys.length), not);
      },
    });
    return [202, { is_id: id }];
  },
  "/api/hikaye/yeni": ({ g, q, dil }) => {
    if (g.yeni_sayi !== undefined && g.yeni_sayi !== null) {
      if (!tamMi(g.yeni_sayi, 0, YENI_UST)) throw new Hata(400, "gecersiz", `'yeni_sayi' 0 ile ${YENI_UST} arasında tam sayı olmalı`);
      if (g.kaynak !== undefined && g.kaynak !== null && !["havuz", "yapay", "karisik"].includes(g.kaynak)) throw new Hata(400, "gecersiz", "'kaynak' şunlardan biri olmalı: havuz, karisik, yapay");
      if (g.kendi !== undefined && g.kendi !== null && !listeMi(g.kendi, 10)) throw new Hata(400, "gecersiz", "'kendi' en çok 10 kelimelik bir liste olmalı");
      const kel = new Set((Array.isArray(g.kelimeler) ? g.kelimeler : []).map((k) => String(k).trim().toLowerCase()));
      if (g.anlamlar !== undefined && g.anlamlar !== null) {
        if (typeof g.anlamlar !== "object" || Array.isArray(g.anlamlar)) throw new Hata(400, "gecersiz", "'anlamlar' {kelime: anlam} nesnesi olmalı");
        for (const [k, v] of Object.entries(g.anlamlar)) {
          if (!kel.has(k.trim().toLowerCase())) throw new Hata(400, "gecersiz", `'anlamlar' yalnız 'kelimeler' içindeki kelimeler için verilir: ${k}`);
          if (typeof v !== "string" || !v.trim() || v.trim().length > 60) throw new Hata(400, "gecersiz", `'anlamlar.${k}' en çok 60 karakterlik boş olmayan metin olmalı`);
        }
      }
      const tavan = tavanAl({ ...g, dil: g.dil });
      if (g.yeni_sayi > tavan) throw new Hata(400, "gecersiz", `Bu uzunluğa en çok ${tavan} yeni kelime sığar.`, { tavan });
    }
    const gramer = gramerKurallari(g);
    if (g.odak !== undefined && g.odak !== null && g.odak !== "zayiflayan") throw new Hata(400, "gecersiz", "'odak' yalnız 'zayiflayan' olabilir");
    for (const k of Array.isArray(g.kelimeler) ? g.kelimeler : []) if (!kelimeGibiMi(k)) throw new Hata(400, "gecersiz", `Bu bir kelime gibi görünmüyor: ${String(k).trim().slice(0, 64)}`);
    if (HATA === "olcum" && S.sayac.istek++ === 0) throw new Hata(409, "olcum_gerekli", "Hikâye için önce seviye ölçümü gerekli.");
    if (!S.seviye) throw new Hata(409, "olcum_gerekli", "Hikâye için önce seviye ölçümü gerekli.");
    // Sunucudaki gibi uzun şeritte (hikâye, merdiven/gramer bankası) tek iş: yük, meşgul işin türünü ve adım etiketini taşır.
    const calisan = Object.keys(S.isler).find((id) => S.isler[id].serit === "uzun" && ["calisiyor", "bekliyor"].includes(isGoster(id).durum));
    if (calisan) {
      const j = isGoster(calisan);
      const adim = (j.adimlar || []).find((a) => a.durum === "calisiyor") || (j.adimlar || [])[0] || {};
      throw new Hata(409, "mesgul", "Başka bir hazırlık sürüyor; bitince tekrar dene.", { is_id: calisan, tur: S.isler[calisan].tur, etiket: adim.etiket || null });
    }
    const hata = HATA === "hikaye" && S.sayac.hikaye++ === 0;
    const yeniAlanlar = g.yeni_sayi !== undefined && g.yeni_sayi !== null
      ? { yeni_sayi: g.yeni_sayi, kaynak: g.kaynak || null, kelimeler: g.kelimeler || [], anlamlar: g.anlamlar || {}, kendi: g.kendi || [] } : {};
    const id = isYarat("hikaye", { dil: g.dil, tur: g.tur || "tek", ...(g.seviye ? { seviye: g.seviye } : {}), ...(g.odak ? { odak: g.odak } : {}), ...(gramer.length ? { gramer_kurallar: gramer } : {}), ...yeniAlanlar }, {
      hataAdim: hata ? "kontrol" : null,
      sonuc: () => {
        const d = new Date(); const pad = (n) => String(n).padStart(2, "0");
        const hid = `en-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
        const h = hikayeKur(hid, LIMAN, g.seviye ? { seviye: g.seviye } : {});
        if (g.tur === "kararli") { h.tur = "kararli"; h.seri = { id: hid, bolum: 1 }; h.secenekler = [{ id: "a", etiket: "Tekneyle karşıya geç", ipucu: "Yağmur bastırmadan" }, { id: "b", etiket: "Limanda bekle", ipucu: "Hava açılsın" }]; }
        if (gramer.length) h.gramer_kurallar = gramer.map((id) => ({ id, ad: kuralBul(id).ad }));
        S.hikayeler.push(h);
        return { hikaye_id: hid, kapsama: h.meta.kapsama, uyum: "Rahat", yeni_kelime_sayisi: h.meta.yeni_kelime_sayisi, notlar: [] };
      },
    });
    return [202, { is_id: id }];
  },
};

// Ekran görüntüsü bayrakları (yalnız `mock` varken; başlık: ../mock.js).
// &hazir=<sn>: sabit numaralı (is-0000000000aa) hikâye işi, o kadar saniye geçmiş gibi donar; &hazirdurum=iptal|hata|olcum ayrı biten durumlar.
// &bitisveri=1: "The Last Train" okumasına baktığın kelimeler ve anlamadığın cümleler ekler (Bitiş kararları, kaydedilenler, "Anlamadığın yerler").
const HAZIR = ekranBayragi("hazir");
if (HAZIR !== null && !S.isler["is-0000000000aa"]) {
  const hd = ekranBayragi("hazirdurum");
  const id = isYarat("hikaye", { dil: "en", tur: "tek" }, { hataAdim: hd === "hata" || hd === "olcum" ? "kontrol" : null, hataKod: hd === "olcum" ? "olcum_gerekli" : "model", sonuc: () => ({ hikaye_id: "en-20261121-101530" }) });
  const is = S.isler[id]; delete S.isler[id];
  is.id = "is-0000000000aa";
  const sn = Math.max(Number(HAZIR) || 0, hd === "hata" || hd === "olcum" ? 7 : 0);
  Object.defineProperty(is, "baslangic", { get: () => simdi() - (sn * 1000) / HIZ });
  if (hd === "iptal") is.iptal = true;
  S.isler["is-0000000000aa"] = is;
}
if (ekranBayragi("bitisveri") && S.hikayeler.some((x) => x.id === "en-20261121-101530")) {
  const o = oturum("en-20261121-101530");
  o.bakilanlar = ["station", "bench", "coffee", "wind"]; o.anlamadim = ["p1s2", "p3s3"];
}
