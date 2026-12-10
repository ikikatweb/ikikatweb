// YEDEK LASTİK STOĞU — Ayarlar > Araç Lastikleri ekranının alt bölümü.
// Tablo gerekçesi: sql/lastik_stok.sql.
import { createClient } from "@/lib/supabase/client";
import type { LastikStok, LastikStokInsert } from "@/lib/supabase/types";

function sb() { return createClient(); }

/**
 * Liste — ölçüye göre, aynı ölçüde en yeni alım üstte.
 * SIRALAMA ŞART: PostgREST sayfalamasında order yoksa satırlar sayfalar
 * arasında tekrarlayıp eksilebiliyor.
 */
export async function getLastikStok(): Promise<LastikStok[]> {
  const { data, error } = await sb()
    .from("lastik_stok").select("*")
    .order("olcu", { ascending: true })
    .order("alinma_tarihi", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as LastikStok[];
}

export async function createLastikStok(kayit: LastikStokInsert): Promise<LastikStok> {
  // ekleyen_by / ekleyen_ad GÖNDERİLMEZ: damgayı veritabanı vuruyor.
  const { data, error } = await sb().from("lastik_stok").insert(kayit).select().single();
  if (error) throw error;
  return data as unknown as LastikStok;
}

export async function updateLastikStok(
  id: string, yama: Partial<LastikStokInsert>,
): Promise<LastikStok> {
  const { data, error } = await sb()
    .from("lastik_stok").update(yama).eq("id", id).select().single();
  if (error) throw error;
  return data as unknown as LastikStok;
}

export async function deleteLastikStok(id: string): Promise<void> {
  const { error } = await sb().from("lastik_stok").delete().eq("id", id);
  if (error) throw error;
}
