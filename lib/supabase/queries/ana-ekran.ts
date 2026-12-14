// ANA EKRANA ÖZEL DAR SORGULAR.
//
// NEDEN AYRI DOSYA: paylaşılan sorgular (getAraclar, getPersoneller, getIscilikTakibi...)
// kendi sayfalarında bütün kolonlara ihtiyaç duyuyor; oralarda daraltma yapılamaz.
// Ana ekran ise aynı tabloların yalnız birkaç kolonunu basıyor ama `select("*")`
// yüzünden hepsini indiriyordu.
//
// ÖLÇÜM (05.12.2026, service-role ile birebir aynı sorgular):
//   sigorta_teklif  268 KB → 0 KB   (poliçeye bağlanmamış teklif kalmamış; ekran
//                                    zaten `!t.police_id` süzüyordu, yani 268 KB
//                                    indirilip tamamı atılıyordu)
//   giden_evrak     198 KB → 49 KB  (`metin` kolonu tek başına 45 KB idi)
//   araclar         158 KB → 73 KB  (47 kolondan 19'u)
//   personel        121 KB → 53 KB  (25 kolondan 9'u; maaş/brüt ücret artık inmiyor)
//   santiyeler      112 KB → 57 KB  (23 kolondan 9'u — ekranın tipi zaten 9 alan)
//   manuel_gun      164 KB → 97 KB
//   atama_gecmisi   103 KB → 62 KB
//   iscilik_takibi  194 KB → 143 KB
//   arac_police      58 KB → 37 KB
//   TOPLAM        1.640 KB → ~690 KB
//
// TARİH SINIRI BİLEREK KONULMADI: tahmini bordro, işlenmemiş şantiyede (sonAy = 0)
// EN ESKİ atamadan itibaren hesaplıyor. Geçmişi kesmek para rakamını sessizce
// değiştirirdi. Satır süzmek yerine KOLON daraltıldı — sonuç birebir aynı.
import { createClient } from "@/lib/supabase/client";
import type { SigortaTeklif } from "@/lib/supabase/types";

function sb() {
  return createClient();
}

/** PostgREST hata dönerse sessizce boş geçme — çağıran yakalayıp kullanıcıya söylüyor. */
function hataliysaFirlat<T>(ad: string, r: { data: T[] | null; error: { message: string } | null }): T[] {
  if (r.error) throw new Error(`${ad}: ${r.error.message}`);
  return r.data ?? [];
}

/* ───────────────────────── ŞANTİYELER (kritik yol) ─────────────────────────
   Sayfa iskeleti bu sorguyu bekliyor. Ana ekranın şantiye tipi (SantiyeBasic)
   zaten yalnız bu dokuz alanı tanıyor; getSantiyelerAll 23 kolon indiriyordu. */
export type AnaEkranSantiye = {
  id: string; is_adi: string; durum: string;
  il: string | null; depo_kapasitesi: number | null; yuklenici_firma_id: string | null;
  ihaleli: boolean | null;
  // SIRALAMA ICIN SART. Bordro Takibi ozeti satirlari firma sirasi -> is grubu ->
  // santiye created_at diye siralaniyor. getSantiyelerAll bu iki kolonu hic secmedigi
  // icin ikinci ve ucuncu kademe yillardir calismiyordu: ikisi de undefined geliyor,
  // karsilastirma hep 0 donuyordu. Kolonlar eklendi, siralama yazildigi gibi isliyor
  // (05.12.2026, kullanici onayiyla).
  is_grubu: string | null; created_at: string | null;
};
const SANTIYE_KOLON = "id, is_adi, durum, il, depo_kapasitesi, yuklenici_firma_id, ihaleli, is_grubu, created_at";
export async function getAnaEkranSantiyeler(): Promise<AnaEkranSantiye[]> {
  // "ihaleli" kolonu henüz eklenmemiş olabilir → varsa al, yoksa onsuz.
  const r0 = await sb().from("santiyeler").select(SANTIYE_KOLON).order("is_adi", { ascending: true });
  if (!r0.error) return (r0.data ?? []) as unknown as AnaEkranSantiye[];
  const kolonYok = r0.error.code === "42703" || /ihaleli/i.test(r0.error.message);
  if (!kolonYok) throw new Error(`Şantiyeler okunamadı: ${r0.error.message}`);
  const r1 = await sb().from("santiyeler")
    .select(SANTIYE_KOLON.replace(", ihaleli", "")).order("is_adi", { ascending: true });
  if (r1.error) throw new Error(`Şantiyeler okunamadı: ${r1.error.message}`);
  return (r1.data ?? []) as unknown as AnaEkranSantiye[];
}

/* ───────────────────────── SİGORTA TEKLİFLERİ ─────────────────────────
   Ana ekranın DÖRT kullanım yerinin hepsi `!t.police_id` süzüyor: poliçeye
   bağlanmış teklif güncel dönemin cevabı değil. Süzgeç sunucuya alındı. */
export async function getAnaEkranAcikTeklifler(): Promise<SigortaTeklif[]> {
  const r = await sb().from("sigorta_teklif").select("*")
    .is("police_id", null)
    .order("teklif_tutari", { ascending: true });
  return hataliysaFirlat("Sigorta teklifleri okunamadı", r) as unknown as SigortaTeklif[];
}

/* ───────────────────────── GİDEN EVRAK (eksik kayıt no kutusu) ───────────────────────── */
export type AnaEkranEvrak = {
  id: string; evrak_tarihi: string; evrak_kayit_no: string | null;
  konu: string | null; muhatap: string | null;
  firma_id: string | null; santiye_id: string | null; olusturan_id: string | null;
  firmalar?: { firma_adi: string } | null;
};
export async function getAnaEkranEvraklar(): Promise<AnaEkranEvrak[]> {
  const r = await sb().from("giden_evrak")
    .select("id, evrak_tarihi, evrak_kayit_no, konu, muhatap, firma_id, santiye_id, olusturan_id, firmalar!left(firma_adi)")
    .or("silindi.is.null,silindi.eq.false")
    .order("evrak_tarihi", { ascending: false })
    .order("created_at", { ascending: false });
  return hataliysaFirlat("Giden evraklar okunamadı", r) as unknown as AnaEkranEvrak[];
}

/* ───────────────────────── BORDRO GEÇMİŞİ ───────────────────────── */
export type AnaEkranManuelGun = { personel_id: string; santiye_id: string; ay: string; gun: number };
export async function getAnaEkranManuelGunler(): Promise<AnaEkranManuelGun[]> {
  const r = await sb().from("personel_atama_manuel_gun").select("personel_id, santiye_id, ay, gun");
  return hataliysaFirlat("Manuel günler okunamadı", r) as unknown as AnaEkranManuelGun[];
}

export type AnaEkranAtama = {
  personel_id: string; santiye_id: string; baslangic_tarihi: string; bitis_tarihi: string | null;
};
export async function getAnaEkranAtamalar(): Promise<AnaEkranAtama[]> {
  const r = await sb().from("personel_atama_gecmisi")
    .select("personel_id, santiye_id, baslangic_tarihi, bitis_tarihi")
    .order("baslangic_tarihi", { ascending: true });
  return hataliysaFirlat("Atama geçmişi okunamadı", r) as unknown as AnaEkranAtama[];
}

/* ───────────────────────── ARAÇLAR ─────────────────────────
   47 kolonun 19'u. Arvento sütunları, motor/şasi no, HGS, sürücü, kiralama
   bilgileri ana ekranda hiç basılmıyor. */
export type AnaEkranArac = {
  id: string; tip: string; plaka: string; marka: string | null; model: string | null;
  cinsi: string | null; yili: number | null;
  santiye_id: string | null; firma_id: string | null; durum: string | null;
  trafik_sigorta_bitis: string | null; kasko_bitis: string | null;
  muayene_bitis: string | null; muayene_randevu: string | null;
  tasit_karti_bitis: string | null;
  sayac_tipi: string | null; guncel_gosterge: number | null;
  bakim_araligi: number | null; bakim_araligi_gun: number | null;
  ruhsat_url: string | null; ruhsat_seri_no: string | null;
  hava_filtresi?: string | null; yag_filtresi?: string | null;
  yakit_filtresi?: string | null; polen_filtresi?: string | null;
  yag_marka_model?: string | null;
  firmalar?: { firma_adi: string; renk?: string | null; sira_no?: number | null } | null;
  santiyeler?: { is_adi: string; il?: string | null } | null;
};
export async function getAnaEkranAraclar(): Promise<AnaEkranArac[]> {
  const r = await sb().from("araclar")
    .select("id, tip, plaka, marka, model, cinsi, yili, santiye_id, firma_id, durum, "
      + "trafik_sigorta_bitis, kasko_bitis, muayene_bitis, muayene_randevu, tasit_karti_bitis, "
      + "sayac_tipi, guncel_gosterge, bakim_araligi, bakim_araligi_gun, ruhsat_url, ruhsat_seri_no, "
      // Önerilen bakım elemanları: ana ekrandan açılan bakım kaydı da gösterecek.
      // Sorguda olmazsa kutu sessizce hep "girilmemiş" der — veri duruyor ama görünmez.
      + "hava_filtresi, yag_filtresi, yakit_filtresi, polen_filtresi, yag_marka_model, "
      + "firmalar!left(firma_adi, renk, sira_no), santiyeler!left(is_adi, il)")
    .order("created_at", { ascending: false });
  return hataliysaFirlat("Araçlar okunamadı", r) as unknown as AnaEkranArac[];
}

/* ───────────────────────── PERSONEL ─────────────────────────
   Maaş, brüt ücret, telefon, öğrenim gibi alanlar ana ekranda basılmıyor;
   tarayıcıya hiç inmemeleri daha doğru. */
export type AnaEkranPersonel = {
  id: string; ad_soyad: string; tc_kimlik_no: string | null;
  santiye_id: string | null; durum: string | null; personel_tipi: string | null;
  is_teknik: boolean | null; ise_giris_tarihi: string | null; gorev: string | null;
  santiyeler?: { is_adi: string } | null;
};
export async function getAnaEkranPersoneller(): Promise<AnaEkranPersonel[]> {
  const r = await sb().from("personel")
    .select("id, ad_soyad, tc_kimlik_no, santiye_id, durum, personel_tipi, is_teknik, "
      + "ise_giris_tarihi, gorev, santiyeler!personel_santiye_id_fkey(is_adi)")
    .order("ad_soyad", { ascending: true });
  return hataliysaFirlat("Personel okunamadı", r) as unknown as AnaEkranPersonel[];
}

/* ───────────────────────── İŞÇİLİK TAKİBİ ─────────────────────────
   Gömülü santiyeler(...) seçiminden ekranın okumadığı beş kolon çıkarıldı
   (sira_no, netsim_asgari_iscilik_orani, sozlesme_tarihi, netsim_gerceklesen,
   sure_uzatimi). Gömülü kalanların hepsi ana ekranda gerçekten okunuyor. */
export type AnaEkranIscilik = {
  id: string; santiye_id: string | null; sicil_no: string | null;
  kesif_artisi: number | null; fiyat_farki: number | null; netsim_fiyat_farki: number | null;
  yatmasi_gereken_prim: number | null; yatan_prim: number | null;
  iscilik_orani: number | null; baslangic_tarihi: string | null; sure_text: string | null;
  silindi: boolean | null;
  santiyeler?: {
    is_adi: string; is_grubu: string | null; ihaleli: boolean | null;
    sozlesme_bedeli: number | null; asgari_iscilik_orani: number | null;
    sozlesme_fiyatlariyla_gerceklesen: number | null;
    sure_uzatimli_tarih: string | null; is_suresi: number | null;
    is_bitim_tarihi: string | null; isyeri_teslim_tarihi: string | null;
    gecici_kabul_tarihi: string | null; kesin_kabul_tarihi: string | null;
    tasfiye_tarihi: string | null; devir_tarihi: string | null;
    yuklenici_firma_id: string | null; created_at: string | null;
  } | null;
};
export async function getAnaEkranIscilikTakibi(): Promise<AnaEkranIscilik[]> {
  const r = await sb().from("iscilik_takibi")
    .select("id, santiye_id, sicil_no, kesif_artisi, fiyat_farki, netsim_fiyat_farki, "
      + "yatmasi_gereken_prim, yatan_prim, iscilik_orani, baslangic_tarihi, sure_text, silindi, "
      + "santiyeler(is_adi, is_grubu, ihaleli, sozlesme_bedeli, asgari_iscilik_orani, "
      + "sozlesme_fiyatlariyla_gerceklesen, sure_uzatimli_tarih, is_suresi, is_bitim_tarihi, "
      + "isyeri_teslim_tarihi, gecici_kabul_tarihi, kesin_kabul_tarihi, tasfiye_tarihi, "
      + "devir_tarihi, yuklenici_firma_id, created_at)")
    // SILINMIS KAYITLAR HARIC - getIscilikTakibi de boyle suzuyor. Bu satir olmayinca
    // silinmis iki is Bordro Takibi ozetine geri geldi ve "yatmasi gereken" 4,6 milyon TL
    // sisti (05.12.2026, eski/yeni ekran karsilastirmasinda yakalandi).
    .or("silindi.is.null,silindi.eq.false")
    .order("created_at", { ascending: true });
  return hataliysaFirlat("İşçilik takibi okunamadı", r) as unknown as AnaEkranIscilik[];
}

/* ───────────────────────── POLİÇELER ─────────────────────────
   police_no / police_url / created_by ana ekranda okunmuyor. */
export type AnaEkranPolice = {
  id: string; arac_id: string; police_tipi: string;
  baslangic_tarihi: string | null; bitis_tarihi: string | null; islem_tarihi: string | null;
  sigorta_firmasi: string | null; acente: string | null; tutar: number | null;
  otomatik_uyari: boolean | null; uyari_okundu_at: string | null;
};
export async function getAnaEkranPoliceler(): Promise<AnaEkranPolice[]> {
  const r = await sb().from("arac_police")
    .select("id, arac_id, police_tipi, baslangic_tarihi, bitis_tarihi, islem_tarihi, "
      + "sigorta_firmasi, acente, tutar, otomatik_uyari, uyari_okundu_at")
    .order("created_at", { ascending: false });
  return hataliysaFirlat("Poliçeler okunamadı", r) as unknown as AnaEkranPolice[];
}

/* ───────────────────────── Yİ-ÜFE ─────────────────────────
   Kutu yalnız SON 4 AYI gösteriyor (son 2 ay + ondan önceki 2 ay). Eskiden
   tablonun tamamı (395 satır / 51 KB) inip ilk dördü alınıyordu. Sıralama
   sunucuda yapılıyor, sonra ekranın beklediği artan sıraya çevriliyor. */
export type AnaEkranYiUfe = { id: string; yil: number; ay: number; endeks: number; created_at: string };
export async function getAnaEkranYiUfe(adet = 4): Promise<AnaEkranYiUfe[]> {
  const r = await sb().from("yi_ufe")
    .select("id, yil, ay, endeks, created_at")
    .order("yil", { ascending: false })
    .order("ay", { ascending: false })
    .limit(adet);
  const satirlar = hataliysaFirlat("Yİ-ÜFE okunamadı", r) as unknown as AnaEkranYiUfe[];
  return satirlar.slice().reverse();   // ekran artan sıra bekliyor
}
