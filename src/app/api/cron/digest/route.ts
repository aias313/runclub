import { NextRequest } from "next/server";
import { Resend } from "resend";
import { prisma } from "@/lib/db";
import { getHouseStatus } from "@/lib/houseStatus";

// Daily digest, triggered by Vercel Cron (see vercel.json). Sends overdue
// tasks, today's tasks/reminders, and vendor jobs awaiting action via Resend.
// Skips sending when there's nothing to report.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.DIGEST_EMAIL;
  if (!apiKey || !to) {
    return Response.json(
      { error: "RESEND_API_KEY / DIGEST_EMAIL not configured" },
      { status: 500 }
    );
  }

  const status = await getHouseStatus();
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);

  const todayTasks = status.upcomingTasks.filter(
    (t) => t.dueDate && t.dueDate <= endOfToday
  );
  const dueReminders = status.upcomingReminders.filter(
    (r) => r.remindAt <= endOfToday
  );
  const actionableJobs = status.openVendorJobs.filter(
    (j) => j.status === "needed" || j.status === "quoted"
  );

  const empty =
    !status.overdueTasks.length &&
    !todayTasks.length &&
    !dueReminders.length &&
    !actionableJobs.length;

  if (empty) {
    return Response.json({ sent: false, reason: "nothing to report" });
  }

  const fmt = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
  const section = (title: string, items: string[]) =>
    items.length ? `<h3>${title}</h3><ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>` : "";

  const html = `
    <h2>Alfred — Morning Digest</h2>
    ${section("Overdue", status.overdueTasks.map((t) => `${t.title} (due ${fmt(t.dueDate)})`))}
    ${section("Due today", todayTasks.map((t) => t.title))}
    ${section("Reminders", dueReminders.map((r) => r.message))}
    ${section("Vendor jobs awaiting action", actionableJobs.map((j) => `${j.description} — ${j.status}${j.vendor ? ` (${j.vendor.name})` : ""}`))}
  `;

  const resend = new Resend(apiKey);
  const { error } = await resend.emails.send({
    from: "Alfred <alfred@updates.resend.dev>",
    to,
    subject: `Alfred digest — ${new Date().toISOString().slice(0, 10)}`,
    html,
  });

  if (error) {
    return Response.json({ sent: false, error: error.message }, { status: 502 });
  }

  // Email-channel reminders that went out in this digest are now delivered.
  await prisma.reminder.updateMany({
    where: {
      delivered: false,
      channel: "email",
      remindAt: { lte: endOfToday },
    },
    data: { delivered: true },
  });

  return Response.json({ sent: true });
}
