// Supabase veritabanı tip tanımları - Tablolar eklendikçe güncellenecek

export type Firma = {
  id: string;
  sira_no: number;
  durum: "aktif" | "pasif";
  firma_adi: string;
  kisa_adi: string | null;
  vergi_no: string | null;
  /** Bağlı olunan vergi dairesi — sözleşmelerde VKN ile birlikte basılır. */
  vergi_dairesi?: string | null;
  /** Sözleşmelerde MADDE 07 yetkili mahkeme ili — sözleşmede düzenlenebilir. */
  yetkili_il?: string | null;
  /** İletişim telefonu. Araç sözleşmesinde basılmaz, taşeronluk sözleşmesinde MADDE 01'de basılır. */
  telefon?: string | null;
  /** Kurumsal iletişim e-postası — SMTP gönderici adresinden ayrı, sözleşmede basılır. */
  eposta?: string | null;
  faks?: string | null;
  adres: string | null;
  renk: string | null;
  kase_url: string | null;
  /** Kenar çubuğunda/giriş ekranında dönen logo (sql/firmalar_logo.sql). Boşsa dönmez. */
  logo_url?: string | null;
  /** Yazışma evraklarında basılan GRİ antet. Antet yüklenince renkli asıldan otomatik üretilir. */
  antet_url: string | null;
  /** Antetin RENKLİ aslı — yalnız mail başlığında kullanılır (sql/firmalar_antet_renkli.sql). */
  antet_renkli_url?: string | null;
  smtp_host: string | null;
  smtp_port: number | null;
  smtp_user: string | null;
  smtp_password: string | null;
  smtp_sender_name: string | null;
  // İhale katılımcı listesinde "bizim firma" olarak işaretlemek için
  // Sadece bu flag'i true olan firmalar isOwnCompany kontrolünden geçer
  bizim_firma: boolean | null;
  // Firma yetkilileri — sigortalanamayan (personel kaydı olmayan) kişiler de burada.
  // Teknik personel rolü atanırken bu listeden seçilir.
  yetkililer?: { ad: string; gorev?: string | null }[] | null;
  smtp_sender_email: string | null;
  created_at: string;
  updated_at: string;
};

export type FirmaInsert = Omit<Firma, "id" | "sira_no" | "created_at" | "updated_at">;
export type FirmaUpdate = Partial<FirmaInsert>;

export type YiUfe = {
  id: string;
  yil: number;
  ay: number;
  endeks: number;
  created_at: string;
};

export type YiUfeInsert = Omit<YiUfe, "id" | "created_at">;

export type Santiye = {
  id: string;
  sira_no: number;
  durum: "aktif" | "tamamlandi" | "tasfiye" | "devir";
  is_adi: string;
  il?: string | null; // işin bulunduğu il (Araç Takip görme izni + genel bilgi). tr-iller.json ile aynı yazım.
  is_grubu: string | null;
  benzer_is_grubu: string | null; // Benzer İş Grubu (A-V, B-II vb.)
  ekap_belge_no: string | null;
  ihale_kayit_no: string | null;
  ilan_tarihi: string | null;
  ihale_tarihi: string | null;
  yuklenici_firma_id: string | null;
  is_ortak_girisim: boolean;
  ortaklik_orani: number | null;
  sozlesme_bedeli: number | null;
  // ASGARİ İŞÇİLİK ORANI (%) — SGK prim hesabının çarpanı. İhaleli işte ZORUNLU.
  // Netsim iş kartından gelir (K_ASGARI_ISCILIK_ORANI), formdan elle değiştirilebilir.
  // İşçilik Durum Raporu bu değeri OKUR; eski yeri olan iscilik_takibi.iscilik_orani
  // artık okunmuyor (bkz. sql/santiye_asgari_iscilik.sql).
  asgari_iscilik_orani?: number | null;
  // Senkronun en son yazdığı oran (gölge alan). Değerle eşitse oran Netsim kaynaklıdır
  // → "N" rozeti. Tutmuyorsa kullanıcı elle girmiştir, senkron bir daha dokunmaz.
  netsim_asgari_iscilik_orani?: number | null;
  // Sözleşme bedelinin para birimi: TRY (varsayılan), USD, EUR
  para_birimi: "TRY" | "USD" | "EUR" | null;
  // Fiyat farkı (Yi-ÜFE) hesaplaması yapılsın mı?
  // - true (varsayılan): FF Dahil Kalan Tutar ve Fiyat Farkı sütunlarında hesaplanır
  // - false: hesaplama yapılmaz, sadece sözleşme bedeli baz alınır
  ff_hesaplanacak: boolean | null;
  // Teknik personel sayısı (geriye uyumluluk).
  // YENİ: teknik_personeller string array olarak isimleri tutar. Yeni form bunu kullanır.
  // Eski sayım için: sayım = teknik_personeller.length (varsa). Aksi halde teknik_personel_sayisi.
  // DB sütunu: teknik_personel_sayisi INTEGER NULL, teknik_personeller TEXT[] NULL.
  teknik_personel_sayisi?: number | null;
  teknik_personeller?: string[] | null;
  // İşyeri tesliminden sonra teknik personel ataması için tanınan süre (gün).
  // Teknik gerekli işlerde null/boş → 10 gün varsayılır (takip yapılır); "teknik gerekli değil" işlerde null = takip yok.
  teknik_atama_gun?: number | null;
  sozlesme_tarihi: string | null;
  /** İhaleyi yapan idare — taşeronluk sözleşmesinde MADDE 01'de basılır. */
  idare_adi?: string | null;
  sozlesme_imzalanmadi?: boolean | null; // "Henüz Sözleşme imzalanmadı" — true → sözleşme tarihi opsiyonel + 7g ana sayfa hatırlatma
  isyeri_teslim_tarihi: string | null;
  is_suresi: number | null;
  is_bitim_tarihi: string | null;
  sure_uzatimlari: number[];
  sure_uzatimi: number | null;
  sure_uzatimli_tarih: string | null;
  ff_dahil_kalan_tutar: number | null;
  sozlesme_fiyatlariyla_gerceklesen: number | null;
  // Netsim entegrasyonu (scripts/netsim-sync.ts) — bkz. sql/netsim_eslestirme.sql
  netsim_nokta_no?: number | null;        // Netsim ISLMNOKT.ISLEM_NOKTASI_NO
  netsim_son_senkron?: string | null;     // en son ne zaman yazıldı
  // Senkronun en son yazdığı değer. sozlesme_fiyatlariyla_gerceklesen bununla
  // aynıysa değer Netsim kaynaklıdır → ekranda "Netsim" rozeti gösterilir.
  netsim_gerceklesen?: number | null;
  // Site-Netsim farkı kontrol edildi, site doğru kabul edildi. Değer: kabul
  // anındaki Netsim tutarı — Netsim değişirse rapor yeniden uyarsın diye.
  netsim_fark_kabul?: number | null;
  tasfiye_tarihi: string | null;
  devir_tarihi: string | null;
  gecici_kabul_itibar_tarihi: string | null; // geçici kabul İTİBAR tarihi (kabulün geçerli sayıldığı tarih)
  onay_tarihi_yok?: boolean | null; // belgede tasdik tarihi yok — "Onay tarihi yok" tiki kalıcı tutulur
  calisilmayan_donem_yok?: boolean | null; // bu işte çalışılmayan dönem yok — tik kalıcı tutulur
  gecici_kabul_tarihi: string | null;         // geçici kabul ONAY tarihi (belge/onay tarihi)
  gecici_kabul_url: string | null;
  kesin_kabul_tarihi: string | null;
  kesin_kabul_url: string | null;
  is_deneyim_url: string | null;
  // İHALELİ İŞ mi? true (varsayılan) → ana sayfa "Projelerimiz" ve Bordro "Şantiye Özeti"nde görünür.
  // false → bu iki yerde GÖSTERİLMEZ (ör. ihalesiz/özel işler). Form'da "İş Tanımları" yanındaki tik.
  ihaleli?: boolean;
  calisilmayan_bas: string | null; // çalışılmayan dönem başlangıcı (opsiyonel)
  calisilmayan_bit: string | null; // çalışılmayan dönem bitişi (opsiyonel)
  depo_kapasitesi: number | null;
  created_at: string;
  updated_at: string;
};

// Bizden Haberler — ana sayfada gösterilen firma haberleri (yönetim: /dashboard/yonetim/haberler).
export type Haber = {
  id: string;
  baslik: string;
  ozet: string | null;
  icerik: string;
  gorsel_url: string | null;
  yayinda: boolean;
  created_at: string;
  created_by: string | null;
};
export type HaberInsert = Omit<Haber, "id" | "created_at">;
export type HaberUpdate = Partial<HaberInsert>;

export type SantiyeInsert = Omit<Santiye, "id" | "sira_no" | "created_at" | "updated_at">;
export type SantiyeUpdate = Partial<SantiyeInsert>;

export type SantiyeWithRelations = Santiye & {
  firmalar?: { firma_adi: string; sira_no?: number; renk?: string | null } | null;
};

// İş grubu dağılımı: bir şantiyenin gerçekleşen tutarının iş gruplarına bölünmesi
export type SantiyeIsGrubu = {
  id: string;
  santiye_id: string;
  is_grubu: string;
  tutar: number;
  created_at: string;
};

export type SantiyeOrtagi = {
  id: string;
  santiye_id: string;
  firma_id: string;
  oran: number;
  is_pilot: boolean;
};

export type Personel = {
  id: string;
  tc_kimlik_no: string;
  ad_soyad: string;
  // Kaydı açan / en son güncelleyen kullanıcı (sql/personel_kim_acti.sql).
  // Eski kayıtlarda boştur — bu bilgi 11.09.2026'dan önce tutulmuyordu.
  created_by?: string | null;
  created_by_ad?: string | null;
  updated_by?: string | null;
  updated_by_ad?: string | null;
  meslek: string | null;
  gorev: string | null;
  santiye_id: string | null;
  maas: number | null;
  // Brüt ücret — sadece admin (yönetici) ve şantiye yöneticisi görür/düzenler.
  // DB sütunu: brut_ucret NUMERIC NULL. Eski kayıtlarda olmayabilir → optional.
  brut_ucret?: number | null;
  izin_hakki: number | null;
  mesai_ucreti_var: boolean;
  ise_giris_tarihi: string | null;
  ev_telefon: string | null;
  cep_telefon: string | null;
  durum: "aktif" | "pasif";
  pasif_tarihi: string | null;
  // Yeniden aktife alma tarihi — pasiften aktife dönüşte set edilir.
  // pasif_tarihi ile birlikte kullanılır: pasif_tarihi ≤ gün < aktif_alma_tarihi
  // aralığındaki günler "pasifken aktife alınmış" sayılır ve puantaj kilidi olur.
  // Personel tekrar pasife alınırsa NULL'a çevrilir.
  aktif_alma_tarihi?: string | null;
  // Personel tipi: "kadro" (firma kadrolu) | "taseron" (taşeron çalışanı).
  // Bordro Takibi'nden eklenenler "taseron" olarak işaretlenir; her ikisi de
  // bordro kanban'ında görünür ama Personeller sayfasında filtrelenebilir.
  personel_tipi?: "kadro" | "taseron";
  // Teknik personel bayrağı — sadece bilgi amaçlı (rozet için).
  // Giriş/çıkış/atama mantığını ETKİLEMEZ. Eski şemada bu kolon yoksa undefined gelir.
  is_teknik?: boolean;
  // Öğrenim durumu — personel/taşeron EKLERKEN zorunlu (form doğrulaması).
  // Eski kayıtlarda NULL olabilir; kolon yoksa sql/personel_ogrenim.sql çalıştırılmalı.
  ogrenim_durumu?: string | null;
  created_at: string;
  updated_at: string;
};

// Öğrenim durumu seçenekleri — personel formu + bordro taşeron ekleme aynı listeyi kullanır.
export const OGRENIM_DURUMLARI = [
  "Okur-Yazar Değil",
  "Okur-Yazar",
  "İlkokul",
  "Ortaokul",
  "Lise",
  "Ön Lisans",
  "Lisans",
  "Yüksek Lisans",
  "Doktora",
] as const;

// Kaydı kim açtı / kim güncelledi — bkz. sql/personel_kim_acti.sql.
// Insert/Update tipinden çıkarılır: bu alanları form değil, createPersonel/updatePersonel doldurur.
export type PersonelInsert = Omit<
  Personel,
  "id" | "created_at" | "updated_at" | "created_by" | "created_by_ad" | "updated_by" | "updated_by_ad"
>;
export type PersonelUpdate = Partial<PersonelInsert>;

export type PersonelWithRelations = Personel & {
  santiyeler?: { is_adi: string } | null;
};

// Personel-Şantiye çoklu atama ilişki tablosu
// Bir personel aynı anda birden fazla şantiyeye atanabilir.
export type PersonelSantiye = {
  personel_id: string;
  santiye_id: string;
  atanma_tarihi: string;
};

// Personel atama geçmişi — transfer ve gün sayısı takibi için.
// Her satır bir personelin bir şantiyede ne zaman başladığını + ne zaman ayrıldığını tutar.
// bitis_tarihi NULL → personel halen o şantiyede çalışıyor.
export type PersonelAtamaGecmisi = {
  id: string;
  personel_id: string;
  santiye_id: string;
  baslangic_tarihi: string;       // YYYY-MM-DD
  bitis_tarihi: string | null;     // YYYY-MM-DD veya NULL
  is_teknik?: boolean;             // Bu atama döneminde personel teknik personel mi
  created_at: string;
};
export type PersonelAtamaGecmisiInsert = Omit<PersonelAtamaGecmisi, "id" | "created_at">;

// Personel × Şantiye × Ay bazlı manuel gün override.
// Atama tarihlerini etkilemez — sadece o ay için gün sayısını görsel olarak değiştirir.
export type PersonelAtamaManuelGun = {
  id: string;
  personel_id: string;
  santiye_id: string;
  ay: string;       // "YYYY-MM"
  gun: number;
  created_at: string;
};

export type Arac = {
  id: string;
  sira_no: number;
  tip: "ozmal" | "kiralik";
  durum: "aktif" | "pasif" | "trafikten_cekildi";
  plaka: string;
  marka: string | null;
  model: string | null;
  cinsi: string | null;
  yili: number | null;
  arac_degeri: number | null;
  // Araç bedelinin son güncellenme tarihi (manuel bedel düzenleme zamanı)
  arac_degeri_updated_at: string | null;
  sayac_tipi: "km" | "saat" | null;
  guncel_gosterge: number | null;
  // SAYAÇTAN OKUNAN DEĞER + OKUMA ANI + YAZAN. guncel_gosterge'in tarihi yok; bu üçlü ANI
  // taşıdığı için tahmini göstergeye TABAN olur: o andan sonrası Arvento'dan eklenir, öncesi
  // eklenmez (lib/arac/tahmini-gosterge). Panelde gösterge yazılınca/değiştirilince üçü de
  // guncel_gosterge ile BİRLİKTE damgalanır (sql/arac_gosterge_okumasi.sql tetikleyicisi).
  son_okuma_deger?: number | null;
  son_okuma_tarihi?: string | null;
  son_okuma_by?: string | null;
  son_okuma_ad?: string | null;
  // Saat makinesinde Arvento çalışma saatini sayaç saatine çeviren katsayı (lib/arvento/makine-saat).
  saat_katsayi?: number | null;
  // 1 depo (tam dolum) ile gidilebilecek km veya çalışabilecek saat. Yakıt verirken
  // iki dolum arası fark bu değeri AŞARSA "dışarıdan yakıt alındı" otomatik işaretlenir.
  depo_menzil: number | null;
  // PERİYODİK BAKIM ARALIĞI (sql/arac_bakim_araligi.sql): iş makinesinde SAAT, araçta KM.
  // Bakım kaydedilirken "sıradaki bakım" = o bakımda okunan değer + bu aralık olarak
  // kendiliğinden dolar (gün karşılığı boşsa 365). Boşsa öneri yapılmaz — uydurulmaz.
  /** Periyodik bakım gerekir mi? false ise araç bakım listelerine hiç girmez
   *  (dorse, römork gibi). null = henüz seçilmedi, "gerekir" gibi davranılır.
   *  sql/arac_periyodik_bakim.sql */
  periyodik_bakim?: boolean | null;
  bakim_araligi?: number | null;
  bakim_araligi_gun?: number | null;
  // ÖNERİLEN BAKIM ELEMANLARI (sql/arac_bakim_elemanlari_liste.sql): araç kartında
  // yazılır, bakım kaydı açılırken kullanıcıya gösterilir. SERBEST LİSTE — araç çeşidi
  // sabit alanlara sığmıyor (greyderde şanzıman filtresi, kamyonda kurutucu, birinde
  // polen filtresi hiç yok). Ad da değer de serbest metin; sıra kullanıcının sırası.
  bakim_elemanlari?: BakimElemani[] | null;
  // Puantaja "tam gün" yazılabilmesi için gereken asgari günlük iş (km ya da saat).
  // Boşsa varsayılan: km sayaçta 10 km, saat sayaçta 8 saat. sql/arac_gunluk_min_calisma.sql
  gunluk_min_calisma?: number | null;
  santiye_id: string | null;
  firma_id: string | null;
  hgs_saglayici: string | null;
  motor_no: string | null;
  sase_no: string | null;
  yakit_tipi: string | null;
  son_muayene_tarihi: string | null;
  trafik_sigorta_bitis: string | null;
  kasko_bitis: string | null;
  muayene_bitis: string | null;
  tasit_karti_bitis: string | null;
  ruhsat_url: string | null;
  /**
   * BİNEK ARAÇ LASTİKLERİ (sql/arac_lastik.sql) — araçta hangi takım VAR.
   * Yalnız cinsi "Binek" araçlarda soruluyor; diğerlerinde dokunulmuyor.
   * ÜÇ TİKİN BOŞ OLMASI "yok" DEMEK DEĞİL: lastik_guncelleme boşsa o aracın
   * bilgisi henüz GİRİLMEMİŞTİR. Kim/ne zaman damgasını veritabanı vurur.
   */
  lastik_yazlik?: boolean | null;
  lastik_kislik?: boolean | null;
  lastik_dort_mevsim?: boolean | null;
  lastik_guncelleme?: string | null;
  lastik_guncelleyen_by?: string | null;
  lastik_guncelleyen_ad?: string | null;
  /** Ruhsat seri ve no — TÜVTÜRK randevu ekranının plakadan sonra istediği alan. */
  ruhsat_seri_no?: string | null;
  /** Alınan TÜVTÜRK muayene randevusu (ISO an). Muayene bitişi değişince veritabanı temizler. */
  muayene_randevu?: string | null;
  kiralama_firmasi: string | null;
  kiralik_iletisim: string | null;
  // Arvento: bu araç hangi sekmelerde görünsün (reglaj/stabilize/serme/sikistirma/ismakine).
  // null = otomatik tespit (sınıf/plaka). Boş dizi = hiçbir sekmede gösterme.
  arvento_sekmeler?: string[] | null;
  // Arvento canlı takip cihaz node'u (strNode) — web servisi konumu node ile döndürür,
  // plaka ile değil; bu eşleme bir kez kurulur. null = eşlenmemiş.
  arvento_node?: string | null;
  // ARVENTO CANLI SAYACI — cihaz odometresi + arvento_fark, her dakika yazılır
  // (scripts/arvento-anlik-sync.mjs). guncel_gosterge ile AYNI ise ekrandaki sayı
  // cihazdan geliyor demektir; rozet buna bakar. Elle okuma girilince guncel_gosterge
  // ileri gider, bu geride kalır ve rozet düşer — doğrusu da budur.
  arvento_gosterge?: number | null;
  // Cihaz sayacı ile aracın gerçek sayacı arasındaki sabit fark
  // (14 araçta ölçülüp yazıldı; kalibrasyon script'i 14.12.2026'da silindi — gösterge
  // artık son gerçek okumadan yürüyor, sabit farka ihtiyaç kalmadı. YENİ ARAÇTA BU
  // ALAN BOŞ KALIR, o yüzden arvento_gosterge de boş kalır.)
  // null = kalibre edilmemiş → canlı yazma hiç çalışmaz, kart donar.
  arvento_fark?: number | null;
  // ŞOFÖR OVERRIDE — Tanımlamalar → Araç Sekme Atamaları "Şoför" kolonu. Dolu ise sitede
  // Arvento'dan gelen sürücü adının YERİNE gösterilir; "-" = isim hiç gösterilmez; null = Arvento adı.
  surucu?: string | null;
  // ARAÇ RENGİ OVERRIDE — Tanımlamalar → Araç Sekme Atamaları "Renk" kolonu. Dolu ise haritalarda/chip'lerde
  // otomatik atanan renk YERİNE bu kullanılır (tüm bilgisayarlarda aynı). null = otomatik. Hex "#rrggbb".
  arvento_renk?: string | null;
  created_at: string;
  updated_at: string;
};

export type BakimElemani = { ad: string; deger: string };

export type AracInsert = Omit<Arac, "id" | "sira_no" | "created_at" | "updated_at">;
export type AracUpdate = Partial<AracInsert>;

/**
 * YEDEK LASTİK STOĞU (sql/lastik_stok.sql) — elde duran lastikler.
 * Araçla bağı YOK: "şu ölçüden şu kadar var, şurada duruyor" kaydıdır.
 */
export type LastikStok = {
  id: string;
  /** Lastik ölçüsü, örn. "205/55 R16". */
  olcu: string;
  marka: string | null;
  /**
   * Mevsim — ZORUNLU DEĞİL. Boş = belirtilmemiş; "dört mevsim" anlamına GELMEZ
   * (sql/lastik_stok_mevsim.sql).
   */
  mevsim: "yazlik" | "kislik" | "dort_mevsim" | null;
  adet: number;
  /** Lastiğin üretim (DOT) yılı — alınma tarihinden farklıdır. */
  uretim_yili: number | null;
  /** Bizim satın aldığımız tarih. */
  alinma_tarihi: string | null;
  /** Nerede muhafaza ediliyor (depo, şantiye, araç…) — serbest metin. */
  yer: string | null;
  /**
   * Hangi aracın yedeği — ZORUNLU DEĞİL. Boş = belirsiz; ölçü uyuyor diye
   * araca bağlanmaz, bağı yalnız kullanıcı listeden seçerek kurar
   * (sql/lastik_stok_arac.sql).
   */
  arac_id: string | null;
  /** Kaydı giren — damgayı veritabanı vurur, panel göndermez. */
  ekleyen_by: string | null;
  ekleyen_ad: string | null;
  created_at: string;
  updated_at: string;
};

export type LastikStokInsert =
  Omit<LastikStok, "id" | "ekleyen_by" | "ekleyen_ad" | "created_at" | "updated_at">;

// Araç poliçe (kasko / trafik sigortası)
export type AracPolice = {
  id: string;
  arac_id: string;
  police_tipi: "kasko" | "trafik";
  tutar: number | null;
  sigorta_firmasi: string | null;
  acente: string | null;
  islem_tarihi: string | null;
  baslangic_tarihi: string | null;
  bitis_tarihi: string | null;
  police_no: string | null;
  // Mailden otomatik açılan poliçe, poliçeleştirilmesi istenen teklifle uyuşmuyorsa sebebi.
  otomatik_uyari?: string | null;
  police_url: string | null;
  created_by: string | null;
  created_at: string;
};

// Teklif gönderim kaydı
export type TeklifGonderim = {
  id: string;
  arac_id: string;
  police_tipi: "kasko" | "trafik";
  acente_adlari: string;
  acente_emailleri: string;
  created_at: string;
};

// Gelen sigorta teklifi (kasko/trafik) — hangi acente ne kadar teklif verdi. Karşılaştırıp en uygunu seçmek için.
export type SigortaTeklif = {
  id: string;
  arac_id: string;
  police_tipi: "kasko" | "trafik";
  acente_adi: string;        // teklif isteği gönderilen acentelerden (teklif_gonderim) seçilir
  sigorta_firmasi: string | null; // teklifin ait olduğu sigorta firması (ör. AXA Sigorta) — sigorta_firmasi tanımından
  police_id: string | null;  // poliçe girilince o poliçeye bağlanır (null = güncel dönem, henüz poliçe yok)
  teklif_tutari: number;
  teklif_tarihi: string | null;
  secildi: boolean; // kullanıcının seçtiği teklif (en ucuz OTOMATİK "en uygun" vurgulanır; bu ayrıca elle seçim)
  notlar: string | null;
  // Mailden otomatik okunanlar için (scripts/sigorta-teklif-mail.mjs):
  kaynak?: "elle" | "pdf" | "mail" | "resim" | null;
  mail_konu?: string | null;
  mail_govde?: string | null;   // mailin metni — şart/taksit notları burada yazıyor
  mail_tarih?: string | null;
  ek_url?: string | null;
  elle_bekliyor?: boolean | null;   // resim geldi, tutar elle girilmeli
  // Acente tablosundaki onay işareti: yapılabilir mi, yapılamaz mı?
  // 'onayli' yeşil tik · 'uyari' kırmızı ünlem (kestirilemez) · 'bilgi' mavi i (şartlı)
  onay_durumu?: "onayli" | "uyari" | "bilgi" | null;
  police_talep_tarihi?: string | null;  // acenteye "poliçeleştirin" maili gönderildi
  police_talep_eden?: string | null;    // talebi gönderen kullanıcının adı
  created_at: string;
};
export type SigortaTeklifInsert = Omit<SigortaTeklif, "id" | "created_at" | "secildi" | "police_id"> & { secildi?: boolean; police_id?: string | null };

export type AracWithRelations = Arac & {
  firmalar?: { firma_adi: string; renk?: string | null; sira_no?: number | null } | null;
  // il: TÜVTÜRK randevu ekranında şehir kutusuna önerilir (aracın bulunduğu şantiyenin ili).
  santiyeler?: { is_adi: string; il?: string | null } | null;
};

export type IscilikTakibi = {
  id: string;
  santiye_id: string;
  silindi: boolean;
  sicil_no: string | null;
  kesif_artisi: number | null;
  fiyat_farki: number | null;
  // Netsim'in en son yazdığı fiyat farkı — fiyat_farki bununla aynıysa rozet gösterilir.
  netsim_fiyat_farki?: number | null;
  /** ESKİ YER — ARTIK OKUNMUYOR. Asgari işçilik oranı santiyeler.asgari_iscilik_orani'na
   *  taşındı (04.12.2026, sql/santiye_asgari_iscilik.sql). Sütun taşımanın doğruluğu
   *  karşılaştırılabilsin diye duruyor; hiçbir ekran bu değeri kullanmıyor. */
  iscilik_orani: number | null;
  yatmasi_gereken_prim: number | null;
  yatan_prim: number | null;
  baslangic_tarihi: string | null;
  sure_text: string | null;
  taseron_veri_isleme_tarihi: string | null;
  son_veri_girisi_tarihi: string | null;
  toplam_son_veri_tutari: number | null;
  created_at: string;
  updated_at: string;
};

export type IscilikAylik = {
  id: string;
  iscilik_takibi_id: string;
  sira_no: number;
  ait_oldugu_ay: string;
  alt_yuklenici_tutar: number | null;
  yuklenici_tutar: number | null;
  created_at: string;
};

export type IscilikTakibiWithSantiye = IscilikTakibi & {
  santiyeler: {
    sira_no: number;
    is_adi: string;
    is_grubu: string | null;
    ihaleli: boolean | null;
    sozlesme_bedeli: number | null;
    // Asgari işçilik oranı (%) — prim hesabının çarpanı. ARTIK BURADAN okunuyor,
    // iscilik_takibi.iscilik_orani'ndan değil (bkz. sql/santiye_asgari_iscilik.sql).
    asgari_iscilik_orani: number | null;
    netsim_asgari_iscilik_orani: number | null;
    // Sicil Bilgileri kartında işyeri teslim tarihinin üstünde gösterilir.
    sozlesme_tarihi: string | null;
    // Tamamlanan keşif — İşçilik Takibi'nde sözleşme bedelinin altında gri gösterilir.
    // Netsim senkronu doldurur (scripts/netsim-sync.ts).
    sozlesme_fiyatlariyla_gerceklesen: number | null;
    // Senkronun en son yazdigi deger — rozet bu ikisinin esitligine bakiyor.
    netsim_gerceklesen: number | null;
    sure_uzatimi: number | null;
    sure_uzatimli_tarih: string | null;
    is_suresi: number | null;
    is_bitim_tarihi: string | null;
    isyeri_teslim_tarihi: string | null;
    gecici_kabul_tarihi: string | null;
    kesin_kabul_tarihi: string | null;
    tasfiye_tarihi: string | null;
    devir_tarihi: string | null;
    yuklenici_firma_id: string | null;
    created_at: string;
  };
};

export type Tanimlama = {
  id: string;
  kategori: string;
  sekme: string | null;
  deger: string;
  kisa_ad: string | null;
  renk: string | null;
  sira: number;
  aktif: boolean;
  created_at: string;
};

export type TanimlamaInsert = Omit<Tanimlama, "id" | "created_at" | "kisa_ad" | "renk"> & { kisa_ad?: string | null; renk?: string | null };

export type GelenEvrak = {
  id: string;
  evrak_tarihi: string;
  tarih_gosterim?: string | null; // kısmi tarih görünümü (örn: "..04.2026")
  firma_id: string | null;
  santiye_id: string | null;
  evrak_sayi_no: string;
  konu: string;
  ilgi: string | null;
  icerik: string | null;
  muhatap: string | null;
  ekler: string | null;
  pdf_url: string | null;
  olusturan_id: string;
  olusturma_tarihi: string;
  silindi: boolean;
  silme_nedeni: string | null;
  silen_id: string | null;
  silme_tarihi: string | null;
  created_at: string;
  updated_at: string;
};

export type GelenEvrakInsert = Omit<GelenEvrak, "id" | "created_at" | "updated_at" | "silen_id" | "silme_tarihi"> & {
  silen_id?: string | null;
  silme_tarihi?: string | null;
};

export type GelenEvrakWithRelations = GelenEvrak & {
  firmalar?: { firma_adi: string; kisa_adi: string | null; adres: string | null; antet_url: string | null; kase_url: string | null } | null;
  santiyeler?: { is_adi: string } | null;
  kullanicilar?: { ad_soyad: string } | null;
  silen_kullanici?: { ad_soyad: string } | null;
};

export type GidenEvrak = {
  id: string;
  evrak_tarihi: string;
  tarih_gosterim?: string | null; // kısmi tarih görünümü
  firma_id: string;
  santiye_id: string | null;
  evrak_sayi_no: string;
  evrak_kayit_no: string | null;
  konu: string;
  muhatap: string | null;
  muhatap_id: string | null;
  ilgi_listesi: string[];
  metin: string | null;
  ekler: string[];
  kase_dahil: boolean;
  pdf_url: string | null;
  olusturan_id: string;
  olusturma_tarihi: string;
  silindi: boolean;
  silme_nedeni: string | null;
  silen_id: string | null;
  silme_tarihi: string | null;
  created_at: string;
  updated_at: string;
};

export type GidenEvrakInsert = Omit<GidenEvrak, "id" | "created_at" | "updated_at" | "silen_id" | "silme_tarihi"> & {
  silen_id?: string | null;
  silme_tarihi?: string | null;
};

export type GidenEvrakWithRelations = GidenEvrak & {
  firmalar?: { firma_adi: string; kisa_adi: string | null; adres: string | null; antet_url: string | null; kase_url: string | null } | null;
  santiyeler?: { is_adi: string } | null;
  kullanicilar?: { ad_soyad: string } | null;
  silen_kullanici?: { ad_soyad: string } | null;
};

export type BankaYazisma = {
  id: string;
  evrak_tarihi: string;
  tarih_gosterim?: string | null; // kısmi tarih görünümü
  firma_id: string;
  evrak_sayi_no: string;
  konu: string;
  muhatap: string | null;
  muhatap_id: string | null;
  ilgi_listesi: string[];
  metin: string | null;
  ekler: string[];
  kase_dahil: boolean;
  pdf_url: string | null;
  olusturan_id: string;
  olusturma_tarihi: string;
  silindi: boolean;
  silme_nedeni: string | null;
  silen_id: string | null;
  silme_tarihi: string | null;
  created_at: string;
  updated_at: string;
};

export type BankaYazismaInsert = Omit<BankaYazisma, "id" | "created_at" | "updated_at" | "silen_id" | "silme_tarihi"> & {
  silen_id?: string | null;
  silme_tarihi?: string | null;
};

// Personel Puantaj - bir personelin bir günde hangi şantiyede ve hangi durumda olduğunu tutar
// UNIQUE(personel_id, tarih) -> Aynı gün aynı personel sadece 1 şantiyede olabilir
export type PersonelPuantajDurum =
  | "calisti"      // Çalıştı
  | "yarim_gun"    // Yarım Gün
  | "gelmedi"      // Gelmedi (açıklama zorunlu)
  | "izinli"       // İzinli
  | "raporlu"      // Raporlu
  | "dis_gorev"    // Dış Görev
  | "yagmur"       // Yağmur (hava muhalefeti)
  | "resmi_tatil"; // Resmi Tatil

export type PersonelPuantaj = {
  id: string;
  personel_id: string;
  santiye_id: string;
  tarih: string;
  durum: PersonelPuantajDurum;
  mesai_saat: number | null;
  aciklama: string | null;
  created_at: string;
  created_by: string | null;
  created_by_ad?: string | null;
};

export type PersonelPuantajInsert = {
  personel_id: string;
  santiye_id: string;
  tarih: string;
  durum: PersonelPuantajDurum;
  mesai_saat?: number | null;
  aciklama?: string | null;
  created_by?: string | null;
};

// Araç Puantaj - bir aracın bir günde hangi şantiyede ve hangi durumda olduğunu tutar
// UNIQUE(arac_id, tarih) -> Aynı gün aynı araç sadece 1 şantiyede olabilir
export type AracPuantajDurum =
  | "calisti"        // Çalıştı
  | "yarim_gun"      // Yarım gün
  | "calismadi"      // Çalışmadı (açıklama zorunlu)
  | "arizali"        // Arızalı (açıklama zorunlu)
  | "operator_yok"   // Operatör yok (açıklama zorunlu)
  | "tatil"          // Tatil
  | "dis_gorev"      // Dış görev (açıklama zorunlu)
  // Araç o gün şantiyeyi TERK ETTİ (açıklama zorunlu). Arayüzde bu durum
  // işaretlenince araç şantiye atamasından da düşer; ayrılış tarihi puantajda
  // kalıcı olarak durur. Özet raporda sütunu yoktur, kiraya da yazılmaz.
  | "santiyeden_ayrildi";

export type AracPuantaj = {
  id: string;
  arac_id: string;
  santiye_id: string;
  tarih: string;
  durum: AracPuantajDurum;
  aciklama: string | null;
  // O GÜNÜN sayaç okuması (km ya da saat). Boş = o gün okuma girilmemiş.
  // araclar.guncel_gosterge aracın EN SON okumasıdır; bu ise güne aittir.
  gosterge?: number | null;
  created_at: string;
  created_by: string | null;
  // Resolve edilen kullanıcı adı (opsiyonel - listeleme sorgularında doldurulur)
  created_by_ad?: string | null;
};

export type AracPuantajInsert = {
  arac_id: string;
  santiye_id: string;
  tarih: string;
  durum: AracPuantajDurum;
  aciklama?: string | null;
  gosterge?: number | null;
  created_by?: string | null;
};

// Araç Kira Bedeli Geçmişi
// Her güncelleme yeni bir satır olarak kaydedilir; en güncel satır (gecerli_tarih DESC)
// aktif tarife olarak kabul edilir. Geçmiş kayıtlar özet raporda "önceki ücret" olarak gösterilir.
export type AracKiraBedeli = {
  id: string;
  arac_id: string;
  aylik_bedel: number;
  gecerli_tarih: string; // YYYY-MM-DD
  created_at: string;
  created_by: string | null;
};

// Personel Brüt Ücret Geçmişi
// Kira bedeli mantığında çalışır: her değişiklikte yeni bir satır eklenir,
// hesaplama yapılırken hangi ay/tarih için geçerli olan satır bulunup kullanılır.
export type PersonelBrutUcret = {
  id: string;
  personel_id: string;
  ucret: number;
  gecerli_tarih: string; // YYYY-MM-DD — bu tarihten itibaren geçerli
  created_at: string;
  created_by: string | null;
};

// Araç Aylık Puantaj Override
// Özet raporda kullanıcı çalıştı/çalışmadı vb. gün sayılarını elle değiştirebilir.
// Gerçek puantaj verisi (arac_puantaj tablosu) aynen kalır, sadece rapor üstünde
// bu değerler kullanılır.
export type AracPuantajOverride = {
  id: string;
  arac_id: string;
  santiye_id: string;
  yil: number;
  ay: number; // 1-12
  donem_baslangic: string; // YYYY-MM-DD — dönem bazlı override key
  // Override edilen gün sayıları (null ise gerçek puantaj kullanılır)
  calisti: number | null;
  yarim_gun: number | null;
  calismadi: number | null;
  arizali: number | null;
  operator_yok: number | null;
  tatil: number | null;
  dis_gorev: number | null;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
};

// Yakıt Sayfası Tipleri

// Araç cinsi + sayaç tipi bazlı tüketim limitleri
// Anlık ortalama bu aralığın dışındaysa kırmızı uyarı gösterilir
export type AracCinsiYakitLimit = {
  id: string;
  arac_cinsi: string;
  sayac_tipi: "km" | "saat";
  alt_sinir: number;
  ust_sinir: number;
  created_at: string;
  updated_at: string;
};

// Bakımda takılan parçanın cinsi. "degismedi" de geçerli bir cevaptır:
// o bakımda o eleman hiç değişmemiş olabilir, boş bırakmakla aynı şey değil.
export type ParcaSecimTipi = "orijinal" | "yan_sanayi" | "degismedi";
// marka: YALNIZ yan sanayide dolar — hangi markanın takıldığı sonradan
// "geçen sefer ne takmıştık" sorusunun tek cevabı. Orijinal/değişmedi'de null.
export type ParcaSecimi = { ad: string; secim: ParcaSecimTipi; marka?: string | null };

// Araç / iş makinası bakım ve tamirat kaydı
export type AracBakimTipi = "bakim" | "tamirat" | "yedek_parca";
export type AracBakim = {
  id: string;
  arac_id: string;
  tip: AracBakimTipi;
  bakim_tarihi: string; // YYYY-MM-DD
  yaptiran_id: string | null;
  yaptiran_adi: string | null;
  servis_tamirci: string | null; // dış servis/tamirci adı
  tutar: number | null;
  // Ödeme bilgisi: ödemesi yapıldı mı + ödemeyi işaretleyen kullanıcı (otomatik = giriş yapan).
  // odeyen_id: kullanicilar.id ; odeyen_adi: ad snapshot (görüntüleme için).
  odeme_yapildi: boolean | null;
  odeyen_id: string | null;
  odeyen_adi: string | null;
  // Kasa defterinden oluşturulduysa kaynak kasa hareketi id'si (tutar senkronu için)
  kaynak_kasa_id: string | null;
  km: number | null;
  detay: string | null;
  sonraki_bakim_km: number | null;
  sonraki_bakim_tarihi: string | null;
  // Sıradaki bakım hatırlatmasının ERTELENMESİ (sezon dışı parka çekilen makineler).
  // Yalnız aracın SON bakım kaydında anlamlıdır; an/erteleyen/ad'ı veritabanı tetikleyicisi
  // damgalar (sql/arac_bakim_erteleme.sql), kuralı lib/arac/bakim-erteleme.ts çözer.
  erteleme_bitis: string | null;      // YYYY-MM-DD — bu tarihe kadar susturulur
  erteleme_an: string | null;         // ertelemenin yapıldığı an
  erteleme_gosterge: number | null;   // o andaki km/saat — üstüne eklenen çalışma ertelemeyi düşürür
  erteleme_by: string | null;
  erteleme_ad: string | null;
  erteleme_not: string | null;
  // TAKILAN PARÇANIN CİNSİ (sql/arac_bakim_parca_secimleri.sql). Araç kartındaki
  // önerilen eleman listesinin o anki KOPYASI + her biri için yapılan seçim.
  // Araç kartı sonradan değişse bile geçmiş bakımda ne seçildiği bozulmaz.
  parca_secimleri?: ParcaSecimi[] | null;
  fatura_url: string | null; // legacy — ilk dosya
  fatura_urls: string[] | null; // faturalar (mali belge — PDF/JPG)
  is_foto_urls: string[] | null; // yapılan iş foto/PDF'leri
  created_at: string;
  updated_at: string;
  created_by: string | null;
};

// Araç bilgileri join'lenmiş bakım kaydı (liste için)
export type AracBakimWithArac = AracBakim & {
  araclar?: {
    plaka: string;
    marka: string | null;
    model: string | null;
    guncel_gosterge: number | null;
    /** Arvento canlı sayacı. guncel_gosterge ile aynıysa ekrandaki sayı cihazdan geliyor. */
    arvento_gosterge?: number | null;
    /** Sayaca en son ELLE yazılan değer + yazıldığı an + yazan. Ana ekrandaki bakım
     *  tablosunun ipucu bunu gösterir: rakam cihazdan yürüse bile insanın en son ne
     *  zaman sayaca bakıp doğruladığı ayrı bir bilgidir. */
    son_okuma_deger?: number | null;
    son_okuma_tarihi?: string | null;
    son_okuma_ad?: string | null;
    sayac_tipi: "km" | "saat" | null;
    cinsi: string | null;
  } | null;
  yaptiran_ad?: string | null; // personel tablosundan çözülmüş (işi yaptıran)
  isleme_giren_ad?: string | null; // kullanicilar tablosundan çözülmüş (kaydı giren)
};

// Kasa hareketi üst limitleri — nakit ve kart için ayrı (tek satırlık tablo)
// Bu tutarları aşan işlemlerde kullanıcıya uyarı gösterilir
export type KasaHareketLimit = {
  id: string;
  ust_sinir_nakit: number;
  ust_sinir_kart: number;
  updated_at: string;
};

// Kısıtlı kullanıcıların Kasa Defteri ve Yakıt sayfalarında kaç gün geriye
// ait verileri görebileceğini belirler (tek satırlık tablo)
export type GoruntulemeLimit = {
  id: string;
  kasa_gun: number;
  yakit_gun: number;
  updated_at: string;
};

// Araçlara verilen yakıt dağıtımı
export type AracYakit = {
  id: string;
  arac_id: string;
  santiye_id: string;
  tarih: string; // YYYY-MM-DD
  saat: string; // HH:MM:SS
  km_saat: number;
  miktar_lt: number;
  depo_full: boolean;
  // Dış yakıt (önceki dolum→bu dolum aralığı tüketim ortalamasına KATILMAZ):
  //   null  → OTOMATİK: fark, aracın 1 depo menzilini aşıyorsa dış yakıt sayılır.
  //   true  → elle "dışarıdan yakıt alındı" (zorla açık)
  //   false → elle "alınmadı" (otomatiği iptal, zorla kapalı)
  dis_yakit_oncesi: boolean | null;
  // Düzeltme kaydı mı? (mazot dökülmesi/yazılmaması gibi durumlarda araçlara hisse
  // oranında dağıtılan ± litre düzeltmesi). true ise km_saat null'dır (gerçek dolum değil).
  // Sadece yöneticiye gösterilir. null/false → normal yakıt verme kaydı.
  duzeltme?: boolean | null;
  // ── KONUM (sql/yakit_konum.sql) ──
  // Kaydı GİREN kişinin konumu — zorunlu; tarayıcı izin penceresiyle alınır.
  konum_lat?: number | null;
  konum_lng?: number | null;
  /** Sapma payı (m). Mesafe HER ZAMAN bununla birlikte okunur. */
  konum_dogruluk_m?: number | null;
  /** Konumun ÖLÇÜLDÜĞÜ an — kaydın kaydedildiği an değil. */
  konum_at?: string | null;
  // Aracın O ANDAKİ konumu (Arvento anlık kopyası; o tablo her dakika üstüne yazılıyor).
  arac_lat?: number | null;
  arac_lng?: number | null;
  arac_konum_at?: string | null;
  /** Kuşbakışı mesafe (m) — ŞÜPHE EŞİĞİ buna bakar. Hesaplanamadıysa BOŞ. */
  arac_mesafe_m?: number | null;
  /** YOLDAN mesafe (m) — ekranda görünen sayı. Hesaplanamadıysa BOŞ. */
  arac_yol_m?: number | null;
  arac_yol_dk?: number | null;
  arac_yol_kaynak?: string | null;
  konum_notu?: string | null;
  notu: string | null;
  created_at: string;
  created_by: string | null;
  // Kaydı SON düzenleyenin konumu — ilk giriş konumu (konum_*) değişmez.
  duzeltme_konum_lat?: number | null;
  duzeltme_konum_lng?: number | null;
  duzeltme_konum_dogruluk_m?: number | null;
  duzeltme_konum_at?: string | null;
  duzeltme_by?: string | null;
};

// Depoya yakıt alımı (tedarikçiden)
export type YakitAlim = {
  id: string;
  santiye_id: string;
  tarih: string;
  saat: string;
  tedarikci_firma: string;
  miktar_lt: number;
  birim_fiyat: number;
  notu: string | null;
  created_at: string;
  created_by: string | null;
  // Kaydı girenin konumu (sql/yakit_alim_virman_konum.sql). Eski kayıtlarda boş.
  konum_lat?: number | null;
  konum_lng?: number | null;
  konum_dogruluk_m?: number | null;
  konum_at?: string | null;
  // Kaydı SON düzenleyenin konumu — ilk giriş konumu (konum_*) değişmez.
  duzeltme_konum_lat?: number | null;
  duzeltme_konum_lng?: number | null;
  duzeltme_konum_dogruluk_m?: number | null;
  duzeltme_konum_at?: string | null;
  duzeltme_by?: string | null;
};

// Şantiyeler arası yakıt virmanı
export type YakitVirman = {
  id: string;
  gonderen_santiye_id: string;
  alan_santiye_id: string;
  tarih: string;
  saat: string;
  miktar_lt: number;
  notu: string | null;
  created_at: string;
  created_by: string | null;
  // Kaydı girenin konumu (sql/yakit_alim_virman_konum.sql). Eski kayıtlarda boş.
  konum_lat?: number | null;
  konum_lng?: number | null;
  konum_dogruluk_m?: number | null;
  konum_at?: string | null;
  // Kaydı SON düzenleyenin konumu — ilk giriş konumu (konum_*) değişmez.
  duzeltme_konum_lat?: number | null;
  duzeltme_konum_lng?: number | null;
  duzeltme_konum_dogruluk_m?: number | null;
  duzeltme_konum_at?: string | null;
  duzeltme_by?: string | null;
};

export type BankaYazismaWithRelations = BankaYazisma & {
  firmalar?: { firma_adi: string; kisa_adi: string | null; adres: string | null; antet_url: string | null; kase_url: string | null } | null;
  kullanicilar?: { ad_soyad: string } | null;
  silen_kullanici?: { ad_soyad: string } | null;
};

// Kasa Defteri — personel harcama takibi
export type KasaHareketi = {
  id: string;
  personel_id: string;
  santiye_id: string;
  tarih: string;
  tip: "gelir" | "gider";
  odeme_yontemi: "nakit" | "kart";
  kategori: string | null;
  tutar: number;
  aciklama: string | null;
  slip_url: string | null;
  created_at: string;
  created_by: string | null;
};

// Ödeme Planı — elle girilen ileriye dönük nakit planı (Kasa Defteri içindeki "Ödeme Planı" sekmesi)
export type OdemePlaniSatir = {
  id: string;
  tarih: string;
  aciklama: string | null;
  kart: boolean;   // ödeme şekli: kredi kartı
  nakit: boolean;  // ödeme şekli: nakit (kart ile aynı anda işaretlenmez)
  gider: number;
  gelir: number;
  sira: number;
  created_at: string;
  updated_at: string;
};
export type OdemePlaniKasa = {
  id: string;
  etiket: string | null;
  tutar: number;
  grup: string; // "kredi" | "banka" | "kasa"
  sira: number;
  created_at: string;
  updated_at: string;
};

// Kredi Kartları — elle girilen kart durum listesi (Ödeme Planı ile İcra Takibi arasındaki sayfa).
// Kullanılabilir limit = limit_tutar - guncel_borc (hesaplanır, saklanmaz).
export type KrediKarti = {
  id: string;
  banka_adi: string | null;
  son4: string | null;          // son 4 hane
  kart_ozelligi: string | null; // Bonus / Maximum / Platinum MC vb.
  kart_sahibi: string | null;
  karti_kullanan: string | null;
  hesap_kesim: number | null;   // her ayın günü (1-31)
  son_odeme: number | null;     // her ayın günü (1-31)
  limit_tutar: number;
  guncel_borc: number;
  aciklama: string | null;
  sira: number;
  kullanilabilir_tarihi: string | null; // kullanılabilir limit/güncel borç en son ne zaman güncellendi
  kullanilabilir_guncelleyen: string | null; // en son güncelleyen kullanıcının adı
  created_at: string;
  updated_at: string;
};

// İcra takibi — elle girilen icra dosyaları (Kasa ile Şantiye Defteri arasındaki "İcra" sekmesi)
export type IcraKayit = {
  id: string;
  sira: number;
  ucuncu_sahis: string | null;
  dosya_esas_no: string | null;
  /** Elle yüklenen tebligat belgesinin depo yolu — FİZİKİ POSTA ile gelen dosyalar için.
   *  Doluysa UETS eşleştirmesi yapılmaz, muhasebeye/avukata bu belge gider.
   *  (sql/icra_belge_yolu.sql · lib/api/icra-tebligat-belge) */
  belge_yolu: string | null;
  gelen_yazi_tarihi: string | null;
  teblig_tarihi: string | null;
  cevap_tarihi: string | null;
  cevap_sekli: string | null;
  evrak_no: string | null;
  alacakli_adi: string | null;
  alacakli_vergi_no: string | null;
  borclu_adi: string | null;
  borclu_tc_no: string | null;
  borc_miktari: number;
  odenen_tutar: number;
  /** Tebligat belgesinde YAZAN cevap süresi (gün). Hesaplanmaz; boşsa belgede yok. */
  cevap_suresi_gun: number | null;
  /** Cevap şekli banka havalesi ise ödemenin yapıldığı banka. Diğerlerinde boş. */
  banka_adi: string | null;
  /** Cevap avukat aracılığıyla verildiyse seçilen avukat (public.avukatlar). */
  avukat_id: string | null;
  /** Avukatın o andaki adı — ANLIK KOPYA: avukat silinse/adı değişse de kalır. */
  avukat_adi: string | null;
  /** Avukata gönderilen mailin içine eklenen serbest not. */
  avukat_notu: string | null;
  /** Mail BAŞARIYLA gittiği an. Boşsa gönderilmemiştir — cevap_tarihi de boş kalır. */
  avukat_mail_at: string | null;
  /** Maile eklenen tebligat belgesinin adı. */
  avukat_mail_ek: string | null;
  /** Maili SON gönderen kullanıcının adı (anlık kopya). Geçmiş: icra_avukat_mail_log. */
  avukat_mail_gonderen: string | null;
  avukat_mail_gonderen_id: string | null;
  /** Kaç kez gönderildi. 1'den büyükse tekrar gönderilmiştir. */
  avukat_mail_sayisi: number;
  // ── MUHASEBE AŞAMASI (sql/icra_muhasebe.sql) ──
  // Cevabın altlığını muhasebe hazırlıyor: borçluya borcumuz var mı, varsa ne
  // kadar ve cevap hangi şekilde verilecek. Dosya panele girilir girilmez mail
  // gidiyor; cevap şekli bu bildirime göre seçiliyor.
  /** Mail BAŞARIYLA gittiği an. Boşsa gönderilmemiştir. */
  muhasebe_mail_at: string | null;
  muhasebe_mail_ek: string | null;
  /** Mailin gittiği adresler (anlık kopya) — tanımlar değişse de kalır. */
  muhasebe_mail_alici: string | null;
  muhasebe_mail_gonderen: string | null;
  muhasebe_mail_gonderen_id: string | null;
  muhasebe_mail_sayisi: number;
  /** Muhasebe cevabının PANELE girildiği an — mailin geldiği an değil. */
  muhasebe_cevap_at: string | null;
  /** Cevap maili POSTA KUTUSUNDA görüldüğü an (scripts/icra-muhasebe-cevap-sync). İçerik işlenmiş demek DEĞİL. */
  muhasebe_cevap_mail_at: string | null;
  muhasebe_cevap_mail_gonderen: string | null;
  muhasebe_cevap_mail_konu: string | null;
  /** Cevap mailindeki ek dosya adları — virgülle (özet; dosyalar aşağıdaki listede). */
  muhasebe_cevap_mail_ek: string | null;
  /** Mailin düz metni — panelde okunsun diye. Karar değil, bilgi. */
  muhasebe_cevap_mail_metin: string | null;
  /** Mailin HTML aslı — yalnız sandbox iframe içinde gösterilir (dış kaynaklı). */
  muhasebe_cevap_mail_html: string | null;
  /** Cevap mailinin ekleri ve gövdeye gömülü görselleri (cid'li olanlar ek sayılmaz). */
  muhasebe_cevap_mail_ekler: { ad: string; yol: string; cid?: string }[] | null;
  /** Avukat mailine ELLE eklenen dosyalar. Tebligat yazısı bu listede değil. */
  avukat_ek_dosyalar: { ad: string; yol: string }[] | null;
  /** "var" | "yok" — borçluya borcumuz var mı. */
  muhasebe_borc_durumu: string | null;
  muhasebe_borc_tutari: number | null;
  /** Muhasebenin belirlediği cevap şekli (kullanıcı başkasını seçerse ikisi birden durur). */
  muhasebe_cevap_sekli: string | null;
  muhasebe_notu: string | null;
  muhasebe_cevap_yazan: string | null;
  muhasebe_cevap_yazan_id: string | null;
  /** İcra dairesinden haciz kaldırma yazısı geldiyse o yazının tarihi. Dosyayı kapatmaz. */
  haciz_kaldirma_tarihi: string | null;
  haciz_kaldirma_notu: string | null;
  aciklama: string | null;
  created_at: string;
  updated_at: string;
};

// ŞİRKETE AÇILAN icra takipleri — "İcra Dosyaları" sayfasının ikinci sekmesi.
// public.icra'dan AYRI: orada borçlu bir başkası, şirket üçüncü şahıs. Burada rol
// ters — BORÇLU ŞİRKETİN KENDİSİ; izlenen şey itiraz süresi, ödeme ve dosyanın akıbeti.
export type IcraSirketTakip = {
  id: string;
  sira: number;
  /** Bizim hangi firmamız borçlu (firmalar.firma_adi). */
  borclu_firma: string | null;
  dosya_esas_no: string | null;
  icra_dairesi: string | null;
  alacakli_adi: string | null;
  alacakli_vergi_no: string | null;
  takip_tutari: number;
  belge_tarihi: string | null;
  /** Tebligatın ULAŞTIĞI gün — itiraz süresi buradan işler. */
  teblig_tarihi: string | null;
  /** Belgede YAZAN itiraz süresi (gün). Hesaplanmaz; boşsa belgede yok. */
  itiraz_suresi_gun: number | null;
  itiraz_tarihi: string | null;
  itiraz_sekli: string | null;
  evrak_no: string | null;
  odenen_tutar: number;
  odeme_tarihi: string | null;
  /** Ödeme banka havalesiyle yapıldıysa hangi banka. */
  banka_adi: string | null;
  durum: IcraSirketDurum;
  /** Dosya avukata verildiyse seçilen avukat (public.avukatlar). */
  avukat_id: string | null;
  /** Avukatın o andaki adı — ANLIK KOPYA: avukat silinse/adı değişse de kalır. */
  avukat_adi: string | null;
  /** Avukata gönderilen mailin içine eklenen serbest not. */
  avukat_notu: string | null;
  /** Mail BAŞARIYLA gittiği an. Boşsa gönderilmemiştir. */
  avukat_mail_at: string | null;
  /** Maile eklenen ödeme emri belgesinin adı. */
  avukat_mail_ek: string | null;
  avukat_mail_gonderen: string | null;
  avukat_mail_gonderen_id: string | null;
  avukat_mail_sayisi: number;
  // ── MUHASEBE AŞAMASI (sql/icra_muhasebe.sql) ──
  // Soru burada ters yönde: borçlu biziz. "Bu borç ödenmiş mi, ödenecek mi,
  // itiraz edilecek mi" — cevap şeklini yine muhasebe belirliyor.
  /** Mail BAŞARIYLA gittiği an. Boşsa gönderilmemiştir. */
  muhasebe_mail_at: string | null;
  muhasebe_mail_ek: string | null;
  muhasebe_mail_alici: string | null;
  muhasebe_mail_gonderen: string | null;
  muhasebe_mail_gonderen_id: string | null;
  muhasebe_mail_sayisi: number;
  muhasebe_cevap_at: string | null;
  /** Cevap maili POSTA KUTUSUNDA görüldüğü an. İçerik işlenmiş demek DEĞİL. */
  muhasebe_cevap_mail_at: string | null;
  muhasebe_cevap_mail_gonderen: string | null;
  muhasebe_cevap_mail_konu: string | null;
  muhasebe_cevap_mail_ek: string | null;
  muhasebe_cevap_mail_metin: string | null;
  muhasebe_cevap_mail_html: string | null;
  muhasebe_cevap_mail_ekler: { ad: string; yol: string; cid?: string }[] | null;
  /** Avukat mailine ELLE eklenen dosyalar. Ödeme emri belgesi bu listede değil. */
  avukat_ek_dosyalar: { ad: string; yol: string }[] | null;
  /** "odendi" | "odenmedi" — takip konusu borç ödenmiş mi. */
  muhasebe_borc_durumu: string | null;
  muhasebe_borc_tutari: number | null;
  muhasebe_cevap_sekli: string | null;
  muhasebe_notu: string | null;
  muhasebe_cevap_yazan: string | null;
  muhasebe_cevap_yazan_id: string | null;
  /** Tebligat ekindeki PDF'in kayıtlı adresi — panelde "Belgeyi aç" ile açılır. */
  belge_yolu: string | null;
  tebligat_barkod: string | null;
  aciklama: string | null;
  created_at: string;
  updated_at: string;
};

export type IcraSirketDurum = "yeni" | "avukatta" | "itiraz_edildi" | "taksit" | "odendi" | "kapandi";

// AVUKATLAR — icra cevabı "Avukat Aracılığı" ile verildiğinde seçilen kişi.
// İcra Dosyaları > Tanımlamalar sekmesinden yönetilir. Cevap Şekli listesinden
// farklı olarak üç alanı var (ad, e-posta, cep), o yüzden kendi tablosunda.
export type Avukat = {
  id: string;
  ad_soyad: string;
  email: string | null;
  telefon: string | null;
  /** Ayrılan avukat SİLİNMEZ, pasife alınır — eski kayıtlardaki bağlantı kopmasın. */
  aktif: boolean;
  sira: number;
  created_at: string;
  updated_at: string;
};

/**
 * SÖZLEŞME — Büro Yönetimi > Sözleşme (sql/sozlesmeler.sql).
 * Belgeye basılan her değişken burada; metin kalıbı arayüzde.
 */
export type SozlesmeTuru = "arac" | "alt_yuklenici";

/** Kiralanan şeyin cinsi. MADDE 02 konusu ve MADDE 05 başlığı satırların tiplerinden türer. */
export type KiralamaTipi = "arac" | "is_makinesi";

/**
 * MADDE 05'in bir satırı — kiralanan tek araç/iş makinesi ve kendi kira bedeli.
 * Bir sözleşmeyle birden fazla, üstelik karışık tipte kiralama yapılabiliyor.
 */
export type SozlesmeKalemi = {
  tip: KiralamaTipi;
  plaka: string | null;
  cinsi: string | null;
  /** Aylık kira bedeli, KDV hariç. TAM SAYI — kira bedelinde kuruş olmaz. */
  kira: number | null;
};

/**
 * Kalıpta olmayan EK MADDE — MADDE 08 ile YÜRÜRLÜK maddesinin arasına girer.
 * MADDE 06'daki özel şartlardan farkı: kendi başlığı olan tam bir madde.
 */
export type SozlesmeEkMadde = {
  baslik: string | null;
  /**
   * ESKİ BİÇİM — tek parça metin. Yeni kayıtlar `sartlar` yazıyor; eski
   * kayıtlar okunurken bu alan tek şart gibi listeye alınıyor (bkz.
   * `ekSartlari`). Yeni alan eklemek yerine dönüştürülüyor: kayıtlı
   * sözleşmelerin metni kaybolmasın.
   */
  metin?: string;
  /**
   * Maddenin gövdesi, MADDE 06'daki gibi şart şart. Tek şart varsa düz
   * paragraf, birden fazlaysa imli liste olarak basılıyor.
   */
  sartlar?: string[];
  /**
   * HANGİ KALIP MADDEDEN SONRA gireceği — kalıptaki sıra numarası (1, 2, 3…).
   * Araya giren madde sonrakilerin numarasını kaydırır: 3'ten sonraya eklenen
   * madde 04 olur, eski 04 → 05, 05 → 06 … (metindeki atıflar da kayar).
   * Boş/tanımsız → sona (araç sözleşmesinde YÜRÜRLÜK maddesinden önce).
   * Eski kayıtlarda bu alan yok; o yüzden isteğe bağlı.
   */
  sonra?: number | null;
};

/**
 * TAŞERONLUK sözleşmesi MADDE 03 tablosunun bir satırı — taşeronun yapacağı
 * iş kalemi ve birim fiyatı. Belgede tablo olarak basılır.
 */
export type SozlesmeIsKalemi = {
  /** İş kalemi numarası — asıl sözleşmedeki numara ("11", "14"). Metin: "11.a" olabilir. */
  no: string | null;
  ad: string | null;
  birim: string | null;
  /** Birim fiyat (TL). Kuruş OLABİLİR — birim fiyatlar 75,00 / 0,45 gibi yazılıyor. */
  fiyat: number | null;
};


/** Sözleşmede karşı taraf olan firmalar (kiraya veren / alt yüklenici). */
export type SozlesmeTaraf = {
  id: string;
  unvan: string;
  adres: string | null;
  vergi_no: string | null;
  vergi_dairesi: string | null;
  /** İletişim telefonu. Araç sözleşmesinde basılmaz, taşeronluk sözleşmesinde basılır. */
  telefon: string | null;
  /** E-posta — taşeronluk sözleşmesinde MADDE 01'de basılır, tebligat adresi sayılır. */
  eposta: string | null;
  /** Çalışılmayan firma silinmez, pasife alınır. */
  aktif: boolean;
  created_at: string;
  updated_at: string;
};

export type Sozlesme = {
  id: string;
  tur: SozlesmeTuru;
  /** Basılan/görünen numara, ör. "KAT-3". Kısa ad sonradan değişse de donar. */
  sozlesme_no: string | null;
  /** Firma başına sıra: 1, 2, 3… Sıradaki numara buradan bulunur. */
  sira_no: number | null;
  sozlesme_tarihi: string;
  /** KİRALAYAN = biz. Ad/VKN/adres firmalar kaydından okunur. */
  firma_id: string | null;
  /**
   * ESKİ ALAN — vergi dairesi artık firma kaydında (firmalar.vergi_dairesi).
   * Doluysa o sözleşmede basılan değerdir; yeni kayıtlarda kullanılmaz.
   */
  kiralayan_vergi_dairesi: string | null;
  /** KİRAYA VEREN defterindeki kayıt. Silinirse metin anlık kopyadan basılmaya devam eder. */
  taraf_id: string | null;
  /** Aşağıdaki dördü ANLIK KOPYA: defter değişse de imzalanmış metin değişmesin. */
  karsi_unvan: string;
  karsi_adres: string | null;
  karsi_vkn: string | null;
  karsi_vergi_dairesi: string | null;
  /** Taşeronluk sözleşmesinde belgeye basılır (araç sözleşmesinde basılmaz). */
  karsi_telefon: string | null;
  karsi_eposta: string | null;
  santiye_id: string | null;
  /** MADDE 02'ye basılan metin — kalemlerin tiplerinden türetilir, listede/aramada kullanılır. */
  konu: string;
  /** MADDE 05 satırları. Kira bedelleri burada: her kalemin kendi bedeli var. */
  kalemler: SozlesmeKalemi[];
  kira_gun: number;
  /**
   * İşin bedeli maddesinde kalıp cümlenin ALTINA basılan serbest paragraflar.
   * Sütun adında madde numarası yok: araya madde girince numara kayıyor.
   */
  bedel_ek_satirlar: string[];
  fatura_zamani: string;
  /**
   * Araç sözleşmesi: fatura tarihinden itibaren ödeme süresi (gün).
   * Taşeronluk: hakedişin İDAREDEN tahsilinden sonraki iş günü sayısı — BOŞ
   * bırakılabilir, o zaman ilgili cümle basılmaz.
   */
  odeme_gun: number | null;
  kdv_fatura: number | null;
  /** Faturadakinden farklı ödenecekse; boşsa parantez içi not basılmaz. */
  kdv_odeme: number | null;
  /** Araç sözleşmesi: kiraya verenin vereceği teminat (TL). Boşsa cümle basılmaz. */
  teminat_tutari: number | null;
  /** Araç sözleşmesi: hakedişlerden mahsup edilecek avans (TL). Boşsa cümle basılmaz. */
  avans_tutari: number | null;
  /** Faturalandırma maddesinde kalıp cümlelerin ALTINA basılan serbest paragraflar. */
  fatura_ek_satirlar: string[];
  /** MADDE 06 maddeleri, sırayla. */
  ozel_sartlar: string[];
  yetkili_il: string | null;
  /** Kalıpta olmayan ek maddeler. Araya da girebilir (bkz. SozlesmeEkMadde.sonra). */
  ek_maddeler: SozlesmeEkMadde[];
  /**
   * ARAÇ sözleşmesinde bizim tarafımız. Hangisi olursak olalım BİZ A) şıkkında,
   * belgenin en üstünde duruyoruz; etiketler ve fesih maddesindeki taraf adları
   * buna göre yer değiştiriyor. Taşeronlukta kullanılmaz (orada her zaman
   * işverenizdir).
   */
  bizim_rol: "kiralayan" | "kiraya_veren";
  /**
   * ARAÇ sözleşmesi: şoför/operatörü hangi taraf sağlıyor? Hazır özel şartlar
   * buna göre kuruluyor — maaş, sigorta, konaklama, araca verilen zarar ve
   * kusurdan doğan sorumluluk hep bu tarafa yazılıyor.
   */
  sofor_taraf: "kiralayan" | "kiraya_veren";

  // ——— Yalnız TAŞERONLUK (alt_yuklenici) sözleşmesinde kullanılan alanlar ———
  /** MADDE 01: ihaleyi yapan idare. Şantiye kaydından gelir. */
  idare_adi: string | null;
  /** MADDE 02: işin adı — şantiyeden gelir, anlık kopya olarak da tutulur. */
  is_adi: string | null;
  ihale_kayit_no: string | null;
  /** İŞVEREN ile İDARE arasındaki ASIL sözleşmenin tarihi (bu sözleşmenin tarihi değil). */
  ana_sozlesme_tarihi: string | null;
  /**
   * MADDE 02'nin kuyruğu — "… işinin" den sonrası. İki örnekte iki ayrı cümle
   * kurulmuş; tablodan üretilmiyor, hazır metin düzenleniyor.
   */
  konu_metni: string | null;
  /**
   * MADDE 03 tablo başlıkları (kisim_adi, kalem_no_basligi,
   * kalem_fiyat_basligi) buradan kaldırıldı: başlıklar ön izlemede sabit
   * basılıyor. Kolonlar veritabanında duruyor, artık ne yazılıyor ne okunuyor.
   */
  is_kalemleri: SozlesmeIsKalemi[];
  /** MADDE 03 tablosunun altındaki serbest paragraflar (satır başıyla ayrılır). */
  kapsam_notu: string | null;
  /** MADDE 04: fiyat farkı ödenecek mi. */
  fiyat_farki: boolean;
  /** MADDE 04: ödenecekse İŞVEREN hakedişindeki fiyat farkının yüzde kaçı. */
  fiyat_farki_orani: number | null;
  /** MADDE 04: bedele yürürlükteki KDV eklenir cümlesi basılsın mı. */
  kdv_eklenir: boolean;
  /** MADDE 05: imzadan sonra kaç gün içinde işe başlanacak. */
  baslama_gun: number | null;
  /** MADDE 05: o süre içinde İŞYERİ TESLİMİ de yapılacak mı. */
  isyeri_teslimi: boolean;
  /** MADDE 05: işin tamamlanma süresi (gün). */
  sure_gun: number | null;
  /** MADDE 05: İDARECE verilen süre uzatımları taşerona yansır mı. */
  sure_uzatimi_yansir: boolean;
  /** MADDE 05: yıllık ödenek kadar iş yapma şartı yazılsın mı. */
  odenek_sarti: boolean;
  /** İşin yapımı maddesi: Allrisk sigortasını İŞVERENİN yaptıracağı paragrafı basılsın mı. */
  allrisk: boolean;
  /** MADDE 06: KDV/kurumlar vergisi tevkifatı paragrafı basılsın mı. */
  tevkifat: boolean;
  /** MADDE 08: avans ödenecek mi (false → "avans ödenmeyecektir" basılır). */
  avans: boolean;
  /** MADDE 09: geçici kabule kadar istenen teminat. Boşsa paragraf basılmaz. */
  teminat_gecici: number | null;
  /** MADDE 09: kesin kabule kadar istenen teminat. */
  teminat_kesin: number | null;
  /** MADDE 10: iş programına uyulmamasının günlük cezası. Boşsa basılmaz. */
  gunluk_ceza: number | null;
  /**
   * Cezai şartlar maddesi: kesilecek cezaların toplam iş bedeline oranla üst
   * sınırı (%). Üst sınırı olmayan cezai şartı hâkim aşırı görüp indirebiliyor.
   * Boşsa cümle basılmaz.
   */
  ceza_ust_sinir: number | null;
  /** MADDE 12: "mahkemeleri ve icra daireleri" / "… ve mercileri". */
  merci_sozu: string | null;
  /** MADDE 06'nın ilk paragrafı: %30/%70 tamamlanınca İDAREDEN olur alınması. */
  olur_sarti: boolean;
  /** MADDE 06: iş yavaşlarsa İŞVERENİN personel/makine başlatması. */
  yavas_gidis: boolean;
  /** MADDE 05: işlerin TAŞERON nam ve hesabına yaptırılması (yalnız bir örnekte). */
  nam_hesabina: boolean;
  /**
   * MADDE 06, sarf gideri paragrafının sonu:
   * 'teminat' → teminat senedi İŞVEREN lehine gelir kaydedilir,
   * 'kesinti' → TAŞERONUN ödemesinden kesilip üçüncü şahsa ödenir.
   */
  borc_yaptirimi: "teminat" | "kesinti";
  /** MADDE 03: revize/yeni birim fiyat tenzilat oranı (%). Boşsa basılmaz. */
  tenzilat_orani: number | null;
  // gecici_kesin_kabul KALDIRILDI: MADDE 08 metni sabit, her sözleşmede
  // "geçici ve kesin kabule" basılıyor. Kolon veritabanında duruyor
  // (not null default true), okunmuyor.
  // baslik_bicimi KALDIRILDI: madde başlığı tek yazım ("MADDE 03- X:").
  // Kolon veritabanında duruyor (not null default 'no_once'), okunmuyor.
  /** MADDE 06: esas alınacak teknik şartname ("arazi toplulaştırması"). */
  teknik_sartname: string | null;
  /** MADDE 06: adres/e-posta değişikliğinin bildirim süresi (iş günü). */
  bildirim_gun: number | null;
  /** MADDE 08: isteğe bağlı ara ödeme planı. Boşsa basılmaz — kalıpta yok. */
  odeme_plani: string | null;
  /** MADDE 11: sözleşmenin ekleri, sırayla. Belgedeki a,b,c… bentleri buradan. */
  ekler: string[];
  /** Kapanış: kaç nüsha imzalandı. */
  nusha: number | null;
  notlar: string | null;
  /** Karşılıklı imzalı nüshanın taraması. Kova ÖZEL: arayüzde dosyaUrl() ile açılır. */
  imzali_url: string | null;
  imzali_ad: string | null;
  imzali_tarih: string | null;
  imzali_yukleyen: string | null;
  olusturan_id: string | null;
  olusturan_ad: string | null;
  silindi: boolean;
  silme_nedeni: string | null;
  silen_ad: string | null;
  silinme_tarihi: string | null;
  created_at: string;
  updated_at: string;
};

export type SozlesmeWithRelations = Sozlesme & {
  firma?: Pick<Firma,
    "id" | "firma_adi" | "kisa_adi" | "vergi_no" | "vergi_dairesi" | "adres"
    | "telefon" | "faks" | "eposta" | "antet_url" | "kase_url"> | null;
  santiye?: { id: string; is_adi: string; ihale_kayit_no?: string | null; sozlesme_tarihi?: string | null; idare_adi?: string | null } | null;
};

// İhale ve sınır değer hesaplama tipleri
export type Ihale = {
  id: string;
  idare_adi: string | null;
  is_adi: string | null;
  ihale_kayit_no: string | null;
  ihale_tarihi: string | null;
  // İhale tutanağındaki resmi açma saati (örn. "10:30") — Word belgesinden parse edilir
  ihale_saati?: string | null;
  yaklasik_maliyet: number | null;
  // Manuel girilen hesaplanan yaklaşık maliyet (sadece bilgi amaçlı, hesaba dahil değil).
  // Optional: form'dan yazılmaz, sadece geçmiş tabloda inline edit ile güncellenir.
  hesaplanan_yaklasik_maliyet?: number | null;
  is_grubu: string | null;
  n_katsayisi: number;
  sinir_deger: number | null;
  t1: number | null;
  t2: number | null;
  c_degeri: number | null;
  k_degeri: number | null;
  standart_sapma: number | null;
  muhtemel_kazanan: string | null;
  // Muhtemel kazananın teklif tutarı (firma adı muhtemel_kazanan'da)
  muhtemel_kazanan_tutar: number | null;
  has_manual_edits: boolean;
  // KISMİ TEKLİF: aynı İKN altında birden çok kısım açılmış ihalelerde, bu kaydın
  // hangi kısma ait olduğu. Kısmi olmayan ihalede ikisi de null.
  kisim_no?: number | null;
  kisim_toplam?: number | null;
  created_by: string | null;
  created_at: string;
};

export type IhaleInsert = Omit<Ihale, "id" | "created_at">;

export type IhaleKatilimci = {
  id: string;
  ihale_id: string;
  firma_adi: string;
  teklif_tutari: number;
  durum: "gecerli" | "gecersiz" | "sinir_alti";
  gecersizlik_nedeni: string | null;
  tenzilat: number | null;
  is_own_company: boolean;
  is_manual: boolean;
  sira: number | null;
  /** Tutanaktaki "Vergi Borcu" hücresinin HAM metni (borç var/yok kararı kodda). */
  vergi_borcu: string | null;
  /** Tutanaktaki "SGK Borcu" hücresinin HAM metni. */
  sgk_borcu: string | null;
  created_at: string;
};

export type IhaleKatilimciInsert = Omit<IhaleKatilimci, "id" | "created_at">;

// Şantiye defteri tipleri
export type SantiyeDefteri = {
  id: string;
  santiye_id: string;
  tarih: string;
  sayfa_no: number;
  hava_durumu: string | null;
  sicaklik: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type SantiyeDefterKayit = {
  id: string;
  defter_id: string;
  yazan_id: string;
  icerik: string;
  sira: number;
  created_at: string;
  updated_at: string;
};

// Kullanıcı yönetimi ve yetkilendirme tipleri
export type IzinAksiyonu = "goruntule" | "ekle" | "duzenle" | "sil";

export type ModulIzinleri = {
  goruntule?: boolean;
  ekle?: boolean;
  duzenle?: boolean;
  sil?: boolean;
};

export type Izinler = Record<string, ModulIzinleri>;

export type Kullanici = {
  id: string;
  auth_id: string;
  ad_soyad: string;
  kullanici_adi: string;
  /** @deprecated Açık metin şifre kopyası KALDIRILDI (sql/sifre_gorunur_kaldir.sql).
   *  Alan sütun düşene kadar tipte kalıyor; hiçbir yerde okunmuyor/yazılmıyor. */
  sifre_gorunur?: string | null;
  // "yonetici" — tam yetki
  // "santiye_admin" — atandığı şantiyelerin TÜM verilerine yetki (başka kullanıcılarınki dahil)
  // "kisitli" — atandığı şantiyelerde sadece KENDİ verilerini görür/yazar
  rol: "yonetici" | "santiye_admin" | "kisitli";
  aktif: boolean;
  izinler: Izinler;
  santiye_ids: string[];
  // Kullanıcı kapsamı: bu kullanıcı sadece burada listelenen firmaların yazışmalarını,
  // antetlerini vb. görebilir. Yönetici rolü bu alanı yok sayar (her firmaya erişir).
  // Şantiye seçildiğinde santiye.yuklenici_firma_id otomatik bu listeye eklenir.
  firma_ids?: string[] | null;
  // YETKİ KAYNAĞI: doluysa bu kullanıcı başka bir kullanıcının yetkilerini izler.
  // Kaynakta yapılan her yetki değişikliği buraya da yazılır (ad/şifre hariç).
  yetki_kaynak_id?: string | null;
  // Kısıtlı kullanıcı: legacy — kullanılmıyor (geriye uyumluluk için bırakıldı)
  geriye_donus_gun: number | null;
  // Modül bazlı geriye dönük sınırlar — her modül için 2 sınır:
  // *_islem_gun: İşlem yapabileceği (oluşturma/düzenleme) gün sayısı
  // *_goruntuleme_gun: Geriye dönük görüntüleyebileceği gün sayısı
  // Varsayılan: 2 (bugün + dün)
  puantaj_islem_gun: number | null;
  puantaj_goruntuleme_gun: number | null;
  yakit_islem_gun: number | null;
  yakit_goruntuleme_gun: number | null;
  kasa_islem_gun: number | null;
  kasa_goruntuleme_gun: number | null;
  santiye_defteri_islem_gun: number | null;
  santiye_defteri_goruntuleme_gun: number | null;
  // Dashboard'da hangi widget'lar gösterilsin (boş/null = hepsi)
  dashboard_widgets: string[] | null;
  // Push bildirim kategori ayarları: { "kasa": false, ... } — varsayılan hepsi true/open
  bildirim_ayarlari?: Record<string, boolean> | null;
  // Kullanıcının "Anlaşıldı" diyip kalıcı olarak kapattığı uyarılar.
  // Anahtar biçimi: "<uyari-tipi>:<kayit-id>" (ör. "gecici-kabul-prim:<evrakId>").
  // Kişiye özeldir: bir kullanıcının kapatması diğerlerini etkilemez.
  gizlenen_uyarilar?: string[] | null;
  /** Şifre yenileme bağlantısının gideceği gerçek adres. Giriş kimliği DEĞİL (giriş kullanıcı adıyla). */
  eposta?: string | null;
  eposta_dogrulandi?: boolean | null;
  // Şantiye atanmamış (genel) kayıtları görme yetkisi — TÜM modüller için (yazışmalar,
  // yakıt, kasa, araç bakım, iscilik takibi, personel, vb.).
  // - true  → atanmış şantiyeler + santiye_id NULL olan kayıtlar/araçlar görünür
  // - false → sadece atanmış şantiyelerin kayıtları görünür (mevcut davranış)
  // Yönetici için her zaman geçerli (form'da göstermesek bile DB'de true tutulur).
  santiyesiz_veri_gor?: boolean | null;
  // Arvento Raporu'nda geniş tarih aralığı hakkının EN SON kullanıldığı an (yönetici hariç
  // haftada bir gün). Boş = hiç kullanılmamış. sql/arvento_genis_aralik.sql
  arvento_genis_son?: string | null;
  created_at: string;
  updated_at: string;
  // DB kolonu DEĞİL — API listelemede Supabase Auth'tan (last_sign_in_at) eklenir.
  // Kullanıcının en son siteye giriş tarih/saati (ISO). Hiç giriş yapmadıysa null.
  son_giris?: string | null;
};

export type KullaniciInsert = Omit<Kullanici, "id" | "created_at" | "updated_at" | "son_giris">;
export type KullaniciUpdate = Partial<Omit<KullaniciInsert, "auth_id">>;

// Arvento araç çalışma raporu — günlük .xlsx'ten araç başına özet
export type AracArventoRapor = {
  id: string;
  rapor_tarihi: string;      // YYYY-MM-DD
  plaka: string;
  surucu: string | null;
  cihaz_no: string | null;
  mesafe_km: number | null;
  kontak_sn: number | null;  // kontak açık süresi (saniye)
  rolanti_sn: number | null; // rölanti süresi (saniye)
  hareket_sn: number | null; // hareket/çalışma süresi (saniye)
  maks_hiz: number | null;   // km/s (varsa)
  damper_sayisi: number | null; // o gün damper indirme sayısı
  damper_olaylar: { saat: string | null; adres: string | null; harita?: string | null; lat?: number | null; lng?: number | null }[] | null; // damper olay detayları
  marka: string | null;
  model: string | null;
  ilk_kontak: string | null; // o günkü ilk "Kontak Açıldı" saati (HH:MM:SS) — Kontak Alarmı raporundan
  son_kontak: string | null; // o günkü son "Kontak Kapandı" saati (HH:MM:SS)
  created_at: string;
};

// Araç güzergahı (Mesafe Bilgisi raporu) — plaka × gün bazında sıralı GPS noktaları.
export type AracArventoGuzergah = {
  id: string;
  rapor_tarihi: string;      // YYYY-MM-DD
  plaka: string;
  arac_sinifi: string | null; // ör. "Greyder"
  marka: string | null;
  model: string | null;
  toplam_mesafe: number | null; // km
  nokta_sayisi: number | null;
  // gun: noktanın ALINDIĞI gün. Satır zaten tek güne ait olduğu için DB'de yazılı değildir;
  // birlestirGuzergahPlaka() çok günü tek satıra toplarken her noktaya damgalar (yoksa nokta
  // hangi güne ait bilinemez → haritada "tarih saat" gösterilemezdi).
  noktalar: { saat: string | null; lat: number; lng: number; hiz: number | null; gun?: string }[];
  created_at: string;
};

export type Database = {
  public: {
    Tables: {
      firmalar: {
        Row: Firma;
        Insert: FirmaInsert;
        Update: FirmaUpdate;
      };
      yi_ufe: {
        Row: YiUfe;
        Insert: YiUfeInsert;
        Update: Partial<YiUfeInsert>;
      };
      santiyeler: {
        Row: Santiye;
        Insert: SantiyeInsert;
        Update: SantiyeUpdate;
      };
      santiye_ortaklari: {
        Row: SantiyeOrtagi;
        Insert: Omit<SantiyeOrtagi, "id">;
        Update: Partial<Omit<SantiyeOrtagi, "id">>;
      };
      araclar: {
        Row: Arac;
        Insert: AracInsert;
        Update: AracUpdate;
      };
      personel: {
        Row: Personel;
        Insert: PersonelInsert;
        Update: PersonelUpdate;
      };
      kullanicilar: {
        Row: Kullanici;
        Insert: KullaniciInsert;
        Update: KullaniciUpdate;
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
  };
};
