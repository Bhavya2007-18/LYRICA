"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

interface TopNavProps {
  transparent?: boolean;
  rightSlot?: React.ReactNode;
}

export function TopNav({ transparent = false, rightSlot }: TopNavProps) {
  const pathname = usePathname();

  const links = [
    { href: "/", label: "Overview" },
    { href: "/studio", label: "Studio & Library" },
    { href: "/visualizer", label: "Visualizer" },
  ];

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-40 transition-colors duration-300 ${
        transparent
          ? "bg-gradient-to-b from-[#050506]/85 via-[#050506]/40 to-transparent"
          : "bg-[#050506]/92 border-b border-[rgba(244,239,230,0.1)] backdrop-blur-sm"
      }`}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-6 sm:px-10">
        <Link
          href="/"
          className="group flex items-baseline gap-2.5 focus:outline-none"
          aria-label="LYRICA Home"
        >
          <span className="font-editorial text-2xl tracking-[0.18em] text-[#f4efe6] transition-colors group-hover:text-white">
            LYRICA
          </span>
          <span className="hidden text-[10px] uppercase tracking-[0.28em] text-[#9e988f] sm:inline">
            No. 01
          </span>
        </Link>

        <nav aria-label="Primary navigation" className="flex items-center gap-6 sm:gap-9">
          {links.map((item) => {
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`relative py-1 text-[11px] uppercase tracking-[0.22em] transition-colors ${
                  active
                    ? "text-[#f4efe6]"
                    : "text-[#9e988f] hover:text-[#f4efe6]"
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute -bottom-0.5 left-0 right-0 h-px bg-[#dc1e35]" />
                )}
              </Link>
            );
          })}
          {rightSlot}
        </nav>
      </div>
    </header>
  );
}
