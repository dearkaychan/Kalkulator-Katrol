import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Calculator,
  CheckCircle2,
  Cloud,
  Download,
  HelpCircle,
  Laptop,
  LayoutDashboard,
  Menu,
  Plus,
  Settings,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { AccountModal } from './components/AccountModal';
import { DriveHelpModal } from './components/DriveHelpModal';
import { GradeWorkspace, WorkspaceBatchDraft } from './components/GradeWorkspace';
import { OfflineToolsModal } from './components/OfflineToolsModal';
import { ReportingDashboard } from './components/ReportingDashboard';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { usePWAInstall } from './hooks/usePWAInstall';
import {
  connectGoogleDrive,
  disconnectGoogleDrive,
  DriveAuthStatus,
  getDriveAuthStatus,
  subscribeDriveAuth,
} from './lib/googleDrive';
import {
  deleteBatchById,
  getBatchById,
  getReportingSummary,
  getTeacherProfile,
  ReportingAggregate,
  StoredBatch,
  TeacherProfile,
} from './lib/localStore';
import { createSampleDataset, DEFAULT_CONFIG } from './lib/threeTierEngine';

type NavView = 'workspace' | 'dashboard' | 'guide';

const EMPTY_AGGREGATE: ReportingAggregate = {
  totalBatches: 0,
  totalStudents: 0,
  weightedAvgInitial: 0,
  weightedAvgFinal: 0,
  avgPassInitial: 0,
  avgPassFinal: 0,
  tier1Total: 0,
  tier2Total: 0,
  tier3Total: 0,
  allRankSafe: true,
};

function createFreshDraft(): WorkspaceBatchDraft {
  return {
    batchId: null,
    className: 'X IPA 1',
    subjectName: 'Matematika Wajib',
    academicTerm: 'Semester Ganjil 2026/2027',
    config: DEFAULT_CONFIG,
    rows: createSampleDataset(),
  };
}

export default function App() {
  const [activeView, setActiveView] = useState<NavView>('workspace');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [offlineModalOpen, setOfflineModalOpen] = useState(false);
  const [driveHelpOpen, setDriveHelpOpen] = useState(false);

  const [teacherProfile, setTeacherProfile] = useState<TeacherProfile>(() => getTeacherProfile());
  const [aggregate, setAggregate] = useState<ReportingAggregate>(EMPTY_AGGREGATE);
  const [batches, setBatches] = useState<StoredBatch[]>([]);
  const [draft, setDraft] = useState<WorkspaceBatchDraft>(createFreshDraft);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [driveStatus, setDriveStatus] = useState<DriveAuthStatus>(() => getDriveAuthStatus());

  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isFileProtocol, install } = usePWAInstall();

  const notify = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  const refreshLocalData = useCallback(() => {
    setTeacherProfile(getTeacherProfile());
    const { summary, batches: list } = getReportingSummary();
    setAggregate(summary);
    setBatches(list);
  }, []);

  useEffect(() => {
    refreshLocalData();
  }, [refreshLocalData]);

  useEffect(() => {
    return subscribeDriveAuth((status) => setDriveStatus(status));
  }, []);

  const handleConnectDrive = useCallback(async () => {
    try {
      const status = await connectGoogleDrive();
      notify(
        'success',
        `Google Drive terhubung (${status.email || 'Akun Google'}). Backup & Restore otomatis aktif saat online.`
      );
    } catch (err: any) {
      const msg = String(err?.message || 'Gagal menghubungkan Google Drive.');
      notify('error', msg);
      if (/verifikasi|test users|domain|diblokir/i.test(msg)) {
        setDriveHelpOpen(true);
      }
    }
  }, [notify]);

  const handleDisconnectDrive = useCallback(async () => {
    await disconnectGoogleDrive();
    notify('success', 'Koneksi Google Drive diputus. Penyimpanan tetap berjalan secara lokal.');
  }, [notify]);

  // Register PWA Service Worker when running over http/https (never on file://)
  useEffect(() => {
    if (typeof window === 'undefined' || window.location.protocol === 'file:') {
      return;
    }
    import('virtual:pwa-register')
      .then(({ registerSW }) => {
        registerSW({ immediate: true });
      })
      .catch(() => {
        // Ignore in single-file or restricted environments
      });
  }, []);

  const handleOpenBatch = (batchId: string) => {
    const found = getBatchById(batchId);
    if (!found) {
      notify('error', 'Sesi kelas tidak ditemukan.');
      return;
    }
    setDraft({
      batchId: found.id,
      className: found.className,
      subjectName: found.subjectName,
      academicTerm: found.academicTerm,
      config: {
        kkm: found.kkm,
        plafonRapor: found.plafonRapor,
        plafonRemedial: found.plafonRemedial,
        allow100: found.allow100,
      },
      rows: found.entries.map((e) => ({
        id: e.id,
        nis: e.nis,
        studentName: e.studentName,
        rawScore: String(e.initialScore),
      })),
    });
    setActiveView('workspace');
    setMobileMenuOpen(false);
  };

  const handleCreateNewSession = () => {
    setDraft({
      batchId: null,
      className: '',
      subjectName: '',
      academicTerm: 'Semester Ganjil 2026/2027',
      config: DEFAULT_CONFIG,
      rows: createSampleDataset(),
    });
    setActiveView('workspace');
    setMobileMenuOpen(false);
  };

  const handleDeleteBatch = (batchId: string) => {
    deleteBatchById(batchId);
    if (draft.batchId === batchId) {
      setDraft((p) => ({ ...p, batchId: null }));
    }
    notify('success', 'Sesi kelas berhasil dihapus.');
    refreshLocalData();
  };

  const navItems: Array<{ id: NavView; label: string; icon: React.ReactNode }> = [
    {
      id: 'workspace',
      label: 'Kalkulator 3 Lapisan',
      icon: <Calculator className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'dashboard',
      label: 'Dashboard & Riwayat',
      icon: <LayoutDashboard className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'guide',
      label: 'Panduan Sistem',
      icon: <BookOpen className="w-4 h-4 shrink-0" />,
    },
  ];

  const currentTitle =
    activeView === 'dashboard'
      ? 'Dashboard Pelaporan & Riwayat'
      : activeView === 'workspace'
        ? draft.batchId
          ? `Sunting Sesi: ${draft.className || 'Tanpa Nama'}`
          : 'Kalkulator Katrol Nilai 3 Lapisan'
        : 'Panduan Metodologi 3 Lapisan';

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar (256px) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="h-16 px-6 flex items-center justify-between border-b border-slate-200">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            FairGrade
          </span>
        </div>

        <nav className="flex-1 p-4 space-y-1.5" aria-label="Navigasi Utama">
          {navItems.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                className={`w-full min-h-[42px] px-3.5 py-2 rounded-lg text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-blue-50 text-blue-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}

          <div className="pt-4 mt-4 border-t border-slate-100 space-y-1">
            <button
              type="button"
              onClick={() => setOfflineModalOpen(true)}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100 flex items-center gap-3 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Laptop className="w-4 h-4 shrink-0 text-blue-700" />
              <span className="truncate">Instal & Mode Offline</span>
            </button>
            <button
              type="button"
              onClick={() => setDriveHelpOpen(true)}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 flex items-center gap-3 transition-colors whitespace-nowrap cursor-pointer"
            >
              <HelpCircle className="w-4 h-4 shrink-0 text-slate-500" />
              <span className="truncate">Panduan Verifikasi Google</span>
            </button>
          </div>
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          {driveStatus.supported && (
            <div className="px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Cloud
                  className={`w-3.5 h-3.5 shrink-0 ${
                    driveStatus.connected ? 'text-emerald-600' : 'text-slate-400'
                  }`}
                />
                <span className="text-[11px] font-medium text-slate-700 truncate">
                  {driveStatus.connected
                    ? driveStatus.email || 'Drive Terhubung'
                    : driveStatus.needsReauth
                      ? 'Sambungkan Ulang Drive'
                      : 'Drive Belum Terhubung'}
                </span>
              </div>
              {!driveStatus.connected && (
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={handleConnectDrive}
                  className="text-[11px] font-semibold text-blue-700 hover:underline whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
                >
                  Hubungkan
                </button>
              )}
            </div>
          )}

          <div className="px-1">
            <p className="text-sm font-semibold text-slate-900 truncate">{teacherProfile.fullName}</p>
            <p className="text-xs text-slate-500 truncate">
              {teacherProfile.role}
              {teacherProfile.schoolName ? ` · ${teacherProfile.schoolName}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAccountOpen(true)}
            className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Ubah Profil Guru</span>
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full border-r border-slate-200 flex flex-col z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200">
              <span className="font-display text-base font-bold text-slate-900">FairGrade</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Tutup menu"
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => {
                const active = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveView(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-lg text-sm font-medium flex items-center gap-3 cursor-pointer ${
                      active ? 'bg-blue-50 text-blue-800' : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setOfflineModalOpen(true);
                }}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100 flex items-center gap-3 cursor-pointer"
              >
                <Laptop className="w-4 h-4 text-blue-700" />
                <span>Instal & Mode Offline</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setDriveHelpOpen(true);
                }}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 flex items-center gap-3 cursor-pointer"
              >
                <HelpCircle className="w-4 h-4 text-slate-500" />
                <span>Panduan Verifikasi Google</span>
              </button>
            </nav>
            <div className="p-4 border-t border-slate-200 space-y-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">{teacherProfile.fullName}</p>
                <p className="text-xs text-slate-500">{teacherProfile.role}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setAccountOpen(true);
                }}
                className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Ubah Profil Guru
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Viewport */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="sticky top-0 z-20 h-14 lg:h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu navigasi"
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-sm sm:text-base font-bold text-slate-900 truncate">
                {currentTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* Real-time Online / Offline Indicator */}
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap shrink-0 ${
                isOnline
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
              title={
                isOnline
                  ? 'Terhubung ke internet — sinkronisasi Google Drive tersedia'
                  : 'Mode Offline — semua fitur lokal aktif, Google Drive dinonaktifkan'
              }
            >
              {isOnline ? (
                <Wifi className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-amber-600" />
              )}
              <span>{isOnline ? 'Online' : 'Offline'}</span>
            </div>

            {/* Unified Install App Button (1-click install if available, or 3-step guide) */}
            {!isInstalled && !isFileProtocol && (
              <button
                type="button"
                onClick={async () => {
                  if (isInstallable) {
                    const ok = await install();
                    if (ok) {
                      notify('success', 'FairGrade terpasang dan siap dipakai offline.');
                      return;
                    }
                  }
                  setOfflineModalOpen(true);
                }}
                className="min-h-[38px] px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-blue-700" />
                <span className="hidden sm:inline">Instal Aplikasi</span>
                <span className="sm:hidden">Instal</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCreateNewSession}
              className="min-h-[38px] sm:min-h-[40px] px-3.5 sm:px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Sesi Baru</span>
            </button>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
          {activeView === 'workspace' && (
            <GradeWorkspace
              teacherProfile={teacherProfile}
              draft={draft}
              isOnline={isOnline}
              driveStatus={driveStatus}
              onConnectDrive={handleConnectDrive}
              onDisconnectDrive={handleDisconnectDrive}
              onOpenDriveHelp={() => setDriveHelpOpen(true)}
              onDataRestored={refreshLocalData}
              onDraftChange={setDraft}
              onSaved={(savedId, msg) => {
                setDraft((p) => ({ ...p, batchId: savedId }));
                notify('success', msg);
                refreshLocalData();
              }}
              onNotify={notify}
            />
          )}

          {activeView === 'dashboard' && (
            <ReportingDashboard
              loading={false}
              teacherProfile={teacherProfile}
              aggregate={aggregate}
              batches={batches}
              onOpenBatch={handleOpenBatch}
              onCreateNew={handleCreateNewSession}
              onDeleteBatch={handleDeleteBatch}
              onNotify={notify}
            />
          )}

          {activeView === 'guide' && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 max-w-4xl space-y-8">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-900">
                  Cara Kerja Sistem Katrol Nilai 3 Lapisan
                </h2>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                  Berbeda dengan rumus interpolasi Min-Max biasa yang menekan nilai atas dan berisiko menukar peringkat, FairGrade membagi kelas ke dalam tiga zona terisolasi sebelum melakukan kalkulasi.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                <div className="p-5 rounded-xl border border-slate-200 bg-slate-50">
                  <p className="text-xs font-semibold text-indigo-700">Lapisan 1 · Nilai Awal = 100</p>
                  <h3 className="font-display text-base font-bold text-slate-900 mt-1">
                    Nilai Sempurna / Puncak
                  </h3>
                  <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                    Dikeluarkan dari rumus interpolasi agar tidak menarik turun rentang nilai di bawahnya. Otomatis disesuaikan ke Plafon Rapor (default 98) atau tetap 100 bila diizinkan.
                  </p>
                </div>

                <div className="p-5 rounded-xl border border-slate-200 bg-slate-50">
                  <p className="text-xs font-semibold text-emerald-700">Lapisan 2 · KKM ≤ Nilai ≤ 99</p>
                  <h3 className="font-display text-base font-bold text-slate-900 mt-1">
                    Kelompok Lulus Murni
                  </h3>
                  <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                    Naik tipis proporsional mulai dari 1 poin di atas Plafon Remedial hingga Plafon Lapisan 2 (97 atau 99), dengan jaminan tidak pernah turun dari nilai aslinya.
                  </p>
                </div>

                <div className="p-5 rounded-xl border border-slate-200 bg-slate-50">
                  <p className="text-xs font-semibold text-amber-700">Lapisan 3 · Nilai &lt; KKM</p>
                  <h3 className="font-display text-base font-bold text-slate-900 mt-1">
                    Kelompok Remedial
                  </h3>
                  <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                    Diinterpolasikan dari batas bawah tepat di KKM hingga terkunci maksimal di Plafon Remedial (default 78) agar tidak menyalip siswa lulus murni.
                  </p>
                </div>
              </div>

              <div className="border-t border-slate-200 pt-6">
                <h3 className="font-display text-base font-bold text-slate-900 mb-3">
                  Simulasi Perbandingan (KKM = 75, Plafon Remedial = 78, Plafon Rapor = 98)
                </h3>
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left text-xs sm:text-sm border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2.5 px-4">Contoh Siswa</th>
                        <th className="py-2.5 px-4 text-right">Nilai Awal</th>
                        <th className="py-2.5 px-4">Zona Lapisan</th>
                        <th className="py-2.5 px-4 text-right">Nilai Akhir</th>
                        <th className="py-2.5 px-4">Keterangan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      <tr>
                        <td className="py-2.5 px-4 font-medium">Siswa A</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">40</td>
                        <td className="py-2.5 px-4 text-amber-700 font-medium">Lapisan 3 (Remedial)</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold">75</td>
                        <td className="py-2.5 px-4 text-slate-600">Dikatrol ke zona tuntas (batas bawah KKM)</td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-4 font-medium">Siswa B</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">70</td>
                        <td className="py-2.5 px-4 text-amber-700 font-medium">Lapisan 3 (Remedial)</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold">78</td>
                        <td className="py-2.5 px-4 text-slate-600">Dikatrol ke zona tuntas (maksimal 78)</td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-4 font-medium">Siswa C</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">80</td>
                        <td className="py-2.5 px-4 text-emerald-700 font-medium">Lapisan 2 (Lulus Murni)</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold">83</td>
                        <td className="py-2.5 px-4 text-slate-600">Naik tipis proporsional (di atas zona remedial)</td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-4 font-medium">Siswa D</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">95</td>
                        <td className="py-2.5 px-4 text-emerald-700 font-medium">Lapisan 2 (Lulus Murni)</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold">97</td>
                        <td className="py-2.5 px-4 text-slate-600">Naik tipis proporsional (di bawah nilai puncak)</td>
                      </tr>
                      <tr>
                        <td className="py-2.5 px-4 font-medium">Siswa E</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">100</td>
                        <td className="py-2.5 px-4 text-indigo-700 font-medium">Lapisan 1 (Puncak)</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold">98</td>
                        <td className="py-2.5 px-4 text-slate-600">Disesuaikan batas maksimal sistem rapor (98)</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-4 right-4 z-50 max-w-sm px-4 py-3 rounded-xl border shadow-lg flex items-center gap-3 text-sm font-medium transition-opacity duration-150 ${
            toast.type === 'success'
              ? 'bg-white border-emerald-200 text-slate-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <CheckCircle2
            className={`w-4 h-4 shrink-0 ${
              toast.type === 'success' ? 'text-emerald-600' : 'text-red-600'
            }`}
          />
          <span className="flex-1">{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Tutup notifikasi"
            className="text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <AccountModal
        open={accountOpen}
        profile={teacherProfile}
        onProfileSaved={(updated) => setTeacherProfile(updated)}
        onClose={() => setAccountOpen(false)}
        onNotify={notify}
      />

      <OfflineToolsModal
        open={offlineModalOpen}
        onClose={() => setOfflineModalOpen(false)}
        onDataRestored={refreshLocalData}
        onNotify={notify}
      />

      <DriveHelpModal
        open={driveHelpOpen}
        onClose={() => setDriveHelpOpen(false)}
      />
    </div>
  );
}
