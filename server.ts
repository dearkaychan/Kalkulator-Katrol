import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  type AuthenticatedRequest,
  hashPassword,
  issueSessionToken,
  requireAuth,
  verifyGoogleFirebaseToken,
  verifyPassword,
} from './server/auth.ts';
import { batchRepo, toSafeUser, userRepo } from './server/db.ts';
import { calculateThreeTierCurve, type RawStudentRow } from './src/lib/threeTierEngine.ts';

const PORT = Number(process.env.PORT) || 3000;

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Auth: Register with Email & Password
  app.post('/api/auth/register', async (req, res) => {
    try {
      const { email, password, fullName, role, schoolName } = req.body ?? {};
      if (typeof email !== 'string' || !isValidEmail(email.trim())) {
        res.status(400).json({ error: 'Format email tidak valid.' });
        return;
      }
      if (typeof password !== 'string' || password.length < 8) {
        res.status(400).json({ error: 'Kata sandi minimal harus 8 karakter.' });
        return;
      }
      if (typeof fullName !== 'string' || fullName.trim().length < 2) {
        res.status(400).json({ error: 'Nama lengkap wajib diisi (minimal 2 karakter).' });
        return;
      }

      const existing = userRepo.findByEmail(email);
      if (existing) {
        res.status(409).json({ error: 'Email tersebut sudah terdaftar. Silakan masuk.' });
        return;
      }

      const passwordHash = await hashPassword(password);
      const allowedRoles = ['Guru', 'Wali Kelas', 'Staf Kurikulum', 'Dosen'];
      const safeRole = typeof role === 'string' && allowedRoles.includes(role) ? role : 'Guru';

      const user = userRepo.createLocalUser({
        email,
        fullName,
        role: safeRole,
        schoolName: typeof schoolName === 'string' ? schoolName : '',
        passwordHash,
      });

      const token = issueSessionToken(user);
      res.status(201).json({ token, user });
    } catch (error: any) {
      console.error('Register error:', error);
      res.status(500).json({ error: 'Gagal mendaftarkan akun baru.' });
    }
  });

  // Auth: Login with Email & Password
  app.post('/api/auth/login', async (req, res) => {
    try {
      const { email, password } = req.body ?? {};
      if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
        res.status(400).json({ error: 'Email dan kata sandi wajib diisi.' });
        return;
      }

      const existing = userRepo.findByEmail(email);
      if (!existing) {
        res.status(401).json({ error: 'Email atau kata sandi tidak sesuai.' });
        return;
      }

      if (!existing.password_hash) {
        res.status(400).json({
          error: 'Akun ini terdaftar melalui Google Sign-In. Silakan gunakan tombol Masuk dengan Google.',
        });
        return;
      }

      const valid = await verifyPassword(password, existing.password_hash);
      if (!valid) {
        res.status(401).json({ error: 'Email atau kata sandi tidak sesuai.' });
        return;
      }

      const user = toSafeUser(existing);
      const token = issueSessionToken(user);
      res.json({ token, user });
    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({ error: 'Terjadi gangguan saat memproses login.' });
    }
  });

  // Auth: Exchange verified Firebase Google ID Token for FairGrade session token
  app.post('/api/auth/google', async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const bodyToken = req.body?.idToken;
      const idToken =
        authHeader && authHeader.startsWith('Bearer ')
          ? authHeader.slice('Bearer '.length).trim()
          : typeof bodyToken === 'string'
            ? bodyToken.trim()
            : '';

      if (!idToken) {
        res.status(401).json({ error: 'Token autentikasi Google tidak ditemukan.' });
        return;
      }

      const decoded = await verifyGoogleFirebaseToken(idToken);
      if (!decoded.email) {
        res.status(400).json({ error: 'Akun Google tidak menyertakan alamat email.' });
        return;
      }

      const user = userRepo.upsertGoogleUser({
        googleUid: decoded.uid,
        email: decoded.email,
        fullName: decoded.name || decoded.email.split('@')[0],
      });

      const token = issueSessionToken(user);
      res.json({ token, user });
    } catch (error) {
      console.error('Google auth verification error:', error);
      res.status(401).json({ error: 'Verifikasi akun Google gagal. Silakan coba lagi.' });
    }
  });

  // Auth: Current Profile
  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.authUser });
  });

  app.patch('/api/auth/profile', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const { fullName, role, schoolName } = req.body ?? {};
      if (typeof fullName !== 'string' || fullName.trim().length < 2) {
        res.status(400).json({ error: 'Nama lengkap minimal 2 karakter.' });
        return;
      }
      const allowedRoles = ['Guru', 'Wali Kelas', 'Staf Kurikulum', 'Dosen'];
      const safeRole = typeof role === 'string' && allowedRoles.includes(role) ? role : req.authUser!.role;
      const safeSchool = typeof schoolName === 'string' ? schoolName.slice(0, 120) : '';

      const updated = userRepo.updateProfile(req.authUser!.id, {
        fullName,
        role: safeRole,
        schoolName: safeSchool,
      });

      if (!updated) {
        res.status(404).json({ error: 'Profil pengguna tidak ditemukan.' });
        return;
      }
      res.json({ user: updated });
    } catch (error) {
      console.error('Profile update error:', error);
      res.status(500).json({ error: 'Gagal memperbarui profil.' });
    }
  });

  // Grade Batches: List all saved batches for logged-in user
  app.get('/api/batches', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const batches = batchRepo.listByUser(req.authUser!.id);
      res.json({ batches });
    } catch (error) {
      console.error('List batches error:', error);
      res.status(500).json({ error: 'Gagal mengambil daftar sesi kelas.' });
    }
  });

  // Grade Batches: Get single batch with entries
  app.get('/api/batches/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const id = String(req.params.id);
      const data = batchRepo.getById(id, req.authUser!.id);
      if (!data) {
        res.status(404).json({ error: 'Sesi kelas tidak ditemukan.' });
        return;
      }
      res.json(data);
    } catch (error) {
      console.error('Get batch error:', error);
      res.status(500).json({ error: 'Gagal memuat detail sesi kelas.' });
    }
  });

  // Shared validator & server-authoritative recalculation before saving
  function validateAndComputeBatchPayload(body: any) {
    const className = typeof body?.className === 'string' ? body.className.trim() : '';
    const subjectName = typeof body?.subjectName === 'string' ? body.subjectName.trim() : '';
    const academicTerm = typeof body?.academicTerm === 'string' ? body.academicTerm.trim() : '';

    if (!className || className.length > 80) {
      return { error: 'Nama kelas wajib diisi (maksimal 80 karakter).' };
    }
    if (!subjectName || subjectName.length > 80) {
      return { error: 'Mata pelajaran wajib diisi (maksimal 80 karakter).' };
    }
    if (!Array.isArray(body?.rows) || body.rows.length === 0 || body.rows.length > 500) {
      return { error: 'Data siswa harus berisi antara 1 hingga 500 baris.' };
    }

    const rawRows: RawStudentRow[] = body.rows.map((r: any, idx: number) => ({
      id: typeof r?.id === 'string' ? r.id : `srv-${idx}`,
      nis: typeof r?.nis === 'string' ? r.nis.slice(0, 40) : String(idx + 1),
      studentName: typeof r?.studentName === 'string' ? r.studentName.slice(0, 120) : '',
      rawScore: String(r?.rawScore ?? r?.initialScore ?? ''),
    }));

    const result = calculateThreeTierCurve(rawRows, {
      kkm: Number(body?.config?.kkm),
      plafonRapor: Number(body?.config?.plafonRapor),
      plafonRemedial: Number(body?.config?.plafonRemedial),
      allow100: Boolean(body?.config?.allow100),
    });

    if (!result.isValid) {
      return {
        error: result.errors[0]?.message || 'Terdapat data siswa yang belum valid.',
      };
    }

    return {
      className,
      subjectName,
      academicTerm: academicTerm || 'Semester Ganjil 2026/2027',
      result,
    };
  }

  // Grade Batches: Create
  app.post('/api/batches', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const validated = validateAndComputeBatchPayload(req.body);
      if ('error' in validated) {
        res.status(400).json({ error: validated.error });
        return;
      }

      const { className, subjectName, academicTerm, result } = validated;
      const batch = batchRepo.create({
        userId: req.authUser!.id,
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
        entries: result.validRows.map((r) => ({
          rowOrder: r.rowOrder,
          nis: r.nis,
          studentName: r.studentName,
          initialScore: r.initialScore,
          finalScore: r.finalScore,
          tier: r.tier,
          diff: r.diff,
          systemNote: r.systemNote,
        })),
      });

      res.status(201).json({ batch });
    } catch (error) {
      console.error('Create batch error:', error);
      res.status(500).json({ error: 'Gagal menyimpan sesi penilaian.' });
    }
  });

  // Grade Batches: Update existing
  app.put('/api/batches/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const id = String(req.params.id);
      const validated = validateAndComputeBatchPayload(req.body);
      if ('error' in validated) {
        res.status(400).json({ error: validated.error });
        return;
      }

      const { className, subjectName, academicTerm, result } = validated;
      const batch = batchRepo.update(id, {
        userId: req.authUser!.id,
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
        entries: result.validRows.map((r) => ({
          rowOrder: r.rowOrder,
          nis: r.nis,
          studentName: r.studentName,
          initialScore: r.initialScore,
          finalScore: r.finalScore,
          tier: r.tier,
          diff: r.diff,
          systemNote: r.systemNote,
        })),
      });

      if (!batch) {
        res.status(404).json({ error: 'Sesi kelas tidak ditemukan atau bukan milik Anda.' });
        return;
      }
      res.json({ batch });
    } catch (error) {
      console.error('Update batch error:', error);
      res.status(500).json({ error: 'Gagal memperbarui sesi penilaian.' });
    }
  });

  // Grade Batches: Delete
  app.delete('/api/batches/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const id = String(req.params.id);
      const deleted = batchRepo.delete(id, req.authUser!.id);
      if (!deleted) {
        res.status(404).json({ error: 'Sesi kelas tidak ditemukan.' });
        return;
      }
      res.json({ ok: true });
    } catch (error) {
      console.error('Delete batch error:', error);
      res.status(500).json({ error: 'Gagal menghapus sesi kelas.' });
    }
  });

  // Aggregated Reporting Dashboard Summary
  app.get('/api/reports/summary', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const batches = batchRepo.listByUser(req.authUser!.id);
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

      res.json({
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
      });
    } catch (error) {
      console.error('Reports summary error:', error);
      res.status(500).json({ error: 'Gagal menyusun ringkasan pelaporan.' });
    }
  });

  // Mount Vite middleware in development, or serve static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FairGrade server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
