import { prisma } from "@/lib/db";

type ContentBlock = { type: string; text?: string; name?: string };

/** Flatten stored Anthropic content blocks into displayable chat turns. */
function toDisplay(role: string, content: unknown): { role: string; text: string } | null {
  if (typeof content === "string") {
    return { role, text: content };
  }
  if (Array.isArray(content)) {
    const blocks = content as ContentBlock[];
    // Tool-result messages are stored with role 'user' but aren't user-visible.
    if (blocks.every((b) => b.type === "tool_result")) return null;
    const text = blocks
      .filter((b) => b.type === "text" && b.text)
      .map((b) => b.text)
      .join("");
    if (!text) return null;
    return { role, text };
  }
  return null;
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const messages = await prisma.message.findMany({
    where: { conversationId: id },
    orderBy: { createdAt: "asc" },
  });

  const display = messages
    .map((m) => toDisplay(m.role, m.content))
    .filter((m): m is { role: string; text: string } => m !== null);

  return Response.json({ id, messages: display });
}
