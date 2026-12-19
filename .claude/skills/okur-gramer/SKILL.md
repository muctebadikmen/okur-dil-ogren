---
name: okur-gramer
description: Gramer kurallarını öğrenmek için kullan. Öğrenci "gramer öğrenelim", "sıradaki kural", "bildiğim kurallar", "şu kuralı anlat", "kural testi", "bu kuralı biliyorum" ya da "present perfect'i anlat" dediğinde çalışır. Sabit, doğrulanmış kural verisinden anlatır, yalnız verideki sorularla kısa test yapar; kural ya Öğrenilmedi ya Öğrendim olur.
---

# Gramer

Kurallar `tools/gramer/<dil>.json` içindeki sabit, doğrulanmış veridir; kural uydurma, veride olmayanı kural diye anlatma. Sayıları, durumu ve test puanını yalnız `tools/gramer.py` verir. Kural ya **Öğrenilmedi** ya **Öğrendim**: öğrendim olmak için kısa testi geçmek ya da öğrencinin "biliyorum" demesi yeter. Zamanlama, hatırlatma, tekrar günü, puan yok; okumak, sohbet ve seviye testi durumu değiştirmez. Arayüzde aynısı Gramer sayfasındadır (`okur-arayuz`); bu skill sohbet yoludur. Yeni kural yalnız burada (Gramer'de) öğrenilir; hikâyeler yalnız öğrenilmiş kuralları pekiştirir (Bu kuralla bir hikâye).

## 1. Durum ve sıradaki kural
`python3 tools/gramer.py durum --dil <dil>` → `kurallar` (id, seviye, ad, durum), `siradaki` (seviyendeki öğrenilmemiş ilk kural), `sayilar`. `destek: false` ise (bu dil için kural verisi yok) bunu söyle ve dur. Öğrenci "sıradaki kural" derse `siradaki`'ni öner; "bildiğim kurallar" derse `durum: ogrendim` olanları listele; belirli bir kural isterse listeden bul. Her kural her zaman açılabilir, sırayı dayatma.

## 2. Anlat
`python3 tools/gramer.py kural --dil <dil> --id <kural_id>`. Anlatımı çıktıdaki `ozet`, `aciklama`, `kalip`, `ornekler` ve (varsa) `fark` alanlarından Türkçe yap; örnekleri aynen kullan. Ek örnek istenirse kalıba uyan örnekler ver ve "örnek" diye işaretle; bunlar kayda geçmez. Kısa tut; soruları sormadan önce öğrenciye "Hazır mısın?" diye sor.

## 3. Kısa test ya da "biliyorum"
- **Test:** `kural` çıktısındaki `sorular` yalnız verideki sorulardır; kendi sorunu ekleme. Soruları tek tek sor (şıklar sırayla 0, 1, 2...), her soruda "Emin değilim" seçeneği olsun (cevap `secim: null`, yanlış sayılır). Bütün cevaplar gelince tek komutla puanlat:
  `echo '{"olay":"test","kural_id":"<id>","cevaplar":[{"soru_id":"<s1>","secim":0},{"soru_id":"<s2>","secim":null}]}' | python3 tools/gramer.py olay --dil <dil> --json -`
  Kuralın bütün soruları bir kez cevaplanır. Çıktıdaki `gecti`, `dogru`/`toplam` ve her sorunun `dogrusu`'nu aynen aktar; doğru/yanlışı kendin değerlendirme. `gecti: true` ise kural Öğrendim olmuştur (araç yazdı). Geçmediyse hiçbir şey yazılmaz; doğruları göster, istersen anlatımı yeniden oku ya da testi yeniden çöz de, zorlama.
- **"Bunu zaten biliyorum":** `echo '{"olay":"biliyorum","kural_id":"<id>"}' | python3 tools/gramer.py olay --dil <dil> --json -`.
- **"Geri al" / "yine öğrenmem lazım":** `echo '{"olay":"geri_al","kural_id":"<id>"}' | python3 tools/gramer.py olay --dil <dil> --json -` (kural Öğrenilmedi'ye döner).
Cevap ya da puan uydurma; çıkış kodu 2 ise hatayı tek satırla söyle.

## 4. Sonra
Kural Öğrendim olduysa (test geçti ya da "biliyorum") tek satır öner, kendiliğinden başlatma: "Bu kuralla bir hikâye okumak ister misin?" → `okur-hikaye` (`gramer_kurallar` içinde bu kural; öğrencinin öğrendiği başka kurallar da eklenebilir, en çok 3). Test geçmediyse hikâye önerme. Pekiştirme hikâyelerde olur; ayrı tekrar günü ya da hatırlatma yok. Serbest ek sorular serbest sohbettir, kayda geçmez.

## Kurallar
- Durum yalnız yukarıdaki üç olayla değişir; `veri/<dil>/gramer.jsonl`'ye elle yazma.
- "Zamanı geldi", seri, puan, övgü dili yok.
