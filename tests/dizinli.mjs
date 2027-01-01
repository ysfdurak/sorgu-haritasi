// 0.16.0: yavaşlık uyarısı yalnız dizinli sütunda "orta"dır. Sorgudaki her tablonun her sütununa dizin kurulmuş gibi şema üretir.
export const YAVAS = /^(nonSargable|joinFunc|joinOr)$/;
export const dizinler = q => {
  const S = new Set([...q.matchAll(/\b\w+\.(\w+)\b/g)].map(m => m[1]).concat([...q.matchAll(/\((\w+)\)/g)].map(m => m[1]))), T = new Set([...q.matchAll(/\b(?:FROM|JOIN)\s+((?:\w+\.)?[a-z_]\w*)/gi)].map(m => m[1]));
  return [...T].flatMap(t => [...S].map(c => `CREATE INDEX x ON ${t} (${c});`)).join('\n');
};
