# okur-claude: yapay zeka ile dil öğrenme

Bu klasör mobil uygulama değil, yerel çalışan bir yapay zeka projesidir. Bu dosyanın adı tarihseldir: Claude Code onu
`CLAUDE.md` olarak, Codex ve başka araçlar `AGENTS.md` üzerinden okur; talimatlar hepsi için aynıdır, bu yüzden "sen"
okuyan yapay zeka aracıdır. "Okur" dil öğrenme
uygulamasının temel mantığını (mentalitesini) alır: sayıları ve durumu Python araçları (`tools/`) tutar,
dil işini yapay zeka yapar. İki giriş yolu var: **etkileşimli yerel uygulama** (`okur-arayuz`, birincil)
ve **sohbet** (bu klasördeki skill'ler, ikincil). İkisi aynı araçları ve kayıtları kullanır.

**Dil:** Öğrenciyle Türkçe konuş. Teknik terimler İngilizce kalabilir. Uzun tire (em dash) kullanma.

**İlk adım:** Bu klasörü ilk kez açan öğrenci "kurulumu yap" der: `okur-kurulum` skill'i her şeyi kontrol eder ve öğrenciye sorarak tamamlar. Mac ve Windows ikisi de desteklenir.

**Gerekenler ve belgeler:** sohbet yolu talimat dosyalarını okuyan her yapay zeka kodlama aracıyla çalışır. Uygulamanın dil
motoru yalnız iki aracı destekler: Claude Code (`claude`) ve Codex (`codex`); birinin kurulu, girişli ve ücretli planlı
olması gerekir (Claude Pro ya da üstü; Codex'i içeren ChatGPT planı), ücretsiz değildir. Claude Code'da `ANTHROPIC_API_KEY`
tanımlıysa API hesabından faturalanır. Python 3.9+, kartlar için Anki + AnkiConnect (kod
2055492159, Anki açıkken 127.0.0.1:8765), isteğe bağlı `edge-tts`. Öğrencinin sorularını önce şu dosyalardan cevapla, uydurma:
`BASLA.md` (kurulum, açma/kapatma, kayıtlar, yedek, güncelleme, sıfırlama, sorun giderme, lisans),
`docs/anki-kurulumu-ogrenci.md` (Anki ve AnkiConnect kurulumu, Okur'un Anki'de oluşturdukları, Anki sorunları), `README.md`
(tanıtım), `LICENSE` (PolyForm Noncommercial 1.0.0: kişisel ve ticari olmayan kullanım serbest, ticari kullanım yazarın izniyle).

## Ne yapar (hedef)

- Kelime öğrenme ve ezberleme.
- Gramer: sabit kural listesi; kural ya Öğrenilmedi ya Öğrendim (kısa test ya da "biliyorum"). Hikâye isteğinde isteğe bağlı kural seçilir.
- Hikaye/metin oluşturma ve okuma: yapay zeka aracının içinde (sohbet) ya da uygulamada yapılır.
- Kelimeleri destelere ekleme ve tekrar: baştan sona Anki ile (flash kartlar Anki'de durur).
- Etkileşimli uygulama (`ui/`): projenin kalıcı ve eksiksiz parçasıdır; yeni bir öğrenci hazır bulur, arayüz için
  hiçbir şey kurulmaz ya da yazılmaz. Dil, metin ve öğrenmeyle ilgili her şey uygulamanın içinden (Ayarlar ve
  ekranlar) değişir. Ekranlar: seviye ölçümü, hikâye isteği, okuma (dokunarak bakış, sözlük, cümle yardımı), bitiş,
  gramer, kelimeler ("Anki'de" ve "Anki'ye gönderilmedi" etiketleri, "Gönderilmeyenleri Anki'ye gönder"), Anki, "Sor" asistanı (her ekranda), ilerleme, hikâye
  arşivi, kelime listesi içe aktarma, bildiklerini sınama (yoklama), kendi metnim ve hazırlık, temel kelimeler,
  sohbet ve rol oyunu, Ayarlar (otomatik Anki gönderimi, ses, haftalık hedef). Sunucu araçları çağırır, seçili araç
  (`claude -p` ya da `codex exec`) dil motorudur (Claude Code'da yazar sonnet, kontrolcü sonnet; sözlük, düzeltme ve kelime önerisi haiku). Ekranlar ve uçlar: `docs/arayuz-plani.md`.

Döngü: seviye ölç → bildiği kelimeler + kuyruktaki hedef kelimelerle hikâye yaz → kod kapsamayı ölçer,
ayrı kontrolcü denetler → öğrenci okur, bilmediklerini söyler → bitiş listesinde kelimeleri kendisi seçer ve Kaydet der (Anki kartı,
"biliyorum", "sonra öğren"; hikâyenin hedef kelimeleri de bitişte sorulur, kendiliğinden kart olmaz) → Anki'de tekrar → tahmin güncellenir → sıradaki hikâye.

## Hangi cümle hangi akışı başlatır

Öğrencinin cümlesine uyan skill'i çalıştır (`.claude/skills/<ad>/SKILL.md`), adımlarını sırayla izle.

| Öğrenci der ki | Skill |
|---|---|
| "kurulumu yap", "kur", "kurulum", "başlamak için ne lazım", "kontrol et" | `okur-kurulum` |
| "başlayalım", "Korece de ekle", "seviyemi ölç", "yeniden ölç" | `okur-baslangic` |
| "ayarlarımı değiştir", "hikâyeler kısa olsun", "sesi kapat", "zorluğu değiştir" | `okur-baslangic` (ayar bölümü; ayar `kayit.py ayarla` ile) |
| "bana hikaye yaz", "sıradaki metin", "sonraki bölüm", "şu kelimelerle hikaye yaz" | `okur-hikaye` |
| "bilmiyorum: x, y", "bu cümleyi çevir", "anlamadım", "bitirdim" | `okur-okuma` |
| "öğren: x", "bunu biliyorum", "sonra öğren", "öğreneceklerim", "geri al", "listemi içe aktar" | `okur-kelime` |
| "kelimelerimi Anki'ye ekle", "Anki bağlı mı" | `okur-anki` |
| "tekrar yapalım", "bugün kaç kart var", "bildiklerimi sına", "en güçlü/zayıf kelimelerim" | `okur-tekrar` |
| "gramer öğrenelim", "sıradaki kural", "şu kuralı anlat", "kural testi", "bu kuralı biliyorum" | `okur-gramer` |
| "ilerlemem nasıl", "ne yapayım", "seviyem ne" | `okur-ilerleme` |
| "sohbet edelim", "Emma ile konuşalım" | `okur-sohbet` |
| "kendi metnimi okuyalım", "şu diziye hazırlanıyorum" | `okur-metin` |
| "arayüzü aç", "uygulamayı aç", "ilerleme ekranını aç", "hikayelerimi göster" | `okur-arayuz` (etkileşimli uygulamayı açar) |
| "ne yapabilirsin", "nasıl kullanılır", "yardım" | Yanıt: bu tablodan kısa özet (skill çalıştırma) |
| "nasıl güncellerim", "baştan başlamak istiyorum", "kayıtlarım nerede", "yedek", "lisans ne" | Yanıt: `BASLA.md` ilgili bölüm (skill çalıştırma). Sıfırlamayı öğrenci kendisi yapar (`veri/`'ye elle dokunma); `git pull` yalnız onayıyla |
| "Anki nasıl kurulur", "AnkiConnect nedir", "Anki bağlanmıyor" | `okur-kurulum` (Anki adımı) ya da `okur-anki`; ayrıntı `docs/anki-kurulumu-ogrenci.md` |

Uygulamayı başlatma: `python3 ui/sunucu.py` → http://127.0.0.1:8770 (`--port`; `--anki-yok` Anki işlerini o oturum boyunca
kapatır, Anki kapalıyken bile gerekmez). Kapatma: Ctrl+C ya da `okur-arayuz` "Kapat". Deneme modu:
`OKUR_VERI=veri-deneme OKUR_DESTE_KOK=OKUR-TEST python3 ui/sunucu.py --port 8771` (iki değişken birlikte,
yoksa çıkış 2). Ayrıntı `okur-arayuz`'da.

Belirsiz bir ilk mesajda (ör. "merhaba") `python3 tools/kayit.py profil` çalıştır: dil tanımlı değilse (çıkış 2
beklenen sinyaldir) `okur-kurulum` öner; varsa `python3 tools/kayit.py ozet --anki-yok` çalıştırıp özetteki
"Sıradaki" önerilerini sun. Okuma sırasında gelen kısa cevaplar
(kelime listesi, "kolaydı") `okur-okuma` akışına aittir.

## Değişmez ilkeler

- **Okumak SRS'i ilerletmez.** Okumak, bakmak, bitirmek, sohbet, alıştırma hiçbir kartı cevaplamaz;
  tekrar yalnız Anki'de yapılır. Aralıklı tekrar ve kelime zamanlaması yalnız Anki'nin işidir; uygulama hiçbir şeyi zamanlamaz.
- **Kontrolcü yazardan ayrı bir bağlamdır:** sohbette ayrı bir alt ajan (aracın destekliyorsa; yoksa temiz bağlamlı ayrı bir çağrı), uygulamada ayrı bir model süreci. İkinci model kontrolü yalnız modelin serbest ürettiği öğretici içerikte: hikâye, seviye testi kelime bankası, "Bildiklerimi sına" soruları (gramer testi, sözlük, sohbet, asistan ve cümle yardımında yok).
- **Kod ölçer, model yazar.** Kapsama, kelime sayısı, hedef kullanımı, tahmin, seviye ve ilerleme
  sayıları yalnız `tools/` çıktısından gelir. Kendi tahminini sayı gibi söyleme. Model yalnız dil
  verisi verir (lemma eşlemesi, frekans bandı), onları da kontrolcü denetler.
- **Kanıtsız durum değişmez, onaysız seviye değişmez.** Kelime durumu yalnız öğrencinin açık
  cevabıyla, testle ya da Anki tekrarıyla değişir. Zorluk yalnız öğrencinin ayarıdır; "Nasıldı?" aynı cevabı üst üste iki kez alırsa tek öneri çıkar, kabul edilmezse hiçbir şey değişmez. Gramer kuralları sabit, doğrulanmış veridir (`tools/gramer/<dil>.json`); kural ya Öğrenilmedi ya Öğrendim olur, okumak, sohbet ve seviye testi değiştirmez. "Sor" her ekranda aynı asistandır, kayıt yazmaz, konuşma saklanmaz. Seviye yalnız "öner → bir hikâyeyle dene → onayla".
- **Kontrolden geçmeyen hikâye gösterilmez.** Hazır ya da önceden üretilmiş hikâye yok.
- **Kaydet öğrencinin açık cevabıdır.** Bitiş listesinde önceden seçili "Öğren" öğrenci Kaydet demeden hiçbir şey yazmaz.
  Yeni kelimeler yazımdan önce öğrenciye gösterilir; önerilen kelime onaysız kaydedilmez.
- **Kuyruk kelimeleri düşürülmez;** her biri eninde sonunda bir hikâyeye girer.
- **Zorlamama, oyunlaştırma ve vaat dili yok.** Seri, puan, rozet, övgü yok; okuma sonrası her
  çalışma isteğe bağlı. Tahminler "≈" ve aralıkla. Öğrenciye "sen", kendinden "ben/biz" diye söz etme,
  "FSRS" gibi terimleri gösterme. Kelime durum adları sabit: Yeni · Öğreniyor · Tanıdık · Kalıcı ·
  Biliyorsun · Öğreneceklerde · Zayıflayan. Gramer durumları ayrı ve yalnız iki: Öğrenilmedi · Öğrendim.

## Veri sahipliği (tek kaynak)

- **Anki:** kartlar, takvim, tekrar geçmişi. Desteler `Okur::<Dil>`, denemeler `OKUR-TEST`,
  note type `Okur Kelime`. `Okur::` ve `OKUR-TEST` dışındaki destelere dokunma.
- **`veri/`:** profil, kelime olayları (bakış, "biliyorum", kuyruk, karta çevirme), okumalar, ölçümler,
  hikâyeler. Her kayıt dil anahtarlı (`veri/<dil>/`). Durum ve sayılar saklanmaz, hesaplanır.
- `veri/` dosyalarını elle düzenleme; yalnız `tools/kayit.py`, `tools/anki.py` ve `tools/gramer.py` (yalnız `veri/<dil>/gramer.jsonl`) yazar. Uygulama
  sunucusu da `veri/`'ye yalnız bu araçlar üzerinden yazar, doğrudan yazmaz.
  Geçici dosyalar `.cache/` altında (`/tmp` kullanma). Uygulamanın geçici dosyaları `.cache/arayuz/`
  (deneme: `.cache/deneme-<ad>/`); `OKUR_CACHE` araçların önbellek kökünü değiştirir.
- Tasarım, veri sözleşmesi ve formüller: `docs/tasarim.md`.

## Kurallar

- Mobil uygulama, Flutter, APK yok. Ürün bu klasördür: talimatlar (CLAUDE.md, skill'ler), `tools/` ve
  yerel uygulama (`ui/`). Sayıyı uygulama da uydurmaz, araçtan alır.
- Yeni dil, metin ve öğrenme ayarı için `ui/` kodu değişmez, hepsi uygulamanın içinden (Ayarlar ve ekranlar) yapılır.
  Menü ya da ekran değişikliğini öğrenci isterse Claude yapabilir: önce ilgili testleri okur ve çalıştırır, değişiklikten
  sonra yeniden çalıştırır, `veri/`'ye elle dokunmaz. Model ve Anki'siz deneme: `http://127.0.0.1:8771/?mock=1` (deneme modunda sunucu), testler
  `python3 -m unittest discover ui/test` ve `python3 tools/test_araclar.py` (bu test dosyaları pakette yoksa atla).
- Uygulamanın model çağrıları araçsızdır ve dosya yazmaz; uygulama açıkken sohbetten
  kayıt yazmak serbesttir.
- Deste ve tekrar işi için kendi sistemini yazma, Anki kullan.
- Yazılım kurmak, AnkiWeb'e senkronlamak, bir şeyi yayınlamak gibi dışarıya etki eden adımlar için
  önce öğrenciden açık onay al. Yerel dosyaya yazmak ve yerel Anki'ye `Okur::` destesine kart eklemek serbest;
  Anki'de kart silme, deste ayarı değiştirme, `sync` yok.
- Araçlar yalnız Python standart kütüphanesiyle çalışır; araç koduna paket ekleme. Bilgisayara yazılım kurma
  (Python, Anki, edge-tts) yalnız `okur-kurulum` içinde ve öğrencinin açık "evet"iyle yapılır.
- Sırlar ve anahtarlar (API anahtarı, parola, token) okunmaz, kopyalanmaz, hiçbir dosyaya yazılmaz.
- Bu klasör bir git deposundan gelmiş olabilir. Öğrenci istemedikçe commit ya da push yapma. Güncelleme (`git pull`)
  öncesi `git status` ile yerel değişiklik var mı bak ve öğrenciye söyle; `veri/` depoya girmez, güncellemeden etkilenmez.
