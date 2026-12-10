import { EntitySchema } from 'typeorm';

export const Order = new EntitySchema({
  name: 'Order',
  tableName: 'orders',
  columns: {
    id: { type: 'int', primary: true, generated: 'increment' },
    orderNo: { type: 'nvarchar', length: 50, unique: true },
    createdAt: { type: 'datetime2', createDate: true },
  },
  relations: {
    panels: { type: 'one-to-many', target: 'Panel', inverseSide: 'order' },
  },
});
