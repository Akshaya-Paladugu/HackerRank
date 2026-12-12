import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyEvidenceConfidence,
  compare_campaigns,
  computeDerivedMetrics,
  evaluate_decision,
  generateStructuredAgentDecisionBrief,
  get_campaign_performance,
  get_client_brief,
  inspect_ad_creative,
  optimize_budget,
  recommend_experiment,
  validate_constraints,
} from '../src/shared/agentTools.ts';
import {
  buildUploadedDataset,
  generateCsvTemplates,
  parseCampaignsCsv,
  parseClientsCsv,
  parseCreativesCsv,
} from '../src/shared/csvParser.ts';
import { generateDemoDataset } from '../src/shared/demoData.ts';
import { runAutomatedEvaluationSuite } from '../src/shared/evaluationSuite.ts';
import { generateClientReportPdf } from '../src/shared/pdfExport.ts';

const demo = generateDemoDataset();

test('1. Client Management: retrieves existing client briefs and rejects unknown client IDs', () => {
  assert.ok(demo.clients.length >= 1);
  const first = demo.clients[0];
  const found = get_client_brief(demo, { clientId: first.clientId });
  assert.equal(found.ok, true);
  assert.equal(found.brief?.clientName, first.clientName);
  assert.ok((found.brief?.totalBudget ?? 0) > 0);

  const missing = get_client_brief(demo, { clientId: 'DOES-NOT-EXIST' });
  assert.equal(missing.ok, false);
  assert.ok(missing.error?.includes('not found'));
});

test('2. Metric Calculations: CTR, CPC, CPM, ROAS, CPA & zero-division safety', () => {
  const m = computeDerivedMetrics({
    spend: 2000,
    impressions: 50000,
    clicks: 1000,
    conversions: 50,
    revenue: 8000,
  });
  assert.equal(m.ctrPct, 2);
  assert.equal(m.cpc, 2);
  assert.equal(m.cpm, 40);
  assert.equal(m.cpa, 40);
  assert.equal(m.roas, 4);
  assert.equal(m.cvrPct, 5);

  const zero = computeDerivedMetrics({
    spend: 0,
    impressions: 0,
    clicks: 0,
    conversions: 0,
    revenue: 0,
  });
  assert.equal(zero.ctrPct, 0);
  assert.equal(zero.cpc, 0);
  assert.equal(zero.cpm, 0);
  assert.equal(zero.cpa, null);
  assert.equal(zero.roas, 0);
});

test('3. Campaign Comparison: ranks eligible campaigns ahead of blocked/insufficient ones', () => {
  const cmp = compare_campaigns(demo, { clientId: demo.clients[0].clientId });
  assert.equal(cmp.ok, true);
  assert.ok(cmp.rankedCampaigns.length >= 4);
  if (cmp.topPerformerId) {
    const top = cmp.rankedCampaigns.find((r) => r.campaignId === cmp.topPerformerId);
    assert.equal(top?.eligibleForScaling, true);
    assert.equal(top?.protectedMetricStatus, 'PASS');
  }
});

test('4. Statistical Confidence & Insufficient Sample Handling: blocks <1000 impressions / <30 clicks', () => {
  const lowSample = classifyEvidenceConfidence({
    spend: 500,
    impressions: 620,
    clicks: 14,
    conversions: 1,
    daysActive: 3,
    dataCompletenessPct: 55,
  });
  assert.equal(lowSample.confidence, 'INSUFFICIENT');

  const highSample = classifyEvidenceConfidence({
    spend: 15000,
    impressions: 120000,
    clicks: 2400,
    conversions: 85,
    daysActive: 28,
    dataCompletenessPct: 100,
  });
  assert.equal(highSample.confidence, 'HIGH');
});

test('5. Budget Allocation, Unallocated Reserve & Constraint Validation across all clients', () => {
  for (const client of demo.clients) {
    const opt = optimize_budget(demo, { clientId: client.clientId });
    assert.equal(opt.ok, true);
    assert.ok(opt.result);

    const res = opt.result;
    assert.ok(res.allocatedBudget <= res.totalBudget);
    assert.equal(
      Math.round((res.allocatedBudget + res.unallocatedBudget) * 100) / 100,
      res.totalBudget
    );

    const val = validate_constraints(demo, {
      clientId: client.clientId,
      proposedAllocations: res.allocations.map((a) => ({
        campaignId: a.campaignId,
        recommendedBudget: a.recommendedBudget,
      })),
    });
    assert.equal(val.valid, true, `Constraints failed on ${client.clientId}`);
    assert.equal(val.violationCount, 0);

    // Ensure no protected-metric violator or insufficient campaign receives scaling funds
    for (const row of res.allocations) {
      if (row.protectedMetricStatus === 'VIOLATION' || row.evidenceConfidence === 'INSUFFICIENT') {
        assert.equal(row.recommendedBudget, 0);
      }
    }
  }
});

test('6. Creative Status Classification: maps every creative to campaign, source, and explicit action', () => {
  const res = inspect_ad_creative(demo, { clientId: demo.clients[0].clientId });
  assert.equal(res.ok, true);
  assert.ok(res.creatives.length > 0);
  for (const ad of res.creatives) {
    assert.ok(['Winner', 'Promising', 'Fatigued', 'Underperforming', 'Needs Evidence'].includes(ad.creativeStatus));
    assert.ok(ad.campaignName.length > 0);
    assert.ok(ad.metricSource.includes(demo.dataSource));
    assert.ok(ad.statusReason.length > 10);
    assert.ok(ad.improvementAction.length > 10);
  }
});

test('7. Experiment Recommendations: unique IDs, distinct hypotheses, stopping rules, and decision rules', () => {
  for (const client of demo.clients) {
    const exp = recommend_experiment(demo, { clientId: client.clientId });
    assert.equal(exp.ok, true);
    const ids = exp.experiments.map((e) => e.experimentId);
    const hypotheses = exp.experiments.map((e) => e.hypothesis);
    assert.equal(new Set(ids).size, ids.length, `Duplicate experiment ID on ${client.clientId}`);
    assert.equal(
      new Set(hypotheses).size,
      hypotheses.length,
      `Duplicate experiment hypothesis on ${client.clientId}`
    );
    for (const e of exp.experiments) {
      assert.ok(e.controlGroup.length > 0);
      assert.ok(e.variantGroup.length > 0);
      assert.ok(e.stoppingConditions.length > 0);
      assert.ok(e.decisionRule.length > 0);
      assert.ok(e.expectedOutcomePrediction.startsWith('PREDICTION:'));
    }
  }
});

test('8. Automated Evaluation Suite: real checks execute and catch adversarial inputs', () => {
  const report = runAutomatedEvaluationSuite(demo);
  assert.equal(report.totalTests, 13);
  assert.equal(report.failedTests, 0);
  assert.equal(report.passRatePct, 100);

  // Verify adversarial evaluation catches over-budget + fabricated ROAS
  const cid = demo.clients[0].clientId;
  const perf = get_campaign_performance(demo, { clientId: cid, includeAds: false });
  const audit = evaluate_decision(demo, {
    clientId: cid,
    proposedAllocations: [
      {
        campaignId: perf.campaigns[0].campaignId,
        recommendedBudget: demo.clients[0].totalBudget + 10000,
      },
    ],
    citedClaims: [
      {
        campaignId: perf.campaigns[0].campaignId,
        metric: 'roas',
        claimedValue: 77.7,
      },
    ],
  });
  assert.equal(audit.verdict, 'FAIL');
  assert.ok(audit.unsupportedClaims.length >= 2);
});

test('9. CSV Validation: rejects empty files, header-only CSVs, missing columns; accepts valid templates', () => {
  assert.equal(parseClientsCsv('').ok, false);
  assert.equal(
    parseClientsCsv('client_id,client_name,total_budget,primary_objective,protected_metric,protected_threshold').ok,
    false
  );
  assert.equal(parseCampaignsCsv('campaign_id,client_id,spend\nC1,CL-1,500').ok, false);

  const tpl = generateCsvTemplates();
  const cRes = parseClientsCsv(tpl.clientsCsv);
  const campRes = parseCampaignsCsv(tpl.campaignsCsv);
  const crRes = parseCreativesCsv(tpl.creativesCsv);
  assert.equal(cRes.ok, true);
  assert.equal(campRes.ok, true);
  assert.equal(crRes.ok, true);

  const built = buildUploadedDataset(cRes.rows, campRes.rows, crRes.rows);
  assert.equal(built.dataset.dataSource, 'UPLOADED CSV');
  assert.equal(built.dataset.clients.length, 2);
  assert.equal(built.warnings.length, 0);
});

test('10. Report PDF Generation & 11-Step Agent Brief + Error Handling', () => {
  const cid = demo.clients[0].clientId;
  const brief = generateStructuredAgentDecisionBrief(demo, cid);
  assert.equal(brief.ok, true);
  assert.equal(brief.stepsCompleted.length, 11);
  assert.ok(brief.markdownBrief.includes('STRATEGIC INTERPRETATION'));

  const badBrief = generateStructuredAgentDecisionBrief(demo, 'INVALID-CLIENT');
  assert.equal(badBrief.ok, false);
  assert.ok(badBrief.error);

  const pdfBytes = generateClientReportPdf(
    'CAMPAIGNIQ Report',
    `Client ${cid}`,
    [{ heading: 'Summary', lines: ['Allocated $50,000 cleanly.', 'Reserve $10,000 held.'] }]
  );
  const pdfText = new TextDecoder().decode(pdfBytes);
  assert.ok(pdfText.startsWith('%PDF-1.4'));
  assert.ok(pdfText.endsWith('%%EOF'));
});
