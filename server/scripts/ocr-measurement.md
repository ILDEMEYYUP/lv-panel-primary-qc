# OCR ölçümü — ikinci okuyucu

Saha fotoğraflarında (27 kare, `reference/photos/`) OCR'nin kesici alanlarını ne kadar doğru okuduğu.
Ölçüm aracı `scripts/ocr-trial.js`; beklenen değerler `scripts/ocr-ground-truth.json` (git dışında, gerçek ID
numaraları içerir), ayrıntılı sonuç `scripts/ocr-trial-results*.csv` (git dışında). Bu dosyada değer yoktur,
yalnızca sayılar.

## Yöntem

- Her kare için yalnızca o karede görünen alanların beklenen değeri vardır; `null` "bu karede yok" demektir,
  ıskalama sayılmaz ve oranlara girmez. 27 karenin 26'sında en az bir beklenen değer var.
- **Birebir**: OCR metninde alanın deseniyle (`deviceTypes.js`) eşleşen bir değer beklenenle aynı. Boşluk her iki
  tarafta yok sayılır (`1000 A` = `1000A`).
- **Yalnız bulanık**: desene uyan aday yok, ama metinde beklenen değere uzunluğa göre ölçeklenen düzenleme
  uzaklığında (`floor(uzunluk / 8)`) bir dizi var.
- **Yanlış ama desene uygun**: desene uyan aday var ama hiçbiri beklenen değil. Skorda "OCR farklı okudu"
  olurdu — en tehlikeli hata türü budur.
- Fotoğraf yükleme akışındaki haliyle gönderilir: EXIF yönü uygulanmış, kırpma yok.

## PaddleOCR (ocr-service/, PP-OCR) — kilitli sonuç

| Alan | Beklenen | Birebir | Yalnız bulanık | Yanlış ama desene uygun | Bulunamadı |
|---|---|---|---|---|---|
| productCode (3WA / MLFB) | 7 | 5/7 (%71) | 2 | 0 | 0 |
| idNo | 15 | 12/15 (%80) | 0 | 0 | 3 |
| yellowLabel | 14 | 0/14 (%0) | 4 | 0 | 10 |
| ratedCurrent (In) | 11 | 10/11 (%91) | 0 | 0 | 1 |

Süre: ortanca 9,2 sn, en çok 15,7 sn (Apple Silicon CPU, yerel Python venv; Docker'da ve sunucuda farklı olabilir).

Zor kareler, ortalamanın içinde kaybolmasın diye ayrıca:

| Kare | Durum | productCode | idNo | ratedCurrent |
|---|---|---|---|---|
| (8) | etiket karede çok küçük | — | — | — |
| (9) | 90° dönük | yalnız bulanık | — | birebir |
| (16) | bulanık | yalnız bulanık | bulunamadı | — |

"—": bu karede beklenen değer yok. (8)'in hiçbir alanı için beklenen değer girilmedi; puanlanmadı.

Gözlemler:

- Dört alanın hiçbirinde desene uyan yanlış okuma yok. "OCR farklı okudu → skor en fazla 45" kuralı bu sette
  hiç yanlışlıkla devreye girmezdi.
- ID No'nun bulunamadığı 3 kare: ikisi kesicinin değer plakasındaki küçük "ID-No." yazısı, biri bulanık kare.
- In değerinin boşluk normalleştirmesinden önceki sonucu 4/11'di: OCR değeri "In max 1000 A" diye, A'dan önce
  boşlukla okuyor. Sayı 11 karenin 10'unda doğru.
- **Sarı etiket sinyal vermez.** Kesicinin sarı etiketi küçük bir etikette iki kısa satırdır ve çoğu zaman
  kesicinin anahtarları önüne düşer; OCR genelde yalnızca bir satırı (`-QA1` gibi) ya da bozuk bir parçasını
  okudu. Kısmi okuma "uyuşma" gibi görüneceği için alan ölçülür ama skora sinyal vermez.

## tesseract.js ile karşılaştırma

tesseract.js yalnızca ilk 5 etiketli karede (beklenen değeri o zaman bilinen kareler) ölçüldü; aynı 5 kare:

| Motor | productCode birebir | idNo birebir | Yanlış ama desene uygun | Süre (ortanca) |
|---|---|---|---|---|
| tesseract.js, tek ayar | 0/5 | 0/5 | 0 | 7,4 sn |
| tesseract.js, renk kırpma + ayar taraması | 1/5 | 2/5 | **1** (ID No) | 25 sn |
| PaddleOCR | **5/5** | **5/5** | 0 | 9,5 sn |

tesseract.js'te sorun tespitti: etiket kesicinin açık gri gövdesine yapışık, renk taramasıyla ayrılamıyor; tüm
kare okununca sonuç ölçeğe ve sayfa bölütlemeye çok duyarlı. Ayrıca bir karede desene uyan ama yanlış bir ID No
okudu; bu yüzden yedek okuyucu olarak da bağlanmadı. Kod ölçüm aracı olarak `scripts/tesseract/` altında.
PaddleOCR metin bölgesini kendisi buluyor ve yönü düzeltiyor; kırpma gerekmiyor.

## Skora etkisi (src/extraction/score.js)

Yalnızca `deviceTypes.js`'te `ocr: true` olan alanlar: `idNo`, `productCode`, `ratedCurrent`.

| Durum | Etki | Not |
|---|---|---|
| OCR görsel modelle aynı değeri okudu | +30 | — |
| OCR desene uyan farklı bir değer okudu | skor en fazla 45 | OCR farklı okudu: {model} / {OCR} |
| Görsel model okuyamadı, OCR tek aday buldu | öneri olarak doldurulur, skor 40 | Yalnızca OCR okudu — doğrula |
| OCR bir şey bulamadı / çalışmıyor | değişiklik yok | — |
