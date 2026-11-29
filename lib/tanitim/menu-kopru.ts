// SAYFAYI TANI ↔ SAYFANIN KENDİ MENÜSÜ — iki menü üst üste binmesin (30.11.2026).
//
// SORUN: masaüstünde sağ tıkta sorun yoktu; sayfanın kendi menüsü olayı preventDefault
// ettiği için genel "Sayfayı Tanı" menüsü karışmıyordu. TELEFONDA ise genel menü parmağı
// basılı tutmayı kendi sayacıyla dinliyor (dokunmatikte sağ tık yok). Android uzun basmada
// hem o sayaç doluyor hem de tarayıcı contextmenu olayını yollayıp sayfanın menüsünü
// açıyordu: iki menü üst üste biniyordu.
//
// ÇÖZÜM: sayfanın menüsü açıldığında burayı haber verir; genel menü hem bekleyen sayacını
// iptal eder hem de açıldıysa kapanır. Bilgi kaybolmasın diye "Sayfayı Tanı" maddesi
// sayfanın kendi menüsünün EN ALTINA eklenir (components/shared/sayfayi-tani-maddesi).
//
// Olaylar window üzerinden gider: menüler birbirini içe aktarmasın, hangi sayfada hangi
// menü varsa yalnız o çağırsın.

/** Üst bardaki klaket düğmesi ve menü maddesi bunu yayar; tanıtım penceresi dinler. */
export const TANITIM_OLAY = "sayfayi-tani";

/** Sayfanın kendi sağ tık / uzun basma menüsü açıldı. */
export const SAYFA_MENUSU_OLAY = "sayfa-menusu-acildi";

/**
 * Sayfanın kendi menüsü açılırken çağrılır (onContextMenu içinde).
 * Genel "Sayfayı Tanı" menüsü bu sayfada açılmaz; açıldıysa kapanır.
 */
export function sayfaMenusuAcildi(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(SAYFA_MENUSU_OLAY));
}

/** Tanıtım videosunu doğrudan açar (menüye uğramadan). */
export function tanitimiAc(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(TANITIM_OLAY));
}
