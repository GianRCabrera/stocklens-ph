"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { TrendingUp } from "lucide-react";

import { BrandLogo } from "@/components/brand/brand-logo";
import { isNavItemActive } from "@/lib/navigation";
import { cn } from "@/lib/utils";

/** Forecasts gave up its bottom-bar slot to Planner, so it lives up here on
 * mobile. */
export function MobileTopBar() {
  const pathname = usePathname();
  const active = isNavItemActive(pathname, "/forecasts");

  return (
    <header className="flex h-14 items-center justify-between border-b bg-card px-4 md:hidden">
      <BrandLogo markSize={24} />
      <Link
        href="/forecasts"
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm",
          active ? "text-primary" : "text-muted-foreground hover:text-foreground",
        )}
      >
        <TrendingUp className="h-4 w-4" aria-hidden />
        Forecasts
      </Link>
    </header>
  );
}
