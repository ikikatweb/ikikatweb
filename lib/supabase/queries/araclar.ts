// Araç CRUD sorguları - Supabase üzerinden araç işlemleri
import { createClient } from "@/lib/supabase/client";
import { istegiUnut } from "@/lib/supabase/istek-paylas";
import type { AracInsert, AracUpdate } from "@/lib/supabase/types";
import { yerelTarih } from "@/lib/utils/tarih";

function getSupabase() {
  return createClient();
}

// Plaka / şase no / motor no tekilliğini kontrol et.
// haricAracId verilirse (düzenleme modunda) o araç hariç tutulur.
// Çakışma varsa açıklayıcı bir Error fırlatır.
// Plaka/şase/motor normalize — küçük büyük harf, boşluk ve tire farkından
// bağımsız karşılaştırma için. "60 ADR 790" == "60adr790" == "60-ADR-790".
function aracAlanNormalize(s: string | null | undefined): string {
  if (!s) return "";
  return s
    .replace(/[İIıi]/g, "i")
    .replace(/[şŞ]/g, "s")
    .replace(/[ğĞ]/g, "g")
    .replace(/[üÜ]/g, "u")
    .replace(/[öÖ]/g, "o")
    .replace(/[çÇ]/g, "c")
    .toLowerCase()
    .replace(/[\s\-_]+/g, "");
}

async function checkAracTekillik(
  fields: { plaka?: string | null; sase_no?: string | null; motor_no?: string | null },
  haricAracId?: string
) {
  const supabase = getSupabase();
  const checks: { alan: "plaka" | "sase_no" | "motor_no"; label: string; deger: string }[] = [];
  if (fields.plaka && fields.plaka.trim()) {
    checks.push({ alan: "plaka", label: "Plaka", deger: fields.plaka.trim() });
  }
  if (fields.sase_no && fields.sase_no.trim()) {
    checks.push({ alan: "sase_no", label: "Şase No", deger: fields.sase_no.trim() });
  }
  if (fields.motor_no && fields.motor_no.trim()) {
    checks.push({ alan: "motor_no", label: "Motor No", deger: fields.motor_no.trim() });
  }

  if (checks.length === 0) return;

  // Tüm araçların kontrol edilen alanlarını çek — case/boşluk/tire farkına bakmadan
  // istemci tarafında karşılaştır. (PostgreSQL'de tek sorguyla "normalize edilmiş eşit"
  // demek karmaşık; veri seti küçük olduğu için bu daha güvenilir.)
  let query = supabase.from("araclar").select("id, plaka, sase_no, motor_no");
  if (haricAracId) query = query.neq("id", haricAracId);
  const { data, error } = await query;
  if (error) throw error;
  const mevcutAraclar = (data ?? []) as Array<{ id: string; plaka: string | null; sase_no: string | null; motor_no: string | null }>;

  for (const c of checks) {
    const yeniNorm = aracAlanNormalize(c.deger);
    if (!yeniNorm) continue;
    const eslesen = mevcutAraclar.find((a) => aracAlanNormalize(a[c.alan]) === yeniNorm);
    if (eslesen) {
      throw new Error(
        `Bu ${c.label} ("${c.deger}") zaten "${eslesen.plaka}" plakalı araçta kayıtlı. Aynı ${c.label} iki farklı araçta olamaz.`,
      );
    }
  }
}

export async function getAraclar() {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("araclar")
    .select("*, firmalar!left(firma_adi, renk, sira_no), santiyeler!left(is_adi, il)")
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data;
}

/**
 * KASA DEFTERİ İÇİN DAR ARAÇ LİSTESİ — bakım gideri girilirken araç seçtirmek için.
 * getAraclar() `*` ile firma ve şantiye birleşimlerini de çekiyor; kasa ekranında
 * plakadan başka bir şey gerekmiyor, o yük boşuna inmesin.
 * Yalnız öz mal: bakım / tamirat kaydı kiralık araçta açılmıyor.
 */
export async function getOzMalAraclarKisa() {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("araclar")
    .select("id, plaka, marka, model, cinsi, durum, sayac_tipi, guncel_gosterge")
    .eq("tip", "ozmal")
    .order("plaka", { ascending: true });
  if (error) throw error;
  return (data ?? []) as {
    id: string; plaka: string; marka: string | null; model: string | null;
    cinsi: string | null; durum: string | null;
    sayac_tipi: "km" | "saat" | null; guncel_gosterge: number | null;
  }[];
}

export async function getAracById(id: string) {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("araclar")
    .select("*, firmalar!left(firma_adi), santiyeler!left(is_adi)")
    .eq("id", id)
    .single();

  if (error) throw error;
  return data;
}

export async function createArac(arac: AracInsert) {
  const supabase = getSupabase();
  await checkAracTekillik({
    plaka: arac.plaka,
    sase_no: arac.sase_no,
    motor_no: arac.motor_no,
  });
  // Şema kaymasına dayanıklı: DB'de bulunmayan kolonu hata mesajından tespit edip
  // payload'dan çıkararak tekrar dener (migration çalıştırılmamış kolonlar; örn.
  // depo_menzil, arac_degeri_updated_at). Böylece eksik kolon yüzünden kayıt kırılmaz.
  const payload = { ...arac };
  let res = await supabase.from("araclar").insert(payload).select().single();
  let guard = 0;
  while (res.error && guard++ < 10) {
    const eksik = String(res.error.message ?? "").match(/Could not find the '([^']+)' column/)?.[1];
    if (!eksik || !(eksik in payload)) break;
    delete (payload as Record<string, unknown>)[eksik];
    res = await supabase.from("araclar").insert(payload).select().single();
  }
  const { data, error } = res;
  if (error) throw error;

  try {
    const { bildirimGonder } = await import("@/lib/bildirim");
    bildirimGonder({
      baslik: `🚗 Yeni Araç`,
      govde: `${arac.plaka}${arac.marka ? " · " + arac.marka : ""}${arac.model ? " " + arac.model : ""}`,
      url: "/dashboard/yonetim/araclar",
      tag: "arac",
      kaynak_tip: "arac",
      kaynak_id: data.id,
    });
  } catch { /* sessiz */ }

  return data;
}

export async function updateArac(id: string, arac: AracUpdate) {
  istegiUnut("arvento");   // araç listesi/sekme ataması önbelleği düşsün
  const supabase = getSupabase();
  // Sadece gönderilen alanlar için kontrol yap
  await checkAracTekillik(
    {
      plaka: arac.plaka,
      sase_no: arac.sase_no,
      motor_no: arac.motor_no,
    },
    id
  );
  // Şema kaymasına dayanıklı: DB'de bulunmayan kolonu hata mesajından tespit edip
  // çıkararak tekrar dener (migration çalıştırılmamış kolonlar).
  // Bildirim diff'i için ESKİ değerleri güncellemeden ÖNCE al.
  const ARAC_DIFF_ALAN = ["plaka", "marka", "model", "durum", "muayene_bitis", "tasit_karti_bitis", "yili", "cinsi", "yakit_tipi", "sayac_tipi", "motor_no", "sase_no", "hgs_saglayici", "kiralama_firmasi", "kiralik_iletisim", "trafik_sigorta_bitis", "kasko_bitis", "son_muayene_tarihi"];
  let eskiArac: Record<string, unknown> = {};
  try {
    const { data: onceki } = await supabase.from("araclar").select(ARAC_DIFF_ALAN.join(",")).eq("id", id).maybeSingle();
    eskiArac = (onceki ?? {}) as unknown as Record<string, unknown>;
  } catch { /* sessiz */ }

  const payload = { ...arac, updated_at: new Date().toISOString() };
  let res = await supabase.from("araclar").update(payload).eq("id", id).select().single();
  let guard = 0;
  while (res.error && guard++ < 10) {
    const eksik = String(res.error.message ?? "").match(/Could not find the '([^']+)' column/)?.[1];
    if (!eksik || !(eksik in payload)) break;
    delete (payload as Record<string, unknown>)[eksik];
    res = await supabase.from("araclar").update(payload).eq("id", id).select().single();
  }
  const { data, error } = res;
  if (error) throw error;

  // Update bildirimi — KM güncellemesi spam olmasın, sadece anahtar alanlar değişince gönder
  try {
    const anahtarAlanlar = ["plaka", "marka", "model", "durum", "santiye_id", "firma_id", "muayene_bitis", "tasit_karti_bitis", "yili", "cinsi", "yakit_tipi", "sayac_tipi", "motor_no", "sase_no", "hgs_saglayici", "kiralama_firmasi", "kiralik_iletisim", "trafik_sigorta_bitis", "kasko_bitis", "son_muayene_tarihi"];
    const sadeceKmDegismis = Object.keys(arac).every((k) =>
      ["guncel_gosterge", "updated_at"].includes(k)
    );
    const anahtarDegismis = anahtarAlanlar.some((k) => k in arac);

    // ÖZEL DURUM: Sadece santiye_id değişmişse → araç atama/çıkarma bildirimi
    const arcKeys = Object.keys(arac).filter((k) => k !== "updated_at");
    const sadeceSantiyeDegismis = arcKeys.length === 1 && arcKeys[0] === "santiye_id";

    if (sadeceSantiyeDegismis) {
      const { bildirimGonder } = await import("@/lib/bildirim");
      const aracBilgi = `${data.plaka}${data.marka ? " · " + data.marka : ""}${data.model ? " " + data.model : ""}`;
      if (data.santiye_id) {
        const { data: santiye } = await supabase
          .from("santiyeler")
          .select("is_adi")
          .eq("id", data.santiye_id)
          .maybeSingle();
        const santiyeAd = santiye?.is_adi ? String(santiye.is_adi).slice(0, 60) : "—";
        bildirimGonder({
          baslik: `🚚 Araç Atandı — ${aracBilgi}`,
          govde: `${santiyeAd} şantiyesine atandı`,
          url: "/dashboard/yonetim/araclar",
          tag: "arac",
        });
      } else {
        bildirimGonder({
          baslik: `🚚 Araç Şantiyeden Çıkarıldı`,
          govde: aracBilgi,
          url: "/dashboard/yonetim/araclar",
          tag: "arac",
        });
      }
      return data;
    }

    if (!sadeceKmDegismis && anahtarDegismis) {
      const { bildirimGonder, formatTarih } = await import("@/lib/bildirim");
      // Alan etiketleri (santiye_id/firma_id hariç — onlar id/uuid; ayrı atama bildirimi zaten var).
      const ALAN_ETIKET: Record<string, string> = {
        plaka: "Plaka", marka: "Marka", model: "Model", yili: "Model Yılı", cinsi: "Cinsi", durum: "Durum",
        yakit_tipi: "Yakıt Tipi", sayac_tipi: "Sayaç Tipi", muayene_bitis: "Muayene Bitiş",
        tasit_karti_bitis: "Taşıt Kartı Bitiş", trafik_sigorta_bitis: "Trafik Sigorta Bitiş",
        kasko_bitis: "Kasko Bitiş", son_muayene_tarihi: "Son Muayene Tarihi", motor_no: "Motor No",
        sase_no: "Şase No", hgs_saglayici: "HGS Sağlayıcı", kiralama_firmasi: "Kiralama Firması",
        kiralik_iletisim: "Kiralık İletişim",
      };
      const TARIH = new Set(["muayene_bitis", "tasit_karti_bitis", "trafik_sigorta_bitis", "kasko_bitis", "son_muayene_tarihi"]);
      const fmt = (k: string, v: unknown): string => {
        if (v === null || v === undefined || v === "") return "—";
        if (TARIH.has(k)) return formatTarih(String(v));
        return String(v);
      };
      // GERÇEKTEN değişen alanlar → "Etiket: eski → yeni"
      const degisenler = ARAC_DIFF_ALAN.filter(
        (k) => k in arac && ALAN_ETIKET[k] && String(eskiArac[k] ?? "") !== String((arac as Record<string, unknown>)[k] ?? ""),
      );
      const aracBilgi = `${data.plaka}${data.marka ? " · " + data.marka : ""}${data.model ? " " + data.model : ""}`;
      const degisikMetin = degisenler.length > 0
        ? degisenler.map((k) => `${ALAN_ETIKET[k]}: ${fmt(k, eskiArac[k])} → ${fmt(k, (arac as Record<string, unknown>)[k])}`).join(" · ")
        : "Güncelleme yapıldı";
      bildirimGonder({
        baslik: `🚗 Araç Güncellendi — ${aracBilgi}`,
        govde: degisikMetin.slice(0, 250),
        url: "/dashboard/yonetim/araclar",
        tag: "arac",
      });
    }
  } catch { /* sessiz */ }

  return data;
}

export async function deleteArac(id: string) {
  const supabase = getSupabase();
  // İlişkili veri kontrolü
  const kontroller = [
    { tablo: "arac_yakit", alan: "arac_id", label: "yakıt kaydı" },
    { tablo: "arac_puantaj", alan: "arac_id", label: "puantaj kaydı" },
    { tablo: "arac_police", alan: "arac_id", label: "poliçe kaydı" },
    { tablo: "arac_kira_bedeli", alan: "arac_id", label: "kira bedeli kaydı" },
  ];
  for (const k of kontroller) {
    const { count, error: cErr } = await supabase
      .from(k.tablo)
      .select("id", { count: "exact", head: true })
      .eq(k.alan, id);
    if (cErr) continue;
    if (count && count > 0) {
      throw new Error(`Bu araca ait ${count} adet ${k.label} bulunuyor. Araç silinemez, sadece pasife alınabilir.`);
    }
  }
  const { error } = await supabase.from("araclar").delete().eq("id", id);
  if (error) throw error;
  // İlgili bildirimleri de temizle
  try {
    const { bildirimSilByKaynak } = await import("@/lib/bildirim");
    bildirimSilByKaynak("arac", id);
  } catch { /* sessiz */ }
}

export async function toggleAracDurum(id: string, durum: "aktif" | "pasif" | "trafikten_cekildi") {
  const supabase = getSupabase();
  const { error } = await supabase
    .from("araclar")
    .update({ durum, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw error;
}

/**
 * ARACIN PUANTAJDA GEÇTİĞİ ŞANTİYELER — araç kartında SALT OKUNUR gösterim için.
 *
 * Araç kartındaki tek "çalıştığı şantiye" kutusu gerçeği anlatmıyordu: atama
 * (araclar.santiye_id) tek şantiye tutuyor, oysa bir araç dönem dönem birkaç şantiyede
 * çalışıyor (60 AFA 401: Samsun Vezirköprü, Aydın Nazilli, Tokat Zile). Puantaj kaydı
 * aracın NEREDE ÇALIŞTIĞININ asıl kaydı; kart onu okur, yazmaz.
 *
 * Sıralama ŞART (PostgREST): sayfa sınırına takılırsa en yeni günler elde kalsın.
 */
export async function getAracPuantajSantiyeleri(
  aracId: string,
  gunGeri = 365,
): Promise<{ santiye_id: string; sonTarih: string; gun: number }[]> {
  if (!aracId) return [];
  const supabase = getSupabase();
  const esik = yerelTarih(new Date(Date.now() - gunGeri * 86400000));
  const { data, error } = await supabase
    .from("arac_puantaj")
    .select("santiye_id, tarih")
    .eq("arac_id", aracId)
    .gte("tarih", esik)
    .order("tarih", { ascending: false })
    .limit(2000);
  if (error) throw error;
  const harita = new Map<string, { santiye_id: string; sonTarih: string; gun: number }>();
  for (const r of (data ?? []) as { santiye_id: string | null; tarih: string }[]) {
    if (!r.santiye_id) continue;
    const v = harita.get(r.santiye_id);
    if (v) { v.gun += 1; if (r.tarih > v.sonTarih) v.sonTarih = r.tarih; }
    else harita.set(r.santiye_id, { santiye_id: r.santiye_id, sonTarih: r.tarih, gun: 1 });
  }
  return [...harita.values()].sort((x, y) => y.sonTarih.localeCompare(x.sonTarih));
}

// --- Araç Poliçe CRUD ---

export async function getAracPoliceler(aracId: string) {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("arac_police")
    .select("*")
    .eq("arac_id", aracId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function getTumPoliceler() {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("arac_police")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function insertAracPolice(police: {
  arac_id: string;
  police_tipi: "kasko" | "trafik";
  tutar: number | null;
  sigorta_firmasi: string | null;
  acente: string | null;
  islem_tarihi: string | null;
  baslangic_tarihi: string | null;
  bitis_tarihi: string | null;
  police_no: string | null;
  police_url: string | null;
  created_by: string | null;
}) {
  const supabase = getSupabase();

  // Aynı plakaya (arac_id) aynı tarih + aynı tutar + aynı poliçe no ile
  // aynı tipte (kasko/trafik) tekrar kayıt girilmesini engelle
  {
    let q = supabase
      .from("arac_police")
      .select("id")
      .eq("arac_id", police.arac_id)
      .eq("police_tipi", police.police_tipi)
      .limit(1);
    if (police.islem_tarihi !== null) q = q.eq("islem_tarihi", police.islem_tarihi);
    else q = q.is("islem_tarihi", null);
    if (police.tutar !== null) q = q.eq("tutar", police.tutar);
    else q = q.is("tutar", null);
    if (police.police_no !== null) q = q.eq("police_no", police.police_no);
    else q = q.is("police_no", null);
    const { data: mevcut, error: checkError } = await q;
    if (checkError) throw checkError;
    if (mevcut && mevcut.length > 0) {
      throw new Error(`Bu araç için aynı tarih (${police.islem_tarihi ?? "—"}), aynı tutar ve aynı poliçe no ile bir ${police.police_tipi === "kasko" ? "kasko" : "trafik"} kaydı zaten var.`);
    }
  }

  const { data, error } = await supabase
    .from("arac_police")
    .insert(police)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function updateAracPolice(id: string, updates: Partial<{
  police_tipi: "kasko" | "trafik";
  tutar: number | null;
  sigorta_firmasi: string | null;
  acente: string | null;
  islem_tarihi: string | null;
  baslangic_tarihi: string | null;
  bitis_tarihi: string | null;
  police_no: string | null;
  police_url: string | null;
}>) {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("arac_police")
    .update(updates)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteAracPolice(id: string) {
  const supabase = getSupabase();
  const { error } = await supabase.from("arac_police").delete().eq("id", id);
  if (error) throw error;
}

export async function uploadPolice(file: File, policeId: string): Promise<string> {
  const ext = file.name.split(".").pop() ?? "pdf";
  const filePath = `police/${policeId}/police.${ext}`;
  const formData = new FormData();
  formData.append("file", file);
  formData.append("bucket", "araclar");
  formData.append("path", filePath);
  const res = await fetch("/api/upload", { method: "POST", body: formData });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Dosya yüklenemedi");
  return data.url;
}

export async function uploadRuhsat(file: File, aracId: string) {
  const ext = file.name.split(".").pop();
  const filePath = `${aracId}/ruhsat.${ext}`;

  const formData = new FormData();
  formData.append("file", file);
  formData.append("bucket", "araclar");
  formData.append("path", filePath);

  const res = await fetch("/api/upload", { method: "POST", body: formData });
  const data = await res.json();

  if (!res.ok) throw new Error(data.error || "Dosya yüklenemedi");

  return data.url;
}

// --- Teklif Gönderim Kayıtları ---

export async function getTeklifGonderimler() {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("teklif_gonderim")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function insertTeklifGonderim(gonderim: {
  arac_id: string;
  police_tipi: "kasko" | "trafik";
  acente_adlari: string;
  acente_emailleri: string;
  // Cevap mailden geldiğinde bildirim bu kullanıcıya gider (yöneticilere zaten gidiyor).
  isteyen_id?: string | null;
}) {
  const supabase = getSupabase();
  const { error } = await supabase.from("teklif_gonderim").insert(gonderim);
  if (error) throw error;
}

// Bir araç+tip için gönderilen tüm teklif kayıtlarını sil
// Poliçe girildikten sonra çağrılır — bir sonraki dönemde temiz başlasın
export async function deleteTeklifGonderimlerByAracTip(
  aracId: string,
  policeTipi: "kasko" | "trafik",
) {
  const supabase = getSupabase();
  const { error } = await supabase
    .from("teklif_gonderim")
    .delete()
    .eq("arac_id", aracId)
    .eq("police_tipi", policeTipi);
  if (error) throw error;
}

// ===== Gelen sigorta teklifleri (kasko/trafik) — firma+tutar karşılaştırma =====
export async function getSigortaTeklifler(): Promise<import("@/lib/supabase/types").SigortaTeklif[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("sigorta_teklif")
    .select("*")
    .order("teklif_tutari", { ascending: true });
  if (error) throw error;
  return (data ?? []) as import("@/lib/supabase/types").SigortaTeklif[];
}

export async function insertSigortaTeklif(t: import("@/lib/supabase/types").SigortaTeklifInsert) {
  const supabase = getSupabase();
  const { error } = await supabase.from("sigorta_teklif").insert(t);
  if (error) throw error;
}

export async function updateSigortaTeklif(
  id: string,
  updates: Partial<import("@/lib/supabase/types").SigortaTeklifInsert>,
) {
  const supabase = getSupabase();
  const { error } = await supabase.from("sigorta_teklif").update(updates).eq("id", id);
  if (error) throw error;
}

export async function deleteSigortaTeklif(id: string) {
  const supabase = getSupabase();
  const { error } = await supabase.from("sigorta_teklif").delete().eq("id", id);
  if (error) throw error;
}

// Bir teklifi "seçilen" işaretle — aynı araç+tip grubundaki diğerlerini sıfırla (tek seçim).
export async function secSigortaTeklif(id: string, aracId: string, policeTipi: "kasko" | "trafik") {
  const supabase = getSupabase();
  const { error: e1 } = await supabase.from("sigorta_teklif")
    .update({ secildi: false }).eq("arac_id", aracId).eq("police_tipi", policeTipi);
  if (e1) throw e1;
  const { error: e2 } = await supabase.from("sigorta_teklif").update({ secildi: true }).eq("id", id);
  if (e2) throw e2;
}

// Poliçe girildikten sonra o araç+tip'in tekliflerini temizle (yeni dönem temiz başlasın).
export async function deleteSigortaTekliflerByAracTip(aracId: string, policeTipi: "kasko" | "trafik") {
  const supabase = getSupabase();
  const { error } = await supabase.from("sigorta_teklif")
    .delete().eq("arac_id", aracId).eq("police_tipi", policeTipi);
  if (error) throw error;
}

// ===== Sigorta takibinden VAZGEÇME (dashboard'dan kaldır) — araç+tip bazlı =====
// Kasko/trafik yaptırmaktan vazgeçilen araçlar dashboard "Yaklaşan Sigorta" widget'ında görünmez.
export async function getSigortaVazgecler(): Promise<{ arac_id: string; police_tipi: "kasko" | "trafik" }[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase.from("sigorta_vazgec").select("arac_id, police_tipi");
  if (error) throw error;
  return (data ?? []) as { arac_id: string; police_tipi: "kasko" | "trafik" }[];
}
export async function addSigortaVazgec(aracId: string, policeTipi: "kasko" | "trafik") {
  const supabase = getSupabase();
  const { error } = await supabase.from("sigorta_vazgec")
    .upsert({ arac_id: aracId, police_tipi: policeTipi }, { onConflict: "arac_id,police_tipi" });
  if (error) throw error;
}
export async function removeSigortaVazgec(aracId: string, policeTipi: "kasko" | "trafik") {
  const supabase = getSupabase();
  const { error } = await supabase.from("sigorta_vazgec")
    .delete().eq("arac_id", aracId).eq("police_tipi", policeTipi);
  if (error) throw error;
}

// Poliçe girilince: o araç+tip'in HENÜZ BAĞLANMAMIŞ (güncel dönem) tekliflerini yeni poliçeye bağla.
// Böylece teklifler silinmez → poliçe listesinden (Belgeler) sonradan görülebilir; yeni dönem temiz (null) başlar.
export async function linkSigortaTekliflerToPolice(aracId: string, policeTipi: "kasko" | "trafik", policeId: string) {
  const supabase = getSupabase();
  const { error } = await supabase.from("sigorta_teklif")
    .update({ police_id: policeId })
    .eq("arac_id", aracId).eq("police_tipi", policeTipi).is("police_id", null);
  if (error) throw error;
}
