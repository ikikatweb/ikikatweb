// ANA EKRAN "YAPILACAKLAR" AKIŞI (deneme tasarımı B).
//
// NİYE: kartlar kaynağa göre dizilince "bugün neye bakmalıyım" sorusunun cevabı
// altı ayrı kutuya dağılıyordu. Sigorta kartında 3 gün kalan bir iş ile icra
// kartında bugün biten bir süre, ekranın iki ucunda ve aynı büyüklükte duruyordu.
// Akış tek soru soruyor: SON TARİHİ EN YAKIN İŞ HANGİSİ? Kaynak yalnız etiket.
//
// AKIŞ KARTLARIN YERİNE GEÇMEZ: iş kartında yapılır (poliçe girilir, bakım açılır,
// icra cevabı işlenir). Buradaki "Aç" düğmesi o kartı açıp satıra götürür.
//
// İŞARETLER SUNUCUDA: "gördüm" ve "sonra bak" kullanıcı kaydına yazılır, tarayıcıya
// değil (gerekçe: sql/ana_ekran_akis_isaret.sql — bilgisayarda kapatılan uyarı
// telefonda geri geliyordu). İş değişirse işaret düşer, satır yeniden görünür.
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Shield, Wrench, FileText, Gavel, Scale, CheckCircle2, Clock, Eye, EyeOff,
  AlertTriangle, ChevronRight,
} from "lucide-react";
import {
  type AkisDisKayit, type AkisIsaret, type AkisKaynak, type AkisKova,
  KOVA_BASLIK, KOVA_SIRA, kova, isaretGecerli,
} from "@/lib/dashboard/akis";

/** Akış satırı = ortak kayıt + hangi kartın açılacağı + tarih dışı ölçü. */
export type AkisSatir = AkisDisKayit & {
  /** "Aç" düğmesinin götüreceği kart (ana sayfadaki element id'si). */
  hedef: string;
  /** Tarihten bağımsız ölçü: "1.200 km geçti", "son giriş 10.2026". */
  olcu?: string;
};

const IKON: Record<AkisKaynak, typeof Shield> = {
  sigorta: Shield, bakim: Wrench, sgk: FileText, icra: Gavel, odeme: Scale,
};

// KOVA RENKLERİ TEK YERDE. Aciliyet satırın solundaki şeritte ve kalan gün
// rozetinde; satırın tamamı boyanmaz (kart çerçevesini kırmızıya boyamak daha önce
// denenip geri alınmıştı — her şey kırmızı olunca hiçbir şey ayırt edilmiyor).
const KOVA_RENK: Record<AkisKova, { serit: string; rozet: string; baslik: string }> = {
  gecikmis:  { serit: "bg-rose-500",   rozet: "bg-rose-100 text-rose-800 border-rose-200",       baslik: "text-rose-700" },
  bugun:     { serit: "bg-orange-500", rozet: "bg-orange-100 text-orange-800 border-orange-200", baslik: "text-orange-700" },
  hafta:     { serit: "bg-amber-400",  rozet: "bg-amber-100 text-amber-900 border-amber-200",    baslik: "text-amber-800" },
  sonra:     { serit: "bg-slate-300",  rozet: "bg-slate-100 text-slate-700 border-slate-200",    baslik: "text-slate-600" },
  tarihsiz:  { serit: "bg-slate-300",  rozet: "bg-slate-100 text-slate-700 border-slate-200",    baslik: "text-slate-600" },
};

const tarihGoster = (v: string | null) =>
  v ? v.split("-").reverse().join(".") : "—";

/** "3 gün kaldı" / "bugün son gün" / "12 gün geçti" — tek cümle, her kaynakta aynı. */
function kalanMetni(kalanGun: number | null): string {
  if (kalanGun == null) return "gün hesaplanamıyor";
  if (kalanGun < 0) return `${Math.abs(kalanGun)} gün geçti`;
  if (kalanGun === 0) return "bugün son gün";
  if (kalanGun === 1) return "yarın bitiyor";
  return `${kalanGun} gün kaldı`;
}

type Depo = Record<string, AkisIsaret>;

// "YENİ" ROZETİNİN ÖMRÜ. Rozet iki kaynaktan doğar: (1) bu açılışta listeye ilk
// kez düşen iş, (2) ilk görülme damgası bu pencerenin içinde olan iş. İkincisi
// olmadan rozet kırılgandı — liste bir kez kaydedildikten sonra sayfa yeniden
// çizilince (React'in geliştirme kipindeki çift bağlaması da buna dahil) iş
// artık "bilinen" sayılıp rozet kayboluyordu.
// İlk görülme damgası ancak bir sayfa işi EKRANDA GÖSTERDİĞİNDE yazılır; yani
// bu pencere "bu oturumda listeye düştü" demekle aynı kapıya çıkıyor.
const YENI_PENCERE_MS = 10 * 60 * 1000;

export default function AnaEkranAkis({ satirlar, yukleniyor, onAc }: {
  satirlar: AkisSatir[];
  yukleniyor?: boolean;
  onAc: (hedef: string) => void;
}) {
  const [depo, setDepo] = useState<Depo | null>(null);
  // "Sonra bak" suresinin dolup dolmadigi bu ana gore olculur. ÇİZİM SIRASINDA
  // Date.now() ÇAĞRILMAZ (react-hooks/purity): saat, depo okunurken ve her
  // isaretlemede tazelenir — gun hassasiyetinde bir karsilastirma icin yeterli.
  const [simdi, setSimdi] = useState(0);
  // HATA GİZLENMEZ: işaretler okunamazsa kullanıcı bunu bilmeli, yoksa "gördüm"
  // dediği satır bir sonraki açılışta geri gelince panele güvenmeyi bırakır.
  const [hata, setHata] = useState<string | null>(null);
  const [yeniler, setYeniler] = useState<Set<string>>(new Set());
  const [gorulenGoster, setGorulenGoster] = useState(false);
  const [sonraGoster, setSonraGoster] = useState(false);
  const tanitilan = useRef<Set<string>>(new Set());

  useEffect(() => {
    let iptal = false;
    fetch("/api/ana-ekran-akis")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => { if (iptal) return; setSimdi(Date.now()); setDepo((d?.depo as Depo) ?? {}); })
      .catch(() => {
        if (iptal) return;
        setSimdi(Date.now());
        setDepo({});
        setHata("İşaretler okunamadı — bu açılışta “gördüm” ve “sonra bak” çalışmıyor, liste tamamı gösteriliyor.");
      });
    return () => { iptal = true; };
  }, []);

  // İLK GÖRÜLME DAMGASI: listede ilk kez beliren iş "yeni" rozeti alır ve damgası
  // sunucuya yazılır. Bir kez yazılır (API tarafında ignoreDuplicates), yoksa rozet
  // hiç eskimez ve her şey sürekli yeni görünürdü.
  useEffect(() => {
    if (!depo || satirlar.length === 0) return;
    const yeni = satirlar.filter((s) => !depo[s.anahtar] && !tanitilan.current.has(s.anahtar));
    if (yeni.length === 0) return;
    for (const s of yeni) tanitilan.current.add(s.anahtar);
    const anahtarlar = yeni.map((s) => s.anahtar);
    let iptal = false;
    fetch("/api/ana-ekran-akis", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tanit: yeni.map((s) => ({ anahtar: s.anahtar, imza: s.imza })) }),
    })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); })
      .catch(() => {
        if (!iptal) setHata("Yeni iş damgası kaydedilemedi — “yeni” rozeti bir sonraki açılışta tekrar çıkabilir.");
      })
      // Rozet kayıt başarısız olsa da gösterilir: iş gerçekten yeni, kullanıcı görsün.
      .finally(() => { if (!iptal) setYeniler((p) => new Set([...p, ...anahtarlar])); });
    return () => { iptal = true; };
  }, [depo, satirlar]);

  /** "gördüm" / "sonra bak" yaz. Ekranda hemen uygulanır, hata olursa geri alınır. */
  function isaretle(s: AkisSatir, ne: { gorulen?: boolean; sonraGun?: number | null }) {
    if (!depo) return;
    const sonra = ne.sonraGun == null
      ? null
      : new Date(Date.now() + ne.sonraGun * 86400000).toISOString();
    const oncesi = depo;
    const mevcut = depo[s.anahtar];
    setDepo({
      ...depo,
      [s.anahtar]: {
        ilkGorulme: mevcut?.ilkGorulme ?? new Date().toISOString(),
        gorulenAt: ne.gorulen ? new Date().toISOString() : null,
        sonraAt: sonra,
        imza: s.imza,
      },
    });
    setHata(null);
    setSimdi(Date.now());
    fetch("/api/ana-ekran-akis", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        isaret: [{ anahtar: s.anahtar, imza: s.imza, gorulen: !!ne.gorulen, sonra }],
      }),
    })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); })
      .catch(() => {
        // SESSİZ BAŞARISIZLIK YOK: işaret geri alınır ve sebebi yazılır, yoksa
        // kullanıcı işaretlediğini sanıp sayfayı yenileyince geri geldiğini görür.
        setDepo(oncesi);
        setHata("İşaret kaydedilemedi — satır listede kaldı. Bağlantıyı kontrol edip tekrar deneyin.");
      });
  }

  const { kovalar, gorulenSayi, sonraSayi, toplam, durum, yeniSet } = useMemo(() => {
    const d = depo ?? {};
    // Satirin durumu BURADA belirlenir, cizimde degil: cizim sirasinda saate
    // bakmak saflik kuralini bozuyor ve satir ile sayac farkli seyler soyleyebilirdi.
    const durum = new Map<string, "gorulen" | "sonra">();
    const yeniSet = new Set<string>(yeniler);
    for (const s of satirlar) {
      const ilk = d[s.anahtar]?.ilkGorulme;
      if (ilk && simdi > 0 && simdi - new Date(ilk).getTime() < YENI_PENCERE_MS) yeniSet.add(s.anahtar);
    }
    const gor: AkisSatir[] = [];
    const son: AkisSatir[] = [];
    const acik: AkisSatir[] = [];
    for (const s of satirlar) {
      const i = d[s.anahtar];
      const gecerli = isaretGecerli(i, s.imza);
      if (gecerli && i?.gorulenAt) { gor.push(s); durum.set(s.anahtar, "gorulen"); continue; }
      if (gecerli && i?.sonraAt && new Date(i.sonraAt).getTime() > simdi) {
        son.push(s); durum.set(s.anahtar, "sonra"); continue;
      }
      acik.push(s);
    }
    const gosterilecek = [...acik, ...(gorulenGoster ? gor : []), ...(sonraGoster ? son : [])];
    const gruplar = new Map<AkisKova, AkisSatir[]>();
    for (const s of gosterilecek) {
      const k = kova(s.kalanGun);
      if (!gruplar.has(k)) gruplar.set(k, []);
      gruplar.get(k)!.push(s);
    }
    // Kova içinde de son tarihe göre: en yakın üstte. Tarihi olmayanlar kendi kovasında.
    for (const liste of gruplar.values()) {
      liste.sort((a, b) => (a.kalanGun ?? 1e9) - (b.kalanGun ?? 1e9)
        || a.konu.localeCompare(b.konu, "tr"));
    }
    return {
      kovalar: KOVA_SIRA.filter((k) => (gruplar.get(k)?.length ?? 0) > 0)
        .map((k) => [k, gruplar.get(k)!] as const),
      gorulenSayi: gor.length, sonraSayi: son.length, toplam: acik.length, durum, yeniSet,
    };
  }, [satirlar, depo, gorulenGoster, sonraGoster, simdi, yeniler]);

  const gecikmisVar = kovalar.some(([k]) => k === "gecikmis");
  const aracIsiGecikmis = kovalar
    .find(([k]) => k === "gecikmis")?.[1]
    .some((s) => s.kaynak === "sigorta") ?? false;

  return (
    <section className="mb-6 rounded-xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 px-4 py-3">
        <Clock size={18} className="shrink-0 text-[#1E3A5F]" />
        <h2 className="text-sm font-bold text-[#1E3A5F]">Yapılacaklar</h2>
        <span className="rounded-full bg-[#1E3A5F] px-2 py-0.5 text-[11px] font-bold tabular-nums text-white">
          {toplam}
        </span>
        <span className="text-[11px] text-gray-400">
          Kaynağı ne olursa olsun son tarihi olan işler — en yakın tarih üstte
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {sonraSayi > 0 && (
            <button type="button" onClick={() => setSonraGoster((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50">
              <Clock size={12} /> Sonraya bırakılan {sonraSayi}
            </button>
          )}
          {gorulenSayi > 0 && (
            <button type="button" onClick={() => setGorulenGoster((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50">
              {gorulenGoster ? <EyeOff size={12} /> : <Eye size={12} />} Gördüklerim {gorulenSayi}
            </button>
          )}
        </div>
      </header>

      {hata && (
        <p className="flex items-start gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-[12px] text-amber-900">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {hata}
        </p>
      )}

      {yukleniyor && satirlar.length === 0 ? (
        <p className="px-4 py-6 text-sm text-gray-400 animate-pulse">Yükleniyor…</p>
      ) : kovalar.length === 0 ? (
        <p className="flex items-center gap-2 px-4 py-6 text-sm font-medium text-emerald-700">
          <CheckCircle2 size={18} className="shrink-0" />
          Son tarihi yaklaşan iş yok.
          {(gorulenSayi > 0 || sonraSayi > 0) && (
            <span className="font-normal text-gray-500">
              ({gorulenSayi > 0 && `${gorulenSayi} iş görüldü olarak işaretli`}
              {gorulenSayi > 0 && sonraSayi > 0 && ", "}
              {sonraSayi > 0 && `${sonraSayi} iş sonraya bırakıldı`})
            </span>
          )}
        </p>
      ) : (
        <div className="divide-y divide-slate-100">
          {kovalar.map(([k, liste]) => (
            <div key={k}>
              <div className="flex items-baseline gap-2 bg-slate-50/70 px-4 py-1.5">
                <h3 className={`text-[11px] font-bold uppercase tracking-wide ${KOVA_RENK[k].baslik}`}>
                  {KOVA_BASLIK[k]}
                </h3>
                <span className="text-[11px] font-semibold tabular-nums text-gray-400">{liste.length}</span>
                {/* GECİKMİŞ ARAÇ İŞİ İÇİN NE YAPILACAĞI: kırmızı şeritten taşınan not.
                    Satırın kendisi tarihi söylüyor, sonucu söylemiyor. */}
                {k === "gecikmis" && aracIsiGecikmis && (
                  <span className="text-[11px] text-rose-700">
                    Sigortası / muayenesi geçmiş araç trafiğe çıkamaz.
                  </span>
                )}
              </div>
              <ul>
                {liste.map((s) => {
                  const gorulen = durum.get(s.anahtar) === "gorulen";
                  const sonraya = durum.get(s.anahtar) === "sonra";
                  const Ikon = IKON[s.kaynak];
                  const yeni = yeniSet.has(s.anahtar);
                  return (
                    <li key={s.anahtar}
                      className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2 hover:bg-slate-50 ${gorulen || sonraya ? "opacity-55" : ""}`}>
                      <span className={`h-8 w-1 shrink-0 rounded-full ${KOVA_RENK[k].serit}`} aria-hidden />
                      <Ikon size={15} className="shrink-0 text-slate-400" />
                      <span className="shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                        {s.etiket}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate font-semibold text-[#1E3A5F]">{s.konu}</span>
                          {yeni && (
                            <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                              yeni
                            </span>
                          )}
                        </span>
                        {(s.alt || s.olcu) && (
                          <span className="block truncate text-[11px] text-gray-500">
                            {[s.alt, s.olcu].filter(Boolean).join(" · ")}
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-[11px] tabular-nums text-gray-600">{tarihGoster(s.tarih)}</span>
                        <span className={`inline-block rounded border px-1.5 text-[10px] font-semibold ${KOVA_RENK[k].rozet}`}>
                          {kalanMetni(s.kalanGun)}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        <button type="button" onClick={() => onAc(s.hedef)}
                          title="İşin kartını açar ve oraya götürür"
                          className="inline-flex items-center gap-0.5 rounded border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-100">
                          Aç <ChevronRight size={11} />
                        </button>
                        {gorulen || sonraya ? (
                          <button type="button" onClick={() => isaretle(s, {})}
                            title="İşareti kaldırır, satır listeye geri döner"
                            className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100">
                            Geri al
                          </button>
                        ) : (
                          <>
                            <button type="button" onClick={() => isaretle(s, { gorulen: true })}
                              title="Listeden düşürür. İşin tarihi değişirse geri gelir."
                              className="rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100">
                              Gördüm
                            </button>
{/* GECİKMİŞ İŞ SONRAYA BIRAKILAMAZ: süresi zaten geçmiş bir işi bir hafta
                                daha gizlemek, kaçırılan süreyi ikinci kez kaçırmaktır. "Gördüm"
                                açık kalıyor — bakıldığını söylemek gizlemek değildir. */}
                            {k !== "gecikmis" && (
                              <button type="button" onClick={() => isaretle(s, { sonraGun: 7 })}
                                title="7 gün listede görünmez. Kartında durmaya devam eder."
                                className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100">
                                7 gün sonra
                              </button>
                            )}
                          </>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}

      <footer className="border-t border-slate-100 px-4 py-2 text-[11px] text-gray-400">
        “Gördüm” ve “sonra bak” kişiye yazılır, cihaza değil — telefondan da aynı görünür.
        İşin son tarihi değişirse işaret düşer ve iş yeniden listeye girer.
        {gecikmisVar && " Gecikmiş iş sonraya bırakılamaz; yalnız “gördüm” işaretlenebilir."}
      </footer>
    </section>
  );
}
