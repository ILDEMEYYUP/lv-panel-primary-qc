# API ve iş kuralları

Sunucu `server/`; tüm uçlar `/api` altında. Hata cevabı `{ error: { code, message } }` biçimindedir; bir alana ait
hatada `field`, karar gerektiren hatada ek bilgi (ör. `existingDevice`) aynı gövdede döner.

**Adresleme:** doğal anahtarı olan kaynak numarasıyla (`/orders/7024064429/panels/11`; pano no yalnızca sipariş
içinde benzersizdir), olmayan id ile (`/images/:id`, `/devices/:id`).

## Uçlar

| Metot | Yol | Açıklama |
|---|---|---|
| GET | `/health` | Sağlık kontrolü (veritabanı dahil) |
| GET | `/device-types` | Cihaz türleri, alanları ve birleştirme anahtarı (`src/devices/deviceTypes.js`) |
| POST | `/images` | Fotoğraf yükleme ve okuma (aşağıda) |
| GET | `/images/:id`, `/images/:id/file` | Fotoğraf kaydı (alanlarıyla) ve dosyası (WebP) |
| GET | `/images/pending?limit=`, `/images/pending/count` | Onay bekleyen fotoğraflar, tüm siparişler, en yeni üstte |
| DELETE | `/images/:id` | Onay bekleyen fotoğrafı kaldırır (kayıt + dosyalar) |
| POST | `/images/:id/move` | `{ orderNo, panelNo }`: onay bekleyen fotoğrafı başka bir kayıtlı panoya taşır |
| POST | `/images/:id/confirm-panel` | Pano etiketi: "Seçili pano doğru" |
| POST | `/images/:id/review` | `{ fields }`: cihaz olmayan fotoğrafı (pano etiketi) tek başına onaylar |
| GET / POST | `/orders?q=` | Siparişler (sayımlar ve durumla) / yeni sipariş `{ orderNo, customer, cubicleType, controlledBy? }` |
| GET | `/orders/:orderNo` | Tek sipariş |
| GET / POST | `/orders/:orderNo/panels` | Panolar PL sırasıyla / pano ekleme `{ panelNo }` (sıranın sonuna) |
| GET / PATCH | `/orders/:orderNo/panels/:panelNo` | Tek pano / `{ isEmpty }` "primer cihaz yok" işareti |
| GET | `/orders/:orderNo/panels/:panelNo/images`, `…/devices` | Panonun fotoğrafları ve cihazları |
| GET | `/orders/:orderNo/report?format=json\|pdf\|xlsx` | Primer liste: rapor modeli ya da dosya |
| GET | `/devices?q=&type=&orderNo=&panelNo=&limit=` | Cihaz arama |
| GET / PATCH | `/devices/:id` | Tek cihaz / elle düzeltme `{ fields }` |
| POST | `/devices/commit` | Operatör onayı: fotoğrafın değerlerini cihaz kaydına yazar |
| GET | `/activity?limit=` | Son olaylar (ana sayfa) |

## Sipariş ve pano

- Sipariş no `7024` + 6 rakamdır (`400 INVALID_ORDER_NO`). Müşteri ve pano tipi rapor başlığıdır, zorunludur.
- Var olan sipariş / pano `409 ORDER_EXISTS` / `409 PANEL_EXISTS`; olmayan `404 ORDER_NOT_FOUND` / `404 PANEL_NOT_FOUND`
  (cevapta numaralarla).
- **Durum** kayıtlardan türer. Pano: onay bekleyen fotoğrafı yok ve tüm cihazları tamamsa `completed`; "primer cihaz
  yok" işaretliyse de `completed`. Sipariş: bekleyen fotoğraf ve eksik cihaz yoksa ve her pano ya cihazlı ya da
  işaretliyse `completed`. Hiç kayıt yoksa `not_started`, diğer her durumda `in_progress`.
- **"Primer cihaz yok"** (`PATCH { isEmpty }`): raporda "PRİMER LİSTEYE YAZILACAK CİHAZ YOKTUR." satırını bastırır.
  Cihazı olan pano işaretlenemez (`409 PANEL_HAS_DEVICES`); işaretli panoya cihaz kaydedilince işaret kalkar.
- Sipariş listesi `panelCount`, `completedPanelCount`, `deviceCount`, `incompleteDeviceCount`, `pendingCount` taşır;
  sayımlar satır sayısından bağımsız tek sorguda alınır (testler sorgu sayısını doğrular).

## Fotoğraf yükleme (`POST /images`)

multipart/form-data:

- `image` — tek dosya, JPG/JPEG/PNG (içerik byte imzasıyla doğrulanır), en çok 15 MB / 50 MP.
- `deviceType` — `panel_label`, `circuit_breaker`, `current_transformer`, `voltage_transformer`, `relay`.
- `orderNo`, `panelNo` — kayıtlı olmalı; yükleme kayıt açmaz.
- `uploadBatch` — isteğe bağlı UUID, birlikte seçilen fotoğraflarda aynı. Grupta tek bir geçerli ID No okunduysa,
  ID No'su olmayan fotoğraflara öneri olarak yazılır (skor 30, `inferred: true`); birden fazlaysa tahmin yapılmaz.

**Kalite kontrolü** diske yazmadan önce yapılır; uygun değilse `422`: `IMAGE_RESOLUTION_TOO_LOW` (kısa kenar < 600 px),
`IMAGE_TOO_DARK` / `IMAGE_TOO_BRIGHT` (ortalama parlaklık < 50 / > 230), `IMAGE_TOO_BLURRY` (Laplacian varyansı
< 25); bozuk dosya `415 IMAGE_DECODE_FAILED`. Eşikler `QUALITY_*` ile değişir.

**Saklama:** WebP (EXIF yönü uygulanır, uzun kenar 2560 px, metadata silinir) görüntüleme içindir; orijinal dosya
dönüştürülmeden `uploads/originals/` altında tutulur ve okuma onu kullanır (ikinci kayıplı sıkıştırma O/0 ayrımını
bozar). Orijinal API'den sunulmaz.

**Okuma** yükleme isteğinin içinde çalışır; görsel model ve OCR paralel okur. Cevap fotoğraf kaydıdır, ek olarak
`extraction: { status, error? }` — `extracted`, `not_supported` ya da `failed`. Okuma yüklemeyi hiçbir zaman başarısız
yapmaz. Her alan `value`, `score` (0–100) ve `note` taşır. Pano etiketinde `labelMismatches` etiketten okunan
sipariş/pano no ile seçili olanın farkını verir.

**Skor:**

| Sinyal | Etki |
|---|---|
| Değer alanın desenine uyuyor | +60 |
| Modelin kendi güveni > 0.8 | +25 |
| Değer veritabanında kayıtlı bir değerle aynı (yalnızca olumlu sinyal) | +15 |
| Fotoğraf kabul edildi ama parlaklık/netlik sınırda | −15 |
| OCR aynı değeri okudu (`idNo`, `productCode`, `ratedCurrent`) | +30 |
| OCR desene uyan farklı bir değer okudu | en fazla 45, not "OCR farklı okudu" |
| Alan bir uyarı notu taşıyor | en fazla 79 |
| Model okuyamadı, OCR tek aday buldu | öneri olarak doldurulur, 40 |

`status` akışı: `uploaded` → `extracted` (onay bekliyor) → `reviewed`.

## Onay (`POST /devices/commit`)

```json
{ "imageId": "…", "deviceType": "circuit_breaker", "confirmMove": false,
  "resolveConflicts": { "ratedCurrent": "incoming" },
  "fields": { "yellowLabel": "-QA1 -LBB01", "tag": "QA1", "designation": "LBB01",
              "idNo": "OE/260603600069", "ratedCurrent": "5000A", "productCode": "3WA1350-5FE61-1AA4" } }
```

Tek transaction; aynı cihaz için eşzamanlı onaylar `UPDLOCK, HOLDLOCK` ile sıraya girer.

1. **Birleştirme anahtarı** (kesicide `idNo`, diğerlerinde `serialNumber`) zorunludur ve formatı denetlenir
   (`MERGE_KEY_REQUIRED`, `INVALID_MERGE_KEY`); ID No `OE/` + 12 rakamdır, büyük harfe çevrilir.
2. Cihaz yoksa açılır. **Başka panodaysa** `409 DEVICE_EXISTS_IN_ANOTHER_PANEL` ve
   `existingDevice: { id, panelId, panelNo, orderNo }`; hiçbir şey yazılmaz. Operatör taşı derse aynı istek
   `confirmMove: true` ile gelir.
3. Her değer: kayıtta yoksa yazılır (`filled`), aynıysa dokunulmaz, **farklıysa yazılmaz** ve `conflicts`'te döner
   (istek yine `200`). "Yeniyi yaz" aynı isteği `resolveConflicts: { alan: "incoming" }` ile gönderir. Boş değer bir
   şey silmez.
4. Fotoğrafın her alanına karar yazılır (`approved` / `corrected`, değer, zaman); fotoğraf `reviewed` olur.

Seçenekler:

- **Birlikte onay:** `imageId` yerine `imageIds` (en çok 20, aynı tür ve pano) ve `sources: { alan: imageId }`; tek
  cihaz yazılır, hepsi `reviewed` olur.
- **Mevcut cihaza ekleme:** `deviceId` ile cihaz anahtarla aranmaz; ID No'su görünmeyen kare içindir. Cihaz aynı tür ve
  panoda olmalı.

Cevap `{ device, created, moved, filled, overwritten, conflicts }`. Onaylanmış fotoğraf tekrar onaylanamaz
(`409 IMAGE_ALREADY_REVIEWED`), tek istisna "Yeniyi yaz". "Atla" için uç yoktur.

**Eksik cihaz:** tür tanımında `reportRequired` işaretli alan (kesicide ID No, MLFB, In, tag, tanım) boşsa cihaz
`complete: false` ve `missingFields` ile döner. Kaydı ve raporu engellemez.

## Cihaz düzeltme (`PATCH /devices/:id`)

`{ "fields": { "ratedCurrent": "2000A", "yellowLabel": "" } }` — yalnızca farklı değerler yazılır, boş değer alanı
temizler (anahtar temizlenemez). Her değişiklik `device_edits`'e eski değer ve zamanla yazılır. Yeni ID No başka
cihazdaysa hiçbir şey yazılmaz: başka panoda `409 DEVICE_EXISTS_IN_ANOTHER_PANEL`, aynı panoda `409 DEVICE_EXISTS`.

Cihaz kaydında her alan, değeri okuyan fotoğraflar arasındaki en iyi okumanın `score` ve `note`'unu taşır; hiçbir
fotoğrafın okumadığı değer (onayda ya da sonradan elle yazılan) skorsuzdur ve notu "Elle düzeltildi"dir. `edits`
sonradan düzeltilmiş alanları zamanlarıyla listeler. Cevap `{ device, changed }`.

## Fotoğraf kaldırma, taşıma, pano etiketi

- **Kaldır** ve **taşı** yalnızca onay bekleyen fotoğrafta; onaylanmış fotoğraf cihaz kaydının kanıtıdır
  (`409 IMAGE_ALREADY_REVIEWED`). Kaldırılan fotoğrafın grubuna önerdiği ID No geri alınır; taşınan fotoğraf
  grubundan çıkar.
- **Pano etiketi** cihaz üretmez. Okunan sipariş/pano no seçili panodan farklıysa sessizce düzeltilmez:
  `confirm-panel` seçili değerleri operatör düzeltmesi olarak kaydeder (uyarı bir daha çıkmaz), `move` fotoğrafı
  etiketteki panoya taşır. `review` etiketi tek başına onaylar; pano kaydı değişmez.

## Cihaz arama (`GET /devices`)

`q` seri no / ID No ya da tanımda parça olarak aranır (`%`, `_`, `[` harf olarak); `type` tek tür (pano etiketi cihaz
değildir); `orderNo`, `panelNo` tam eşleşme; `limit` 50 (en çok 200). Cevap `{ items, hasMore }`, her cihaz sipariş ve
pano no ile; en yeni sipariş önce, sonra PL sırası.

## Rapor (`GET /orders/:orderNo/report`)

`format=json` (varsayılan) rapor modelidir: başlık, özet, panolar PL sırasıyla, eksik alanlar. `pdf` ve `xlsx` aynı
modelden üretilen dosyalardır (`<orderNo>_PL.pdf|xlsx`). Eksik alan raporu engellemez; başlıklarda
`X-Report-Incomplete-Devices` ve `X-Report-Pending-Images` döner. Bilinmeyen biçim `400 INVALID_REPORT_FORMAT`.

## Son olaylar (`GET /activity`)

Ayrı bir olay tablosu yoktur; olaylar kayıtların zaman damgalarından okunur, en yeni üstte (varsayılan 8, en çok 50):
`device_created`, `device_completed`, `device_edited` (`keys` ile), `label_uploaded`, `label_read`, `label_approved`.
Her olay `orderNo` ve `panelNo` taşır; etiket olayları `imageId` ile.

## Kimlik doğrulama

Bu sürümde yoktur. `reviewedBy` isteğe bağlı kabul edilir (en çok 100 karakter) ama arayüz göndermez; oturum
eklendiğinde kullanıcı buradan yazılacak.
