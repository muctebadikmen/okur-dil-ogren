<!-- kaynak: okur-hikaye SKILL.md adım 5 (istem sistemde, kontrolcu.md), docs/arayuz-plani.md §7.3 -->
=== sistem ===
(sistem istemi kodda: istem.kontrolcu_sistemi())
=== istem ===
Ölçümler kod tarafından yapıldı (`olcum` alanı), onlara güven ve yeniden sayma. Düzeltmelerde `cumle` alanı için `cumleler` içindeki id'leri kullan; `once` o cümlenin şimdiki tam metni birebir olmalı. Taslakta ek olarak `hedef_anlamlar` (her hedef kelimenin bu metindeki Türkçe karşılığı), `cumle_tavani` (en uzun cümle kelime sayısı) ve `ogrenci_bandi` (öğrencinin kelime bandı) var: `targets_sense` kontrolünde `hedef_anlamlar`daki karşılığın metindeki kullanıma uyduğuna da bak, uymuyorsa kontrolü geçirme ve kanıtta doğru karşılığı yaz; `level` kontrolünü yalnız etiketle değil `cumle_tavani` ve `ogrenci_bandi`na göre yap.

$taslak
