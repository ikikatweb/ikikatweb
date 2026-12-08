// SGK İŞYERİ SİCİL — saf yardımcılar. IMAP/DB/Node bağımlılığı YOK → hem sunucu sync'i (bildirge-fetch)
// hem client (dashboard: getBekleyenBildirgeler) güvenle import eder. bildirge-fetch bunları re-export eder.

// SGK işyeri sicil no — grup: mahiyet(1) işkolu(4) ünite(2) [ünite-eski(2)] sıra(7) il(3) ilçe(2) aracı(2) [kontrol(3)].
// Örnek (çıkış): "4 4100 01 1070267 060 04 67 000". Boşluk ZORUNLU (\s+): giriş formunda önünde kişinin
// 10 haneli SGK no'su var; \s* olsa gürültüye kayar. KONTROL grubu (000) OPSİYONEL: çıkış 8 grup verir,
// GİRİŞ formu son "000"i düşürür ("...64 5120.10") → 7 grupla da eşleşir. İKİNCİ ÜNİTE (yeni/eski) OPSİYONEL:
// bazı SGK formları (ör. isimle gelen "Naci Şahin.pdf") sicili "4 4299 01 01 1135903..." (çift ünite) verir.
const ISYERI_SICIL_RE = /(\d)\s+(\d{4})\s+(\d{2})(?:\s+(\d{2}))?\s+(\d{7})\s+(\d{3})\s+(\d{2})\s+(\d{2})(?:\s+(\d{3}))?(?!\d)/;

// `norm`: trUpper + boşluk teke inmiş metin. Dönüş: tek boşluklu sicil ("4 4100 ...") | null.
export function isyeriSicili(norm: string): string | null {
  const m = norm.match(ISYERI_SICIL_RE);
  return m ? m.slice(1).filter(Boolean).join(" ") : null; // opsiyonel grup boşsa (giriş) undefined'ı at
}

// Karşılaştırma: yalnız rakamlar
export const sicilDuz = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

// Numarayı bölümlerine ayırır. Kullanıcı sicili BİTİŞİK yazarsa (ör.
// "44221010110673790370887000") tek grup oluşur ve çekirdek ayrıştırılamaz; o durumda
// bildirge eşleşmesi false döner ve her giriş bildirgesinde boşuna "devam edeyim mi?"
// sorulur. Ölçüldü: bitişik yazımda sicilEslesir() false, boşlukluda true.
// 26 haneli tek grup, Gelir İdaresi'nin MUHSGK kılavuzundaki yerleşime göre bölünür:
// mahiyet(1) işkolu(4) yeni ünite(2) eski ünite(2) sıra(7) il(3) ilçe(2) kontrol(2) aracı(3).
function sicilGruplari(s: string | null): string[] {
  const g = (s ?? "").match(/\d+/g) ?? [];
  if (g.length === 1 && g[0].length === 26) {
    const r = g[0];
    return [r.slice(0, 1), r.slice(1, 5), r.slice(5, 7), r.slice(7, 9), r.slice(9, 16),
            r.slice(16, 19), r.slice(19, 21), r.slice(21, 23), r.slice(23, 26)];
  }
  return g;
}

// Sicil AYIRT EDİCİ ÇEKİRDEĞİ: işkolu(4) + sıra(7) + il(3) + ilçe(2) + aracı(2). Kullanıcı işçilik takibine
// PDF'ten farklı biçim girebiliyor (fazladan "01" grubu / tire) + giriş formu kontrolü düşürür → bu 5 alan
// işyerini benzersiz belirler; ünite/kontrol/biçim farkı yok sayılır, gerçek fark (sıra/il typo) yakalanır.
export function sicilCekirdek(s: string | null): string | null {
  const g = sicilGruplari(s);
  const i7 = g.findIndex((x) => x.length === 7);          // işyeri sıra no = tek 7 haneli grup
  if (i7 < 1) return null;                                // önünde en az işkolu olmalı
  const isKolu = [...g.slice(0, i7)].reverse().find((x) => x.length === 4); // sıra öncesi son 4-haneli
  const sonra = g.slice(i7 + 1);                          // sıra sonrası: il(3) ilçe(2) aracı(2) [kontrol(3)]
  if (!isKolu || sonra.length < 3) return null;
  // BAŞTAKİ SIFIRLAR ATILIR: aynı işyeri sicili iki ayrı SGK dökümünde farklı dolgulanıyor —
  // tekil bildirge "4 4100 01 1072444 060 05 13" yazarken 08.12.2026'da gelen TOPLU döküm aynı
  // işyerini "4 4100 1 1 1072444 60 5 13 0" diye bastı (il 060→60, ilçe 05→5). Sıfır farkı
  // yüzünden çekirdek tutmuyor ve her kişide boşuna "sicil uyuşmuyor, devam edeyim mi?" çıkıyordu.
  const sayi = (x: string) => x.replace(/^0+(?=\d)/, "");
  return [isKolu, g[i7], sonra[0], sonra[1], sonra[2]].map(sayi).join("|");
}

// İki sicil aynı işyeri mi? Çekirdek ayrıştırılabiliyorsa çekirdek eşitliği; değilse yalnız rakam eşitliği.
export function sicilEslesir(a: string | null, b: string | null): boolean {
  const ca = sicilCekirdek(a), cb = sicilCekirdek(b);
  if (ca && cb) return ca === cb;
  return sicilDuz(a).length > 0 && sicilDuz(a) === sicilDuz(b);
}
