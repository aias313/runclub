import { prisma } from "@/lib/db";

export async function GET() {
  const conversations = await prisma.conversation.findMany({
    orderBy: { createdAt: "desc" },
    take: 30,
    select: { id: true, title: true, createdAt: true },
  });
  return Response.json(conversations);
}
