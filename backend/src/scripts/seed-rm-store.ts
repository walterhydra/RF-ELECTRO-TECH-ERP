import { PrismaClient, RoleCode } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

export const RM_CATEGORIES = [
  { code: 'RFMS1', name: 'RAW MATERIAL', sortOrder: 1, description: 'Copper clad laminates, prepreg, copper foil, core boards' },
  { code: 'RFMS2', name: 'CNC DEP MATERIAL', sortOrder: 2, description: 'Drill bits, slot bits, router bits, cutter blades, CNC consumables' },
  { code: 'RFMS3', name: 'CHEMICAL', sortOrder: 3, description: 'Etchants, plating solutions, developers, strippers, acids' },
  { code: 'RFMS4', name: 'MAINTENANCE', sortOrder: 4, description: 'Spare parts, bearings, sensors, motors, belts, tools' },
  { code: 'RFMS5', name: 'HOUSE KEEPING', sortOrder: 5, description: 'Cleaning supplies, wipers, disinfectants, floor care' },
  { code: 'RFMS6', name: '4M PE', sortOrder: 6, description: 'Process engineering jigs, fixtures, tooling, calibration items' },
  { code: 'RFMS7', name: 'PCB LAB', sortOrder: 7, description: 'Microsection resins, lab glassware, testing reagents' },
  { code: 'RFMS8', name: 'CONSUMABLES', sortOrder: 8, description: 'Tapes, gloves, filters, solder mask inks, legend inks, packing' },
  { code: 'RFMS9', name: 'STATIONERY', sortOrder: 9, description: 'Paper, markers, labels, files, printer toners, registers' },
  { code: 'RFMS10', name: 'OTHER MATERIAL', sortOrder: 10, description: 'Miscellaneous inventory materials' },
];

export const PROCESS_DEPARTMENTS = [
  'SHEARING',
  'DRILLING',
  'CIRCUIT PRINT & ETCH',
  'CCD',
  'AVI / QC',
  'MASKING PRINT',
  'LEGEND PRINT',
  'TOOL',
  'ROUTING',
  'V-CUT',
  'BBT',
  'OSP',
  'LACQUER',
  'HAL',
  'FQC (AI)',
  'PDI-AQL',
  'PACKING',
  'DISPATCH',
  'DRILL QC',
  'DML LINE',
  'PIT',
  'PLATING',
  'ETCHING',
  'AVI',
  'SS QC',
  'PISM',
  'PISM QC',
  'PCC',
  'CAM',
  'MAINTENANCE',
  'MARKETING',
  'ETP',
];

export const SUPPLIER_SCORE_WEIGHTS = [
  { paramKey: 'lot_acceptance_rate', label: 'Lot Acceptance Rate', weightPct: 25, description: 'Accepted lots / Received lots × 100' },
  { paramKey: 'rejection_pct', label: 'Rejection Percentage', weightPct: 20, description: 'Lower rejection % earns higher score' },
  { paramKey: 'iso_iatf_cert', label: 'ISO & IATF Certificate', weightPct: 10, description: 'Valid ISO and IATF certification status' },
  { paramKey: 'field_failure', label: 'Field Failure / Process Disruption', weightPct: 15, description: 'Fewer production disruptions earns higher score' },
  { paramKey: 'short_quantity', label: 'Short Quantity', weightPct: 10, description: 'Ordered vs received qty compliance' },
  { paramKey: 'response_rate', label: 'Response Rate (Issues)', weightPct: 10, description: 'Supplier CAPA response compliance' },
  { paramKey: 'mtc_submission', label: 'MTC Report Submission', weightPct: 10, description: 'Material Test Certificate submission compliance' },
];

async function main() {
  console.log('Seeding RM Store categories, 32 process departments, scoring weights, roles, and dedicated login IDs...');

  // 1. Seed RFMS1–RFMS10 categories
  for (const cat of RM_CATEGORIES) {
    await prisma.rmCategory.upsert({
      where: { code: cat.code },
      update: { name: cat.name, sortOrder: cat.sortOrder, description: cat.description, isActive: true },
      create: cat,
    });
  }
  console.log(`Seeded ${RM_CATEGORIES.length} RM categories (RFMS1–RFMS10).`);

  // 1B. Seed all 32 required process departments
  for (const deptName of PROCESS_DEPARTMENTS) {
    await prisma.department.upsert({
      where: { name: deptName },
      update: { isActive: true },
      create: { name: deptName, description: `Process Department: ${deptName}` },
    });
  }
  console.log(`Seeded ${PROCESS_DEPARTMENTS.length} process departments.`);

  // 1C. Seed configurable Supplier Performance Scoring weightages (never hardcoded in scoring math)
  for (const w of SUPPLIER_SCORE_WEIGHTS) {
    await prisma.rmSupplierScoreConfig.upsert({
      where: { paramKey: w.paramKey },
      update: {},
      create: w,
    });
  }
  console.log(`Seeded ${SUPPLIER_SCORE_WEIGHTS.length} configurable supplier scoring weightages.`);

  // 2. Ensure departments exist
  const securityDept = await prisma.department.upsert({
    where: { name: 'Security' },
    update: {},
    create: { name: 'Security', description: 'Factory Gate Entry & Material Security' },
  });
  const rmStoreDept = await prisma.department.upsert({
    where: { name: 'RM Store' },
    update: {},
    create: { name: 'RM Store', description: 'Raw Material Store & Inventory Control' },
  });
  const qaDept = await prisma.department.upsert({
    where: { name: 'Quality Assurance' },
    update: {},
    create: { name: 'Quality Assurance', description: 'Quality Control & IQC Inspection' },
  });
  const purchaseDept = await prisma.department.upsert({
    where: { name: 'Purchase' },
    update: {},
    create: { name: 'Purchase', description: 'Material Procurement & Hold/Reject/Deviation Approvals' },
  });

  // 3. Ensure new RM Store roles exist
  const roles = [
    { name: RoleCode.SECURITY_GUARD, description: 'Security Gate Entry (Edit Gate Entry only, View all RM Store)' },
    { name: RoleCode.STORE_KEEPER, description: 'RM Store Keeper (Verify receipts, Issue/Return, Masters, Scrap, PR)' },
    { name: RoleCode.IQC_INSPECTOR, description: 'Incoming Quality Control Inspector (Edit IQC only, View all RM Store)' },
    { name: RoleCode.PURCHASE_OFFICER, description: 'Purchase Team (Approve Hold / Rejection / Deviation on Gate Entry issues)' },
  ];
  const roleMap = new Map<RoleCode, string>();
  for (const r of roles) {
    const rec = await prisma.role.upsert({
      where: { name: r.name },
      update: { description: r.description },
      create: r,
    });
    roleMap.set(r.name, rec.id);
  }

  // 4. Create dedicated login accounts only if absent (never overwrite existing passwords)
  const accounts = [
    {
      name: 'Security Gate Officer',
      email: 'security@rfelectro.com',
      phone: '+919876500001',
      pin: '3001',
      roleCode: RoleCode.SECURITY_GUARD,
      departmentId: securityDept.id,
    },
    {
      name: 'RM Store Keeper',
      email: 'store@rfelectro.com',
      phone: '+919876500002',
      pin: '3002',
      roleCode: RoleCode.STORE_KEEPER,
      departmentId: rmStoreDept.id,
    },
    {
      name: 'IQC Inspector',
      email: 'iqc@rfelectro.com',
      phone: '+919876500003',
      pin: '3003',
      roleCode: RoleCode.IQC_INSPECTOR,
      departmentId: qaDept.id,
    },
    {
      name: 'Purchase Officer',
      email: 'purchase@rfelectro.com',
      phone: '+919876500004',
      pin: '3004',
      roleCode: RoleCode.PURCHASE_OFFICER,
      departmentId: purchaseDept.id,
    },
  ];

  for (const acc of accounts) {
    const existing = await prisma.user.findUnique({ where: { email: acc.email } });
    if (!existing) {
      await prisma.user.create({
        data: {
          name: acc.name,
          email: acc.email,
          phone: acc.phone,
          passwordHash: bcrypt.hashSync(acc.pin, 10),
          roleId: roleMap.get(acc.roleCode)!,
          departmentId: acc.departmentId,
          isActive: true,
        },
      });
      console.log(`Created RM Store user: ${acc.email} (${acc.roleCode})`);
    } else {
      console.log(`Existing user preserved: ${acc.email}`);
    }
  }

  console.log('RM Store seed complete.');
}

main()
  .catch((err) => {
    console.error('RM Store seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
