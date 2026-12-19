<p align="center">
  <img src="docs/logo-mark.svg" alt="Okur" width="112">
</p>

<h1 align="center">Okur: Dil Öğrenmenin En Kolay Yolu</h1>

Okur, bilgisayarında çalışan bir dil öğrenme uygulamasıdır. Claude Code ile çalışır: kurulumu, kullanımı ve soruların
cevabı bu klasördeki talimatlardadır, Claude Code onları okuyup sana yol gösterir.

## Ne yapar

- **Seviyene göre hikâyeler:** kısa bir ölçümle seviyeni bulur, bildiğin kelimelerle ve birkaç yeni kelimeyle hikâye yazar.
  Hikâye sana gösterilmeden önce ayrı bir kontrolden geçer.
- **Dokunarak bakış:** okurken bilmediğin kelimeye dokunursun, o cümledeki anlamı gelir; anlamadığın cümleyi açtırabilirsin.
- **Bitiş listesi ve Anki:** okuma bitince hangi kelimeleri öğreneceğini sen seçersin, seçtiklerin Anki'ye kart olarak gider.
  Tekrarı Anki yapar.
- **Gramer:** sabit bir kural listesi; her kuralı okur, kısa testle ya da "biliyorum" diyerek işaretlersin. Hikâye isterken
  öğrendiğin kurallardan en çok üçünü seçip hikâyede onlara ağırlık verdirebilirsin.
- **Sohbet pratiği:** hedef dilde bir kişiyle ya da bir sahnede (kafe, otel, yol sorma) yazışırsın.
- **"Sor" asistanı:** her ekranda; okuduğun cümle, kelime ya da gramer hakkında soru sorarsın. Konuşma saklanmaz.

## Gerekenler

- **Claude Code ve ücretli bir Claude aboneliği (Pro ya da üstü).** Okur'un dil işi (hikâye, sözlük, sohbet) Claude Code'un
  `claude` komutuyla yapılır ve aboneliğinin kullanım limitinden harcar.
- **Python 3.9 ya da yenisi.** Okur Python'un standart kütüphanesiyle çalışır.
- **Anki ve AnkiConnect eklentisi** (kod `2055492159`) kelime kartları için. Anki olmadan da başlanabilir; kelimeler bekler,
  Anki kurulunca gönderilir.
- **macOS ya da Windows.**
- İsteğe bağlı: `edge-tts` (kartlara ses ekler).

## Hızlı başlangıç

```
git clone https://github.com/muctebadikmen/okur-dil-ogren.git
cd okur-dil-ogren
claude
```

Claude Code açılınca şunu yaz: **`kurulumu yap`**. Bilgisayarını kontrol eder, eksikleri sana sorarak tamamlar (sormadan
hiçbir şey kurmaz), dilini ve seviyeni ayarlar, uygulamayı açar: http://127.0.0.1:8770

Ayrıntılı rehber: [BASLA.md](BASLA.md). Anki kurulumu: [docs/anki-kurulumu-ogrenci.md](docs/anki-kurulumu-ogrenci.md).

## Nasıl çalışır

- **Kod ölçer:** seviye, kapsama, kelime sayıları ve ilerleme `tools/` altındaki Python araçlarından gelir.
- **Model yazar:** hikâyeyi, sözlüğü ve sohbeti Claude yazar; hikâyeyi ayrı bir Claude çağrısı denetler.
- **Anki tekrar ettirir:** kartlar, tekrar takvimi ve geçmişi yalnız Anki'dedir. Okur kart silmez, AnkiWeb ile senkronlamaz.
- **Verin yerelde kalır:** kayıtların bu klasördeki `veri/` içindedir ve depoya girmez (`git pull` onlara dokunmaz).

## Gizlilik

Okur hiçbir sunucuya veri yüklemez. Dışarı giden yalnız model istekleridir; bunlar senin Claude hesabın üzerinden Claude Code ile
yapılır. Sesli kart açıksa kelime ve cümle sesi `edge-tts` ses servisinden alınır.

## Lisans

Telif: 2026 Mustafa Mücteba Dikmen. Lisans: PolyForm Noncommercial 1.0.0, ayrıntı [LICENSE](LICENSE).

Kişisel ve ticari olmayan kullanım serbesttir (öğrenmek, denemek, değiştirmek, ticari olmayan biçimde paylaşmak). Ticari
kullanım için yazardan izin al.
