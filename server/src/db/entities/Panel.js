import { EntitySchema } from 'typeorm';
import { booleanTransformer } from '../transformers.js';

// Pano numaraları siparişler arasında tekrar eder ("TEK H. PANO: 10"),
// bu yüzden benzersizlik sipariş + pano no ikilisi üzerindedir.
export const Panel = new EntitySchema({
  name: 'Panel',
  tableName: 'panels',
  columns: {
    id: { type: 'int', primary: true, generated: 'increment' },
    orderId: { type: 'int' },
    panelNo: { type: 'nvarchar', length: 50 },
    // Rapordaki sıra
    position: { type: 'int', nullable: true },
    // "PRİMER LİSTEYE YAZILACAK CİHAZ YOKTUR." satırı için
    isEmpty: { type: 'bit', default: false, transformer: booleanTransformer },
    // Pano etiketindeki diğer bilgiler (LOT, PANO SIRA, TEK H. TİPİK)
    lot: { type: 'nvarchar', length: 50, nullable: true },
    panoSira: { type: 'nvarchar', length: 50, nullable: true },
    typical: { type: 'nvarchar', length: 50, nullable: true },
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
