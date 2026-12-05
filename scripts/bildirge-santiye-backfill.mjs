// ESKİ BİLDİRGE KAYITLARINA ŞANTİYE YAZAR (personel_islem_takip.santiye_id).
//
// Şantiye kolonu 05.12.2026'da eklendi; o tarihten önceki kayıtlarda boş. Ana ekran
// boş kalanlarda atamalardan TAHMİN ediyor ve tahmin olduğunu "?" ile belirtiyor.
// Bu betik, KANITLANABİLİR olanları doldurup tahmini ortadan kaldırır.
//
// TAHMİNLE YAZMAZ. İki kural dışında hiçbir satıra dokunmaz:
//
//   1) TEK ATAMA  — kişinin işlem tarihiyle eşleşen tek bir ataması varsa o şantiyedir.
//   2) PARTİ KURALI — birden fazla atama eşleşiyorsa (kişi aynı gün iki işe atanmış)
//      kendi başına karar verilemez. O zaman AYNI MAİL PARTİSİNE bakılır (aynı gönderim
//      tarihi + aynı gönderen + aynı tip). Partinin şüphesiz üyelerinin HEPSİ tek bir
//      şantiyeyi gösteriyorsa ve o şantiye bu satırın adayları arasındaysa, parti o iş
//      için atılmıştır. Şüphesiz üyeler birbirini tutmuyorsa satır BOŞ BIRAKILIR.
//
// Çalıştırma:
//   node scripts/bildirge-santiye-backfill.mjs          → yalnız rapor (hiçbir şey yazmaz)
//   node scripts/bildirge-santiye-backfill.mjs --yaz    → bulunanları yazar
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const kok = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const d of [".env.local", ".env"]) {
  const p = path.join(kok, d);
  if (!fs.existsSync(p)) continue;
  for (const s of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const i = s.indexOf("=");
    if (i < 0 || s.trim().startsWith("#")) continue;
    const k = s.slice(0, i).trim();
    const v = s.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    if (!(k in process.env)) process.env[k] = v;
  }
}

const URL_BASE = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL_BASE || !KEY) {
  console.error("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY bulunamadı (.env.local).");
  process.exit(1);
}
const YAZ = process.argv.includes("--yaz");

async function istek(yol, ayar = {}) {
  const r = await fetch(`${URL_BASE}/rest/v1/${yol}`, {
    ...ayar,
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json", ...(ayar.headers ?? {}) },
  });
  if (!r.ok) throw new Error(`${yol} → ${r.status} ${(await r.text()).slice(0, 300)}`);
  return r.status === 204 ? null : r.json();
}
const tcNorm = (s) => (s ?? "").replace(/\D/g, "");

const kayitlar = await istek(
  "personel_islem_takip?santiye_id=is.null&select=id,personel_ad,personel_tc,tip,islem_tarihi,gonderim_tarihi,durum,created_by_ad",
);
console.log(`şantiyesi boş kayıt: ${kayitlar.length}${YAZ ? "" : "   (rapor modu — hiçbir şey yazılmıyor)"}`);
if (kayitlar.length === 0) process.exit(0);

const tcler = [...new Set(kayitlar.map((k) => tcNorm(k.personel_tc)).filter((t) => t.length === 11))];
const personeller = tcler.length ? await istek(`personel?tc_kimlik_no=in.(${tcler.join(",")})&select=id,tc_kimlik_no`) : [];
const tcToPid = new Map(personeller.map((p) => [tcNorm(p.tc_kimlik_no), p.id]));
const pidler = [...new Set(tcToPid.values())];
const atamalar = pidler.length
  ? await istek(`personel_atama_gecmisi?personel_id=in.(${pidler.join(",")})&select=personel_id,santiye_id,baslangic_tarihi,bitis_tarihi`)
  : [];
const atamaByPid = new Map();
for (const a of atamalar) {
  const x = atamaByPid.get(a.personel_id) ?? [];
  x.push(a);
  atamaByPid.set(a.personel_id, x);
}

/** Kaydın işlem tarihiyle eşleşen atamaların şantiye kimlikleri (tekilleştirilmiş). */
function adaylar(k) {
  const pid = tcToPid.get(tcNorm(k.personel_tc));
  if (!pid || !k.islem_tarihi) return [];
  const alan = k.tip === "cikis" ? "bitis_tarihi" : "baslangic_tarihi";
  return [...new Set((atamaByPid.get(pid) ?? []).filter((a) => a[alan] === k.islem_tarihi).map((a) => a.santiye_id))];
}

// Parti = aynı gönderim tarihi + aynı gönderen + aynı tip. Partinin ŞÜPHESİZ üyelerinin
// (tek adaylı olanların) şantiyesi ortaksa, parti o iş için atılmış demektir.
const partiAnahtari = (k) => `${k.gonderim_tarihi}|${k.created_by_ad ?? ""}|${k.tip}`;
const partiKesin = new Map(); // parti → Set(şantiye)
for (const k of kayitlar) {
  const a = adaylar(k);
  if (a.length !== 1) continue;
  const s = partiKesin.get(partiAnahtari(k)) ?? new Set();
  s.add(a[0]);
  partiKesin.set(partiAnahtari(k), s);
}

const kararlar = [];
const atlananlar = [];
for (const k of kayitlar) {
  const a = adaylar(k);
  if (a.length === 1) { kararlar.push({ k, sid: a[0], gerekce: "tek atama" }); continue; }
  if (a.length === 0) { atlananlar.push({ k, sebep: "işlem tarihiyle eşleşen atama yok" }); continue; }
  const ortak = partiKesin.get(partiAnahtari(k));
  if (ortak && ortak.size === 1) {
    const s = [...ortak][0];
    if (a.includes(s)) { kararlar.push({ k, sid: s, gerekce: "parti kuralı" }); continue; }
    atlananlar.push({ k, sebep: `parti ${s} diyor ama bu kişinin adayları arasında yok` });
    continue;
  }
  atlananlar.push({ k, sebep: `${a.length} atama eşleşiyor, parti de ayırt etmiyor` });
}

const sidler = [...new Set(kararlar.map((x) => x.sid))];
const santiyeler = sidler.length ? await istek(`santiyeler?id=in.(${sidler.join(",")})&select=id,is_adi`) : [];
const ad = new Map(santiyeler.map((s) => [s.id, s.is_adi]));

console.log(`\nYAZILACAK (${kararlar.length}):`);
for (const { k, sid, gerekce } of kararlar) {
  console.log(`  ${k.gonderim_tarihi}  ${k.tip.padEnd(6)} ${k.personel_ad.padEnd(22)} → ${(ad.get(sid) ?? sid).slice(0, 38).padEnd(38)} [${gerekce}]`);
}
console.log(`\nBOŞ BIRAKILAN (${atlananlar.length}) — ekranda "?" ile tahmin olarak gösterilecek:`);
for (const { k, sebep } of atlananlar) {
  console.log(`  ${k.gonderim_tarihi}  ${k.tip.padEnd(6)} ${k.personel_ad.padEnd(22)} → ${sebep}`);
}

if (!YAZ) {
  console.log("\nYazmak için: node scripts/bildirge-santiye-backfill.mjs --yaz");
  process.exit(0);
}

let yazilan = 0;
for (const { k, sid } of kararlar) {
  await istek(`personel_islem_takip?id=eq.${k.id}&santiye_id=is.null`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ santiye_id: sid }),
  });
  yazilan++;
}
console.log(`\n${yazilan} kayda şantiye yazıldı, ${atlananlar.length} kayıt boş bırakıldı.`);
