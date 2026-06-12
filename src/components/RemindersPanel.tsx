"use client";

import { useEffect, useState } from "react";

type Reminder = {
  id: string;
  message: string;
  remindAt: string;
  task: { id: string; title: string } | null;
};

export default function RemindersPanel() {
  const [reminders, setReminders] = useState<Reminder[]>([]);

  async function refresh() {
    try {
      const res = await fetch("/api/reminders");
      if (res.ok) setReminders(await res.json());
    } catch {
      // panel is best-effort
    }
  }

  useEffect(() => {
    refresh();
    const interval = setInterval(refresh, 60_000);
    return () => clearInterval(interval);
  }, []);

  async function dismiss(id: string) {
    setReminders((r) => r.filter((x) => x.id !== id));
    await fetch("/api/reminders", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
  }

  if (!reminders.length) return null;

  return (
    <div className="rounded-xl border border-amber-700/50 bg-amber-950/30 px-4 py-3 space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-amber-400">
        Reminders
      </p>
      {reminders.map((r) => (
        <div key={r.id} className="flex items-center justify-between gap-3 text-sm">
          <span>
            {r.message}
            {r.task && <span className="text-zinc-400"> · {r.task.title}</span>}
          </span>
          <button
            onClick={() => dismiss(r.id)}
            className="text-xs text-zinc-400 hover:text-zinc-100 shrink-0"
          >
            Dismiss
          </button>
        </div>
      ))}
    </div>
  );
}
