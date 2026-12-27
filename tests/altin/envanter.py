#!/usr/bin/env python3
"""Sorusu olmayan kuralı söyler. web/js/rules.js'teki her bulgu türünün kural.py'de tetikleyen (+) ve tetiklemeyen (−) örneği, soz.json'da açıklama yönü;
lehçeye bağlı her kuralın öteki lehçelerde "−" örneği; MCP'nin her aracının ve parametresinin cikti.py'de sorusu olmalı. Eksik varsa çıkış kodu 1.

  python3 -B envanter.py          denetler, tabloyu yazar (CI)
"""
import json, re, sys
from pathlib import Path
from kural import KURAL, SOZ, NEDEN
from cikti import MCP, KOMUT

KOK = Path(__file__).resolve().parents[2]
BASKA_YERDE = {"proje_tara.sema", "tablo_etkisi.desen"}
LEHCEYE_BAGLI = {"eqNull": "oracle", "nullConcat": "", "intDivision": "", "divZero": "", "avgInt": "", "formatSlow": "tsql", "nonSargable": "", "topNoOrder": "", "groupByMissing": ""}


def eksikler():
    f, rules = [], (KOK / "web/js/rules.js").read_text(encoding="utf-8")
    kod = sorted(set(re.findall(r"add\('(\w+)'", rules)))
    for k in kod:
        for i in "+-":
            if not any(x[0] == k and x[1] == i for x in KURAL): f.append(f"kural {k}: {'tetikleyen' if i == '+' else 'tetiklemeyen'} soru yok")
        if k not in SOZ or k not in NEDEN: f.append(f"kural {k}: açıklamanın yönü yazılmamış (SOZ, NEDEN)")
    for k in LEHCEYE_BAGLI:
        art = {d for x in KURAL if x[0] == k and x[1] == "+" for d in x[2].split()}; eks = {d for x in KURAL if x[0] == k and x[1] == "-" for d in x[2].split()}
        if len(eks) < 3: f.append(f"kural {k}: tetiklemediği en az üç lehçede soru yok ({len(eks)})")
    sunucu = (KOK / "mcp/server.mjs").read_text(encoding="utf-8")
    ortak = {"SRC": re.findall(r"^  (\w+): z\.", re.search(r"const SRC = \{(.*?)\n\};", sunucu, re.S)[1], re.M), "PROJ": re.findall(r"^  (\w+): ", re.search(r"const PROJ = \{(.*?)\n\};", sunucu, re.S)[1], re.M)}
    for arac, sema in re.findall(r"registerTool\('(\w+)'.*?inputSchema: kati\(\{(.*?)\}\),\n", sunucu, re.S):
        sorulan = [x[2] for x in MCP if x[1] == arac]
        if not sorulan: f.append(f"MCP {arac}: soru yok"); continue
        for p in set(re.findall(r"(?:^|[ ,])(\w+): (?:z\.|SRC\.)", sema)) - {"dil"}:
            if not any(p in a for a in sorulan) and f"{arac}.{p}" not in BASKA_YERDE: f.append(f"MCP {arac}: {p} parametresinin sorusu yok")
    for p in ortak["SRC"] + ortak["PROJ"]:
        if not any(p in x[2] for x in MCP): f.append(f"MCP ortak parametre {p}: soru yok")
    pbi = set(re.findall(r'"(pbi\w+)":', (KOK / "web/js/i18n.js").read_text(encoding="utf-8"))) | {"stepNameMismatch"}; yazili = json.dumps([x[5:] for x in KOMUT if len(x) > 5])
    for k in sorted(pbi):
        if k not in yazili: f.append(f"model kuralı {k}: soru yok")
    komut = (KOK / "mcp/cli.mjs").read_text(encoding="utf-8"); verilen = " ".join(a for x in KOMUT for a in x[2])
    for p in sorted(set(re.findall(r"^//     --([\w-]+)", komut, re.M))):
        if f"--{p}" not in verilen and p not in ("json",): f.append(f"komut satırı --{p}: soru yok")  # --json her SQL sorusunda okunur
    return kod, f


if __name__ == "__main__":
    kod, f = eksikler()
    print(f"{len(kod)} kural, {len(KURAL)} kural satırı, {len(MCP)} MCP sorusu, {len(KOMUT)} komut satırı sorusu. Eksik: {len(f)}")
    for x in f: print("EKSİK", x)
    sys.exit(1 if f else 0)
