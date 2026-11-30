# Smart Trip Planner

## Projenin amacı ve güncel durum

Smart Trip Planner, seçilen şehir için canlı kaynaklardan gezilecek yerleri bulur. Kullanıcı duraklarını kendi seçebilir veya ilgi alanlarına ve mevcut hava tahminine göre günlük plan hazırlatabilir. Kullanıcı durakları düzenleyebilir, bütçesini ve notlarını tutabilir, geziyi tarayıcıya kaydedebilir.

**Durum:** Şehir araması, hava tahmini ve yer araması Node.js sunucusu üzerinden çalışıyor. Gezi kayıtları aynı tarayıcıda tutuluyor. Render dağıtım yapılandırması hazır. Yayın daha sonra yapılacak. Ders yönergesi gereği geliştirme ve teslim materyallerinin yazarlığı öğrenciye aittir. Hocanın onayıyla geliştirmeyi Mustafa üstleniyor. Ekip listesi ve gerçekleşen sunum görevleri canlı sunumda belirtilebilir.

## Yerelde çalıştır

Node.js 22.9 veya üzeri, 25'ten düşük bir sürümle proje klasöründe `.env` dosyasını oluştur:

```sh
cp -n .env.example .env
```

`.env` içinde `OPENWEATHER_API_KEY` ve `GEOAPIFY_API_KEY` değerlerini doldur.

Sunucuyu başlat:

```sh
npm ci
npm start
```

1. [Yerel uygulamayı](http://127.0.0.1:3000/) aç.
2. Şehrin adını yazmaya başla ve çıkan önerilerden birini seç. **Travel dates** takviminde önce gidiş, sonra dönüş tarihini seç. Bugün ve ileri tarihler seçilebilir. Seçimden sonra formdaki **Departure date** ve **Return date** alanlarını ayrı ayrı düzenleyebilirsin. Kişi sayısını gir ve **Continue** düğmesine bas.
3. **Preferences** ekranında planlama yöntemini seç. İlgi alanları ve seyahat bütçesi isteğe bağlıdır. **Plan automatically** ve **Generate itinerary** ile günlük planı doğrudan açabilirsin. **Plan it myself** seçeneğinde **Explore places** ile devam et.
4. **Explore** bölümünde üç öneriyle başla. Oklarla sonraki önerilere geçebilir, kategori seçebilir veya ad yazarak arayabilirsin. Artıyla bir yeri **Places to visit** listesine ekle. Alt şeritte seçilen yer sayısını görür ve **View list** ile doğrudan listeyi açarsın.
5. **Plan my trip** seçilen yerleri mevcut hava tahminine göre günlere dağıtır. Hazırlık tamamlandığında aynı açılır pencerede **Itinerary** görünür. Durakların gününü ve sırasını burada düzenleyebilir, yer ekleyebilir ve durak bazlı not yazabilirsin.
6. Oluşturduğun geziler ve sonradan yaptığın değişiklikler bu tarayıcıya otomatik kaydolur. Üst menüde **Trip history** bölümünden eski gezilerini açabilirsin.

- Gezi bölümlerine ekranın sol ortasındaki sabit ikonlardan ulaşırsın. İkonun üzerine gelince veya klavyeyle odaklanınca bölüm adı görünür. **View day on map** seçili günü haritada açar.
- Bölüm başlıklarından içeriği açıp kapatabilirsin. **View list** ve **Places to visit** ikonu aynı açılır pencereyi açar. Son eklenen yer en üstte görünür. Pencereden yer çıkarabilir veya planlamayı başlatabilirsin.
- **Recommended places** seçili şehrin 12 km çevresindeki en fazla 24 noktayı Check The View’un turistik yer kataloğundaki sıralamayla gösterir. Katalog tüm destinasyonlar için aynıdır. [Check The View geliştirici belgeleri](https://checktheview.com/developers/api)
- **Find a place** yazdıkça listeyi ve haritadaki sonuçları günceller. Bu alanda belirli bir yeri adıyla arayabilirsin.
- Mekân fotoğrafları önce Wikimedia Commons’tan aranır. Uygun fotoğraf bulunamazsa veya görsel yüklenemezse Openverse üzerinden Flickr’da mekân ve şehir adıyla eşleşen, yeniden kullanılabilir bir fotoğraf aranır. İki kaynak da ek API anahtarı olmadan çalışır. Fotoğrafçı ve lisans bilgisine görselin kaynak bağlantısından ulaşılabilir. [Wikimedia Commons](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia) · [Openverse API](https://api.openverse.org/v1/)
- Bir pine tıklayınca adres, varsa açılış saatleri ve **Add to places to visit** görünür. Google Maps’in kendi yer pinleri de doğrudan eklenebilir. Bu yerleri kaydederken **Place ID** saklanır ve ayrıntılar gezi yeniden açıldığında alınır. [Google Places kullanım politikası](https://developers.google.com/maps/documentation/places/web-service/policies)
- **Itinerary** penceresinde durakları sürükleyebilir veya taşıma menüsündeki **Move up**, **Move down** ve **Change day** seçeneklerini kullanabilirsin. Çarpı durağı çıkarır, **Undo** geri alır. Not ikonu durağa ait alanı açar. **Add more places** ile pencere içinde yer arayabilir ve yeni seçimleri plana ekleyebilirsin. **View day on map** seçili günü haritada açar.
- **Trip budget** ve **Trip notes** başlangıçta kapalı gelir. Bütçe ve yeni harcamalar EUR cinsinden girilir. Eski harcamalar kaydedildikleri para birimiyle gösterilir. Haritadan **Back to itinerary** ile günlük plana dönebilirsin.

Bu sürümde **Nature**, **Museums** ve **History and culture** filtreleri ile OpenWeather günlük hava tahmini yer alır. Geoapify’ın açıkça ücretsiz olarak işaretlediği duraklar için sıfır tutar gösterilir.

### Google Maps ile yerel test

1. Uygun bir kişisel Google hesabın varsa yerel prototip için bir [Maps Demo Key](https://developers.google.com/maps/documentation/javascript/demo-key) al. Standart anahtarla çalışıyorsan harita için **Maps JavaScript API**, Google Maps’in kendi pinlerini açmak için ayrıca **Places API (New)** hizmetini etkinleştir ve anahtara bu hizmetler için izin ver. Web sitesi kısıtlamasına yerelde kullandığın adresi, örneğin `http://127.0.0.1:3000/*`, ekle. [Anahtar ayarları](https://developers.google.com/maps/documentation/javascript/get-api-key) · [Yer ayrıntıları](https://developers.google.com/maps/documentation/javascript/place-details)
2. Anahtarı `.env` içinde `GOOGLE_MAPS_BROWSER_KEY` alanına gir ve `npm start` ile sunucuyu yeniden başlat. Yerel test varsayılan olarak `DEMO_MAP_ID` kullanır. Kendi JavaScript harita kimliğin varsa `GOOGLE_MAPS_MAP_ID` alanına ekleyebilirsin.

Maps JavaScript API anahtarı tarayıcıya verilir. OpenWeather ve Geoapify anahtarları sunucu tarafında kullanılır. Google Maps anahtarı eklenmezse veya sağlayıcı yüklenemezse harita OpenStreetMap ile çalışır. Uygulama içindeki çizgi durak sırasını gösterir. Yaya güzergâhı Google Maps’te açılır.

## Render’da yayınla

1. Projeyi Render’ın bağlanabileceği bir Git deposuna gönder. Kaynak kodu GitHub’da tutabilirsin. Uygulamanın yayın adresini Render sağlar.
2. [Render Dashboard](https://dashboard.render.com/) üzerinde **New → Blueprint** ile depoyu bağla. `render.yaml` bir Node.js **Web Service** tanımlar ve Free planını seçer.
3. Render’ın istediği `OPENWEATHER_API_KEY` ve `GEOAPIFY_API_KEY` değerlerini panelde gir ve dağıtımı başlat. [Render ortam değişkenleri](https://render.com/docs/configure-environment-variables)
4. Servis hazır olduğunda Render’ın verdiği `onrender.com` adresini aç. Şehir aramasını ve önerileri iki farklı şehirde doğrula. [Render Web Services](https://render.com/docs/web-services)

Free plan 15 dakika kullanılmadığında servisi uykuya alır. Sonraki ilk ziyaret bu yüzden gecikebilir. [Render Free planı](https://render.com/docs/free)

## Uygulama yapısı

| Alan | Teknoloji |
| --- | --- |
| Arayüz | HTML5, CSS ve JavaScript. Tek sayfalık, mobilde de kullanılabilen web uygulaması. |
| Dış veriler | Sunucu OpenWeather, Check The View ve Geoapify’dan hava tahmini ve mekân verilerini alır. Günlük planı uygulamanın kendi algoritması oluşturur. |
| Depolama | Gezi planları için tarayıcıda `localStorage`. Kullanıcı hesapları gerekmiyor. |
| Yayın | `render.yaml`, arayüzü ve API’yi aynı Render Web Service üzerinden sunacak şekilde yapılandırır. |

Node.js sunucusu OpenWeather ve Geoapify anahtarlarını kullanarak dış servislere istek gönderir. Gezi kayıtları tarayıcıda kalır. Konser ve etkinlik önerileri, canlı bilet fiyatları, otel arama ve rezervasyon bu sürümün kapsamı dışında.

## Kullanıcı akışı

### 1. Geziyi ara

İlk adımda şehir, tarihler ve kişi sayısı seçilir. İlgi alanları ve seyahat bütçesi ikinci adımda isteğe bağlıdır. Günlük öneriler ve Planım, plan oluşturulduğunda açılır.

| Alan | Davranış |
| --- | --- |
| Şehir | Zorunlu. Kullanıcı yazdıkça canlı şehir önerileri açılır. Aynı isimli şehirleri ülke ve varsa bölge bilgisiyle ayır. |
| Gidiş ve dönüş tarihi | Zorunlu. İki tarih de planın içindedir. Aynı gün geçerlidir. Dönüş gidişten önceyse formda uyar. |
| Kişi sayısı | Zorunlu, en az `1` ve tam sayı. |
| Seyahat bütçesi | İsteğe bağlı. Gezi için ayrılan toplam tutar EUR cinsinden girilir. Boş alan ile `0` bütçeyi ayrı işle. |
| İlgi alanları | İsteğe bağlı, çoklu seçim. Kategoriler doğa, müze, tarih ve kültür. Seçim yapılırsa bu kategorilerden herhangi biriyle eşleşen sonuçlar gösterilir. |

**Plan it myself** ile **Explore places** seçilen şehir için yer aramasını açar. **Plan automatically** ile **Generate itinerary** ilgi alanlarına uyan durakları seçer ve düzenlenebilir planı açar. Algoritma yağışlı günlerde kapalı mekânlara, açık günlerde açık hava duraklarına öncelik verir. Yakın durakları aynı güne toplamaya çalışır, düşük bütçede ücretsiz olduğu doğrulanmış yerleri öne çıkarır ve günde en fazla üç durak seçer. Tahmin alınamayan günler mevcut mekân verileriyle planlanır.

### 2. Yerleri keşfet ve seç

- **Explore** kategorilerine veya yer adına göre arama yap. Hava tahmini keşif listesinin sırasını değiştirmez. Yer kartında ad, kategori, varsa adres, açılış bilgisi ve dış bağlantılar bulunur.
- Soldaki bir yerin üzerine gelmek veya adına tıklamak sağdaki haritada pinini vurgular. Pini seçmek listede ilgili yeri gösterir. Harita keşfin açık sayfasındaki sonuçları ve seçilmiş yerleri gösterir.
- Artı ikonu yeri **Places to visit** listesine ekler. Filtre değiştirmek ve sayfalar arasında gezinmek seçimleri korur.

### 3. Günlük planı oluştur ve düzenle

- **Plan my trip**, yağışlı ve kapalı günler için kapalı mekânlara, açık günler için açık hava duraklarına öncelik verir. Hava özeti şehrin yerel saatine göre 09.00–21.00 aralığındaki tahminleri kullanır. Tahmin yoksa duraklar mevcut günlere dağıtılır. Var olan bir plana yer eklediğinde **Plan new places** yeni durakları günlere yerleştirir.
- **Itinerary** içinde bir durağı başka bir gün düğmesine veya seçili gün içinde başka bir durağa sürükleyebilirsin. Taşıma menüsündeki **Change day** takvimi açar. Klavyede `Alt` ve yukarı/aşağı ok tuşları gün içindeki sıralamayı değiştirir.
- Çarpı durağı plandan çıkarır. **Undo** son çıkarılan durağı geri getirir. **All days** görünümünde bir pin seçilirse harita durağın bulunduğu günü açar.
- Şehir veya geçerli seyahat tarihleri değişirse uygulama kaydedilmemiş seçimler için kaydetme seçeneğini açar.
- Gezi ve değişiklikler otomatik olarak `localStorage` içine kaydolur. **Trip history** üzerinden kayıtlar yeniden açılabilir ve silinebilir. Kayıtlar aynı tarayıcı ve site adresinde tutulur.

### 4. Bütçe ve harcamaları izle

- **Trip budget** bölümünde EUR cinsinden bütçe belirleyebilir ve harcamaları elle ekleyebilirsin. Kalan bütçe, girilen harcamalara göre güncellenir.
- Eski kayıtlardaki diğer para birimleri ayrı gösterilir.
- Kaynakta ücretsiz olduğu açıkça belirtilen durakların bilinen maliyeti sıfırdır. Diğer duraklarda **Check venue prices** görünür ve özette fiyatı doğrulanacak durak sayısı gösterilir.

## Canlı veri kaynakları

| Kaynak | Kullanım ve sınırlar |
| --- | --- |
| **Geoapify Address Autocomplete** | Yazılan şehir adının başına göre öneri getirir. Geoapify Places aramasında eşleşme bulunamazsa yakın çevredeki kısmi yer adlarını da arar. [Belgeler](https://apidocs.geoapify.com/docs/geocoding/address-autocomplete/) |
| **OpenWeather Geocoding** | Geoapify şehir önerisi döndürmezse veya erişilemezse girilen şehir adıyla arama yapar. [Belgeler](https://openweathermap.org/api/geocoding-api) |
| **OpenWeather 5 Day / 3 Hour Forecast** | Koordinat ve `units=metric` ile tahmin al. `list[].dt`, hava kodları, yağış olasılığı ve şehrin saat dilimi ofsetinden yerel günlere göre gruplandır. Genel ücretsiz pakette tahmin beş günle sınırlı. Sonraki günler için gezi önerileri devam eder. [Tahmin API](https://openweathermap.org/api/forecast5) · [Ücretsiz paketler](https://openweathermap.org/price) |
| **Check The View** | **Recommended places** sıralı turistik yer kataloğunu sunucuda önbelleğe alır ve seçili şehir koordinatına göre süzer. [Genel katalog](https://checktheview.com/data) |
| **Geoapify Places** | **Find a place** alanında seçili kategorilerde ada göre ara. `limit` ve `offset` ile sayfala. **All** kategorisinde sonuç boş dönerse Forward Geocoding ile yakın çevredeki tam ad eşleşmelerini dene. Geoapify’daki `no_fee.no` kaydı yerin ücretsiz olduğunu belirtir. [Places](https://apidocs.geoapify.com/docs/places/) · [Forward Geocoding](https://apidocs.geoapify.com/docs/geocoding/forward-geocoding) |
| **Google Maps bağlantısı** | Harita ikonu, kaynakta koordinat varsa o noktaya pin bırakır. Koordinatı bulunmayan kayıtlarda ad ve adresle arama açılır. Google Maps API anahtarı gerekmez. [Maps URLs](https://developers.google.com/maps/documentation/urls/get-started) |

### API anahtarları

OpenWeather ve Geoapify anahtarları yerelde `.env` dosyasında, yayında Render ortam değişkenlerinde tutulur. Ziyaretçiler anahtar girmeden arama yapabilir. [OpenWeather](https://openweathermap.org/price) · [Geoapify](https://myprojects.geoapify.com/)

## Testler

`node --test` komutu şehir ve yer aramasını, turistik yer kataloğunu ve günlük planlamayı test eder. Testlerde dış servis yanıtları örnek verilerle simüle edilir.

### Canlı ortam kontrolü

- [ ] Birbirinden farklı en az iki şehir canlı sonuç döndürüyor. Daha fazla sonuç getirilebiliyor.
- [ ] Tek günlük gezi çalışıyor. Ters tarih, boş şehir ve geçersiz kişi sayısında anlaşılır geri bildirim var.
- [ ] Bütçe ve ilgi alanı boşken gezi önerileri geliyor. İlgi alanı seçildiğinde liste filtreleniyor.
- [ ] Yağışlı günde uygun kapalı yer önerisi öne çıkıyor. Tahmin bulunmayan gün planlanabiliyor.
- [ ] Önerilen plan günlere bölünüyor. Kullanıcı öneriyi tek seferde alabiliyor veya kendi planını kurabiliyor. Planım yalnızca eklenen durakları gösteriyor.
- [ ] Harcama eklendiğinde kalan bütçe güncelleniyor. Ücretsiz ve fiyatı doğrulanacak duraklar ayrı gösteriliyor.
- [ ] Resmî site ve harita bağlantıları açılıyor. Kayıtlı plan sayfa yenilendikten sonra geri açılıyor.
- [ ] Akış Render bağlantısında denenmiş. Gerçek anahtarlar Git’e eklenmemiş.
