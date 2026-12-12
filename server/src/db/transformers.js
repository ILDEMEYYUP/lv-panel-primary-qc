// MSSQL bit kolonu sürücüye göre 0/1 (veya '0'/'1') dönebilir; `if (panel.isEmpty)` 0 için
// doğru çalışsa da '0' için her zaman true olur. Okurken gerçek boolean'a çevrilir.
export const booleanTransformer = {
  to: (value) => value,
  from: (value) => (value == null ? value : Boolean(Number(value))),
};
