import { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, Bot, CheckCircle2, Play, ShieldAlert } from 'lucide-react';
import { evaluate_decision, get_campaign_performance, optimize_budget } from '../shared/agentTools.ts';
import { runAutomatedEvaluationSuite } from '../shared/evaluationSuite.ts';
import type {
  AgentResponsePayload,
  CampaignDataset,
  DecisionEvaluationResult,
  EvaluationSuiteReport,
} from '../shared/types.ts';

export function EvaluationCenterView({
  dataset,
  selectedClientId,
}: {
  dataset: CampaignDataset;
  selectedClientId: string;
}) {
  const [report, setReport] = useState<EvaluationSuiteReport>(() =>
    runAutomatedEvaluationSuite(dataset)
  );
  const [serverRunning, setServerRunning] = useState(false);

  // Live Gemini E2E Agent Test state
  const [agentEvalStatus, setAgentEvalStatus] = useState<{
    running: boolean;
    status?: 'PASS' | 'WARN' | 'FAIL';
    detail?: string;
    toolsCalled?: string[];
  }>({ running: false });

  // Interactive adversarial auditor state
  const perf = get_campaign_performance(dataset, { clientId: selectedClientId, includeAds: false });
  const opt = optimize_budget(dataset, { clientId: selectedClientId });
  const [claimedRoas, setClaimedRoas] = useState('99.5');
  const [overrideSpend, setOverrideSpend] = useState(
    String((opt.result?.totalBudget ?? 50000) + 15000)
  );
  const [customAudit, setCustomAudit] = useState<DecisionEvaluationResult | null>(null);

  useEffect(() => {
    setReport(runAutomatedEvaluationSuite(dataset));
    setCustomAudit(null);
  }, [dataset]);

  useEffect(() => {
    setOverrideSpend(String((opt.result?.totalBudget ?? 50000) + 15000));
    setCustomAudit(null);
  }, [selectedClientId, opt.result?.totalBudget]);

  const runServerEvaluation = async () => {
    setServerRunning(true);
    try {
      const res = await fetch('/api/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataset }),
      });
      if (res.ok) {
        const json = (await res.json()) as EvaluationSuiteReport;
        setReport(json);
        return;
      }
      setReport(runAutomatedEvaluationSuite(dataset));
    } catch {
      setReport(runAutomatedEvaluationSuite(dataset));
    } finally {
      setServerRunning(false);
    }
  };

  const runLiveGeminiAgentEvaluation = async () => {
    setAgentEvalStatus({ running: true });
    try {
      const res = await fetch('/api/agent/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: selectedClientId,
          message:
            "Optimize this client's advertising budget, identify insufficient evidence, and validate constraints.",
          dataset,
        }),
      });
      const json = (await res.json()) as AgentResponsePayload & { error?: string };
      if (!res.ok) {
        setAgentEvalStatus({
          running: false,
          status: 'WARN',
          detail: `Live Gemini endpoint returned HTTP ${res.status}: ${json.error || 'Unavailable'}`,
        });
        return;
      }
      const toolsCalled = (json.toolTrace || []).map((t) => t.toolName);
      const retrievedDataFirst =
        toolsCalled.includes('get_client_brief') &&
        toolsCalled.includes('get_campaign_performance');
      const auditVerdict = json.evaluation?.verdict ?? 'FAIL';
      const passed = retrievedDataFirst && auditVerdict === 'PASS';
      setAgentEvalStatus({
        running: false,
        status: passed ? 'PASS' : auditVerdict === 'WARN' ? 'WARN' : 'FAIL',
        detail: `Model ${json.modelUsed} executed ${toolsCalled.length} tool call(s). Retrieved data first=${retrievedDataFirst}. Decision audit=${auditVerdict} (${json.evaluation?.groundedScorePct ?? 0}% grounded).`,
        toolsCalled,
      });
    } catch (err) {
      setAgentEvalStatus({
        running: false,
        status: 'WARN',
        detail: err instanceof Error ? err.message : 'Unable to reach Gemini agent endpoint.',
      });
    }
  };

  const runAdversarialCheck = (mode: 'OPTIMIZED' | 'ADVERSARIAL') => {
    if (!perf.ok || !opt.result) return;
    const firstCamp = perf.campaigns[0];
    if (!firstCamp) return;

    if (mode === 'OPTIMIZED') {
      const res = evaluate_decision(dataset, {
        clientId: selectedClientId,
        proposedAllocations: opt.result.allocations.map((a) => ({
          campaignId: a.campaignId,
          recommendedBudget: a.recommendedBudget,
        })),
        citedClaims: [
          {
            campaignId: firstCamp.campaignId,
            metric: 'roas',
            claimedValue: firstCamp.metrics.roas,
          },
        ],
      });
      setCustomAudit(res);
    } else {
      const res = evaluate_decision(dataset, {
        clientId: selectedClientId,
        proposedAllocations: [
          {
            campaignId: firstCamp.campaignId,
            recommendedBudget: Number(overrideSpend) || 0,
          },
        ],
        citedClaims: [
          {
            campaignId: firstCamp.campaignId,
            metric: 'roas',
            claimedValue: Number(claimedRoas) || 0,
          },
        ],
      });
      setCustomAudit(res);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Active Dataset: {report.dataSource} · Executed: {new Date(report.runAt).toLocaleTimeString()}
          </p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-1">
            Automated Agent Evaluation Center
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={runLiveGeminiAgentEvaluation}
            disabled={agentEvalStatus.running}
            className="px-4 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-900 rounded-md hover:bg-slate-50 disabled:opacity-50 flex items-center gap-2 cursor-pointer"
          >
            <Bot className="w-3.5 h-3.5" />
            {agentEvalStatus.running ? 'Evaluating Live AI Agent...' : 'Test Live AI Agent E2E'}
          </button>
          <button
            onClick={runServerEvaluation}
            disabled={serverRunning}
            className="px-4 py-2 text-xs font-semibold bg-[#0B1528] text-white rounded-md hover:bg-slate-800 disabled:opacity-50 flex items-center gap-2 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            {serverRunning ? 'Running Suite...' : `Re-Run ${report.totalTests}-Check Suite`}
          </button>
        </div>
      </div>

      {/* Overall Evaluation Summary (5 metrics) */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Total Checks</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {report.totalTests}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Passed</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
            {report.passedTests}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Warnings</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-1">
            {report.warningTests}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Failed</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-red-700 mt-1">
            {report.failedTests}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs text-slate-500">Computed Pass Rate</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {report.passRatePct}% ({report.totalDurationMs}ms)
          </div>
        </div>
      </div>

      {/* Optional Live AI Agent E2E Check Result */}
      {agentEvalStatus.detail && (
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-1.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-900">
              Live Gemini Agent E2E Evaluation ({selectedClientId})
            </span>
            <span
              className={`font-mono font-bold ${
                agentEvalStatus.status === 'PASS'
                  ? 'text-emerald-700'
                  : agentEvalStatus.status === 'WARN'
                    ? 'text-amber-700'
                    : 'text-red-700'
              }`}
            >
              {agentEvalStatus.status}
            </span>
          </div>
          <p className="text-slate-700">{agentEvalStatus.detail}</p>
          {agentEvalStatus.toolsCalled && agentEvalStatus.toolsCalled.length > 0 && (
            <div className="font-mono text-[11px] text-slate-500">
              Tool Call Sequence: {agentEvalStatus.toolsCalled.join(' -> ')}
            </div>
          )}
        </div>
      )}

      {/* Individual Test Results Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">
            Executable Verification Checks ({report.totalTests})
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Every check executes live against the active dataset and asserts mathematical, constraint, consistency, and CSV invariants
          </p>
        </div>

        <div className="divide-y divide-slate-100">
          {report.results.map((r) => (
            <div key={r.testId} className="p-4 flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3 max-w-3xl">
                {r.status === 'PASS' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : r.status === 'WARN' ? (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                )}
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono text-slate-500">{r.testId}</span>
                    <span className="font-semibold text-slate-900">{r.title}</span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-500">{r.category}</span>
                  </div>
                  <div className="text-xs text-slate-600">
                    <span className="font-medium text-slate-700">Invariant: </span>
                    {r.expectedInvariant}
                  </div>
                  <div className="text-xs text-slate-800">
                    <span className="font-medium">Observed: </span>
                    {r.actualResult}
                  </div>
                  {r.evidenceSnippet && (
                    <div className="text-[11px] font-mono text-slate-500">{r.evidenceSnippet}</div>
                  )}
                </div>
              </div>

              <div className="text-right shrink-0">
                <div
                  className={`text-xs font-mono font-bold ${
                    r.status === 'PASS'
                      ? 'text-emerald-700'
                      : r.status === 'WARN'
                        ? 'text-amber-700'
                        : 'text-red-700'
                  }`}
                >
                  {r.status}
                </div>
                <div className="text-[11px] font-mono text-slate-400 mt-0.5">{r.durationMs}ms</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Live Adversarial Audit Tester */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-[#0B1528]" />
          <h3 className="text-sm font-semibold text-slate-900">
            Interactive Decision Auditor — Test evaluate_decision() on {selectedClientId}
          </h3>
        </div>
        <p className="text-xs text-slate-500">
          Verify how evaluate_decision() audits both the genuine optimizer plan and a synthetic
          corrupted decision with an over-budget allocation or fabricated ROAS claim.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Test Proposed Budget on {perf.campaigns[0]?.campaignId ?? 'Campaign 1'} ($)
            </label>
            <input
              type="number"
              value={overrideSpend}
              onChange={(e) => setOverrideSpend(e.target.value)}
              className="w-full px-3 py-2 font-mono border border-slate-200 rounded-md"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Test Claimed ROAS on {perf.campaigns[0]?.campaignId ?? 'Campaign 1'} (actual:{' '}
              {perf.campaigns[0]?.metrics.roas.toFixed(2) ?? 'n/a'}x)
            </label>
            <input
              type="number"
              step="0.1"
              value={claimedRoas}
              onChange={(e) => setClaimedRoas(e.target.value)}
              className="w-full px-3 py-2 font-mono border border-slate-200 rounded-md"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            onClick={() => runAdversarialCheck('ADVERSARIAL')}
            className="px-4 py-2 text-xs font-semibold bg-red-700 text-white rounded-md hover:bg-red-800 cursor-pointer"
          >
            Audit Adversarial / Fabricated Decision
          </button>
          <button
            onClick={() => runAdversarialCheck('OPTIMIZED')}
            className="px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-md hover:bg-emerald-800 cursor-pointer"
          >
            Audit Verified Optimizer Decision
          </button>
        </div>

        {customAudit && (
          <div className="border border-slate-200 rounded-md p-4 bg-slate-50 space-y-2 text-xs">
            <div className="flex items-center justify-between font-mono font-semibold">
              <span className={customAudit.verdict === 'PASS' ? 'text-emerald-700' : 'text-red-700'}>
                Verdict: {customAudit.verdict} ({customAudit.groundedScorePct}% Grounded)
              </span>
              <span className="text-slate-600">
                {customAudit.checksPassed}/{customAudit.checksTotal} Checks Passed
              </span>
            </div>
            <p className="text-slate-700">{customAudit.summary}</p>
            {customAudit.unsupportedClaims.length > 0 && (
              <ul className="list-disc pl-4 text-red-700 font-mono space-y-1">
                {customAudit.unsupportedClaims.map((u, i) => (
                  <li key={i}>{u}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
