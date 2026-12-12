import { useState } from 'react';
import type { BudgetAllocationRow, EnrichedCampaign } from '../shared/types.ts';

export function BudgetComparisonChart({
  allocations,
  unallocatedBudget,
  totalBudget,
}: {
  allocations: BudgetAllocationRow[];
  unallocatedBudget: number;
  totalBudget: number;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const maxVal = Math.max(
    1,
    ...allocations.map((a) => Math.max(a.historicalSpend, a.recommendedBudget)),
    unallocatedBudget
  );

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Historical Spend vs. Evidence-Backed Allocation
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Fixed total budget ${totalBudget.toLocaleString()} · Every bar color corresponds to an explicit constraint status
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 inline-block" />
            Historical Spend
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#0B1528] inline-block" />
            Recommended Budget (Compliant)
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block" />
            Blocked ($0 · Protected Metric Violation)
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-amber-300 border border-amber-600 inline-block" />
            Held ($0 · Insufficient Evidence)
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" />
            Unallocated Safety Reserve
          </span>
        </div>
      </div>

      <div className="space-y-3">
        {allocations.map((row) => {
          const histPct = Math.min(100, (row.historicalSpend / maxVal) * 100);
          const recPct = Math.min(100, (row.recommendedBudget / maxVal) * 100);
          const isHovered = hoveredId === row.campaignId;
          const isBlocked = row.protectedMetricStatus === 'VIOLATION';
          const isInsufficient = row.evidenceConfidence === 'INSUFFICIENT';

          return (
            <div
              key={row.campaignId}
              onMouseEnter={() => setHoveredId(row.campaignId)}
              onMouseLeave={() => setHoveredId(null)}
              className={`p-2.5 rounded-md border transition-colors ${
                isHovered ? 'bg-slate-50 border-slate-200' : 'border-transparent'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-slate-500">{row.campaignId}</span>
                  <span className="font-medium text-slate-900 truncate">{row.campaignName}</span>
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-500">{row.channel}</span>
                  {isBlocked && (
                    <span className="text-[11px] font-mono font-semibold text-red-700">
                      [BLOCKED: VIOLATION]
                    </span>
                  )}
                  {isInsufficient && (
                    <span className="text-[11px] font-mono font-semibold text-amber-700">
                      [HELD: INSUFFICIENT EVIDENCE]
                    </span>
                  )}
                </div>
                <div className="font-mono tabular-nums text-slate-700 shrink-0">
                  Hist ${row.historicalSpend.toLocaleString()} → Rec{' '}
                  <span className="font-semibold text-slate-900">
                    ${row.recommendedBudget.toLocaleString()}
                  </span>{' '}
                  <span
                    className={
                      row.deltaAmount > 0
                        ? 'text-emerald-700'
                        : row.deltaAmount < 0
                          ? 'text-red-700'
                          : 'text-slate-500'
                    }
                  >
                    ({row.deltaAmount >= 0 ? '+' : ''}
                    ${row.deltaAmount.toLocaleString()})
                  </span>
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="h-2 bg-slate-100 rounded-xs overflow-hidden" title={`Historical: $${row.historicalSpend.toLocaleString()}`}>
                  <div
                    className="h-full bg-slate-300 transition-all duration-200"
                    style={{ width: `${histPct}%` }}
                  />
                </div>
                <div className="h-2 bg-slate-100 rounded-xs overflow-hidden flex items-center" title={`Recommended: $${row.recommendedBudget.toLocaleString()}`}>
                  {row.recommendedBudget > 0 ? (
                    <div
                      className="h-full bg-[#0B1528] transition-all duration-200"
                      style={{ width: `${recPct}%` }}
                    />
                  ) : (
                    <div
                      className={`h-full transition-all duration-200 ${
                        isBlocked
                          ? 'bg-red-600/35 border-r-2 border-red-600'
                          : 'bg-amber-300/50 border-r-2 border-amber-600'
                      }`}
                      style={{ width: '4px' }}
                    />
                  )}
                </div>
              </div>
            </div>
          );
        })}

        <div className="pt-3 border-t border-slate-200">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="font-medium text-slate-900">
              Unallocated Safety Reserve (Held Pending Evidence & Guardrails)
            </span>
            <span className="font-mono tabular-nums font-semibold text-amber-700">
              ${unallocatedBudget.toLocaleString()} ({Math.round((unallocatedBudget / totalBudget) * 1000) / 10}%)
            </span>
          </div>
          <div className="h-2.5 bg-slate-100 rounded-xs overflow-hidden">
            <div
              className="h-full bg-amber-500 transition-all duration-200"
              style={{ width: `${Math.min(100, (unallocatedBudget / maxVal) * 100)}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export function CampaignEfficiencyScatter({
  campaigns,
  primaryObjective,
  selectedCampaignId,
  onSelectCampaign,
}: {
  campaigns: EnrichedCampaign[];
  primaryObjective: string;
  selectedCampaignId: string | null;
  onSelectCampaign: (campaignId: string) => void;
}) {
  const defaultMetric: 'ROAS' | 'CPA' | 'CTR' =
    primaryObjective === 'CPA' ? 'CPA' : primaryObjective === 'CTR' ? 'CTR' : 'ROAS';
  const [yMetric, setYMetric] = useState<'ROAS' | 'CPA' | 'CTR'>(defaultMetric);

  const width = 620;
  const height = 240;
  const padL = 56;
  const padR = 24;
  const padT = 20;
  const padB = 36;

  const maxSpend = Math.max(1000, ...campaigns.map((c) => c.spend)) * 1.15;
  const yValues = campaigns.map((c) =>
    yMetric === 'CPA'
      ? c.metrics.cpa ?? 0
      : yMetric === 'CTR'
        ? c.metrics.ctrPct
        : c.metrics.roas
  );
  const maxY = Math.max(1, ...yValues) * 1.2;

  const toX = (spend: number) => padL + (spend / maxSpend) * (width - padL - padR);
  const toY = (val: number) => height - padB - (val / maxY) * (height - padT - padB);

  const selected = campaigns.find((c) => c.campaignId === selectedCampaignId) || null;

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Campaign Spend vs. {yMetric === 'CPA' ? 'CPA ($)' : yMetric === 'CTR' ? 'CTR (%)' : 'ROAS (x)'}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Click any campaign node or table row to inspect its Evidence Audit below
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md text-xs">
            {(['ROAS', 'CPA', 'CTR'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setYMetric(m)}
                className={`px-2.5 py-1 font-medium rounded-sm transition-colors cursor-pointer ${
                  yMetric === m ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-600">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#0B1528] inline-block" />
              Compliant
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-red-600 inline-block" />
              Violation
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
              Insufficient
            </span>
          </div>
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto min-w-[460px]">
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const y = padT + t * (height - padT - padB);
            const labelVal = maxY * (1 - t);
            return (
              <g key={t}>
                <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#E2E8F0" strokeWidth="1" />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-500 text-[10px] font-mono"
                >
                  {yMetric === 'CPA'
                    ? `$${Math.round(labelVal)}`
                    : yMetric === 'CTR'
                      ? `${labelVal.toFixed(1)}%`
                      : `${labelVal.toFixed(1)}x`}
                </text>
              </g>
            );
          })}

          {[0, 0.5, 1].map((t) => {
            const x = padL + t * (width - padL - padR);
            const spendVal = Math.round(maxSpend * t);
            return (
              <text
                key={t}
                x={x}
                y={height - 10}
                textAnchor="middle"
                className="fill-slate-500 text-[10px] font-mono"
              >
                ${(spendVal / 1000).toFixed(0)}k
              </text>
            );
          })}

          {campaigns.map((c) => {
            const yVal =
              yMetric === 'CPA'
                ? c.metrics.cpa ?? 0
                : yMetric === 'CTR'
                  ? c.metrics.ctrPct
                  : c.metrics.roas;
            const cx = toX(c.spend);
            const cy = toY(yVal);
            const fill =
              c.evidenceConfidence === 'INSUFFICIENT'
                ? '#D97706'
                : c.protectedMetricViolated
                  ? '#DC2626'
                  : '#0B1528';
            const isSel = selectedCampaignId === c.campaignId;
            return (
              <g
                key={c.campaignId}
                className="cursor-pointer"
                onClick={() => onSelectCampaign(c.campaignId)}
              >
                {isSel && (
                  <circle cx={cx} cy={cy} r={12} fill="none" stroke="#1D4ED8" strokeWidth="2" />
                )}
                <circle cx={cx} cy={cy} r={7} fill={fill} opacity={0.9} />
                <text
                  x={cx}
                  y={cy - 11}
                  textAnchor="middle"
                  className="fill-slate-700 text-[10px] font-mono"
                >
                  {c.campaignId.split('-').slice(-2).join('-')}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {selected && (
        <div className="mt-3 pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <span className="font-semibold text-slate-900">{selected.campaignName}</span>
            <span className="text-slate-400 mx-2">·</span>
            <span className="text-slate-600">{selected.channel}</span>
            <span className="text-slate-400 mx-2">·</span>
            <span className="text-slate-600">{selected.evidenceConfidence} Confidence</span>
          </div>
          <div className="font-mono tabular-nums text-slate-900">
            Actual ROAS {selected.metrics.roas.toFixed(2)}x · Predicted ROAS{' '}
            {selected.predictedRoas.toFixed(2)}x · CPA{' '}
            {selected.metrics.cpa !== null ? `$${selected.metrics.cpa.toFixed(2)}` : 'n/a'}
          </div>
        </div>
      )}
    </div>
  );
}
