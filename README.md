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
| `orders` | Sipariş numaraları (benzersiz) |
| `panels` | Siparişe bağlı panolar (sipariş + pano no benzersiz) |
| `images` | Yüklenen görseller: sipariş/pano, dosya, orijinal dosya bilgisi, kalite metrikleri |
| `image_fields` | Görselden okunan alanlar (key / value / confidence) |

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

`POST /api/images` alanları:

- `image` — tek dosya, JPG/JPEG/PNG (içerik byte imzasıyla doğrulanır), varsayılan en fazla 15 MB / 50 MP
- `deviceType` — `panel_label`, `circuit_breaker`, `current_transformer`, `voltage_transformer`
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
sağlar (kalite 90'da kazanç yok). OCR orijinal görsel üzerinde çalışmalı; WebP yalnızca saklama/görüntüleme içindir.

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
| Siparişler | `/orders` | Sipariş/pano no ile çalışma alanını açar. Sipariş listesi API'si yok. |
| Pano çalışma alanı | `/orders/:orderNo/panels/:panelNo` | Cihaz türü seçimi, çoklu yükleme, okunan alanların düzenlenmesi çalışıyor. |
| Onay bekleyenler | `/pending` | API yok, boş durum gösterir. |
| Rapor | `/orders/:orderNo/report` | API yok, boş durum gösterir. |

Çalışma alanıyla ilgili notlar:

- Kalite kontrolünden geçemeyen fotoğraf (`422`) listede uyarıyla kalır, sebebi Türkçe yazılır ve
  "Yeniden çek" ile aynı satırda tekrar yüklenebilir.
- Bir panonun fotoğraflarını listeleyen API olmadığından, bu tarayıcıdan yüklenen görsel id'leri
  `localStorage`'da pano bazında tutulur ve `GET /api/images/:id` ile tekrar okunur.
- OCR bağlı olmadığından alanlar boş ve skorsuz gelir. Skor gelince renkler ≥80 / 50–79 / <50
  eşikleriyle uygulanır.
- "Onayla ve kaydet" ve "Atla" butonları onay API'si eklenene kadar pasif.
