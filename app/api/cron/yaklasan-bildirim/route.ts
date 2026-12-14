// Günlük yaklaşan sigorta/muayene + araç bakımı bildirimleri
// Vercel Cron Jobs ile otomatik tetiklenir (vercel.json'da tanımlı)
import { NextResponse } from "next/server";
import { gorevAnahtariGecerli, yetkisiz } from "@/lib/api/guvenlik";
import { createClient } from "@supabase/supabase-js";
import { sendPushToYoneticiler } from "@/lib/push";
import { tahminiGostergeler, type TahminiGosterge } from "@/lib/arac/tahmini-gosterge";
import { ertelemeAktif, bugunTR } from "@/lib/arac/bakim-erteleme";

export async function GET(request: Request) {
  // Kapı AÇIK KALMAZ: eskiden "if (cronSecret && ...)" yazıyordu, yani CRON_SECRET ortamda
  // yoksa kontrol tamamen atlanıyor ve rota HERKESE AÇIK kalıyordu. Ortak kapı
  // (gorevAnahtariGecerli) anahtar tanımsızsa geçirmez; anahtar x-gorev-anahtari başlığı,
  // Bearer ya da ?anahtar= ile gelebilir.
  if (!gorevAnahtariGecerli(request)) return yetkisiz("Görev anahtarı geçersiz");

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );

  const bugunMs = new Date().setHours(0, 0, 0, 0);
  const bugunStr = bugunTR();   // erteleme suresi gun bazinda, TR saatiyle

  // Tanımlamalar'dan "sigorta yaklaşır gün" eşiğini oku (varsayılan 30)
  let yaklasirGun = 30;
  try {
    const { data: tanim } = await supabase
      .from("tanimlamalar")
      .select("deger")
      .eq("kategori", "sigorta_yaklasir_gun")
      .eq("aktif", true)
      .limit(1)
      .maybeSingle();
    if (tanim?.deger) {
      const n = parseInt(String(tanim.deger), 10);
      if (!Number.isNaN(n) && n > 0) yaklasirGun = n;
    }
  } catch { /* sessiz, varsayılan 30 ile devam */ }

  // Kasko için AYRI eşik (boşsa trafik değerine düşer).
  let kaskoYaklasirGun = yaklasirGun;
  try {
    const { data: kt } = await supabase
      .from("tanimlamalar").select("deger")
      .eq("kategori", "kasko_yaklasir_gun").eq("aktif", true).limit(1).maybeSingle();
    if (kt?.deger) {
      const n = parseInt(String(kt.deger), 10);
      if (!Number.isNaN(n) && n > 0) kaskoYaklasirGun = n;
    }
  } catch { /* sessiz, trafik eşiğiyle devam */ }

  // Muayene için AYRI eşik (boşsa trafik değerine düşer). 28.11.2026'ya kadar muayene
  // trafik eşiğini kullanıyordu, Tanımlamalar'a ayrı gün girmek işe yaramıyordu.
  let muayeneYaklasirGun = yaklasirGun;
  try {
    const { data: mt } = await supabase
      .from("tanimlamalar").select("deger")
      .eq("kategori", "muayene_yaklasir_gun").eq("aktif", true).limit(1).maybeSingle();
    if (mt?.deger) {
      const n = parseInt(String(mt.deger), 10);
      if (!Number.isNaN(n) && n > 0) muayeneYaklasirGun = n;
    }
  } catch { /* sessiz, trafik eşiğiyle devam */ }

  // ========== YAKLAŞAN SİGORTA/MUAYENE ==========
  // Araçların trafik/kasko/muayene/taşıt kartı bitiş tarihleri + poliçe bitişleri
  const { data: araclar } = await supabase
    .from("araclar")
    .select("id, plaka, marka, model, tip, durum, muayene_bitis, tasit_karti_bitis, trafik_sigorta_bitis, kasko_bitis")
    .eq("tip", "ozmal")
    .neq("durum", "trafikten_cekildi");

  const { data: policeler } = await supabase
    .from("arac_police")
    .select("arac_id, police_tipi, bitis_tarihi");

  const policeMap = new Map<string, { kasko?: string; trafik?: string }>();
  for (const p of policeler ?? []) {
    if (!p.arac_id || !p.bitis_tarihi) continue;
    const e = policeMap.get(p.arac_id) ?? {};
    if (p.police_tipi === "kasko" && (!e.kasko || p.bitis_tarihi > e.kasko)) e.kasko = p.bitis_tarihi;
    if (p.police_tipi === "trafik" && (!e.trafik || p.bitis_tarihi > e.trafik)) e.trafik = p.bitis_tarihi;
    policeMap.set(p.arac_id, e);
  }

  type Yaklasan = { plaka: string; tip: string; tarih: string; kalanGun: number };
  const yaklasanlar: Yaklasan[] = [];

  for (const a of araclar ?? []) {
    const pc = policeMap.get(a.id);
    const kontroller: [string, string | null][] = [
      ["Trafik Sigorta", pc?.trafik || null],
      ["Kasko", pc?.kasko || null],
      ["Muayene", a.muayene_bitis],
      ["Taşıt Kartı", a.tasit_karti_bitis],
    ];
    for (const [tip, tarih] of kontroller) {
      if (!tarih) continue;
      const kalan = Math.ceil((new Date(tarih + "T00:00:00").getTime() - bugunMs) / 86400000);
      // Tanımlamalardan gelen yaklaşır gün eşiği (kasko ayrı) — geçenleri (-7 gün) de dahil et
      const esik = tip === "Kasko" ? kaskoYaklasirGun : tip === "Muayene" ? muayeneYaklasirGun : yaklasirGun;
      if (kalan <= esik && kalan >= -7) {
        yaklasanlar.push({ plaka: a.plaka, tip, tarih, kalanGun: kalan });
      }
    }
  }

  // ========== YAKLAŞAN ARAÇ BAKIMLARI ==========
  const { data: bakimlar } = await supabase
    .from("arac_bakim")
    .select("arac_id, tip, bakim_tarihi, created_at, sonraki_bakim_km, sonraki_bakim_tarihi, erteleme_bitis, erteleme_gosterge, araclar(plaka, marka, model, guncel_gosterge, sayac_tipi)")
    .eq("tip", "bakim")
    // SIRA ŞART: "son bakım" ekranlarla AYNI kayıt olmalı. Aynı güne iki bakım
    // girilebiliyor (34-00-24-7675'te 13.07.2026'ya iki kayıt var, aralarında 2 dakika).
    // Sırasız gelen listede tarih eşitliğinde hangisinin kazandığı rastgeleydi: ekran
    // yeni girilen kaydı, bildirim eskisini okuyabiliyordu — ertelenmiş bir makineye
    // bildirim gitmesi ya da ertelenmemişe gitmemesi demek. Ekranla aynı ölçü:
    // tarih, eşitse kaydın girilme anı (lib/supabase/queries/arac-bakim).
    .order("bakim_tarihi", { ascending: false })
    .order("created_at", { ascending: false });

  type AracMini = { plaka: string; marka: string | null; model: string | null; guncel_gosterge: number | null; sayac_tipi: "km" | "saat" | null };
  type BakimRow = {
    arac_id: string;
    tip: string;
    bakim_tarihi: string;
    created_at: string;
    sonraki_bakim_km: number | null;
    sonraki_bakim_tarihi: string | null;
    erteleme_bitis: string | null;
    erteleme_gosterge: number | null;
    araclar: AracMini | AracMini[] | null;
  };
  // Liste sıralı geldiği için her aracın İLK görüleni son bakımıdır (en yeni tarih,
  // eşitse en son girilen). Karşılaştırma yapılsaydı tarih eşitliğinde ilk kayıt kalırdı.
  const sonBakim = new Map<string, BakimRow>();
  for (const b of (bakimlar ?? []) as BakimRow[]) {
    if (!sonBakim.has(b.arac_id)) sonBakim.set(b.arac_id, b);
  }

  // GÖSTERGE: elle girilen değer donmuş olabilir (yakıt almayan araçta aylarca). Araç
  // Listesi'ndeki sütunla AYNI hesap kullanılır, yoksa ekranda "500 km kaldı" yazarken
  // bildirim hiç gitmiyordu. Hesap yapılamazsa eski davranış sürer (kart değeri).
  let tahminler: Record<string, TahminiGosterge> = {};
  try {
    tahminler = await tahminiGostergeler(supabase);
  } catch (e) {
    console.error("[yaklasan-bildirim] tahmini gösterge hesaplanamadı, kart değerleri kullanılacak:", e);
  }

  const yaklasanBakimlar: { plaka: string; sebep: string }[] = [];
  for (const b of sonBakim.values()) {
    const arac = Array.isArray(b.araclar) ? b.araclar[0] : b.araclar;
    if (!arac) continue;
    // ilerleme=false kayıt yalnız TABANI taşır (son gerçek okuma); hesaba girmez.
    const kayit = tahminler[b.arac_id];
    const tahmin = kayit?.ilerleme ? kayit : undefined;
    const guncelKm = tahmin ? tahmin.tahmini : arac.guncel_gosterge;
    let kmFark: number | undefined;
    let kalanGun: number | undefined;
    if (b.sonraki_bakim_km != null && guncelKm != null) kmFark = b.sonraki_bakim_km - guncelKm;
    if (b.sonraki_bakim_tarihi) {
      kalanGun = Math.ceil((new Date(b.sonraki_bakim_tarihi + "T00:00:00").getTime() - bugunMs) / 86400000);
    }
    // İş makinesi (sayac_tipi="saat") → birim "sa", yaklaşır eşik 50; normal araç → "km", 500.
    const saatMi = arac.sayac_tipi === "saat";
    // ERTELENMİŞ BAKIM BİLDİRİLMEZ: sezon dışı parka çekilen makine için hatırlatma sezon
    // başına taşındı. Süre dolunca ya da araç yeniden çalışmaya başlayınca kendiliğinden
    // geri gelir (lib/arac/bakim-erteleme) — ekranda satır yine kırmızı durur.
    if (ertelemeAktif(b, { saatMi, gosterge: guncelKm, bugun: bugunStr })) continue;
    const birim = saatMi ? "sa" : "km";
    const sayacEsik = saatMi ? 50 : 500;
    const kmYaklasti = kmFark != null && kmFark <= sayacEsik;
    const tarihYaklasti = kalanGun != null && kalanGun <= 30;
    if (kmYaklasti || tarihYaklasti) {
      const sebepler: string[] = [];
      if (kmFark != null && kmFark <= sayacEsik) {
        // Gösterge Arvento ile yürütülmüşse bunu YAZ: "geçti" uyarısı sayaçtan okunan değere
        // değil takipten gelen mesafeye dayanıyorsa kullanıcı önce göstergeyi kontrol etsin,
        // boşuna servise yollamasın. Ekranla aynı sözcük kullanılır (Arvento rozeti).
        const ek = tahmin ? " (Arvento)" : "";
        sebepler.push(kmFark < 0
          ? `${Math.abs(kmFark).toLocaleString("tr-TR")} ${birim} geçti${ek}`
          : `${kmFark.toLocaleString("tr-TR")} ${birim} kaldı${ek}`);
      }
      if (kalanGun != null && kalanGun <= 30) {
        sebepler.push(kalanGun < 0 ? `${Math.abs(kalanGun)} gün geçti` : `${kalanGun} gün kaldı`);
      }
      yaklasanBakimlar.push({ plaka: arac.plaka, sebep: sebepler.join(" · ") });
    }
  }

  // ========== BİLDİRİMLERİ GÖNDER ==========
  let toplamGonderilen = 0;

  if (yaklasanlar.length > 0) {
    const ilkUc = yaklasanlar.slice(0, 3).map((y) => `${y.plaka} ${y.tip}`).join(", ");
    const sent = await sendPushToYoneticiler({
      title: `📋 Yaklaşan Sigorta & Muayene (${yaklasanlar.length} adet)`,
      body: yaklasanlar.length <= 3 ? ilkUc : `${ilkUc} ve ${yaklasanlar.length - 3} adet daha`,
      url: "/dashboard",
      tag: "yaklasan-sigorta",
    });
    toplamGonderilen += sent;
  }

  if (yaklasanBakimlar.length > 0) {
    const ilkUc = yaklasanBakimlar.slice(0, 3).map((y) => `${y.plaka} (${y.sebep})`).join(", ");
    const sent = await sendPushToYoneticiler({
      title: `🛠️ Yaklaşan Araç Bakımları (${yaklasanBakimlar.length} adet)`,
      body: yaklasanBakimlar.length <= 3 ? ilkUc : `${ilkUc} ve ${yaklasanBakimlar.length - 3} adet daha`,
      url: "/dashboard/arac-bakim",
      tag: "yaklasan-bakim",
    });
    toplamGonderilen += sent;
  }

  return NextResponse.json({
    success: true,
    yaklasanSigorta: yaklasanlar.length,
    yaklasanBakim: yaklasanBakimlar.length,
    bildirimGonderilen: toplamGonderilen,
  });
}
