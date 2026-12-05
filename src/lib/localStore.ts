import {
  calculateThreeTierCurve,
  CurveConfig,
  RawStudentRow,
} from './threeTierEngine';

export interface TeacherProfile {
  fullName: string;
  role: string;
  schoolName: string;
}

export interface StoredBatchEntry {
  id: string;
  rowOrder: number;
  nis: string;
  studentName: string;
  initialScore: number;
  finalScore: number;
  tier: 1 | 2 | 3;
  diff: number;
  systemNote: string;
}

export interface StoredBatch {
  id: string;
  className: string;
  subjectName: string;
  academicTerm: string;
  kkm: number;
  plafonRapor: number;
  plafonRemedial: number;
  allow100: boolean;
  studentCount: number;
  avgInitial: number;
  avgFinal: number;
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
  createdAt: string;
  updatedAt: string;
  driveFileId?: string;
  driveFileName?: string;
  driveSyncedAt?: string;
  driveWebViewLink?: string;
  entries: StoredBatchEntry[];
}

export interface ReportingAggregate {
  totalBatches: number;
  totalStudents: number;
  weightedAvgInitial: number;
  weightedAvgFinal: number;
  avgPassInitial: number;
  avgPassFinal: number;
  tier1Total: number;
  tier2Total: number;
  tier3Total: number;
  allRankSafe: boolean;
}

const PROFILE_KEY = 'fairgrade_offline_profile_v1';
const BATCHES_KEY = 'fairgrade_offline_batches_v1';

const DEFAULT_PROFILE: TeacherProfile = {
  fullName: 'Guru Pengampu',
  role: 'Guru Mata Pelajaran',
  schoolName: '',
};

const memoryFallback: Record<string, string> = {};

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memoryFallback[key] ?? null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    memoryFallback[key] = value;
  }
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `fg-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function getTeacherProfile(): TeacherProfile {
  const raw = readStorage(PROFILE_KEY);
  if (!raw) return { ...DEFAULT_PROFILE };
  try {
    const parsed = JSON.parse(raw);
    return {
      fullName: typeof parsed.fullName === 'string' && parsed.fullName.trim() ? parsed.fullName : DEFAULT_PROFILE.fullName,
      role: typeof parsed.role === 'string' && parsed.role.trim() ? parsed.role : DEFAULT_PROFILE.role,
      schoolName: typeof parsed.schoolName === 'string' ? parsed.schoolName : '',
    };
  } catch {
    return { ...DEFAULT_PROFILE };
  }
}

export function saveTeacherProfile(profile: TeacherProfile): TeacherProfile {
  const clean: TeacherProfile = {
    fullName: profile.fullName.trim() || DEFAULT_PROFILE.fullName,
    role: profile.role.trim() || DEFAULT_PROFILE.role,
    schoolName: profile.schoolName.trim(),
  };
  writeStorage(PROFILE_KEY, JSON.stringify(clean));
  return clean;
}

export function listBatches(): StoredBatch[] {
  const raw = readStorage(BATCHES_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...parsed].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  } catch {
    return [];
  }
}

export function getBatchById(id: string): StoredBatch | null {
  return listBatches().find((b) => b.id === id) || null;
}

export function saveBatch(input: {
  batchId?: string | null;
  className: string;
  subjectName: string;
  academicTerm: string;
  config: Partial<CurveConfig>;
  rows: RawStudentRow[];
}): StoredBatch {
  const className = input.className.trim();
  const subjectName = input.subjectName.trim();
  const academicTerm = input.academicTerm.trim() || 'Semester Ganjil 2026/2027';

  if (!className) throw new Error('Nama kelas wajib diisi.');
  if (!subjectName) throw new Error('Mata pelajaran wajib diisi.');

  const result = calculateThreeTierCurve(input.rows, input.config);
  if (!result.isValid) {
    throw new Error(result.errors[0]?.message || 'Terdapat data nilai yang belum valid.');
  }

  const all = listBatches();
  const now = new Date().toISOString();
  const existingIdx = input.batchId ? all.findIndex((b) => b.id === input.batchId) : -1;

  const entries: StoredBatchEntry[] = result.validRows.map((r) => ({
    id: r.id || makeId(),
    rowOrder: r.rowOrder,
    nis: r.nis,
    studentName: r.studentName,
    initialScore: r.initialScore,
    finalScore: r.finalScore,
    tier: r.tier,
    diff: r.diff,
    systemNote: r.systemNote,
  }));

  const record: StoredBatch = {
    id: existingIdx >= 0 ? all[existingIdx].id : makeId(),
    className,
    subjectName,
    academicTerm,
    kkm: result.config.kkm,
    plafonRapor: result.config.plafonRapor,
    plafonRemedial: result.config.plafonRemedial,
    allow100: result.config.allow100,
    studentCount: result.summary.studentCount,
    avgInitial: result.summary.avgInitial,
    avgFinal: result.summary.avgFinal,
    passRateInitial: result.summary.passRateInitial,
    passRateFinal: result.summary.passRateFinal,
    minInitial: result.summary.minInitial,
    maxInitial: result.summary.maxInitial,
    minFinal: result.summary.minFinal,
    maxFinal: result.summary.maxFinal,
    tier1Count: result.summary.tier1Count,
    tier2Count: result.summary.tier2Count,
    tier3Count: result.summary.tier3Count,
    rankSafe: result.summary.rankSafe,
    createdAt: existingIdx >= 0 ? all[existingIdx].createdAt : now,
    updatedAt: now,
    driveFileId: existingIdx >= 0 ? all[existingIdx].driveFileId : undefined,
    driveFileName: existingIdx >= 0 ? all[existingIdx].driveFileName : undefined,
    driveSyncedAt: existingIdx >= 0 ? all[existingIdx].driveSyncedAt : undefined,
    driveWebViewLink: existingIdx >= 0 ? all[existingIdx].driveWebViewLink : undefined,
    entries,
  };

  if (existingIdx >= 0) {
    all[existingIdx] = record;
  } else {
    all.unshift(record);
  }

  writeStorage(BATCHES_KEY, JSON.stringify(all));
  return record;
}

export function deleteBatchById(id: string): boolean {
  const all = listBatches();
  const next = all.filter((b) => b.id !== id);
  if (next.length === all.length) return false;
  writeStorage(BATCHES_KEY, JSON.stringify(next));
  return true;
}

export function updateBatchDriveMeta(
  batchId: string,
  driveMeta: {
    driveFileId: string;
    driveFileName: string;
    driveSyncedAt: string;
    driveWebViewLink?: string;
  }
): StoredBatch | null {
  const all = listBatches();
  const idx = all.findIndex((b) => b.id === batchId);
  if (idx < 0) return null;
  const updated: StoredBatch = {
    ...all[idx],
    driveFileId: driveMeta.driveFileId,
    driveFileName: driveMeta.driveFileName,
    driveSyncedAt: driveMeta.driveSyncedAt,
    driveWebViewLink: driveMeta.driveWebViewLink,
  };
  all[idx] = updated;
  writeStorage(BATCHES_KEY, JSON.stringify(all));
  return updated;
}

export function getReportingSummary(): { summary: ReportingAggregate; batches: StoredBatch[] } {
  const batches = listBatches();
  const totalBatches = batches.length;
  const totalStudents = batches.reduce((sum, b) => sum + b.studentCount, 0);
  const tier1Total = batches.reduce((sum, b) => sum + b.tier1Count, 0);
  const tier2Total = batches.reduce((sum, b) => sum + b.tier2Count, 0);
  const tier3Total = batches.reduce((sum, b) => sum + b.tier3Count, 0);

  const weightedAvgInitial =
    totalStudents > 0
      ? Math.round((batches.reduce((s, b) => s + b.avgInitial * b.studentCount, 0) / totalStudents) * 100) / 100
      : 0;
  const weightedAvgFinal =
    totalStudents > 0
      ? Math.round((batches.reduce((s, b) => s + b.avgFinal * b.studentCount, 0) / totalStudents) * 100) / 100
      : 0;

  const avgPassInitial =
    totalBatches > 0
      ? Math.round((batches.reduce((s, b) => s + b.passRateInitial, 0) / totalBatches) * 10) / 10
      : 0;
  const avgPassFinal =
    totalBatches > 0
      ? Math.round((batches.reduce((s, b) => s + b.passRateFinal, 0) / totalBatches) * 10) / 10
      : 0;

  const allRankSafe = batches.every((b) => b.rankSafe);

  return {
    summary: {
      totalBatches,
      totalStudents,
      weightedAvgInitial,
      weightedAvgFinal,
      avgPassInitial,
      avgPassFinal,
      tier1Total,
      tier2Total,
      tier3Total,
      allRankSafe,
    },
    batches,
  };
}

export function exportBackupJson(): string {
  return JSON.stringify(
    {
      app: 'FairGrade-Offline',
      version: 1,
      exportedAt: new Date().toISOString(),
      profile: getTeacherProfile(),
      batches: listBatches(),
    },
    null,
    2
  );
}

export function importBackupJson(jsonText: string): { importedCount: number; profile: TeacherProfile } {
  const parsed = JSON.parse(jsonText);
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.batches)) {
    throw new Error('Format file cadangan tidak dikenali.');
  }

  let profile = getTeacherProfile();
  if (parsed.profile && typeof parsed.profile === 'object') {
    profile = saveTeacherProfile({
      fullName: String(parsed.profile.fullName || profile.fullName),
      role: String(parsed.profile.role || profile.role),
      schoolName: String(parsed.profile.schoolName || ''),
    });
  }

  const existing = listBatches();
  const byId = new Map<string, StoredBatch>();
  existing.forEach((b) => byId.set(b.id, b));

  let importedCount = 0;
  for (const b of parsed.batches) {
    if (b && typeof b.id === 'string' && typeof b.className === 'string' && Array.isArray(b.entries)) {
      byId.set(b.id, b as StoredBatch);
      importedCount++;
    }
  }

  const merged = Array.from(byId.values()).sort((a, b) =>
    (b.updatedAt || '').localeCompare(a.updatedAt || '')
  );
  writeStorage(BATCHES_KEY, JSON.stringify(merged));
  return { importedCount, profile };
}
