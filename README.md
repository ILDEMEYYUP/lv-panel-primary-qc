# lv-panel-primary-qc

## Yapı

- `server/` — backend
- `web/` — frontend
- `ocr-service/` — ikinci okuyucu: PaddleOCR + FastAPI (Python), isteğe bağlı
- `reference/` — referans dokümanlar ve örnek dosyalar

## Kapsam (bu sürüm)

- **Görselden otomatik okuma yalnızca kesici (`circuit_breaker`) ve pano etiketi (`panel_label`) için yapılır.**
  Akım trafosu, gerilim trafosu ve röle/sayaç alan tanımlarını korur; değerleri operatör elle girer.
- Okuma bir görsel dil modeliyle (Gemini) yapılır. **İkinci okuyucu olarak OCR (PaddleOCR) isteğe bağlı
  açılabilir:** görsel modelin okuduğunu bağımsız olarak doğrular, skoru yükseltir ya da çelişkide düşürür; görsel
  model okuyamadığında öneri verir. Kapalıyken uygulama yalnızca görsel modelle çalışır (bkz. "İkinci okuyucu").
- Okunan her değer operatör onayından geçer; düşük skorlu değer kendiliğinden kaydedilmez.

## Server

Node.js (>= 22.9) + Express 5 + MSSQL (TypeORM, code first). Alan okuma: Gemini REST API (bkz. "Görselden alan okuma").

```bash
# Proje kökünde .env (MSSQL_SA_PASSWORD) ve server/.env oluşturun — bkz. "Ortam değişkenleri"
docker compose up -d   # proje kökünde: MSSQL servisi
cd server
npm install
npm run db:setup       # veritabanını oluşturur + migration'ları uygular
npm run db:seed        # opsiyonel: demo sipariş 7024000001'i (16 pano, 31 cihaz) yazar; tekrar çalıştırılabilir
npm run db:seed -- <ad> # src/db/seeds/<ad>.js — kurum içi gerçek siparişler git'e girmez (.gitignore)
npm run dev            # http://localhost:3000
npm test               # MSSQL gerekir; geçici lv_panel_qc_test veritabanı kullanır
```

### Ortam değişkenleri

`.env` dosyaları git'e girmez. İki ayrı dosya vardır ve şifreler aynı olmalıdır:

**`.env`** (proje kökü — docker compose okur)

| Değişken | Zorunlu | Açıklama |
|---|---|---|
| `MSSQL_SA_PASSWORD` | ✔ | SA şifresi (en az 8 karakter; büyük/küçük harf, rakam, sembolden en az üçü). Yalnızca volume ilk oluşturulurken uygulanır. |

**`server/.env`** (Node sunucusu okur)

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `DB_PASSWORD` | — (zorunlu) | `MSSQL_SA_PASSWORD` ile aynı |
| `DB_HOST` / `DB_PORT` | `localhost` / `1433` | |
| `DB_USER` / `DB_NAME` | `sa` / `lv_panel_qc` | |
| `DB_TRUST_SERVER_CERT` | `true` | Docker'daki self-signed sertifika için; production'da `false` |
| `DB_LOGGING` | `false` | SQL sorgularını konsola yazar |
| `PORT` | `3000` | |
| `UPLOAD_DIR` | `uploads` | Görsellerin yazıldığı klasör (`server/`'a göre) |
| `MAX_UPLOAD_MB` | `15` | |
| `QUALITY_MAX_INPUT_PIXELS` | `50000000` | |
| `QUALITY_MIN_SHORT_SIDE_PX` | `600` | |
| `QUALITY_MIN_BRIGHTNESS` / `QUALITY_MAX_BRIGHTNESS` | `50` / `230` | |
| `QUALITY_MIN_SHARPNESS` | `25` | |
| `QUALITY_LOW_BRIGHTNESS` / `QUALITY_HIGH_BRIGHTNESS` | `70` / `210` | Kabul edilen ama skordan puan düşüren parlaklık sınırları |
| `QUALITY_LOW_SHARPNESS` | `50` | Kabul edilen ama skordan puan düşüren netlik sınırı |
| `WEBP_QUALITY` / `WEBP_MAX_SIDE_PX` | `80` / `2560` | |
| `GEMINI_API_KEY` | — | Yoksa okuma yapılmaz; yükleme yine başarılıdır, alanlar elle girilir |
| `GEMINI_MODEL` | — | Ör. Gemini'nin görsel destekleyen bir modeli; yoksa okuma yapılmaz |
| `GEMINI_BASE_URL` | `https://generativelanguage.googleapis.com/v1beta` | Testler sahte sunucuya yönlendirir |
| `GEMINI_TIMEOUT_MS` | `120000` | Ölçülen başarılı okumalar 19–122 sn sürdü. 503 ve zaman aşımında bir kez yeniden denenir |
| `GEMINI_MAX_SIDE_PX` | `2048` | Modele giden görselin uzun kenarı (saha fotoğrafları küçültülmez) |
| `OCR_URL` | — | İkinci okuyucunun adresi, ör. `http://localhost:8001`. Yoksa OCR yapılmaz |
| `OCR_TIMEOUT_MS` | `60000` | |

Varsayılanlar `server/src/config.js` içindedir; `.env`'e yalnızca değiştirmek istediklerinizi yazın.

### Veritabanı (code first)

Şema `src/db/entities/` altındaki entity'lerden üretilir; veritabanında elle tablo değiştirilmez.

| Tablo | İçerik |
|---|---|
| `orders` | Sipariş numaraları (benzersiz), müşteri, pano tipi, kontrol eden |
| `panels` | Siparişe bağlı panolar (sipariş + pano no benzersiz), rapor sırası, boş pano işareti, etiket bilgileri (LOT, pano sıra, tipik) |
| `devices` | Onaylanmış cihazlar; aynı cihazın fotoğrafları `mergeKey` (ID No / seri no) ile tek kayıtta birleşir; tür + `mergeKey` benzersiz |
| `device_fields` | Cihazın onaylanmış alan değerleri ve her değerin geldiği görsel (cihaz + key benzersiz) |
| `images` | Yüklenen görseller: sipariş/pano/cihaz, yüz, dosya, orijinal dosya bilgisi ve yolu, sha256, kalite metrikleri |
| `image_fields` | Görselden okunan alanlar (key / value / confidence / score / not) ve operatör onayı (durum, düzeltilen değer, kim, ne zaman). `confidence` modelin ham 0–1 değeridir, `ocrValue` OCR'nin o alan için okuduğu (denetim için); ikisi de API'den dönmez |

Şema değişikliği akışı (EF Core'daki `Add-Migration` / `Update-Database` karşılığı):

```bash
# 1. src/db/entities/ altında entity'yi değiştir
npm run migration:generate -- src/db/migrations/AciklayiciIsim   # SQL'i TypeORM üretir
npm run migration:run       # uygula
npm run migration:show      # durum
npm run migration:revert    # son migration'ı geri al
```

### Endpoint'ler

| Metot | Yol | Açıklama |
|---|---|---|
| GET | `/api/health` | Sağlık kontrolü (veritabanı dahil) |
| GET | `/api/device-types` | Cihaz türleri ve okunacak alanlar |
| POST | `/api/images` | Görsel yükleme (multipart/form-data). Sipariş ve pano kayıtlı olmalı (aşağıya bakın) |
| GET | `/api/images/:id` | Yüklenen görselin kaydı; yoksa `404 IMAGE_NOT_FOUND` |
| GET | `/api/images/:id/file` | Görselin kendisi; kaydı olup dosyası diskte yoksa `404 IMAGE_FILE_NOT_FOUND` (JSON) |
| GET | `/api/images/pending?limit=` | Onay bekleyen görseller (`uploaded`/`extracted`), tüm siparişler, en yeni üstte (varsayılan 100, en fazla 500) |
| GET | `/api/images/pending/count` | Onay bekleyen görsel sayısı |
| GET | `/api/orders?q=` | Siparişler; `q` sipariş no / müşteride arar. Pano, cihaz, bekleyen sayıları ve durum ile |
| POST | `/api/orders` | Yeni sipariş: `{ orderNo, customer, cubicleType, controlledBy? }`. `201`; kayıtlıysa `409 ORDER_EXISTS` |
| GET | `/api/orders/:orderNo` | Tek sipariş (aynı alanlar) |
| GET | `/api/orders/:orderNo/panels` | Siparişin panoları, PL sırasıyla; sayımlar ve durum ile |
| POST | `/api/orders/:orderNo/panels` | Pano ekleme: `{ panelNo }`, rapor sırasının sonuna. `201`; siparişte varsa `409 PANEL_EXISTS` |
| GET | `/api/orders/:orderNo/panels/:panelNo` | Tek pano ve sipariş başlık bilgisi |
| GET | `/api/orders/:orderNo/panels/:panelNo/images` | Panonun görselleri, alanlarıyla, en yeni üstte |
| GET | `/api/orders/:orderNo/panels/:panelNo/devices` | Panonun cihazları (tag / designation / yellowLabel + alanlar, `missingFields`, `complete`) |
| GET | `/api/orders/:orderNo/report?format=json\|pdf` | Siparişin primer listesi (PL): `json` (varsayılan) rapor modeli, `pdf` dosya (aşağıya bakın) |
| GET | `/api/devices?q=&type=&orderNo=&panelNo=&limit=` | Cihaz arama (aşağıya bakın) |
| GET | `/api/devices/:id` | Tek cihaz, pano ve sipariş no ile |
| POST | `/api/devices/commit` | Operatör onayı: görselin değerlerini cihaz kaydına yazar (aşağıya bakın) |

### Sipariş ve pano kaydı

Sipariş ve pano yalnızca açıkça oluşturulur: `POST /api/orders`, `POST /api/orders/:orderNo/panels` ya da
`npm run db:seed`. **Yükleme kayıt açmaz**; yanlış yazılmış bir numara sessizce yeni sipariş oluşturmasın diye:

- Sipariş no `7024` + 6 rakam olmalı, değilse `400 INVALID_ORDER_NO` (`field: "orderNo"`).
- Kayıtlı olmayan sipariş `404 ORDER_NOT_FOUND`, siparişte olmayan pano `404 PANEL_NOT_FOUND`. Cevapta `orderNo` /
  `panelNo` döner; arayüz "Sipariş 7024064492 kayıtlı değil" diye gösterir. Dosya diske yazılmaz.
- Siparişte müşteri ve pano tipi (rapor başlığı) zorunlu, kontrol eden opsiyonel. Eksik alan `400 FIELD_REQUIRED`,
  uzun değer `400 FIELD_TOO_LONG`; ikisinde de cevapta `field` vardır.

### Cihaz arama (`GET /api/devices`)

Brifing §4.5: kayıtlı cihazlara sipariş, pano, cihaz türü ve seri numarasıyla erişim.

- `q` — seri no / ID No (birleştirme anahtarı) ya da tanımda (BC01, MCB01) **parça** olarak aranır; büyük/küçük harf
  fark etmez, `%`, `_`, `[` joker değil harf olarak (siparişlerdeki aramayla aynı kural).
- `type` — tek cihaz türü (`circuit_breaker`, `current_transformer`, `voltage_transformer`, `relay`); pano etiketi
  cihaz değildir, `400 INVALID_DEVICE_TYPE`.
- `orderNo`, `panelNo` — tam eşleşme; ikisi ayrı ayrı da verilebilir (`panelNo` tek başına tüm siparişlerde arar).
- `limit` — varsayılan 50, en fazla 200 (`400 INVALID_LIMIT`).

Cevap `{ items, hasMore }`; her cihaz kaydı (`missingFields`, `complete` dahil) `orderNo` ve `panelNo` ile döner. Sıra:
en yeni sipariş önce, sonra PL'deki pano sırası. Sonuç sayısından bağımsız iki sorgu.

### Onay ve cihaz kaydı (`POST /api/devices/commit`)

```json
{ "imageId": "…", "deviceType": "circuit_breaker", "confirmMove": false,
  "resolveConflicts": { "ratedCurrent": "incoming" },
  "fields": { "yellowLabel": "-QA1 -LBB01", "tag": "QA1", "designation": "LBB01", "idNo": "OE/260603600069",
              "ratedCurrent": "5000A", "productCode": "3WA1350-5FE61-1AA4", "productOptions": "Z B40 D80 F40 R30" } }
```

Tek transaction içinde:

1. Birleştirme anahtarı türün tanımından okunur (kesicide `idNo`, diğerlerinde `serialNumber`). Boşsa
   `400 MERGE_KEY_REQUIRED`, formatı tutmazsa `400 INVALID_MERGE_KEY`; ikisinde de cevapta `field` vardır.
   ID No `OE/` + 12 rakam olmalı ve büyük harfe çevrilir.
2. Cihaz `(deviceType, mergeKey)` ile aranır. Başka panodaysa `409 DEVICE_EXISTS_IN_ANOTHER_PANEL` ve
   `existingDevice: { id, panelId, panelNo, orderNo }` döner; hiçbir şey yazılmaz. Operatör "taşı" derse aynı
   istek `confirmMove: true` ile tekrar gelir ve taşıma loglanır. Yoksa yeni cihaz açılır.
3. `tag` / `designation` / `yellowLabel` cihazın kolonlarına, diğerleri `device_fields`'e yazılır. Her değer için:
   kayıtta yoksa yazılır (`filled`), aynıysa dokunulmaz, farklıysa **yazılmaz** ve `conflicts`'te döner
   (`{ key, existing, incoming }`). Çelişki hata değil bilgidir: istek yine `200` döner. Boş değer bir şey silmez.
   Çelişki kararı alan başına `resolveConflicts` ile verilir: `existing` (varsayılan) kayıtlıyı tutar, `incoming`
   gelen değeri yazar (`overwritten`, değerin kaynağı bu görsel olur, üzerine yazma loglanır).
4. Görselin her alanına operatör kararı yazılır: okunanı aynen onayladıysa `approved`, değiştirdiyse `corrected`,
   ayrıca `reviewedValue`, `reviewedBy`, `reviewedAt`. Görsel cihaza bağlanır ve `status = reviewed` olur.

**Birlikte onay (`imageIds`).** Aynı cihazın birlikte yüklenen fotoğrafları (ön, arka, yan yüz) tek istekte onaylanır:
`imageId` yerine `imageIds: [...]` (en çok 20) ve isteğe bağlı `sources: { alan: imageId }` — her değerin geldiği
fotoğraf, `device_fields.sourceImageId`'ye yazılır; kaynağı söylenmeyen değer ilk fotoğrafa yazılır. Tek transaction'da
tek cihaz yazılır, her fotoğrafa operatör kararı kaydedilir ve hepsi `reviewed` olur. Fotoğraflar aynı türde
(`400 DEVICE_TYPE_MISMATCH`) ve aynı panoda (`400 IMAGES_IN_DIFFERENT_PANELS`) olmalı; biri onaylanmışsa
`409 IMAGE_ALREADY_REVIEWED`. Hatalı liste `400 INVALID_IMAGE_IDS`, grupta olmayan kaynak `400 INVALID_SOURCE`
(`field` ile). Başka panodaki cihaz (`409`, `confirmMove`) ve "Yeniyi yaz" (`resolveConflicts`) tek fotoğraftaki gibidir.

**Mevcut cihaza ekleme.** ID No'su görünmeyen bir kare (ör. yalnızca sarı etiketli ön yüz) cihazını bulamaz. İstek
`deviceId` ile gelirse cihaz `mergeKey` ile aranmaz, o cihaz kullanılır; birleştirme ve çelişki kuralları aynıdır.
Cihaz aynı türde (`400 DEVICE_TYPE_MISMATCH`) ve görselin panosunda (`400 DEVICE_NOT_IN_PANEL`) olmalı; yoksa
`404 DEVICE_NOT_FOUND`. Karede ID No da girilmişse cihazınkiyle aynı olmalı (`400 MERGE_KEY_MISMATCH`, `field` ve
`deviceMergeKey` ile).

**Eksik cihaz.** Tek zorunlu alan birleştirme anahtarıdır; cihaz eksik alanlarla açılır ve sonraki fotoğraflar boş
alanları doldurur. Tür tanımında `reportRequired` işaretli alanlar (kesicide ID No, MLFB, In, tag ve tanım) boşsa
cihaz kaydı `complete: false` ve `missingFields` ile döner; işaretli alanı olmayan türde `complete: null`. PL sarı
etiketin kendisini değil, ondan türeyen tag ve tanımı basar: sarı etiket zorunlu değildir, tag ve tanım elle girilmiş
olsa da cihaz tamamdır. Opsiyonlar zorunlu değil. Bu kaydı engellemez: çalışma alanında rozet ve filtre, pano
listesinde `incompleteDeviceCount` ve durum, rapor üretiminde uyarı içindir.

**Pano ve sipariş durumu** cihazlardan türer: bekleyen fotoğrafı olmayan ve tüm cihazları tamam olan pano
`completed`'dır; tek bir eksik cihaz panoyu (ve siparişi) `in_progress`'te tutar.

Cevap: `{ device, created, moved, filled, overwritten, conflicts }`. Aynı görsel ikinci kez onaylanamaz
(`409 IMAGE_ALREADY_REVIEWED`); tek istisna, çelişki görüldükten sonra aynı isteğin en az bir alanı `incoming` olarak
tekrar gönderilmesidir ("Yeniyi yaz"). Bu yalnızca görselin bağlı olduğu cihaz için geçerlidir.
"Atla" için uç yoktur: arayüz sonraki fotoğrafa geçer, görsel kuyrukta kalır. Aynı cihaz için eşzamanlı iki onay
`UPDLOCK, HOLDLOCK` ile sıraya girer ve tek kayıt oluşur.

**Kimlik doğrulama bu sürümde yok.** Serbest metin isim izlenebilirlik sağlamadığı için arayüzde "Kontrol eden"
alanı yoktur ve `reviewedBy` gönderilmez; sunucu `null` saklar. Alan isteğe bağlı olarak kabul edilir (metin, en çok
100 karakter; değilse `400 INVALID_REVIEWER`): oturum eklendiğinde kullanıcı buradan yazılacak.

Adresleme: doğal anahtarı olan kaynak numarasıyla (sipariş, sipariş içindeki pano), olmayan id ile
(görsel, cihaz). Liste uçlarındaki sayımlar tek sorguda alınır; testler sorgu sayısını doğrular.

`POST /api/images` alanları:

- `image` — tek dosya, JPG/JPEG/PNG (içerik byte imzasıyla doğrulanır), varsayılan en fazla 15 MB / 50 MP
- `deviceType` — `panel_label`, `circuit_breaker`, `current_transformer`, `voltage_transformer`, `relay`
  (alanlar ve birleştirme anahtarı: `GET /api/device-types`, tanım: `src/devices/deviceTypes.js`)
- `orderNo`, `panelNo` — opsiyonel; `panelNo` verilirse `orderNo` zorunlu. Sipariş ve pano önceden kayıtlı olmalı
  (yoksa `404`); yükleme kayıt açmaz.
- `uploadBatch` — opsiyonel UUID; birlikte seçilen fotoğraflarda aynıdır (değilse `400 INVALID_UPLOAD_BATCH`). Her
  yüklemeden sonra grup yeniden değerlendirilir (`src/services/batchInference.js`): grupta tam bir farklı geçerli
  ID No okunduysa, ID No'su olmayan (veya yarım okunmuş) fotoğraflara öneri olarak yazılır — skor 30, not
  "Toplu yüklemeden çıkarıldı — doğrula", alanda `inferred: true`. Otomatik kaydedilmez, onay bekler. Birden fazla
  farklı ID No varsa tahmin yapılmaz, önceki öneriler geri alınır; hiç yoksa bir şey yapılmaz.

```bash
curl -F "image=@kesici.jpg" -F deviceType=circuit_breaker -F orderNo=7024068125 -F panelNo=10 \
  http://localhost:3000/api/images
```

Cevap görselin kaydıdır, ek olarak okumanın sonucu: `extraction: { status }` — `extracted`, `not_supported`
(bu tür okunmuyor) ya da `failed` (+ `error: { code, message }`). Her alan `value`, `score` (0–100) ve `note` taşır.
Pano etiketi görsellerinde `labelMismatches` etiketten okunan sipariş/pano no ile seçili olanın farkını verir
(`[{ key, read, selected }]`; diğer türlerde boş dizi).

### Rapor: primer liste (`src/report/`)

Müşteriye giden primer liste (PL), `reference/7024064429_PL.pdf` biçiminde üretilir. PDF ve (sonraki adımda) Excel
aynı modelden beslenir; içerik tek yerde belirlenir, yerleşim de tek yerde tanımlıdır.

| Dosya | Görev |
|---|---|
| `reportModel.js` | `buildReportModel(orderNo)` → `{ header, summary, panels[], missingFields[] }`. Yerleşim içermez. Panolar PL sırasıyla, cihazlar türe göre gruplu ve eklenme sırasıyla; `isEmpty` "cihaz yok" panosu; `missingFields` rapor alanı boş cihazlar (`reportRequired`). Sipariş yoksa `null`. |
| `layout.js` | Değerin PL ızgarasındaki yeri: pano bloğu 8 satır ("No & Rating" 0–3, "MLFB" 4–7), kesici satırları, ID No hücresi (3WA'da yeşil, aşağıya bakın), CT/VT/röle sütunlarında satır başına bir cihaz, sayfa başına 7 blok, sayfa sonu boş bloklarla doldurulur. Panoda birden fazla kesici ya da bir bloğa sığmayan trafo varsa blok eklenir; blok sayfalar arasında bölünmez. |
| `pdf.js` | pdfmake ile çizim. Ölçüler referanstan alındı (Letter, sütun genişlikleri, 9,25 pt satır, 1,2 / 0,6 pt çizgi). |

**Varsayım — yeşil ID No hücresi:** referans PL'de 3WA kesicilerin ID No hücresi yeşil, 3VA'larınki (15.MA001,
15.PA001) değil; aynısı uygulanır (MLFB'si `3WA` ile başlamayan ya da boş kesici boyanmaz). Kuralın kaynağı belirsiz,
yalnızca referans belgeden gözlemlendi; kalite kontrol bölümüyle teyit edilmeli (`layout.js: hasGreenIdNo`).

**Font:** PDF'in standart fontları (Helvetica) ğ ş ı İ basamaz; Roboto (pdfmake paketiyle gelir) gömülür. PL'deki
Arial Bold yerine Roboto Medium kullanılır.

**Eksik alan raporu engellemez.** `format=pdf` cevabının başlıklarında `X-Report-Incomplete-Devices` (rapor alanı boş
cihaz sayısı) ve `X-Report-Pending-Images` (onay bekleyen fotoğraf) döner; ayrıntı `format=json`'daki
`missingFields`'tedir. Arayüz indirmeden sonra bunları uyarı olarak gösterir. Kayıtlı olmayan sipariş
`404 ORDER_NOT_FOUND`, bilinmeyen biçim `400 INVALID_REPORT_FORMAT`.

Üretilen PL dosyaları (`*_PL.pdf`, `*_PL.xlsx`) git'e girmez.

### Görselden alan okuma (`src/extraction/`)

Yükleme isteğinin içinde, kayıt yazıldıktan sonra senkron çalışır. Görsel model ve (açıksa) OCR paralel okur
(`Promise.allSettled`): biri başarısız olsa diğerinin sonucu kullanılır. **Okuma yüklemeyi hiçbir zaman başarısız
yapmaz:** model hata verir, zaman aşımına uğrar ya da anahtar tanımlı değilse görsel `uploaded` kalır, cevaptaki
`extraction.error` sebebi söyler (`VISION_NOT_CONFIGURED`, `VISION_TIMEOUT`, `VISION_REQUEST_FAILED`,
`VISION_INVALID_RESPONSE`) ve operatör değerleri elle girer. Başarılıysa alanlar yazılır, durum `extracted` olur.
Görsel model başarısız ama OCR öneri bulduysa durum yine `extracted` olur ve `extraction.error` görsel modelin
hatasını söyler. 503 ve zaman aşımı bir kez yeniden denenir; kota (429) gibi hatalar denenmez.

| Dosya | Görev |
|---|---|
| `preprocess.js` | Orijinal dosya (WebP değil): EXIF yönü + istek için küçültme. Başka işlem yok. |
| `vision.js` | Modelle konuşan tek dosya. Gemini REST (SDK yok), `temperature: 0`, her değeri nullable cevap şeması. |
| `ocrService.js` | OCR servisiyle konuşan tek dosya. Hiç hata fırlatmaz; servis yoksa ya da kapalıysa sonuç "okunmadı"dır. |
| `match.js` | OCR metninde alan desenine uyan değerleri bulur ve karşılaştırır: boşluk yok sayılır, bulanık eşleşmenin izin verdiği uzaklık değerin uzunluğuyla büyür (`5000A` ≠ `1000A`). |
| `prompt.js` | İstemi ve şemayı `deviceTypes.js` alan tanımlarından üretir. Türetilen alanlar (`derivedFrom`) istenmez. |
| `parsers.js` | Yazım normalizasyonu (boşluk, büyük harf, `Z=`) ve `parseYellowLabel()`: `-QA1 -LBB01` → tag `QA1`, designation `LBB01`. |
| `score.js` | Skor ve not; OCR karşılaştırması (`compareWithOcr`). |
| `extract.js` | Akış: hazırla → görsel model ve OCR paralel oku → normalize et → türet → OCR ile karşılaştır → skorla. |

Kesicide modelden `yellowLabel`, `idNo`, `ratedCurrent`, `productCode`, `productOptions` istenir; `tag` ve
`designation` sarı etiketten türetilir. Pano etiketinde tüm alanlar istenir.

**Skor** (0–100'e sıkıştırılır):

| Sinyal | Puan |
|---|---|
| Değer alanın desenine uyuyor (`deviceTypes.js` → `pattern`) | +60 |
| Modelin kendi güveni > 0.8 | +25 |
| Değer veritabanında kayıtlı bir değerle aynı (kesicide panonun kesicileri — PL veya önceki onaylar; pano etiketinde kayıtlı sipariş/pano ve panonun LOT / pano sıra / tipik bilgisi). Yalnızca olumlu sinyaldir: kayıtlı olmamak uyarı değildir, yeni cihazın ID No'su zaten kayıtlı olamaz | +15 |
| Fotoğraf kabul edildi ama parlaklık/netlik sınırda (`QUALITY_LOW_*`) | −15 |
| OCR aynı değeri okudu (yalnızca `ocr: true` alanlar: `idNo`, `productCode`, `ratedCurrent`) | +30 |
| OCR desene uyan **farklı** bir değer okudu | skor en fazla 45, not "OCR farklı okudu: {model} / {OCR}" |
| Alan bir uyarı notu taşıyor (ör. "Fotoğraf kalitesi sınırda") | skor en fazla 79: yeşil skorun altında uyarı olmaz |

Görsel model bir alanı okuyamadı ve OCR o alanın desenine uyan tek bir değer bulduysa değer öneri olarak doldurulur:
skor 40, not "Yalnızca OCR okudu — doğrula". OCR'nin bir şey bulamaması ya da çalışmaması hiçbir zaman ceza değildir.
Okunamayan değer 0 alır. `note` en önemli sebebi tek satırda söyler (ör. "Format beklenen desene uymuyor: OE/ + 12
rakam"). Arayüz yalnızca `score` ve `note`'u görür.

**Pano etiketi çelişkisi:** etiketten okunan sipariş/pano no seçili panodan farklıysa sessizce düzeltilmez; iki değer
de döner, arayüz operatöre hangisinin doğru olduğunu sorar.

### Görsel kalite kontrolü

Yüklenen görsel diske yazılmadan önce kontrol edilir; uygun değilse `422` ile reddedilir.
Eşikler `server/.env` üzerinden değiştirilebilir (`QUALITY_*`).

| Kontrol | Hata kodu | Varsayılan eşik |
|---|---|---|
| Kısa kenar çözünürlüğü | `IMAGE_RESOLUTION_TOO_LOW` | < 600 px |
| Ortalama parlaklık (0–255) | `IMAGE_TOO_DARK` / `IMAGE_TOO_BRIGHT` | < 50 / > 230 |
| Netlik (Laplacian varyansı) | `IMAGE_TOO_BLURRY` | < 25 |
| Bozuk dosya | `IMAGE_DECODE_FAILED` (415) | — |

Saha fotoğraflarında parlaklık 112–162, netlik 83–1095 aralığında ölçüldü.

### WebP dönüşümü

Görseller diske WebP olarak kaydedilir (`src/services/imageConverter.js`): EXIF yönü uygulanır, uzun kenar
2560 px'e küçültülür, metadata (GPS dahil) silinir, kalite 80. Saha fotoğraflarında JPEG'e göre ~%39 yer kazancı
sağlar (kalite 90'da kazanç yok). WebP yalnızca saklama/görüntüleme içindir.

### Orijinal dosya ve görsel durumu

Yüklenen dosya ayrıca hiç dönüştürülmeden `uploads/originals/<id>.jpg|png` olarak saklanır; yolu
`images.originalPath`'te, içerik özeti `images.sha256`'da tutulur. Görsel model ve OCR bu dosyayı okur: saha fotoğrafları
WhatsApp'tan geçip zaten bir kez sıkışmıştır, WebP ikinci bir kayıplı sıkıştırmadır ve O/0 gibi ayrımları zorlaştırır.
Orijinal dosya EXIF'i (GPS dahil) korur ve API'den sunulmaz. Veritabanına yazılamayan kaydın iki dosyası da silinir.

`images.status` (veritabanında CHECK kısıtlı): `uploaded` → `extracted` (alanlar okundu, onay bekliyor) →
`reviewed` (onaylandı, cihaz kaydına yazıldı). Onay bekleyenler kuyruğu ve arayüzdeki rozet buna dayanır.

## İkinci okuyucu (OCR)

`ocr-service/` PaddleOCR'yi tek bir HTTP ucu arkasında çalıştırır (`POST /ocr` → `{ lines: [{ text, confidence, box }] }`,
`GET /health`). Metin bölgesini kendisi bulur ve fotoğrafın yönünü düzeltir; fotoğraf kırpılmadan gönderilir.
Satır yönü sınıflandırıcısı (`use_angle_cls`) varsayılan olarak kapalıdır, çünkü plakadaki "ID-No." gibi kısa satırları
ters çeviriyor. İlk okumada hiçbir alana desene uyan aday çıkmazsa (ters duran bir etiket böyle görünür), Node
resmi sınıflandırıcı açık olarak bir kez daha okutur (`?textline_orientation=true`, `ocrService.js: readDeviceText`).
Alan eşleştirmesi Node'dadır (`src/extraction/match.js`). Sunucu `OCR_URL` tanımlıysa servisi kullanır; tanımlı
değilse ya da servis kapalıysa davranış yalnızca görsel modelle olan davranıştır.

**Docker** (hedef platform linux/amd64, şirket sunucusu):

```bash
docker compose --profile ocr up -d   # veritabanı + OCR; "docker compose up" yalnızca veritabanını başlatır
# server/.env → OCR_URL=http://localhost:8001
```

İmaj modelleri derleme sırasında indirip içine gömer; konteyner ağ erişimi olmadan açılır.

> **Durum:** Dockerfile linux/amd64 (şirket sunucusu) hedefler ve **henüz bir amd64 makinede doğrulanmadı.**
> Apple Silicon'da derlenemiyor: amd64 emülasyonu altında paket kurulumu tamamlanıyor, ancak model yüklenirken
> paddlepaddle "Illegal instruction" (exit 132) ile duruyor; emülatör paketin kullandığı işlemci komutlarını (AVX)
> desteklemiyor. Servisin kendisi ve tüm ölçümler yerel Python venv'de (aşağıda) doğrulandı.

**Yerel Python** (geliştirme; Python 3.12 — paddlepaddle 3.14'ü henüz desteklemiyor):

```bash
cd ocr-service
python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt
PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK=True .venv/bin/uvicorn app:app --port 8001
```

İlk açılışta modeller `~/.paddlex/` altına indirilir (~30 sn), sonraki açılışlar birkaç saniyedir.

**Ölçüm** (`server/scripts/ocr-measurement.md`, araç `server/scripts/ocr-trial.js`): 27 saha fotoğrafında, yalnızca
karede görünen alanlar puanlanarak:

| Alan | Beklenen | Birebir | Desene uyan yanlış okuma |
|---|---|---|---|
| productCode (3WA / MLFB) | 7 | 5/7 (%71) | 0 |
| idNo | 15 | 14/15 (%93) | 0 |
| ratedCurrent (In) | 11 | 10/11 (%91) | 0 |
| yellowLabel | 14 | 0/14 (%0) | 0 |

Süre ortanca 14,6 sn, en çok 20,7 sn (Apple Silicon CPU, yerel venv); 27 karenin 10'unda ikinci okuma yapıldı.
OCR görsel modelle paralel çalıştığı için (görsel model 19–122 sn) yükleme süresini genelde uzatmaz.

**Sarı etiket OCR sinyali vermez:** küçük bir etikette iki kısa satırdır ve çoğu zaman kesicinin anahtarları önüne
düşer; OCR genelde yalnızca bir satırı (`-QA1`) okur. Kısmi okuma uyuşma gibi görüneceği için alan ölçülür ama skora
sinyal vermez. Sinyal veren alanlar `deviceTypes.js`'te `ocr: true` ile işaretlidir ve yalnızca ölçülüp doğrulanmış
alanlardır; `productOptions` ve pano etiketi alanları henüz ölçülmedi.

**tesseract.js ile karşılaştırma:** önce saf JavaScript (tesseract.js) denendi; aynı 5 etiketli karede en iyi hâli
productCode 1/5, idNo 2/5 birebir, ortanca 25 sn — PaddleOCR aynı karelerde 5/5 ve 5/5, 9,5 sn. tesseract.js'te sorun
tespitti: etiket kesicinin açık gri gövdesine yapışık, renk taramasıyla ayrılamıyor. Bir karede desene uyan ama
yanlış bir ID No okudu (iki rakamı farklı, biçimi geçerli); kendinden emin yanılan bir yedek hiç yedek olmamasından
kötü olduğu için yedek okuyucu olarak da bağlanmadı. Kodu ölçüm aracı olarak `server/scripts/tesseract/` altında.

## Web

React + Vite + Siemens iX (`@siemens/ix-react`, community tema, dark). Ekran tasarımları ve kurallar:
`web/docs/ui-spec.md`.

```bash
cd web
npm install
npm run dev            # http://localhost:5173 — /api istekleri localhost:3000'e yönlenir
npm run build          # dist/
npm test               # src/**/*.test.js (node:test; ek bağımlılık yok)
```

API farklı bir adresteyse: `API_URL=http://host:port npm run dev`.

| Ekran | Yol | Durum |
|---|---|---|
| Ana sayfa | `/` | Dört kart: "Görsel yükle" (son çalışılan panoyu açar, yoksa siparişlere götürür), "Siparişleri görüntüle / ara", "Onaylama yap" (bekleyen sayısıyla), "Rapor al" (sipariş seçimi ve "PDF indir"; Excel sonraki adımda). |
| Siparişler | `/orders` | Sunucu tarafı arama (250 ms), pano/cihaz sayıları ve durum. "Yeni sipariş" formu (sipariş no, müşteri, pano tipi, kontrol eden); kayıttan sonra sipariş sayfası açılır. Kayıtlı pano etiketteki numaralarla açılır. |
| Sipariş | `/orders/:orderNo` | "Panolar" sekmesi: panolar PL sırasıyla, "3 cihaz · 1 eksik", fotoğraf sayısı ve durum; satır çalışma alanını açar. "Pano ekle" panoyu listenin sonuna ekler. "Cihazlar" sekmesi (`?view=devices`): tüm panolar ve cihazları tek tabloda, rapor modelinden (raporun basacağı içerik), eksik rozetiyle. "Rapor (PDF)" bu siparişin PL'sini doğrudan indirir. |
| Pano çalışma alanı | `/orders/:orderNo/panels/:panelNo` | Başlığın altında cihaz özeti ("Bu panoda 5 cihaz · 2 eksik", açılır tablo); solda yükleme, seçili fotoğrafın büyük önizlemesi ve küçük kare fotoğraf ızgarası; sağda alanlar. `?image=<id>` o fotoğrafı seçili açar. Kayıtlı olmayan pano "Pano bulunamadı" gösterir, yükleme yapılamaz. |
| Cihaz ara | `/devices` | Seri no, ID No veya tanımın bir parçası ve tür seçimi; sunucu tarafı arama (250 ms, yeni arama eskisini iptal eder). Sonuç: tür, seri no / ID No, tanım, sipariş, pano, eksik rozeti; satır panoyu açar. Arama URL'de tutulur, panodan geri dönünce sonuçlar yerindedir. |
| Onay bekleyenler | `/pending` | Tüm siparişlerde bekleyen fotoğraflar, en yeni üstte; satır panoyu o fotoğraf seçili açar. Menüde sayı rozeti. |
| Rapor | `/orders/:orderNo/report` | "PDF indir" (Excel sonraki adımda). |

Sipariş, çalışma alanı ve rapor sayfalarının başında `Siparişler › Sipariş › Pano` breadcrumb'ı vardır. Sol menü
(Ana sayfa, Siparişler, Çalışma alanı, Cihaz ara, Onay bekleyenler) her ekranda dar bir şerittir; açılınca içeriğin üzerine gelir,
içeriği itmez. Rapor menüde yoktur: ana sayfadaki "Rapor al" kartından ve sipariş sayfasındaki "Rapor (PDF)" butonundan
alınır. Rapor alanı boş cihaz ya da onay bekleyen fotoğraf varsa indirme yine yapılır, ardından uyarı çıkar.

Çalışma alanıyla ilgili notlar:

- Birden fazla fotoğraf (dosya seçici veya sürükle-bırak) birlikte seçilebilir: hepsi listeye "Sırada" düşer, sonra
  seçilme sırasıyla tek tek gönderilip okunur (Gönderiliyor → Okunuyor → okundu · onay bekliyor). Biri başarısız
  olursa hatası kendi satırında kalır, sıra devam eder. Yalnızca grubun ilk biten fotoğrafı seçilir.
- Seçili fotoğraf solda büyük gösterilir; tıklama o noktaya 3x yakınlaştırır, tekerlek imlecin çevresinde
  yakınlaştırır, sürükleme kaydırır. Form yanında açık kalır: ID No etikette okunurken yazılır.
- Kalite kontrolünden geçemeyen fotoğraf (`422`) listede uyarıyla kalır, sebebi Türkçe yazılır ve
  "Yeniden çek" ile aynı satırda tekrar yüklenebilir.
- Sağdaki form seçili cihaz türünün alanlarını gösterir (`GET /api/device-types`); fotoğraf seçilince tür
  fotoğrafınkine geçer. Fotoğraf olmadan da değerler elle girilebilir. Tek zorunlu alan birleştirme anahtarıdır;
  fotoğrafta olmayan alan nötr görünür ("Bu fotoğrafta yok — boş bırakılabilir").
- Kesici ve pano etiketi fotoğrafları yüklenirken okunur; alanlar sunucunun skoruyla gelir, renkler ≥80 / 50–79 / <50
  eşikleriyle uygulanır, şüpheli alanın altında sunucunun notu yazar. Okunamayan fotoğraf için uyarı çıkar, değerler
  elle girilir. Diğer türler okunmaz.
- Pano etiketinden okunan sipariş/pano no seçili panodan farklıysa uyarı çıkar: "Etiketteki panoyu aç" veya
  "Seçili pano doğru".
- "Onayla ve kaydet" değerleri cihaz kaydına yazar; çelişen alanlar yazılmaz, mesajda listelenir. Her çelişki
  satırında "Kayıtlıyı tut" (istek atmaz) ve "Yeniyi yaz" (aynı onay `resolveConflicts` ile) vardır. Onaydan sonra
  sıradaki bekleyen fotoğrafa geçilir. "Atla" sunucuya gitmez, sonraki fotoğrafa geçer. Son alanda Enter onaylar
  (basılı tutulan tuş tekrar göndermez). Çelişkisiz onay bir toast ile bildirilir.
- **Birleşik cihaz.** Birlikte seçilen fotoğraflar okununca (aynı `uploadBatch`, aynı tür, en az ikisi onay
  bekliyor) sağ sütunun üstünde tek cihaz kaydı çıkar (`lib/deviceGroup.js`, `GroupFieldsPanel.jsx`): her alan bir
  kez, değeri, skoru ve değerin geldiği fotoğrafın küçük resmi ve "2/3" numarasıyla. İşarete tıklamak o fotoğrafı
  solda büyütür ve ızgarada seçer. Toplu yüklemenin önerdiği ID No kaynak sayılmaz; numarayı okuyan kare gösterilir.
  Kareler bir alanı farklı okuduysa sistem seçmez: her okuma kaynağıyla listelenir, operatör birini seçene ya da
  değeri yazana kadar onay kapalıdır. Hiçbir karede olmayan alan "bu karelerde yok" diye boş kalır. "Onayla ve
  kaydet · 3 fotoğraf" grubu tek istekte kaydeder (`imageIds`); "Atla" grubun tamamını geçer. Tek fotoğraf formu
  altta açılabilir, düzeltme gerektiğinde tek tek onay yine mümkündür. Tek fotoğrafta, okuması sürerken ya da
  kareler iki farklı ID No okuduysa birleşik görünüm çıkmaz, ekran fotoğraf fotoğraf çalışır.
- ID No başka panodaki bir cihaza aitse (`409 DEVICE_EXISTS_IN_ANOTHER_PANEL`) sebep üç yerde açık dille yazılır: toast,
  ID No alanının altı ve formun hemen altındaki mesaj ("Bu ID No zaten Sipariş 7024000001 · Pano 11'deki bir cihaza
  ait. Bir kesici tek panoda bulunabilir."). Mesajda "Pano 11'e git" (cihazın panosunu açar) ve "Cihazı Pano 3'e taşı"
  (`confirmMove`, cihaz gerçekten taşındıysa) vardır. Sayıdan sonraki ek okunuşa göre seçilir (`lib/turkishSuffix.js`).
- Sunucu bir onayı reddettiyse (4xx) "Onayla ve kaydet" kilitlenir: aynı değerler tekrar gönderilmez, bir değer
  değişince açılır. Ağ ve sunucu hataları (5xx) kilitlemez; yeniden denenebilir. Aynı anda tek onay isteği gider.
- ID No'su görünmeyen kare "Mevcut cihaza ekle" menüsünden ya da cihaz tablosundaki "Bu fotoğrafı bu cihaza ekle" ile
  panodaki bir cihaza eklenir (`deviceId`).
- Cihaz özeti başlığın altındadır, varsayılan kapalı: "göster" türe göre tabloları açar (ID No başta, boş rapor alanı
  "boş", "eksik / tamam" rozeti, üzerine gelince boş alanlar), "N eksik" yalnızca eksikleri gösterir. Her onaydan sonra
  yenilenir.
- Fotoğraflar küçük kare ızgaradadır: köşedeki renk durumu söyler (gri yüklendi, turuncu onay bekliyor, yeşil
  onaylandı), dosya adı ipucundadır. Izgara kendi içinde kayar; reddedilen yüklemeler sebebi ve "Yeniden çek /
  Kaldır" ile ızgaranın altında listelenir.
- Gönderilen değerler input'ların o anki içeriğinden okunur (barkod okuyucu gibi hızlı girişte son karakterler
  kaybolmasın diye).
- Menüdeki onay bekleyen sayısı her sayfa geçişinde ve yüklemeden sonra yeniden okunur.

## Yol haritası

- Akım trafosu, gerilim trafosu ve röle/sayaç için okuma. PaddleOCR trafo etiketlerini (90° dönük) de okuyor
  (`Ratio 5000/1 A`, `S.N…`); bu alanlar ölçülüp `ocr: true` ile işaretlenebilir.
- OCR sinyali için `productOptions` ve pano etiketi alanlarının ölçümü (sette pano etiketi fotoğrafı yok).
- Okumayı yükleme isteğinden ayırıp arka plana almak: görsel model 120 sn'ye kadar sürebiliyor, yeniden denemeyle
  daha fazla; operatör beklemeden sonraki fotoğrafa geçebilmeli. Okunamayan görsel için "yeniden oku".
- Saha çekim prosedürü: etiket düz karşıdan ve kareyi dolduracak yakınlıkta, yan etiket ve ön yüz ayrı fotoğraf.
  Zor karelerin (küçük, bulanık) asıl çözümü budur.
    