---
name: okur-okuma
description: Bir hikâyeyi okurken ve okumayı bitirirken kullan. Öğrenci "bu kelimeleri bilmiyorum: ...", "bilmiyorum: x, y", "bu ne demek", "bu cümleyi çevir", "daha sade anlat", "cümleyi çözümle", "anlamadım", "bitirdim", "okudum" ya da "nasıldı sorusuna cevap" verdiğinde çalışır. Bilinmeyen kelimelere bağlamdaki anlamı verir, bakışları kaydeder, okuma sonunda özet, "Nasıldı?", kelime kaydetme ve isteğe bağlı çalışmaları sunar.
---

# Okuma ve okuma sonu

Okunan hikâye: öğrenci başka bir id söylemedikçe `kayit.py ozet --dil <dil> --anki-yok --json` içindeki `hikayeler.yarim`. Metni `veri/<dil>/hikayeler/<id>.json` içinden oku. Okumak, bakmak ve bitirmek hiçbir kartı ilerletmez; Anki'ye not yazma.

## A. Bilinmeyen kelimeler ("bilmiyorum: station, ran")
1. Her kelime için metindeki cümleyi bul (`goster --idli` ile cümle id'lerini görebilirsin). Lemmayı belirle (`ran` → `run`).
2. Kısa bir kelime kartı ver, her kelime bir satır:
   **ran** (run, fiil) · **bu cümlede:** koştu · başka anlamları: yönetmek, çalışmak (kısa, katlı gibi tek satır) · gerekiyorsa tek cümlelik not (Türkçe yanlış arkadaş, telaffuz tuzağı).
   Bağlamdaki anlam önce. Özel ad ise yalnız "özel ad". Bilmediğin bir kelimede anlam uydurma; "emin değilim" de.
3. Hepsini tek komutla kaydet (bakış kanıtı, durum değiştirmez):
   ```bash
   echo '[{"olay":"bakildi","lemma":"run","yuzey":"ran","cumle":"<tam cümle>","kaynak":"hikaye","kaynak_id":"<id>"}]' | python3 tools/kayit.py kelime --dil <dil> --json -
   ```
4. Çıktıda `onceki_bakis` ≥1 ve `kayitli_mi: false` olan kelimeye tek satır ekle: "Bu kelimeye 2. kez bakıyorsun · Deftere eklemek ister misin?" Otomatik ekleme yok.
5. Öğrenci o an "öğren / biliyorum / sonra" derse `okur-kelime` adımlarını uygula. Demezse okuma sonuna bırak.

## B. Cümle yardımı
Öğrenci bir cümleyi yapıştırır ya da "p2s3" der:
- **"çevir"** → önce ipucu: cümledeki büyük olasılıkla bilinmeyen kelimelerin bu cümledeki Türkçe anlamları. "Tam çeviri ister misin?" Tam çeviri: anlamı çevir, kelime kelime değil, tek doğal Türkçe cümle (≤400 karakter).
- **"daha sade anlat"** → aynı anlamı daha yaygın kelimelerle, hedef dilde tek cümle.
- **"çözümle"** → cümleyi ardışık parçalara böl; her parçanın rolü (özne, fiil, nesne, tümleç, zarf, bağlaç, ek/edat, ya da hiçbiri uymuyorsa "diğer") ve Türkçesi; bir satır "Türkçe sırası"; ≤160 karakter not. Gramer kuralına ad verme ya da kural uydurma; yalnız bu cümlede olanı göster.
- **"anlamadım"** → cümle id'sini oturum boyunca aklında tut (okuma sonunda `--anlamadim` ile yazılır). Hemen açıklama isterse açıkla; istemezse sonra.
Bu yardımlar kayıt yazmaz (kelime anlamına bakılırsa A3'teki gibi `bakildi` yaz).

## C. Okuma sonu ("bitirdim")
1. Önce tek soru: "Nasıldı? Kolaydı · Tam kıvamında · Zordu (geçebilirsin)". Varsa son bilinmeyenleri de bu mesajda sor.
2. Kaydet (kod: bakılanları toplar, kelime tahminini günceller, bu hikâyenin yeni kelimelerini `bitis_listesi` olarak **yalnız listeler**; hiçbir kelime olayı yazmaz, hiçbir kart açmaz, Anki'ye yazmaz):
   `python3 tools/kayit.py okuma-bitir --dil <dil> --hikaye <id> [--nasildi kolay|tam|zor] [--anlamadim p2s3,p4s1]`
   Çıkış 3: Anki kapalı, yalnız bugünkü tekrar sayısı gösterilemez; kayıt yazıldı, bir satırla söyle.
3. Özet göster, yalnız gerçek olanlar, kısa:
   - "≈ N dk · baktığın kelime: N · anlamadığın yer: N" (`sure_dk` null ise süreyi yazma).
   - Zorluk kendiliğinden değişmez; "Nasıldı?" yalnız kayıt tutar. Çıktıda `zorluk_onerisi` varsa (aynı cevap üst üste iki kez) `metin`'ini aynen sor ("Zorluğu artıralım mı?"). Evet derse `python3 tools/kayit.py ayarla --dil <dil> --anahtar zorluk --deger <zorluk_onerisi.sonra>`; hayır derse ya da cevap vermezse hiçbir şey yapma, tekrar sorma.
   - `kelime_tabani` değiştiyse tek satır: "Kelime tahminin güncellendi: ≈ N." (kutlama yok).
   - `seviye_onerisi` varsa: "Okuduklarına göre kelime seviyen <X> olabilir. Bir hikâyeyle denemek ister misin?" Evet → `okur-hikaye` `--seviye <X>` (seviye henüz değişmez); o "dene" hikâyesini okuyup bitirdikten sonra ayrıca sor: "Bu seviye uygun mu? Seviyeni X yapayım mı?" Öğrenci "seviyemi X yap" derse `kayit.py seviye --dil <dil> --olay onay --seviye <X> --beceri kelime`, "şimdilik kalsın" derse `--olay ret`.
   - "Bugün tekrar: N · yarın M" (`tekrar`).
4. Kelime kararları: **tek liste** "Bu hikâyenin yeni kelimeleri" (çıktıdaki `bitis_listesi`; ayrı hedef ve bakılan listesi yok). Her satır `{lemma, kaynak: hedef|bakildi|yeni, yuzey, cumle, anlam}`; sıra hedef, bakıldı, yeni.
   - Tek mesajda göster, her satırda kelime, bu cümledeki anlamı ve kaynağı: "**platform** (peron) · hikâyenin hedefi", "**whistle** (düdük) · baktığın", "**rope** (halat) · ilk kez gördüğün". `anlam` null ise (yeni kelimelerde sık) bağlam cümlesine (`cumle`) bakarak kısa Türkçe anlam ver, emin değilsen "emin değilim" de ve öğrenciye sor; uydurma anlamla kayıt yazma. `kesilen` > 0 ise tek satır ekle: "N kelime daha var, listeye sığmadı."
   - Varsayılan **hepsi "öğren"**: "Hepsini öğrenmeye alayım mı? Bildiklerini söyle ('biliyorum: x, y'), bırakmak istediklerin için 'sonra: z' de." Öğrencinin cevabı gelmeden hiçbir olay yazma; öğrenci cevap vermeden başka konuya geçerse tekrar sorma ve hiçbir şey yazma.
   - Cevaptan sonra olayları tek komutla yaz (`okur-kelime` biçimiyle): söylenmeyenler **Öğrenmeye başla** (`ogren`, `anlam`, `cumle`, `yuzey` satırdan, `kaynak: "bitis"`, `kaynak_id`: hikâye id) · "biliyorum: x" → `biliyorum` · "sonra: z" → `sonra` (anlam ve cümleyle; Öğrenecekler'de kalır ve sonraki hikâyelere girer, düşürülmez) · "hiçbiri" → hiçbir şey yazma.
   - Anki'ye gönderim yalnız öğrenci isterse ya da `anki_otomatik` açıksa (`kayit.py profil`): o zaman `anki.py gonder --dil <dil>`; değilse yeni kartlar "Anki'ye gönderilmedi" kalır, bunu tek satırla söyle ve "Gönderilmeyenleri Anki'ye gönder" diyebileceğini ekle (`okur-anki`).
5. İsteğe bağlı, tek satırda öner, kendiliğinden başlatma:
   - **Anlamadığın yerler (N)**: her işaret için alıntı, zorluk türü (Kelime · Gramer · Fiil çekimi/zaman · Deyim/kalıp · Bağlam/kültür), öğrencinin seviyesinde 1-3 cümle Türkçe açıklama, cümlenin Türkçesi, en çok 2 "Deftere ekle" önerisi.
   - **Kendini dene**: 1 özet sorusu + en çok 3 boşluk doldurma (istenirse "ilk harf" ipucu); yalnız doğru/yanlış ve doğru cevap; toplam puan yok, kayıt yok.
   - **Bu metnin kelimelerini çalış**: en çok 12 kelime (hedefler + bakılanlar); kelimeyi göster, öğrenci hatırlarsa devam, hatırlamazsa anlamı ver ve bir kez daha sor; kayıt yok, Anki'ye dokunma.
   - **Sıradaki metin** / **Sonraki bölüm** (seri) / **Sonraki parça** (kendi metni) → `okur-hikaye` ya da `okur-metin`. Kararlı hikâyede önce seçimi sor.

## Kurallar
- Kelimeleri hikâyede işaretleme, okurken soru sorma, test dayatma.
- Sayıları yalnız araç çıktısından ver; "harika", "süper" gibi övgü ve seri dili yok.
