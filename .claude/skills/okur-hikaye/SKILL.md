---
name: okur-hikaye
description: Seviyeye göre yeni bir hikâye ya da metin yazıp ölçerek göstermek için kullan. Öğrenci "bana hikaye yaz", "yeni hikaye", "sıradaki metin", "sonraki bölüm", "bu kelimelerle hikaye yaz", "daha kolay bir metin", "bilgilendirici bir metin yaz" ya da "seviye önerisini bir hikayeyle dene" dediğinde çalışır. Hikâye öğrencinin bildiği kelimelerle ve Öğrenecekler kuyruğundan hedef kelimelerle yazılır; kapsamayı kod ölçer, ayrı bir kontrolcü denetler.
---

# Hikâye üretimi (yaz → ölç → revize → kontrol → kabul → göster)

Sen yazarsın; kapsamayı asla tahmin etme ya da beyan etme. Sayıyı yalnız `olc.py` verir. Kontrolden geçmeyen hikâye gösterilmez.
Yazar rolü için oturum modeli Sonnet ya da üstü olmalı; daha küçük bir modelde kapsama ve kontrol turları gereksiz uzar, öğrenciye modeli değiştirmesini öner.

Başlamadan önce eski dosyaları temizle (bayat kontrol ya da taslak yeni hikâyeye karışmasın):
`mkdir -p .cache && rm -f .cache/plan-<dil>.json .cache/taslak-<dil>.json .cache/kontrol-<dil>.json .cache/oneri-<dil>.json .cache/oneri-adaylar-<dil>.json .cache/hedef-bilgi-<dil>.json`

## 1. Yarım hikâye ve istek
- `python3 tools/kayit.py ozet --dil <dil> --anki-yok --json` içinde `hikayeler.yarim` doluysa (bir hikâye id'sidir) başlığı `python3 tools/kayit.py goster --dil <dil> --hikaye <id> --json` çıktısındaki `baslik` alanından al ve önce sor: "Yarım kalan '<başlık>' var. Onu mu bitirelim, yeni mi yazayım?"
- İsteği netleştirme; söylenmeyen her şey varsayılandır: Tek hikâye · Kısa · profildeki zorluk · konu yok (ilgi alanlarından seç) · yeni kelime sayısı ve kaynağı profildeki ayar (`yeni_kelime_sayisi`, varsayılan 3; `yeni_kelime_kaynagi`, varsayılan `havuz`). Öğrenci bir şey belirttiyse uygula:
  - Tür: `tek` · `bolumlu` (seri) · `kararli` (sonda 2-3 seçenek) · `egitici` (adım adım nasıl yapılır) · `bilgilendirici` (gerçek bilgi, uydurma yok).
  - Uzunluk: kisa/orta/uzun. Zorluk: rahat/orta/destekli/zorlayici ("bugün kolay olsun" → rahat). Asla %90 altı.
  - "Şu kelimelerle yaz: a, b" (uygulamadaki yolla aynı): önce `kayit.py durumlar --dil <dil> --anki-yok --lemma a` ile bak; **durumu olmayan** (hiç kaydı olmayan) kelimeleri `{"olay":"sonra","lemma":"a","kaynak":"manuel"}` ile kuyruğa al, anlam ya da cümle uydurmadan (anlamsız `sonra` geçerlidir). Durumu olana (öğreniyor, biliyorsun, kuyrukta...) dokunma. Bu kelimeler adım 2'de öğrencinin kendi kelimeleridir: listeye eklenir, `hedef-bilgi`de kaynakları `elle` olur.
  - "Sonraki bölüm" → seri id'si son bölümün `seri.id`'si; kararlı ise öğrencinin seçimi `--secim <id>`.
  - Seviye önerisini denemek → `--seviye <öneri>`.
  - Gramer ağırlığı (isteğe bağlı, "şu kurallarla hikâye yaz"): hikâye yalnız **öğrenilmiş** kuralları pekiştirir; yeni kural hikâyede değil `okur-gramer`'de öğrenilir. `python3 tools/gramer.py durum --dil <dil>` çıktısında istenen her kuralın olduğunu ve `durum: ogrendim` olduğunu doğrula (kuralı uydurma). Öğrenilmemiş bir kural istenirse hikâyeye koyma; "Önce bu kuralı Gramer'de öğrenelim mi?" diye `okur-gramer`'i öner. En çok 3 kural (`gramer_kurallar`); kural zorunlu değildir, söylenmediyse hiç sorma. "Yalnız bu kuralla" bir hikâye yazılmaz: seçilen kurallar metinde birkaç kez geçer, diğer yapılar doğal biçimde kalır. Kuralların durumu bu işle değişmez.
  - "Unuttuklarımla yaz" / zayıflayan kelimelerle → `--tekrar-odak zayiflayan` (tekrar kelimeleri önce Zayıflayanlardan seçilir; yeni kart açılmaz).

## 2. Yeni kelimeler: sayı, kaynak, önizleme (yazmadan önce)
Hikâye yazılmadan önce öğrenci hangi yeni kelimelerle karşılaşacağını görür ve onaylar (arayüzdeki istek ekranının önizlemesiyle aynı). Önizleme ve onay öncesinde hiçbir kelime kaydedilmez; öneri yalnız onaydan sonra plana girer.
1. Sayıyı ve kaynağı sor, varsayılanı göster: "Bu hikâyede kaç yeni kelime olsun? (0-8, ayarın: N) Kelimeler Öğreneceklerinden mi (havuz) yoksa seviyene göre benim seçmemi mi istersin (yapay zekâ)? (ayarın: kaynak)". Varsayılan ayarı `python3 tools/kayit.py profil` çıktısındaki `yeni_kelime_sayisi` ve `yeni_kelime_kaynagi`'dan oku; yoksa 3 ve `havuz`. Öğrenci söylemediyse varsayılanı kullan, tekrar sorma. Sayı 0 ise bu adımı atla, plana `--yeni-sayi 0` ver.
2. Havuz: `python3 tools/olc.py oneri --dil <dil> --sayi N --kaynak havuz [--uzunluk ..] [--zorluk ..] [--seviye ..] [--seri <id>] --anki-yok > .cache/oneri-<dil>.json`. Çıktı `kelimeler` (öneri sırası), `yedek`, `eksik`, `tavan`, `kirpilan`, `havuz_toplam`. `eksik` > 0 ise (havuz yetmiyor ya da boş) kalan sayıyı yapay zekâ ile tamamla (3. madde, `--haric` ile havuzdaki kelimeler) ve öğrenciye söyle: "Öğreneceklerin yetmedi; kalanı senin seviyene göre seçtim."
3. Yapay zekâ (öneriyi sen yaparsın, kod süzer): `python3 tools/olc.py oneri --dil <dil> --sayi N --kaynak yapay --hazirlik [--haric a,b] --anki-yok` çıktısındaki `ogrenci_bandi`, `bant_penceresi`, `ilgi_alanlari` ve `haric_ornek` ile `aday_sayisi` kadar aday seç: yalnız `bant_penceresi` içindeki, yaygın, tek sözcük, ilgi alanlarına uyan kelimeler; özel ad, işlev kelimesi ve `haric_ornek`'tekiler olmaz. Her aday `{"lemma":"harbor","anlam":"liman","bant":"B2"}` (anlam 1-60 karakter Türkçe, bant A0-C2). Adayları Write ile `.cache/oneri-adaylar-<dil>.json` olarak yaz, sonra `python3 tools/olc.py oneri --dil <dil> --sayi N --kaynak yapay --adaylar .cache/oneri-adaylar-<dil>.json [--haric ..] --anki-yok`. Kod geçersiz, tekrar, kayıtlı, bilinen ya da bant dışı olanları `elenen` altında sebebiyle eler. `eksik` > 0 ise elenenlerin sebeplerine uyan yeni adaylarla dosyayı yeniden yaz ve bir kez daha çalıştır (en çok 2 deneme); hâlâ eksikse "N uygun kelime daha bulunamadı" de ve eldekilerle devam et. Kelimenin anlamını bilmiyorsan aday olarak yazma.
4. Listeyi göster: her kelime bir satır, "**harbor** (liman) · yapay zekâ" ya da "· Öğreneceklerinden". `tavan` N'den küçükse ve `kirpilan` > 0 ise: "Bu uzunluğa en çok <tavan> yeni kelime sığar." Öğrenci çıkarabilir ("x'i çıkar": yedekten yenisi gelir), değiştirebilir ya da kendi kelimesini ekleyebilir ("şunu da ekle: y"; durumu olmayan kelime adım 1'deki `sonra` kuralıyla kuyruğa alınır) ya da "tamam" der. Listeyi her değişiklikten sonra yeniden süz (çıkarılanı `--haric` ile ver). Onay gelmeden plana geçme, hiçbir kelimeyi kaydetme.
5. Onaylanan listeyi `.cache/hedef-bilgi-<dil>.json` olarak yaz: `{"<lemma>": {"anlam": "<Türkçe anlam ya da null>", "kaynak": "havuz|yapay|elle"}}` (havuzdan gelen `havuz`, yapay zekâdan gelen `yapay`, öğrencinin eklediği `elle`).

## 3. Plan (kod)
`python3 tools/olc.py plan --dil <dil> --yeni-sayi <N> --kelimeler <onaylı lemmalar> --hedef-bilgi .cache/hedef-bilgi-<dil>.json [--yeni-kaynak havuz|yapay|karisik] [--uzunluk ..] [--zorluk ..] [--seri <id> --secim <id>] [--seviye ..] [--tekrar-odak zayiflayan] --anki-yok > .cache/plan-<dil>.json`
`--yeni-sayi` ile hedefler yalnız `--kelimeler`'den gelir (kuyruktan kendiliğinden dolum yok); `--yeni-sayi 0` ile `--kelimeler` ve `--hedef-bilgi` verme. `--yeni-kaynak`: hepsi havuzdansa `havuz`, hepsi yapay zekâdansa `yapay`, ikisi de varsa `karisik` (vermezsen kod hedeflerden çıkarır). Tavanı aşan hedefler çıktıda `kirpilan` olur; öğrenciye söyle.
Gramer kuralı seçildiyse her biri için `python3 tools/gramer.py kural --dil <dil> --id <kural_id>` çıktısından plana bir liste ekle (yazar verisi; `olc.py plan` bunu üretmez): `gramer_kurallar: [{id, ad_hedef, kalip, ornekler}]` (`ornekler` en çok 2, yalnız hedef dil metni).
Çıktıda: `seviye`, `kelime_hedefi` ve `uzunluk_araligi`, `hedef_kapsama`, `alt_sinir`, `hedef_kullanim` (2 ya da 3), `hedefler` (lemma, varsa anlam ve kaynak), `yeni_ayar`, `kirpilan`, `yeni_butcesi_K`, `tekrar_kelimeleri`, `cumle_tavani`, `kelime_blogu`, `son_basliklar`, `seri`. `uyari` "tahmin yok" diyorsa önce `okur-baslangic`.

## 4. Yaz (yazar kuralları)
Yazar kurallarını `.claude/skills/okur-hikaye/yazar.md` dosyasından oku ve aynen uygula (kelime bloğu, bilinmeyen bütçesi, hedefler, tekrar kelimeleri, gramer, türler, öğrenci bilgisi, güvenlik, biçim ve dil verisi alanları). Kurallar tek yerde durur; arayüz de aynı dosyayı kullanır.

Taslağı `.cache/taslak-<dil>.json` olarak yaz (Write aracıyla):
```json
{"surum": 1, "dil": "en", "baslik": "...", "tur": "tek", "konu": "...", "seviye": "<plan.seviye>",
 "uzunluk": "<plan.uzunluk>", "plan": {"kelime_hedefi": 0, "hedef_kapsama": 0, "alt_sinir": 0, "hedef_kullanim": 2, "yeni_butcesi_K": 0},
 "gramer_kurallar": ["<kural id; yalnız kural seçildiyse, yoksa bu alanı yazma>"], "hedef_kelimeler": ["<plan.hedefler[].lemma>"], "hedef_anlamlar": {"<lemma>": "<bu metindeki Türkçe anlamı>"},
 "tekrar_kelimeleri": ["<plan.tekrar_kelimeleri aynen>"], "paragraflar": [["Cümle.", "Cümle."], ["Cümle."]],
 "lemmalar": {"<metindeki biçim, küçük harf>": "<lemma>"}, "ozel_adlar": ["Anna"],
 "bantlar": {"<lemma>": "A0|A1|A2|B1|B2|C1|C2|islev"},
 "seri": null, "secenekler": null}
```
- `plan` alanına plan çıktısındaki bu beş değeri aynen kopyala; `tekrar_kelimeleri`ni de plan çıktısından aynen kopyala (boşsa `[]`).
- `hedef_anlamlar`, `lemmalar`, `bantlar`: `yazar.md` "Dil verisi alanları".
- Seri: ilk bölümde `"seri": {"id": null, "bolum": 1, "ozet_tr": "<≤400 karakter Türkçe özet>"}`; sonraki bölümde `{"id": "<plan.seri.id>", "bolum": <plan.seri.sonraki_bolum>, "ozet_tr": "<şimdiye kadar>"}`.

## 5. Ölç (kod)
`python3 tools/olc.py olc --taslak .cache/taslak-<dil>.json`
- Çıkış 4 (`etiket_gerekli`): `bandsiz` listesindeki lemmalara bant ekle (ya da eksik `lemmalar` eşlemesini ekle), yeniden ölç. Bu bir revize turu sayılmaz.
- Çıkış 1 (`revize`): yalnız `ihlaller`deki cümleleri yeniden yaz, olayı ve diğer cümleleri koru. Sebep başına: `out_of_list` → listelenen biçimleri bilinen kelimeyle ya da açıklamayla değiştir ya da yan cümleyi at · `too_hard` → cümleyi kısalt/sadeleştir · `target_short` → hedefin eksik kullanımını ekle. En çok 2 revize turu. İkinci turdan sonra hâlâ revize ise `--son-tur` ile ölç (gerçek kapsama yazılır, hikâye kabul edilir).
- Çıkış 0 (`kabul`): adım 6.

## 6. Kontrol (ayrı rol, alt ajan, en çok 2 tur)
Kontrolcü bir hikâye için **en çok 2 kez** çağrılır; kod üçüncü `--kontrol` çağrısını reddeder (çıkış 1). Alt ajan aracını (Claude Code'da Agent aracı, `model: "sonnet"` ile; başka araçta eşdeğeri) temiz bağlamla çağır. Agent döndükten sonra kontrol dosyasını doğrula: `.cache/kontrol-<dil>.json` yoksa ya da taslaktan eskiyse (`[ .cache/kontrol-<dil>.json -nt .cache/taslak-<dil>.json ]` doğru değilse) kontrolü **reddet**: bu bir kontrol turu sayılmaz, dosyayı silip kontrolcüyü aynı turda yeniden çağır (kod en çok 2 `--kontrol` çağrısına izin verir); yine yazmazsa "Hikâye hazırlanamadı" yoluna git. İstem: `.claude/skills/okur-hikaye/kontrolcu.md` dosyasının metni (arayüz de aynı dosyayı kullanır); yer tutucuları kendi değerlerinle doldur:
- `$girdi_cumlesi` → "`<proje>/.cache/taslak-<dil>.json` dosyasındaki" (`<proje>` proje klasörünün tam yolu)
- `$dil_adi` → dil adı (ör. English) · `$seviye` → taslağın seviyesi
- `$cikti_cumlesi` → "Sonucu yalnız bu JSON olarak `<proje>/.cache/kontrol-<dil>.json` dosyasına yaz ve bana yalnız kararı söyle."

Sonra kodla doğrula ve düzeltmeleri uygulat:
`python3 tools/olc.py olc --taslak .cache/taslak-<dil>.json --kontrol .cache/kontrol-<dil>.json`
- `kontrol_karari` `pass` ya da `fix_inline` → kontrolcü bu metni onaylamıştır. Kontrolcünün bant düzeltmeleri kapsamayı düşürse bile **yeni revize turu açma**: kod onaylı metinde kalan kapsama/hedef kaçırmasını kabul eder ve gerçek değeri yazar (`son_tur: true`). Yalnız çıkış 4 (düzeltme yeni bandsız lemma getirdi) olursa bandı ekleyip `--kontrol` olmadan yeniden ölç (bu kontrolcü turu sayılmaz). Sonra adım 7.
- `rewrite` → metni bayrakların gösterdiği yerlerden bir kez yeniden yaz, adım 5 ile ölç, kontrolcüyü 2. ve son kez çağır. Metin kontrolcüden sonra değişirse onay düşer (`kontrol_gecerli: false`) ve kabul reddedilir.
- 2. turda da `rewrite`, güvenlik bayrağı ya da sınır hatası: hikâyeyi gösterme, şunu söyle: "Hikâye hazırlanamadı. Seçimlerin duruyor; tekrar deneyebilirsin."
- Ölçüm çıktısında `bant_catismasi` (önbellek senin bandını ezdi) ya da `kontrolcu_bant_duzeltmesi` (kontrolcü önbelleği düzeltti) varsa tek satırla not et; kabulde kontrolcü düzeltmesi `bantlar.json`'a yazılır.

## 7. Kabul ve gösterim
`python3 tools/kayit.py hikaye-kabul --taslak .cache/taslak-<dil>.json` (ölçülmemiş, değiştirilmiş ya da kontrolsüz taslağı kod reddeder).
`python3 tools/kayit.py goster --dil <dil> --hikaye <id>` çıktısını **değiştirmeden** göster. Başlık satırındaki "≈ %N bilinen" kodun ölçümüdür. Hedef kelimeleri işaretleme, önceden açıklama.
Metnin altına tek satır ekle: "Bilmediğin kelimeleri yaz (ör. `bilmiyorum: station, ran`), bir cümleye takılırsan cümleyi yapıştır. Bitince `bitirdim` de." Öğrenci isterse "Önce kelimelere bak": hedeflerin anlamlarını ver (bu durum değiştirmez).
Sonraki adımlar `okur-okuma` akışındadır.

## Kurallar
- Hiçbir zaman "bu metnin %97'sini biliyorsun" gibi bir sayıyı kendin üretme; yalnız `olc.py` çıktısını aktar.
- Hazır/ön üretilmiş hikâye yok; her hikâye o an üretilir.
- Kuyruk kelimeleri asla düşürülmez; havuzdan seçilmeyenler ya da tavana sığmayanlar kuyrukta kalır ve sonraki hikâyeleri bekler. Yapay zekâ önerilerini öğrenci onaylamadan hiçbir yere kaydetme; hikâyeye giren kelime de okuma sonundaki listeden "öğren" denmedikçe karta dönmez.
