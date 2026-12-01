// Günlük Arvento metrikleri — TEK KAYNAK. Hem dashboard widget'ı (günlük, tarayıcıda) hem sunucu cache'i
// (arvento_gunluk_metrik → sezon toplamı) AYNI hesabı kullansın diye saf (pure) fonksiyon.
// 5 metrik: reglaj uzunluğu (km), kamyon sefer (gerçek damper), serme uzunluğu (km), sıkıştırma uzunluğu (km),
// iş makinesi çalışma (sn). Girdi verilerinin FETCH'i çağırana aittir (widget tarayıcıda, cache sunucuda çeker).
import { raporCalismaSn } from "@/lib/arvento/makine-saat";
import { sadelesGuzergah, parcalarUzunlukKm, kapsananYolKm, tsSaniye } from "@/lib/arvento/guzergah-sadelestir";
import { gercekDamperSayisi } from "@/lib/arvento/damper-say";
import { rotaTemizle, ocakTespit, ocakMakineDurumu, ocakYokMu, mesafeMetre, type LatLng } from "@/lib/arvento/ocak";
import { plakaNorm, type PlakaSantiye } from "@/lib/supabase/queries/arvento";
import type { ArventoAyarlar, DamperSinif } from "@/lib/supabase/queries/arvento-ayarlar";
import type { AracArventoRapor, AracArventoGuzergah } from "@/lib/supabase/types";

export type GunlukMetrik = { reglajKm: number; kamyonSefer: number; sermeKm: number; sikistirmaKm: number; makineSn: number };

// Metriği ETKİLEYEN ayarların parmak izi. Değişince cache'lenmiş günler "eski imzalı" olur → dashboard onları
// yeniden hesaplatır (renk/kalınlık gibi metriği etkilemeyen ayarlar imzaya girmez, gereksiz tazeleme olmasın).
export function metrikImza(ayarlar: ArventoAyarlar | null, plakaSantiye?: Map<string, PlakaSantiye> | null, ocakMakinePlakalar?: Set<string> | null, kmlImza?: string | null): string {
  const a = ayarlar;
  const ayarKimlik = [
    a?.guzergahTekrar ?? 0, a?.tekrarPencereSaat ?? 0, a?.gridMesafe ?? 12, a?.silindirTekrar ?? 0,
    a?.transitHiz ?? 20, a?.mukerrerDk ?? 0, a?.mukerrerYaricap ?? 0, a?.ocakYaricap ?? 150,
    a?.ocakLat ?? "", a?.ocakLng ?? "",
  ].join("|");
  // Makine atamaları (arvento_sekmeler) da hangi aracın hangi sekmede sayıldığını belirler → metriği etkiler.
  // Atama değişince (ör. bir araç ismakine→serme) cache eskir, dashboard yeniden hesaplasın diye imzaya girer.
  const atamaKimlik = plakaSantiye
    ? Array.from(plakaSantiye.entries())
        .filter(([, ps]) => ps.sekmeler != null && ps.sekmeler.length > 0)
        .map(([plaka, ps]) => `${plaka}:${[...ps.sekmeler!].sort().join(",")}`)
        .sort()
        .join(";")
    : "";
  // Ocak makinesi kümesi de makineSn'i etkiler (bunlar TÜMDEN dışlanır) → değişince cache tazelensin.
  const ocakKimlik = ocakMakinePlakalar ? Array.from(ocakMakinePlakalar).sort().join(",") : "";
  // KML yol katmanları serme ölçümüne (KML izdüşümü) girer → değişince (ekle/sil) cache eskisin.
  // ALGORİTMA SÜRÜMÜ — omurga/reglaj hesabı değişince (paralel birleştirme, RDP düzleştirme, ts-tabanlı
  // reglaj penceresi) BUMP et: imza değişir → cache'lenmiş TÜM günler "eski imzalı" olur, dashboard yeniden
  // hesaplayıp yeni algoritma değerini gösterir/yazar. (v3: birleştirilmemiş per-gün girdiyle reglaj penceresi
  // doğru ts kullanır + sıkıştırma plaka-havuzu → ana sayfa reglaj = chip toplamı, gün-birleştirme şişirmesi yok.)
  const ALGO_VER = "v3";
  return `${ALGO_VER}|${ayarKimlik}#${atamaKimlik}#${ocakKimlik}#${kmlImza ?? ""}`;
}

// OCAK MAKİNELERİ (plakaNorm kümesi) — İş Makineleri sekmesindeki `ocakMakineMap` ile AYNI mantık, verilen
// (tek) günün rotalarından. Widget bunu SON GÜN verisinden üretip TÜM günlere uygular: makineSn ocak
// makinesini gün-bazlı GPS anomalisine (rota yok / <%50 içeride) bakmadan TÜMDEN dışlar → sekmedeki aralık
// toplamıyla birebir tutar (ocak makinesinin çalışması Stabilize'de gösterilir, "Makineli Çalışma"ya girmez).
export function ocakMakineSeti(
  guzergahlar: AracArventoGuzergah[],
  kayitlar: AracArventoRapor[],
  ayarlar: ArventoAyarlar | null,
  gunOcak: { lat: number; lng: number; yaricap: number } | null,
): Set<string> {
  const rotaBy = new Map<string, { lat: number | null; lng: number | null; saat: string | null }[]>();
  for (const g of guzergahlar) {
    const key = plakaNorm(g.plaka);
    const arr = rotaBy.get(key) ?? [];
    if (Array.isArray(g.noktalar)) for (const p of g.noktalar) arr.push({ lat: p.lat ?? null, lng: p.lng ?? null, saat: p.saat ?? null });
    rotaBy.set(key, arr);
  }
  const damperli = new Set<string>();
  for (const k of kayitlar) if (Array.isArray(k.damper_olaylar) && k.damper_olaylar.length > 0) damperli.add(plakaNorm(k.plaka));
  // ocakYokMu → o gün ocak KALDIRILMIŞ: yedek zincire (ayar / otomatik tespit) DÜŞME, ocak yok say.
  const ocakYok = ocakYokMu(gunOcak);
  let ocak: LatLng | null = ocakYok ? null : (gunOcak ? { lat: gunOcak.lat, lng: gunOcak.lng } : (ayarlar?.ocakLat != null && ayarlar?.ocakLng != null ? { lat: ayarlar.ocakLat, lng: ayarlar.ocakLng } : null));
  const ocakR = (ocakYok ? null : gunOcak?.yaricap) ?? ayarlar?.ocakYaricap ?? 150;
  if (!ocak && !ocakYok) ocak = ocakTespit(Array.from(rotaBy.values()).map((r) => rotaTemizle(r)).filter((x) => x.length));
  const set = new Set<string>();
  for (const [key, rota] of rotaBy) {
    if (damperli.has(key)) continue; // damperli = kamyon, ocak makinesi değil
    if (ocakMakineDurumu(rota, ocak, ocakR).icinde) set.add(key);
  }
  return set;
}

export type GunlukMetrikGirdi = {
  tarih: string | null;
  kayitlar: AracArventoRapor[];
  guzergahlar: AracArventoGuzergah[];
  plakaSantiye: Map<string, PlakaSantiye>;
  ayarlar: ArventoAyarlar | null;
  gunOcak: { lat: number; lng: number; yaricap: number } | null;
  sinifMap: Map<string, DamperSinif>;
  ocakMakinePlakalar?: Set<string> | null; // TÜMDEN dışlanacak ocak makineleri (SON GÜN'den, tüm günlere sabit)
};

// "HH:MM:SS" → saniye

// Widget'takiyle BİREBİR aynı 5 hesap — tek yerde. (Widget bu fonksiyonu çağırır; sunucu cache de.)
export function hesaplaGunlukMetrik({ tarih, kayitlar, guzergahlar, plakaSantiye, ayarlar, gunOcak, sinifMap, ocakMakinePlakalar }: GunlukMetrikGirdi): GunlukMetrik {
  const grid = ayarlar?.gridMesafe ?? 12;
  const transitHiz = ayarlar?.transitHiz ?? 20;                 // reglaj/serme omurgasında transit hız eşiği
  const pencereSn = (ayarlar?.tekrarPencereSaat ?? 0) * 3600;   // "tekrar süresi" penceresi (reglaj/serme)

  // Omurga uzunluğu (km) — Reglaj ile aynı: eşik ≥ 1 omurga, omurga boşsa 0, ham modda kapsanan yol.
  // hizEsik + pSn sekmelerdeki hesapla AYNI olsun diye dışarıdan verilir (silindir transit filtresi kullanmaz → 0).
  const omurgaKm = (noktalar: { lat: number | null; lng: number | null }[], esik: number, g: number, hizEsik: number, pSn: number): number => {
    const ns = noktalar.filter((p): p is { lat: number; lng: number } => p.lat != null && p.lng != null);
    if (ns.length < 2) return 0;
    const parca = esik >= 1 ? sadelesGuzergah(ns, esik, g, hizEsik, pSn).parcalar : [];
    return parca.length ? parcalarUzunlukKm(parca) : (esik >= 1 ? 0 : kapsananYolKm(ns, g));
  };
  // op'a (serme/sikistirma) GÖRÜNÜR mü — atama varsa onu, yoksa op'a atanmış başka araç varsa gizle, değilse cinse göre.
  const opGorunur = (plaka: string, sinif: string | null, op: "serme" | "sikistirma", cinsRe: RegExp): boolean => {
    const atama = plakaSantiye.get(plakaNorm(plaka))?.sekmeler ?? null;
    if (atama != null) return atama.includes(op);
    if (Array.from(plakaSantiye.values()).some((ps) => ps.sekmeler?.includes(op))) return false;
    return cinsRe.test(`${sinif ?? ""} ${plakaSantiye.get(plakaNorm(plaka))?.cinsi ?? ""}`);
  };

  // 1) REGLAJ UZUNLUĞU (km) — Reglaj sekmesi chip TOPLAMIYLA BİREBİR: her greyderin noktalarını PLAKA bazında
  // (gün-farkı taşıyan ts ile) havuzla, sadelesGuzergah'ı AYNI tekrar penceresiyle (pencereSn) çağır, topla.
  // Paralel birleştirme + RDP düzleştirme sadelesGuzergah içinde → chip ile aynı sonucu verir.
  const esikReglaj = ayarlar?.guzergahTekrar ?? 0;
  const greyderMi = (p: string, sinif: string | null) => /greyder|grayder/i.test(`${sinif ?? ""} ${plakaSantiye.get(plakaNorm(p))?.cinsi ?? ""}`);
  const greyderHavuz = new Map<string, { lat: number; lng: number; hiz: number | null; ts: number | null }[]>();
  for (const g of guzergahlar) {
    if (!greyderMi(g.plaka, g.arac_sinifi)) continue;
    const pk = plakaNorm(g.plaka);
    let arr = greyderHavuz.get(pk); if (!arr) { arr = []; greyderHavuz.set(pk, arr); }
    for (const p of (g.noktalar ?? [])) {
      if (p.lat != null && p.lng != null) arr.push({ lat: p.lat, lng: p.lng, hiz: p.hiz ?? null, ts: tsSaniye(g.rapor_tarihi, p.saat) });
    }
  }
  let reglajKm = 0;
  for (const havuz of greyderHavuz.values()) {
    if (havuz.length < 2) continue;
    if (esikReglaj < 1) { reglajKm += kapsananYolKm(havuz, grid); continue; }
    const parts = sadelesGuzergah(havuz, esikReglaj, grid, transitHiz, pencereSn).parcalar.map((p) => parcalarUzunlukKm([p])).filter((u) => u > 0.0005);
    reglajKm += parts.reduce((a, b) => a + b, 0);
  }

  // 1b) SERME UZUNLUĞU (km) — serme greyder omurgası, yalnız hattın ≤80 m'sinde (GERÇEK) damper varsa.
  // Manuel arıza/mükerrer işaretlenen damper GERÇEK dökme sayılmaz → serme'ye de KATILMAZ (kamyon seferle tutarlı;
  // geçmiş günde override yapılınca serme metriği de güncellenir).
  const damperler: { lat: number; lng: number }[] = [];
  for (const r of kayitlar) for (const o of (Array.isArray(r.damper_olaylar) ? r.damper_olaylar : [])) {
    if (o.lat == null || o.lng == null) continue;
    const sinif = sinifMap.get(`${plakaNorm(r.plaka)}|${(o as { _t?: string | null })._t ?? tarih}|${o.saat ?? ""}`);
    if (sinif === "ariza" || sinif === "mukerrer") continue;
    damperler.push({ lat: o.lat, lng: o.lng });
  }
  const yakin = (ns: { lat: number | null; lng: number | null }[]) => damperler.length > 0 && ns.some((p) => p.lat != null && p.lng != null && damperler.some((d) => mesafeMetre(p.lat as number, p.lng as number, d.lat, d.lng) <= 80));
  const sermeKm = guzergahlar.reduce((s, g) => (opGorunur(g.plaka, g.arac_sinifi, "serme", /greyder|grayder/i) && yakin(g.noktalar ?? [])) ? s + omurgaKm(g.noktalar ?? [], esikReglaj, grid, transitHiz, pencereSn) : s, 0);

  // 1c) SIKIŞTIRMA UZUNLUĞU (km) — silindir omurgası, SİLİNDİR tekrar eşiğiyle. REGLAJ gibi PLAKA bazında havuzla
  // (girdi gün-bazlı/birleştirilmemiş satırlar olsa bile her silindir bir kez sayılır, gün-gün toplayıp şişirmez).
  // pencere YOK (0). arac_sinifi plaka başına sabit olduğundan görünürlük ilk satırdan yeterli.
  const esikSil = ayarlar?.silindirTekrar ?? 0;
  const silHavuz = new Map<string, { lat: number; lng: number; hiz: number | null }[]>();
  for (const g of guzergahlar) {
    if (!opGorunur(g.plaka, g.arac_sinifi, "sikistirma", /silindir|roller|compact/i)) continue;
    const pk = plakaNorm(g.plaka);
    let arr = silHavuz.get(pk); if (!arr) { arr = []; silHavuz.set(pk, arr); }
    for (const p of (g.noktalar ?? [])) if (p.lat != null && p.lng != null) arr.push({ lat: p.lat, lng: p.lng, hiz: p.hiz ?? null });
  }
  let sikistirmaKm = 0;
  for (const havuz of silHavuz.values()) {
    if (havuz.length < 2) continue;
    if (esikSil < 1) { sikistirmaKm += kapsananYolKm(havuz, grid); continue; }
    sikistirmaKm += sadelesGuzergah(havuz, esikSil, grid, transitHiz, 0).parcalar.reduce((a, p) => a + parcalarUzunlukKm([p]), 0);
  }

  // 2) KAMYON SEFER = Stabilize GERÇEK damper toplamı (mükerrer + ocağa göre arıza ayıklanır, manuel override).
  const mukerrerDk = ayarlar?.mukerrerDk ?? 0, mukerrerYaricap = ayarlar?.mukerrerYaricap ?? 0;
  const birlesik = new Map<string, AracArventoRapor>();
  for (const r of kayitlar) {
    const key = plakaNorm(r.plaka), ol = Array.isArray(r.damper_olaylar) ? r.damper_olaylar : [];
    const ex = birlesik.get(key);
    if (!ex) birlesik.set(key, { ...r, damper_olaylar: [...ol] });
    else { ex.damper_sayisi = (ex.damper_sayisi ?? 0) + (r.damper_sayisi ?? 0); ex.damper_olaylar = [...(Array.isArray(ex.damper_olaylar) ? ex.damper_olaylar : []), ...ol]; }
  }
  const stabilizeAtanmisVar = Array.from(plakaSantiye.values()).some((ps) => ps.sekmeler?.includes("stabilize"));
  const kamyonlar = Array.from(birlesik.values()).filter((r) => {
    const atama = plakaSantiye.get(plakaNorm(r.plaka))?.sekmeler ?? null;
    if (atama != null) return atama.includes("stabilize");
    const damperli = (Array.isArray(r.damper_olaylar) && r.damper_olaylar.length > 0) || (r.damper_sayisi ?? 0) > 0;
    return damperli && !stabilizeAtanmisVar;
  });
  const rotaBy = new Map(guzergahlar.map((g) => [plakaNorm(g.plaka), rotaTemizle((g.noktalar ?? []).filter((p) => p.lat != null && p.lng != null))]));
  const ocakKaldirildi = ocakYokMu(gunOcak);   // o günden itibaren ocak yok → yedeğe düşme
  let ocak: LatLng | null = ocakKaldirildi ? null : (gunOcak ? { lat: gunOcak.lat, lng: gunOcak.lng } : (ayarlar?.ocakLat != null && ayarlar?.ocakLng != null ? { lat: ayarlar.ocakLat, lng: ayarlar.ocakLng } : null));
  const ocakYaricap = (ocakKaldirildi ? null : gunOcak?.yaricap) ?? ayarlar?.ocakYaricap ?? 150;
  if (!ocak && !ocakKaldirildi) ocak = ocakTespit(kamyonlar.map((r) => rotaBy.get(plakaNorm(r.plaka)) ?? []).filter((x) => x.length));
  const kamyonSefer = kamyonlar.reduce((s, r) => {
    const ol = Array.isArray(r.damper_olaylar) ? r.damper_olaylar : [];
    const g = ol.length > 0
      ? gercekDamperSayisi(ol, rotaBy.get(plakaNorm(r.plaka)) ?? [], ocak, ocakYaricap, mukerrerDk, mukerrerYaricap, (o) => sinifMap.get(`${plakaNorm(r.plaka)}|${(o as { _t?: string | null })._t ?? tarih}|${o.saat ?? ""}`))
      : (r.damper_sayisi ?? 0);
    return s + g;
  }, 0);

  // 3) İŞ MAKİNELERİ ÇALIŞMA (sn) — ocakta çalışanlar hariç; max(kontak, rölanti), ilk→son penceresiyle sınırlı.
  const ismakineAtanmisVar = Array.from(plakaSantiye.values()).some((ps) => ps.sekmeler?.includes("ismakine"));
  const ocakM: LatLng | null = ocakKaldirildi ? null : (gunOcak ? { lat: gunOcak.lat, lng: gunOcak.lng } : (ayarlar?.ocakLat != null && ayarlar?.ocakLng != null ? { lat: ayarlar.ocakLat, lng: ayarlar.ocakLng } : null));
  const ocakR = (ocakKaldirildi ? null : gunOcak?.yaricap) ?? ayarlar?.ocakYaricap ?? 150;
  const rotaMakine = new Map(guzergahlar.map((g) => [plakaNorm(g.plaka), (g.noktalar ?? []).filter((p) => p.lat != null && p.lng != null)]));
  const mkMap = new Map<string, number>();
  for (const k of kayitlar) {
    const ps = plakaSantiye.get(plakaNorm(k.plaka));
    const atama = ps?.sekmeler ?? null;
    const ismakineMi = atama != null ? atama.includes("ismakine") : (ismakineAtanmisVar ? false : ps?.sayacTipi === "saat");
    if (!ismakineMi) continue;
    if (ocakMakinePlakalar?.has(plakaNorm(k.plaka))) continue; // ocak makinesi (SON GÜN'den sabit) → TÜMDEN dışla
    if (ocakMakineDurumu(rotaMakine.get(plakaNorm(k.plaka)) ?? [], ocakM, ocakR).icinde) continue; // gün-bazlı yedek dışlama
    // Kuralin KOPYASI degil kendisi: makine-saat.ts'teki raporCalismaSn. Iki yerde
    // ayri yazildigi surece biri duzelip oteki eskide kaliyordu — sahte kontak
    // suzgeci (cihaz 24 saat "kontakta" diyor, arac hic kipirdamiyor) eklenince
    // bu metrik de ondan faydalansin.
    mkMap.set(plakaNorm(k.plaka), raporCalismaSn(k));
  }
  const makineSn = Array.from(mkMap.values()).reduce((a, b) => a + b, 0);

  return { reglajKm, kamyonSefer, sermeKm, sikistirmaKm, makineSn };
}
