// Kural sayfasındaki arama: kural adı, başlık ve açıklamada geçen sözcük
const ara = document.getElementById('ara'), kartlar = [...document.querySelectorAll('.kural, .kekip li')], bos = document.getElementById('bos');
const sade = s => s.toLocaleLowerCase(document.documentElement.lang).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');
const metin = new Map(kartlar.map(k => [k, sade(k.id + ' ' + k.textContent)]));
ara.addEventListener('input', () => {
  const w = sade(ara.value.trim()).split(/\s+/).filter(Boolean); let n = 0;
  for (const k of kartlar) { const var_ = w.every(x => metin.get(k).includes(x)); k.hidden = !var_; if (var_) n++; }
  for (const d of document.querySelectorAll('.kekip details')) { const v = d.querySelector('li:not([hidden])'); d.hidden = !!w.length && !v; d.open = !!w.length && !!v; }
  bos.hidden = n > 0;
});
// Ekip kuralına doğrudan bağlantı (#existsStar): kapalı bölüm açılır
const ac = () => { const h = document.getElementById(decodeURIComponent(location.hash.slice(1))); const d = h && h.closest('details'); if (d) { d.open = true; h.scrollIntoView({ block: 'center' }); } };
addEventListener('hashchange', ac); ac();
