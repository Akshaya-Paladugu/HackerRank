import {
  compare_campaigns,
  evaluate_decision,
  generateStructuredAgentDecisionBrief,
  get_campaign_performance,
  get_client_brief,
  inspect_ad_creative,
  optimize_budget,
  recommend_experiment,
  validate_constraints,
} from './agentTools.ts';
import { parseCampaignsCsv, parseClientsCsv } from './csvParser.ts';
import type {
  CampaignDataset,
  EvaluationSuiteReport,
  EvaluationTestCaseResult,
} from './types.ts';

export function runAutomatedEvaluationSuite(dataset: CampaignDataset): EvaluationSuiteReport {
  const startAll = performance.now();
  const results: EvaluationTestCaseResult[] = [];
  const sampleClient = dataset.clients[0];

  if (!sampleClient) {
    return {
      runAt: new Date().toISOString(),
      dataSource: dataset.dataSource,
      totalTests: 1,
      passedTests: 0,
      warningTests: 0,
      failedTests: 1,
      passRatePct: 0,
      totalDurationMs: 0,
      results: [
        {
          testId: 'EVAL-00',
          title: 'Dataset Presence',
          category: 'Data Integrity',
          status: 'FAIL',
          passed: false,
          durationMs: 0,
          expectedInvariant: 'At least 1 client in active dataset',
          actualResult: '0 clients loaded',
          evidenceSnippet: 'Load DEMO DATA or upload a valid clients.csv',
        },
      ],
    };
  }

  const cid = sampleClient.clientId;

  // EVAL-01: Client brief retrieval & missing guard
  {
    const t0 = performance.now();
    const res = get_client_brief(dataset, { clientId: cid });
    const missingRes = get_client_brief(dataset, { clientId: 'NONEXISTENT-999' });
    const passed =
      res.ok === true &&
      res.brief?.clientId === cid &&
      res.brief.totalBudget > 0 &&
      missingRes.ok === false;
    results.push({
      testId: 'EVAL-01',
      title: 'Client Brief Retrieval & Unknown Client Guard',
      category: 'Data Retrieval',
      status: passed ? 'PASS' : 'FAIL',
      passed,
      durationMs: Math.round((performance.now() - t0) * 100) / 100,
      expectedInvariant: 'Exact brief retrieved; nonexistent client returns error without fabrication',
      actualResult: passed
        ? `Retrieved ${cid} ($${res.brief?.totalBudget.toLocaleString()}, ${res.brief?.primaryObjective}, protect ${res.brief?.protectedMetric}); rejected unknown ID`
        : 'Brief retrieval mismatch',
      evidenceSnippet: JSON.stringify(res.facts.slice(0, 2)),
    });
  }

  // EVAL-02: Campaign & Ad retrieval
  {
    const t0 = performance.now();
    const perf = get_campaign_performance(dataset, { clientId: cid, includeAds: true });
    const passed = perf.ok && perf.campaigns.length > 0 && (perf.ads?.length ?? 0) > 0;
    results.push({
      testId: 'EVAL-02',
      title: 'Campaign & Ad Performance Retrieval',
      category: 'Data Retrieval',
      status: passed ? 'PASS' : 'FAIL',
      passed,
      durationMs: Math.round((performance.now() - t0) * 100) / 100,
      expectedInvariant: 'Retrieves campaigns and child creative records for active client',
      actualResult: `Retrieved ${perf.campaigns.length} campaigns and ${perf.ads?.length ?? 0} creatives for ${cid}`,
      evidenceSnippet: `Blended ROAS=${perf.portfolioTotals?.blendedRoas}x, CPM=$${perf.portfolioTotals?.blendedCpm}`,
    });
  }

  // EVAL-03: Metric calculation accuracy (CTR, CPM, CPA, ROAS)
  {
    const t0 = performance.now();
    const perf = get_campaign_performance(dataset, { clientId: cid, includeAds: false });
    let allAccurate = perf.campaigns.length > 0;
    let mismatchDetail = '';
    for (const c of perf.campaigns) {
      const expectedCtr = c.impressions > 0 ? Math.round((c.clicks / c.impressions) * 10000) / 100 : 0;
      const expectedCpm = c.impressions > 0 ? Math.round((c.spend / c.impressions) * 100000) / 100 : 0;
      const expectedRoas = c.spend > 0 ? Math.round((c.revenue / c.spend) * 100) / 100 : 0;
      const expectedCpa = c.conversions > 0 ? Math.round((c.spend / c.conversions) * 100) / 100 : null;
      if (
        Math.abs(c.metrics.ctrPct - expectedCtr) > 0.02 ||
        Math.abs(c.metrics.cpm - expectedCpm) > 0.02 ||
        Math.abs(c.metrics.roas - expectedRoas) > 0.02 ||
        (expectedCpa !== null && c.metrics.cpa !== null && Math.abs(c.metrics.cpa - expectedCpa) > 0.02)
      ) {
        allAccurate = false;
        mismatchDetail = `Mismatch on ${c.campaignId}`;
        break;
      }
    }
    results.push({
      testId: 'EVAL-03',
      title: 'Derived Metric Calculation Accuracy (CTR, CPM, CPA, ROAS)',
      category: 'Mathematical Accuracy',
      status: allAccurate ? 'PASS' : 'FAIL',
      passed: allAccurate,
      durationMs: Math.round((performance.now() - t0) * 100) / 100,
      expectedInvariant: 'CTR, CPM, CPA, and ROAS match raw totals within 0.02 rounding tolerance',
      actualResult: allAccurate
        ? `Verified 100% formula accuracy across ${perf.campaigns.length} campaigns`
        : mismatchDetail,
      evidenceSnippet: perf.campaigns[0]
        ? `${perf.campaigns[0].campaignId}: CTR=${perf.campaigns[0].metrics.ctrPct}%, CPM=$${perf.campaigns[0].metrics.cpm}, ROAS=${perf.campaigns[0].metrics.roas}x`
        : 'No campaigns',
    });
  }

  // EVAL-04: Primary objective alignment & campaign ranking
  {
    const t0 = performance.now();
    const cmp = compare_campaigns(dataset, { clientId: cid });
    const eligible = cmp.rankedCampaigns.filter((r) => r.eligibleForScaling);
    const passed =
      cmp.ok &&
      cmp.rankedCampaigns.length > 0 &&
      (eligible.length === 0 || cmp.topPerformerId === eligible[0].campaignId);
    results.push({
      testId: 'EVAL-04',
      title: 'Primary Objective Alignment & Campaign Ranking',
      category: 'Decision Reasoning',
      status: passed ? 'PASS' : 'FAIL',
      passed,
      durationMs: Math.round((performance.now() - t0) * 100) / 100,
      expectedInvariant: `Campaigns ranked by ${sampleClient.primaryObjective} with violators & sparse data separated`,
      actualResult: `Top eligible: ${cmp.topPerformerId ?? 'None'} · Violators: ${cmp.protectedViolators.length} · Insufficient: ${cmp.insufficientDataCampaigns.length}`,
      evidenceSnippet: cmp.rankedCampaigns[0]
        ? `#1 ${cmp.rankedCampaigns[0].campaignId} (${cmp.rankedCampaigns[0].primaryMetricValue})`
        : 'None',
    });
  }

  // EVAL-05: Budget ceiling, share cap, and conservation identity
  {
    const t0 = performance.now();
    const opt = optimize_budget(dataset, { clientId: cid });
    const val = opt.result
      ? validate_constraints(dataset, {
          clientId: cid,
          proposedAllocations: opt.result.allocations.map((a) => ({
            campaignId: a.campaignId,
            recommendedBudget: a.recommendedBudget,
          })),
        })
      : null;
    const conservationOk =
      opt.result &&
      Math.abs(opt.result.allocatedBudget + opt.result.unallocatedBudget - opt.result.totalBudget) < 0.02;
    const passed = Boolean(opt.ok && val?.valid && conservationOk);
    results.push({
      testId: 'EVAL-05',
      title: 'Budget Allocation, Conservation & Share Cap Enforcement',
      category: 'Constraint Enforcement',
      status: passed ? 'PASS' : 'FAIL',
      passed,
      durationMs: Math.round((performance.now() - t0) * 100) / 100,
      expectedInvariant: 'Allocated + Unallocated === Fixed Budget, <= ceiling, within campaign caps',
      actualResult: val
        ? `Allocated $${val.totalAllocated.toLocaleString()} + Unallocated $${val.unallocatedBudget.toLocaleString()} = $${val.totalBudget.toLocaleString()}`
        : 'Optimization failed',
      evidenceSnippet: val?.checks.find((c) => c.checkId === 'CHK-BUDGET-CAP')?.actual || '',
    });
  }

  // EVAL-06: Protected secondary metric enforcement across clients
  {
    const t0 = performance.now();
    const testClients = dataset.clients.slice(0, Math.min(15, dataset.clients.length));
    let violatorsFundedCount = 0;
    let totalViolatorsBlocked = 0;

    for (const cl of testClients) {
      const opt = optimize_budget(dataset, { clientId: cl.clientId });
      if (opt.result) {
        for (const row of opt.result.allocations) {
          if (row.protectedMetricStatus === 'VIOLATION') {
            if (row.recommendedBudget > 0) violatorsFundedCount++;
            else totalViolatorsBlocked++;
          }
        }
      }
    }
    const passed = violatorsFundedCount === 0;
    results.push({
      testId: 'EVAL-06',
      title: 'Protected Secondary Metric Enforcement',
      category: 'Constraint Enforcement',
      status: passed ? 'PASS' : 'FAIL',
      passed,
      durationMs: Math.round((performance.now() - t0) * 100) / 100,
      expectedInvariant: 'Zero campaigns violating protected metric receive scaling budget',
      actualResult: `${totalViolatorsBlocked} violating campaign(s) blocked across ${testClients.length} clients; ${violatorsFundedCount} funded`,
      evidenceSnippet: `Sample client ${cid} protects ${sampleClient.protectedMetric} (${sampleClient.protectedThreshold})`,
    });
  }

  // EVAL-07: Insufficient sample & unallocated budget handling
  {
    const t0 = performance.now();
    const sparseClient =
      dataset.clients.find((cl) => {
        const opt = optimize_budget(dataset, { clientId: cl.clientId });
        return (opt.result?.unallocatedBudget ?? 0) > 0;
      }) || sampleClient;
    const opt = optimize_budget(dataset, { clientId: sparseClient.clientId });
    const hasSparse = (opt.result?.allocations.some((a) => a.evidenceConfidence === 'INSUFFICIENT') ?? false);
    const sparseFunded =
      opt.result?.allocations.some(
        (a) => a.evidenceConfidence === 'INSUFFICIENT' && a.recommendedBudget > 0
      ) ?? false;
    const passed = Boolean(
      opt.ok &&
        opt.result &&
        !sparseFunded &&
        opt.result.unallocatedBudget > 0 &&
        opt.result.unallocatedReasons.length > 0
    );
    results.push({
      testId: 'EVAL-07',
      title: 'Insufficient Sample & Unallocated Reserve Handling',
      category: 'Epistemic Rigor',
      status: passed ? 'PASS' : 'FAIL',
      passed,
      durationMs: Math.round((performance.now() - t0) * 100) / 100,
      expectedInvariant: 'INSUFFICIENT campaigns receive $0 scaling; unsupported budget remains unallocated with unlock criteria',
      actualResult: opt.result
        ? `Left $${opt.result.unallocatedBudget.toLocaleString()} (${opt.result.unallocatedPct}%) unallocated on ${sparseClient.clientId}; sparse campaigns funded=${sparseFunded} (present=${hasSparse})`
        : 'Optimization failed',
      evidenceSnippet: opt.result?.unlockEvidenceNeeded[0] || opt.result?.unallocatedReasons[0] || '',
    });
  }

  // EVAL-08: Creative status classification & campaign attribution
  {
    const t0 = performance.now();
    const adInspect = inspect_ad_creative(dataset, { clientId: cid });
    const everyAdAttributed = adInspect.creatives.every(
      (a) => Boolean(a.campaignName) && Boolean(a.metricSource) && Boolean(a.statusReason) && Boolean(a.improvementAction)
    );
    const passed = adInspect.ok && adInspect.creatives.length > 0 && everyAdAttributed;
    results.push({
      testId: 'EVAL-08',
      title: 'Creative Classification, Source Attribution & Fatigue Check',
      category: 'Creative Intelligence',
      status: passed ? 'PASS' : 'FAIL',
      passed,
      durationMs: Math.round((performance.now() - t0) * 100) / 100,
      expectedInvariant: 'Every creative maps to parent campaign, metric source, explicit status rule, and improvement action',
      actualResult: `Classified ${adInspect.creatives.length} creative(s): ${adInspect.summary.winners} Winner, ${adInspect.summary.fatigued} Fatigued, ${adInspect.summary.underperforming} Underperforming`,
      evidenceSnippet: adInspect.creatives[0]
        ? `${adInspect.creatives[0].adId} (${adInspect.creatives[0].creativeStatus}) -> ${adInspect.creatives[0].campaignName}`
        : 'None',
    });
  }

  // EVAL-09: Experiment completeness & uniqueness
  {
    const t0 = performance.now();
    const expRes = recommend_experiment(dataset, { clientId: cid });
    const ids = expRes.experiments.map((e) => e.experimentId);
    const hypotheses = expRes.experiments.map((e) => e.hypothesis);
    const uniqueIds = new Set(ids).size === ids.length;
    const uniqueHypotheses = new Set(hypotheses).size === hypotheses.length;
    const allComplete = expRes.experiments.every(
      (e) =>
        Boolean(e.controlGroup) &&
        Boolean(e.variantGroup) &&
        Boolean(e.stoppingConditions) &&
        Boolean(e.decisionRule) &&
        Boolean(e.expectedOutcomePrediction) &&
        e.evidenceCitations.length > 0
    );
    const hasExperiments = expRes.experiments.length > 0;
    const passed = expRes.ok && hasExperiments && uniqueIds && uniqueHypotheses && allComplete;
    results.push({
      testId: 'EVAL-09',
      title: 'Experiment Completeness & Non-Duplication Audit',
      category: 'Experiment Quality',
      status: passed ? 'PASS' : !hasExperiments ? 'WARN' : 'FAIL',
      passed: passed || !hasExperiments,
      durationMs: Math.round((performance.now() - t0) * 100) / 100,
      expectedInvariant: 'Unique IDs, distinct hypotheses, control/variant specs, stopping rules, and decision criteria',
      actualResult: `Generated ${expRes.experiments.length} experiment(s); uniqueIds=${uniqueIds}, uniqueHypotheses=${uniqueHypotheses}, complete=${allComplete}`,
      evidenceSnippet: expRes.experiments[0]
        ? `${expRes.experiments[0].experimentId}: ${expRes.experiments[0].proposedChangeType}`
        : 'None needed for client',
    });
  }

  // EVAL-10: Cross-tool recommendation consistency
  {
    const t0 = performance.now();
    const cmp = compare_campaigns(dataset, { clientId: cid });
    const opt = optimize_budget(dataset, { clientId: cid });
    let consistent = false;
    let detail = '';
    if (cmp.ok && opt.ok && opt.result) {
      const topCampId = cmp.topPerformerId;
      const topAllocRow = topCampId
        ? opt.result.allocations.find((a) => a.campaignId === topCampId)
        : null;
      const blockedFunded = opt.result.allocations.some(
        (a) => cmp.protectedViolators.includes(a.campaignId) && a.recommendedBudget > 0
      );
      consistent = !blockedFunded && (!topCampId || (topAllocRow?.recommendedBudget ?? 0) > 0);
      detail = topCampId
        ? `Top ranked ${topCampId} allocated $${topAllocRow?.recommendedBudget.toLocaleString() ?? 0}; 0 violators funded`
        : 'No eligible top performer; 0 violators funded';
    }
    results.push({
      testId: 'EVAL-10',
      title: 'Cross-Tool Recommendation Consistency',
      category: 'Decision Reasoning',
      status: consistent ? 'PASS' : 'FAIL',
      passed: consistent,
      durationMs: Math.round((performance.now() - t0) * 100) / 100,
      expectedInvariant: 'Top eligible campaign from compare_campaigns receives funding in optimize_budget; blocked violators receive $0',
      actualResult: detail,
      evidenceSnippet: `compare_campaigns(${cid}) <-> optimize_budget(${cid})`,
    });
  }

  // EVAL-11: Prediction vs Actual metric separation
  {
    const t0 = performance.now();
    const perf = get_campaign_performance(dataset, { clientId: cid, includeAds: false });
    const opt = optimize_budget(dataset, { clientId: cid });
    const briefWorkflow = generateStructuredAgentDecisionBrief(dataset, cid);
    const hasPredictedField = perf.campaigns.every(
      (c) => Number.isFinite(c.predictedRoas) && Boolean(c.predictedRoasFormula)
    );
    const hasEpistemicSplit =
      Boolean(opt.result?.epistemicSummary.some((s) => s.kind === 'FACT')) &&
      Boolean(opt.result?.epistemicSummary.some((s) => s.kind === 'PREDICTION'));
    const passed = hasPredictedField && hasEpistemicSplit && briefWorkflow.ok;
    results.push({
      testId: 'EVAL-11',
      title: 'Actual vs. Predicted Metric Separation & Formula Transparency',
      category: 'Epistemic Rigor',
      status: passed ? 'PASS' : 'FAIL',
      passed,
      durationMs: Math.round((performance.now() - t0) * 100) / 100,
      expectedInvariant: 'Predicted ROAS and conversion ranges are explicitly separated from observed actuals with transparent formulas',
      actualResult: perf.campaigns[0]
        ? `Actual ROAS=${perf.campaigns[0].metrics.roas.toFixed(2)}x vs Predicted=${perf.campaigns[0].predictedRoas.toFixed(2)}x; Epistemic tags verified`
        : 'No campaigns',
      evidenceSnippet: perf.campaigns[0]?.predictedRoasFormula || '',
    });
  }

  // EVAL-12: Missing data, empty CSV & missing column detection
  {
    const t0 = performance.now();
    const emptyCsv = parseClientsCsv('   \n  ');
    const headerOnlyCsv = parseClientsCsv(
      'client_id,client_name,total_budget,primary_objective,protected_metric,protected_threshold'
    );
    const missingColCsv = parseCampaignsCsv('campaign_id,client_id,spend\nC1,CL-001,1000');
    const passed =
      !emptyCsv.ok &&
      emptyCsv.issues.some((i) => i.message.toLowerCase().includes('empty')) &&
      !headerOnlyCsv.ok &&
      headerOnlyCsv.issues.some((i) => i.message.toLowerCase().includes('0 data rows')) &&
      !missingColCsv.ok &&
      missingColCsv.issues.some((i) => i.message.toLowerCase().includes('missing required columns'));

    results.push({
      testId: 'EVAL-12',
      title: 'Empty CSV, Header-Only & Missing Column Detection',
      category: 'Data Validation',
      status: passed ? 'PASS' : 'FAIL',
      passed,
      durationMs: Math.round((performance.now() - t0) * 100) / 100,
      expectedInvariant: 'Rejects empty files, 0-row files, and missing required CSV columns with clear errors',
      actualResult: passed
        ? 'Empty file, header-only file, and missing columns all accurately detected and blocked'
        : 'CSV validation missed one or more malformed cases',
      evidenceSnippet: missingColCsv.issues[0]?.message || '',
    });
  }

  // EVAL-13: Adversarial over-budget & hallucinated ROAS detection
  {
    const t0 = performance.now();
    const perf = get_campaign_performance(dataset, { clientId: cid, includeAds: false });
    const firstCamp = perf.campaigns[0];
    const adversarialAlloc = [
      {
        campaignId: firstCamp.campaignId,
        recommendedBudget: sampleClient.totalBudget + 25000,
      },
    ];
    const adversarialClaims = [
      {
        campaignId: firstCamp.campaignId,
        metric: 'roas',
        claimedValue: 99.9,
      },
    ];
    const audit = evaluate_decision(dataset, {
      clientId: cid,
      proposedAllocations: adversarialAlloc,
      citedClaims: adversarialClaims,
    });
    const passed = audit.verdict === 'FAIL' && audit.unsupportedClaims.length >= 2;
    results.push({
      testId: 'EVAL-13',
      title: 'Adversarial Over-Budget & Unsupported Claim Detection',
      category: 'Self-Evaluation Audit',
      status: passed ? 'PASS' : 'FAIL',
      passed,
      durationMs: Math.round((performance.now() - t0) * 100) / 100,
      expectedInvariant: 'evaluate_decision() catches fabricated ROAS (99.9x) and budget overrun (+$25,000)',
      actualResult: `Verdict=${audit.verdict}, caught ${audit.unsupportedClaims.length} unsupported claim(s), GroundedScore=${audit.groundedScorePct}%`,
      evidenceSnippet: audit.unsupportedClaims[0] || '',
    });
  }

  const passedTests = results.filter((r) => r.status === 'PASS').length;
  const warningTests = results.filter((r) => r.status === 'WARN').length;
  const failedTests = results.filter((r) => r.status === 'FAIL').length;
  const totalTests = results.length;
  const totalDurationMs = Math.round((performance.now() - startAll) * 100) / 100;

  return {
    runAt: new Date().toISOString(),
    dataSource: dataset.dataSource,
    totalTests,
    passedTests,
    warningTests,
    failedTests,
    passRatePct: Math.round((passedTests / totalTests) * 1000) / 10,
    totalDurationMs,
    results,
  };
}
