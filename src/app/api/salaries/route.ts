import { NextRequest, NextResponse } from "next/server";
import { db, schema } from "@/lib/db";
import { eq, and } from "drizzle-orm";
import { getSession } from "@/lib/auth";
import { CLOSED_MONTH_ERROR, isMonthClosed } from "@/lib/month-closing";

export async function GET(req: NextRequest) {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const { searchParams } = req.nextUrl;
  const month = parseInt(searchParams.get("month") || "0");
  const year = parseInt(searchParams.get("year") || "0");

  if (!month || !year) {
    return NextResponse.json({ error: "month e year são obrigatórios" }, { status: 400 });
  }

  const salaries = await db.query.salaries.findMany({
    where: and(
      eq(schema.salaries.userId, user.id),
      eq(schema.salaries.month, month),
      eq(schema.salaries.year, year)
    ),
  });

  return NextResponse.json(salaries);
}

export async function PUT(req: NextRequest) {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Não autorizado" }, { status: 401 });

  const { salaries, month, year } = await req.json();

  if (!month || !year || !Array.isArray(salaries)) {
    return NextResponse.json({ error: "salaries, month e year são obrigatórios" }, { status: 400 });
  }
  if (await isMonthClosed(user.id, month, year)) return NextResponse.json(CLOSED_MONTH_ERROR, { status: 409 });

  // A lista enviada é a lista completa de rendas do mês. O casamento é pelo id
  // (e não pelo nome), senão renomear vira uma renda nova e a antiga fica duplicada;
  // o que existia e não veio na lista foi removido na tela e é apagado aqui.
  const existing = await db.query.salaries.findMany({
    where: and(
      eq(schema.salaries.userId, user.id),
      eq(schema.salaries.month, month),
      eq(schema.salaries.year, year)
    ),
  });
  const existingIds = new Set(existing.map((s) => s.id));
  const keptIds = new Set<number>();

  for (const salary of salaries) {
    if (salary.id && existingIds.has(salary.id)) {
      keptIds.add(salary.id);
      await db.update(schema.salaries)
        .set({ person: salary.person, amount: salary.amount })
        .where(eq(schema.salaries.id, salary.id));
    } else {
      await db.insert(schema.salaries).values({
        userId: user.id,
        person: salary.person,
        amount: salary.amount,
        month,
        year,
      });
    }
  }

  for (const s of existing) {
    if (!keptIds.has(s.id)) {
      await db.delete(schema.salaries).where(eq(schema.salaries.id, s.id));
    }
  }

  return NextResponse.json({ success: true });
}
