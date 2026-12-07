// YEREL (Türkiye) takvim günü yardımcıları.
//
// toISOString() HER ZAMAN UTC verir. Türkiye UTC+3 olduğu için:
//
//   new Date().toISOString().slice(0, 10)
//     → GECE 00:00 ile 03:00 arasında "DÜN"ü verir (yerel 01:30 = UTC'de dün 22:30).
//       Gündüz doğru çalıştığı için hatanın gözden kaçması kolaydı.
//
//   new Date("2026-11-03T00:00:00").toISOString().slice(0, 10)
//     → "2026-11-02". Yerel gece yarısı UTC'de önceki günün 21:00'ı; bu yüzden bu
//       kalıp SAATTEN BAĞIMSIZ, HER ZAMAN bir gün geri veriyordu. Bakım dialogundaki
//       "sonraki bakım tarihi" ve araç kira dönemi sınırları hep bir gün kaymıştı.
//
// Yerel takvim günü kastedilen HER yerde toISOString() değil bu yardımcılar kullanılır.
//
// KASITLI UTC olanlar buraya GELMEZ:
//   - Arvento ingest / güzergah önbelleği / rapor: `Date.now() + 3 saat` ile TR gününü
//     sunucunun saat diliminden bağımsız üretir (sunucu UTC'de çalışıyor olabilir).
//   - gunluk-min-hesap, yakit-denetleme ertesiGun, bildirim-buda eşiği: girdisi ve
//     çıktısı zaten "YYYY-MM-DD" olan saf UTC takvim aritmetiği.
//   - created_at / updated_at gibi ZAMAN DAMGALARI: orada UTC doğru olan.

/** Bir Date'in YEREL takvim günü — "YYYY-MM-DD". */
export function yerelTarih(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/** Bugün — YEREL takvim günü, "YYYY-MM-DD". */
export function yerelBugun(): string {
  return yerelTarih(new Date());
}

/**
 * "YYYY-MM-DD" tarihine N gün ekler (negatif olabilir).
 *
 * Saf takvim aritmetiği: hesap UTC üzerinden yapılır ki saat dilimi bulaşmasın.
 * `new Date(t + "T00:00:00")` + `setDate` + `toISOString()` üçlüsü bir gün geriye
 * kaydırıyordu; bu fonksiyon o kalıbın yerine kullanılır.
 */
export function gunEkle(yyyymmdd: string, gun: number): string {
  const [y, m, d] = yyyymmdd.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return yyyymmdd;
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + gun);
  const yyyy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Belgeye tarih BASILMAYACAĞI zaman çıktıda onun yerine görünen kalıp — elle
 * doldurulsun diye boş bırakılır (gün/ay 4, yıl 5 nokta).
 *
 * Giden evrak ve banka yazışmasında "Çıktıda tarih yazılmasın" düğmesi bunu
 * `tarih_gosterim` sütununa yazar. Tarihin kendisi (`evrak_tarihi`) silinmez:
 * liste sıralaması ve belgenin kendi tarihindeki antet seçimi ona bakar.
 */
export const TARIH_GIZLI_GOSTERIM = "..../..../.....";
