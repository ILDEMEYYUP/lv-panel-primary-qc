const sizeFormat = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });

export function formatSize(bytes) {
  if (bytes == null) return '';
  if (bytes < 1024 * 1024) return `${sizeFormat.format(bytes / 1024)} KB`;
  return `${sizeFormat.format(bytes / 1024 / 1024)} MB`;
}
