import { CheckCircle2, Download, FileJson, FileText, Printer } from 'lucide-react';
import {
  compare_campaigns,
  evaluate_decision,
  generateStructuredAgentDecisionBrief,
  get_campaign_performance,
  get_client_brief,
  inspect_ad_creative,
  optimize_budget,
  recommend_experiment,
} from '../shared/agentTools.ts';
import { generateClientReportPdf } from '../shared/pdfExport.ts';
import type { CampaignDataset } from '../shared/types.ts';

function triggerDownload(filename: string, content: BlobPart, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function ReportsExportView({
  dataset,
  selectedClientId,
}: {
  dataset: CampaignDataset;
  selectedClientId: string;
}) {
  const brief = get_client_brief(dataset, { clientId: selectedClientId });
  const perf = get_campaign_performance(dataset, { clientId: selectedClientId, includeAds: true });
  const adRes = inspect_ad_creative(dataset, { clientId: selectedClientId });
  const cmp = compare_campaigns(dataset, { clientId: selectedClientId });
  const opt = optimize_budget(dataset, { clientId: selectedClientId });
  const exp = recommend_experiment(dataset, { clientId: selectedClientId });
  const audit = evaluate_decision(dataset, { clientId: selectedClientId });
  const workflow = generateStructuredAgentDecisionBrief(dataset, selectedClientId);

  if (!brief.ok || !brief.brief || !perf.ok || !opt.ok || !opt.result) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-600">
        {brief.error || opt.error || 'Report data unavailable.'}
      </div>
    );
  }

  const client = brief.brief;
  const res = opt.result;
  const totals = perf.portfolioTotals!;

  const exportAllocationCsv = () => {
    const header =
      'client_id,client_name,data_source,campaign_id,campaign_name,channel,historical_spend,recommended_budget,delta_amount,action,evidence_confidence,protected_metric_status,actual_roas,predicted_roas,rationale';
    const rows = res.allocations.map((a) => {
      const c = perf.campaigns.find((x) => x.campaignId === a.campaignId);
      return [
        client.clientId,
        `"${client.clientName.replace(/"/g, '""')}"`,
        dataset.dataSource,
        a.campaignId,
        `"${a.campaignName.replace(/"/g, '""')}"`,
        a.channel,
        a.historicalSpend,
        a.recommendedBudget,
        a.deltaAmount,
        a.action,
        a.evidenceConfidence,
        a.protectedMetricStatus,
        c?.metrics.roas ?? 0,
        c?.predictedRoas ?? 0,
        `"${a.rationale.replace(/"/g, '""')}"`,
      ].join(',');
    });
    const footer = `${client.clientId},"${client.clientName}",${dataset.dataSource},UNALLOCATED_RESERVE,Safety Reserve (Unallocated),Reserve,0,${res.unallocatedBudget},0,HOLD_RESERVE,N/A,PASS,0,0,"Held pending missing evidence"`;
    triggerDownload(
      `${client.clientId}_budget_optimization.csv`,
      [header, ...rows, footer].join('\n'),
      'text/csv;charset=utf-8;'
    );
  };

  const exportFullJsonAudit = () => {
    const bundle = {
      generatedAt: new Date().toISOString(),
      dataSource: dataset.dataSource,
      clientBrief: client,
      campaignPerformance: perf.campaigns,
      campaignComparison: cmp,
      budgetOptimization: res,
      creativeSummary: adRes.summary,
      creatives: adRes.creatives,
      experimentRecommendations: exp.experiments,
      decisionAudit: audit,
      agentDecisionBrief: workflow.markdownBrief,
    };
    triggerDownload(
      `${client.clientId}_campaigniq_audit_report.json`,
      JSON.stringify(bundle, null, 2),
      'application/json;charset=utf-8;'
    );
  };

  const exportPdfReport = () => {
    const pdfBytes = generateClientReportPdf(
      `CAMPAIGNIQ Executive Report - ${client.clientName} (${client.clientId})`,
      `Data Source: ${dataset.dataSource} | Generated: ${new Date().toISOString().slice(0, 10)} | Audit Verdict: ${audit.verdict} (${audit.groundedScorePct}% Grounded)`,
      [
        {
          heading: '1. Client Brief & Constraints',
          lines: [
            `Fixed Total Budget: $${client.totalBudget.toLocaleString()} | Primary Objective: ${client.primaryObjective} (Target ${client.primaryTarget})`,
            `Protected Secondary Metric: ${client.protectedMetric} (${client.protectedThreshold}) | Max Share: ${Math.round(client.maxCampaignSharePct * 100)}%`,
            `Recommended Deployment: $${res.allocatedBudget.toLocaleString()} | Unallocated Reserve: $${res.unallocatedBudget.toLocaleString()} (${res.unallocatedPct}%)`,
          ],
        },
        {
          heading: '2. Campaign Performance & Budget Allocation',
          lines: res.allocations.map((a) => {
            const c = perf.campaigns.find((x) => x.campaignId === a.campaignId);
            return `${a.campaignId} (${a.campaignName}): Hist $${a.historicalSpend.toLocaleString()} -> Rec $${a.recommendedBudget.toLocaleString()} [${a.action}] | ROAS ${c?.metrics.roas.toFixed(2) ?? '0.00'}x (Pred ${c?.predictedRoas.toFixed(2) ?? '0.00'}x) | ${a.evidenceConfidence} | ${a.protectedMetricStatus}`;
          }),
        },
        {
          heading: '3. Creative Intelligence Summary',
          lines: [
            `Total Creatives: ${adRes.summary.totalCreatives} | Winners: ${adRes.summary.winners} | Promising: ${adRes.summary.promising} | Fatigued: ${adRes.summary.fatigued} | Underperforming: ${adRes.summary.underperforming} | Needs Evidence: ${adRes.summary.needsEvidence}`,
            ...adRes.creatives.slice(0, 8).map(
              (ad) =>
                `- ${ad.adId} (${ad.format} · ${ad.creativeStatus}): ${ad.metrics.roas.toFixed(2)}x ROAS, ${ad.metrics.ctrPct.toFixed(2)}% CTR, Fatigue ${ad.fatigueScore}/100 -> ${ad.improvementAction}`
            ),
          ],
        },
        {
          heading: '4. Recommended A/B Experiments',
          lines:
            exp.experiments.length > 0
              ? exp.experiments.map(
                  (e) =>
                    `- ${e.experimentId} (${e.campaignName}): ${e.hypothesis} | Budget $${e.recommendedTestBudget.toLocaleString()} | Decision Rule: ${e.decisionRule}`
                )
              : ['No active creative or data-sample bottleneck experiments required.'],
        },
        {
          heading: '5. Evidence Gaps & Constraint Validation',
          lines: [
            ...audit.constraintValidation.checks.map(
              (chk) => `[${chk.passed ? 'PASS' : 'FAIL'}] ${chk.ruleName}: ${chk.actual}`
            ),
            ...(res.unlockEvidenceNeeded.length > 0
              ? ['Unlock Reserve Requirements:', ...res.unlockEvidenceNeeded]
              : []),
          ],
        },
        {
          heading: '6. Agent Final Decision & Strategic Reasoning',
          lines: workflow.markdownBrief.split('\n').filter(Boolean),
        },
      ]
    );
    triggerDownload(
      `${client.clientId}_campaigniq_report.pdf`,
      new Uint8Array(pdfBytes),
      'application/pdf'
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 no-print">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {client.clientId} · {client.clientName} · {dataset.dataSource}
          </p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-1">
            Executive Reports &amp; Structured Export
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={exportPdfReport}
            className="px-3.5 py-2 text-xs font-semibold bg-[#0B1528] text-white rounded-md hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" /> Download PDF Report
          </button>
          <button
            onClick={exportAllocationCsv}
            className="px-3.5 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-900 rounded-md hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export Budget CSV
          </button>
          <button
            onClick={exportFullJsonAudit}
            className="px-3.5 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-900 rounded-md hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5" /> Export JSON Audit
          </button>
          <button
            onClick={() => window.print()}
            className="px-3.5 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-900 rounded-md hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> Print
          </button>
        </div>
      </div>

      {/* Complete Client-Specific Report */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <div className="text-xs font-mono text-slate-500">
              CAMPAIGNIQ DECISION BRIEF · {dataset.dataSource}
            </div>
            <h2 className="text-xl font-bold text-slate-900 mt-1">
              {client.clientName} ({client.clientId})
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Objective: Improve {client.primaryObjective} (Target {client.primaryTarget}) · Protect{' '}
              {client.protectedMetric} ({client.protectedThreshold})
            </p>
          </div>
          <div className="text-right font-mono text-xs">
            <div className="font-semibold text-emerald-700">
              Audit Verdict: {audit.verdict} ({audit.groundedScorePct}% Grounded)
            </div>
            <div className="text-slate-500 mt-0.5">
              Total Fixed Budget: ${client.totalBudget.toLocaleString()}
            </div>
          </div>
        </div>

        {/* Summary KPIs */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
          <div>
            <div className="text-slate-500">Recommended Deployment</div>
            <div className="text-lg font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
              ${res.allocatedBudget.toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Unallocated Safety Reserve</div>
            <div className="text-lg font-bold font-mono tabular-nums text-amber-700 mt-0.5">
              ${res.unallocatedBudget.toLocaleString()} ({res.unallocatedPct}%)
            </div>
          </div>
          <div>
            <div className="text-slate-500">Blended ROAS / CPA</div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
              {totals.blendedRoas.toFixed(2)}x ·{' '}
              {totals.blendedCpa !== null ? `$${totals.blendedCpa.toFixed(2)}` : 'n/a'}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Next Experiments Queued</div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
              {exp.experiments.length} A/B Test(s)
            </div>
          </div>
        </div>

        {/* Campaign Performance & Allocation Table */}
        <div>
          <h3 className="text-xs font-semibold text-slate-900 mb-2">
            Campaign Performance &amp; Budget Actions
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2">Campaign</th>
                  <th className="py-2 text-right">Hist. Spend</th>
                  <th className="py-2 text-right">Actual ROAS</th>
                  <th className="py-2 text-right">Pred. ROAS</th>
                  <th className="py-2 text-right">Rec. Budget</th>
                  <th className="py-2 text-right">Action</th>
                  <th className="py-2 text-right">Confidence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {res.allocations.map((a) => {
                  const camp = perf.campaigns.find((x) => x.campaignId === a.campaignId);
                  return (
                    <tr key={a.campaignId}>
                      <td className="py-2 font-medium text-slate-900">
                        {a.campaignName}{' '}
                        <span className="text-[11px] text-slate-400 font-mono">({a.channel})</span>
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums">
                        ${a.historicalSpend.toLocaleString()}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums">
                        {camp?.metrics.roas.toFixed(2) ?? '0.00'}x
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums text-blue-700">
                        {camp?.predictedRoas.toFixed(2) ?? '0.00'}x
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums font-semibold">
                        ${a.recommendedBudget.toLocaleString()}
                      </td>
                      <td className="py-2 text-right font-mono">{a.action}</td>
                      <td className="py-2 text-right font-mono">{a.evidenceConfidence}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Creative Insights + Recommended Experiments */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-slate-200 text-xs">
          <div className="space-y-2">
            <h3 className="font-semibold text-slate-900">Creative Insights ({adRes.summary.totalCreatives} Units)</h3>
            <p className="text-slate-600 font-mono">
              Winners: {adRes.summary.winners} · Promising: {adRes.summary.promising} · Fatigued:{' '}
              {adRes.summary.fatigued} · Underperforming: {adRes.summary.underperforming} · Needs Evidence:{' '}
              {adRes.summary.needsEvidence}
            </p>
            <ul className="list-disc pl-4 text-slate-600 space-y-1">
              {adRes.creatives.slice(0, 4).map((ad) => (
                <li key={ad.adId}>
                  <span className="font-semibold text-slate-800">{ad.adName}</span> [{ad.creativeStatus}]:{' '}
                  {ad.improvementAction}
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2">
            <h3 className="font-semibold text-slate-900">Recommended Experiments ({exp.experiments.length})</h3>
            {exp.experiments.length === 0 ? (
              <p className="text-slate-500">No experiments required.</p>
            ) : (
              <ul className="list-disc pl-4 text-slate-600 space-y-1">
                {exp.experiments.map((e) => (
                  <li key={e.experimentId}>
                    <span className="font-mono text-slate-800">{e.experimentId}</span> ({e.campaignName}):{' '}
                    {e.hypothesis}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Evidence Gaps + Constraint Validation */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-slate-200 text-xs">
          <div>
            <h4 className="font-semibold text-slate-900 mb-1.5">
              Evidence Gaps &amp; Reserve Unlock Criteria
            </h4>
            {res.unlockEvidenceNeeded.length === 0 ? (
              <p className="text-slate-500">No missing evidence flags blocking deployment.</p>
            ) : (
              <ul className="list-disc pl-4 text-amber-800 space-y-1">
                {res.unlockEvidenceNeeded.map((u, i) => (
                  <li key={i}>{u}</li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h4 className="font-semibold text-slate-900 mb-1.5">Constraint Validation Checks</h4>
            <div className="space-y-1">
              {audit.constraintValidation.checks.map((chk) => (
                <div key={chk.checkId} className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-slate-700">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    {chk.ruleName}
                  </span>
                  <span className="font-mono text-emerald-700 font-semibold">
                    {chk.passed ? 'PASS' : 'FAIL'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Agent Final Decision & Reasoning */}
        {workflow.ok && (
          <div className="pt-4 border-t border-slate-200 text-xs">
            <h4 className="font-semibold text-slate-900 mb-2">
              Agent Final Decision &amp; Strategic Reasoning
            </h4>
            <pre className="whitespace-pre-wrap font-sans text-slate-700 bg-slate-50 border border-slate-200 rounded-md p-4 leading-relaxed">
              {workflow.markdownBrief}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
