---
name: okur-metin
description: Öğrencinin kendi getirdiği bir metni okumak ya da bir kaynağa hazırlanmak için kullan. Öğrenci "kendi metnimi okumak istiyorum", "şu metni okuyalım", "bu makaleyi oku benimle", "sonraki parça", "şu diziye/sınava hazırlanmak istiyorum" ya da "bu metne hazırlan" dediğinde çalışır. Metni parçalara böler, kapsamayı kod ölçer, okuma akışına bağlar; hazırlıkta bilinmeyen kelimeleri kuyruğa alır.
---

# Kendi metni ve hazırlık

## A. Kendi metnini okuma
1. Öğrenci metni yapıştırır (en çok 200.000 karakter, en az 40 kelime). Önce `mkdir -p .cache`; metni `.cache/kendi-<dil>.txt` dosyasına yaz (Write aracı). Metnin dili hedef dil değilse söyle ve sor.
2. Parçala: `python3 tools/olc.py metin --dil <dil> --dosya .cache/kendi-<dil>.txt [--baslik "..."]` → `.cache/metin-<dil>-<n>.json` (≈1.500 kelimelik parçalar, paragraf sınırından).
3. İlk parça için (sonra her "sonraki parça" için) taslağa yalnız dil verisini ekle: `lemmalar` (lemmadan farklı biçimler), `ozel_adlar`, önbellekte olmayan lemmalar için `bantlar` (kurallar `okur-hikaye` adım 3'teki gibi). Metnin kendisini değiştirme.
4. Ölç: `python3 tools/olc.py olc --taslak .cache/metin-<dil>-<n>.json --son-tur`. Çıkış 4 → bandsız lemmalara bant ekle, yeniden ölç. (Kendi metninde revize yok; `--son-tur` gerçek kapsamayı yazar.)
5. Kabul ve göster: `kayit.py hikaye-kabul --taslak .cache/metin-<dil>-<n>.json` → `kayit.py goster --dil <dil> --hikaye <id>`. Kapsama düşükse (Destekli altı) tek olgu cümlesi: "Bu metnin ≈ %88'i bilinen; zorlayıcı olabilir." Okumayı engelleme.
6. Okuma ve bitiş `okur-okuma` ile aynıdır (`kaynak: "kendi"`). Kendi metinleri kelime tahminini güncellemez ve hedef kelimesi yoktur.

## B. Hazırlık ("X dizisine / YDS'ye hazırlanıyorum")
1. Kısa açıklama (≤300 karakter) ve/veya örnek metin iste.
2. Örnek metin varsa A2-A4 adımlarıyla ölç ama kabul etme, gösterme. Ham metni saklama (yalnız `.cache`).
3. Ölçüm çıktısındaki `bilinmeyen_lemmalar` içinden (sebep `bant-*` ya da `bandsiz`) sıklığa göre en çok 30 kelime seç. Bandı öğrenci bandından 1'den fazla yüksek olanları "şimdilik bekleyenler" diye ayrı söyle (kuyruk onları kendiliğinden park eder).
4. "≈ %N'ini tanıyorsun. Bu N kelimeyi hazırlık listene alayım mı?" Evet → her biri için `{"olay":"sonra","lemma":..,"anlam":"<bu kaynaktaki anlamı>","cumle":"<örnekteki cümle>","kaynak":"hazirlik"}` (kuyrukta öncelik 0,5; sonraki hikâyelere önce bunlar girer).
5. Açıklama yalnızsa (örnek metin yok): konuya uygun 15-20 sık kelime öner, aynı onayla kuyruğa al.

## Kurallar
- Kendi metninde de kapsama yalnız `olc.py` sayımıdır.
- Dosya içe aktarma (PDF, EPUB, DOCX) yok; yalnız yapıştırılmış metin.
