---
name: okur-anki
description: Kelimeleri Anki'ye kart olarak göndermek ya da Anki bağlantısını kontrol etmek için kullan. Öğrenci "kelimelerimi Anki'ye ekle", "Anki'ye gönder", "kartları oluştur", "bekleyen kartlar", "Anki bağlı mı" ya da "Anki açılmıyor" dediğinde çalışır. Karta bekleyen kelimeleri gönderir, bakılmış ama kaydedilmemiş kelimeleri karta çevirmeyi önerir; duplicate oluşturmaz.
---

# Anki'ye gönderme

Anki kartların, takvimin ve tekrar geçmişinin tek sahibidir. `tools/anki.py` yalnız `Okur::<Dil>` ve `OKUR-TEST` destelerine, yalnız kart ekleyerek yazar; `sync` (AnkiWeb) çağırmaz, kart silmez, cevaplamaz, deste ayarına dokunmaz.

## 1. Bağlantı
AnkiConnect (eklenti kodu 2055492159) Anki açıkken 127.0.0.1:8765'te dinler; araç ona bu bilgisayardan bağlanır, eklentinin ayarlarına (`webCorsOriginList` dahil) dokunmak gerekmez. Kartlar Anki'de o an açık olan profile gider.
`python3 tools/anki.py durum` (yalnız macOS'ta: Anki kapalıysa arka planda açmayı dener, ≈6-40 sn bekler; Windows'ta açmaz, hemen 3 döner. Başarısız açma denemesinden sonra 10 dakika yeniden denemez). Çıkış 0'da `profil` (etkin Anki profili), `okur_desteleri` ve `model_var` alanlarını "Anki bağlı mı" sorusunda kısaca söyle.
- Çıkış 3 → "Anki'ye ulaşamadım. Anki kapalı mı, AnkiConnect eklentisi (kod 2055492159) kurulu mu? Anki'yi açıp (eklenti yoksa Araçlar > Eklentiler > Al... ile kodu girerek kurup) tekrar söyle; kelimelerin kayıtlı, kaybolmaz." Dur.
- Anki kullanmayan öğrencide: ilk çıkış 3'ten sonra bu oturumda her `kayit.py` ve `olc.py` komutuna `--anki-yok` ekle, `anki.py` çağırma; her komutta tekrar tekrar bekleme olmasın. Kartlar yerine kelimeler `Öğreneceklerde` ve kayıtlarda kalır; Anki sonradan kurulursa "Anki'ye gönder" ile gider.

## 2. Ne gönderilecek
Yalnız öğrencinin "Öğrenmeye başla" dediği kelimeler gönderilir; hikâyenin hedef, bakılan ve yeni kelimeleri bile kendiliğinden kart olmaz (okuma sonunda `bitis_listesi` ile sorulur). "Gönderilmeyenleri Anki'ye gönder", "kalanları gönder" ya da "kelimelerimi Anki'ye ekle" denince bu adımlar çalışır; `anki_otomatik` kapalıyken kartlar yalnız bu yolla gider.
1. Karta bekleyenler: `python3 tools/kayit.py durumlar --dil <dil> --anki-yok --durum karta_bekliyor`
2. Bakılmış ama kaydedilmemişler: `python3 tools/kayit.py durumlar --dil <dil> --anki-yok --durum bakildi`
3. Öğrenciye kısa göster: "Gönderilmeyi bekleyen: N kelime. Bakıp kaydetmediğin: a, b, c. Bunları da ekleyeyim mi? (hepsi / şunlar: ... / hayır)".
4. Eklenecek bakılmış kelimeler için `okur-kelime` "Öğrenmeye başla" olayını yaz: anlamı kelimenin bakıldığı cümledeki anlamdır (durumlar çıktısındaki `baglamlar`), cümle o bağlam cümlesidir. Anlamdan emin değilsen sor.

## 3. Gönder
`python3 tools/anki.py gonder --dil <dil>`
Rapor tek satır: "Anki'ye eklendi: N kart (Okur::English, sesli) · zaten vardı: M · hata: K". `zaten_var` olanlar duplicate değildir, mevcut karta bağlanmıştır. Hata varsa hatayı aynen ver.

## 4. Kart düzeni (bilgi için)
- Deste `Okur::<Dil>` (dilin İngilizce adı) ve note type `Okur Kelime` ilk gönderimde kendiliğinden oluşur (`createDeck`, `createModel`); öğrencinin bir şey hazırlaması gerekmez. Aynı adda ama alanları farklı bir `Okur Kelime` varsa araç hata verir, mevcut modeli değiştirmez: öğrenciye o not türünü Anki'de yeniden adlandırmasını söyle.
- Note type `Okur Kelime`; tek kart türü "Tanıma". Ön: kelimenin geçtiği gerçek cümle (kelime kalın) + kelime. Arka: bağlamdaki Türkçe anlam, not, kaynak hikâye.
- Duplicate: aynı dil + lemma + anlam ikinci kez eklenmez (bütün koleksiyonda). Aynı lemmanın farklı anlamı ayrı karttır.
- Ses: her yeni karta kelime ve bağlam cümlesi sesi (edge-tts) gömülür. Ses üretilemezse kart sessiz eklenir ve akış durmaz; sonuçtaki `ses` alanı sebebi söyler, bunu tek satırla bildir ("2 kart sessiz eklendi: ses servisi cevap vermedi"). Öğrenci ses istemezse: `kayit.py ayarla --dil <dil> --anahtar ses_acik --deger hayir` ya da tek seferlik `anki.py gonder --dil <dil> --sessiz`.
- Deneme kartları yalnız `OKUR-TEST` destesine: `python3 tools/anki.py ekle --dil en --lemma x --anlam y` (varsayılan deste OKUR-TEST; kelime kayıtlarına yazmaz).

## Deneme modu
- Sahte öğrenciyle uçtan uca deneme: her komutun önüne `OKUR_VERI=veri-deneme OKUR_DESTE_KOK=OKUR-TEST` koy (tek yol bu; boşluklu ya da `=` içeren `OKUR_VERI` 2 koduyla reddedilir). Kartlar `OKUR-TEST::<Dil>` altına düşer, ilerleme yalnız onları sayar, gerçek `veri/` ve `Okur::` desteleri değişmez.
- `veri-deneme/` deneme ve arayüz doğrulaması için kalır; silmeden önce öğrenciye sor. `OKUR-TEST` kartları kalabilir.

## Sorunlar
Anki kapalı, eklenti yok, API anahtarı istiyor, Windows güvenlik duvarı, yanlış profil, macOS'ta arka planda yavaşlık (AnkiConnect'i güncelle), ses yok: çözümleri `docs/anki-kurulumu-ogrenci.md` "Olabilecekler" bölümünde; öğrenciye oradan kısa söyle. Durumu görmek için `python3 kontrol.py --json` (`anki` alanı: `acik`, `kapali`, `eklenti_yok`, `anahtar_gerekli`).

## Kurallar
- AnkiWeb senkronu, deste ayarı değişikliği, kart silme ya da askıya alma gerekiyorsa yapma; öğrenciye Anki'de nasıl yapacağını söyle (senkron: Anki'nin kendi Sync düğmesi ve öğrencinin AnkiWeb hesabı).
