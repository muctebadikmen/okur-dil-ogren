---
name: okur-kelime
description: Bir kelimeyi deftere eklemek, durumunu değiştirmek ya da kelime listelerini yönetmek için kullan. Öğrenci "bu kelimeyi öğrenmek istiyorum", "öğren: x", "bunu zaten biliyorum", "biliyorum: x", "sonra öğren", "öğreneceklerime ekle", "öğreneceklerim neler", "kuyruktan çıkar", "geri al", "kelimelerim", "bu kelimenin durumu ne" ya da "kelime listemi içe aktar" dediğinde çalışır. Okur'un "Deftere ekle" üç cevabını (Öğrenmeye başla, Zaten biliyorum, Sonra öğren) uygular.
---

# Kelime kaydetme ("Deftere ekle")

Her kelime için tek kontrol, üç cevap. Anlam kaydetme anında çözülür: bağlamdaki Türkçe anlam olmadan kart açılmaz. Bağlam cümlesi kelimenin gerçekten geçtiği cümledir; yoksa boş bırak, asla uydurma.

## 1. Üç cevap
Olayları bir JSON listesiyle tek komutta yaz:
```bash
echo '<liste>' | python3 tools/kayit.py kelime --dil <dil> --json -
```
- **Öğrenmeye başla** → `{"olay":"ogren","lemma":"run","anlam":"koşmak","cumle":"<gerçek cümle>","yuzey":"ran","kaynak":"hikaye","kaynak_id":"<hikaye id>"}`
  Ardından Anki'ye gönderim ayara bağlı: önce `python3 tools/kayit.py profil` ile `anki_otomatik` değerine bak. Açıksa (`true`) hemen `python3 tools/anki.py gonder --dil <dil>` çalıştır (kart aynı gün tekrar kuyruğuna girer). Kapalıysa ya da değer yoksa **gönderme**; kelime "Anki'ye gönderilmedi" durumunda bekler. Öğrenci açıkça "Anki'ye de ekle" / "gönder" / "Gönderilmeyenleri Anki'ye gönder" derse ayardan bağımsız gönder (`okur-anki`).
  - Çıktıda `ayni_lemma_baska_anlam` doluysa ve anlamlar aslında aynıysa söyle: "Bu kelimenin '<anlam>' anlamıyla kartı zaten var." Farklı anlamsa yeni kart doğrudur.
  - Kart sesli eklenir (kelime + cümle). Sonuçta `ses` "yok (...)" diyorsa kart sessiz eklenmiştir; tek satırla söyle, akışı durdurma.
  - `durum: zaten_var` → yeni kart açılmadı, mevcut karta bağlandı. Çıkış 3 → "Anki'ye ulaşamadım (Anki kapalı olabilir ya da AnkiConnect kurulu değil); kelime kaydedildi, Anki hazır olunca gönderirim." Bu oturumda sonraki komutlara `--anki-yok` ekle.
- **Zaten biliyorum** → `{"olay":"biliyorum","lemma":"run","kaynak":"kullanici"}`. Kart açılmaz. Kelimenin kartı varsa Anki'de kalır; istersen Anki'de askıya alabileceğini söyle (araç kartlara dokunmaz).
- **Sonra öğren** → `{"olay":"sonra","lemma":"run","anlam":"koşmak","cumle":"<varsa>","kaynak":"manuel"}`. Öğrenecekler'e girer; sonraki hikâyelere hedef olarak örülür, hiç düşürülmez.
Kaynak değerleri: hikaye, kendi, sohbet, kullanici, ice_aktarma, baslangic, bitis (okuma sonunda `bitis_listesi`nden seçilen kelime; hiçbir kelime kendiliğinden kart olmaz, önce öğrenciye sorulur) (kuyrukta öncelik için: manuel, hazirlik, seri, hedef).

Sonra tek satır onay: "Deftere eklendi: run (Öğrenmeye başla) · Geri al".

## 2. Geri al ve düzeltmeler
- "Geri al" → `python3 tools/kayit.py geri-al --dil <dil>` (son kelime olayını iptal eder, kayıt silinmez).
  - Kart henüz Anki'ye gönderilmediyse geri alma tamdır.
  - "Öğrenmeye başla" Anki'ye **gönderildiyse** (`uyari` doludur): kayıt geri alınır ama araç kartı silmez; kart Anki'de kalır ve kelime "Yeni" görünmeye devam eder. Öğrenciye açıkça söyle: "Kaydı geri aldım, ama kart Anki'ye gitmişti; ben kart silemiyorum. İstersen Anki'de kartı silebilir ya da askıya alabilirsin." Kartın Anki'den silindiğini ima etme.
- "Kuyruktan çıkar: x" → `{"olay":"kuyruktan_cik","lemma":"x"}`.
- "Aslında bilmiyormuşum: x" → `{"olay":"yeniden_ogren","lemma":"x"}`, sonra Öğrenmeye başla ya da Sonra öğren sor.

## 3. Görüntüleme
- "Öğreneceklerim" → `python3 tools/kayit.py kuyruk --dil <dil>`: sırayla kelime + anlam; `simdilik_bekleyenler` (bandı şu an çok uzak, bant yükselince açılır) ayrı satırda.
- "Kelimelerim" / "x'in durumu" → `python3 tools/kayit.py durumlar --dil <dil> [--lemma x] [--durum ogreneceklerde]`. Durum adlarını şöyle göster: yeni → Yeni · ogreniyor → Öğreniyor · tanidik → Tanıdık · kalici → Kalıcı · zayiflayan → Zayıflayan · biliyorsun → Biliyorsun · ogreneceklerde → Öğreneceklerde · karta_bekliyor → Yeni (Anki'ye gönderilmedi) · askida → Askıda. Anki kapalıysa aşamalar son Anki okumasından gelir: yanıtta `anki_anlik` varsa tarihini söyle ("son Anki okumasına göre"); yoksa aşamalar görünmez, bunu söyle.

- "Gönderilmeyenleri Anki'ye gönder" → `okur-anki` akışı: `python3 tools/anki.py gonder --dil <dil>` (Anki'ye gönderilmemiş "Öğrenmeye başla" kelimelerini kart yapar; kelime kaydı değişmez).

## 4. Kelime listesi içe aktarma
Öğrenci bir liste yapıştırır ya da dosya verir (.csv, .txt, .srt; en çok 1.000 satır).
1. Satırları oku; sütunları tanı (kelime, anlam, varsa aralık/durum; Anki `#separator:` satırını tanı). .srt ise yalnız altyazı metnindeki benzersiz lemmaları sıklık sırasıyla çıkar.
2. Hedefi sor: **Öğreneceklerime ekle** (varsayılan) · **Hemen öğrenmeye başla** · **Bunları zaten biliyorum**. Satırında aralığı ≥21 gün ya da durumu known/learned/mature/bilinen olan satırları "bilinen adayı" diye ayrıca göster.
3. Zamanlamaları asla kopyalama. Anlamı olmayan satırda Öğrenmeye başla için anlam sor ya da bağlamsız, en yaygın anlamı öner ve onay al.
4. Yaz: kaynak `ice_aktarma` (`sonra` / `ogren` / `biliyorum`). Bilinen içe aktarmada önce rastgele 15 kelimelik bir kontrol yap (her biri için "anlamı ne?" ya da 4 şıklı); sonucu söyle ("15'te 13 doğru"), yanlış bilinenleri `biliyorum` yerine `sonra` yaz.
5. `ogren` yazıldıysa ve `anki_otomatik` açıksa (ya da öğrenci gönderilmesini istediyse) `anki.py gonder --dil <dil>`; değilse "Anki'ye gönderilmedi" olarak kalır. Rapor: kaç kelime kuyruğa, kaç kart, kaç zaten vardı, kaçı atlandı.

## Kurallar
- Kart, takvim ve tekrar geçmişi Anki'nindir; burada SRS hesaplanmaz, kart cevaplanmaz, silinmez.
- Görmek ya da bakmak "biliyor" yazmaz; yalnız öğrencinin açık cevabı yazar.
