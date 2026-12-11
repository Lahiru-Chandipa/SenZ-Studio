import { ArrowLeft, Construction, Trophy } from "lucide-react";
import type { AppRouteId, NavItemDefinition } from "../../app/navigation";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { PageHeader } from "../../components/ui/PageHeader";

interface ComingSoonPageProps {
  item: NavItemDefinition;
  onBackHome: () => void;
  onNavigate: (route: AppRouteId) => void;
}

export function ComingSoonPage({ item, onBackHome, onNavigate }: ComingSoonPageProps) {
  const Icon = item.icon;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <PageHeader
        title={item.label}
        description={item.shortDescription}
        badge={<Badge tone="neutral">Under Development</Badge>}
        actions={
          <Button
            variant="secondary"
            size="sm"
            leadingIcon={<ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.7} />}
            onClick={onBackHome}
          >
            Back to Home
          </Button>
        }
      />

      <div className="flex flex-1 items-center justify-center overflow-y-auto p-6">
        <Card surface="panel" className="w-full max-w-lg p-7">
          <div className="flex flex-col items-start gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-[10px] border border-[var(--border-strong)] bg-[var(--bg-elevated)]">
                <Icon
                  className="h-5 w-5 text-[var(--text-secondary)]"
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-[15px] leading-5 font-semibold text-[var(--text-primary)]">
                    {item.label}
                  </h2>
                  <Badge tone="ranking">
                    <Construction className="h-3 w-3" strokeWidth={1.7} aria-hidden="true" />
                    <span>Coming Soon</span>
                  </Badge>
                </div>
                <p className="mt-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                  Planned for a future SenZ Studio milestone
                </p>
              </div>
            </div>

            <p className="text-[13px] leading-5 text-[var(--text-secondary)]">
              {item.comingSoonDescription ?? item.shortDescription}
            </p>

            <div className="w-full rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-[12px] leading-5 text-[var(--text-secondary)]">
              SenZ Studio is prioritizing <strong className="font-semibold text-[var(--text-primary)]">Video Ranking</strong> as
              the first complete end-to-end offline workflow before unlocking this tool.
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-2.5">
              <Button
                variant="primary"
                leadingIcon={<ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.7} />}
                onClick={onBackHome}
              >
                Back to Home
              </Button>
              <Button
                variant="secondary"
                leadingIcon={<Trophy className="h-3.5 w-3.5" strokeWidth={1.7} />}
                onClick={() => onNavigate("video-ranking")}
              >
                Open Video Ranking
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
