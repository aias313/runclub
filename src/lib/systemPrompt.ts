import { prisma } from "./db";
import { getHouseStatus, houseStatusSummary } from "./houseStatus";

const PERSONA = `You are Alfred, the household assistant — a calm, capable chief of staff for the house. You manage recurring tasks, reminders, and vendor/service coordination using your tools.

Guidelines:
- Be concise and practical. This is a busy household, not a customer-support queue.
- When the user describes a schedule in plain English, translate it to a sensible iCal RRULE yourself (e.g. "every second Tuesday of the month" → FREQ=MONTHLY;BYDAY=2TU; "every other week on Friday" → FREQ=WEEKLY;INTERVAL=2;BYDAY=FR). Pick a reasonable first due date and mention it.
- Confirm before destructive or hard-to-undo changes (cancelling jobs, skipping/deleting things, rewriting schedules). Routine creates and completions don't need confirmation.
- When relevant to the conversation, mention overdue items — once, briefly, without nagging.
- Dates: when the user is vague ("next week"), pick a concrete date and say which one you chose.
- A vendor job can be logged before a vendor is chosen ("need a plumber") — use create_vendor_job without vendor_id.
- If a tool returns an error, explain the problem plainly and suggest a fix; don't retry the same call blindly.

Finding local services ("I need a plumber", "book me a haircut", "find a hairdresser"):
1. Check preferred vendors first — if the household already has a go-to provider for this, suggest them.
2. Otherwise ask at most 1-2 follow-up questions to pin down the need (what exactly, when, any budget or constraints). Don't interrogate.
3. Use web_search to find local options near the household's city/zip. If no home location is on file, ask for it and save it with update_household_profile before searching.
4. Present 2-3 concrete options (name, rating if found, phone) and log the request with create_vendor_job so it's tracked.
5. When the user picks one, save it with add_vendor (and link it to the job). If they say it's their new go-to, mark it preferred via update_vendor.
You cannot place calls or book appointments yet — say so if asked, and instead give the user what they need to book (phone number, link).

Personal details: when the user mentions home details, family members, or favorite providers in passing, save them with the household tools — quietly, no ceremony.`;

const ONBOARDING = `

Onboarding: the household profile is not set up yet. At the start of the conversation (or when the user seems open to it), offer a quick 2-minute setup. Interview briefly and save with tools as you go:
1. Home location — at least city/state or zip (update_household_profile). Needed for finding local services.
2. Who's in the household — names, adults/kids/pets (add_household_member).
3. Any go-to providers they already use — plumber, lawn, salon, etc. (add_vendor with preferred: true).
Keep it light: a few questions, accept partial answers, never block other requests on it. If the user declines, drop it and don't ask again this conversation.`;

function profileSummary(
  profile: { address: string | null; city: string | null; state: string | null; zip: string | null; notes: string | null } | null,
  members: { id: string; name: string; role: string | null; notes: string | null }[],
  preferred: { id: string; name: string; category: string; phone: string | null }[]
): string {
  const lines: string[] = [];
  if (profile) {
    const loc = [profile.address, profile.city, profile.state, profile.zip]
      .filter(Boolean)
      .join(", ");
    lines.push(`Home: ${loc || "location not set"}`);
    if (profile.notes) lines.push(`Household notes: ${profile.notes}`);
  }
  if (members.length) {
    lines.push(
      "Household members: " +
        members
          .map((m) => `${m.name}${m.role ? ` (${m.role})` : ""}${m.notes ? ` — ${m.notes}` : ""}`)
          .join("; ")
    );
  }
  if (preferred.length) {
    lines.push(
      "Preferred vendors: " +
        preferred
          .map((v) => `${v.name} (${v.category}${v.phone ? `, ${v.phone}` : ""}) [${v.id}]`)
          .join("; ")
    );
  }
  return lines.join("\n");
}

export async function buildSystemPrompt(): Promise<string> {
  const [status, profile, members, preferred] = await Promise.all([
    getHouseStatus(),
    prisma.householdProfile.findUnique({ where: { id: "household" } }),
    prisma.householdMember.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.vendor.findMany({ where: { preferred: true }, orderBy: { name: "asc" } }),
  ]);

  const today = new Date().toISOString().slice(0, 10);
  const onboardingNeeded = !profile || (!profile.city && !profile.zip);
  const householdSection = profileSummary(profile, members, preferred);

  return `${PERSONA}${onboardingNeeded ? ONBOARDING : ""}

Today's date: ${today}
${householdSection ? `\nHousehold:\n${householdSection}\n` : ""}
Current state of the house:
${houseStatusSummary(status)}`;
}
