# Geniş tarama: açık kaynak SQL ile sınama

Kural ya da ayrıştırıcı değişince uyarıların gerçek kodda doğru olup olmadığına bakmak için. CI'da koşmaz (depoların toplamı birkaç GB); bulunan hatalar küçültülüp `tests/genis-ornekler.test.mjs`'e yazılır, o her PR'da koşar.

```bash
D=$PWD                                 # bu deponun kökü
mkdir -p ../genis && cd ../genis
while read r; do git clone -q --depth 1 "https://github.com/$r" "${r/\//__}"; done < $D/tools/genis-tarama/liste.txt
python3 -I $D/tools/genis-tarama/derle.py                       # ornek.jsonl: lehçe, düzey, kaynak, sql
seq 0 7 | xargs -P 8 -I{} node $D/tools/genis-tarama/tara.mjs {} 8
python3 -I $D/tools/genis-tarama/ozet.py                        # kural ve lehçe başına uyarı sayısı
python3 -I $D/tools/genis-tarama/ozet.py groupByMissing tsql,mysql 5 6 1   # rastgele beşer örnek: elle okunur
pip install sqlglot && python3 $D/tools/genis-tarama/glot.py   # okunan tablolar bağımsız ayrıştırıcıyla aynı mı
```

- Yayındaki sürümle kıyas için aynı komutu ana dalın ayrı bir kopyasından çalıştır.
- Düzey kabadır: `sozdizimi` (sqlfluff örnekleri), `baslangic` (Kaggle Learn, LeetCode, ders depoları), `orta` (örnek veritabanı, belge, eğitim), `ileri` (üretimdeki dbt, yordam ve bakım betikleri).
- Dune Spellbook Trino'dur; en yakın lehçe olarak PostgreSQL ile okunur.
- İndirilen SQL depoya konmaz: lisansları ayrı ayrıdır.

**Kuralı düzelttikten sonra hiç kullanılmamış bir grupta dene.** 0.11.0'da kurallar aynı örneklerle düzeltilip ölçülünce yanlış alarm 41'den 3'e inmiş göründü; hiç bakılmamış 40 depoda ise yüksek uyarıların yarıdan çoğu yanlış alarmdı. Ölçüm için yeni depo listesi açılır, sonuçlar depo başına da bakılır (tek deponun yinelenen kalıbı payı bozar). Düşen uyarılardan da rastgele örnek okunur: susturma gerçek hatayı da saklamış olabilir.
