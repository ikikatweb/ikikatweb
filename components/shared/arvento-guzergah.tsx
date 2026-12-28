// Arvento Güzergah (Reglaj) sekmesi — "Mesafe Bilgisi" raporundan araçların
// günlük GPS noktalarını haritada rota çizgisi (polyline) olarak gösterir.
// Araçlar Stabilize'daki kamyonlar gibi yan yana renkli chip'ler olarak listelenir;
// tıklayarak çoklu seçim yapılır, her araç kendi renginde çizilir.
// TARİH SEÇİMİ YOK: tarih, sayfanın üstündeki ana tarihten (prop) gelir.
"use client";

import { useUzunBasma } from "@/hooks";
import { UZUN_BASMA_STIL } from "@/hooks/use-uzun-basma";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getGuzergahByRange, getArventoRaporByRange, oncekiDamperCek, plakaNorm, guzergahVeriImza, raporVeriImza } from "@/lib/supabase/queries/arvento";
import { atananSekmeleriHesapla, operasyondaGorunur, type SekmeAtamaMap } from "@/lib/arvento/operasyonlar";
import { sadelesGuzergah, kapsananYolKm, parcalarUzunlukKm, tsSaniye } from "@/lib/arvento/guzergah-sadelestir";
import { reglajRotalariniAyikla, type OncekiDamper } from "@/lib/arvento/serme-hesap";
import { ekleHaritaKatmanlari, ekleOlcumKontrolu, ekleKayitliKatmanlar, ekleHavaDurumu, type KatmanIzin } from "@/lib/arvento/harita-katman";
import { yukluKatmanlarKml } from "@/lib/arvento/kml-export";
import { aracRenkSecici } from "@/lib/arvento/arac-renk";
import { HaritaIskelet } from "@/components/shared/harita-iskelet";
import { ekleSessizUyarisi } from "@/lib/arvento/sessiz-uyari";
import { SessizUyariKutu } from "@/components/shared/sessiz-uyari-kutu";
import type { SessizCihaz } from "@/lib/arvento/cihaz-sessiz";
import { canliKatmanKur, useCanliKatman, type CanliKonum, type CihazMap, type HaritaGorunum } from "@/lib/arvento/canli-katman";
import type { MutableRefObject, ReactNode } from "react";
import { usePasifSecim } from "@/lib/arvento/use-pasif-secim";
import type { AracArventoGuzergah, AracArventoRapor } from "@/lib/supabase/types";
import { Button } from "@/components/ui/button";
import { Route, Download } from "lucide-react";
import { SagTikMenu, SagTikMaddesi } from "@/components/shared/sag-tik-menu";
import SayfayiTaniMaddesi from "@/components/shared/sayfayi-tani-maddesi";
import toast from "react-hot-toast";
import { toastSuresi } from "@/lib/utils/toast-sure";
import "leaflet/dist/leaflet.css";
import type { Map as LeafletMap, LayerGroup } from "leaflet";

// Her araca ayırt edici sabit renk (Stabilize kamyon paletiyle aynı).
// Araç renkleri MERKEZİ atanır (lib/arvento/arac-renk) → aynı plaka her sekmede aynı renk.

function formatTarih(t: string | null): string {
  if (!t) return "—";
  const d = new Date(t + "T00:00:00");
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;
}
// saniye → "2sa 15dk" / "0"
function formatSure(sn: number): string {
  if (!sn) return "0";
  const sa = Math.floor(sn / 3600);
  const dk = Math.floor((sn % 3600) / 60);
  return sa > 0 ? `${sa}sa ${dk}dk` : `${dk}dk`;
}
function formatAralik(bas: string, bitis: string): string {
  if (!bas) return "—";
  return bas === bitis ? formatTarih(bas) : `${formatTarih(bas)} – ${formatTarih(bitis)}`;
}
// #rrggbb → KML aabbggrr
function kmlRenk(hex: string): string {
  return "ff" + hex.slice(5, 7) + hex.slice(3, 5) + hex.slice(1, 3);
}

type GuzergahArac = {
  plaka: string;
  arac_sinifi: string | null;
  marka?: string | null;
  model?: string | null;
  toplam_mesafe: number | null;
  noktalar?: { saat: string | null; lat: number; lng: number; hiz: number | null }[];
};

// İş makinesi bu hızın üstündeyse çalışmıyor, tırla taşınıyor demektir.
// transitHiz ayarından AYRI: o ayar reglaj/serme omurga km hesabını da etkiliyor,
// burada eşiği düşürmek için onu oynatmak istemiyoruz.
const TASINMA_HIZ = 5; // km/s

export default function ArventoGuzergah({ bas, bitis, tekrarEsigi = 0, gridMesafe = 12, transitHiz = 20, kalinliklar, plakaFiltre, ekstraAraclar, calismaSnMap, kontakRolantiMap, ilkSonKontakMap, calismaNoktalari, canliKontakByPlaka, sekmeMap, canliKonumlar, canliCihazMap, sessizCihazlar, onSessizBeklemede, gorunumRef: disGorunumRef, baslik = "Araçlar (Reglaj)", modelGoster = false, modelMap, izinliPlakalar, katmanIzinli, refreshKey = 0, sonGuncelleme, canliButton, sekmePanel, kmlIndir = true, secimKey = "guzergah", tekrarPencereSaat = 0, transitRenk = "#dc2626", transitKalinlik = 2, tasinmaHiz = TASINMA_HIZ }: { bas: string; bitis: string; tekrarEsigi?: number; tekrarPencereSaat?: number; gridMesafe?: number; transitHiz?: number; kalinliklar?: { reglaj?: number; serme?: number; silindir?: number }; renkler?: { reglaj?: string; serme?: string; silindir?: string }; plakaFiltre?: string[]; ekstraAraclar?: { plaka: string; arac_sinifi: string | null; toplam_mesafe: number | null; model?: string | null }[]; calismaSnMap?: Map<string, number>; kontakRolantiMap?: Map<string, { kontak: number; rolanti: number }>; ilkSonKontakMap?: Map<string, { ilk: string | null; son: string | null; ilkT?: boolean; sonT?: boolean }>; calismaNoktalari?: { plaka: string; rapor_tarihi: string; saat: string | null; lat: number; lng: number }[]; canliKontakByPlaka?: Map<string, boolean>; sekmeMap?: SekmeAtamaMap; canliKonumlar?: CanliKonum[]; canliCihazMap?: CihazMap; sessizCihazlar?: SessizCihaz[]; onSessizBeklemede?: (s: SessizCihaz, geriAl?: boolean) => Promise<void>; gorunumRef?: MutableRefObject<HaritaGorunum | null>; baslik?: string; modelGoster?: boolean; modelMap?: Map<string, string | null>; izinliPlakalar?: string[] | null; katmanIzinli?: KatmanIzin; refreshKey?: number; sonGuncelleme?: Date | null; canliButton?: ReactNode; sekmePanel?: ReactNode; kmlIndir?: boolean; secimKey?: string; transitRenk?: string; transitKalinlik?: number; tasinmaHiz?: number }) {
  const reglajKal = kalinliklar?.reglaj ?? 4;
  const [kayitlar, setKayitlar] = useState<AracArventoGuzergah[]>([]);
  // Reglaj = greyder rotası EKSİ serme → serme noktalarını çıkarmak için damper verisi (aralık içi + öncesi).
  // Yalnız Reglaj sekmesinde (plakaFiltre yok) doldurulur; İş Makineleri haritasında boş kalır.
  const [damperVeri, setDamperVeri] = useState<{ raporlar: AracArventoRapor[]; oncekiDamper: OncekiDamper[] }>({ raporlar: [], oncekiDamper: [] });
  // PASİF (kullanıcının kapattığı) plakalar — gün değişince (parent remount etse bile) KORUNUR; F5'te sıfırlanır
  // (modül-seviyesi store). secimKey ile İş Makineleri ve Reglaj ayrı saklanır. Seçili = araçlar − pasif.
  const [pasifPlakalar, setPasifPlakalar] = usePasifSecim(`arvento-pasif-${secimKey}`);
  const [hamGoster, setHamGoster] = useState(false); // açıkken tüm Tanımlamalar filtreleri yok sayılır (ham rota)
  const [loading, setLoading] = useState(true);
  const [odakMenu, setOdakMenu] = useState<{ x: number; y: number; plaka: string } | null>(null); // sağ-tık menüsü (Araca odaklan)
  // Sağ tık + telefonda basılı tutma aynı menüyü açar (hooks/use-uzun-basma).
  const uzunBasma = useUzunBasma();
  const basma = (plaka: string) => uzunBasma((mx, my) => setOdakMenu({ x: mx, y: my, plaka }), { secimKapali: true });
  const mapRef = useRef<HTMLDivElement>(null);
  const yerelGorunumRef = useRef<HaritaGorunum | null>(null);
  const gorunumRef = disGorunumRef ?? yerelGorunumRef; // dışarıdan verilirse sekmeler arası PAYLAŞILAN görünüm
  const canliLayerRef = useRef<LayerGroup | null>(null);
  // Harita BİR KEZ kurulur; veri ayrı LayerGroup'ta → veri değişince flicker olmaz (sadece grup yeniden çizilir).
  const mapInstanceRef = useRef<LeafletMap | null>(null);
  // Hava durumu kontrolü: temizleyici + havanın gösterileceği konum (ocak varsa ocak).
  const havaTemizleRef = useRef<(() => void) | null>(null);
  // SESSİZ CİHAZ UYARISI — veri göndermeyi kesen araç haritada hiç çizilmediği için sessizce
  // kayboluyordu; rozet sağ üstte durur. Veri ref'ten okunur → harita yeniden kurulmaz.
  const sessizUyariRef = useRef<{ tazele: () => void; temizle: () => void } | null>(null);
  const sessizRef = useRef<SessizCihaz[]>([]);
  sessizRef.current = sessizCihazlar ?? [];
  useEffect(() => { sessizUyariRef.current?.tazele(); }, [sessizCihazlar]);
  // "beklemede" düğmesi: rozet senkron geri çağırma bekliyor, yazma ise ağ işi.
  // Sonuç toast ile bildirilir — sessizce geçmek, düğmenin işe yaradığını sanmaya yol açar.
  const sessizBeklemedeRef = useRef(onSessizBeklemede);
  sessizBeklemedeRef.current = onSessizBeklemede;
  const sessizBeklemedeTik = useCallback((s: SessizCihaz) => {
    const f = sessizBeklemedeRef.current;
    if (!f) return;
    const hata = (e: unknown) => {
      toast.error(`${s.plaka} gizlenemedi: ${e instanceof Error ? e.message : String(e)}`, { duration: toastSuresi() });
      sessizUyariRef.current?.tazele();              // düğme "…"da kalmasın, geri gelsin
    };
    f(s).then(
      // GERİ AL: yanlış basılan bir "beklemede", gerçek bir arızayı sessizce gömebilir.
      () => toast.success((t) => (
        <span>
          {s.plaka} uyarıdan çıkarıldı.{" "}
          <button type="button" className="underline font-semibold"
            onClick={() => { toast.dismiss(t.id); f(s, true).catch(hata); }}>geri al</button>
        </span>
      ), { duration: toastSuresi() }),
      hata,
    );
  }, []);
  const ocakKonumRef = useRef<{ lat: number; lng: number } | null>(null);
  const veriKatmanRef = useRef<LayerGroup | null>(null);
  const leafletRef = useRef<typeof import("leaflet") | null>(null);
  const [haritaHazir, setHaritaHazir] = useState(0);
  // Canlı: İş Makineleri haritasında (plakaFiltre) sadece o plakalar; Reglaj sekmesinde sadece
  // "reglaj" atanmış araçlar gösterilir (başka araçlar bu haritada görünmesin).
  const canliFiltreli = useMemo<CanliKonum[] | undefined>(() => {
    if (!canliKonumlar) return undefined;
    const atananSekmeler = atananSekmeleriHesapla(sekmeMap);
    const filtreSet = plakaFiltre ? new Set(plakaFiltre.map(plakaNorm)) : null;
    return canliKonumlar.filter((k) => {
      const plaka = k.node ? canliCihazMap?.get(k.node.trim())?.plaka : null;
      if (!plaka) return false;
      return filtreSet ? filtreSet.has(plakaNorm(plaka)) : operasyondaGorunur(sekmeMap, atananSekmeler, null, "reglaj", plaka);
    });
  }, [canliKonumlar, canliCihazMap, sekmeMap, plakaFiltre]);
  // Chip "🟢 çalışıyor" rozeti için kontak durumu. Parent HER ZAMAN güncel map geçerse (canliKontakByPlaka)
  // onu kullan (Canlı kapalı olsa da çalışır); geçmezse canliKonumlar'dan türet (yalnız Canlı açıkken dolu).
  const canliKontakTurev = useMemo(() => {
    const m = new Map<string, boolean>();
    for (const k of (canliKonumlar ?? [])) {
      const p = k.node ? canliCihazMap?.get(k.node.trim())?.plaka : null;
      if (p && (k.kontak === true || (k.hiz ?? 0) > 3)) m.set(plakaNorm(p), true);
    }
    return m;
  }, [canliKonumlar, canliCihazMap]);
  const kontakDurum = canliKontakByPlaka ?? canliKontakTurev;
  const canliVeriRef = useRef<{ konumlar?: CanliKonum[]; cihazMap?: CihazMap }>({});
  canliVeriRef.current = { konumlar: canliFiltreli, cihazMap: canliCihazMap };
  const katmanIzinliRef = useRef(katmanIzinli); katmanIzinliRef.current = katmanIzinli; // KML izin filtresi (en güncel)
  useCanliKatman(canliLayerRef, canliFiltreli, canliCihazMap, kontakDurum, plakaNorm); // canlı katman + DÜZELTİLMİŞ "çalışıyor" durumu (nabız halkası/renk mola'da yanılmasın)
  const etkinTekrar = hamGoster ? 0 : tekrarEsigi;

  // Aralığın kayıtlarını yükle. Yükleme göstergesi yalnız TARİH değişiminde; periyodik tazelemede sessiz.
  const yapiRef = useRef("");
  const yukNoRef = useRef(0); // yükleme sıra no — ESKİ (geçersiz kılınmış) isteğin yanıtı yeni veriyi EZMESİN
  useEffect(() => {
    if (!bas || !bitis) { yukNoRef.current++; setKayitlar([]); setLoading(false); return; }
    const yapi = `${bas}|${bitis}`;
    const yapisal = yapiRef.current !== yapi;
    // Tarih değişti → ESKİ VERİYİ HEMEN TEMİZLE (yoksa yeni veri gelene kadar eski rakamlar görünür) + yükleniyor göster.
    if (yapisal) { const ilkY = yapiRef.current === ""; yapiRef.current = yapi; if (ilkY) { setLoading(true); setKayitlar([]); } } // yalnız İLK yüklemede iskelet; reload'da eski içerik yerinde (tam ekran bozulmaz)
    const benimNo = ++yukNoRef.current; // bu yüklemenin sırası; yanıt gelince hâlâ en güncel mi diye bakılır
    // HIZLANDIRMA: İş Makineleri haritası → yalnız plakaFiltre; Reglaj → yalnız greyder (rapordan, atamaya
    // saygılı). İlgisiz araçların (oto/kamyon/iş mak.) ağır GPS verisi indirilmez → 13,7 MB yerine ~0,6 MB.
    (async () => {
      try {
        let plakalar: string[] | null;
        if (plakaFiltre && plakaFiltre.length > 0) {
          plakalar = plakaFiltre; // İş Makineleri haritası → bu plakalar
          setDamperVeri({ raporlar: [], oncekiDamper: [] }); // bu haritada serme ayıklama yapılmaz
        } else {
          // Reglaj: rapor (damper_olaylar dahil, reglaj plakaları için) + aralık öncesi damperler paralel çekilir
          // → greyder rotasından serme noktalarını çıkarmak (reglaj = greyder EKSİ serme) için kullanılır.
          const [r, oncekiDamper] = await Promise.all([getArventoRaporByRange(bas, bitis), oncekiDamperCek(bas)]);
          if (benimNo !== yukNoRef.current) return;
          const atananSekmeler = atananSekmeleriHesapla(sekmeMap);
          plakalar = [...new Set((r as { plaka: string }[])
            .filter((x) => operasyondaGorunur(sekmeMap, atananSekmeler, null, "reglaj", x.plaka))
            .map((x) => x.plaka))];
          // Rapor AYNIYSA eski referansı koru → serme ayıklama + omurga zinciri boş yere yeniden koşmaz
          setDamperVeri((prev) => (raporVeriImza(prev.raporlar) === raporVeriImza(r) ? prev : { raporlar: r, oncekiDamper }));
        }
        // tekSorgu: dar aralıkta (≤10 gün) tek plaka-kapsamlı sorgu (gün-gün N istek yerine). Stabilize/Serme
        // zaten böyle çekiyordu; Reglaj eksikti → dar aralıkta gereksiz gün-gün gidiyordu. Geniş aralık
        // getGuzergahByRange içinde otomatik gün-gün'e düşer (RLS timeout koruması).
        const k = await getGuzergahByRange(bas, bitis, plakalar, plakalar && plakalar.length > 0 ? { tekSorgu: true } : undefined);
        // Veri AYNIYSA eski referansı koru → sadelesGuzergah/harita katmanı yeniden kurulmaz (tick maliyeti ~0)
        if (benimNo === yukNoRef.current) setKayitlar((prev) => (guzergahVeriImza(prev) === guzergahVeriImza(k) ? prev : k));
      } catch (err) {
        if (benimNo !== yukNoRef.current) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("does not exist") || msg.includes("arac_arvento_guzergah")) {
          toast.error("arac_arvento_guzergah tablosu yok. SQL'i çalıştırın.", { duration: toastSuresi() });
        }
      } finally {
        if (benimNo === yukNoRef.current) setLoading(false);
      }
    })();
  }, [bas, bitis, refreshKey, plakaFiltre, sekmeMap]);

  // plakaFiltre verilmişse (İş Makineleri haritası) sadece o plakalar gösterilir.
  // ekstraAraclar: güzergahı OLMAYAN araçlar da chip olarak görünsün (rapordan; 0 km olsa da).
  // REGLAJ = greyder rotası EKSİ serme: Reglaj sekmesinde (plakaFiltre yok) greyderin SERME yaptığı
  // hücrelerdeki noktaları çıkarır → bir yol hem serme hem reglaj sayılmaz. Hem km (araclar) hem HARİTA
  // (hamNoktaByPlaka omurga havuzu) bunu kullanmalı; yoksa km düşer ama çizgi serme yolunu çizmeye devam eder.
  const kayitlarReglaj = useMemo<AracArventoGuzergah[]>(() => {
    if (plakaFiltre || (damperVeri.raporlar.length === 0 && damperVeri.oncekiDamper.length === 0)) return kayitlar;
    const atananSekmeler = atananSekmeleriHesapla(sekmeMap);
    return reglajRotalariniAyikla({ guzergahRows: kayitlar, raporlar: damperVeri.raporlar, oncekiDamper: damperVeri.oncekiDamper, sekmeMap, atananSekmeler });
  }, [kayitlar, plakaFiltre, damperVeri, sekmeMap]);

  const araclar = useMemo<GuzergahArac[]>(() => {
    // plakaFiltre (İş Makineleri haritası) verildiyse o liste kesin; verilmediyse Reglaj sekmesidir:
    // atama VARSA yalnız "reglaj" atanmışlar; atama YOKSA mevcut davranış (tüm güzergahlar).
    const atananSekmeler = atananSekmeleriHesapla(sekmeMap);
    const guzergahliHam: GuzergahArac[] = plakaFiltre
      ? kayitlarReglaj.filter((k) => new Set(plakaFiltre.map(plakaNorm)).has(plakaNorm(k.plaka)))
      : kayitlarReglaj.filter((k) => {
          const atama = sekmeMap?.get(plakaNorm(k.plaka));
          // Atama varsa kesin; yoksa "reglaj"a başka araç atanmışsa gizle, değilse tüm güzergahlar.
          return atama ? atama.includes("reglaj") : !atananSekmeler.has("reglaj");
        });
    // ÇOKLU-GÜN ARALIĞI: aynı plakanın günlük rotalarını TEK kayıtta BİRLEŞTİR (noktaları gün sırasıyla
    // ekle, km'leri topla). Böylece omurga/çizim/kart plaka başına TEK olur; aralıkta üst üste çizmez ve
    // omurga (sadelesGuzergah) tüm günlerin tekrar taranan yollarını TEK ÇİZGİ olarak kapsar. Önceden her
    // gün ayrı işleniyor, omurga map'i plaka anahtarıyla yalnız SON günü tutuyordu → çoklu-günde saçmalıyordu.
    const sirali = [...guzergahliHam].sort((a, b) =>
      String((a as AracArventoGuzergah).rapor_tarihi ?? "").localeCompare(String((b as AracArventoGuzergah).rapor_tarihi ?? "")));
    const birlesikMap = new Map<string, GuzergahArac>();
    for (const k of sirali) {
      const key = plakaNorm(k.plaka);
      const ex = birlesikMap.get(key);
      if (!ex) birlesikMap.set(key, { ...k, noktalar: [...(k.noktalar ?? [])] });
      else {
        ex.noktalar = [...(ex.noktalar ?? []), ...(k.noktalar ?? [])];
        ex.toplam_mesafe = (ex.toplam_mesafe ?? 0) + (k.toplam_mesafe ?? 0);
        ex.arac_sinifi = ex.arac_sinifi ?? k.arac_sinifi;
        ex.marka = ex.marka ?? k.marka;
        ex.model = ex.model ?? k.model;
      }
    }
    const guzergahli = Array.from(birlesikMap.values());
    const varPlaka = new Set(guzergahli.map((k) => plakaNorm(k.plaka)));
    const ekstra: GuzergahArac[] = (ekstraAraclar ?? [])
      .filter((e) => !varPlaka.has(plakaNorm(e.plaka)))
      .map((e) => ({ plaka: e.plaka, arac_sinifi: e.arac_sinifi, toplam_mesafe: e.toplam_mesafe, model: e.model ?? null }));
    const tum = ekstra.length ? [...guzergahli, ...ekstra] : guzergahli;
    if (!izinliPlakalar) return tum; // yönetici/izin yok → hepsi
    const izin = new Set(izinliPlakalar.map(plakaNorm));
    return tum.filter((k) => izin.has(plakaNorm(k.plaka)));
  }, [kayitlarReglaj, plakaFiltre, ekstraAraclar, sekmeMap, izinliPlakalar]);

  // Yol tıklandığında popup için HAM noktalar (saat + hız + tarih) — plaka bazında. Omurga birleşik/tek çizgi
  // olduğu için tek değer taşımaz; tıklanan konuma EN YAKIN ham nokta gösterilir → plaka/model/hız/tarih/saat.
  // NOT: parcaUzunlukMap (chip km) bu ham+ts havuzunu kullandığından burada — chip hesabından ÖNCE — tanımlı.
  const hamNoktaByPlaka = useMemo(() => {
    const m = new Map<string, { lat: number; lng: number; saat: string | null; hiz: number | null; tarih: string; plaka: string }[]>();
    // kayitlarReglaj: serme noktaları çıkarılmış → çizilen omurga havuzu da serme yolunu içermez (map ile km tutar).
    for (const row of kayitlarReglaj) {
      const pk = plakaNorm(row.plaka);
      let arr = m.get(pk); if (!arr) { arr = []; m.set(pk, arr); }
      for (const p of (row.noktalar ?? [])) {
        if (p.lat != null && p.lng != null) arr.push({ lat: p.lat, lng: p.lng, saat: p.saat, hiz: p.hiz, tarih: row.rapor_tarihi, plaka: row.plaka });
      }
    }
    return m;
  }, [kayitlarReglaj]);

  // Her SADELEŞTİRİLMİŞ TEK ÇİZGİNİN (omurga parçası) AYRI uzunluğu (km, büyükten küçüğe). Chip km'i, haritaya
  // ÇİZİLEN kırmızı hatla BİREBİR olsun diye AYNI kaynağı ve pencereyi kullanır: hamNoktaByPlaka (ts'li ham
  // noktalar) + tekrarPencereSaat penceresi (git-gel tekrarları zaman penceresinde toplanır, mesafe şişmez).
  const parcaUzunlukMap = useMemo(() => {
    const m = new Map<string, number[]>();
    if (etkinTekrar < 1) return m;
    for (const k of araclar) {
      const havuz = (hamNoktaByPlaka.get(plakaNorm(k.plaka)) ?? [])
        .filter((p) => p.lat != null && p.lng != null)
        .map((p) => ({ lat: p.lat, lng: p.lng, hiz: p.hiz, ts: tsSaniye(p.tarih, p.saat) }));
      if (havuz.length < 2) continue;
      const uz = sadelesGuzergah(havuz, etkinTekrar, gridMesafe, transitHiz, tekrarPencereSaat * 3600).parcalar
        .map((p) => parcalarUzunlukKm([p])).filter((u) => u > 0.0005).sort((a, b) => b - a);
      if (uz.length) m.set(k.plaka, uz);
    }
    return m;
  }, [araclar, etkinTekrar, gridMesafe, transitHiz, tekrarPencereSaat, hamNoktaByPlaka]);
  // Ham rotasında (serme ayıklaması ÖNCESİ) ≥2 koordinatlı nokta olan plakalar: bu araçların GPS verisi
  // var demektir → km yol (reglaj) değeri hep hesaplanabilir olmalı (0 olsa bile). Chip'in ham
  // toplam_mesafe'ye düşmesi YALNIZ hiç koordinat verisi olmayan araçlara kalır.
  const hamNoktaliPlakalar = useMemo(() => {
    const say = new Map<string, number>();
    for (const row of kayitlar) {
      const pk = plakaNorm(row.plaka);
      let c = say.get(pk) ?? 0;
      if (c >= 2) continue;
      for (const p of row.noktalar ?? []) { if (p.lat != null && p.lng != null) { c++; if (c >= 2) break; } }
      say.set(pk, c);
    }
    return new Set(Array.from(say).filter(([, c]) => c >= 2).map(([k]) => k));
  }, [kayitlar]);
  // "Reglaj km" (TOPLAM): omurga parçaları varsa onların TOPLAMI. EŞİK ≥ 1 ama omurga YOKSA (greyder
  // yolu eşik kadar tekrar taramamış) → reglaj sayılmaz = 0. Yalnız HAM modda (eşik < 1) kapsanan yola düşülür.
  const omurgaKmMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const k of araclar) {
      const noktalar = (k.noktalar ?? []).filter((p) => p.lat != null && p.lng != null);
      if (noktalar.length < 2) {
        // Rota aslında VAR ama noktaları serme ayıklamasında elendi (bugünkü tüm çalışması serme) →
        // reglaj = 0 göster. Eskiden kayıt haritaya hiç girmeyip chip ham "N km"ye düşüyordu; Reglaj
        // sekmesinde 3 km reglaj yapılmış gibi okunuyordu.
        if (hamNoktaliPlakalar.has(plakaNorm(k.plaka))) m.set(k.plaka, 0);
        continue;
      }
      const parts = parcaUzunlukMap.get(k.plaka);
      if (parts) m.set(k.plaka, parts.reduce((a, b) => a + b, 0));
      else if (etkinTekrar < 1) m.set(k.plaka, kapsananYolKm(noktalar, gridMesafe)); // ham mod: eşik yok
      else m.set(k.plaka, 0); // eşik var, omurga boş → tekrar yetmedi, reglaj tamamlanmadı
    }
    return m;
  }, [araclar, gridMesafe, parcaUzunlukMap, etkinTekrar, hamNoktaliPlakalar]);


  // Seçili = mevcut araçlardan PASİF olmayanlar. Varsayılan hepsi açık; kullanıcı kapatınca pasife eklenir →
  // gün değişse de pasif korunur (yeni araçlar otomatik açık gelir, kapatılanlar kapalı kalır).
  const seciliPlakalar = useMemo(() => new Set(araclar.map((k) => k.plaka).filter((p) => !pasifPlakalar.has(p))), [araclar, pasifPlakalar]);

  // Sağ-tık menüsünü dışarı tıklayınca / ESC ile kapat.
  useEffect(() => {
    if (!odakMenu) return;
    const kapat = () => setOdakMenu(null);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOdakMenu(null); };
    window.addEventListener("click", kapat);
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("click", kapat); window.removeEventListener("keydown", esc); };
  }, [odakMenu]);

  // Araca odaklan — haritayı aracın ŞU ANKİ canlı konumuna (varsa) ya da güzergahına götürür.
  const aracaOdaklan = useCallback((plaka: string) => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const norm = plakaNorm(plaka);
    const canli = (canliVeriRef.current.konumlar ?? []).find((k) => {
      const p = k.node ? canliVeriRef.current.cihazMap?.get(k.node.trim())?.plaka : null;
      return p != null && plakaNorm(p) === norm && k.lat != null && k.lng != null;
    });
    if (canli && canli.lat != null && canli.lng != null) {
      map.setView([canli.lat, canli.lng], Math.max(map.getZoom(), 16), { animate: true });
      return;
    }
    const arac = araclar.find((a) => a.plaka === plaka);
    const pts = (arac?.noktalar ?? []).filter((p) => p.lat != null && p.lng != null).map((p) => [p.lat, p.lng] as [number, number]);
    if (pts.length) { map.fitBounds(pts, { padding: [40, 40], maxZoom: 17 }); return; }
    toast.error("Aracın konumu bulunamadı (canlı kapalı ve bu aralıkta güzergah yok).", { duration: toastSuresi() });
  }, [araclar]);

  // Her araca sabit renk — merkezi atama (tüm sekmelerde aynı plaka = aynı renk).
  // Liste verilerek: BU EKRANDA görünen araçlar asla aynı rengi paylaşmaz (çakışma onarımı).
  const renkAl = useMemo(() => aracRenkSecici(araclar.map((k) => k.plaka)), [araclar]);

  const toggle = (p: string) => setPasifPlakalar((s) => { // pasife ekle/çıkar (gün değişse de korunur)
    const n = new Set(s); if (n.has(p)) n.delete(p); else n.add(p); return n;
  });
  const secilenler = useMemo(() => araclar.filter((k) => seciliPlakalar.has(k.plaka)), [araclar, seciliPlakalar]);

  const ozet = useMemo(() => {
    // toplamKm = omurga (tek çizgi) uzunlukları; omurga yoksa ham toplam_mesafe'ye düş.
    const toplamKm = secilenler.reduce((s, k) => s + (omurgaKmMap.get(k.plaka) ?? k.toplam_mesafe ?? 0), 0);
    const toplamNokta = secilenler.reduce((s, k) => s + (k.noktalar?.length ?? 0), 0);
    // Toplam çalışma (sn) — yalnız İş Makineleri'nde (calismaSnMap verilir): seçili makinelerin çalışma süreleri toplamı.
    const toplamCalismaSn = calismaSnMap ? secilenler.reduce((s, k) => s + (calismaSnMap.get(plakaNorm(k.plaka)) ?? 0), 0) : 0;
    return { arac: secilenler.length, toplamKm, toplamNokta, toplamCalismaSn };
  }, [secilenler, omurgaKmMap, calismaSnMap]);

  // Haritayı BİR KEZ kur. Yeniden kurulmaz → veri değişince tile reload / flicker OLMAZ.
  useEffect(() => {
    let iptal = false;
    let map: LeafletMap | null = null;
    (async () => {
      const L = (await import("leaflet")).default;
      if (iptal || !mapRef.current) return;
      leafletRef.current = L as unknown as typeof import("leaflet");
      map = L.map(mapRef.current, { preferCanvas: true, zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 200 }) // preferCanvas: çok çizgide pan/zoom akıcı (canvas); tekerlek başına AZ zoom
        .setView(gorunumRef.current?.merkez ?? [39, 35], gorunumRef.current?.zoom ?? 6);
      mapInstanceRef.current = map;
      let oto = true; // programatik (setView/fitBounds) hareketleri kullanıcı hareketinden ayır — gorunumRef'i kirletmesin
      map.on("moveend zoomend", () => {
        if (oto || !map) return;
        const c = map.getCenter();
        gorunumRef.current = { merkez: [c.lat, c.lng], zoom: map.getZoom() };
      });
      ekleHaritaKatmanlari(L, map, "uydu");
      ekleOlcumKontrolu(L, map);
      // HAVA DURUMU (sağ üst, katman seçicinin yanında): araçların çalıştığı bölgenin anlık
      // havası + yağış tahmini. Konum = ocak varsa ocak, yoksa haritanın o anki merkezi.
      havaTemizleRef.current = ekleHavaDurumu(L, map, () => {
        const o = ocakKonumRef.current;
        if (o) return o;
        const m = mapInstanceRef.current;
        if (!m) return null;
        const c = m.getCenter();
        return { lat: c.lat, lng: c.lng };
      });
      sessizUyariRef.current = ekleSessizUyarisi(L, map, () => sessizRef.current, onSessizBeklemede ? sessizBeklemedeTik : undefined);
      await ekleKayitliKatmanlar(L, map, (k) => (katmanIzinliRef.current ? katmanIzinliRef.current(k) : true));
      if (iptal || !map) return;
      // NOT: KML pane'i (350) yükseltilmez → güzergah çizgileri (SVG yolPane 450) KML'nin ÜSTÜNDE görünür.
      // SVG katmanı boş yerlerde tıklamayı alttaki KML'ye geçirdiği için KML yine tıklanabilir kalır.
      veriKatmanRef.current = L.layerGroup().addTo(map);
      canliLayerRef.current = canliKatmanKur(L, map, canliVeriRef.current.konumlar, canliVeriRef.current.cihazMap, kontakDurum, plakaNorm);
      setTimeout(() => { oto = false; }, 800);
      setTimeout(() => { try { map?.invalidateSize(); } catch { /* sessiz */ } }, 150);
      setHaritaHazir((h) => h + 1);
    })();
    return () => {
      iptal = true;
      canliLayerRef.current = null;
      veriKatmanRef.current = null;
      havaTemizleRef.current?.(); havaTemizleRef.current = null;
      sessizUyariRef.current?.temizle(); sessizUyariRef.current = null;
      mapInstanceRef.current = null;
      leafletRef.current = null;
      if (map) { try { map.remove(); } catch { /* sessiz */ } }
    };
    // loading: yükleme bitince (harita div'i DOM'a girince) kurulum çalışsın. Periyodik tazelemede değişmez.
  }, [gorunumRef, loading]);

  // Veri/seçim/ayar değişince YALNIZ veri katmanını yeniden çiz (harita yerinde kalır → flicker yok).
  useEffect(() => {
    const map = mapInstanceRef.current;
    const grup = veriKatmanRef.current;
    const L = leafletRef.current;
    if (!map || !grup || !L) return;
    grup.clearLayers();
    // YOL çizgilerini SVG renderer ile çiz (canvas değil): DOM <path> = KESİN tıklanır + SVG'nin BOŞ alanları
    // tıklamayı ALTTAKİ KML'ye geçirir (canvas geçirmiyordu). overlayPane (z 400) KML pane'inin (350) ÜSTÜNDE
    // → güzergah çizgileri KML'nin ÜZERİNDE görünür; özel pane geçiş yapmadığı için STANDART overlayPane kullanılır.
    const yolRenderer = L.svg();
    const tumBounds: [number, number][] = [];
    const tekMi = secilenler.length === 1;
    // Yol tıklama popup'ı: verilen plakalar arasında tıklanan konuma EN YAKIN ham noktayı bul → plaka·model / hız / tarih saat.
    const icerikYap = (ll: { lat: number; lng: number }, plakalar: string[]) => {
      let best: { saat: string | null; hiz: number | null; tarih: string; plaka: string } | null = null, bestD = Infinity;
      for (const pk of plakalar) for (const p of (hamNoktaByPlaka.get(pk) ?? [])) {
        const dx = p.lat - ll.lat, dy = p.lng - ll.lng, d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = p; }
      }
      if (!best) return "";
      const model = (modelMap?.get(plakaNorm(best.plaka)) || "");
      const hiz = best.hiz != null ? `${Math.round(best.hiz)} km/s` : "—";
      const tarih = best.tarih ? best.tarih.split("-").reverse().join(".") : "";
      const saat = best.saat ? best.saat.slice(0, 8) : "";
      return `<b>${best.plaka}</b>${model ? ` · ${model}` : ""}<br>Hız: ${hiz}<br>${tarih}${saat ? " " + saat : ""}`;
    };
    const tiklaBagla = (cizgi: ReturnType<typeof L.polyline>, plakalar: string[]) => cizgi.on("click", (e) => {
      const p = (e as unknown as { latlng: { lat: number; lng: number } }).latlng;
      cizgi.bindPopup(icerikYap(p, plakalar)).openPopup([p.lat, p.lng]);
    });
    if (etkinTekrar >= 1) {
      // ── REGLAJ OMURGASI — HER GREYDER KENDİ RENGİNDE (kart rozetiyle AYNI) ──
      // Eskiden tüm greyderler tek havuzda birleşip tek renkle çiziliyordu. Artık HER greyderin kendi
      // noktaları AYRI sadeleştirilip kendi renginde (renkAl = kart rozet rengi) çizilir → haritada hangi
      // yolu HANGİ greyderin regleajladığı ayırt edilir. Bir yolu birden çok greyder taradıysa her biri
      // kendi eşiğini KENDİ geçişleriyle karşılamalı; çizgiler kendi renklerinde üst üste görünür.
      // HAM (per-gün) noktalar her nokta kendi TARİH+SAAT'ini (ts) taşır → "tekrar süresi" penceresi için.
      for (const kayit of secilenler) {
        const pk = plakaNorm(kayit.plaka);
        const havuz: { lat: number; lng: number; hiz?: number | null; ts?: number | null }[] = [];
        for (const p of (hamNoktaByPlaka.get(pk) ?? [])) {
          havuz.push({ lat: p.lat, lng: p.lng, hiz: p.hiz, ts: tsSaniye(p.tarih, p.saat) }); tumBounds.push([p.lat, p.lng]);
        }
        if (havuz.length < 2) continue;
        const cizgiler = sadelesGuzergah(havuz, etkinTekrar, gridMesafe, transitHiz, tekrarPencereSaat * 3600).parcalar;
        const renk = renkAl(kayit.plaka);
        for (const parca of cizgiler) {
          // Popup: tıklanan konuma en yakın ham nokta (bu greyder) → plaka·model / hız / tarih saat.
          const cizgi = L.polyline(parca, { color: renk, weight: reglajKal, opacity: 0.9, smoothFactor: 2, renderer: yolRenderer }).addTo(grup);
          tiklaBagla(cizgi, [pk]);
          cizgi.on("popupopen", () => cizgi.setStyle({ weight: reglajKal + 3, opacity: 1 }));
          cizgi.on("popupclose", () => cizgi.setStyle({ weight: reglajKal, opacity: 0.9 }));
        }
      }
      // omurga yok (hiçbir yol eşik kadar taranmamış) → o greyder için çizgi yok.
    } else {
      // ── HAM MOD (eşik < 1): her aracın izini AYRI çiz (kendi renginde) ──
      for (const kayit of secilenler) {
        const noktalar = (kayit.noktalar ?? []).filter((p) => p.lat != null && p.lng != null);
        const latlngs: [number, number][] = noktalar.map((p) => [p.lat, p.lng]);
        if (latlngs.length === 0) continue;
        const renk = renkAl(kayit.plaka);

        // ── ÇALIŞMA / TAŞINMA AYRIMI ──
        // İş makinesi tasinmaHiz'in (5 km/s) üstünde gidiyorsa o hızla iş yapıyor
        // olamaz; tırla taşınıyordur. Taşınma parçaları KESİK ve İNCE çizilir (kamyon izi
        // ayarlarıyla aynı renk/kalınlık), çalışma parçaları kendi renginde ve kalın kalır.
        // Böylece haritada "burada çalıştı" ile "buradan geçirildi" gözle ayrılır.
        // Parçalar sınır noktasını PAYLAŞIR → çizgide kopukluk olmaz.
        type Parca = { pts: [number, number][]; transit: boolean };
        const parcalar: Parca[] = [];
        if (tasinmaHiz > 0 && noktalar.length >= 2) {
          let aktif: Parca | null = null;
          for (let i = 0; i < noktalar.length; i++) {
            const nk = noktalar[i];
            const tr = (nk.hiz ?? 0) > tasinmaHiz;
            if (!aktif || aktif.transit !== tr) {
              const oncekiNokta: [number, number] | null = aktif ? aktif.pts[aktif.pts.length - 1] : null;
              aktif = { pts: oncekiNokta ? [oncekiNokta] : [], transit: tr };
              parcalar.push(aktif);
            }
            aktif.pts.push([nk.lat, nk.lng]);
          }
        } else {
          parcalar.push({ pts: latlngs, transit: false });
        }

        // Popup: tıklanan konuma en yakın ham nokta → plaka·model / hız / tarih saat (km & nokta gösterilmez).
        for (const pr of parcalar) {
          if (pr.pts.length < 2) continue;
          const kal = pr.transit ? transitKalinlik : reglajKal;
          const op = pr.transit ? 0.75 : 0.85;
          const cizgi = L.polyline(pr.pts, {
            color: pr.transit ? transitRenk : renk,
            weight: kal,
            opacity: op,
            smoothFactor: 2,
            renderer: yolRenderer,
            ...(pr.transit ? { dashArray: "6 4" } : {}),
          }).addTo(grup);
          tiklaBagla(cizgi, [plakaNorm(kayit.plaka)]);
          cizgi.on("popupopen", () => cizgi.setStyle({ weight: kal + 3, opacity: 1 }));
          cizgi.on("popupclose", () => cizgi.setStyle({ weight: kal, opacity: op }));
        }
        if (tekMi) {
          for (const p of noktalar) {
            L.circleMarker([p.lat, p.lng], { radius: 3, color: renk, fillColor: renk, fillOpacity: 0.6, weight: 1 })
              .addTo(grup).bindPopup(`${p.saat ?? ""}<br>Hız: ${p.hiz ?? "—"} km/s`);
          }
          const ilk = latlngs[0], son = latlngs[latlngs.length - 1];
          L.circleMarker(ilk, { radius: 8, color: "#15803d", fillColor: "#22c55e", fillOpacity: 0.9, weight: 2 })
            .addTo(grup).bindPopup(`<b>BAŞLANGIÇ</b><br>${noktalar[0].saat ?? ""}`);
          L.circleMarker(son, { radius: 8, color: "#991b1b", fillColor: "#ef4444", fillOpacity: 0.9, weight: 2 })
            .addTo(grup).bindPopup(`<b>BİTİŞ</b><br>${noktalar[noktalar.length - 1].saat ?? ""}`);
        }
        for (const ll of latlngs) tumBounds.push(ll);
      }
    }
    // ── EKSKAVATÖR ÇALIŞMA NOKTALARI — yerinde çalışan makinenin geçmişte çalıştığı yerler.
    // BEYAZ DOLGULU + makine rengi kenarlıklı (saydam halka kendi rota çizgisinde kayboluyordu).
    // KÜMELEME: yerinde çalışan makine saatlerce AYNI koordinata kayıt atar (10dk'da bir) → 15 kayıt
    // haritada tek nokta gibi görünüp "nokta atılmamış" sanılıyordu. Aynı konum (≈1m) tek marker'da
    // toplanır; kayıt sayısı arttıkça marker BÜYÜR, popup "N kayıt · ilk–son saat" gösterir. ──
    {
      const kumeler = new Map<string, { plaka: string; lat: number; lng: number; sayi: number; ilk: string | null; son: string | null; tarih: string }>();
      for (const n of calismaNoktalari ?? []) {
        if (n.lat == null || n.lng == null) continue;
        const key = `${plakaNorm(n.plaka)}|${n.rapor_tarihi}|${n.lat.toFixed(5)}|${n.lng.toFixed(5)}`;
        const e = kumeler.get(key);
        if (e) {
          e.sayi++;
          if (n.saat && (!e.ilk || n.saat < e.ilk)) e.ilk = n.saat;
          if (n.saat && (!e.son || n.saat > e.son)) e.son = n.saat;
        } else {
          kumeler.set(key, { plaka: n.plaka, lat: n.lat, lng: n.lng, sayi: 1, ilk: n.saat ?? null, son: n.saat ?? null, tarih: n.rapor_tarihi });
        }
      }
      for (const k of kumeler.values()) {
        const renk = renkAl(k.plaka);
        const tarih = k.tarih ? k.tarih.split("-").reverse().join(".") : "";
        const aralik = k.ilk ? `${String(k.ilk).slice(0, 5)}${k.son && k.son !== k.ilk ? "–" + String(k.son).slice(0, 5) : ""}` : "";
        L.circleMarker([k.lat, k.lng], { radius: Math.min(11, 4 + k.sayi * 0.5), color: renk, weight: 2.5, fillColor: "#ffffff", fillOpacity: 1, renderer: yolRenderer })
          .addTo(grup).bindPopup(`<b>🛠️ ${k.plaka}</b> · çalışma noktası<br>${tarih} ${aralik}<br>${k.sayi} kayıt${k.sayi > 1 ? " (bu noktada çalışmış)" : ""}`);
        tumBounds.push([k.lat, k.lng]);
      }
    }
    // Canlı açıksa araç konumlarını da çerçeveye kat (rota verisi olmayan günde canlıya odaklan)
    for (const k of canliVeriRef.current.konumlar ?? []) {
      if (k.lat != null && k.lng != null) tumBounds.push([k.lat, k.lng]);
    }
    // Yalnızca İLK açılışta otomatik ortala; sonra mevcut görünümü KORU.
    if (!gorunumRef.current && tumBounds.length) {
      map.fitBounds(tumBounds, { padding: [40, 40], maxZoom: 17 });
      const c = map.getCenter();
      gorunumRef.current = { merkez: [c.lat, c.lng], zoom: map.getZoom() };
    }
  }, [haritaHazir, secilenler, etkinTekrar, gridMesafe, transitHiz, tasinmaHiz, transitRenk, transitKalinlik, tekrarPencereSaat, reglajKal, renkAl, hamNoktaByPlaka, modelMap, gorunumRef, calismaNoktalari]);

  // KML export — Google Earth için: (1) seçili her ARAÇ/MAKİNE'nin rotası KENDİ RENGİNDE, (2) ekskavatör
  // ÇALIŞMA NOKTALARI (makine rengi, nokta), (3) haritaya YÜKLÜ KML katmanları (referans NetCAD/KML) kendi
  // renginde. Hepsi tek .kml'de → Google Earth'te güzergahlar + referans planlar birlikte görünür.
  async function exportKML() {
    if (secilenler.length === 0) { toast.error("Seçili araç yok.", { duration: toastSuresi() }); return; }
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    let stiller = "";
    // 1) ROTALAR — her araç kendi renginde
    let rotaPm = "";
    secilenler.forEach((kayit, idx) => {
      const noktalar = (kayit.noktalar ?? []).filter((p) => p.lat != null && p.lng != null);
      if (noktalar.length === 0) return;
      const coords = noktalar.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)},0`).join(" ");
      const sid = `r${idx}`, renk = kmlRenk(renkAl(kayit.plaka));
      stiller += `<Style id="${sid}"><LineStyle><color>${renk}</color><width>4</width></LineStyle></Style>`;
      rotaPm += `
      <Placemark><name>${esc(kayit.plaka)} rotası</name><description>${esc(`${kayit.arac_sinifi ?? ""} ${kayit.marka ?? ""} ${kayit.model ?? ""} · ${noktalar.length} nokta · ${kayit.toplam_mesafe ?? 0} km`)}</description><styleUrl>#${sid}</styleUrl><LineString><tessellate>1</tessellate><coordinates>${coords}</coordinates></LineString></Placemark>`;
    });
    // 2) ÇALIŞMA NOKTALARI — ekskavatör vb. (makine rengiyle nokta)
    let noktaPm = "";
    const seciliSet = new Set(secilenler.map((k) => plakaNorm(k.plaka)));
    const noktaStilVar = new Set<string>();
    for (const n of (calismaNoktalari ?? [])) {
      if (n.lat == null || n.lng == null || !seciliSet.has(plakaNorm(n.plaka))) continue;
      const sid = `n_${plakaNorm(n.plaka)}`;
      if (!noktaStilVar.has(sid)) { stiller += `<Style id="${sid}"><IconStyle><color>${kmlRenk(renkAl(n.plaka))}</color><scale>0.8</scale><Icon><href>http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href></Icon></IconStyle></Style>`; noktaStilVar.add(sid); }
      noktaPm += `
      <Placemark><name>${esc(n.plaka)}</name><description>çalışma noktası · ${esc((n.rapor_tarihi ?? "") + (n.saat ? " " + String(n.saat).slice(0, 5) : ""))}</description><styleUrl>#${sid}</styleUrl><Point><coordinates>${n.lng.toFixed(6)},${n.lat.toFixed(6)},0</coordinates></Point></Placemark>`;
    }
    // 3) YÜKLÜ KML KATMANLARI (referans NetCAD/KML) — ortak yardımcı, izinli+görünür olanlar kendi renginde
    const { stiller: ykStil, folder: ykFolder } = await yukluKatmanlarKml(katmanIzinliRef.current ?? undefined);
    stiller += ykStil;

    if (!rotaPm && !noktaPm && !ykFolder) { toast.error("Verilecek veri yok.", { duration: toastSuresi() }); return; }
    const dosyaBaslik = `${baslik.replace(/[^\w]+/g, "_")}_${bas === bitis ? bas : `${bas}_${bitis}`}`;
    const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${esc(dosyaBaslik)}</name>${stiller}
    <Folder><name>Rotalar</name>${rotaPm}</Folder>${noktaPm ? `\n    <Folder><name>Çalışma Noktaları</name>${noktaPm}</Folder>` : ""}${ykFolder}
  </Document>
</kml>`;
    const blob = new Blob([kml], { type: "application/vnd.google-earth.kml+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${dosyaBaslik.replace(/[^\w-]+/g, "_")}.kml`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("KML indirildi (rotalar + çalışma noktaları + yüklü katmanlar) — Google Earth'te açabilirsiniz.", { duration: toastSuresi() });
  }

  // Kapsayıcıyı kök yap → tarih değişince (loading) tam ekran kapanmaz (DOM node korunur).
  if (loading) return <div className="space-y-3 harita-tamekran-kapsayici relative"><HaritaIskelet /></div>;
  if (!bas || !bitis) {
    return (
      <div className="space-y-3 harita-tamekran-kapsayici relative">
        <div className="text-center py-16 bg-white rounded-lg border">
          <Route size={48} className="mx-auto text-gray-300 mb-4" />
          <p className="text-gray-500">Geçerli bir tarih aralığı seçin.</p>
          <div className="mt-4 max-w-[240px] mx-auto flex flex-col gap-1">{canliButton}</div>
          <SessizUyariKutu cihazlar={sessizCihazlar} onBeklemede={onSessizBeklemede} />
        </div>
      </div>
    );
  }
  if (araclar.length === 0 && !(canliKonumlar && canliKonumlar.length > 0)) {
    return (
      <div className="space-y-3 harita-tamekran-kapsayici relative">
        <div className="text-center py-16 bg-white rounded-lg border">
          <Route size={48} className="mx-auto text-gray-300 mb-4" />
          <p className="text-gray-500">
            {formatAralik(bas, bitis)} için {plakaFiltre ? "bu makinelere ait güzergah (Mesafe Bilgisi)" : "güzergah (Mesafe Bilgisi)"} verisi yok.
            <br />Tarihi değiştirin ya da &quot;Excel Yükle&quot; ile Mesafe Bilgisi raporu yükleyin.
          </p>
          <div className="mt-4 max-w-[240px] mx-auto flex flex-col gap-1">{canliButton}</div>
          <SessizUyariKutu cihazlar={sessizCihazlar} onBeklemede={onSessizBeklemede} />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 harita-tamekran-kapsayici relative">
      {/* Tam ekranda sol kenarda sekme paneli — normal modda gizli (globals.css) */}
      {sekmePanel}
      {/* Araç chip'leri (yan yana, çoklu seçim — renkli) + özet + KML */}
      <div className="bg-white rounded-lg border p-3 harita-arac-panel">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          {/* Sol: araç chip'leri + Güzergahı Göster */}
          <div className="flex flex-wrap items-center gap-1.5">
          {araclar.map((k) => {
            const secili = seciliPlakalar.has(k.plaka);
            const renk = renkAl(k.plaka);
            const omurgaKm = omurgaKmMap.get(k.plaka); // tek çizgi (yol) uzunluğu — varsa bunu göster
            return (
              <button key={k.plaka} type="button" onClick={() => toggle(k.plaka)}
                onDoubleClick={() => aracaOdaklan(k.plaka)}
                {...basma(k.plaka)}
                               title={`${k.plaka}${k.arac_sinifi ? " · " + k.arac_sinifi : ""}${k.marka ? " · " + k.marka : ""} — çift tıkla/dokun: araca odaklan`}
                style={{ ...UZUN_BASMA_STIL, ...(secili ? { borderColor: renk, background: renk + "14" } : {}) }}
                className={`px-2.5 py-1.5 rounded-lg border text-xs flex items-center gap-2 transition-colors select-none touch-manipulation ${
                  secili ? "text-gray-800" : "bg-white border-gray-200 text-gray-400 hover:border-gray-300"
                }`}>
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: renk, opacity: secili ? 1 : 0.4 }} />
                <span className="flex flex-col items-start leading-tight">
                  {/* PLAKA en üstte, model/cins hemen ALTINDA (ayrı satır). Kontak açıksa plakanın SOLUNDA yeşil nabız rozeti. */}
                  <span className="font-semibold flex items-center gap-1.5">
                    {kontakDurum.get(plakaNorm(k.plaka)) && <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse shrink-0" title="Kontağı açık — şu an çalışıyor" />}
                    {k.plaka}
                  </span>
                  {(() => { const ik = modelGoster ? (modelMap?.get(plakaNorm(k.plaka)) || k.model || k.arac_sinifi) : k.arac_sinifi; return ik ? <span className="text-[10px] font-normal opacity-60">{ik}</span> : null; })()}
                  {/* "km yol" satırı — İş Makineleri'nde gizli (makineler km değil saat bazlı). Nokta sayısı gösterilmez. */}
                  {baslik !== "İş Makineleri" && (
                    <span className="text-[10px] opacity-90" title={omurgaKm != null ? "Yol uzunluğu — haritadaki tek çizgi (git-gel tekrarları sayılmaz)" : "Toplam kat edilen mesafe"}>
                      {omurgaKm != null
                        ? `${omurgaKm.toLocaleString("tr-TR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })} km yol`
                        : `${Math.round(k.toplam_mesafe ?? 0)} km`}
                    </span>
                  )}
                  {/* SIRA: ilk kontak → çalışma → (kontak açık/rölanti) → son kontak */}
                  {(() => { const e = ilkSonKontakMap?.get(plakaNorm(k.plaka)); return e?.ilk ? (
                    <span className={`text-[10px] text-emerald-600 ${e.ilkT ? "italic opacity-80" : ""}`} title={e.ilkT ? "GPS'ten türetildi — Arvento kontak vermedi (tahmini)" : undefined}>🟢 {e.ilkT ? "~" : ""}{e.ilk.slice(0, 5)} ilk kontak</span>
                  ) : null; })()}
                  {(calismaSnMap || kontakRolantiMap) && (() => {
                    // Çalışma = İş Makineleri'nde hazır hesap (calismaSnMap), diğerlerinde max(kontak, rölanti).
                    let cal = calismaSnMap
                      ? (calismaSnMap.get(plakaNorm(k.plaka)) ?? 0)
                      : (() => { const kr = kontakRolantiMap!.get(plakaNorm(k.plaka)); return Math.max(kr?.kontak ?? 0, kr?.rolanti ?? 0); })();
                    // İlk→son penceresine kırpma YALNIZ ham (kontakRolantiMap) durumunda: Arvento kontak_sn/rolanti_sn
                    // rapor birikiminden şişebiliyor (ör. 3 saatlik pencerede 16 saat). calismaSnMap ise ZATEN gün-gün
                    // kırpılıp toplandı → tekrar kırpma YOK (aksi halde çok-günlük toplam tek-günlük ~24h pencereye kısılır).
                    const e = ilkSonKontakMap?.get(plakaNorm(k.plaka));
                    if (!calismaSnMap && e?.ilk && e?.son) {
                      const sn = (t: string) => { const p = t.split(":").map(Number); return (p[0] || 0) * 3600 + (p[1] || 0) * 60 + (p[2] || 0); };
                      const span = sn(e.son) - sn(e.ilk);
                      if (span > 0) cal = Math.min(cal, span);
                    }
                    return <span className="text-[10px] opacity-80">⏱ {formatSure(cal)} çalışma</span>;
                  })()}
                  {(() => { const e = ilkSonKontakMap?.get(plakaNorm(k.plaka)); return e?.son ? (
                    <span className={`text-[10px] text-red-600 ${e.sonT ? "italic opacity-80" : ""}`} title={e.sonT ? "GPS'ten türetildi — Arvento kontak vermedi (tahmini)" : undefined}>🔴 {e.sonT ? "~" : ""}{e.son.slice(0, 5)} son kontak</span>
                  ) : null; })()}
                </span>
              </button>
            );
          })}
          </div>
          {/* Sağ: özet + butonlar (Güzergahı Göster → KML İndir → Canlı) */}
          <div className="flex items-start gap-3">
            <div className="text-xs text-gray-600 text-right">
              <span className="font-semibold">{ozet.arac}</span>/{araclar.length} araç ·{" "}
              <Route size={12} className="inline" /> <strong className="text-[#1E3A5F]">{ozet.toplamKm.toLocaleString("tr-TR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })} km</strong> · {ozet.toplamNokta} nokta
              {calismaSnMap && (
                <div className="text-[11px] mt-0.5">⏱ Toplam çalışma: <strong className="text-[#1E3A5F]">{formatSure(ozet.toplamCalismaSn)}</strong></div>
              )}
              {sonGuncelleme && (
                <div className="text-[10px] text-gray-400 mt-0.5">🕒 Rapor güncellendi: <b className="text-gray-500">{sonGuncelleme.toLocaleTimeString("tr-TR")}</b></div>
              )}
            </div>
            <div className="flex flex-col gap-1">
              {araclar.length > 0 && (
                <button type="button" onClick={() => setHamGoster((v) => !v)}
                  title="Açıkken tüm Tanımlamalar filtreleri yok sayılır — tam (ham) rota gösterilir"
                  className={`h-6 px-1.5 rounded-md border text-[10px] font-medium whitespace-nowrap transition-colors ${hamGoster ? "bg-[#1E3A5F] text-white border-[#1E3A5F]" : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50"}`}>
                  {hamGoster ? "✓ Güzergahı Göster" : "Güzergahı Göster"}
                </button>
              )}
              {kmlIndir && (
                <Button variant="outline" size="sm" onClick={exportKML} className="h-6 px-1.5 gap-1 text-[10px]">
                  <Download size={11} /> KML İndir
                </Button>
              )}
              {canliButton}
            </div>
          </div>
        </div>
      </div>

      {/* Harita */}
      <div ref={mapRef} className="w-full rounded-lg border bg-gray-100 harita-leaflet" style={{ height: "65vh" }} />

      {/* Sağ-tık menüsü — Araca odaklan */}
      {odakMenu && (
        <SagTikMenu
          x={odakMenu.x} y={odakMenu.y} katman={1401}
          onKapat={() => setOdakMenu(null)}
          baslik={odakMenu.plaka}
        >
          <SagTikMaddesi simge={<span className="shrink-0">🎯</span>}
            onClick={() => { aracaOdaklan(odakMenu.plaka); setOdakMenu(null); }}>
            Araca odaklan
          </SagTikMaddesi>
          {/* Genel "Sayfayı Tanı" menüsü bu sayfada açılmıyor (telefonda iki menü üst üste
              biniyordu); tanıtım buradan izlenir. EN ALTTA: önce görüntüleme/düzenleme. */}
          <SayfayiTaniMaddesi onSecildi={() => setOdakMenu(null)} />
        </SagTikMenu>
      )}
    </div>
  );
}
