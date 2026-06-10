import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Alfred",
  description: "Household task assistant",
};

const nav = [
  { href: "/", label: "Chat" },
  { href: "/dashboard", label: "Dashboard" },
  { href: "/vendors", label: "Vendors" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen flex flex-col">
        <header className="border-b border-zinc-800 px-4 py-3 flex items-center gap-6">
          <span className="font-semibold tracking-tight">🎩 Alfred</span>
          <nav className="flex gap-4 text-sm text-zinc-400">
            {nav.map((n) => (
              <Link key={n.href} href={n.href} className="hover:text-zinc-100">
                {n.label}
              </Link>
            ))}
          </nav>
        </header>
        <main className="flex-1 flex flex-col max-w-3xl w-full mx-auto px-4 py-4">
          {children}
        </main>
      </body>
    </html>
  );
}
