// TAHMİNİ GÖSTERGE — son GERÇEK okumanın üstüne Arvento'dan biriken mesafe/saat eklenir.
//
// NEDEN: Gösterge yalnız elle girilince güncelleniyor. Yakıt almayan araçta o değer aylarca
// donuyor (60 ADR 790: 17 gün boyunca 105.479 km yazarken araç 1.618 km daha yapmıştı) ve
// "sıradaki bakıma ne kadar kaldı" sorusu yanlış cevaplanıyor.
//
// TABAN = en son GERÇEK okuma; dört kaynaktan hangisi daha yeniyse o:
//   • ELLE YAZILAN OKUMA (araclar.son_okuma_deger/son_okuma_tarihi/son_okuma_ad)
//     — SAAT-DAKİKA taşır, aynı günde diğerlerini yener
//   • yakıt kaydındaki gösterge (pompacı/biz giriyoruz)
//   • bakım kaydındaki km/saat
//   • araç puantajındaki gösterge
//
// ELLE OKUMA NİYE GEREKLİ: Arvento eksik sayıyor. 60 AJ 465'te taban 23.05.2026 bakımındaki
// 501.130 km, Arvento 165 günde 10.945 km eklemiş → 512.075 km; sayaçta ise 513.110 km vardı.
// 1.035 km'lik sapma yarım yılda birikiyor ve bakım eşiği bu yüzden geç haber veriyor.
//
// OKUMA ANI ESAS (28.11.2026): Panelde kullanıcı göstergeyi yazdığı/değiştirdiği AN, o değer
// aracın sayacı kabul edilir — tarih değil, saat-dakika. Değeri, anı ve yazanı veritabanı
// damgalıyor (sql/arac_gosterge_okumasi.sql). Arvento o andan SONRASINI ekler:
//   • okuma gününün KALANI → güzergah noktalarındaki cihaz sayacı farkı
//     (sql/arac_gun_ici_mesafe.sql — saat 09:40'ta okunan araç öğleden sonra 200 km
//      yaptıysa o 200 km tahmine girer; eski kod okuma gününü komple atlıyordu)
//   • sonraki günler → günlük raporun mesafesi / kontak saati
//
// ARAÇ KARTI İLERİDEYSE: araclar.guncel_gosterge tarihli okumadan büyük olabiliyor; aradaki
// fark, Arvento'nun o tarihten beri saydığının ZATEN KARTA İŞLENMİŞ kısmıdır. Taban kart
// değeri olur ve eklenecek miktardan kartta bulunan kadarı düşülür — yoksa aynı yol iki kez
// sayılır (60 BP 164'te 1.117 km böyleydi). Bu düzeltme YALNIZ elle okuması olmayan araçta
// çalışır; elle okumada kartın değeri zaten okumanın kendisidir.
//
// SUNUCUDA çalışır: tarayıcıya araç başına birkaç sayı iner, binlerce satır değil.
// Kullananlar: app/api/arac/tahmini-gosterge (arayüz) ve app/api/cron/yaklasan-bildirim.
import type { SupabaseClient } from "@supabase/supabase-js";
import { raporCalismaSn, projeksiyon } from "@/lib/arvento/makine-saat";

/** Okuma gününün kalanı hesaba katılabildi mi. */
export type OkumaGunu =
  | "kesin"    // güzergah noktalarından ölçüldü (km araçları)
  | "oranli"   // kontak penceresine göre bölündü (saat makineleri)
  | "yok"      // o güne ait Arvento verisi yok, gün hesaba katılmadı
  | "gerekmez"; // taban saat taşımıyor (yakıt/bakım/puantaj okuması)

export type TahminiGosterge = {
  /** Son gerçek okuma (kart ileriyse kartın değeri) — hesabın tabanı. */
  taban: number;
  /**
   * KAYDIN KENDİ DEĞERİ — yakıt fişinde/bakımda/puantajda ne yazıyorsa o.
   * `taban`dan ayrı tutulur: kart ileride olduğunda taban kartın değerine çekiliyor
   * (aynı yol iki kez sayılmasın diye) ve ipucunda "Yakıt kaydından 26.10.2026 —
   * 180.647 km" gibi fişte YAZMAYAN bir rakam görünüyordu. Fişte 180.518 yazıyordu.
   */
  okumaDeger: number;
  /** Okumanın tarihi (YYYY-MM-DD). */
  tabanTarih: string;
  /** Okuma saati (HH:MM) — yalnız elle yazılan okumada vardır. */
  tabanSaat: string | null;
  /** Okumayı yazan kullanıcı — yalnız elle yazılan okumada. */
  tabanKim: string | null;
  /** Okuma nereden geldi. */
  tabanKaynak: "elle" | "yakit" | "bakim" | "puantaj";
  /** Arvento'dan eklenen (km ya da saat), kartta zaten bulunan düşülmüş hâliyle. */
  eklenen: number;
  /** taban + eklenen (yuvarlanmış). */
  tahmini: number;
  /** Arvento'da kaç TAM günlük kayıt toplandı (okuma günü hariç). */
  gun: number;
  /** Okuma gününün kalanı hesaba katılabildi mi. */
  okumaGunu: OkumaGunu;
  /**
   * TAHMİN KULLANILABİLİR Mİ. false ise `tahmini` EKRANA YAZILMAZ — kayıt yalnız tabanı
   * (son gerçek okumanın ne zaman, nereden, kaç olduğunu) taşımak için vardır.
   *
   * NİYE: kalibre edilmiş araçta gösterge doğrudan cihaz sayacından yazılıyor
   * (scripts/arvento-anlik-sync.mjs), tahminin ekleyeceği bir şey kalmıyor ve kayıt
   * eskiden hiç dönmüyordu. Sonuç: ipucunda "sayaca elle hiç değer yazılmamış"tan
   * başka bir şey yazmıyordu — 60 BP 844'te 26.10.2026 yakıt fişindeki 180.518 km
   * elimizdeyken kullanıcı rakamın neyin üstüne bindiğini göremiyordu.
   */
  ilerleme: boolean;
};

/** Plaka karşılaştırması: boşluk/tire/büyük-küçük harf farkı aynı araçtır. */
const plakaAnahtar = (p: string | null | undefined) =>
  (p ?? "").toLocaleUpperCase("tr").replace(/[^A-Z0-9]/g, "");

const PARCA = 1000;

/** "HH:MM:SS" → saniye. Bozuk/boş değerde null. */
function saniye(s: string | null | undefined): number | null {
  if (!s) return null;
  const [h, d, sn] = s.split(":").map(Number);
  return Number.isFinite(h) ? h * 3600 + (d || 0) * 60 + (sn || 0) : null;
}

/**
 * Okuma anını TÜRKİYE saatine çevirir. Arvento'nun gün ve saat alanları yerel saat;
 * son_okuma_tarihi ise UTC saklanıyor. Ham ISO'dan ilk 10 karakteri kesmek 21:30'dan
 * sonraki okumaları bir gün geriye atıyordu — o gün iki kez sayılırdı.
 */
function trAn(iso: string | null | undefined): { tarih: string; saat: string } | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return {
    tarih: d.toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }),
    saat: d.toLocaleTimeString("en-GB", { timeZone: "Europe/Istanbul", hour12: false }),
  };
}

/**
 * Okuma gününün kalan ORANI — saat makineleri için. Nokta bazlı çalışma verisi yok;
 * elde yalnız günün ilk/son kontak saati ve toplam çalışma süresi var. Çalışma, kontak
 * penceresine eşit dağıtılmış kabul edilip okumadan sonraya düşen kısım alınır.
 * Pencere bilinmiyorsa null döner — o zaman gün hiç sayılmaz, uydurma yapılmaz.
 */
function kalanOran(
  r: { ilk_kontak: string | null; son_kontak: string | null },
  okumaSaati: string,
): number | null {
  const a = saniye(r.ilk_kontak), b = saniye(r.son_kontak), t = saniye(okumaSaati);
  if (a == null || b == null || t == null || b <= a) return null;
  if (t <= a) return 1;
  if (t >= b) return 0;
  return (b - t) / (b - a);
}

/**
 * Araç id → tahmini gösterge. Yalnız TAHMİN ÜRETİLEBİLEN araçlar döner:
 * gerçek okuması olmayan, Arvento cihazı olmayan ya da ilerlemesi 1 birimden az olan
 * araç listede YER ALMAZ — çağıran taraf o zaman gerçek değeri gösterir.
 *
 * Sorgu hatası SESSİZCE yutulmaz: hata fırlatılır, çağıran ne yapacağına karar verir.
 */
export async function tahminiGostergeler(
  sb: SupabaseClient,
): Promise<Record<string, TahminiGosterge>> {
  const { data: aracVeri, error: aracHata } = await sb
    .from("araclar")
    .select("id, plaka, sayac_tipi, guncel_gosterge, saat_katsayi, son_okuma_deger, son_okuma_tarihi, son_okuma_ad");
  if (aracHata) throw new Error(`Araçlar okunamadı: ${aracHata.message}`);
  const araclar = (aracVeri ?? []) as {
    id: string; plaka: string; sayac_tipi: string | null;
    guncel_gosterge: number | null; saat_katsayi: number | null;
    son_okuma_deger: number | null; son_okuma_tarihi: string | null;
    son_okuma_ad: string | null;
  }[];

  // ── Taban: en son gerçek okuma ───────────────────────────────────────────────────────────
  type Okuma = {
    deger: number; tarih: string; kaynak: TahminiGosterge["tabanKaynak"];
    saat?: string | null; kim?: string | null;
  };
  const taban = new Map<string, Okuma>();
  // esitlikteKazan: aynı TARİHLİ okuma varsa bunu üste yaz. Elle girilen okuma için kullanılır —
  // aynı gün yakıt da alınmış olabilir; sayaçtan okunan değer o kaydın göstergesinden sonra
  // girildiği için doğru olanı odur.
  const koy = (aracId: string, o: Okuma, esitlikteKazan = false) => {
    const m = taban.get(aracId);
    if (!m || o.tarih > m.tarih || (esitlikteKazan && o.tarih === m.tarih)) taban.set(aracId, o);
  };

  const { data: yakit, error: yakitHata } = await sb
    .from("arac_yakit").select("arac_id, tarih, km_saat").gt("km_saat", 0);
  if (yakitHata) throw new Error(`Yakıt kayıtları okunamadı: ${yakitHata.message}`);
  for (const y of (yakit ?? []) as { arac_id: string; tarih: string; km_saat: number }[]) {
    koy(y.arac_id, { deger: Number(y.km_saat), tarih: y.tarih, kaynak: "yakit" });
  }

  const { data: bakim, error: bakimHata } = await sb
    .from("arac_bakim").select("arac_id, bakim_tarihi, km").gt("km", 0);
  if (bakimHata) throw new Error(`Bakım kayıtları okunamadı: ${bakimHata.message}`);
  for (const b of (bakim ?? []) as { arac_id: string; bakim_tarihi: string; km: number }[]) {
    koy(b.arac_id, { deger: Number(b.km), tarih: b.bakim_tarihi, kaynak: "bakim" });
  }

  const { data: puantaj, error: puantajHata } = await sb
    .from("arac_puantaj").select("arac_id, tarih, gosterge").gt("gosterge", 0);
  if (puantajHata) throw new Error(`Puantaj kayıtları okunamadı: ${puantajHata.message}`);
  for (const p of (puantaj ?? []) as { arac_id: string; tarih: string; gosterge: number }[]) {
    koy(p.arac_id, { deger: Number(p.gosterge), tarih: p.tarih, kaynak: "puantaj" });
  }
  // ELLE YAZILAN OKUMA EN SON: aynı tarihte diğer kaynakları yener (bkz. koy).
  for (const a of araclar) {
    const deger = a.son_okuma_deger == null ? null : Number(a.son_okuma_deger);
    const an = trAn(a.son_okuma_tarihi);
    if (deger != null && deger > 0 && an) {
      koy(a.id, { deger, tarih: an.tarih, saat: an.saat, kim: a.son_okuma_ad, kaynak: "elle" }, true);
    }
  }
  if (taban.size === 0) return {};

  // ── Arvento günleri: en eski tabandan bugüne, plakaya göre gruplanır ─────────────────────
  // SAYFALAMA ŞART: PostgREST bir sorguda en çok 1000 satır döner. Sayfalamasız yazıldığında
  // araçların son günleri hiç gelmiyor, tahmin sessizce eksik çıkıyordu.
  // OKUMA GÜNÜ DE ÇEKİLİR (gte): o günün kalanı ayrıca hesaplanıyor.
  const enEski = [...taban.values()].reduce((e, o) => (o.tarih < e ? o.tarih : e), "9999-12-31");
  type Satir = { plaka: string; rapor_tarihi: string; mesafe_km: number | null }
    & Parameters<typeof raporCalismaSn>[0];
  const plakaGun = new Map<string, Satir[]>();
  for (let offset = 0; ; offset += PARCA) {
    const { data: rapor, error: raporHata } = await sb
      .from("arac_arvento_rapor")
      .select("plaka, rapor_tarihi, mesafe_km, kontak_sn, rolanti_sn, ilk_kontak, son_kontak, hareket_sn")
      .gte("rapor_tarihi", enEski)
      .order("rapor_tarihi", { ascending: true })
      .range(offset, offset + PARCA - 1);
    if (raporHata) throw new Error(`Arvento raporları okunamadı: ${raporHata.message}`);
    const satirlar = (rapor ?? []) as Satir[];
    for (const r of satirlar) {
      const k = plakaAnahtar(r.plaka);
      const liste = plakaGun.get(k);
      if (liste) liste.push(r); else plakaGun.set(k, [r]);
    }
    if (satirlar.length < PARCA) break;
    if (offset > 200000) break;                        // emniyet
  }

  // ── Okuma gününün kalanı (km araçları) ───────────────────────────────────────────────────
  // Güzergah noktalarındaki cihaz sayacından ölçülür; ağır `noktalar` sütunu tarayıcıya
  // inmesin diye hesap Postgres'te (sql/arac_gun_ici_mesafe.sql). Tek çağrı, tüm araçlar.
  const kismiKm = new Map<string, { mesafe: number | null; kaynak: string }>();
  const istekler = araclar
    .filter((a) => {
      const o = taban.get(a.id);
      return o?.kaynak === "elle" && !!o.saat && a.sayac_tipi !== "saat"
        && plakaGun.has(plakaAnahtar(a.plaka));
    })
    .map((a) => {
      const o = taban.get(a.id)!;
      return { anahtar: a.id, plaka: a.plaka, tarih: o.tarih, saat: o.saat };
    });
  if (istekler.length > 0) {
    const { data: kismi, error: kismiHata } = await sb.rpc("arac_gun_ici_mesafe", { istekler });
    // SESSİZ GEÇMEZ: burayı yutsaydık okuma günü sessizce sıfır sayılır, araç o gün 200 km
    // yapmışsa tahmin kalıcı olarak eksik kalırdı. Hata yukarı çıkar, çağıran uyarı gösterir.
    if (kismiHata) throw new Error(`Okuma günü mesafesi hesaplanamadı: ${kismiHata.message}`);
    for (const k of (kismi ?? []) as { anahtar: string; mesafe: number | null; kaynak: string }[]) {
      kismiKm.set(k.anahtar, { mesafe: k.mesafe == null ? null : Number(k.mesafe), kaynak: k.kaynak });
    }
  }

  const sonuc: Record<string, TahminiGosterge> = {};
  for (const a of araclar) {
    const o = taban.get(a.id);
    if (!o) continue;                                   // hiç gerçek okuma yok → tahmin de yok

    // ELLE OKUMADA KART HESABA KATILMAZ: okumanın anı biliniyor, o anda kartta da aynı değer
    // yazıyor (ikisini veritabanı birlikte damgalıyor — sql/arac_gosterge_okumasi.sql).
    // Karttaki sonraki büyüme makine-saat cron'unun Arvento'dan türettiği artıştır; aşağıda
    // "ham" aynı dönemi yeniden hesapladığı için kart farkı düşülmez. Kart hesaba katılsaydı
    // kart yüksek kalan bir araçta ELLE YAPILAN DÜZELTME sessizce yok sayılırdı.
    const kart = o.kaynak === "elle" ? null : a.guncel_gosterge;
    const kartIleride = kart != null && kart > o.deger;
    const tabanDeger = kartIleride ? kart : o.deger;
    const kartaIslenmis = kartIleride ? kart - o.deger : 0;

    const hepsi = plakaGun.get(plakaAnahtar(a.plaka)) ?? [];
    const gunler = hepsi.filter((r) => r.rapor_tarihi > o.tarih);
    const okumaSatiri = o.saat ? hepsi.find((r) => r.rapor_tarihi === o.tarih) : undefined;

    let okumaGunu: OkumaGunu = o.saat ? "yok" : "gerekmez";
    let ham: number;

    if (a.sayac_tipi === "saat") {
      let sn = gunler.reduce((t, r) => t + raporCalismaSn(r), 0);
      if (okumaSatiri && o.saat) {
        const oran = kalanOran(okumaSatiri, o.saat);
        if (oran != null) { sn += raporCalismaSn(okumaSatiri) * oran; okumaGunu = "oranli"; }
      }
      const ileri = projeksiyon(o.deger, sn / 3600, a.saat_katsayi);
      // Katsayı yoksa saat ilerlemesi hesaplanamaz; taban yine de dönsün (ilerleme=false).
      ham = ileri == null ? 0 : ileri - o.deger;
    } else {
      ham = gunler.reduce((t, r) => t + Number(r.mesafe_km ?? 0), 0);
      const k = kismiKm.get(a.id);
      if (k && k.mesafe != null) { ham += k.mesafe; okumaGunu = "kesin"; }
    }

    const arventoVar = gunler.length > 0 || okumaGunu === "kesin" || okumaGunu === "oranli";
    const eklenen = arventoVar ? Math.max(0, ham - kartaIslenmis) : 0;
    // 1 birimden az ilerleme "tahmini" etiketini hak etmiyor: ekranda aynı sayı görünür,
    // kullanıcı boş yere "bu neden tahmini?" diye düşünür. Kayıt yine de DÖNER — tabanı
    // (son gerçek okumayı) taşır; ekrana yazılacak değeri değil.
    const ilerleme = eklenen >= 1;

    sonuc[a.id] = {
      ilerleme,
      taban: tabanDeger,
      okumaDeger: o.deger,
      tabanTarih: o.tarih,
      tabanSaat: o.saat ? o.saat.slice(0, 5) : null,
      tabanKim: o.kim ?? null,
      tabanKaynak: o.kaynak,
      eklenen: Math.round(eklenen),
      tahmini: Math.round(tabanDeger + eklenen),
      gun: gunler.length,
      okumaGunu,
    };
  }

  return sonuc;
}
