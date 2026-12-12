import type {
  AdChannel,
  AdCreativeRecord,
  CampaignDataset,
  CampaignRecord,
  CampaignStatus,
  ClientBrief,
  CreativeFormat,
  PrimaryObjective,
  ProtectedMetric,
} from './types.ts';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

const CLIENT_TEMPLATES: Array<{
  name: string;
  industry: string;
  objective: PrimaryObjective;
  protectedMetric: ProtectedMetric;
}> = [
  { name: 'Northstar Outdoor Gear', industry: 'E-Commerce Retail', objective: 'ROAS', protectedMetric: 'MAX_CPA' },
  { name: 'Veloce Mobility', industry: 'Electric Micro-Mobility', objective: 'CPA', protectedMetric: 'MIN_ROAS' },
  { name: 'Kestrel Cloud Security', industry: 'B2B Enterprise SaaS', objective: 'CONVERSIONS', protectedMetric: 'MAX_CPA' },
  { name: 'Solstice Botanicals', industry: 'DTC Skincare', objective: 'ROAS', protectedMetric: 'MAX_FREQUENCY' },
  { name: 'Harborline Financial', industry: 'Consumer FinTech', objective: 'CPA', protectedMetric: 'MIN_CTR' },
  { name: 'Meridian Diagnostics', industry: 'HealthTech', objective: 'CONVERSIONS', protectedMetric: 'MAX_CPA' },
  { name: 'Alder Home Acoustics', industry: 'Consumer Electronics', objective: 'REVENUE', protectedMetric: 'MIN_ROAS' },
  { name: 'Bramble Specialty Coffee', industry: 'Subscription F&B', objective: 'ROAS', protectedMetric: 'MAX_CPA' },
  { name: 'Cobalt Freight Systems', industry: 'B2B Logistics', objective: 'CPA', protectedMetric: 'MIN_CTR' },
  { name: 'Lumen Solar Storage', industry: 'Clean Energy', objective: 'CONVERSIONS', protectedMetric: 'MAX_CPA' },
  { name: 'Trellis Payroll Ops', industry: 'SMB SaaS', objective: 'CPA', protectedMetric: 'MIN_ROAS' },
  { name: 'Cairn Alpine Apparel', industry: 'Performance Apparel', objective: 'ROAS', protectedMetric: 'MAX_FREQUENCY' },
  { name: 'Veridian Pet Nutrition', industry: 'DTC Pet Care', objective: 'REVENUE', protectedMetric: 'MAX_CPA' },
  { name: 'Strata Geospatial', industry: 'B2B Analytics', objective: 'CTR', protectedMetric: 'MAX_CPA' },
  { name: 'Oakhaven Sleep Studio', industry: 'Home Goods', objective: 'ROAS', protectedMetric: 'MAX_CPA' },
  { name: 'Quarry Stone Surfaces', industry: 'Architectural Materials', objective: 'CONVERSIONS', protectedMetric: 'MIN_ROAS' },
  { name: 'PulseFit Wearable', industry: 'Fitness Hardware', objective: 'ROAS', protectedMetric: 'MAX_FREQUENCY' },
  { name: 'Beacon Legal Workflow', industry: 'LegalTech SaaS', objective: 'CPA', protectedMetric: 'MIN_CTR' },
  { name: 'Cascadia Roasters', industry: 'Wholesale & DTC Coffee', objective: 'REVENUE', protectedMetric: 'MIN_ROAS' },
  { name: 'Helios Microgrids', industry: 'Commercial Energy', objective: 'CONVERSIONS', protectedMetric: 'MAX_CPA' },
  { name: 'Kinetix Ergonomics', industry: 'Office Furniture', objective: 'ROAS', protectedMetric: 'MAX_CPA' },
  { name: 'Mariner Marine Audio', industry: 'Specialty Electronics', objective: 'CPA', protectedMetric: 'MIN_ROAS' },
  { name: 'Atlas Cold Chain', industry: 'Industrial IoT', objective: 'CONVERSIONS', protectedMetric: 'MAX_CPA' },
  { name: 'Saffron Meal Kits', industry: 'Consumer Subscription', objective: 'CPA', protectedMetric: 'MAX_FREQUENCY' },
  { name: 'Ridgeway Cycling', industry: 'Sporting Goods', objective: 'ROAS', protectedMetric: 'MAX_CPA' },
  { name: 'Crestview Dental Labs', industry: 'B2B Medical Supply', objective: 'CONVERSIONS', protectedMetric: 'MIN_ROAS' },
  { name: 'Foundry DevTools', industry: 'Developer Platform', objective: 'CTR', protectedMetric: 'MAX_CPA' },
  { name: 'Juniper Linen Co.', industry: 'DTC Bedding', objective: 'ROAS', protectedMetric: 'MAX_FREQUENCY' },
  { name: 'SignalGrid Telemetry', industry: 'Cloud Observability', objective: 'CPA', protectedMetric: 'MIN_ROAS' },
  { name: 'Wayfarer Travel Packs', industry: 'Travel Gear', objective: 'REVENUE', protectedMetric: 'MAX_CPA' },
];

const CHANNELS: AdChannel[] = [
  'Meta Ads',
  'Google Search',
  'YouTube',
  'LinkedIn',
  'TikTok',
  'Programmatic Display',
];

const CAMPAIGN_ARCHETYPES = [
  { suffix: 'Core Prospecting', channelIdx: 0 },
  { suffix: 'High-Intent Search', channelIdx: 1 },
  { suffix: 'Video Storytelling', channelIdx: 2 },
  { suffix: 'Retargeting Conversion', channelIdx: 0 },
  { suffix: 'New Audience Pilot', channelIdx: 4 },
];

const HOOK_TYPES = [
  'Problem-Agitate Opening',
  'Quantified Proof Stat',
  'Founder Demo Walkthrough',
  'Side-by-Side Comparison',
  'Customer Outcome Quote',
];

const VISUAL_TONES = [
  'Studio minimalist lighting with crisp product macro',
  'High-contrast editorial lifestyle frame',
  'Split-screen before/after benchmark graphic',
  'Documentary handheld field demonstration',
];

export function generateDemoDataset(): CampaignDataset {
  const rand = mulberry32(20260401);
  const clients: ClientBrief[] = [];
  const campaigns: CampaignRecord[] = [];
  const creatives: AdCreativeRecord[] = [];

  for (let i = 0; i < CLIENT_TEMPLATES.length; i++) {
    const tpl = CLIENT_TEMPLATES[i];
    const clientId = `CL-${String(i + 1).padStart(3, '0')}`;
    const totalBudget = Math.round((35000 + rand() * 145000) / 1000) * 1000;
    const avgOrderValue = round2(95 + rand() * 240);

    let primaryTarget = 3.2;
    if (tpl.objective === 'ROAS') primaryTarget = round2(2.8 + rand() * 1.6);
    else if (tpl.objective === 'CPA') primaryTarget = round2(32 + rand() * 36);
    else if (tpl.objective === 'CTR') primaryTarget = round2(1.8 + rand() * 1.4);
    else if (tpl.objective === 'CONVERSIONS') primaryTarget = Math.round(totalBudget / (45 + rand() * 25));
    else if (tpl.objective === 'REVENUE') primaryTarget = Math.round(totalBudget * (3.1 + rand() * 1.4));

    let protectedThreshold = 55;
    if (tpl.protectedMetric === 'MAX_CPA') protectedThreshold = round2(44 + rand() * 34);
    else if (tpl.protectedMetric === 'MIN_ROAS') protectedThreshold = round2(2.1 + rand() * 0.9);
    else if (tpl.protectedMetric === 'MIN_CTR') protectedThreshold = round2(0.95 + rand() * 0.55);
    else if (tpl.protectedMetric === 'MAX_FREQUENCY') protectedThreshold = round2(3.2 + rand() * 1.1);

    const minCampaignSpend = Math.round(totalBudget * 0.05);
    const maxCampaignSharePct = i % 3 === 0 ? 0.4 : 0.45;

    const missingInfoFlags: string[] = [];
    if (i % 2 === 0) {
      missingInfoFlags.push('New audience pilot lacks 7-day post-view attribution window');
    }
    if (i % 4 === 1) {
      missingInfoFlags.push('Offline CRM lead-to-close match rate unverified on Display');
    }

    const requirements = [
      `Do not exceed total fixed budget of $${totalBudget.toLocaleString()}`,
      `Leave unsupported spend unallocated rather than forcing low-confidence scaling`,
      `Minimum 1,000 impressions and 30 clicks required before scaling any campaign`,
      `Cap single-campaign allocation at ${Math.round(maxCampaignSharePct * 100)}% of total budget`,
    ];

    clients.push({
      clientId,
      clientName: tpl.name,
      industry: tpl.industry,
      dataSource: 'DEMO DATA',
      totalBudget,
      primaryObjective: tpl.objective,
      primaryTarget,
      protectedMetric: tpl.protectedMetric,
      protectedThreshold,
      minCampaignSpend,
      maxCampaignSharePct,
      requirements,
      missingInfoFlags,
    });

    const numCampaigns = 4 + (i % 2); // 4 or 5 campaigns per client
    for (let c = 0; c < numCampaigns; c++) {
      const arch = CAMPAIGN_ARCHETYPES[c];
      const campaignId = `${clientId}-CMP-${c + 1}`;
      const channel: AdChannel =
        i % 5 === 2 && c === 0
          ? 'LinkedIn'
          : i % 3 === 1 && c === 3
            ? 'Programmatic Display'
            : CHANNELS[(arch.channelIdx + (i % 2)) % CHANNELS.length];

      // Intentionally create distinct realistic archetypes per client:
      // c=0: Strong winner with high confidence
      // c=1: Strong search/conversion performer (or constrained by maxSpend)
      // c=2: Protected-metric violator or fatigued creative
      // c=3: Underperformer / inefficient spend
      // c=4 (or c=3 when 4 campaigns for odd clients): Sparse/Insufficient evidence!
      const isSparseEvidence = c === 4 || (numCampaigns === 4 && c === 3 && i % 2 === 0);
      const isProtectedViolator = c === 2 && !isSparseEvidence;
      const isStrongWinner = c === 0 || c === 1;

      let status: CampaignStatus = 'Active';
      if (isSparseEvidence) status = 'Insufficient Data';
      else if (c === 3 && !isSparseEvidence && rand() > 0.6) status = 'Testing';

      const spendShare = isSparseEvidence
        ? 0.03 + rand() * 0.02
        : isStrongWinner
          ? 0.24 + rand() * 0.1
          : 0.14 + rand() * 0.08;
      const spend = Math.round(totalBudget * spendShare * 0.65);

      const cpm = channel === 'LinkedIn' ? 38 : channel === 'Google Search' ? 28 : 14 + rand() * 8;
      const impressions = isSparseEvidence
        ? Math.round(280 + rand() * 520) // < 1000 impressions -> INSUFFICIENT
        : Math.round((spend / cpm) * 1000);

      let ctrFactor = isStrongWinner ? 0.024 + rand() * 0.016 : 0.011 + rand() * 0.008;
      if (isProtectedViolator && tpl.protectedMetric === 'MIN_CTR') {
        ctrFactor = 0.0055 + rand() * 0.002; // Explicitly below MIN_CTR threshold
      }
      const clicks = isSparseEvidence
        ? Math.max(4, Math.round(impressions * 0.015))
        : Math.max(35, Math.round(impressions * ctrFactor));

      let cvr = isStrongWinner ? 0.065 + rand() * 0.035 : 0.024 + rand() * 0.018;
      if (isProtectedViolator && (tpl.protectedMetric === 'MAX_CPA' || tpl.protectedMetric === 'MIN_ROAS')) {
        cvr = 0.009 + rand() * 0.004; // Forces high CPA and low ROAS
      }

      let conversions = isSparseEvidence
        ? Math.round(rand() * 2)
        : Math.max(2, Math.round(clicks * cvr));

      if (isProtectedViolator && tpl.protectedMetric === 'MAX_CPA') {
        // Ensure CPA clearly exceeds protectedThreshold
        const maxAllowedConvs = Math.max(1, Math.floor(spend / (protectedThreshold * 1.28)));
        conversions = Math.min(conversions, maxAllowedConvs);
      }

      let revenue = round2(conversions * avgOrderValue * (isStrongWinner ? 1.15 : 0.85));
      if (isProtectedViolator && tpl.protectedMetric === 'MIN_ROAS') {
        revenue = round2(spend * Math.max(0.8, protectedThreshold * 0.65));
      }

      const frequency = isProtectedViolator && tpl.protectedMetric === 'MAX_FREQUENCY'
        ? round2(protectedThreshold + 0.9 + rand() * 0.8)
        : isSparseEvidence
          ? 1.1
          : round2(1.6 + rand() * 1.3);

      const daysActive = isSparseEvidence ? 3 : Math.round(14 + rand() * 26);
      const dataCompletenessPct = isSparseEvidence ? 55 : isProtectedViolator ? 92 : 100;
      const missingFields = isSparseEvidence
        ? ['Insufficient impression sample (<1,000)', '7-day attribution window incomplete']
        : [];

      const minSpend = Math.round(totalBudget * 0.05);
      // For c=0, intentionally keep maxSpend realistic so excess budget cannot just dump 100% into 1 campaign
      const maxSpend = Math.round(totalBudget * (c === 0 ? 0.36 : 0.42));

      campaigns.push({
        campaignId,
        clientId,
        campaignName: `${tpl.name.split(' ')[0]} · ${arch.suffix}`,
        channel,
        status,
        spend,
        impressions,
        clicks,
        conversions,
        revenue,
        frequency,
        daysActive,
        dailyCap: Math.round(maxSpend / 30),
        minSpend,
        maxSpend,
        dataCompletenessPct,
        missingFields,
      });

      // Generate 2-3 creatives per campaign
      const numAds = c <= 1 ? 3 : 2;
      const formatPool: CreativeFormat[] =
        channel === 'Google Search'
          ? ['Search Text', 'Search Text', 'Search Text']
          : channel === 'YouTube' || channel === 'TikTok'
            ? ['Video', 'Video', 'Static Image']
            : ['Static Image', 'Video', 'Carousel'];

      let remainingAdSpend = spend;
      let remainingImpr = impressions;
      let remainingClicks = clicks;
      let remainingConvs = conversions;
      let remainingRev = revenue;

      for (let a = 0; a < numAds; a++) {
        const isLast = a === numAds - 1;
        const share = isLast ? 1 : a === 0 ? 0.52 : 0.28;
        const adSpend = isLast ? remainingAdSpend : Math.round(remainingAdSpend * share);
        const adImpr = isLast ? remainingImpr : Math.round(remainingImpr * share);
        const adClicks = isLast ? remainingClicks : Math.round(remainingClicks * share);
        const adConvs = isLast ? remainingConvs : Math.round(remainingConvs * share);
        const adRev = isLast ? round2(remainingRev) : round2(remainingRev * share);

        remainingAdSpend = Math.max(0, remainingAdSpend - adSpend);
        remainingImpr = Math.max(0, remainingImpr - adImpr);
        remainingClicks = Math.max(0, remainingClicks - adClicks);
        remainingConvs = Math.max(0, remainingConvs - adConvs);
        remainingRev = Math.max(0, remainingRev - adRev);

        const format = formatPool[a % formatPool.length];
        const version = `v${a + 1}`;
        const hookType = HOOK_TYPES[(i + c + a) % HOOK_TYPES.length];
        const visualTone = VISUAL_TONES[(i + a) % VISUAL_TONES.length];
        const fatigueScore = isProtectedViolator
          ? Math.round(74 + rand() * 20)
          : a === 0 && !isSparseEvidence
            ? Math.round(22 + rand() * 25)
            : Math.round(45 + rand() * 35);

        const isVideo = format === 'Video';
        const thumbstopRatePct = isVideo ? round2(isStrongWinner && a === 0 ? 34 + rand() * 12 : 16 + rand() * 11) : null;
        const holdRatePct = isVideo ? round2(isStrongWinner && a === 0 ? 21 + rand() * 9 : 8 + rand() * 7) : null;

        creatives.push({
          adId: `${campaignId}-AD-${a + 1}`,
          campaignId,
          clientId,
          adName: `${arch.suffix.split(' ')[0]} ${format} ${version.toUpperCase()}`,
          format,
          version,
          headline:
            a === 0
              ? `${tpl.name}: Proven ${tpl.industry} Results Without Waste`
              : a === 1
                ? `Cut Acquisition Friction With ${tpl.name}`
                : `Compare ${tpl.name} Against Legacy Alternatives`,
          primaryCopy:
            a === 0
              ? `Direct value proposition highlighting verified customer outcomes for ${tpl.industry} teams, paired with clear pricing transparency.`
              : a === 1
                ? `Short-form benefit breakdown focused on speed to value and measurable ROI in the first 14 days.`
                : `Social-proof lead copy featuring side-by-side benchmark results and risk-free onboarding.`,
          ctaText: tpl.industry.includes('SaaS') || tpl.industry.includes('B2B') ? 'Book Demo' : 'Shop Now',
          imageDescription:
            format === 'Search Text'
              ? 'Text-only search unit with sitelink extensions and callout assets.'
              : `${visualTone} showcasing ${tpl.name} primary offering.`,
          videoDescription: isVideo
            ? `15s vertical/landscape cut opening with ${hookType.toLowerCase()} in first 2.5s, transitioning to product proof and CTA end-card.`
            : 'Static or carousel unit (no video asset attached).',
          durationSec: isVideo ? (a === 0 ? 15 : 30) : 0,
          hookType,
          visualTone,
          spend: adSpend,
          impressions: adImpr,
          clicks: adClicks,
          conversions: adConvs,
          revenue: adRev,
          thumbstopRatePct,
          holdRatePct,
          fatigueScore,
        });
      }
    }
  }

  return {
    dataSource: 'DEMO DATA',
    datasetLabel: 'DEMO DATA · 30 Synthetic Agency Clients',
    loadedAt: new Date().toISOString(),
    clients,
    campaigns,
    creatives,
    notes: [
      'DEMO DATA: Synthetic 30-client agency portfolio generated deterministically for capability testing.',
      'Not actual HackerRank challenge data. Upload real CSV files in Client Management to replace DEMO DATA.',
    ],
  };
}
