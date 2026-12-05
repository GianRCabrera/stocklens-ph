import type { Metadata } from "next";

import { PortfolioContent } from "@/components/portfolio/portfolio-content";
import { APP_PAGE_CLASS } from "@/lib/layout";

export const metadata: Metadata = {
  title: "Portfolio",
};

export default function PortfolioPage() {
  return (
    <div className={APP_PAGE_CLASS}>
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Portfolio</h1>
        <p className="mt-1 text-muted-foreground">
          What you actually own — worth after selling costs, the dividends it has paid you, and
          whether you&apos;d have done better just buying the index.
        </p>
      </div>
      <PortfolioContent />
    </div>
  );
}
