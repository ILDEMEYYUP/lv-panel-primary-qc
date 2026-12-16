import { EntitySchema } from 'typeorm';

// Onaylanmış cihaz kaydı. Aynı cihaza ait birden fazla fotoğraf (ön yüz, yan yüz, etiket)
// mergeKey üzerinden tek kayıtta birleşir: kesicide ID No, trafolarda seri numarası.
// Benzersizlik tür + mergeKey ikilisindedir: farklı üreticilerin seri numaraları çakışabilir,
// bir akım trafosu ile bir rölenin aynı numarası iki cihazı birleştirmemeli.
export const Device = new EntitySchema({
  name: 'Device',
  tableName: 'devices',
  columns: {
    id: { type: 'int', primary: true, generated: 'increment' },
    panelId: { type: 'int' },
    deviceType: { type: 'nvarchar', length: 40 },
    mergeKey: { type: 'nvarchar', length: 100 },
    // Pano içi tanımlar: kesicide tag QA1 + designation MCB01; CT/VT/rölede yalnızca designation (BC01, TB244, XG101)
    tag: { type: 'nvarchar', length: 50, nullable: true },
    designation: { type: 'nvarchar', length: 50, nullable: true },
    // Sarı etiketten fotoğrafla okunan ham metin (ör. "-TB244"); tag/designation'dan ayrı tutulur
    yellowLabel: { type: 'nvarchar', length: 200, nullable: true },
    createdAt: { type: 'datetime2', createDate: true },
    updatedAt: { type: 'datetime2', updateDate: true },
  },
  uniques: [{ name: 'UQ_devices_type_mergeKey', columns: ['deviceType', 'mergeKey'] }],
  indices: [{ name: 'IX_devices_panelId', columns: ['panelId'] }],
  relations: {
    panel: {
      type: 'many-to-one',
      target: 'Panel',
      joinColumn: { name: 'panelId' },
      onDelete: 'CASCADE',
    },
    fields: { type: 'one-to-many', target: 'DeviceField', inverseSide: 'device', cascade: ['insert'] },
    images: { type: 'one-to-many', target: 'Image', inverseSide: 'device' },
    edits: { type: 'one-to-many', target: 'DeviceEdit', inverseSide: 'device' },
  },
});
