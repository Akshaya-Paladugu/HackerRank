import { useEffect, useState } from 'react';
import { compare_campaigns, get_campaign_performance, get_client_brief } from '../shared/agentTools.ts';
import type { CampaignDataset } from '../shared/types.ts';
import { CampaignEfficiencyScatter } from './Charts.tsx';

export function CampaignIntelligence({
  dataset,
  selectedClientId,
}: {
  dataset: CampaignDataset;
  selectedClientId: string;
}) {
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedCampaignId(null);
  }, [selectedClientId]);

  const briefRes = get_client_brief(dataset, { clientId: selectedClientId });
  const perf = get_campaign_performance(dataset, { clientId: selectedClientId, includeAds: false });
  const cmp = compare_campaigns(dataset, { clientId: selectedClientId });

  if (!briefRes.ok || !briefRes.brief || !perf.ok || !cmp.ok) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-600">
        {briefRes.error || perf.error || 'No campaign data available for selected client.'}
      </div>
    );
  }

  const client = briefRes.brief;
  const totals = perf.portfolioTotals!;
  const focusedCampaign =
    perf.campaigns.find((c) => c.campaignId === selectedCampaignId) || perf.campaigns[0] || null;
  const activeId = focusedCampaign?.campaignId ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {client.clientId} · {client.clientName} · {client.dataSource}
          </p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-1">
            Campaign Intelligence & Objective Ranking
          </h1>
        </div>
        <div className="text-xs font-mono text-slate-600">
          Primary Objective: <span className="font-semibold text-slate-900">{client.primaryObjective}</span> ·
          Protected: <span className="font-semibold text-red-700">{client.protectedMetric} ({client.protectedThreshold})</span>
        </div>
      </div>

      {/* Portfolio Totals Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Historical Spend</div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
            ${totals.totalHistoricalSpend.toLocaleString()}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Blended ROAS</div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
            {totals.blendedRoas.toFixed(2)}x
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Blended CPA</div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
            {totals.blendedCpa !== null ? `$${totals.blendedCpa.toFixed(2)}` : 'n/a'}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Blended CPM</div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
            ${totals.blendedCpm.toFixed(2)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Blended CTR</div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
            {totals.blendedCtrPct.toFixed(2)}%
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Total Conversions</div>
          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
            {totals.totalConversions.toLocaleString()}
          </div>
        </div>
      </div>

      {/* Interactive Scatter Graph synced with Evidence Audit */}
      <CampaignEfficiencyScatter
        campaigns={perf.campaigns}
        primaryObjective={client.primaryObjective}
        selectedCampaignId={activeId}
        onSelectCampaign={(id) => setSelectedCampaignId(id)}
      />

      {/* Ranked Comparison Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Campaign Comparison Matrix (Ranked by {client.primaryObjective})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Click any campaign row to inspect its Evidence Audit, CPM, sample checks, and Actual vs. Predicted ROAS
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-500">
            Min Evidence Gate: 1,000 impr & 30 clicks
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">Rank</th>
                <th className="py-2.5 px-3">Campaign</th>
                <th className="py-2.5 px-3 text-right">Spend</th>
                <th className="py-2.5 px-3 text-right">CTR</th>
                <th className="py-2.5 px-3 text-right">Conv.</th>
                <th className="py-2.5 px-3 text-right">CPA</th>
                <th className="py-2.5 px-3 text-right">Actual ROAS</th>
                <th className="py-2.5 px-3 text-right">Pred. ROAS</th>
                <th className="py-2.5 px-3">Confidence</th>
                <th className="py-2.5 px-4">Protected Check</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {cmp.rankedCampaigns.map((ranked) => {
                const c = perf.campaigns.find((x) => x.campaignId === ranked.campaignId)!;
                const isSel = activeId === c.campaignId;
                return (
                  <tr
                    key={c.campaignId}
                    onClick={() => setSelectedCampaignId(c.campaignId)}
                    className={`cursor-pointer transition-colors ${
                      isSel ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-2.5 px-4 font-mono tabular-nums font-semibold text-slate-900">
                      #{ranked.rank}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">{c.campaignName}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {c.campaignId} · {c.channel} · {c.clicks} clicks
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      ${c.spend.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {c.metrics.ctrPct.toFixed(2)}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {c.conversions.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {c.metrics.cpa !== null ? `$${c.metrics.cpa.toFixed(2)}` : 'n/a'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {c.metrics.roas.toFixed(2)}x
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-blue-700">
                      {c.predictedRoas.toFixed(2)}x
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px]">
                      <span
                        className={
                          c.evidenceConfidence === 'HIGH'
                            ? 'text-emerald-700 font-semibold'
                            : c.evidenceConfidence === 'MEDIUM'
                              ? 'text-slate-700 font-medium'
                              : 'text-amber-700 font-semibold'
                        }
                      >
                        {c.evidenceConfidence}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-[11px] font-mono">
                      <span
                        className={
                          c.protectedMetricViolated
                            ? 'text-red-700 font-semibold'
                            : 'text-emerald-700 font-medium'
                        }
                      >
                        {c.protectedMetricViolated ? 'VIOLATION' : 'PASS'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Interactive Evidence Audit */}
      {focusedCampaign && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-200">
            <div>
              <div className="text-[11px] font-mono text-slate-500">
                Client: {client.clientId} ({client.clientName}) · Campaign: {focusedCampaign.campaignId} · {focusedCampaign.channel}
              </div>
              <h4 className="text-base font-semibold text-slate-900 mt-0.5">
                Evidence Audit: {focusedCampaign.campaignName}
              </h4>
            </div>
            <div className="text-right text-xs font-mono tabular-nums text-slate-600">
              <div>{focusedCampaign.daysActive} days active · {focusedCampaign.dataCompletenessPct}% data completeness</div>
              <div>
                {focusedCampaign.impressions.toLocaleString()} impressions · {focusedCampaign.clicks.toLocaleString()} clicks · {focusedCampaign.conversions} conversions
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-md p-3">
            <div>
              <div className="text-slate-500">Observed CPM</div>
              <div className="font-mono tabular-nums font-semibold text-slate-900">
                ${focusedCampaign.metrics.cpm.toFixed(2)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Observed CPC / CVR</div>
              <div className="font-mono tabular-nums font-semibold text-slate-900">
                ${focusedCampaign.metrics.cpc.toFixed(2)} / {focusedCampaign.metrics.cvrPct.toFixed(2)}%
              </div>
            </div>
            <div>
              <div className="text-slate-500">Actual ROAS (Fact)</div>
              <div className="font-mono tabular-nums font-semibold text-slate-900">
                {focusedCampaign.metrics.roas.toFixed(2)}x
              </div>
            </div>
            <div>
              <div className="text-slate-500">Predicted ROAS (Estimate)</div>
              <div className="font-mono tabular-nums font-semibold text-blue-700">
                {focusedCampaign.predictedRoas.toFixed(2)}x ({focusedCampaign.predictedRoasRange[0].toFixed(2)}–{focusedCampaign.predictedRoasRange[1].toFixed(2)}x)
              </div>
            </div>
            <div>
              <div className="text-slate-500">Sample Gate (1,000 impr / 30 clicks)</div>
              <div
                className={`font-mono font-semibold ${
                  focusedCampaign.impressions >= 1000 && focusedCampaign.clicks >= 30
                    ? 'text-emerald-700'
                    : 'text-amber-700'
                }`}
              >
                {focusedCampaign.impressions >= 1000 && focusedCampaign.clicks >= 30
                  ? 'SAMPLE MET'
                  : 'INSUFFICIENT SAMPLE'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="space-y-1">
              <div className="font-semibold text-slate-800">Statistical Confidence Reasoning</div>
              <p className="text-slate-600">{focusedCampaign.confidenceReason}</p>
            </div>
            <div className="space-y-1">
              <div className="font-semibold text-slate-800">Predicted ROAS Shrinkage Calculation</div>
              <p className="font-mono text-[11px] text-slate-600">{focusedCampaign.predictedRoasFormula}</p>
            </div>
            <div className="space-y-1">
              <div className="font-semibold text-slate-800">Protected Compliance Check</div>
              <p
                className={
                  focusedCampaign.protectedMetricViolated
                    ? 'text-red-700 font-medium'
                    : 'text-emerald-700 font-medium'
                }
              >
                {focusedCampaign.protectedMetricViolated ? 'FAIL: ' : 'PASS: '}
                {focusedCampaign.protectedMetricDetail}
              </p>
            </div>
          </div>

          {focusedCampaign.missingFields.length > 0 && (
            <div className="pt-3 border-t border-slate-200 text-xs text-amber-800">
              Missing Evidence & Attribution Gaps: {focusedCampaign.missingFields.join(' · ')}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
