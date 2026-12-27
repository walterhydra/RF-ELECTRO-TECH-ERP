import { PrismaClient } from '@prisma/client';
import {
  detectCategoryFromFlowName,
  detectCategoryFromPartCode,
  normalizeCategory,
} from '../common/utils/job-category.util';

const prisma = new PrismaClient();

interface IntegrityFinding {
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  check: string;
  entityId: string;
  detail: string;
}

async function runIntegrityCheck() {
  const findings: IntegrityFinding[] = [];
  console.log('Running read-only RF Electro ERP Data Integrity Audit...');

  const [jobCards, operators, dispatches] = await Promise.all([
    prisma.jobCard.findMany({
      include: {
        product: { select: { specCardNo: true } },
        processFlowMaster: {
          include: { steps: { select: { stageId: true } } },
        },
        subJobCards: {
          select: {
            id: true,
            subJobCardNo: true,
            qty: true,
            qtyRejected: true,
            currentStageId: true,
            parentSubJobCardId: true,
            movements: { select: { id: true }, take: 1 },
          },
        },
        dispatches: {
          select: {
            id: true,
            dispatchNo: true,
            category: true,
            dispatchedQty: true,
            deliveryStatus: true,
          },
        },
      },
    }),
    prisma.user.findMany({
      where: { isActive: true, role: { name: 'PROCESS_OPERATOR' } },
      include: { assignedStage: { select: { id: true, name: true, isActive: true } } },
    }),
    prisma.dispatch.findMany({
      where: { deliveryStatus: 'DELIVERED', deliveredAt: null },
      select: { id: true, dispatchNo: true },
    }),
  ]);

  for (const jc of jobCards) {
    const jcCat = normalizeCategory(jc.category);
    const partCat = detectCategoryFromPartCode(jc.rfePartCode);
    const specCat = detectCategoryFromPartCode(jc.product?.specCardNo);
    const flowCat =
      normalizeCategory(jc.processFlowMaster?.category) ||
      detectCategoryFromFlowName(jc.processFlowMaster?.name);

    // 1. Category drift check across JobCard / Part Code / Spec Card / Flow
    if (jcCat && partCat && jcCat !== partCat) {
      findings.push({
        severity: 'HIGH',
        check: 'CATEGORY_DRIFT_PART_CODE',
        entityId: jc.jobCardNo,
        detail: `JobCard.category=${jcCat} vs rfePartCode=${jc.rfePartCode} (${partCat})`,
      });
    }
    if (jcCat && specCat && jcCat !== specCat) {
      findings.push({
        severity: 'HIGH',
        check: 'CATEGORY_DRIFT_SPEC_CARD',
        entityId: jc.jobCardNo,
        detail: `JobCard.category=${jcCat} vs specCardNo=${jc.product?.specCardNo} (${specCat})`,
      });
    }
    if (jcCat && flowCat && jcCat !== flowCat) {
      findings.push({
        severity: 'HIGH',
        check: 'CATEGORY_DRIFT_PROCESS_FLOW',
        entityId: jc.jobCardNo,
        detail: `JobCard.category=${jcCat} vs flow=${jc.processFlowMaster?.name} (${flowCat})`,
      });
    }

    // 2. Dispatch category mismatch & over-dispatch check
    const totalRejected = jc.subJobCards.reduce((sum, s) => sum + Number(s.qtyRejected || 0), 0);
    const baseQty = Number(jc.totalPcbQty || jc.custPnlQty || jc.totalQty || 0);
    const maxGoodQty = Math.max(0, baseQty - totalRejected);
    const dispatchedTotal = jc.dispatches.reduce((sum, d) => sum + Number(d.dispatchedQty || 0), 0);
    const deliveredTotal = jc.dispatches
      .filter((d) => d.deliveryStatus === 'DELIVERED')
      .reduce((sum, d) => sum + Number(d.dispatchedQty || 0), 0);

    for (const d of jc.dispatches) {
      const dCat = normalizeCategory(d.category);
      if (jcCat && dCat && jcCat !== dCat) {
        findings.push({
          severity: 'HIGH',
          check: 'DISPATCH_CATEGORY_MISMATCH',
          entityId: d.dispatchNo,
          detail: `Dispatch.category=${dCat} vs JobCard ${jc.jobCardNo} (${jcCat})`,
        });
      }
    }

    if (baseQty > 0 && dispatchedTotal > maxGoodQty) {
      findings.push({
        severity: 'HIGH',
        check: 'OVER_DISPATCH',
        entityId: jc.jobCardNo,
        detail: `Dispatched ${dispatchedTotal} > maxGoodQty ${maxGoodQty} (base=${baseQty}, rejected=${totalRejected})`,
      });
    }

    if (jc.status === 'DELIVERED' && baseQty > 0 && deliveredTotal < maxGoodQty) {
      findings.push({
        severity: 'MEDIUM',
        check: 'PREMATURE_DELIVERED_STATUS',
        entityId: jc.jobCardNo,
        detail: `Status=DELIVERED but deliveredTotal=${deliveredTotal} < maxGoodQty=${maxGoodQty}`,
      });
    }

    // 3. Orphan stage & unlaunched-with-movements checks
    const validStageIds = new Set((jc.processFlowMaster?.steps || []).map((s) => s.stageId));
    const isUnlaunched =
      !jc.launchedAt && (jc.status === 'CREATED' || jc.status === 'NOT_LAUNCHED');

    for (const sub of jc.subJobCards) {
      if (sub.currentStageId && validStageIds.size > 0 && !validStageIds.has(sub.currentStageId)) {
        findings.push({
          severity: 'HIGH',
          check: 'SUB_LOT_STAGE_OUTSIDE_FLOW',
          entityId: sub.subJobCardNo,
          detail: `currentStageId=${sub.currentStageId} not in flow ${jc.processFlowMaster?.name}`,
        });
      }
      if (isUnlaunched && sub.movements.length > 0) {
        findings.push({
          severity: 'MEDIUM',
          check: 'UNLAUNCHED_WITH_MOVEMENTS',
          entityId: sub.subJobCardNo,
          detail: `JobCard ${jc.jobCardNo} has status=${jc.status} & launchedAt=null but movement logs exist`,
        });
      }
    }
  }

  // 4. Active process operators missing or assigned to inactive stages
  for (const op of operators) {
    if (!op.assignedStageId || !op.assignedStage) {
      findings.push({
        severity: 'HIGH',
        check: 'OPERATOR_MISSING_STAGE',
        entityId: op.email,
        detail: 'Active PROCESS_OPERATOR has no assignedStageId',
      });
    } else if (!op.assignedStage.isActive) {
      findings.push({
        severity: 'MEDIUM',
        check: 'OPERATOR_INACTIVE_STAGE',
        entityId: op.email,
        detail: `Assigned stage "${op.assignedStage.name}" is inactive`,
      });
    }
  }

  // 5. Delivered dispatches missing deliveredAt timestamp
  for (const d of dispatches) {
    findings.push({
      severity: 'LOW',
      check: 'DELIVERED_MISSING_TIMESTAMP',
      entityId: d.dispatchNo,
      detail: 'deliveryStatus=DELIVERED but deliveredAt is null',
    });
  }

  if (findings.length === 0) {
    console.log('✅ Integrity Check PASSED — 0 anomalies found across all checks.');
    return;
  }

  console.warn(`⚠️ Integrity Check found ${findings.length} anomaly(ies):`);
  for (const f of findings) {
    console.warn(`  [${f.severity}] ${f.check} | ${f.entityId} | ${f.detail}`);
  }
  const hasHigh = findings.some((f) => f.severity === 'HIGH');
  if (hasHigh) process.exitCode = 1;
}

runIntegrityCheck()
  .catch((err) => {
    console.error('❌ Integrity check failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
