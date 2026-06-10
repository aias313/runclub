import { prisma } from "@/lib/db";

/** Used by the chat UI to decide whether to show the onboarding banner. */
export async function GET() {
  const profile = await prisma.householdProfile.findUnique({
    where: { id: "household" },
  });
  const complete = !!profile && !!(profile.city || profile.zip);
  return Response.json({ complete });
}
