import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'fairgrade.db');
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Initialize tables (structured for future portability to MySQL)
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'Guru',
    school_name TEXT NOT NULL DEFAULT '',
    auth_provider TEXT NOT NULL DEFAULT 'local',
    password_hash TEXT,
    google_uid TEXT UNIQUE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS grade_batches (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    class_name TEXT NOT NULL,
    subject_name TEXT NOT NULL,
    academic_term TEXT NOT NULL,
    kkm INTEGER NOT NULL,
    plafon_rapor INTEGER NOT NULL,
    plafon_remedial INTEGER NOT NULL,
    allow_100 INTEGER NOT NULL DEFAULT 0,
    student_count INTEGER NOT NULL,
    avg_initial REAL NOT NULL,
    avg_final REAL NOT NULL,
    pass_rate_initial REAL NOT NULL,
    pass_rate_final REAL NOT NULL,
    min_initial REAL NOT NULL,
    max_initial REAL NOT NULL,
    min_final REAL NOT NULL,
    max_final REAL NOT NULL,
    tier1_count INTEGER NOT NULL,
    tier2_count INTEGER NOT NULL,
    tier3_count INTEGER NOT NULL,
    rank_safe INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS grade_entries (
    id TEXT PRIMARY KEY,
    batch_id TEXT NOT NULL,
    row_order INTEGER NOT NULL,
    nis TEXT NOT NULL,
    student_name TEXT NOT NULL,
    initial_score REAL NOT NULL,
    final_score INTEGER NOT NULL,
    tier INTEGER NOT NULL,
    diff REAL NOT NULL,
    system_note TEXT NOT NULL,
    FOREIGN KEY (batch_id) REFERENCES grade_batches(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_batches_user ON grade_batches(user_id, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_entries_batch ON grade_entries(batch_id, row_order ASC);
`);

export interface DbUser {
  id: string;
  email: string;
  full_name: string;
  role: string;
  school_name: string;
  auth_provider: string;
  password_hash: string | null;
  google_uid: string | null;
  created_at: string;
  updated_at: string;
}

export interface SafeUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
  schoolName: string;
  authProvider: string;
  createdAt: string;
}

export interface GradeBatchRecord {
  id: string;
  userId: string;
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
}

export interface GradeEntryRecord {
  id: string;
  batchId: string;
  rowOrder: number;
  nis: string;
  studentName: string;
  initialScore: number;
  finalScore: number;
  tier: 1 | 2 | 3;
  diff: number;
  systemNote: string;
}

export function toSafeUser(row: DbUser): SafeUser {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    schoolName: row.school_name,
    authProvider: row.auth_provider,
    createdAt: row.created_at,
  };
}

function mapBatchRow(row: any): GradeBatchRecord {
  return {
    id: row.id,
    userId: row.user_id,
    className: row.class_name,
    subjectName: row.subject_name,
    academicTerm: row.academic_term,
    kkm: row.kkm,
    plafonRapor: row.plafon_rapor,
    plafonRemedial: row.plafon_remedial,
    allow100: Boolean(row.allow_100),
    studentCount: row.student_count,
    avgInitial: row.avg_initial,
    avgFinal: row.avg_final,
    passRateInitial: row.pass_rate_initial,
    passRateFinal: row.pass_rate_final,
    minInitial: row.min_initial,
    maxInitial: row.max_initial,
    minFinal: row.min_final,
    maxFinal: row.max_final,
    tier1Count: row.tier1_count,
    tier2Count: row.tier2_count,
    tier3Count: row.tier3_count,
    rankSafe: Boolean(row.rank_safe),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapEntryRow(row: any): GradeEntryRecord {
  return {
    id: row.id,
    batchId: row.batch_id,
    rowOrder: row.row_order,
    nis: row.nis,
    studentName: row.student_name,
    initialScore: row.initial_score,
    finalScore: row.final_score,
    tier: row.tier as 1 | 2 | 3,
    diff: row.diff,
    systemNote: row.system_note,
  };
}

export const userRepo = {
  findByEmail(email: string): DbUser | undefined {
    try {
      return db
        .prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1')
        .get(email.trim()) as DbUser | undefined;
    } catch (error) {
      throw new Error('Gagal membaca data pengguna.', { cause: error });
    }
  },

  findById(id: string): DbUser | undefined {
    try {
      return db.prepare('SELECT * FROM users WHERE id = ? LIMIT 1').get(id) as DbUser | undefined;
    } catch (error) {
      throw new Error('Gagal membaca profil pengguna.', { cause: error });
    }
  },

  findByGoogleUid(googleUid: string): DbUser | undefined {
    try {
      return db
        .prepare('SELECT * FROM users WHERE google_uid = ? LIMIT 1')
        .get(googleUid) as DbUser | undefined;
    } catch (error) {
      throw new Error('Gagal mencari akun Google.', { cause: error });
    }
  },

  createLocalUser(params: {
    email: string;
    fullName: string;
    role: string;
    schoolName?: string;
    passwordHash: string;
  }): SafeUser {
    try {
      const now = new Date().toISOString();
      const id = crypto.randomUUID();
      db.prepare(
        `INSERT INTO users (id, email, full_name, role, school_name, auth_provider, password_hash, google_uid, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'local', ?, NULL, ?, ?)`
      ).run(
        id,
        params.email.trim().toLowerCase(),
        params.fullName.trim(),
        params.role.trim() || 'Guru',
        (params.schoolName || '').trim(),
        params.passwordHash,
        now,
        now
      );
      const created = this.findById(id)!;
      return toSafeUser(created);
    } catch (error) {
      throw new Error('Gagal membuat akun pengguna baru.', { cause: error });
    }
  },

  upsertGoogleUser(params: { googleUid: string; email: string; fullName: string }): SafeUser {
    try {
      const now = new Date().toISOString();
      const normalizedEmail = params.email.trim().toLowerCase();
      const existingByUid = this.findByGoogleUid(params.googleUid);
      if (existingByUid) {
        db.prepare('UPDATE users SET full_name = ?, email = ?, updated_at = ? WHERE id = ?').run(
          params.fullName.trim() || existingByUid.full_name,
          normalizedEmail,
          now,
          existingByUid.id
        );
        return toSafeUser(this.findById(existingByUid.id)!);
      }

      const existingByEmail = this.findByEmail(normalizedEmail);
      if (existingByEmail) {
        db.prepare('UPDATE users SET google_uid = ?, updated_at = ? WHERE id = ?').run(
          params.googleUid,
          now,
          existingByEmail.id
        );
        return toSafeUser(this.findById(existingByEmail.id)!);
      }

      const id = crypto.randomUUID();
      db.prepare(
        `INSERT INTO users (id, email, full_name, role, school_name, auth_provider, password_hash, google_uid, created_at, updated_at)
         VALUES (?, ?, ?, 'Guru', '', 'google', NULL, ?, ?, ?)`
      ).run(id, normalizedEmail, params.fullName.trim() || normalizedEmail.split('@')[0], params.googleUid, now, now);

      return toSafeUser(this.findById(id)!);
    } catch (error) {
      throw new Error('Gagal menyinkronkan akun Google.', { cause: error });
    }
  },

  updateProfile(userId: string, params: { fullName: string; role: string; schoolName: string }): SafeUser | null {
    try {
      const now = new Date().toISOString();
      const info = db
        .prepare('UPDATE users SET full_name = ?, role = ?, school_name = ?, updated_at = ? WHERE id = ?')
        .run(params.fullName.trim(), params.role.trim(), params.schoolName.trim(), now, userId);
      if (info.changes === 0) return null;
      const updated = this.findById(userId);
      return updated ? toSafeUser(updated) : null;
    } catch (error) {
      throw new Error('Gagal memperbarui profil pengguna.', { cause: error });
    }
  },
};

export interface SaveBatchInput {
  userId: string;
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
  entries: Array<{
    rowOrder: number;
    nis: string;
    studentName: string;
    initialScore: number;
    finalScore: number;
    tier: 1 | 2 | 3;
    diff: number;
    systemNote: string;
  }>;
}

const insertBatchTx = db.transaction((batchId: string, input: SaveBatchInput, now: string, isUpdate: boolean) => {
  if (isUpdate) {
    db.prepare(
      `UPDATE grade_batches SET
        class_name = ?, subject_name = ?, academic_term = ?,
        kkm = ?, plafon_rapor = ?, plafon_remedial = ?, allow_100 = ?,
        student_count = ?, avg_initial = ?, avg_final = ?,
        pass_rate_initial = ?, pass_rate_final = ?,
        min_initial = ?, max_initial = ?, min_final = ?, max_final = ?,
        tier1_count = ?, tier2_count = ?, tier3_count = ?, rank_safe = ?,
        updated_at = ?
      WHERE id = ? AND user_id = ?`
    ).run(
      input.className,
      input.subjectName,
      input.academicTerm,
      input.kkm,
      input.plafonRapor,
      input.plafonRemedial,
      input.allow100 ? 1 : 0,
      input.studentCount,
      input.avgInitial,
      input.avgFinal,
      input.passRateInitial,
      input.passRateFinal,
      input.minInitial,
      input.maxInitial,
      input.minFinal,
      input.maxFinal,
      input.tier1Count,
      input.tier2Count,
      input.tier3Count,
      input.rankSafe ? 1 : 0,
      now,
      batchId,
      input.userId
    );
    db.prepare('DELETE FROM grade_entries WHERE batch_id = ?').run(batchId);
  } else {
    db.prepare(
      `INSERT INTO grade_batches (
        id, user_id, class_name, subject_name, academic_term,
        kkm, plafon_rapor, plafon_remedial, allow_100,
        student_count, avg_initial, avg_final,
        pass_rate_initial, pass_rate_final,
        min_initial, max_initial, min_final, max_final,
        tier1_count, tier2_count, tier3_count, rank_safe,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      batchId,
      input.userId,
      input.className,
      input.subjectName,
      input.academicTerm,
      input.kkm,
      input.plafonRapor,
      input.plafonRemedial,
      input.allow100 ? 1 : 0,
      input.studentCount,
      input.avgInitial,
      input.avgFinal,
      input.passRateInitial,
      input.passRateFinal,
      input.minInitial,
      input.maxInitial,
      input.minFinal,
      input.maxFinal,
      input.tier1Count,
      input.tier2Count,
      input.tier3Count,
      input.rankSafe ? 1 : 0,
      now,
      now
    );
  }

  const insertEntry = db.prepare(
    `INSERT INTO grade_entries (
      id, batch_id, row_order, nis, student_name,
      initial_score, final_score, tier, diff, system_note
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const entry of input.entries) {
    insertEntry.run(
      crypto.randomUUID(),
      batchId,
      entry.rowOrder,
      entry.nis,
      entry.studentName,
      entry.initialScore,
      entry.finalScore,
      entry.tier,
      entry.diff,
      entry.systemNote
    );
  }
});

export const batchRepo = {
  listByUser(userId: string): GradeBatchRecord[] {
    try {
      const rows = db
        .prepare('SELECT * FROM grade_batches WHERE user_id = ? ORDER BY updated_at DESC')
        .all(userId);
      return rows.map(mapBatchRow);
    } catch (error) {
      throw new Error('Gagal memuat riwayat sesi kelas.', { cause: error });
    }
  },

  getById(batchId: string, userId: string): { batch: GradeBatchRecord; entries: GradeEntryRecord[] } | null {
    try {
      const batchRow = db
        .prepare('SELECT * FROM grade_batches WHERE id = ? AND user_id = ? LIMIT 1')
        .get(batchId, userId);
      if (!batchRow) return null;

      const entryRows = db
        .prepare('SELECT * FROM grade_entries WHERE batch_id = ? ORDER BY row_order ASC')
        .all(batchId);

      return {
        batch: mapBatchRow(batchRow),
        entries: entryRows.map(mapEntryRow),
      };
    } catch (error) {
      throw new Error('Gagal memuat detail sesi kelas.', { cause: error });
    }
  },

  create(input: SaveBatchInput): GradeBatchRecord {
    try {
      const batchId = crypto.randomUUID();
      const now = new Date().toISOString();
      insertBatchTx(batchId, input, now, false);
      const saved = db.prepare('SELECT * FROM grade_batches WHERE id = ?').get(batchId);
      return mapBatchRow(saved);
    } catch (error) {
      throw new Error('Gagal menyimpan sesi penilaian ke database.', { cause: error });
    }
  },

  update(batchId: string, input: SaveBatchInput): GradeBatchRecord | null {
    try {
      const existing = db
        .prepare('SELECT id FROM grade_batches WHERE id = ? AND user_id = ? LIMIT 1')
        .get(batchId, input.userId);
      if (!existing) return null;

      const now = new Date().toISOString();
      insertBatchTx(batchId, input, now, true);
      const updated = db.prepare('SELECT * FROM grade_batches WHERE id = ?').get(batchId);
      return mapBatchRow(updated);
    } catch (error) {
      throw new Error('Gagal memperbarui sesi penilaian.', { cause: error });
    }
  },

  delete(batchId: string, userId: string): boolean {
    try {
      const result = db
        .prepare('DELETE FROM grade_batches WHERE id = ? AND user_id = ?')
        .run(batchId, userId);
      return result.changes > 0;
    } catch (error) {
      throw new Error('Gagal menghapus sesi penilaian.', { cause: error });
    }
  },
};
