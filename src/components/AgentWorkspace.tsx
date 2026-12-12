import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Play,
  Send,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { generateStructuredAgentDecisionBrief } from '../shared/agentTools.ts';
import type {
  AgentResponsePayload,
  CampaignDataset,
  ConstraintValidationResult,
  DecisionEvaluationResult,
  OptimizationResult,
  ToolExecutionTrace,
} from '../shared/types.ts';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  toolTrace?: ToolExecutionTrace[];
  validation?: ConstraintValidationResult | null;
  evaluation?: DecisionEvaluationResult | null;
  modelUsed?: string;
}

const PRESET_QUERIES = [
  'Which campaigns should receive more funding?',
  "Optimize this client's advertising budget.",
  'Which advertisements are underperforming?',
  'What creative should we test next?',
  'Explain the evidence behind your recommendation.',
];

export function AgentWorkspace({
  dataset,
  selectedClientId,
}: {
  dataset: CampaignDataset;
  selectedClientId: string;
}) {
  const activeClient =
    dataset.clients.find((c) => c.clientId === selectedClientId) || dataset.clients[0];

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeTrace, setActiveTrace] = useState<ToolExecutionTrace[]>([]);
  const [activeValidation, setActiveValidation] = useState<ConstraintValidationResult | null>(null);
  const [activeEvaluation, setActiveEvaluation] = useState<DecisionEvaluationResult | null>(null);
  const [expandedStep, setExpandedStep] = useState<number | null>(null);
  const [workflowSteps, setWorkflowSteps] = useState<
    Array<{ step: number; title: string; tool: string; outcome: string }>
  >([]);

  useEffect(() => {
    setMessages([]);
    setActiveTrace([]);
    setActiveValidation(null);
    setActiveEvaluation(null);
    setWorkflowSteps([]);
    setErrorMsg(null);
  }, [selectedClientId, dataset.dataSource]);

  const sendToGeminiAgent = async (promptText: string) => {
    if (!promptText.trim() || !activeClient || loading) return;
    const trimmed = promptText.trim();
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/agent/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: activeClient.clientId,
          message: trimmed,
          dataset,
          history: messages.map((m) => ({ role: m.role, content: m.content })),
        }),
      });

      const data = (await res.json()) as AgentResponsePayload & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Server returned HTTP ${res.status}`);
      }

      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: data.answer,
        toolTrace: data.toolTrace,
        validation: data.validation,
        evaluation: data.evaluation,
        modelUsed: data.modelUsed,
      };

      setMessages((prev) => [...prev, assistantMsg]);
      setActiveTrace(data.toolTrace || []);
      setActiveValidation(data.validation || null);
      setActiveEvaluation(data.evaluation || null);
      if (data.toolTrace?.length) {
        setExpandedStep(data.toolTrace[0].stepIndex);
      }

      // Update workflow steps based on tools invoked by Gemini
      const structured = generateStructuredAgentDecisionBrief(dataset, activeClient.clientId);
      if (structured.ok) {
        setWorkflowSteps(structured.stepsCompleted);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reach agent endpoint.');
    } finally {
      setLoading(false);
    }
  };

  const runDeterministicPipeline = async () => {
    if (!activeClient || loading) return;
    setLoading(true);
    setErrorMsg(null);
    const trace: ToolExecutionTrace[] = [];

    const callServerTool = async (toolName: string, args: Record<string, unknown>) => {
      const res = await fetch('/api/tools/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toolName, args, dataset }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `Tool ${toolName} failed`);
      trace.push({
        stepIndex: trace.length + 1,
        toolName,
        args,
        durationMs: json.durationMs,
        summary: json.summary,
        output: json.output,
      });
      return json.output;
    };

    try {
      const cid = activeClient.clientId;
      await callServerTool('get_client_brief', { clientId: cid });
      await callServerTool('get_campaign_performance', { clientId: cid, includeAds: true });
      await callServerTool('inspect_ad_creative', { clientId: cid });
      await callServerTool('compare_campaigns', { clientId: cid });
      const optOut = (await callServerTool('optimize_budget', { clientId: cid })) as {
        ok: boolean;
        result?: OptimizationResult;
      };
      await callServerTool('recommend_experiment', { clientId: cid });

      const proposed =
        optOut.result?.allocations.map((a) => ({
          campaignId: a.campaignId,
          recommendedBudget: a.recommendedBudget,
        })) ?? [];

      const valOut = (await callServerTool('validate_constraints', {
        clientId: cid,
        proposedAllocations: proposed,
      })) as ConstraintValidationResult;

      const evalOut = (await callServerTool('evaluate_decision', {
        clientId: cid,
        proposedAllocations: proposed,
      })) as DecisionEvaluationResult;

      const structured = generateStructuredAgentDecisionBrief(dataset, cid);
      setWorkflowSteps(structured.stepsCompleted);
      setActiveTrace(trace);
      setActiveValidation(valOut);
      setActiveEvaluation(evalOut);
      setExpandedStep(trace[0]?.stepIndex ?? null);

      setMessages((prev) => [
        ...prev,
        {
          id: `sys-${Date.now()}`,
          role: 'assistant',
          content: structured.ok
            ? structured.markdownBrief
            : 'Unable to compile decision brief for selected client.',
          toolTrace: trace,
          validation: valOut,
          evaluation: evalOut,
          modelUsed: '11-Step Tool-Grounded Decision Engine',
        },
      ]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Tool pipeline execution failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {activeClient?.clientId} · {activeClient?.clientName} · {dataset.dataSource}
          </p>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight mt-1">
            AI Agent Workspace (11-Step Evidence-Grounded Reasoning)
          </h1>
        </div>
        <button
          onClick={runDeterministicPipeline}
          disabled={loading || !activeClient}
          className="px-4 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-900 rounded-md hover:bg-slate-50 disabled:opacity-50 flex items-center gap-2 cursor-pointer"
        >
          <Play className="w-3.5 h-3.5" /> Run 11-Step Decision Analysis
        </button>
      </div>

      {/* Preset Prompt Strip */}
      <div className="flex flex-wrap gap-2">
        {PRESET_QUERIES.map((q) => (
          <button
            key={q}
            onClick={() => sendToGeminiAgent(q)}
            disabled={loading}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-800 rounded-md hover:border-[#0B1528] hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 flex items-start gap-3 text-xs text-red-800">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">Agent Execution Error</div>
            <p className="mt-0.5">{errorMsg}</p>
          </div>
        </div>
      )}

      {/* 11-Step Workflow Progress Bar (shown once executed) */}
      {workflowSteps.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <div className="text-xs font-semibold text-slate-900 mb-2.5">
            Executed 11-Step Decision Workflow ({activeClient?.clientId})
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
            {workflowSteps.map((s) => (
              <div
                key={s.step}
                className="border border-slate-200 rounded-md p-2 bg-slate-50 text-[11px]"
              >
                <div className="font-mono font-semibold text-[#0B1528]">
                  Step {s.step}: {s.title}
                </div>
                <div className="text-slate-600 mt-0.5 truncate" title={s.outcome}>
                  {s.outcome}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg flex flex-col min-h-[540px] max-h-[700px]">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <Cpu className="w-4 h-4 text-[#0B1528]" />
              Conversational Decision Thread
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              Active Client: {activeClient?.clientId} · Objective: {activeClient?.primaryObjective}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 ? (
              <div className="py-16 text-center max-w-md mx-auto space-y-2">
                <p className="text-sm font-semibold text-slate-900">
                  Analyze {activeClient?.clientName} with CAMPAIGNIQ
                </p>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Ask a natural-language question above or run the 11-Step Decision Analysis. The
                  agent retrieves brief guardrails, analyzes campaign economics &amp; creative
                  trends, isolates uncertainty, and audits every claim before responding.
                </p>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-lg p-4 text-xs leading-relaxed ${
                    m.role === 'user'
                      ? 'bg-[#0B1528] text-white ml-8'
                      : 'bg-slate-50 border border-slate-200 text-slate-900 mr-4'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] mb-1.5 opacity-75">
                    <span className="font-semibold">
                      {m.role === 'user' ? 'Marketing Strategist' : 'CAMPAIGNIQ Agent'}
                    </span>
                    {m.modelUsed && <span className="font-mono">{m.modelUsed}</span>}
                  </div>
                  <div className="whitespace-pre-wrap">{m.content}</div>
                  {m.toolTrace && m.toolTrace.length > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                      <span>
                        Executed {m.toolTrace.length} tool call(s):{' '}
                        <span className="font-mono">
                          {Array.from(new Set(m.toolTrace.map((t) => t.toolName))).join(', ')}
                        </span>
                      </span>
                      <button
                        onClick={() => {
                          setActiveTrace(m.toolTrace || []);
                          setActiveValidation(m.validation || null);
                          setActiveEvaluation(m.evaluation || null);
                        }}
                        className="text-blue-700 font-medium hover:underline cursor-pointer"
                      >
                        Inspect Trace →
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
            {loading && (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-xs text-slate-600">
                Executing tools, checking constraints, and auditing claims for {activeClient?.clientId}...
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendToGeminiAgent(input);
            }}
            className="p-3 border-t border-slate-200 flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={`Ask why campaigns perform or how to optimize ${activeClient?.clientId}...`}
              className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0B1528]"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="px-4 py-2 text-xs font-semibold bg-[#0B1528] text-white rounded-md hover:bg-slate-800 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" /> Send
            </button>
          </form>
        </div>

        {/* Right Side: Validation + Tool Execution Trace */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <ShieldCheck className="w-4 h-4 text-[#0B1528]" />
                Validation & Decision Audit
              </div>
              {activeEvaluation && (
                <span
                  className={`text-xs font-mono font-semibold ${
                    activeEvaluation.verdict === 'PASS'
                      ? 'text-emerald-700'
                      : activeEvaluation.verdict === 'WARN'
                        ? 'text-amber-700'
                        : 'text-red-700'
                  }`}
                >
                  {activeEvaluation.verdict} · {activeEvaluation.groundedScorePct}% Grounded
                </span>
              )}
            </div>

            {!activeValidation ? (
              <p className="text-xs text-slate-500">
                Ask the agent or click "Run 11-Step Decision Analysis" to inspect constraint validation and self-audit results.
              </p>
            ) : (
              <div className="space-y-2">
                {activeValidation.checks.map((chk) => (
                  <div
                    key={chk.checkId}
                    className="flex items-start justify-between gap-2 text-xs py-1.5 border-b border-slate-100 last:border-b-0"
                  >
                    <div className="flex items-start gap-2">
                      {chk.passed ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="font-medium text-slate-900">{chk.ruleName}</div>
                        <div className="text-[11px] text-slate-500">{chk.actual}</div>
                      </div>
                    </div>
                    <span
                      className={`font-mono text-[11px] font-semibold shrink-0 ${
                        chk.passed ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {chk.passed ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <Terminal className="w-4 h-4 text-[#0B1528]" />
                Executed Tool Trace ({activeTrace.length})
              </div>
              <span className="text-[11px] text-slate-500">Click step to inspect JSON</span>
            </div>

            {activeTrace.length === 0 ? (
              <p className="text-xs text-slate-500">
                No tool executions recorded yet for {activeClient?.clientId}.
              </p>
            ) : (
              <div className="space-y-2 max-h-[380px] overflow-y-auto">
                {activeTrace.map((t) => {
                  const isOpen = expandedStep === t.stepIndex;
                  return (
                    <div key={t.stepIndex} className="border border-slate-200 rounded-md">
                      <button
                        onClick={() => setExpandedStep(isOpen ? null : t.stepIndex)}
                        className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-slate-50 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-mono text-slate-400">#{t.stepIndex}</span>
                            <span className="font-mono font-semibold text-[#0B1528]">
                              {t.toolName}()
                            </span>
                            <span className="font-mono text-[11px] text-slate-400">
                              {t.durationMs}ms
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-600 truncate mt-0.5">
                            {t.summary}
                          </div>
                        </div>
                        {isOpen ? (
                          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                      </button>

                      {isOpen && (
                        <div className="px-3 pb-3 pt-2 border-t border-slate-100 bg-slate-50 space-y-2">
                          <div>
                            <div className="text-[10px] font-semibold text-slate-500">Arguments</div>
                            <pre className="text-[11px] font-mono text-slate-800 overflow-x-auto">
                              {JSON.stringify(t.args, null, 2)}
                            </pre>
                          </div>
                          <div>
                            <div className="text-[10px] font-semibold text-slate-500">
                              Retrieved Output
                            </div>
                            <pre className="text-[11px] font-mono text-slate-800 max-h-48 overflow-auto">
                              {JSON.stringify(t.output, null, 2)}
                            </pre>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
