// YEREL TAM YEDEK — bu makinede Görev Zamanlayıcı ile haftalık çalışır.
//
// Neden yerel: web'deki /api/yedek Vercel'in süre/boyut limitine takılıyor (tek başına
// arac_arvento_guzergah ~57 MB ve ~70 sn). Bu script aynı JSON formatını üretir ama
// limit yok — tüm tabloları ve tüm Storage dosyalarını eksiksiz indirir.
//
// Çalıştırma (proje klasöründe):
//   npx tsx scripts/yedek-al.ts               → veritabanı + dosyalar
//   npx tsx scripts/yedek-al.ts --sadece-db   → sadece veritabanı JSON'u
//   npx tsx scripts/yedek-al.ts --sadece-dosya→ sadece Storage dosyaları
//
// Çıktı (varsayılan C:\ikikatweb-yedek, YEDEK_KLASOR ile değiştirilebilir):
//   db\ikikatweb-yedek-YYYY-MM-DD_HH-mm.json   → haftalık anlık görüntü (son 8 tanesi saklanır)
//   gunluk\<tablo>\YYYY-MM-DD.json             → GÜN AYNASI; ağır GPS sütunu burada, bir kez iner
//   dosyalar\<bucket>\<yol>                    → Storage AYNASI; sadece yeni/değişen dosyalar iner
//   yedek.log                                  → her çalışmanın özeti
//
// GERİ YÜKLERKEN: haftalık JSON satırın özetini taşır (plaka, tarih, mesafe, nokta sayısı),
// GPS noktaları gunluk\ klasöründeki gün dosyalarındadır — ikisi birlikte tam veridir.
//
// ŞİFRELEME: YEDEK_SIFRE_ANAHTARI tanımlıysa veritabanı anlık görüntüsü ve Storage aynası
// AES-256-GCM ile şifreli yazılır (.enc). İçlerinde TC kimlik, ad-soyad, telefon, kasa slipi,
// iş deneyim belgesi var; klasöre erişen herkesin her şeyi okuyabilmesi KVKK açığıydı.
// Çözmek için: npx tsx scripts/yedek-coz.ts <dosya.enc>
// Anahtar tanımsızsa yedek ESKİSİ GİBİ düz yazılır ve log'a büyük uyarı düşer — yedek
// alınmaması, şifresiz alınmasından daha kötü olurdu.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  yedekKapsami, YEDEK_DISI, PARCA_BOYUTU, OZEL_PARCA, TAVAN_SATIR,
  BUCKET_DISI, YEDEK_BUCKET_LISTESI, GUN_AYNASI, TAZE_GUN,
} from "@/lib/yedek/kapsam";
import { anahtarVar, sifreliYazici, sifreliYaz, SIFRELI_UZANTI, SIFRE_EK_BAYT } from "@/lib/yedek/sifre";
import { yerelTarih } from "@/lib/utils/tarih";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const kok = path.resolve(__dirname, "..");

// .env.local'i process.env'e yükle (zaten tanımlıysa üzerine yazma)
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

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANAHTAR = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL_ || !ANAHTAR) throw new Error(".env.local'da NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY yok.");
const BASLIK = { apikey: ANAHTAR, Authorization: `Bearer ${ANAHTAR}` };

const HEDEF = process.env.YEDEK_KLASOR || "C:\\ikikatweb-yedek";
const SAKLANACAK_YEDEK = 8;               // kaç haftalık JSON saklansın
const sadeceDb = process.argv.includes("--sadece-db");
const sadeceDosya = process.argv.includes("--sadece-dosya");

const zaman = () => new Date().toLocaleString("tr-TR");
const satirlar: string[] = [];
function log(mesaj: string) {
  const s = `${zaman()} | ${mesaj}`;
  console.log(s);
  satirlar.push(s);
}
const mb = (bayt: number) => `${(bayt / 1024 / 1024).toFixed(1)} MB`;

// ── 1) Veritabanı → tek JSON (akış halinde yazılır, bellekte birikmez) ──────────
async function veritabaniYedegi(): Promise<{ dosya: string; boyut: number; hata: number }> {
  const klasor = path.join(HEDEF, "db");
  fs.mkdirSync(klasor, { recursive: true });
  const t = new Date();
  const damga = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}_${String(t.getHours()).padStart(2, "0")}-${String(t.getMinutes()).padStart(2, "0")}`;
  const cikti = path.join(klasor, `ikikatweb-yedek-${damga}.json`);
  // ELEKTRİK KESİNTİSİ GÜVENLİĞİ: önce ".yaziliyor" uzantısıyla yaz, ancak dosya EKSİKSİZ
  // bittiğinde nihai ada taşı. Kesinti olursa geriye adı ".yaziliyor" olan yarım dosya kalır —
  // tam görünen ama içi eksik bir yedekle karıştırılamaz. Önceki çalışmadan kalmış yarımları da temizle.
  const gecici = `${cikti}.yaziliyor`;
  for (const eskiYarim of fs.readdirSync(klasor).filter((d) => d.endsWith(".yaziliyor"))) {
    try { fs.unlinkSync(path.join(klasor, eskiYarim)); log(`  yarim kalmis yedek silindi: ${eskiYarim}`); } catch { /* yoksay */ }
  }
  // Şifreli mod: aynı akış mantığı, araya AES-256-GCM giriyor (bellekte birikmez).
  const sifreli = anahtarVar();
  const sYazici = sifreli ? sifreliYazici(gecici) : null;
  const akis = sifreli ? null : fs.createWriteStream(gecici, { encoding: "utf8" });
  const yaz = (metin: string) =>
    sYazici ? sYazici.yaz(metin)
            : new Promise<void>((coz, hata) => { akis!.write(metin, (e) => (e ? hata(e) : coz())); });

  const hatalar: { tablo: string; hata: string }[] = [];
  const uyarilar: string[] = [];
  const satirSayilari: Record<string, number> = {};

  // KAPSAM CANLI OKUNUR — elle liste yok. Veritabanındaki her gerçek tablo yedeğe girer;
  // siteye yeni tablo eklenince hiçbir yere bir şey yazmak gerekmez (28.11.2026).
  const kapsam = await yedekKapsami(URL_!, ANAHTAR!);
  uyarilar.push(...kapsam.uyarilar);
  log(`Kapsam: ${kapsam.tablolar.length} tablo (kaynak: ${kapsam.kaynak})`);

  await yaz('{"veriler":{');
  let ilk = true;
  for (const { ad: tablo, idVar } of kapsam.tablolar) {
    await yaz(`${ilk ? "" : ","}${JSON.stringify(tablo)}:[`);
    ilk = false;
    let sayi = 0;
    let offset = 0;
    // TAVAN_SATIR aşılamaz: aşılırsa dönen satır istenenden az olur, aşağıdaki
    // "parca.length < parcaBoyutu" bunu tablo bitti sanıp SESSİZCE yarıda keser.
    let parcaBoyutu = Math.min(TAVAN_SATIR, OZEL_PARCA[tablo] ?? PARCA_BOYUTU);
    // Gün aynası olan tablolarda ağır sütun ATLANIR (ayrı gün dosyalarında duruyor).
    const ayna = GUN_AYNASI[tablo];
    const secim = ayna ? await hafifSecim(tablo, ayna.agirSutun) : "*";
    if (ayna) parcaBoyutu = Math.min(TAVAN_SATIR, PARCA_BOYUTU);   // ağır sütun yokken büyük parça sorun değil
    // SIRALI sayfalama: sırasız offset sayfalamasında PostgREST satır atlayıp
    // tekrarlayabiliyor — yedekte bu sessiz veri kaybı demek.
    const sira = idVar === false ? "" : "&order=id";
    try {
      while (true) {
        const r = await fetch(`${URL_}/rest/v1/${tablo}?select=${secim}${sira}&offset=${offset}&limit=${parcaBoyutu}`, { headers: BASLIK });
        if (!r.ok) {
          // Ağır tablolarda 500 gelebiliyor → parçayı küçültüp yeniden dene.
          if (r.status >= 500 && parcaBoyutu > 10) { parcaBoyutu = Math.max(10, Math.floor(parcaBoyutu / 4)); continue; }
          throw new Error(`HTTP ${r.status} — ${(await r.text()).slice(0, 200)}`);
        }
        const parca = (await r.json()) as unknown[];
        for (const kayit of parca) { await yaz(`${sayi ? "," : ""}${JSON.stringify(kayit)}`); sayi++; }
        if (parca.length < parcaBoyutu) break;
        offset += parcaBoyutu;
        if (offset > 1_000_000) break;
      }
    } catch (e) {
      hatalar.push({ tablo, hata: e instanceof Error ? e.message : String(e) });
      log(`  HATA ${tablo}: ${e instanceof Error ? e.message : String(e)}`);
    }
    satirSayilari[tablo] = sayi;
    await yaz("]");
  }

  const meta = {
    proje: "ikikatweb",
    yedek_tarihi: t.toISOString(),
    kaynak: "yerel (scripts/yedek-al.ts)",
    kapsam_kaynagi: kapsam.kaynak,   // canli | sema | bilinen
    toplam_tablo: kapsam.tablolar.length,
    basarili_tablo: kapsam.tablolar.length - hatalar.length,
    toplam_satir: Object.values(satirSayilari).reduce((s, n) => s + n, 0),
    yedek_disi: YEDEK_DISI,
    hatalar,
    uyarilar,
    tablo_satir_sayilari: satirSayilari,
  };
  await yaz(`},"meta":${JSON.stringify(meta)}}`);
  if (sYazici) await sYazici.bitir();
  else await new Promise<void>((coz) => akis!.end(coz));
  const nihai = sifreli ? cikti + SIFRELI_UZANTI : cikti;
  fs.renameSync(gecici, nihai); // dosya TAM → nihai adına al (bu satıra kadar gelen yedek eksiksizdir)

  const boyut = fs.statSync(nihai).size;
  log(`Veritabanı: ${meta.toplam_satir.toLocaleString("tr-TR")} satır / ${kapsam.tablolar.length} tablo → ${path.basename(nihai)} (${mb(boyut)})${sifreli ? " [şifreli]" : ""}`);
  if (!sifreli) log("  UYARI: YEDEK_SIFRE_ANAHTARI tanımsız — yedek DÜZ METİN yazıldı (TC kimlik dahil her şey açık).");
  for (const u of uyarilar) log(`  UYARI: ${u}`);

  // Eski yedekleri temizle (en yeni SAKLANACAK_YEDEK tanesi kalsın)
  const eskiler = fs.readdirSync(klasor)
    .filter((d) => d.endsWith(".json") || d.endsWith(`.json${SIFRELI_UZANTI}`))
    .sort().reverse().slice(SAKLANACAK_YEDEK);
  for (const d of eskiler) { fs.unlinkSync(path.join(klasor, d)); log(`  eski yedek silindi: ${d}`); }

  return { dosya: nihai, boyut, hata: hatalar.length };
}

/** Bir tablonun sütun adlarını okuyup ağır olanı çıkarır → PostgREST select listesi. */
async function hafifSecim(tablo: string, agirSutun: string): Promise<string> {
  const r = await fetch(`${URL_}/rest/v1/${tablo}?select=*&limit=1`, { headers: BASLIK });
  if (!r.ok) return "*";
  const [ornek] = (await r.json()) as Record<string, unknown>[];
  const sutunlar = Object.keys(ornek ?? {}).filter((k) => k !== agirSutun);
  return sutunlar.length ? sutunlar.join(",") : "*";
}

// ── 1b) Gün aynası: ağır tabloların GPS noktaları gün gün, bir kez indirilir ────
async function gunAynasi(): Promise<{ yeniGun: number; atlanan: number; bayt: number; hata: number }> {
  let yeniGun = 0, atlanan = 0, bayt = 0, hata = 0;
  const bugun = new Date();
  const tazeSinir = yerelTarih(new Date(bugun.getTime() - TAZE_GUN * 86400000));

  for (const [tablo, { gunSutunu, agirSutun }] of Object.entries(GUN_AYNASI)) {
    const klasor = path.join(HEDEF, "gunluk", tablo);
    fs.mkdirSync(klasor, { recursive: true });

    // Hangi günler var? Yalnız gün sütunu çekilir — bu liste birkaç on KB.
    const gunler = new Set<string>();
    let offset = 0;
    try {
      while (true) {
        const r = await fetch(`${URL_}/rest/v1/${tablo}?select=${gunSutunu}&offset=${offset}&limit=1000`, { headers: BASLIK });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const parca = (await r.json()) as Record<string, string>[];
        for (const x of parca) if (x[gunSutunu]) gunler.add(String(x[gunSutunu]).slice(0, 10));
        if (parca.length === 0) break;
        offset += parca.length;          // sunucu 1000'den fazla döndürmüyor; GELEN kadar ilerle
        if (offset > 1_000_000) break;
      }
    } catch (e) {
      hata++; log(`  HATA ${tablo} gün listesi: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }

    const gunSifreli = anahtarVar();
    for (const gun of [...gunler].sort()) {
      // Şifreli modda dosya adı "<gun>.json.enc" — varlık kontrolü de ONA bakar, yoksa
      // şifrelemeye geçildiği hafta 152 MB'lık ayna yeniden inerdi.
      const dosya = path.join(klasor, `${gun}.json${gunSifreli ? SIFRELI_UZANTI : ""}`);
      // Zaten inmiş ve TAZE aralıkta değilse atla — o günün verisi bir daha değişmiyor.
      if (fs.existsSync(dosya) && gun < tazeSinir) { atlanan++; continue; }
      try {
        // O günün TÜM satırları — 50'şer çekilir (satır başına ~39 KB GPS noktası var).
        const satirlar: unknown[] = [];
        let ofs = 0;
        while (true) {
          const r = await fetch(
            `${URL_}/rest/v1/${tablo}?select=*&${gunSutunu}=eq.${gun}&offset=${ofs}&limit=50`, { headers: BASLIK });
          if (!r.ok) throw new Error(`HTTP ${r.status} — ${(await r.text()).slice(0, 150)}`);
          const parca = (await r.json()) as unknown[];
          satirlar.push(...parca);
          if (parca.length === 0) break;
          ofs += parca.length;
          if (ofs > 100_000) break;
        }
        const metin = JSON.stringify(satirlar);
        const gecici = `${dosya}.iniyor`;
        if (gunSifreli) await sifreliYaz(gecici, metin);
        else fs.writeFileSync(gecici, metin, "utf8");
        fs.renameSync(gecici, dosya);        // yarım dosya nihai adı almasın
        yeniGun++; bayt += metin.length;
      } catch (e) {
        hata++; log(`  HATA ${tablo} ${gun}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    log(`Gün aynası ${tablo}: ${gunler.size} gün (${yeniGun} indirildi, ${atlanan} değişmemiş atlandı) — ${agirSutun} burada`);
  }
  return { yeniGun, atlanan, bayt, hata };
}

// ── 2) Storage → yerel ayna (sadece yeni/değişen dosyalar iner) ─────────────────
type Nesne = { name: string; id: string | null; metadata: { size?: number } | null };

async function bucketListesi(): Promise<string[]> {
  try {
    const r = await fetch(`${URL_}/storage/v1/bucket`, { headers: BASLIK });
    if (r.ok) {
      const b = (await r.json()) as { name: string }[];
      if (b?.length) return b.map((x) => x.name).filter((ad) => !BUCKET_DISI.has(ad));
    }
  } catch { /* aşağıdaki sabit listeye düş */ }
  return YEDEK_BUCKET_LISTESI.filter((b) => !BUCKET_DISI.has(b));
}

async function klasorListele(bucket: string, onEk = ""): Promise<{ yol: string; boyut: number }[]> {
  const sonuc: { yol: string; boyut: number }[] = [];
  const r = await fetch(`${URL_}/storage/v1/object/list/${bucket}`, {
    method: "POST",
    headers: { ...BASLIK, "Content-Type": "application/json" },
    body: JSON.stringify({ prefix: onEk, limit: 1000, offset: 0, sortBy: { column: "name", order: "asc" } }),
  });
  if (!r.ok) return sonuc;
  for (const o of (await r.json()) as Nesne[]) {
    const tamYol = onEk ? `${onEk}/${o.name}` : o.name;
    if (o.id === null || o.metadata == null) sonuc.push(...(await klasorListele(bucket, tamYol)));
    else sonuc.push({ yol: tamYol, boyut: o.metadata?.size ?? 0 });
  }
  return sonuc;
}

async function dosyaYedegi(): Promise<{ yeni: number; atlanan: number; bayt: number; hata: number }> {
  const kokKlasor = path.join(HEDEF, "dosyalar");
  let yeni = 0, atlanan = 0, bayt = 0, hata = 0;
  for (const bucket of await bucketListesi()) {
    const dosyalar = await klasorListele(bucket);
    let bYeni = 0;
    for (const d of dosyalar) {
      const hedefYol = path.join(kokKlasor, bucket, ...d.yol.split("/"));
      // Aynı boyutta dosya zaten varsa tekrar indirme (ayna mantığı — haftalık çalışma hızlı olsun).
      // ŞİFRELİ MOD: dosya adı .enc ve boyut ham + 52 bayt (sabit başlık+etiket) → karşılaştırma
      // bu sabitle yapılır, yoksa her hafta 538 MB yeniden inerdi.
      const sifreli = anahtarVar();
      const yazilacakYol = sifreli ? hedefYol + SIFRELI_UZANTI : hedefYol;
      const beklenenBoyut = sifreli ? d.boyut + SIFRE_EK_BAYT : d.boyut;
      if (fs.existsSync(yazilacakYol) && fs.statSync(yazilacakYol).size === beklenenBoyut && d.boyut > 0) { atlanan++; continue; }
      try {
        const r = await fetch(`${URL_}/storage/v1/object/${bucket}/${d.yol.split("/").map(encodeURIComponent).join("/")}`, { headers: BASLIK });
        if (!r.ok) { hata++; log(`  HATA indirilemedi ${bucket}/${d.yol}: HTTP ${r.status}`); continue; }
        fs.mkdirSync(path.dirname(hedefYol), { recursive: true });
        // Önce geçici ada yaz, sonra taşı: kesintide yarım dosya nihai adı almaz (bir sonraki
        // çalışmada boyut eşleşmesi doğru olur, yarım dosya "inmiş" sanılıp atlanmaz).
        const gecici = `${yazilacakYol}.iniyor`;
        const icerik = Buffer.from(await r.arrayBuffer());
        if (sifreli) await sifreliYaz(gecici, icerik);
        else fs.writeFileSync(gecici, icerik);
        fs.renameSync(gecici, yazilacakYol);
        yeni++; bYeni++; bayt += d.boyut;
      } catch (e) {
        hata++; log(`  HATA ${bucket}/${d.yol}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    log(`Storage ${bucket}: ${dosyalar.length} dosya (${bYeni} yeni indirildi)`);
  }
  return { yeni, atlanan, bayt, hata };
}

// ── 3) Çalıştır ────────────────────────────────────────────────────────────────
async function main() {
  fs.mkdirSync(HEDEF, { recursive: true });
  log(`=== YEDEK BAŞLADI → ${HEDEF} ===`);
  let hataSayisi = 0;

  if (!sadeceDosya) {
    const db = await veritabaniYedegi();
    hataSayisi += db.hata;
    const a = await gunAynasi();
    hataSayisi += a.hata;
    log(`Gün aynası toplam: ${a.yeniGun} gün indirildi (${mb(a.bayt)}), ${a.atlanan} atlandı, ${a.hata} hata`);
  }
  if (!sadeceDb) {
    const d = await dosyaYedegi();
    hataSayisi += d.hata;
    log(`Storage toplam: ${d.yeni} yeni dosya (${mb(d.bayt)}), ${d.atlanan} değişmemiş atlandı, ${d.hata} hata`);
  }

  // Dashboard'daki Cumartesi "yedek al" hatırlatması düşsün — web butonuyla aynı damga.
  try {
    const bugun = new Date();
    const g = `${bugun.getFullYear()}-${String(bugun.getMonth() + 1).padStart(2, "0")}-${String(bugun.getDate()).padStart(2, "0")}`;
    await fetch(`${URL_}/rest/v1/yedek_kaydi`, {
      method: "POST",
      headers: { ...BASLIK, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify({ tarih: g, alan_id: null, alan_ad: "Otomatik yedek (bu bilgisayar)", alindi_at: new Date().toISOString() }),
    });
  } catch { /* damga yazılamazsa yedek yine geçerli */ }

  log(`=== YEDEK BİTTİ — ${hataSayisi} hata ===\n`);
  fs.appendFileSync(path.join(HEDEF, "yedek.log"), satirlar.join("\r\n") + "\r\n", "utf8");
  process.exit(hataSayisi ? 1 : 0);
}

main().catch((e) => {
  log(`ÖLÜMCÜL HATA: ${e instanceof Error ? e.message : String(e)}`);
  try { fs.mkdirSync(HEDEF, { recursive: true }); fs.appendFileSync(path.join(HEDEF, "yedek.log"), satirlar.join("\r\n") + "\r\n", "utf8"); } catch { /* yoksay */ }
  process.exit(1);
});
