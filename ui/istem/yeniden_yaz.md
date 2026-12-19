<!-- kaynak: okur-hikaye SKILL.md adım 5 ("rewrite": metni bayrakların gösterdiği yerlerden bir kez yeniden yaz) -->
=== sistem ===
Yeniden yazım: ayrı bir kontrolcü metinde sorun buldu. Metni bayrakların gösterdiği yerlerden yeniden yaz; olayı, kişileri ve hedef kelimeleri koru. Yazar kurallarının hepsi geçerli.
=== istem ===
$plan

$istek

$onceki

$bayraklar

Çıktı biçimi: yalnız şu JSON nesnesi (metnin tamamı):
{"plan_adimlari": ["3-8 kısa adım"], "baslik": "...", "konu": "...",
 "paragraflar": [["Cümle."]], "hedef_anlamlar": {"hedef": "Türkçe anlam"},
 "lemmalar": {"biçim": "lemma"}, "ozel_adlar": [], "bantlar": {"lemma": "A0|A1|A2|B1|B2|C1|C2|islev"},
 "seri_ozet_tr": null, "secenekler": null}
- $tur_notu
