import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";

/** Undelivered reminders that are due (today or overdue) — for the in-app panel. */
export async function GET() {
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);

  const reminders = await prisma.reminder.findMany({
    where: { delivered: false, remindAt: { lte: endOfToday } },
    include: { task: { select: { id: true, title: true } } },
    orderBy: { remindAt: "asc" },
  });
  return Response.json(reminders);
}

/** Dismiss a reminder (mark delivered). */
export async function PATCH(req: NextRequest) {
  const { id } = await req.json();
  if (!id) return Response.json({ error: "id required" }, { status: 400 });
  const reminder = await prisma.reminder.update({
    where: { id },
    data: { delivered: true },
  });
  return Response.json(reminder);
}
