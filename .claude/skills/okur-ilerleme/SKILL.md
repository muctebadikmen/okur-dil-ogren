---
name: okur-ilerleme
description: İlerlemeyi, seviyeyi ve sıradaki adımı göstermek için kullan. Öğrenci "ilerlemem nasıl", "ne durumdayım", "bu hafta ne yaptım", "kaç kelime biliyorum", "seviyem ne", "ne yapayım", "bugün ne çalışayım", "okuduğum hikayeler" ya da "nasıl hesaplanıyor" dediğinde çalışır. Sayıları kayıtlardan ve Anki'den kod hesaplar; tahminler ≈ ve aralıkla verilir.
---

# İlerleme

Bütün sayılar tek komuttan gelir; kendin hesaplama, yuvarlama dışında değiştirme.

## 1. Özet
`python3 tools/kayit.py ozet --dil <dil>` (birden çok dil varsa aktif dil; "hepsi" derse her dil için ayrı). Ayrıntı için `--json`.
Şu sırayla, kısa göster:
1. **Bu hafta** (ilk haftaysa "İlk haftan"): aktif gün / hedef gün · biten metin · okuma ≈ dk · tekrar ≈ dk · tekrar edilen kart.
2. **Seviye ve tahmin**: "Okuma seviyesi A2 · Kelime ≈ 1.510 (1.130–1.890)". Tahmin yoksa "henüz tahmin yok".
3. **Kelimeler**: Yeni · Öğreniyor · Tanıdık · Kalıcı · Zayıflayan · Biliyorsun · Öğreneceklerde. Anki kapalıysa: "Anki kapalı olduğu için kart aşamaları görünmüyor."
4. **Bugün tekrar**: N · yarın M.
5. **Sıradaki** (en çok 3, `siradaki` listesinden, kod sırasıyla).
Kelime güçlüğü ("en iyi bildiklerim", "en çok zorlandıklarım") istenirse `python3 tools/anki.py analiz --dil <dil>` (salt okunur, Anki gerekir; ayrıntı `okur-tekrar`) ve ilk 3-5 kelimeyi göster. Okuma geçmişi istenirse `ozet --json` → `okuma_gecmisi` (başlık, tarih, kapsama, Nasıldı).

## 2. "Nasıl hesaplanıyor?"
Düz Türkçeyle, terim kullanmadan:
- Kelime tahmini: seviye testinden gelen başlangıç değeri ("ölçümden N"), okudukça baktığın kelime sayısına göre (her metinde en çok %10) güncellenir; üstüne "bildiğini söylediğin" ve 21 günden uzun aralıklı (kalıcı) kartlar eklenir, testte bilmediğin yaygın kelimeler düşülür. Açıklama satırı `kelime_tahmini.aciklama`. "Taban" kelimesini öğrenciye söyleme; "ölçümden gelen değer" de. Dakikaları tam sayı ya da ondalık virgülle ver (≈ 1,5 dk).
- Kapsama: bir metindeki kelimelerin bildiğin sayılan payı; bildiğin = bildiğini söylediklerin, Anki'de tekrar etmeye başladıkların ve tahminin içinde kalan yaygın kelimeler; o metnin yeni kelimeleri her zaman bilinmeyen.
- Aşamalar Anki'deki kartın aralığından: Öğreniyor <3 gün, Tanıdık <21 gün, Kalıcı ≥21 gün; Zayıflayan = vadesi geçmiş ve hatırlama olasılığı düşük.
- Aktif gün: bitmiş bir metin ya da en az 5 dk okuma + tekrar.

## 3. Seviye önerisi
`acik_seviye_onerisi` doluysa: "Okuduklarına göre <X> seviyesini bir hikâyeyle denemek ister misin?" Üç ayrı yol var, birini diğerinin yerine sayma:
- **"dene"** → `okur-hikaye --seviye <X>`; seviye değişmez, yalnız o hikâye denenir. Hikâyeyi okuyup bitirince (`okur-okuma`) ayrı bir soru gelir: "Bu seviye uygun mu? Seviyeni X yapayım mı?"
- **"seviyemi X yap"** → `kayit.py seviye --dil <dil> --olay onay --seviye <X> --beceri kelime`
- **"şimdilik kalsın"** → `kayit.py seviye --dil <dil> --olay ret --seviye <X> --beceri kelime`
Seviye yalnız öğrenci açıkça "seviyemi X yap" ya da onay cümlesi söyleyince değişir; tek bir "evet" hem denemeye hem onaya yetmez. Okuma seviyesi kelime ve gramer seviyesinin düşüğüdür.

## 4. "Ne yapayım?"
`siradaki` listesini, Öğrencinin verdiği dakikaya (yoksa tempo: hafif 5 · dengeli 10 · yoğun 20 dk) göre en çok 3 öğe olarak söyle; her öğe tek bir eyleme bağlansın ("Yarım kalan metni bitir", "Anki'de 14 kart · ≈ 2 dk", "Yeni hikâye"). Kendi önceliğini uydurma.

## Kurallar
- "1.510 kelime biliyorsun" deme; "≈ 1.510" de. Kazanç gibi "X → Y" yazma. Kutlama, rozet, rekor yok.
- Sayı yoksa uydurma: "henüz yok".
