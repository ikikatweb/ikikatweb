// ARAÇ LASTİKLERİ — "hangi araçta hangi lastik var, yedeği var mı, elimizde
// fazladan ne duruyor" sorularının tamamı tek ekranda.
//
// İKİ BÖLÜM:
//   1) ARAÇ LİSTESİ — her araçta Yazlık / Kışlık / Dört Mevsim düğmeleri ve o
//      araca ayrılmış yedekler. Düğmeye basıldığı anda kaydedilir.
//   2) FAZLA LASTİKLER — hiçbir araca bağlanmamış yedekler (havuz). "Bu ölçüden
//      elimizde var mı" diye bakılacak yer burası; ikinci kez aynı lastik
//      alınmasın diye ayrı bölüm hâlinde duruyor.
//
// TAKILI İLE YEDEK AYRI ŞEYDİR: düğme "bu takım araçta VAR" demek, yedek rozeti
// "depoda bu araç için ayrılmış lastik duruyor" demek. Karışmasın diye ayrı
// sütun ve ayrı renk.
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
// BOŞ ÜÇ DÜĞME "LASTİĞİ YOK" DEMEK DEĞİL: hiç dokunulmamış araç "Girilmedi"
// rozetiyle ayrılır (araclar.lastik_guncelleme boş). Bu ayrım olmasa, doldurulmamış
// bir satır "bu araçta kışlık yok" diye okunup yanlış lastik alınırdı.
//
// 11.12.2026 YENİDEN TASARIM: yedek stoğu sayfanın en altında ayrı bir kartta
// duruyordu; "şu aracın yedeği var mı" sorusu iki tabloyu elle eşleştirmeyi
// gerektiriyordu. Artık yedekler araç satırının içinde. Hiçbir lastiği
// işaretlenmemiş araçların okun ardında durması korundu — liste kısa kalsın.
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getAraclar, updateArac } from "@/lib/supabase/queries/araclar";
import { getLastikStok, updateLastikStok, deleteLastikStok } from "@/lib/supabase/queries/lastik-stok";
import type { AracWithRelations, LastikStok } from "@/lib/supabase/types";
import PageHeader from "@/components/shared/page-header";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search, CircleSlash, Plus, Pencil, Trash2, X, Package, Check, ChevronDown } from "lucide-react";
import toast from "react-hot-toast";
import YedekLastikDialog, { mevsimYaz } from "@/components/shared/yedek-lastik-dialog";
import { useAuth, useOturumFiltresi, useUzunBasma } from "@/hooks";
import { SagTikMenu, SagTikMaddesi } from "@/components/shared/sag-tik-menu";
import { trAramaNormalize } from "@/lib/utils/isim";

type Suzgec = "tumu" | "girilmedi" | "kislik_yok" | "yazlik_yok" | "yedegi_var";

// mevsim: yedek lastik kaydında bu düğmeye karşılık gelen değer.
const TIKLER = [
  { anahtar: "lastik_yazlik", etiket: "Yazlık", mevsim: "yazlik" },
  { anahtar: "lastik_kislik", etiket: "Kışlık", mevsim: "kislik" },
  { anahtar: "lastik_dort_mevsim", etiket: "Dört Mevsim", mevsim: "dort_mevsim" },
] as const;

type Tik = (typeof TIKLER)[number]["anahtar"];

/** Bilgisi girilmiş mi — damga boşsa araca hiç dokunulmamıştır. */
const girildi = (a: AracWithRelations) => !!a.lastik_guncelleme;

/**
 * Üç lastikten en az biri işaretli mi. İŞARETSİZLER ANA TABLODA DURMAZ: iş
 * genelde "elimizde ne var" diye bakmak olduğu için liste kısa kalsın. Gizlenen
 * araçlar kaybolmasın diye okun başlığında sayıları yazar; bir lastik
 * işaretlenince araç kendiliğinden üstteki tabloya geçer.
 */
const isaretli = (a: AracWithRelations) =>
  !!(a.lastik_yazlik || a.lastik_kislik || a.lastik_dort_mevsim);

/** Yedek rozetinin üstünde çıkan tam künye. */
const yedekKunye = (s: LastikStok) =>
  [
    s.olcu,
    mevsimYaz(s.mevsim),
    `${s.adet} adet`,
    s.marka ?? null,
    s.uretim_yili ? `${s.uretim_yili} üretim` : null,
    s.yer ?? null,
  ].filter(Boolean).join(" · ");

export default function AracLastikleriPage() {
  const { hasPermission } = useAuth();
  const yazabilir = hasPermission("yonetim-araclar", "duzenle");

  const [araclar, setAraclar] = useState<AracWithRelations[]>([]);
  const [stok, setStok] = useState<LastikStok[]>([]);
  /** SATIR İŞLEMLERİ TELEFONDA MENÜDEN — İşlem sütunu 768 px altında çizilmiyor,
   *  satıra basılı tutunca aynı işlemler menüden geliyor (28.12.2026, site geneli
   *  karar). Bilgisayarda düğmeler yerinde kaldığı için sağ tık BAĞLANMAZ. */
  const [satirMenu, setSatirMenu] = useState<{ s: LastikStok; x: number; y: number } | null>(null);
  const uzunBasma = useUzunBasma();
  const [loading, setLoading] = useState(true);
  const [kaydedilen, setKaydedilen] = useState<string | null>(null);
  const [arama, setArama] = useOturumFiltresi("arac-lastikleri:arama", "");
  const [suzgec, setSuzgec] = useOturumFiltresi<Suzgec>("arac-lastikleri:suzgec", "tumu");
  const [cins, setCins] = useOturumFiltresi("arac-lastikleri:cins", "tumu");
  const [isaretsizAcik, setIsaretsizAcik] = useOturumFiltresi("arac-lastikleri:isaretsiz-acik", false);

  // Yedek ekleme/düzenleme penceresi
  const [dialogAcik, setDialogAcik] = useState(false);
  const [dialogKayit, setDialogKayit] = useState<LastikStok | null>(null);
  const [dialogAracId, setDialogAracId] = useState<string | null>(null);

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
      // SESSİZ GEÇME: yedek görünmeyince "yok" sanılır, ikinci kez lastik alınır.
      toast.error(`Yedek lastikler okunamadı: ${e instanceof Error ? e.message : String(e)}`);
    }
  }, []);

  useEffect(() => { void yukle(); }, [yukle]);
  useEffect(() => { void stokYukle(); }, [stokYukle]);

  const araclarKisa = useMemo(
    () => araclar.map((a) => ({ id: a.id, plaka: a.plaka })),
    [araclar],
  );

  /** Araç id → o araca ayrılmış yedekler. */
  const aracYedekleri = useMemo(() => {
    const m = new Map<string, LastikStok[]>();
    for (const s of stok) {
      if (!s.arac_id) continue;
      const d = m.get(s.arac_id);
      if (d) d.push(s); else m.set(s.arac_id, [s]);
    }
    return m;
  }, [stok]);

  /** Hiçbir araca bağlanmamış yedekler — "fazla lastikler" havuzu. */
  const havuz = useMemo(() => stok.filter((s) => !s.arac_id), [stok]);
  const havuzAdet = havuz.reduce((t, s) => t + (s.adet ?? 0), 0);
  const bagliAdet = stok.reduce((t, s) => t + (s.arac_id ? (s.adet ?? 0) : 0), 0);

  /** Havuzda hangi ölçüden kaç tane var — "bu ölçü elimizde var mı" özeti. */
  const havuzOlculeri = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of havuz) m.set(s.olcu, (m.get(s.olcu) ?? 0) + (s.adet ?? 0));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "tr"));
  }, [havuz]);

  const olcuOnerileri = useMemo(
    () => [...new Set(stok.map((s) => s.olcu))].sort((a, b) => a.localeCompare(b, "tr")),
    [stok],
  );
  const yerOnerileri = useMemo(
    () => [...new Set(stok.map((s) => s.yer).filter((x): x is string => !!x))]
      .sort((a, b) => a.localeCompare(b, "tr")),
    [stok],
  );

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
      if (suzgec === "yedegi_var" && !aracYedekleri.has(a.id)) return false;
      if (!q) return true;
      return trAramaNormalize(
        `${a.plaka} ${a.marka ?? ""} ${a.model ?? ""} ${a.santiyeler?.is_adi ?? ""}`,
      ).includes(q);
    });
  }, [araclar, arama, cins, suzgec, aracYedekleri]);

  const isaretliler = useMemo(() => liste.filter(isaretli), [liste]);
  const isaretsizler = useMemo(() => liste.filter((a) => !isaretli(a)), [liste]);

  // Özet sayılar SÜZGEÇTEN BAĞIMSIZ: "kaç araçta bilgi eksik" sorusunun cevabı,
  // o an hangi süzgeçte olduğuna göre değişmesin.
  const girilmeyen = araclar.filter((a) => !girildi(a)).length;
  const kisligiYok = araclar.filter((a) => girildi(a) && !a.lastik_kislik).length;
  const yazligiYok = araclar.filter((a) => girildi(a) && !a.lastik_yazlik).length;
  const yedegiOlan = araclar.filter((a) => aracYedekleri.has(a.id)).length;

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
      // KAYDEDİLMEDİYSE EKRAN DA GERİ ALINIR.
      setAraclar(onceki);
      toast.error(`${arac.plaka} kaydedilemedi: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setKaydedilen(null);
    }
  }

  /** Yedeği araçtan çıkar — SİLMEZ, fazla lastiklere düşer. */
  async function aractanCikar(s: LastikStok, plaka: string) {
    if (!yazabilir) return;
    const onceki = stok;
    setStok((p) => p.map((x) => (x.id === s.id ? { ...x, arac_id: null } : x)));
    try {
      await updateLastikStok(s.id, { arac_id: null });
      toast.success(`${s.olcu} · ${s.adet} adet ${plaka} aracından çıkarıldı, fazla lastiklere düştü.`);
    } catch (e) {
      setStok(onceki);
      toast.error(`Çıkarılamadı: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** Havuzdaki yedeği bir araca bağla. */
  async function aracaAta(s: LastikStok, aracId: string) {
    if (!yazabilir || !aracId) return;
    const plaka = araclar.find((a) => a.id === aracId)?.plaka ?? "";
    const onceki = stok;
    setStok((p) => p.map((x) => (x.id === s.id ? { ...x, arac_id: aracId } : x)));
    try {
      await updateLastikStok(s.id, { arac_id: aracId });
      toast.success(`${s.olcu} · ${s.adet} adet ${plaka} aracına bağlandı.`);
    } catch (e) {
      setStok(onceki);
      toast.error(`Bağlanamadı: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function yedekSil(s: LastikStok) {
    if (!yazabilir) return;
    if (!window.confirm(`${yedekKunye(s)} kaydı tamamen silinsin mi?`)) return;
    const onceki = stok;
    setStok((p) => p.filter((x) => x.id !== s.id));
    try {
      await deleteLastikStok(s.id);
    } catch (e) {
      setStok(onceki);
      toast.error(`Silinemedi: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  function yedekEkle(aracId: string | null) {
    setDialogKayit(null);
    setDialogAracId(aracId);
    setDialogAcik(true);
  }

  function yedekDuzenle(s: LastikStok) {
    setDialogKayit(s);
    setDialogAracId(s.arac_id);
    setDialogAcik(true);
  }

  const suzgecDugmeleri: { deger: Suzgec; etiket: string; sayi: number }[] = [
    { deger: "tumu", etiket: "Tümü", sayi: araclar.length },
    { deger: "girilmedi", etiket: "Girilmemiş", sayi: girilmeyen },
    { deger: "kislik_yok", etiket: "Kışlığı yok", sayi: kisligiYok },
    { deger: "yazlik_yok", etiket: "Yazlığı yok", sayi: yazligiYok },
    { deger: "yedegi_var", etiket: "Yedeği var", sayi: yedegiOlan },
  ];

  const ozetKutulari = [
    { baslik: "Araç", deger: araclar.length, alt: `${araclar.length - girilmeyen} tanesinde bilgi girildi`, renk: "text-[#1E3A5F]" },
    { baslik: "Kışlığı yok", deger: kisligiYok, alt: "bilgisi girilmiş araçlarda", renk: kisligiYok > 0 ? "text-amber-700" : "text-gray-400" },
    { baslik: "Araca ayrılmış yedek", deger: bagliAdet, alt: `${yedegiOlan} araçta`, renk: "text-emerald-700" },
    { baslik: "Fazla lastik", deger: havuzAdet, alt: "aracı belli değil", renk: havuzAdet > 0 ? "text-indigo-700" : "text-gray-400" },
  ];

  // Aynı tablo iki yerde çiziliyor (işaretliler + okun ardındakiler). Bileşen
  // yapılmadı: her render'da yeni bileşen tipi doğup satırlar yeniden monte olmasın.
  const tabloYaz = (satirlar: AracWithRelations[]) => (
        <div className="max-h-[70vh] overflow-auto rounded-lg border border-gray-200 bg-white">
          <Table noWrapper>
            <TableHeader className="sticky top-0 z-10 bg-white shadow-sm">
              <TableRow>
                <TableHead className="w-[46px]">No</TableHead>
                <TableHead>Araç</TableHead>
                <TableHead className="w-[300px] whitespace-nowrap">Araçtaki lastikler</TableHead>
                <TableHead>Bu araç için ayrılmış yedekler</TableHead>
                <TableHead className="hidden lg:table-cell whitespace-nowrap">Son kayıt</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {satirlar.map((a, i) => {
                const yedekler = aracYedekleri.get(a.id) ?? [];
                return (
                  <TableRow key={a.id} className={kaydedilen === a.id ? "bg-blue-50/60" : "hover:bg-gray-50/60"}>
                    <TableCell className="align-top tabular-nums text-gray-400">{i + 1}</TableCell>

                    {/* ARAÇ — plaka, altında marka/model · cins, sonra şantiye */}
                    <TableCell className="align-top">
                      <div className="whitespace-nowrap font-bold">{a.plaka}</div>
                      <div className="text-[11.5px] text-gray-500">
                        {[a.marka, a.model].filter(Boolean).join(" ") || "—"}
                        {a.cinsi ? ` · ${a.cinsi}` : ""}
                      </div>
                      {a.santiyeler?.is_adi && (
                        <div className="max-w-[200px] truncate text-[11px] text-gray-400"
                          title={a.santiyeler.is_adi}>
                          {a.santiyeler.is_adi}
                        </div>
                      )}
                    </TableCell>

                    {/* ARAÇTAKİ LASTİKLER — tek tıkla var/yok */}
                    <TableCell className="align-top">
                      <div className="flex flex-wrap gap-1 xl:flex-nowrap">
                        {TIKLER.map((t) => {
                          const acik = !!a[t.anahtar];
                          return (
                            <button
                              key={t.anahtar}
                              type="button"
                              disabled={!yazabilir}
                              aria-pressed={acik}
                              title={yazabilir
                                ? (acik ? `${t.etiket}: var — kaldırmak için tıklayın` : `${t.etiket}: yok — eklemek için tıklayın`)
                                : `${t.etiket}: ${acik ? "var" : "yok"}`}
                              onClick={() => void tikla(a, t.anahtar, !acik)}
                              className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                                acik
                                  ? "border-[#1E3A5F] bg-[#1E3A5F] text-white"
                                  : "border-gray-200 bg-white text-gray-400 hover:border-gray-300 hover:text-gray-600"
                              } ${yazabilir ? "cursor-pointer" : "cursor-default"}`}
                            >
                              {acik ? <Check size={12} /> : <X size={12} />}
                              {t.etiket}
                            </button>
                          );
                        })}
                      </div>
                    </TableCell>

                    {/* YEDEKLER — rozete tıkla düzenle, × ile araçtan çıkar (silmez) */}
                    <TableCell className="align-top">
                      <div className="flex flex-wrap items-center gap-1">
                        {yedekler.map((s) => (
                          <span key={s.id} title={yedekKunye(s)}
                            className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 py-0.5 pl-2 pr-1 text-[11.5px] text-emerald-800">
                            <button type="button" disabled={!yazabilir}
                              onClick={() => yedekDuzenle(s)}
                              className={yazabilir ? "cursor-pointer hover:underline" : "cursor-default"}>
                              {s.olcu} · {mevsimYaz(s.mevsim)} · {s.adet}
                            </button>
                            {yazabilir && (
                              <button type="button" title="Araçtan çıkar (silinmez, fazla lastiklere düşer)"
                                onClick={() => void aractanCikar(s, a.plaka)}
                                className="rounded-full p-0.5 text-emerald-600 hover:bg-emerald-200 hover:text-emerald-900">
                                <X size={12} />
                              </button>
                            )}
                          </span>
                        ))}
                        {yedekler.length === 0 && (
                          <span className="text-[11.5px] text-gray-400">yedek yok</span>
                        )}
                        {yazabilir && (
                          <button type="button" title="Bu araca yedek lastik ekle"
                            onClick={() => yedekEkle(a.id)}
                            className="rounded-full border border-dashed border-gray-300 p-1 text-gray-400 hover:border-[#1E3A5F] hover:text-[#1E3A5F]">
                            <Plus size={12} />
                          </button>
                        )}
                      </div>
                    </TableCell>

                    <TableCell className="hidden align-top whitespace-nowrap text-[11.5px] text-gray-500 lg:table-cell">
                      {girildi(a) ? (
                        <>
                          {new Date(a.lastik_guncelleme as string).toLocaleDateString("tr-TR")}
                          {a.lastik_guncelleyen_ad ? <div className="text-gray-400">{a.lastik_guncelleyen_ad}</div> : null}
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

  return (
    <div className="pb-4">
      <PageHeader title="Araç Lastikleri" />

      {/* ÖZET — sayfaya bakınca ilk görülecek dört rakam. */}
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {ozetKutulari.map((k) => (
          <div key={k.baslik} className="rounded-lg border border-gray-200 bg-white px-3 py-2">
            <div className="text-[11.5px] text-gray-500">{k.baslik}</div>
            <div className={`text-[20px] font-bold leading-6 ${k.renk}`}>{k.deger}</div>
            <div className="text-[11px] text-gray-400">{k.alt}</div>
          </div>
        ))}
      </div>

      <div className="mb-3 rounded-lg border border-gray-200 bg-white p-3">
        <p className="mb-3 text-[12.5px] leading-5 text-gray-600">
          Yalnız <strong>özmal karayolu araçları</strong> listelenir (aktif, km sayaçlı).
          Lastik düğmesine basıldığı anda kaydedilir: <strong>dolu düğme</strong> o takımın araçta
          olduğunu gösterir. Yanındaki yeşil rozetler <strong>o araç için ayrılmış yedekleri</strong>{" "}
          gösterir — takılı değil, depoda duruyor demektir. Hiç dokunulmamış araç{" "}
          <strong>&ldquo;Girilmedi&rdquo;</strong> rozetiyle ayrılır; boş düğme &ldquo;lastiği yok&rdquo; demek değildir.
          Hiçbir lastiği işaretlenmemiş araçlar tablonun altındaki okun ardındadır; oradan bir lastik
          işaretlenince araç yukarıdaki tabloya geçer.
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
                className={`whitespace-nowrap px-3 py-1.5 text-[12.5px] ${suzgec === s.deger ? "bg-[#1E3A5F] text-white" : "bg-white text-gray-600 hover:bg-gray-50"}`}>
                {s.etiket}
                <span className={suzgec === s.deger ? "ml-1 opacity-80" : "ml-1 text-gray-400"}>{s.sayi}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {!yazabilir && (
        <p className="mb-3 text-[12.5px] text-amber-700">
          Araç düzenleme yetkiniz yok; sayfa yalnız okunabilir.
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
          {isaretliler.length > 0 ? tabloYaz(isaretliler) : (
            <div className="rounded-lg border border-gray-200 bg-white py-10 text-center text-[13px] text-gray-500">
              Bu süzgeçte hiçbir lastiği işaretli araç yok — aşağıdaki oku açıp işaretleyebilirsiniz.
            </div>
          )}

          {isaretsizler.length > 0 && (
            <div className="mt-3">
              <button type="button" onClick={() => setIsaretsizAcik(!isaretsizAcik)}
                aria-expanded={isaretsizAcik}
                className="flex w-full items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-left hover:bg-gray-50">
                <ChevronDown size={16}
                  className={`shrink-0 text-gray-400 transition-transform ${isaretsizAcik ? "rotate-180" : ""}`} />
                <span className="text-[13px] font-medium text-gray-700">
                  Lastiği işaretlenmemiş araçlar ({isaretsizler.length})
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

      {/* ───────── FAZLA LASTİKLER (havuz) ───────── */}
      <div className="mt-6">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-[15px] font-semibold text-[#1E3A5F]">
            <Package size={17} /> Fazla Lastikler
            <span className="text-[12.5px] font-normal text-gray-500">— aracı belli olmayan yedekler</span>
          </h2>
          {yazabilir && (
            <Button type="button" size="sm" className="h-8" onClick={() => yedekEkle(null)}>
              <Plus size={14} className="mr-1" /> Yedek lastik ekle
            </Button>
          )}
        </div>

        {/* "Bu ölçüden elimizde var mı" — ikinci kez almadan önce bakılacak yer. */}
        {havuzOlculeri.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {havuzOlculeri.map(([olcu, adet]) => (
              <span key={olcu}
                className="rounded-full bg-indigo-50 px-2.5 py-1 text-[12px] font-medium text-indigo-800">
                {olcu} · {adet} adet
              </span>
            ))}
          </div>
        )}

        <div className="rounded-lg border border-gray-200 bg-white">
          {havuz.length === 0 ? (
            <p className="px-3 py-8 text-center text-[13px] text-gray-500">
              Aracı belli olmayan yedek lastik yok.
              {yazabilir ? " Elde duran bir lastik varsa yukarıdaki düğmeyle ekleyin." : ""}
            </p>
          ) : (
            <div className="max-h-[50vh] overflow-auto">
              <Table noWrapper>
                <TableHeader className="sticky top-0 z-10 bg-white shadow-sm">
                  <TableRow>
                    <TableHead>Ölçü</TableHead>
                    <TableHead>Mevsim</TableHead>
                    <TableHead className="text-right">Adet</TableHead>
                    <TableHead>Marka</TableHead>
                    <TableHead className="hidden md:table-cell">Üretim yılı</TableHead>
                    <TableHead className="hidden md:table-cell">Alınma tarihi</TableHead>
                    <TableHead>Nerede duruyor</TableHead>
                    <TableHead className="hidden lg:table-cell">Ekleyen</TableHead>
                    {yazabilir && <TableHead className="whitespace-nowrap">Araca bağla</TableHead>}
                    {/* Dar ekranda bu sütun YOK: işlemler satıra basılı tutunca menüden gelir. */}
                    {yazabilir && <TableHead className="hidden md:table-cell w-[70px] text-right">İşlem</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {havuz.map((s) => (
                    <TableRow
                      key={s.id}
                      className="hover:bg-gray-50"
                      {...uzunBasma((x, y) => setSatirMenu({ s, x, y }), {
                        aktif: yazabilir, secimKapali: true, sagTikYok: true,
                        atla: (hedef) => !!hedef?.closest("button, a, input"),
                      })}
                    >
                      <TableCell className="whitespace-nowrap font-semibold">{s.olcu}</TableCell>
                      <TableCell className="text-[13px]">
                        <span className={s.mevsim ? "text-gray-700" : "text-gray-400"}>
                          {mevsimYaz(s.mevsim)}
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{s.adet}</TableCell>
                      <TableCell className="text-[13px] text-gray-700">{s.marka ?? "—"}</TableCell>
                      <TableCell className="hidden text-[13px] text-gray-700 md:table-cell">{s.uretim_yili ?? "—"}</TableCell>
                      <TableCell className="hidden whitespace-nowrap text-[13px] text-gray-700 md:table-cell">
                        {s.alinma_tarihi ? new Date(s.alinma_tarihi).toLocaleDateString("tr-TR") : "—"}
                      </TableCell>
                      <TableCell className="text-[13px] text-gray-700">
                        {s.yer ?? <span className="text-gray-400">belirtilmemiş</span>}
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap text-[11.5px] text-gray-500 lg:table-cell">
                        {s.ekleyen_ad ?? "—"}
                        {s.created_at ? ` · ${new Date(s.created_at).toLocaleDateString("tr-TR")}` : ""}
                      </TableCell>
                      {yazabilir && (
                        <TableCell>
                          {/* Seçilen araca anında bağlanır; yanlış seçilirse araç
                              satırındaki × ile geri fazla lastiklere düşer. */}
                          <select
                            value=""
                            onChange={(e) => void aracaAta(s, e.target.value)}
                            className="h-8 w-36 rounded-md border border-gray-200 bg-white px-2 text-[12.5px] text-gray-700"
                          >
                            <option value="">Araç seç…</option>
                            {araclarKisa.map((a) => <option key={a.id} value={a.id}>{a.plaka}</option>)}
                          </select>
                        </TableCell>
                      )}
                      {yazabilir && (
                        <TableCell className="hidden md:table-cell">
                          <div className="flex items-center justify-end gap-0.5">
                            <button type="button" title="Düzenle" onClick={() => yedekDuzenle(s)}
                              className="rounded p-1.5 text-gray-400 hover:bg-blue-50 hover:text-blue-600">
                              <Pencil size={15} />
                            </button>
                            <button type="button" title="Kaydı sil" onClick={() => void yedekSil(s)}
                              className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600">
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </div>

      <YedekLastikDialog
        acik={dialogAcik}
        kapat={() => setDialogAcik(false)}
        kayit={dialogKayit}
        aracId={dialogAracId}
        araclar={araclarKisa}
        olcuOnerileri={olcuOnerileri}
        yerOnerileri={yerOnerileri}
        onKaydedildi={() => void stokYukle()}
      />
      {/* SATIR İŞLEM MENÜSÜ — telefonda basılı tutunca. İşlem sütunuyla aynı işler. */}
      {satirMenu && (
        <SagTikMenu
          x={satirMenu.x} y={satirMenu.y} onKapat={() => setSatirMenu(null)}
          baslik={[satirMenu.s.olcu, satirMenu.s.marka].filter(Boolean).join(" · ") || "Yedek lastik"}
        >
          <SagTikMaddesi simge={<Pencil size={15} className="shrink-0 text-blue-600" />}
            onClick={() => { yedekDuzenle(satirMenu.s); setSatirMenu(null); }}>
            Düzenle
          </SagTikMaddesi>
          <SagTikMaddesi tehlike simge={<Trash2 size={15} className="shrink-0" />}
            onClick={() => { const k = satirMenu.s; setSatirMenu(null); void yedekSil(k); }}>
            Kaydı sil
          </SagTikMaddesi>
        </SagTikMenu>
      )}
    </div>
  );
}
