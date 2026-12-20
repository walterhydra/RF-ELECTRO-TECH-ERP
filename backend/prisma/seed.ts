import { PrismaClient, RoleCode } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { CATEGORY_FLOW_DEFINITIONS, M_FLOW_EXTRA_STAGES } from '../src/common/utils/job-category.util';

const prisma = new PrismaClient();

// Hash helper for default seed passwords
function hashPassword(password: string): string {
  return bcrypt.hashSync(password, 10);
}

async function main() {
  console.log('🌱 Starting database seeding for PCB Manufacturing ERP...');

  // 1. Departments
  const departments = [
    { name: 'Admin & IT', description: 'System administration and IT support' },
    { name: 'Sales & Planning', description: 'Customer PO entry, job card launch, and planning' },
    { name: 'Production & Engineering', description: 'Product engineering, CAM, and floor manufacturing' },
    { name: 'Quality Assurance', description: 'In-process QC, AOI, and rejection sign-off' },
    { name: 'Stores & Dispatch', description: 'Finished goods inventory, packing, and gate dispatch' },
    { name: 'Accounts & MIS', description: 'Financial reports and MIS read-only views' },
  ];

  const deptMap: Record<string, string> = {};
  for (const dept of departments) {
    const created = await prisma.department.upsert({
      where: { name: dept.name },
      update: {},
      create: dept,
    });
    deptMap[dept.name] = created.id;
  }
  console.log('✅ Seeded 6 Departments');

  // 2. Roles
  const roles = Object.values(RoleCode);
  const roleMap: Record<string, string> = {};
  for (const roleName of roles) {
    const created = await prisma.role.upsert({
      where: { name: roleName },
      update: {},
      create: {
        name: roleName,
        description: `Standard role for ${roleName.replace(/_/g, ' ')}`,
      },
    });
    roleMap[roleName] = created.id;
  }
  console.log(`✅ Seeded ${roles.length} Roles`);

  // 2b. Permissions & Role-Permission bindings (prevents 403 lockouts for non-SUPER_ADMIN roles)
  const permissionKeys = [
    'job_cards.manage',
    'master_data.manage',
    'pos.manage',
    'production.manage',
    'production.stage_update',
    'production.view',
    'reports.view',
    'sales.manage',
    'sales.po.manage',
    'sales.po.view',
    'settings.manage',
    'system.manage',
    'users.manage',
  ];
  const permMap: Record<string, string> = {};
  for (const key of permissionKeys) {
    const perm = await prisma.permission.upsert({
      where: { key },
      update: {},
      create: { key, description: `Permission: ${key}` },
    });
    permMap[key] = perm.id;
  }

  const rolePermissions: Partial<Record<RoleCode, string[]>> = {
    SUPER_ADMIN: permissionKeys,
    PRODUCTION_PLANNER: [
      'job_cards.manage',
      'master_data.manage',
      'pos.manage',
      'production.manage',
      'production.stage_update',
      'production.view',
      'reports.view',
      'sales.manage',
      'sales.po.manage',
      'sales.po.view',
    ],
    QC_OFFICER: ['production.view', 'production.manage', 'production.stage_update', 'reports.view'],
    STORE_DISPATCH: ['production.view', 'production.manage', 'sales.po.view', 'sales.po.manage', 'reports.view'],
    PROCESS_OPERATOR: ['production.view', 'production.stage_update'],
    MIS_VIEWER: ['production.view', 'sales.po.view', 'reports.view'],
  };

  for (const [roleCode, keys] of Object.entries(rolePermissions)) {
    const roleId = roleMap[roleCode];
    if (!roleId || !keys) continue;
    for (const key of keys) {
      const permissionId = permMap[key];
      if (!permissionId) continue;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId, permissionId } },
        update: {},
        create: { roleId, permissionId },
      });
    }
  }
  console.log(`✅ Seeded ${permissionKeys.length} Permissions & Role-Permission mappings`);

  // 3. Process Stages (Standard 20-Stage Double Sided PCB Flow for PF-01)
  const stages = [
    { name: '1. SHEARING', defaultOrder: 1, code: 'SHR', description: 'Cutting and Shearing' },
    { name: '2. DRILLING', defaultOrder: 2, code: 'DRL', description: 'CNC Drilling' },
    { name: '3. DRL-QC', defaultOrder: 3, code: 'DRL-QC', description: 'Drilling Quality Control' },
    { name: '4. DML', defaultOrder: 4, code: 'DML', description: 'Direct Metallization Line' },
    { name: '5. PIT', defaultOrder: 5, code: 'PIT', description: 'Photo Image Transfer' },
    { name: '6. PIT-QC', defaultOrder: 6, code: 'PIT-QC', description: 'Photo Image Quality Control' },
    { name: '7. PLATING', defaultOrder: 7, code: 'PLT', description: 'Pattern & Panel Plating' },
    { name: '8. ETCHING', defaultOrder: 8, code: 'ETC', description: 'Etching Line' },
    { name: '9. PREMASK-QC/AOI', defaultOrder: 9, code: 'PM-QC', description: 'Premask QC & Automated Optical Inspection' },
    { name: '10. PISM', defaultOrder: 10, code: 'PISM', description: 'Photo Imageable Solder Mask' },
    { name: '11. PISM-QC', defaultOrder: 11, code: 'PISM-QC', description: 'Solder Mask Quality Control' },
    { name: '12. LEGEND PRINT', defaultOrder: 12, code: 'LGD', description: 'Legend / Silkscreen Printing' },
    { name: '13. HASL', defaultOrder: 13, code: 'HASL', description: 'Hot Air Solder Leveling' },
    { name: '14. HASL-QC', defaultOrder: 14, code: 'HASL-QC', description: 'HASL Quality Control' },
    { name: '15. ROUTING', defaultOrder: 15, code: 'RTE', description: 'CNC Routing' },
    { name: '16. VG', defaultOrder: 16, code: 'VG', description: 'V-Grooving' },
    { name: '17. BBT', defaultOrder: 17, code: 'BBT', description: 'Bare Board Testing / E-Test' },
    { name: '18. FQC (AI)', defaultOrder: 18, code: 'FQC', description: 'Final Quality Control with AI' },
    { name: '19. PDI-AQL', defaultOrder: 19, code: 'PDI', description: 'Pre-Dispatch Inspection AQL' },
    { name: '20. PACKING', defaultOrder: 20, code: 'PKG', description: 'Final Packing & Outbound Dispatch Ready' },
  ];

  const stageMap: Record<string, string> = {};
  for (const stg of stages) {
    const unnumbered = stg.name.replace(/^\d+\.\s*/, '');
    const existing = await prisma.processStage.findFirst({
      where: {
        OR: [
          { name: stg.name },
          { name: unnumbered },
          { code: stg.code },
          { defaultOrder: stg.defaultOrder },
        ],
      },
    });

    let created;
    if (existing) {
      created = await prisma.processStage.update({
        where: { id: existing.id },
        data: stg,
      });
    } else {
      created = await prisma.processStage.create({
        data: stg,
      });
    }
    stageMap[stg.name] = created.id;
    stageMap[unnumbered] = created.id;
    if (stg.code) stageMap[stg.code] = created.id;
  }
  console.log(`✅ Seeded ${stages.length} Process Stages`);

  for (const mStg of M_FLOW_EXTRA_STAGES) {
    const existingM = await prisma.processStage.findFirst({
      where: {
        OR: [{ name: mStg.name }, { code: mStg.code }],
      },
    });
    const createdM = existingM
      ? existingM
      : await prisma.processStage.create({
          data: {
            name: mStg.name,
            code: mStg.code,
            defaultOrder: mStg.order,
            description: mStg.description,
          },
        });
    stageMap[mStg.name] = createdM.id;
    stageMap[mStg.code] = createdM.id;
  }

  // 4. Default Users
  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@rfelectro.com' },
    update: { passwordHash: hashPassword('1001') },
    create: {
      name: 'Super Admin',
      email: 'admin@rfelectro.com',
      phone: '+919876543210',
      passwordHash: hashPassword('1001'),
      roleId: roleMap[RoleCode.SUPER_ADMIN],
      departmentId: deptMap['Admin & IT'],
      isActive: true,
    },
  });

  const plannerUser = await prisma.user.upsert({
    where: { email: 'planner@rfelectro.com' },
    update: { passwordHash: hashPassword('1005') },
    create: {
      name: 'Production Planner',
      email: 'planner@rfelectro.com',
      phone: '+919876543211',
      passwordHash: hashPassword('1005'),
      roleId: roleMap[RoleCode.PRODUCTION_PLANNER],
      departmentId: deptMap['Sales & Planning'],
      isActive: true,
    },
  });

  const operatorUser = await prisma.user.upsert({
    where: { email: 'drilling@rfelectro.com' },
    update: { passwordHash: hashPassword('2002') },
    create: {
      name: 'Drilling Operator',
      email: 'drilling@rfelectro.com',
      phone: '+919876543212',
      passwordHash: hashPassword('2002'),
      roleId: roleMap[RoleCode.PROCESS_OPERATOR],
      departmentId: deptMap['Production & Engineering'],
      assignedStageId: stageMap['DRILLING'],
      isActive: true,
    },
  });

  const qcUser = await prisma.user.upsert({
    where: { email: 'qc@rfelectro.com' },
    update: { passwordHash: hashPassword('1007') },
    create: {
      name: 'Quality Assurance Officer',
      email: 'qc@rfelectro.com',
      phone: '+919876543213',
      passwordHash: hashPassword('1007'),
      roleId: roleMap[RoleCode.QC_OFFICER],
      departmentId: deptMap['Quality Assurance'],
      isActive: true,
    },
  });

  console.log('✅ Seeded 4 Core Users (Admin, Planner, Operator, QC)');

  // 4b. Seed Dedicated Stage Operator Logins for ALL 20 Stages (Passwords 2001 to 2020)
  const stageEmailSlugs: Record<string, string> = {
    'SHEARING': 'stage01.shearing@rfelectro.com',
    'DRILLING': 'stage02.drilling@rfelectro.com',
    'DRL-QC': 'stage03.drlqc@rfelectro.com',
    'DML': 'stage04.dml@rfelectro.com',
    'PIT': 'stage05.pit@rfelectro.com',
    'PIT-QC': 'stage06.pitqc@rfelectro.com',
    'PLATING': 'stage07.plating@rfelectro.com',
    'ETCHING': 'stage08.etching@rfelectro.com',
    'PREMASK-QC/AOI': 'stage09.aoi@rfelectro.com',
    'PISM': 'stage10.pism@rfelectro.com',
    'PISM-QC': 'stage11.pismqc@rfelectro.com',
    'LEGEND PRINT': 'stage12.legend@rfelectro.com',
    'HASL': 'stage13.hasl@rfelectro.com',
    'HASL-QC': 'stage14.haslqc@rfelectro.com',
    'ROUTING': 'stage15.routing@rfelectro.com',
    'VG': 'stage16.vg@rfelectro.com',
    'BBT': 'stage17.bbt@rfelectro.com',
    'FQC (AI)': 'stage18.fqc@rfelectro.com',
    'PDI-AQL': 'stage19.pdi@rfelectro.com',
    'PACKING': 'stage20.packing@rfelectro.com',
  };

  for (const stg of stages) {
    const unnumbered = stg.name.replace(/^\d+\.\s*/, '');
    const stageEmail = stageEmailSlugs[stg.name] || stageEmailSlugs[unnumbered] || `stage${String(stg.defaultOrder).padStart(2, '0')}.${stg.code.toLowerCase()}@rfelectro.com`;
    const isQc = stg.name.includes('QC') || stg.name.includes('AOI') || stg.name.includes('FQC') || stg.name.includes('PDI');
    const roleId = isQc ? roleMap[RoleCode.QC_OFFICER] : roleMap[RoleCode.PROCESS_OPERATOR];
    const deptId = isQc ? deptMap['Quality Assurance'] : deptMap['Production & Engineering'];
    const stagePassword = String(2000 + stg.defaultOrder); // 2001 to 2020

    await prisma.user.upsert({
      where: { email: stageEmail },
      update: {
        assignedStageId: stageMap[stg.name],
        roleId,
        departmentId: deptId,
        passwordHash: hashPassword(stagePassword),
      },
      create: {
        name: `Stage-${String(stg.defaultOrder).padStart(2, '0')} (${stg.name}) Operator`,
        email: stageEmail,
        phone: `+9198765432${String(stg.defaultOrder).padStart(2, '0')}`,
        passwordHash: hashPassword(stagePassword),
        roleId,
        departmentId: deptId,
        assignedStageId: stageMap[stg.name],
        isActive: true,
      },
    });
  }
  console.log('✅ Seeded 20 Dedicated Process Stage Operator Accounts with 4-digit PINs (2001-2020)');

  // Additional Convenience Aliases for Quick Logins
  const extraAliases = [
    { email: 'production@rfelectro.com', name: 'Production Manager', roleId: roleMap[RoleCode.PRODUCTION_PLANNER], deptId: deptMap['Production & Engineering'], pin: '1002' },
    { email: 'quality@rfelectro.com', name: 'Quality Inspector', roleId: roleMap[RoleCode.QC_OFFICER], deptId: deptMap['Quality Assurance'], pin: '1003' },
    { email: 'dispatch@rfelectro.com', name: 'Dispatch Manager', roleId: roleMap[RoleCode.STORE_DISPATCH], deptId: deptMap['Stores & Dispatch'], pin: '1004' },
    { email: 'pit@rfelectro.com', name: 'PIT Stage Operator', roleId: roleMap[RoleCode.PROCESS_OPERATOR], deptId: deptMap['Production & Engineering'], stageId: stageMap['PIT'], pin: '2005' },
    { email: 'stage14.legend@rfelectro.com', name: 'Stage-12 (LEGEND PRINT) Legacy Alias', roleId: roleMap[RoleCode.PROCESS_OPERATOR], deptId: deptMap['Production & Engineering'], stageId: stageMap['LEGEND PRINT'], pin: '2014' },
    { email: 'stage12.hasl@rfelectro.com', name: 'Stage-13 (HASL) Legacy Alias', roleId: roleMap[RoleCode.PROCESS_OPERATOR], deptId: deptMap['Production & Engineering'], stageId: stageMap['HASL'], pin: '2012' },
    { email: 'stage13.haslqc@rfelectro.com', name: 'Stage-14 (HASL-QC) Legacy Alias', roleId: roleMap[RoleCode.QC_OFFICER], deptId: deptMap['Quality Assurance'], stageId: stageMap['HASL-QC'], pin: '2013' },
  ];

  for (const alias of extraAliases) {
    await prisma.user.upsert({
      where: { email: alias.email },
      update: { roleId: alias.roleId, departmentId: alias.deptId, assignedStageId: alias.stageId || null, passwordHash: hashPassword(alias.pin) },
      create: {
        name: alias.name,
        email: alias.email,
        passwordHash: hashPassword(alias.pin),
        roleId: alias.roleId,
        departmentId: alias.deptId,
        assignedStageId: alias.stageId || null,
        isActive: true,
      },
    });
  }

  // 5. Default Customer & Portal Access
  const customer = await prisma.customer.upsert({
    where: { companyName: 'Acme Electronics Ltd' },
    update: {},
    create: {
      companyName: 'Acme Electronics Ltd',
      contactPerson: 'John Buyer',
      email: 'buyer@acme-electronics.com',
      phone: '+18005550199',
      address: '100 Silicon Way, Tech Park',
      isActive: true,
    },
  });

  await prisma.customerPortalAccess.upsert({
    where: { email: 'buyer@acme-electronics.com' },
    update: { passwordHash: hashPassword('9001') },
    create: {
      customerId: customer.id,
      email: 'buyer@acme-electronics.com',
      passwordHash: hashPassword('9001'),
      isActive: true,
    },
  });
  console.log('✅ Seeded Default Customer & Portal Access');

  // 6. Default Process Flow Master (PF-01 for D, SF-01 & SF-02 for S, MF-01 for M)
  const defaultFlow = await prisma.processFlowMaster.upsert({
    where: { name: 'PF-01' },
    update: { totalSteps: 20, category: 'D' },
    create: {
      name: 'PF-01',
      category: 'D',
      totalSteps: 20,
      isActive: true,
      createdById: adminUser.id,
    },
  });

  const existingSteps = await prisma.processFlowStep.count({
    where: { processFlowMasterId: defaultFlow.id },
  });
  if (existingSteps === 0) {
    for (let i = 0; i < stages.length; i++) {
      const stageName = stages[i].name;
      await prisma.processFlowStep.create({
        data: {
          processFlowMasterId: defaultFlow.id,
          stageId: stageMap[stageName],
          stepOrder: i + 1,
        },
      });
    }
    console.log('✅ Seeded PF-01 Process Flow Steps (20 stages)');
  }
  console.log('✅ Seeded Default Process Flow Master (PF-01)');

  // 6b. Seed S Number (2 flows) and M Number (1 flow) Process Flow Masters
  const categoryFlowsToSeed = [
    {
      name: 'SF-01',
      category: 'S',
      stageNames: [
        '1. SHEARING', '2. DRILLING', '3. DRL-QC', '5. PIT', '6. PIT-QC', '8. ETCHING',
        '9. PREMASK-QC/AOI', '10. PISM', '11. PISM-QC', '12. LEGEND PRINT', '13. HASL',
        '14. HASL-QC', '15. ROUTING', '16. VG', '17. BBT', '18. FQC (AI)', '19. PDI-AQL', '20. PACKING',
      ],
    },
    {
      name: 'SF-02',
      category: 'S',
      stageNames: [
        '1. SHEARING', '5. PIT', '8. ETCHING', '9. PREMASK-QC/AOI', '10. PISM', '11. PISM-QC',
        '12. LEGEND PRINT', '13. HASL', '14. HASL-QC', '15. ROUTING', '16. VG',
        '18. FQC (AI)', '19. PDI-AQL', '20. PACKING',
      ],
    },
    {
      name: 'MF-01',
      category: 'M',
      stageNames: CATEGORY_FLOW_DEFINITIONS.M[0].stageNames,
    },
  ];

  for (const flowDef of categoryFlowsToSeed) {
    const flow = await prisma.processFlowMaster.upsert({
      where: { name: flowDef.name },
      update: { category: flowDef.category },
      create: {
        name: flowDef.name,
        category: flowDef.category,
        totalSteps: flowDef.stageNames.length,
        isActive: true,
        createdById: adminUser.id,
      },
    });
    const stepCount = await prisma.processFlowStep.count({
      where: { processFlowMasterId: flow.id },
    });
    if (stepCount === 0 || (flowDef.name === 'MF-01' && stepCount !== flowDef.stageNames.length)) {
      if (flowDef.name === 'MF-01' && stepCount > 0) {
        await prisma.processFlowStep.deleteMany({ where: { processFlowMasterId: flow.id } });
      }
      for (let i = 0; i < flowDef.stageNames.length; i++) {
        const rawStageName = flowDef.stageNames[i];
        const cleanStageName = rawStageName.replace(/^\d+\.\s*/, '');
        const sId = stageMap[rawStageName] || stageMap[cleanStageName];
        if (sId) {
          await prisma.processFlowStep.create({
            data: {
              processFlowMasterId: flow.id,
              stageId: sId,
              stepOrder: i + 1,
            },
          });
        }
      }
      console.log(`✅ Seeded ${flowDef.name} (${flowDef.category}) Process Flow Steps (${flowDef.stageNames.length} stages)`);
    }
  }

  // 7. Seed Sample Products & Open Customer POs
  const product1 = await prisma.product.upsert({
    where: { code_revisionNo: { code: 'PCB-MB-V2', revisionNo: 'Rev-00' } },
    update: {},
    create: {
      specCardNo: 'D001',
      name: 'Main Motherboard V2',
      code: 'PCB-MB-V2',
      pcbSize: '100x150mm',
      layers: 4,
      thicknessMm: 1.6,
      copperWeight: '1oz',
      solderMask: 'Green',
      legend: 'White',
      surfaceFinish: 'ENIG',
      processFlowId: defaultFlow.id,
      createdById: adminUser.id,
    },
  });

  const product2 = await prisma.product.upsert({
    where: { code_revisionNo: { code: 'D3633', revisionNo: 'Rev-00' } },
    update: {},
    create: {
      specCardNo: 'D3633',
      name: '3.3KW NEW DAUGHTER BOARD',
      code: 'D3633',
      pcbSize: '25x45mm',
      layers: 2,
      thicknessMm: 1.6,
      copperWeight: '1oz',
      solderMask: 'Green',
      legend: 'White',
      surfaceFinish: 'HAL',
      processFlowId: defaultFlow.id,
      createdById: adminUser.id,
    },
  });

  await prisma.customerPO.upsert({
    where: { poNo: 'PO-2026-001' },
    update: {},
    create: {
      poNo: 'PO-2026-001',
      customerId: customer.id,
      productId: product1.id,
      orderQty: 2500,
      poDate: new Date('2026-07-01'),
      expectedDeliveryDate: new Date('2026-08-15'),
      status: 'OPEN',
      createdById: adminUser.id,
    },
  });

  await prisma.customerPO.upsert({
    where: { poNo: 'PO-2026-004' },
    update: {},
    create: {
      poNo: 'PO-2026-004',
      customerId: customer.id,
      productId: product2.id,
      orderQty: 3500,
      poDate: new Date('2026-08-01'),
      expectedDeliveryDate: new Date('2026-09-30'),
      status: 'OPEN',
      createdById: adminUser.id,
    },
  });
  console.log('✅ Seeded Sample Products & Open Customer POs');

  console.log('🎉 Seeding completed successfully!');
}

main()
  .catch((e) => {
    console.error('❌ Error seeding database:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
