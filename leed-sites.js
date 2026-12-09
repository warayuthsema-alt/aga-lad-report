/* ค่าตั้งต้นของรายงาน LEED IPM (แก้เพิ่มได้ที่แท็บ "ตั้งค่า" ของแต่ละหน้า — ค่าที่บันทึกจะเก็บใน Supabase lad_sites และทับค่าในไฟล์นี้) */
"use strict";
/* รายการสารเคมีตั้งต้น: name, active, reg (เลขทะเบียน วอส.), form (รูปแบบ), cat 'least' = Least-toxic ตามนิยาม LEED | 'non' = Non least-toxic, pest */
const LEED_CHEM_DEF = [
  { name: 'เซกีลร่า (Gel bait)', active: 'อินด๊อกซาคาร์บ', reg: '', form: 'เจลเหยื่อ หยอดตามรอยแยก / Crack & crevice gel bait', cat: 'least', pest: 'แมลงสาบ / Cockroach' },
  { name: 'เหยื่อกำจัดมด (Ant bait)', active: '', reg: '', form: 'เหยื่อในภาชนะปิด / Contained bait', cat: 'least', pest: 'มด / Ant' },
  { name: 'โบมาดิโอการ์ด', active: 'โบรมาดิโอโลน', reg: '', form: 'เหยื่อในกล่องล็อกกันเปิด / Tamper-resistant bait station', cat: 'least', pest: 'หนู / Rodent' },
  { name: 'กาวดักหนู / Glue board', active: '-', reg: '-', form: 'อุปกรณ์ไม่ใช้สารเคมี / Non-chemical device', cat: 'least', pest: 'หนู / Rodent' },
  { name: 'พรีแม็กซ์ 250 อีซี', active: 'ไซเปอร์เมทริน', reg: '', form: 'ฉีดพ่น / Spray', cat: 'non', pest: 'มด แมลงสาบ / Ant, Cockroach' },
  { name: 'เฟนโดน่า 10 เอสซี', active: 'อัลฟา-ไซเปอร์เมทริน', reg: '', form: 'ฉีดพ่น / Residual spray', cat: 'non', pest: 'ยุง แมลงวัน / Mosquito, Fly' }
];
const LEED_AREAS_DEF = ['ห้องขยะ / Garbage room', 'ห้องเครื่อง-งานระบบ / M&E room', 'ที่จอดรถ / Car park', 'ล็อบบี้-โถงลิฟต์ / Lobby & lift hall', 'ห้องน้ำ / Restroom', 'แพนทรี-ร้านอาหาร / Pantry & F&B', 'ลานจอดรับส่งของ / Loading dock', 'ภายนอกอาคาร-ภูมิทัศน์ / Exterior & landscape'];
const LEED_DEV_DEF = [
  { type: 'กล่องเหยื่อหนู / Rodent bait station', area: 'รอบอาคาร / Perimeter', total: 20 },
  { type: 'กาวดักหนู / Rodent glue board', area: 'ภายในอาคาร / Interior', total: 10 },
  { type: 'บ้านแมลงสาบ / Cockroach monitor', area: 'ห้องขยะ-แพนทรี / Garbage & pantry', total: 10 },
  { type: 'เครื่องดักแมลง / Insect light trap', area: 'ลานจอดรับส่งของ / Loading dock', total: 2 }
];
const LEED_COMMON = {
  title: 'LEED IPM Report', leed: 'LEED O+M · EQ Credit: Integrated Pest Management',
  preparer: 'นางสาว พรไพลิน ไคร้ชม', preparerEN: 'Ms. Pornpailin Khraichom', preparerTitle: 'หัวหน้างานสาขาลาดพร้าว / Service Supervisor',
  coordinator: '', coordinatorTitle: 'ผู้ประสานงาน IPM ของอาคาร / Building IPM Coordinator',
  notifyBefore: 72, notifyAfter: 24, emergencyHours: 24, yearStart: 1, svcTime: '',
  notifyMethod: 'ประกาศที่บอร์ด/ลิฟต์ และอีเมลถึงผู้เช่า / Notice board, lift lobby & e-mail to tenants',
  bait: { st: [], cap: 2 }, layouts: [], techs: [], areas: LEED_AREAS_DEF, devices: LEED_DEV_DEF, chems: LEED_CHEM_DEF
};
const LEED_SITES = {
  'leed-rasa': Object.assign({}, LEED_COMMON, {
    title: 'LEED IPM Report · รสา ทาวเวอร์',
    client: 'บริษัท รสา ทาวเวอร์ จำกัด', clientEN: 'Rasa Tower Co., Ltd.', building: 'อาคารรสา ทาวเวอร์ / Rasa Tower',
    contracts: ['CT26-0001525'], pests: 'ปลวก มด แมลงสาบ หนู ยุง แมลงวัน / Termite, Ant, Cockroach, Rodent, Mosquito, Fly'
  }),
  'leed-aia': Object.assign({}, LEED_COMMON, {
    title: 'LEED IPM Report · AIA Connect Ratchada',
    client: 'AIA Connect Ratchada', clientEN: 'AIA Connect Ratchada', building: 'อาคาร AIA Connect รัชดา / AIA Connect Ratchada',
    contracts: [], pests: 'มด แมลงสาบ หนู / Ant, Cockroach, Rodent',
    devices: [{ type: 'กล่องเหยื่อพิษกำจัดหนู / Rodent bait station (จุดที่ 1–40)', area: 'รอบอาคาร / Building perimeter', total: 40 }],
    bait: { st: Array.from({ length: 40 }, (_, i) => 'จุดที่ ' + (i + 1) + ' / Station ' + (i + 1)), cap: 2 },
    layouts: [{ id: 'img/aia-layout.jpg', label: 'แผนผังตำแหน่งกล่องเหยื่อพิษกำจัดหนู / Rodent Bait Station Location Plan', o: 'L' }]
  })
};
