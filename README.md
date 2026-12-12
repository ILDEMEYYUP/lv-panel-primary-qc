# lv-panel-primary-qc

## Yapı

- `server/` — backend
- `web/` — frontend
- `reference/` — referans dokümanlar ve örnek dosyalar

## Server

Node.js (>= 22.9) + Express 5 + MSSQL (TypeORM, code first). OCR henüz bağlı değil.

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
| `WEBP_QUALITY` / `WEBP_MAX_SIDE_PX` | `80` / `2560` | |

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
| `image_fields` | Görselden okunan alanlar (key / value / confidence / score / not) ve operatör onayı (durum, düzeltilen değer, kim, ne zaman) |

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
| POST | `/api/images` | Görsel yükleme (multipart/form-data) |
| GET | `/api/images/:id` | Yüklenen görselin kaydı |
| GET | `/api/images/:id/file` | Görselin kendisi |
| GET | `/api/images/pending?limit=` | Onay bekleyen görseller (`uploaded`/`extracted`), tüm siparişler, en yeni üstte (varsayılan 100, en fazla 500) |
| GET | `/api/images/pending/count` | Onay bekleyen görsel sayısı |
| GET | `/api/orders?q=` | Siparişler; `q` sipariş no / müşteride arar. Pano, cihaz, bekleyen sayıları ve durum ile |
| GET | `/api/orders/:orderNo` | Tek sipariş (aynı alanlar) |
| GET | `/api/orders/:orderNo/panels` | Siparişin panoları, PL sırasıyla; sayımlar ve durum ile |
| GET | `/api/orders/:orderNo/panels/:panelNo` | Tek pano ve sipariş başlık bilgisi |
| GET | `/api/orders/:orderNo/panels/:panelNo/images` | Panonun görselleri, alanlarıyla, en yeni üstte |
| GET | `/api/orders/:orderNo/panels/:panelNo/devices` | Panonun cihazları (tag / designation / yellowLabel + alanlar) |
| GET | `/api/devices/:id` | Tek cihaz, pano ve sipariş no ile |
| POST | `/api/devices/commit` | Operatör onayı: görselin değerlerini cihaz kaydına yazar (aşağıya bakın) |

### Onay ve cihaz kaydı (`POST /api/devices/commit`)

```json
{ "imageId": "…", "deviceType": "circuit_breaker", "reviewedBy": "E. İldem", "confirmMove": false,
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
4. Görselin her alanına operatör kararı yazılır: okunanı aynen onayladıysa `approved`, değiştirdiyse `corrected`,
   ayrıca `reviewedValue`, `reviewedBy`, `reviewedAt`. Görsel cihaza bağlanır ve `status = reviewed` olur.

Cevap: `{ device, created, moved, filled, conflicts }`. Aynı görsel ikinci kez onaylanamaz (`409 IMAGE_ALREADY_REVIEWED`).
"Atla" için uç yoktur: arayüz sonraki fotoğrafa geçer, görsel kuyrukta kalır. Aynı cihaz için eşzamanlı iki onay
`UPDLOCK, HOLDLOCK` ile sıraya girer ve tek kayıt oluşur.

**Kimlik doğrulama bu sürümde yok.** Operatör adı çalışma alanındaki "Kontrol eden" alanına elle girilir,
tarayıcıda saklanır ve `reviewedBy` olarak gönderilir; boşsa onay yapılmaz.

Adresleme: doğal anahtarı olan kaynak numarasıyla (sipariş, sipariş içindeki pano), olmayan id ile
(görsel, cihaz). Liste uçlarındaki sayımlar tek sorguda alınır; testler sorgu sayısını doğrular.

`POST /api/images` alanları:

- `image` — tek dosya, JPG/JPEG/PNG (içerik byte imzasıyla doğrulanır), varsayılan en fazla 15 MB / 50 MP
- `deviceType` — `panel_label`, `circuit_breaker`, `current_transformer`, `voltage_transformer`, `relay`
  (alanlar ve birleştirme anahtarı: `GET /api/device-types`, tanım: `src/devices/deviceTypes.js`)
- `orderNo`, `panelNo` — opsiyonel; `panelNo` verilirse `orderNo` zorunlu. Sipariş/pano yoksa oluşturulur.

```bash
curl -F "image=@kesici.jpg" -F deviceType=circuit_breaker -F orderNo=7024068125 -F panelNo=10 \
  http://localhost:3000/api/images
```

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
`images.originalPath`'te, içerik özeti `images.sha256`'da tutulur. OCR bu dosyayı okumalıdır: saha fotoğrafları
WhatsApp'tan geçip zaten bir kez sıkışmıştır, WebP ikinci bir kayıplı sıkıştırmadır ve O/0 gibi ayrımları zorlaştırır.
Orijinal dosya EXIF'i (GPS dahil) korur ve API'den sunulmaz. Veritabanına yazılamayan kaydın iki dosyası da silinir.

`images.status` (veritabanında CHECK kısıtlı): `uploaded` → `extracted` (alanlar okundu, onay bekliyor) →
`reviewed` (onaylandı, cihaz kaydına yazıldı). Onay bekleyenler kuyruğu ve arayüzdeki rozet buna dayanır.

## Web

React + Vite + Siemens iX (`@siemens/ix-react`, community tema, dark). Ekran tasarımları ve kurallar:
`web/docs/ui-spec.md`.

```bash
cd web
npm install
npm run dev            # http://localhost:5173 — /api istekleri localhost:3000'e yönlenir
npm run build          # dist/
```

API farklı bir adresteyse: `API_URL=http://host:port npm run dev`.

| Ekran | Yol | Durum |
|---|---|---|
| Siparişler | `/orders` | Sunucu tarafı arama (250 ms), pano/cihaz sayıları ve durum. Listede olmayan pano sipariş/pano no ile açılır. |
| Sipariş | `/orders/:orderNo` | Panolar PL sırasıyla, cihaz/fotoğraf sayısı ve durum; satır çalışma alanını açar. |
| Pano çalışma alanı | `/orders/:orderNo/panels/:panelNo` | Fotoğraflar API'den; `?image=<id>` o fotoğrafı seçili açar. Cihaz türü seçimi, çoklu yükleme, alan düzenleme. |
| Onay bekleyenler | `/pending` | Tüm siparişlerde bekleyen fotoğraflar, en yeni üstte; satır panoyu o fotoğraf seçili açar. Menüde sayı rozeti. |
| Rapor | `/orders/:orderNo/report` | API yok, boş durum gösterir. |

Çalışma alanıyla ilgili notlar:

- Kalite kontrolünden geçemeyen fotoğraf (`422`) listede uyarıyla kalır, sebebi Türkçe yazılır ve
  "Yeniden çek" ile aynı satırda tekrar yüklenebilir.
- Sağdaki form seçili cihaz türünün alanlarını gösterir (`GET /api/device-types`); fotoğraf seçilince tür
  fotoğrafınkine geçer. Fotoğraf olmadan da değerler elle girilebilir. Birleştirme anahtarı zorunlu işaretlidir.
- OCR bağlı olmadığından alanlar boş ve skorsuz gelir. Skor gelince renkler ≥80 / 50–79 / <50
  eşikleriyle uygulanır.
- "Onayla ve kaydet" değerleri cihaz kaydına yazar; çelişen alanlar yazılmaz, mesajda listelenir. Başka panoda kayıtlı
  cihaz için uyarı ve "Bu panoya taşı" butonu çıkar. Onaydan sonra sıradaki bekleyen fotoğrafa geçilir.
  "Atla" sunucuya gitmez, sonraki fotoğrafa geçer. Son alanda Enter onaylar.
- Gönderilen değerler input'ların o anki içeriğinden okunur (barkod okuyucu gibi hızlı girişte son karakterler
  kaybolmasın diye).
- Menüdeki onay bekleyen sayısı her sayfa geçişinde ve yüklemeden sonra yeniden okunur.
