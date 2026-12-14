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
   * ÖĞRENİLEN SAPMA KATSAYISI — Arvento mesafesi bununla çarpılır.
   * 1 = sapma ölçülemedi ya da yok. 1,09 = Arvento %9 eksik sayıyor.
   */
  katsayi: number;
  /** Katsayı kaç gerçek okuma aralığından öğrenildi. 0 = öğrenilemedi, 1 kullanıldı. */
  katsayiOrnek: number;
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

  // TÜM OKUMALAR saklanır (yalnız en yenisi değil): sapma, ardışık okuma çiftlerinden
  // öğreniliyor (aşağıda). Liste araç başına tarihe göre sıralı tutulur.
  const okumalar = new Map<string, Okuma[]>();
  const ekle = (aracId: string, o: Okuma) => {
    const l = okumalar.get(aracId);
    if (l) l.push(o); else okumalar.set(aracId, [o]);
  };

  /**
   * SAYFALAMA ŞART — ve `order` olmadan sayfalama da yanlış.
   * Bu üç sorgu sayfalamasız yazılmıştı: PostgREST bir turda en çok 1000 satır döndürüyor,
   * arac_yakit'te ise 2.013 km'li kayıt var. Yani yakıt fişlerinin YARISI hesaba hiç
   * girmiyordu ve hangi yarısı geldiği de belirsizdi (order yok). Bir aracın en son yakıt
   * fişi gelmediğinde taban sessizce aylar öncesine düşüyor, "bakıma kalan km" olduğundan
   * fazla görünüyordu.
   */
  async function tumSayfalar<T>(
    tablo: string, alanlar: string, sirala: string, filtreAlan: string,
  ): Promise<T[]> {
    const hepsi: T[] = [];
    for (let offset = 0; ; offset += PARCA) {
      const { data, error } = await sb.from(tablo).select(alanlar)
        .gt(filtreAlan, 0).order(sirala, { ascending: true }).order("arac_id", { ascending: true })
        .range(offset, offset + PARCA - 1);
      if (error) throw new Error(`${tablo} okunamadı: ${error.message}`);
      const parca = (data ?? []) as unknown as T[];
      hepsi.push(...parca);
      if (parca.length < PARCA) break;
      if (offset > 200000) break;                      // emniyet
    }
    return hepsi;
  }

  for (const y of await tumSayfalar<{ arac_id: string; tarih: string; km_saat: number }>(
    "arac_yakit", "arac_id, tarih, km_saat", "tarih", "km_saat")) {
    ekle(y.arac_id, { deger: Number(y.km_saat), tarih: y.tarih, kaynak: "yakit" });
  }
  for (const b of await tumSayfalar<{ arac_id: string; bakim_tarihi: string; km: number }>(
    "arac_bakim", "arac_id, bakim_tarihi, km", "bakim_tarihi", "km")) {
    ekle(b.arac_id, { deger: Number(b.km), tarih: b.bakim_tarihi, kaynak: "bakim" });
  }
  for (const p of await tumSayfalar<{ arac_id: string; tarih: string; gosterge: number }>(
    "arac_puantaj", "arac_id, tarih, gosterge", "tarih", "gosterge")) {
    ekle(p.arac_id, { deger: Number(p.gosterge), tarih: p.tarih, kaynak: "puantaj" });
  }
  for (const [id, liste] of okumalar) {
    liste.sort((x, z) => (x.tarih < z.tarih ? -1 : x.tarih > z.tarih ? 1 : 0));
    for (const o of liste) koy(id, o);
  }
  // ELLE YAZILAN OKUMA EN SON: aynı tarihte diğer kaynakları yener (bkz. koy).
  for (const a of araclar) {
    const deger = a.son_okuma_deger == null ? null : Number(a.son_okuma_deger);
    const an = trAn(a.son_okuma_tarihi);
    if (deger != null && deger > 0 && an) {
      const o: Okuma = { deger, tarih: an.tarih, saat: an.saat, kim: a.son_okuma_ad, kaynak: "elle" };
      koy(a.id, o, true);
      // Öğrenmeye de girer: elle okuma sapmayı ölçmenin en güvenilir noktasıdır.
      const l = okumalar.get(a.id);
      if (l) { l.push(o); l.sort((x, z) => (x.tarih < z.tarih ? -1 : x.tarih > z.tarih ? 1 : 0)); }
      else okumalar.set(a.id, [o]);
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

  /**
   * SAPMA KATSAYISI — Arvento'nun ne kadar eksik/fazla saydığını geçmişten öğrenir.
   *
   * NEDEN: Arvento cihazı araç sayacıyla birebir tutmuyor. 60 AJ 465'te taban 23.05.2026
   * bakımındaki 501.130 km, Arvento 165 günde 10.945 km eklemiş → 512.075 km; sayaçta ise
   * 513.110 km vardı. Eski kod her yeni okumada tabanı taşıyıp sapmayı ÇÖPE ATIYORDU, bu
   * yüzden aynı eksik her aralıkta yeniden birikiyordu.
   *
   * NASIL: ardışık iki gerçek okuma arası, "sayacın gerçekte ne kadar ilerlediği" ile
   * "Arvento'nun o aralıkta ne saydığı" karşılaştırılır. oran = gerçek ÷ Arvento.
   * Oranlar mesafeyle AĞIRLIKLANDIRILIR (uzun aralık daha güvenilir) ve en son
   * ORNEK_SAYISI aralık kullanılır — araç cihazı değişmişse eski aralıklar yanıltmasın.
   *
   * NE ZAMAN KULLANILMAZ: sayaç geri gitmişse (değişmiş/yanlış girilmiş), aralıkta Arvento
   * az yol görmüşse (gürültü) ya da oran makul aralığın dışındaysa o aralık atlanır.
   * Hiç geçerli aralık yoksa katsayı 1 kalır — uydurma düzeltme yapılmaz.
   */
  const ORNEK_SAYISI = 6;          // en son kaç aralık bakılır
  const EN_AZ_ORNEK = 3;           // bu kadar aralık yoksa düzeltme yapılmaz
  const EN_AZ_MESAFE = 150;        // bir aralık en az bu kadar km görmeli (gürültü eşiği)
  const ORAN_ALT = 0.7, ORAN_UST = 1.4;          // tek aralık için makul sınır (dışı = veri hatası)
  const KABUL_ALT = 0.85, KABUL_UST = 1.2;       // ortanca bunun dışına çıkarsa GÜVENİLMEZ sayılır

  function sapmaKatsayisi(aracId: string, plaka: string): { katsayi: number; ornek: number } {
    const liste = okumalar.get(aracId) ?? [];
    const gunlukler = plakaGun.get(plakaAnahtar(plaka)) ?? [];
    if (liste.length < 2 || gunlukler.length === 0) return { katsayi: 1, ornek: 0 };

    const oranlar: number[] = [];
    for (let i = 1; i < liste.length; i++) {
      const onceki = liste[i - 1], simdiki = liste[i];
      if (simdiki.tarih <= onceki.tarih) continue;              // aynı gün → aralık yok
      const gercek = simdiki.deger - onceki.deger;
      if (!(gercek > 0)) continue;                              // sayaç geri gitmiş/aynı
      const arvento = gunlukler
        .filter((r) => r.rapor_tarihi > onceki.tarih && r.rapor_tarihi <= simdiki.tarih)
        .reduce((t, r) => t + Number(r.mesafe_km ?? 0), 0);
      if (!(arvento >= EN_AZ_MESAFE)) continue;
      const oran = gercek / arvento;
      if (oran < ORAN_ALT || oran > ORAN_UST) continue;          // veri hatası
      oranlar.push(oran);
    }
    const son = oranlar.slice(-ORNEK_SAYISI);
    if (son.length < EN_AZ_ORNEK) return { katsayi: 1, ornek: 0 };

    // ORTANCA, ortalama değil: yakıt fişindeki gösterge elle yazılıyor ve tek bir yanlış
    // rakam ortalamayı sürüklüyor. Ortanca tek bozuk aralıktan etkilenmez.
    const sirali = [...son].sort((x, z) => x - z);
    const orta = sirali.length % 2
      ? sirali[(sirali.length - 1) / 2]
      : (sirali[sirali.length / 2 - 1] + sirali[sirali.length / 2]) / 2;

    // KABUL ARALIĞININ DIŞI = DÜZELTME YOK, kırpma yok.
    // Kırparsak "ölçemedik" ile "%15 sapma ölçtük" aynı sayıya düşer ve uydurma bir
    // düzeltme bakım eşiğini kaydırır. Bu araçlarda yakıt fişi ile Arvento birbirini
    // tutmuyor demektir (60 BP 933: 01.09–06.12 arası sayaç 1.293 km ilerlemiş, Arvento
    // belirgin biçimde fazla saymış); sebebi bulunana kadar eski davranış sürer.
    if (orta < KABUL_ALT || orta > KABUL_UST) return { katsayi: 1, ornek: 0 };
    return { katsayi: orta, ornek: son.length };
  }

  const sonuc: Record<string, TahminiGosterge> = {};
  for (const a of araclar) {
    const o = taban.get(a.id);
    if (!o) continue;                                   // hiç gerçek okuma yok → tahmin de yok

    // TABAN HER ZAMAN SON GERÇEK OKUMADIR. Araç kartı (guncel_gosterge) hesaba KATILMAZ:
    // sayaçtan fiilen okunan rakam doğrudur, kart yalnız bir türevdir. Eskiden kart
    // ileriyse taban kartın değerine çekiliyordu; kalibre araçlarda kartı Arvento canlı
    // yazdığı için bu, yakıt fişinin/bakım kaydının göstergeyi düzeltmesini tamamen
    // engelliyordu (60 BP 844'te 26.10.2026 fişindeki 180.518 km hiçbir şeyi düzeltmedi).
    const tabanDeger = o.deger;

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
    // SAPMA DÜZELTMESİ yalnız km araçlarında: saat makinelerinde aynı işi saat_katsayi
    // yapıyor (kontak saati → motor saati), ikisi üst üste binmesin.
    const { katsayi, ornek } = a.sayac_tipi === "saat"
      ? { katsayi: 1, ornek: 0 }
      : sapmaKatsayisi(a.id, a.plaka);
    const eklenen = arventoVar ? Math.max(0, ham * katsayi) : 0;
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
      katsayi,
      katsayiOrnek: ornek,
    };
  }

  return sonuc;
}
