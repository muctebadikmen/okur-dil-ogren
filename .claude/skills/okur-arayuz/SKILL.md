---
name: okur-arayuz
description: Okur'un etkileşimli yerel uygulamasını açmak ya da kapatmak için kullan. Öğrenci "arayüzü aç", "uygulamayı aç", "ilerleme ekranını aç", "hikayelerimi göster", "kelimelerimi ekranda göster", "UI'ı aç" ya da "arayüzü kapat" dediğinde çalışır. Yalnız bu bilgisayarda (127.0.0.1) çalışır; ölçüm, hikâye, okuma, kelime, Anki, ilerleme, sohbet ve ayarlar dahil bütün ekranları içerir.
---

# Etkileşimli uygulama

Uygulama projenin kalıcı ve eksiksiz parçasıdır; yeni bir öğrenci hazır bulur, arayüz için hiçbir şey kurulmaz ya da yazılmaz. Dil, metin ve öğrenmeyle ilgili her şey uygulamanın içinden (Ayarlar ve ekranlar) değişir. Okur'u kullanmanın birincil yoludur (sohbet ikinci yol, aynı araçlar ve kayıtlar). Yerel sunucu (`ui/sunucu.py`, 127.0.0.1:8770) durum ve sayılar için `tools/` araçlarını çağırır; yazı üretimi için seçili yapay zeka aracını (`claude -p` ya da `codex exec`) kullanır (Claude Code'da yazar sonnet, kontrolcü sonnet, sözlük ve cümle yardımı haiku). `veri/`'ye yine yalnız araçlar yazar; sunucu kendi hesabını yapmaz.

## Aç
Not: `lsof`, `open` ve `kill $(...)` komutları macOS komutlarıdır. Windows karşılıkları: port denetimi `netstat -ano | findstr :8770`, tarayıcıda açmak `start http://127.0.0.1:8770`, başlatmak `py -3 ui/sunucu.py` (ya da `python`), kapatmak terminalde Ctrl+C.

1. Zaten açık mı: `lsof -nP -iTCP:8770 -sTCP:LISTEN`. Açıksa yalnız adresi ver.
2. Değilse arka planda başlat (Bash, `run_in_background`):
   `python3 ui/sunucu.py`
   Deneme verisiyle: `OKUR_VERI=veri-deneme OKUR_DESTE_KOK=OKUR-TEST python3 ui/sunucu.py --port 8771`. İki değişken yalnız birlikte verilir (biri eksikse çıkış 2); sayfada "deneme verisi" etiketi görünür, önbellek `.cache/deneme-<ad>/` olur, gerçek veri ve gerçek deste etkilenmez.
   Port doluysa (çıkış 2) başka port: `--port 8771`. Anki kapalı ya da kurulu değilse de bayraksız aç: uygulama çalışır, kelimeler "Anki'ye gönderilmedi" bekler. `--anki-yok` Anki işlerini o oturum boyunca kapatır (test içindir), öğrenciye önerme.
   Yapay zeka aracı olmadan açmak: macOS'ta `kur.command`, Windows'ta `kur.bat` (çift tık; önce `kontrol.py`, sonra sunucu; pencere kapanınca Okur kapanır).
3. Adresi ver: **http://127.0.0.1:8770**. Öğrenci isterse adresi tarayıcısında açmasını öner (macOS'ta `open http://127.0.0.1:8770`).
4. Ekranlar ve nasıl ulaşılır (üst çubuk ya da telefonda alt çubuk: Bugün · Oku · Kelimeler · İlerleme · Daha fazla; sağ üstte Anki durumu ve Ayarlar):
   - **Bugün** `#/bugun`: sıradaki adımlar, küçük özet satırları (bu hafta, seviye, bugünkü kart).
   - **Başlangıç ve ölçüm** `#/baslangic`, `#/olcum` ("Daha fazla" > Seviyeni yeniden ölç): dil, ilgi, hedef, tempo; kelime merdiveni, gramer testi, onaylı sonuç.
   - **Hikâye** `#/hikaye/yeni`, `#/hazirlaniyor/<is>`: istek ve üretim. İstekte "yeni kelime sayısı" (0-8), kaynak (Öğreneceklerim ya da yapay zekâ) ve isteğe bağlı olarak ağırlık verilecek en çok 3 öğrenilmiş gramer kuralı seçilir (yeni kural burada değil Gramer'de öğrenilir); hikâye yazılmadan önce kelime önizlemesi gelir (çıkar, değiştir, kendi kelimeni ekle, onayla); önerilen kelime onaydan önce hiçbir yere kaydedilmez. **Oku** `#/hikayeler`: arşiv; `#/oku/<id>`: okuma (dokunarak bakış, sözlük, cümle yardımı, Anlamadım); `#/bitis/<id>`: "Nasıldı?", tek liste "Bu hikâyenin yeni kelimeleri" (hepsi "öğren" varsayılan, bildiklerini işaretle, Anki'ye gönderim isteğe bağlı), sonraki parça.
   - **Gramer** `#/gramer`: sabit kural listesi (Öğrenilmedi · Öğrendim), sıradaki kural, kural sayfasında anlatım, kısa test ve "Bunu zaten biliyorum"; "Bu kuralla hikâye" (sohbet yolu: `okur-gramer`). **Sor** düğmesi her ekranda: tek asistan, kayıt yazmaz, konuşma saklanmaz.
   - **Kelimeler** `#/kelimeler`: durumlar, "Anki'de" ve "Anki'ye gönderilmedi" etiketleri, "Gönderilmeyenleri Anki'ye gönder (N)", kuyruk sekmesi.
   - **Daha fazla** menüsü: Kelime listesi içe aktar `#/ice-aktar` · Bildiklerini sına `#/yoklama` · Kendi metnim `#/metin` (hazırlık sekmesi `?sekme=hazirlik`) · Temel kelimeler `#/temel` · Seviyeni yeniden ölç · Sohbet `#/sohbet`.
   - **Anki** `#/anki`, **İlerleme** `#/ilerleme` (hafta, seviye tahmini ve "Nasıl hesaplanıyor?", okuma geçmişi), **Ayarlar** `#/ayarlar` (okuma zorluğu ve uzunluğu, hikâye başına yeni kelime sayısı ve kaynağı, otomatik Anki gönderimi, kart sesi, ses ve hız, tempo ve haftalık hedef, ilgi ve hedef, dil ekleme ve etkin dil, yapay zeka motoru, tema).
   Anki kapalıysa sayfa bunu söyler, kart sayısı göstermez; gönderme ekranı "Anki'yi aç ve gönder" sunar.
5. Model aracı (`claude` ya da `codex`) bulunamazsa ya da çağrı başarısız olursa hikâye ve sözlük işleri sabit bir hata metniyle biter ve [Tekrar dene] sunar; kayıt gerektirmeyen her şey (okuma, bakış kaydı, ilerleme) çalışmaya devam eder. Ayarlar: `OKUR_MOTOR=<otomatik|claude|codex>` (motoru zorlar; yoksa Ayarlar > Yapay zeka motoru, yoksa otomatik: Claude Code varsa o, yoksa Codex), `OKUR_CLAUDE=<yol>` (claude yolu), `OKUR_CODEX=<yol>` (codex yolu), `OKUR_CODEX_MODEL=<ad>` (isteğe bağlı Codex modeli), `OKUR_YAZAR_MODELI=opus` (yazar modelini değiştirir).
6. İş günlükleri `.cache/arayuz/isler/<is>/` altındadır (`is.json`, plan, taslak, kontrol çıktıları, model istem ve cevapları). Bir iş takılırsa ya da hata verirse önce `is.json` ve son `model-<n>.cikti.json` dosyalarına bak.

## Mock ve test modu (model ve Anki'siz, para harcamaz)
- Sunucu: `OKUR_VERI=veri-deneme OKUR_DESTE_KOK=OKUR-TEST OKUR_MODEL_SAHTE=kabul python3 ui/sunucu.py --port 8771 --anki-yok`, sonra `http://127.0.0.1:8771/?mock=1` (ya da `?mock=bos`: boş profil, başlangıç akışı). Mock tarayıcıda çalışır; model aracı, Anki ve `veri/` hiç kullanılmaz.
- Bayraklar (adrese `&` ile eklenir): `hata=hikaye|olcum|model|modelyok|banka|ozet|temel|metin`, `oneri=1`, `hizli=1` (işler hızlı biter), `ankikapali=1` (Anki kapalı), `ankiac=1` (Anki kapalı başlar, "Anki'yi aç ve gönder" ile açılır), `hikayeler=bos|cok`. Tam liste: `ui/js/mock.js` başlığı.
- Testler: `python3 -m unittest discover ui/test` ve `python3 tools/test_araclar.py` (ikisi de gerçek veriye, model aracına ve Anki'ye dokunmaz).

## Sorun giderme
- Sayfa boş ya da "Yükleniyor"da kalıyor: tarayıcı konsoluna bak; sunucu çalışıyor mu (`lsof -nP -iTCP:8770 -sTCP:LISTEN`).
- Hikâye ya da sözlük hata veriyor: `claude` yolu (`OKUR_CLAUDE`) ya da `codex` yolu ve `.cache/arayuz/isler/<is>/` altındaki `is.json`.
- Anki durumu kırmızı: Anki açık mı, AnkiConnect var mı; kapalıyken kayıtlar yazılır, kartlar "Anki'ye gönderilmedi" kalır ve sonra "Gönderilmeyenleri Anki'ye gönder" ile gider. "Anki'yi aç ve gönder" Anki'yi yalnız macOS'ta kendisi açar; Windows'ta öğrenci açar. Ayrıntı `docs/anki-kurulumu-ogrenci.md`.
- Sohbet "Başla" kapalı: model bulunamadı. Mock'ta `?mock=1#/sohbet` çalışır.
- Port dolu: `--port 8771` (deneme verisiyle).

## Sohbet ve rol oyunu
`#/sohbet`: bir kişiyle (ör. Emma) ya da bir sahnede (kafe, otel, yol sorma, satış görüşmesi provası, kendi sahnen) hedef dilde yazış. Kişi öğrencinin bildiği kelimelerle yazar, yeni kelime temposu kurulumda seçilir (varsayılan az); her mesajına en çok bir kısa düzeltme önerisi gelir; kişinin mesajındaki kelimeye dokununca okumadaki kart açılır (bakış `bakildi`, kaynak `sohbet`). "Sohbeti bitir" özeti verir. Sohbet hiçbir kartı etkilemez ve SRS'e yazmaz; geçmiş yalnız `.cache/arayuz/sohbet/` altındadır. Model yoksa kurulumdaki "Başla" kapalıdır ve nedenini söyler. Mock: `?mock=1` ile `#/sohbet`.

## Kapat
Arka plan görevini durdur (TaskStop) ya da `kill $(lsof -tiTCP:8770 -sTCP:LISTEN)`. Kapattıktan sonra `lsof` ile portun boşaldığını doğrula.

## Kurallar
- Sunucu yalnız 127.0.0.1'e bağlanır; dışarı açma, yayınlama.
- Uygulamanın model çağrıları araçsızdır ve dosya yazmaz; arayüz açıkken sohbetten kayıt yazmak serbesttir (uygulama her açılışta ve Yenile'de yeniden okur).
- Ekrandaki bir sayı yanlış ya da şüpheli görünürse araç çıktısıyla karşılaştır (`python3 tools/kayit.py ozet --dil <dil> --json`); sayı araçtan gelir, uygulama kendi hesabını yapmaz.
- Deneme modunda gerçek `Okur::` destesine kart gitmez (`OKUR-TEST`). Gerçek veriyle çalışırken `sync`, kart silme ve deste ayarı yine yok.
