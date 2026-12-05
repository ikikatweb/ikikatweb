// Personel CRUD sorguları - Çalışan yönetimi işlemleri
import { createClient } from "@/lib/supabase/client";
import type { Personel, PersonelInsert, PersonelUpdate } from "@/lib/supabase/types";
import { yerelBugun } from "@/lib/utils/tarih";

function getSupabase() {
  return createClient();
}

// TC kimlik no + ad_soyad tekilliğini kontrol et.
// haricPersonelId verilirse (düzenleme modunda) o personel hariç tutulur.
// Aynı TC varsa reddedilir. TC farklıysa ama aynı ad_soyad varsa da uyarır.
async function checkPersonelTekillik(
  fields: { tc_kimlik_no?: string | null; ad_soyad?: string | null },
  haricPersonelId?: string
) {
  const supabase = getSupabase();

  // SADECE TC tekillik kontrolü — aynı isimli farklı kişiler eklenebilir (kardeş,
  // aynı isim benzerliği, vb.). İsim üzerinde duplike kontrolü YAPILMAZ; TC farklıysa
  // ekleme serbest. (`ad_soyad` parametre olarak alınıyor ama artık kontrol edilmiyor.)
  if (fields.tc_kimlik_no && fields.tc_kimlik_no.trim()) {
    let q = supabase
      .from("personel")
      .select("id, ad_soyad")
      .eq("tc_kimlik_no", fields.tc_kimlik_no.trim())
      .limit(1);
    if (haricPersonelId) q = q.neq("id", haricPersonelId);
    const { data, error } = await q;
    if (error) throw error;
    if (data && data.length > 0) {
      throw new Error(
        `Bu TC Kimlik No ("${fields.tc_kimlik_no.trim()}") zaten "${data[0].ad_soyad}" adıyla kayıtlı. Aynı TC numaralı personel sistemde yalnızca bir kez bulunabilir.`
      );
    }
  }
}

export async function getPersoneller() {
  const supabase = getSupabase();
  // personel_santiye tablosu da santiyeler'e FK bağlı olduğundan ambiguity oluşuyor.
  // Join'i santiye_id kolonu üzerinden açıkça belirt.
  const { data, error } = await supabase
    .from("personel")
    .select("*, santiyeler!personel_santiye_id_fkey(is_adi)")
    .order("ad_soyad", { ascending: true });

  if (error) throw error;
  return data;
}

export async function getPersonelById(id: string) {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("personel")
    .select("*, santiyeler!personel_santiye_id_fkey(is_adi)")
    .eq("id", id)
    .single();

  if (error) throw error;
  return data;
}

// TC ile pasif personel ara (yeniden işe alma — tüm alanları döndür)
export async function getPasifPersonelByTc(tcKimlikNo: string): Promise<Personel | null> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("personel")
    .select("*")
    .eq("tc_kimlik_no", tcKimlikNo.trim())
    .eq("durum", "pasif")
    .limit(1);
  if (error) throw error;
  return (data && data.length > 0) ? data[0] : null;
}

// TC ile herhangi bir personeli (aktif veya pasif) bul — yeni kayıt eklenirken
// formu otomatik doldurmak ve duplicate uyarısı vermek için kullanılır.
export async function getPersonelByTc(tcKimlikNo: string): Promise<Personel | null> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("personel")
    .select("*")
    .eq("tc_kimlik_no", tcKimlikNo.trim())
    .limit(1);
  if (error) throw error;
  return (data && data.length > 0) ? data[0] : null;
}

// Kaydı açan/güncelleyen kullanıcı. Form useAuth()'tan gelen kullanıcıyı geçer;
// verilmezse alanlar boş kalır (kayıt yine oluşur — izleme zorunlu değil).
export type IslemYapan = { id?: string | null; ad_soyad?: string | null } | null | undefined;

export async function createPersonel(personel: PersonelInsert, yapan?: IslemYapan) {
  const supabase = getSupabase();
  await checkPersonelTekillik({
    tc_kimlik_no: personel.tc_kimlik_no,
    ad_soyad: personel.ad_soyad,
  });
  const { data, error } = await supabase
    .from("personel")
    .insert({
      ...personel,
      created_by: yapan?.id ?? null,
      created_by_ad: yapan?.ad_soyad ?? null,
    })
    .select()
    .single();

  if (error) throw error;

  try {
    const { bildirimGonder } = await import("@/lib/bildirim");
    bildirimGonder({
      baslik: `👤 Yeni Personel`,
      govde: `${personel.ad_soyad}${personel.gorev ? " · " + personel.gorev : ""}`,
      url: "/dashboard/yonetim/personel",
      tag: "personel",
      kaynak_tip: "personel",
      kaynak_id: data.id,
    });
  } catch { /* sessiz */ }

  return data;
}

export async function updatePersonel(id: string, personel: PersonelUpdate, yapan?: IslemYapan) {
  const supabase = getSupabase();
  await checkPersonelTekillik(
    {
      tc_kimlik_no: personel.tc_kimlik_no,
      ad_soyad: personel.ad_soyad,
    },
    id
  );

  // TC düzeltiliyorsa, bekleyen bildirge kayıtlarındaki TC de güncellenmeli.
  // Bildirge eşleştirmesi TC ile yapılıyor (lib/personel/bildirge-fetch): kart düzeltilip
  // kuyruktaki kayıt eski TC ile kalırsa gelen bildirge ASLA eşleşmez — 11.09.2026'da
  // Fatih SOYLU'da tam olarak bu oldu (kart 10:13'te düzeltildi, talep eski TC ile kaldı).
  let eskiTc: string | null = null;
  if (personel.tc_kimlik_no) {
    const { data: mevcut } = await supabase
      .from("personel").select("tc_kimlik_no").eq("id", id).maybeSingle();
    const onceki = (mevcut as { tc_kimlik_no?: string } | null)?.tc_kimlik_no ?? null;
    if (onceki && onceki !== personel.tc_kimlik_no) eskiTc = onceki;
  }

  const { data, error } = await supabase
    .from("personel")
    .update({
      ...personel,
      updated_at: new Date().toISOString(),
      updated_by: yapan?.id ?? null,
      updated_by_ad: yapan?.ad_soyad ?? null,
    })
    .eq("id", id)
    .select()
    .single();

  if (error) throw error;

  if (eskiTc && personel.tc_kimlik_no) {
    // Sadece AÇIK talepler: kapanmış kayıtlar geçmişin fotoğrafıdır, dokunulmaz.
    await supabase
      .from("personel_islem_takip")
      .update({ personel_tc: personel.tc_kimlik_no })
      .eq("personel_tc", eskiTc)
      .eq("durum", "bekliyor");
  }

  // Personel GÜNCELLEME için bildirim gönderilmez (istenmedi). Yeni/pasif/aktif bildirimleri korunur.

  return data;
}

export async function deletePersonel(id: string) {
  const supabase = getSupabase();
  // İlişkili veri kontrolü
  const kontroller = [
    { tablo: "personel_puantaj", alan: "personel_id", label: "puantaj kaydı" },
    { tablo: "kasa_hareketi", alan: "personel_id", label: "kasa hareketi" },
    { tablo: "personel_santiye", alan: "personel_id", label: "şantiye ataması" },
  ];
  for (const k of kontroller) {
    const { count, error: cErr } = await supabase
      .from(k.tablo)
      .select("id", { count: "exact", head: true })
      .eq(k.alan, id);
    if (cErr) continue; // tablo yoksa atla
    if (count && count > 0) {
      throw new Error(`Bu personele ait ${count} adet ${k.label} bulunuyor. Personel silinemez, sadece çıkış verilebilir.`);
    }
  }
  const { error } = await supabase.from("personel").delete().eq("id", id);
  if (error) throw error;
  // İlgili bildirimleri de temizle
  try {
    const { bildirimSilByKaynak } = await import("@/lib/bildirim");
    bildirimSilByKaynak("personel", id);
  } catch { /* sessiz */ }
}

// Personeli pasife al (işten ayrıldı). Belirli bir tarih ile birlikte kaydedilir.
// Yeniden pasife alınınca aktif_alma_tarihi NULL'a çevrilir.
export async function setPersonelPasif(id: string, pasifTarihi: string) {
  const supabase = getSupabase();
  // Eski şemada aktif_alma_tarihi kolonu olmayabilir — schema mismatch hatasında
  // o alanı atlayıp tekrar deneriz (geriye dönük uyumluluk).
  let { error } = await supabase
    .from("personel")
    .update({
      durum: "pasif",
      pasif_tarihi: pasifTarihi,
      aktif_alma_tarihi: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (error && /column .*aktif_alma_tarihi/i.test(error.message)) {
    // Kolon yoksa o alanı çıkar ve tekrar dene
    ({ error } = await supabase
      .from("personel")
      .update({
        durum: "pasif",
        pasif_tarihi: pasifTarihi,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id));
  }
  if (error) throw error;

  // Push bildirim — personeli pasife alma
  try {
    const { bildirimGonder, formatTarih } = await import("@/lib/bildirim");
    const { data } = await supabase
      .from("personel")
      .select("ad_soyad, gorev")
      .eq("id", id)
      .maybeSingle();
    bildirimGonder({
      baslik: `🚪 Personel Pasife Alındı`,
      govde: `${data?.ad_soyad ?? "—"}${data?.gorev ? " · " + data.gorev : ""} · ${formatTarih(pasifTarihi)}`,
      url: "/dashboard/yonetim/personel",
      tag: "personel",
    });
  } catch { /* sessiz */ }
}

// Personelin teknik personel bayrağını günceller — SADECE bilgi amaçlı (rozet için).
// Atamalara, giriş/çıkış tarihlerine veya gün hesabına HİÇBİR ETKİSİ YOKTUR.
// Eski şemada is_teknik kolonu yoksa sessizce yutulur (no-op).
export async function setPersonelTeknik(id: string, isTeknik: boolean) {
  const supabase = getSupabase();
  const { error } = await supabase
    .from("personel")
    .update({ is_teknik: isTeknik, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) {
    // is_teknik kolonu yoksa sessizce geç — kullanıcı SQL migration çalıştırmamış olabilir
    if (/column .*is_teknik/i.test(error.message)) return;
    throw error;
  }
}

// Personeli tekrar aktife al.
// pasif_tarihi'yi KORUR (NULL'a çevirmez) — bunun yerine aktif_alma_tarihi'yi bugünün tarihiyle set eder.
// Bu sayede pasif_tarihi ile aktif_alma_tarihi arasındaki günler "pasifken aktife alınmış"
// olarak işaretlenir ve puantajda kilit gösterilir.
//
// ÖNEMLİ: Bu özelliğin çalışması için DB'de `aktif_alma_tarihi date` kolonu olmalı:
//   ALTER TABLE personel ADD COLUMN IF NOT EXISTS aktif_alma_tarihi date;
// Kolon yoksa fallback olarak SADECE durum=aktif yapılır, pasif_tarihi'yi KORUR
// (NULL'a çevirmez ki kullanıcı SQL'i ekledikten sonra yeniden "Aktife Al" basıp
// aktif_alma_tarihi'yi düzgün yazsın).
export async function setPersonelAktif(id: string) {
  const supabase = getSupabase();
  const bugun = yerelBugun();
  // Önce yeni şema ile dene (pasif_tarihi'yi koru, aktif_alma_tarihi set et)
  const { error: yeniError } = await supabase
    .from("personel")
    .update({
      durum: "aktif",
      aktif_alma_tarihi: bugun,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);

  let error = yeniError;
  if (error
    && (/column .*aktif_alma_tarihi/i.test(error.message)
      || /aktif_alma_tarihi.*does not exist/i.test(error.message)
      || /could not find.*aktif_alma_tarihi/i.test(error.message)
      || error.message.includes("schema cache"))
  ) {
    console.warn(
      "[setPersonelAktif] aktif_alma_tarihi kolonu DB'de yok. " +
      "Pasiften aktife dönüş aralık kilidi çalışmayacak. " +
      "Bunu açmak için: ALTER TABLE personel ADD COLUMN IF NOT EXISTS aktif_alma_tarihi date;"
    );
    // Kolon yoksa SADECE durum'u aktif yap — pasif_tarihi'yi KORU (kayıp olmasın).
    // User SQL'i sonradan eklerse yeniden "Aktife Al" tıklayabilir ve mantık çalışır.
    ({ error } = await supabase
      .from("personel")
      .update({
        durum: "aktif",
        updated_at: new Date().toISOString(),
      })
      .eq("id", id));
  }
  if (error) throw error;

  // Push bildirim — personel tekrar aktife alındı
  try {
    const { bildirimGonder } = await import("@/lib/bildirim");
    const { data } = await supabase
      .from("personel")
      .select("ad_soyad, gorev")
      .eq("id", id)
      .maybeSingle();
    bildirimGonder({
      baslik: `✅ Personel Tekrar Aktif`,
      govde: `${data?.ad_soyad ?? "—"}${data?.gorev ? " · " + data.gorev : ""}`,
      url: "/dashboard/yonetim/personel",
      tag: "personel",
    });
  } catch { /* sessiz */ }
}
