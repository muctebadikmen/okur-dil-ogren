// İlgi, hedef, tempo: Başlangıç (S2) ve Ayarlar'da ortak. Her alan ayrı POST /api/profil/ayar.
import { h } from "../dom.js";
import { gonder } from "../api.js";
import { durum, baglamYenile } from "../durum.js";
import { ILGI_LISTE, HEDEF_AD } from "../bicim.js";
import { cipGrubu, secimGrubu, dugme } from "./ui.js";

// Tempo etiketi neyin kaç gün olduğunu söyler; ilgi listesi dizi, film, anime ve oyunu da içerir (bicim.js'teki ortak liste genişletilir).
export const TEMPO_ETIKET = { hafif: "Hafif · haftada 3 gün · 5 dk", dengeli: "Dengeli · haftada 4 gün · 10 dk", yogun: "Yoğun · haftada 5 gün · 20 dk" };
export const ILGI_SECENEK = [...ILGI_LISTE, "dizi", "film", "anime", "oyun"];

const buyukHarf = (x) => (x ? x.charAt(0).toLocaleUpperCase("tr") + x.slice(1) : x);
const liste = (v) => (Array.isArray(v) ? v : []);
const ayniMi = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function profilFormu(profil, { dugmeMetni = "Devam", kaydedilince }) {
  const bas = {
    ilgi_alanlari: liste(profil.ilgi_alanlari),
    hedef_birincil: (profil.hedef && profil.hedef.birincil) || "genel",
    hedef_ikincil: liste(profil.hedef && profil.hedef.ikincil),
    tempo: profil.tempo || "dengeli",
  };
  const ilgi = new Set(bas.ilgi_alanlari);
  const ikincil = new Set(bas.hedef_ikincil);
  let birincil = bas.hedef_birincil;
  let tempo = bas.tempo;
  const ilgiYer = h("div");
  const ikincilYer = h("div");
  const ciz = () => {
    const sec = [...new Set([...ILGI_SECENEK, ...ilgi])];
    ilgiYer.replaceChildren(cipGrubu(sec.map((x) => [x, buyukHarf(x)]), ilgi, null, { etiket: "İlgi alanları" }));
    ikincil.delete(birincil);
    ikincilYer.replaceChildren(cipGrubu(Object.entries(HEDEF_AD).filter(([k]) => k !== birincil), ikincil, null, { max: 2, etiket: "İkincil hedefler" }));
  };
  const serbest = h("input", { type: "text", placeholder: "Başka bir ilgi ekle", "aria-label": "Serbest ilgi alanı", maxlength: "30" });
  const serbestEkle = () => { const v = serbest.value.trim().toLowerCase(); if (v) { ilgi.add(v); serbest.value = ""; ciz(); } };
  serbest.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); serbestEkle(); } });
  const birincilGrup = secimGrubu(Object.entries(HEDEF_AD), birincil, (d) => { birincil = d; ciz(); }, { etiket: "Birincil hedef" });
  const tempoGrup = secimGrubu(Object.entries(TEMPO_ETIKET), tempo, (d) => { tempo = d; }, { etiket: "Tempo", ek: "dikey" });
  const durumSatiri = h("p", { sinif: "soluk kucuk", role: "status" });
  const kaydet = dugme(dugmeMetni, {
    birincil: true, buyuk: true, onclick: async () => {
      const yeni = { ilgi_alanlari: [...ilgi], hedef_birincil: birincil, hedef_ikincil: [...ikincil], tempo };
      kaydet.disabled = true; durumSatiri.textContent = "";
      try {
        for (const [anahtar, deger] of Object.entries(yeni)) {
          if (ayniMi(deger, bas[anahtar]) && dugmeMetni !== "Devam") continue;
          await gonder("/api/profil/ayar", { anahtar, deger });
        }
        Object.assign(bas, yeni);
        await baglamYenile();
        if (kaydedilince) kaydedilince();
      } catch (e) { durumSatiri.textContent = e.message; }
      kaydet.disabled = false;
    },
  });
  ciz();
  return h("div", { sinif: "profil-form" },
    h("section", { sinif: "pf-bolum" }, h("h2", null, "İlgi alanların"), h("p", { sinif: "pf-ipucu" }, "Hikâyelerin konuları bunlardan seçilir."), ilgiYer,
      h("div", { sinif: "satir-giris" }, serbest, dugme("Ekle", { onclick: serbestEkle }))),
    h("section", { sinif: "pf-bolum" }, h("h2", null, "Hedefin"), h("p", { sinif: "pf-ipucu" }, "Bir birincil hedef seç."), birincilGrup,
      h("h3", null, "İkincil (en çok iki)"), ikincilYer),
    h("section", { sinif: "pf-bolum" }, h("h2", null, "Tempo"), tempoGrup),
    h("div", { sinif: "pf-eylem" }, kaydet, durumSatiri));
}
