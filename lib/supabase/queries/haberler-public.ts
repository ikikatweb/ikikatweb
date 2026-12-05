// SUNUCU TARAFI (service-role) — herkese açık ana sayfa için yayındaki haberleri çeker.
import { acikSayfaIstemcisi } from "@/lib/supabase/acik-sayfa-client";
import type { Haber } from "@/lib/supabase/types";

export async function getHaberlerPublic(limit = 50): Promise<Haber[]> {
  const sb = acikSayfaIstemcisi();
  if (!sb) {
    console.error("Ana sayfa haberleri: Supabase ortam degiskenleri yok, haber bolumu gizlenecek.");
    return [];
  }
  try {
    const { data, error } = await sb
      .from("haberler")
      .select("id, baslik, ozet, icerik, gorsel_url, yayinda, created_at, created_by")
      .eq("yayinda", true)
      .order("created_at", { ascending: false })
      .limit(limit);
    // Zaman asimi/ag hatasi supabase-js tarafindan FIRLATILMAZ, error alaninda doner.
    if (error || !data) {
      console.error("Ana sayfa haberleri okunamadi, haber bolumu gizlenecek:", error);
      return [];
    }
    return data as Haber[];
  } catch (e) {
    console.error("Ana sayfa haberleri okunamadi, haber bolumu gizlenecek:", e);
    return [];
  }
}
