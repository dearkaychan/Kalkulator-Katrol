export type TierNumber = 1 | 2 | 3;

export interface CurveConfig {
  kkm: number;
  plafonRapor: number;
  plafonRemedial: number;
  allow100: boolean;
}

export interface RawStudentRow {
  id: string;
  nis: string;
  studentName: string;
  rawScore: string;
}

export interface RowValidationError {
  rowId: string;
  field: 'studentName' | 'rawScore';
  message: string;
}

export interface CalculatedStudentRow {
  id: string;
  rowOrder: number;
  nis: string;
  studentName: string;
  initialScore: number;
  finalScore: number;
  tier: TierNumber;
  tierLabel: string;
  diff: number;
  systemNote: string;
}

export interface CurveAuditSummary {
  studentCount: number;
  avgInitial: number;
  avgFinal: number;
  avgDiff: number;
  passRateInitial: number;
  passRateFinal: number;
  minInitial: number;
  maxInitial: number;
  minFinal: number;
  maxFinal: number;
  tier1Count: number;
  tier2Count: number;
  tier3Count: number;
  rankSafe: boolean;
  zeroDropSafe: boolean;
  effectivePlafonRapor: number;
  lantaiL2: number;
  atapL2: number;
}

export interface ThreeTierResult {
  config: CurveConfig;
  validRows: CalculatedStudentRow[];
  errors: RowValidationError[];
  isValid: boolean;
  summary: CurveAuditSummary;
}

export const DEFAULT_CONFIG: CurveConfig = {
  kkm: 75,
  plafonRapor: 98,
  plafonRemedial: 78,
  allow100: false,
};

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function normalizeConfig(input: Partial<CurveConfig>): CurveConfig {
  const allow100 = Boolean(input.allow100);
  const preliminaryRapor = allow100
    ? 100
    : clampInt(Number(input.plafonRapor ?? DEFAULT_CONFIG.plafonRapor), 78, 100);
  const maxKkm = Math.min(97, preliminaryRapor - 3);
  const kkm = clampInt(Number(input.kkm ?? DEFAULT_CONFIG.kkm), 30, maxKkm);
  const rawPlafonRapor = allow100
    ? 100
    : clampInt(Number(input.plafonRapor ?? DEFAULT_CONFIG.plafonRapor), Math.max(kkm + 3, 78), 100);

  const rawRemedial = Number(input.plafonRemedial ?? kkm + 3);
  const defaultRemedial = Math.min(rawPlafonRapor - 2, kkm + 3);
  const plafonRemedial =
    Number.isFinite(rawRemedial) && rawRemedial >= kkm
      ? clampInt(rawRemedial, kkm, rawPlafonRapor - 2)
      : defaultRemedial;

  return {
    kkm,
    plafonRapor: rawPlafonRapor,
    plafonRemedial,
    allow100,
  };
}

export function parseScoreInput(raw: string): number | null {
  const trimmed = raw.trim().replace(',', '.');
  if (!trimmed) return null;
  if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return null;
  return num;
}

export function validateRawRows(rows: RawStudentRow[]): {
  errors: RowValidationError[];
  parsed: Array<{ id: string; rowOrder: number; nis: string; studentName: string; initialScore: number }>;
} {
  const errors: RowValidationError[] = [];
  const parsed: Array<{ id: string; rowOrder: number; nis: string; studentName: string; initialScore: number }> = [];

  rows.forEach((row, index) => {
    const name = row.studentName.trim();
    const scoreStr = row.rawScore.trim();
    const score = parseScoreInput(scoreStr);

    let rowHasError = false;
    if (!name) {
      errors.push({
        rowId: row.id,
        field: 'studentName',
        message: 'Nama siswa wajib diisi',
      });
      rowHasError = true;
    }

    if (!scoreStr) {
      errors.push({
        rowId: row.id,
        field: 'rawScore',
        message: 'Nilai awal tidak boleh kosong',
      });
      rowHasError = true;
    } else if (score === null) {
      errors.push({
        rowId: row.id,
        field: 'rawScore',
        message: 'Nilai harus berupa angka valid',
      });
      rowHasError = true;
    } else if (score < 0 || score > 100) {
      errors.push({
        rowId: row.id,
        field: 'rawScore',
        message: 'Nilai harus berada di rentang 0–100',
      });
      rowHasError = true;
    }

    if (!rowHasError && score !== null) {
      parsed.push({
        id: row.id,
        rowOrder: index + 1,
        nis: row.nis.trim() || String(index + 1),
        studentName: name,
        initialScore: Math.round(score * 100) / 100,
      });
    }
  });

  return { errors, parsed };
}

export function calculateThreeTierCurve(
  rows: RawStudentRow[],
  rawConfig: Partial<CurveConfig>
): ThreeTierResult {
  const config = normalizeConfig(rawConfig);
  const { errors, parsed } = validateRawRows(rows);

  const effectivePlafonRapor = config.allow100 ? 100 : config.plafonRapor;
  const lantaiL2 = config.plafonRemedial + 1;
  const atapL2 = config.allow100 ? 99 : Math.max(lantaiL2, config.plafonRapor - 1);

  const l2All = parsed.filter((r) => r.initialScore >= config.kkm && r.initialScore < 100);
  const l2Interpolatable = l2All.filter((r) => r.initialScore <= atapL2);
  const l3All = parsed.filter((r) => r.initialScore < config.kkm);

  const minL2 = l2Interpolatable.length > 0 ? Math.min(...l2Interpolatable.map((r) => r.initialScore)) : config.kkm;
  const maxL2 = l2Interpolatable.length > 0 ? Math.max(...l2Interpolatable.map((r) => r.initialScore)) : atapL2;

  const minL3 = l3All.length > 0 ? Math.min(...l3All.map((r) => r.initialScore)) : 0;
  const maxL3 = l3All.length > 0 ? Math.max(...l3All.map((r) => r.initialScore)) : config.kkm - 1;

  const calculated: CalculatedStudentRow[] = parsed.map((row) => {
    const score = row.initialScore;

    // Lapisan 1: Nilai Sempurna / Puncak (Nilai Awal = 100)
    if (score === 100) {
      const finalScore = effectivePlafonRapor;
      const diff = Math.round((finalScore - score) * 100) / 100;
      const systemNote = config.allow100
        ? 'Nilai sempurna dipertahankan (100)'
        : `Disesuaikan batas maksimal sistem rapor (${effectivePlafonRapor})`;

      return {
        ...row,
        finalScore,
        tier: 1,
        tierLabel: 'Lapisan 1 (Puncak)',
        diff,
        systemNote,
      };
    }

    // Lapisan 2: Kelompok Lulus Murni (KKM <= Nilai Awal <= 99)
    if (score >= config.kkm) {
      let finalScore: number;
      let systemNote: string;

      if (score > atapL2) {
        finalScore = Math.min(effectivePlafonRapor, Math.round(score));
        systemNote =
          finalScore < score
            ? `Disesuaikan batas maksimal sistem rapor (${effectivePlafonRapor})`
            : 'Dipertahankan pada zona atas lulus murni';
      } else {
        let rawTarget: number;
        if (maxL2 === minL2) {
          rawTarget = Math.max(score, lantaiL2);
        } else {
          rawTarget = lantaiL2 + ((score - minL2) / (maxL2 - minL2)) * (atapL2 - lantaiL2);
        }
        finalScore = Math.min(atapL2, Math.max(Math.round(score), Math.round(rawTarget)));

        if (finalScore >= atapL2) {
          systemNote = 'Naik tipis proporsional (di bawah nilai puncak)';
        } else if (finalScore === Math.round(score)) {
          systemNote = 'Dipertahankan pada zona lulus murni';
        } else {
          systemNote = 'Naik tipis proporsional (di atas zona remedial)';
        }
      }

      const diff = Math.round((finalScore - score) * 100) / 100;
      return {
        ...row,
        finalScore,
        tier: 2,
        tierLabel: 'Lapisan 2 (Lulus Murni)',
        diff,
        systemNote,
      };
    }

    // Lapisan 3: Kelompok Di Bawah KKM / Remedial (Nilai Awal < KKM)
    let finalScore: number;
    if (l3All.length <= 1 || maxL3 === minL3) {
      // Edge Case PRD §6: jika hanya 1 siswa di Lapisan 3 (Max_L3 == Min_L3), ditetapkan tepat ke KKM
      finalScore = config.kkm;
    } else {
      const interpolated =
        config.kkm + ((score - minL3) / (maxL3 - minL3)) * (config.plafonRemedial - config.kkm);
      finalScore = Math.min(config.plafonRemedial, Math.max(config.kkm, Math.round(interpolated)));
    }

    let systemNote: string;
    if (finalScore === config.kkm) {
      systemNote = 'Dikatrol ke zona tuntas (batas bawah KKM)';
    } else if (finalScore === config.plafonRemedial) {
      systemNote = `Dikatrol ke zona tuntas (maksimal ${config.plafonRemedial})`;
    } else {
      systemNote = 'Dikatrol proporsional ke zona tuntas';
    }

    const diff = Math.round((finalScore - score) * 100) / 100;
    return {
      ...row,
      finalScore,
      tier: 3,
      tierLabel: 'Lapisan 3 (Remedial)',
      diff,
      systemNote,
    };
  });

  // Audit Peringkat Aman & Zero Value Drop
  const tier1Scores = calculated.filter((r) => r.tier === 1).map((r) => r.finalScore);
  const tier2Scores = calculated.filter((r) => r.tier === 2).map((r) => r.finalScore);
  const tier3Scores = calculated.filter((r) => r.tier === 3).map((r) => r.finalScore);

  const maxTier3 = tier3Scores.length > 0 ? Math.max(...tier3Scores) : -Infinity;
  const minTier2 = tier2Scores.length > 0 ? Math.min(...tier2Scores) : Infinity;
  const maxTier2 = tier2Scores.length > 0 ? Math.max(...tier2Scores) : -Infinity;
  const minTier1 = tier1Scores.length > 0 ? Math.min(...tier1Scores) : Infinity;

  let rankSafe = maxTier3 < minTier2 && maxTier2 <= minTier1;
  if (rankSafe) {
    // Also verify pairwise monotonicity across all calculated rows
    const sorted = [...calculated].sort((a, b) => a.initialScore - b.initialScore);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].initialScore > sorted[i - 1].initialScore && sorted[i].finalScore < sorted[i - 1].finalScore) {
        rankSafe = false;
        break;
      }
    }
  }

  const zeroDropSafe = calculated.every((r) => {
    if (r.tier === 1 && !config.allow100) return r.finalScore === effectivePlafonRapor;
    if (r.tier === 2 && r.initialScore > effectivePlafonRapor) return r.finalScore === effectivePlafonRapor;
    return r.finalScore >= Math.round(r.initialScore);
  });

  const count = calculated.length;
  const avgInitial = count > 0 ? Math.round((calculated.reduce((s, r) => s + r.initialScore, 0) / count) * 100) / 100 : 0;
  const avgFinal = count > 0 ? Math.round((calculated.reduce((s, r) => s + r.finalScore, 0) / count) * 100) / 100 : 0;
  const passInitialCount = calculated.filter((r) => r.initialScore >= config.kkm).length;
  const passFinalCount = calculated.filter((r) => r.finalScore >= config.kkm).length;

  return {
    config,
    validRows: calculated,
    errors,
    isValid: errors.length === 0 && count > 0,
    summary: {
      studentCount: count,
      avgInitial,
      avgFinal,
      avgDiff: Math.round((avgFinal - avgInitial) * 100) / 100,
      passRateInitial: count > 0 ? Math.round((passInitialCount / count) * 1000) / 10 : 0,
      passRateFinal: count > 0 ? Math.round((passFinalCount / count) * 1000) / 10 : 0,
      minInitial: count > 0 ? Math.min(...calculated.map((r) => r.initialScore)) : 0,
      maxInitial: count > 0 ? Math.max(...calculated.map((r) => r.initialScore)) : 0,
      minFinal: count > 0 ? Math.min(...calculated.map((r) => r.finalScore)) : 0,
      maxFinal: count > 0 ? Math.max(...calculated.map((r) => r.finalScore)) : 0,
      tier1Count: tier1Scores.length,
      tier2Count: tier2Scores.length,
      tier3Count: tier3Scores.length,
      rankSafe,
      zeroDropSafe,
      effectivePlafonRapor,
      lantaiL2,
      atapL2,
    },
  };
}

function cleanPastedScore(raw: string): string {
  let s = raw.trim();
  if (!s) return '';
  if (s.endsWith('%')) s = s.slice(0, -1).trim();
  const fracMatch = s.match(/^(-?\d+(?:[.,]\d+)?)\s*\/\s*100$/);
  if (fracMatch) s = fracMatch[1];
  return s.replace(',', '.');
}

export function parsePastedSpreadsheetText(text: string): RawStudentRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  const rows: RawStudentRow[] = [];
  const parsedLines = lines.map((line) => {
    const delimiter = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
    return line.split(delimiter).map((c) => c.trim());
  });

  // Detect optional header row in first line
  let startIdx = 0;
  let nisCol = -1;
  let nameCol = -1;
  let scoreCol = -1;

  const firstRowLower = parsedLines[0].map((c) => c.toLowerCase());
  const looksLikeHeader = firstRowLower.some((c) =>
    /(nis|nisn|no\.?\s*induk|nama|siswa|peserta\s*didik|nilai|skor|score|pts|pas|uas|rata)/i.test(c)
  );

  if (looksLikeHeader) {
    startIdx = 1;
    nisCol = firstRowLower.findIndex((c) => /(nisn|nis|no\.?\s*induk|nim)/i.test(c));
    if (nisCol === -1) {
      nisCol = firstRowLower.findIndex((c) => /^(no\.?|nomor|absen)$/i.test(c));
    }
    nameCol = firstRowLower.findIndex((c) => /(nama|peserta\s*didik|student|siswa|murid)/i.test(c));
    scoreCol = firstRowLower.findIndex((c) =>
      /(nilai\s*awal|nilai|skor|score|rata|pts|pas|uas|uts|uh|total|angka)/i.test(c)
    );
  }

  for (let idx = startIdx; idx < parsedLines.length; idx++) {
    const cells = parsedLines[idx];
    if (cells.every((c) => !c)) continue;

    // Skip footer summary rows
    const firstNonEmpty = cells.find((c) => Boolean(c))?.toLowerCase() || '';
    if (/^(rata-rata|rata rata|rerata|average|jumlah|total|kkm|kktp)$/i.test(firstNonEmpty)) {
      continue;
    }

    let nis = '';
    let studentName = '';
    let rawScore = '';

    if (nameCol !== -1 && scoreCol !== -1) {
      nis = nisCol !== -1 ? cells[nisCol] || String(rows.length + 1) : String(rows.length + 1);
      studentName = cells[nameCol] || '';
      rawScore = cleanPastedScore(cells[scoreCol] || '');
    } else if (cells.length >= 4) {
      // Common format: [No, NIS, Nama, Nilai] or [No, NIS, Nama, L/P, Nilai]
      const col0IsSmallIndex = /^\d{1,3}\.?$/.test(cells[0]);
      nis = col0IsSmallIndex ? cells[1] || cells[0] : cells[0];
      // Pick longest alphabetic cell as name, last numeric-like cell as score
      const candidateScoreIdx = [...cells]
        .reverse()
        .findIndex((c) => parseScoreInput(cleanPastedScore(c)) !== null);
      const actualScoreIdx = candidateScoreIdx !== -1 ? cells.length - 1 - candidateScoreIdx : cells.length - 1;
      const nameCandidateIdx = cells.findIndex(
        (c, ci) => ci !== actualScoreIdx && (!col0IsSmallIndex || ci > 0) && /[a-zA-Z]{2,}/.test(c) && !/^[LP]$/i.test(c)
      );
      studentName = nameCandidateIdx !== -1 ? cells[nameCandidateIdx] : cells[2];
      rawScore = cleanPastedScore(cells[actualScoreIdx] || '');
    } else if (cells.length === 3) {
      // Either [NIS, Nama, Nilai] or [No, Nama, Nilai]
      nis = cells[0];
      studentName = cells[1];
      rawScore = cleanPastedScore(cells[2]);
    } else if (cells.length === 2) {
      nis = String(rows.length + 1);
      studentName = cells[0];
      rawScore = cleanPastedScore(cells[1]);
    } else {
      nis = String(rows.length + 1);
      studentName = cells[0];
      rawScore = '';
    }

    rows.push({
      id: `row-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      nis: nis || String(rows.length + 1),
      studentName,
      rawScore,
    });
  }

  return rows;
}

export function createSampleDataset(): RawStudentRow[] {
  const samples = [
    { nis: '202601', name: 'Aditya Pratama', score: '40' },
    { nis: '202602', name: 'Bunga Citra Lestari', score: '54' },
    { nis: '202603', name: 'Cahya Ramadhan', score: '62' },
    { nis: '202604', name: 'Dewi Anggraini', score: '70' },
    { nis: '202605', name: 'Eko Saputra', score: '73' },
    { nis: '202606', name: 'Farah Nabila', score: '76' },
    { nis: '202607', name: 'Gilang Mahendra', score: '80' },
    { nis: '202608', name: 'Hana Permata', score: '84' },
    { nis: '202609', name: 'Indra Kusuma', score: '88' },
    { nis: '202610', name: 'Jihan Azzahra', score: '92' },
    { nis: '202611', name: 'Kevin Wijaya', score: '95' },
    { nis: '202612', name: 'Larasati Putri', score: '100' },
  ];

  return samples.map((s, i) => ({
    id: `sample-${i + 1}`,
    nis: s.nis,
    studentName: s.name,
    rawScore: s.score,
  }));
}
