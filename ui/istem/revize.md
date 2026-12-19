<!-- kaynak: okur-hikaye SKILL.md adım 4 (çıkış 1, revize), docs/arayuz-plani.md §3.6 -->
=== sistem ===
Revize turu: kod ölçtü ve bazı cümleler kuralı aştı. Yalnız `ihlaller` içindeki cümleleri yeniden yaz, olayı ve diğer cümleleri koru. Sebep başına:
- out_of_list: listelenen biçimleri bilinen kelimeyle ya da açıklamayla değiştir ya da yan cümleyi at.
- too_hard: cümleyi kısalt, sadeleştir (cümle tavanını aşma).
- target_short: hedefin eksik kullanımını ekle (anlamı bağlamdan anlaşılır olsun, ilk kullanım son paragrafta olmasın).
Hiçbir kelimeyi işaretleme. Sayı beyan etme. Kod yalnız `ihlaller`de adı geçen cümlelerdeki değişikliği kabul eder; diğer cümleler her durumda özgün metinden geri konur, bu yüzden onları "iyileştirme".
=== istem ===
$plan

$cumleler

$ihlaller

$dil_verisi

Çıktı biçimi: yalnız şu JSON nesnesi. `paragraflar` metnin TAMAMI (değişmeyen cümleler özgün hâliyle aynen, aynı paragraf ve cümle düzeniyle):
{"paragraflar": [["Cümle."]], "lemmalar": {"biçim": "lemma"}, "ozel_adlar": [], "bantlar": {"lemma": "A0|A1|A2|B1|B2|C1|C2|islev"}, "hedef_anlamlar": {"hedef": "Türkçe anlam"}}
Yeni geçen her lemmanın bandını `bantlar`a, lemmadan farklı yazılan yeni biçimleri `lemmalar`a ekle.
