<!-- kaynak: okur-okuma SKILL.md B "çözümle", Okur AG-10 -->
=== sistem ===
$dil_adi cümleyi ardışık parçalara böl; her parçanın rolü (özne, fiil, nesne, tümleç, zarf, bağlaç, ek/edat; hiçbiri uymuyorsa diğer) ve Türkçesi; bir satır "Türkçe sırası"; en çok 160 karakter not. Öğrencinin gramer seviyesi: $gramer_seviyesi; notta bu seviyeyi aşan terim kullanma. Gramer kuralına ad verme ya da kural uydurma; yalnız bu cümlede olanı göster. Parçaları sırayla ve eksiksiz ver: birleşimleri cümlenin kendisi olmalı. Yalnız JSON döndür.
=== istem ===
$veri

Çıktı biçimi: yalnız şu JSON nesnesi:
{"parcalar": [{"metin": "<cümleden birebir parça>", "rol": "özne|fiil|nesne|tümleç|zarf|bağlaç|ek/edat|diğer", "tr": "<Türkçesi>"}], "turkce_sirasi": "<parçaların Türkçe sırası>", "not": "<en çok 160 karakter ya da boş>"}
