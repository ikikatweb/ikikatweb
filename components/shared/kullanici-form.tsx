// Kullanıcı ekleme/düzenleme formu - Rol, şantiye ataması, izin matrisi, şablon desteği
"use client";

import { useState, useEffect, useMemo } from "react";
import {
  createKullanici,
  updateKullanici,
  getSablonlar,
  saveSablon,
  deleteSablon,
  type IzinSablonu,
} from "@/lib/supabase/queries/kullanicilar";
import { getSantiyeler } from "@/lib/supabase/queries/santiyeler";
import { getFirmalar } from "@/lib/supabase/queries/firmalar";
import { getGrupluModuller, yakitPersoneliMi, YAKIT_PERSONELI_IZINLER } from "@/lib/permissions";
import { formatKisiAdi } from "@/lib/utils/isim";
import type { Kullanici, Izinler, ModulIzinleri, SantiyeWithRelations, Firma } from "@/lib/supabase/types";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Save, X, BookmarkPlus, Trash2, Eye, EyeOff, ChevronDown, Copy } from "lucide-react";
import toast from "react-hot-toast";

type KullaniciFormProps = {
  kullanici?: Kullanici;
  /**
   * ÇOĞALTMA: verilen kullanıcının yetkileriyle YENİ kullanıcı açılır.
   * Ad, kullanıcı adı ve şifre boş gelir; yeni kullanıcı kaynağın yetkilerini İZLER —
   * kaynakta sonradan yapılan yetki değişiklikleri ona da yansır.
   */
  cogaltilacak?: Kullanici;
  onSuccess: () => void;
  onCancel: () => void;
  /** Düzenleme ekranındaki "Kullanıcıyı Çoğalt" düğmesi — sayfa çoğaltma kipini açar. */
  onCogalt?: (k: Kullanici) => void;
  /** Bu kullanıcının yetkilerini izleyenler (bilgi şeridi için). */
  izleyenler?: Kullanici[];
  /** Bu kullanıcı birini izliyorsa onun adı (bilgi şeridi için). */
  kaynakAdi?: string | null;
};

const selectClass =
  "w-full h-9 rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/50";

const grupluModuller = getGrupluModuller();

const DASHBOARD_WIDGETS = [
  { key: "yiufe", label: "Yi-ÜFE Endeksler" },
  { key: "kasa_ozet", label: "Kasa — Personel Özeti" },
  { key: "icra_ozet", label: "İcra — Cevap Bekleyen" },
  { key: "odeme_emri", label: "Şirkete Açılan Takipler (ödeme emri)" },
  { key: "sigorta_muayene", label: "Yaklaşan Sigorta & Muayene" },
  { key: "yaklasan_bakim", label: "Yaklaşan Araç Bakımları" },
  { key: "depo_yakit", label: "Depo Yakıt Durumu" },
  { key: "son_yakit", label: "Son Yakıt Alımları" },
  { key: "eksik_evrak", label: "Eksik Evrak Numaraları" },
  { key: "santiye_defteri", label: "Şantiye Günlük Defteri" },
  { key: "bordro_ozet", label: "Bordro Takibi — Aylık Özet" },
  { key: "eksik_veri_girisi", label: "Sgk Primi Girilmemiş İşler" },
  { key: "arvento", label: "Arvento Araç Çalışma" },
];

export default function KullaniciForm({
  kullanici, cogaltilacak, onSuccess, onCancel, onCogalt, izleyenler = [], kaynakAdi = null,
}: KullaniciFormProps) {
  const isEdit = !!kullanici;
  // Alanların başlangıç değeri: düzenlemede kullanıcının kendisi, çoğaltmada kaynak.
  // Çoğaltmada kimlik alanları (ad/kullanıcı adı/şifre) bilinçli olarak BOŞ kalır.
  const kaynak = kullanici ?? cogaltilacak;
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // Açılır-kapanır bölümler (ok ile aç/kapa) — varsayılan kapalı
  const [santiyeAcik, setSantiyeAcik] = useState(false);
  const [firmaAcik, setFirmaAcik] = useState(false);
  const [dashboardAcik, setDashboardAcik] = useState(false);

  const [adSoyad, setAdSoyad] = useState(kullanici?.ad_soyad ?? "");
  const [kullaniciAdi, setKullaniciAdi] = useState(kullanici?.kullanici_adi ?? "");
  // E-POSTA: şifre yenileme bağlantısının gideceği GERÇEK adres (giriş kimliği değil).
  const [eposta, setEposta] = useState(kullanici?.eposta ?? "");
  // Düzenlemede alan BOŞ başlar: açık metin şifre artık saklanmıyor, doldurulacak değer yok.
  const [sifre, setSifre] = useState("");
  const [rol, setRol] = useState<"yonetici" | "santiye_admin" | "kisitli">(kaynak?.rol ?? "kisitli");
  const [izinler, setIzinler] = useState<Izinler>(kaynak?.izinler ?? {});
  const [seciliSantiyeler, setSeciliSantiyeler] = useState<string[]>(kaynak?.santiye_ids ?? []);
  // Firma kapsamı: kullanıcı sadece bu firmaların yazışmalarını ve antetlerini görür.
  // Yönetici rolü için bu alan görmezden gelinir (her firmaya erişir).
  //
  // İki kaynak var:
  //   - manuelFirmalar: kullanıcının formdan açıkça (checkbox ile) eklediği firmalar
  //   - santiyedenGelenFirmalar: seciliSantiyeler'in yuklenici_firma_id'leri (computed)
  // Gerçek seciliFirmalar = (manuelFirmalar ∪ santiyedenGelenFirmalar)
  //
  // Bu sayede şantiye eklenince → o firma görünür, şantiye kaldırılınca → otomatik kalkar
  // (kullanıcı manuel tıklamadıysa). Manuel tıklama korunur.
  const [manuelFirmalar, setManuelFirmalar] = useState<string[]>(kaynak?.firma_ids ?? []);
  const [geriyeDonusGun, setGeriyeDonusGun] = useState<string>(
    kaynak?.geriye_donus_gun != null ? String(kaynak.geriye_donus_gun) : "",
  );
  // Modül bazlı 2 sınır (işlem + görüntüleme). Default 2.
  const initGun = (v: number | null | undefined) => v != null ? String(v) : "2";
  const [puantajIslemGun, setPuantajIslemGun] = useState<string>(initGun(kaynak?.puantaj_islem_gun));
  const [puantajGoruntulemeGun, setPuantajGoruntulemeGun] = useState<string>(initGun(kaynak?.puantaj_goruntuleme_gun));
  const [yakitIslemGun, setYakitIslemGun] = useState<string>(initGun(kaynak?.yakit_islem_gun));
  const [yakitGoruntulemeGun, setYakitGoruntulemeGun] = useState<string>(initGun(kaynak?.yakit_goruntuleme_gun));
  const [kasaIslemGun, setKasaIslemGun] = useState<string>(initGun(kaynak?.kasa_islem_gun));
  const [kasaGoruntulemeGun, setKasaGoruntulemeGun] = useState<string>(initGun(kaynak?.kasa_goruntuleme_gun));
  const [santiyeIslemGun, setSantiyeIslemGun] = useState<string>(initGun(kaynak?.santiye_defteri_islem_gun));
  const [santiyeGoruntulemeGun, setSantiyeGoruntulemeGun] = useState<string>(initGun(kaynak?.santiye_defteri_goruntuleme_gun));
  const [dashboardWidgets, setDashboardWidgets] = useState<string[]>(kaynak?.dashboard_widgets ?? []);
  // Mesajlaşmada tüm konuşmaları görme yetkisi (sadece santiye_admin için ayarlanır)
  // Şantiye atanmamış (genel) verileri görme yetkisi — TÜM modüllerde geçerli (yazışmalar,
  // yakıt, kasa, araç bakım, iscilik takibi, personel, vb.). Kısıtlı + santiye_admin için.
  const [santiyesizVeriGor, setSantiyesizVeriGor] = useState<boolean>(kaynak?.santiyesiz_veri_gor ?? false);

  // Şantiye, firma ve şablon listeleri
  const [santiyeler, setSantiyeler] = useState<SantiyeWithRelations[]>([]);
  const [firmalar, setFirmalar] = useState<Firma[]>([]);
  const [sablonlar, setSablonlar] = useState<IzinSablonu[]>([]);
  const [sablonAdi, setSablonAdi] = useState("");

  useEffect(() => {
    async function load() {
      try {
        const [sData, fData] = await Promise.all([getSantiyeler(), getFirmalar()]);
        setSantiyeler((sData as SantiyeWithRelations[]) ?? []);
        setFirmalar(((fData as Firma[]) ?? []).filter((f) => (f.durum ?? "aktif") === "aktif"));
      } catch { /* sessiz */ }
      setSablonlar(getSablonlar());
    }
    load();
  }, []);

  // Şantiye seçiminden hesaplanan "otomatik" firma id'leri.
  // Şantiye seçilince burada görünür, kaldırılınca buradan da kalkar.
  const santiyedenGelenFirmalar = useMemo(() => {
    const set = new Set<string>();
    for (const sid of seciliSantiyeler) {
      const s = santiyeler.find((x) => x.id === sid);
      if (s?.yuklenici_firma_id) set.add(s.yuklenici_firma_id);
    }
    return set;
  }, [seciliSantiyeler, santiyeler]);

  // Form üzerinde gösterilecek seçili firma listesi (manuel ∪ otomatik).
  const seciliFirmalar = useMemo(
    () => Array.from(new Set([...manuelFirmalar, ...santiyedenGelenFirmalar])),
    [manuelFirmalar, santiyedenGelenFirmalar],
  );

  function getIzin(key: string, aksiyon: keyof ModulIzinleri): boolean {
    return izinler[key]?.[aksiyon] === true;
  }

  function setIzin(key: string, aksiyon: keyof ModulIzinleri, value: boolean) {
    setIzinler((prev) => {
      const mevcut = prev[key] ?? {};
      const yeni = { ...mevcut, [aksiyon]: value };
      if (aksiyon === "goruntule" && !value) {
        yeni.ekle = false; yeni.duzenle = false; yeni.sil = false;
      }
      if (aksiyon !== "goruntule" && value) {
        yeni.goruntule = true;
      }
      return { ...prev, [key]: yeni };
    });
  }

  function handleSablonUygula(sablon: IzinSablonu) {
    setIzinler(sablon.izinler);
    toast.success(`"${sablon.ad}" şablonu uygulandı.`);
  }

  function handleSablonKaydet() {
    if (!sablonAdi.trim()) { toast.error("Şablon adı girin."); return; }
    const yeniSablon: IzinSablonu = {
      id: crypto.randomUUID(),
      ad: sablonAdi.trim(),
      izinler: { ...izinler },
    };
    saveSablon(yeniSablon);
    setSablonlar(getSablonlar());
    setSablonAdi("");
    toast.success("Şablon kaydedildi.");
  }

  function handleSablonSil(id: string) {
    deleteSablon(id);
    setSablonlar(getSablonlar());
    toast.success("Şablon silindi.");
  }

  function toggleSantiye(id: string) {
    setSeciliSantiyeler((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]
    );
  }

  function toggleFirma(id: string) {
    // Şantiyeden geliyorsa kullanıcı checkbox'ı tıklayarak kaldıramaz
    // (önce ilgili şantiyeyi kaldırması gerek). Sadece manuel listeyi değiştir.
    setManuelFirmalar((prev) =>
      prev.includes(id) ? prev.filter((f) => f !== id) : [...prev, id]
    );
  }

  /** Yetki bağını kopar: kullanıcı o anki yetkileriyle bağımsız kalır. */
  async function bagiKopar() {
    if (!kullanici) return;
    setLoading(true);
    try {
      await updateKullanici(kullanici.id, { yetki_kaynak_id: null });
      toast.success("Yetki bağı koparıldı — bu kullanıcı artık bağımsız.");
      onSuccess();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Bağ koparılamadı");
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!adSoyad.trim()) { toast.error("Ad Soyad zorunludur."); return; }
    if (!isEdit && !kullaniciAdi.trim()) { toast.error("Kullanıcı adı zorunludur."); return; }
    if (!isEdit && !sifre.trim()) { toast.error("Şifre zorunludur."); return; }
    if (sifre.trim() && sifre.length < 6) { toast.error("Şifre en az 6 karakter olmalıdır."); return; }
    // E-POSTA BOŞ KALABİLİR: adresi kullanıcı ilk girişinde kendisi yazar (EpostaZorunlu).
    // Yalnız DOLUYSA biçimine bakılır. Denetim tarayıcıya bırakılmıyor (form noValidate):
    // tarayıcı kayıtlı kullanıcı adını bu kutuya kendiliğinden doldurunca "@ ekleyin"
    // balonu çıkıyor, yönetici adres girmek zorunda sanıyordu (17.11.2026).
    const epostaYeni = eposta.trim();
    if (epostaYeni && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(epostaYeni)) {
      toast.error(`E-posta kutusunda geçersiz bir değer var: "${epostaYeni}". Kutuyu boşaltın ya da geçerli bir adres yazın — boş bırakılabilir, kullanıcı kendisi girer.`,
        { duration: 9000 });
      return;
    }

    // Ad soyadı standart formata çevir: "ahmet can kılınç" -> "Ahmet Can KILINÇ"
    const formatliAdSoyad = formatKisiAdi(adSoyad);
    setAdSoyad(formatliAdSoyad);

    const parseGun = (s: string): number => {
      if (!s.trim()) return 2;
      const n = parseInt(s.replace(",", "."), 10);
      return isNaN(n) ? 2 : Math.max(0, n);
    };
    const limitler = {
      puantaj_islem_gun: parseGun(puantajIslemGun),
      puantaj_goruntuleme_gun: parseGun(puantajGoruntulemeGun),
      yakit_islem_gun: parseGun(yakitIslemGun),
      yakit_goruntuleme_gun: parseGun(yakitGoruntulemeGun),
      kasa_islem_gun: parseGun(kasaIslemGun),
      kasa_goruntuleme_gun: parseGun(kasaGoruntulemeGun),
      santiye_defteri_islem_gun: parseGun(santiyeIslemGun),
      santiye_defteri_goruntuleme_gun: parseGun(santiyeGoruntulemeGun),
    };
    const bosLimitler = {
      puantaj_islem_gun: null,
      puantaj_goruntuleme_gun: null,
      yakit_islem_gun: null,
      yakit_goruntuleme_gun: null,
      kasa_islem_gun: null,
      kasa_goruntuleme_gun: null,
      santiye_defteri_islem_gun: null,
      santiye_defteri_goruntuleme_gun: null,
    };

    setLoading(true);
    try {
      // Şantiye ataması, izin matrisi, limit, dashboard widget:
      // hem kısıtlı hem şantiye admini için kullanılır
      // (yönetici hepsine sahip — bu alanlar boş bırakılır)
      const santiyeKullanir = rol === "kisitli" || rol === "santiye_admin";
      const izinKullanir = rol === "kisitli" || rol === "santiye_admin";
      // Tüm mesajları görme yetkisi:
      // - yönetici: her zaman true (form'da göstermesek de DB'de net olsun)
      // - şantiye yöneticisi: form'daki seçim
      // - kısıtlı: her zaman false
      // Şantiyesiz veri görme: yönetici her zaman görür, kısıtlı/santiye_admin için form seçimi
      const santiyesizVeriGorFinal = rol === "yonetici" ? true : santiyesizVeriGor;

      // Firma kapsamı: yönetici hariç herkes için kaydedilir (boş = tümüne erişim)
      const firma_ids = rol === "yonetici" ? null : (seciliFirmalar.length > 0 ? seciliFirmalar : null);

      if (isEdit) {
        await updateKullanici(kullanici.id, {
          ad_soyad: formatliAdSoyad,
          rol,
          izinler: izinKullanir ? izinler : {},
          santiye_ids: santiyeKullanir ? seciliSantiyeler : [],
          firma_ids,
          geriye_donus_gun: izinKullanir ? limitler.puantaj_islem_gun : null, // legacy
          ...(izinKullanir ? limitler : bosLimitler),
          dashboard_widgets: izinKullanir && dashboardWidgets.length > 0 ? dashboardWidgets : null,
          santiyesiz_veri_gor: santiyesizVeriGorFinal,
          // E-POSTA YALNIZ DEĞİŞTİYSE GİDER: sunucu bu alanı her gördüğünde doğrulamayı
          // sıfırlıyor. Her yetki kaydında gönderilince kullanıcının doğrulanmış adresi
          // "doğrulanmadı"ya dönüyordu.
          ...(epostaYeni !== (kullanici.eposta ?? "").trim() ? { eposta: epostaYeni || null } : {}),
          ...(sifre.trim() ? { sifre } : {}),
        });
        toast.success(izleyenler.length > 0
          ? `Kullanıcı güncellendi — yetkiler ${izleyenler.length} izleyen kullanıcıya da yansıdı.`
          : "Kullanıcı güncellendi.");
      } else {
        await createKullanici({
          ad_soyad: formatliAdSoyad,
          kullanici_adi: kullaniciAdi.trim().toLowerCase(),
          eposta: epostaYeni || null,
          sifre,
          rol,
          izinler: izinKullanir ? izinler : {},
          santiye_ids: santiyeKullanir ? seciliSantiyeler : [],
          firma_ids,
          geriye_donus_gun: izinKullanir ? limitler.puantaj_islem_gun : null,
          ...(izinKullanir ? limitler : bosLimitler),
          dashboard_widgets: izinKullanir && dashboardWidgets.length > 0 ? dashboardWidgets : null,
          santiyesiz_veri_gor: santiyesizVeriGorFinal,
          // Çoğaltılarak açıldıysa kaynağın yetkilerini izlesin.
          yetki_kaynak_id: cogaltilacak?.id ?? null,
        });
        toast.success(cogaltilacak
          ? `Kullanıcı oluşturuldu — yetkileri ${cogaltilacak.ad_soyad} ile bağlı.`
          : "Kullanıcı oluşturuldu.");
      }
      onSuccess();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Bir hata oluştu");
    } finally {
      setLoading(false);
    }
  }

  const aktifSantiyeler = santiyeler.filter(aktifIsMi);

  return (
    <form onSubmit={handleSubmit} noValidate autoComplete="off" className="space-y-5">
      {/* ÇOĞALTMA KİPİ — yetkiler kaynaktan geldi, kimlik alanları boş */}
      {cogaltilacak && (
        <div className="rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
          <b>{cogaltilacak.ad_soyad}</b> kullanıcısının yetkileriyle yeni kullanıcı açılıyor.
          Ad, kullanıcı adı ve şifreyi siz doldurun.
          <div className="text-[11px] text-indigo-700 mt-0.5">
            Yeni kullanıcı kaynağın yetkilerini <b>izlemeye devam eder</b>: {cogaltilacak.ad_soyad} üzerinde
            sonradan yapılan yetki değişiklikleri buraya da yansır.
          </div>
        </div>
      )}

      {/* İZLEYEN KULLANICI — yetkileri başkasından geliyor */}
      {isEdit && kullanici?.yetki_kaynak_id && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Bu kullanıcının yetkileri <b>{kaynakAdi ?? "başka bir kullanıcıdan"}</b> izleniyor.
          Burada yapacağınız yetki değişikliği, kaynak kullanıcı bir daha kaydedildiğinde geri alınır.
          <button type="button" onClick={bagiKopar} disabled={loading}
            className="ml-2 underline decoration-dotted font-semibold">
            Bağı kopar
          </button>
        </div>
      )}

      {/* KAYNAK KULLANICI — yetkilerini izleyenler var */}
      {isEdit && izleyenler.length > 0 && (
        <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
          Bu kullanıcının yetkilerini <b>{izleyenler.length} kullanıcı</b> izliyor
          ({izleyenler.map((x) => x.ad_soyad).join(", ")}).
          Kaydettiğinizde aynı yetkiler onlara da yazılır.
        </div>
      )}

      {/* Temel bilgiler */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="space-y-2">
          <Label htmlFor="ad_soyad">Ad Soyad <span className="text-red-500">*</span></Label>
          <Input
            id="ad_soyad"
            value={adSoyad}
            onChange={(e) => setAdSoyad(e.target.value)}
            onBlur={(e) => setAdSoyad(formatKisiAdi(e.target.value))}
            disabled={loading}
            placeholder="Ahmet Can KILINÇ"
          />
          <p className="text-[10px] text-gray-400">Soyad otomatik olarak BÜYÜK harfe çevrilir.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="kullanici_adi">Kullanıcı Adı <span className="text-red-500">*</span></Label>
          <Input id="kullanici_adi" value={kullaniciAdi} onChange={(e) => setKullaniciAdi(e.target.value)} disabled={loading || isEdit} placeholder="kullanici_adi" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="eposta">E-posta</Label>
          <Input id="eposta" type="email" value={eposta} onChange={(e) => setEposta(e.target.value)}
            disabled={loading} placeholder="ornek@firma.com" autoComplete="off" />
          <p className="text-xs text-gray-400">
            Boş bırakılabilir — kullanıcı ilk girişinde kendisi yazar. Şifre yenileme bağlantısı buraya gider. Girişte kullanılmaz — giriş kullanıcı adıyla yapılır.
            {isEdit && kullanici?.eposta && (kullanici?.eposta_dogrulandi
              ? <span className="ml-1 text-emerald-600">· adres doğrulanmış</span>
              : <span className="ml-1 text-amber-600">· adres henüz doğrulanmadı</span>)}
          </p>
          {isEdit && <p className="text-xs text-gray-400">Kullanıcı adı değiştirilemez</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="sifre">{isEdit ? "Şifre" : "Şifre *"}</Label>
          <div className="relative">
            <Input id="sifre" type={showPassword ? "text" : "password"} value={sifre} onChange={(e) => setSifre(e.target.value)} disabled={loading} placeholder="••••••" className="pr-10"
              // new-password: tarayıcı kayıtlı (yöneticinin kendi) kullanıcı adı ve şifresini
              // bu forma doldurmasın — şifre kutusu dolarsa kayıtta kullanıcının şifresi değişir.
              autoComplete="new-password" />
            <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          {isEdit && <p className="text-xs text-gray-400">Mevcut şifre görüntülenemez (saklanmıyor). Boş bırakılırsa değişmez; yazarsanız yeni şifre olur.</p>}
        </div>
      </div>

      <div className="space-y-2">
        <Label>Kullanıcı Tipi</Label>
        <select
          value={yakitPersoneliMi(rol, izinler) ? "yakit_personeli" : rol}
          onChange={(e) => {
            const secim = e.target.value;
            // "Yakıt Personeli" ayrı bir rol DEĞİL, hazır bir kurulum: kısıtlı kullanıcı +
            // yalnız Yakıt modülü izni. Aşağıdaki izin matrisinden başka bir modül açılırsa
            // seçim kendiliğinden "Kısıtlı"ya döner (değer türetiliyor, saklanmıyor).
            if (secim === "yakit_personeli") {
              setRol("kisitli");
              setIzinler({ ...YAKIT_PERSONELI_IZINLER });
              return;
            }
            setRol(secim as "yonetici" | "santiye_admin" | "kisitli");
          }}
          disabled={loading}
          className={selectClass + " max-w-xs"}
        >
          <option value="yonetici">Yönetici (tam yetki)</option>
          <option value="santiye_admin">Şantiye Yöneticisi (atandığı şantiyelerin tümünü görür)</option>
          <option value="kisitli">Kısıtlı Kullanıcı (sadece kendi kayıtları)</option>
          <option value="yakit_personeli">Yakıt Personeli (yalnız Yakıt ekranı)</option>
        </select>
        {yakitPersoneliMi(rol, izinler) && (
          <p className="text-xs text-emerald-700">
            <strong>Yakıt Personeli:</strong> Kısıtlı kullanıcıdır; aşağıda yalnız{" "}
            <strong>Yakıt Hareketleri</strong> modülü açıktır (görüntüleme, ekleme, düzenleme — silme yok).
            Şantiye ataması yine gereklidir. Başka bir modül işaretlerseniz tip &quot;Kısıtlı&quot;ya döner.
          </p>
        )}
        {rol === "santiye_admin" && (
          <>
            <p className="text-xs text-blue-600">
              <strong>Şantiye Yöneticisi:</strong> Aşağıda verdiğiniz yetki alanlarında atanan şantiyelerdeki{" "}
              <strong>tüm kullanıcıların</strong> verilerine erişir (yazışmalar, defter, kasa vb).
              Yetki vermediğiniz modüllere erişemez.
            </p>
          </>
        )}
        {rol === "kisitli" && (
          <p className="text-xs text-gray-500">
            <strong>Kısıtlı Kullanıcı:</strong> Aşağıda verdiğiniz yetki alanlarında atanan şantiyelerde{" "}
            <strong>sadece kendi kayıtlarını</strong> görür/yazar.
          </p>
        )}
        {/* Şantiyesiz veri görme. (Mesajlaşma kaldırıldı; "tüm mesajlaşmaları görsün"
            seçeneği ve kolonu da gitti.) */}
        {(rol === "kisitli" || rol === "santiye_admin") && (
          <div className="mt-2 flex flex-col sm:flex-row gap-3">
            {/* Şantiyesiz veri görme — hem kısıtlı hem santiye_admin için */}
            <label className="flex-1 flex items-center gap-2 p-2.5 border rounded-md bg-amber-50/40 cursor-pointer hover:bg-amber-50 transition-colors">
              <input
                type="checkbox"
                checked={santiyesizVeriGor}
                onChange={(e) => setSantiyesizVeriGor(e.target.checked)}
                className="w-4 h-4 accent-[#F97316]"
              />
              <span className="text-sm font-semibold text-[#1E3A5F]">📋 Şantiyesiz verileri görsün</span>
            </label>
          </div>
        )}
      </div>

      {/* Şantiye ataması — kısıtlı VE şantiye admini için ortak */}
      {(rol === "kisitli" || rol === "santiye_admin") && (
        <>
          {/* Şantiye Ataması, Firma Kapsamı, Dashboard Görünümü — YAN YANA (3 sütun) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
          {/* Şantiye ataması */}
          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
                <button type="button" onClick={() => setSantiyeAcik((o) => !o)} className="flex items-center gap-1.5 text-left">
                  <ChevronDown size={16} className={`text-gray-400 transition-transform shrink-0 ${santiyeAcik ? "" : "-rotate-90"}`} />
                  <h3 className="font-semibold text-[#1E3A5F] text-sm">
                    Şantiye Ataması{seciliSantiyeler.length > 0 ? ` (${seciliSantiyeler.length})` : ""}
                  </h3>
                </button>
                {santiyeAcik && aktifSantiyeler.length > 0 && (
                  <Button type="button" variant="outline" size="sm"
                    onClick={() => {
                      if (seciliSantiyeler.length === aktifSantiyeler.length) {
                        setSeciliSantiyeler([]);
                      } else {
                        setSeciliSantiyeler(aktifSantiyeler.map((s) => s.id));
                      }
                    }}>
                    {seciliSantiyeler.length === aktifSantiyeler.length ? "Temizle" : "Hepsini Seç"}
                  </Button>
                )}
              </div>
              {santiyeAcik && (
                <div className="grid grid-cols-1 gap-2 max-h-72 overflow-y-auto pr-1">
                  {aktifSantiyeler.map((s) => (
                    <label key={s.id} className={`flex items-center gap-2 p-2 rounded border cursor-pointer transition-colors ${seciliSantiyeler.includes(s.id) ? "bg-blue-50 border-[#1E3A5F]" : "border-gray-200 hover:bg-gray-50"}`}>
                      <input type="checkbox" checked={seciliSantiyeler.includes(s.id)} onChange={() => toggleSantiye(s.id)} className="w-4 h-4 accent-[#F97316]" />
                      <span className="text-sm">{s.is_adi}</span>
                    </label>
                  ))}
                  {aktifSantiyeler.length === 0 && <p className="text-sm text-gray-400">Henüz aktif şantiye yok.</p>}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Firma Kapsamı */}
          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
                <button type="button" onClick={() => setFirmaAcik((o) => !o)} className="flex items-center gap-1.5 text-left">
                  <ChevronDown size={16} className={`text-gray-400 transition-transform shrink-0 ${firmaAcik ? "" : "-rotate-90"}`} />
                  <h3 className="font-semibold text-[#1E3A5F] text-sm">
                    Firma Kapsamı{seciliFirmalar.length > 0 ? ` (${seciliFirmalar.length})` : ""}
                  </h3>
                </button>
                {firmaAcik && firmalar.length > 0 && (
                  <Button type="button" variant="outline" size="sm"
                    onClick={() => {
                      if (seciliFirmalar.length === firmalar.length) {
                        // Temizle — sadece manuel listeyi boşalt
                        // (otomatik gelenler ilgili şantiyeler kalktığında otomatik kalkar)
                        setManuelFirmalar([]);
                      } else {
                        setManuelFirmalar(firmalar.map((f) => f.id));
                      }
                    }}>
                    {seciliFirmalar.length === firmalar.length ? "Temizle" : "Hepsini Seç"}
                  </Button>
                )}
              </div>
              {firmaAcik && (
              <div className="grid grid-cols-1 gap-2 max-h-72 overflow-y-auto pr-1">
                {firmalar.map((f) => {
                  const seciliMi = seciliFirmalar.includes(f.id);
                  // Otomatik (şantiye'den gelen) işaretleme
                  const otoSantiye = santiyeler.find(
                    (s) => s.yuklenici_firma_id === f.id && seciliSantiyeler.includes(s.id),
                  );
                  // Şantiyeden geliyorsa kullanıcı checkbox ile kaldıramaz —
                  // önce ilgili şantiyeyi kaldırması gerek.
                  const otomatikLi = !!otoSantiye;
                  return (
                    <label
                      key={f.id}
                      className={`flex items-center gap-2 p-2 rounded border transition-colors ${
                        otomatikLi ? "cursor-not-allowed" : "cursor-pointer"
                      } ${seciliMi ? "bg-blue-50 border-[#1E3A5F]" : "border-gray-200 hover:bg-gray-50"}`}
                      title={otomatikLi ? `Bu firma "${otoSantiye!.is_adi}" şantiyesinin yüklenicisi — şantiyeyi kaldırınca firma da kalkar` : undefined}
                    >
                      <input
                        type="checkbox"
                        checked={seciliMi}
                        onChange={() => !otomatikLi && toggleFirma(f.id)}
                        disabled={otomatikLi}
                        className="w-4 h-4 accent-[#F97316] disabled:opacity-70"
                      />
                      <span className="text-sm flex-1">{f.firma_adi}</span>
                      {otomatikLi && (
                        <span className="text-[9px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded font-medium" title={`Şantiye: ${otoSantiye!.is_adi}`}>
                          OTOMATİK
                        </span>
                      )}
                    </label>
                  );
                })}
                {firmalar.length === 0 && <p className="text-sm text-gray-400">Henüz aktif firma yok.</p>}
              </div>
              )}
            </CardContent>
          </Card>

          {/* Dashboard Widget Seçimi */}
          <Card>
            <CardContent className="pt-4">
              <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
                <button type="button" onClick={() => setDashboardAcik((o) => !o)} className="flex items-center gap-1.5 text-left">
                  <ChevronDown size={16} className={`text-gray-400 transition-transform shrink-0 ${dashboardAcik ? "" : "-rotate-90"}`} />
                  <h3 className="font-semibold text-[#1E3A5F] text-sm">
                    Dashboard Görünümü{dashboardWidgets.length > 0 ? ` (${dashboardWidgets.length})` : ""}
                  </h3>
                </button>
                {dashboardAcik && DASHBOARD_WIDGETS.length > 0 && (
                  <Button type="button" variant="outline" size="sm"
                    onClick={() => {
                      if (dashboardWidgets.length === DASHBOARD_WIDGETS.length) {
                        setDashboardWidgets([]);
                      } else {
                        setDashboardWidgets(DASHBOARD_WIDGETS.map((w) => w.key));
                      }
                    }}>
                    {dashboardWidgets.length === DASHBOARD_WIDGETS.length ? "Temizle" : "Hepsini Seç"}
                  </Button>
                )}
              </div>
              {dashboardAcik && (
                <div className="grid grid-cols-1 gap-2 max-h-72 overflow-y-auto pr-1">
                  {DASHBOARD_WIDGETS.map((w) => (
                    <label key={w.key} className={`flex items-center gap-2 p-2 rounded border cursor-pointer transition-colors ${dashboardWidgets.includes(w.key) ? "bg-blue-50 border-[#1E3A5F]" : "border-gray-200 hover:bg-gray-50"}`}>
                      <input type="checkbox" checked={dashboardWidgets.includes(w.key)}
                        onChange={() => setDashboardWidgets((prev) => prev.includes(w.key) ? prev.filter((k) => k !== w.key) : [...prev, w.key])}
                        className="w-4 h-4 accent-[#F97316]" />
                      <span className="text-sm">{w.label}</span>
                    </label>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          </div>

          {/* Modül Bazlı Geriye Dönük Sınırlar */}
          <Card>
            <CardContent className="pt-4">
              <h3 className="font-semibold text-[#1E3A5F] mb-2">Geriye Dönük İşlem Sınırları</h3>
              <p className="text-xs text-gray-400 mb-3">
                Her modül için iki ayrı sınır: <strong>İşlem</strong> = kaç gün öncesine kadar kayıt oluşturabilir/düzenleyebilir,
                <strong> Görüntüleme</strong> = kaç gün öncesine kadar kayıtları görebilir. Varsayılan: 2 gün.
              </p>
              {(() => {
                const modulList = [
                  { label: "Puantaj", islem: puantajIslemGun, setIslem: setPuantajIslemGun, goruntuleme: puantajGoruntulemeGun, setGoruntuleme: setPuantajGoruntulemeGun },
                  { label: "Yakıt", islem: yakitIslemGun, setIslem: setYakitIslemGun, goruntuleme: yakitGoruntulemeGun, setGoruntuleme: setYakitGoruntulemeGun },
                  { label: "Kasa", islem: kasaIslemGun, setIslem: setKasaIslemGun, goruntuleme: kasaGoruntulemeGun, setGoruntuleme: setKasaGoruntulemeGun },
                  { label: "Şantiye Defteri", islem: santiyeIslemGun, setIslem: setSantiyeIslemGun, goruntuleme: santiyeGoruntulemeGun, setGoruntuleme: setSantiyeGoruntulemeGun },
                ];
                return (
                  <div className="space-y-2">
                    <div className="grid grid-cols-[1fr_auto_auto] items-center gap-3 text-[10px] font-semibold text-gray-500 pb-1 border-b">
                      <span>Modül</span>
                      <span className="text-center w-24">İşlem (gün)</span>
                      <span className="text-center w-24">Görüntüleme (gün)</span>
                    </div>
                    {modulList.map((m) => (
                      <div key={m.label} className="grid grid-cols-[1fr_auto_auto] items-center gap-3">
                        <span className="text-sm font-medium">{m.label}</span>
                        <Input
                          type="text" inputMode="numeric"
                          value={m.islem}
                          onChange={(e) => m.setIslem(e.target.value)}
                          placeholder="2"
                          disabled={loading}
                          className="w-24 text-center"
                        />
                        <Input
                          type="text" inputMode="numeric"
                          value={m.goruntuleme}
                          onChange={(e) => m.setGoruntuleme(e.target.value)}
                          placeholder="2"
                          disabled={loading}
                          className="w-24 text-center"
                        />
                      </div>
                    ))}
                  </div>
                );
              })()}
              <p className="text-[10px] text-gray-400 mt-3">
                Örn: Puantaj İşlem=2 ise kullanıcı bugün + 1 gün öncesini düzenleyebilir.
                Puantaj Görüntüleme=30 ise 30 gün öncesine kadar puantajları listede görebilir.
              </p>
            </CardContent>
          </Card>

          {/* Şablon seçimi */}
          <Card>
            <CardContent className="pt-4">
              <h3 className="font-semibold text-[#1E3A5F] mb-3">İzin Şablonları</h3>
              {sablonlar.length > 0 ? (
                <div className="flex flex-wrap gap-2 mb-3">
                  {sablonlar.map((s) => (
                    <div key={s.id} className="flex items-center gap-1">
                      <Button type="button" variant="outline" size="sm" onClick={() => handleSablonUygula(s)}>
                        {s.ad}
                      </Button>
                      <button type="button" onClick={() => handleSablonSil(s.id)} className="text-red-400 hover:text-red-600 p-0.5">
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-gray-400 mb-3">Henüz şablon kayıtlı değil. Aşağıdaki izinleri ayarlayıp şablon olarak kaydedin.</p>
              )}
              <div className="flex items-center gap-2">
                <Input value={sablonAdi} onChange={(e) => setSablonAdi(e.target.value)} placeholder="Şablon adı (örn: Şantiye Şefi)" className="max-w-xs" />
                <Button type="button" variant="outline" size="sm" onClick={handleSablonKaydet}>
                  <BookmarkPlus size={14} className="mr-1" /> Mevcut İzinleri Kaydet
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* İzin Matrisi */}
          <Card>
            <CardContent className="pt-4">
              <h3 className="font-semibold text-[#1E3A5F] mb-3">Yetki Ayarları</h3>
              <div className="overflow-auto max-h-[60vh]">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-10 bg-white">
                    <tr className="border-b">
                      <th className="text-left py-2 pr-4 font-medium bg-white">Modül</th>
                      <th className="text-center py-2 px-3 font-medium bg-white">Görüntüle</th>
                      <th className="text-center py-2 px-3 font-medium bg-white">Ekle</th>
                      <th className="text-center py-2 px-3 font-medium bg-white">Düzenle</th>
                      <th className="text-center py-2 px-3 font-medium bg-white">Sil</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(grupluModuller).map(([grup, moduller]) => (
                      <Fragment key={grup}>
                        <tr>
                          <td colSpan={5} className="pt-4 pb-1 font-semibold text-xs uppercase text-gray-500 tracking-wider">{grup}</td>
                        </tr>
                        {moduller.map((m) => (
                          <tr key={m.key} className="border-b border-gray-100 hover:bg-gray-50">
                            <td className="py-2.5 pr-4">
                              {m.label}
                              {m.not && <div className="text-[11px] text-gray-500">{m.not}</div>}
                            </td>
                            {(["goruntule", "ekle", "duzenle", "sil"] as const).map((aksiyon) => (
                              <td key={aksiyon} className="text-center py-2.5 px-3">
                                {/* Modülde karşılığı olmayan aksiyon için kutu YOK, tire var:
                                    işaretlenebilir ama hiçbir şey yapmayan kutu, yetki
                                    verdiğini sanıp vermemeye yol açıyor. */}
                                {(m.aksiyonlar ?? ["goruntule", "ekle", "duzenle", "sil"]).includes(aksiyon) ? (
                                  <input type="checkbox" checked={getIzin(m.key, aksiyon)} onChange={(e) => setIzin(m.key, aksiyon, e.target.checked)} disabled={loading} className="w-4 h-4 accent-[#F97316]" />
                                ) : (
                                  <span className="text-gray-300" title="Bu modülde kullanılmıyor">—</span>
                                )}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {/* Kaydı kim girdi, kim neyini değiştirdi (sql/kayit_gecmisi.sql). */}
      {isEdit && (
        <div className="mt-6">
          <KayitGecmisi tablo="kullanicilar" kayitId={kullanici?.id} olusturma={kullanici?.created_at} />
        </div>
      )}

      {/* KAYDET/İPTAL HEP GÖRÜNÜR: form uzun (yetkiler, gün sınırları, kayıt geçmişi) ve
          düğmeler en altta kalıyordu — kullanıcı her değişiklikten sonra sonuna kadar
          kaydırmak zorundaydı. Pencerenin alt kenarına yapışır; negatif kenar boşluğu
          pencerenin iç boşluğunu (p-5) kapatır ki altından içerik görünmesin. */}
      <div className={`sticky bottom-0 z-10 -mx-5 flex items-center justify-end gap-3 rounded-b-xl border-t border-gray-200 bg-white px-5 py-3 ${ALT_SERIT_DOLGU_KAPAT}`}>
        {/* ÇOĞALT — yalnız düzenlemede. Aynı yetkilerle ikinci bir kullanıcı açmak için;
            kaydetmeden önce ad/kullanıcı adı/şifre sorulur. */}
        {isEdit && kullanici && onCogalt && (
          <Button type="button" variant="outline" disabled={loading}
            onClick={() => onCogalt(kullanici)}
            className="mr-auto border-indigo-300 text-indigo-700 hover:bg-indigo-50"
            title="Bu kullanıcının tüm yetkileriyle yeni bir kullanıcı aç">
            <Copy size={16} className="mr-1" /> Kullanıcıyı Çoğalt
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>
          <X size={16} className="mr-1" /> İptal
        </Button>
        <Button type="submit" className="bg-[#F97316] hover:bg-[#ea580c] text-white" disabled={loading}>
          <Save size={16} className="mr-1" /> {loading ? "Kaydediliyor..." : "Kaydet"}
        </Button>
      </div>
    </form>
  );
}

// Fragment import
import { Fragment } from "react";
import KayitGecmisi from "@/components/shared/kayit-gecmisi";
import { aktifIsMi } from "@/lib/utils/santiye-filtre";
import { ALT_SERIT_DOLGU_KAPAT } from "@/lib/utils/form-alt-serit";
