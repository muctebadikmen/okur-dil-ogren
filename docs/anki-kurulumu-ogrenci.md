# Anki kurulumu (kelime kartları için)

Okur kelimeleri senin için kart yapar. Kartların tekrarını Anki yapar: hangi kartı ne zaman göreceğini o ayarlar.
Okur'un Anki ile konuşması için **AnkiConnect** adlı bir eklenti gerekir. Anki ve AnkiConnect'i sen kurarsın;
yapay zeka aracında "kurulumu yap" dersen hangi adımda olduğunu kontrol eder ve sana yol gösterir.

## 1. Anki'yi kur

apps.ankiweb.net adresinden işletim sistemin (macOS ya da Windows) için indir ve kur. İlk açılışta bir profil oluşturur
(adı önemli değil). Kartlar Anki'de o anda açık olan profile eklenir; birden fazla profilin varsa göndermeden önce
doğru profili aç.

## 2. AnkiConnect eklentisini kur

1. Anki'yi aç.
2. Menüden **Araçlar, Eklentiler** (İngilizce: Tools, Add-ons) seç.
3. **Eklenti Al** (Get Add-ons) düğmesine bas.
4. Kod kutusuna şunu yaz: **2055492159**, **Tamam**'a bas.
5. Anki'yi kapatıp yeniden aç. Eklenti ancak o zaman çalışır.

AnkiConnect'in ayarlarını değiştirmen gerekmez. Okur onunla yalnız bu bilgisayar içinden (127.0.0.1, port 8765) konuşur.

## 3. Deneme

Anki açıkken terminalde Okur klasöründe `python3 kontrol.py` yaz (Windows: `python kontrol.py`).
"Anki ve AnkiConnect hazır" görmelisin.

## Kart gönderirken

- **Anki açık olmalı.** Kart yalnız Anki açıkken gider. Anki kapalıyken kelimelerin kaybolmaz: Okur onları
  "Anki'ye gönderilmedi" diye bekletir, Anki'yi açınca Kelimeler ekranında "Gönderilmeyenleri Anki'ye gönder" dersin.
  macOS'ta uygulamadaki "Anki'yi aç ve gönder" düğmesi Anki'yi kendisi açmayı dener; Windows'ta Anki'yi sen açarsın.
- **Okur'un oluşturdukları:** ilk gönderimde `Okur::<Dil>` destesi (dilin İngilizce adıyla, ör. Korece için `Okur::Korean`) ve `Okur Kelime` adlı not türü
  kendiliğinden oluşur. Her kelime bir karttır: önde kelimenin geçtiği cümle ve kelime, arkada o cümledeki Türkçe anlamı.
  `edge-tts` kuruluysa karta kelimenin ve cümlenin sesi eklenir.
- Aynı kelime aynı anlamla ikinci kez eklenmez.
- Kendiliğinden gönderim (Ayarlar, "Otomatik Anki gönderimi") varsayılan olarak kapalıdır. Açarsan kaydettiğin kelimeler
  Anki açıkken kendiliğinden karta döner.

## Okur'un yapmadıkları

- Okur yalnız `Okur::` ile başlayan destelere kart **ekler**. Diğer destelerine dokunmaz.
- Kart silmez, kart cevaplamaz, deste ayarını değiştirmez. Bunları Anki'nin kendisinde yaparsın.
- AnkiWeb ile senkronlamaz. Kartlarını telefonuna da almak istersen Anki'de kendi AnkiWeb hesabınla
  senkronlarsın; bu sana kalmış.

## Anki olmadan

Anki kurmadan da başlayabilirsin: seviye ölçümü, hikâye, okuma, sözlük, gramer, sohbet ve ilerleme çalışır. Kaydettiğin
kelimeler "Anki'ye gönderilmedi" olarak bekler; Anki'yi sonradan kurarsan hepsini tek seferde gönderebilirsin.
Tekrar (aralıklı tekrar) yalnız Anki'de yapılır, Okur kendi tekrar takvimini tutmaz.

## Olabilecekler

- **"Anki kapalı":** Anki'yi aç. Kart göndermek için Anki'nin açık olması gerekir; hikâye okumak için gerekmez.
- **"Anki açık ama AnkiConnect eklentisi yok":** 2. adımı yap ve Anki'yi yeniden başlat. Eklenti kuruluysa Araçlar,
  Eklentiler listesinde AnkiConnect'in açık (devre dışı değil) olduğuna bak.
- **"API anahtarı istiyor":** Anki'de Araçlar, Eklentiler, AnkiConnect, Yapılandır'a gir, `apiKey` alanını boş (`null`)
  bırak, Anki'yi yeniden başlat.
- **Windows güvenlik duvarı sorarsa:** Anki'ye yalnız bu bilgisayarda erişim izni vermen yeterli (özel ağ).
- **Gönderim yavaş ya da zaman aşımına uğruyor (macOS):** Anki arka plandayken yavaşlıyorsa AnkiConnect'i güncelle
  (Araçlar, Eklentiler, Güncellemeleri denetle). Güncel sürüm bunu kendisi önler.
- **Port 8765 başka bir program tarafından kullanılıyor:** AnkiConnect açılamaz. O programı kapat ve Anki'yi yeniden başlat.
- **Kartlar başka profilde:** Anki'de Dosya, Profil Değiştir ile doğru profili aç, tekrar gönder.
- **Kartlarda ses yok:** `edge-tts` kurulu değildir ya da ses servisine ulaşılamamıştır (internet gerekir). Terminalde
  `pipx install edge-tts` (ya da `python3 -m pip install edge-tts`) yaz. Ses yoksa kart yine eklenir, yalnız sessiz olur.
