import type {
  AdCreativeRecord,
  BudgetAllocationRow,
  CampaignDataset,
  CampaignRecord,
  ClientBrief,
  ConstraintValidationResult,
  CreativeStatus,
  DecisionEvaluationResult,
  DerivedMetrics,
  EnrichedAdCreative,
  EnrichedCampaign,
  EpistemicStatement,
  EvidenceConfidence,
  ExperimentRecommendation,
  OptimizationResult,
  ValidationCheckItem,
} from './types.ts';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function computeDerivedMetrics(raw: {
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  revenue: number;
}): DerivedMetrics {
  const ctrPct = raw.impressions > 0 ? round2((raw.clicks / raw.impressions) * 100) : 0;
  const cpc = raw.clicks > 0 ? round2(raw.spend / raw.clicks) : 0;
  const cpm = raw.impressions > 0 ? round2((raw.spend / raw.impressions) * 1000) : 0;
  const cpa = raw.conversions > 0 ? round2(raw.spend / raw.conversions) : null;
  const roas = raw.spend > 0 ? round2(raw.revenue / raw.spend) : 0;
  const cvrPct = raw.clicks > 0 ? round2((raw.conversions / raw.clicks) * 100) : 0;
  return { ctrPct, cpc, cpm, cpa, roas, cvrPct };
}

export function classifyEvidenceConfidence(c: {
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  daysActive: number;
  dataCompletenessPct: number;
}): { confidence: EvidenceConfidence; reason: string } {
  if (c.spend <= 0 || c.impressions < 1000 || c.clicks < 30) {
    return {
      confidence: 'INSUFFICIENT',
      reason: `Sample too small (${c.impressions.toLocaleString()} impressions, ${c.clicks} clicks; minimum 1,000 impressions & 30 clicks required).`,
    };
  }
  if (c.daysActive < 7 || c.conversions < 5 || c.dataCompletenessPct < 80) {
    return {
      confidence: 'LOW',
      reason: `Limited statistical power (${c.conversions} conversions over ${c.daysActive} days, ${c.dataCompletenessPct}% completeness; minimum 5 conversions & 7 days needed for medium confidence).`,
    };
  }
  if (c.conversions < 20 || c.clicks < 250) {
    return {
      confidence: 'MEDIUM',
      reason: `Moderate signal (${c.conversions} conversions, ${c.clicks.toLocaleString()} clicks over ${c.daysActive} days; 20+ conversions & 250+ clicks required for high confidence).`,
    };
  }
  return {
    confidence: 'HIGH',
    reason: `Strong statistical sample (${c.impressions.toLocaleString()} impressions, ${c.clicks.toLocaleString()} clicks, ${c.conversions} conversions over ${c.daysActive} days).`,
  };
}

export function checkProtectedMetricViolation(
  client: ClientBrief,
  metrics: DerivedMetrics,
  frequency: number,
  spend: number
): { violated: boolean; detail: string } {
  switch (client.protectedMetric) {
    case 'MAX_CPA': {
      if (metrics.cpa === null) {
        const violated = spend > client.protectedThreshold;
        return {
          violated,
          detail: violated
            ? `CPA undefined (0 conversions on $${spend.toLocaleString()} spend, exceeding max $${client.protectedThreshold})`
            : `0 conversions on $${spend.toLocaleString()} spend (within threshold)`,
        };
      }
      const violated = metrics.cpa > client.protectedThreshold;
      return {
        violated,
        detail: `Actual CPA $${metrics.cpa.toFixed(2)} vs Max Protected $${client.protectedThreshold.toFixed(2)}`,
      };
    }
    case 'MIN_ROAS': {
      const violated = metrics.roas < client.protectedThreshold;
      return {
        violated,
        detail: `Actual ROAS ${metrics.roas.toFixed(2)}x vs Min Protected ${client.protectedThreshold.toFixed(2)}x`,
      };
    }
    case 'MIN_CTR': {
      const violated = metrics.ctrPct < client.protectedThreshold;
      return {
        violated,
        detail: `Actual CTR ${metrics.ctrPct.toFixed(2)}% vs Min Protected ${client.protectedThreshold.toFixed(2)}%`,
      };
    }
    case 'MAX_FREQUENCY': {
      const violated = frequency > client.protectedThreshold;
      return {
        violated,
        detail: `Actual Frequency ${frequency.toFixed(2)} vs Max Protected ${client.protectedThreshold.toFixed(2)}`,
      };
    }
  }
}

export function computeObjectiveScore(client: ClientBrief, c: CampaignRecord, m: DerivedMetrics): number {
  switch (client.primaryObjective) {
    case 'ROAS':
      return m.roas;
    case 'CPA':
      return m.cpa !== null && m.cpa > 0 ? round2(1000 / m.cpa) : 0;
    case 'CTR':
      return m.ctrPct;
    case 'CONVERSIONS':
      return c.conversions > 0
        ? round2(c.conversions * (m.cpa ? Math.min(2, client.primaryTarget / Math.max(1, m.cpa)) : 1))
        : 0;
    case 'REVENUE':
      return round2(c.revenue / 1000);
  }
}

export function enrichCampaign(
  client: ClientBrief,
  camp: CampaignRecord,
  portfolioPriorRoas?: number
): EnrichedCampaign {
  const metrics = computeDerivedMetrics(camp);
  const { confidence, reason } = classifyEvidenceConfidence(camp);
  const prot = checkProtectedMetricViolation(client, metrics, camp.frequency, camp.spend);
  const objectiveScore = computeObjectiveScore(client, camp, metrics);

  // Empirical Bayes shrinkage prediction: shrinks noisy/low-sample campaigns toward portfolio prior ROAS
  const priorRoas =
    portfolioPriorRoas && portfolioPriorRoas > 0
      ? portfolioPriorRoas
      : client.primaryObjective === 'ROAS' && client.primaryTarget > 0
        ? client.primaryTarget
        : 2.4;
  const sampleWeight =
    confidence === 'INSUFFICIENT'
      ? Math.min(0.25, (camp.clicks / 30) * 0.25)
      : confidence === 'LOW'
        ? 0.45
        : confidence === 'MEDIUM'
          ? 0.72
          : 0.9;
  const predictedRoas = round2(sampleWeight * metrics.roas + (1 - sampleWeight) * priorRoas);
  const uncertaintyBand =
    confidence === 'HIGH' ? 0.12 : confidence === 'MEDIUM' ? 0.22 : confidence === 'LOW' ? 0.35 : 0.55;
  const predictedRoasRange: [number, number] = [
    round2(Math.max(0, predictedRoas * (1 - uncertaintyBand))),
    round2(predictedRoas * (1 + uncertaintyBand)),
  ];
  const predictedRoasFormula = `(${sampleWeight.toFixed(2)} × Actual ${metrics.roas.toFixed(2)}x) + (${(
    1 - sampleWeight
  ).toFixed(2)} × Portfolio Prior ${priorRoas.toFixed(2)}x) = ${predictedRoas.toFixed(2)}x (±${Math.round(
    uncertaintyBand * 100
  )}%)`;

  return {
    ...camp,
    metrics,
    predictedRoas,
    predictedRoasRange,
    predictedRoasFormula,
    evidenceConfidence: confidence,
    confidenceReason: reason,
    protectedMetricViolated: prot.violated,
    protectedMetricDetail: prot.detail,
    objectiveScore,
  };
}

export function enrichCreative(
  client: ClientBrief,
  ad: AdCreativeRecord,
  campaignMetrics: DerivedMetrics,
  campaignName: string,
  channel: CampaignRecord['channel']
): EnrichedAdCreative {
  const metrics = computeDerivedMetrics(ad);
  const evidenceConfidence: EvidenceConfidence =
    ad.impressions < 500 || ad.clicks < 15
      ? 'INSUFFICIENT'
      : ad.conversions < 5
        ? 'LOW'
        : ad.conversions < 15
          ? 'MEDIUM'
          : 'HIGH';

  const prot = checkProtectedMetricViolation(client, metrics, 2.0, ad.spend);

  let creativeStatus: CreativeStatus = 'Promising';
  let statusReason = '';
  let improvementAction = '';

  if (evidenceConfidence === 'INSUFFICIENT') {
    creativeStatus = 'Needs Evidence';
    statusReason = `Only ${ad.impressions.toLocaleString()} impressions and ${ad.clicks} clicks logged (requires >= 500 impressions and >= 15 clicks for creative classification).`;
    improvementAction = `Accumulate at least ${Math.max(0, 500 - ad.impressions)} more impressions and ${Math.max(0, 15 - ad.clicks)} more clicks before judging performance.`;
  } else if (ad.fatigueScore >= 70) {
    creativeStatus = 'Fatigued';
    statusReason = `Recorded fatigue score is ${ad.fatigueScore}/100 (>= 70 fatigue threshold), indicating audience ad wear-out on ${ad.format}.`;
    improvementAction =
      ad.format === 'Video'
        ? `Replace opening 3s hook ("${ad.hookType}") and introduce new visual framing to drop fatigue below 45.`
        : `Refresh primary visual ("${ad.visualTone}") and rotate headline "${ad.headline}" to restore CTR (${metrics.ctrPct.toFixed(2)}%).`;
  } else if (prot.violated) {
    creativeStatus = 'Underperforming';
    statusReason = `Violates client protected metric (${prot.detail}) with ${metrics.cvrPct.toFixed(2)}% CVR and ${metrics.roas.toFixed(2)}x ROAS.`;
    improvementAction =
      metrics.ctrPct >= 1.5
        ? `CTR is healthy (${metrics.ctrPct.toFixed(2)}%) but CVR is weak (${metrics.cvrPct.toFixed(2)}%); align "${ad.headline}" promise directly with landing page offer & price qualifiers.`
        : `Low CTR (${metrics.ctrPct.toFixed(2)}%) driving high acquisition cost; rewrite "${ad.headline}" with quantified outcome proof and stronger "${ad.ctaText}" CTA.`;
  } else if (
    (client.primaryObjective === 'ROAS' && metrics.roas >= campaignMetrics.roas) ||
    (client.primaryObjective === 'CPA' &&
      metrics.cpa !== null &&
      campaignMetrics.cpa !== null &&
      metrics.cpa <= campaignMetrics.cpa) ||
    (client.primaryObjective === 'CTR' && metrics.ctrPct >= campaignMetrics.ctrPct) ||
    (metrics.roas >= 2.8 && metrics.ctrPct >= 1.5)
  ) {
    creativeStatus = 'Winner';
    statusReason = `Outperforms parent campaign average on ${client.primaryObjective} (${metrics.roas.toFixed(2)}x ROAS, ${metrics.ctrPct.toFixed(2)}% CTR) while remaining compliant with ${client.protectedMetric} and low fatigue (${ad.fatigueScore}/100).`;
    improvementAction = `Maintain as control benchmark; clone "${ad.hookType}" angle into a secondary ${ad.format === 'Video' ? 'Static Image/Carousel' : '15s Video'} variation.`;
  } else {
    creativeStatus = 'Promising';
    statusReason = `Meets ${client.protectedMetric} guardrail (${metrics.roas.toFixed(2)}x ROAS, ${metrics.ctrPct.toFixed(2)}% CTR, fatigue ${ad.fatigueScore}/100) with room to match campaign top-performer efficiency.`;
    improvementAction =
      ad.format === 'Video' && ad.thumbstopRatePct !== null && ad.thumbstopRatePct < 26
        ? `Thumbstop rate is ${ad.thumbstopRatePct}% (<26%); test faster first-frame motion hook while keeping body proof intact.`
        : `Run headline/CTA A/B iteration against top campaign control to lift CVR (${metrics.cvrPct.toFixed(2)}%).`;
  }

  return {
    ...ad,
    campaignName,
    channel,
    metricSource: `Derived from ${client.dataSource} creative record (${ad.adId})`,
    metrics,
    creativeStatus,
    statusReason,
    improvementAction,
    evidenceConfidence,
  };
}

// ============================================================================
// TOOL 1: get_client_brief()
// ============================================================================
export function get_client_brief(
  dataset: CampaignDataset,
  args: { clientId: string }
): {
  ok: boolean;
  error?: string;
  brief?: ClientBrief;
  facts: string[];
  missingEvidence: string[];
} {
  const client = dataset.clients.find(
    (c) => c.clientId.toLowerCase() === String(args.clientId || '').trim().toLowerCase()
  );
  if (!client) {
    return {
      ok: false,
      error: `Client "${args.clientId}" not found in active ${dataset.dataSource} dataset.`,
      facts: [],
      missingEvidence: [`No client brief available for "${args.clientId}".`],
    };
  }

  const maxCapDollars = Math.round(client.totalBudget * client.maxCampaignSharePct);
  return {
    ok: true,
    brief: client,
    facts: [
      `Data Source: ${dataset.dataSource} (${client.clientId} · ${client.clientName})`,
      `Fixed Total Budget: $${client.totalBudget.toLocaleString()}`,
      `Primary Objective: ${client.primaryObjective} (Target: ${client.primaryTarget})`,
      `Protected Secondary Metric: ${client.protectedMetric} (Threshold: ${client.protectedThreshold})`,
      `Campaign Guardrails: Min $${client.minCampaignSpend.toLocaleString()} when active · Max ${Math.round(client.maxCampaignSharePct * 100)}% ($${maxCapDollars.toLocaleString()}) per campaign`,
    ],
    missingEvidence: client.missingInfoFlags,
  };
}

// ============================================================================
// TOOL 2: get_campaign_performance()
// ============================================================================
export function get_campaign_performance(
  dataset: CampaignDataset,
  args: { clientId: string; campaignId?: string; includeAds?: boolean }
): {
  ok: boolean;
  error?: string;
  clientId: string;
  dataSource: string;
  portfolioTotals?: {
    totalHistoricalSpend: number;
    totalImpressions: number;
    totalClicks: number;
    totalConversions: number;
    totalRevenue: number;
    blendedCtrPct: number;
    blendedCpm: number;
    blendedCpa: number | null;
    blendedRoas: number;
  };
  campaigns: EnrichedCampaign[];
  ads?: EnrichedAdCreative[];
  missingEvidence: string[];
} {
  const briefRes = get_client_brief(dataset, { clientId: args.clientId });
  if (!briefRes.ok || !briefRes.brief) {
    return {
      ok: false,
      error: briefRes.error,
      clientId: args.clientId,
      dataSource: dataset.dataSource,
      campaigns: [],
      missingEvidence: briefRes.missingEvidence,
    };
  }

  const client = briefRes.brief;
  const allClientCampaigns = dataset.campaigns.filter((c) => c.clientId === client.clientId);
  const portfolioRawTotals = allClientCampaigns.reduce(
    (acc, c) => {
      acc.spend += c.spend;
      acc.impressions += c.impressions;
      acc.clicks += c.clicks;
      acc.conversions += c.conversions;
      acc.revenue += c.revenue;
      return acc;
    },
    { spend: 0, impressions: 0, clicks: 0, conversions: 0, revenue: 0 }
  );
  const portfolioBlended = computeDerivedMetrics(portfolioRawTotals);

  let clientCampaigns = allClientCampaigns;
  if (args.campaignId) {
    clientCampaigns = clientCampaigns.filter(
      (c) => c.campaignId.toLowerCase() === args.campaignId!.toLowerCase()
    );
  }

  const enriched = clientCampaigns.map((c) => enrichCampaign(client, c, portfolioBlended.roas));
  const totals = enriched.reduce(
    (acc, c) => {
      acc.spend += c.spend;
      acc.impressions += c.impressions;
      acc.clicks += c.clicks;
      acc.conversions += c.conversions;
      acc.revenue += c.revenue;
      return acc;
    },
    { spend: 0, impressions: 0, clicks: 0, conversions: 0, revenue: 0 }
  );

  const blended = computeDerivedMetrics(totals);
  const missingEvidence: string[] = [...client.missingInfoFlags];
  enriched.forEach((c) => {
    if (c.evidenceConfidence === 'INSUFFICIENT' || c.missingFields.length > 0) {
      missingEvidence.push(`${c.campaignId} (${c.campaignName}): ${c.confidenceReason}`);
    }
  });

  let ads: EnrichedAdCreative[] | undefined;
  if (args.includeAds !== false) {
    const campaignMap = new Map(enriched.map((c) => [c.campaignId, c]));
    ads = dataset.creatives
      .filter((a) => a.clientId === client.clientId && (!args.campaignId || a.campaignId === args.campaignId))
      .map((a) => {
        const parent = campaignMap.get(a.campaignId);
        return enrichCreative(
          client,
          a,
          parent ? parent.metrics : computeDerivedMetrics(a),
          parent ? parent.campaignName : a.campaignId,
          parent ? parent.channel : 'Meta Ads'
        );
      });
  }

  return {
    ok: true,
    clientId: client.clientId,
    dataSource: dataset.dataSource,
    portfolioTotals: {
      totalHistoricalSpend: round2(totals.spend),
      totalImpressions: totals.impressions,
      totalClicks: totals.clicks,
      totalConversions: totals.conversions,
      totalRevenue: round2(totals.revenue),
      blendedCtrPct: blended.ctrPct,
      blendedCpm: blended.cpm,
      blendedCpa: blended.cpa,
      blendedRoas: blended.roas,
    },
    campaigns: enriched,
    ads,
    missingEvidence: Array.from(new Set(missingEvidence)),
  };
}

// ============================================================================
// TOOL 3: inspect_ad_creative()
// ============================================================================
export function inspect_ad_creative(
  dataset: CampaignDataset,
  args: { clientId: string; campaignId?: string; adId?: string }
): {
  ok: boolean;
  error?: string;
  clientId: string;
  creatives: EnrichedAdCreative[];
  summary: {
    totalCreatives: number;
    winners: number;
    promising: number;
    fatigued: number;
    underperforming: number;
    needsEvidence: number;
  };
} {
  const perf = get_campaign_performance(dataset, {
    clientId: args.clientId,
    campaignId: args.campaignId,
    includeAds: true,
  });
  if (!perf.ok) {
    return {
      ok: false,
      error: perf.error,
      clientId: args.clientId,
      creatives: [],
      summary: {
        totalCreatives: 0,
        winners: 0,
        promising: 0,
        fatigued: 0,
        underperforming: 0,
        needsEvidence: 0,
      },
    };
  }

  let creatives = perf.ads ?? [];
  if (args.adId) {
    creatives = creatives.filter((a) => a.adId.toLowerCase() === args.adId!.toLowerCase());
  }

  return {
    ok: true,
    clientId: perf.clientId,
    creatives,
    summary: {
      totalCreatives: creatives.length,
      winners: creatives.filter((a) => a.creativeStatus === 'Winner').length,
      promising: creatives.filter((a) => a.creativeStatus === 'Promising').length,
      fatigued: creatives.filter((a) => a.creativeStatus === 'Fatigued').length,
      underperforming: creatives.filter((a) => a.creativeStatus === 'Underperforming').length,
      needsEvidence: creatives.filter((a) => a.creativeStatus === 'Needs Evidence').length,
    },
  };
}

// ============================================================================
// TOOL 4: compare_campaigns()
// ============================================================================
export function compare_campaigns(
  dataset: CampaignDataset,
  args: { clientId: string }
): {
  ok: boolean;
  error?: string;
  clientId: string;
  primaryObjective: string;
  protectedMetric: string;
  protectedThreshold: number;
  rankedCampaigns: Array<{
    rank: number;
    campaignId: string;
    campaignName: string;
    channel: string;
    primaryMetricValue: string;
    protectedMetricStatus: 'PASS' | 'VIOLATION';
    protectedMetricDetail: string;
    evidenceConfidence: EvidenceConfidence;
    eligibleForScaling: boolean;
    verdict: string;
  }>;
  topPerformerId: string | null;
  underperformers: string[];
  protectedViolators: string[];
  insufficientDataCampaigns: string[];
} {
  const briefRes = get_client_brief(dataset, { clientId: args.clientId });
  const perf = get_campaign_performance(dataset, { clientId: args.clientId, includeAds: false });

  if (!briefRes.ok || !briefRes.brief || !perf.ok) {
    return {
      ok: false,
      error: briefRes.error || perf.error,
      clientId: args.clientId,
      primaryObjective: 'UNKNOWN',
      protectedMetric: 'UNKNOWN',
      protectedThreshold: 0,
      rankedCampaigns: [],
      topPerformerId: null,
      underperformers: [],
      protectedViolators: [],
      insufficientDataCampaigns: [],
    };
  }

  const client = briefRes.brief;
  const sorted = [...perf.campaigns].sort((a, b) => {
    const aEligible = !a.protectedMetricViolated && a.evidenceConfidence !== 'INSUFFICIENT' ? 1 : 0;
    const bEligible = !b.protectedMetricViolated && b.evidenceConfidence !== 'INSUFFICIENT' ? 1 : 0;
    if (aEligible !== bEligible) return bEligible - aEligible;
    return b.objectiveScore - a.objectiveScore;
  });

  const formatPrimary = (c: EnrichedCampaign): string => {
    switch (client.primaryObjective) {
      case 'ROAS':
        return `${c.metrics.roas.toFixed(2)}x ROAS`;
      case 'CPA':
        return c.metrics.cpa !== null ? `$${c.metrics.cpa.toFixed(2)} CPA` : 'Undefined CPA (0 conv)';
      case 'CTR':
        return `${c.metrics.ctrPct.toFixed(2)}% CTR`;
      case 'CONVERSIONS':
        return `${c.conversions} conv (${c.metrics.cpa !== null ? `$${c.metrics.cpa.toFixed(2)} CPA` : 'n/a'})`;
      case 'REVENUE':
        return `$${c.revenue.toLocaleString()} rev (${c.metrics.roas.toFixed(2)}x ROAS)`;
    }
  };

  const rankedCampaigns = sorted.map((c, idx) => {
    const eligibleForScaling = !c.protectedMetricViolated && c.evidenceConfidence !== 'INSUFFICIENT';
    let verdict = 'Eligible to scale within cap';
    if (c.evidenceConfidence === 'INSUFFICIENT') {
      verdict = 'Hold scaling — insufficient evidence';
    } else if (c.protectedMetricViolated) {
      verdict = `Blocked — violates ${client.protectedMetric}`;
    } else if (c.evidenceConfidence === 'LOW') {
      verdict = 'Capped — low sample confidence';
    } else if (idx === 0) {
      verdict = `Top ${client.primaryObjective} performer`;
    }

    return {
      rank: idx + 1,
      campaignId: c.campaignId,
      campaignName: c.campaignName,
      channel: c.channel,
      primaryMetricValue: formatPrimary(c),
      protectedMetricStatus: (c.protectedMetricViolated ? 'VIOLATION' : 'PASS') as 'PASS' | 'VIOLATION',
      protectedMetricDetail: c.protectedMetricDetail,
      evidenceConfidence: c.evidenceConfidence,
      eligibleForScaling,
      verdict,
    };
  });

  const topPerformer = rankedCampaigns.find((r) => r.eligibleForScaling) || null;
  const protectedViolators = rankedCampaigns
    .filter((r) => r.protectedMetricStatus === 'VIOLATION')
    .map((r) => r.campaignId);
  const insufficientDataCampaigns = rankedCampaigns
    .filter((r) => r.evidenceConfidence === 'INSUFFICIENT')
    .map((r) => r.campaignId);
  const underperformers = rankedCampaigns
    .filter(
      (r) =>
        r.protectedMetricStatus === 'VIOLATION' ||
        (!r.eligibleForScaling && r.evidenceConfidence !== 'INSUFFICIENT')
    )
    .map((r) => r.campaignId);

  return {
    ok: true,
    clientId: client.clientId,
    primaryObjective: client.primaryObjective,
    protectedMetric: client.protectedMetric,
    protectedThreshold: client.protectedThreshold,
    rankedCampaigns,
    topPerformerId: topPerformer ? topPerformer.campaignId : null,
    underperformers,
    protectedViolators,
    insufficientDataCampaigns,
  };
}

// ============================================================================
// TOOL 5: optimize_budget()
// ============================================================================
export function optimize_budget(
  dataset: CampaignDataset,
  args: { clientId: string; reserveFloorPct?: number }
): {
  ok: boolean;
  error?: string;
  result?: OptimizationResult;
} {
  const briefRes = get_client_brief(dataset, { clientId: args.clientId });
  const perf = get_campaign_performance(dataset, { clientId: args.clientId, includeAds: false });

  if (!briefRes.ok || !briefRes.brief || !perf.ok) {
    return { ok: false, error: briefRes.error || perf.error };
  }

  const client = briefRes.brief;
  const reserveFloorPct = Math.max(0, Math.min(0.5, args.reserveFloorPct ?? 0.05));
  const maxDeployableBudget = Math.floor(client.totalBudget * (1 - reserveFloorPct));
  const globalMaxCap = Math.floor(client.totalBudget * client.maxCampaignSharePct);

  const confidenceWeight: Record<EvidenceConfidence, number> = {
    HIGH: 1.0,
    MEDIUM: 0.72,
    LOW: 0.35,
    INSUFFICIENT: 0,
  };

  const confidenceGrowthMultiplier: Record<EvidenceConfidence, number> = {
    HIGH: 1.45,
    MEDIUM: 1.15,
    LOW: 0.85,
    INSUFFICIENT: 0,
  };

  const eligible = perf.campaigns.filter(
    (c) => !c.protectedMetricViolated && c.evidenceConfidence !== 'INSUFFICIENT'
  );

  const capacityByCampaign = new Map<string, number>();
  const weightByCampaign = new Map<string, number>();

  for (const c of eligible) {
    const hardCap = Math.min(c.maxSpend, globalMaxCap);
    const evidenceCap = Math.max(
      c.minSpend,
      Math.round(c.spend * confidenceGrowthMultiplier[c.evidenceConfidence])
    );
    const effectiveMax = Math.min(hardCap, evidenceCap);
    if (effectiveMax >= c.minSpend) {
      capacityByCampaign.set(c.campaignId, effectiveMax);
      const score = Math.max(0.1, c.objectiveScore) * confidenceWeight[c.evidenceConfidence];
      weightByCampaign.set(c.campaignId, score);
    } else {
      capacityByCampaign.set(c.campaignId, 0);
      weightByCampaign.set(c.campaignId, 0);
    }
  }

  const allocatedMap = new Map<string, number>();
  perf.campaigns.forEach((c) => allocatedMap.set(c.campaignId, 0));

  let remainingBudget = maxDeployableBudget;

  const sortedEligible = [...eligible].sort(
    (a, b) => (weightByCampaign.get(b.campaignId) ?? 0) - (weightByCampaign.get(a.campaignId) ?? 0)
  );

  for (const c of sortedEligible) {
    const cap = capacityByCampaign.get(c.campaignId) ?? 0;
    const minReq = Math.max(client.minCampaignSpend, c.minSpend);
    if (cap >= minReq && remainingBudget >= minReq) {
      allocatedMap.set(c.campaignId, minReq);
      remainingBudget -= minReq;
    }
  }

  let safetyCounter = 0;
  while (remainingBudget >= 100 && safetyCounter < 15) {
    safetyCounter++;
    const expandable = sortedEligible.filter((c) => {
      const curr = allocatedMap.get(c.campaignId) ?? 0;
      const cap = capacityByCampaign.get(c.campaignId) ?? 0;
      return curr > 0 && curr < cap;
    });

    if (expandable.length === 0) break;

    const totalWeight = expandable.reduce(
      (sum, c) => sum + (weightByCampaign.get(c.campaignId) ?? 0),
      0
    );
    if (totalWeight <= 0) break;

    let spentThisPass = 0;
    for (const c of expandable) {
      const curr = allocatedMap.get(c.campaignId) ?? 0;
      const cap = capacityByCampaign.get(c.campaignId) ?? 0;
      const share = (weightByCampaign.get(c.campaignId) ?? 0) / totalWeight;
      const desiredAdd = Math.floor(remainingBudget * share);
      const actualAdd = Math.min(cap - curr, desiredAdd);
      if (actualAdd > 0) {
        allocatedMap.set(c.campaignId, curr + actualAdd);
        spentThisPass += actualAdd;
      }
    }

    if (spentThisPass === 0) {
      let topped = false;
      for (const c of expandable) {
        const curr = allocatedMap.get(c.campaignId) ?? 0;
        const cap = capacityByCampaign.get(c.campaignId) ?? 0;
        const add = Math.min(cap - curr, remainingBudget);
        if (add > 0) {
          allocatedMap.set(c.campaignId, curr + add);
          remainingBudget -= add;
          topped = true;
          break;
        }
      }
      if (!topped) break;
    } else {
      remainingBudget -= spentThisPass;
    }
  }

  const unallocatedReasons: string[] = [];
  const unlockEvidenceNeeded: string[] = [];

  const allocations: BudgetAllocationRow[] = perf.campaigns.map((c) => {
    const recBudget = allocatedMap.get(c.campaignId) ?? 0;
    const delta = recBudget - c.spend;
    const deltaPct = c.spend > 0 ? round2((delta / c.spend) * 100) : 0;
    const shareOfTotalBudgetPct = round2((recBudget / client.totalBudget) * 100);

    let action: BudgetAllocationRow['action'] = 'MAINTAIN';
    let rationale = '';

    if (c.evidenceConfidence === 'INSUFFICIENT') {
      action = 'HOLD_UNFUNDED';
      rationale = `Left unfunded ($0 scaling). ${c.confidenceReason} Requires controlled micro-test from reserve before budget scaling.`;
      unlockEvidenceNeeded.push(
        `${c.campaignId} (${c.campaignName}): Collect at least 1,000 impressions, 30 clicks, and 7 days of conversion attribution.`
      );
    } else if (c.protectedMetricViolated) {
      action = 'PAUSE_OR_CAP';
      rationale = `Blocked from scaling because ${c.protectedMetricDetail}. Fix creative/targeting before allocating additional funds.`;
      unlockEvidenceNeeded.push(
        `${c.campaignId} (${c.campaignName}): Demonstrate protected metric compliance (${client.protectedMetric} threshold ${client.protectedThreshold}) via creative refresh test.`
      );
    } else if (recBudget > c.spend * 1.05) {
      action = 'SCALE';
      rationale = `Strong ${client.primaryObjective} efficiency with ${c.evidenceConfidence} evidence confidence and passing ${client.protectedMetric} (${c.protectedMetricDetail}). Capped at evidence-backed ceiling ($${(capacityByCampaign.get(c.campaignId) ?? recBudget).toLocaleString()}).`;
    } else if (recBudget < c.spend * 0.95) {
      action = 'REDUCE';
      rationale = `Trimmed due to ${c.evidenceConfidence} confidence or lower marginal ${client.primaryObjective} efficiency relative to top campaigns.`;
    } else {
      action = 'MAINTAIN';
      rationale = `Maintained near current spend ($${c.spend.toLocaleString()}) with ${c.evidenceConfidence} confidence and compliant ${client.protectedMetric}.`;
    }

    const convRatePerDollar = c.spend > 0 ? c.conversions / c.spend : 0;
    const revPerDollar = c.spend > 0 ? c.revenue / c.spend : 0;
    const uncFactor = c.evidenceConfidence === 'HIGH' ? 0.12 : c.evidenceConfidence === 'MEDIUM' ? 0.22 : 0.35;
    const estConvs = recBudget * convRatePerDollar;
    const estRev = recBudget * revPerDollar;

    return {
      campaignId: c.campaignId,
      campaignName: c.campaignName,
      channel: c.channel,
      historicalSpend: c.spend,
      recommendedBudget: recBudget,
      deltaAmount: delta,
      deltaPct,
      shareOfTotalBudgetPct,
      action,
      evidenceConfidence: c.evidenceConfidence,
      protectedMetricStatus: c.protectedMetricViolated ? 'VIOLATION' : 'PASS',
      rationale,
      expectedConversionsRange: [
        Math.max(0, Math.round(estConvs * (1 - uncFactor))),
        Math.max(0, Math.round(estConvs * (1 + uncFactor))),
      ],
      expectedRevenueRange: [
        Math.max(0, Math.round(estRev * (1 - uncFactor))),
        Math.max(0, Math.round(estRev * (1 + uncFactor))),
      ],
    };
  });

  const allocatedBudget = allocations.reduce((s, r) => s + r.recommendedBudget, 0);
  const unallocatedBudget = client.totalBudget - allocatedBudget;
  const unallocatedPct = round2((unallocatedBudget / client.totalBudget) * 100);

  if (unallocatedBudget > 0) {
    const blockedCount = allocations.filter((a) => a.action === 'PAUSE_OR_CAP').length;
    const insufficientCount = allocations.filter((a) => a.action === 'HOLD_UNFUNDED').length;
    if (insufficientCount > 0) {
      unallocatedReasons.push(
        `${insufficientCount} campaign(s) lacked sufficient statistical sample (<1,000 impressions or <30 clicks), preventing blind budget allocation.`
      );
    }
    if (blockedCount > 0) {
      unallocatedReasons.push(
        `${blockedCount} campaign(s) violated protected metric ${client.protectedMetric}, disqualifying them from budget deployment.`
      );
    }
    unallocatedReasons.push(
      `Eligible winners hit single-campaign share caps (${Math.round(client.maxCampaignSharePct * 100)}%) or evidence-backed scaling ceilings (max 1.45x historical spend for HIGH confidence).`
    );
  }

  const epistemicSummary: EpistemicStatement[] = [
    {
      kind: 'FACT',
      statement: `Client ${client.clientName} has a fixed total budget of $${client.totalBudget.toLocaleString()}, historical spend of $${perf.portfolioTotals?.totalHistoricalSpend.toLocaleString()}, and ${perf.campaigns.length} tracked campaigns.`,
      evidenceRef: 'get_client_brief + get_campaign_performance',
    },
    {
      kind: 'ESTIMATE',
      statement: `Confidence-weighted optimization supports deploying $${allocatedBudget.toLocaleString()} (${round2(100 - unallocatedPct)}%) while retaining $${unallocatedBudget.toLocaleString()} (${unallocatedPct}%) unallocated until missing evidence is collected.`,
      evidenceRef: 'optimize_budget',
    },
    {
      kind: 'PREDICTION',
      statement: `Under historical conversion efficiency (±12–35% uncertainty band, not a guaranteed outcome), the allocated $${allocatedBudget.toLocaleString()} is projected to generate ${allocations.reduce((s, r) => s + r.expectedConversionsRange[0], 0)}–${allocations.reduce((s, r) => s + r.expectedConversionsRange[1], 0)} conversions.`,
      evidenceRef: 'historical_efficiency_projection',
    },
  ];

  return {
    ok: true,
    result: {
      clientId: client.clientId,
      clientName: client.clientName,
      dataSource: dataset.dataSource,
      totalBudget: client.totalBudget,
      allocatedBudget,
      unallocatedBudget,
      unallocatedPct,
      primaryObjective: client.primaryObjective,
      protectedMetric: client.protectedMetric,
      protectedThreshold: client.protectedThreshold,
      allocations,
      unallocatedReasons,
      unlockEvidenceNeeded: Array.from(new Set(unlockEvidenceNeeded)),
      epistemicSummary,
    },
  };
}

// ============================================================================
// TOOL 6: recommend_experiment()
// ============================================================================
export function recommend_experiment(
  dataset: CampaignDataset,
  args: { clientId: string; campaignId?: string }
): {
  ok: boolean;
  error?: string;
  clientId: string;
  experiments: ExperimentRecommendation[];
} {
  const perf = get_campaign_performance(dataset, {
    clientId: args.clientId,
    campaignId: args.campaignId,
    includeAds: true,
  });
  const opt = optimize_budget(dataset, { clientId: args.clientId });

  if (!perf.ok || !opt.ok || !opt.result) {
    return {
      ok: false,
      error: perf.error || opt.error,
      clientId: args.clientId,
      experiments: [],
    };
  }

  const ads = perf.ads ?? [];
  const availableReserve = opt.result.unallocatedBudget;
  const experiments: ExperimentRecommendation[] = [];
  const usedSignatures = new Set<string>();

  for (const camp of perf.campaigns) {
    const campAds = ads.filter((a) => a.campaignId === camp.campaignId);
    const fatiguedAd = [...campAds].sort((a, b) => b.fatigueScore - a.fatigueScore).find((a) => a.fatigueScore >= 68);
    const weakHookVideo = campAds.find(
      (a) => a.format === 'Video' && a.thumbstopRatePct !== null && a.thumbstopRatePct < 26
    );
    const weakHoldVideo = campAds.find(
      (a) =>
        a.format === 'Video' &&
        a.thumbstopRatePct !== null &&
        a.thumbstopRatePct >= 26 &&
        a.holdRatePct !== null &&
        a.holdRatePct < 16
    );
    const carouselAd = campAds.find((a) => a.format === 'Carousel');
    const searchAd = campAds.find((a) => a.format === 'Search Text');
    const topAd = [...campAds].sort((a, b) => b.metrics.roas - a.metrics.roas)[0];

    const protectedStr = `${opt.result.protectedMetric} (${opt.result.protectedThreshold})`;
    const primaryStr = `${opt.result.primaryObjective}`;

    if (camp.evidenceConfidence === 'INSUFFICIENT') {
      const testBudget = Math.min(
        Math.max(500, Math.round(opt.result.totalBudget * 0.025)),
        Math.max(0, availableReserve)
      );
      const target = topAd || campAds[0];
      experiments.push({
        experimentId: `EXP-${camp.campaignId}-EVIDENCE`,
        clientId: perf.clientId,
        campaignId: camp.campaignId,
        campaignName: camp.campaignName,
        channel: camp.channel,
        triggerReason: `Insufficient statistical sample (${camp.impressions.toLocaleString()} impressions, ${camp.clicks} clicks, ${camp.daysActive} days active; minimum 1,000 impressions & 30 clicks required).`,
        hypothesis: `Deploying a controlled ${camp.channel} micro-test on ${camp.campaignName} with verified 7-day pixel attribution will establish statistically valid CTR and ${primaryStr} baselines before scaling.`,
        controlGroup: target
          ? `Control (${target.adId}): Existing ${target.format} "${target.headline}" at $${camp.spend.toLocaleString()} historical spend`
          : `Control: Unverified ${camp.channel} setup (${camp.impressions} impressions)`,
        variantGroup: `Variant B: Identical audience capped at $${testBudget.toLocaleString()} micro-budget with UTM + server-side conversion verification and outcome-first ${target?.format ?? 'Video'} creative`,
        creativeTargetAdId: target ? target.adId : null,
        creativeTargetName: target ? target.adName : null,
        proposedChangeType: 'ATTRIBUTION_CHECK',
        variantSpecs: [
          `Control: ${target ? `${target.adId} "${target.headline}" (${target.metrics.ctrPct}% CTR)` : 'Current baseline'}`,
          `Variant B: Enforce >= 1,500 impressions & 45 clicks across 7 days with verified conversion event tracking`,
        ],
        recommendedTestBudget: testBudget,
        requiredMinImpressions: 1500,
        requiredMinClicks: 45,
        expectedDurationDays: 7,
        stoppingConditions: `Pause immediately if spend exceeds $${testBudget.toLocaleString()} or CPA breaches ${opt.result.protectedThreshold} after 30 clicks with 0 conversions.`,
        primarySuccessMetric: `Statistical sample >= 1,500 impressions & >= 45 clicks plus measurable ${primaryStr}`,
        protectedSecondaryMetric: protectedStr,
        successMetric: `Reach >= 1,500 impressions, >= 45 clicks, and remain compliant with ${protectedStr}`,
        expectedOutcomePrediction: `PREDICTION: Expected to yield 45–75 clicks and clarify true ${primaryStr} within ±35% confidence band (not guaranteed).`,
        decisionRule: `Graduate ${camp.campaignName} from Unallocated Reserve only if >= 1,500 impressions, >= 45 clicks, and ${protectedStr} passes.`,
        evidenceCitations: [
          `${camp.campaignId}: ${camp.impressions} impressions, ${camp.clicks} clicks, ${camp.daysActive} days active`,
          ...(target ? [`${target.adId}: ${target.format} (${target.version})`] : []),
        ],
      });
      continue;
    }

    // Ensure distinct experiment types when multiple campaigns have video/fatigue issues
    const pickVideoHook = weakHookVideo && !usedSignatures.has(`HOOK:${weakHookVideo.hookType}`);
    if (pickVideoHook && weakHookVideo) {
      usedSignatures.add(`HOOK:${weakHookVideo.hookType}`);
      const testBudget = Math.min(
        Math.max(800, Math.round(opt.result.totalBudget * 0.03)),
        Math.max(0, availableReserve)
      );
      experiments.push({
        experimentId: `EXP-${camp.campaignId}-HOOK`,
        clientId: perf.clientId,
        campaignId: camp.campaignId,
        campaignName: camp.campaignName,
        channel: camp.channel,
        triggerReason: `Low video thumbstop rate (${weakHookVideo.thumbstopRatePct}% < 26% benchmark) on ${weakHookVideo.adId} using "${weakHookVideo.hookType}" opening.`,
        hypothesis: `Swapping the opening 2.5s "${weakHookVideo.hookType}" hook on ${camp.campaignName} (${weakHookVideo.adId}) for a direct customer outcome proof stat will lift thumbstop rate above 30% and improve ${primaryStr}.`,
        controlGroup: `Control (${weakHookVideo.adId} ${weakHookVideo.version}): ${weakHookVideo.videoDescription} (Thumbstop ${weakHookVideo.thumbstopRatePct}%, CTR ${weakHookVideo.metrics.ctrPct}%)`,
        variantGroup: `Variant (${weakHookVideo.adId}-B): 2.5s cold-open benchmark proof overlay with contrast typography and direct jump to "${weakHookVideo.ctaText}"`,
        creativeTargetAdId: weakHookVideo.adId,
        creativeTargetName: weakHookVideo.adName,
        proposedChangeType: 'HOOK_AND_VIDEO',
        variantSpecs: [
          `Specific change: Opening 0–3s visual hook & on-screen headline only (body & offer held constant)`,
          `Format: ${weakHookVideo.durationSec}s ${camp.channel} video`,
        ],
        recommendedTestBudget: testBudget,
        requiredMinImpressions: 3000,
        requiredMinClicks: 60,
        expectedDurationDays: 10,
        stoppingConditions: `Abort variant if thumbstop rate remains < 22% after 1,500 impressions or ${protectedStr} is breached.`,
        primarySuccessMetric: `Thumbstop rate >= 30% and ${primaryStr} improvement >= 15%`,
        protectedSecondaryMetric: protectedStr,
        successMetric: `Thumbstop rate >= 30% while holding ${protectedStr}`,
        expectedOutcomePrediction: `PREDICTION: Estimated +5–9 percentage point thumbstop lift and +12–20% ${primaryStr} gain (±22% uncertainty).`,
        decisionRule: `Promote Variant B to primary ${camp.channel} rotation only if thumbstop >= 30%, clicks >= 60, and ${protectedStr} passes.`,
        evidenceCitations: [
          `${weakHookVideo.adId}: thumbstop ${weakHookVideo.thumbstopRatePct}%, hold ${weakHookVideo.holdRatePct ?? 0}%, CTR ${weakHookVideo.metrics.ctrPct}%`,
        ],
      });
      continue;
    }

    if (weakHoldVideo || (weakHookVideo && usedSignatures.has(`HOOK:${weakHookVideo.hookType}`))) {
      const vid = weakHoldVideo || weakHookVideo!;
      const testBudget = Math.min(
        Math.max(800, Math.round(opt.result.totalBudget * 0.03)),
        Math.max(0, availableReserve)
      );
      experiments.push({
        experimentId: `EXP-${camp.campaignId}-RETENTION`,
        clientId: perf.clientId,
        campaignId: camp.campaignId,
        campaignName: camp.campaignName,
        channel: camp.channel,
        triggerReason: `Mid-video retention drop on ${vid.adId} (Hold rate ${vid.holdRatePct ?? 0}% on ${camp.channel}, CTR ${vid.metrics.ctrPct}%, ROAS ${vid.metrics.roas.toFixed(2)}x).`,
        hypothesis: `Compressing the ${vid.durationSec}s mid-section of ${vid.adId} into a tight 12s side-by-side product proof cut will improve viewer hold rate above 20% and increase conversion intent.`,
        controlGroup: `Control (${vid.adId} ${vid.version}): ${vid.durationSec}s narrative cut (Hold rate ${vid.holdRatePct ?? 0}%, ROAS ${vid.metrics.roas.toFixed(2)}x)`,
        variantGroup: `Variant (${vid.adId}-12S): Tightened 12s mid-funnel proof cut with pricing/value callout at 0:06 and persistent CTA "${vid.ctaText}"`,
        creativeTargetAdId: vid.adId,
        creativeTargetName: vid.adName,
        proposedChangeType: 'VIDEO_RETENTION',
        variantSpecs: [
          `Specific change: Cut duration from ${vid.durationSec}s to 12s and move product proof to second 4`,
          `Audience & bidding held identical to Control`,
        ],
        recommendedTestBudget: testBudget,
        requiredMinImpressions: 2800,
        requiredMinClicks: 55,
        expectedDurationDays: 10,
        stoppingConditions: `Stop if hold rate drops below ${Math.max(5, (vid.holdRatePct ?? 12) - 3)}% after 1,400 impressions or ${protectedStr} fails.`,
        primarySuccessMetric: `Hold rate >= 20% and ${primaryStr} improvement >= 12%`,
        protectedSecondaryMetric: protectedStr,
        successMetric: `Hold rate >= 20% with compliant ${protectedStr}`,
        expectedOutcomePrediction: `PREDICTION: Estimated +4–7 pt hold-rate improvement and +10–18% conversion efficiency (±25% uncertainty).`,
        decisionRule: `Adopt 12s cut as winner if hold rate >= 20%, CVR exceeds ${vid.metrics.cvrPct.toFixed(2)}%, and ${protectedStr} holds.`,
        evidenceCitations: [
          `${vid.adId}: duration ${vid.durationSec}s, hold ${vid.holdRatePct ?? 0}%, CVR ${vid.metrics.cvrPct}%`,
        ],
      });
      continue;
    }

    if (searchAd && (camp.protectedMetricViolated || camp.metrics.cvrPct < 3.5 || searchAd.fatigueScore >= 60)) {
      const testBudget = Math.min(
        Math.max(750, Math.round(opt.result.totalBudget * 0.03)),
        Math.max(0, availableReserve)
      );
      experiments.push({
        experimentId: `EXP-${camp.campaignId}-SEARCH`,
        clientId: perf.clientId,
        campaignId: camp.campaignId,
        campaignName: camp.campaignName,
        channel: camp.channel,
        triggerReason: `${camp.channel} search unit ${searchAd.adId} shows ${camp.protectedMetricViolated ? camp.protectedMetricDetail : `CVR ${searchAd.metrics.cvrPct}% at $${searchAd.metrics.cpc.toFixed(2)} CPC`}.`,
        hypothesis: `Adding explicit pricing/qualification qualifiers into ${searchAd.adId} search headlines will filter low-intent clicks, raise CVR above ${(searchAd.metrics.cvrPct + 1.2).toFixed(1)}%, and protect ${protectedStr}.`,
        controlGroup: `Control (${searchAd.adId}): Headline "${searchAd.headline}" · Copy "${searchAd.primaryCopy}" (CTR ${searchAd.metrics.ctrPct}%, CVR ${searchAd.metrics.cvrPct}%)`,
        variantGroup: `Variant (${searchAd.adId}-QUAL): Exact-intent headline with transparent pricing tier + sitelink proof extensions`,
        creativeTargetAdId: searchAd.adId,
        creativeTargetName: searchAd.adName,
        proposedChangeType: 'COPY_VARIATION',
        variantSpecs: [
          `Specific change: Search RSA pinned Headline 1 + qualifying callout text`,
          `Keywords & match types held constant in 50/50 draft experiment`,
        ],
        recommendedTestBudget: testBudget,
        requiredMinImpressions: 2000,
        requiredMinClicks: 80,
        expectedDurationDays: 14,
        stoppingConditions: `End test early if CPC rises >20% without CVR lift after 40 clicks or ${protectedStr} degrades.`,
        primarySuccessMetric: `Search ${primaryStr} and qualified CVR >= ${(searchAd.metrics.cvrPct + 1.2).toFixed(1)}%`,
        protectedSecondaryMetric: protectedStr,
        successMetric: `Qualified CVR lift >= 20% while passing ${protectedStr}`,
        expectedOutcomePrediction: `PREDICTION: Expected -10% to -22% wasted click spend and +15–25% CVR gain (±20% uncertainty).`,
        decisionRule: `Switch 100% traffic to Qualified Copy Variant if CVR beats control at >= 80 clicks and ${protectedStr} passes.`,
        evidenceCitations: [
          `${searchAd.adId}: CPC $${searchAd.metrics.cpc}, CVR ${searchAd.metrics.cvrPct}%, CTR ${searchAd.metrics.ctrPct}%`,
        ],
      });
      continue;
    }

    if (carouselAd && (camp.protectedMetricViolated || carouselAd.fatigueScore >= 60)) {
      const testBudget = Math.min(
        Math.max(700, Math.round(opt.result.totalBudget * 0.025)),
        Math.max(0, availableReserve)
      );
      experiments.push({
        experimentId: `EXP-${camp.campaignId}-CAROUSEL`,
        clientId: perf.clientId,
        campaignId: camp.campaignId,
        campaignName: camp.campaignName,
        channel: camp.channel,
        triggerReason: `Carousel asset ${carouselAd.adId} exhibits ${carouselAd.fatigueScore}/100 fatigue and ${carouselAd.metrics.roas.toFixed(2)}x ROAS.`,
        hypothesis: `Re-sequencing ${carouselAd.adId} so Card 1 leads with top-converting social proof rather than generic brand intro will raise click-to-conversion efficiency.`,
        controlGroup: `Control (${carouselAd.adId}): Current card order (${carouselAd.visualTone}, Fatigue ${carouselAd.fatigueScore}/100)`,
        variantGroup: `Variant (${carouselAd.adId}-SEQ): Dynamic card-1 proof statistic + benefit-per-card micro-captions`,
        creativeTargetAdId: carouselAd.adId,
        creativeTargetName: carouselAd.adName,
        proposedChangeType: 'CAROUSEL_SEQUENCE',
        variantSpecs: [
          `Specific change: Reorder Carousel Card 1–3 and shorten card headlines to <= 5 words`,
          `Same landing URL & targeting pool`,
        ],
        recommendedTestBudget: testBudget,
        requiredMinImpressions: 2400,
        requiredMinClicks: 50,
        expectedDurationDays: 10,
        stoppingConditions: `Terminate early if CTR falls >15% below control after 1,200 impressions.`,
        primarySuccessMetric: `Carousel ${primaryStr} and CTR >= ${(carouselAd.metrics.ctrPct * 1.15).toFixed(2)}%`,
        protectedSecondaryMetric: protectedStr,
        successMetric: `${primaryStr} lift >= 15% with ${protectedStr}`,
        expectedOutcomePrediction: `PREDICTION: Estimated +0.3–0.6% CTR lift and +10–18% ROAS recovery (±25% uncertainty).`,
        decisionRule: `Promote re-sequenced Carousel only if both CTR and ${primaryStr} beat control at >= 50 clicks while respecting ${protectedStr}.`,
        evidenceCitations: [
          `${carouselAd.adId}: fatigue ${carouselAd.fatigueScore}/100, ROAS ${carouselAd.metrics.roas}x`,
        ],
      });
      continue;
    }

    if (fatiguedAd || camp.protectedMetricViolated) {
      const target = fatiguedAd || topAd;
      const isCtrCvrMismatch = camp.metrics.ctrPct >= 1.4 && camp.metrics.cvrPct < 2.2;
      const testBudget = Math.min(
        Math.max(750, Math.round(opt.result.totalBudget * 0.03)),
        Math.max(0, availableReserve)
      );
      experiments.push({
        experimentId: `EXP-${camp.campaignId}-${isCtrCvrMismatch ? 'LANDING' : 'REFRESH'}`,
        clientId: perf.clientId,
        campaignId: camp.campaignId,
        campaignName: camp.campaignName,
        channel: camp.channel,
        triggerReason: isCtrCvrMismatch
          ? `Click-to-conversion mismatch on ${camp.campaignId}: CTR is ${camp.metrics.ctrPct.toFixed(2)}% but CVR is only ${camp.metrics.cvrPct.toFixed(2)}%, causing ${camp.protectedMetricDetail}.`
          : `Creative wear-out on ${target?.adId ?? camp.campaignId} (Fatigue ${target?.fatigueScore ?? 'n/a'}/100, ${camp.protectedMetricDetail}).`,
        hypothesis: isCtrCvrMismatch
          ? `Aligning "${target?.headline ?? camp.campaignName}" promise with a focused post-click offer section will raise CVR above 2.5% and cure ${camp.protectedMetricDetail}.`
          : `Refreshing static creative "${target?.adName ?? camp.campaignName}" visual framing and outcome headline will drop fatigue below 45 and restore ${protectedStr}.`,
        controlGroup: `Control (${target?.adId ?? camp.campaignId}): "${target?.headline ?? camp.campaignName}" · ${target?.visualTone ?? 'Existing visual'}`,
        variantGroup: isCtrCvrMismatch
          ? `Variant B: Message-matched landing hero + transparent offer block paired with existing ad creative`
          : `Variant B: High-contrast product proof visual + outcome-led headline "${opt.result.clientName}: Verified ${opt.result.primaryObjective} Benchmark"`,
        creativeTargetAdId: target ? target.adId : null,
        creativeTargetName: target ? target.adName : null,
        proposedChangeType: isCtrCvrMismatch ? 'LANDING_OR_OFFER_MISMATCH' : 'VISUAL_REFRESH',
        variantSpecs: [
          isCtrCvrMismatch
            ? `Specific change: Post-click landing headline & offer clarity (ad creative held constant)`
            : `Specific change: Static image visual contrast + primary headline replacement`,
          `50/50 split test on ${camp.channel}`,
        ],
        recommendedTestBudget: testBudget,
        requiredMinImpressions: 2500,
        requiredMinClicks: 55,
        expectedDurationDays: 10,
        stoppingConditions: `Halt test if ${protectedStr} remains violated past 55 clicks or CPA worsens >15% vs control.`,
        primarySuccessMetric: `${primaryStr} improvement >= 15% and CVR >= 2.5%`,
        protectedSecondaryMetric: protectedStr,
        successMetric: `Strict compliance with ${protectedStr} and fatigue score < 45`,
        expectedOutcomePrediction: `PREDICTION: Estimated +15–25% ${primaryStr} improvement if conversion friction resolves (±25% uncertainty).`,
        decisionRule: `Unlock campaign for main budget scaling only if Variant B achieves >= 55 clicks and passes ${protectedStr}.`,
        evidenceCitations: [
          `${camp.campaignId}: ${camp.protectedMetricDetail}, CTR ${camp.metrics.ctrPct}%, CVR ${camp.metrics.cvrPct}%`,
          ...(target ? [`${target.adId}: fatigue ${target.fatigueScore}/100`] : []),
        ],
      });
    }
  }

  return {
    ok: true,
    clientId: perf.clientId,
    experiments,
  };
}

// ============================================================================
// TOOL 7: validate_constraints()
// ============================================================================
export function validate_constraints(
  dataset: CampaignDataset,
  args: {
    clientId: string;
    proposedAllocations: Array<{ campaignId: string; recommendedBudget: number }>;
  }
): ConstraintValidationResult {
  const briefRes = get_client_brief(dataset, { clientId: args.clientId });
  const perf = get_campaign_performance(dataset, { clientId: args.clientId, includeAds: false });

  if (!briefRes.ok || !briefRes.brief || !perf.ok) {
    return {
      clientId: args.clientId,
      valid: false,
      totalBudget: 0,
      totalAllocated: 0,
      unallocatedBudget: 0,
      violationCount: 1,
      checks: [
        {
          checkId: 'CHK-CLIENT',
          ruleName: 'Client Existence',
          passed: false,
          expected: 'Valid client brief',
          actual: briefRes.error || 'Client not found',
          severity: 'CRITICAL',
        },
      ],
    };
  }

  const client = briefRes.brief;
  const campMap = new Map(perf.campaigns.map((c) => [c.campaignId, c]));
  const totalAllocated = round2(
    args.proposedAllocations.reduce(
      (s, a) => s + (Number.isFinite(a.recommendedBudget) ? a.recommendedBudget : 0),
      0
    )
  );
  const unallocatedBudget = round2(client.totalBudget - totalAllocated);

  const checks: ValidationCheckItem[] = [];

  const hasNegative = args.proposedAllocations.some((a) => a.recommendedBudget < 0);
  checks.push({
    checkId: 'CHK-BUDGET-CAP',
    ruleName: 'Fixed Budget Ceiling (Never Exceed Budget)',
    passed: !hasNegative && totalAllocated <= client.totalBudget + 0.01,
    expected: `<= $${client.totalBudget.toLocaleString()} (and all >= $0)`,
    actual: `$${totalAllocated.toLocaleString()} allocated ($${unallocatedBudget.toLocaleString()} unallocated)`,
    severity: 'CRITICAL',
  });

  const violatorsFunded = args.proposedAllocations.filter((a) => {
    if (a.recommendedBudget <= 0) return false;
    const camp = campMap.get(a.campaignId);
    return camp ? camp.protectedMetricViolated : true;
  });

  checks.push({
    checkId: 'CHK-PROTECTED-METRIC',
    ruleName: `Protected Metric Enforcement (${client.protectedMetric})`,
    passed: violatorsFunded.length === 0,
    expected: `0 funded campaigns violating ${client.protectedMetric} (${client.protectedThreshold})`,
    actual:
      violatorsFunded.length === 0
        ? '0 violations among funded campaigns'
        : `Violators funded: ${violatorsFunded.map((v) => v.campaignId).join(', ')}`,
    severity: 'CRITICAL',
  });

  const globalMaxCap = Math.floor(client.totalBudget * client.maxCampaignSharePct);
  const boundFailures = args.proposedAllocations.filter((a) => {
    if (a.recommendedBudget <= 0) return false;
    const camp = campMap.get(a.campaignId);
    if (!camp) return true;
    const upper = Math.min(camp.maxSpend, globalMaxCap);
    const lower = Math.min(camp.minSpend, upper);
    return a.recommendedBudget > upper + 0.01 || a.recommendedBudget < lower - 0.01;
  });

  checks.push({
    checkId: 'CHK-CAMPAIGN-BOUNDS',
    ruleName: `Campaign Min/Max & Share Cap (${Math.round(client.maxCampaignSharePct * 100)}%)`,
    passed: boundFailures.length === 0,
    expected: `All funded campaigns within [minSpend, min(maxSpend, $${globalMaxCap.toLocaleString()})]`,
    actual:
      boundFailures.length === 0
        ? 'All funded campaigns within spending bounds'
        : `Out of bounds: ${boundFailures.map((b) => `${b.campaignId} ($${b.recommendedBudget})`).join(', ')}`,
    severity: 'CRITICAL',
  });

  const insufficientFunded = args.proposedAllocations.filter((a) => {
    if (a.recommendedBudget <= 0) return false;
    const camp = campMap.get(a.campaignId);
    return camp ? camp.evidenceConfidence === 'INSUFFICIENT' : false;
  });

  checks.push({
    checkId: 'CHK-EVIDENCE-SUFFICIENCY',
    ruleName: 'Evidence Sufficiency Gate (No Blind Scaling)',
    passed: insufficientFunded.length === 0,
    expected: '0 INSUFFICIENT-evidence campaigns scaled with main budget',
    actual:
      insufficientFunded.length === 0
        ? 'Unsupported spend properly left unallocated'
        : `Insufficient campaigns funded: ${insufficientFunded.map((i) => i.campaignId).join(', ')}`,
    severity: 'CRITICAL',
  });

  checks.push({
    checkId: 'CHK-CONSERVATION',
    ruleName: 'Budget Conservation Identity',
    passed: Math.abs(totalAllocated + unallocatedBudget - client.totalBudget) < 0.02,
    expected: `$${client.totalBudget.toLocaleString()}`,
    actual: `$${round2(totalAllocated + unallocatedBudget).toLocaleString()}`,
    severity: 'WARNING',
  });

  const violationCount = checks.filter((c) => !c.passed).length;
  return {
    clientId: client.clientId,
    valid: violationCount === 0,
    totalBudget: client.totalBudget,
    totalAllocated,
    unallocatedBudget,
    violationCount,
    checks,
  };
}

// ============================================================================
// TOOL 8: evaluate_decision()
// ============================================================================
export function evaluate_decision(
  dataset: CampaignDataset,
  args: {
    clientId: string;
    proposedAllocations?: Array<{ campaignId: string; recommendedBudget: number }>;
    citedClaims?: Array<{ campaignId?: string; metric: string; claimedValue: number }>;
    recommendationText?: string;
  }
): DecisionEvaluationResult {
  const perf = get_campaign_performance(dataset, { clientId: args.clientId, includeAds: true });
  const opt = optimize_budget(dataset, { clientId: args.clientId });

  if (!perf.ok || !opt.ok || !opt.result) {
    return {
      clientId: args.clientId,
      verdict: 'FAIL',
      groundedScorePct: 0,
      checksPassed: 0,
      checksTotal: 1,
      constraintValidation: {
        clientId: args.clientId,
        valid: false,
        totalBudget: 0,
        totalAllocated: 0,
        unallocatedBudget: 0,
        violationCount: 1,
        checks: [],
      },
      numericalAudit: [],
      unsupportedClaims: [perf.error || opt.error || 'Client not found'],
      missingEvidenceGaps: [],
      summary: 'Evaluation failed because target client data could not be retrieved.',
    };
  }

  const allocationsToCheck =
    args.proposedAllocations && args.proposedAllocations.length > 0
      ? args.proposedAllocations
      : opt.result.allocations.map((a) => ({
          campaignId: a.campaignId,
          recommendedBudget: a.recommendedBudget,
        }));

  const constraintValidation = validate_constraints(dataset, {
    clientId: args.clientId,
    proposedAllocations: allocationsToCheck,
  });

  const numericalAudit: DecisionEvaluationResult['numericalAudit'] = [];
  const unsupportedClaims: string[] = [];

  const campMap = new Map(perf.campaigns.map((c) => [c.campaignId, c]));
  if (args.citedClaims && args.citedClaims.length > 0) {
    for (const claim of args.citedClaims) {
      if (claim.campaignId) {
        const camp = campMap.get(claim.campaignId);
        if (!camp) {
          unsupportedClaims.push(`Claim references nonexistent campaign ${claim.campaignId}.`);
          numericalAudit.push({
            claim: `${claim.campaignId} ${claim.metric}=${claim.claimedValue}`,
            verified: false,
            detail: 'Campaign ID not found in retrieved records.',
          });
          continue;
        }
        const metricKey = claim.metric.toLowerCase();
        let actual: number | null = null;
        if (metricKey === 'roas') actual = camp.metrics.roas;
        else if (metricKey === 'cpa') actual = camp.metrics.cpa;
        else if (metricKey === 'ctr' || metricKey === 'ctr_pct') actual = camp.metrics.ctrPct;
        else if (metricKey === 'cpm') actual = camp.metrics.cpm;
        else if (metricKey === 'spend') actual = camp.spend;
        else if (metricKey === 'conversions') actual = camp.conversions;
        else if (metricKey === 'revenue') actual = camp.revenue;

        if (actual === null) {
          unsupportedClaims.push(
            `Claimed ${claim.metric}=${claim.claimedValue} on ${claim.campaignId}, but actual metric is undefined.`
          );
          numericalAudit.push({
            claim: `${claim.campaignId} ${claim.metric}=${claim.claimedValue}`,
            verified: false,
            detail: 'Metric undefined in retrieved records (e.g., 0 conversions).',
          });
        } else {
          const tolerance = Math.max(0.05, Math.abs(actual) * 0.02);
          const verified = Math.abs(actual - claim.claimedValue) <= tolerance;
          if (!verified) {
            unsupportedClaims.push(
              `Numerical mismatch on ${claim.campaignId} ${claim.metric}: claimed ${claim.claimedValue}, ground truth is ${actual}.`
            );
          }
          numericalAudit.push({
            claim: `${claim.campaignId} ${claim.metric}=${claim.claimedValue}`,
            verified,
            detail: verified ? `Matches ground truth (${actual})` : `Mismatch — actual is ${actual}`,
          });
        }
      }
    }
  }

  if (args.recommendationText) {
    const lower = args.recommendationText.toLowerCase();
    for (const camp of perf.campaigns) {
      if (camp.evidenceConfidence === 'INSUFFICIENT') {
        const idLower = camp.campaignId.toLowerCase();
        if (
          lower.includes(idLower) &&
          (lower.includes(`scale ${idLower}`) || lower.includes(`proven winner ${idLower}`))
        ) {
          unsupportedClaims.push(
            `Text recommends scaling or calls ${camp.campaignId} proven, despite INSUFFICIENT evidence (${camp.impressions} impressions).`
          );
        }
      }
    }
  }

  for (const chk of constraintValidation.checks) {
    if (!chk.passed) {
      unsupportedClaims.push(`${chk.ruleName}: ${chk.actual}`);
    }
  }

  const totalChecks = constraintValidation.checks.length + numericalAudit.length;
  const passedChecks =
    constraintValidation.checks.filter((c) => c.passed).length +
    numericalAudit.filter((a) => a.verified).length;
  const groundedScorePct = totalChecks > 0 ? round2((passedChecks / totalChecks) * 100) : 100;

  const verdict: DecisionEvaluationResult['verdict'] =
    !constraintValidation.valid || unsupportedClaims.length > 0
      ? 'FAIL'
      : perf.missingEvidence.length > 0 && opt.result.unallocatedBudget === 0
        ? 'WARN'
        : 'PASS';

  return {
    clientId: perf.clientId,
    verdict,
    groundedScorePct,
    checksPassed: passedChecks,
    checksTotal: totalChecks,
    constraintValidation,
    numericalAudit,
    unsupportedClaims,
    missingEvidenceGaps: perf.missingEvidence,
    summary:
      verdict === 'PASS'
        ? `Decision verified (${passedChecks}/${totalChecks} checks passed). All budget limits, protected metrics, and evidence confidence gates satisfied.`
        : `Decision flagged ${verdict} with ${unsupportedClaims.length} violation(s)/discrepancy(ies).`,
  };
}

// ============================================================================
// 11-STEP ANALYTICAL AGENT BRIEF GENERATOR (Interprets, never just echoes)
// ============================================================================
export function generateStructuredAgentDecisionBrief(
  dataset: CampaignDataset,
  clientId: string
): {
  ok: boolean;
  error?: string;
  markdownBrief: string;
  stepsCompleted: Array<{ step: number; title: string; tool: string; outcome: string }>;
} {
  const briefRes = get_client_brief(dataset, { clientId });
  const perf = get_campaign_performance(dataset, { clientId, includeAds: true });
  const adRes = inspect_ad_creative(dataset, { clientId });
  const cmp = compare_campaigns(dataset, { clientId });
  const opt = optimize_budget(dataset, { clientId });
  const exp = recommend_experiment(dataset, { clientId });

  if (!briefRes.ok || !briefRes.brief || !perf.ok || !cmp.ok || !opt.ok || !opt.result) {
    return {
      ok: false,
      error: briefRes.error || perf.error || opt.error || 'Unable to generate decision brief.',
      markdownBrief: '',
      stepsCompleted: [],
    };
  }

  const client = briefRes.brief;
  const optRes = opt.result;
  const val = validate_constraints(dataset, {
    clientId,
    proposedAllocations: optRes.allocations.map((a) => ({
      campaignId: a.campaignId,
      recommendedBudget: a.recommendedBudget,
    })),
  });
  const audit = evaluate_decision(dataset, {
    clientId,
    proposedAllocations: optRes.allocations.map((a) => ({
      campaignId: a.campaignId,
      recommendedBudget: a.recommendedBudget,
    })),
  });

  const top3 = cmp.rankedCampaigns.slice(0, 3);
  const top3Drivers = top3.map((r) => {
    const camp = perf.campaigns.find((c) => c.campaignId === r.campaignId)!;
    const campAds = (perf.ads ?? []).filter((a) => a.campaignId === camp.campaignId);
    const bestAd = [...campAds].sort((a, b) => b.metrics.roas - a.metrics.roas)[0];
    const allocRow = optRes.allocations.find((a) => a.campaignId === camp.campaignId)!;
    const whyReason =
      camp.protectedMetricViolated
        ? `Ranked #${r.rank} by raw score, but BLOCKED (${allocRow.action}) because ${camp.protectedMetricDetail}.`
        : camp.evidenceConfidence === 'INSUFFICIENT'
          ? `Held unfunded ($0 scaling) due to sparse sample (${camp.impressions} impressions, ${camp.clicks} clicks).`
          : `Generates ${camp.metrics.cvrPct}% CVR at $${camp.metrics.cpm.toFixed(2)} CPM with ${camp.evidenceConfidence} confidence (${camp.conversions} conversions) and passes ${client.protectedMetric}. ${
              bestAd ? `Anchored by ${bestAd.adId} (${bestAd.format}, ${bestAd.metrics.roas}x ROAS, fatigue ${bestAd.fatigueScore}/100).` : ''
            }`;
    return `- #${r.rank} ${camp.campaignName} (${camp.campaignId} · ${camp.channel}): ${r.primaryMetricValue} -> Action: ${allocRow.action} ($${allocRow.historicalSpend.toLocaleString()} -> $${allocRow.recommendedBudget.toLocaleString()}). ${whyReason}`;
  });

  const actionLines = optRes.allocations.map(
    (a) =>
      `- ${a.campaignName} [${a.action}]: $${a.historicalSpend.toLocaleString()} -> $${a.recommendedBudget.toLocaleString()} (${a.deltaAmount >= 0 ? '+' : ''}$${a.deltaAmount.toLocaleString()}). Why: ${a.rationale}`
  );

  const flipEvidence =
    optRes.unlockEvidenceNeeded.length > 0
      ? optRes.unlockEvidenceNeeded.map((e) => `- ${e}`).join('\n')
      : '- All active campaigns meet baseline evidence; reserve reflects conservative safety margin.';

  const markdownBrief = [
    `EXECUTIVE DECISION BRIEF — ${client.clientName} (${client.clientId} · ${dataset.dataSource})`,
    '',
    `1. STRATEGIC INTERPRETATION & WHY TOP CAMPAIGNS WIN`,
    `Client objective is ${client.primaryObjective} (target ${client.primaryTarget}) while strictly protecting ${client.protectedMetric} (${client.protectedThreshold}) within a fixed $${client.totalBudget.toLocaleString()} budget.`,
    ...top3Drivers,
    '',
    `2. BUDGET ALLOCATION DECISIONS & MATH`,
    `Deployed $${optRes.allocatedBudget.toLocaleString()} (${round2(100 - optRes.unallocatedPct)}%) across ${optRes.allocations.filter((a) => a.recommendedBudget > 0).length} compliant campaign(s); held $${optRes.unallocatedBudget.toLocaleString()} (${optRes.unallocatedPct}%) in unallocated safety reserve.`,
    ...actionLines,
    '',
    `3. UNCERTAINTY, EVIDENCE GAPS & WHAT WOULD CHANGE THIS DECISION`,
    `Missing Evidence: ${perf.missingEvidence.length > 0 ? perf.missingEvidence.join(' | ') : 'None detected.'}`,
    `Evidence Required to Unlock $${optRes.unallocatedBudget.toLocaleString()} Reserve:`,
    flipEvidence,
    '',
    `4. CREATIVE SIGNALS & QUEUED EXPERIMENTS (${exp.experiments.length})`,
    `Creative Mix: ${adRes.summary.winners} Winner(s), ${adRes.summary.promising} Promising, ${adRes.summary.fatigued} Fatigued, ${adRes.summary.underperforming} Underperforming, ${adRes.summary.needsEvidence} Needs Evidence.`,
    ...exp.experiments.map(
      (e) =>
        `- ${e.experimentId} (${e.campaignName}): ${e.hypothesis} [Budget: $${e.recommendedTestBudget.toLocaleString()} from reserve | Decision Rule: ${e.decisionRule}]`
    ),
    '',
    `5. CONSTRAINT VALIDATION & AUDIT VERDICT`,
    `Validation: ${val.valid ? 'PASSED' : 'FAILED'} (${val.checks.filter((c) => c.passed).length}/${val.checks.length} rules). Audit Verdict: ${audit.verdict} (${audit.groundedScorePct}% grounded).`,
  ].join('\n');

  const stepsCompleted = [
    { step: 1, title: 'Identify Client', tool: 'get_client_brief', outcome: `${client.clientId} · ${client.clientName}` },
    { step: 2, title: 'Retrieve Budget & Guardrails', tool: 'get_client_brief', outcome: `$${client.totalBudget.toLocaleString()} · Protect ${client.protectedMetric}` },
    { step: 3, title: 'Retrieve Campaign Data', tool: 'get_campaign_performance', outcome: `${perf.campaigns.length} campaigns · Blended ${perf.portfolioTotals?.blendedRoas}x ROAS` },
    { step: 4, title: 'Analyze Economics & Creative', tool: 'inspect_ad_creative', outcome: `${adRes.summary.totalCreatives} ads (${adRes.summary.winners} winners, ${adRes.summary.fatigued} fatigued)` },
    { step: 5, title: 'Evaluate Statistical Confidence', tool: 'get_campaign_performance', outcome: `${perf.campaigns.filter((c) => c.evidenceConfidence === 'INSUFFICIENT').length} insufficient-sample campaign(s) flagged` },
    { step: 6, title: 'Compare & Rank Opportunities', tool: 'compare_campaigns', outcome: `Top: ${cmp.topPerformerId ?? 'None'} · Violators: ${cmp.protectedViolators.length}` },
    { step: 7, title: 'Optimize Constrained Budget', tool: 'optimize_budget', outcome: `$${optRes.allocatedBudget.toLocaleString()} allocated · $${optRes.unallocatedBudget.toLocaleString()} reserve` },
    { step: 8, title: 'Recommend Unique Experiments', tool: 'recommend_experiment', outcome: `${exp.experiments.length} tailored A/B test(s)` },
    { step: 9, title: 'Validate All Constraints', tool: 'validate_constraints', outcome: val.valid ? 'All 5 checks passed' : `${val.violationCount} violation(s)` },
    { step: 10, title: 'Generate Explainable Audit', tool: 'evaluate_decision', outcome: `${audit.verdict} (${audit.groundedScorePct}% grounded)` },
    { step: 11, title: 'Present Final Recommendation', tool: 'agent_synthesis', outcome: 'Evidence-grounded decision ready' },
  ];

  return { ok: true, markdownBrief, stepsCompleted };
}
