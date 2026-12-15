// GERİYE DÖNÜK TARİH SINIRI — bordro ekranında çıkış / giriş / transfer.
//
// Yönetici olmayan kullanıcı bu işlemlerin tarihini bugünden en çok bu kadar gün
// geriye girebilir; daha eskisi için yöneticiye başvurulur. Yöneticide sınır yok.
//
// TEK YERDE: aynı kural ekranda on bir ayrı yerde (toplu çıkış, toplu transfer,
// tekil çıkış, işe geri alma, gün düzenleme, tarih kutularının min değeri...)
// hesaplanıyordu. Sayı elden geçirilirken biri atlanırsa kutu bir tarihe izin
// verip kaydet onu geri çeviriyor — kullanıcı neden olmadığını anlamıyor.
// Uyarı metinleri de bu sayıdan yazılır, metinle kural ayrı düşmesin.
export const GERIYE_DONUK_GUN = 10;
