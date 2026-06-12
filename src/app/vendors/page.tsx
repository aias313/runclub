import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function Vendors() {
  const vendors = await prisma.vendor.findMany({
    include: { jobs: { orderBy: { updatedAt: "desc" } } },
    orderBy: [{ preferred: "desc" }, { name: "asc" }],
  });

  return (
    <div className="space-y-4">
      {vendors.length === 0 && (
        <p className="text-zinc-500 text-sm">
          No vendors yet — ask Alfred to add one.
        </p>
      )}
      {vendors.map((v) => (
        <div key={v.id} className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
          <div className="flex items-baseline justify-between">
            <h2 className="font-medium">
              {v.name}
              {v.preferred && (
                <span className="ml-2 text-xs rounded-full bg-amber-900/50 text-amber-300 px-2 py-0.5 align-middle">
                  ★ go-to
                </span>
              )}
            </h2>
            <span className="text-xs uppercase tracking-wide text-zinc-500">
              {v.category}
              {v.rating ? ` · ${"★".repeat(v.rating)}` : ""}
            </span>
          </div>
          <p className="text-sm text-zinc-400 mt-1">
            {[v.phone, v.email].filter(Boolean).join(" · ") || "No contact info"}
          </p>
          {v.notes && <p className="text-sm text-zinc-500 mt-1">{v.notes}</p>}
          {v.jobs.length > 0 && (
            <ul className="mt-3 border-t border-zinc-800 pt-2 space-y-1.5">
              {v.jobs.map((j) => (
                <li key={j.id} className="text-sm flex justify-between gap-3">
                  <span className="text-zinc-300">{j.description}</span>
                  <span className="text-zinc-500 capitalize shrink-0">
                    {j.status}
                    {j.cost != null && ` · $${j.cost}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}
