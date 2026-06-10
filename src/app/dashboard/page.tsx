import { getHouseStatus } from "@/lib/houseStatus";

export const dynamic = "force-dynamic";

function dateLabel(d: Date | null) {
  return d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "no date";
}

export default async function Dashboard() {
  const status = await getHouseStatus();

  return (
    <div className="space-y-6">
      <section>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-red-400 mb-2">
          Overdue
        </h2>
        {status.overdueTasks.length === 0 ? (
          <p className="text-zinc-500 text-sm">Nothing overdue. 🎉</p>
        ) : (
          <ul className="space-y-2">
            {status.overdueTasks.map((t) => (
              <li
                key={t.id}
                className="rounded-lg border border-red-900/60 bg-red-950/30 px-4 py-2.5 flex justify-between text-sm"
              >
                <span>
                  {t.title}
                  {t.assignee && <span className="text-zinc-400"> · {t.assignee.name}</span>}
                </span>
                <span className="text-red-300">{dateLabel(t.dueDate)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400 mb-2">
          This week
        </h2>
        {status.upcomingTasks.length === 0 ? (
          <p className="text-zinc-500 text-sm">No tasks due this week.</p>
        ) : (
          <ul className="space-y-2">
            {status.upcomingTasks.map((t) => (
              <li
                key={t.id}
                className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-4 py-2.5 flex justify-between text-sm"
              >
                <span>
                  {t.title}
                  {t.rrule && <span className="text-zinc-500"> ↻</span>}
                  {t.assignee && <span className="text-zinc-400"> · {t.assignee.name}</span>}
                </span>
                <span className="text-zinc-400">{dateLabel(t.dueDate)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-400 mb-2">
          Open vendor jobs
        </h2>
        {status.openVendorJobs.length === 0 ? (
          <p className="text-zinc-500 text-sm">No open jobs.</p>
        ) : (
          <ul className="space-y-2">
            {status.openVendorJobs.map((j) => (
              <li
                key={j.id}
                className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-4 py-2.5 flex justify-between text-sm"
              >
                <span>
                  {j.description}
                  <span className="text-zinc-400">
                    {" "}
                    · {j.vendor ? j.vendor.name : "no vendor yet"}
                  </span>
                </span>
                <span className="text-zinc-400 capitalize">{j.status}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
