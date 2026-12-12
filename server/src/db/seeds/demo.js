// Paylaşılabilir demo sipariş: yapısı referans PL ile aynıdır (16 pano, pano 3 boş, pano 13 yalnızca
// akım trafosu), müşteriye ait değerler uydurmadır. ID No ve seri numaraları sırayla verilir.
// MLFB ve pano tipi açık katalog bilgisi olduğu için gerçek bırakılmıştır.
import { breaker, currentTransformer, relay, voltageTransformer } from './devices.js';

let idNoSeq = 260000000001;
let serialSeq = 26000001;
const nextIdNo = () => `OE/${idNoSeq++}`;
const nextSerial = () => String(serialSeq++);

const cb = (designation, ratedCurrent, productCode, productOptions) =>
  breaker({ designation, ratedCurrent, idNo: nextIdNo(), productCode, productOptions });
const ct = (designation) => currentTransformer(designation, nextSerial());
const rl = (designation) => relay(designation, nextSerial());

export default {
  orderNo: '7024000001',
  customer: 'DEMO-MSB01',
  cubicleType: 'S8 SIVACON',
  controlledBy: null,
  panels: [
    { panelNo: '1', devices: [cb('MCB01', '5000A', '3WA1350-5FE61-8EA4', 'Z C11 D80 F40 R30 R55'), rl('XG101')] },
    { panelNo: '2', devices: [cb('MCB02', '5000A', '3WA1350-5FE61-8EA4', 'Z C11 D80 F40 R30 R55'), ct('BC02')] },
    { panelNo: '3', isEmpty: true, devices: [] },
    {
      panelNo: '4',
      devices: [cb('FCB01', '2500A', '3WA1225-4FE02-0AA0', 'Z D80 F40'), ct('BC01'), ct('BC03'), ct('BC04'), rl('XG104')],
    },
    { panelNo: '5', devices: [cb('FCB02', '2500A', '3WA1225-4FE02-0AA0', 'Z D80 F40')] },
    { panelNo: '6', devices: [cb('FCB03A', '1000A', '3WA1110-4AE02-0AA0', 'Z D80 F40'), rl('XG106')] },
    { panelNo: '7', devices: [cb('FCB03B', '1000A', '3WA1110-4AE02-0AA0', 'Z D80 F40')] },
    {
      panelNo: '8',
      devices: [cb('MBB01', '5000A', '3WA1350-5FE61-1AA0', 'Z D80 F40 R08 S08'), voltageTransformer('TB244', nextSerial(), '-TB244')],
    },
    { panelNo: '9', devices: [cb('UOB02', '2500A', '3WA1225-4FE02-0AA0', 'Z D80 F40')] },
    { panelNo: '10', devices: [cb('UOB01', '2500A', '3WA1225-4FE02-0AA0', 'Z D80 F40'), rl('XG110')] },
    {
      panelNo: '11',
      devices: [cb('LBB01', '5000A', '3WA1350-5FE61-1AA4', 'Z B40 D80 F40 R30'), ct('BC01'), ct('BC02'), ct('BC03')],
    },
    { panelNo: '12', devices: [cb('MIB01', '5000A', '3WA1350-5FE61-1AA0', 'Z D80 F40 R08 S08'), ct('BC02_T'), rl('XG112')] },
    { panelNo: '13', devices: [ct('BC01_T'), ct('BC03_T')] },
    { panelNo: '14', devices: [cb('FCB04', '5000A', '3WA1350-5FE61-0AA0', 'Z B40 D80 F40 R30')] },
    { panelNo: '15.MA001', devices: [cb('FCB05', '250A', '3VA2225-6HN32-0AA0'), rl('XG115')] },
    { panelNo: '15.PA001', devices: [cb('FCB06', '400A', '3VA2340-6HN32-0AA0')] },
  ],
};
