// NETSIM SENKRONU — Netsim/Ofisnet (Firebird) → Supabase. Tek yönlü, Netsim'e HİÇBİR ŞEY YAZMAZ.
//
// Netsim'de her iş bir "işlem noktası"dır ve tutarlar hakediş faturası satırlarından toplanır:
//
//   Tamamlanan Keşif      = SUM(ALSADETA.HAM_TUTAR)  STOK_NO = 39   ("Hakediş Bedeli")
//   Alınan Fiyat Farkı    = SUM(ALSADETA.HAM_TUTAR)  STOK_NO = 356  ("Hakediş Fiyat Farkı Bedeli")
//   ... her ikisi de SADECE  ALSAASIL.ISLEM_KODU = 'HAKFAT'  olan belgelerden,
//   ve KENDİ GRUP FİRMALARINA kesilenler HARİÇ (CARIKART.CARI_KOD 'YON-' ile başlayanlar:
//   KAD-TEM, İKİKAT, Kenan Tugay İkikat, adi ortaklıklar). Zile 1. Kısım'da 10 belge
//   kendi firmaya kesilmiş ve tutarı iki katına çıkarıyordu (20.303.798,56 yerine
//   doğrusu 10.152.078,19). Bu süzgeç yalnız o işi etkiliyor, diğer 99 iş aynı kalıyor.
//
// ISLEM_KODU filtresi KRİTİK: aynı stok kartlarıyla girilmiş alış faturaları (ALIFAT) da var,
// onlar hakediş değil. Samsun Vezirköprü'de bu filtre olmadan rakam 971.821,30 TL şişiyordu.
// Fiyat farkı tarafı SANTIYELER.FIYAT_FARKI ile 7 şantiyede birebir doğrulandı.
//
// Yazdığı yerler:
//   santiyeler.sozlesme_fiyatlariyla_gerceklesen  ← Tamamlanan Keşif (iş deneyim belgesi tutarı)
//   iscilik_takibi.fiyat_farki                    ← Alınan Fiyat Farkı
//   santiyeler.netsim_son_hakedis_{kesif,fark,tarih} ← EN SON hakediş belgesinin tutarları
//   santiyeler.asgari_iscilik_orani               ← İş kartı: K_ASGARI_ISCILIK_ORANI
//
// ASGARİ İŞÇİLİK ORANI diğerlerinden farklı davranır: ELLE DEĞİŞTİRİLEN ORANA BİR DAHA
// DOKUNMAZ. Fiyat farkı gibi her turda geri yazılsaydı, Netsim'de olmayan oranlar
// (04.12.2026'da 11 iş: %10,5 kadastro, %8 toprak etüt) 15 dakikada eziliyordu.
// Gölge alan netsim_asgari_iscilik_orani "Netsim şu an ne diyor"u tutar; değer onunla
// eşitse oran Netsim kaynaklıdır (rozet), eşit değilse kullanıcı girmiştir.
//
// Son hakediş neden ayrıca saklanıyor: fiyat farkı oranı iş boyunca sabit değil, Yi-ÜFE ile
// hakediş hakediş yükseliyor. Kalan keşfin alacağı FF tahmin edilirken işin ortalaması değil
// en son hakedişin oranı kullanılır (bkz. sql/netsim_son_hakedis.sql).
//
// İŞİN ADI: ISLEM_NOKTASI_ADI VARCHAR(40) — uzun adlar kırpılıyor ve sitedeki adla tutmuyor.
// Netsim'de işin TAM adı "Diğer Bilgi" satırına (ISLMNOKT.DIGER_BILGI, VARCHAR(250)) yazılıyor;
// ad önce oradan okunur, o satır boşsa kırpık ada düşülür. Aynı kural netsim-eslestir.ts ve
// netsim-eslesmeyen.ts'de de var — üçü birlikte değişmeli.
//
// Geçici kabulü yapılmış işlerde "gerçekleşen" tutar formda KİLİTLİ (belge kesinleşmiş sayılır),
// bu yüzden senkron da onlara DOKUNMAZ — sadece raporlar.
//
// Çalıştırma:
//   npx tsx scripts/netsim-sync.ts           → senkronla
//   npx tsx scripts/netsim-sync.ts --kuru    → hiçbir şey yazma, ne değişecekti göster
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { yerelTarih } from "@/lib/utils/tarih";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const kok = path.resolve(__dirname, "..");
for (const dosya of [".env.local", ".env"]) {
  const p = path.join(kok, dosya);
  if (!fs.existsSync(p)) continue;
  for (const satir of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const i = satir.indexOf("=");
    if (i < 0 || satir.trim().startsWith("#")) continue;
    const k = satir.slice(0, i).trim();
    const v = satir.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    if (!(k in process.env)) process.env[k] = v;
  }
}

const KURU = process.argv.includes("--kuru");
// --kisa: zamanlanmış görevde çalışırken log şişmesin diye kilitli işlerin dökümünü
// yazmaz, sadece sayar. Bu satırlar her turda aynı olduğu için 15 dakikada bir
// tekrarlanması log'u gereksiz büyütüyordu.
const KISA = process.argv.includes("--kisa");

type FbDb = {
  query: (sql: string, p: unknown[], cb: (e: Error | null, r: Record<string, unknown>[]) => void) => void;
  detach: (cb?: () => void) => void;
};
type FbModule = { attach: (o: Record<string, unknown>, cb: (e: Error | null, db: FbDb) => void) => void };

const fbAyar = {
  host: process.env.NETSIM_DB_HOST,
  port: parseInt(process.env.NETSIM_DB_PORT || "3050", 10),
  database: process.env.NETSIM_DB_PATH,
  user: process.env.NETSIM_DB_USER,
  password: process.env.NETSIM_DB_PASSWORD,
  lowercase_keys: false,
  role: null,
  pageSize: 4096,
};

async function fbBagla(): Promise<FbDb> {
  const fb = (await import("node-firebird")) as unknown as FbModule;
  return new Promise((res, rej) => fb.attach(fbAyar, (e, db) => (e ? rej(e) : res(db))));
}
function fbSorgu(db: FbDb, sql: string, p: unknown[] = []): Promise<Record<string, unknown>[]> {
  return new Promise((res, rej) => db.query(sql, p, (e, r) => (e ? rej(e) : res(r ?? []))));
}

const fmt = (n: number) => n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Kuruş farkı yüzünden boşuna UPDATE atmayalım
// null'u 0 sayar: hic girilmemis alan ile 0 arasinda fark yok, bosuna UPDATE atma.
const ayni = (a: number | null, b: number) => Math.abs((a ?? 0) - b) < 0.005;

type SantiyeRow = {
  id: string;
  is_adi: string;
  netsim_nokta_no: number | null;
  sozlesme_fiyatlariyla_gerceklesen: number | null;
  netsim_gerceklesen: number | null;   // rozet için: senkronun en son yazdığı değer
  gecici_kabul_tarihi: string | null;
  netsim_son_hakedis_kesif: number | null;
  netsim_son_hakedis_fark: number | null;
  netsim_son_hakedis_tarih: string | null;
  asgari_iscilik_orani: number | null;
  netsim_asgari_iscilik_orani: number | null;   // senkronun en son yazdığı oran
};

/**
 * ASGARİ İŞÇİLİK ORANI — Netsim iş kartından şantiyeye.
 *
 * Oran prim hesabının çarpanı: (sözleşme + ek sözleşme + fiyat farkı) × oran / 100.
 * Netsim'de iş kartında zaten yazılı (K_ASGARI_ISCILIK_ORANI) ve elle girilen değerler
 * onunla birebir aynı çıkıyordu — aynı rakam iki kez giriliyordu.
 *
 * KURAL: Netsim'in değeri YALNIZCA oran boşken ya da oran zaten Netsim kaynaklıyken
 * (gölge alanla eşitken) yazılır. Kullanıcı elle başka bir oran girmişse dokunulmaz;
 * fark şantiye formunda sarı satır olarak gösterilir, sessizce üstüne yazılmaz.
 * Netsim'de oran YOKSA sitedeki değer TEMİZLENMEZ: 04.12.2026'da 140 noktanın yalnız
 * 27'sinde oran dolu, gerisi elle giriliyor.
 */
async function asgariIscilikSenkronu(
  sb: SupabaseClient,
  santiyeler: SantiyeRow[],
  oranlar: Map<number, number>,
): Promise<void> {
  let yazilan = 0, elle = 0;
  for (const s of santiyeler) {
    if (s.netsim_nokta_no == null) continue;
    const netsimOran = oranlar.get(s.netsim_nokta_no);
    if (netsimOran == null || netsimOran <= 0) continue;   // Netsim'de yok → dokunma

    const yama: Record<string, unknown> = {};
    const golge = s.netsim_asgari_iscilik_orani;
    if (!ayni(golge, netsimOran)) yama.netsim_asgari_iscilik_orani = netsimOran;

    // PostgREST numeric'i metin olarak döndürebiliyor ("9.750") — Number'a çevirmeden
    // karşılaştırılırsa oran her turda "değişmiş" sanılır.
    const sitede = s.asgari_iscilik_orani == null ? null : Number(s.asgari_iscilik_orani);
    const bos = sitede == null || sitede === 0 || !Number.isFinite(sitede);
    // "Elle girilmiş" = dolu, gölge alanla tutmuyor ve Netsim'inkiyle de tutmuyor.
    // İlk turda gölge alan boş; o turda Netsim'le aynı olan oranlar ikinci koşuldan
    // geçer, farklı olanlar gerçekten elle girilmiştir.
    const kullaniciEzmis = !bos
      && !(golge != null && ayni(sitede, Number(golge)))
      && !ayni(sitede, netsimOran);

    if (bos || !kullaniciEzmis) {
      if (!ayni(sitede, netsimOran)) {
        console.log(`  ORAN     ${s.is_adi}`);
        console.log(`           asgari işçilik: ${sitede == null ? "—" : sitede} → %${netsimOran}`);
        yama.asgari_iscilik_orani = netsimOran;
        yazilan++;
      }
    } else {
      elle++;
      if (!KISA) {
        console.log(`  ORAN(!)  ${s.is_adi}`);
        console.log(`           sitede %${sitede} elle girilmiş, Netsim %${netsimOran} diyor → dokunulmadı`);
      }
    }

    if (!KURU && Object.keys(yama).length > 0) {
      const { error } = await sb.from("santiyeler").update(yama).eq("id", s.id);
      // Yazılamazsa SÖYLE: sessizce geçilirse oran hiç gelmemiş olur ve prim hesabı
      // çarpanı 0 kalır — iş bütün prim uyarılarının dışına düşer.
      if (error) { console.error(`           HATA: ${error.message}`); if (yama.asgari_iscilik_orani != null) yazilan--; }
    }
  }
  if (yazilan || elle) {
    console.log(`
Asgari işçilik oranı: ${KURU ? "yazılacaktı" : "yazıldı"} ${yazilan}${elle ? `, elle girildiği için atlanan ${elle}` : ""}.`);
  }
}

/**
 * Netsim'de görülen işlem noktalarını kaydet; kayıtta olmayanı "yeni" diye işaretle.
 *
 * Tablo yoksa (SQL henüz çalıştırılmadı) sessizce geçilir — senkronun asıl işi bozulmasın.
 */
/**
 * Bir işlem noktası açıldıktan kaç gün boyunca "yeni" sayılır. Kullanıcı isteği: iş
 * deneyim belgesi sorusu 15 gün geriden başlasın — nokta Netsim'de açıldıktan günler
 * sonra fark edilse de soru hâlâ gelsin.
 */
const GUN_PENCERE = 15;

/**
 * Yeni iş formundaki "son 1 ayda sorulup eklenmemiş işler" listesi bu tablodan okunuyor
 * (lib/supabase/queries/netsim.ts → getSorulanEklenmemisIsler). O listedeki işlerin
 * sözleşme bedeli/İKN/ihale tarihi gibi alanları forma ÖN DOLGU olarak iniyor, bu yüzden
 * taze tutulmaları gerekiyor. Pencere formdaki 30 günden biraz geniş: kenarda kalan iş
 * bilgisiz görünmesin. Yalnız bu kaç satırı tazeliyoruz, tablonun tamamını değil —
 * 139 satırı 15 dakikada bir yazmak boşuna egress.
 */
const BILGI_TAZELEME_GUN = 35;

/**
 * Netsim'de aynı işe ait, uyarıda göstermeye değer alanlar. Hangilerinin alındığı
 * ölçülerek seçildi — 106 gerçek iş noktasında hepsi boş olan alanlar (EKAP belge no,
 * belge tutarı) alınmıyor. "Diğer bilgi" artık işin UZUN ADI için kullanılıyor (dosya başı). Ayrıntı: sql/netsim_yeni_nokta_bilgiler.sql
 */
type NoktaBilgi = {
  kod: string | null;
  sorumlu: string | null;
  is_grubu: string | null;
  sozlesme_bedeli: number | null;
  ek_sozlesme_bedeli: number | null;
  yaklasik_maliyet: number | null;
  ihale_tarihi: string | null;
  ilan_tarihi: string | null;
  ihale_kayit_no: string | null;
  sozlesme_tarihi: string | null;
  isyeri_teslim_tarihi: string | null;
  ortaklik_orani: number | null;
  pilot_firma: string | null;
  asgari_iscilik_orani: number | null;
  yuklenici_firma_id: string | null;
  ortak_girisim: boolean | null;
  firma_adlari: string | null;
};

/**
 * FİRMA EŞLEŞTİRME. Netsim adı kısa yazıyor ("İKİKAT LTD. ŞTİ."), site uzun ("İkikat
 * İnş. Taah. Hayv. San. Ve Tic. Ltd. Şti."); düz metin karşılaştırması tutmaz. Her ad,
 * içinde geçen TANINAN FİRMALARIN kümesine indirgenir ve kümeler birebir karşılaştırılır.
 *
 * Kümeyle çalışmak şart: "İkikat … Tokat Yılmaz …" adi ortaklığı da "İkikat" içeriyor,
 * tek firmalı bir iş onunla eşleşmemeli. Aynı sebeple "Kenan Tugay Ikıkat" bir kişi adı
 * olduğu hâlde "Ikıkat" geçiyor — o yüzden önce o tüketilir.
 *
 * Kullanıcı kararı: küme birebir tutmazsa (ör. Netsim "İKİKAT + KAD-TEM" diyor ama sitede
 * böyle bir ortaklık kaydı yok) pilot firmaya DÜŞÜLMEZ, boş bırakılır — yanlış firmayla
 * kaydedilmesindense kullanıcı elle seçsin.
 */
const FIRMA_ANAHTARLARI: { anahtar: string; kalip: RegExp }[] = [
  // Sıra önemli: "KENANTUGAYIKIKAT" tek parça tüketilir, yoksa IKIKAT de eşleşirdi.
  { anahtar: "kenan_tugay", kalip: /KENANTUGAY(IKIKAT)?/g },
  { anahtar: "kadtem", kalip: /KADTEM/g },
  { anahtar: "atilim", kalip: /ATILIM/g },
  { anahtar: "yilmaz", kalip: /YILMAZ/g },
  { anahtar: "ikikat", kalip: /IKIKAT/g },
];

/** Türkçe harfleri sadeleştirip yalnız harf/rakam bırakır. toLowerCase kullanılmaz. */
function firmaNorm(ad: string): string {
  return ad.toLocaleUpperCase("tr")
    .replace(/[İI]/g, "I").replace(/Ş/g, "S").replace(/Ğ/g, "G")
    .replace(/Ü/g, "U").replace(/Ö/g, "O").replace(/Ç/g, "C")
    .replace(/[^A-Z0-9]/g, "");
}

function firmaKumesi(adlar: string[]): string {
  const bulunan = new Set<string>();
  for (const ad of adlar) {
    let n = firmaNorm(ad);
    for (const { anahtar, kalip } of FIRMA_ANAHTARLARI) {
      if (kalip.test(n)) { bulunan.add(anahtar); n = n.replace(kalip, ""); }
      kalip.lastIndex = 0;
    }
  }
  return [...bulunan].sort().join("+");
}

/** Firebird boş alanları "" ya da 0 olarak veriyor; ikisi de "bilgi yok" demek. */
function metin(v: unknown): string | null {
  const t = v == null ? "" : String(v).trim();
  return t === "" ? null : t;
}
function sayi(v: unknown): number | null {
  const n = Number(v ?? 0);
  return Number.isFinite(n) && n !== 0 ? n : null;
}
function gun(v: unknown): string | null {
  if (!v) return null;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return null;
  // YEREL alanlardan kur. toISOString() kullanılmaz: Firebird tarihi yerel gece yarısı
  // olarak veriyor, UTC'ye çevrilince 3 saat geri gidip ÖNCEKİ güne düşüyordu —
  // 15.09.2026 ihale tarihi 2026-09-14 olarak yazılmıştı.
  const p2 = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}

/** Site firmalarını "firma kümesi → id" olarak hazırlar. Aynı kümeye birden çok kayıt
 *  düşerse hiçbiri seçilmez — hangisi olduğu belirsizken tahmin edilmez. */
async function firmaHaritasi(sb: SupabaseClient): Promise<Map<string, string>> {
  const { data, error } = await sb.from("firmalar").select("id, firma_adi");
  if (error) { console.error("  firmalar okunamadı:", error.message); return new Map(); }
  const sayac = new Map<string, string[]>();
  for (const f of (data ?? []) as { id: string; firma_adi: string }[]) {
    const k = firmaKumesi([f.firma_adi ?? ""]);
    if (!k) continue;
    sayac.set(k, [...(sayac.get(k) ?? []), f.id]);
  }
  const harita = new Map<string, string>();
  for (const [k, idler] of sayac) {
    if (idler.length === 1) harita.set(k, idler[0]);
    else console.error(`  firma kümesi "${k}" ${idler.length} kayda uyuyor — eşleştirilmedi`);
  }
  return harita;
}

async function yeniNoktalariIsaretle(
  sb: SupabaseClient,
  netsimler: { no: number; ad: string; olusturma: string | null; bilgi: NoktaBilgi }[],  // ham alanı burada kullanılmaz
  santiyeler: { netsim_nokta_no: number | null }[],
) {
  const { data: kayitlar, error } = await sb
    .from("netsim_yeni_nokta")
    .select("nokta_no, ad, durum, karar_veren, ilk_gorulme");
  if (error) {
    if (!/netsim_yeni_nokta/.test(error.message)) console.error("  yeni nokta kaydı:", error.message);
    return;
  }
  type Kayit = {
    nokta_no: number; ad: string | null; durum: string;
    karar_veren: string | null; ilk_gorulme: string | null;
  };
  const mevcut = new Map(
    ((kayitlar ?? []) as Kayit[]).map((k) => [Number(k.nokta_no), k]),
  );
  const gorulenler = new Set(mevcut.keys());
  const ilkKurulum = gorulenler.size === 0;
  const bagliNoktalar = new Set(
    santiyeler.map((x) => x.netsim_nokta_no).filter((n): n is number => n != null),
  );

  // YENİ SAYILMA EŞİĞİ: nokta son GUN_PENCERE gün içinde oluşturulmuşsa sorulur. Kayıt
  // tablosunda olmaması tek başına yetmiyor — tabloya sonradan kapsam genişleyince eski
  // noktalar da yeni sanılıyor. Oluşturma zamanı (CTIMESTAMP) kesin ölçüdür.
  const esik = Date.now() - GUN_PENCERE * 86400000;
  const eklenecek = netsimler
    .filter((n) => !gorulenler.has(n.no))
    .map((n) => {
      const yeniMi = n.olusturma != null && new Date(n.olusturma).getTime() >= esik;
      return {
        nokta_no: n.no,
        ad: n.ad,
        // İlk kurulumda, zaten bağlı olanlarda ve eski noktalarda soru sorulmaz.
        durum: (ilkKurulum || bagliNoktalar.has(n.no) || !yeniMi) ? "yoksayildi" : "bekliyor",
        santiye_id: null,
        ...n.bilgi,
      };
    });
  // PENCEREYE SONRADAN GİRENLER. Eşiği büyütmek tek başına yetmiyor: pencereye giren
  // nokta tabloda zaten "yoksayildi" duruyorsa bir daha hiç sorulmaz. Burada geri
  // getirilir — ama yalnız OTOMATİK yoksayılanlar. Kullanıcı "Hayır" dediğinde
  // karar_veren dolar; o kayıtlara dokunulmaz, yoksa reddedilen nokta her senkronda
  // yeniden sorulurdu.
  const geriGetirilecek = ilkKurulum ? [] : netsimler.filter((n) => {
    const k = mevcut.get(n.no);
    if (!k || k.durum !== "yoksayildi" || k.karar_veren != null) return false;
    if (bagliNoktalar.has(n.no)) return false;
    return n.olusturma != null && new Date(n.olusturma).getTime() >= esik;
  });
  for (const n of geriGetirilecek) {
    const { data, error: e } = await sb.from("netsim_yeni_nokta")
      .update({ durum: "bekliyor" }).eq("nokta_no", n.no).select("nokta_no");
    // .select() ŞART: satır yazılmasa da hata gelmiyor.
    if (e || !data?.length) { console.error(`  [${n.no}] geri getirilemedi: ${e?.message ?? "satır yazılmadı"}`); continue; }
    console.log(`
NETSİM'DE YENİ İŞ (${GUN_PENCERE} günlük pencere): [${n.no}] ${n.ad}`);
  }

  // BİLGİLERİ TAZELE. Nokta Netsim'de açıldığı anda sözleşme bedeli, İKN, ihale tarihi
  // henüz girilmemiş oluyor; günler içinde doldurulur. Soru hâlâ ekrandaysa uyarı en son
  // hâli göstersin diye her çalışmada yeniden yazılır.
  // "Hayır" denmiş ama yakın tarihli işler de tazelenir: yeni iş formu onları tekrar
  // soruyor ve bilgilerini forma indiriyor. Bilgi sütunları sonradan açıldığı için eski
  // satırlarda boştu, bu yüzden de ön dolgu boş inerdi.
  const bilgiEsik = Date.now() - BILGI_TAZELEME_GUN * 86400000;
  const bekleyenler = netsimler.filter((n) => {
    const k = mevcut.get(n.no);
    if (!k) return geriGetirilecek.some((g) => g.no === n.no);
    if (k.durum === "bekliyor") return true;
    if (geriGetirilecek.some((g) => g.no === n.no)) return true;
    // Yalnız 'yoksayildi' + kullanıcı kararı: 'reddedildi' (formda da "Hayır" dendi)
    // ve 'eklendi' bir daha hiçbir yerde sorulmuyor, bilgilerini tazelemek boşuna.
    if (k.durum !== "yoksayildi" || k.karar_veren == null || !k.ilk_gorulme) return false;
    return new Date(k.ilk_gorulme).getTime() >= bilgiEsik;
  });
  for (const n of bekleyenler) {
    const { error: e } = await sb.from("netsim_yeni_nokta").update(n.bilgi).eq("nokta_no", n.no);
    if (e) console.error(`  [${n.no}] bilgiler yazılamadı: ${e.message}`);
  }

  // ADI TAZELE. Uzun ad Netsim'e SONRADAN yazılıyor (DIGER_BILGI); kayıt ilk görüldüğünde
  // 40 karakterlik kırpık adla açılmış oluyor. Ad yalnız eklemede yazılsaydı uyarı ve
  // "yeni şantiye" formu kırpık adı göstermeye devam ederdi.
  for (const n of netsimler) {
    const k = mevcut.get(n.no);
    if (!k || !n.ad || k.ad === n.ad) continue;
    const { data, error: e } = await sb.from("netsim_yeni_nokta")
      .update({ ad: n.ad }).eq("nokta_no", n.no).select("nokta_no");
    if (e || !data?.length) console.error(`  [${n.no}] ad güncellenemedi: ${e?.message ?? "satır yazılmadı"}`);
    else console.log(`  AD       [${n.no}] ${k.ad ?? "—"} → ${n.ad}`);
  }

  if (eklenecek.length === 0) return;

  const { error: yazHata } = await sb.from("netsim_yeni_nokta").insert(eklenecek);
  if (yazHata) { console.error("  yeni nokta yazılamadı:", yazHata.message); return; }

  const soruluacak = eklenecek.filter((x) => x.durum === "bekliyor");
  if (ilkKurulum) {
    console.log(`\nNetsim nokta kaydı kuruldu: ${eklenecek.length} mevcut nokta işaretlendi (soru sorulmayacak).`);
  } else if (soruluacak.length > 0) {
    console.log(`\nNETSİM'DE YENİ İŞ: ${soruluacak.length} nokta — ana ekranda sorulacak`);
    for (const x of soruluacak) console.log(`   [${x.nokta_no}] ${x.ad}`);
  }
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error(".env.local'da NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY yok.");
  const sb = createClient(url, key, { auth: { persistSession: false } });

  const { data, error } = await sb
    .from("santiyeler")
    .select("id, is_adi, netsim_nokta_no, sozlesme_fiyatlariyla_gerceklesen, netsim_gerceklesen, gecici_kabul_tarihi, netsim_son_hakedis_kesif, netsim_son_hakedis_fark, netsim_son_hakedis_tarih, asgari_iscilik_orani, netsim_asgari_iscilik_orani")
    .not("netsim_nokta_no", "is", null);
  if (error) throw new Error(error.message);
  const santiyeler = (data ?? []) as SantiyeRow[];

  if (santiyeler.length === 0) {
    console.log("Netsim'e bağlanmış şantiye yok. Önce: npx tsx scripts/netsim-eslestir.ts");
    return;
  }

  // İşçilik takibi satırları (fiyat farkı buraya yazılıyor)
  const { data: itData, error: itErr } = await sb
    .from("iscilik_takibi")
    .select("id, santiye_id, fiyat_farki, netsim_fiyat_farki")
    .eq("silindi", false);
  if (itErr) throw new Error(itErr.message);
  const iscilikMap = new Map<string, { id: string; fiyat_farki: number | null; netsim_fiyat_farki: number | null }>();
  for (const r of (itData ?? []) as { id: string; santiye_id: string; fiyat_farki: number | null; netsim_fiyat_farki: number | null }[]) {
    iscilikMap.set(r.santiye_id, { id: r.id, fiyat_farki: r.fiyat_farki, netsim_fiyat_farki: r.netsim_fiyat_farki });
  }

  // Netsim'deki TÜM işler (hakedişi olsun olmasın) — tutarları LEFT JOIN ile.
  //
  // Hakedişi olmayan işler de alınır: iş kartı Netsim'de açıldığı anda şantiyeye
  // bağlanabilsin, ilk hakediş kesildiğinde tutar kendiliğinden aksın. (Önceden
  // yalnız hakedişi olanlar alınıyordu; Tıp Fakültesi Beceri Laboratuvarı gibi
  // yeni işler bu yüzden ne önerilere ne otomatik eşleştirmeye giriyordu.)
  // Kategori düğümleri (başka noktaların ANA'sı olanlar: İNŞAAT, HARİTA) hariç.
  const db = await fbBagla();
  const toplam = new Map<number, { kesif: number; fark: number }>();
  // nokta → en son hakediş belgesinin tutarları (sorgu tarihe göre sıralı, son yazan kazanır)
  const sonHakedis = new Map<number, { kesif: number; fark: number; tarih: string | null }>();
  const tumIsler: { no: number; ad: string; kesif: number; fark: number }[] = [];
  // BİLDİRİM İÇİN AYRI LİSTE. tumIsler'de "gerçek iş olma şartı" var (sözleşme bedeli ya da
  // hakediş); tutar senkronu için doğru ama yeni nokta HABERİ için yanlış: nokta açıldığı
  // anda ikisi de boş oluyor ve haber hiç gelmiyordu. Burada yalnız kategori düğümleri
  // (altında başka nokta olanlar) elenir; gerisini kullanıcı "Hayır" diyerek eler.
  const tumNoktalar: {
    no: number; ad: string; olusturma: string | null; bilgi: NoktaBilgi;
    /** Netsim'den ham gelen ortak firma adları — eşleştirme sırasında kullanılır. */
    ham: { ortak1: string | null; ortak2: string | null };
  }[] = [];
  try {
    const rows = await fbSorgu(db, `
      SELECT I.ISLEM_NOKTASI_NO AS NOKTA, COALESCE(NULLIF(TRIM(I.DIGER_BILGI), ''), I.ISLEM_NOKTASI_ADI) AS AD,
             COALESCE((
               SELECT SUM(CASE WHEN D.STOK_NO = 39 THEN D.HAM_TUTAR ELSE 0 END)
               FROM ALSADETA D
               JOIN ALSAASIL A ON A.ALISSATIS_NO = D.ALISSATIS_NO
               LEFT JOIN CARIKART C ON C.CARI_NO = A.CARI_NO
               WHERE A.ISLEM_NOKTASI_NO = I.ISLEM_NOKTASI_NO AND A.ISLEM_KODU = 'HAKFAT'
                 AND COALESCE(C.CARI_KOD, '') NOT STARTING WITH 'YON'
             ), 0) AS TAMAMLANAN_KESIF,
             COALESCE((
               SELECT SUM(CASE WHEN D.STOK_NO = 356 THEN D.HAM_TUTAR ELSE 0 END)
               FROM ALSADETA D
               JOIN ALSAASIL A ON A.ALISSATIS_NO = D.ALISSATIS_NO
               LEFT JOIN CARIKART C ON C.CARI_NO = A.CARI_NO
               WHERE A.ISLEM_NOKTASI_NO = I.ISLEM_NOKTASI_NO AND A.ISLEM_KODU = 'HAKFAT'
                 AND COALESCE(C.CARI_KOD, '') NOT STARTING WITH 'YON'
             ), 0) AS FIYAT_FARKI
      FROM ISLMNOKT I
      WHERE I.ISLEM_NOKTASI_NO > 0
        AND NOT EXISTS (
          SELECT 1 FROM ISLMNOKT C WHERE C.ANA_ISLEM_NOKTASI_NO = I.ISLEM_NOKTASI_NO
        )
        -- Gerçek bir İŞ olma şartı: ya sözleşme bedeli girilmiş ya da hakedişi var.
        -- İkisi de yoksa bu bir muhasebe kalemi/gider merkezidir (ör. "TARIM VE
        -- HAYVANCILIK İŞLETMESİ"), şantiyeye bağlanmamalı.
        AND (
          COALESCE(I.K_SOZLESME_BEDELI, 0) > 0
          OR EXISTS (
            SELECT 1 FROM ALSAASIL A2
            WHERE A2.ISLEM_NOKTASI_NO = I.ISLEM_NOKTASI_NO AND A2.ISLEM_KODU = 'HAKFAT'
          )
        )
      ORDER BY I.ISLEM_NOKTASI_NO
    `);
    for (const r of rows) {
      const no = Number(r.NOKTA);
      const kesif = Number(r.TAMAMLANAN_KESIF ?? 0);
      const fark = Number(r.FIYAT_FARKI ?? 0);
      toplam.set(no, { kesif, fark });
      tumIsler.push({ no, ad: String(r.AD ?? "").trim(), kesif, fark });
    }
    // EN SON hakediş belgesi (nokta başına). Belge bazında gruplanır, JS tarafında
    // tarih sırasının SONUNCUSU alınır — böylece Firebird sürümünden bağımsız çalışır.
    // Yalnız keşif tutarı olan belgeler sayılır: sadece fiyat farkı içeren bir belge
    // orana payda olamaz (0'a bölme).
    const belgeler = await fbSorgu(db, `
      SELECT A.ISLEM_NOKTASI_NO AS NOKTA, A.BELGE_TARIHI AS TARIH,
             SUM(CASE WHEN D.STOK_NO = 39  THEN D.HAM_TUTAR ELSE 0 END) AS KESIF,
             SUM(CASE WHEN D.STOK_NO = 356 THEN D.HAM_TUTAR ELSE 0 END) AS FARK
      FROM ALSAASIL A
      JOIN ALSADETA D ON D.ALISSATIS_NO = A.ALISSATIS_NO
      LEFT JOIN CARIKART C ON C.CARI_NO = A.CARI_NO
      WHERE A.ISLEM_KODU = 'HAKFAT'
        AND COALESCE(C.CARI_KOD, '') NOT STARTING WITH 'YON'
      GROUP BY A.ISLEM_NOKTASI_NO, A.ALISSATIS_NO, A.BELGE_TARIHI
      ORDER BY A.ISLEM_NOKTASI_NO, A.BELGE_TARIHI, A.ALISSATIS_NO
    `);
    for (const r of belgeler) {
      const kesif = Number(r.KESIF ?? 0);
      if (kesif <= 0) continue;
      // Firebird DATE'i sürücü YEREL gece yarısı olarak veriyor; toISOString() onu
      // bir gün geriye kaydırıyordu (BELGE_TARIHI 26.10 → "2026-10-25").
      const tarih = r.TARIH ? yerelTarih(new Date(String(r.TARIH))) : null;
      sonHakedis.set(Number(r.NOKTA), { kesif, fark: Number(r.FARK ?? 0), tarih });
    }
    // CTIMESTAMP = noktanın Netsim'de oluşturulma anı. "Yeni mi?" kararı buna dayanır;
    // yoksa kayıt tablosuna sonradan giren ESKİ noktalar da yeni sanılıp ana ekranı
    // dolduruyor (32 nokta birden sorulmuştu).
    const noktaRows = await fbSorgu(db, `
      SELECT I.ISLEM_NOKTASI_NO AS NOKTA, COALESCE(NULLIF(TRIM(I.DIGER_BILGI), ''), I.ISLEM_NOKTASI_ADI) AS AD, I.CTIMESTAMP AS OLUSTURMA,
             I.ISLEM_NOKTASI_KODU AS KOD, I.OZEL_KOD AS SORUMLU, I.K_IS_GRUBU AS IS_GRUBU,
             I.K_SOZLESME_BEDELI AS SOZ_BEDEL, I.K_EKSOZLESME_BEDELI AS EK_BEDEL,
             I.K_YAKLASIK_MALIYET AS YAK_MALIYET,
             I.K_IHALE_TARIHI AS IHALE_T, I.K_IHALE_ILAN_TARIHI AS ILAN_T,
             I.K_IHALE_KAYIT_NUMARASI AS IKN, I.K_SOZLESME_TARIHI AS SOZ_T,
             I.K_ISYERI_TESLIM_TARIHI AS TESLIM_T, I.K_ORTAKLIK_ORANI AS ORTAKLIK,
             I.K_PILOT_FIRMA_ADI AS PILOT, I.K_ASGARI_ISCILIK_ORANI AS ASGARI,
             I.K_FIRMA_ADI_1 AS ORTAK1, I.K_FIRMA_ADI_2 AS ORTAK2
      FROM ISLMNOKT I
      WHERE I.ISLEM_NOKTASI_NO > 0
        AND NOT EXISTS (
          SELECT 1 FROM ISLMNOKT C WHERE C.ANA_ISLEM_NOKTASI_NO = I.ISLEM_NOKTASI_NO
        )
    `);
    for (const r of noktaRows) {
      tumNoktalar.push({
        no: Number(r.NOKTA),
        ad: String(r.AD ?? "").trim(),
        olusturma: r.OLUSTURMA ? new Date(String(r.OLUSTURMA)).toISOString() : null,
        bilgi: {
          kod: metin(r.KOD),
          sorumlu: metin(r.SORUMLU),
          is_grubu: metin(r.IS_GRUBU),
          sozlesme_bedeli: sayi(r.SOZ_BEDEL),
          ek_sozlesme_bedeli: sayi(r.EK_BEDEL),
          yaklasik_maliyet: sayi(r.YAK_MALIYET),
          ihale_tarihi: gun(r.IHALE_T),
          ilan_tarihi: gun(r.ILAN_T),
          ihale_kayit_no: metin(r.IKN),
          sozlesme_tarihi: gun(r.SOZ_T),
          isyeri_teslim_tarihi: gun(r.TESLIM_T),
          ortaklik_orani: sayi(r.ORTAKLIK),
          pilot_firma: metin(r.PILOT),
          asgari_iscilik_orani: sayi(r.ASGARI),
          // Firma eşleştirmesi aşağıda, site firmaları okunduktan sonra doldurulur.
          yuklenici_firma_id: null,
          ortak_girisim: null,
          firma_adlari: null,
        },
        ham: { ortak1: metin(r.ORTAK1), ortak2: metin(r.ORTAK2) },
      });
    }
  } finally {
    db.detach();
  }

  // Ayna tablosunu tazele — form önerisi bunu okuyor. Hata olursa senkron yine de sürer.
  const bagliNoktalar = new Set(santiyeler.map((s) => s.netsim_nokta_no).filter((n): n is number => n != null));
  const { error: aynaHata } = await sb.from("netsim_isler").upsert(
    tumIsler.map((i) => ({
      nokta_no: i.no, ad: i.ad, kesif: i.kesif, fark: i.fark,
      bagli: bagliNoktalar.has(i.no), guncellendi: new Date().toISOString(),
    })),
    { onConflict: "nokta_no" },
  );
  if (aynaHata) console.error(`netsim_isler aynası güncellenemedi: ${aynaHata.message}`);

  // ASGARİ İŞÇİLİK ORANI — iş kartından şantiyeye. Hakedişten bağımsız: hakedişi henüz
  // kesilmemiş işin de oranı gelsin (aşağıdaki döngü hakedişi olmayan noktayı atlıyor).
  const asgariOranlar = new Map<number, number>();
  for (const n of tumNoktalar) {
    const o = n.bilgi.asgari_iscilik_orani;
    if (o != null && o > 0) asgariOranlar.set(n.no, o);
  }
  await asgariIscilikSenkronu(sb, santiyeler, asgariOranlar);

  console.log(`${santiyeler.length} bağlı şantiye, Netsim'de ${toplam.size} tanesinin hakedişi var.${KURU ? "  [KURU ÇALIŞMA — yazma yok]" : ""}\n`);

  const simdi = new Date().toISOString();
  let kesifYazilan = 0, farkYazilan = 0, kilitli = 0, degismeyen = 0, sonHakYazilan = 0;

  for (const s of santiyeler) {
    const t = toplam.get(s.netsim_nokta_no!);
    if (!t) continue;                       // Netsim'de hakedişi yok — dokunma

    // 1) Tamamlanan keşif → sozlesme_fiyatlariyla_gerceklesen
    //
    // netsim_gerceklesen (gölge alan) "Netsim şu an ne diyor"u tutar ve asıl değer
    // değişmese bile güncellenir — rozet bu ikisinin eşitliğine bakıyor. Yoksa zaten
    // güncel olan satırlarda rozet hiç çıkmazdı.
    const yama: Record<string, unknown> = {};
    if (!ayni(s.netsim_gerceklesen, t.kesif)) yama.netsim_gerceklesen = t.kesif;

    // Son hakediş tutarları: Netsim'in salt aynası, kullanıcı elle düzenlemez →
    // geçici kabullü (kilitli) işlerde de tazelenir.
    const sh = sonHakedis.get(s.netsim_nokta_no!);
    if (sh) {
      if (!ayni(s.netsim_son_hakedis_kesif, sh.kesif)) yama.netsim_son_hakedis_kesif = sh.kesif;
      if (!ayni(s.netsim_son_hakedis_fark, sh.fark)) yama.netsim_son_hakedis_fark = sh.fark;
      if (s.netsim_son_hakedis_tarih !== sh.tarih) yama.netsim_son_hakedis_tarih = sh.tarih;
      if ("netsim_son_hakedis_kesif" in yama || "netsim_son_hakedis_fark" in yama || "netsim_son_hakedis_tarih" in yama) {
        sonHakYazilan++;
        if (!KISA) {
          const oran = sh.kesif > 0 ? ((sh.fark / sh.kesif) * 100).toFixed(2).replace(".", ",") : "—";
          console.log(`  SON HAK. ${s.is_adi}`);
          console.log(`           ${sh.tarih ?? "—"}: ${fmt(sh.kesif)} bedel / ${fmt(sh.fark)} fark → %${oran}`);
        }
      }
    }

    if (s.gecici_kabul_tarihi && Number(s.sozlesme_fiyatlariyla_gerceklesen ?? 0) === 0 && t.kesif > 0) {
      // KİLİTLİ AMA BOŞ. Kilit, geçici kabulde donmuş tutarı Netsim'in sonraki
      // hareketlerinden korumak için var; ortada tutar yokken koruyacak bir şey de yok.
      // Elle girmek için geçici kabul tarihini silip tutarı yazıp tarihi geri koymak
      // gerekiyordu — tek iş için (Tokat Huzurevi) üç adımlık zahmet.
      console.log(`  BOŞTU    ${s.is_adi}`);
      console.log(`           geçici kabullü ama tutar boştu → Netsim'den yazıldı: ${fmt(t.kesif)}`);
      yama.sozlesme_fiyatlariyla_gerceklesen = t.kesif;
      yama.netsim_son_senkron = simdi;
      kesifYazilan++;
    } else if (s.gecici_kabul_tarihi) {
      if (!ayni(s.sozlesme_fiyatlariyla_gerceklesen, t.kesif)) {
        if (!KISA) {
          console.log(`  KİLİTLİ  ${s.is_adi}`);
          console.log(`           geçici kabul yapılmış → dokunulmadı (site: ${fmt(s.sozlesme_fiyatlariyla_gerceklesen ?? 0)} / Netsim: ${fmt(t.kesif)})`);
        }
        kilitli++;
      }
    } else if (ayni(s.sozlesme_fiyatlariyla_gerceklesen, t.kesif)) {
      degismeyen++;
    } else {
      console.log(`  KEŞİF    ${s.is_adi}`);
      console.log(`           ${fmt(s.sozlesme_fiyatlariyla_gerceklesen ?? 0)} → ${fmt(t.kesif)}`);
      yama.sozlesme_fiyatlariyla_gerceklesen = t.kesif;
      yama.netsim_son_senkron = simdi;
      kesifYazilan++;
    }

    if (!KURU && Object.keys(yama).length > 0) {
      const { error: e } = await sb.from("santiyeler").update(yama).eq("id", s.id);
      if (e) { console.error(`           HATA: ${e.message}`); if (yama.sozlesme_fiyatlariyla_gerceklesen != null) kesifYazilan--; }
    }

    // 2) Fiyat farkı → iscilik_takibi.fiyat_farki
    const it = iscilikMap.get(s.id);
    if (!it) continue;                      // işçilik takibi kaydı yoksa atla

    const itYama: Record<string, unknown> = {};
    if (!ayni(it.netsim_fiyat_farki, t.fark)) itYama.netsim_fiyat_farki = t.fark;

    if (!ayni(it.fiyat_farki, t.fark)) {
      console.log(`  FARK     ${s.is_adi}`);
      console.log(`           ${fmt(it.fiyat_farki ?? 0)} → ${fmt(t.fark)}`);
      itYama.fiyat_farki = t.fark;
      farkYazilan++;
    }

    if (!KURU && Object.keys(itYama).length > 0) {
      const { error: e } = await sb.from("iscilik_takibi").update(itYama).eq("id", it.id);
      if (e) { console.error(`           HATA: ${e.message}`); if (itYama.fiyat_farki != null) farkYazilan--; }
    }
  }

  // ── YENİ AÇILAN İŞLEM NOKTALARINI YAKALA ─────────────────────────────────────
  // Netsim'de yeni iş açıldığında sitede karşılığı yoksa fark edilmiyordu: hakedişler
  // Netsim'de işleniyor ama iş sitede hiç görünmüyor. Gördüğümüz her nokta bir kez
  // kaydedilir; kayıtta OLMAYAN bir nokta çıkarsa "yeni açılmış" sayılır ve ana ekranda
  // sorulur (components/shared/netsim-yeni-is-hatirlatma.tsx).
  //
  // İLK ÇALIŞMADA hepsi "yoksayildi" yazılır — bugüne kadarki 64 bağsız nokta ana ekranı
  // doldurmasın. Soru yalnız son GUN_PENCERE gün içinde AÇILMIŞ noktalar için gelir.
  if (!KURU) {
    const harita = await firmaHaritasi(sb);
    for (const n of tumNoktalar) {
      const adlar = [n.bilgi.pilot_firma, n.ham.ortak1, n.ham.ortak2].filter((x): x is string => !!x);
      if (adlar.length === 0) continue;
      n.bilgi.firma_adlari = adlar.join(" + ");
      n.bilgi.ortak_girisim = adlar.length > 1;
      n.bilgi.yuklenici_firma_id = harita.get(firmaKumesi(adlar)) ?? null;
    }
    await yeniNoktalariIsaretle(sb, tumNoktalar, santiyeler);
  }

  console.log(`\n${KURU ? "Yazılacaktı" : "Yazıldı"}: ${kesifYazilan} tamamlanan keşif, ${farkYazilan} fiyat farkı, ${sonHakYazilan} son hakediş.`);
  if (degismeyen) console.log(`Zaten güncel: ${degismeyen}`);
  if (kilitli) console.log(`Geçici kabul nedeniyle atlanan: ${kilitli} (elle güncellemek gerekirse şantiye formundan)`);
}

main().catch((e) => { console.error(e); process.exit(1); });
