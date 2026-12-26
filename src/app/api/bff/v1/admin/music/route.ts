import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth-server';
import prisma from '@/lib/prisma';
import { AdminConflict, adminError } from '@/lib/admin-error';
import { PaymentStatus, Prisma, PublishStatus } from '@prisma/client';

const includeAll = {
  levels: {
    orderBy: { sortOrder: 'asc' as const },
    include: { packages: { orderBy: { price: 'asc' as const } } },
  },
  faqs: { orderBy: { sortOrder: 'asc' as const } },
};

/** 編輯畫面送來的樣子 */
interface PackageInput extends Partial<Omit<Prisma.MusicPackageUncheckedCreateInput, 'id' | 'levelId'>> {
  id?: string;
  name: string;
}
interface LevelInput {
  id?: string;
  name: string;
  packages?: PackageInput[];
}
interface FaqInput {
  id?: string;
  question: string;
  answer: string;
}
interface InstrumentInput extends Omit<Prisma.MusicInstrumentUncheckedCreateInput, 'levels' | 'faqs'> {
  levels?: LevelInput[];
  faqs?: FaqInput[];
}

const TRANSACTION = { maxWait: 10_000, timeout: 30_000 };

function instrumentData(body: InstrumentInput) {
  return {
    name: body.name,
    nameEn: body.nameEn,
    coverImage: body.coverImage || '',
    description: body.description || '',
    containsEquipment: body.containsEquipment || false,
    equipmentDescription: body.equipmentDescription || null,
    rentalAvailable: body.rentalAvailable || false,
    rentalOffsetAllowed: body.rentalOffsetAllowed || false,
    rentalPrice: Number(body.rentalPrice) || 0,
    status: body.status || PublishStatus.DRAFT,
  };
}

function packageData(pkg: PackageInput) {
  return {
    name: pkg.name,
    lessonCount: pkg.lessonCount || 1,
    bonusLessons: pkg.bonusLessons || 0,
    validDuration: pkg.validDuration || 3,
    // 編輯畫面沒有這兩個日期的欄位：沒送來就維持原樣
    firstClassDate: pkg.firstClassDate,
    registrationStartDates: pkg.registrationStartDates,
    formationRequired: pkg.formationRequired || false,
    formationDecisionDays: pkg.formationDecisionDays || 0,
    refundPolicy: pkg.refundPolicy || '',
    price: pkg.price || 0,
    status: pkg.status === 'PUBLISHED' ? PublishStatus.PUBLISHED : PublishStatus.DRAFT,
    includedEquipment: pkg.includedEquipment || [],
    highlights: pkg.highlights || [],
  };
}

/** 已經有學員，或有人付了錢還沒建學員資料的方案，不能刪 */
async function refuseIfEnrolled(tx: Prisma.TransactionClient, packages: { id: string; name: string }[]) {
  if (!packages.length) return;
  const ids = packages.map((pkg) => pkg.id);
  const [enrollments, orders] = await Promise.all([
    tx.musicEnrollment.findMany({ where: { packageId: { in: ids } }, select: { packageId: true } }),
    tx.order.findMany({
      where: { musicPackageId: { in: ids }, paymentStatus: PaymentStatus.COMPLETED },
      select: { musicPackageId: true },
    }),
  ]);
  const used = new Set([...enrollments.map((e) => e.packageId), ...orders.map((o) => o.musicPackageId)]);
  const names = packages.filter((pkg) => used.has(pkg.id)).map((pkg) => `「${pkg.name}」`);
  if (names.length) {
    throw new AdminConflict(`${names.join('、')}已經有人報名，不能刪除。不想再開放報名，可以把狀態改成草稿。`);
  }
}

/**
 * 照編輯畫面送來的樣子更新等級和方案。
 * 有編號的更新原本那一筆（學員和訂單才認得到），沒有編號的新增，沒送來的刪掉。
 */
async function syncLevels(tx: Prisma.TransactionClient, instrumentId: string, levels: LevelInput[]) {
  const current = await tx.musicLevel.findMany({
    where: { instrumentId },
    select: { id: true, packages: { select: { id: true, name: true } } },
  });
  const levelIds = new Set(current.map((level) => level.id));
  const packages = current.flatMap((level) => level.packages);
  const packageIds = new Set(packages.map((pkg) => pkg.id));

  const keptLevels = new Set<string>();
  const keptPackages = new Set<string>();
  for (const [sortOrder, level] of levels.entries()) {
    const data = { name: level.name, sortOrder };
    const { id: levelId } = level.id && levelIds.has(level.id)
      ? await tx.musicLevel.update({ where: { id: level.id }, data })
      : await tx.musicLevel.create({ data: { ...data, instrumentId } });
    keptLevels.add(levelId);

    for (const pkg of level.packages || []) {
      const pkgData = { ...packageData(pkg), levelId };
      const { id } = pkg.id && packageIds.has(pkg.id)
        ? await tx.musicPackage.update({ where: { id: pkg.id }, data: pkgData })
        : await tx.musicPackage.create({ data: pkgData });
      keptPackages.add(id);
    }
  }

  const removed = packages.filter((pkg) => !keptPackages.has(pkg.id));
  await refuseIfEnrolled(tx, removed);
  await tx.musicPackage.deleteMany({ where: { id: { in: removed.map((pkg) => pkg.id) } } });
  await tx.musicLevel.deleteMany({ where: { instrumentId, id: { notIn: [...keptLevels] } } });
}

async function syncFaqs(tx: Prisma.TransactionClient, instrumentId: string, faqs: FaqInput[]) {
  const current = new Set(
    (await tx.musicFAQ.findMany({ where: { instrumentId }, select: { id: true } })).map((faq) => faq.id)
  );
  const kept: string[] = [];
  for (const [sortOrder, faq] of faqs.entries()) {
    const data = { question: faq.question, answer: faq.answer, sortOrder };
    const { id } = faq.id && current.has(faq.id)
      ? await tx.musicFAQ.update({ where: { id: faq.id }, data })
      : await tx.musicFAQ.create({ data: { ...data, instrumentId } });
    kept.push(id);
  }
  await tx.musicFAQ.deleteMany({ where: { instrumentId, id: { notIn: kept } } });
}

export async function GET(req: Request) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  try {
    const instruments = await prisma.musicInstrument.findMany({
      include: includeAll,
      orderBy: { createdAt: 'asc' },
    });
    return NextResponse.json({ success: true, data: instruments });
  } catch (error: any) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  try {
    const body: InstrumentInput = await req.json();
    const { levels, faqs } = body;

    const instrument = await prisma.musicInstrument.create({
      data: {
        ...instrumentData(body),
        levels: {
          create: (levels || []).map((level, li) => ({
            name: level.name,
            sortOrder: li,
            packages: { create: (level.packages || []).map(packageData) },
          })),
        },
        faqs: {
          create: (faqs || []).map((faq, fi) => ({
            question: faq.question,
            answer: faq.answer,
            sortOrder: fi,
          })),
        },
      },
      include: includeAll,
    });

    return NextResponse.json({ success: true, data: instrument });
  } catch (error) {
    return adminError(error);
  }
}

export async function PUT(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  try {
    const body: InstrumentInput = await req.json();
    const { id, levels, faqs } = body;

    if (!id) {
      return NextResponse.json({ success: false, error: 'Missing id' }, { status: 400 });
    }

    // 全部成功才算數，中途失敗就退回原樣
    const instrument = await prisma.$transaction(async (tx) => {
      await tx.musicInstrument.update({ where: { id }, data: instrumentData(body) });
      if (levels) await syncLevels(tx, id, levels);
      if (faqs) await syncFaqs(tx, id, faqs);
      return tx.musicInstrument.findUniqueOrThrow({ where: { id }, include: includeAll });
    }, TRANSACTION);

    return NextResponse.json({ success: true, data: instrument });
  } catch (error) {
    return adminError(error);
  }
}

export async function DELETE(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ success: false, error: 'Missing id' }, { status: 400 });
    }

    await prisma.$transaction(async (tx) => {
      await refuseIfEnrolled(
        tx,
        await tx.musicPackage.findMany({ where: { level: { instrumentId: id } }, select: { id: true, name: true } })
      );
      await tx.musicInstrument.delete({ where: { id } });
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return adminError(error);
  }
}

export async function PATCH(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;

  try {
    const body = await req.json();
    const { id, status } = body;

    if (!id || !status) {
      return NextResponse.json({ success: false, error: 'Missing id or status' }, { status: 400 });
    }

    const instrument = await prisma.musicInstrument.update({
      where: { id },
      data: { status },
      include: includeAll,
    });

    return NextResponse.json({ success: true, data: instrument });
  } catch (error) {
    return adminError(error);
  }
}
