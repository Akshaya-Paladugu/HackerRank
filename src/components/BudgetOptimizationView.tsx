import { useState } from 'react';
import { CheckCircle2, Info, Lock, ShieldCheck } from 'lucide-react';
import { optimize_budget, validate_constraints } from '../shared/agentTools.ts';
import type { CampaignDataset } from '../shared/types.ts';
import { BudgetComparisonChart } from './Charts.tsx';

export function BudgetOptimizationView({
  dataset,
  selectedClientId,
}: {
  dataset: CampaignDataset;
  selectedClientId: string;
}) {
  const [reserveFloorPct, setReserveFloorPct] = useState(0.05);

  const opt = optimize_budget(dataset, { clientId: selectedClientId, reserveFloorPct });
  if (!opt.ok || !opt.result) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-600">
        {opt.error || 'Optimization unavailable for selected client.'}
      </div>
    );
  }

  const res = opt.result;
  const validation = validate_constraints(dataset, {
    clientId: selectedClientId,
    proposedAllocations: res.allocations.map((a) => ({
      campaignId: a.campaignId,
      recommendedBudget: a.recommendedBudget,
    })),
  });

  const conservationVerified =
    Math.abs(res.allocatedBudget + res.unallocatedBudget - res.totalBudget) < 0.02;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {res.clientId} · {res.clientName} · {res.dataSource}
          </p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-1">
            Constraint-Aware Budget Optimization
          </h1>
        </div>

        <div className="bg-white border border-slate-200 rounded-md px-3.5 py-2 flex items-center gap-3 text-xs">
          <label className="font-medium text-slate-700 whitespace-nowrap">
            Minimum Safety Reserve Floor:
          </label>
          <input
            type="range"
            min={0}
            max={30}
            step={5}
            value={Math.round(reserveFloorPct * 100)}
            onChange={(e) => setReserveFloorPct(Number(e.target.value) / 100)}
            className="w-28 accent-[#0B1528]"
          />
          <span className="font-mono tabular-nums font-semibold text-slate-900 w-9 text-right">
            {Math.round(reserveFloorPct * 100)}%
          </span>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Fixed Client Budget</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            ${res.totalBudget.toLocaleString()}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Allocated (Verified)</div>
          <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
            ${res.allocatedBudget.toLocaleString()}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Unallocated Reserve</div>
          <div className="text-xl font-bold font-mono tabular-nums text-amber-700 mt-1">
            ${res.unallocatedBudget.toLocaleString()} ({res.unallocatedPct}%)
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Constraint Status</div>
          <div className="flex items-center gap-1.5 text-lg font-bold text-emerald-700 mt-1">
            <ShieldCheck className="w-5 h-5" />
            {validation.valid ? 'ALL PASSED' : `${validation.violationCount} VIOLATION(S)`}
          </div>
        </div>
      </div>

      {/* Portfolio Allocation Formula & Conservation Explanation */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-2.5 max-w-3xl">
          <Info className="w-4 h-4 text-[#0B1528] shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold text-slate-900">Portfolio Optimization Logic: </span>
            Eligible campaigns passing <span className="font-mono">{res.protectedMetric} ({res.protectedThreshold})</span> with sufficient sample (&gt;=1,000 impr &amp; 30 clicks) are weighted by <span className="font-mono">{res.primaryObjective} Score × Confidence Weight</span> (HIGH=1.0, MEDIUM=0.72, LOW=0.35) and capped at both campaign share limits and evidence-backed growth ceilings. Insufficient-sample and violating campaigns receive $0 scaling budget; experimental tests are funded strictly from the Unallocated Reserve.
          </div>
        </div>
        <div className="font-mono tabular-nums text-slate-900 shrink-0">
          ${res.allocatedBudget.toLocaleString()} + ${res.unallocatedBudget.toLocaleString()} = ${res.totalBudget.toLocaleString()} ({conservationVerified ? 'VERIFIED' : 'CHECK'})
        </div>
      </div>

      <BudgetComparisonChart
        allocations={res.allocations}
        unallocatedBudget={res.unallocatedBudget}
        totalBudget={res.totalBudget}
      />

      {/* Allocation Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Campaign Budget Distribution & Outcome Estimates
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Expected conversions and revenue are statistical estimates (±12–35% uncertainty band), not guaranteed outcomes
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">Campaign & Rationale</th>
                <th className="py-2.5 px-3 text-right">Hist. Spend</th>
                <th className="py-2.5 px-3 text-right">Rec. Budget</th>
                <th className="py-2.5 px-3 text-right">Change</th>
                <th className="py-2.5 px-3">Action</th>
                <th className="py-2.5 px-3">Evidence</th>
                <th className="py-2.5 px-3">Protected</th>
                <th className="py-2.5 px-4 text-right">Est. Conv. Range</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {res.allocations.map((row) => (
                <tr key={row.campaignId} className="hover:bg-slate-50">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900">{row.campaignName}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 max-w-md">
                      {row.rationale}
                    </div>
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                    ${row.historicalSpend.toLocaleString()}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                    ${row.recommendedBudget.toLocaleString()}
                  </td>
                  <td
                    className={`py-3 px-3 text-right font-mono tabular-nums ${
                      row.deltaAmount > 0
                        ? 'text-emerald-700'
                        : row.deltaAmount < 0
                          ? 'text-red-700'
                          : 'text-slate-500'
                    }`}
                  >
                    {row.deltaAmount >= 0 ? '+' : ''}
                    ${row.deltaAmount.toLocaleString()}
                  </td>
                  <td className="py-3 px-3 font-mono text-[11px] font-semibold text-slate-800">
                    {row.action}
                  </td>
                  <td className="py-3 px-3 font-mono text-[11px]">
                    <span
                      className={
                        row.evidenceConfidence === 'HIGH'
                          ? 'text-emerald-700 font-semibold'
                          : row.evidenceConfidence === 'INSUFFICIENT'
                            ? 'text-amber-700 font-semibold'
                            : 'text-slate-700'
                      }
                    >
                      {row.evidenceConfidence}
                    </span>
                  </td>
                  <td className="py-3 px-3 font-mono text-[11px]">
                    <span
                      className={
                        row.protectedMetricStatus === 'PASS'
                          ? 'text-emerald-700 font-semibold'
                          : 'text-red-700 font-semibold'
                      }
                    >
                      {row.protectedMetricStatus}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                    {row.expectedConversionsRange[0]}–{row.expectedConversionsRange[1]} est.
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Epistemic Separation + Unallocated Reserve Explanation */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Lock className="w-4 h-4 text-amber-600" />
            Why ${res.unallocatedBudget.toLocaleString()} Is Left Unallocated
          </div>
          <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
            {res.unallocatedReasons.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>

          <div className="pt-3 border-t border-slate-200">
            <h4 className="text-xs font-semibold text-slate-900 mb-1.5">
              Evidence Required to Unlock Unallocated Spend
            </h4>
            {res.unlockEvidenceNeeded.length === 0 ? (
              <p className="text-xs text-slate-500">
                Remaining reserve reflects the configured safety reserve floor.
              </p>
            ) : (
              <ul className="space-y-1.5 text-xs text-amber-800 list-disc pl-4">
                {res.unlockEvidenceNeeded.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Facts vs. Estimates vs. Predictions
          </h3>
          <div className="space-y-3">
            {res.epistemicSummary.map((item, idx) => (
              <div key={idx} className="pb-3 border-b border-slate-100 last:border-b-0 last:pb-0">
                <div className="flex items-center justify-between text-[11px] font-mono mb-1">
                  <span
                    className={`font-semibold ${
                      item.kind === 'FACT'
                        ? 'text-emerald-700'
                        : item.kind === 'ESTIMATE'
                          ? 'text-blue-700'
                          : 'text-amber-700'
                    }`}
                  >
                    {item.kind}
                  </span>
                  {item.evidenceRef && <span className="text-slate-400">{item.evidenceRef}</span>}
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">{item.statement}</p>
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-slate-200 space-y-1.5">
            {validation.checks.map((chk) => (
              <div key={chk.checkId} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-slate-700">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  {chk.ruleName}
                </span>
                <span className="font-mono text-[11px] text-emerald-700 font-semibold">
                  {chk.passed ? 'PASS' : 'FAIL'}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
