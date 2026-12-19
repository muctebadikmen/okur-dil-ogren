---
name: okur-baslangic
description: Dil öğrenmeye başlarken ya da seviyeyi yeniden ölçerken kullan. Öğrenci "başlayalım", "İngilizce öğrenmek istiyorum", "Korece de ekle", "seviyemi ölç", "yeniden ölç", "kısa kontrol" ya da "ilgi alanlarımı değiştir" dediğinde çalışır. Dil seçimi, ilgi alanları, hedef, tempo ve uyarlanır kelime testiyle seviye belirler; sonuç yalnız onayla kaydedilir. Ayarları değiştirmek için de bu skill kullanılır.
---

# Başlangıç ve seviye

Amaç: bir dili profile eklemek, seviyeyi ölçmek, onayla kaydetmek ve ilk hikâyeye geçmek. Her adımda tek soru sor, kısa tut. Ölçümü sen yapma; `olc.py merdiven` ve `olc.py gramer` hesaplar. Çalışma klasörü yoksa önce `mkdir -p .cache`. Arayüzde aynı akış ekranlarla yürür (`okur-arayuz`); bu skill sohbet yoludur.

## 0. Durumu oku
`python3 tools/kayit.py profil` çalıştır.
- Dil zaten varsa ve öğrenci yeniden ölçüm istiyorsa doğrudan adım 4'e geç; sonunda eski ve yeni değeri yan yana göster.
- Profil boşsa adım 1'den başla.

## 1. Dil
"Hangi dili öğreniyorsun?" (en iyi desteklenen İngilizce; Korece ve diğerleri deneysel; kodlar: en, ko, es, de, fr, it, ru, ar, ja). Sonra:
`python3 tools/kayit.py dil-ekle --dil <kod>`
Birden çok dil olabilir; her kayıt dil anahtarlıdır. Aktif dili değiştirmek: `kayit.py ayarla --anahtar aktif_dil --deger <kod>`.

## 2. İlgi alanları, hedef, tempo (tek mesajda üç soru, cevapları sırayla kaydet)
- İlgi alanları (en az bir): yemek, seyahat, spor, psikoloji, bilim, tarih, teknoloji, sanat, polisiye, fantastik, doğa, iş. Serbest de olabilir.
  `kayit.py ayarla --anahtar ilgi_alanlari --deger "seyahat,psikoloji"`
- Hedef (bir birincil, en çok iki ikincil): gunluk_konusma, seyahat, is, akademik, dizi_film, kitap, genel.
  `kayit.py ayarla --anahtar hedef_birincil --deger dizi_film` (ikincil: `hedef_ikincil`)
- Tempo: Hafif (5 dk · haftada 3 gün) · Dengeli (10 dk · 4 gün, varsayılan) · Yoğun (20 dk · 5 gün).
  `kayit.py ayarla --anahtar tempo --deger dengeli` (değerler `hafif`, `dengeli`, `yogun`; "Yoğun" için `yogun`)
"Günde kaç yeni kelime" diye sorma; yeni kelime sayısı hikâye başınadır (varsayılan 3, ayarlardan `yeni_kelime_sayisi`) ve her hikâye isteğinde önizlenip onaylanır.

## 3. "Nereden başlıyoruz?"
Seçenekler: **Hiç bilmiyorum** · **Biraz biliyorum (≈3 dk, önerilen)**. "Sonra değiştirebilirsin." Başka bir yerden kelime listesi getirecekse `okur-kelime` içindeki içe aktarmayı öner.
- Hiç bilmiyorum → adım 6.
- Biraz biliyorum → adım 4.

## 4. Kelime testi (uyarlanır merdiven)
0. Başlamadan, sahte kelimeler için 8 aday uydur (dile benzeyen, gerçek olmayan) ve öğrenciye göstermeden ayrı bir Agent alt ajanına kör denetlet: yalnız kelime listesini ver, hangilerinin dilde gerçekten var olduğunu sor. Var diyenleri at; kalanlar `sahte: true` kartlarında kullanılır. Gerçek kelimeler için ek denetim yok.
1. `python3 tools/olc.py merdiven baslat --dil <kod>` → çıktı `rank` ve `sahte` verir.
2. Her kartta **tek kelime** göster, iki cevap: "Biliyorum / Bilmiyorum". Üçüncü cevap yok, anlam sorma, doğru/yanlış söyleme.
   - `sahte: false` → sıklık sırası yaklaşık `rank` olan gerçek, yaygın sözlük biçiminde bir kelime seç (özel ad, sayı, uluslararası ortak kelime seçme). Aynı kelimeyi tekrar sorma.
   - `sahte: true` → 0. adımda denetlenen sahte kelimelerden birini kullan (ör. EN "plinder"). Sahte olduğunu söyleme.
3. Cevabı yaz: `python3 tools/olc.py merdiven cevap --dil <kod> --kelime <kelime> --cevap evet|hayir`
4. Çıktıdaki `sonraki` ile devam et (merdiven sıklık sırasında en çok ≈ 12.000'e, yani C2 bandının sonuna çıkar; akıcı biri için sonuç tavanda çıkabilir, bu durumda sonrası hikâyedeki bakışlar ve kuyrukla belirlenir); `oneri` gelirse bir kez "Başlangıç yolundan başlamak ister misin?" diye sor. `bitti: true` olunca dur. Her `cevap` çıktısındaki `yeterli_mi` ≥20 gerçek kart demektir: `true` değilse test henüz kısa, devam et; `true` iken öğrenci "yeter" derse `olc.py merdiven bitir --dil <kod>`.
Kartları tek tek, kısa sor ("3/~25: **window**: Biliyorum / Bilmiyorum").

## 5. Gramer (kısa) ve sonuç
- Gramer kuralını model değil kod uygular: `olc.py gramer`. Dilin kural verisi varsa (A1-B2, ör. İngilizce) soru bankasını kendin yazma, veriden al: `python3 tools/olc.py gramer-banka --dil <kod> --seviyeler <A1,A2,B1,B2> [--adet 4] > .cache/gramer-banka-<kod>.json` (çıkış 1 `veri_yok` ise aşağıdaki gibi yaz). C1-C2 ve verisiz diller için soru bankasını yaz: kelime seviyesinden (A0 ise A1) C2'ye kadar her seviye için 4 çoktan seçmeli boşluk doldurma sorusu, standart yapılardan (EN için: A1 present simple/can/there is, A2 past simple/going to/karşılaştırma, B1 present perfect/first conditional/edilgen, B2 conditional 2-3/dolaylı anlatım, C1-C2 ters çevirme, karma koşul, ileri kip kullanımı). Biçim: `{"dil": "<kod>", "sorular": [{"seviye": "B1", "cumle": "... ___ ...", "secenekler": ["..","..",".."], "dogru": 0, "yapi": "..."}]}` (cümlede tek `___`, seçenekler farklı, `dogru` 0'dan; seçenek sırasını karıştır). Dosyayı `.cache/gramer-banka-<kod>.json` olarak yaz.
- Başlat: `python3 tools/olc.py gramer baslat --dil <kod> --banka .cache/gramer-banka-<kod>.json --seviye <kelime seviyesi>`. Her cevap: `olc.py gramer cevap --dil <kod> --soru <id> --secim <n>|bilmiyorum`. Sorular tek tek gelir (en çok 8); her soruda görünür "Bilmiyorum" şıkkı olsun, doğru/yanlış gösterme. `bitti: true` olunca `sonuc.gramer_seviyesi` gramer seviyesidir (kuralı kod uygular, sen yorumlama).
- Sonucu kendin yorumlama, yazmadan koddan göster: `python3 tools/kayit.py yerlestirme --dil <kod> --merdiven .cache/merdiven-<kod>.json --gramer <A1..C2> --onizleme` (kelime tahmini aralığı, kelime ve gramer seviyesi, okuma seviyesi; hiçbir şey yazmaz). "Kelime ≈ N (alt–üst), gramer seviyesi, okuma seviyesi (düşük olan)" diye aktar. Yeniden ölçümde eskiyle yan yana: "Yeni sonucu kaydet / Eskisi kalsın".
- Öğrenci onaylarsa:
  `python3 tools/kayit.py yerlestirme --dil <kod> --merdiven .cache/merdiven-<kod>.json --gramer <A1..C2> --onay`
  Onaylamazsa hiçbir şey yazma.
- Sonra: "İlk hikâyeni yazayım mı?" Evet → `okur-hikaye` (varsayılan ayarlar: Tek hikâye, Kısa, Rahat).

## 6. Hiç bilmiyorum (başlangıç yolu, sadeleştirilmiş)
Ayrı başlangıç dersleri yok; yerine:
1. Öğrenci onaylarsa: `kayit.py yerlestirme --dil <kod> --hic-bilmiyorum --onay` (seviye A0, aşama başlangıç).
2. 30 temel kelimeyi 3'erli gruplarla tanıt: kelime, Türkçe anlam, çok kısa örnek cümle ve Türkçesi. Dilin sabit listesi varsa (`tools/temel/<kod>.json`) yalnız onu sırasıyla kullan, kendin kelime seçme; yoksa dilin en sık kelimelerinden 30 tane seç. Her grubun sonunda "Bu üçünü öğrenmeye başlayalım mı?" sor. Evet derse `okur-kelime` "Öğrenmeye başla" adımıyla (kaynak `baslangic`, cümle = verdiğin örnek) ekle.
3. Ders başarısı kelime durumunu değiştirmez. Eklenen kelimeler Anki'ye gönderilmeyi bekler; öğrenci isterse `okur-anki` ile gönderilir, kartlar Anki'de tekrar edildikçe bilinen sayılır.
4. Birkaç gün sonra "Biraz biliyorum" testine geçmeyi öner.

## 7. Ayarları değiştirme ("daha uzun metin", "haftada 5 gün", "sesi kapat")
Tek komut: `python3 tools/kayit.py ayarla --anahtar <anahtar> --deger <değer> [--dil <kod>]`. Değerini bilmediğin ayarı tahmin etme; tabloya bak.

| Anahtar | Değer | Not |
|---|---|---|
| `aktif_dil` | dil kodu | profilde olmalı |
| `tempo` | `hafif`, `dengeli`, `yogun` | haftalık hedef günü de ayarlar |
| `haftalik_hedef_gun` | 1-7 | |
| `ilgi_alanlari` | virgüllü liste | |
| `hedef_birincil`, `hedef_ikincil` | hedef adı (ikincil en çok 2, virgüllü) | |
| `aciklama_dili` | dil | |
| `anki_otomatik` | `evet`, `hayir` | `evet`: "Öğrenmeye başla" sonrası kartlar kendiliğinden Anki'ye gider |
| `motor` | `otomatik`, `claude`, `codex` | Uygulamanın dil motoru olan yapay zeka aracı; `otomatik`: Claude Code varsa o, yoksa Codex. `OKUR_MOTOR` ortam değişkeni bunun üstündedir |
| `zorluk` | `rahat`, `orta`, `destekli`, `zorlayici` | `--dil` gerekir |
| `uzunluk` | `kisa`, `orta`, `uzun` | `--dil` gerekir |
| `yeni_kelime_sayisi` | `0`-`8` | hikâye başına yeni kelime; varsayılan 3; `--dil` gerekir |
| `yeni_kelime_kaynagi` | `havuz`, `yapay` | `havuz`: Öğreneceklerinden, `yapay`: seviyene göre yapay zekâ seçer; varsayılan `havuz`; `--dil` gerekir |
| `ses_acik` | `evet`, `hayir` | kart sesi; `--dil` gerekir |
| `ses`, `ses_hizi` | ses adı, ör. `-10%` | `--dil` gerekir |
| `deste` | `Okur::` ile başlayan ad | `--dil` gerekir |
| `asama` | `baslangic`, `okur` | `--dil` gerekir |

Değiştirdikten sonra tek satırla söyle: "Tempo: Dengeli → Yoğun."

## Kurallar
- Onaysız seviye ve tahmin yazılmaz. Test sonucunu kutlama, "harika" deme; olgusal söyle.
- "812 kelime biliyorsun" deme; "≈ 810 kelime (730–890)" de.
