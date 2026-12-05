import { notFound } from "next/navigation";

import { PageShell } from "@/components/layout/page-shell";
import { StockCompanyStats } from "@/components/stock/stock-company-stats";
import { StockDetailTabs } from "@/components/stock/stock-detail-tabs";
import { StockFundamentals } from "@/components/stock/stock-fundamentals";
import { StockHeader } from "@/components/stock/stock-header";
import { StockMetrics } from "@/components/stock/stock-metrics";
import { StockSignalCard } from "@/components/stock/stock-signal-card";
import { pathToTicker } from "@/lib/forecast";
import { isAnalyzedTicker, getPseCompanyByTicker } from "@/lib/pse/universe";
import { getStockAnalysis } from "@/lib/services/stock-service";
import { getSignalReality } from "@/lib/signal/reality-service";
import { getSignalRealitySummary } from "@/lib/signal/reality-summary";

type StockPageProps = {
  params: Promise<{ ticker: string }>;
};

export default async function StockPage({ params }: StockPageProps) {
  const { ticker: path } = await params;
  const ticker = pathToTicker(path);
  if (!ticker) {
    notFound();
  }

  const company = getPseCompanyByTicker(ticker);
  if (!company) {
    notFound();
  }

  let analysis;
  try {
    analysis = await getStockAnalysis(ticker);
  } catch {
    notFound();
  }

  const showNarrative = isAnalyzedTicker(ticker);
  // A failed reality-check backtest shouldn't take the stock page down.
  const stockReality = await getSignalReality(ticker).catch(() => null);

  return (
    <PageShell>
      <StockHeader analysis={analysis} />
      <StockMetrics analysis={analysis} />
      <StockCompanyStats analysis={analysis} />
      <StockFundamentals analysis={analysis} />
      <StockSignalCard
        analysis={analysis}
        realitySummary={getSignalRealitySummary()}
        stockReality={stockReality}
      />
      <StockDetailTabs analysis={analysis} showNarrative={showNarrative} />
    </PageShell>
  );
}
