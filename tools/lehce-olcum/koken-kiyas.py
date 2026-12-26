import json, collections
B = json.load(open('biz.json')); R = {(x['takim'], x['no']): x for x in json.load(open('ref.json'))}
for mod in ['semali', 'semasiz']:
    T = collections.Counter(); ornek = []
    for b in B:
        if b['mod'] != mod or 'cok' in b: continue
        r = R[(b['takim'], b['no'])]; t = b['takim']
        T[t, 'sorgu'] += 1
        T[t, 'tablo_ayni'] += set(b['tablo']) == set(r['tablo'])
        if len(b['cik']) != len(r['cik']): T[t, 'sutun_sayisi_farkli'] += 1; ornek.append((t, b['no'], 'SAYI', len(b['cik']), len(r['cik']))); continue
        tam = True
        for i, (x, y) in enumerate(zip(b['cik'], r['cik'])):
            if 'hata' in y: T[t, 'ref_hata'] += 1; continue
            T[t, 'sutun'] += 1
            bx, ry = set(x['k']), set(y['k'])
            if bx == ry: T[t, 'ayni'] += 1
            else:
                tam = False
                if ry < bx: T[t, 'biz_fazla'] += 1
                elif bx < ry: T[t, 'biz_eksik'] += 1
                else: T[t, 'farkli'] += 1
                if len(ornek) < 400: ornek.append((t, b['no'], x['ad'], 'eksik:' + ','.join(sorted(ry - bx))[:70], 'fazla:' + ','.join(sorted(bx - ry))[:70], 'tahmin' if x['tahmin'] else '', 'belirsiz' if x['belirsiz'] else ''))
            T[t, 'tahmin'] += x['tahmin']; T[t, 'belirsiz'] += x['belirsiz']
        T[t, 'sorgu_tam'] += tam
    print('==', mod)
    for t in ['tpcds', 'tpch']:
        print(t, {k[1]: v for k, v in T.items() if k[0] == t})
    json.dump(ornek, open('fark_%s.json' % mod, 'w'), ensure_ascii=False)
    if mod == 'semali':
        say = collections.Counter((o[0], o[1]) for o in ornek); print('farklı sorgu sayısı', len(say)); 
        for o in ornek[:45]: print('  ', *o)
# birleşim koşulu
T = collections.Counter()
for b in B:
    if b['mod'] != 'semali' or 'cok' in b: continue
    r = R[(b['takim'], b['no'])]
    T['esitlik_ref'] += r['esitlik']; T['kosullu_kenar_biz'] += b['kosullu']; T['kenar_biz'] += b['kenar']; T['join_on_ref'] += r['join_on']; T['virgul_ref'] += r['virgul']
    T['sorgu_virgullu'] += r['virgul'] > 0; T['sorgu'] += 1; T['kartezyen_bulgu'] += 'cartesianComma' in b['bulgu']
print('== birleşim', dict(T))
