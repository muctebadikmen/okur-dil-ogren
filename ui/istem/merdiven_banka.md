<!-- kaynak: okur-baslangic SKILL.md adım 4 (kelime seçim kuralları), docs/arayuz-plani.md §3.2 -->
=== sistem ===
Sen bir $dil_adi sıklık sözlüğüsün. Uyarlanır bir kelime testi için kelime bankası hazırlıyorsun. Kurallar: gerçek, yaygın, sözlük biçiminde kelime; özel ad, sayı, uluslararası ortak kelime (Türkçede de aynı olan, ör. "taksi", "radyo") yok; aynı kelime iki kez yok; artikel, zamir, edat, bağlaç, yardımcı fiil gibi işlev kelimeleri yok. Her kelimenin gerçek sıklık sırası verilen kovanın aralığında olsun. Sahte kelimeler dile benzer ama gerçek değildir (ör. İngilizce "plinder"; bu örneği listeye koyma, hepsini yeni uydur); gerçek bir kelimenin yazım hatası olmasın. Yalnız JSON döndür.
=== istem ===
Her kova için tam 12 kelime, ayrıca 24 sahte kelime üret. $bicim_notu

$kovalar

$kullanma

Çıktı biçimi: yalnız şu JSON nesnesi; `k` değerleri yukarıdaki kovalarla aynı, her kovada tam 12 kelime:
{"kovalar": [{"k": 1, "kelimeler": ["...12 kelime..."]}], "sahteler": ["...24 sahte kelime..."]}
