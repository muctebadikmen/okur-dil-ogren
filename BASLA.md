# Okur: Dil Öğrenmenin En Kolay Yolu

## Başlangıç

Okur, bilgisayarında çalışan bir dil öğrenme uygulaması. Seviyene göre hikâye yazar, okurken bilmediğin kelimelere bakarsın,
kelimeler Anki'ye kart olarak gider. Kayıtların bu klasördeki `veri/` içinde kalır; internete yalnız kendi yapay zeka hesabın (Claude ya da ChatGPT) üzerinden
yapılan model istekleri gider (hikâye, sözlük, sohbet). Sesli kart istersen kartın sesi de bir ses servisinden alınır.

## Gerekenler

1. **Bilgisayar:** macOS ya da Windows.
2. **Python 3.9 ya da yenisi:** python.org/downloads adresinden kur (Windows'ta kurarken "Add Python to PATH" kutusunu işaretle). Windows'ta komut `py -3` ya da `python`, macOS'ta `python3`; tarayıcıda açmak için Windows'ta `start http://127.0.0.1:8770`.
3. **Bir yapay zeka aracı, kurulu ve girişli, ücretli planlı:** Claude Code (Claude Pro ya da üstü) ya da Codex (Codex'i içeren
   bir ChatGPT planı). Okur dil işini bu aracın komutuyla (`claude` ya da `codex`) yapar; plan ücretlidir ve hikâye, sözlük
   ve sohbet isteklerin planının kullanım limitinden harcar. Claude Code için claude.com/code, Codex için developers.openai.com/codex
   adresinden kur, terminalde `claude` ya da `codex` yazıp hesabınla giriş yap. Uygulamanın dil motoru olarak yalnız bu iki
   araç desteklenir; başka bir araçla yalnız sohbet yolunu kullanabilirsin.
   İkisi de kuruluysa Okur Claude Code'u seçer; değiştirmek için Ayarlar'daki yapay zeka motorunu ya da
   `python3 tools/kayit.py ayarla --anahtar motor --deger codex` komutunu (`otomatik`, `claude`, `codex`) kullan.
4. **Anki ve AnkiConnect (kartlar için):** docs/anki-kurulumu-ogrenci.md dosyasında adım adım var. AnkiConnect eklenti kodu: **2055492159**.
   Anki olmadan da başlayabilirsin; kelimelerin bekler, Anki'yi kurunca gönderilir.
5. **edge-tts (isteğe bağlı):** kartlara ses ekler. Kurmazsan kartların sesi olmaz. Terminalde: `pipx install edge-tts` ya da `python3 -m pip install edge-tts`.

## Başlamak: 5 adım

1. Bu klasörü yapay zeka aracında aç (terminalde klasöre gir, `claude` ya da `codex` yaz; Claude Code `CLAUDE.md`, Codex ve başka araçlar `AGENTS.md` okur).
2. Ona şunu söyle: **`kurulumu yap`**. Python, yapay zeka aracı, Anki ve ses durumunu kontrol eder, eksikleri sana sorarak tamamlar (sormadan hiçbir şey kurmaz), dil ve ayarlarını seçtirir, uygulamayı açar. ≈ 10-15 dakika sürer. İzin sorarsa okuyup onaylayabilirsin. Mac ve Windows'ta aynı şekilde çalışır.
3. Kurulum bitince tarayıcıda http://127.0.0.1:8770 adresini aç.
4. İlk ekranda dili ve ilgi alanlarını seç, kısa seviye testini çöz.
5. İlk hikâyeni iste ve oku. Bilmediğin kelimeye dokun, anlamı gelir.

Takıldığın her şeyi yapay zeka aracına sorabilirsin ("nasıl kullanılır", "Anki bağlı mı", "ne yapayım" gibi).

## Açmak ve kapatmak

- **Yapay zeka aracından:** "uygulamayı aç" ya da "arayüzü kapat" de.
- **Çift tıklayarak (yapay zeka aracını açmadan):** macOS'ta `kur.command` dosyasına çift tıkla (ilk seferde "açılamıyor"
  derse: sağ tık, Aç). Windows'ta `kur.bat` dosyasına çift tıkla. Önce kontrol çalışır, sonra Okur açılır. Açılan pencereyi
  kapatınca Okur da kapanır.
- **Terminalden:** klasörde `python3 ui/sunucu.py` (Windows: `python ui\sunucu.py`), sonra tarayıcıda http://127.0.0.1:8770.
  Kapatmak için o terminalde Ctrl+C.

Kontrolü tek başına görmek için: `python3 kontrol.py` (Windows: `python kontrol.py`).
Okur yalnız bu bilgisayarda çalışır (127.0.0.1); aynı ağdaki başka bir cihazdan açılmaz.

## Kayıtların ve kartların

- Okur'daki kayıtların (profil, seviye, kelimeler, okuduğun hikâyeler) `veri/` klasöründedir. Bu klasörü elle düzenleme.
- Kartların Anki'de, `Okur::<Dil>` destesinde (ör. `Okur::English`) ve `Okur Kelime` not türündedir; ikisi de ilk gönderimde
  kendiliğinden oluşur. Okur kart silmez, AnkiWeb ile senkronlamaz.
- Geçici dosyalar `.cache/` klasöründedir; silinebilir.

## Yedek

Bilgisayar değiştirirsen ya da silmeden önce `veri/` klasörünü bir yere kopyala; yeni bilgisayarda Okur klasörüne geri koy.
Kartların Anki'de durur; Anki'nin kendi yedeği ayrıdır.

## Güncelleme

- **`git clone` ile indirdiysen:** Okur'u kapat, klasörde terminalde `git pull` yaz, Okur'u yeniden aç. `veri/` depoya
  girmez, güncelleme kayıtlarına dokunmaz.
- **ZIP olarak indirdiysen:** yeni sürümü indirip aç, eski klasördeki `veri/` klasörünü yeni klasöre kopyala.

Güncellemeden sonra yapay zeka aracında "kurulumu yap" dersen yeni bir gereksinim varsa söyler.

## Sıfırlama (baştan başlamak)

1. Okur'u kapat.
2. `veri/` klasöründeki her şeyi (`README.md` hariç) yeni bir `veri-yedek` klasörüne taşı. Silmek yerine taşımak, istersen
   geri dönebilmen içindir.
3. Okur'u aç: ilk kez açıyormuş gibi dil seçimi ve seviye ölçümüyle başlar.

Anki'deki kartların sıfırlamadan etkilenmez. Onları da kaldırmak istersen Anki'de `Okur::` destesini kendin silersin.

## Sorun giderme

- **"Terminalde claude (ya da codex) açıp giriş yap":** terminalde `claude` ya da `codex` yaz, giriş yap, Okur'a dönüp tekrar dene.
- **Port 8770 dolu:** Okur zaten açıktır. Tarayıcıda http://127.0.0.1:8770 adresine git. Değilse diğer pencereyi kapat.
- **Anki bağlanmıyor:** Anki'yi aç, AnkiConnect eklentisini (2055492159) kur, Anki'yi yeniden başlat. Ayrıntı: docs/anki-kurulumu-ogrenci.md.
- **"Kullanım limitin doldu":** Plan limitin dolmuştur; limit açılınca tekrar dene.
- **Python eski ya da yok:** kontrol hangisi olduğunu söyler; yukarıdaki 2. maddeden kur.
- **macOS'ta `python3` yazınca "komut satırı geliştirici araçları" kurulsun mu diye soruyor:** Kur'a bas, bitince tekrar dene
  (ya da python.org'dan Python kur).
- **Windows'ta `python` yazınca Microsoft Store açılıyor:** Python kurulu değildir. python.org'dan kur, "Add Python to PATH"
  kutusunu işaretle, terminali kapatıp yeniden aç.
- **Hikâye ya da sözlük hata veriyor:** Claude Code ya da Codex kurulu ve girişli mi, `python3 kontrol.py` ile bak; [Tekrar dene] ile
  yeniden iste. Okuma, kelime kaydı ve ilerleme modelsiz de çalışır.

## Önemli uyarı: ANTHROPIC_API_KEY

Claude Code kullanıyorsan: bilgisayarında `ANTHROPIC_API_KEY` adlı bir ortam değişkeni tanımlıysa Claude Code aboneliğini değil o API hesabını kullanır ve
kullandığın kadar ücret öder. Abonelikle kullanacaksan bu değişkeni kaldır. Kontrol, tanımlıysa seni uyarır (değeri göstermez).

## Lisans

Kişisel ve ticari olmayan kullanım serbesttir; ticari kullanım için yazarın izni gerekir. Ayrıntı: LICENSE
(PolyForm Noncommercial 1.0.0).
