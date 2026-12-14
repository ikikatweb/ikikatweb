// ANA EKRAN YAPILACAKLAR AKIŞI — "yeni / gördüm / sonra bak" işaretlerinin sunucu tarafı.
//
// NİYE SUNUCUDA: bkz. sql/ana_ekran_akis_isaret.sql. Kısaca: tarayıcıya yazılan
// "gördüm" kaydı bilgisayarda kapatılan uyarıyı telefonda geri getiriyordu.
//
// YAZMA SERVICE ROLE İLE: kullanıcı yalnız kendi satırlarını OKUYABİLİYOR (RLS),
// yazma buradan geçiyor ve kullanıcı oturumdan çözülüyor — kimse başkasının
// listesini işaretleyemesin.
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { oturum, yetkisiz } from "@/lib/api/guvenlik";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export type AkisIsaret = {
  ilkGorulme: string;
  gorulenAt: string | null;
  sonraAt: string | null;
  imza: string | null;
};

function servis() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
}

/** Kullanıcının kendi işaret deposu: { anahtar: işaret }. */
export async function GET() {
  const k = await oturum();
  if (!k) return yetkisiz();
  const { data, error } = await servis()
    .from("ana_ekran_akis_isaret")
    .select("anahtar, ilk_gorulme, gorulen_at, sonra_at, imza")
    .eq("kullanici_id", k.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const depo: Record<string, AkisIsaret> = {};
  for (const r of data ?? []) {
    depo[r.anahtar as string] = {
      ilkGorulme: r.ilk_gorulme as string,
      gorulenAt: (r.gorulen_at as string | null) ?? null,
      sonraAt: (r.sonra_at as string | null) ?? null,
      imza: (r.imza as string | null) ?? null,
    };
  }
  return NextResponse.json({ depo });
}

/**
 * İki iş, ikisi de aynı istekte gelebilir:
 *   { tanit:   [{anahtar, imza}] }                  → satır YOKSA açar (ilk görülme damgası).
 *                                                     Varsa dokunmaz: "yeni" rozeti bir kez çıkar.
 *   { isaret:  [{anahtar, imza, gorulen, sonra}] }   → "gördüm" / "sonra bak" yazar.
 *                                                     gorulen=false ve sonra=null geri alır.
 *
 * imza her iki işte de yazılır: iş değişince eski işaret kendiliğinden düşsün
 * (karşılaştırmayı arayüz yapar, bkz. lib/dashboard/akis.ts).
 */
export async function POST(request: Request) {
  const k = await oturum();
  if (!k) return yetkisiz();

  let govde: {
    tanit?: { anahtar: string; imza?: string | null }[];
    isaret?: { anahtar: string; imza?: string | null; gorulen?: boolean; sonra?: string | null }[];
  } = {};
  try { govde = await request.json(); } catch { /* gövdesiz istek = yapacak iş yok */ }
  const sb = servis();
  const simdi = new Date().toISOString();

  if (govde.tanit?.length) {
    // ignoreDuplicates: ilk görülme damgası BİR KEZ yazılır. Upsert olsaydı her
    // sayfa açılışında tazelenir ve "yeni" rozeti hiç eskimezdi.
    const { error } = await sb.from("ana_ekran_akis_isaret")
      .upsert(
        govde.tanit.map((t) => ({
          kullanici_id: k.id, anahtar: t.anahtar, imza: t.imza ?? null,
          ilk_gorulme: simdi, guncelleme: simdi,
        })),
        { onConflict: "kullanici_id,anahtar", ignoreDuplicates: true },
      );
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (govde.isaret?.length) {
    const { error } = await sb.from("ana_ekran_akis_isaret")
      .upsert(
        govde.isaret.map((i) => ({
          kullanici_id: k.id, anahtar: i.anahtar, imza: i.imza ?? null,
          gorulen_at: i.gorulen ? simdi : null,
          sonra_at: i.sonra ?? null,
          // ilk_gorulme BİLEREK GÖNDERİLMİYOR: satır yoksa kolonun kendi varsayılanı
          // (now()) yazar, varsa upsert'in SET listesine girmediği için olduğu gibi
          // kalır. Gönderseydik her "gördüm" ilk görülme damgasını bugüne çekerdi.
          guncelleme: simdi,
        })),
        { onConflict: "kullanici_id,anahtar" },
      );
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
