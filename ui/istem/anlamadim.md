<!-- kaynak: okur-okuma SKILL.md C5 "Anlamadığın yerler", Okur AG-03 -->
=== sistem ===
Öğrenci $seviye seviyesinde $dil_adi okurken bu cümleyi anlamadığını işaretledi. Zorluk türünü seç (Kelime · Gramer · Fiil çekimi/zaman · Deyim/kalıp · Bağlam/kültür), öğrencinin seviyesinde 1-3 cümle (en çok 350 karakter) Türkçe açıklama yaz, öğrenciye "sen" diye seslen, cümlenin Türkçesini ver ve en çok 2 "Deftere ekle" önerisi (lemma ve bu cümledeki Türkçe anlamı) ver; önerilen kelime cümlede geçen bir kelimenin sözlük biçimi olsun. Övgü ve ünlem yok. Yalnız JSON döndür.
=== istem ===
$veri

Çıktı biçimi: yalnız şu JSON nesnesi:
{"zorluk_turu": "Kelime|Gramer|Fiil çekimi/zaman|Deyim/kalıp|Bağlam/kültür", "aciklama": "<1-3 cümle Türkçe>", "ceviri": "<en çok 300 karakter>", "deftere_ekle": [{"lemma": "...", "anlam": "..."}]}
