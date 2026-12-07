// SAYIYI YAZIYLA YAZ — "3 (Üç) sayfa", "12 (On İki) maddeden ibaret" gibi
// resmî yazım için. Taşeronluk sözleşmesinde sayfa, madde, süre ve nüsha
// sayıları hem rakamla hem yazıyla basılıyor.
//
// Tam sayı ve POZİTİF bekler; sözleşmede geçen sayılar (gün, sayfa, madde,
// nüsha, tutar) zaten öyle. Sınırların dışında kalan değer için boş dönülüyor:
// uydurma bir yazı basmaktansa parantez hiç basılmasın.

const BIRLER = ["", "Bir", "İki", "Üç", "Dört", "Beş", "Altı", "Yedi", "Sekiz", "Dokuz"];
const ONLAR = ["", "On", "Yirmi", "Otuz", "Kırk", "Elli", "Altmış", "Yetmiş", "Seksen", "Doksan"];

/** 0–999 arası. Üç haneliyi "İki Yüz Otuz Beş" gibi yazar. */
function ucHane(n: number): string[] {
  const p: string[] = [];
  const yuz = Math.floor(n / 100);
  const on = Math.floor((n % 100) / 10);
  const bir = n % 10;
  // "Bir Yüz" denmez, "Yüz" denir.
  if (yuz > 0) p.push(...(yuz === 1 ? ["Yüz"] : [BIRLER[yuz], "Yüz"]));
  if (on > 0) p.push(ONLAR[on]);
  if (bir > 0) p.push(BIRLER[bir]);
  return p;
}

/**
 * 12 → "On İki", 1000 → "Bin", 2500 → "İki Bin Beş Yüz".
 * Her kelimenin baş harfi büyük: belgedeki yazım böyle ("3 (Üç) sayfa").
 * 0 → "Sıfır". Geçersiz/negatif/çok büyük (≥ 1.000.000) değerde boş dizgi.
 */
export function sayiYaziyla(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "";
  const t = Math.trunc(n);
  if (t < 0 || t >= 1_000_000) return "";
  if (t === 0) return "Sıfır";

  const bin = Math.floor(t / 1000);
  const kalan = t % 1000;
  const p: string[] = [];
  // "Bir Bin" denmez, "Bin" denir.
  if (bin > 0) p.push(...(bin === 1 ? ["Bin"] : [...ucHane(bin), "Bin"]));
  if (kalan > 0) p.push(...ucHane(kalan));
  return p.join(" ");
}

/** "3 (Üç)" — rakam ve yazının birlikte basıldığı yerler için. */
export function sayiVeYazi(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "";
  const yazi = sayiYaziyla(n);
  return yazi ? `${Math.trunc(n)} (${yazi})` : String(Math.trunc(n));
}
