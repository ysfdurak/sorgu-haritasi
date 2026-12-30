import collections, glob, json, os, subprocess, sys, time
def kos(yol, cikti):
    r = subprocess.run(['tsqlanalyze', '-n', '-i', yol, '-o', cikti], capture_output=True, text=True, timeout=900)
    return r.stdout + r.stderr
t0 = time.time(); ilk = True
for f in sorted(glob.glob('olcum-tsql/k/*.sql')):
    c = '/tmp/s.sarif'
    if os.path.exists(c): os.remove(c)
    o = kos(f, c); taban = 40 if False else None
    try:
        rs = json.load(open(c))['runs'][0]['results']
    except Exception as e:
        print('KALIP', os.path.basename(f), 'CIKTI YOK', o[-300:].replace('\n', ' ')); continue
    son = [r for r in rs if (r.get('locations') or [{}])[0].get('physicalLocation', {}).get('region', {}).get('startLine', 0) > 14]
    print('KALIP', os.path.basename(f)[:-4], ','.join(sorted({r['ruleId'].split('.')[-1] for r in son})) or '-')
    if ilk: ilk = False; print(o[:600])
print('süre', time.time() - t0)
for ad, sha in (('ktaranov/sqlserver-kit', '82643dabd30d08d5981861a1cd1922ae0f842116'), ('MichelleUfford/sql-scripts', 'f4e22da3187486cd2e4de84e64ceae3a5d26aefd'), ('LowlyDBA/dba-multitool', '1e49418ec6852f07bbe742607e0cf049e1a2f572'), ('tSQLt-org/tSQLt', '4a921d0dacfb1d66b3db124c58158c80e5e910e6')):
    k = '/tmp/d/' + ad.replace('/', '__'); subprocess.run(['git', 'clone', '-q', 'https://github.com/' + ad, k], check=True); subprocess.run(['git', '-C', k, 'checkout', '-q', sha], check=True)
    say, dosya, hata = collections.Counter(), 0, 0
    fs = sorted(glob.glob(k + '/**/*.sql', recursive=True))[:150]
    t1 = time.time()
    for f in fs:
        b = open(f, 'rb').read()
        if len(b) > 400000: continue
        m = b.decode('utf-16') if b[:2] in (b'\xff\xfe', b'\xfe\xff') else b.decode('utf-8-sig', 'replace')
        open('/tmp/x.sql', 'w', encoding='utf-8-sig').write(m); c = '/tmp/x.sarif'
        if os.path.exists(c): os.remove(c)
        try: kos('/tmp/x.sql', c); rs = json.load(open(c))['runs'][0]['results']
        except Exception: hata += 1; continue
        dosya += 1
        for r in rs:
            say[r['ruleId'].split('.')[-1]] += 1
        if time.time() - t1 > 420: break
    print('DEPO', ad, 'dosya', dosya, 'okunamayan', hata, 'uyarı', sum(say.values()), dict(say.most_common()))
