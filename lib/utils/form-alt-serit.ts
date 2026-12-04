/**
 * Formların en altındaki Kaydet/İptal şeridi — SİTE GENELİ KURAL.
 *
 * Şerit `sticky bottom-0` ile duruyor; altından form satırları kayıp gidiyor.
 * İki yerden sızıntı oluyordu, ikisi de kullanıcı tarafından bildirildi:
 *
 *  1. Yarı saydam arka plan (bg-white/95 gibi): düğmelerin ARKASINDAN geçen
 *     satırlar okunuyordu. Arka plan tam opak olmak zorunda.
 *  2. Kaydırılan kabın alt dolgusu (DialogContent p-4/p-5): sticky öğe
 *     kabın içerik kutusunda durduğu için dolgu kadar boşluk kalıyor ve
 *     şeridin ALTINDAN sayfa görünüyordu. Buradaki beyaz gölge o boşluğu
 *     kapatır — gölge yerleşimi ve kaydırma yüksekliğini etkilemez,
 *     negatif margin gibi kabın dolgusunu bilmeyi gerektirmez.
 *
 * Kullanım: <div className={`${ALT_SERIT} justify-end gap-3`}>
 */
export const ALT_SERIT =
  "sticky bottom-0 z-20 mt-6 flex items-center border-t border-gray-200 " +
  "bg-white px-1 py-3 shadow-[0_2rem_0_0_#fff]";

/**
 * Yalnız (2) numaralı sızıntıyı kapatan parça: kendi düzeni olan, hazır
 * şeritlere eklenir. Kaydırılan kabın alt dolgusunu beyazla boyar; yerleşimi
 * ve kaydırma yüksekliğini değiştirmez, kabın dolgusunun kaç piksel olduğunu
 * bilmek gerekmez (negatif margin'in aksine).
 */
export const ALT_SERIT_DOLGU_KAPAT = "shadow-[0_2rem_0_0_#fff]";
