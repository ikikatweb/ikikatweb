// SÖZLEŞMELER — Büro Yönetimi > Sözleşme. Tablo gerekçesi: sql/sozlesmeler.sql.
import { createClient } from "@/lib/supabase/client";
import type { Sozlesme, SozlesmeTaraf, SozlesmeWithRelations } from "@/lib/supabase/types";

function sb() { return createClient(); }

const SECIM = `
  *,
  firma:firmalar ( id, firma_adi, kisa_adi, vergi_no, vergi_dairesi, adres, telefon, faks, eposta, antet_url, kase_url ),
  santiye:santiyeler ( id, is_adi, ihale_kayit_no, sozlesme_tarihi, idare_adi )
`;

/**
 * Liste — silinenler HARİÇ.
 *
 * SIRALAMA ŞART, güzellik için değil: PostgREST sayfalamasında order yoksa
 * satırlar sayfalar arasında tekrarlayıp eksilebiliyor. Tarih eşitliğinde
 * created_at ikinci anahtar: aynı gün yapılan iki sözleşmenin sırası sabit kalsın.
 */
export async function getSozlesmeler(): Promise<SozlesmeWithRelations[]> {
  const { data, error } = await sb()
    .from("sozlesmeler").select(SECIM).eq("silindi", false)
    .order("sozlesme_tarihi", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as SozlesmeWithRelations[];
}

export async function getSozlesme(id: string): Promise<SozlesmeWithRelations | null> {
  const { data, error } = await sb().from("sozlesmeler").select(SECIM).eq("id", id).single();
  if (error) throw error;
  return (data ?? null) as unknown as SozlesmeWithRelations | null;
}

/**
 * Taşeronluk sözleşmesinde seçilecek işler. Şantiye listesinin tamamı değil,
 * sözleşmeye yazılan dört alan çekiliyor: 167 kayıtlık listede gereksiz veri
 * indirilmesin (ana ekran yavaşlığı ölçümünün dersi: sorgu sayısı değil, boyut).
 */
export type SozlesmeSantiye = {
  id: string; is_adi: string;
  ihale_kayit_no: string | null; sozlesme_tarihi: string | null; idare_adi: string | null;
  /**
   * İşin kaydında idare yazmıyorsa, AYNI İHALE KAYIT NUMARALI ihale kaydından
   * (Sınır Değer Hesabı) okunan idare adı. Tahmin değil, İKN birebir eşleşmesi.
   * Boş kalabilir: o İKN ile hesap yapılmamışsa ya da kullanıcının "ihale"
   * modülünü görme yetkisi yoksa (RLS) satır gelmez.
   */
  idare_ihaleden: string | null;
};

/**
 * Sözleşme açılabilecek İŞLER — yalnız SÜREN işler.
 *
 * `durum` kolonu tek başına yetmiyor: defterdeki işlerin hepsi 'aktif' kalmış.
 * Panelin her yerindeki ölçü kullanılıyor (bkz. getCalisilmayanDonemliSantiyeler):
 * geçici/kesin kabul, tasfiye ya da devir tarihi girilmişse iş BİTMİŞTİR —
 * biten işe yeni taşeron sözleşmesi yapılmaz.
 */
export async function getSozlesmeSantiyeleri(): Promise<SozlesmeSantiye[]> {
  const { data, error } = await sb()
    .from("santiyeler")
    .select("id, is_adi, ihale_kayit_no, sozlesme_tarihi, idare_adi, gecici_kabul_tarihi, kesin_kabul_tarihi, tasfiye_tarihi, devir_tarihi")
    .eq("durum", "aktif")
    .is("gecici_kabul_tarihi", null)
    .is("kesin_kabul_tarihi", null)
    .is("tasfiye_tarihi", null)
    .is("devir_tarihi", null)
    .order("is_adi", { ascending: true });
  if (error) throw error;
  const isler = (data ?? []).map((x) => ({ ...x, idare_ihaleden: null })) as SozlesmeSantiye[];

  // İDARE ADI — işin kaydında yoksa ihale kaydından. İş defterine idare
  // neredeyse hiç girilmiyor; aynı İKN ile yapılmış sınır değer hesabında ise
  // idare adı duruyor. Eşleşme İKN üzerinden BİREBİR: benzerlikle tahmin yok.
  const eksikIkn = [...new Set(
    isler.filter((x) => !(x.idare_adi ?? "").trim())
      .map((x) => (x.ihale_kayit_no ?? "").trim()).filter(Boolean),
  )];
  if (eksikIkn.length) {
    const { data: ihaleler, error: ihaleHata } = await sb()
      .from("ihale").select("ihale_kayit_no, idare_adi").in("ihale_kayit_no", eksikIkn);
    // Yetki yoksa RLS boş döndürür, hata vermez; gerçek hata olursa sessiz
    // geçilmiyor — iş listesi yine dönüyor ama idare boş kalacağı için
    // kullanıcı formdaki "idare yok" uyarısını görüyor.
    if (ihaleHata) console.warn("İdare adı ihale kaydından okunamadı:", ihaleHata.message);
    const harita = new Map<string, string>();
    for (const r of (ihaleler ?? []) as { ihale_kayit_no: string | null; idare_adi: string | null }[]) {
      const ikn = (r.ihale_kayit_no ?? "").trim();
      const ad = (r.idare_adi ?? "").trim();
      if (ikn && ad && !harita.has(ikn)) harita.set(ikn, ad);
    }
    for (const x of isler) {
      if ((x.idare_adi ?? "").trim()) continue;
      x.idare_ihaleden = harita.get((x.ihale_kayit_no ?? "").trim()) ?? null;
    }
  }
  return isler;
}

/**
 * İDARE adını ŞANTİYE kaydına yazar — bir kez girilsin, aynı işin sonraki
 * taşeron sözleşmelerinde kendiliğinden gelsin (firmalar.vergi_dairesi deseni).
 * updateSantiye() kullanılmıyor: o, bildirim diff'i için önce eski satırı okuyup
 * şantiye formunun tüm alanlarını bekliyor; burada tek sütun yazılıyor.
 */
export async function santiyeIdareKaydet(santiyeId: string, idare: string): Promise<void> {
  const { error } = await sb().from("santiyeler")
    .update({ idare_adi: idare, updated_at: new Date().toISOString() })
    .eq("id", santiyeId);
  if (error) throw error;
}

export async function createSozlesme(row: Partial<Sozlesme>): Promise<Sozlesme> {
  const { data, error } = await sb().from("sozlesmeler").insert(row).select().single();
  if (error) throw error;
  return data as Sozlesme;
}

export async function updateSozlesme(id: string, patch: Partial<Sozlesme>): Promise<void> {
  const { error } = await sb().from("sozlesmeler")
    .update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
}

/**
 * SİLME YUMUŞAK. İmzalanmış bir sözleşmenin kaydı geri getirilemeyecek şekilde
 * kaybolmasın; kim, niye sildi yazılı kalsın (banka yazışmalarındaki desenin aynısı).
 */
export async function softDeleteSozlesme(
  id: string, neden: string, silenAd: string | null,
): Promise<void> {
  const { error } = await sb().from("sozlesmeler").update({
    silindi: true,
    silme_nedeni: neden,
    silen_ad: silenAd,
    silinme_tarihi: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }).eq("id", id);
  if (error) throw error;
}

/**
 * Firma başına SIRADAKİ sözleşme numarası.
 *
 * Numara elle girilmiyor: "<kısa ad>-<sıra>" (ör. KAT-3). Sıra, o firmanın en
 * büyük sira_no'su + 1. Boşluk doldurulmaz — silinen bir sözleşmenin numarası
 * yeniden kullanılırsa iki ayrı belge aynı numarayı taşır.
 *
 * YARIŞ DURUMU: iki kişi aynı anda açarsa ikisi de aynı sırayı görebilir.
 * Tabloda (firma_id, sira_no) tekil indeksi var; ikinci kayıt hata verir ve
 * kullanıcı uyarılır — sessizce aynı numarayı ALMAZ.
 */
export async function siradakiSira(firmaId: string): Promise<number> {
  const { data, error } = await sb()
    .from("sozlesmeler").select("sira_no")
    .eq("firma_id", firmaId).not("sira_no", "is", null)
    .order("sira_no", { ascending: false }).limit(1);
  if (error) throw error;
  return ((data?.[0]?.sira_no as number | undefined) ?? 0) + 1;
}

/** Numaranın basılan hâli: "KAT-3". Kısa ad yoksa firma adının ilk kelimesi. */
export function sozlesmeNoYaz(kisaAd: string | null | undefined, firmaAdi: string | null | undefined, sira: number): string {
  const on = (kisaAd?.trim() || firmaAdi?.trim().split(/\s+/)[0] || "SOZ").toLocaleUpperCase("tr");
  return `${on}-${sira}`;
}

// ——— KARŞI TARAF DEFTERİ (kiraya veren / alt yüklenici firmaları) ———

export async function getSozlesmeTaraflar(): Promise<SozlesmeTaraf[]> {
  const { data, error } = await sb()
    .from("sozlesme_taraflar").select("*").eq("aktif", true)
    .order("unvan", { ascending: true });
  if (error) throw error;
  return (data ?? []) as SozlesmeTaraf[];
}

export async function createSozlesmeTaraf(row: Partial<SozlesmeTaraf>): Promise<SozlesmeTaraf> {
  const { data, error } = await sb().from("sozlesme_taraflar").insert(row).select().single();
  if (error) throw error;
  return data as SozlesmeTaraf;
}

export async function updateSozlesmeTaraf(id: string, patch: Partial<SozlesmeTaraf>): Promise<void> {
  const { error } = await sb().from("sozlesme_taraflar")
    .update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
}

/**
 * Hata metnini OKUNUR hâle getirir.
 *
 * `e instanceof Error ? e.message : "bilinmeyen hata"` kalıbı burada YETMİYOR:
 * supabase-js'in döndürdüğü PostgrestError düz bir nesne, Error örneği değil.
 * O yüzden gerçek sebep ("insert or update on table ... violates foreign key
 * constraint") yutulup ekrana "bilinmeyen hata" yazılıyordu — kullanıcı
 * kaydedemiyor ama niye kaydedemediğini göremiyordu (AGENTS.md: sessiz hata yok).
 */
export function hataMetni(e: unknown): string {
  if (typeof e === "string" && e.trim()) return e;
  if (e && typeof e === "object") {
    const o = e as { message?: unknown; details?: unknown; hint?: unknown; code?: unknown };
    const parcalar = [o.message, o.details, o.hint]
      .filter((x): x is string => typeof x === "string" && x.trim().length > 0);
    if (parcalar.length) {
      const kod = typeof o.code === "string" && o.code ? ` (${o.code})` : "";
      return `${parcalar.join(" — ")}${kod}`;
    }
  }
  return "bilinmeyen hata";
}
