// İzin yönetimi - Modül listesi, izin kontrolü, URL→modül anahtar dönüşümü
import type { IzinAksiyonu, Izinler } from "@/lib/supabase/types";

// Tüm modüller - sidebar ve izin matrisi bu listeyi kullanır
export type ModulTanim = {
  key: string;
  label: string;
  grup: string;
  /**
   * Bu modülde ANLAMI OLAN aksiyonlar. Verilmezse dördü de geçerli sayılır.
   * Amaç: izin matrisinde hiçbir kodun bakmadığı kutuyu işaretletmemek — işaretlenen
   * kutunun bir karşılığı yoksa "verdim ama olmadı" diye zaman kaybettirir.
   */
  aksiyonlar?: IzinAksiyonu[];
  /** Matriste modül adının altına düşen kısa açıklama (aksiyon kısıtlıysa sebebi). */
  not?: string;
};

// Sıra + grup + etiketler SIDEBAR ile birebir eşleşir (Yetki Ayarları matrisi sidebar'ı aynen yansıtsın).
// key'ler DEĞİŞMEZ (route koruması + mevcut izinler bozulmasın); yalnız grup/label güncellenir.
export const MODUL_LISTESI: ModulTanim[] = [
  // Büro Yönetimi
  { key: "iscilik-takibi", label: "İşçilik Durum Raporu", grup: "Büro Yönetimi" },
  { key: "bordro-takibi", label: "Bordro Takibi", grup: "Büro Yönetimi" },
  { key: "odeme-plani", label: "Ödeme Planı", grup: "Büro Yönetimi" },
  { key: "kredi-kartlari", label: "Kredi Kartları", grup: "Büro Yönetimi" },
  { key: "icra", label: "İcra Dosyaları", grup: "Büro Yönetimi" },
  { key: "ihale", label: "Sınır Değer Hesabı", grup: "Büro Yönetimi" },
  { key: "sozlesme", label: "Sözleşmeler", grup: "Büro Yönetimi" },
  // Yazışmalar
  // E-Tebligat'ta "ekle" ve "sil" YOK: tebligatı biz oluşturmuyoruz (yalnız gelenleri
  // alıyoruz) ve silmiyoruz (resmî belge; UETS'te silme yetkisi de kapalı tutuluyor).
  // "düzenle" = tebligatı AÇMA yetkisi — geri alınamaz, o kişinin adına kaydedilir.
  {
    key: "yazismalar-e-tebligat", label: "E-Tebligat", grup: "Yazışmalar",
    aksiyonlar: ["goruntule", "duzenle"],
    not: "Düzenle = tebligatı açma yetkisi (geri alınamaz, açan kişi kayda geçer)",
  },
  { key: "yazismalar-gelen-evrak", label: "Gelen Evrak", grup: "Yazışmalar" },
  { key: "yazismalar-giden-evrak", label: "Giden Evrak", grup: "Yazışmalar" },
  { key: "yazismalar-banka-yazismalari", label: "Banka Yazışmaları", grup: "Yazışmalar" },
  // Silinen kutusunda "düzenle" diye bir şey yok: kayıt ya geri yüklenir ya kalıcı silinir.
  {
    key: "yazismalar-silinen", label: "Silinen", grup: "Yazışmalar",
    aksiyonlar: ["goruntule", "ekle", "sil"],
    not: "Ekle = geri yükleme · Sil = kalıcı silme",
  },
  // Kasko & Sigorta
  { key: "araclar-sigorta-muayene", label: "Araç Listesi", grup: "Kasko & Sigorta" },
  // Belgeler elle eklenmiyor (poliçeler mailden işleniyor); düzenleme ve silme var.
  {
    key: "araclar-acente-takip", label: "Belgeler", grup: "Kasko & Sigorta",
    aksiyonlar: ["goruntule", "duzenle", "sil"],
  },
  // Salt rapor ekranı — yazma yok.
  { key: "araclar-acente-raporu", label: "Acente Raporu", grup: "Kasko & Sigorta", aksiyonlar: ["goruntule"] },
  // Araç Takip
  { key: "araclar-arvento-raporu", label: "Araç Çalışma Raporu", grup: "Araç Takip" },
  // Araç Bakım
  { key: "arac-bakim", label: "Bakım, Tamirat, Yedek Parça", grup: "Araç Bakım" },
  // Liste salt-okunur AMA sayaç değeri bu sayfadan elle yazılabiliyor (gösterge hücresi),
  // o yüzden "duzenle" de anlamlı. 14.12.2026'ya kadar yoktu: sayfa duzenle soruyordu,
  // modülde karşılığı olmadığı için yöneticide çalışıyor, kısıtlı kullanıcıda sessizce
  // hiç çalışmıyordu — izin matrisinde kutusu bile çıkmadığı için kimse fark etmedi.
  { key: "arac-bakim-arac-listesi", label: "Araç Listesi", grup: "Araç Bakım", aksiyonlar: ["goruntule", "duzenle"] },
  // Salt liste — elemanlar araç kartından yazılır, bu sayfa yalnız gösterir.
  { key: "arac-bakim-bakim-elemanlari", label: "Önerilen Bakım Elemanları", grup: "Araç Bakım", aksiyonlar: ["goruntule", "duzenle"] },
  // Puantaj
  { key: "puantaj-personel", label: "Personel Puantaj", grup: "Puantaj" },
  { key: "puantaj-arac", label: "Araç Puantaj", grup: "Puantaj" },
  // Yakıt
  { key: "yakit", label: "Yakıt Hareketleri", grup: "Yakıt" },
  // Kasa
  { key: "kasa-defteri", label: "Kasa Hareketleri", grup: "Kasa" },
  // Şantiye Defteri
  { key: "santiye-defteri", label: "Günlük Kayıtlar", grup: "Şantiye Defteri" },
  // Ayarlar
  { key: "yonetim-firmalar", label: "Firmalar", grup: "Ayarlar" },
  { key: "yonetim-santiyeler", label: "İş Deneyim Belgeleri", grup: "Ayarlar" },
  { key: "yonetim-haberler", label: "Bizden Haberler", grup: "Ayarlar" },
  { key: "yonetim-personel", label: "Personeller", grup: "Ayarlar" },
  { key: "yonetim-araclar", label: "Araçlar", grup: "Ayarlar" },
  // Endeks satırı silinmiyor; yalnız ekleniyor ve düzeltiliyor.
  { key: "yonetim-yi-ufe", label: "Yi-ÜFE", grup: "Ayarlar", aksiyonlar: ["goruntule", "ekle", "duzenle"] },
  { key: "yonetim-tanimlamalar", label: "Tanımlamalar", grup: "Ayarlar" },
];

// Gruplanmış modül listesi (izin matrisi için)
export function getGrupluModuller(): Record<string, ModulTanim[]> {
  const gruplar: Record<string, ModulTanim[]> = {};
  for (const m of MODUL_LISTESI) {
    if (!gruplar[m.grup]) gruplar[m.grup] = [];
    gruplar[m.grup].push(m);
  }
  return gruplar;
}

// URL path → modül anahtarı: /dashboard/yonetim/firmalar → yonetim-firmalar
export function pathToModuleKey(pathname: string): string | null {
  const clean = pathname.replace(/^\/dashboard\/?/, "");
  if (!clean) return null;

  const segments = clean.split("/");

  // Alt route'ları (yeni, [id]/duzenle, kiralik) ana modüle eşle
  const filtered = segments.filter(
    (s) => s !== "yeni" && s !== "duzenle" && s !== "kiralik" && !s.startsWith("[")
  );

  // UUID segmentlerini kaldır
  const withoutIds = filtered.filter(
    (s) => !/^[0-9a-f]{8}-[0-9a-f]{4}/.test(s)
  );

  if (withoutIds.length === 0) return null;

  // İlk iki segment veya tek segment → anahtar
  const key =
    withoutIds.length >= 2
      ? `${withoutIds[0]}-${withoutIds[1]}`
      : withoutIds[0];

  // Geçerli modül mü kontrol et
  const exists = MODUL_LISTESI.some((m) => m.key === key);
  return exists ? key : null;
}

// URL path → gerekli aksiyon
export function pathToAction(pathname: string): IzinAksiyonu {
  if (pathname.includes("/yeni") || pathname.includes("/kiralik")) return "ekle";
  if (pathname.includes("/duzenle")) return "duzenle";
  return "goruntule";
}

export type Rol = "yonetici" | "santiye_admin" | "kisitli";

// ── "Yakıt Personeli" ──
// AYRI BİR ROL DEĞİL: güvenlik modeli üç rol üzerine kurulu ve rol değeri 70'ten fazla yerde
// kontrol ediliyor (veritabanı kısıtı da var). Dördüncü bir rol eklemek her kontrolün yeniden
// denetlenmesini gerektirir ve gözden kaçan bir "kisitli" kontrolü sessizce yetki açar/kapatır.
// Bunun yerine: YAYGIN BİR KURULUMA AD VERİLDİ — yalnız Yakıt modülüne yetkili kısıtlı kullanıcı.
// Kullanıcı formunda tek seçimle kurulur, listede bu adla görünür; güvenlik tarafında hiçbir şey
// değişmez, kişi her yerde "kisitli" olarak değerlendirilir.
export const YAKIT_MODUL_KEY = "yakit";

/** Yakıt Personeli kurulumunun izin matrisi: yalnız Yakıt, silme hariç. */
export const YAKIT_PERSONELI_IZINLER: Izinler = {
  [YAKIT_MODUL_KEY]: { goruntule: true, ekle: true, duzenle: true, sil: false },
};

/** Kısıtlı kullanıcının AÇIK olan tek modülü Yakıt mı? */
export function yakitPersoneliMi(rol: Rol, izinler: Izinler | null | undefined): boolean {
  if (rol !== "kisitli") return false;
  const acikModuller = Object.entries(izinler ?? {})
    .filter(([, aksiyonlar]) => aksiyonlar && Object.values(aksiyonlar).some(Boolean))
    .map(([key]) => key);
  return acikModuller.length === 1 && acikModuller[0] === YAKIT_MODUL_KEY;
}

/** Kullanıcı listesinde ve formda gösterilen rol adı. */
export function rolEtiketi(rol: Rol, izinler?: Izinler | null): string {
  if (rol === "yonetici") return "Yönetici";
  if (rol === "santiye_admin") return "Şantiye Yöneticisi";
  return yakitPersoneliMi(rol, izinler) ? "Yakıt Personeli" : "Kısıtlı";
}

// İzin kontrolü
// Hem "kisitli" hem "santiye_admin" izin matrisinden geçer; aralarındaki fark
// VERİ KAPSAMINDA: kisitli sadece kendi kayıtlarını görür, santiye_admin
// atandığı şantiyelerin TÜM kullanıcılarının kayıtlarını görür. Modül erişimi
// her iki rol için de "izinler" matrisine göre belirlenir.
export function hasPermission(
  rol: Rol,
  izinler: Izinler,
  moduleKey: string,
  aksiyon: IzinAksiyonu
): boolean {
  // Olmayan bir modül anahtarı SESSİZCE "yetki yok" döner: özellik hiç çalışmaz,
  // izin matrisinde karşılığı olmadığı için kimse de fark etmez. Poliçe uyarısında
  // "araclar" diye olmayan bir anahtar soruldu ve uyarı aylarca yalnız yöneticilere
  // göründü. Bu yüzden geliştirmede YÜKSEK SESLE uyarıyoruz — yönetici kontrolünden
  // ÖNCE, yoksa hata yöneticide hiç görünmez (zaten öyle saklandı).
  if (process.env.NODE_ENV !== "production") {
    const modul = MODUL_LISTESI.find((m) => m.key === moduleKey);
    // yonetim-kullanicilar listede yok (yalnız yöneticiye açık), aşağıda ele alınıyor.
    if (!modul && moduleKey !== "yonetim-kullanicilar") {
      console.error(`hasPermission: "${moduleKey}" diye bir modül YOK — bu kontrol hiçbir zaman geçmeyecek.`);
    } else if (modul?.aksiyonlar && !modul.aksiyonlar.includes(aksiyon)) {
      console.error(`hasPermission: "${moduleKey}" modülünde "${aksiyon}" aksiyonu YOK — izin matrisinde kutusu bile çıkmıyor.`);
    }
  }

  // Yönetici her şeye erişebilir
  if (rol === "yonetici") return true;

  // Kullanıcılar modülü sadece yönetici
  if (moduleKey === "yonetim-kullanicilar") return false;

  // Kısıtlı + Şantiye admini: izin matrisi kontrolü
  const modulIzin = izinler[moduleKey];
  if (!modulIzin) return false;

  return modulIzin[aksiyon] === true;
}

// İzin matrisindeki dört aksiyon. Okuma kapısı (DB'deki modul_gorur) dördüne
// birden bakıyor: yazabilen okuyabilmeli, çünkü PostgREST yazmadan sonra satırı
// geri döndürüyor ve o dönüş select izni istiyor. Arayüz de aynı kuralı kullansın.
export const IZIN_AKSIYONLARI: IzinAksiyonu[] = ["goruntule", "ekle", "duzenle", "sil"];

// ANA EKRAN WIDGET'I -> HANGİ MODÜLÜN İZNİ GEREKİR (listeden BİRİ yeterli)
//
// Neden: widget görünürlüğü kullanıcı başına widget LİSTESİNE bağlı, izne değil.
// Veritabanında okuma izne bağlandıktan sonra, izni olmayan birinin açık widget'ı
// BOŞ kutu olarak kalırdı — RLS hata vermez, satırı süzer. Boş kutu "veri yok" gibi
// okunur; o yüzden izin yoksa widget hiç çizilmez ve verisi hiç çekilmez.
// Boş liste = izin gerekmez (yalnız endeks gibi genel bilgi).
export const WIDGET_MODULLERI: Record<string, string[]> = {
  yiufe: [],
  kasa_ozet: ["kasa-defteri"],
  icra_ozet: ["icra"],
  odeme_emri: ["icra"],
  sigorta_muayene: ["araclar-sigorta-muayene", "araclar-acente-takip"],
  yaklasan_bakim: ["arac-bakim", "arac-bakim-arac-listesi"],
  depo_yakit: ["yakit"],
  son_yakit: ["yakit"],
  eksik_evrak: ["yazismalar-giden-evrak"],
  santiye_defteri: ["santiye-defteri"],
  bordro_ozet: ["bordro-takibi", "iscilik-takibi"],
  eksik_veri_girisi: ["iscilik-takibi", "bordro-takibi"],
  arvento: ["araclar-arvento-raporu"],
};

// Kullanıcının görebileceği modül anahtarları
export function getAccessibleModuleKeys(
  rol: Rol,
  izinler: Izinler
): Set<string> {
  if (rol === "yonetici") {
    const all = new Set(MODUL_LISTESI.map((m) => m.key));
    all.add("yonetim-kullanicilar");
    return all;
  }

  // Kısıtlı + Şantiye admini: izinler matrisinden gelen modüller
  const keys = new Set<string>();
  for (const m of MODUL_LISTESI) {
    if (izinler[m.key]?.goruntule) {
      keys.add(m.key);
    }
  }
  return keys;
}

// Sidebar href → modül anahtarı (basit dönüşüm)
// İhale alt sayfaları (/dashboard/ihale/*) tek "ihale" modülü ile yetkilendirilir.
export function hrefToModuleKey(href: string): string {
  // İhale alt sekmeleri tek modül key'iyle: ihale
  if (href === "/dashboard/ihale" || href.startsWith("/dashboard/ihale/")) {
    return "ihale";
  }
  return href.replace("/dashboard/", "").replace(/\//g, "-");
}
