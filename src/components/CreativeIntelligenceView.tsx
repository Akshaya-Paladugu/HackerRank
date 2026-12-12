import { useState } from 'react';
import { Film, Image, Info, LayoutGrid, Type as TypeIcon } from 'lucide-react';
import { computeDerivedMetrics, inspect_ad_creative } from '../shared/agentTools.ts';
import type { CampaignDataset, CreativeFormat, CreativeStatus } from '../shared/types.ts';

const ALL_FORMATS: CreativeFormat[] = ['Video', 'Static Image', 'Carousel', 'Search Text'];

export function CreativeIntelligenceView({
  dataset,
  selectedClientId,
}: {
  dataset: CampaignDataset;
  selectedClientId: string;
}) {
  const [formatFilter, setFormatFilter] = useState<'ALL' | CreativeFormat>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | CreativeStatus>('ALL');

  const res = inspect_ad_creative(dataset, { clientId: selectedClientId });
  if (!res.ok) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-600">
        {res.error || 'No creative assets available.'}
      </div>
    );
  }

  // Build format comparison across Video, Static Image, Carousel, Search Text
  const formatComparison = ALL_FORMATS.map((fmt) => {
    const items = res.creatives.filter((a) => a.format === fmt);
    const raw = items.reduce(
      (acc, a) => {
        acc.spend += a.spend;
        acc.impressions += a.impressions;
        acc.clicks += a.clicks;
        acc.conversions += a.conversions;
        acc.revenue += a.revenue;
        return acc;
      },
      { spend: 0, impressions: 0, clicks: 0, conversions: 0, revenue: 0 }
    );
    const derived = computeDerivedMetrics(raw);
    const avgFatigue =
      items.length > 0
        ? Math.round(items.reduce((s, a) => s + a.fatigueScore, 0) / items.length)
        : null;
    const sufficient = raw.impressions >= 1000 && raw.clicks >= 30;
    return {
      format: fmt,
      count: items.length,
      ...raw,
      derived,
      avgFatigue,
      sufficient,
    };
  });

  const filtered = res.creatives.filter((ad) => {
    if (formatFilter !== 'ALL' && ad.format !== formatFilter) return false;
    if (statusFilter !== 'ALL' && ad.creativeStatus !== statusFilter) return false;
    return true;
  });

  const FormatIcon = ({ format }: { format: CreativeFormat }) => {
    if (format === 'Video') return <Film className="w-4 h-4 text-slate-500" />;
    if (format === 'Carousel') return <LayoutGrid className="w-4 h-4 text-slate-500" />;
    if (format === 'Search Text') return <TypeIcon className="w-4 h-4 text-slate-500" />;
    return <Image className="w-4 h-4 text-slate-500" />;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {res.clientId} · {dataset.dataSource} · {res.summary.totalCreatives} Creative Units
          </p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-1">
            Creative Intelligence &amp; Format Diagnostics
          </h1>
        </div>
        <div className="text-xs font-mono text-slate-600">
          Winners: {res.summary.winners} · Promising: {res.summary.promising} · Fatigued:{' '}
          {res.summary.fatigued} · Underperforming: {res.summary.underperforming} · Needs Evidence:{' '}
          {res.summary.needsEvidence}
        </div>
      </div>

      {/* Status Classification Rules & Metric Source Clarification */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 text-xs text-slate-700 space-y-2">
        <div className="flex items-start gap-2">
          <Info className="w-4 h-4 text-[#0B1528] shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold text-slate-900">
              Classification Rules &amp; Metric Provenance ({dataset.dataSource}):{' '}
            </span>
            Creative statuses are deterministic classifications, not subjective labels:{' '}
            <span className="font-mono font-semibold text-amber-700">Needs Evidence</span> (&lt;500
            impressions or &lt;15 clicks),{' '}
            <span className="font-mono font-semibold text-red-700">Fatigued</span> (recorded fatigue
            score &gt;= 70/100),{' '}
            <span className="font-mono font-semibold text-red-700">Underperforming</span> (violates
            client protected metric),{' '}
            <span className="font-mono font-semibold text-emerald-700">Winner</span> (beats parent
            campaign objective with compliant protected metric &amp; fatigue &lt; 70), and{' '}
            <span className="font-mono font-semibold text-slate-800">Promising</span> (compliant
            baseline with headroom to test). All metrics (ROAS, CPA, CTR, CVR) are computed directly
            from recorded impressions, clicks, spend, conversions, and revenue; no unverified
            &quot;toxicity&quot; metric exists in the dataset.
          </div>
        </div>
      </div>

      {/* Format Comparison Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">
            Creative Format Comparison (Actuals &amp; Sample Sufficiency)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">Format</th>
                <th className="py-2.5 px-3 text-right">Ads</th>
                <th className="py-2.5 px-3 text-right">Actual Spend</th>
                <th className="py-2.5 px-3 text-right">CTR</th>
                <th className="py-2.5 px-3 text-right">CPA</th>
                <th className="py-2.5 px-3 text-right">ROAS</th>
                <th className="py-2.5 px-3 text-right">Avg Fatigue</th>
                <th className="py-2.5 px-4 text-right">Comparison Validity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {formatComparison.map((row) => (
                <tr key={row.format} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-semibold text-slate-900">{row.format}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{row.count}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    ${row.spend.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {row.count > 0 ? `${row.derived.ctrPct.toFixed(2)}%` : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {row.count > 0 && row.derived.cpa !== null ? `$${row.derived.cpa.toFixed(2)}` : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                    {row.count > 0 ? `${row.derived.roas.toFixed(2)}x` : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {row.avgFatigue !== null ? `${row.avgFatigue}/100` : '—'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono text-[11px]">
                    {row.count === 0 ? (
                      <span className="text-slate-400">No creatives</span>
                    ) : row.sufficient ? (
                      <span className="text-emerald-700 font-semibold">SUFFICIENT SAMPLE</span>
                    ) : (
                      <span className="text-amber-700 font-semibold">INSUFFICIENT DATA</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Filter Bars */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-md">
          {(['ALL', ...ALL_FORMATS] as const).map((fmt) => (
            <button
              key={fmt}
              onClick={() => setFormatFilter(fmt)}
              className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors cursor-pointer ${
                formatFilter === fmt
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {fmt === 'ALL' ? 'All Formats' : fmt}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-md">
          {(['ALL', 'Winner', 'Promising', 'Fatigued', 'Underperforming', 'Needs Evidence'] as const).map(
            (st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors cursor-pointer ${
                  statusFilter === st
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st === 'ALL' ? 'All Statuses' : st}
              </button>
            )
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-500">
          No ad creatives match the selected format and status filters.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((ad) => (
            <div key={ad.adId} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="p-2 bg-slate-100 rounded-md mt-0.5">
                    <FormatIcon format={ad.format} />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">{ad.adName}</h3>
                    <div className="text-[11px] font-mono text-slate-500">
                      {ad.adId} · Campaign: {ad.campaignName} ({ad.channel})
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {ad.format} ({ad.version}) · {ad.evidenceConfidence} Confidence · Source:{' '}
                      {dataset.dataSource}
                    </div>
                  </div>
                </div>
                <span
                  className={`text-xs font-mono font-semibold shrink-0 ${
                    ad.creativeStatus === 'Winner'
                      ? 'text-emerald-700'
                      : ad.creativeStatus === 'Fatigued' || ad.creativeStatus === 'Underperforming'
                        ? 'text-red-700'
                        : ad.creativeStatus === 'Needs Evidence'
                          ? 'text-amber-700'
                          : 'text-slate-700'
                  }`}
                >
                  {ad.creativeStatus}
                </span>
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-1.5 text-xs">
                <div>
                  <span className="font-semibold text-slate-700">Status Basis (Estimated): </span>
                  <span className="text-slate-700">{ad.statusReason}</span>
                </div>
                <div>
                  <span className="font-semibold text-slate-700">Recommended Action: </span>
                  <span className="text-blue-800">{ad.improvementAction}</span>
                </div>
                <div>
                  <span className="font-semibold text-slate-700">Headline &amp; Copy: </span>
                  <span className="text-slate-600">
                    &quot;{ad.headline}&quot; — {ad.primaryCopy}
                  </span>
                </div>
                <div>
                  <span className="font-semibold text-slate-700">Visual Spec: </span>
                  <span className="text-slate-600">{ad.imageDescription}</span>
                </div>
                {ad.format === 'Video' && (
                  <div>
                    <span className="font-semibold text-slate-700">
                      Video Spec ({ad.durationSec}s):{' '}
                    </span>
                    <span className="text-slate-600">{ad.videoDescription}</span>
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 grid grid-cols-4 gap-2 text-xs">
                <div>
                  <div className="text-[11px] text-slate-500">Actual ROAS</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900">
                    {ad.metrics.roas.toFixed(2)}x
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Actual CTR</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900">
                    {ad.metrics.ctrPct.toFixed(2)}%
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Actual CPA</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900">
                    {ad.metrics.cpa !== null ? `$${ad.metrics.cpa.toFixed(2)}` : 'n/a'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">
                    {ad.thumbstopRatePct !== null ? 'Thumbstop / Fatigue' : 'Fatigue Score'}
                  </div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900">
                    {ad.thumbstopRatePct !== null ? `${ad.thumbstopRatePct}% · ` : ''}
                    {ad.fatigueScore}/100
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
