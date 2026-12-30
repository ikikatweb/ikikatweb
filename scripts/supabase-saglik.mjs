// SUPABASE SAĞLIK NÖBETÇİSİ — servisler düşerse haber ver.
//
// 30.12.2026: Supabase panelinde "Unhealthy" rozeti, PostgREST ve Auth kırmızı, %0,0
// Success Rate ve 11 hata göründü. Servisler aslında çalışıyordu; soğuk başlangıçtı ve
// bir saat içinde kendiliğinden toparladı. Ama bunu ANLAMANIN TEK YOLU elle yoklamaktı:
// panel rozeti gecikmeli, Management API jetonumuzda günlük okuma izni yok.
//
// Asıl tehlike bu değil. Hafızadaki iki olay şunu gösteriyor: Supabase düştüğünde panel
// YANLIŞ ŞEY SÖYLÜYOR — kota aşımında giriş "şifre hatalı" dedi, veri gelmeyince liste
// hatasız boş göründü. Yani arıza, arıza gibi görünmüyor. Bu nöbetçi o boşluğu kapatır:
// 15 dakikada bir dört ucu yoklar, bozulursa yöneticilere telefon bildirimi gider.
//
// NİYE OTOMATİK RESTART YOK: (1) soğuk başlangıç sırasında restart atmak işi uzatır —
// bugünkü olayda zarar verirdi; (2) jetonda project_admin izni yok, API restart atamaz;
// (3) kendi kendine restart atan bir nöbetçi, arıza sürerse döngüye girer. Restart insan
// kararı; nöbetçinin işi haber vermek.
//
// Çalıştırma: node scripts/supabase-saglik.mjs   (scripts\supabase-saglik.bat içinden)
// Çıkış kodu 0 = her şey yolunda, 1 = sorun var (.bat gorev-hata-bildir'i çağırır).
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const kok = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = Object.fromEntries(
  fs.readFileSync(path.join(kok, ".env.local"), "utf8").split(/\r?\n/)
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
);
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = env.SUPABASE_SERVICE_ROLE_KEY;

// Soğuk başlangıçta ilk çağrı 4 saniye sürebiliyor (30.12.2026 ölçümü). Zaman aşımı ona
// göre geniş: yavaşlık arıza değil, CEVAPSIZLIK arıza.
const ZAMAN_ASIMI_MS = 20_000;
// Yavaşlık arıza değil ama iz bırakmalı: bu eşiğin üstü log'a "yavas" diye yazılır.
const YAVAS_MS = 3_000;
// Tek tük 4xx normal (yanlış şifre, süresi dolmuş jeton). Bu sayının üstüne çıkan YENİ
// 5xx bildirim sebebidir — 5xx sunucunun kendi hatası, kullanıcının değil.
const BES_YUZ_ESIK = 10;

const DURUM_DOSYA = path.join(kok, "logs", ".supabase-saglik-durum.json");
const LOG_DOSYA = path.join(kok, "logs", "supabase-saglik.log");

async function yokla(ad, url, baslik) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { headers: baslik, signal: AbortSignal.timeout(ZAMAN_ASIMI_MS) });
    await r.text();
    return { ad, ok: r.ok, kod: r.status, ms: Date.now() - t0 };
  } catch (e) {
    return { ad, ok: false, kod: 0, ms: Date.now() - t0, hata: e.name === "TimeoutError" ? "zaman asimi" : e.message };
  }
}

/** Prometheus metrik ucundan HTTP durum sayaçlarını oku.
 *  BU UÇ SERVICE_ROLE ANAHTARIYLA AÇILIR — Management API jetonu gerekmiyor; günlük
 *  okuma izni olmadığı için hataları görmenin tek yolu burası (30.12.2026). */
async function durumSayaclari() {
  const yetki = "Basic " + Buffer.from("service_role:" + KEY).toString("base64");
  const r = await fetch(`${URL_}/customer/v1/privileged/metrics`,
    { headers: { Authorization: yetki }, signal: AbortSignal.timeout(ZAMAN_ASIMI_MS) });
  if (!r.ok) throw new Error(`metrik ucu ${r.status}`);
  const metin = await r.text();
  const say = {};
  for (const satir of metin.split("\n")) {
    if (!satir.startsWith("http_status_codes_total{")) continue;
    const etiket = satir.slice(satir.indexOf("{") + 1, satir.lastIndexOf("}"));
    const deger = Number(satir.slice(satir.lastIndexOf("}") + 1).trim());
    const al = (a) => (etiket.match(new RegExp(`${a}="([^"]*)"`)) ?? [])[1] ?? "";
    const anahtar = `${al("service_type")} ${al("code")} ${al("http_route")}`;
    say[anahtar] = (say[anahtar] ?? 0) + (Number.isFinite(deger) ? deger : 0);
  }
  return say;
}

function logYaz(satir) {
  // İlk yazmada UTF-8 BOM: BOM'suz dosyayı PowerShell 5.1 ANSI sanıp Türkçe harfleri bozuyor.
  if (!fs.existsSync(LOG_DOSYA)) fs.writeFileSync(LOG_DOSYA, "\uFEFF", "utf8");
  fs.appendFileSync(LOG_DOSYA, satir + "\n", "utf8");
  // Sınırsız büyümesin: son 2000 satır yeter (15 dakikada bir → ~20 günlük geçmiş).
  const tum = fs.readFileSync(LOG_DOSYA, "utf8").split("\n");
  if (tum.length > 2400) fs.writeFileSync(LOG_DOSYA, "\uFEFF" + tum.slice(-2000).join("\n"), "utf8");
}

const damga = new Date().toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" });
const sorunlar = [];

// ── 1) Uçları yokla ─────────────────────────────────────────────────────────
const yetkili = { apikey: KEY, Authorization: `Bearer ${KEY}` };
const sonuclar = await Promise.all([
  yokla("PostgREST", `${URL_}/rest/v1/kullanicilar?select=id&limit=1`, yetkili),
  yokla("Auth", `${URL_}/auth/v1/health`, { apikey: KEY }),
  yokla("Storage", `${URL_}/storage/v1/bucket`, yetkili),
  yokla("Site", "https://ikikat.net", {}),
]);
for (const s of sonuclar) {
  if (!s.ok) sorunlar.push(`${s.ad} CEVAP VERMIYOR (${s.hata ?? "kod " + s.kod})`);
}
const ozet = sonuclar.map((s) => `${s.ad}=${s.ok ? s.kod : (s.hata ?? s.kod)}/${s.ms}ms${s.ok && s.ms > YAVAS_MS ? " yavas" : ""}`).join(" · ");

// ── 2) Hata sayaçlarını oku, bir önceki ölçümle farkını al ──────────────────
// Sayaçlar servis açılışından beri birikir; servis yeniden başlayınca SIFIRLANIR. Yeni
// değer eskisinden küçükse fark hesaplanmaz, "sayac sifirlandi" denir — eksi sayı yazıp
// hata yokmuş gibi görünmesin.
let hataSatiri = "";
let yeniSayac = null;
try {
  yeniSayac = await durumSayaclari();
  let eski = null;
  try { eski = JSON.parse(fs.readFileSync(DURUM_DOSYA, "utf8")).sayac ?? null; } catch { eski = null; }
  if (eski) {
    const artan = [];
    let yeni5xx = 0;
    for (const [anahtar, deger] of Object.entries(yeniSayac)) {
      const [, kod] = anahtar.split(" ");
      if (!/^[45]/.test(kod)) continue;
      const onceki = eski[anahtar] ?? 0;
      const fark = deger - onceki;
      if (fark <= 0) continue;              // sıfırlanma ya da değişmemiş
      artan.push(`${anahtar} +${fark}`);
      if (kod.startsWith("5")) yeni5xx += fark;
    }
    hataSatiri = artan.length ? `yeni hata: ${artan.join(", ")}` : "yeni hata yok";
    if (yeni5xx >= BES_YUZ_ESIK) sorunlar.push(`son kontrolden beri ${yeni5xx} adet 5xx sunucu hatasi`);
  } else {
    hataSatiri = "ilk olcum (karsilastirilacak onceki deger yok)";
  }
} catch (e) {
  // SESSİZ GEÇME: sayaç okunamıyorsa bunu da bildir, "hata yok" sanılmasın.
  hataSatiri = `metrik okunamadi: ${e.message}`;
  sorunlar.push(`hata sayaclari okunamadi (${e.message})`);
}

// ── 3) Yaz ve sonucu bildir ─────────────────────────────────────────────────
logYaz(`${damga} | ${sorunlar.length ? "SORUN" : "iyi"} | ${ozet} | ${hataSatiri}`);
if (yeniSayac) {
  try {
    fs.writeFileSync(DURUM_DOSYA, JSON.stringify({ tarih: new Date().toISOString(), sayac: yeniSayac }), "utf8");
  } catch { /* durum dosyası yazılamazsa bir sonraki ölçüm "ilk ölçüm" sayılır; log'da görünür */ }
}

console.log(ozet);
console.log(hataSatiri);
if (sorunlar.length) {
  console.error("SORUN: " + sorunlar.join(" | "));
  process.exit(1);
}
console.log("Supabase saglikli.");
