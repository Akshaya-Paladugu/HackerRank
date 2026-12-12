import { ArrowUpRight, AlertTriangle, ShieldCheck, Wallet } from 'lucide-react';
import { get_campaign_performance, optimize_budget } from '../shared/agentTools.ts';
import type { CampaignDataset } from '../shared/types.ts';

export function ExecutiveOverview({
  dataset,
  selectedClientId,
  onSelectClient,
  onNavigate,
}: {
  dataset: CampaignDataset;
  selectedClientId: string;
  onSelectClient: (clientId: string) => void;
  onNavigate: (tab: string) => void;
}) {
  const summaries = dataset.clients.map((client) => {
    const perf = get_campaign_performance(dataset, { clientId: client.clientId, includeAds: false });
    const opt = optimize_budget(dataset, { clientId: client.clientId });
    const violators = perf.campaigns.filter((c) => c.protectedMetricViolated).length;
    const insufficient = perf.campaigns.filter((c) => c.evidenceConfidence === 'INSUFFICIENT').length;
    return {
      client,
      historicalSpend: perf.portfolioTotals?.totalHistoricalSpend ?? 0,
      blendedRoas: perf.portfolioTotals?.blendedRoas ?? 0,
      allocatedBudget: opt.result?.allocatedBudget ?? 0,
      unallocatedBudget: opt.result?.unallocatedBudget ?? client.totalBudget,
      unallocatedPct: opt.result?.unallocatedPct ?? 100,
      violators,
      insufficient,
      campaignCount: perf.campaigns.length,
    };
  });

  const totalPortfolioBudget = summaries.reduce((s, r) => s + r.client.totalBudget, 0);
  const totalAllocated = summaries.reduce((s, r) => s + r.allocatedBudget, 0);
  const totalUnallocated = summaries.reduce((s, r) => s + r.unallocatedBudget, 0);
  const totalViolatorsBlocked = summaries.reduce((s, r) => s + r.violators, 0);
  const totalInsufficientHeld = summaries.reduce((s, r) => s + r.insufficient, 0);

  const activeSummary = summaries.find((s) => s.client.clientId === selectedClientId) || summaries[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Portfolio Command · {dataset.dataSource} · {dataset.clients.length} Active Client Accounts
          </p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-1">
            Executive Portfolio Overview
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => onNavigate('agent')}
            className="px-4 py-2 text-xs font-semibold bg-[#0B1528] text-white rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
          >
            Open AI Agent Workspace
          </button>
          <button
            onClick={() => onNavigate('evaluation')}
            className="px-4 py-2 text-xs font-semibold bg-white text-slate-900 border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
          >
            Run Evaluation Suite
          </button>
        </div>
      </div>

      {/* Portfolio KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Managed Portfolio Budget</span>
            <Wallet className="w-4 h-4 text-slate-400" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-2">
            ${totalPortfolioBudget.toLocaleString()}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Across {dataset.clients.length} clients · {dataset.campaigns.length} campaigns
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Evidence-Backed Deployable</span>
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-2">
            ${totalAllocated.toLocaleString()}
          </p>
          <p className="text-xs text-emerald-700 mt-1 font-mono tabular-nums">
            {totalPortfolioBudget > 0
              ? `${Math.round((totalAllocated / totalPortfolioBudget) * 1000) / 10}%`
              : '0%'}{' '}
            constraint-verified
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Unallocated Safety Reserve</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-2">
            ${totalUnallocated.toLocaleString()}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Held from {totalInsufficientHeld} sparse-evidence campaigns
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Protected Metric Guardrails</span>
            <ShieldCheck className="w-4 h-4 text-[#0B1528]" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-2">
            {totalViolatorsBlocked} Blocked
          </p>
          <p className="text-xs text-slate-500 mt-1">
            0 violators funded across entire portfolio
          </p>
        </div>
      </div>

      {/* Active Client Spotlight */}
      {activeSummary && (
        <div className="bg-[#0B1528] text-white rounded-lg p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-xs text-slate-300">
                Active Focus Client · {activeSummary.client.clientId} · {activeSummary.client.industry} ·{' '}
                {activeSummary.client.dataSource}
              </div>
              <h2 className="text-xl font-bold mt-1">{activeSummary.client.clientName}</h2>
              <p className="text-xs text-slate-300 mt-1">
                Primary Objective: {activeSummary.client.primaryObjective} (Target{' '}
                {activeSummary.client.primaryTarget}) · Protected Metric:{' '}
                {activeSummary.client.protectedMetric} ({activeSummary.client.protectedThreshold})
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => onNavigate('optimize')}
                className="px-3.5 py-2 text-xs font-semibold bg-white text-[#0B1528] rounded-md hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap"
              >
                Inspect Budget Plan
              </button>
              <button
                onClick={() => onNavigate('campaigns')}
                className="px-3.5 py-2 text-xs font-semibold border border-slate-600 text-white rounded-md hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
              >
                Campaign Matrix
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-5 pt-5 border-t border-slate-700/80">
            <div>
              <div className="text-xs text-slate-400">Fixed Budget</div>
              <div className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                ${activeSummary.client.totalBudget.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Allocated (Verified)</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-emerald-400 mt-0.5">
                ${activeSummary.allocatedBudget.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Unallocated Reserve</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-amber-400 mt-0.5">
                ${activeSummary.unallocatedBudget.toLocaleString()} ({activeSummary.unallocatedPct}%)
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Blended ROAS</div>
              <div className="text-lg font-semibold font-mono tabular-nums mt-0.5">
                {activeSummary.blendedRoas.toFixed(2)}x
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Portfolio Client Allocation Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              All Managed Clients ({summaries.length})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Select any client row to inspect campaigns, optimize budget, or query the AI agent
            </p>
          </div>
          <button
            onClick={() => onNavigate('clients')}
            className="text-xs font-medium text-blue-700 hover:text-blue-900 flex items-center gap-1 cursor-pointer"
          >
            Manage Clients & CSV Data <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">Client</th>
                <th className="py-2.5 px-3">Objective</th>
                <th className="py-2.5 px-3">Protected Guardrail</th>
                <th className="py-2.5 px-3 text-right">Budget</th>
                <th className="py-2.5 px-3 text-right">Allocated</th>
                <th className="py-2.5 px-3 text-right">Unallocated</th>
                <th className="py-2.5 px-3 text-right">Blended ROAS</th>
                <th className="py-2.5 px-4 text-right">Flags</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {summaries.map((row) => {
                const isSelected = row.client.clientId === selectedClientId;
                return (
                  <tr
                    key={row.client.clientId}
                    onClick={() => onSelectClient(row.client.clientId)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900">{row.client.clientName}</div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {row.client.clientId} · {row.client.industry}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-700">
                      {row.client.primaryObjective} ({row.client.primaryTarget})
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-700">
                      {row.client.protectedMetric} ({row.client.protectedThreshold})
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      ${row.client.totalBudget.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 font-medium">
                      ${row.allocatedBudget.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                      ${row.unallocatedBudget.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {row.blendedRoas.toFixed(2)}x
                    </td>
                    <td className="py-2.5 px-4 text-right text-[11px] text-slate-600">
                      {row.violators > 0 && (
                        <span className="text-red-700 font-medium">
                          {row.violators} blocked
                        </span>
                      )}
                      {row.violators > 0 && row.insufficient > 0 && ' · '}
                      {row.insufficient > 0 && (
                        <span className="text-amber-700 font-medium">
                          {row.insufficient} sparse
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
