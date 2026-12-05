import { JournalContent } from "@/components/journal/journal-content";
import { APP_PAGE_CLASS } from "@/lib/layout";

export default function JournalPage() {
  return (
    <div className={APP_PAGE_CLASS}>
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Prediction Journal</h1>
        <p className="mt-1 text-muted-foreground">
          Track whether the models&apos; 7-day leans actually worked on the calls you cared
          about.
        </p>
      </div>
      <JournalContent />
    </div>
  );
}
