import { PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';

const prisma = new PrismaClient();

interface MasterItemRow {
  itemCode: string;
  legacyCode?: string;
  itemName: string;
  categoryCode: string;
  subCategory1: string | null;
  subCategory2: string | null;
  uom: string;
}

const DEFAULT_CATEGORIES = [
  { code: 'RFMS1', name: 'RAW MATERIAL', sortOrder: 1 },
  { code: 'RFMS2', name: 'CNC DEP MATERIAL', sortOrder: 2 },
  { code: 'RFMS3', name: 'CHEMICAL', sortOrder: 3 },
  { code: 'RFMS4', name: 'MAINTENANCE', sortOrder: 4 },
  { code: 'RFMS5', name: 'HOUSE KEEPING', sortOrder: 5 },
  { code: 'RFMS6', name: '4M PE', sortOrder: 6 },
  { code: 'RFMS7', name: 'PCB LAB', sortOrder: 7 },
  { code: 'RFMS8', name: 'CONSUMABLES', sortOrder: 8 },
  { code: 'RFMS9', name: 'STATIONERY', sortOrder: 9 },
  { code: 'RFMS10', name: 'OTHER MATERIAL', sortOrder: 10 },
];

async function main() {
  const dataPath = path.join(__dirname, 'rm-items-master-data.json');
  const rows: MasterItemRow[] = JSON.parse(fs.readFileSync(dataPath, 'utf8'));

  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('rm-items-master-data.json is empty or invalid');
  }

  // Ensure all 10 RFMS categories exist without overwriting customizations
  const catMap = new Map<string, string>();
  for (const c of DEFAULT_CATEGORIES) {
    const rec = await prisma.rmCategory.upsert({
      where: { code: c.code },
      update: { name: c.name, sortOrder: c.sortOrder },
      create: c,
    });
    catMap.set(rec.code, rec.id);
  }

  let created = 0;
  let updated = 0;
  let bucketsCreated = 0;

  for (const row of rows) {
    const categoryId = catMap.get(row.categoryCode);
    if (!categoryId) {
      throw new Error(`Unknown category code "${row.categoryCode}" for item "${row.itemCode}"`);
    }

    const existing = await prisma.rmItem.findUnique({ where: { itemCode: row.itemCode } });
    if (existing) {
      await prisma.rmItem.update({
        where: { id: existing.id },
        data: {
          itemName: row.itemName,
          categoryId,
          subCategory1: row.subCategory1,
          subCategory2: row.subCategory2,
          isActive: true,
        },
      });
      updated++;
      const bucket = await prisma.rmStockBucket.findUnique({ where: { itemId: existing.id } });
      if (!bucket) {
        await prisma.rmStockBucket.create({
          data: { itemId: existing.id, avgUnitCost: existing.unitPrice || 0 },
        });
        bucketsCreated++;
      }
    } else {
      await prisma.$transaction(async (tx) => {
        const item = await tx.rmItem.create({
          data: {
            itemCode: row.itemCode,
            itemName: row.itemName,
            categoryId,
            subCategory1: row.subCategory1,
            subCategory2: row.subCategory2,
            uom: row.uom || 'NOS',
            minStockLevel: 0,
            avgStockLevel: 0,
            maxStockLevel: 0,
            nearExpiryDays: 30,
            unitPrice: 0,
            isActive: true,
          },
        });
        await tx.rmStockBucket.create({
          data: { itemId: item.id, avgUnitCost: 0 },
        });
      });
      created++;
      bucketsCreated++;
    }
  }

  const totalItems = await prisma.rmItem.count();
  const totalBuckets = await prisma.rmStockBucket.count();
  console.log(
    `RM Item Master import complete: created=${created}, updated=${updated}, bucketsCreated=${bucketsCreated}, totalItems=${totalItems}, totalBuckets=${totalBuckets}`,
  );
}

main()
  .catch((err) => {
    console.error('RM Item Master import failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
