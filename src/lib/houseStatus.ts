import { prisma } from "./db";

export type HouseStatus = {
  overdueTasks: Awaited<ReturnType<typeof getOverdueTasks>>;
  upcomingTasks: Awaited<ReturnType<typeof getUpcomingTasks>>;
  upcomingReminders: Awaited<ReturnType<typeof getUpcomingReminders>>;
  openVendorJobs: Awaited<ReturnType<typeof getOpenVendorJobs>>;
};

function getOverdueTasks(now: Date) {
  return prisma.task.findMany({
    where: { status: "open", dueDate: { lt: now } },
    include: { assignee: true },
    orderBy: { dueDate: "asc" },
  });
}

function getUpcomingTasks(now: Date, until: Date) {
  return prisma.task.findMany({
    where: { status: "open", dueDate: { gte: now, lte: until } },
    include: { assignee: true },
    orderBy: { dueDate: "asc" },
  });
}

function getUpcomingReminders(now: Date, until: Date) {
  return prisma.reminder.findMany({
    where: { delivered: false, remindAt: { lte: until } },
    include: { task: true },
    orderBy: { remindAt: "asc" },
  });
}

function getOpenVendorJobs() {
  return prisma.vendorJob.findMany({
    where: { status: { in: ["needed", "quoted", "scheduled"] } },
    include: { vendor: true },
    orderBy: { updatedAt: "desc" },
  });
}

export async function getHouseStatus(): Promise<HouseStatus> {
  const now = new Date();
  const weekOut = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const [overdueTasks, upcomingTasks, upcomingReminders, openVendorJobs] =
    await Promise.all([
      getOverdueTasks(now),
      getUpcomingTasks(now, weekOut),
      getUpcomingReminders(now, weekOut),
      getOpenVendorJobs(),
    ]);
  return { overdueTasks, upcomingTasks, upcomingReminders, openVendorJobs };
}

/** Compact plain-text summary injected into Alfred's system prompt. */
export function houseStatusSummary(status: HouseStatus): string {
  const fmt = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "no date");
  const lines: string[] = [];

  if (status.overdueTasks.length) {
    lines.push("Overdue tasks:");
    for (const t of status.overdueTasks) {
      lines.push(`- [${t.id}] ${t.title} (due ${fmt(t.dueDate)}${t.assignee ? `, ${t.assignee.name}` : ""})`);
    }
  } else {
    lines.push("No overdue tasks.");
  }

  if (status.upcomingTasks.length) {
    lines.push("Tasks due in the next 7 days:");
    for (const t of status.upcomingTasks) {
      lines.push(`- [${t.id}] ${t.title} (due ${fmt(t.dueDate)})`);
    }
  }

  if (status.upcomingReminders.length) {
    lines.push("Pending reminders (next 7 days):");
    for (const r of status.upcomingReminders) {
      lines.push(`- [${r.id}] ${r.message} (at ${r.remindAt.toISOString()})`);
    }
  }

  if (status.openVendorJobs.length) {
    lines.push("Open vendor jobs:");
    for (const j of status.openVendorJobs) {
      lines.push(`- [${j.id}] ${j.description} — ${j.status}${j.vendor ? ` (${j.vendor.name})` : " (no vendor yet)"}`);
    }
  } else {
    lines.push("No open vendor jobs.");
  }

  return lines.join("\n");
}
