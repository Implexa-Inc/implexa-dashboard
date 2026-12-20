import type { ReactNode } from 'react';
import type { DiscoveredAgent } from '@/lib/agent-discovery';
import { ENGINE_LABELS } from '@/lib/outcome-production-detail';

type MarketplaceVersion = {
  agent: Pick<DiscoveredAgent, 'id' | 'version' | 'testedCompatibility'>;
  familyId: string;
  versionId: string | null;
};

function supportedEngines({ agent, familyId, versionId }: MarketplaceVersion) {
  // Discovery can describe a newer publication than the installed version.
  const engines = agent.testedCompatibility?.executionEngines;
  if (!familyId || !versionId || agent.id !== familyId || agent.version?.id !== versionId
      || !Array.isArray(engines) || engines.some(engine => typeof engine !== 'string' || !engine)) {
    return 'Engine support unavailable';
  }
  if (!engines.length) return 'No supported engines declared';
  const names = Object.entries(ENGINE_LABELS).filter(([key]) => engines.includes(key)).map(([, name]) => name);
  if (names.length !== new Set(engines).size) return 'Engine support unknown';
  return `Supported engines · ${names.join(', ')}`;
}

/** Shared role-neutral header. Actions keep their existing writers. */
export default function AgentPageHeader({ title, description, byline, marketplace, actions, more, children }: {
  title: ReactNode;
  description: string;
  byline: ReactNode;
  marketplace?: MarketplaceVersion;
  actions?: ReactNode;
  more?: ReactNode;
  children?: ReactNode;
}) {
  const longDescription = description.length > 160;
  return <header className="agent-page-header">
    <div className="agent-page-heading">
      <div className="min-w-0 flex-1">
        {title}
        <div className="agent-description">
          <p className={longDescription ? 'agent-page-lede agent-description-preview' : 'agent-page-lede'}>{description}</p>
          {longDescription && <details><summary>More</summary><p className="text-reading agent-page-lede">{description}</p></details>}
        </div>
        <div className="agent-page-byline">{byline}</div>
        {marketplace && <p className="mt-2 text-secondary text-ink-300">{supportedEngines(marketplace)}</p>}
      </div>
      {(actions || more) && <div className="flex shrink-0 flex-wrap items-start gap-2">
        {actions}
        {more && <details className="agent-page-more">
          <summary aria-label="More agent actions">⋯</summary>
          <div className="agent-page-menu">{more}</div>
        </details>}
      </div>}
    </div>
    {children}
  </header>;
}
