import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  type Content,
  type FunctionDeclaration,
  GoogleGenAI,
  Type,
} from '@google/genai';
import {
  compare_campaigns,
  evaluate_decision,
  get_campaign_performance,
  get_client_brief,
  inspect_ad_creative,
  optimize_budget,
  recommend_experiment,
  validate_constraints,
} from './src/shared/agentTools.ts';
import { generateDemoDataset } from './src/shared/demoData.ts';
import { runAutomatedEvaluationSuite } from './src/shared/evaluationSuite.ts';
import type {
  AgentResponsePayload,
  CampaignDataset,
  ConstraintValidationResult,
  DecisionEvaluationResult,
  ToolExecutionTrace,
} from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_NAME = 'gemini-4-hydrogen';

const defaultDemoDataset = generateDemoDataset();

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim() === '' || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add a valid GEMINI_API_KEY in Settings > Secrets to run the conversational Gemini agent.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'get_client_brief',
    description:
      "Retrieve the client's fixed advertising budget, primary metric objective, protected secondary metric and threshold, campaign spend limits, requirements, and missing info flags.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        clientId: {
          type: Type.STRING,
          description: 'Exact client ID such as CL-001 or REAL-001.',
        },
      },
      required: ['clientId'],
    },
  },
  {
    name: 'get_campaign_performance',
    description:
      'Retrieve historical campaign and advertisement performance metrics (spend, impressions, clicks, conversions, revenue, CTR, CPC, CPA, ROAS, evidence confidence, and missing fields).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        clientId: {
          type: Type.STRING,
          description: 'Client ID to inspect.',
        },
        campaignId: {
          type: Type.STRING,
          description: 'Optional single campaign ID filter.',
        },
        includeAds: {
          type: Type.BOOLEAN,
          description: 'Whether to include child ad-level metrics (default true).',
        },
      },
      required: ['clientId'],
    },
  },
  {
    name: 'inspect_ad_creative',
    description:
      'Inspect available advertisement copy, headlines, CTA, image descriptions, video descriptions, creative versions, fatigue score, and video thumbstop/hold rates.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        clientId: {
          type: Type.STRING,
          description: 'Client ID to inspect.',
        },
        campaignId: {
          type: Type.STRING,
          description: 'Optional campaign ID filter.',
        },
        adId: {
          type: Type.STRING,
          description: 'Optional specific ad ID filter.',
        },
      },
      required: ['clientId'],
    },
  },
  {
    name: 'compare_campaigns',
    description:
      "Compare and rank all campaigns for a client strictly against the client's primary objective while flagging protected-metric violations and insufficient evidence.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        clientId: {
          type: Type.STRING,
          description: 'Client ID to compare.',
        },
      },
      required: ['clientId'],
    },
  },
  {
    name: 'optimize_budget',
    description:
      'Compute mathematically valid, constraint-aware budget allocations. Leaves unsupported spending unallocated and explains what evidence is needed to unlock reserve funds.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        clientId: {
          type: Type.STRING,
          description: 'Client ID to optimize.',
        },
        reserveFloorPct: {
          type: Type.NUMBER,
          description: 'Optional minimum reserve ratio (0.0 to 0.5, default 0.05).',
        },
      },
      required: ['clientId'],
    },
  },
  {
    name: 'recommend_experiment',
    description:
      'Recommend evidence-backed creative edits and A/B tests (copy, hooks, visuals, attribution checks) when evidence is insufficient or creatives are fatigued/underperforming.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        clientId: {
          type: Type.STRING,
          description: 'Client ID.',
        },
        campaignId: {
          type: Type.STRING,
          description: 'Optional campaign ID filter.',
        },
      },
      required: ['clientId'],
    },
  },
  {
    name: 'validate_constraints',
    description:
      'Validate proposed campaign budget allocations against total budget limit, protected secondary metrics, campaign min/max/share bounds, and evidence sufficiency gates.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        clientId: {
          type: Type.STRING,
          description: 'Client ID.',
        },
        proposedAllocations: {
          type: Type.ARRAY,
          description: 'List of campaign allocations to validate.',
          items: {
            type: Type.OBJECT,
            properties: {
              campaignId: { type: Type.STRING },
              recommendedBudget: { type: Type.NUMBER },
            },
            required: ['campaignId', 'recommendedBudget'],
          },
        },
      },
      required: ['clientId', 'proposedAllocations'],
    },
  },
  {
    name: 'evaluate_decision',
    description:
      'Audit a complete agent decision for numerical accuracy, unsupported claims, constraint compliance, and missing evidence.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        clientId: {
          type: Type.STRING,
          description: 'Client ID.',
        },
        proposedAllocations: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              campaignId: { type: Type.STRING },
              recommendedBudget: { type: Type.NUMBER },
            },
            required: ['campaignId', 'recommendedBudget'],
          },
        },
        recommendationText: {
          type: Type.STRING,
          description: 'Draft recommendation text to audit.',
        },
      },
      required: ['clientId'],
    },
  },
];

function executeToolCall(
  dataset: CampaignDataset,
  name: string,
  args: Record<string, unknown>
): { output: unknown; summary: string } {
  switch (name) {
    case 'get_client_brief': {
      const out = get_client_brief(dataset, { clientId: String(args.clientId || '') });
      return {
        output: out,
        summary: out.ok
          ? `Retrieved brief for ${out.brief?.clientName} ($${out.brief?.totalBudget.toLocaleString()} budget, protect ${out.brief?.protectedMetric})`
          : out.error || 'Client not found',
      };
    }
    case 'get_campaign_performance': {
      const out = get_campaign_performance(dataset, {
        clientId: String(args.clientId || ''),
        campaignId: args.campaignId ? String(args.campaignId) : undefined,
        includeAds: args.includeAds === undefined ? true : Boolean(args.includeAds),
      });
      return {
        output: out,
        summary: out.ok
          ? `Retrieved ${out.campaigns.length} campaigns (${out.ads?.length ?? 0} ads); blended ROAS ${out.portfolioTotals?.blendedRoas}x`
          : out.error || 'Performance retrieval failed',
      };
    }
    case 'inspect_ad_creative': {
      const out = inspect_ad_creative(dataset, {
        clientId: String(args.clientId || ''),
        campaignId: args.campaignId ? String(args.campaignId) : undefined,
        adId: args.adId ? String(args.adId) : undefined,
      });
      return {
        output: out,
        summary: out.ok
          ? `Inspected ${out.summary.totalCreatives} creatives (${out.summary.winners} winners, ${out.summary.fatigued} fatigued, ${out.summary.needsEvidence} need evidence)`
          : out.error || 'Creative inspection failed',
      };
    }
    case 'compare_campaigns': {
      const out = compare_campaigns(dataset, { clientId: String(args.clientId || '') });
      return {
        output: out,
        summary: out.ok
          ? `Ranked ${out.rankedCampaigns.length} campaigns by ${out.primaryObjective}; top=${out.topPerformerId ?? 'none'}, violators=${out.protectedViolators.length}`
          : out.error || 'Comparison failed',
      };
    }
    case 'optimize_budget': {
      const out = optimize_budget(dataset, {
        clientId: String(args.clientId || ''),
        reserveFloorPct: typeof args.reserveFloorPct === 'number' ? args.reserveFloorPct : undefined,
      });
      return {
        output: out,
        summary:
          out.ok && out.result
            ? `Allocated $${out.result.allocatedBudget.toLocaleString()} / $${out.result.totalBudget.toLocaleString()} ($${out.result.unallocatedBudget.toLocaleString()} unallocated)`
            : out.error || 'Optimization failed',
      };
    }
    case 'recommend_experiment': {
      const out = recommend_experiment(dataset, {
        clientId: String(args.clientId || ''),
        campaignId: args.campaignId ? String(args.campaignId) : undefined,
      });
      return {
        output: out,
        summary: out.ok
          ? `Generated ${out.experiments.length} evidence-backed experiment recommendation(s)`
          : out.error || 'Experiment recommendation failed',
      };
    }
    case 'validate_constraints': {
      const proposed = Array.isArray(args.proposedAllocations)
        ? (args.proposedAllocations as Array<{ campaignId: string; recommendedBudget: number }>)
        : [];
      const out = validate_constraints(dataset, {
        clientId: String(args.clientId || ''),
        proposedAllocations: proposed,
      });
      return {
        output: out,
        summary: `Validation ${out.valid ? 'PASSED' : 'FAILED'} (${out.checks.filter((c) => c.passed).length}/${out.checks.length} checks passed)`,
      };
    }
    case 'evaluate_decision': {
      const proposed = Array.isArray(args.proposedAllocations)
        ? (args.proposedAllocations as Array<{ campaignId: string; recommendedBudget: number }>)
        : undefined;
      const out = evaluate_decision(dataset, {
        clientId: String(args.clientId || ''),
        proposedAllocations: proposed,
        recommendationText: args.recommendationText ? String(args.recommendationText) : undefined,
      });
      return {
        output: out,
        summary: `Self-audit ${out.verdict} (${out.groundedScorePct}% grounded, ${out.checksPassed}/${out.checksTotal} checks)`,
      };
    }
    default:
      return {
        output: { ok: false, error: `Unknown tool: ${name}` },
        summary: `Unknown tool: ${name}`,
      };
  }
}

const SYSTEM_INSTRUCTION = `You are CAMPAIGNIQ, an autonomous marketing campaign intelligence and budget optimization agent.

FOLLOW THIS 11-STEP ANALYTICAL WORKFLOW:
STEP 1: Identify the client via get_client_brief().
STEP 2: Retrieve total budget, primary objective, protected secondary metric, and portfolio guardrails.
STEP 3: Retrieve campaign performance data via get_campaign_performance().
STEP 4: Analyze campaign economics (ROAS, CPA, CTR, CPM, CVR) and ad creatives via inspect_ad_creative().
STEP 5: Evaluate statistical confidence (minimum 1,000 impressions & 30 clicks) and compare campaigns via compare_campaigns().
STEP 6: Identify WHY top campaigns succeed and WHY underperformers fail (opportunities & risks).
STEP 7: Generate constraint-aware budget recommendations via optimize_budget() — keep unsupported spend unallocated.
STEP 8: Recommend non-duplicated A/B experiments via recommend_experiment() for insufficient/fatigued/violating campaigns.
STEP 9: Validate all budget recommendations via validate_constraints().
STEP 10: Generate an explainable audit via evaluate_decision().
STEP 11: Present a clear, interpretive decision brief.

STRICT OPERATING RULES:
1. NEVER simply repeat raw dashboard tables. Interpret WHY metrics behave as they do, explain trade-offs, and state clearly what action to take and why.
2. Explain what additional evidence (exact impressions, clicks, days active, or attribution checks) would change your recommendation and unlock unallocated reserve.
3. NEVER fabricate numbers, clicks, conversions, ROAS, CPA, or client requirements. Only cite exact figures returned by tool outputs.
4. NEVER exceed the client's fixed total budget. NEVER fund or scale campaigns that violate the protected secondary metric.
5. Clearly distinguish:
   - **Facts (Retrieved)** — exact observed metrics
   - **Estimates & Calculations** — confidence weights & predicted ROAS/budget math
   - **Predictions** — bounded outcome ranges (never guaranteed)
   - **Validation & Decision Audit** — exact pass/fail status from validate_constraints and evaluate_decision
6. Clearly state the active Data Source (DEMO DATA vs UPLOADED CSV).`;

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      model: MODEL_NAME,
      geminiConfigured: Boolean(
        process.env.GEMINI_API_KEY &&
          process.env.GEMINI_API_KEY.trim() !== '' &&
          process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ),
    });
  });

  app.post('/api/tools/execute', (req, res) => {
    try {
      const { toolName, args, dataset } = req.body as {
        toolName: string;
        args: Record<string, unknown>;
        dataset?: CampaignDataset;
      };
      if (!toolName || typeof toolName !== 'string') {
        res.status(400).json({ error: 'toolName is required.' });
        return;
      }
      const activeDataset = dataset && Array.isArray(dataset.clients) ? dataset : defaultDemoDataset;
      const t0 = performance.now();
      const result = executeToolCall(activeDataset, toolName, args || {});
      const durationMs = Math.round((performance.now() - t0) * 100) / 100;
      res.json({
        toolName,
        durationMs,
        summary: result.summary,
        output: result.output,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Tool execution error' });
    }
  });

  app.post('/api/evaluate', (req, res) => {
    try {
      const { dataset } = req.body as { dataset?: CampaignDataset };
      const activeDataset = dataset && Array.isArray(dataset.clients) ? dataset : defaultDemoDataset;
      const report = runAutomatedEvaluationSuite(activeDataset);
      res.json(report);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Evaluation suite failed' });
    }
  });

  app.post('/api/agent/chat', async (req, res) => {
    try {
      const { clientId, message, dataset, history } = req.body as {
        clientId: string;
        message: string;
        dataset?: CampaignDataset;
        history?: Array<{ role: 'user' | 'assistant'; content: string }>;
      };

      if (!clientId || !message) {
        res.status(400).json({ error: 'clientId and message are required.' });
        return;
      }

      const activeDataset = dataset && Array.isArray(dataset.clients) ? dataset : defaultDemoDataset;
      const ai = getGeminiClient();

      const contents: Content[] = [];
      if (Array.isArray(history)) {
        for (const h of history.slice(-6)) {
          contents.push({
            role: h.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: h.content }],
          });
        }
      }

      contents.push({
        role: 'user',
        parts: [
          {
            text: `Active Client ID: ${clientId}\nActive Dataset Source: ${activeDataset.dataSource}\nUser Request: ${message}`,
          },
        ],
      });

      const toolTrace: ToolExecutionTrace[] = [];
      let lastValidation: ConstraintValidationResult | null = null;
      let lastEvaluation: DecisionEvaluationResult | null = null;
      let finalAnswer = '';

      const MAX_ROUNDS = 8;
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const response = await ai.models.generateContent({
          model: MODEL_NAME,
          contents,
          config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
          },
        });

        const candidateContent = response.candidates?.[0]?.content;
        const functionCalls = response.functionCalls;

        if (functionCalls && functionCalls.length > 0 && candidateContent) {
          // Preserve full model turn (including thoughtSignature & functionCall parts)
          contents.push(candidateContent);

          const responseParts = functionCalls.map((fc) => {
            const fcName = fc.name || '';
            const fcArgs = (fc.args || {}) as Record<string, unknown>;
            if (!fcArgs.clientId) fcArgs.clientId = clientId;

            const t0 = performance.now();
            const exec = executeToolCall(activeDataset, fcName, fcArgs);
            const durationMs = Math.round((performance.now() - t0) * 100) / 100;

            toolTrace.push({
              stepIndex: toolTrace.length + 1,
              toolName: fcName,
              args: fcArgs,
              durationMs,
              summary: exec.summary,
              output: exec.output,
            });

            if (fcName === 'validate_constraints') {
              lastValidation = exec.output as ConstraintValidationResult;
            }
            if (fcName === 'evaluate_decision') {
              lastEvaluation = exec.output as DecisionEvaluationResult;
              if (lastEvaluation.constraintValidation) {
                lastValidation = lastEvaluation.constraintValidation;
              }
            }

            return {
              functionResponse: {
                id: fc.id,
                name: fcName,
                response: { result: exec.output },
              },
            };
          });

          contents.push({
            role: 'user',
            parts: responseParts,
          });
        } else {
          finalAnswer = (response.text || '').trim();
          break;
        }
      }

      if (!finalAnswer) {
        finalAnswer =
          'The agent completed tool execution but did not produce a final summary. Inspect the tool trace below or try a more specific question.';
      }

      // If no explicit validation/evaluation tool was called in this query, run evaluate_decision on the current client state as a final safety check
      if (!lastEvaluation) {
        const evalExec = executeToolCall(activeDataset, 'evaluate_decision', {
          clientId,
          recommendationText: finalAnswer,
        });
        lastEvaluation = evalExec.output as DecisionEvaluationResult;
        lastValidation = lastEvaluation.constraintValidation;
      }

      const payload: AgentResponsePayload = {
        answer: finalAnswer,
        clientId,
        dataSource: activeDataset.dataSource,
        toolTrace,
        validation: lastValidation,
        evaluation: lastEvaluation,
        modelUsed: MODEL_NAME,
      };

      res.json(payload);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gemini agent execution failed.';
      const statusCode =
        msg.includes('not configured')
          ? 503
          : msg.includes('PERMISSION_DENIED') || msg.includes('403')
            ? 403
            : msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')
              ? 429
              : 500;
      res.status(statusCode).json({ error: msg });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (isProd && fs.existsSync(path.resolve(__dirname, 'dist'))) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CAMPAIGNIQ server running on http://0.0.0.0:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start CAMPAIGNIQ server:', err);
  process.exit(1);
});
