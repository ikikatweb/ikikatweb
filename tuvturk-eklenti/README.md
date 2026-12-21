# TÜVTÜRK Randevu Doldurucu (Chrome eklentisi)

Ana ekrandaki **Randevu Al** düğmesi TÜVTÜRK randevu sayfasını açarken plaka, ruhsat seri/no ve
(biliniyorsa) şehri de yanında taşır. Bu eklenti kuruluysa o alanlar ekranda **kendiliğinden
dolar**; kurulu değilse sayfa normal açılır, bilgiler panoya kopyalanır ve elle yapıştırılır.
Yani eklentinin kurulu olmadığı bilgisayarda iş durmaz, sadece bir yapıştırma fazla olur.

## Neden eklenti gerekiyor?

Bir web sayfası başka bir sitenin sayfasına yazamaz — tarayıcının temel güvenlik kuralı
(same-origin policy). TÜVTÜRK de adres satırından ön doldurma kabul etmiyor; denendi:

- `reservation.tuvturk.com.tr/WEB.UI/Index.aspx?txtPlate=...` → alanlar boş geldi
- `www.tuvturk.com.tr/?plakaNo=...&seriNo=...&şehir=...` (sitenin kendi form adları) → yine boş

Geriye tek yol kalıyor: kullanıcının **kendi tarayıcısında** çalışan küçük bir eklenti.

## Ne yapar, ne yapmaz

Yapar: plaka, ruhsat seri/no, şehir alanlarını doldurur ve imleci güvenlik kodu kutusuna bırakır.

**Yapmaz:** formu göndermez, güvenlik kodunu çözmez, randevuyu onaylamaz. Bu adımlar sizde —
güvenlik kodu zaten işlemin bir program tarafından yapılmasını engellemek için konmuş, eklenti
onu aşmaya çalışmaz.

Şehirden emin olunamazsa (yazım tutmuyorsa) şehir kutusuna **dokunmaz**: yanlış il seçilmiş bir
randevu, boş bırakılmış bir kutudan daha kötüdür.

## Randevu alındıktan sonra (v1.1.0)

Randevu onaylanınca TÜVTÜRK "Randevunuz Başarıyla Alınmıştır" ekranını gösterir. Eklenti o
ekrandan plakayı, randevu tarihini ve saati okur, sağ alta bir kutu koyar:

> **İkikat — randevu okundu**
> 60AAG665 — 12.12.2026 11:15 (Turhal)
> **[İkikat'a Yaz]**

Bağlantı Sigorta & Muayene sayfasını açar, panel *"60 AAG 665 — 12.12.2026 11:15, kaydedeyim
mi?"* diye sorar. **Onaylamadan hiçbir şey yazılmaz.** Plaka tek bir araçla eşleşmezse ya da
tarih beklenen biçimde değilse panel kaydetmez, nedenini söyler.

Ölçülmüş iki ayrıntı (30.11.2026, gerçek bir randevu ekranında):

- Onay kartı **iframe'in içinde**; üst sayfada o metin yok. Eklenti bu yüzden her çerçevede
  çalışıyor (`all_frames: true`).
- **İframe sayfadan uzun:** iframe 1200 px, tarayıcı penceresi 768 px. `position: fixed`
  iframe'in kendi görüntü alanına göre konumlandığı için sağ alt köşeye konan kutu sayfanın
  ~1380 px aşağısına düşüyor ve kullanıcı hiç göremiyor (v1.1.2'de böyleydi). Kutular artık
  sabit köşeye değil, **akışın içine** konuyor: randevu kutusu onay başlığının altına,
  doldurma notu güvenlik kodu kutusunun yanına.
- Onay ekranını bekleyen gözlemcinin **süre sınırı yok**: randevu almak dakikalar sürüyor,
  süreli bir gözlemci onay gelmeden çoktan durmuş oluyordu.
- "İstasyon Ve Saat" yazısı sayfanın üstündeki **adım çubuğunda** da geçiyor ve oradaki değer
  `4 Turhal 11:15` gibi adım numarasıyla başlıyor; baştaki numara atılıyor.

Ekrandan okuma tutmazsa kutu **sessiz kalmaz**: ne okuyabildiğini yazar, ekran metnini
kopyalatır ve tarihi elle girmenizi söyler.

## Veri nereye gidiyor?

Hiçbir yere. Plaka ve ruhsat seri/no adresin `#` kısmında taşınır — bu kısım sunucuya
**gönderilmez**, yalnız tarayıcıda kalır. Eklenti bilgiyi oturum belleğinde tutar (tarayıcı
kapanınca silinir), 10 dakika sonra kullanmaz ve sayfa açılır açılmaz adres çubuğundan temizler
ki geçmişe/yer imine düşmesin. Eklentinin internet erişimi yok.

## Panel kurulu olup olmadığını söylüyor (v1.2.0)

Eklenti artık panel adreslerinde de çalışan küçük bir betik taşıyor (`panel-imza.js`). Tek işi
`<html>` etiketine sürümünü yazmak:

```html
<html data-ikikat-eklenti="1.2.0">
```

Tarayıcı bir sayfaya kurulu eklentilerin listesini vermez; eklentinin kendini bildirmesi tek
yoldur. Panel bu damgayı okuyup iki yerde konuşuyor:

- **Sigorta & Muayene sayfasının üstünde sarı şerit** — damga yoksa ya da sürüm eskiyse çıkar,
  içinde "Nasıl kurulur?" düğmesi ve **zip indirme** bağlantısı var. Güncelse hiç çizilmez.
- **"Randevu Al" tıklanınca** — eklenti yoksa pano bildirimi "bu bilgisayarda doldurucu eklenti
  yok, elle yapıştırın" diye ekliyor. Eskiden sessizce normal sayfa açılıyordu ve kullanıcı
  alanların niye dolmadığını bilmiyordu (21.12.2026'da soruldu).

**1.2.0'dan eski sürümler damga bırakmaz**, bu yüzden panelde "kurulu değil" görünürler. Çaresi
aynı: klasörü yenileyip `chrome://extensions` sayfasında ↻ yapmak.

Zip paneldeki bağlantıdan iniyor; dosya `public/tuvturk-eklenti.zip`. **Eklentide değişiklik
yaptıysan zip'i yenilemeyi unutma**, yoksa panel eski dosyayı dağıtır:

```powershell
Compress-Archive -Path C:\ikikatweb\tuvturk-eklenti\* -DestinationPath C:\ikikatweb\public\tuvturk-eklenti.zip -Force
```

## Kurulum — her bilgisayarda bir kez

0. En kolay yol: panelde **Araçlar → Sigorta & Muayene** sayfasını açın, üstteki sarı şeritte
   **Nasıl kurulur?** → **Eklentiyi indir (zip)**. Şerit çıkmıyorsa eklenti zaten güncel.
1. Klasörü bilgisayarda **kalıcı bir yere** koyun, örneğin `C:\ikikat-eklenti`.
   (Bu bilgisayarda `C:\ikikatweb\tuvturk-eklenti` kullanılıyor.) Chrome eklentiyi her açılışta
   bu klasörden okur; **klasörü sonradan silmeyin, taşımayın, adını değiştirmeyin** — yoksa
   eklenti kaybolur.
2. Chrome'da adres çubuğuna `chrome://extensions` yazın.
3. Sağ üstteki **Geliştirici modu**nu açın.
4. **Paketlenmemiş öğe yükle** → 1. adımdaki klasörü seçin.
5. Deneyin: panelden bir aracın **Randevu Al** düğmesine basın. Alanlar dolu gelmeli ve sağ altta
   `İkikat v1.1.3: 60 AAG 665 · ED 329821 dolduruldu` gibi kısa bir not çıkmalı.

Chrome, geliştirici modunda yüklenen eklentiler için her açılışta bir uyarı gösterebilir
("Geliştirici modunda çalışan eklentileri devre dışı bırakın"). Pencereyi **X ile kapatın**;
"Devre dışı bırak" derseniz eklenti durur.

## Başka bilgisayara taşıma

Eklentinin kurulu olduğu bilgisayarda klasörü paketleyin:

```powershell
Compress-Archive -Path C:\ikikatweb\tuvturk-eklenti\* -DestinationPath C:\ikikat-eklenti.zip -Force
```

`C:\ikikat-eklenti.zip`'i diğer bilgisayara kopyalayın, `C:\ikikat-eklenti` klasörüne çıkarın,
yukarıdaki kurulumu uygulayın. Bu dosya (README) klasörün içinde olduğu için adımlar eklentiyle
birlikte gider.

## Güncelleme

Eklenti kendi kendini güncellemez — Web Store'da olmadığı için her bilgisayarda elle yapılır:

1. Yeni klasörü/zip'i o bilgisayara kopyalayın (eskisinin üzerine).
2. `chrome://extensions` → eklentinin üzerindeki **yenile (↻)** simgesine basın.

**Hangi sürümün yüklü olduğunu sağ alttaki nottan görürsünüz.** Notta yazan sürüm
`manifest.json` içindeki sürümden eskiyse o bilgisayar güncellenmemiş demektir. Elle kurulumun
tek gerçek riski budur: eski kopya hata vermez, sessizce eski davranır.

## Çalışmazsa

| Belirti | Sebep / yapılacak |
| --- | --- |
| Sağ altta not hiç çıkmıyor, alanlar boş | Eklenti kurulu değil ya da kapatılmış → `chrome://extensions` |
| Panelde sarı şerit duruyor ama eklenti kurulu | Sürüm 1.2.0'dan eski (damga yok) → yeni zip'i üzerine çıkarıp `chrome://extensions` → ↻ |
| Not çıkıyor ama alanlar boş | TÜVTÜRK alan adlarını değiştirmiş olabilir → haber verin, `doldur.js` içindeki seçiciler (`#txtPlate`, `#txtSerial`, `#ddlCity`) güncellenir |
| Plaka/seri dolu, şehir boş | Aracın şantiyesinin ili TÜVTÜRK listesindeki yazımla tutmadı. Eklenti bilerek dokunmuyor; şehri elle seçin |
| Plaka/seri hiç yok, sadece sayfa açıldı | Araç kartında **Ruhsat Seri / No** boş olabilir (06 FF 3260 ve 34-00-2556'da öyle) → Araçlar → Belgeler sekmesinden girin |
| Kırmızı kutu: "plaka kutusuna sığmadı" | TÜVTÜRK'ün plaka kutusu en çok 8 karakter alıyor. İş makinesi tescil numaraları (34-00-24-2834 gibi) sığmıyor; kırpılmış plakayla randevu alınmasın diye eklenti o alanı hiç doldurmuyor |
| Fare plakanın üzerine gelince plaka siliniyordu | v1.1.1'de düzeltildi. Plaka kutusunda maske var, kendi belleğini ayrı tutuyor; artık `setvalue` olayıyla o bellek de güncelleniyor |

## Sınırlar

- iPhone/iPad Safari'de eklenti kurulamıyor; telefonda pano kopyası ile devam edilir.
- Güvenlik kodu, tarih seçimi ve **Gönder** adımları kullanıcıda.
- **Neden otomatik kurulmuyor:** Google'ın belgesine göre, Active Directory domain'ine bağlı
  olmayan Windows'ta zorunlu kurulum politikası (`ExtensionInstallForcelist`) yalnız Chrome Web
  Store'daki eklentilerle sınırlı. Bu bilgisayarlar domain'de değil (`WORKGROUP`), dolayısıyla
  kendi dosyamızdan sessiz dağıtım yolu kapalı. Gerçekten otomatik istenirse iki yol var:
  Web Store'a listelenmemiş (unlisted) olarak koymak (tek seferlik 5 USD, sonrası Chrome
  eşitlemesiyle kendiliğinden) ya da Chrome Enterprise Core'a kaydolmak (ücretsiz, domain
  gerekmez, her makinede bir registry adımı).
