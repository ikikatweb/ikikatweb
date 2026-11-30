# TÜVTÜRK Randevu Doldurucu (Chrome eklentisi)

Ana ekrandaki **Randevu Al** düğmesi TÜVTÜRK randevu sayfasını açarken plaka, ruhsat seri/no ve
(biliniyorsa) şehri de yanında taşır. Bu eklenti kuruluysa o alanlar ekranda **kendiliğinden
dolar**; kurulu değilse sayfa normal açılır, bilgiler panoya kopyalanır ve elle yapıştırılır.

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

## Veri nereye gidiyor?

Hiçbir yere. Plaka ve ruhsat seri/no adresin `#` kısmında taşınır — bu kısım sunucuya
**gönderilmez**, yalnız tarayıcıda kalır. Eklenti bilgiyi oturum belleğinde tutar (tarayıcı
kapanınca silinir), 10 dakika sonra kullanmaz ve sayfa açılır açılmaz adres çubuğundan temizler
ki geçmişe/yer imine düşmesin. Eklentinin internet erişimi yok.

## Kurulum (bir kez, her bilgisayarda)

1. Chrome'da adres çubuğuna `chrome://extensions` yazın.
2. Sağ üstteki **Geliştirici modu**nu açın.
3. **Paketlenmemiş öğe yükle** → bu klasörü (`tuvturk-eklenti`) seçin.
4. Bitti. Panelden "Randevu Al" düğmesine bastığınızda alanlar dolu gelir; sağ altta kısa bir
   bilgi notu belirir.

Güncelleme gerekirse aynı sayfadaki yenile simgesine basmanız yeter.

## Sınırlar

- iPhone/iPad Safari'de eklenti kurulamıyor; telefonda pano kopyası ile devam edilir.
- TÜVTÜRK alan adlarını değiştirirse doldurma sessizce çalışmaz hâle gelir. Böyle bir durumda
  `doldur.js` içindeki seçicileri (`#txtPlate`, `#txtSerial`, `#ddlCity`) güncellemek gerekir.
