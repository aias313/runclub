"use client";

import { useEffect, useRef, useState } from "react";
import RemindersPanel from "./RemindersPanel";

type ChatMessage = { role: string; text: string };
type Conversation = { id: string; title: string | null; createdAt: string };

export default function Chat() {
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState<string | null>(null);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/profile")
      .then((r) => r.json())
      .then((p) => setNeedsOnboarding(!p.complete))
      .catch(() => {});
    fetch("/api/conversations")
      .then((r) => r.json())
      .then((list: Conversation[]) => {
        setConversations(list);
        if (list.length) loadConversation(list[0].id);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, activity]);

  async function loadConversation(id: string) {
    const res = await fetch(`/api/conversations/${id}`);
    const data = await res.json();
    setConversationId(id);
    setMessages(data.messages);
  }

  function newConversation() {
    setConversationId(null);
    setMessages([]);
  }

  async function send(textArg?: string) {
    const text = (textArg ?? input).trim();
    if (!text || busy) return;
    setInput("");
    setBusy(true);
    setMessages((m) => [...m, { role: "user", text }, { role: "assistant", text: "" }]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId, message: text }),
      });
      if (!res.ok || !res.body) throw new Error(`Request failed (${res.status})`);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";

        for (const raw of events) {
          const line = raw.trim();
          if (!line.startsWith("data: ")) continue;
          const event = JSON.parse(line.slice(6));

          if (event.type === "conversation") {
            setConversationId(event.id);
          } else if (event.type === "text") {
            setActivity(null);
            setMessages((m) => {
              const copy = [...m];
              const last = copy[copy.length - 1];
              copy[copy.length - 1] = { ...last, text: last.text + event.text };
              return copy;
            });
          } else if (event.type === "tool_use") {
            setActivity(`Working: ${event.name.replaceAll("_", " ")}…`);
            // New text after a tool round goes into a fresh assistant bubble
            // if the current one already has content.
            setMessages((m) => {
              const last = m[m.length - 1];
              return last.text ? [...m, { role: "assistant", text: "" }] : m;
            });
          } else if (event.type === "error") {
            setActivity(null);
            setMessages((m) => [...m, { role: "error", text: event.message }]);
          }
        }
      }
    } catch (err) {
      setMessages((m) => [
        ...m,
        { role: "error", text: err instanceof Error ? err.message : "Something went wrong" },
      ]);
    } finally {
      setActivity(null);
      setBusy(false);
      // Drop a trailing empty assistant bubble if the turn ended on a tool round.
      setMessages((m) =>
        m.length && m[m.length - 1].role === "assistant" && !m[m.length - 1].text
          ? m.slice(0, -1)
          : m
      );
      fetch("/api/conversations")
        .then((r) => r.json())
        .then(setConversations)
        .catch(() => {});
      fetch("/api/profile")
        .then((r) => r.json())
        .then((p) => setNeedsOnboarding(!p.complete))
        .catch(() => {});
    }
  }

  return (
    <div className="flex flex-col flex-1 min-h-0 gap-3">
      <RemindersPanel />

      {needsOnboarding && (
        <div className="rounded-xl border border-blue-800/60 bg-blue-950/30 px-4 py-3 flex items-center justify-between gap-3 text-sm">
          <span>
            👋 New here? Tell Alfred about your home — location, family, go-to
            providers — so it can find local services for you.
          </span>
          <button
            onClick={() => send("Hi Alfred — let's set up my household profile.")}
            disabled={busy}
            className="px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-40 shrink-0 font-medium"
          >
            Set up
          </button>
        </div>
      )}

      <div className="flex items-center gap-2 text-sm">
        <button
          onClick={newConversation}
          className="px-3 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
        >
          + New conversation
        </button>
        {conversations.length > 0 && (
          <select
            value={conversationId ?? ""}
            onChange={(e) => e.target.value && loadConversation(e.target.value)}
            className="bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1.5 text-zinc-300 max-w-[60%]"
          >
            <option value="">History…</option>
            {conversations.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title ?? "Untitled"}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="flex-1 overflow-y-auto space-y-3 pb-2">
        {messages.length === 0 && (
          <p className="text-zinc-500 text-sm pt-8 text-center">
            Ask Alfred about tasks, reminders, or vendors — e.g. “what’s overdue?”
            or “remind me to water the plants every Sunday.”
          </p>
        )}
        {messages.map((m, idx) =>
          m.text || m.role !== "assistant" ? (
            <div
              key={idx}
              className={
                m.role === "user"
                  ? "ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-blue-600/90 px-4 py-2 whitespace-pre-wrap"
                  : m.role === "error"
                    ? "max-w-[85%] rounded-xl bg-red-900/40 border border-red-800 px-4 py-2 text-red-200 text-sm"
                    : "max-w-[85%] rounded-2xl rounded-bl-sm bg-zinc-800/80 px-4 py-2 whitespace-pre-wrap"
              }
            >
              {m.text}
            </div>
          ) : null
        )}
        {activity && <p className="text-xs text-zinc-500 italic">{activity}</p>}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className="flex gap-2"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Message Alfred…"
          className="flex-1 bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-2.5 outline-none focus:border-zinc-600"
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 font-medium"
        >
          Send
        </button>
      </form>
    </div>
  );
}
