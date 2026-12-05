// HERKESE AÇIK ANA SAYFA (app/page.tsx) İÇİN SÜRELİ SUPABASE İSTEMCİSİ.
//
// NEDEN: app/page.tsx `revalidate = 10` ile sunucuda render ediliyor ve bu render
// DERLEME sırasında da bir kez çalışıyor (Next sayfanın dinamik olup olmadığını
// deneyerek buluyor). Supabase o anda tıkalıysa istek ne cevap veriyor ne hata:
// asılı kalıyor. Next bir sayfayı 60 saniyeden uzun süre derleyemezse 3 kez deneyip
// vazgeçiyor → "Failed to build /page: /" ve BÜTÜN DAĞITIM ÇÖKÜYOR.
//
// 05.12.2026'da üretim dağıtımı tam bu yüzden 4 dk 25 sn sonra hata verdi; aynı anda
// Supabase panelinde PostgREST ve Auth "Unhealthy" görünüyordu.
//
// ÇÖZÜM: açık sayfanın sorguları süreli. Süre dolarsa sorgu HATA döner, sayfa
// app/page.tsx'teki yedek proje listesine düşer ve site yayınlanır. Tanıtım sayfası
// için bu doğru davranış: veritabanı tökezledi diye şirketin sitesi yayından kalkmaz.
//
// DİKKAT: bu istemci YALNIZ herkese açık, yedeği olan okumalar içindir. Panelin
// (/dashboard) sorguları buraya bağlanmaz — orada eksik veri sessizce "yok" demektir.
import { createClient as supabaseCreateClient } from "@supabase/supabase-js";

/** Normal sorgu 150 ms. Bu sınır yalnız gerçekten asılı kalan isteğe dokunur. */
export const ACIK_SAYFA_ZAMAN_ASIMI_MS = 10_000;

function sureliFetch(girdi: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (init?.signal) return fetch(girdi, init);
  const kontrolcu = new AbortController();
  const sayac = setTimeout(() => kontrolcu.abort(), ACIK_SAYFA_ZAMAN_ASIMI_MS);
  return fetch(girdi, { ...init, signal: kontrolcu.signal }).finally(() => clearTimeout(sayac));
}

/** service-role istemci + zaman aşımı. Ortam değişkeni yoksa null döner. */
export function acikSayfaIstemcisi() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return supabaseCreateClient(url, key, { global: { fetch: sureliFetch } });
}
