// ANA EKRAN BANDI (deneme tasarımı C — "kurumsal bant").
//
// NİYE: A kartlara şerit ekledi, B her şeyi tek listeye indirdi; ikisi de fazla
// kalabalık bulundu. Burada ana ekranda duran şey İKİ PARÇA: üstte dört sayı
// (gecikmiş / bu hafta / 30 gün / tarihsiz) ve altında en yakın birkaç iş.
// Gerisi — araç takip, Yİ-ÜFE, kasa, yakıt, bordro, şantiye defteri — ana
// ekrandan çıkıp kendi sayfalarına döndü; burada yalnız adları duruyor.
//
// BANTTAKİ SAYILAR SÜZGEÇ: bir sayıya basınca liste yalnız o kovayı gösterir.
// "Gecikmiş 0" bir bilgidir, boş olduğu için gizlenmez — "baktım, yok" cevabı da
// bir cevaptır ve her gün aynı yerde durması gerekir.
//
// İşaretler (yeni / gördüm / sonra bak) ortak hook'tan gelir; kuralı ve gerekçesi
// hooks/use-akis-isaretleri ve sql/ana_ekran_akis_isaret.sql içinde yazılı.
"use client";

import { useMemo, useState } from "react";
import {
  Shield, Wrench, FileText, Gavel, Scale, CheckCircle2, Check, Clock, Eye,
  AlertTriangle, ChevronRight, RotateCcw,
} from "lucide-react";
import { type AkisKaynak, kova } from "@/lib/dashboard/akis";
import { useAkisIsaretleri } from "@/hooks";
import type { AkisSatir } from "@/components/shared/ana-ekran-akis";

const IKON: Record<AkisKaynak, typeof Shield> = {
  sigorta: Shield, bakim: Wrench, sgk: FileText, icra: Gavel, odeme: Scale,
};

/** Bandın dört gözü. Kova kuralı lib/dashboard/akis içinde; burada yalnız gruplanır. */
type Goz = "gecikmis" | "hafta" | "sonra" | "tarihsiz";
const GOZ_AD: Record<Goz, string> = {
  gecikmis: "Gecikmiş",
  hafta: "Bu hafta",
  sonra: "Sonraki 30 gün",
  tarihsiz: "Tarihi belli değil",
};
const GOZ_SIRA: Goz[] = ["gecikmis", "hafta", "sonra", "tarihsiz"];

/** Beş kova dört göze iner: "bugün–yarın" ile "bu hafta" aynı gözde. */
function goz(kalanGun: number | null): Goz {
  const k = kova(kalanGun);
  if (k === "gecikmis") return "gecikmis";
  if (k === "bugun" || k === "hafta") return "hafta";
  if (k === "tarihsiz") return "tarihsiz";
  return "sonra";
}

const tarihGoster = (v: string | null) => (v ? v.split("-").reverse().join(".") : "—");

function kalanMetni(kalanGun: number | null): string {
  if (kalanGun == null) return "gün hesaplanamıyor";
  if (kalanGun < 0) return `${Math.abs(kalanGun)} gün geçti`;
  if (kalanGun === 0) return "bugün son gün";
  if (kalanGun === 1) return "yarın bitiyor";
  return `${kalanGun} gün kaldı`;
}

/** Satır rozetinin rengi — aciliyet yalnız burada ve bandın sayısında. */
function rozetSinif(kalanGun: number | null): string {
  const k = kova(kalanGun);
  if (k === "gecikmis") return "bg-rose-100 text-rose-800";
  if (k === "bugun") return "bg-orange-100 text-orange-800";
  if (k === "hafta") return "bg-amber-100 text-amber-900";
  return "bg-slate-100 text-slate-600";
}

/** Ana ekranda açık duran satır sayısı. Gerisi "… iş daha" ile açılır. */
const ILK_GOSTERILEN = 6;

export default function AnaEkranBant({ satirlar, onAc, bilgiKutusu }: {
  satirlar: AkisSatir[];
  onAc: (hedef: string) => void;
  /** Bandın altındaki sessiz "bilgi panelleri" şeridi (sayfa kendi çizer). */
  bilgiKutusu?: React.ReactNode;
}) {
  const { durum, yeniSet, gorulenSayi, sonraSayi, hata, isaretle } = useAkisIsaretleri(satirlar);
  const [suzgec, setSuzgec] = useState<Goz | null>(null);
  const [hepsi, setHepsi] = useState(false);
  const [isaretliGoster, setIsaretliGoster] = useState(false);

  const { sayilar, liste, acikToplam } = useMemo(() => {
    const sayilar: Record<Goz, number> = { gecikmis: 0, hafta: 0, sonra: 0, tarihsiz: 0 };
    const acik: AkisSatir[] = [];
    const isaretli: AkisSatir[] = [];
    for (const s of satirlar) {
      if (durum.get(s.anahtar)) { isaretli.push(s); continue; }
      acik.push(s);
      sayilar[goz(s.kalanGun)]++;
    }
    const kaynak = isaretliGoster ? [...acik, ...isaretli] : acik;
    const liste = kaynak
      .filter((s) => (suzgec ? goz(s.kalanGun) === suzgec : true))
      // En yakın tarih üstte. Tarihi olmayanlar sona düşer (1e9).
      .sort((a, b) => (a.kalanGun ?? 1e9) - (b.kalanGun ?? 1e9)
        || a.konu.localeCompare(b.konu, "tr"));
    return { sayilar, liste, acikToplam: acik.length };
  }, [satirlar, durum, suzgec, isaretliGoster]);

  const gorunen = hepsi ? liste : liste.slice(0, ILK_GOSTERILEN);
  const aracGecikmis = liste.some((s) => s.kaynak === "sigorta" && (s.kalanGun ?? 0) < 0);

  return (
    <section className="mb-6 overflow-hidden rounded-xl border border-slate-200">
      {/* BANT — dört sayı, aynı zamanda süzgeç. */}
      <div className="flex flex-wrap gap-y-3 bg-[#1E3A5F] px-5 py-4">
        {GOZ_SIRA.map((g) => {
          const secili = suzgec === g;
          const vurgulu = g === "gecikmis" && sayilar[g] > 0;
          return (
            <button key={g} type="button"
              onClick={() => setSuzgec(secili ? null : g)}
              title={secili ? "Süzgeci kaldır" : `Yalnız “${GOZ_AD[g]}” işlerini göster`}
              className={`min-w-[7.5rem] rounded-lg px-3 py-1.5 text-left transition ${secili ? "bg-white/15" : "hover:bg-white/10"}`}>
              <div className="text-[11px] text-white/60">{GOZ_AD[g]}</div>
              <div className={`text-2xl font-semibold leading-tight tabular-nums ${vurgulu ? "text-rose-300" : "text-white"}`}>
                {sayilar[g]}
              </div>
            </button>
          );
        })}
      </div>

      {hata && (
        <p className="flex items-start gap-2 border-b border-amber-200 bg-amber-50 px-5 py-2 text-[12px] text-amber-900">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {hata}
        </p>
      )}

      {aracGecikmis && (
        <p className="border-b border-rose-200 bg-rose-50 px-5 py-2 text-[12px] text-rose-800">
          Sigortası ya da muayenesi geçmiş araç trafiğe çıkamaz.
        </p>
      )}

      {/* LİSTE — en yakın tarihli birkaç iş. */}
      <div className="bg-white">
        {gorunen.length === 0 ? (
          <p className="flex items-center gap-2 px-5 py-6 text-sm font-medium text-emerald-700">
            <CheckCircle2 size={18} className="shrink-0" />
            {suzgec ? `“${GOZ_AD[suzgec]}” altında iş yok.` : "Son tarihi yaklaşan iş yok."}
          </p>
        ) : gorunen.map((s) => {
          const d = durum.get(s.anahtar);
          const Ikon = IKON[s.kaynak];
          return (
            <div key={s.anahtar}
              className={`flex items-center gap-3 border-b border-slate-100 px-5 py-3 last:border-b-0 hover:bg-slate-50 ${d ? "opacity-55" : ""}`}>
              <Ikon size={18} className="shrink-0 text-slate-400" />
              <button type="button" onClick={() => onAc(s.hedef)}
                title="İşin kartını açar"
                className="min-w-0 flex-1 text-left">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="truncate text-[15px] text-[#1E3A5F]">
                    {s.etiket} — {s.konu}
                  </span>
                  {yeniSet.has(s.anahtar) && (
                    <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">yeni</span>
                  )}
                  {d === "gorulen" && <span className="text-[10px] text-slate-500">görüldü</span>}
                  {d === "sonra" && <span className="text-[10px] text-slate-500">sonraya bırakıldı</span>}
                </div>
                {(s.alt || s.olcu) && (
                  <div className="truncate text-[12px] text-gray-500">
                    {[s.alt, s.olcu].filter(Boolean).join(" · ")}
                  </div>
                )}
              </button>
              <span className="hidden shrink-0 text-[12px] tabular-nums text-gray-400 sm:inline">
                {tarihGoster(s.tarih)}
              </span>
              <span className={`shrink-0 rounded px-2 py-0.5 text-[11px] font-medium ${rozetSinif(s.kalanGun)}`}>
                {kalanMetni(s.kalanGun)}
              </span>
              {/* İŞARET DÜĞMELERİ SESSİZ: B'de her satırda üç yazılı düğme vardı ve
                  listeyi düğme tarlasına çeviriyordu. Burada ikon, adı title'da. */}
              <span className="flex shrink-0 items-center gap-0.5">
                {d ? (
                  <button type="button" onClick={() => isaretle(s, {})}
                    title="İşareti kaldır — satır listeye geri döner"
                    aria-label="İşareti kaldır"
                    className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                    <RotateCcw size={15} />
                  </button>
                ) : (
                  <>
                    <button type="button" onClick={() => isaretle(s, { gorulen: true })}
                      title="Gördüm — listeden düşer, tarihi değişirse geri gelir"
                      aria-label="Gördüm"
                      className="rounded p-1.5 text-slate-400 hover:bg-emerald-50 hover:text-emerald-700">
                      <Check size={15} />
                    </button>
                    {/* GECİKMİŞ İŞ SONRAYA BIRAKILAMAZ: süresi geçmiş bir işi bir
                        hafta daha gizlemek, kaçırılan süreyi ikinci kez kaçırmaktır. */}
                    {goz(s.kalanGun) !== "gecikmis" && (
                      <button type="button" onClick={() => isaretle(s, { sonraGun: 7 })}
                        title="7 gün sonra tekrar göster — kartında durmaya devam eder"
                        aria-label="7 gün sonra"
                        className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                        <Clock size={15} />
                      </button>
                    )}
                  </>
                )}
                <ChevronRight size={14} className="text-slate-300" aria-hidden />
              </span>
            </div>
          );
        })}

        {liste.length > ILK_GOSTERILEN && (
          <button type="button" onClick={() => setHepsi((v) => !v)}
            className="w-full border-t border-slate-100 px-5 py-2 text-left text-[13px] text-blue-600 hover:bg-slate-50">
            {hepsi ? "Daha azını göster" : `${liste.length - ILK_GOSTERILEN} iş daha`}
          </button>
        )}
      </div>

      {/* SESSİZ ALT ŞERİT: bilgi panellerinin adları + işaretli işlerin sayacı. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-200 bg-slate-50 px-5 py-2.5 text-[12px] text-gray-500">
        {bilgiKutusu}
        {(gorulenSayi > 0 || sonraSayi > 0) && (
          <button type="button" onClick={() => setIsaretliGoster((v) => !v)}
            className="ml-auto inline-flex items-center gap-1 text-gray-500 hover:text-gray-800">
            <Eye size={13} />
            {isaretliGoster ? "İşaretlileri gizle" : `İşaretli ${gorulenSayi + sonraSayi} iş`}
          </button>
        )}
        {gorulenSayi === 0 && sonraSayi === 0 && acikToplam > 0 && (
          <span className="ml-auto text-gray-400">{acikToplam} iş bekliyor</span>
        )}
      </div>
    </section>
  );
}
