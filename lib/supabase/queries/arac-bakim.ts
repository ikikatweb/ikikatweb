// Araç bakım & tamirat sorguları
import { createClient } from "@/lib/supabase/client";
import { getKullaniciAdMap } from "@/lib/supabase/queries/kullanici-adlari";
import type { AracBakim, AracBakimWithArac, AracBakimTipi, ParcaSecimi } from "@/lib/supabase/types";
import { yerelBugun } from "@/lib/utils/tarih";
import { uploadDosya } from "@/lib/supabase/queries/upload";

function getSupabase() {
  return createClient();
}

/** Sayacın verilen tarihte EN AZ kaç olduğu — nereden bilindiğiyle birlikte. */
export type SayacTabani = { deger: number; tarih: string | null; kaynak: string };

/**
 * O ARAÇTA, O TARİHTE SAYAÇ EN AZ KAÇTI.
 *
 * Yeni bakım / tamirat kaydında kutuya bundan düşük bir değer yazılması hatadır:
 * sayaç geri gitmez. Taban "aracın bugünkü göstergesi" DEĞİL, çünkü kayıtların
 * dörtte biri geriye dönük giriliyor (15.12.2026 ölçümü: 72 kaydın 20'si bir
 * haftadan eski tarihle); bugünkü rakamla karşılaştırmak o girişleri kilitlerdi.
 * Onun yerine tarihe bakılır:
 *
 *  - Sayaçtan okunan değer (son_okuma_deger) — yalnız OKUMA TARİHİ bakım tarihinden
 *    önce/eşitse. guncel_gosterge yerine bu kullanılır: gösterge Arvento ile
 *    yürütülüyor olabilir, cihaz şişirirse olmayan bir taban kurardı.
 *  - Okuması hiç olmayan araçta (15.12.2026'da 40 araçtan 26'sı) kart değeri
 *    kullanılır, ama YALNIZ bugün/ileri tarihli kayıtta — tarihi bilinmeyen bir
 *    rakam geçmişe taban olamaz.
 *  - O tarihe kadarki bakım / tamirat kayıtlarının en yükseği.
 *
 * Düzenlemede kaydın KENDİSİ hariç tutulur (haricBakimId), yoksa kayıt kendi
 * değerini taban sayıp kilitlenirdi.
 */
export async function getSayacTabani(
  aracId: string,
  tarih: string,
  haricBakimId?: string | null,
): Promise<SayacTabani | null> {
  const supabase = getSupabase();
  const adaylar: SayacTabani[] = [];

  const { data: arac, error: aracHata } = await supabase
    .from("araclar")
    .select("guncel_gosterge, son_okuma_deger, son_okuma_tarihi")
    .eq("id", aracId)
    .maybeSingle();
  if (aracHata) throw aracHata;

  if (arac?.son_okuma_deger != null && arac.son_okuma_tarihi) {
    const okumaGun = String(arac.son_okuma_tarihi).slice(0, 10);
    if (okumaGun <= tarih) adaylar.push({ deger: Number(arac.son_okuma_deger), tarih: okumaGun, kaynak: "sayaç okuması" });
  } else if (arac?.guncel_gosterge != null && tarih >= yerelBugun()) {
    adaylar.push({ deger: Number(arac.guncel_gosterge), tarih: null, kaynak: "araç kartı" });
  }

  let sorgu = supabase
    .from("arac_bakim")
    .select("id, tip, bakim_tarihi, km")
    .eq("arac_id", aracId)
    .in("tip", ["bakim", "tamirat"])
    .not("km", "is", null)
    .lte("bakim_tarihi", tarih)
    .order("km", { ascending: false })
    .limit(5);
  if (haricBakimId) sorgu = sorgu.neq("id", haricBakimId);
  const { data: kayitlar, error } = await sorgu;
  if (error) throw error;

  for (const k of (kayitlar ?? []) as { tip: string; bakim_tarihi: string; km: number | null }[]) {
    if (k.km == null) continue;
    adaylar.push({
      deger: Number(k.km),
      tarih: k.bakim_tarihi,
      kaynak: k.tip === "tamirat" ? "tamirat kaydı" : "bakım kaydı",
    });
  }

  if (adaylar.length === 0) return null;
  return adaylar.reduce((en, x) => (x.deger > en.deger ? x : en));
}

export async function getAracBakimlar(): Promise<AracBakimWithArac[]> {
  const supabase = getSupabase();
  // Pagination ile 1000+ kayıt destekle — personel join ile yaptıran adı direkt gelir
  const PARCA = 1000;
  const tum: AracBakimWithArac[] = [];
  let offset = 0;
  while (true) {
    const { data, error } = await supabase
      .from("arac_bakim")
      .select("*, araclar(plaka, marka, model, guncel_gosterge, arvento_gosterge, son_okuma_deger, son_okuma_tarihi, son_okuma_ad, sayac_tipi, cinsi), personel:yaptiran_id(ad_soyad)")
      .order("bakim_tarihi", { ascending: false })
      .order("created_at", { ascending: false })
      .range(offset, offset + PARCA - 1);
    if (error) throw error;
    const parca = (data ?? []) as (AracBakimWithArac & { personel?: { ad_soyad: string } | null })[];
    tum.push(...parca);
    if (parca.length < PARCA) break;
    offset += PARCA;
    if (offset > 100000) break;
  }
  if (tum.length === 0) return tum;

  // İşlemi giriş yapan kullanıcı adını API üzerinden çöz (created_by)
  const kullaniciMap = await getKullaniciAdMap();

  return tum.map((b) => {
    const rec = b as AracBakimWithArac & { personel?: { ad_soyad: string } | null };
    return {
      ...rec,
      yaptiran_ad: rec.personel?.ad_soyad ?? rec.yaptiran_adi ?? null,
      isleme_giren_ad: rec.created_by ? kullaniciMap.get(rec.created_by) ?? null : null,
    } as AracBakimWithArac;
  });
}

export async function insertAracBakim(data: {
  arac_id: string;
  tip?: AracBakimTipi;
  bakim_tarihi: string;
  yaptiran_id?: string | null;
  yaptiran_adi?: string | null;
  servis_tamirci?: string | null;
  tutar?: number | null;
  odeme_yapildi?: boolean | null;
  odeyen_id?: string | null;
  odeyen_adi?: string | null;
  kaynak_kasa_id?: string | null;
  km?: number | null;
  detay?: string | null;
  sonraki_bakim_km?: number | null;
  sonraki_bakim_tarihi?: string | null;
  fatura_url?: string | null;
  fatura_urls?: string[] | null;
  is_foto_urls?: string[] | null;
  parca_secimleri?: ParcaSecimi[] | null;
  created_by?: string | null;
}): Promise<AracBakim> {
  const supabase = getSupabase();
  let { data: row, error } = await supabase
    .from("arac_bakim")
    .insert(data)
    .select()
    .single();
  // Ödeme kolonları henüz eklenmemişse (migration çalışmadan) onları çıkarıp tekrar dene.
  if (error && /column .*(odeme_yapildi|odeyen_id|odeyen_adi|kaynak_kasa_id)/i.test(error.message)) {
    const rest = { ...data } as Record<string, unknown>;
    delete rest.odeme_yapildi; delete rest.odeyen_id; delete rest.odeyen_adi; delete rest.kaynak_kasa_id;
    ({ data: row, error } = await supabase.from("arac_bakim").insert(rest).select().single());
  }
  if (error) throw error;

  // Push bildirim
  try {
    const { bildirimGonder, formatTL } = await import("@/lib/bildirim");
    // Araç plakası + şantiye id (atanmamış şantiye filtresi için)
    const { data: arac } = await supabase
      .from("araclar")
      .select("plaka, marka, model, santiye_id")
      .eq("id", data.arac_id)
      .maybeSingle();
    const plaka = arac?.plaka ?? "?";
    const tipAd = data.tip === "tamirat" ? "Tamirat" : data.tip === "yedek_parca" ? "Yedek Parça" : "Bakım";
    const ikon = data.tip === "tamirat" ? "🔧" : data.tip === "yedek_parca" ? "📦" : "🛠️";
    bildirimGonder({
      baslik: `${ikon} Yeni ${tipAd} — ${plaka}`,
      govde: `${[arac?.marka, arac?.model].filter(Boolean).join(" ")}${data.tutar ? " · " + formatTL(data.tutar) : ""}${data.detay ? " · " + data.detay.slice(0, 80) : ""}`,
      // KAYDIN KENDİSİNİ AÇAR: bildirime basan "ne girilmiş" diye bakıyor,
      // listede kaydı aramak zorunda kalmasın. Sayfa ?bakim=<id> görünce o kaydın
      // detay penceresini açar (app/dashboard/arac-bakim/page.tsx).
      url: `/dashboard/arac-bakim?bakim=${row.id}`,
      tag: "arac-bakim",
      santiye_id: arac?.santiye_id ?? null,
      kaynak_tip: "arac-bakim",
      kaynak_id: row.id,
    });
  } catch { /* sessiz */ }

  return row as AracBakim;
}

export async function updateAracBakim(
  id: string,
  updates: Partial<Omit<AracBakim, "id" | "created_at" | "updated_at">>,
): Promise<void> {
  const supabase = getSupabase();
  const payload = { ...updates, updated_at: new Date().toISOString() };
  let { error } = await supabase.from("arac_bakim").update(payload).eq("id", id);
  // Ödeme kolonları yoksa (migration çalışmadan) onları çıkarıp tekrar dene.
  if (error && /column .*(odeme_yapildi|odeyen_id|odeyen_adi)/i.test(error.message)) {
    const rest = { ...payload } as Record<string, unknown>;
    delete rest.odeme_yapildi; delete rest.odeyen_id; delete rest.odeyen_adi;
    ({ error } = await supabase.from("arac_bakim").update(rest).eq("id", id));
  }
  if (error) throw error;
}

// SIRADAKİ BAKIMI ERTELE / ERTELEMEYİ KALDIR (sezon dışı parka çekilen makineler).
// Erteleyen + an VERİTABANINDA damgalanır (sql/arac_bakim_erteleme.sql) — istemci "kim
// erteledi" yazmaz. Kural: lib/arac/bakim-erteleme.ts. Güncel gösterge de yazılır: o değerin
// üstüne 5 saat/50 km'den fazla çalışma eklenirse erteleme kendiliğinden düşer.
// bitis=null → erteleme kaldırılır (tetikleyici izleri de temizler).
export async function aracBakimErtele(
  bakimId: string,
  veri: { bitis: string | null; gosterge?: number | null; not?: string | null },
): Promise<AracBakim> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("arac_bakim")
    .update({
      erteleme_bitis: veri.bitis,
      erteleme_gosterge: veri.bitis ? veri.gosterge ?? null : null,
      erteleme_not: veri.bitis ? veri.not?.trim() || null : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", bakimId)
    .select()
    .single();
  if (error) throw error;
  return data as AracBakim;
}

// Kasa hareketine bağlı (kaynak_kasa_id) araç bakım kaydının tutar/tarihini günceller.
// Kasa defterindeki ilgili gider güncellenince çağrılır. Kolon/kayıt yoksa sessiz geçer.
export async function aracBakimGuncelleByKasa(
  kasaId: string,
  updates: { tutar?: number | null; bakim_tarihi?: string },
): Promise<void> {
  if (!kasaId) return;
  const supabase = getSupabase();
  const { error } = await supabase
    .from("arac_bakim")
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq("kaynak_kasa_id", kasaId);
  // kaynak_kasa_id kolonu yoksa veya eşleşen kayıt yoksa: sessiz (entegrasyon zorunlu değil)
  if (error) console.warn("aracBakimGuncelleByKasa:", error.message);
}

// Ödemesi YAPILMAMIŞ araç bakım kayıtları (kasada ödeme girilince işaretlemek için seçtirilir).
// İsteğe bağlı tip filtresi (bakim/tamirat/yedek_parca). Araç plaka/marka/model dahil.
/**
 * BİR ARACIN KAYITLARI — kasa defteri "bu bakım zaten girilmiş mi" diye bakarken kullanır.
 * Ödeme durumuna BAKMAZ: zaten "ödendi" işaretli bir kayıt da ikinci kez girilebiliyor
 * (lib/arac/bakim-eslestir). Yakın tarihli kayıtlar yeter, liste kısa tutulur.
 */
export async function getAracBakimlariByArac(
  aracId: string,
  tip?: AracBakimTipi,
): Promise<AracBakimWithArac[]> {
  if (!aracId) return [];
  const supabase = getSupabase();
  // Yaptıran adı için personel BİRLEŞİMLE gelir: kasa defteri kaydı Araç Bakım'daki
  // göz ikonunun penceresiyle aynı görünümde gösteriyor, orada "Yaptıran" dolu.
  let q = supabase
    .from("arac_bakim")
    .select("*, araclar(plaka, marka, model, cinsi, sayac_tipi, guncel_gosterge), personel:yaptiran_id(ad_soyad)")
    .eq("arac_id", aracId)
    .order("bakim_tarihi", { ascending: false })
    .limit(50);
  if (tip) q = q.eq("tip", tip);
  const { data, error } = await q;
  if (error) throw error;
  return ((data ?? []) as (AracBakimWithArac & { personel?: { ad_soyad: string } | null })[])
    .map((b) => ({ ...b, yaptiran_ad: b.personel?.ad_soyad ?? b.yaptiran_adi ?? null })) as AracBakimWithArac[];
}

export async function getOdenmemisAracBakimlar(tip?: AracBakimTipi): Promise<AracBakimWithArac[]> {
  const supabase = getSupabase();
  let q = supabase
    .from("arac_bakim")
    .select("*, araclar(plaka, marka, model)")
    .order("bakim_tarihi", { ascending: false })
    .limit(500);
  if (tip) q = q.eq("tip", tip);
  // odeme_yapildi kolonu yoksa filtreyi atla (hepsi döner); varsa null/false olanlar.
  // Ucretsiz (tutar 0) kayit odeme beklemez; tutari BOS olan beklerdir (kasadan dolar).
  const { data, error } = await q
    .or("odeme_yapildi.is.null,odeme_yapildi.eq.false")
    .or("tutar.is.null,tutar.gt.0");
  if (error) {
    // Kolon yoksa: filtresiz dene
    const { data: d2 } = await (tip
      ? supabase.from("arac_bakim").select("*, araclar(plaka, marka, model)").eq("tip", tip).order("bakim_tarihi", { ascending: false }).limit(500)
      : supabase.from("arac_bakim").select("*, araclar(plaka, marka, model)").order("bakim_tarihi", { ascending: false }).limit(500));
    return (d2 ?? []) as AracBakimWithArac[];
  }
  return (data ?? []) as AracBakimWithArac[];
}

// Bir araç bakım kaydını "ödemesi yapıldı" olarak işaretle (+ ödeyen + kaynak kasa bağı).
export async function aracBakimOdemeIsaretle(
  bakimId: string,
  payer: { odeyen_id?: string | null; odeyen_adi?: string | null; kaynak_kasa_id?: string | null; tutar?: number | null },
): Promise<void> {
  if (!bakimId) return;
  const supabase = getSupabase();
  const payload: Record<string, unknown> = {
    odeme_yapildi: true,
    odeyen_id: payer.odeyen_id ?? null,
    odeyen_adi: payer.odeyen_adi ?? null,
    kaynak_kasa_id: payer.kaynak_kasa_id ?? null,
    updated_at: new Date().toISOString(),
  };
  // İstenirse araç bakım tutarı da kasa ödemesine göre güncellenir (tutar normal kolon).
  if (payer.tutar !== undefined) payload.tutar = payer.tutar;
  let { error } = await supabase.from("arac_bakim").update(payload).eq("id", bakimId);
  if (error && /column .*(odeme_yapildi|odeyen_id|odeyen_adi|kaynak_kasa_id)/i.test(error.message)) {
    const rest = { ...payload };
    delete rest.odeme_yapildi; delete rest.odeyen_id; delete rest.odeyen_adi; delete rest.kaynak_kasa_id;
    ({ error } = await supabase.from("arac_bakim").update(rest).eq("id", bakimId));
  }
  if (error) throw error;
}

// Bir kasa hareketine bağlı araç bakım kaydı var mı? (güncelleme onayı sormak için)
export async function aracBakimVarByKasa(kasaId: string): Promise<boolean> {
  if (!kasaId) return false;
  const supabase = getSupabase();
  const { count, error } = await supabase
    .from("arac_bakim")
    .select("id", { count: "exact", head: true })
    .eq("kaynak_kasa_id", kasaId);
  if (error) return false; // kolon yoksa / hata → bağ yok say
  return (count ?? 0) > 0;
}

export async function deleteAracBakim(id: string): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.from("arac_bakim").delete().eq("id", id);
  if (error) throw error;
  // İlgili bildirimleri de temizle
  try {
    const { bildirimSilByKaynak } = await import("@/lib/bildirim");
    bildirimSilByKaynak("arac-bakim", id);
  } catch { /* sessiz */ }
}

export type BakimDosyaKategori = "fatura" | "is-foto";

/**
 * Bakım eki yükler. YÜKLEMEYİ ORTAK uploadDosya YAPAR (lib/supabase/queries/upload).
 *
 * BURADA AYRI BİR KOPYA VARDI VE ÜÇ ŞEYİ EKSİKTİ (28.12.2026):
 *  1) Resmi SIKIŞTIRMIYORDU. Telefondan çekilen fotoğraf olduğu gibi gidiyordu;
 *     4,1 MB'lık IMG_9972.jpeg Vercel'in ~4,5 MB istek gövdesi sınırına takıldı.
 *  2) Boyut sınırı yoktu — sınırı aşan dosya ancak sunucuda patlıyordu.
 *  3) `res.json()` DURUM KODUNDAN ÖNCE çağrılıyordu. Vercel 413'ü JSON değil HTML
 *     döndürür; ayrıştırma patlayınca gerçek hata kaybolup tarayıcının kendi mesajı
 *     görünüyordu — Safari'de "The string did not match the expected pattern."
 *     Kullanıcı dosyanın büyük olduğunu hiçbir yerden anlayamıyordu.
 */
export async function uploadBakimDosya(file: File, bakimId: string, kategori: BakimDosyaKategori = "fatura"): Promise<string> {
  // Uzantı da temizlenir: uzantısız ya da garip adlı dosyada yol bozulmasın.
  const hamExt = file.name.includes(".") ? file.name.split(".").pop()! : "";
  const ext = (/^[A-Za-z0-9]{1,5}$/.test(hamExt) ? hamExt : "bin").toLowerCase();
  const suffix = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
  const safeName = file.name.replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "_").slice(0, 40);
  const path = `${bakimId}/${kategori}/${suffix}-${safeName || "dosya"}.${ext}`;
  return uploadDosya(file, "arac-bakim", path);
}

// Birden fazla dosyayı sırayla yükler (kategorili), hepsinin URL'lerini döner
export async function uploadBakimDosyalar(files: File[], bakimId: string, kategori: BakimDosyaKategori = "fatura"): Promise<string[]> {
  const urls: string[] = [];
  for (const f of files) {
    const u = await uploadBakimDosya(f, bakimId, kategori);
    urls.push(u);
  }
  return urls;
}
