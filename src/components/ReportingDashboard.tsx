import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Cloud,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { getBatchById, ReportingAggregate, StoredBatch, TeacherProfile } from '../lib/localStore';
import { exportResultsPdf, exportResultsXlsx } from '../lib/spreadsheet';
import { calculateThreeTierCurve, RawStudentRow } from '../lib/threeTierEngine';

export type SavedBatchSummary = StoredBatch;
export type { ReportingAggregate };

interface ReportingDashboardProps {
  loading: boolean;
  teacherProfile: TeacherProfile;
  aggregate: ReportingAggregate;
  batches: SavedBatchSummary[];
  onOpenBatch: (batchId: string) => void;
  onCreateNew: () => void;
  onDeleteBatch: (batchId: string) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export function ReportingDashboard({
  loading,
  teacherProfile,
  aggregate,
  batches,
  onOpenBatch,
  onCreateNew,
  onDeleteBatch,
  onNotify,
}: ReportingDashboardProps) {
  const [search, setSearch] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);

  const filteredBatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return batches;
    return batches.filter(
      (b) =>
        b.className.toLowerCase().includes(q) ||
        b.subjectName.toLowerCase().includes(q) ||
        b.academicTerm.toLowerCase().includes(q)
    );
  }, [batches, search]);

  const tierTotalSum = Math.max(
    1,
    aggregate.tier1Total + aggregate.tier2Total + aggregate.tier3Total
  );
  const tier1Pct = Math.round((aggregate.tier1Total / tierTotalSum) * 100);
  const tier2Pct = Math.round((aggregate.tier2Total / tierTotalSum) * 100);
  const tier3Pct = Math.max(0, 100 - tier1Pct - tier2Pct);

  const handleDirectExport = (batchId: string, format: 'xlsx' | 'pdf') => {
    setExportingId(batchId);
    try {
      const batch = getBatchById(batchId);
      if (!batch) {
        throw new Error('Sesi kelas tidak ditemukan.');
      }
      const rawRows: RawStudentRow[] = batch.entries.map((e) => ({
        id: e.id,
        nis: e.nis,
        studentName: e.studentName,
        rawScore: String(e.initialScore),
      }));
      const result = calculateThreeTierCurve(rawRows, {
        kkm: batch.kkm,
        plafonRapor: batch.plafonRapor,
        plafonRemedial: batch.plafonRemedial,
        allow100: batch.allow100,
      });
      const meta = {
        className: batch.className,
        subjectName: batch.subjectName,
        academicTerm: batch.academicTerm,
        teacherName: teacherProfile.fullName,
        schoolName: teacherProfile.schoolName,
      };
      if (format === 'xlsx') {
        exportResultsXlsx(meta, result);
        onNotify('success', `Excel untuk ${meta.className} berhasil diunduh.`);
      } else {
        exportResultsPdf(meta, result);
        onNotify('success', `Laporan PDF untuk ${meta.className} berhasil diunduh.`);
      }
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengekspor laporan.');
    } finally {
      setExportingId(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top KPI Summary */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Total Sesi Tersimpan</p>
          <p className="mt-2 font-mono tabular-nums text-2xl sm:text-3xl font-bold text-slate-900">
            {aggregate.totalBatches}
          </p>
          <p className="text-xs text-slate-500 mt-1">Kelas & mata pelajaran</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Total Siswa Terproses</p>
          <p className="mt-2 font-mono tabular-nums text-2xl sm:text-3xl font-bold text-slate-900">
            {aggregate.totalStudents}
          </p>
          <p className="text-xs text-slate-500 mt-1">Akumulasi seluruh sesi</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Rata-Rata Nilai Global</p>
          <div className="mt-2 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-sm text-slate-400">{aggregate.weightedAvgInitial}</span>
            <span className="text-slate-400">→</span>
            <span className="text-2xl sm:text-3xl font-bold text-slate-900">
              {aggregate.weightedAvgFinal}
            </span>
          </div>
          <p className="text-xs text-emerald-700 font-mono tabular-nums mt-1">
            +{Math.round((aggregate.weightedAvgFinal - aggregate.weightedAvgInitial) * 100) / 100} poin
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Rata-Rata Ketuntasan</p>
          <div className="mt-2 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-sm text-slate-400">{aggregate.avgPassInitial}%</span>
            <span className="text-slate-400">→</span>
            <span className="text-2xl sm:text-3xl font-bold text-emerald-700">
              {aggregate.avgPassFinal}%
            </span>
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>{aggregate.allRankSafe ? 'Semua Sesi Peringkat Aman' : 'Audit Aktif'}</span>
          </div>
        </div>
      </section>

      {batches.length === 0 ? (
        <section className="bg-white border border-slate-200 rounded-xl py-16 px-6 text-center">
          <h2 className="font-display text-lg font-bold text-slate-900">
            Belum ada riwayat sesi penilaian tersimpan
          </h2>
          <p className="text-sm text-slate-500 mt-2 max-w-md mx-auto leading-relaxed">
            Mulai sesi katrol nilai kelas pertama Anda untuk melihat grafik perbandingan antar kelas, proporsi 3 lapisan, dan arsip e-Rapor di dashboard ini.
          </p>
          <button
            type="button"
            onClick={onCreateNew}
            className="mt-6 min-h-[44px] px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Sesi Katrol Pertama</span>
          </button>
        </section>
      ) : (
        <>
          {/* Informative Visual Analytics */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Per-Class Avg Comparison */}
            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900">
                    Perbandingan Rata-Rata Nilai per Kelas
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Menampilkan hingga 6 sesi terbaru (Awal vs Akhir setelah katrol 3 lapisan).
                  </p>
                </div>
                <div className="flex items-center gap-4 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 inline-block" />
                    Awal
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-blue-700 inline-block" />
                    Akhir
                  </span>
                </div>
              </div>

              <div className="space-y-4">
                {batches.slice(0, 6).map((b) => (
                  <div key={b.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="font-medium text-slate-800 truncate">
                        {b.className} <span className="text-slate-400">·</span>{' '}
                        <span className="text-slate-500">{b.subjectName}</span>
                      </div>
                      <div className="font-mono tabular-nums text-slate-700 shrink-0">
                        {b.avgInitial} → <strong className="text-slate-900">{b.avgFinal}</strong>{' '}
                        <span className="text-emerald-700">({b.passRateFinal}% tuntas)</span>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-slate-300 rounded-full"
                          style={{ width: `${Math.min(100, b.avgInitial)}%` }}
                        />
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-blue-700 rounded-full"
                          style={{ width: `${Math.min(100, b.avgFinal)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Global 3-Tier Proportion */}
            <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Komposisi 3 Lapisan Global
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Sebaran siswa dari seluruh sesi yang tersimpan.
                </p>

                {/* Stacked Bar */}
                <div className="mt-6 h-4 w-full rounded-full overflow-hidden flex bg-slate-100">
                  {aggregate.tier3Total > 0 && (
                    <div
                      className="bg-amber-500 h-full"
                      style={{ width: `${tier3Pct}%` }}
                      title={`Lapisan 3: ${tier3Pct}%`}
                    />
                  )}
                  {aggregate.tier2Total > 0 && (
                    <div
                      className="bg-emerald-600 h-full"
                      style={{ width: `${tier2Pct}%` }}
                      title={`Lapisan 2: ${tier2Pct}%`}
                    />
                  )}
                  {aggregate.tier1Total > 0 && (
                    <div
                      className="bg-indigo-700 h-full"
                      style={{ width: `${tier1Pct}%` }}
                      title={`Lapisan 1: ${tier1Pct}%`}
                    />
                  )}
                </div>

                <div className="mt-6 space-y-3.5">
                  <div className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2">
                      <span className="w-3 h-3 rounded-xs bg-indigo-700 shrink-0" />
                      <span className="text-slate-700">Lapisan 1 (Puncak 100)</span>
                    </div>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {aggregate.tier1Total} ({tier1Pct}%)
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2">
                      <span className="w-3 h-3 rounded-xs bg-emerald-600 shrink-0" />
                      <span className="text-slate-700">Lapisan 2 (Lulus Murni)</span>
                    </div>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {aggregate.tier2Total} ({tier2Pct}%)
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2">
                      <span className="w-3 h-3 rounded-xs bg-amber-500 shrink-0" />
                      <span className="text-slate-700">Lapisan 3 (Remedial)</span>
                    </div>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {aggregate.tier3Total} ({tier3Pct}%)
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-100 text-xs text-slate-500 leading-relaxed">
                Seluruh kelompok remedial dikatrol proporsional tanpa melewati plafon agar prestasi siswa Lapisan 2 tetap terlindungi.
              </div>
            </div>
          </section>

          {/* Saved History Table / Mobile Cards */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Riwayat Sesi Penilaian Kelas
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Buka kembali sesi untuk menyunting aturan, atau unduh ulang file Excel dan PDF.
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari kelas, mapel, atau semester..."
                  className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-sm rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            {/* Desktop Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                    <th className="py-3 px-5">Kelas & Mata Pelajaran</th>
                    <th className="py-3 px-4">Aturan (KKM / Rem / Rapor)</th>
                    <th className="py-3 px-4 text-right">Siswa</th>
                    <th className="py-3 px-4 text-right">Rata-Rata</th>
                    <th className="py-3 px-4 text-right">Ketuntasan</th>
                    <th className="py-3 px-4">Audit</th>
                    <th className="py-3 px-5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredBatches.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-5">
                        <p className="font-semibold text-slate-900">
                          {b.className} · {b.subjectName}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span>
                            {b.academicTerm} · Diperbarui {new Date(b.updatedAt).toLocaleDateString('id-ID')}
                          </span>
                          {b.driveSyncedAt && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                                <Cloud className="w-3 h-3" />
                                Tersinkron Drive
                              </span>
                            </>
                          )}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-700">
                        KKM {b.kkm} · Rem {b.plafonRemedial} · Rapor {b.allow100 ? 100 : b.plafonRapor}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-800">
                        {b.studentCount}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-800">
                        {b.avgInitial} → <strong>{b.avgFinal}</strong>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                        {b.passRateFinal}%
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        {b.rankSafe ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Peringkat Aman
                          </span>
                        ) : (
                          <span className="text-amber-700 font-medium">Tinjau</span>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenBatch(b.id)}
                            className="px-2.5 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <FolderOpen className="w-3.5 h-3.5 text-blue-700" />
                            <span>Buka</span>
                          </button>
                          <button
                            type="button"
                            disabled={exportingId === b.id}
                            onClick={() => handleDirectExport(b.id, 'xlsx')}
                            aria-label={`Ekspor Excel ${b.className}`}
                            className="p-1.5 rounded-md border border-slate-200 hover:bg-slate-100 text-emerald-700 cursor-pointer disabled:opacity-50"
                          >
                            <FileSpreadsheet className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={exportingId === b.id}
                            onClick={() => handleDirectExport(b.id, 'pdf')}
                            aria-label={`Ekspor PDF ${b.className}`}
                            className="p-1.5 rounded-md border border-slate-200 hover:bg-slate-100 text-red-700 cursor-pointer disabled:opacity-50"
                          >
                            <FileText className="w-4 h-4" />
                          </button>

                          {confirmDeleteId === b.id ? (
                            <div className="inline-flex items-center gap-1 ml-1">
                              <button
                                type="button"
                                onClick={async () => {
                                  await onDeleteBatch(b.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="px-2 py-1 rounded bg-red-600 hover:bg-red-700 text-white text-xs font-medium cursor-pointer"
                              >
                                Hapus
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 rounded border border-slate-300 text-xs text-slate-600 cursor-pointer"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(b.id)}
                              aria-label={`Hapus sesi ${b.className}`}
                              className="p-1.5 rounded-md text-slate-400 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile & Tablet Cards */}
            <div className="lg:hidden divide-y divide-slate-200">
              {filteredBatches.map((b) => (
                <div key={b.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-sm text-slate-900">
                        {b.className} · {b.subjectName}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {b.academicTerm} · {b.studentCount} siswa
                        {b.driveSyncedAt ? ' · Tersinkron Drive' : ''}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums text-xs font-semibold text-emerald-700 shrink-0">
                      {b.passRateFinal}% tuntas
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 border border-slate-200 rounded-lg p-2.5 font-mono tabular-nums">
                    <div>
                      <span className="text-slate-500 block font-sans">Rata-Rata</span>
                      <span className="text-slate-900 font-semibold">
                        {b.avgInitial} → {b.avgFinal}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block font-sans">Aturan</span>
                      <span className="text-slate-900">
                        KKM {b.kkm} / Rapor {b.allow100 ? 100 : b.plafonRapor}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onOpenBatch(b.id)}
                      className="min-h-[40px] px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>Buka Sesi</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={exportingId === b.id}
                        onClick={() => handleDirectExport(b.id, 'xlsx')}
                        className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                        <span>Excel</span>
                      </button>
                      <button
                        type="button"
                        disabled={exportingId === b.id}
                        onClick={() => handleDirectExport(b.id, 'pdf')}
                        className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5 text-red-700" />
                        <span>PDF</span>
                      </button>

                      {confirmDeleteId === b.id ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteBatch(b.id);
                            setConfirmDeleteId(null);
                          }}
                          className="min-h-[40px] px-3 py-2 rounded-lg bg-red-600 text-white text-xs font-medium cursor-pointer"
                        >
                          Konfirmasi Hapus
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(b.id)}
                          aria-label={`Hapus ${b.className}`}
                          className="min-h-[40px] p-2.5 rounded-lg border border-slate-200 text-slate-500 hover:text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
