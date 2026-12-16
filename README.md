# lv-panel-primary-qc

AG pano üretiminde primer cihazların (kesici, akım/gerilim trafosu, röle/sayaç) etiket bilgilerini fotoğraftan okuyup
operatör onayıyla kaydeden ve müşteriye giden **primer listeyi (PL)** PDF ve Excel olarak üreten uygulama.

## Nasıl çalışır

1. **Sipariş ve pano** önceden kaydedilir (arayüzden ya da seed ile). Yükleme hiçbir zaman kayıt açmaz; yanlış yazılan
   bir numara sessizce yeni sipariş oluşturmaz.
2. **Fotoğraf yüklenir.** Karanlık, bulanık ya da küçük fotoğraf diske yazılmadan sebebiyle reddedilir. Kabul edilen
   fotoğraf WebP olarak saklanır; okuma için orijinali de dönüştürülmeden tutulur.
3. **Alanlar okunur.** Kesici ve pano etiketi fotoğraflarını bir görsel dil modeli (Gemini) okur; isteğe bağlı ikinci
   okuyucu (PaddleOCR) aynı fotoğrafı bağımsız okuyup değerleri doğrular. Her alan 0–100 bir skor ve şüpheliyse kısa
   bir sebep notuyla gelir. Okuma başarısız olsa da yükleme başarılıdır; değerler elle girilir.
4. **Operatör onaylar.** Hiçbir değer onaysız kaydedilmez. Aynı cihazın fotoğrafları birleştirme anahtarıyla (kesicide
   ID No, diğerlerinde seri no) tek cihaz kaydında toplanır. Çelişkiyi sistem çözmez, operatöre sorar: kayıtlı
   değerle çelişen alan yazılmaz; başka panoda kayıtlı ID No taşınmadan önce onay ister.
5. **Rapor** sipariş bazında `reference/7024064429_PL.pdf` düzeninde üretilir. Eksik alan raporu engellemez,
   indirmeden sonra uyarı olarak gösterilir.

**Kapsam:** otomatik okuma yalnızca kesici ve pano etiketi için yapılır; trafo ve röle değerleri elle girilir.
Kimlik doğrulama bu sürümde yoktur.

## Yapı

| Klasör | İçerik |
|---|---|
| `server/` | Node.js 22 + Express 5 + MSSQL (TypeORM, code first): API, okuma, skor, rapor |
| `web/` | React + Vite + Siemens iX arayüzü |
| `ocr-service/` | İsteğe bağlı ikinci okuyucu: PaddleOCR + FastAPI (Python) |
| `reference/` | Referans belgeler ve saha fotoğrafları (git dışında) |
| `docs/api.md` | API uçları ve iş kuralları |
| `server/scripts/ocr-measurement.md` | OCR'nin saha fotoğraflarındaki ölçümü |

## Kurulum

Gerekenler: Docker (MSSQL için), Node.js ≥ 22.9. İki `.env` dosyası oluşturun (git'e girmez, şifreler aynı olmalı):

- **`.env`** (proje kökü, docker compose okur): `MSSQL_SA_PASSWORD` — en az 8 karakter; büyük/küçük harf, rakam ve
  sembolden en az üçü.
- **`server/.env`**: `DB_PASSWORD` (aynı şifre), okuma için `GEMINI_API_KEY` ve `GEMINI_MODEL`, OCR için `OCR_URL`.

```bash
docker compose up -d          # MSSQL
cd server
npm install
npm run db:setup              # veritabanını oluşturur, migration'ları uygular
npm run db:seed               # isteğe bağlı: demo sipariş 7024000001 (16 pano, 31 cihaz)
                              # npm run db:seed -- <ad>: src/db/seeds/<ad>.js (kurum içi siparişler git dışında)
npm run dev                   # http://localhost:3000

cd ../web
npm install
npm run dev                   # http://localhost:5173 (/api → localhost:3000)
```

Testler: `server/` içinde `npm test` (MSSQL gerekir; her dosya kendi geçici veritabanını açıp siler), `web/` içinde
`npm test`.

### Önemli ayarlar (`server/.env`)

Tüm değişkenler ve varsayılanlar `server/src/config.js`'tedir; `.env`'e yalnızca değiştirilenler yazılır.

| Değişken | Varsayılan | Not |
|---|---|---|
| `DB_HOST` / `DB_PORT` / `DB_USER` / `DB_NAME` | `localhost` / `1433` / `sa` / `lv_panel_qc` | |
| `DB_TRUST_SERVER_CERT` | `true` | Docker'daki self-signed sertifika için; production'da `false` |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | — | Yoksa okuma yapılmaz, alanlar elle girilir |
| `GEMINI_TIMEOUT_MS` | `120000` | Ölçülen okumalar 19–122 sn sürdü; 503 ve zaman aşımı bir kez yeniden denenir |
| `OCR_URL` | — | Ör. `http://localhost:8001`; yoksa OCR yapılmaz |
| `UPLOAD_DIR` | `uploads` | Fotoğrafların klasörü |
| `MAX_UPLOAD_MB` | `15` | Fotoğraf başına |
| `QUALITY_*` | | Kalite eşikleri (çözünürlük, parlaklık, netlik); saha fotoğraflarıyla ayarlandı |

## Veritabanı

Şema `server/src/db/entities/`'deki entity'lerden üretilen migration'larla değişir; elle tablo değiştirilmez.

| Tablo | İçerik |
|---|---|
| `orders`, `panels` | Sipariş (no benzersiz) ve panoları (sipariş + pano no benzersiz), rapor sırası, "primer cihaz yok" işareti |
| `images`, `image_fields` | Yüklenen fotoğraflar (dosya, kalite ölçüleri, durum) ve okunan alanlar (değer, skor, not, operatör kararı) |
| `devices`, `device_fields` | Onaylanmış cihazlar (tür + birleştirme anahtarı benzersiz) ve alan değerleri, kaynak fotoğrafıyla |
| `device_edits` | Onaydan sonra elle yapılan düzeltmeler: alan, eski ve yeni değer, zaman |

```bash
npm run migration:generate -- src/db/migrations/AciklayiciIsim   # entity değişikliğinden SQL üretir
npm run migration:run      # uygula (migration:show durum, migration:revert son migration'ı geri alır)
```

Zamanlar UTC tutulur ve UTC okunur; arayüz yerel saate çevirir.

## Arayüz

React + Siemens iX (dark tema). Sol menü dar bir şerittir, fare üzerine gelince açılır.

| Ekran | Ne yapılır |
|---|---|
| Ana sayfa `/` | "Görsel yükle" (son çalışılan pano), sipariş ve onay sayıları, rapor indirme; devam eden siparişler ilerleme çubuğuyla; son işlemler |
| Siparişler `/orders` | Sipariş arama ve yeni sipariş; "Cihaz ara" sekmesi seri no / ID No / tanımla tüm cihazlarda arar |
| Sipariş `/orders/:orderNo` | Panolar (durum, "primer cihaz yok" işareti, pano ekleme), siparişin tüm cihazları, PDF/Excel rapor |
| Pano çalışma alanı `/orders/:orderNo/panels/:panelNo` | Solda yükleme ve fotoğraf önizlemesi, sağda okunan alanlar ve onay; birlikte yüklenen fotoğraflar tek cihaz olarak onaylanır; cihaz düzeltme, fotoğraf kaldırma, pano etiketi uyuşmazlığı |
| Onay bekleyenler `/pending` | Tüm siparişlerde onay bekleyen fotoğraflar |

Ekran kuralları ve davranışların ayrıntısı: `web/docs/ui-spec.md` (yerel referans belge, git dışında).

## Rapor (`server/src/report/`)

PDF (pdfmake) ve Excel (exceljs) aynı rapor modelinden ve aynı yerleşim kurallarından (`layout.js`) üretilir; içerik
tek yerde belirlenir. Ölçüler referans PL'den alındı. Bilinen farklar ve varsayımlar:

- **Yeşil ID No hücresi** yalnızca 3WA kesicilerde boyanır; kural referans belgeden gözlemlendi, kalite kontrolle
  teyit edilmeli (`layout.js: hasGreenIdNo`).
- PDF Türkçe harfler için Roboto gömer; Excel referanstaki Arial'ı kullanır.
- Excel'de sayfa numarası sayfa üst bilgisindedir (tekrarlanan başlık satırındaki hücre sayfaya göre değişemez).

Üretilen PL dosyaları (`*_PL.pdf`, `*_PL.xlsx`) git'e girmez.

## İkinci okuyucu (OCR)

`ocr-service/` PaddleOCR'yi tek bir HTTP ucu arkasında çalıştırır; alan eşleştirmesi Node tarafındadır. Görsel modelle
paralel çalışır, skoru yükseltir ya da çelişkide düşürür, model okuyamadığında öneri verir. Kapalıyken uygulama
yalnızca görsel modelle çalışır.

```bash
# Yerel (geliştirme; Python 3.12)
cd ocr-service
python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt
PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK=True .venv/bin/uvicorn app:app --port 8001

# Docker (linux/amd64)
docker compose --profile ocr up -d
```

Docker imajı henüz bir amd64 makinede doğrulanmadı; Apple Silicon'da emülasyon altında çalışmıyor. Saha
fotoğraflarında ID No %93, In %91, MLFB %71 birebir okundu, desene uyan yanlış okuma hiç olmadı; sarı etiket
okunamadığı için skora sinyal vermez. Ayrıntı: `server/scripts/ocr-measurement.md`.

## Yol haritası

- Trafo ve röle etiketleri için okuma (PaddleOCR bu etiketleri de okuyor; ölçülmesi gerekiyor).
- Okumayı yükleme isteğinden ayırıp arka plana almak: görsel model 120 sn'ye kadar sürebiliyor.
- Kimlik doğrulama: onaylayan ve düzelten kullanıcı kayda yazılmalı.
- Saha çekim prosedürü: etiket düz karşıdan ve kareyi dolduracak yakınlıkta; zor karelerin asıl çözümü budur.
