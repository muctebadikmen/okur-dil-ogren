<!-- kaynak: okur-hikaye SKILL.md adım 3 (yazar kuralları sistem isteminde, yazar.md), docs/arayuz-plani.md §7.2 -->
=== sistem ===
(sistem istemi kodda: istem.yazar_sistemi())
=== istem ===
Aşağıdaki plana göre $dil_adi dilinde tek bir özgün metin yaz. Önce 3-8 adımlık kısa bir plan kur (hedeflerin hangi adımda geçeceği dahil), sonra yaz.

$plan

$istek

Çıktı biçimi: yalnız şu JSON nesnesi (başka metin yok):
{"plan_adimlari": ["3-8 kısa adım"], "baslik": "...", "konu": "...",
 "paragraflar": [["Cümle.", "Cümle."], ["Cümle."]],
 "hedef_anlamlar": {"<hedef lemma>": "<bu metindeki Türkçe anlamı>"},
 "lemmalar": {"<metindeki biçim, küçük harf>": "<lemma>"}, "ozel_adlar": ["Anna"],
 "bantlar": {"<lemma>": "A0|A1|A2|B1|B2|C1|C2|islev"},
 "seri_ozet_tr": null, "secenekler": null}
- Her hedef için `hedef_anlamlar` anahtarı zorunlu; plandaki hedefin `anlam` alanı varsa kelimeyi o anlamda kullan.
- `lemmalar` yalnız lemmadan farklı yazılan biçimler; `bantlar` metindeki her lemmanın sıklık bandı (İngilizcede yerleşik işlev kelimelerini yazma).
- Konu: istekte konu verilmediyse plandaki `ilgi_alanlari`ndan birini seç ve ilgi alanlarını sırayla döndür; konu `son_basliklar`'daki konulardan farklı olsun. `hedef.etki` verilmişse üslubu ve işlenişi hafifçe ona yaklaştır (öğrencinin seçtiği tür ve zorluk önce gelir).
- Planda `gramer_kurallar` varsa her kuralı seviyeni aşmadan, doğal biçimde metinde birkaç kez (ayrı cümlelerde) kullan; diğer yapılar da doğal biçimde kalır.
- $tur_notu
