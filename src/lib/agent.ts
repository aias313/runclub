import Anthropic from "@anthropic-ai/sdk";
import { prisma } from "./db";
import { toolDefinitions, executeTool } from "./tools";
import { buildSystemPrompt } from "./systemPrompt";

const MODEL = process.env.MODEL_ID || "claude-sonnet-4-6";
const MAX_TOOL_ROUNDS = 10;

export type AgentEvent =
  | { type: "conversation"; id: string; title: string | null }
  | { type: "text"; text: string }
  | { type: "tool_use"; name: string }
  | { type: "tool_result"; name: string; ok: boolean }
  | { type: "done" }
  | { type: "error"; message: string };

function getClient(): Anthropic {
  return new Anthropic(); // reads ANTHROPIC_API_KEY from env
}

/**
 * Run one user turn through the agent loop, yielding streamable events.
 * Conversation history is persisted to the messages table as Anthropic
 * content blocks, so tool_use/tool_result pairs survive reloads intact.
 */
export async function* runAgentTurn(
  conversationId: string | null,
  userMessage: string
): AsyncGenerator<AgentEvent> {
  const conversation = conversationId
    ? await prisma.conversation.findUnique({ where: { id: conversationId } })
    : null;

  const convo =
    conversation ??
    (await prisma.conversation.create({
      data: { title: userMessage.slice(0, 80) },
    }));

  yield { type: "conversation", id: convo.id, title: convo.title };

  const stored = await prisma.message.findMany({
    where: { conversationId: convo.id },
    orderBy: { createdAt: "asc" },
  });

  const messages: Anthropic.MessageParam[] = stored.map((m) => ({
    role: m.role as "user" | "assistant",
    content: m.content as unknown as Anthropic.MessageParam["content"],
  }));

  messages.push({ role: "user", content: userMessage });
  await prisma.message.create({
    data: { conversationId: convo.id, role: "user", content: userMessage },
  });

  const client = getClient();
  const system = await buildSystemPrompt();

  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const stream = client.messages.stream({
        model: MODEL,
        max_tokens: 8192,
        system,
        tools: toolDefinitions,
        messages,
      });

      for await (const event of stream) {
        if (
          event.type === "content_block_delta" &&
          event.delta.type === "text_delta"
        ) {
          yield { type: "text", text: event.delta.text };
        }
        if (
          event.type === "content_block_start" &&
          (event.content_block.type === "tool_use" ||
            event.content_block.type === "server_tool_use")
        ) {
          yield { type: "tool_use", name: event.content_block.name };
        }
      }

      const response = await stream.finalMessage();

      messages.push({ role: "assistant", content: response.content });
      await prisma.message.create({
        data: {
          conversationId: convo.id,
          role: "assistant",
          content: response.content as unknown as object,
        },
      });

      // Server-side tools (web_search) hit their iteration limit mid-turn:
      // re-send as-is and the API resumes where it left off.
      if (response.stop_reason === "pause_turn") {
        continue;
      }

      if (response.stop_reason !== "tool_use") {
        yield { type: "done" };
        return;
      }

      const toolUses = response.content.filter(
        (b): b is Anthropic.ToolUseBlock => b.type === "tool_use"
      );

      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const tu of toolUses) {
        try {
          const result = await executeTool(
            tu.name,
            tu.input as Record<string, unknown>
          );
          results.push({
            type: "tool_result",
            tool_use_id: tu.id,
            content: JSON.stringify(result),
          });
          yield { type: "tool_result", name: tu.name, ok: true };
        } catch (err) {
          // Structured error back to Claude so it can recover conversationally.
          results.push({
            type: "tool_result",
            tool_use_id: tu.id,
            content: JSON.stringify({
              error: err instanceof Error ? err.message : String(err),
            }),
            is_error: true,
          });
          yield { type: "tool_result", name: tu.name, ok: false };
        }
      }

      messages.push({ role: "user", content: results });
      await prisma.message.create({
        data: {
          conversationId: convo.id,
          role: "user",
          content: results as unknown as object,
        },
      });
    }

    yield {
      type: "error",
      message: `Stopped after ${MAX_TOOL_ROUNDS} tool rounds — ask me to continue if needed.`,
    };
  } catch (err) {
    yield {
      type: "error",
      message: err instanceof Error ? err.message : "Unexpected error",
    };
  }
}
