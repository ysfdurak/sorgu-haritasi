// Ad karşılaştırması için harf katlama. toLowerCase() Türkçe harflerde tutarsızdır:
// 'İ' → 'i̇' (i + birleşik nokta U+0307), 'I' → 'i' ama 'ı' → 'ı'. Sonuç: İSİM, İsim ve ISIM aynı ad sayılmazdı.
// Burada noktalı/noktasız i farkı ve birleşik nokta atılır; böylece SQL Server'ın büyük/küçük harf duyarsız
// eşleştirmesine (Türkçe ya da Latin harmanlama) yakın davranılır. Yalnız ı/i farkıyla ayrılan iki ayrı ad pratikte yoktur.
export const TR_FOLD = /[̇ı]/g;
export const trFold = c => (c === 'ı' ? 'i' : '');
export const fold = s => String(s ?? '').toLowerCase().replace(TR_FOLD, trFold);
