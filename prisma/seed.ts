import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function nextWeekday(weekday: number, hour = 8): Date {
  // weekday: 0 = Sunday ... 6 = Saturday
  const d = new Date();
  d.setHours(hour, 0, 0, 0);
  const diff = (weekday - d.getDay() + 7) % 7 || 7;
  d.setDate(d.getDate() + diff);
  return d;
}

async function main() {
  const me = await prisma.householdMember.upsert({
    where: { id: "member-me" },
    update: {},
    create: { id: "member-me", name: "Aaron" },
  });

  await prisma.task.createMany({
    data: [
      {
        title: "Take out the garbage",
        notes: "Bins to the curb Wednesday night or by 7am Thursday.",
        rrule: "FREQ=WEEKLY;BYDAY=TH",
        dueDate: nextWeekday(4, 7),
        assigneeId: me.id,
      },
      {
        title: "Replace furnace filter",
        notes: "20x25x1 MERV 11. Spares in the basement closet.",
        rrule: "FREQ=MONTHLY;INTERVAL=3",
        dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
        assigneeId: me.id,
      },
      {
        title: "Clean gutters",
        notes: "Front and back. Check downspouts.",
        dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    ],
    skipDuplicates: true,
  });

  const plumber = await prisma.vendor.create({
    data: {
      name: "Mike's Plumbing",
      category: "plumber",
      phone: "555-0142",
      email: "mike@mikesplumbing.example",
      rating: 5,
      notes: "Fast, fair prices. Did the water heater in 2024.",
    },
  });

  await prisma.vendor.create({
    data: {
      name: "GreenScape Lawn Care",
      category: "lawn",
      phone: "555-0177",
      rating: 4,
      notes: "Comes every other week in season. Invoices monthly.",
    },
  });

  await prisma.vendorJob.create({
    data: {
      vendorId: plumber.id,
      description: "Fix slow drain in upstairs bathroom",
      status: "needed",
    },
  });

  await prisma.reminder.create({
    data: {
      message: "Garbage night — get the bins out",
      remindAt: nextWeekday(3, 20),
      channel: "in_app",
    },
  });

  console.log("Seeded household members, tasks, vendors, jobs, reminders.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
