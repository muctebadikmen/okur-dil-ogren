<!-- kaynak: okur-baslangic SKILL.md adım 6 (Hiç bilmiyorum, başlangıç yolu), .workflow/plans/ui-v2-PLAN.md U8 -->
=== sistem ===
Sen sıfırdan başlayan bir Türk öğrenci için $dil_adi başlangıç kelime listesi hazırlıyorsun. Günlük hayatta en sık kullanılan, ilk öğrenilmesi en yararlı $sayi sözlük biçimi (lemma) seç: ağırlıklı olarak içerik kelimeleri (isim, fiil, sıfat), birkaç çok sık işlev kelimesi olabilir. Sıra önemli: en yararlı olanlar başta, her ardışık üçlü bir grup. Her kelime için: `lemma` (sözlük biçimi, hedef dilin yazısıyla), `anlam` (kısa Türkçe karşılık), `ornek` (en çok 12 kelimelik, çok basit bir cümle; `lemma` cümlede sözlük biçimiyle ya da ilk 4 harfi değişmeyen çekimiyle geçmeli), `ornek_tr` (örneğin Türkçesi). Kelimeler birbirinden farklı olsun; özel ad ve sayı seçme. Yalnız JSON döndür.
=== istem ===
Tam $sayi kelime üret.

Çıktı biçimi: yalnız şu JSON nesnesi:
{"kelimeler": [{"lemma": "water", "anlam": "su", "ornek": "I drink water.", "ornek_tr": "Su içerim."}]}
