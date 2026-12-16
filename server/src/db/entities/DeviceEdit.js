import { EntitySchema } from 'typeorm';

// A value of an approved device changed by hand ("Düzenle"), with the value it replaced and when. There is no
// sign-in yet, so no user: the time is what makes the change traceable. A field whose current value is the one
// its latest edit wrote reads "Elle düzeltildi" instead of the note of the photo it was first read from.
export const DeviceEdit = new EntitySchema({
  name: 'DeviceEdit',
  tableName: 'device_edits',
  columns: {
    id: { type: 'int', primary: true, generated: 'increment' },
    deviceId: { type: 'int' },
    key: { type: 'nvarchar', length: 50 },
    previousValue: { type: 'nvarchar', length: 500, nullable: true },
    value: { type: 'nvarchar', length: 500, nullable: true },
    editedAt: { type: 'datetime2' },
  },
  indices: [{ name: 'IX_device_edits_deviceId', columns: ['deviceId'] }],
  relations: {
    device: {
      type: 'many-to-one',
      target: 'Device',
      inverseSide: 'edits',
      joinColumn: { name: 'deviceId' },
      onDelete: 'CASCADE',
    },
  },
});
