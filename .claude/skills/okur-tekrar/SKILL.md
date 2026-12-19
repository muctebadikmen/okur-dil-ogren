---
name: okur-tekrar
description: Kelime tekrarı ve abartma yoklaması için kullan. Öğrenci "tekrar yapalım", "bugün kaç kart var", "kartlarımı çalışayım", "Anki'de ne var", "unuttuklarımla hikaye yaz" ya da "bildiğim dediklerimi sına" dediğinde çalışır. Tekrarın kendisi Anki'de yapılır; bu akış bugünkü sayıyı verir, Anki'yi açar ve "Zaten biliyorum" iddialarını Anki'nin zamanlamasına dokunmadan sınar.
---

# Tekrar

Tekrar yalnız Anki'de, Anki'nin kendi zamanlayıcısıyla yapılır. Burada kart cevaplanmaz, not yazılmaz, aralık hesaplanmaz.

## 1. Bugünkü tekrar
`python3 tools/anki.py ilerleme --dil <dil> --gun 7`
Söyle: "Bugün <bugun.toplam> kart (yeni <yeni> · öğrenme <ogrenme> · tekrar <tekrar>) · ≈ <toplam×8 sn, dakikaya yuvarla> dk · yarın <yarin_vadeli>." Sıfırsa: "Bugün Anki'de bekleyen kart yok."
Anki zaten açık (araç açtı); öğrenciye `Okur::<Dil>` destesine tıklayıp çalışmasını söyle. Düğmeler: Again · Hard · Good · Easy (Okur adlarıyla: Hatırlamadım · Zor · İyi · Kolay).

## 2. Tekrardan sonra
Öğrenci "bitti" derse yeniden `anki.py ilerleme --dil <dil> --gun 1` ve `kayit.py durumlar --dil <dil> --durum zayiflayan`. Göster: bugün çözülen kart, zayıflayan kelimeler. Unutulanlar ya da zayıflayanlar varsa öner: "Bunlarla bir metin yazayım mı?" → `okur-hikaye` (`--kelimeler` vermeden; zayıflayanlar plandaki `tekrar_kelimeleri`ne kendiliğinden girer, yeni kart açılmaz).

## 3. Anki analizi ("en iyi bildiğim kelimeler", "en çok zorlandıklarım", "Anki'den verilerimi çek")
`python3 tools/anki.py analiz --dil <dil> [--en-cok 10]` (salt okunur; hiçbir kartı zamanlamaz, cevaplamaz). Çıktı: `toplam_kart`, `en_guclu`, `en_zayif` (lemma, anlam, aşama, aralık gün, tekrar, unutma), `zayiflayan_sayisi`, `hic_tekrar_yok`. Sıralamayı kod yapar; kendin sıralama ya da yeniden yorumlama. Kısa liste göster, sonra: "Zayıflarla bir hikâye yazayım mı?" → `okur-hikaye` (`--tekrar-odak zayiflayan`). Zamanlama ve aralıklı tekrar yalnız Anki'nindir; burada hiçbir şey ayarlanmaz.

## 4. Abartma yoklaması ("bildiklerimi sına", isteğe bağlı, oturumda en çok 2 kelime)
"Zaten biliyorum" dediğin kelimelerin bir kısmı sınanır; hiç kart olmadıkları için Anki onları sormaz. Her iddia en çok bir kez sorulur. Sonuç Anki'ye değil kendi kaydına yazılır.
1. `python3 tools/kayit.py yoklama-adaylari --dil <dil>` → çıktıdaki `secilen` listesi (en çok 2; kod uygunluğu hesaplar: kullanici/ice_aktarma kaynaklı, hiç yoklanmamış "Biliyorsun" kelimeleri). Kendin süzme.
2. Her biri için 4 şıklı anlam sorusu hazırla: kelime + 4 Türkçe anlam (biri doğru, üçü aynı türden makul çeldirici). Soruları öğrenciye göstermeden önce ayrı bir Agent alt ajanına kör çözdür (alt ajana doğru şıkkı verme, yalnız soruları ve şıkları ver; her soru için seçtiği şıkkı ve "tek doğru var mı" diye sor). Alt ajanın cevabı senin doğrunla uyuşmayan ya da "birden çok doğru olabilir" dediği soruyu göstermeden bir kez yeniden üret; yine tutmazsa o kelimeyi atla. Öğrenciye her soruda ayrıca bir "Emin değilim" seçeneği sun. Cevaptan sonra yalnız "Doğru" ya da "Doğrusu: ...".
3. Yaz ("Emin değilim" yanlışla aynı yazılır, yeni alan yok; arayüzde karşılığı `emin_degil` cevabıdır): `{"olay":"yoklama","lemma":"x","dogru":true|false,"kaynak":"yoklama"}`. Yanlışsa ya da emin değilse kelime artık "Biliyorsun" değildir; "Öğrenmeye başlayalım mı?" sor (evet → `okur-kelime` Öğrenmeye başla, kaynak yoklama).

## Kurallar
- Tekrar ayarları (hatırlama hedefi, yeni kart sınırı) Anki'dedir; araç değiştirmez, öğrenci Anki'de yapar.
- Seri, rekor, "bugün kaçırdın" dili yok.
