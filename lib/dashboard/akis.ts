// ANA EKRAN YAPILACAKLAR AKIŞI — ortak tipler ve kova (grup) kuralı.
//
// Akış, kaynağı ne olursa olsun TARİHİ OLAN işleri tek listede toplar: sigorta,
// muayene, taşıt kartı, araç bakımı, SGK primi, icra cevabı, ödeme emri itirazı.
// Kartlar yerini almaz — akış "bugün neye bakmalıyım" sorusunu cevaplar, iş
// kartında yapılır.
//
// Bu dosya hem ana ekranda hem de kendi verisini kendi çeken kartlarda (icra,
// ödeme emri) kullanılıyor; satırın biçimi tek yerde dursun diye ayrıldı.

/** Akıştaki satırın geldiği defter. Anahtar öneki de budur. */
export type AkisKaynak = "sigorta" | "bakim" | "sgk" | "icra" | "odeme";

/** Kendi verisini kendi çeken kartların ana ekrana bildirdiği satır. */
export type AkisDisKayit = {
  /** "icr:<id>" / "ode:<id>" — kaynak öneki olmadan iki tablonun id'si çakışır. */
  anahtar: string;
  kaynak: AkisKaynak;
  /** Satırın başındaki tür etiketi: "İcra cevabı", "Ödeme emri itirazı". */
  etiket: string;
  /** Kim/ne: borçlu adı, plaka, şantiye adı. */
  konu: string;
  /** İkinci satır — alacaklı, dosya no, şantiye. Yoksa boş bırakılır. */
  alt?: string;
  /** Son gün (ISO, "YYYY-AA-GG"). Hesaplanamıyorsa null. */
  tarih: string | null;
  /** Son güne kalan tam gün; negatif = geçti. Bilinmiyorsa null. */
  kalanGun: number | null;
  /**
   * Durum imzası. Değişirse "gördüm"/"sonra bak" işaretleri düşer ve iş yeniden
   * görünür (bkz. sql/ana_ekran_akis_isaret.sql). Genelde son tarihin kendisi.
   */
  imza: string;
};

/** Sunucudaki işaret kaydı (app/api/ana-ekran-akis). */
export type AkisIsaret = {
  ilkGorulme: string;
  gorulenAt: string | null;
  sonraAt: string | null;
  imza: string | null;
};

/**
 * İşaret HÂLÂ GEÇERLİ Mİ? İş değiştiyse (imza tutmuyorsa) eski "gördüm" ya da
 * "sonra bak" yok sayılır — işaret kalıcı susturma değildir.
 */
export function isaretGecerli(isaret: AkisIsaret | undefined, imza: string): boolean {
  if (!isaret) return false;
  // İmzası hiç yazılmamış eski satır: işareti geçerli say, yoksa kayıt bir işe yaramaz.
  if (isaret.imza == null) return true;
  return isaret.imza === imza;
}

/** "Sonra bak" süresi dolmuş mu? Dolmuşsa satır akışa geri döner. */
export function sonraSuresiDoldu(isaret: AkisIsaret | undefined, imza: string, simdi = Date.now()): boolean {
  if (!isaretGecerli(isaret, imza) || !isaret?.sonraAt) return true;
  return new Date(isaret.sonraAt).getTime() <= simdi;
}

/** Akış kovaları — liste bunlara bölünür. */
export type AkisKova = "gecikmis" | "bugun" | "hafta" | "sonra" | "tarihsiz";

export const KOVA_BASLIK: Record<AkisKova, string> = {
  gecikmis: "Gecikmiş",
  bugun: "Bugün – yarın",
  hafta: "Bu hafta",
  sonra: "Sonraki 30 gün",
  tarihsiz: "Tarihi belli değil",
};

/**
 * Satır hangi kovaya düşer? Tek kural, altı kaynak için de aynı — akışın bütün
 * anlamı bu: kaynağı farklı iki iş aynı gün bitiyorsa yan yana dursun.
 * Tarihi hesaplanamayanlar en sona ayrı kovaya düşer; sessizce "sonra"ya
 * karışırlarsa gerçek bir son günü varmış gibi okunur.
 */
export function kova(kalanGun: number | null): AkisKova {
  if (kalanGun == null) return "tarihsiz";
  if (kalanGun < 0) return "gecikmis";
  if (kalanGun <= 1) return "bugun";
  if (kalanGun <= 7) return "hafta";
  return "sonra";
}

export const KOVA_SIRA: AkisKova[] = ["gecikmis", "bugun", "hafta", "sonra", "tarihsiz"];
