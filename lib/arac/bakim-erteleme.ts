// BAKIM ERTELEME KURALI — tek yerde (30.11.2026).
//
// Sezon mayıs–aralık; aralık–nisan arası makineler parkta durur. Sezon sonunda bakım saati
// dolan makineyi "sezon başına ertele" diyebilmek için var. Erteleme HATIRLATMAYI susturur:
// ana sayfadaki yaklaşan bakım kutusu ve push bildirimi bu makineyi yazmaz. Araç Bakım >
// Araç Listesi'nde satır KIRMIZI kalır, yanına "Ertelendi" rozeti düşer — bilgi saklanmaz.
//
// Erteleme körlük değil, iki yoldan kendiliğinden düşer:
//   1) SÜRE — ertelenen tarih geçtiğinde,
//   2) ÇALIŞMA — erteleme anındaki gösterge saklanır (sql/arac_bakim_erteleme.sql); o andan
//      sonra eklenen çalışma eşiği aşarsa. Eşik 5 saat / 50 km: parka çekme, lowbed'e
//      yükleme, ısıtma gibi 1-2 saatlik rölanti ertelemeyi bozmaz, yarım günlük gerçek iş
//      bozar (kullanıcı onayı 30.11.2026).
//
// ÖLÇÜLEMEYEN HAL: aracın güncel göstergesi bilinmiyorsa (Arvento kaydı yok, elle okuma da
// yok) çalışma ölçülemez. O zaman erteleme yalnız SÜREYLE düşer ve bu durum ekranda
// yazılır — sessizce "çalışmıyor" varsayılmaz.

export const ERTELEME_ESIK_SAAT = 5;
export const ERTELEME_ESIK_KM = 50;

/** Erteleme alanları — arac_bakim kaydının ilgili kısmı. */
export type ErtelemeKayit = {
  erteleme_bitis?: string | null;      // YYYY-MM-DD
  erteleme_an?: string | null;         // ISO
  erteleme_gosterge?: number | null;
  erteleme_ad?: string | null;
  erteleme_not?: string | null;
};

export type ErtelemeDurumu = {
  bitis: string;
  an: string | null;
  ad: string | null;
  not: string | null;
  /** Erteleme anındaki gösterge (km/sa). Null ise o an ölçülememiş. */
  gosterge: number | null;
  /** Erteleme anından beri eklenen çalışma. Null ise ölçülemiyor. */
  calisma: number | null;
  esik: number;
  /** true → hatırlatma susturulur. false → erteleme düştü, uyarı geri geldi. */
  aktif: boolean;
  /** Neden düştü: süre bitti mi, araç çalışmaya mı başladı. */
  dusme: "sure" | "calisma" | null;
};

/** Türkiye saatine göre bugün (YYYY-MM-DD) — sunucu UTC'de olsa da gün kaymaz. */
export function bugunTR(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
}

/**
 * Bir bakım kaydının erteleme durumunu çözer.
 * @param gosterge Aracın GÜNCEL göstergesi (tahmini varsa o — erteleme anında da aynı
 *                 temelle yazılır, yoksa iki farklı ölçekte sayı karşılaştırılırdı).
 */
export function ertelemeDurumu(
  kayit: ErtelemeKayit | null | undefined,
  opts: { saatMi: boolean; gosterge: number | null; bugun?: string },
): ErtelemeDurumu | null {
  const bitis = kayit?.erteleme_bitis ?? null;
  if (!bitis) return null;

  const esik = opts.saatMi ? ERTELEME_ESIK_SAAT : ERTELEME_ESIK_KM;
  const bugun = opts.bugun ?? bugunTR();
  const baz = kayit?.erteleme_gosterge ?? null;
  const calisma = baz != null && opts.gosterge != null
    ? Math.max(opts.gosterge - baz, 0)
    : null;

  let dusme: ErtelemeDurumu["dusme"] = null;
  if (bugun > bitis) dusme = "sure";
  else if (calisma != null && calisma > esik) dusme = "calisma";

  return {
    bitis,
    an: kayit?.erteleme_an ?? null,
    ad: kayit?.erteleme_ad ?? null,
    not: kayit?.erteleme_not ?? null,
    gosterge: baz,
    calisma,
    esik,
    aktif: dusme === null,
    dusme,
  };
}

/** Hatırlatma susturulmuş mu? (ana sayfa kutusu ve push bildirimi bunu kullanır) */
export function ertelemeAktif(
  kayit: ErtelemeKayit | null | undefined,
  opts: { saatMi: boolean; gosterge: number | null; bugun?: string },
): boolean {
  return ertelemeDurumu(kayit, opts)?.aktif ?? false;
}

/** Sezon başı önerisi: bugünden sonraki ilk 1 Mayıs (mayısta ertelenirse gelecek yıl). */
export function sezonBasiOneri(bugun?: string): string {
  const g = bugun ?? bugunTR();
  const yil = Number(g.slice(0, 4));
  const mayis = `${yil}-05-01`;
  return g < mayis ? mayis : `${yil + 1}-05-01`;
}
