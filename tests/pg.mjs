// Testler için geçici yerel PostgreSQL (GitHub'ın ubuntu görüntüsünde ve geliştirici ortamında kuruludur). Yoksa null döner.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, mkdtempSync, rmSync, chmodSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function pgAc() {
  const kok = '/usr/lib/postgresql'; if (!existsSync(kok)) return null;
  const bin = readdirSync(kok).sort((a, b) => b - a).map(v => path.join(kok, v, 'bin')).find(b => existsSync(path.join(b, 'initdb'))); if (!bin) return null;
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-pg-')); chmodSync(dir, 0o777);
  const kos = (ad, args, opt = {}) => process.getuid && process.getuid() === 0 ? execFileSync('runuser', ['-u', 'postgres', '--', path.join(bin, ad), ...args], { cwd: '/', encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...opt }) : execFileSync(path.join(bin, ad), args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...opt });
  const veri = path.join(dir, 'v');
  kos('initdb', ['-D', veri, '-A', 'trust', '-U', 'test', '--no-sync']);
  kos('pg_ctl', ['-D', veri, '-w', '-l', path.join(dir, 'log'), '-o', `-k ${dir} -c listen_addresses='' -c fsync=off`, 'start'], { stdio: 'ignore' });
  return {
    // Sonuç satırları metin olarak; sorgu hata verirse { hata }
    sor(sql) { try { return kos('psql', ['-h', dir, '-U', 'test', '-d', 'postgres', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], { input: sql }); } catch (e) { return { hata: String(e.stderr || e).split('\n')[0] }; } },
    kapat() { try { kos('pg_ctl', ['-D', veri, '-m', 'immediate', 'stop'], { stdio: 'ignore' }); } catch { /* kapalı */ } rmSync(dir, { recursive: true, force: true }); }
  };
}
