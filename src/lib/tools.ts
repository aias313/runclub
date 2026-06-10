import type Anthropic from "@anthropic-ai/sdk";
import { prisma } from "./db";
import { nextOccurrence } from "./recurrence";
import { getHouseStatus, houseStatusSummary } from "./houseStatus";

export const toolDefinitions: Anthropic.ToolUnion[] = [
  // Server-side tool: runs on Anthropic's infrastructure (no executor here).
  // Used to find local businesses/services near the household's location.
  {
    type: "web_search_20260209",
    name: "web_search",
    max_uses: 5,
  },
  {
    name: "create_task",
    description:
      "Create a household task. For recurring tasks, pass an iCal RRULE string (e.g. 'FREQ=WEEKLY;BYDAY=TH' for every Thursday, 'FREQ=MONTHLY;INTERVAL=3' for every 3 months) plus the first due_date.",
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short task title" },
        notes: { type: "string", description: "Optional details" },
        due_date: { type: "string", description: "ISO 8601 date/datetime the task is due" },
        rrule: { type: "string", description: "iCal RRULE string for recurring tasks" },
        assignee: { type: "string", description: "Household member name to assign the task to" },
      },
      required: ["title"],
    },
  },
  {
    name: "list_tasks",
    description:
      "List tasks. Defaults to open tasks sorted by due date. Filter by status, assignee name, or due_before (ISO date).",
    input_schema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["open", "done", "skipped"] },
        assignee: { type: "string", description: "Household member name" },
        due_before: { type: "string", description: "Only tasks due before this ISO date" },
      },
    },
  },
  {
    name: "complete_task",
    description:
      "Mark a task done. If the task has an RRULE, it automatically rolls over: status resets to open with the next occurrence as the new due date.",
    input_schema: {
      type: "object",
      properties: {
        task_id: { type: "string" },
      },
      required: ["task_id"],
    },
  },
  {
    name: "update_task",
    description:
      "Update fields on a task (title, notes, due_date, rrule, status, assignee). Only pass the fields to change. Use status 'skipped' to skip an occurrence.",
    input_schema: {
      type: "object",
      properties: {
        task_id: { type: "string" },
        title: { type: "string" },
        notes: { type: "string" },
        due_date: { type: "string", description: "ISO 8601, or empty string to clear" },
        rrule: { type: "string", description: "RRULE string, or empty string to clear" },
        status: { type: "string", enum: ["open", "done", "skipped"] },
        assignee: { type: "string", description: "Household member name, or empty string to unassign" },
      },
      required: ["task_id"],
    },
  },
  {
    name: "create_reminder",
    description:
      "Create a reminder for a specific time. Optionally link it to a task. Channel 'in_app' shows in the reminders panel; 'email' goes out with the daily digest.",
    input_schema: {
      type: "object",
      properties: {
        message: { type: "string" },
        remind_at: { type: "string", description: "ISO 8601 datetime" },
        task_id: { type: "string", description: "Optional task to link" },
        channel: { type: "string", enum: ["in_app", "email"] },
      },
      required: ["message", "remind_at"],
    },
  },
  {
    name: "list_reminders",
    description: "List reminders. By default shows undelivered upcoming reminders.",
    input_schema: {
      type: "object",
      properties: {
        upcoming_only: {
          type: "boolean",
          description: "Default true. Set false to include delivered/past reminders.",
        },
      },
    },
  },
  {
    name: "add_vendor",
    description: "Add a vendor/service provider to the address book.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string" },
        category: {
          type: "string",
          enum: ["plumber", "lawn", "hvac", "cleaning", "electrician", "other"],
        },
        phone: { type: "string" },
        email: { type: "string" },
        notes: { type: "string" },
      },
      required: ["name", "category"],
    },
  },
  {
    name: "list_vendors",
    description: "List vendors, optionally filtered by category. Includes recent job history.",
    input_schema: {
      type: "object",
      properties: {
        category: {
          type: "string",
          enum: ["plumber", "lawn", "hvac", "cleaning", "electrician", "other"],
        },
      },
    },
  },
  {
    name: "create_vendor_job",
    description:
      "Log a vendor job. vendor_id is optional so a need (e.g. 'need a plumber for the drain') can be logged before choosing a vendor.",
    input_schema: {
      type: "object",
      properties: {
        vendor_id: { type: "string" },
        description: { type: "string" },
        status: {
          type: "string",
          enum: ["needed", "quoted", "scheduled", "done", "cancelled"],
          description: "Defaults to 'needed'",
        },
      },
      required: ["description"],
    },
  },
  {
    name: "update_vendor_job",
    description:
      "Update a vendor job: change status, assign a vendor, set scheduled_for, log cost, or add notes. Only pass fields to change.",
    input_schema: {
      type: "object",
      properties: {
        job_id: { type: "string" },
        vendor_id: { type: "string" },
        description: { type: "string" },
        status: {
          type: "string",
          enum: ["needed", "quoted", "scheduled", "done", "cancelled"],
        },
        scheduled_for: { type: "string", description: "ISO 8601 datetime, or empty string to clear" },
        cost: { type: "number" },
        notes: { type: "string" },
      },
      required: ["job_id"],
    },
  },
  {
    name: "get_household_profile",
    description:
      "Get the household profile: home address/city/state/zip, household notes, family members, and preferred (go-to) vendors.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "update_household_profile",
    description:
      "Update home location details or household notes. Only pass fields to change. Use during onboarding or whenever the user shares home details.",
    input_schema: {
      type: "object",
      properties: {
        address: { type: "string", description: "Street address" },
        city: { type: "string" },
        state: { type: "string" },
        zip: { type: "string" },
        notes: { type: "string", description: "Standing household notes (access info, quirks)" },
      },
    },
  },
  {
    name: "add_household_member",
    description: "Add a family/household member (people or pets).",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string" },
        role: { type: "string", description: "e.g. adult, kid, pet" },
        birthday: { type: "string", description: "ISO date, if shared" },
        notes: { type: "string", description: "Preferences, allergies, providers they use" },
      },
      required: ["name"],
    },
  },
  {
    name: "update_household_member",
    description:
      "Update a household member's details. Only pass fields to change. Empty string clears a field.",
    input_schema: {
      type: "object",
      properties: {
        member_id: { type: "string" },
        name: { type: "string" },
        role: { type: "string" },
        birthday: { type: "string" },
        notes: { type: "string" },
      },
      required: ["member_id"],
    },
  },
  {
    name: "update_vendor",
    description:
      "Update a vendor: contact info, notes, rating (1-5), or preferred (mark/unmark as the household's go-to provider for that category). Only pass fields to change.",
    input_schema: {
      type: "object",
      properties: {
        vendor_id: { type: "string" },
        name: { type: "string" },
        category: {
          type: "string",
          enum: ["plumber", "lawn", "hvac", "cleaning", "electrician", "other"],
        },
        phone: { type: "string" },
        email: { type: "string" },
        notes: { type: "string" },
        rating: { type: "number" },
        preferred: { type: "boolean" },
      },
      required: ["vendor_id"],
    },
  },
  {
    name: "get_house_status",
    description:
      "One-call overview: overdue tasks, tasks/reminders for the next 7 days, and open vendor jobs.",
    input_schema: { type: "object", properties: {} },
  },
];

// PHASE2: calendar + email integration tools slot in here as additional
// entries in `toolDefinitions` and cases in `executeTool` (or via an MCP
// client connection) without touching the chat loop. Interfaces:
//
//   read_calendar(start: string, end: string): CalendarEvent[]
//   draft_vendor_email(vendor_id: string, subject: string, body: string): Draft
//
// Do not implement OAuth in Phase 1.

async function resolveMember(name: string) {
  const existing = await prisma.householdMember.findFirst({
    where: { name: { equals: name, mode: "insensitive" } },
  });
  if (existing) return existing;
  return prisma.householdMember.create({ data: { name } });
}

function parseDate(value: string, field: string): Date {
  const d = new Date(value);
  if (isNaN(d.getTime())) throw new Error(`Invalid date for ${field}: ${value}`);
  return d;
}

/**
 * Execute a tool call against the database. Returns a JSON-serializable
 * result. Throws on failure — the agent loop converts errors into
 * is_error tool results so Claude can recover conversationally.
 */
export async function executeTool(
  name: string,
  input: Record<string, unknown>
): Promise<unknown> {
  const i = input as Record<string, string | number | boolean | undefined>;

  switch (name) {
    case "create_task": {
      const assignee = i.assignee ? await resolveMember(String(i.assignee)) : null;
      return prisma.task.create({
        data: {
          title: String(i.title),
          notes: i.notes ? String(i.notes) : null,
          dueDate: i.due_date ? parseDate(String(i.due_date), "due_date") : null,
          rrule: i.rrule ? String(i.rrule) : null,
          assigneeId: assignee?.id ?? null,
        },
        include: { assignee: true },
      });
    }

    case "list_tasks": {
      const where: Record<string, unknown> = {
        status: i.status ?? "open",
      };
      if (i.assignee) {
        where.assignee = { name: { equals: String(i.assignee), mode: "insensitive" } };
      }
      if (i.due_before) {
        where.dueDate = { lt: parseDate(String(i.due_before), "due_before") };
      }
      return prisma.task.findMany({
        where,
        include: { assignee: true },
        orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }],
      });
    }

    case "complete_task": {
      const task = await prisma.task.findUnique({ where: { id: String(i.task_id) } });
      if (!task) throw new Error(`Task ${i.task_id} not found`);
      const now = new Date();

      if (task.rrule) {
        // Roll over from the later of now and the due date: completing early
        // counts as completing the upcoming occurrence, not re-scheduling it.
        const from =
          task.dueDate && task.dueDate > now ? task.dueDate : now;
        const next = nextOccurrence(task.rrule, task.dueDate, from);
        if (next) {
          const updated = await prisma.task.update({
            where: { id: task.id },
            data: { status: "open", lastCompletedAt: now, dueDate: next },
          });
          return {
            ...updated,
            recurring_rollover: true,
            message: `Completed; next occurrence ${next.toISOString().slice(0, 10)}`,
          };
        }
        // Rule exhausted or unparseable — fall through to a plain completion.
      }

      return prisma.task.update({
        where: { id: task.id },
        data: { status: "done", lastCompletedAt: now },
      });
    }

    case "update_task": {
      const data: Record<string, unknown> = {};
      if (i.title !== undefined) data.title = String(i.title);
      if (i.notes !== undefined) data.notes = String(i.notes);
      if (i.status !== undefined) data.status = i.status;
      if (i.due_date !== undefined) {
        data.dueDate = i.due_date === "" ? null : parseDate(String(i.due_date), "due_date");
      }
      if (i.rrule !== undefined) data.rrule = i.rrule === "" ? null : String(i.rrule);
      if (i.assignee !== undefined) {
        data.assigneeId =
          i.assignee === "" ? null : (await resolveMember(String(i.assignee))).id;
      }
      return prisma.task.update({
        where: { id: String(i.task_id) },
        data,
        include: { assignee: true },
      });
    }

    case "create_reminder": {
      return prisma.reminder.create({
        data: {
          message: String(i.message),
          remindAt: parseDate(String(i.remind_at), "remind_at"),
          taskId: i.task_id ? String(i.task_id) : null,
          channel: (i.channel as "in_app" | "email") ?? "in_app",
        },
      });
    }

    case "list_reminders": {
      const upcomingOnly = i.upcoming_only !== false;
      return prisma.reminder.findMany({
        where: upcomingOnly ? { delivered: false } : {},
        include: { task: true },
        orderBy: { remindAt: "asc" },
      });
    }

    case "add_vendor": {
      return prisma.vendor.create({
        data: {
          name: String(i.name),
          category: i.category as never,
          phone: i.phone ? String(i.phone) : null,
          email: i.email ? String(i.email) : null,
          notes: i.notes ? String(i.notes) : null,
        },
      });
    }

    case "list_vendors": {
      return prisma.vendor.findMany({
        where: i.category ? { category: i.category as never } : {},
        include: { jobs: { orderBy: { updatedAt: "desc" }, take: 5 } },
        orderBy: { name: "asc" },
      });
    }

    case "create_vendor_job": {
      if (i.vendor_id) {
        const vendor = await prisma.vendor.findUnique({ where: { id: String(i.vendor_id) } });
        if (!vendor) throw new Error(`Vendor ${i.vendor_id} not found`);
      }
      return prisma.vendorJob.create({
        data: {
          vendorId: i.vendor_id ? String(i.vendor_id) : null,
          description: String(i.description),
          status: (i.status as never) ?? "needed",
        },
        include: { vendor: true },
      });
    }

    case "update_vendor_job": {
      const data: Record<string, unknown> = {};
      if (i.vendor_id !== undefined) data.vendorId = i.vendor_id === "" ? null : String(i.vendor_id);
      if (i.description !== undefined) data.description = String(i.description);
      if (i.status !== undefined) data.status = i.status;
      if (i.scheduled_for !== undefined) {
        data.scheduledFor =
          i.scheduled_for === "" ? null : parseDate(String(i.scheduled_for), "scheduled_for");
      }
      if (i.cost !== undefined) data.cost = i.cost;
      if (i.notes !== undefined) data.notes = String(i.notes);
      return prisma.vendorJob.update({
        where: { id: String(i.job_id) },
        data,
        include: { vendor: true },
      });
    }

    case "get_household_profile": {
      const [profile, members, preferredVendors] = await Promise.all([
        prisma.householdProfile.findUnique({ where: { id: "household" } }),
        prisma.householdMember.findMany({ orderBy: { createdAt: "asc" } }),
        prisma.vendor.findMany({ where: { preferred: true }, orderBy: { name: "asc" } }),
      ]);
      return {
        profile: profile ?? "not set up yet",
        members,
        preferred_vendors: preferredVendors,
      };
    }

    case "update_household_profile": {
      const data: Record<string, unknown> = {};
      for (const field of ["address", "city", "state", "zip", "notes"] as const) {
        if (i[field] !== undefined) data[field] = i[field] === "" ? null : String(i[field]);
      }
      return prisma.householdProfile.upsert({
        where: { id: "household" },
        update: data,
        create: { id: "household", ...data },
      });
    }

    case "add_household_member": {
      return prisma.householdMember.create({
        data: {
          name: String(i.name),
          role: i.role ? String(i.role) : null,
          birthday: i.birthday ? parseDate(String(i.birthday), "birthday") : null,
          notes: i.notes ? String(i.notes) : null,
        },
      });
    }

    case "update_household_member": {
      const data: Record<string, unknown> = {};
      if (i.name !== undefined) data.name = String(i.name);
      if (i.role !== undefined) data.role = i.role === "" ? null : String(i.role);
      if (i.notes !== undefined) data.notes = i.notes === "" ? null : String(i.notes);
      if (i.birthday !== undefined) {
        data.birthday = i.birthday === "" ? null : parseDate(String(i.birthday), "birthday");
      }
      return prisma.householdMember.update({
        where: { id: String(i.member_id) },
        data,
      });
    }

    case "update_vendor": {
      const data: Record<string, unknown> = {};
      if (i.name !== undefined) data.name = String(i.name);
      if (i.category !== undefined) data.category = i.category;
      if (i.phone !== undefined) data.phone = i.phone === "" ? null : String(i.phone);
      if (i.email !== undefined) data.email = i.email === "" ? null : String(i.email);
      if (i.notes !== undefined) data.notes = i.notes === "" ? null : String(i.notes);
      if (i.rating !== undefined) data.rating = Number(i.rating);
      if (i.preferred !== undefined) data.preferred = Boolean(i.preferred);
      return prisma.vendor.update({
        where: { id: String(i.vendor_id) },
        data,
      });
    }

    case "get_house_status": {
      const status = await getHouseStatus();
      return houseStatusSummary(status);
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}
