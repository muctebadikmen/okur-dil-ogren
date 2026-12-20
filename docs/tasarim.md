# okur-claude tasarımı

Tarih: 2026-11-15 · Yazan: aşama 2 (tasarım ve talimat) · Kaynak: `docs/okur-mantigi.md` (Okur mantığı), `docs/anki-kurulumu.md` (Anki durumu).

Bu proje bir uygulama değildir. Ürün; `CLAUDE.md`, `.claude/skills/` altındaki akış talimatları, `tools/` altındaki üç küçük Python aracı ve `veri/` altındaki kayıtlardır. Öğrenci bu klasörde bir yapay zeka aracı (Claude Code, Codex ya da benzeri) açıp Türkçe sade bir cümle yazar; `CLAUDE.md` cümleyi bir akışa (skill) yönlendirir.

## 1. Kim ne yapar

| Rol | Kim | Ne yapar | Ne yapmaz |
|---|---|---|---|
| Yazar ve öğretmen | Ana yapay zeka oturumu | Hikâye yazar, anlam ve açıklama verir, soru sorar, sohbet eder | Kapsama, kelime sayısı, seviye hesaplamaz; kayıt dosyalarını elle düzenlemez |
| Kontrolcü | Alt ajan (Agent aracı, `model: sonnet`, temiz bağlam) | Okur AG-02'nin 6 kontrolü + etiket kontrolü, kanıt alıntısıyla | Kapsamayı yargılamaz, puan vermez |
| Ölçer | `tools/olc.py` | Belirteç sayar, kapsamayı, hedef kullanımını, cümle uzunluğunu ölçer, kabul/revize kararı verir; merdiven testini hesaplar | Metin yazmaz |
| Kayıt | `tools/kayit.py` | Proje dosyalarına yazan tek kapı; durumları, tahmini, ilerlemeyi kayıtlardan hesaplar | Sayı saklamaz |
| Kart ve takvim | Anki (AnkiConnect) + `tools/anki.py` | Kartları, FSRS takvimini, tekrar geçmişini tutar | `anki.py` hiçbir kartı cevaplamaz, silmez, senkronlamaz |

Ortak yardımcılar `tools/ortak.py` içindedir (yollar, zaman, bantlar, durum ve tahmin formülleri). Formüller tek yerde durur; sohbet, araçlar ve UI aynı sayıyı görür.

## 2. Okur'un 22 akışının kapsamı

Durum: K = kuruldu · S = sadeleştirilerek kuruldu · E = ertelendi.

| § | Akış | Durum | Gerekçe | Nerede |
|---|---|---|---|---|
| 3.1 | Onboarding ve seviye | K | Dil, ilgi, hedef, tempo, uyarlanır kelime merdiveni (formül kodda), onaylı sonuç. Alt parçalar sade: gramer seviyesi ≤8 soruluk kısa test (sabit soru bankası yok), "Okuyarak bulalım" yerine her okumadan sonra sürekli güncelleme, alfabe sorusu yok (alfabe ertelendi) | `okur-baslangic`, `olc.py merdiven`, `kayit.py yerlestirme` |
| 3.2 | Başlangıç yolu (6 ders) | E | Doğrulanmış ders içeriği gerekir. Yerine: "Hiç bilmiyorum" diyene en sık 30 kelime üçerli gruplarla tanıtılır, istenenler karta döner | `okur-baslangic` (geçici yol) |
| 3.3 | Hikâye oluşturma | K | Beş tür, konu, uzunluk, zorluk ön ayarı, bütçe K, hedef tavanı, revize (≤2 tur), D190 kabul bandı, kontrolcü, seri ve kararlı hikâye | `okur-hikaye`, `olc.py plan/olc`, `kayit.py hikaye-kabul` |
| 3.4 | Hikâye seçimi | S | D188: hazır hikâye yok. Seçim = yarım hikâye varsa onu öner, yoksa yeni üret | `okur-hikaye`, `kayit.py ozet` |
| 3.5 | Okuma deneyimi | S | Dokunma yerine öğrenci bilmediği kelimeleri yazar (`bakildi` kanıtı). Cümle yardımı (ipucu, çeviri, sadeleştir, çözümle), Anlamadım işareti var. Vurgu katmanları, konum kaydı yok | `okur-okuma` |
| 3.6 | Sesli okuma | E | Metin içi sesli okuma ve kelime vurgusu yok (CLI ortamı). Kartlarda ses var: kelime ve bağlam cümlesi edge-tts ile karta gömülür | §6.6 |
| 3.7 | Okuma sonu ve "Nasıldı?" | K | Özet, kaydedilen/bakılan kelimeler ve üç cevap, Nasıldı (yalnız öneri: aynı cevap üst üste iki kez gelirse `zorluk_onerisi`, kabul edilirse ayar değişir; zorluk hiçbir şekilde kendiliğinden değişmez), Anlamadığın yerler, Kendini dene, Sıradaki metin. Hedef kelimeler kendiliğinden kart olmaz, aday olarak sorulur (proje sahibi kararı). "Yapıyı bul" yok (gramer iskeleti ertelendi) | `okur-okuma`, `kayit.py okuma-bitir` |
| 3.8 | "Deftere ekle" üç cevabı | K | Öğrenmeye başla (Anki kartı) · Zaten biliyorum · Sonra öğren; Geri al; anlamsız kart yok; bağlam gerçek cümle | `okur-kelime`, `kayit.py kelime`, `anki.py gonder` |
| 3.9 | Öğrenecekler kuyruğu | K | Öncelik, park kuralı, tavan, "hiç düşürme". Kaynaklar arası round-robin yerine öncelik + eskilik sırası | `olc.py plan`, `kayit.py kuyruk` |
| 3.10 | Kelime durumları | K | Yedi durum kayıt + Anki'den türetilir; abartma yoklaması FSRS'e yazılmaz | `ortak.durumlar`, `okur-tekrar` |
| 3.11 | Kapsama hesabı | K | Tek tanım, kodda sayım | `olc.py olc`, §5 |
| 3.12 | Kelime tahmini ve seviye | K | Taban + açık bilinenler + kalıcı kartlar − açık bilinmeyenler, aralık, sürekli güncelleme, öner → dene → onayla. Pasif karşılaşma ve cognate bileşeni yok (Okur'da da fiilen 0) | `ortak.kelime_tahmini`, `kayit.py okuma-bitir/seviye` |
| 3.13 | Defter ve desteler | S | Deste düzeni Anki'de (`Okur::<Dil>` + istenirse alt desteler). Defter = `kayit.py durumlar` görünümü | `okur-kelime`, §6 |
| 3.14 | Tekrar (SRS) | K | Tekrarın kendisi Anki'de, FSRS ile. Okur'un 5 farkı öğrencinin uygulayacağı ayar önerisi | `okur-tekrar`, §7 |
| 3.15 | Alıştırmalar | S | Kendini dene, "Bu metnin kelimelerini çalış", abartma yoklaması. Hepsi isteğe bağlı, durum değiştirmez (yoklama hariç, o da yalnız iddiayı) | `okur-okuma`, `okur-tekrar` |
| 3.16 | Gramer | K | Sabit kural listesi `tools/gramer/<dil>.json` (AI kural icat etmez; açıklama ve sorular veriden, model yok). Her kural iki durumlu: Öğrenilmedi / Öğrendim. Öğrendim = kısa testi geçmek ya da "Bunu zaten biliyorum"; geçilemeyen test hiçbir şey yazmaz; "Geri al" tek satır. Zamanlama, farklı gün, hatırlatma yok; okumak, sohbet ve seviye testi durumu değiştirmez. Sıradaki kural = çalışma seviyesindeki ilk öğrenilmemiş kural (yoksa üst seviyelerdeki ilk), her kural her zaman açılır. Yalnız Gramer sayfasında ve hikâye isteğinde (en çok 1 kural, yazara ipucu) görünür. Kayıt: `veri/<dil>/gramer.jsonl`, yalnız `tools/gramer.py` yazar. Şimdilik yalnız İngilizce | `okur-gramer`, `tools/gramer.py` |
| 3.17 | İlerleme | K | Bu hafta, aktif gün, Ritim (seri değil), seviye tahmini, okuma geçmişi, "Nasıl hesaplanıyor?". Hız tahmini ve anılar yok | `okur-ilerleme`, `kayit.py ozet` |
| 3.18 | Sohbet ve Okur'a sor | S | Kişilerle yazışma, yeni kelime temposu, tek düzeltme. Hafıza yok. Okur'a sor = yapay zeka aracının kendisi; "Ne yapayım?" kodda | `okur-sohbet`, `okur-ilerleme` |
| 3.19 | Alfabe modülü | E | Büyük içerik; şu an EN + KO, Hangul modülü sonraki iş | - |
| 3.20 | Hazırlık, kendi metni, liste içe aktarma | S | Kendi metni (yapıştır, parçala, ölç) ve liste içe aktarma kuruldu. Hazırlık = örnek metnin bilinmeyenlerini `hazirlik` öncelikli kuyruğa almak | `okur-metin`, `okur-kelime` |
| 3.21 | Dışa aktarma ve yedek | S | Veri zaten açık JSON/JSONL; kartlar Anki'nin kendi dışa aktarımıyla | §4 |
| 3.22 | Prompt'lar | K | Yazar (AG-01) ve kontrolcü (AG-02) kuralları, cümle yardımcısı (AG-10), Anlamadım (AG-03), sohbet (AG-05/06) özleri skill'lerde | `okur-hikaye`, `okur-okuma`, `okur-sohbet` |

Sayım: 12 kuruldu, 7 sadeleşti, 3 ertelendi.

## 3. Okur ilkeleri burada nasıl korunuyor

- **Okumak SRS'i ilerletmez.** `anki.py` yalnız `createDeck`, `createModel`, `addNotes` yazar (kodda izin listesi); `answerCards`, `setDueDate`, `forgetCards` hiç çağrılamaz. Okuma, bakma, bitirme, sohbet, alıştırma Anki'ye not yazmaz. Tekrar yalnız Anki'de yapılır.
- **Kod ölçer, model yazar.** Kapsama `olc.py` tarafından belirteç sayılarak hesaplanır. Model yalnız dil bilgisi verir (çekimli biçim → lemma, yeni lemmanın frekans bandı); bunlar da kontrolcünün `etiket` kontrolünden geçer ve bir lemmaya ilk atanan bant kalıcıdır (sonraki hikâyede kolaylaştırmak için değiştirilemez). `kayit.py hikaye-kabul` ölçülmemiş, ölçümden sonra değişmiş (içerik özeti tutmuyor) ya da kontrolcüden geçmemiş taslağı reddeder.
- **Kanıtsız durum değişmez.** Kelime durumu yalnız açık olaylarla (öğrencinin cevabı, test, yoklama) ya da Anki tekrar sonucuyla değişir. Görmek, bakmak, bitirmek "biliyor" yazmaz. Bakmak yalnız "bilinmeyen kanıtı"dır.
- **Onaysız seviye değişmez.** Yerleştirme `--onay` olmadan yazılmaz. Okuma sonrası kanıt yeterse yalnız `seviye_oneri` yazılır; seviye `seviye --olay onay` ile, öğrenci "evet" deyince değişir. Kelime tabanı D188 kuralıyla (her bitmiş AI hikâyesinde ±%10 sınırlı) güncellenir; bu seviye değil, tahmin girdisidir.
- **Tek kaynak.** Kart, takvim, tekrar geçmişi: yalnız Anki. İddia, kuyruk, bakış, okuma, ölçüm: yalnız `veri/`. Durum, sayı, tahmin hiçbir yerde saklanmaz; `ortak.py` her seferinde olaylardan hesaplar. UI ve sohbet aynı komutu çağırır (`kayit.py ozet --json`).
- **Oyunlaştırma ve vaat dili yok.** Seri, puan, rozet, XP yok; "Ritim: N hafta" haftalık hedefi tutan hafta sayısıdır, kesintisiz seri değildir. Tahminler "≈" ve aralıkla. Öğrenciye "sen", Claude kendinden "ben/biz" diye söz etmez, "FSRS" gibi terim gösterilmez. Kelime durum adları sabit: Yeni · Öğreniyor · Tanıdık · Kalıcı · Biliyorsun · Öğreneceklerde · Zayıflayan.
- **Zorlamama.** Okuma sonrası her çalışma isteğe bağlı; Claude kendiliğinden test başlatmaz.

## 4. Veri yapısı ve UI veri sözleşmesi

### 4.1 Dosyalar

```
veri/
  profil.json                 ortak ayarlar + dil başına ayarlar (seviye YOK, ölçüm olaylarında)
  <dil>/                      her öğrenme kaydı dil anahtarlı klasörde (en, ko, ...)
    kelimeler.jsonl           kelime olayları (ekleme yapılan)
    okumalar.jsonl            okuma sonu olayları
    olcumler.jsonl            yerleştirme, taban güncellemesi, seviye öneri/onay/ret
    bantlar.json              lemma -> frekans bandı (dil verisi önbelleği; ilk atanan kazanır)
    hikayeler/<id>.json       kabul edilmiş hikâyeler ve kendi metinleri (ölçüm + kontrol sonucu içinde)
.cache/                       geçici: taslaklar, merdiven durumu, kontrolcü çıktısı (UI okumaz)
```

Bir dil klasörü `kayit.py dil-ekle --dil <kod>` ile açılır. Bütün zamanlar ISO 8601, saat dilimli (`Europe/Istanbul`). Gün 04:00'te döner, hafta Pazartesi başlar (`ortak.gun`).

### 4.2 `profil.json`

```json
{"surum": 1, "aktif_dil": "en", "aciklama_dili": "tr", "saat_dilimi": "Europe/Istanbul",
 "gun_donus_saati": 4, "tempo": "dengeli", "haftalik_hedef_gun": 4,
 "ilgi_alanlari": ["seyahat", "psikoloji"], "hedef": {"birincil": "dizi_film", "ikincil": ["seyahat"]},
 "diller": {"en": {"eklenme": "2026-11-15T10:00:00+03:00", "asama": "okur", "zorluk": "rahat",
                   "uzunluk": "kisa", "deste": "Okur::English"}}}
```
`tempo`: hafif/dengeli/yogun (haftalık hedef 3/4/5 gün). `zorluk`: rahat (%97–98) / orta (%95–96) / destekli (%92–94) / zorlayici (%90). `uzunluk`: kisa/orta/uzun (≈3/7/12 dk). `asama`: okur | baslangic.

### 4.3 `kelimeler.jsonl` (bir satır bir olay)

Ortak alanlar: `id` (12 hex), `t` (zaman), `olay`, `lemma` (küçük harf), `kaynak`. İsteğe bağlı: `yuzey` (metindeki biçim), `anlam` (bağlamdaki Türkçe anlam), `cumle` (gerçek karşılaşma cümlesi), `kaynak_id` (hikâye id), `not`, `deste`.

| olay | anlamı | durum etkisi |
|---|---|---|
| `bakildi` | okurken/sohbette anlamına baktı | yok; kapsamada bilinmeyen kanıtı |
| `bilmiyorum` | testte "Bilmiyorum" | tahminden düşer (taban içiyse) |
| `biliyorum` | "Zaten biliyorum" / testte eşik üstü "Biliyorum" / içe aktarma | Biliyorsun |
| `yeniden_ogren` | iddiayı geri al | iddia kalkar |
| `yoklama` | abartma yoklaması, `dogru` true/false | yanlışsa iddia kalkar |
| `sonra` | "Sonra öğren" (Öğrenecekler'e) | Öğreneceklerde |
| `kuyruktan_cik` | Öğrenci kuyruktan çıkardı | kuyruktan çıkar |
| `ogren` | "Öğrenmeye başla"; `anlam` zorunlu, `anahtar` = `<dil>:<lemma>:<anlam-kısa>` | Anki'ye gönderilene kadar karta_bekliyor |
| `kart_eklendi` | yalnız `anki.py` yazar: `anahtar`, `not_id`, `deste`, `birlesti` | Anki aşaması geçerli olur |
| `iptal` | Geri al: `hedef_id` olayı yok sayılır | hedef olay hiç olmamış sayılır |

`kaynak` değerleri: hikaye, kendi, sohbet, test, kullanici, ice_aktarma, bitis, yoklama, manuel, hazirlik, seri, hedef, baslangic. Kuyruk önceliği: manuel 0 · hazirlik 0,5 · seri 1 · hedef 2 · diğer 3.

Görünen durum (öncelik sırasıyla): açık iddia → `biliyorsun`; Anki kartı varsa en yüksek kartın aşaması (`yeni`, `ogreniyor`, `tanidik`, `kalici`; vadesi geçmiş ve R<0,8 ise `zayiflayan`; hepsi askıdaysa `askida`); gönderilmemiş `ogren` → `karta_bekliyor`; kuyrukta → `ogreneceklerde`; yoksa durum yok (yalnız bakılmış olabilir).

### 4.4 `okumalar.jsonl`

```json
{"id": "...", "t": "...", "olay": "bitti", "hikaye_id": "en-20261115-103000", "sure_dk": 6,
 "bakilan": ["bench"], "anlamadim": ["p2s3"], "nasildi": "kolay|tam|zor|null",
 "tekrar_okuma": false, "kartlasan": [], "kart_adaylari": ["platform"], "kapsama": 97.4}
```
`sure_dk` hikâye kabulünden bitişe geçen süredir (≤90 dk tavan; 180 dk'yı aşarsa null, ara verilmiş sayılır). `bakilan` aynı hikâyedeki `bakildi` olaylarından türetilir. Bir hikâye ilk `bitti` olayıyla bitmiş sayılır; sonrakiler `tekrar_okuma: true`.

### 4.5 `olcumler.jsonl`

| olay | alanlar |
|---|---|
| `yerlestirme` | `kelime_tabani`, `kelime_seviyesi`, `gramer_seviyesi`, `okuma_seviyesi` (düşük olan), `yontem` (merdiven / hic_bilmiyorum), `donusler`, `sahte_evet` |
| `taban_guncelleme` | `sebep` (okuma), `hikaye_id`, `once`, `sonra`, `carpan`, `gozlenen`, `beklenen` |
| `seviye_oneri` / `seviye_onay` / `seviye_ret` | `beceri` (kelime/gramer/okuma), `seviye`, `once` |

Geçerli seviye = son yerleştirme + sonraki onaylar; geçerli taban = son yerleştirme ya da güncelleme. Eski `zorluk_ofseti` satırları dosyada durabilir, hesaba girmez; zorluk yalnız profildeki ayardır.

### 4.6 `hikayeler/<id>.json`

```json
{"surum": 1, "id": "en-20261115-103000", "dil": "en", "olusturma": "...",
 "baslik": "The Last Train", "tur": "tek|bolumlu|kararli|egitici|bilgilendirici|kendi",
 "konu": "seyahat", "seviye": "A2", "uzunluk": "kisa", "parca": null,
 "plan": {"kelime_hedefi": 240, "hedef_kapsama": 97, "alt_sinir": 95.5, "hedef_kullanim": 2, "yeni_butcesi_K": 3},
 "hedef_kelimeler": ["platform", "whistle"], "hedef_anlamlar": {"platform": "peron", "whistle": "düdük"},
 "tekrar_kelimeleri": [], "paragraflar": [["Cümle 1.", "Cümle 2."], ["..."]],
 "lemmalar": {"runs": "run"}, "ozel_adlar": ["Anna"], "bantlar": {"bench": "B1", "the": "islev"},
 "seri": {"id": "en-...", "bolum": 1, "ozet_tr": "Şimdiye kadar olanlar..."},
 "secenekler": [{"id": "a", "etiket": "...", "ipucu": "..."}],
 "olcum": {"kapsama": 97.4, "uyum": "Rahat", "kelime_sayisi": 236, "yeni_kelime_sayisi": 6,
           "bilinmeyen_lemmalar": [{"lemma": "platform", "sebep": "hedef", "sayi": 2, "bicimler": [], "cumleler": ["p2s1"]}],
           "hedef_kullanim": {"platform": 2}, "karar": "kabul", "taslak_ozeti": "...", "...": "..."},
 "kontrol": {"karar": "pass|fix_inline", "kontroller": [{"id": "level", "gecti": true, "kanit": ""}]}}
```
Cümle id'si konumdan gelir: `p<paragraf>s<cümle>`, ikisi de 1'den. Okunma durumu dosyada saklanmaz (`okumalar.jsonl`'den). `seviye`, `uzunluk` kendi metinlerinde null olabilir.

### 4.7 UI ne okur

UI hesap yapmamalı; aynı sayıyı göstermek için hesaplanmış görünümleri araçlardan alır, ham içeriği dosyadan okur.

| Ekran | Kaynak |
|---|---|
| İlerleme (seviye, tahmin + açıklama, bu hafta, Ritim, aşama sayıları, bugünkü Anki kuyruğu, günlük tekrar, sıradaki) | `python3 tools/kayit.py ozet --dil <dil> --json` |
| Hikâye listesi | aynı çıktının `hikayeler.liste` alanı, ya da `veri/<dil>/hikayeler/*.json` |
| Hikâye okuma görünümü | `veri/<dil>/hikayeler/<id>.json` (`paragraflar`, `olcum`, `hedef_kelimeler`) |
| Kelimeler (durum, anlamlar, bağlamlar, kartlar) | `python3 tools/kayit.py durumlar --dil <dil>` (`--anki-yok` ile hızlı; Anki okunmadığında kartlı kelimenin durumu son başarılı Anki okumasının anlık görüntüsündeki aşamadan gelir ve yanıtta `anki_anlik: {t, kelime}` bulunur; görüntü yoksa kartlı kelime "yeni" görünür, alan yok) |
| Okuma geçmişi | `ozet --json` → `okuma_gecmisi`, ham hâli `veri/<dil>/okumalar.jsonl` |
| Anki ayrıntısı | `python3 tools/anki.py ilerleme --dil <dil>` ve `anki.py kartlar --dil <dil>` |

`ozet --json` üst alanları: `surum, dil, dil_adi, olusturma, gun, hafta_basi, seviye{kelime,gramer,okuma,kaynak,t} | null, kelime_tahmini{deger,alt,ust,aciklama,bant} | null, zorluk{on_ayar,kapsama_hedefi}, kelimeler{yeni,ogreniyor,tanidik,kalici,zayiflayan,biliyorsun,ogreneceklerde,karta_bekliyor,askida}, toplam_kayitli_kelime, anki{durum, deste, bugun{yeni,ogrenme,tekrar,toplam}, bugun_cozulen_kart, yarin_vadeli, kelime_asamalari, gunluk_tekrar[{gun,tekrar,sure_dk,farkli_kart,dugmeler[4]}], hafta_farkli_kart}, bu_hafta{aktif_gun,hedef_gun,biten_metin,okuma_dk,tekrar_dk,tekrar_edilen_kart,ilk_hafta}, ritim_hafta, hikayeler{toplam,biten,yarim,liste[]}, okuma_gecmisi[], acik_seviye_onerisi, siradaki[{eylem,metin}]`. `anki.durum` "erisilemedi" ise Anki alanları yoktur; UI bunu "Anki kapalı" diye gösterir, sayı uydurmaz. Değer yoksa null gelir; UI "henüz tahmin yok" der.

Doğrudan AnkiConnect okumak isteyen UI için (salt okunur, `127.0.0.1:8765`, sürüm 6) sorgular: Okur kartları `"note:Okur Kelime" "Dil:<dil>" -"deck:OKUR-TEST"`; bugünkü kuyruk `getDeckStats` (`Okur::<Dil>`: new_count + learn_count + review_count); bugün çözülen `... rated:1`; yarın `... prop:due=1`; zayıflayan `... is:review prop:due<0 prop:r<0.8`; tekrar geçmişi `cardReviews` (her `Okur::<Dil>` destesi ve alt destesi ayrı, alt desteleri taramaz). Aşama kuralı `anki.py _asama`: askıda 0, yeni 1, öğrenme/yeniden öğrenme ya da aralık <3 gün 2, <21 gün 3, ≥21 gün 4.

Bir "aktif gün": o gün bitmiş metin var ya da okuma + tekrar dakikası ≥5. "Ritim" haftalık hedef gün sayısını tutan haftaların sayısıdır.

## 5. Kapsama ve lemmatizasyon

Paket kurulamadığı için lemmatizasyon iki parçaya bölündü:

1. **Kod** metni belirteçlere ayırır (`[^\W\d_]+` ve iç kesme/tire; sayı ve noktalama hariç; Korece eojeol bütün kalır), sayar, kararı verir.
2. **Model** taslakta yalnız dil verisi verir: `lemmalar` (yalnız lemmadan farklı biçimler: `"ran": "run"`, `"학교에": "학교"`), `ozel_adlar`, ve önbellekte bandı olmayan her lemma için `bantlar` (A0…C2 ya da `islev`). Bandsız lemma kalırsa `olc.py` 4 koduyla durur ve listeyi verir.

Bant, Okur'un kelime bantlarıdır (A0 0–250 … C2 8.000–12.000; lemmanın sıklık sırasına göre). Bilinen sayma kuralı (Okur §3.11 sırası):
- özel ad, `islev` → bilinen; bu metnin hedef kelimeleri → her zaman bilinmeyen;
- Biliyorsun, Öğreniyor, Tanıdık, Kalıcı, Zayıflayan → bilinen (Öğreniyor anlaşılmış sayılır);
- Yeni kart, karta_bekliyor, Öğreneceklerde, askıda, bakılmış ya da testte bilinmeyen → bilinmeyen;
- diğerleri bantla: bandın orta noktası (A2 için 750) ≤ kelime tahmini ise bilinen; bandsız ya da tahmin yoksa bilinmeyen.

Kapsama = bilinen belirteç / bütün belirteç, bir ondalık. Kabul (D188/D190): kapsama ≥ hedef − 1,5 (500 kelime altı) ya da hedef − 1,0 ve her hedef en az 2 (≥500 kelimede 3) kez. Daha kolay hikâye hep kabul. 2 revize turundan sonra (`--son-tur`) kapsama kaçırması kabul edilir, gerçek değer yazılır; başarısızlık yalnız kontrolcü reddinden gelir.

Bias önlemleri ve bant kuralı:
- **Yazar önbelleği ezemez:** bir lemmaya önbellekte (`bantlar.json`) bant varsa taslaktaki farklı bant yok sayılır; ölçüm çıktısında `bant_catismasi` (`{lemma: {taslak, onbellek}}`) olarak görünür. Böylece yazar sonraki hikâyede kelimeyi "kolaylaştıramaz".
- **Kontrolcü önbelleği ezer:** kontrolcünün `bant_duzeltmeleri` (bağımsız rol) hem ölçümde hem `hikaye-kabul`'de önbelleğin önüne geçer; değişen kayıtlar `kontrolcu_bant_duzeltmesi` alanında raporlanır. Merdiven testinden gelen bantlar (sorulan sıklık sırasından atanır, kelimenin gerçek sıklığı olmayabilir) bu yolla düzeltilebilir; sessiz yok sayma kalmadı.
- **Yerleşik işlev kelimeleri:** İngilizcede kapalı sınıf kelimeler (artikel, zamir, edat, bağlaç, yardımcı ve kip fiiller, `don't`, `it's` gibi kısaltmalı biçimler; `ortak.ISLEV["en"]`) etiketsiz `islev` sayılır; `bantlar.json`'daki kayıt bunu ezer. Başka dillerde liste yok: model `islev` etiketini taslakta verir (bugünkü davranış).
- **Kontrolcü en çok 2 tur:** kod üçüncü `--kontrol` çağrısını reddeder. Kontrolcü onayı metnin özetine bağlıdır (`kontrol.metin_ozeti`); onaylı metinde bant düzeltmesinden doğan kapsama kaçırması yeni revize açmaz, gerçek değerle kabul edilir (D190). Metin onaydan sonra değişirse `hikaye-kabul` reddeder.
- Yeni bantlar ve lemma eşlemeleri kontrolcünün `etiket` kontrolünden geçer; kontrolcünün kanıt alıntısı metinde birebir yoksa bayrak yok sayılır; düzeltmeleri kod uygular (`once` metni birebir tutmalı) ve yeniden ölçer.

## 6. Anki tasarımı

### 6.1 Desteler
- Gerçek kullanım: `Okur::<Dil>` (`Okur::English`, `Okur::Korean`); profilde dil başına `deste`. Öğrenci isterse alt deste (`Okur::English::Dizi`); takvim karta aittir, desteye değil.
- Denemeler: `OKUR-TEST`. Anahtarı `test:` önekli olduğu için gerçek kartla çakışmaz; Okur sayımlarına girmez.
- `anki.py` başka desteye yazmayı reddeder. `ENGLISH`, `TIP`, `Default` ve mevcut modellere hiç yazılmaz; Okur sorguları `note:"Okur Kelime"` ile sınırlıdır (yalnız `anki.py sorgu` elle verilen bir sorguyu salt okunur sayar).
- 250'lik parçalama yok (ANKI projesinden bilinçli sapma): Okur'da deste düzeni öğrenciye ait, takvim karttadır.

### 6.2 Note type `Okur Kelime`
Alanlar (sıra önemli; ilk alan duplicate kontrol alanıdır): `Anahtar` (`en:run:kosmak`), `Kelime` (lemma), `Cumle` (gerçek karşılaşma cümlesi, kelime `<b>` ile), `Anlam` (bağlamdaki Türkçe anlam), `Lemma`, `Dil`, `Kaynak` (hikâye başlığı), `Not`, `Ses` (`[sound:...]` etiketleri: önce kelime, sonra cümle).

Tek kart türü `Tanıma` (Okur: kart türü sabit, tanıma; cloze ve ters kart yok):
- Ön: `{{#Cumle}}<div class="cumle">{{Cumle}}</div>{{/Cumle}}<div class="kelime">{{Kelime}}</div>{{Ses}}`
- Arka: `{{FrontSide}}<hr id=answer><div class="anlam">{{Anlam}}</div>` + isteğe bağlı `Not` ve `Kaynak`.
- CSS gece moduyla birlikte `anki.py` içinde (`CSS`). Model yoksa ilk eklemede `createModel` ile kurulur; varsa ve alanları farklıysa araç durur.

### 6.3 Etiketler
`okur`, `okur-<dil>`, `kaynak-<kaynak>` (hikaye, bitis, kullanici, ice_aktarma, sohbet...), hikâyeden geldiyse `hikaye-<id>`; denemede `okur-test`.

### 6.4 Duplicate kontrolü
Üç katman: (1) `Anahtar` = dil + lemma + anlamın ilk karşılığının ASCII kısaltması; aynı lemma + aynı anlam aynı anahtardır. (2) `canAddNotesWithErrorDetail` ile Anki'nin kendi ilk alan kontrolü, kapsam bütün koleksiyon, yalnız bu model (`duplicateScope: collection`, `checkAllModels: false`). Bu, ANKI projesindeki "yalnız hedef deste" zaafını kapatır. (3) Önceden `Lemma` alanıyla arama: aynı lemmanın başka anlamlı kartı varsa (`ayni_lemma_baska_anlam`) rapor edilir; Claude anlamlar aynıysa eklemekten vazgeçer. Duplicate bulunursa yeni kart açılmaz, `kart_eklendi` olayı mevcut not id'siyle `birlesti: true` yazılır.

### 6.5 Anki kapalıyken
`anki.py` önce `version` dener; cevap yoksa `open -g -a Anki` (arka planda) ile açıp 2 sn aralıkla 40 sn bekler. Yine yoksa 3 koduyla çıkar. Yerel kayıt zaten yazılmıştır: `ogren` olayı `karta_bekliyor` durumunda kalır, sonraki `anki.py gonder` (ya da "kelimelerimi Anki'ye ekle") gönderir. TSV dosyası yerine bu bekleme kuyruğu kullanılır; hiçbir kelime kaybolmaz. Ölçüm Anki'siz de çalışır (kartlı kelimeler aşamasız, bilinmeyen sayılır; sonuç `anki: erisilemedi` diye işaretlenir).

### 6.6 Ses (edge-tts, etkin)
- edge-tts 7.3.1 (öğrenci onayıyla yükseltildi, koordinatör çalıştırdı). Yol `shutil.which("edge-tts")`, yoksa `~/.local/bin/edge-tts`.
- Her yeni kart için iki ses: kelime (lemma) ve, varsa ve ≤300 karakterse, bağlam cümlesi. İkisi de `Ses` alanına gömülür; ön yüzde `{{Ses}}` ile çalar (Anki sırayla: kelime, cümle).
- Dosya: `.cache/tts/tts_<dil>_<hash8>.mp3`; hash = ses + hız + metin (aynı metin aynı ad, farklı cümle farklı ad; kelime adıyla çakışma yok). AnkiConnect `addNotes` içindeki `audio: [{path, filename, fields: ["Ses"]}]` ile gömülür, AnkiConnect dosyayı `collection.media` içine kopyalar; geçici dosya hemen silinir.
- Ses yalnız gerçekten eklenecek notlar için üretilir (duplicate için üretilmez).
- **Başarısızlık kartı durdurmaz:** edge-tts yoksa, hata verirse (ör. 403, yanlış ses adı), 30 sn'de bitmezse ya da boş dosya üretirse o parça atlanır ve kart sessiz eklenir. Anki sesli notu reddederse not sessiz yeniden denenir. Sonuçtaki `ses` alanı ne olduğunu söyler (`["kelime", "cumle"]` ya da `"kelime: yok (sebep)"`).
- Ayar dil başına profilde: `ses` (varsayılan en `en-US-AriaNeural`, ko `ko-KR-SunHiNeural`, diğerleri `ortak.SESLER`), `ses_hizi` (`-10%`), `ses_acik` (true). Kapatmak: `kayit.py ayarla --dil en --anahtar ses_acik --deger hayir`; tek seferlik: `anki.py gonder --sessiz`.
- Var olan sessiz kartlara sonradan ses eklemek (`storeMediaFile` + alan güncelleme) kurulmadı; izin listesinde değil.

## 7. Öğrenci için önerilen Anki ayarları (uygulanmadı)

`Okur::English` (ve her `Okur::<Dil>`) için ayrı bir seçenek grubu ("Okur") açıp şunları ayarlaman Okur'un tasarımına en yakın davranışı verir. Araç deste ayarına dokunmaz.

1. FSRS açık (Deck Options → FSRS). Okur'un zamanlayıcısı "FSRS-6 açık Anki"dir.
2. Desired retention 0,90 (hafif 0,85 · sıkı 0,95).
3. New cards/day: çok yüksek (ör. 9999). Okur'da günlük yeni kelime sınırı yok; yeni kelime sayısını hikâyeler belirler. "New cards ignore review limit" açık.
4. Maximum reviews/day 200.
5. Learning steps `1m 10m`, relearning steps `10m`, maximum interval 36500.
6. Bury new siblings / review siblings / interday learning siblings: açık (Okur farkı D1: kardeş gömme açık).
7. Leech threshold 8, leech action "Tag only" (Okur farkı D2: kart devam eder, uyarılır).
8. "Next day starts at" 4 saat (Preferences). Okur'la aynı gün sınırı.
9. ≥400 tekrar birikince FSRS "Optimize" düğmesine bas (Okur farkı D4, otomatik optimizasyonun elle karşılığı).
10. AnkiWeb senkronu öğrencinin kararıdır; araç `sync` çağırmaz.

## 8. Araçlar (özet)

Bütün araçlar `python3 tools/<ad>.py <komut> --help` ile kendini anlatır. Çıkış kodları bütün araçlarda aynı: 0 tamam/kabul · 1 iş kuralı sonucu (revize gerekli, bir kısmı eklenemedi, ölçülmemiş taslak, `banka_bitti`, kart ya da soru numarası uyuşmuyor) · 2 kullanım ya da veri hatası · 3 Anki'ye ulaşılamadı · 4 etiket gerekli (bandsız lemma). `OKUR_VERI` ortam değişkeni veri klasörünü değiştirir (deneme için). `OKUR_CACHE` önbellek kökünü değiştirir (merdiven ve gramer durumu, ses, kendi metni parçaları; varsayılan `.cache/`; göreli yol proje köküne göre; `.cache/` dışına çıkan, boşluk ya da `=` içeren değer 2 koduyla reddedilir). Arayüz deneme modunda `OKUR_CACHE=.cache/deneme-<veri klasörü>` verir; böylece gerçek merdiven durumu ezilmez. Testler: `python3 tools/test_araclar.py` (kopya veri, Anki'siz, model çağrısız).

**Deneme modu:** `OKUR_VERI=veri-deneme OKUR_DESTE_KOK=OKUR-TEST` ile (tek yol; `veri-deneme/` deneme ve UI doğrulaması için kalır; `OKUR_VERI` boşluk ya da `=` içerirse araçlar 2 koduyla durur) bütün kart yazmaları `OKUR-TEST::<Dil>` altına gider (anahtar öneki `deneme:`) ve `kartlar`, `ilerleme`, `ozet`, `durumlar` yalnız `OKUR-TEST::*` kartlarını okur; gerçek `Okur::` kartları sayılmaz.
Varsayılan `OKUR_DESTE_KOK=Okur`: davranış aynı, `OKUR-TEST` (ve alt desteleri) hariç tutulur; başka bir değer 2 koduyla reddedilir.

| Araç | Komutlar |
|---|---|
| `anki.py` | `durum`, `kartlar`, `ilerleme`, `gonder` (çıktıda `ozet: {eklendi, zaten_var, hata, sessiz}`), `ekle` (deneme, varsayılan OKUR-TEST), `sorgu` |
| `olc.py` | `plan`, `olc` (`--kontrol`, `--son-tur`), `metin`, `merdiven baslat/cevap/bitir/kovalar` (`--banka`: kelimeyi araç bankadan seçer, çıktıda `sahte`/`rank` yok; `--kart-no`), `gramer baslat/cevap` (soruları banka verir, kuralı kod uygular) |
| `kayit.py` | `dil-ekle`, `profil`, `ayarla`, `kelime` (`--json -` ile toplu), `geri-al`, `durumlar`, `kuyruk`, `yerlestirme --onay\|--onizleme`, `seviye`, `hikaye-kabul`, `goster` (`--idli`, `--json`), `okuma-bitir` (çıktıda `sayilar`, varsa `zorluk_onerisi {yon, once, sonra, metin}`; yazmaz), `ozet` (`anki.bugun.tahmini_dk`) |

Formüller (kodda): uzunluk = dakika × seviye hızı (A0/A1 65, A2 80, B1 100, B2 120, C1/C2 145) × dil çarpanı (KO 0,85), 5 bitmiş metinden sonra kendi medyan hızın; kapsama hedefi = profildeki zorluğun ön ayar alt ucu (90–98); hedef tavanı = ⌊kelime × (100 − alt sınır)/100 / kullanım⌋, kuyruk doluysa ≥1; K = kelime × (100 − hedef)/100 − hedef belirteçleri, 0–30; merdiven: log₂ rank, sıklık sırası 8–12.000 arasında kırpılır (üst sınır C2 bandının sonu, proje sahibi kararı 2026-11-21; önceden 9.000), başlangıç 800, adım 1, dönüşte yarı (en küçük 0,125), 5. karttan sonra her 6. kart sahte, bitiş 30 kart ya da (adım ≤0,125 ve ≥20 gerçek), tahmin = dönüş ortalaması (≥4 dönüşte ilki atılır) → 2^x × max(0,4, 1 − 0,15·sahte evet); merdiven bankası: 22 yarım oktavlık kova [2^(k/2), 2^((k+1)/2)), k = 6..27 (8-11, 11-16, … 8.192-11.585, 11.585-12.000), kova başına 12 gerçek kelime + 24 sahte; kelime = rank'i içeren kovadan bu testte ve `kullanilan`'da olmayan ilk kelime, kova tükenirse en yakın kova; gramer testi (A1–C2, en çok 8 soru): kelime seviyesinden başlar (A0 → A1), bir seviyede 2 yanlış (Bilmiyorum yanlış sayılır) → bir alt seviye, ≥3 soru ve ≥%70 doğru → bir üst seviye (C2'de geçerse C2), 8 soruda ya da seviyede soru kalmadan karar yoksa geçilen en yüksek seviye (hiç yoksa başlangıcın bir altı); Anki dakika tahmini = kart × 8 sn, dakikaya yuvarlanır, kart > 0 ise en az 1; sürekli güncelleme çarpanı clamp(((gözlenen+1)/(beklenen+1))^−0,6, 0,9, 1,1), en az 40 hedef dışı lemma (2026-12-19, W1-E: gözlenen yalnız beklenenle aynı kümeden sayılır: taban üstü ya da bantsız, işlev değil, bilinen değil, hedef değil; bant içi ya da işlev kelimesine bakış tabanı oynatmaz; Anki kapalıyken kartlı kelime kapsama, plan, tahmin ve `durumlar` komutunun görünen durumunda son başarılı Anki okumasının anlık görüntüsüyle sayılır, `.cache/anki-anlik-<dil>.json`; özetin aşama sayıları yine null); "Nasıldı?" önerisi: cevaplı son okumalar (yeniden okuma ve kendi metni hariç, "Geç" seriyi bozmaz) aynı "Kolaydı" ya da "Zordu" ise ve seri uzunluğu çiftse (2, 4, ...) tek öneri; merdiven rahat → orta → destekli → zorlayıcı, uçta öneri yok.

## 9. Kararlar ve sapmalar

1. **Bitişte hedef kelimeler kendiliğinden kart OLMAZ, önce sorulur** (karar sahibi proje sahibi, 2026-11-15: "Hayır, önce sor"; Okur kodundaki 2026-10-19 otomatik davranışının yerine geçer). `okuma-bitir` Öğrenecekler'de olup metinde geçen hedefleri `kart_adaylari` olarak listeler (lemma, anlam, bağlam cümlesi), hiçbir olay ya da kart yazmaz; `okumalar.jsonl`'de `kartlasan` artık hep boş, `kart_adaylari` yeni alan. Kart yalnız öğrencinin açık "Öğrenmeye başla" cevabıyla (`kelime --olay ogren`, kaynak `bitis` + `anki.py gonder`) oluşur; cevapsız kelime kuyrukta kalır. Ayar bırakılmadı (en basit çözüm; otomatik yol koddan çıkarıldı).
2. **Kapsama ön ayarları ve etiketler [U1]'den** (Rahat %97–98 varsayılan), prototipin %98/96/94/92 değerleri değil. Kabul bandı D188/D190 (kolay hep kabul).
3. **Ret metni:** kontrolden geçmeyen hikâye için "Hikâye hazırlanamadı. Seçimlerin duruyor; tekrar deneyebilirsin." ([U1]); kod metni "istenen zorlukta çıkmadı" D190 sonrası anlamsız (kolay her zaman kabul).
4. **Aşama sınırları aralıkla (interval) hesaplanır**, FSRS kararlılığıyla (S) değil: AnkiConnect `cardsInfo` kararlılığı vermez ve FSRS kapalıyken de çalışmalı. Eşikler aynı (3 ve 21 gün). Zayıflayan için Anki'nin `prop:r<0.8` araması kullanılır (FSRS kapalıysa 2 günden fazla gecikmiş tekrar kartı).
5. **Kontrolcüye 7. kontrol `etiket` eklendi** (lemma eşlemesi ve bant doğruluğu), çünkü burada sözlük paketi yok ve bu etiketler kapsamayı etkiliyor. Kontrolcü Okur'daki gibi farklı model ailesi değil, temiz bağlamlı ayrı bir alt ajan (`sonnet`); farklı aile bu ortamda yok.
6. **"Okuyarak bulalım" tanı metni kurulmadı;** her bitmiş AI hikâyesi aynı işi sürekli güncellemeyle yapar (D188 katman 2). Gramer seviyesi sabit soru bankası olmadan ≤8 soruluk kısa testle bulunur ve onaylanır.
7. **Kuyrukta round-robin yok:** öncelik + eskilik sırası. Basit ve "hiç düşürme" ilkesini korur.
8. **"Öğrenmeye başla" var olan "biliyorum" iddiasını kaldırır** (Okur kodunda kaldırmıyordu ve kelime "Biliyorsun" kalıyordu; bu bir hata gibi duruyor).
9. **Bakılan kelime, kart ya da "biliyorum" olmadıkça kapsamada bilinmeyen kalır** (Okur'un logit −1,2'sinin basit hâli; zamanla sönme yok). Sonuç: kapsama biraz temkinli hesaplanır.
10. **Tekrar kelimeleri (≤6) gerçekten hikâyeye verilir** (Okur'da sözleşmede vardı ama doldurulmuyordu): Anki'de vadesi gelmiş, aralığı en kısa 6 tekrar kartı.
11. **Okuma süresi** hikâye kabulünden bitişe geçen süredir; gerçek etkin süre ölçülemez.
12. **Hazır hikâye, ön üretim yok** (D188). İlk hikâye yerleştirme onayından hemen sonra önerilir ve istenirse yazılır.
13. **Durum dosyası:** `DURUM.md` koordinatörün; bu proje kendi `.workflow/STATE.md`'sini kurmadı.
14. **Ses:** ANKI projesi sesi `Front` alanına gömüyordu; burada ayrı `Ses` alanı var ve cümle sesi de eklenir. Ses hatası kartı engellemez.
15. **ANKI projesinden sapmalar:** markdown SRS kuyruğu yok, 250'lik deste parçalama yok, `Basic Card` modeli kullanılmadı, `curl` yerine Python istemcisi, `/tmp` yerine `.cache/`.

## 10. Öğrenciye sorulacaklar

1. ~~Okuma bitince hedef kelimeler otomatik kart olsun mu?~~ **Cevaplandı** (proje sahibi, 2026-11-15): "Hayır, önce sor". Uygulandı, bkz. §9 madde 1.
2. Kart sesi varsayılan açık (kelime + cümle, %10 yavaş). Hız ya da ses seçimi uygun mu? Yalnız kelime sesi mi tercih edersin?
3. §7'deki Anki ayarlarını (FSRS, yeni kart sınırı, kardeş gömme, gün başlangıcı 04:00) kendin mi yaparsın, yoksa bir sonraki aşamada aracın bu ayarları yalnız "Okur" seçenek grubunda yapması için izin verir misin?
4. AnkiWeb senkronu: kartlar telefonda da görünsün diye senkron istersen Anki'nin kendi senkron düğmesini mi kullanırsın? (Araç senkronlamaz.)
5. Korece için alfabe (Hangul) modülü ve başlangıç dersleri ertelendi; hangisi önce gelsin?
6. Okuma süresi kabaca ölçülüyor (hikâye gösteriminden "bitirdim"e). Yeterli mi?

## 11. UI (yerel arayüz)

- Açma: `python3 ui/sunucu.py` → http://127.0.0.1:8770 (yalnız 127.0.0.1, `--port` ile değişir). Deneme: `OKUR_VERI=veri-deneme OKUR_DESTE_KOK=OKUR-TEST python3 ui/sunucu.py`; ortam değişkenleri araçlara aynen geçer, sayfada "deneme verisi" etiketi çıkar. Kapatma: Ctrl+C ya da süreci durdur. Skill: `okur-arayuz`.
- Dosyalar: `ui/sunucu.py` (stdlib `http.server`), `ui/index.html`, `ui/app.js`, `ui/stil.css`; CDN, framework, paket yok, çevrimdışı çalışır. Açık ve koyu tema, telefon genişliğinde taşmaz. Ekran görüntüleri `ui/ekran/` (tam deneme verisiyle: ilerleme, hikâyeler, hikâye okuma, kelimeler, telefon+koyu, boş veri).
- Uç noktalar (yalnız GET; başka yöntem 405): `/api/baglam` (deneme, deste kökü, veri klasörü, `kayit.py profil`) · `/api/ozet?dil=` (`kayit.py ozet --json`) · `/api/kelimeler?dil=` (`kayit.py durumlar`) · `/api/hikaye?dil=&id=` (`veri/<dil>/hikayeler/<id>.json`; id biçimi doğrulanır).
- UI hesap yapmaz; §4.7 sözleşmesine uyar. Tek yerel işlem hikâye metninde hedef kelimeleri işaretlemek (belirteç + `lemmalar` eşlemesi, sayım yok). Anki kapalıysa ("erisilemedi") kart alanlarını göstermez, bunu yazar; tahmin yoksa "henüz tahmin yok", profil boşsa "başlayalım" yönlendirmesi.

## 12. Sadeleştirme (karar 14, 2026-12-19): var olan davranış

- **Zamanlama yalnız Anki'de.** Uygulama hiçbir şeyi zamanlamaz: gramerde farklı gün, hatırlatma ya da tekrar yok; kelimede yoklama beklemesi yok (bkz. 3.16).
- **Zorluk yalnız öğrencinin ayarı**; otomatik ofset kalktı (`kayit.py ofset` ve `/api/zorluk/ofset` yok). Kelime tahmini (±%10 güncelleme) aynen duruyor.
- **İkinci model kontrolü yalnız modelin serbest ürettiği öğretici içerikte:** hikâye (kontrolcü), seviye testi kelime bankası, seviye testinin modelle üretilen gramer yerleştirme soruları (C1/C2) ve "Bildiklerimi sına" soruları (`kontrol2.banka_kontrol`, `kontrol2.soru_kontrol`; roller `kontrol2_banka`, `kontrol2_soru`). Kontrol model hatasıyla biterse içerik gösterilmez: "Şu an kontrol edilemedi; biraz sonra tekrar dene." Gramer açıklaması ve gramer testi sabit veriden gelir ve kodla puanlanır; kelime önerisi, sözlük, cümle yardımı, sohbet ve asistanda ikinci kontrol yok.
- **Ön yükleme şeritleri:** `onyukleme` (3 işçi, kelime sözlüğü ön yüklemesi), `anlik` (dokunuş, cümle yardımı, yoklama sorusu), `sohbet` (sohbet ve asistan), `kisa`, `uzun`, `anki`. Dokunuş ön yüklemenin arkasında beklemez.
- **"Sor" asistanı:** her ekranda tek düğme ve panel, sunucuda tek uç `POST /api/asistan`. Bağlam: okumada hikâye (+ seçili cümle), gramer kuralında kural, başka ekranlarda seviye ve ekran adı. Kayıt yazmaz, konuşma yalnız sayfa belleğinde (rota değişince sıfırlanır), ölçüm ve yoklamada gizlidir.
