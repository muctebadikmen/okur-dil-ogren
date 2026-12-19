// Geliştirme için sahte API (docs/arayuz-plani.md §4 sözleşmesi). Sayfa ?mock=1 ile açılınca
// window.fetch'in /api/* çağrılarını tarayıcıda cevaplar. Sunucu gerekmez; durum bellektedir (yenileyince sıfırlanır).
//
// Seçenekler (adres çubuğu):
//   ?mock=1                 örnek veri (en, ölçülmüş, yarım hikâye var)
//   ?mock=bos               boş profil: başlangıç akışını sıfırdan dener
//   &hata=hikaye            ilk hikâye işi kontrol adımında hata verir (Tekrar dene çalışır)
//   &hata=olcum             ilk hikâye isteği 409 olcum_gerekli döner
//   &hata=model             sözlük ve cümle işleri model hatasıyla biter
//   &hata=modelyok          bitişte model_yok: anlam önerileri hazırlanamadı (mock/okuma.js)
//   &hata=banka             ilk banka işi hata verir
//   &hata=ozet              ilk genel özet isteği 500 verir (mock/genel.js)
//   &hata=temel             ilk temel kelimeler işi hata verir (mock/olcum.js)
//   &hata=metin             ilk "kendi metnim" hazırlama işi hata verir (mock/metin.js)
//   &oneri=1                merdivende 10. kartta "hic_bilmiyorum" önerisi
//   &hizli=1                işler 4 kat hızlı biter
//   &ankikapali=1           Anki kapalı (503 anki_yok, ozet.anki.durum = erisilemedi)
//   &ankiac=1               Anki kapalı başlar; `ac: true` ile gönderme işi başlayınca açılır (mock/cekirdek.js ankiAc)
//   &hikayeler=bos|cok      hikâye listesi boş ya da 27 eski hikâyeli (mock/genel.js)
//
// Ekran görüntüsü bayrakları (yalnız `mock` varken okunur; mock/bayrak.js `ekranBayragi`):
//   &tema=koyu|acik         temayı bu sayfa için zorlar, saklamaz (tema.js; bu bayrak mock'suz da çalışır)
//   &dokun=<kelime>         okuma ekranında o kelimenin (lemma ya da yazılış) kartını açar, ör. #/oku/<id> + &dokun=station
//   &cumle=<cumle_id>       okuma ekranında o cümlenin yardım panelini açar, ör. &cumle=p1s2
//   &aa=1                   okuma ekranında "Aa" okuma ayarı panelini açar
//   &ac=<lemma>             Kelimeler'de o satırı açık getirir, ör. #/kelimeler + &ac=lantern
//   &ekle=1                 Kelimeler'de "Kelime ekle" formunu açık getirir
//   &adim=<ad>              Ölçüm adımı: giris-ilk, kelime, kelime-ek, gramer, bekle, sonuc[-ilk], kaydedildi[-ilk], sifirdan, hata; Başlangıç: profil, onay (ekran/olcum.js, baslangic.js)
//   &temel=bitis|bos|bekle  Temel kelimeler bitiş / boş / bekleme durumu (ekran/temel.js)
//   &sohbet=konus|rol|yaziyor|bitti  Sohbet'te örnek yazışma kurar; adres #/sohbet/sohbet-ornek (mock/sohbet.js); `&dokun=<kelime>` kartı açar
//   &yoklama=dogru|yanlis   Bildiklerimi sına ve içe aktarma kontrolünde her cevabı doğru ya da yanlış sayar (mock/tekrar.js)
//   &hazir=<sn>             Hazırlanıyor: sabit numaralı iş (#/hazirlaniyor/is-0000000000aa), <sn> saniye geçmiş gibi donar (mock/hikaye.js)
//   &hazirdurum=iptal|hata|olcum   aynı iş iptal edilmiş / hata ile / "seviye ölçümü gerekli" hatasıyla bitmiş
//   &bitisveri=1            "The Last Train" okumasına baktığın kelimeler + anlamadığın cümleler ekler (mock/hikaye.js)
//   &seviyeoneri=B2         açık seviye önerisi (İlerleme, Bitiş; mock/genel.js)
//   &nasildi=tam|kolay|zor|gec  Bitiş: Nasıldı? adımını otomatik cevaplar (ekran/bitis.js)
//   &karar=ogren            Bitiş: kelime kararlarında ilk adaylar "Öğren" seçili gelir; &kaydet=1 onları kaydeder; &simdi=1 "Şimdi değil" durumu; &bitisonay=1 onay panelini açar; &anlamadim=1 "Anlamadığın yerler"i açar
//   &ac=gunluk              İlerleme: "Günlük tekrar" açık gelir (ekran/ilerleme.js)
//   &gramerhal=bir|cok      Gramer: bir kural ya da ilk 20 kural öğrenilmiş başlar (mock/gramer.js)
//   &asistan=hata           Sor: ilk cevap işi hata verir (mock/asistan.js)
//   &onay=1                 açılışta kabuğun onay panelini (kaydedilmemiş karar) örnek metinle gösterir
// Örnek: http://127.0.0.1:8781/?mock=1&hizli=1&tema=koyu&dokun=station#/oku/en-20261121-101530
//
// Yapı: bu dosya yalnız toplar ve fetch'i kurar. Çekirdek (bayraklar, durum S, iş yaratma) mock/cekirdek.js,
// örnek veri mock/veri.js, her alanın uçları mock/<alan>.js içinde (GET, POST, ADIMLAR).
"use strict";

import { ANKI_KAPALI, HATA, BOS, bekle, kopya, Hata, S, ADIM_TABLOSU, isGoster } from "./mock/cekirdek.js";
import "./mock/veri.js";
import * as genel from "./mock/genel.js";
import * as profil from "./mock/profil.js";
import * as olcum from "./mock/olcum.js";
import * as hikaye from "./mock/hikaye.js";
import * as okuma from "./mock/okuma.js";
import * as kelime from "./mock/kelime.js";
import * as anki from "./mock/anki.js";
import * as tekrar from "./mock/tekrar.js";
import * as metin from "./mock/metin.js";
import * as sohbet from "./mock/sohbet.js";
import * as gramer from "./mock/gramer.js";
import * as asistan from "./mock/asistan.js";

const ALANLAR = [genel, profil, olcum, hikaye, okuma, kelime, anki, tekrar, metin, sohbet, gramer, asistan];
const GET = {}, POST = {};
for (const a of ALANLAR) {
  for (const [tablo, kaynak] of [[GET, a.GET], [POST, a.POST]]) {
    for (const yol of Object.keys(kaynak)) {
      if (yol in tablo) throw new Error(`[mock] uç iki kez tanımlı: ${yol}`);
    }
    Object.assign(tablo, kaynak);
  }
  Object.assign(ADIM_TABLOSU, a.ADIMLAR);
}

// ---------------------------------------------------------------- yönlendirme
function yonlendir(yontem, url, g) {
  const yol = url.pathname, q = url.searchParams;
  const dil = g.dil || q.get("dil");
  if (yontem === "GET") {
    const fn = GET[yol];
    if (fn) return fn({ g, q, dil });
    const m = yol.match(/^\/api\/is\/(is-[0-9a-f]{12})$/);
    if (m) return [200, isGoster(m[1])];
    throw new Hata(404, "yok", "Uç bulunamadı.");
  }
  const fn = POST[yol];
  if (fn) return fn({ g, q, dil });
  const m = yol.match(/^\/api\/is\/(is-[0-9a-f]{12})\/iptal$/);
  if (m) { if (!S.isler[m[1]]) throw new Hata(404, "yok", "İş bulunamadı."); S.isler[m[1]].iptal = true; return [200, isGoster(m[1])]; }
  throw new Hata(404, "yok", "Uç bulunamadı.");
}

// ---------------------------------------------------------------- fetch
const gercekFetch = window.fetch.bind(window);
window.fetch = async (girdi, secenek = {}) => {
  const url = new URL(typeof girdi === "string" ? girdi : girdi.url, location.href);
  if (!url.pathname.startsWith("/api/")) return gercekFetch(girdi, secenek);
  const yontem = (secenek.method || "GET").toUpperCase();
  await bekle(90 + Math.random() * 160 + (url.searchParams.get("anki") === "1" ? 500 : 0));
  const yanit = (j, kod) => new Response(JSON.stringify(j), { status: kod, headers: { "Content-Type": "application/json" } });
  if (yontem === "POST" && !(secenek.headers && secenek.headers["X-Okur"] === "1")) return yanit({ hata: "İstek reddedildi.", kod: "yasak", ayrinti: null }, 403);
  try {
    const gov = secenek.body ? JSON.parse(secenek.body) : {};
    const [kod, j] = yonlendir(yontem, url, gov);
    return yanit(j, kod);
  } catch (e) {
    if (e instanceof Hata) return yanit({ hata: e.message, kod: e.kod, ayrinti: e.ayrinti }, e.durum);
    console.error("[mock]", e);
    return yanit({ hata: "Sahte API hatası: " + e.message, kod: "arac", ayrinti: null }, 500);
  }
};
window.__mock = { S, ozet: genel.ozet };
console.info("[mock] sahte API açık", { BOS, ANKI_KAPALI, HATA });
