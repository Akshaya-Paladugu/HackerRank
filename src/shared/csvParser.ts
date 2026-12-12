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

export interface CsvValidationIssue {
  level: 'ERROR' | 'WARNING';
  file: string;
  row?: number;
  column?: string;
  message: string;
}

export interface CsvParseResult<T> {
  ok: boolean;
  rows: T[];
  headers: string[];
  issues: CsvValidationIssue[];
}

export function parseRawCsv(text: string): { headers: string[]; rows: string[][]; error?: string } {
  const trimmed = text.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { headers: [], rows: [], error: 'CSV file is empty (0 bytes or whitespace only).' };
  }

  const parsedRows: string[][] = [];
  let currentRow: string[] = [];
  let currentVal = '';
  let inQuotes = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    const next = trimmed[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentVal += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentVal += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        currentRow.push(currentVal.trim());
        currentVal = '';
      } else if (ch === '\r' && next === '\n') {
        currentRow.push(currentVal.trim());
        parsedRows.push(currentRow);
        currentRow = [];
        currentVal = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        currentRow.push(currentVal.trim());
        parsedRows.push(currentRow);
        currentRow = [];
        currentVal = '';
      } else {
        currentVal += ch;
      }
    }
  }

  if (inQuotes) {
    return { headers: [], rows: [], error: 'Malformed CSV: unclosed quote detected.' };
  }

  if (currentVal.length > 0 || currentRow.length > 0) {
    currentRow.push(currentVal.trim());
    parsedRows.push(currentRow);
  }

  const nonEmptyRows = parsedRows.filter((r) => r.some((cell) => cell !== ''));
  if (nonEmptyRows.length === 0) {
    return { headers: [], rows: [], error: 'CSV file contains no rows.' };
  }
  if (nonEmptyRows.length === 1) {
    return {
      headers: nonEmptyRows[0].map((h) => h.toLowerCase()),
      rows: [],
      error: 'CSV file contains headers only and 0 data rows (empty dataset).',
    };
  }

  return {
    headers: nonEmptyRows[0].map((h) => h.toLowerCase().trim()),
    rows: nonEmptyRows.slice(1),
  };
}

function validateRequiredColumns(
  headers: string[],
  required: string[],
  fileLabel: string
): CsvValidationIssue[] {
  const missing = required.filter((col) => !headers.includes(col));
  if (missing.length === 0) return [];
  return [
    {
      level: 'ERROR',
      file: fileLabel,
      column: missing.join(', '),
      message: `Missing required columns in ${fileLabel}: ${missing.join(', ')}`,
    },
  ];
}

function toNumber(raw: string | undefined, fallback: number | null = null): number | null {
  if (raw === undefined || raw === '') return fallback;
  const cleaned = raw.replace(/[$,%]/g, '').replace(/,/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

const VALID_OBJECTIVES: PrimaryObjective[] = ['ROAS', 'CPA', 'CTR', 'CONVERSIONS', 'REVENUE'];
const VALID_PROTECTED: ProtectedMetric[] = ['MAX_CPA', 'MIN_ROAS', 'MIN_CTR', 'MAX_FREQUENCY'];
const VALID_CHANNELS: AdChannel[] = [
  'Meta Ads',
  'Google Search',
  'YouTube',
  'LinkedIn',
  'TikTok',
  'Programmatic Display',
];

export function parseClientsCsv(csvText: string): CsvParseResult<ClientBrief> {
  const fileLabel = 'clients.csv';
  const raw = parseRawCsv(csvText);
  if (raw.error) {
    return {
      ok: false,
      rows: [],
      headers: raw.headers,
      issues: [{ level: 'ERROR', file: fileLabel, message: raw.error }],
    };
  }

  const required = [
    'client_id',
    'client_name',
    'total_budget',
    'primary_objective',
    'protected_metric',
    'protected_threshold',
  ];
  const issues = validateRequiredColumns(raw.headers, required, fileLabel);
  if (issues.length > 0) {
    return { ok: false, rows: [], headers: raw.headers, issues };
  }

  const idx = (name: string) => raw.headers.indexOf(name);
  const clients: ClientBrief[] = [];

  raw.rows.forEach((row, rIdx) => {
    const rowNum = rIdx + 2;
    const clientId = row[idx('client_id')] || '';
    const clientName = row[idx('client_name')] || '';
    const budget = toNumber(row[idx('total_budget')]);
    const objRaw = (row[idx('primary_objective')] || '').toUpperCase() as PrimaryObjective;
    const protRaw = (row[idx('protected_metric')] || '').toUpperCase() as ProtectedMetric;
    const protThresh = toNumber(row[idx('protected_threshold')]);

    if (!clientId || !clientName) {
      issues.push({
        level: 'ERROR',
        file: fileLabel,
        row: rowNum,
        message: `Row ${rowNum}: client_id and client_name are required.`,
      });
      return;
    }
    if (budget === null || budget <= 0) {
      issues.push({
        level: 'ERROR',
        file: fileLabel,
        row: rowNum,
        column: 'total_budget',
        message: `Row ${rowNum}: total_budget must be a positive number.`,
      });
      return;
    }
    if (!VALID_OBJECTIVES.includes(objRaw)) {
      issues.push({
        level: 'ERROR',
        file: fileLabel,
        row: rowNum,
        column: 'primary_objective',
        message: `Row ${rowNum}: primary_objective "${objRaw}" invalid. Expected one of ${VALID_OBJECTIVES.join(', ')}.`,
      });
      return;
    }
    if (!VALID_PROTECTED.includes(protRaw) || protThresh === null) {
      issues.push({
        level: 'ERROR',
        file: fileLabel,
        row: rowNum,
        column: 'protected_metric',
        message: `Row ${rowNum}: protected_metric (${VALID_PROTECTED.join(', ')}) and numeric protected_threshold are required.`,
      });
      return;
    }

    const primaryTarget = toNumber(row[idx('primary_target')], 0) ?? 0;
    const minCampaignSpend = toNumber(row[idx('min_campaign_spend')], Math.round(budget * 0.05)) ?? Math.round(budget * 0.05);
    const maxShare = toNumber(row[idx('max_campaign_share_pct')], 0.45) ?? 0.45;
    const reqStr = idx('requirements') >= 0 ? row[idx('requirements')] : '';
    const industry = idx('industry') >= 0 && row[idx('industry')] ? row[idx('industry')] : 'General Marketing';

    clients.push({
      clientId,
      clientName,
      industry,
      dataSource: 'UPLOADED CSV',
      totalBudget: budget,
      primaryObjective: objRaw,
      primaryTarget,
      protectedMetric: protRaw,
      protectedThreshold: protThresh,
      minCampaignSpend,
      maxCampaignSharePct: maxShare > 1 ? maxShare / 100 : maxShare,
      requirements: reqStr ? reqStr.split('|').map((s) => s.trim()).filter(Boolean) : [`Budget cap $${budget.toLocaleString()}`],
      missingInfoFlags: [],
    });
  });

  return {
    ok: issues.filter((i) => i.level === 'ERROR').length === 0 && clients.length > 0,
    rows: clients,
    headers: raw.headers,
    issues,
  };
}

export function parseCampaignsCsv(csvText: string): CsvParseResult<CampaignRecord> {
  const fileLabel = 'campaigns.csv';
  const raw = parseRawCsv(csvText);
  if (raw.error) {
    return {
      ok: false,
      rows: [],
      headers: raw.headers,
      issues: [{ level: 'ERROR', file: fileLabel, message: raw.error }],
    };
  }

  const required = [
    'campaign_id',
    'client_id',
    'campaign_name',
    'channel',
    'spend',
    'impressions',
    'clicks',
    'conversions',
    'revenue',
  ];
  const issues = validateRequiredColumns(raw.headers, required, fileLabel);
  if (issues.length > 0) {
    return { ok: false, rows: [], headers: raw.headers, issues };
  }

  const idx = (name: string) => raw.headers.indexOf(name);
  const campaigns: CampaignRecord[] = [];

  raw.rows.forEach((row, rIdx) => {
    const rowNum = rIdx + 2;
    const campaignId = row[idx('campaign_id')] || '';
    const clientId = row[idx('client_id')] || '';
    const campaignName = row[idx('campaign_name')] || '';
    const channelRaw = row[idx('channel')] || 'Meta Ads';
    const spend = toNumber(row[idx('spend')]);
    const impressions = toNumber(row[idx('impressions')]);
    const clicks = toNumber(row[idx('clicks')]);
    const conversions = toNumber(row[idx('conversions')]);
    const revenue = toNumber(row[idx('revenue')]);

    if (!campaignId || !clientId || !campaignName) {
      issues.push({
        level: 'ERROR',
        file: fileLabel,
        row: rowNum,
        message: `Row ${rowNum}: campaign_id, client_id, and campaign_name are required.`,
      });
      return;
    }

    if (
      spend === null || spend < 0 ||
      impressions === null || impressions < 0 ||
      clicks === null || clicks < 0 ||
      conversions === null || conversions < 0 ||
      revenue === null || revenue < 0
    ) {
      issues.push({
        level: 'ERROR',
        file: fileLabel,
        row: rowNum,
        message: `Row ${rowNum}: spend, impressions, clicks, conversions, and revenue must be non-negative numbers.`,
      });
      return;
    }

    const channel = (VALID_CHANNELS.find((c) => c.toLowerCase() === channelRaw.toLowerCase()) ||
      'Meta Ads') as AdChannel;
    const statusRaw = idx('status') >= 0 ? row[idx('status')] : 'Active';
    const status: CampaignStatus =
      statusRaw === 'Paused' || statusRaw === 'Testing' || statusRaw === 'Insufficient Data'
        ? statusRaw
        : impressions < 1000 || clicks < 30
          ? 'Insufficient Data'
          : 'Active';

    const frequency = toNumber(idx('frequency') >= 0 ? row[idx('frequency')] : undefined, 2.0) ?? 2.0;
    const daysActive = toNumber(idx('days_active') >= 0 ? row[idx('days_active')] : undefined, 14) ?? 14;
    const minSpend = toNumber(idx('min_spend') >= 0 ? row[idx('min_spend')] : undefined, 0) ?? 0;
    const maxSpend = toNumber(idx('max_spend') >= 0 ? row[idx('max_spend')] : undefined, 1000000) ?? 1000000;
    const dailyCap = toNumber(idx('daily_cap') >= 0 ? row[idx('daily_cap')] : undefined, Math.round(maxSpend / 30)) ?? Math.round(maxSpend / 30);

    const missingFields: string[] = [];
    if (impressions < 1000) missingFields.push('Low impression sample (<1,000)');
    if (clicks < 30) missingFields.push('Low click sample (<30)');
    if (daysActive < 7) missingFields.push('Short attribution window (<7 days)');

    campaigns.push({
      campaignId,
      clientId,
      campaignName,
      channel,
      status,
      spend,
      impressions,
      clicks,
      conversions,
      revenue,
      frequency,
      daysActive,
      dailyCap,
      minSpend,
      maxSpend,
      dataCompletenessPct: missingFields.length === 0 ? 100 : Math.max(40, 100 - missingFields.length * 20),
      missingFields,
    });
  });

  return {
    ok: issues.filter((i) => i.level === 'ERROR').length === 0 && campaigns.length > 0,
    rows: campaigns,
    headers: raw.headers,
    issues,
  };
}

export function parseCreativesCsv(csvText: string): CsvParseResult<AdCreativeRecord> {
  const fileLabel = 'creatives.csv';
  const raw = parseRawCsv(csvText);
  if (raw.error) {
    return {
      ok: false,
      rows: [],
      headers: raw.headers,
      issues: [{ level: 'ERROR', file: fileLabel, message: raw.error }],
    };
  }

  const required = [
    'ad_id',
    'campaign_id',
    'client_id',
    'ad_name',
    'format',
    'headline',
    'primary_copy',
    'spend',
    'impressions',
    'clicks',
    'conversions',
    'revenue',
  ];
  const issues = validateRequiredColumns(raw.headers, required, fileLabel);
  if (issues.length > 0) {
    return { ok: false, rows: [], headers: raw.headers, issues };
  }

  const idx = (name: string) => raw.headers.indexOf(name);
  const creatives: AdCreativeRecord[] = [];

  raw.rows.forEach((row, rIdx) => {
    const rowNum = rIdx + 2;
    const adId = row[idx('ad_id')] || '';
    const campaignId = row[idx('campaign_id')] || '';
    const clientId = row[idx('client_id')] || '';
    const adName = row[idx('ad_name')] || '';
    const formatRaw = row[idx('format')] || 'Static Image';
    const spend = toNumber(row[idx('spend')], 0) ?? 0;
    const impressions = toNumber(row[idx('impressions')], 0) ?? 0;
    const clicks = toNumber(row[idx('clicks')], 0) ?? 0;
    const conversions = toNumber(row[idx('conversions')], 0) ?? 0;
    const revenue = toNumber(row[idx('revenue')], 0) ?? 0;

    if (!adId || !campaignId || !clientId || !adName) {
      issues.push({
        level: 'ERROR',
        file: fileLabel,
        row: rowNum,
        message: `Row ${rowNum}: ad_id, campaign_id, client_id, and ad_name are required.`,
      });
      return;
    }

    const format: CreativeFormat =
      formatRaw === 'Video' || formatRaw === 'Carousel' || formatRaw === 'Search Text'
        ? formatRaw
        : 'Static Image';

    creatives.push({
      adId,
      campaignId,
      clientId,
      adName,
      format,
      version: (idx('version') >= 0 && row[idx('version')]) || 'v1',
      headline: row[idx('headline')] || '',
      primaryCopy: row[idx('primary_copy')] || '',
      ctaText: (idx('cta_text') >= 0 && row[idx('cta_text')]) || 'Learn More',
      imageDescription: (idx('image_description') >= 0 && row[idx('image_description')]) || 'Not provided in CSV',
      videoDescription: (idx('video_description') >= 0 && row[idx('video_description')]) || 'Not provided in CSV',
      durationSec: toNumber(idx('duration_sec') >= 0 ? row[idx('duration_sec')] : undefined, 0) ?? 0,
      hookType: (idx('hook_type') >= 0 && row[idx('hook_type')]) || 'Standard Hook',
      visualTone: (idx('visual_tone') >= 0 && row[idx('visual_tone')]) || 'Standard Visual',
      spend,
      impressions,
      clicks,
      conversions,
      revenue,
      thumbstopRatePct: toNumber(idx('thumbstop_rate') >= 0 ? row[idx('thumbstop_rate')] : undefined, null),
      holdRatePct: toNumber(idx('hold_rate') >= 0 ? row[idx('hold_rate')] : undefined, null),
      fatigueScore: toNumber(idx('fatigue_score') >= 0 ? row[idx('fatigue_score')] : undefined, 35) ?? 35,
    });
  });

  return {
    ok: issues.filter((i) => i.level === 'ERROR').length === 0 && creatives.length > 0,
    rows: creatives,
    headers: raw.headers,
    issues,
  };
}

export function buildUploadedDataset(
  clients: ClientBrief[],
  campaigns: CampaignRecord[],
  creatives: AdCreativeRecord[],
  label = 'Uploaded CSV Portfolio'
): { dataset: CampaignDataset; warnings: CsvValidationIssue[] } {
  const warnings: CsvValidationIssue[] = [];
  const clientIds = new Set(clients.map((c) => c.clientId));
  const campaignIds = new Set(campaigns.map((c) => c.campaignId));

  const validCampaigns = campaigns.filter((c) => {
    if (!clientIds.has(c.clientId)) {
      warnings.push({
        level: 'WARNING',
        file: 'campaigns.csv',
        message: `Orphan campaign ${c.campaignId} references unknown client_id ${c.clientId}.`,
      });
      return false;
    }
    return true;
  });

  const validCreatives = creatives.filter((ad) => {
    if (!campaignIds.has(ad.campaignId)) {
      warnings.push({
        level: 'WARNING',
        file: 'creatives.csv',
        message: `Orphan ad ${ad.adId} references unknown campaign_id ${ad.campaignId}.`,
      });
      return false;
    }
    return true;
  });

  for (const cl of clients) {
    const clCampaigns = validCampaigns.filter((c) => c.clientId === cl.clientId);
    if (clCampaigns.length === 0) {
      cl.missingInfoFlags.push('No campaigns found for this client in uploaded CSV.');
    }
    const clAds = validCreatives.filter((a) => a.clientId === cl.clientId);
    if (clAds.length === 0) {
      cl.missingInfoFlags.push('No ad creative records found in uploaded CSV.');
    }
  }

  return {
    dataset: {
      dataSource: 'UPLOADED CSV',
      datasetLabel: label,
      loadedAt: new Date().toISOString(),
      clients,
      campaigns: validCampaigns,
      creatives: validCreatives,
      notes: [
        `Loaded ${clients.length} client(s), ${validCampaigns.length} campaign(s), and ${validCreatives.length} creative(s) from uploaded CSV.`,
      ],
    },
    warnings,
  };
}

export function generateCsvTemplates(): {
  clientsCsv: string;
  campaignsCsv: string;
  creativesCsv: string;
} {
  const clientsCsv = [
    'client_id,client_name,industry,total_budget,primary_objective,primary_target,protected_metric,protected_threshold,min_campaign_spend,max_campaign_share_pct,requirements',
    'REAL-001,Acme Industrial Robotics,B2B Manufacturing,80000,ROAS,3.5,MAX_CPA,65,4000,0.45,"Protect CPA under $65|Require 1000+ impressions before scaling"',
    'REAL-002,Lumina Clinical Labs,HealthTech,50000,CPA,42,MIN_ROAS,2.4,2500,0.40,"Maintain minimum 2.4x ROAS|Pause fatigued creatives above 75 fatigue score"',
  ].join('\n');

  const campaignsCsv = [
    'campaign_id,client_id,campaign_name,channel,status,spend,impressions,clicks,conversions,revenue,frequency,days_active,daily_cap,min_spend,max_spend',
    'REAL-001-C1,REAL-001,Acme Search High Intent,Google Search,Active,22000,68000,2450,480,96000,1.8,28,1200,4000,32000',
    'REAL-001-C2,REAL-001,Acme Meta Prospecting,Meta Ads,Active,18000,290000,4350,310,65100,2.4,28,1000,4000,30000',
    'REAL-001-C3,REAL-001,Acme Display Broad,Programmatic Display,Active,12000,420000,1680,110,19800,3.1,21,800,4000,20000',
    'REAL-001-C4,REAL-001,Acme TikTok Pilot,TikTok,Insufficient Data,1800,620,14,1,180,1.1,3,300,4000,15000',
    'REAL-002-C1,REAL-002,Lumina Search Core,Google Search,Active,16000,52000,1920,440,57200,1.7,24,900,2500,20000',
    'REAL-002-C2,REAL-002,Lumina LinkedIn ABM,LinkedIn,Active,14000,98000,1120,175,26250,2.6,24,800,2500,18000',
  ].join('\n');

  const creativesCsv = [
    'ad_id,campaign_id,client_id,ad_name,format,version,headline,primary_copy,cta_text,image_description,video_description,duration_sec,hook_type,visual_tone,spend,impressions,clicks,conversions,revenue,thumbstop_rate,hold_rate,fatigue_score',
    'REAL-001-A1,REAL-001-C1,REAL-001,Search Exact Match v1,Search Text,v1,Automated Palletizing ROI,Cut line downtime 38% with turnkey robotic cells.,Request Quote,Text ad with pricing callout,No video,0,Quantified Proof Stat,Clean text,14000,42000,1620,340,68000,,,24',
    'REAL-001-A2,REAL-001-C2,REAL-001,Warehouse Proof Video v1,Video,v1,See Robotic Cell in 15s,Real plant footage showing 99.4% pick accuracy.,Book Demo,Factory cell wide shot,15s demo opening with cycle speed counter,15,Founder Demo Walkthrough,Documentary field demo,11000,185000,2950,230,48300,37.4,22.1,31',
    'REAL-001-A3,REAL-001-C2,REAL-001,Static Blueprint v2,Static Image,v2,Upgrade Line Throughput,Legacy conveyors bottleneck output. Upgrade in 5 days.,Book Demo,CAD blueprint contrast visual,No video,0,Side-by-Side Comparison,Studio graphic,7000,105000,1400,80,16800,,,78',
    'REAL-002-A1,REAL-002-C1,REAL-002,Lab Turnaround Search v1,Search Text,v1,24h Clinical Biomarker Results,CLIA-certified diagnostic panels for clinics.,Order Kit,Text ad with turnaround badge,No video,0,Quantified Proof Stat,Clean text,16000,52000,1920,440,57200,,,28',
  ].join('\n');

  return { clientsCsv, campaignsCsv, creativesCsv };
}
