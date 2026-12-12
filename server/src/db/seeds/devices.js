// Seed dosyalarında cihaz tanımlamak için yardımcılar. tag / designation / yellowLabel cihazın
// kendi kolonlarıdır; fields device_fields tablosuna gider.

// Kesici: PL'de "QA1 / MCB01" iki satır → tag QA1, designation MCB01.
// yellowLabel fotoğraftan okunan ham metindir; fotoğraf olmadan boş kalır.
export function breaker({ designation, ratedCurrent, idNo, productCode, productOptions = null, tag = 'QA1' }) {
  return {
    deviceType: 'circuit_breaker',
    mergeKey: idNo,
    tag,
    designation,
    yellowLabel: null,
    fields: { idNo, ratedCurrent, productCode, productOptions },
  };
}

// Akım trafosu: PL'de designation (BC01) ve seri no yan yana.
export function currentTransformer(designation, serialNumber) {
  return {
    deviceType: 'current_transformer',
    mergeKey: serialNumber,
    designation,
    yellowLabel: null,
    fields: { serialNumber },
  };
}

export function voltageTransformer(designation, serialNumber, yellowLabel = null) {
  return {
    deviceType: 'voltage_transformer',
    mergeKey: serialNumber,
    designation,
    yellowLabel,
    fields: { serialNumber },
  };
}

// "Relay No / Sayaç No" kolonu: XG101:0422510452 → designation XG101, seri no 0422510452.
export function relay(designation, serialNumber) {
  return {
    deviceType: 'relay',
    mergeKey: serialNumber,
    designation,
    yellowLabel: null,
    fields: { serialNumber },
  };
}
