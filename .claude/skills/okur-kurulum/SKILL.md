---
name: okur-kurulum
description: Okur'u ilk kez kurmak ya da eksikleri kontrol etmek için kullan. Öğrenci "kurulumu yap", "kur", "kurulum", "başlamak için ne lazım", "kontrol et", "çalışmıyor, bakar mısın" dediğinde çalışır. Python, yapay zeka aracı (claude ya da codex), Anki ve AnkiConnect, ses (edge-tts) ve port durumunu `kontrol.py` ile denetler, eksikleri öğrencinin açık onayıyla giderir, dil ve tercihleri ayarlar, uygulamayı açar. Mac ve Windows.
---

# Kurulum

Amaç: öğrenci "kurulumu yap" dediğinde her şey sırayla, eksiksiz ve öğrenciye göre ayarlı biçimde tamamlansın. Her adım önce denetler, gereksizse atlar; skill tekrar çalıştırılabilir. Tek soru sor, kısa konuş. Hiçbir yazılımı öğrencinin açık "evet"i olmadan kurma, Anki'de ve `veri/` dosyalarında elle bir şey değiştirme.

## 1. Başlarken
Şunu söyle: "Önce bilgisayarı kontrol ederim, eksik varsa sana sorarak tamamlarım. Toplam ≈ 10-15 dakika sürer. Sormadan hiçbir şey kurmam." Sonra devam et.

Gerekenler (öğrenci sorarsa böyle söyle): Claude Code ya da Codex, kurulu ve girişli, ücretli planlı (Claude Pro ya da üstü; Codex'i içeren ChatGPT planı; uygulamanın hikâye, sözlük ve sohbet istekleri bu planın limitinden harcar, ücretsiz değildir; uygulamanın dil motoru olarak başka araç desteklenmez), Python 3.9+, macOS ya da Windows, kartlar için Anki + AnkiConnect, isteğe bağlı `edge-tts`. Öğrenci bu sohbeti hangi araçta yürütüyorsa o araç kurulu ve girişlidir, ama uygulamanın dil motoru bu araçtan bağımsız bulunur; kontrol sonucuna bak. Kurulum dışındaki sorular (güncelleme, sıfırlama, yedek, lisans) için `BASLA.md`, Anki ayrıntısı için `docs/anki-kurulumu-ogrenci.md`.

## 2. Kontrol
`python3 kontrol.py --json` çalıştır. Windows'ta `python3` yoksa `python kontrol.py --json` ya da `py -3 kontrol.py --json`. Çıkış kodu 1 olabilir (eksik var), JSON yine gelir. Kontrol model çağırmaz, Anki'ye yazmaz.
Alanlar: `python` (`surum`, `tamam`), `zoneinfo`, `claude` (`yol`, `safe_mode`), `codex` (`yol`, `surum`, `giris_var`), `motor` (`ayar`, `secilen`, `kaynak`, `hazir`), `api_anahtari_tanimli`, `edge_tts`, `anki` (`acik`, `eklenti_yok`, `kapali`, `anahtar_gerekli`, `atlandi`), `port` (`{"8770": "bos"|"dolu"}`), `profil` (`diller`), `isletim_sistemi` (`darwin`, `win32`, `linux`).
Sonucu kısa bir Türkçe tabloyla göster: Python, yapay zeka aracı (claude ve codex ayrı satır), Anki, AnkiConnect, ses, port. Tamam olanları tek satırda geç, eksikleri ayrı yaz. Değer göstermesi gerekmeyen hiçbir şeyi (anahtar değerleri) yazma.

## 3. Eksikleri gider (her biri ayrı, sırayla; her düzeltmeden sonra `kontrol.py --json` yeniden)
- **Python eski ya da yok** (`python.tamam` yanlış ya da `zoneinfo` yanlış): "Python 3.9 ya da yenisi gerekiyor." Mac: önce python.org/downloads adresini ver; öğrenci isterse ve `brew` varsa "`brew install python` çalıştırayım mı?" diye sor. Windows: python.org/downloads adresinden kur, kurarken "Add Python to PATH" kutusunu işaretle (`winget` varsa "`winget install Python.Python.3.12` çalıştırayım mı?" diye sor). Kurulumdan sonra terminali kapatıp yeniden açması gerekir; yapay zeka aracını yeniden başlatıp "kurulumu yap" demesini söyle.
- **Yapay zeka aracı** (`motor.hazir` yanlışsa; öğrencinin yalnız Codex'i de olabilir, yalnız Claude Code'u da). Uygulamanın dil motoru `motor.secilen` ile söylenir: `claude`, `codex` ya da hiçbiri (`null`). Hiçbiri kurulu değilse: "Okur'un dil işi için Claude Code ya da Codex gerekiyor, ikisinden birini kurman yeter; ikisi de ücretli plan ister (Claude Pro ya da üstü; Codex'i içeren ChatGPT planı)." Kurulum yönergesi: Claude Code için claude.com/code, Codex için developers.openai.com/codex adresini göster. Codex kurulumu için öğrenci isterse komutu göster ve açık "evet" bekle: macOS'ta `brew install --cask codex` (brew varsa) ya da `npm install -g @openai/codex`; Windows'ta `npm install -g @openai/codex`. Giriş için öğrenci terminalde `claude` ya da `codex login` yazar (Codex ChatGPT hesabıyla girer); sen bunu onun yerine yapamazsın. Ayrıntı:
  - `motor.secilen` `claude`, ama `claude.yol` yok ya da `claude.safe_mode` yanlış: Claude Code kurulu değil ya da eski; güncellemek için `claude update`. Öğrencide Codex varsa (`codex.yol`) "Codex'i kullanmak ister misin?" diye sor, evet derse `python3 tools/kayit.py ayarla --anahtar motor --deger codex`.
  - `motor.secilen` `codex`: `codex.yol` yoksa kurulu değil; `codex.surum` boşsa çalışmıyor (yeniden kur ya da güncelle); `codex.giris_var` yanlışsa giriş yapılmamış, öğrenci `codex login` yazar. Giriş dosyasına ya da anahtarlara dokunma, içini okuma.
  - Seçim sırası: `OKUR_MOTOR` ortam değişkeni, sonra profildeki `motor` ayarı (`otomatik`, `claude`, `codex`), sonra otomatik (Claude Code varsa o, yoksa Codex). `motor.ayar` ve `motor.kaynak` hangisinin neden seçildiğini söyler. Öğrenci ikisini de kurduysa ve değiştirmek isterse Ayarlar'daki yapay zeka motoru ya da yukarıdaki `kayit.py ayarla --anahtar motor --deger <otomatik|claude|codex>` komutu. Başka bir kodlama aracı uygulamanın dil motoru olamaz; sohbet yolunda kullanılabilir.
  - Bu sohbeti yürüten araç kurulu ve girişlidir, ama uygulamanın bulduğu araç farklı olabilir: `claude.yol` ve `codex.yol`u söyle.
- **`api_anahtari_tanimli` doğru:** "Bilgisayarında `ANTHROPIC_API_KEY` tanımlı. Claude Code (Claude seçiliyse) abonelik yerine bu API hesabını kullanır ve kullandığın kadar ücret öder. Abonelikle kullanacaksan değişkeni kaldır." de. Değeri okuma, gösterme, silme; kaldırmayı öğrenci yapar.
- **Anki** (`anki` değeri):
  - `kapali`: Anki kurulu mu bilinmez. "Anki'yi açabilir misin? Kurulu değilse apps.ankiweb.net adresinden indirip kurabilirsin; ilk açılışta bir profil oluşturur." Mac'te öğrenci isterse ve `brew` varsa "`brew install --cask anki` çalıştırayım mı?" diye sor. Windows'ta indirme sayfası yeterli, `brew` yok. Anki'yi sen başlatma.
  - `eklenti_yok` ya da öğrenci eklentiyi kurmadıysa: AnkiConnect eklenti kodu **2055492159**. Anki'de Araçlar > Eklentiler > Eklenti al, kodu yaz, Tamam, Anki'yi kapatıp yeniden aç. Kendisi yapar; ayrıntı `docs/anki-kurulumu-ogrenci.md`.
  - `anahtar_gerekli`: Anki'de Araçlar > Eklentiler > AnkiConnect > Yapılandır içindeki `apiKey` alanını öğrenci boş (`null`) bırakıp Anki'yi yeniden başlatır. Anki'nin ayar dosyalarına sen dokunma.
  - `acik`: bu adım bitti. Öğrenciye bilgi olarak söyle: "İlk gönderimde Anki'de `Okur::<Dil>` destesi ve `Okur Kelime` not türü kendiliğinden oluşur; kartlar o an açık olan Anki profiline eklenir. Okur kart silmez, AnkiWeb ile senkronlamaz; senkronu istersen Anki'de kendin yaparsın."
  - Windows'ta Anki ilk açılışta güvenlik duvarı izni isterse yalnız özel ağ izni yeterlidir. AnkiConnect'in ayarlarına (`webCorsOriginList` dahil) dokunmak gerekmez: Okur ona tarayıcıdan değil, bu bilgisayardaki Python araçlarından bağlanır (127.0.0.1:8765).
  - Öğrenci Anki'yi şimdi istemezse zorlama: hikâye okumak Anki gerektirmez, kelimeler "Anki'ye gönderilmedi" olarak bekler ve sonra gönderilir.
- **Ses (`edge_tts` yanlış):** isteğe bağlı. "Kartlara ses eklemek için `edge-tts` kurabilirim; kurmazsam kartların sesi olmaz. Kurayım mı?" Evet derse `pipx install edge-tts`, yoksa `python3 -m pip install edge-tts` (Windows: `python -m pip install edge-tts`). Hayır derse geç.
- **Port dolu** (`port["8770"] == "dolu"`): Okur zaten açık olabilir; öğrenciye http://127.0.0.1:8770 adresini aç, olmuyorsa başka bir pencerede çalışıyordur, kapatmasını iste. Başka bir uygulama tutuyorsa `--port 8780` ile aç (adım 5).
- Kurulum yazılımı gerektiren her komutu çalıştırmadan önce komutu göster ve açık "evet" bekle. `sudo` kullanma. Hata olursa tekrar deneme döngüsüne girme: hatayı kısa söyle, elle yapılacak yolu ver.

## 4. Tercihler
`python3 kontrol.py --json` sonucundaki `profil.diller` boşsa `okur-baslangic` akışını yürüt (dil, ilgi alanları, hedef, tempo, seviye ölçümü). Dil zaten varsa "Seviyeni yeniden ölçmek ister misin?" diye sor, istemezse geç. Sonra ayarları sor ve `python3 tools/kayit.py ayarla --anahtar <ad> --deger <değer> --dil <kod>` ile kaydet; hepsi isteğe bağlıdır, varsayılan kalabilir:
- Hikâye başına yeni kelime (`yeni_kelime_sayisi`, 0-8, varsayılan 3) ve kaynağı (`yeni_kelime_kaynagi`: `havuz` Öğreneceklerinden, `yapay` seviyene göre yapay zekâ seçer; varsayılan `havuz`). Anlamını söyle: "Her hikâyeden önce yeni kelimeleri görüp onaylarsın; bu yalnız başlangıç değeri."
- Hikâye uzunluğu (`uzunluk`) ve zorluk (`zorluk`): seçenekleri `python3 tools/kayit.py ayarla --help` ve `okur-baslangic` söyler. Zorluk yalnız öğrencinin ayarıdır.
- Kart sesi (`ses_acik`: `evet`/`hayir`), `ses`, `ses_hizi`.
- Haftalık hedef (`haftalik_hedef_gun`) ve tempo (`tempo`).
- Otomatik Anki gönderimi (`anki_otomatik`): varsayılan kapalı. Anlamını söyle: "Açarsan kaydettiğin kelimeler Anki'ye kendiliğinden kart olarak gider; kapalıyken sen 'Gönderilmeyenleri Anki'ye gönder' dersin."
- Sohbet ve çeviri dili Türkçe kalır (`aciklama_dili`).
Onaylanmayan hiçbir ayarı değiştirme.

## 5. Uygulamayı aç
`okur-arayuz` skill'iyle aç: `python3 ui/sunucu.py` (arka planda), adres http://127.0.0.1:8770. Mac'te `open http://127.0.0.1:8770`, Windows'ta `start http://127.0.0.1:8770` öner. Port doluysa `--port 8780`. Anki kurulu ya da açık değilse de normal aç: uygulama çalışır, kelimeler "Anki'ye gönderilmedi" bekler. `--anki-yok` Anki işlerini o oturum boyunca kapatır; öğrenciye önerme.
Kapatmak: "arayüzü kapat" (`okur-arayuz`). Yapay zeka aracını açmadan uygulamayı başlatmak: macOS'ta `kur.command`, Windows'ta `kur.bat` (çift tık; pencere kapanınca Okur kapanır).

## 6. Kapanış
Özet: ne tamam, ne eksik kaldı (Anki, ses gibi isteğe bağlılar), hangi dil ve ayarlar kaydedildi. Sonra: "Bundan sonra 'uygulamayı aç', 'bana hikâye yaz' ya da 'ne yapabilirsin' diyebilirsin. Bir şey bozulursa ya da yeni sürüme güncellediysen 'kurulumu yap' de, eksikleri yeniden bakarım." Övgü ve kutlama yok.

## Windows (kısa)
Python komutu `py -3` ya da `python` (`python3` yerine; Python kurulumu `py -3 --version` ile denetlenir); Anki'yi Windows kurulumuyla (apps.ankiweb.net) kur, `brew` yok, kurulumlar sitelerden ya da `winget` ile; tarayıcıyı `start http://127.0.0.1:8770` ile aç; dosya yolları bu klasörden göreli yazılır. Başka bir şey değişmez. Kontrol ve açma Windows'ta Mac kadar denenmedi: bir adım takılırsa hatayı kısaca söyle, öğrenciyi yönlendir.

## Yasaklar
Onaysız kurulum. `sudo`. Anki'nin ayar dosyaları ve profil klasörü. `veri/`'ye elle yazma (yalnız `tools/kayit.py`). AnkiWeb senkronu. Anki'de kart silme. API anahtarı değerini okumak ya da yazmak. Hesap açma, ödeme, giriş (öğrenci yapar).
