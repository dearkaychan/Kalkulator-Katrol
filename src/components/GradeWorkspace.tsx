import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardPaste,
  Cloud,
  CloudOff,
  Download,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Table as TableIcon,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  downloadCloudBackupJson,
  DriveAuthStatus,
  findCloudBackupFile,
  uploadCloudBackupJson,
  uploadSessionExcelToDrive,
} from '../lib/googleDrive';
import {
  exportBackupJson,
  importBackupJson,
  saveBatch,
  TeacherProfile,
  updateBatchDriveMeta,
} from '../lib/localStore';
import {
  buildResultsXlsxArrayBuffer,
  downloadTemplateXlsx,
  exportResultsPdf,
  exportResultsXlsx,
  ParsedWorkbookResult,
  parseSpreadsheetWorkbook,
} from '../lib/spreadsheet';
import {
  CalculatedStudentRow,
  calculateThreeTierCurve,
  createSampleDataset,
  CurveConfig,
  DEFAULT_CONFIG,
  normalizeConfig,
  parsePastedSpreadsheetText,
  RawStudentRow,
} from '../lib/threeTierEngine';
import { ScoreDistributionChart, TierMappingChart } from './CurveCharts';

export interface WorkspaceBatchDraft {
  batchId: string | null;
  className: string;
  subjectName: string;
  academicTerm: string;
  config: CurveConfig;
  rows: RawStudentRow[];
}

interface DriveOverwritePrompt {
  batchId: string;
  className: string;
  existingFileId: string;
  existingFileName: string;
  newFileName: string;
  arrayBuffer: ArrayBuffer;
  description: string;
}

interface GradeWorkspaceProps {
  teacherProfile: TeacherProfile;
  draft: WorkspaceBatchDraft;
  isOnline: boolean;
  driveStatus: DriveAuthStatus;
  onConnectDrive: () => Promise<void>;
  onDisconnectDrive: () => Promise<void>;
  onOpenDriveHelp: () => void;
  onDataRestored: () => void;
  onDraftChange: React.Dispatch<React.SetStateAction<WorkspaceBatchDraft>>;
  onSaved: (batchId: string, message: string) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

function GoogleGIcon() {
  return (
    <svg
      version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      className="w-4 h-4 shrink-0"
      aria-hidden="true"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

export function GradeWorkspace({
  teacherProfile,
  draft,
  isOnline,
  driveStatus,
  onConnectDrive,
  onDisconnectDrive,
  onOpenDriveHelp,
  onDataRestored,
  onDraftChange,
  onSaved,
  onNotify,
}: GradeWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<'table' | 'charts'>('table');
  const [tierFilter, setTierFilter] = useState<'all' | '1' | '2' | '3' | 'errors'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [saving, setSaving] = useState(false);
  const [connectingDrive, setConnectingDrive] = useState(false);
  const [syncingBackup, setSyncingBackup] = useState(false);
  const [restoringDrive, setRestoringDrive] = useState(false);

  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [driveOverwritePrompt, setDriveOverwritePrompt] = useState<DriveOverwritePrompt | null>(null);
  const [uploadingDriveConfirm, setUploadingDriveConfirm] = useState(false);
  const [driveBackupConfirm, setDriveBackupConfirm] = useState<{
    existingFileId: string;
    modifiedTime?: string;
    jsonText: string;
  } | null>(null);
  const [driveRestoreConfirm, setDriveRestoreConfirm] = useState<{
    modifiedTime?: string;
    jsonText: string;
    batchCount: number;
    teacherName?: string;
  } | null>(null);

  const [importedWorkbook, setImportedWorkbook] = useState<ParsedWorkbookResult | null>(null);
  const [selectedSheetName, setSelectedSheetName] = useState<string>('');
  const [selectedScoreColIndex, setSelectedScoreColIndex] = useState<number>(0);

  const result = useMemo(
    () => calculateThreeTierCurve(draft.rows, draft.config),
    [draft.rows, draft.config]
  );

  const calculatedById = useMemo(() => {
    const map = new Map<string, CalculatedStudentRow>();
    result.validRows.forEach((r) => map.set(r.id, r));
    return map;
  }, [result.validRows]);

  const errorsByRowId = useMemo(() => {
    const map = new Map<string, { studentName?: string; rawScore?: string }>();
    result.errors.forEach((err) => {
      const existing = map.get(err.rowId) || {};
      existing[err.field] = err.message;
      map.set(err.rowId, existing);
    });
    return map;
  }, [result.errors]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return draft.rows.filter((row) => {
      const calc = calculatedById.get(row.id);
      const hasErr = errorsByRowId.has(row.id);

      if (tierFilter === 'errors' && !hasErr) return false;
      if (tierFilter === '1' && calc?.tier !== 1) return false;
      if (tierFilter === '2' && calc?.tier !== 2) return false;
      if (tierFilter === '3' && calc?.tier !== 3) return false;

      if (q) {
        return (
          row.studentName.toLowerCase().includes(q) ||
          row.nis.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [draft.rows, calculatedById, errorsByRowId, tierFilter, searchQuery]);

  // Direct keyboard input state (unblocked while focused, synced on blur / Enter / slider change)
  const [focusedField, setFocusedField] = useState<'kkm' | 'rem' | 'rapor' | null>(null);
  const [kkmDraft, setKkmDraft] = useState(String(result.config.kkm));
  const [remDraft, setRemDraft] = useState(String(result.config.plafonRemedial));
  const [raporDraft, setRaporDraft] = useState(String(result.summary.effectivePlafonRapor));

  useEffect(() => {
    if (focusedField !== 'kkm') {
      setKkmDraft(String(result.config.kkm));
    }
    if (focusedField !== 'rem') {
      setRemDraft(String(result.config.plafonRemedial));
    }
    if (focusedField !== 'rapor') {
      setRaporDraft(String(result.summary.effectivePlafonRapor));
    }
  }, [
    focusedField,
    result.config.kkm,
    result.config.plafonRemedial,
    result.summary.effectivePlafonRapor,
  ]);

  const updateConfigField = (patch: Partial<CurveConfig>) => {
    onDraftChange((prev) => {
      const next = { ...prev.config, ...patch };
      // When KKM is adjusted, preserve the existing remedial buffer above KKM so Lapisan 3 scores remain proportional
      if (patch.kkm !== undefined && patch.plafonRemedial === undefined) {
        const currentSpread = Math.max(3, prev.config.plafonRemedial - prev.config.kkm);
        next.plafonRemedial = patch.kkm + currentSpread;
      }
      return {
        ...prev,
        config: normalizeConfig(next),
      };
    });
  };

  const handleNumericChange = (field: 'kkm' | 'rem' | 'rapor', rawValue: string) => {
    const digitsOnly = rawValue.replace(/[^0-9]/g, '').slice(0, 3);
    if (field === 'kkm') {
      setKkmDraft(digitsOnly);
      if (digitsOnly !== '') {
        const num = Number(digitsOnly);
        if (num >= 30 && num <= result.summary.effectivePlafonRapor - 3) {
          updateConfigField({ kkm: num });
        }
      }
    } else if (field === 'rem') {
      setRemDraft(digitsOnly);
      if (digitsOnly !== '') {
        const num = Number(digitsOnly);
        if (num >= result.config.kkm && num <= result.summary.effectivePlafonRapor - 2) {
          updateConfigField({ plafonRemedial: num });
        }
      }
    } else {
      setRaporDraft(digitsOnly);
      if (digitsOnly !== '') {
        const num = Number(digitsOnly);
        if (num >= Math.max(result.config.kkm + 3, 78) && num <= 100) {
          updateConfigField({ plafonRapor: num });
        }
      }
    }
  };

  const commitNumericField = (field: 'kkm' | 'rem' | 'rapor') => {
    setFocusedField(null);
    if (field === 'kkm') {
      const num = Number(kkmDraft);
      if (kkmDraft.trim() === '' || !Number.isFinite(num)) {
        setKkmDraft(String(result.config.kkm));
        return;
      }
      const nextSpread = Math.max(3, result.config.plafonRemedial - result.config.kkm);
      const normalized = normalizeConfig({
        ...result.config,
        kkm: num,
        plafonRemedial: num + nextSpread,
      });
      onDraftChange((prev) => ({ ...prev, config: normalized }));
      setKkmDraft(String(normalized.kkm));
      setRemDraft(String(normalized.plafonRemedial));
    } else if (field === 'rem') {
      const num = Number(remDraft);
      if (remDraft.trim() === '' || !Number.isFinite(num)) {
        setRemDraft(String(result.config.plafonRemedial));
        return;
      }
      const normalized = normalizeConfig({ ...result.config, plafonRemedial: num });
      onDraftChange((prev) => ({ ...prev, config: normalized }));
      setRemDraft(String(normalized.plafonRemedial));
    } else {
      const num = Number(raporDraft);
      if (raporDraft.trim() === '' || !Number.isFinite(num)) {
        setRaporDraft(String(result.summary.effectivePlafonRapor));
        return;
      }
      const normalized = normalizeConfig({ ...result.config, plafonRapor: num });
      onDraftChange((prev) => ({ ...prev, config: normalized }));
      setRaporDraft(String(normalized.allow100 ? 100 : normalized.plafonRapor));
    }
  };

  const updateRowField = (rowId: string, field: keyof RawStudentRow, value: string) => {
    onDraftChange((prev) => ({
      ...prev,
      rows: prev.rows.map((r) => (r.id === rowId ? { ...r, [field]: value } : r)),
    }));
  };

  const addRow = () => {
    setConfirmDeleteAll(false);
    onDraftChange((prev) => ({
      ...prev,
      rows: [
        ...prev.rows,
        {
          id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          nis: String(prev.rows.length + 1),
          studentName: '',
          rawScore: '',
        },
      ],
    }));
  };

  const removeRow = (rowId: string) => {
    onDraftChange((prev) => ({
      ...prev,
      rows: prev.rows.filter((r) => r.id !== rowId),
    }));
  };

  const handleDeleteAllStudents = () => {
    onDraftChange((prev) => ({ ...prev, rows: [] }));
    setConfirmDeleteAll(false);
    setImportedWorkbook(null);
    setTierFilter('all');
    setSearchQuery('');
    onNotify('success', 'Seluruh siswa berhasil dihapus dari lembar kerja.');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const workbookResult = await parseSpreadsheetWorkbook(file);
      const chosenSheet =
        workbookResult.sheets.find((s) => s.sheetName === workbookResult.defaultSheetName) ||
        workbookResult.sheets[0];

      setImportedWorkbook(workbookResult);
      setSelectedSheetName(chosenSheet.sheetName);
      setSelectedScoreColIndex(chosenSheet.defaultScoreColIndex);
      setConfirmDeleteAll(false);
      setTierFilter('all');

      onDraftChange((prev) => ({
        ...prev,
        className: prev.className.trim() ? prev.className : chosenSheet.detectedClassName || prev.className,
        subjectName: prev.subjectName.trim()
          ? prev.subjectName
          : chosenSheet.detectedSubjectName || prev.subjectName,
        rows: chosenSheet.rows,
      }));

      onNotify(
        'success',
        `Berhasil mengimpor ${chosenSheet.rows.length} siswa dari ${file.name} (kolom "${chosenSheet.scoreColumns[0]?.label || 'Nilai'}").`
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal membaca file Excel/CSV.');
    }
  };

  const handleSwitchSheet = (sheetName: string) => {
    if (!importedWorkbook) return;
    const sheet = importedWorkbook.sheets.find((s) => s.sheetName === sheetName);
    if (!sheet) return;
    setSelectedSheetName(sheet.sheetName);
    setSelectedScoreColIndex(sheet.defaultScoreColIndex);
    onDraftChange((prev) => ({ ...prev, rows: sheet.rows }));
  };

  const handleSwitchScoreColumn = (colIndex: number) => {
    if (!importedWorkbook) return;
    const sheet = importedWorkbook.sheets.find((s) => s.sheetName === selectedSheetName);
    const col = sheet?.scoreColumns.find((c) => c.colIndex === colIndex);
    if (!col) return;
    setSelectedScoreColIndex(col.colIndex);
    onDraftChange((prev) => ({ ...prev, rows: col.rows }));
  };

  const pastedPreview = useMemo(() => parsePastedSpreadsheetText(pasteText), [pasteText]);

  const applyPastedRows = () => {
    if (pastedPreview.length === 0) {
      onNotify('error', 'Tempel minimal 1 baris data nilai siswa terlebih dahulu.');
      return;
    }
    setImportedWorkbook(null);
    setConfirmDeleteAll(false);
    onDraftChange((prev) => ({ ...prev, rows: pastedPreview }));
    setPasteOpen(false);
    setPasteText('');
    onNotify('success', `${pastedPreview.length} baris berhasil dimuat dari papan klip.`);
  };

  const handleLoadSample = () => {
    setImportedWorkbook(null);
    setConfirmDeleteAll(false);
    onDraftChange((prev) => ({
      ...prev,
      className: prev.className || 'X IPA 1',
      subjectName: prev.subjectName || 'Matematika Wajib',
      config: DEFAULT_CONFIG,
      rows: createSampleDataset(),
    }));
    onNotify('success', 'Data simulasi 12 siswa berhasil dimuat.');
  };

  const handleConnectDriveClick = async () => {
    if (!isOnline) {
      onNotify('error', 'Koneksi internet diperlukan untuk menghubungkan Google Drive.');
      return;
    }
    setConnectingDrive(true);
    try {
      await onConnectDrive();
    } finally {
      setConnectingDrive(false);
    }
  };

  const handleBackupAllToDrive = async () => {
    if (!isOnline) {
      onNotify('error', 'Koneksi internet diperlukan untuk melakukan Backup ke Google Drive.');
      return;
    }
    setSyncingBackup(true);
    try {
      const jsonText = exportBackupJson();
      const existing = await findCloudBackupFile();
      if (existing.exists && existing.fileId) {
        setDriveBackupConfirm({
          existingFileId: existing.fileId,
          modifiedTime: existing.modifiedTime,
          jsonText,
        });
        return;
      }
      await uploadCloudBackupJson(jsonText);
      onNotify('success', 'Seluruh sesi kelas berhasil dicadangkan ke Google Drive.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mencadangkan data ke Google Drive.');
    } finally {
      setSyncingBackup(false);
    }
  };

  const handleConfirmBackupOverwrite = async () => {
    if (!driveBackupConfirm) return;
    setSyncingBackup(true);
    try {
      await uploadCloudBackupJson(driveBackupConfirm.jsonText, driveBackupConfirm.existingFileId);
      setDriveBackupConfirm(null);
      onNotify('success', 'Cadangan lengkap di Google Drive berhasil diperbarui.');
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal memperbarui cadangan di Google Drive.');
    } finally {
      setSyncingBackup(false);
    }
  };

  const handleRestoreFromDrive = async () => {
    if (!isOnline) {
      onNotify('error', 'Koneksi internet diperlukan untuk memulihkan data dari Google Drive.');
      return;
    }
    setRestoringDrive(true);
    try {
      const existing = await findCloudBackupFile();
      if (!existing.exists || !existing.fileId) {
        onNotify(
          'error',
          'Belum ditemukan file cadangan (FairGrade_Cloud_Backup.json) di folder Google Drive Anda.'
        );
        return;
      }
      const jsonText = await downloadCloudBackupJson(existing.fileId);
      const parsed = JSON.parse(jsonText);
      const batchCount = Array.isArray(parsed?.batches) ? parsed.batches.length : 0;
      const teacherName =
        typeof parsed?.profile?.fullName === 'string' ? parsed.profile.fullName : undefined;
      setDriveRestoreConfirm({
        modifiedTime: existing.modifiedTime,
        jsonText,
        batchCount,
        teacherName,
      });
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal membaca cadangan dari Google Drive.');
    } finally {
      setRestoringDrive(false);
    }
  };

  const handleConfirmRestoreFromDrive = () => {
    if (!driveRestoreConfirm) return;
    try {
      const { importedCount } = importBackupJson(driveRestoreConfirm.jsonText);
      setDriveRestoreConfirm(null);
      onDataRestored();
      onNotify('success', `${importedCount} sesi kelas berhasil dipulihkan dari Google Drive.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Format file cadangan di Google Drive tidak valid.');
    }
  };

  const handleSaveToDb = async () => {
    if (!draft.className.trim() || !draft.subjectName.trim()) {
      onNotify('error', 'Lengkapi Nama Kelas dan Mata Pelajaran sebelum menyimpan.');
      return;
    }
    if (!result.isValid) {
      onNotify('error', 'Perbaiki seluruh baris nilai yang bermasalah sebelum menyimpan.');
      return;
    }

    setSaving(true);
    try {
      const isUpdate = Boolean(draft.batchId);
      const saved = saveBatch({
        batchId: draft.batchId,
        className: draft.className.trim(),
        subjectName: draft.subjectName.trim(),
        academicTerm: draft.academicTerm.trim() || 'Semester Ganjil 2026/2027',
        config: result.config,
        rows: draft.rows,
      });

      // If Google Drive is connected and device is online, auto-upload Excel copy
      if (driveStatus.connected && isOnline) {
        const meta = {
          className: saved.className,
          subjectName: saved.subjectName,
          academicTerm: saved.academicTerm,
          teacherName: teacherProfile.fullName,
          schoolName: teacherProfile.schoolName,
        };
        const { arrayBuffer, fileName } = buildResultsXlsxArrayBuffer(meta, result);
        const description = `Kelas ${saved.className} - ${saved.subjectName} (${saved.academicTerm}) | KKM ${saved.kkm}, Rata-rata ${saved.avgInitial} -> ${saved.avgFinal}`;

        if (saved.driveFileId) {
          // Require explicit user confirmation before overwriting an existing file on Google Drive
          onSaved(saved.id, `Sesi ${saved.className} tersimpan di perangkat.`);
          setDriveOverwritePrompt({
            batchId: saved.id,
            className: saved.className,
            existingFileId: saved.driveFileId,
            existingFileName: saved.driveFileName || fileName,
            newFileName: fileName,
            arrayBuffer,
            description,
          });
          return;
        }

        try {
          const uploaded = await uploadSessionExcelToDrive({
            fileName,
            arrayBuffer,
            description,
          });
          updateBatchDriveMeta(saved.id, {
            driveFileId: uploaded.fileId,
            driveFileName: uploaded.fileName,
            driveSyncedAt: new Date().toISOString(),
            driveWebViewLink: uploaded.webViewLink,
          });
          onSaved(
            saved.id,
            `Sesi ${saved.className} tersimpan lokal & otomatis terunggah ke Google Drive.`
          );
          return;
        } catch (driveErr: any) {
          onSaved(
            saved.id,
            `Sesi ${saved.className} tersimpan di perangkat, tetapi gagal unggah ke Drive: ${driveErr?.message || 'Coba hubungkan ulang.'}`
          );
          return;
        }
      }

      if (driveStatus.needsReauth && isOnline) {
        onSaved(
          saved.id,
          `Sesi ${saved.className} tersimpan lokal. Klik "Sambungkan Ulang Drive" jika ingin mengunggah otomatis.`
        );
        return;
      }

      onSaved(
        saved.id,
        isUpdate
          ? `Perubahan sesi ${saved.className} berhasil diperbarui di perangkat.`
          : `Sesi ${saved.className} berhasil disimpan di perangkat.`
      );
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal menyimpan sesi.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDriveOverwrite = async (mode: 'overwrite' | 'new') => {
    if (!driveOverwritePrompt) return;
    setUploadingDriveConfirm(true);
    try {
      const uploaded = await uploadSessionExcelToDrive({
        fileName: driveOverwritePrompt.newFileName,
        arrayBuffer: driveOverwritePrompt.arrayBuffer,
        existingFileId: mode === 'overwrite' ? driveOverwritePrompt.existingFileId : undefined,
        description: driveOverwritePrompt.description,
      });
      updateBatchDriveMeta(driveOverwritePrompt.batchId, {
        driveFileId: uploaded.fileId,
        driveFileName: uploaded.fileName,
        driveSyncedAt: new Date().toISOString(),
        driveWebViewLink: uploaded.webViewLink,
      });
      onSaved(
        driveOverwritePrompt.batchId,
        mode === 'overwrite'
          ? `File "${uploaded.fileName}" di Google Drive berhasil diperbarui.`
          : `Salinan baru "${uploaded.fileName}" berhasil diunggah ke Google Drive.`
      );
      setDriveOverwritePrompt(null);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal mengunggah ke Google Drive.');
    } finally {
      setUploadingDriveConfirm(false);
    }
  };

  const handleExportXlsx = () => {
    if (!result.isValid) {
      onNotify('error', 'Pastikan seluruh data nilai valid sebelum mengekspor Excel.');
      return;
    }
    exportResultsXlsx(
      {
        className: draft.className,
        subjectName: draft.subjectName,
        academicTerm: draft.academicTerm,
        teacherName: teacherProfile.fullName,
        schoolName: teacherProfile.schoolName,
      },
      result
    );
    onNotify('success', 'File Excel (.xlsx) siap e-Rapor berhasil diunduh.');
  };

  const handleExportPdf = () => {
    if (!result.isValid) {
      onNotify('error', 'Pastikan seluruh data nilai valid sebelum mengekspor PDF.');
      return;
    }
    exportResultsPdf(
      {
        className: draft.className,
        subjectName: draft.subjectName,
        academicTerm: draft.academicTerm,
        teacherName: teacherProfile.fullName,
        schoolName: teacherProfile.schoolName,
      },
      result
    );
    onNotify('success', 'Arsip laporan PDF berhasil diunduh.');
  };

  const getTierTextStyle = (tier: 1 | 2 | 3) => {
    if (tier === 1) return 'text-indigo-700 font-semibold';
    if (tier === 2) return 'text-emerald-700 font-semibold';
    return 'text-amber-700 font-semibold';
  };

  const activeImportedSheet = importedWorkbook?.sheets.find(
    (s) => s.sheetName === selectedSheetName
  );

  return (
    <div className="space-y-6">
      {/* Class Metadata & Primary Save/Export Toolbar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 flex-1">
            <div>
              <label htmlFor="className" className="block text-xs font-medium text-slate-600 mb-1.5">
                Nama Kelas
              </label>
              <input
                id="className"
                type="text"
                value={draft.className}
                onChange={(e) => onDraftChange((p) => ({ ...p, className: e.target.value }))}
                placeholder="Misal: X IPA 1"
                className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
            <div>
              <label htmlFor="subjectName" className="block text-xs font-medium text-slate-600 mb-1.5">
                Mata Pelajaran
              </label>
              <input
                id="subjectName"
                type="text"
                value={draft.subjectName}
                onChange={(e) => onDraftChange((p) => ({ ...p, subjectName: e.target.value }))}
                placeholder="Misal: Matematika Wajib"
                className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
            <div>
              <label htmlFor="academicTerm" className="block text-xs font-medium text-slate-600 mb-1.5">
                Semester / Tahun Ajaran
              </label>
              <input
                id="academicTerm"
                type="text"
                value={draft.academicTerm}
                onChange={(e) => onDraftChange((p) => ({ ...p, academicTerm: e.target.value }))}
                placeholder="Semester Ganjil 2026/2027"
                className="w-full min-h-[42px] px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleExportXlsx}
              disabled={!result.isValid}
              className="min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-800 inline-flex items-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
              <span>Ekspor Excel</span>
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={!result.isValid}
              className="min-h-[42px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-800 inline-flex items-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileText className="w-4 h-4 text-red-700" />
              <span>Ekspor PDF</span>
            </button>
            <button
              type="button"
              onClick={handleSaveToDb}
              disabled={saving || !result.isValid}
              className="min-h-[42px] px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>
                {saving
                  ? driveStatus.connected && isOnline
                    ? 'Menyimpan & Mengunggah...'
                    : 'Menyimpan...'
                  : draft.batchId
                    ? 'Perbarui Sesi'
                    : 'Simpan Sesi'}
              </span>
            </button>
          </div>
        </div>

        {/* Offline-First + Online-Only Google Drive Sync, Backup & Restore Strip */}
        <div className="pt-3.5 border-t border-slate-100 space-y-2.5">
          {!driveStatus.supported ? (
            <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <CloudOff className="w-4 h-4 text-slate-400 shrink-0" />
                <span>
                  Mode Aplikasi Lokal — seluruh data otomatis tersimpan langsung di perangkat ini.
                </span>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 font-semibold shrink-0 ${
                  isOnline ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                <span>{isOnline ? 'Online' : 'Offline'}</span>
              </span>
            </div>
          ) : driveStatus.connected ? (
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
                <Cloud className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  <strong className="text-slate-900">Google Drive Terhubung</strong>
                  {driveStatus.email ? ` · ${driveStatus.email}` : ''}
                </span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    isOnline ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                  <span>{isOnline ? 'Online' : 'Offline'}</span>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!isOnline || syncingBackup || restoringDrive}
                  onClick={handleBackupAllToDrive}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {syncingBackup ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>{syncingBackup ? 'Mencadangkan...' : 'Backup ke Drive'}</span>
                </button>

                <button
                  type="button"
                  disabled={!isOnline || restoringDrive || syncingBackup}
                  onClick={handleRestoreFromDrive}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {restoringDrive ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-emerald-700" />
                  )}
                  <span>{restoringDrive ? 'Memuat...' : 'Pulihkan dari Drive'}</span>
                </button>

                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={onDisconnectDrive}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Putuskan
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <Cloud className="w-4 h-4 text-slate-400 shrink-0" />
                <span>
                  {driveStatus.needsReauth
                    ? `Sesi Google Drive (${driveStatus.email || 'Akun Google'}) perlu disambungkan ulang.`
                    : 'Semua data tersimpan otomatis di perangkat. Hubungkan Google Drive untuk Backup & Restore online.'}
                </span>
                <button
                  type="button"
                  onClick={onOpenDriveHelp}
                  className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium whitespace-nowrap cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span>Kendala verifikasi Google?</span>
                </button>
              </div>

              <button
                type="button"
                disabled={connectingDrive || !isOnline}
                onClick={handleConnectDriveClick}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium inline-flex items-center gap-2.5 shadow-2xs transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer self-start lg:self-auto"
              >
                {connectingDrive ? (
                  <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
                ) : (
                  <GoogleGIcon />
                )}
                <span>
                  {!isOnline
                    ? 'Google Drive (Perlu Internet)'
                    : driveStatus.needsReauth
                      ? 'Sambungkan Ulang Google Drive'
                      : 'Hubungkan Google Drive'}
                </span>
              </button>
            </div>
          )}

          {driveStatus.supported && !isOnline && (
            <div className="px-3 py-2 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-900 flex items-center gap-2">
              <WifiOff className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span>
                Koneksi internet diperlukan untuk sinkronisasi Google Drive. Seluruh pengolahan nilai dan tombol Simpan Sesi tetap bekerja penuh secara offline di perangkat Anda.
              </span>
            </div>
          )}
        </div>
      </section>

      {/* Rule Configuration Panel (FR-03) */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              Parameter Aturan Sistem 3 Lapisan
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Ketik angka langsung pada kotak nilai atau geser slider untuk memperbarui tabel dan kurva secara real-time.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 font-mono tabular-nums">
            <span>L3 Remedial: {result.config.kkm}–{result.config.plafonRemedial}</span>
            <span aria-hidden="true">·</span>
            <span>L2 Lulus Murni: {result.summary.lantaiL2}–{result.summary.atapL2}</span>
            <span aria-hidden="true">·</span>
            <span>L1 Puncak: {result.summary.effectivePlafonRapor}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
          {/* KKM */}
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="flex items-center justify-between mb-2">
              <label htmlFor="kkmInput" className="text-xs font-semibold text-slate-700">
                Nilai KKM / KKTP
              </label>
              <input
                id="kkmInput"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={3}
                value={kkmDraft}
                onFocus={(e) => {
                  setFocusedField('kkm');
                  e.currentTarget.select();
                }}
                onChange={(e) => handleNumericChange('kkm', e.target.value)}
                onBlur={() => commitNumericField('kkm')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                aria-label="Nilai KKM"
                className="w-16 px-2.5 py-1 text-right font-mono tabular-nums text-sm font-semibold rounded border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
            <input
              id="kkmRange"
              type="range"
              min={40}
              max={result.summary.effectivePlafonRapor - 3}
              value={result.config.kkm}
              onChange={(e) => updateConfigField({ kkm: Number(e.target.value) })}
              aria-label="Geser Nilai KKM"
              className="w-full accent-blue-700 cursor-pointer"
            />
            <p className="text-[11px] text-slate-500 mt-1.5">
              Nilai terendah di bawah KKM akan dikatrol ke angka ini (default 75).
            </p>
          </div>

          {/* Plafon Maksimal Remedial */}
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="flex items-center justify-between mb-2">
              <label htmlFor="plafonRemInput" className="text-xs font-semibold text-slate-700">
                Plafon Maksimal Remedial
              </label>
              <input
                id="plafonRemInput"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={3}
                value={remDraft}
                onFocus={(e) => {
                  setFocusedField('rem');
                  e.currentTarget.select();
                }}
                onChange={(e) => handleNumericChange('rem', e.target.value)}
                onBlur={() => commitNumericField('rem')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                aria-label="Plafon Maksimal Remedial"
                className="w-16 px-2.5 py-1 text-right font-mono tabular-nums text-sm font-semibold rounded border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
            <input
              id="plafonRemRange"
              type="range"
              min={result.config.kkm}
              max={Math.max(result.config.kkm, result.summary.effectivePlafonRapor - 2)}
              value={result.config.plafonRemedial}
              onChange={(e) => updateConfigField({ plafonRemedial: Number(e.target.value) })}
              aria-label="Geser Plafon Maksimal Remedial"
              className="w-full accent-amber-600 cursor-pointer"
            />
            <p className="text-[11px] text-slate-500 mt-1.5">
              Batas atas nilai hasil katrol remedial (harus di atas KKM agar tetap proporsional).
            </p>
          </div>

          {/* Plafon Rapor */}
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <div className="flex items-center justify-between mb-2">
              <label htmlFor="plafonRaporInput" className="text-xs font-semibold text-slate-700">
                Plafon Maksimal Rapor
              </label>
              <input
                id="plafonRaporInput"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={3}
                disabled={result.config.allow100}
                value={raporDraft}
                onFocus={(e) => {
                  setFocusedField('rapor');
                  e.currentTarget.select();
                }}
                onChange={(e) => handleNumericChange('rapor', e.target.value)}
                onBlur={() => commitNumericField('rapor')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                aria-label="Plafon Maksimal Rapor"
                className="w-16 px-2.5 py-1 text-right font-mono tabular-nums text-sm font-semibold rounded border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>
            <input
              id="plafonRaporRange"
              type="range"
              min={Math.max(result.config.kkm + 3, 78)}
              max={100}
              disabled={result.config.allow100}
              value={result.summary.effectivePlafonRapor}
              onChange={(e) => updateConfigField({ plafonRapor: Number(e.target.value) })}
              aria-label="Geser Plafon Maksimal Rapor"
              className="w-full accent-indigo-700 cursor-pointer disabled:opacity-50"
            />
            <p className="text-[11px] text-slate-500 mt-1.5">
              Batas sistem e-Rapor sekolah (default 98).
            </p>
          </div>

          {/* Switch Izinkan Nilai 100 */}
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-col justify-between">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-slate-700">Izinkan Nilai 100</p>
                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                  {result.config.allow100
                    ? 'Nilai awal 100 dipertahankan penuh dan Lapisan 2 terbuka hingga 99.'
                    : `Nilai 100 disesuaikan ke ${result.summary.effectivePlafonRapor} sesuai plafon e-Rapor.`}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={result.config.allow100}
                aria-label="Izinkan Nilai 100"
                onClick={() => updateConfigField({ allow100: !result.config.allow100 })}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                  result.config.allow100 ? 'bg-blue-700' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition duration-200 ${
                    result.config.allow100 ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setFocusedField(null);
                onDraftChange((prev) => ({
                  ...prev,
                  config: DEFAULT_CONFIG,
                }));
              }}
              className="mt-3 text-xs font-medium text-blue-700 hover:text-blue-800 inline-flex items-center gap-1.5 self-start cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset ke Default (75 / 78 / 98)</span>
            </button>
          </div>
        </div>

        {result.config.plafonRemedial === result.config.kkm && (
          <div className="mt-4 px-3.5 py-2.5 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Plafon Maksimal Remedial saat ini sama dengan KKM ({result.config.kkm}), sehingga seluruh siswa di Lapisan 3 akan bernilai sama tepat di {result.config.kkm}. Naikkan Plafon Maksimal Remedial agar nilai remedial tetap proporsional.
            </span>
          </div>
        )}
      </section>

      {/* Audit Keadilan KPI Strip (FR-05) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Rata-Rata Kelas</p>
          <div className="mt-2 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-sm text-slate-400">{result.summary.avgInitial}</span>
            <span className="text-slate-400">→</span>
            <span className="text-2xl font-bold text-slate-900">{result.summary.avgFinal}</span>
          </div>
          <p className="text-xs text-emerald-700 font-mono tabular-nums mt-1">
            {result.summary.avgDiff >= 0 ? `+${result.summary.avgDiff}` : result.summary.avgDiff} poin rata-rata
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Persentase Ketuntasan</p>
          <div className="mt-2 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-sm text-slate-400">{result.summary.passRateInitial}%</span>
            <span className="text-slate-400">→</span>
            <span className="text-2xl font-bold text-slate-900">{result.summary.passRateFinal}%</span>
          </div>
          <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {result.summary.studentCount} siswa terhitung
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Rentang Nilai (Min–Maks)</p>
          <div className="mt-2 font-mono tabular-nums">
            <span className="text-2xl font-bold text-slate-900">
              {result.summary.minFinal}–{result.summary.maxFinal}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            Awal: {result.summary.minInitial}–{result.summary.maxInitial}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Status Audit Keadilan</p>
          <div className="mt-2 flex items-center gap-2">
            {result.summary.studentCount === 0 ? (
              <span className="text-sm font-semibold text-slate-500">Menunggu Data</span>
            ) : result.summary.rankSafe && result.summary.zeroDropSafe ? (
              <>
                <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
                <span className="font-display text-lg font-bold text-emerald-700">
                  Peringkat Aman
                </span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
                <span className="font-display text-lg font-bold text-amber-700">
                  Perlu Tinjauan
                </span>
              </>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            L1: {result.summary.tier1Count} · L2: {result.summary.tier2Count} · L3: {result.summary.tier3Count}
          </p>
        </div>
      </section>

      {/* Main Data Input, Validation & Comparison Table / Charts */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Toolbar */}
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.xlsm,.xlsb,.ods,.csv,.tsv"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-medium text-slate-800 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-4 h-4 text-blue-700" />
              <span>Unggah Excel / CSV</span>
            </button>
            <button
              type="button"
              onClick={() => setPasteOpen(true)}
              className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-medium text-slate-800 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ClipboardPaste className="w-4 h-4 text-blue-700" />
              <span>Tempel dari Excel</span>
            </button>
            <button
              type="button"
              onClick={downloadTemplateXlsx}
              className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs sm:text-sm font-medium text-slate-700 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4 text-slate-500" />
              <span>Template</span>
            </button>
            <button
              type="button"
              onClick={handleLoadSample}
              className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs sm:text-sm font-medium text-slate-700 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Data Contoh</span>
            </button>

            {draft.rows.length > 0 && (
              confirmDeleteAll ? (
                <div className="inline-flex items-center gap-1.5 p-1 rounded-lg border border-red-200 bg-red-50">
                  <span className="text-xs font-medium text-red-900 px-1.5 whitespace-nowrap">
                    Hapus {draft.rows.length} siswa?
                  </span>
                  <button
                    type="button"
                    onClick={handleDeleteAllStudents}
                    className="min-h-[32px] px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    Ya, Hapus Semua
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteAll(false)}
                    className="min-h-[32px] px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteAll(true)}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-xs sm:text-sm font-medium text-red-700 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Hapus Semua Siswa</span>
                </button>
              )
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* View Mode Toggle */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setActiveTab('table')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'table'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <TableIcon className="w-3.5 h-3.5" />
                <span>Tabel & Input</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('charts')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'charts'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>Grafik Kurva</span>
              </button>
            </div>

            <button
              type="button"
              onClick={addRow}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Siswa</span>
            </button>
          </div>
        </div>

        {/* Multi-Sheet / Multi-Column Excel Picker when uploaded workbook has multiple options */}
        {importedWorkbook &&
          activeImportedSheet &&
          (importedWorkbook.sheets.length > 1 || activeImportedSheet.scoreColumns.length > 1) && (
            <div className="px-4 sm:px-5 py-2.5 bg-blue-50/70 border-b border-blue-200 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-medium text-blue-900">
                  Sumber Excel: {importedWorkbook.fileName}
                </span>

                {importedWorkbook.sheets.length > 1 && (
                  <label className="inline-flex items-center gap-1.5 text-slate-700">
                    <span>Sheet:</span>
                    <select
                      value={selectedSheetName}
                      onChange={(e) => handleSwitchSheet(e.target.value)}
                      className="px-2 py-1 rounded border border-blue-200 bg-white text-slate-900 font-medium text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      {importedWorkbook.sheets.map((s) => (
                        <option key={s.sheetName} value={s.sheetName}>
                          {s.sheetName} ({s.rows.length} siswa)
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {activeImportedSheet.scoreColumns.length > 1 && (
                  <label className="inline-flex items-center gap-1.5 text-slate-700">
                    <span>Kolom Nilai:</span>
                    <select
                      value={selectedScoreColIndex}
                      onChange={(e) => handleSwitchScoreColumn(Number(e.target.value))}
                      className="px-2 py-1 rounded border border-blue-200 bg-white text-slate-900 font-medium text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      {activeImportedSheet.scoreColumns.map((col) => (
                        <option key={col.colIndex} value={col.colIndex}>
                          {col.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              <button
                type="button"
                onClick={() => setImportedWorkbook(null)}
                aria-label="Tutup pemilih kolom Excel"
                className="p-1 rounded text-slate-500 hover:text-slate-800 hover:bg-blue-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

        {/* Validation Banner (FR-02) */}
        {result.errors.length > 0 && (
          <div className="px-4 sm:px-5 py-3 bg-red-50 border-b border-red-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs sm:text-sm text-red-800 font-medium">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              <span>
                Ditemukan {result.errors.length} kolom belum valid (kosong, non-numerik, atau di luar rentang 0–100). Silakan perbaiki baris yang ditandai.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setTierFilter(tierFilter === 'errors' ? 'all' : 'errors')}
              className="text-xs font-semibold text-red-700 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              {tierFilter === 'errors' ? 'Tampilkan Semua Baris' : 'Filter Baris Bermasalah'}
            </button>
          </div>
        )}

        {activeTab === 'charts' ? (
          <div className="p-4 sm:p-6 grid grid-cols-1 xl:grid-cols-2 gap-8">
            <TierMappingChart
              rows={result.validRows}
              config={result.config}
              summary={result.summary}
            />
            <ScoreDistributionChart
              rows={result.validRows}
              kkm={result.config.kkm}
            />
          </div>
        ) : (
          <div>
            {/* Search & Tier Filter Bar */}
            <div className="px-4 sm:px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
                {(
                  [
                    { key: 'all', label: `Semua (${draft.rows.length})` },
                    { key: '3', label: `L3 Remedial (${result.summary.tier3Count})` },
                    { key: '2', label: `L2 Lulus Murni (${result.summary.tier2Count})` },
                    { key: '1', label: `L1 Puncak (${result.summary.tier1Count})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setTierFilter(item.key)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      tierFilter === item.key
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama atau NIS..."
                  className="w-full min-h-[38px] pl-9 pr-3 py-1.5 text-xs sm:text-sm rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            {draft.rows.length === 0 ? (
              <div className="py-16 px-4 text-center">
                <p className="font-display text-base font-semibold text-slate-900">
                  Belum ada data siswa di lembar kerja
                </p>
                <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
                  Unggah file Excel/CSV berbagai format, tempel langsung dari spreadsheet, atau muat data simulasi untuk mulai menghitung katrol 3 lapisan.
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[42px] px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Unggah Excel / CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadSample}
                    className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium cursor-pointer"
                  >
                    Muat Data Simulasi
                  </button>
                  <button
                    type="button"
                    onClick={addRow}
                    className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium cursor-pointer"
                  >
                    Tambah Baris Manual
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Desktop & Tablet Data Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                        <th className="py-3 px-4 w-12 text-center">No</th>
                        <th className="py-3 px-3 w-28">NIS / No</th>
                        <th className="py-3 px-3 min-w-[180px]">Nama Siswa</th>
                        <th className="py-3 px-3 w-28 text-right">Nilai Awal</th>
                        <th className="py-3 px-3 w-44">Kategori Lapisan</th>
                        <th className="py-3 px-3 w-24 text-right">Nilai Akhir</th>
                        <th className="py-3 px-3 w-20 text-right">Selisih</th>
                        <th className="py-3 px-3 min-w-[210px]">Keterangan Sistem</th>
                        <th className="py-3 px-3 w-12 text-center">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredRows.map((row, idx) => {
                        const calc = calculatedById.get(row.id);
                        const rowErr = errorsByRowId.get(row.id);
                        return (
                          <tr
                            key={row.id}
                            className={`transition-colors ${
                              rowErr ? 'bg-red-50/60' : 'hover:bg-slate-50/80'
                            }`}
                          >
                            <td className="py-2 px-4 text-center font-mono tabular-nums text-xs text-slate-400">
                              {idx + 1}
                            </td>
                            <td className="py-2 px-3">
                              <input
                                type="text"
                                value={row.nis}
                                onChange={(e) => updateRowField(row.id, 'nis', e.target.value)}
                                aria-label={`NIS baris ${idx + 1}`}
                                className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded border border-transparent hover:border-slate-300 focus:border-blue-600 focus:bg-white bg-transparent focus:outline-none"
                              />
                            </td>
                            <td className="py-2 px-3">
                              <input
                                type="text"
                                value={row.studentName}
                                onChange={(e) => updateRowField(row.id, 'studentName', e.target.value)}
                                placeholder="Nama lengkap siswa"
                                aria-label={`Nama siswa baris ${idx + 1}`}
                                className={`w-full px-2 py-1.5 text-sm rounded border focus:bg-white focus:outline-none ${
                                  rowErr?.studentName
                                    ? 'border-red-400 bg-white text-red-900'
                                    : 'border-transparent hover:border-slate-300 focus:border-blue-600 bg-transparent text-slate-900'
                                }`}
                              />
                              {rowErr?.studentName && (
                                <p className="text-[11px] text-red-700 mt-0.5 px-2">{rowErr.studentName}</p>
                              )}
                            </td>
                            <td className="py-2 px-3">
                              <input
                                type="text"
                                inputMode="decimal"
                                value={row.rawScore}
                                onChange={(e) => updateRowField(row.id, 'rawScore', e.target.value)}
                                placeholder="0–100"
                                aria-label={`Nilai awal baris ${idx + 1}`}
                                className={`w-full px-2 py-1.5 text-right text-sm font-mono tabular-nums rounded border focus:bg-white focus:outline-none ${
                                  rowErr?.rawScore
                                    ? 'border-red-400 bg-white text-red-900'
                                    : 'border-slate-200 hover:border-slate-300 focus:border-blue-600 bg-white text-slate-900'
                                }`}
                              />
                              {rowErr?.rawScore && (
                                <p className="text-[11px] text-red-700 mt-0.5 text-right">{rowErr.rawScore}</p>
                              )}
                            </td>
                            <td className="py-2 px-3 text-xs">
                              {calc ? (
                                <span className={getTierTextStyle(calc.tier)}>{calc.tierLabel}</span>
                              ) : (
                                <span className="text-red-700 font-medium">Perlu Perbaikan</span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-sm font-bold text-slate-900">
                              {calc ? calc.finalScore : '—'}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums text-xs font-semibold">
                              {calc ? (
                                <span
                                  className={
                                    calc.diff > 0
                                      ? 'text-emerald-700'
                                      : calc.diff < 0
                                        ? 'text-indigo-700'
                                        : 'text-slate-500'
                                  }
                                >
                                  {calc.diff > 0 ? `+${calc.diff}` : calc.diff}
                                </span>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="py-2 px-3 text-xs text-slate-600">
                              {calc ? calc.systemNote : rowErr?.rawScore || rowErr?.studentName}
                            </td>
                            <td className="py-2 px-3 text-center">
                              <button
                                type="button"
                                onClick={() => removeRow(row.id)}
                                aria-label={`Hapus baris ${row.studentName || idx + 1}`}
                                className="p-1.5 rounded text-slate-400 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Adaptive Cards (< 768px) */}
                <div className="md:hidden divide-y divide-slate-200">
                  {filteredRows.map((row, idx) => {
                    const calc = calculatedById.get(row.id);
                    const rowErr = errorsByRowId.get(row.id);
                    return (
                      <div
                        key={row.id}
                        className={`p-4 space-y-3 ${rowErr ? 'bg-red-50/60' : 'bg-white'}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1 grid grid-cols-3 gap-2">
                            <div className="col-span-1">
                              <label className="block text-[11px] text-slate-500 mb-1">NIS</label>
                              <input
                                type="text"
                                value={row.nis}
                                onChange={(e) => updateRowField(row.id, 'nis', e.target.value)}
                                className="w-full min-h-[40px] px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md border border-slate-300 bg-white"
                              />
                            </div>
                            <div className="col-span-2">
                              <label className="block text-[11px] text-slate-500 mb-1">Nama Siswa</label>
                              <input
                                type="text"
                                value={row.studentName}
                                onChange={(e) => updateRowField(row.id, 'studentName', e.target.value)}
                                placeholder="Nama siswa"
                                className={`w-full min-h-[40px] px-2.5 py-1.5 text-sm rounded-md border bg-white ${
                                  rowErr?.studentName ? 'border-red-400' : 'border-slate-300'
                                }`}
                              />
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeRow(row.id)}
                            aria-label={`Hapus siswa ${idx + 1}`}
                            className="mt-5 p-2.5 rounded-md text-slate-400 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="grid grid-cols-3 gap-2 items-end">
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">Nilai Awal</label>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={row.rawScore}
                              onChange={(e) => updateRowField(row.id, 'rawScore', e.target.value)}
                              className={`w-full min-h-[40px] px-2.5 py-1.5 text-sm font-mono tabular-nums rounded-md border bg-white ${
                                rowErr?.rawScore ? 'border-red-400' : 'border-slate-300'
                              }`}
                            />
                          </div>
                          <div className="px-2.5 py-2 rounded-md bg-slate-50 border border-slate-200">
                            <span className="block text-[11px] text-slate-500">Nilai Akhir</span>
                            <span className="font-mono tabular-nums text-base font-bold text-slate-900">
                              {calc ? calc.finalScore : '—'}
                            </span>
                          </div>
                          <div className="px-2.5 py-2 rounded-md bg-slate-50 border border-slate-200">
                            <span className="block text-[11px] text-slate-500">Selisih</span>
                            <span
                              className={`font-mono tabular-nums text-base font-semibold ${
                                calc && calc.diff > 0
                                  ? 'text-emerald-700'
                                  : calc && calc.diff < 0
                                    ? 'text-indigo-700'
                                    : 'text-slate-600'
                              }`}
                            >
                              {calc ? (calc.diff > 0 ? `+${calc.diff}` : calc.diff) : '—'}
                            </span>
                          </div>
                        </div>

                        <div className="text-xs flex flex-wrap items-center gap-1.5">
                          {calc ? (
                            <>
                              <span className={getTierTextStyle(calc.tier)}>{calc.tierLabel}</span>
                              <span className="text-slate-400">·</span>
                              <span className="text-slate-600">{calc.systemNote}</span>
                            </>
                          ) : (
                            <span className="text-red-700 font-medium">
                              {rowErr?.studentName || rowErr?.rawScore}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}
      </section>

      {/* Paste from Excel Modal */}
      {pasteOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="paste-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl overflow-hidden shadow-lg">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 id="paste-modal-title" className="font-display text-base font-bold text-slate-900">
                  Tempel Data Langsung dari Excel / Spreadsheet
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Salin 2 kolom (Nama, Nilai), 3 kolom (NIS, Nama, Nilai), atau 4 kolom (No, NIS, Nama, Nilai) lalu tempel di bawah.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPasteOpen(false)}
                aria-label="Tutup dialog tempel"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <textarea
                rows={7}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={'202601\tAditya Pratama\t40\n202602\tBunga Citra Lestari\t70\n202603\tCahya Ramadhan\t85'}
                className="w-full p-3 text-xs sm:text-sm font-mono rounded-lg border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />

              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>Terdeteksi {pastedPreview.length} baris siap dimuat</span>
                </span>
                <span>Mendukung pemisah Tab (Excel), titik koma, maupun koma</span>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPasteOpen(false)}
                className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-sm font-medium text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={applyPastedRows}
                disabled={pastedPreview.length === 0}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
              >
                Terapkan {pastedPreview.length} Baris
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal Before Overwriting Existing Google Drive File */}
      {driveOverwritePrompt && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-overwrite-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden shadow-lg">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Cloud className="w-5 h-5 text-blue-700 shrink-0" />
                <h3 id="drive-overwrite-title" className="font-display text-base font-bold text-slate-900">
                  Perbarui File di Google Drive?
                </h3>
              </div>
              <button
                type="button"
                disabled={uploadingDriveConfirm}
                onClick={() => setDriveOverwritePrompt(null)}
                aria-label="Tutup konfirmasi Google Drive"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-sm text-slate-700 leading-relaxed">
              <p>
                Perubahan sesi <strong>{driveOverwritePrompt.className}</strong> sudah tersimpan secara lokal di perangkat Anda.
              </p>
              <p>
                File Excel <span className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">{driveOverwritePrompt.existingFileName}</span> sudah ada di folder <strong>FairGrade - Katrol Nilai</strong> pada Google Drive Anda. Apakah Anda ingin menimpa/memperbarui file tersebut dengan versi terbaru?
              </p>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={uploadingDriveConfirm}
                onClick={() => setDriveOverwritePrompt(null)}
                className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs sm:text-sm font-medium text-slate-700 cursor-pointer"
              >
                Simpan Lokal Saja
              </button>
              <button
                type="button"
                disabled={uploadingDriveConfirm}
                onClick={() => handleConfirmDriveOverwrite('new')}
                className="min-h-[40px] px-3.5 py-2 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs sm:text-sm font-medium text-blue-800 cursor-pointer disabled:opacity-50"
              >
                Unggah File Baru
              </button>
              <button
                type="button"
                disabled={uploadingDriveConfirm}
                onClick={() => handleConfirmDriveOverwrite('overwrite')}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {uploadingDriveConfirm ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
                <span>{uploadingDriveConfirm ? 'Mengunggah...' : 'Perbarui File di Drive'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal Before Overwriting Full Cloud Backup in Google Drive */}
      {driveBackupConfirm && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-backup-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-lg">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 id="drive-backup-title" className="font-display text-base font-bold text-slate-900">
                Perbarui Cadangan Google Drive?
              </h3>
              <button
                type="button"
                disabled={syncingBackup}
                onClick={() => setDriveBackupConfirm(null)}
                aria-label="Tutup dialog cadangan"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-2.5 text-sm text-slate-700 leading-relaxed">
              <p>
                Sudah ada file cadangan lengkap di Google Drive Anda
                {driveBackupConfirm.modifiedTime
                  ? ` (diperbarui ${new Date(driveBackupConfirm.modifiedTime).toLocaleString('id-ID')})`
                  : ''}
                .
              </p>
              <p className="text-xs text-slate-500">
                Apakah Anda ingin memperbarui file cadangan tersebut dengan seluruh sesi kelas terbaru dari perangkat ini?
              </p>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={syncingBackup}
                onClick={() => setDriveBackupConfirm(null)}
                className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs sm:text-sm font-medium text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={syncingBackup}
                onClick={handleConfirmBackupOverwrite}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {syncingBackup ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                <span>{syncingBackup ? 'Memperbarui...' : 'Perbarui Cadangan'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal Before Restoring Backup From Google Drive */}
      {driveRestoreConfirm && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-restore-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-lg">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 id="drive-restore-title" className="font-display text-base font-bold text-slate-900">
                Pulihkan Data dari Google Drive?
              </h3>
              <button
                type="button"
                onClick={() => setDriveRestoreConfirm(null)}
                aria-label="Tutup dialog pemulihan"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-2.5 text-sm text-slate-700 leading-relaxed">
              <p>
                Ditemukan cadangan berisi <strong>{driveRestoreConfirm.batchCount} sesi kelas</strong>
                {driveRestoreConfirm.teacherName ? ` (${driveRestoreConfirm.teacherName})` : ''}
                {driveRestoreConfirm.modifiedTime
                  ? ` yang terakhir disimpan pada ${new Date(driveRestoreConfirm.modifiedTime).toLocaleString('id-ID')}`
                  : ''}
                .
              </p>
              <p className="text-xs text-slate-500">
                Sesi dari Google Drive akan digabungkan ke penyimpanan lokal perangkat ini dan memperbarui sesi dengan ID yang sama.
              </p>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDriveRestoreConfirm(null)}
                className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs sm:text-sm font-medium text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmRestoreFromDrive}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Pulihkan Sekarang</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
