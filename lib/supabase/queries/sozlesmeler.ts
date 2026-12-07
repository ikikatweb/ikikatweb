// SÖZLEŞMELER — Büro Yönetimi > Sözleşme. Tablo gerekçesi: sql/sozlesmeler.sql.
import { createClient } from "@/lib/supabase/client";
import type { Sozlesme, SozlesmeWithRelations } from "@/lib/supabase/types";

function sb() { return createClient(); }

const SECIM = `
  *,
  firma:firmalar ( id, firma_adi, kisa_adi, vergi_no, adres, antet_url, kase_url ),
  santiye:santiyeler ( id, is_adi )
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
