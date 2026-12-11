// ARAÇ LASTİKLERİ — karayolu araçlarında hangi lastik takımının VAR olduğu tek
// ekranda işaretlenir.
//
// TEK YER BURASI: lastik tikleri araç kartında YOK (kart zaten kalabalık), bütün
// işaretleme bu ekrandan yapılır. Kutucuk basılır basılmaz kaydedilir.
//
// YALNIZ ÖZMAL: kiralık aracın lastiği kiraya verenin işi, listeye girmez.
//
// "LASTİKLİ ARAÇ" ÖLÇÜSÜ SAYAÇ TİPİDİR: km sayaçlı araçlar karayolu aracıdır
// (binek, kamyonet, kamyon, çekici, treyler, motosiklet) — mevsimlik lastik
// değişimi bunlarda yapılır. Saat sayaçlı iş makineleri (ekskavatör, greyder,
// beko loder, traktör…) listeye girmez. Ölçü cins ADINA bağlanmadı: Tanımlamalar'a
// yeni bir karayolu cinsi eklenince (sayacı km seçilir) listeye kendiliğinden
// girsin, kodda ad güncellemek gerekmesin.
//
// TABLODA YALNIZ İŞARETLİ ARAÇLAR: hiçbir kutusu işaretli olmayan araçlar alttaki
// okun ardında durur. İş genelde "elimizde ne var" diye bakmak olduğu için liste
// kısa kalsın; işaretlenmemişler kaybolmasın diye ok başlığında SAYILARI yazar ve
// bir kutu işaretlenince araç kendiliğinden üstteki tabloya geçer.
//
// BOŞ ÜÇ KUTU "LASTİĞİ YOK" DEMEK DEĞİL: hiç dokunulmamış araç "Girilmedi"
// rozetiyle ayrılır (araclar.lastik_guncelleme boş). Bu ayrım olmasa, doldurulmamış
// bir satır "bu araçta kışlık yok" diye okunup yanlış lastik alınırdı.
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getAraclar, updateArac } from "@/lib/supabase/queries/araclar";
import { getLastikStok } from "@/lib/supabase/queries/lastik-stok";
import type { AracWithRelations, LastikStok } from "@/lib/supabase/types";
import PageHeader from "@/components/shared/page-header";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Search, CircleSlash, ChevronDown } from "lucide-react";
import toast from "react-hot-toast";
import LastikStokKarti from "@/components/shared/lastik-stok-karti";
import { useAuth, useOturumFiltresi } from "@/hooks";
import { trAramaNormalize } from "@/lib/utils/isim";

type Suzgec = "tumu" | "girilmedi" | "kislik_yok" | "yazlik_yok";

// mevsim: alt taraftaki yedek lastik stoğunda bu kutuya karşılık gelen değer.
// Stok kaydının aracı seçilmişse, o aracın satırında bu kutunun altında
// "stokta N" yazar. TİK ≠ STOK: tik "bu takım araçta var" demek, stok ise
// depoda duran yedek — ikisi karıştırılmasın diye ayrı satırda gösterilir.
const TIKLER = [
  { anahtar: "lastik_yazlik", etiket: "Yazlık", mevsim: "yazlik" },
  { anahtar: "lastik_kislik", etiket: "Kışlık", mevsim: "kislik" },
  { anahtar: "lastik_dort_mevsim", etiket: "Dört Mevsim", mevsim: "dort_mevsim" },
] as const;

/** Rozet ipucu: hangi ölçü, marka, kaç adet, nerede. */
const stokIpucu = (satirlar: LastikStok[]) =>
  satirlar
    .map((s) => `${s.olcu}${s.marka ? " · " + s.marka : ""} · ${s.adet} adet${s.yer ? " · " + s.yer : ""}`)
    .join("\n");

type Tik = (typeof TIKLER)[number]["anahtar"];

/** Bilgisi girilmiş mi — damga boşsa araca hiç dokunulmamıştır. */
const girildi = (a: AracWithRelations) => !!a.lastik_guncelleme;

/** Üç kutudan en az biri işaretli mi — üstteki tabloya bu araçlar çıkar. */
const isaretli = (a: AracWithRelations) =>
  !!(a.lastik_yazlik || a.lastik_kislik || a.lastik_dort_mevsim);

export default function AracLastikleriPage() {
  const { hasPermission } = useAuth();
  const yazabilir = hasPermission("yonetim-araclar", "duzenle");

  const [araclar, setAraclar] = useState<AracWithRelations[]>([]);
  const [loading, setLoading] = useState(true);
  const [kaydedilen, setKaydedilen] = useState<string | null>(null);
  const [arama, setArama] = useOturumFiltresi("arac-lastikleri:arama", "");
  const [suzgec, setSuzgec] = useOturumFiltresi<Suzgec>("arac-lastikleri:suzgec", "tumu");
  const [cins, setCins] = useOturumFiltresi("arac-lastikleri:cins", "tumu");
  const [isaretsizAcik, setIsaretsizAcik] = useOturumFiltresi("arac-lastikleri:isaretsiz-acik", false);
  // Yedek lastik stoğu: araca bağlanmış kayıtlar üstteki tabloda rozet olarak çıkar.
  const [stok, setStok] = useState<LastikStok[]>([]);

  const yukle = useCallback(async () => {
    try {
      const veri = await getAraclar();
      setAraclar(
        ((veri ?? []) as AracWithRelations[])
          .filter((a) => a.sayac_tipi === "km" && a.tip === "ozmal" && a.durum === "aktif")
          .sort((a, b) => a.plaka.localeCompare(b.plaka, "tr")),
      );
    } catch (e) {
      // SESSİZ GEÇME: liste boş görünürse kullanıcı "araç yok" sanır.
      toast.error(`Araçlar okunamadı: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLoading(false);
    }
  }, []);

  const stokYukle = useCallback(async () => {
    try {
      setStok(await getLastikStok());
    } catch (e) {
      // SESSİZ GEÇME: rozet çıkmayınca "yedek yok" sanılır, ikinci kez lastik alınır.
      toast.error(`Yedek lastik stoğu okunamadı: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, []);

  useEffect(() => { void yukle(); }, [yukle]);
  useEffect(() => { void stokYukle(); }, [stokYukle]);

  // Araç id → o araca bağlanmış stok satırları.
  const stokHaritasi = useMemo(() => {
    const m = new Map<string, LastikStok[]>();
    for (const s of stok) {
      if (!s.arac_id) continue;
      const dizi = m.get(s.arac_id);
      if (dizi) dizi.push(s); else m.set(s.arac_id, [s]);
    }
    return m;
  }, [stok]);

  const cinsler = useMemo(
    () => [...new Set(araclar.map((a) => a.cinsi).filter((x): x is string => !!x))]
      .sort((a, b) => a.localeCompare(b, "tr")),
    [araclar],
  );

  const liste = useMemo(() => {
    const q = trAramaNormalize(arama.trim());
    return araclar.filter((a) => {
      if (cins !== "tumu" && a.cinsi !== cins) return false;
      if (suzgec === "girilmedi" && girildi(a)) return false;
      if (suzgec === "kislik_yok" && a.lastik_kislik) return false;
      if (suzgec === "yazlik_yok" && a.lastik_yazlik) return false;
      if (!q) return true;
      return trAramaNormalize(
        `${a.plaka} ${a.marka ?? ""} ${a.model ?? ""} ${a.santiyeler?.is_adi ?? ""}`,
      ).includes(q);
    });
  }, [araclar, arama, cins, suzgec]);

  const isaretliler = useMemo(() => liste.filter(isaretli), [liste]);
  const isaretsizler = useMemo(() => liste.filter((a) => !isaretli(a)), [liste]);

  // Özet sayılar SÜZGEÇTEN BAĞIMSIZ: "kaç araçta bilgi eksik" sorusunun cevabı,
  // o an hangi süzgeçte olduğuna göre değişmesin.
  const girilmeyen = araclar.filter((a) => !girildi(a)).length;
  const kisligiYok = araclar.filter((a) => girildi(a) && !a.lastik_kislik).length;

  async function tikla(arac: AracWithRelations, anahtar: Tik, deger: boolean) {
    if (!yazabilir) return;
    const onceki = araclar;
    // Önce ekranda göster, sonra kaydet: araçları sırayla işaretlerken beklenmesin.
    setAraclar((p) => p.map((a) => (a.id === arac.id ? { ...a, [anahtar]: deger } : a)));
    setKaydedilen(arac.id);
    try {
      const yeni = await updateArac(arac.id, { [anahtar]: deger });
      // Damgayı (kim/ne zaman) veritabanı vuruyor; dönen satırdan alınır.
      setAraclar((p) => p.map((a) => (a.id === arac.id
        ? {
          ...a,
          lastik_guncelleme: yeni.lastik_guncelleme ?? a.lastik_guncelleme,
          lastik_guncelleyen_ad: yeni.lastik_guncelleyen_ad ?? a.lastik_guncelleyen_ad,
        }
        : a)));
    } catch (e) {
      // KAYDEDİLMEDİYSE EKRAN DA GERİ ALINIR: tik ekranda kalıp veritabanında
      // olmazsa kullanıcı işi bitmiş sanır.
      setAraclar(onceki);
      toast.error(`${arac.plaka} kaydedilemedi: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setKaydedilen(null);
    }
  }

  // Aynı tablo iki yerde çiziliyor (işaretliler + okun ardındakiler). Bileşen
  // yapılmadı: her render'da yeni bileşen tipi doğup satırlar yeniden monte olmasın.
  const tabloYaz = (satirlar: AracWithRelations[]) => (
    <div className="max-h-[70vh] overflow-auto rounded-lg border border-gray-200 bg-white">
      <Table noWrapper>
        <TableHeader className="sticky top-0 z-10 bg-white shadow-sm">
          <TableRow>
            <TableHead className="w-[50px]">No</TableHead>
            <TableHead>Plaka</TableHead>
            <TableHead>Marka / Model</TableHead>
            <TableHead className="hidden md:table-cell">Cinsi</TableHead>
            <TableHead className="hidden lg:table-cell">Şantiye</TableHead>
            {TIKLER.map((t) => (
              <TableHead key={t.anahtar} className="text-center whitespace-nowrap">{t.etiket}</TableHead>
            ))}
            <TableHead className="hidden md:table-cell whitespace-nowrap">Son kayıt</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {satirlar.map((a, i) => {
            const aracStok = stokHaritasi.get(a.id) ?? [];
            // Mevsimi yazılmamış yedekler hiçbir kutunun altına yazılamaz —
            // "dört mevsim" sayılmaz, plakanın altında ayrıca gösterilir.
            const mevsimsiz = aracStok.filter((s) => !s.mevsim);
            const mevsimsizAdet = mevsimsiz.reduce((t, s) => t + (s.adet ?? 0), 0);
            return (
            <TableRow key={a.id} className={kaydedilen === a.id ? "bg-blue-50/60" : "hover:bg-gray-50"}>
              <TableCell className="tabular-nums text-gray-500">{i + 1}</TableCell>
              <TableCell className="font-bold whitespace-nowrap">
                {a.plaka}
                {mevsimsizAdet > 0 && (
                  <div className="text-[10.5px] font-normal text-gray-500" title={stokIpucu(mevsimsiz)}>
                    stokta {mevsimsizAdet} (mevsimi yazılmamış)
                  </div>
                )}
              </TableCell>
              <TableCell className="text-[13px] text-gray-700">
                {[a.marka, a.model].filter(Boolean).join(" ") || "—"}
              </TableCell>
              <TableCell className="hidden md:table-cell text-[13px] text-gray-600">{a.cinsi ?? "—"}</TableCell>
              <TableCell className="hidden lg:table-cell max-w-[220px] truncate text-[13px] text-gray-600"
                title={a.santiyeler?.is_adi ?? ""}>
                {a.santiyeler?.is_adi ?? "—"}
              </TableCell>
              {TIKLER.map((t) => {
                const mevsimStok = aracStok.filter((s) => s.mevsim === t.mevsim);
                const stokAdet = mevsimStok.reduce((x, s) => x + (s.adet ?? 0), 0);
                return (
                <TableCell key={t.anahtar} className="text-center">
                  <input
                    type="checkbox"
                    aria-label={`${a.plaka} ${t.etiket} lastik`}
                    className="h-4 w-4 cursor-pointer accent-[#1E3A5F] disabled:cursor-not-allowed"
                    checked={!!a[t.anahtar]}
                    disabled={!yazabilir}
                    onChange={(e) => void tikla(a, t.anahtar, e.target.checked)}
                  />
                  {stokAdet > 0 && (
                    // TAKILI DEĞİL, YEDEK: alttaki stok kartında bu araca bağlanmış
                    // lastikler. Kutunun tiki ile karıştırılmasın diye ayrı renkte.
                    <div className="mt-0.5 whitespace-nowrap text-[10.5px] font-semibold text-emerald-700"
                      title={`Stokta yedek:\n${stokIpucu(mevsimStok)}`}>
                      stokta {stokAdet}
                    </div>
                  )}
                </TableCell>
                );
              })}
              <TableCell className="hidden md:table-cell whitespace-nowrap text-[12px] text-gray-500">
                {girildi(a) ? (
                  <>
                    {new Date(a.lastik_guncelleme as string).toLocaleDateString("tr-TR")}
                    {a.lastik_guncelleyen_ad ? ` · ${a.lastik_guncelleyen_ad}` : ""}
                  </>
                ) : (
                  <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-700">Girilmedi</span>
                )}
              </TableCell>
            </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );

  const suzgecDugmeleri: { deger: Suzgec; etiket: string }[] = [
    { deger: "tumu", etiket: "Tümü" },
    { deger: "girilmedi", etiket: "Girilmemiş" },
    { deger: "kislik_yok", etiket: "Kışlığı yok" },
    { deger: "yazlik_yok", etiket: "Yazlığı yok" },
  ];

  return (
    <div>
      <PageHeader title="Araç Lastikleri" />

      <div className="mb-4 rounded-lg border border-gray-200 bg-white p-3">
        <p className="mb-3 text-[12.5px] leading-5 text-gray-600">
          Yalnız <strong>özmal karayolu araçları</strong> listelenir (aktif, km sayaçlı: binek, kamyonet,
          kamyon, çekici, treyler, motosiklet). Kutucuğa basıldığı anda
          kaydedilir. Tabloda <strong>işaretli araçlar</strong> durur; hiç kutusu işaretlenmemiş olanlar
          alttaki okun ardındadır. Oradaki bir kutuyu işaretleyince araç yukarıdaki tabloya geçer.
          Hiç dokunulmamış araç <strong>“Girilmedi”</strong> rozetiyle ayrılır — boş kutu “lastiği yok”
          demek değildir. Kutunun altındaki yeşil <strong>“stokta N”</strong> yazısı, aşağıdaki yedek
          lastik stoğunda <em>o araca</em> bağlanmış lastikleri gösterir: takılı değil, depoda yedek
          duruyor demektir.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <Input className="h-9 w-56 pl-8 text-[13px]" placeholder="Plaka, marka, şantiye…"
              value={arama} onChange={(e) => setArama(e.target.value)} />
          </div>
          <select value={cins} onChange={(e) => setCins(e.target.value)}
            className="h-9 rounded-md border border-gray-200 bg-white px-2 text-[12.5px] text-gray-700">
            <option value="tumu">Tüm cinsler</option>
            {cinsler.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <div className="flex overflow-hidden rounded-md border border-gray-200">
            {suzgecDugmeleri.map((s) => (
              <button key={s.deger} type="button" onClick={() => setSuzgec(s.deger)}
                className={`px-3 py-1.5 text-[12.5px] ${suzgec === s.deger ? "bg-[#1E3A5F] text-white" : "bg-white text-gray-600 hover:bg-gray-50"}`}>
                {s.etiket}
              </button>
            ))}
          </div>
          <span className="ml-auto text-[12.5px] text-gray-600">
            {araclar.length} araç · {araclar.filter(isaretli).length} işaretli
            {girilmeyen > 0 && <> · <span className="text-amber-700">{girilmeyen} araçta bilgi girilmedi</span></>}
            {kisligiYok > 0 && <> · <span className="text-gray-700">{kisligiYok} araçta kışlık yok</span></>}
          </span>
        </div>
      </div>

      {!yazabilir && (
        <p className="mb-3 text-[12.5px] text-amber-700">
          Araç düzenleme yetkiniz yok; liste yalnız okunabilir.
        </p>
      )}

      {loading ? (
        <div className="space-y-2">
          {[...Array(6)].map((_, i) => <div key={i} className="h-12 animate-pulse rounded bg-gray-200" />)}
        </div>
      ) : liste.length === 0 ? (
        <div className="rounded-lg border border-gray-200 bg-white py-14 text-center">
          <CircleSlash size={40} className="mx-auto mb-3 text-gray-300" />
          <p className="text-gray-500">
            {araclar.length === 0
              ? "Km sayaçlı aktif özmal araç bulunamadı."
              : "Bu süzgeçle eşleşen araç yok."}
          </p>
        </div>
      ) : (
        <>
          {isaretliler.length > 0 ? (
            tabloYaz(isaretliler)
          ) : (
            <div className="rounded-lg border border-gray-200 bg-white py-10 text-center text-[13px] text-gray-500">
              Bu süzgeçte işaretli araç yok — aşağıdaki oku açıp işaretleyebilirsiniz.
            </div>
          )}

          {isaretsizler.length > 0 && (
            <div className="mt-4">
              <button type="button" onClick={() => setIsaretsizAcik(!isaretsizAcik)}
                aria-expanded={isaretsizAcik}
                className="flex w-full items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-left hover:bg-gray-50">
                <ChevronDown size={16}
                  className={`shrink-0 text-gray-400 transition-transform ${isaretsizAcik ? "rotate-180" : ""}`} />
                <span className="text-[13px] font-medium text-gray-700">
                  İşaretlenmemiş araçlar ({isaretsizler.length})
                </span>
                <span className="ml-auto text-[11.5px] text-gray-500">
                  {isaretsizAcik ? "gizlemek için tıkla" : "işaretlemek için tıkla"}
                </span>
              </button>
              {isaretsizAcik && <div className="mt-2">{tabloYaz(isaretsizler)}</div>}
            </div>
          )}
        </>
      )}

      {/* YEDEK LASTİK STOĞU — araçlara takılı olanlar değil, elde duranlar. */}
      <LastikStokKarti yazabilir={yazabilir} araclar={araclar} onDegisti={() => void stokYukle()} />
    </div>
  );
}
