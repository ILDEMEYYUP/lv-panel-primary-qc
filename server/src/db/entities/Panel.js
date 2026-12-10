import { EntitySchema } from 'typeorm';

// Pano numaraları siparişler arasında tekrar eder ("TEK H. PANO: 10"),
// bu yüzden benzersizlik sipariş + pano no ikilisi üzerindedir.
export const Panel = new EntitySchema({
  name: 'Panel',
  tableName: 'panels',
  columns: {
    id: { type: 'int', primary: true, generated: 'increment' },
    orderId: { type: 'int' },
    panelNo: { type: 'nvarchar', length: 50 },
    createdAt: { type: 'datetime2', createDate: true },
  },
  uniques: [{ name: 'UQ_panels_order_panelNo', columns: ['orderId', 'panelNo'] }],
  relations: {
    order: {
      type: 'many-to-one',
      target: 'Order',
      inverseSide: 'panels',
      joinColumn: { name: 'orderId' },
      onDelete: 'CASCADE',
    },
  },
});
