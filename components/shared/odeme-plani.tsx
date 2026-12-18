// Ödeme Planı — elle girilip silinebilen ileriye dönük nakit planı (Kasa Defteri "Ödeme Planı" sekmesi).
// İki tablo: (1) ödeme/tahsilat satırları, (2) yan "Kullanılabilir Krediler ve Kasa" listesi.
// ÖDEME ŞEKLİ: açıklama ile Gider arasında iki tik kutusu (Kart / Nakit) — kalemin kartla mı
// nakitle mi döneceği bilinsin. Biri işaretlenince diğeri kalkar; ikisi de boş = henüz belli değil.
// Kümülatif OTOMATİK: başlangıç = yan liste TOPLAM'ı, her satırda -gider +gelir (yürüyen bakiye).
"use client";

import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { CalendarClock, Plus, Trash2, Loader2, Printer, Search, X } from "lucide-react";
import {
  getOdemePlaniSatirlar, insertOdemePlaniSatir, updateOdemePlaniSatir, deleteOdemePlaniSatir,
  getOdemePlaniKasa, insertOdemePlaniKasa, updateOdemePlaniKasa, deleteOdemePlaniKasa,
  deleteTumOdemePlani,
} from "@/lib/supabase/queries/odeme-plani";
import type { OdemePlaniSatir, OdemePlaniKasa } from "@/lib/supabase/types";
import { formatParaInput, parseParaInput } from "@/lib/utils/para-format";
import { trAramaNormalize } from "@/lib/utils/isim";
import { yerelBugun } from "@/lib/utils/tarih";

const GUNLER = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
// Tarih grubu renkleri (yumuşak tonlar — hücreler okunur kalsın)
const PALET = ["bg-orange-50", "bg-sky-50", "bg-violet-50", "bg-emerald-50", "bg-rose-50", "bg-amber-50", "bg-teal-50"];
// Kullanılabilir Krediler ve Kasa — 3 grup (tek TOPLAM). grup değeri DB'de saklanır.
const KASA_GRUPLARI: { key: string; label: string }[] = [
  { key: "kredi", label: "Kullanılabilir Kredi / BCH" },
  { key: "banka", label: "Banka Hesaplarımız" },
  { key: "kasa", label: "Kasa" },
];

function gunAdi(tarih: string): string { const d = new Date(tarih + "T00:00:00"); return GUNLER[d.getDay()] ?? ""; }
function tarihUzun(tarih: string): string {
  const d = new Date(tarih + "T00:00:00");
  return `${d.getDate()} ${AYLAR[d.getMonth()] ?? ""} ${d.getFullYear()} ${GUNLER[d.getDay()] ?? ""}`;
}
function tlFmt(n: number): string { return "₺" + n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
// Para birimi biçimi (₺ YOK, hep 2 ondalık): 1.235.652,00 — Gelir/Gider/Kümülatif sütunları için.
function paraFmt(n: number): string { return n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function tarihSaat(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString("tr-TR", { day: "2-digit", month: "long", year: "numeric" })} ${d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}`;
}
// number → input gösterimi ("1.234.567,89"); boşZero=true ise 0 boş görünür
function sayiToInput(n: number, bosZero = true): string {
  if (bosZero && (!n || n === 0)) return "";
  const s = Number(n).toFixed(2).replace(".", ","); // hep 2 ondalık (1.235.652,00)
  return formatParaInput(s || "0");
}
// toISOString() UTC verdiği için gece 00:00-03:00 arasında "dün"ü yazıyordu.
const bugunStr = yerelBugun;

export default function OdemePlani({ canEkle, canDuzenle, canSil }: { canEkle: boolean; canDuzenle: boolean; canSil: boolean }) {
  const [satirlar, setSatirlar] = useState<OdemePlaniSatir[]>([]);
  const [kasa, setKasa] = useState<OdemePlaniKasa[]>([]);
  const [loading, setLoading] = useState(true);
  const [hata, setHata] = useState<string | null>(null);
  // Düzenlenirken geçici string (id:field) — sayı/metin serbest yazılabilsin, blur'da parse+kaydet
  const [duzen, setDuzen] = useState<Record<string, string>>({});
  // Tarih düzenleme tamponu: yazarken satır YENİDEN SIRALANMASIN diye; blur/Enter'da kaydedilir.
  const [tarihDuzen, setTarihDuzen] = useState<{ id: string; val: string } | null>(null);
  // Seçili satırlar (tik kutuları) — toplam görüntüleme + toplu silme için
  const [secili, setSecili] = useState<Set<string>>(new Set());
  // "Tümünü Sıfırla" onay penceresi (native confirm yerine — bkz. tumunuSifirlaOnayli)
  const [tumSilOnay, setTumSilOnay] = useState(false);
  // Genel arama: açıklama metni VEYA tutar (gider/gelir/kümülatif) üzerinden filtreler.
  const [arama, setArama] = useState("");

  useEffect(() => {
    let iptal = false;
    (async () => {
      try {
        const [s, k] = await Promise.all([getOdemePlaniSatirlar(), getOdemePlaniKasa()]);
        if (iptal) return;
        setSatirlar(s); setKasa(k); setHata(null);
      } catch (e) {
        if (iptal) return;
        // Supabase hataları Error instance DEĞİL (düz obje) → mesajı elle ayıkla ("[object Object]" olmasın)
        let msg = "Bilinmeyen hata";
        if (e instanceof Error) msg = e.message;
        else if (typeof e === "string") msg = e;
        else if (e && typeof e === "object") {
          const o = e as { message?: string; details?: string; hint?: string; code?: string };
          msg = o.message || o.details || o.hint || o.code || JSON.stringify(e);
        }
        setHata(msg.includes("does not exist") || msg.includes("odeme_plani") || msg.includes("schema cache")
          ? "Ödeme planı tabloları Supabase'de henüz yok. sql/odeme_plani.sql dosyasını çalıştırın."
          : msg);
      } finally { if (!iptal) setLoading(false); }
    })();
    return () => { iptal = true; };
  }, []);

  // Sıralı satırlar (tarih, sıra) + kümülatif
  const sirali = useMemo(
    () => [...satirlar].sort((a, b) => a.tarih.localeCompare(b.tarih) || a.sira - b.sira),
    [satirlar],
  );
  const kasaToplam = useMemo(() => kasa.reduce((t, k) => t + Number(k.tutar || 0), 0), [kasa]);
  const kumulatifler = useMemo(() => {
    const arr: number[] = []; let run = kasaToplam;
    for (const s of sirali) { run = run - Number(s.gider || 0) + Number(s.gelir || 0); arr.push(run); }
    return arr;
  }, [sirali, kasaToplam]);
  const tarihRenk = useMemo(() => {
    const m = new Map<string, string>(); let i = 0;
    for (const s of sirali) if (!m.has(s.tarih)) { m.set(s.tarih, PALET[i % PALET.length]); i++; }
    return m;
  }, [sirali]);
  const toplamGider = useMemo(() => satirlar.reduce((t, s) => t + Number(s.gider || 0), 0), [satirlar]);
  const toplamGelir = useMemo(() => satirlar.reduce((t, s) => t + Number(s.gelir || 0), 0), [satirlar]);
  // ÖDEME ŞEKLİ ÖZETİ — kart/nakit işaretli satırların adedi ve tutarları.
  // TOPLAM'ın altında iki satır olarak yazar; hiç işaret yoksa satırlar basılmaz.
  // Tüm satırlar üzerinden hesaplanır (aramadan bağımsız), TOPLAM ile aynı mantık.
  const sekilOzet = useMemo(() => {
    const bos = () => ({ adet: 0, gider: 0, gelir: 0 });
    const o = { kart: bos(), nakit: bos() };
    for (const s of satirlar) {
      const h = s.kart ? o.kart : s.nakit ? o.nakit : null;
      if (!h) continue;
      h.adet++; h.gider += Number(s.gider || 0); h.gelir += Number(s.gelir || 0);
    }
    return o;
  }, [satirlar]);
  // Seçili satırların toplamı (tiklenenler)
  const seciliOzet = useMemo(() => {
    let gider = 0, gelir = 0, adet = 0;
    for (const s of sirali) if (secili.has(s.id)) { gider += Number(s.gider || 0); gelir += Number(s.gelir || 0); adet++; }
    return { gider, gelir, adet };
  }, [sirali, secili]);
  // ARAMA — satırlar filtrelenir ama KÜMÜLATİF tam listeden hesaplanmış haliyle taşınır:
  // filtrede kalan satırın "Kümülatif" değeri planın gerçek yürüyen bakiyesidir, yeniden hesaplanmaz.
  // Eşleşme: tarih (gg.aa.yyyy ve ham), açıklama, gider/gelir/kümülatif tutarları.
  // Sorgu sadece rakamsa (2.500 / 2500 gibi) noktalama atılıp rakam-rakam aranır → "70.000" da "70000" de bulur.
  const gorunen = useMemo(() => {
    const tum = sirali.map((s, i) => ({ s, kum: kumulatifler[i] ?? 0 }));
    const ham = arama.trim();
    if (!ham) return tum;
    const q = trAramaNormalize(ham);
    const qRakam = ham.replace(/[^\d]/g, "");
    const sadeceSayi = qRakam.length > 0 && /^[\d.,\s₺]+$/.test(ham);
    return tum.filter(({ s, kum }) => {
      if (sadeceSayi) {
        const alanlar = [s.gider, s.gelir, kum].map((n) => paraFmt(Number(n || 0)).replace(/[^\d]/g, ""));
        if (alanlar.some((a2) => a2.includes(qRakam))) return true;
        // tarih de rakamla aranabilsin (01092026 / 0109 gibi)
        if (s.tarih.replace(/[^\d]/g, "").includes(qRakam)) return true;
        return false;
      }
      const metin = trAramaNormalize([
        s.aciklama ?? "", s.tarih, tarihUzun(s.tarih), gunAdi(s.tarih),
        s.kart ? "kart" : "", s.nakit ? "nakit" : "",   // "kart" / "nakit" yazınca o satırlar gelsin
        paraFmt(Number(s.gider || 0)), paraFmt(Number(s.gelir || 0)), paraFmt(kum),
      ].join(" "));
      return metin.includes(q);
    });
  }, [sirali, kumulatifler, arama]);
  const filtreliMi = arama.trim().length > 0;

  const tumSecili = gorunen.length > 0 && gorunen.every(({ s }) => secili.has(s.id));
  const sonKumulatif = kumulatifler.length ? kumulatifler[kumulatifler.length - 1] : kasaToplam;
  // En son güncelleme = tüm satır + kasa updated_at'larının en yenisi
  const sonGuncelleme = useMemo(() => {
    let en = 0;
    for (const s of satirlar) { const t = new Date(s.updated_at).getTime(); if (t > en) en = t; }
    for (const k of kasa) { const t = new Date(k.updated_at).getTime(); if (t > en) en = t; }
    return en ? new Date(en).toISOString() : null;
  }, [satirlar, kasa]);

  // ---- Satır işlemleri ----
  async function satirGuncelle(id: string, patch: Partial<OdemePlaniSatir>) {
    const now = new Date().toISOString();
    setSatirlar((p) => p.map((s) => (s.id === id ? { ...s, ...patch, updated_at: now } : s)));
    try { await updateOdemePlaniSatir(id, patch); } catch { toast.error("Kaydedilemedi."); }
  }
  async function satirEkle() {
    const sonTarih = satirlar.length ? [...satirlar].sort((a, b) => a.tarih.localeCompare(b.tarih))[satirlar.length - 1].tarih : bugunStr();
    const maxSira = satirlar.reduce((m, s) => Math.max(m, s.sira), 0);
    try {
      const row = await insertOdemePlaniSatir({ tarih: sonTarih, aciklama: "", gider: 0, gelir: 0, sira: maxSira + 1 });
      setSatirlar((p) => [...p, row]);
    } catch { toast.error("Satır eklenemedi."); }
  }
  async function satirSil(id: string) {
    if (typeof window !== "undefined" && !window.confirm("Bu satır silinsin mi?")) return;
    try { await deleteOdemePlaniSatir(id); setSatirlar((p) => p.filter((s) => s.id !== id)); setSecili((p) => { const n = new Set(p); n.delete(id); return n; }); }
    catch { toast.error("Silinemedi."); }
  }
  // ---- Seçim (tik) işlemleri ----
  function seciliToggle(id: string) {
    setSecili((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }
  // Filtre varken "tümünü seç" YALNIZ görünen satırları seçer (gizli satır farkında olmadan silinmesin).
  function tumSec() { setSecili(tumSecili ? new Set() : new Set(gorunen.map(({ s }) => s.id))); }
  async function seciliSil() {
    const ids = sirali.filter((s) => secili.has(s.id)).map((s) => s.id);
    if (ids.length === 0) return;
    if (typeof window !== "undefined" && !window.confirm(`Seçili ${ids.length} satır KALICI olarak silinecek. Emin misiniz?`)) return;
    try {
      await Promise.all(ids.map((id) => deleteOdemePlaniSatir(id)));
      setSatirlar((p) => p.filter((s) => !ids.includes(s.id)));
      setSecili(new Set());
      toast.success(`${ids.length} satır silindi.`);
    } catch { toast.error("Silinemedi."); }
  }

  // Seçili satırları (yoksa tümünü) ayrı pencerede tablo olarak yazdır.
  function yazdir() {
    const secilenler = secili.size > 0 ? sirali.filter((s) => secili.has(s.id)) : sirali;
    if (secilenler.length === 0) { toast.error("Yazdırılacak satır yok."); return; }
    const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    let gider = 0, gelir = 0;
    const satirHtml = secilenler.map((s, i) => {
      const g = Number(s.gider || 0), gl = Number(s.gelir || 0);
      gider += g; gelir += gl;
      const sekil = s.kart ? "Kart" : s.nakit ? "Nakit" : "";
      return `<tr><td>${i + 1}</td><td>${esc(tarihUzun(s.tarih))}</td><td>${esc(s.aciklama ?? "")}</td>`
        + `<td class="ort">${sekil}</td>`
        + `<td class="num red">${g ? paraFmt(g) : ""}</td><td class="num green">${gl ? paraFmt(gl) : ""}</td></tr>`;
    }).join("");
    const net = gelir - gider;
    // ÖDEME ŞEKLİ KIRILIMI — ekrandaki TOPLAM altı satırların kağıt karşılığı.
    // Burada YAZDIRILAN kalemler üzerinden hesaplanır (seçili yazdırmada yalnız seçilenler).
    const sekilYazdir = (["kart", "nakit"] as const).map((alan) => {
      const list = secilenler.filter((s) => (alan === "kart" ? s.kart : s.nakit));
      if (list.length === 0) return "";
      const g = list.reduce((t, s) => t + Number(s.gider || 0), 0);
      const gl = list.reduce((t, s) => t + Number(s.gelir || 0), 0);
      return `<tr><td colspan="4">${alan === "kart" ? "Kartla" : "Nakit"} (${list.length} kalem)</td>`
        + `<td class="num red">${g ? paraFmt(g) : ""}</td><td class="num green">${gl ? paraFmt(gl) : ""}</td></tr>`;
    }).join("");
    const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Ödeme Planı</title>
      <style>
        body{font-family:Arial,Helvetica,sans-serif;color:#1E3A5F;margin:24px}
        h1{font-size:18px;margin:0 0 2px}.alt{font-size:11px;color:#666;margin:0 0 14px}
        table{width:100%;border-collapse:collapse;font-size:12px}
        th,td{border:1px solid #ddd;padding:5px 7px;text-align:left}
        th{background:#f1f5f9}.num{text-align:right;font-variant-numeric:tabular-nums}.ort{text-align:center}
        .red{color:#dc2626}.green{color:#059669}
        tfoot td{font-weight:bold;background:#f8fafc}
        @media print{body{margin:0}}
      </style></head><body>
      <h1>Ödeme Planı</h1>
      <p class="alt">${esc(tarihUzun(bugunStr()))} · ${secilenler.length} kalem${secili.size > 0 ? " (seçili)" : ""}</p>
      <table>
        <thead><tr><th>#</th><th>Tarih</th><th>Açıklama</th><th class="ort">Şekil</th><th class="num">Gider</th><th class="num">Gelir</th></tr></thead>
        <tbody>${satirHtml}</tbody>
        <tfoot>
          <tr><td colspan="4">TOPLAM</td><td class="num red">${paraFmt(gider)}</td><td class="num green">${paraFmt(gelir)}</td></tr>
          ${sekilYazdir}
          <tr><td colspan="5">NET (Gelir − Gider)</td><td class="num ${net < 0 ? "red" : "green"}">${net < 0 ? "−" : "+"}${paraFmt(Math.abs(net))}</td></tr>
        </tfoot>
      </table></body></html>`;
    const w = window.open("", "_blank");
    if (!w) { toast.error("Açılır pencere engellendi — tarayıcıdan izin verin."); return; }
    w.document.write(html);
    w.document.close();
    w.focus();
    setTimeout(() => { try { w.print(); } catch { /* kullanıcı elle yazdırır */ } }, 300);
  }

  // ---- Yan kasa işlemleri ----
  async function kasaGuncelle(id: string, patch: Partial<OdemePlaniKasa>) {
    const now = new Date().toISOString();
    setKasa((p) => p.map((k) => (k.id === id ? { ...k, ...patch, updated_at: now } : k)));
    try { await updateOdemePlaniKasa(id, patch); } catch { toast.error("Kaydedilemedi."); }
  }
  async function kasaEkle(grup: string) {
    const maxSira = kasa.reduce((m, k) => Math.max(m, k.sira), 0);
    try {
      const row = await insertOdemePlaniKasa({ etiket: "", tutar: 0, grup, sira: maxSira + 1 });
      setKasa((p) => [...p, row]);
    } catch { toast.error("Satır eklenemedi."); }
  }
  async function kasaSil(id: string) {
    if (typeof window !== "undefined" && !window.confirm("Bu satır silinsin mi?")) return;
    try { await deleteOdemePlaniKasa(id); setKasa((p) => p.filter((k) => k.id !== id)); }
    catch { toast.error("Silinemedi."); }
  }
  // TÜMÜNÜ SIFIRLA — native window.confirm YETMEDİ: "Tamam" refleksle tıklanıp tüm plan silindi
  // (01.09.2026, yedekten geri yüklendi). Yerine uygulama içi onay penceresi: kaç kaydın gideceğini
  // yazar, varsayılan/odaklı buton "Hayır"dır, "Evet" ayrı ve kırmızıdır.
  async function tumunuSifirlaOnayli() {
    setTumSilOnay(false);
    try { await deleteTumOdemePlani(); setSatirlar([]); setKasa([]); toast.success("Tüm veriler silindi."); }
    catch { toast.error("Sıfırlanamadı."); }
  }

  const inputCls = "w-full bg-transparent px-1.5 py-1 text-sm outline-none rounded focus:bg-white focus:ring-1 focus:ring-blue-300 read-only:cursor-default disabled:cursor-default";

  // Sayı hücresi (blur'da parse+kaydet). 0 DAİMA boş değer olarak tutulur (yazmaya başlayınca "0" alınmaz);
  // sifirPh=true ise 0 iken SİLİK gri "0" PLACEHOLDER gösterilir (sadece görüntü — gerçek değer boş).
  function paraHucre(id: string, field: string, value: number, persist: (n: number) => void, extra = "", sifirPh = false) {
    const key = `${id}:${field}`;
    const gosterim = duzen[key] ?? sayiToInput(value, true); // 0 → "" (boş)
    return (
      <input
        type="text" inputMode="decimal" dir="ltr"
        readOnly={!canDuzenle}
        placeholder={sifirPh ? "0" : ""}
        className={`${inputCls} text-right tabular-nums placeholder:text-gray-300 ${extra}`}
        value={gosterim}
        onChange={(e) => { if (canDuzenle) setDuzen((d) => ({ ...d, [key]: formatParaInput(e.target.value) })); }}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        onBlur={() => {
          if (duzen[key] === undefined) return;
          const num = parseParaInput(duzen[key]);
          setDuzen((d) => { const c = { ...d }; delete c[key]; return c; });
          if (num !== value) persist(num);
        }}
      />
    );
  }
  // Metin hücresi
  function metinHucre(id: string, field: string, value: string | null, persist: (v: string | null) => void, ph = "") {
    const key = `${id}:${field}`;
    const gosterim = duzen[key] ?? (value ?? "");
    return (
      <input
        type="text" readOnly={!canDuzenle} placeholder={ph}
        className={inputCls}
        value={gosterim}
        onChange={(e) => { if (canDuzenle) setDuzen((d) => ({ ...d, [key]: e.target.value })); }}
        onBlur={() => {
          if (duzen[key] === undefined) return;
          const v = duzen[key];
          setDuzen((d) => { const c = { ...d }; delete c[key]; return c; });
          if (v !== (value ?? "")) persist(v.trim() === "" ? null : v);
        }}
      />
    );
  }

  // ÖDEME ŞEKLİ tik kutusu — Kart ve Nakit BİRBİRİNİ DIŞLAR: biri işaretlenince
  // diğeri aynı yazmada kalkar, böylece "kartla mı nakit mi" sorusu tek yanıtlı kalır.
  // Tekrar tıklanınca ikisi de boşalır = şekli henüz belli değil.
  function sekilHucre(s: OdemePlaniSatir, alan: "kart" | "nakit") {
    const isaretli = alan === "kart" ? !!s.kart : !!s.nakit;
    return (
      <input
        type="checkbox"
        checked={isaretli}
        disabled={!canDuzenle}
        title={alan === "kart" ? "Kredi kartıyla" : "Nakit"}
        onChange={() => {
          if (!canDuzenle) return;
          satirGuncelle(s.id, alan === "kart"
            ? { kart: !isaretli, nakit: false }
            : { nakit: !isaretli, kart: false });
        }}
        className="accent-[#1E3A5F] cursor-pointer disabled:cursor-default"
      />
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-gray-400 gap-2">
        <Loader2 size={18} className="animate-spin" /> Yükleniyor…
      </div>
    );
  }
  if (hata) {
    return <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-lg p-4 text-sm">{hata}</div>;
  }

  return (
    <div>
      <div className="flex items-baseline mb-4 gap-x-3 gap-y-1 flex-wrap">
        <h1 className="text-2xl font-bold text-[#1E3A5F] flex items-center gap-2">
          <CalendarClock size={24} /> Ödeme Planı
        </h1>
        {sonGuncelleme && (
          <span className="text-xs text-gray-400">Son güncelleme: {tarihSaat(sonGuncelleme)}</span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {/* GENEL ARAMA — hem açıklama metni hem tutar. Tutarda noktalama önemsiz: "70.000" da "70000" de bulur. */}
          {satirlar.length > 0 && (
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={arama}
                onChange={(e) => setArama(e.target.value)}
                placeholder="Ara: açıklama veya tutar…"
                title="Açıklamada geçen kelimeye ya da gider/gelir/kümülatif tutarına göre arayın"
                className="h-8 w-52 pl-8 pr-7 text-xs rounded-md border border-gray-300 bg-white outline-none focus:border-blue-400 focus:ring-1 focus:ring-blue-300"
              />
              {filtreliMi && (
                <button type="button" onClick={() => setArama("")} title="Aramayı temizle"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                  <X size={14} />
                </button>
              )}
            </div>
          )}
          {filtreliMi && (
            <span className="text-xs text-gray-500 whitespace-nowrap">
              {gorunen.length} / {sirali.length} satır
            </span>
          )}
          {satirlar.length > 0 && (
            <button type="button" onClick={yazdir}
              title={seciliOzet.adet > 0 ? "Seçili satırları yazdır" : "Tüm satırları yazdır"}
              className="flex items-center gap-1.5 h-8 px-3 text-xs rounded-md border border-gray-300 text-gray-700 hover:bg-gray-50">
              <Printer size={14} /> Yazdır{seciliOzet.adet > 0 ? ` (${seciliOzet.adet})` : ""}
            </button>
          )}
          {canSil && seciliOzet.adet > 0 && (
            <button type="button" onClick={seciliSil}
              className="flex items-center gap-1.5 h-8 px-3 text-xs rounded-md bg-red-600 text-white hover:bg-red-700">
              <Trash2 size={14} /> Seçilenleri Sil ({seciliOzet.adet})
            </button>
          )}
          {canSil && (satirlar.length > 0 || kasa.length > 0) && (
            <button type="button" onClick={() => setTumSilOnay(true)}
              className="flex items-center gap-1.5 h-8 px-3 text-xs rounded-md border border-red-300 text-red-600 hover:bg-red-50">
              <Trash2 size={14} /> Tümünü Sıfırla
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-4 items-start">
        {/* Ana tablo — Ödeme ve Tahsilatlar (ALTTA) */}
        <div className="order-2 w-full min-w-0 bg-white rounded-lg border border-gray-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-[#F0A868] text-[#5b3a1a]">
                  <th className="text-left font-semibold px-2 py-2 w-44">
                    <div className="flex items-center gap-1.5">
                      <input type="checkbox" checked={tumSecili} onChange={tumSec}
                        className="shrink-0 accent-[#5b3a1a] cursor-pointer" title="Tümünü seç" />
                      Tarih
                    </div>
                  </th>
                  <th className="text-left font-semibold px-2 py-2">Ödeme ve Tahsilatlar</th>
                  <th className="text-center font-semibold px-2 py-2 w-14" title="Kredi kartıyla ödenecek / tahsil edilecek">Kart</th>
                  <th className="text-center font-semibold px-2 py-2 w-14" title="Nakit ödenecek / tahsil edilecek">Nakit</th>
                  <th className="text-right font-semibold px-2 py-2 w-32">Gider</th>
                  <th className="text-right font-semibold px-2 py-2 w-32">Gelir</th>
                  <th className="text-right font-semibold px-2 py-2 w-36">Kümülatif</th>
                  {canSil && <th className="w-8" />}
                </tr>
              </thead>
              <tbody>
                {gorunen.length === 0 && (
                  <tr><td colSpan={canSil ? 8 : 7} className="text-center text-gray-400 py-8">
                    {filtreliMi
                      ? `“${arama.trim()}” için eşleşen satır yok.`
                      : `Henüz satır yok.${canEkle ? " Aşağıdan “Satır Ekle” ile başlayın." : ""}`}
                  </td></tr>
                )}
                {gorunen.map(({ s, kum }) => {
                  // Tarihi geçmiş (silinmemiş) satır = ödeme yapılıp temizlenmemiş → kırmızı uyarı.
                  const gecmis = s.tarih < bugunStr();
                  return (
                    <tr key={s.id} className={`border-b border-gray-300 ${gecmis ? "bg-red-100" : (tarihRenk.get(s.tarih) ?? "")}`}>
                      <td className="px-1 py-0.5 align-middle">
                        <div className="flex items-center gap-1.5">
                          <input type="checkbox" checked={secili.has(s.id)} onChange={() => seciliToggle(s.id)}
                            className="shrink-0 accent-[#F0A868] cursor-pointer" title="Bu satırı seç" />
                          <div className="min-w-0 flex-1">
                            <input type="date" disabled={!canDuzenle}
                              value={tarihDuzen?.id === s.id ? tarihDuzen.val : s.tarih}
                              onFocus={() => setTarihDuzen({ id: s.id, val: s.tarih })}
                              onChange={(e) => setTarihDuzen({ id: s.id, val: e.target.value })}
                              onBlur={() => { const v = tarihDuzen?.id === s.id ? tarihDuzen.val : null; if (v && v !== s.tarih) satirGuncelle(s.id, { tarih: v }); setTarihDuzen(null); }}
                              onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                              className="w-full bg-transparent px-1 py-0.5 text-xs outline-none rounded focus:bg-white focus:ring-1 focus:ring-blue-300 disabled:cursor-default" />
                            <div className="text-[10px] text-gray-500 px-1.5 truncate" title={tarihUzun(s.tarih)}>{gunAdi(s.tarih)}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-1 py-0.5">{metinHucre(s.id, "aciklama", s.aciklama, (v) => satirGuncelle(s.id, { aciklama: v }), "Açıklama")}</td>
                      <td className="px-1 py-0.5 text-center">{sekilHucre(s, "kart")}</td>
                      <td className="px-1 py-0.5 text-center">{sekilHucre(s, "nakit")}</td>
                      <td className="px-1 py-0.5">{paraHucre(s.id, "gider", Number(s.gider || 0), (n) => satirGuncelle(s.id, { gider: n }), "text-red-600")}</td>
                      <td className="px-1 py-0.5">{paraHucre(s.id, "gelir", Number(s.gelir || 0), (n) => satirGuncelle(s.id, { gelir: n }), "text-emerald-700")}</td>
                      <td className={`px-2 py-1 text-right tabular-nums font-semibold ${kum < 0 ? "text-red-600" : "text-[#1E3A5F]"}`}>{paraFmt(kum)}</td>
                      {canSil && (
                        <td className="px-1 py-0.5 text-center">
                          <button type="button" onClick={() => satirSil(s.id)} className="text-gray-300 hover:text-red-600" title="Satırı sil">
                            <Trash2 size={14} />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-gray-50 border-t-2 border-gray-300 font-semibold text-[#1E3A5F]">
                  <td className="px-2 py-2" colSpan={2}>TOPLAM</td>
                  {/* Kart/Nakit kırılımı alttaki iki satırda — burada hizayı korumak için boş. */}
                  <td />
                  <td />
                  <td className="px-2 py-2 text-right tabular-nums text-red-600">{paraFmt(toplamGider)}</td>
                  <td className="px-2 py-2 text-right tabular-nums text-emerald-700">{paraFmt(toplamGelir)}</td>
                  <td className={`px-2 py-2 text-right tabular-nums ${sonKumulatif < 0 ? "text-red-600" : "text-[#1E3A5F]"}`}>{paraFmt(sonKumulatif)}</td>
                  {canSil && <td />}
                </tr>
                {/* ÖDEME ŞEKLİ KIRILIMI — kart/nakit işaretli kalemlerin tutar toplamı.
                    Gider ve Gelir sütunlarının altında, TOPLAM ile aynı hizada okunur.
                    Hiç işaret yoksa satır basılmaz (boş plan kalabalık görünmesin). */}
                {(["kart", "nakit"] as const).map((alan) => {
                  const o = sekilOzet[alan];
                  if (o.adet === 0) return null;
                  return (
                    <tr key={alan} className="bg-gray-50 border-t border-gray-200 text-xs text-gray-600">
                      <td className="px-2 py-1.5 text-right" colSpan={2}>
                        {alan === "kart" ? "Kartla" : "Nakit"} <span className="text-gray-400">({o.adet} kalem)</span>
                      </td>
                      <td className="px-1 py-1.5 text-center tabular-nums">{alan === "kart" ? o.adet : ""}</td>
                      <td className="px-1 py-1.5 text-center tabular-nums">{alan === "nakit" ? o.adet : ""}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums font-semibold text-red-600">{o.gider ? paraFmt(o.gider) : ""}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums font-semibold text-emerald-700">{o.gelir ? paraFmt(o.gelir) : ""}</td>
                      {/* Kümülatif sütununun altında NET (gelir − gider) — tik kutusuyla seçilen
                          satırların alt bardaki özetiyle aynı hesap. */}
                      <td className={`px-2 py-1.5 text-right tabular-nums font-semibold ${o.gelir - o.gider < 0 ? "text-red-600" : "text-emerald-700"}`}>
                        {(o.gelir - o.gider < 0 ? "−" : "+") + paraFmt(Math.abs(o.gelir - o.gider))}
                      </td>
                      {canSil && <td />}
                    </tr>
                  );
                })}
              </tfoot>
            </table>
          </div>
          {canEkle && (
            <div className="p-2 border-t border-gray-100">
              <button type="button" onClick={satirEkle} className="flex items-center gap-1.5 h-8 px-3 text-sm rounded-md bg-emerald-600 hover:bg-emerald-700 text-white">
                <Plus size={14} /> Satır Ekle
              </button>
            </div>
          )}
        </div>

        {/* Kullanılabilir Krediler ve Kasa (ÜSTTE, tam genişlik) — 3 grup, TEK TOPLAM */}
        <div className="order-1 w-full bg-white rounded-lg border border-gray-200 overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-3 md:divide-x divide-gray-200 divide-y md:divide-y-0">
            {KASA_GRUPLARI.map((g) => {
              const grupSatir = kasa.filter((k) => (k.grup ?? "banka") === g.key);
              return (
                <div key={g.key} className="flex flex-col">
                  <div className="bg-gray-50 text-gray-600 font-semibold text-center px-2 py-1.5 text-xs border-b border-gray-200">{g.label}</div>
                  <table className="w-full text-sm border-collapse">
                    <tbody>
                      {grupSatir.length === 0 && (
                        <tr><td className="text-center text-gray-300 py-3 text-xs">—</td></tr>
                      )}
                      {grupSatir.map((k) => (
                        <tr key={k.id} className="border-b border-gray-100">
                          <td className="px-1 py-0.5 w-32">{paraHucre(k.id, "tutar", Number(k.tutar || 0), (n) => kasaGuncelle(k.id, { tutar: n }), "", true)}</td>
                          <td className="px-1 py-0.5">{metinHucre(k.id, "etiket", k.etiket, (v) => kasaGuncelle(k.id, { etiket: v }), "Ad")}</td>
                          {canSil && (
                            <td className="px-1 py-0.5 text-center w-7">
                              <button type="button" onClick={() => kasaSil(k.id)} className="text-gray-300 hover:text-red-600" title="Satırı sil">
                                <Trash2 size={13} />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {canEkle && (
                    <div className="p-2 border-t border-gray-100 mt-auto">
                      <button type="button" onClick={() => kasaEkle(g.key)} className="flex items-center gap-1.5 h-8 px-3 text-xs rounded-md bg-gray-100 hover:bg-gray-200 text-gray-700 border">
                        <Plus size={14} /> Satır Ekle
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {/* Alt bar: SOLDA seçili satırların toplamı (Kullanılabilir Kredi/BCH altı), SAĞDA TOPLAM rakamın yanında */}
          <div className="bg-gray-50 border-t-2 border-gray-300 flex items-center justify-between gap-3 px-3 py-2 font-bold text-[#1E3A5F]">
            {/* SOL: önce tik kutusuyla seçilenlerin toplamı, altında ödeme şekli (Kart/Nakit)
                işaretlenenlerin toplamı — ikisi de AYNI biçimde: gider · gelir · net. */}
            <span className="flex flex-col gap-0.5 text-sm font-semibold text-blue-800 tabular-nums">
              {seciliOzet.adet > 0 && (
                <span>Seçili {seciliOzet.adet}: <span className="text-red-600">{paraFmt(seciliOzet.gider)}</span> gider · <span className="text-emerald-700">{paraFmt(seciliOzet.gelir)}</span> gelir · Toplam: <span className={seciliOzet.gelir - seciliOzet.gider < 0 ? "text-red-600" : "text-emerald-700"}>{seciliOzet.gelir - seciliOzet.gider < 0 ? "−" : "+"}{paraFmt(Math.abs(seciliOzet.gelir - seciliOzet.gider))}</span></span>
              )}
              {(["kart", "nakit"] as const).map((alan) => {
                const o = sekilOzet[alan];
                if (o.adet === 0) return null;
                const net = o.gelir - o.gider;
                return (
                  <span key={alan}>{alan === "kart" ? "Kartla" : "Nakit"} {o.adet}: <span className="text-red-600">{paraFmt(o.gider)}</span> gider · <span className="text-emerald-700">{paraFmt(o.gelir)}</span> gelir · Toplam: <span className={net < 0 ? "text-red-600" : "text-emerald-700"}>{net < 0 ? "−" : "+"}{paraFmt(Math.abs(net))}</span></span>
                );
              })}
            </span>
            <span className="flex items-center gap-2 whitespace-nowrap">
              <span>TOPLAM</span>
              <span className="tabular-nums">{tlFmt(kasaToplam)}</span>
            </span>
          </div>
        </div>
      </div>

      <p className="text-[11px] text-gray-400 mt-3">
        Kümülatif otomatik: başlangıç = “Kullanılabilir Krediler ve Kasa” toplamı, her satırda gider düşülür / gelir eklenir.
      </p>

      {/* TÜMÜNÜ SIFIRLA ONAYI — kaç kaydın silineceğini açıkça yazar. "Hayır" varsayılan/odaklı ve
          geniş; "Evet" ayrı köşede kırmızı → yanlışlıkla tıklanması zor. ESC / dışarı tıklama = vazgeç. */}
      {tumSilOnay && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4"
          onClick={() => setTumSilOnay(false)}>
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-bold text-red-700 flex items-center gap-2">
              <Trash2 size={18} /> Tüm ödeme planı silinsin mi?
            </h3>
            <p className="text-sm text-gray-700 mt-3 leading-relaxed">
              <strong>{satirlar.length} ödeme/tahsilat satırı</strong> ve <strong>{kasa.length} kasa/kredi kaydı</strong> kalıcı olarak silinecek.
            </p>
            <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2 mt-3">
              Bu işlem geri alınamaz. Geri getirmenin tek yolu haftalık yedektir; yedekten sonra girilen kayıtlar kaybolur.
            </p>
            <div className="flex justify-end gap-2 mt-5">
              <button type="button" autoFocus onClick={() => setTumSilOnay(false)}
                className="h-9 px-5 rounded-md bg-[#1E3A5F] text-white text-sm font-semibold hover:bg-[#2a4f7a]">
                Hayır, vazgeç
              </button>
              <button type="button" onClick={tumunuSifirlaOnayli}
                className="h-9 px-4 rounded-md border border-red-300 text-red-600 text-sm hover:bg-red-50">
                Evet, sil
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
