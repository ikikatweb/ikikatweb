// Tarayıcı tarafı Supabase client - Client component'larda kullanılır
import { createBrowserClient } from "@supabase/ssr";
import { sistemBasarili, sistemHatasi, koddanTur } from "@/lib/supabase/sistem-durumu";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

// İSTEK ZAMAN AŞIMI — telefonda "her yer gri kalıyor" sorununun çaresi.
//
// Mobil tarayıcılar arka plandaki sekmeyi DONDURUYOR. Uyandığında, donmadan önce
// başlatılmış fetch'ler bazen ne çözülüyor ne de hata veriyor: sonsuza kadar asılı
// kalıyorlar. Ana ekran verilerini Promise.all ile topluca çektiği için TEK asılı istek
// bütün grubu kilitliyor; `finally { setLoading(false) }` hiç çalışmıyor ve iskelet
// (gri kutular) kalıcı oluyor. Sayfayı komple kapatıp açmak düzeltiyordu çünkü yeni
// sayfa yeni istekler açıyor.
//
// Çözüm isteğin kendisinde: belli süre sonra iptal edilir, sorgu HATA döner, çağıran
// taraftaki mevcut `.catch(...)` + `finally` zincirleri çalışır ve ekran kilitlenmez.
// 30 sn bilerek geniş: normal sorgular 1-2 sn; bu sınır yalnız gerçekten asılı kalana
// dokunur, ağır Arvento sorgularını kesmez.
const ISTEK_ZAMAN_ASIMI_MS = 30_000;

function zamanAsimliFetch(girdi: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  // Çağıranın kendi sinyali varsa ona dokunma (iptal mantığı bozulmasın).
  //
  // SİSTEM DURUMU BURADA ÖLÇÜLMEZ: çağıran isteği kendi iptal etmiş olabilir (bileşen
  // ekrandan kalkınca). Onu "sistem cevap vermiyor" saymak yanlış şerit açardı.
  if (init?.signal) return fetch(girdi, init);
  // AbortSignal.timeout eski iOS Safari'de yok → AbortController ile aynı işi yap.
  const kontrolcu = new AbortController();
  const sayac = setTimeout(() => kontrolcu.abort(), ISTEK_ZAMAN_ASIMI_MS);
  return fetch(girdi, { ...init, signal: kontrolcu.signal })
    .then((cevap) => {
      // SESSİZ HATA YOK — ARAYÜZ TARAFI. Sunucu arıza kodu döndüyse panel bunu
      // kullanıcıya söylemeli; yoksa liste "Veri yok" diye boş açılıyor ve veriler
      // silinmiş sanılıyor (bkz. lib/supabase/sistem-durumu.ts).
      const tur = koddanTur(cevap.status);
      if (tur) sistemHatasi(tur, cevap.status);
      else sistemBasarili();
      return cevap;
    })
    .catch((hata: unknown) => {
      // İstek hiç cevaplanmadı: ağ koptu ya da 30 saniyede dönmedi.
      sistemHatasi("cevapsiz", 0);
      throw hata;
    })
    .finally(() => clearTimeout(sayac));
}

// AYNI ANDA UÇAN AYNI İSTEĞİ BİRLEŞTİR.
//
// Ana ekranda onlarca bağımsız widget var ve çoğu aynı yardımcı tabloları kendi başına
// çekiyor: açılışta şantiyeler 15, tanımlamalar 6 kez isteniyordu. Telefonda bunların
// her biri ayrı bir tur demek; sayfa gri kutularda bekliyordu.
//
// Burada ÖNBELLEK YOK: yalnız HÂLÂ CEVABI GELMEMİŞ, birebir aynı GET isteği paylaşılır.
// Cevap gelir gelmez kayıt silinir, sonraki istek yeniden sunucuya gider — yani veri
// bayatlamaz, "güncelle" düğmeleri eskisi gibi taze veri çeker.
const ucusanIstekler = new Map<string, Promise<Response>>();

function istekAnahtari(girdi: RequestInfo | URL, init?: RequestInit): string | null {
  const yontem = (init?.method ?? "GET").toUpperCase();
  if (yontem !== "GET") return null;                       // yazma isteği asla birleştirilmez
  const adres = typeof girdi === "string" ? girdi : girdi instanceof URL ? girdi.toString() : girdi.url;
  if (!adres) return null;
  // Başlıklar cevabı değiştirir: sayfalama (Range), sayım/tekil satır (Prefer, Accept).
  const b = new Headers(init?.headers ?? {});
  const ayirt = ["range", "prefer", "accept", "accept-profile", "authorization"]
    .map((h) => `${h}=${b.get(h) ?? ""}`)
    .join("|");
  return `${adres}\n${ayirt}`;
}

function birlestirenFetch(girdi: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const anahtar = istekAnahtari(girdi, init);
  if (!anahtar) return zamanAsimliFetch(girdi, init);

  const ucusan = ucusanIstekler.get(anahtar);
  // Gövde bir kez okunabilir: her çağırana kendi kopyası verilir.
  if (ucusan) return ucusan.then((c) => c.clone());

  const soz = zamanAsimliFetch(girdi, init);
  ucusanIstekler.set(anahtar, soz);
  void soz.finally(() => { ucusanIstekler.delete(anahtar); });
  return soz.then((c) => c.clone());
}

// OTURUM KİLİDİ — "Lock broken by another request with the 'steal' option" hatasının çaresi.
//
// supabase-js, oturum anahtarını yenilerken tarayıcının Web Locks kilidini alıyor ki iki
// sekme aynı anda yenileyip birbirinin anahtarını geçersiz kılmasın. 2.101'den itibaren
// kilidi 5 saniyede alamazsa "sahipsiz kalmış" varsayıp ÇALIYOR (steal). Çalınan kilidi
// tutan isteğin sözü AbortError ile patlıyor ve o sırada bekleyen sorgu hata döndürüyor.
//
// Ana ekran açılışta onlarca sorgu birden atıyor; yavaş bir açılışta 5 saniye kolayca
// aşılıyor ve rastgele bir kutu "okunamadı" diyordu — sayfa yenilenince düzeliyor, çünkü
// sebep veride değil yarışta (05.12.2026, kullanıcı bildirdi: "arada sırada çıkıyor").
//
// supabase-js lockAcquireTimeout'u dışarı AÇMIYOR (SupabaseClient yalnız `lock` seçeneğini
// geçiriyor), bu yüzden kilidin kendisi burada veriliyor: ÇALMA YOK, sıraya girilir ve
// beklenir. Sonsuza kadar beklemez — kilidin koruduğu iş bir ağ isteğidir ve yukarıdaki
// zaman aşımı (ISTEK_ZAMAN_ASIMI_MS) onu en geç 30 saniyede sonlandırır. Sekme kapanırsa
// tarayıcı kilidi kendiliğinden bırakır.
async function oturumKilidi<R>(ad: string, _sure: number, fn: () => Promise<R>): Promise<R> {
  const kilitler = globalThis.navigator?.locks;
  // Web Locks yoksa (eski Safari) kilitsiz çalış — eski supabase davranışı buydu.
  if (!kilitler?.request) return await fn();
  return (await kilitler.request(ad, { mode: "exclusive" }, async () => await fn())) as R;
}

export function createClient() {
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      "Supabase bağlantı bilgileri eksik. .env.local dosyasını kontrol edin."
    );
  }

  return createBrowserClient(supabaseUrl, supabaseAnonKey, {
    global: { fetch: birlestirenFetch },
    auth: { lock: oturumKilidi },
  });
}
