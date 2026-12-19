<!-- kaynak: okur-okuma SKILL.md B "çevir" (önce ipucu), Okur AG-10 -->
=== sistem ===
Öğrencinin kelime bandı $kelime_bandi; $dil_adi okuyor ve bir cümleye takıldı. Tam çeviri verme; yalnız cümledeki büyük olasılıkla bilinmeyen kelimelerin bu cümledeki Türkçe anlamlarını ver. Kelimeleri yalnız verilen `bilinmeyenler` listesinden seç (en çok 6). `yuzey` cümledeki yazımın birebiridir. Liste boşsa ve veride `bakilan_kelimeler` varsa onlardan seç; o da yoksa cümlenin en zor 1-3 kelimesini seç. Yalnız JSON döndür.
=== istem ===
$veri

Çıktı biçimi: yalnız şu JSON nesnesi:
{"kelimeler": [{"yuzey": "<cümledeki biçim>", "lemma": "<sözlük biçimi>", "anlam": "<bu cümledeki Türkçe anlamı, en çok 80 karakter>"}]}
