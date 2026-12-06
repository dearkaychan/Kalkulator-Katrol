import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  Laptop,
  MonitorDown,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { exportBackupJson, importBackupJson } from '../lib/localStore';

interface OfflineToolsModalProps {
  open: boolean;
  onClose: () => void;
  onDataRestored: () => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export function OfflineToolsModal({
  open,
  onClose,
  onDataRestored,
  onNotify,
}: OfflineToolsModalProps) {
  const { isInstallable, isInstalled, platform, isFileProtocol, install } = usePWAInstall();
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  if (!open) return null;

  const triggerDownload = async (url: string, filename: string, successText: string) => {
    setDownloadingKey(filename);
    try {
      const res = await fetch(url, { credentials: 'same-origin' });
      if (!res.ok) {
        throw new Error(`Berkas ${filename} belum tersedia.`);
      }

      const contentType = res.headers.get('content-type') || '';
      const buffer = await res.arrayBuffer();

      if (!filename.endsWith('.png')) {
        const previewText = new TextDecoder('utf-8').decode(buffer.slice(0, 4096));
        if (/Action required to load your app|blocking a required security cookie/i.test(previewText)) {
          throw new Error(
            'Browser memblokir cookie pratinjau (umum terjadi di Safari). Buka Tautan Publik (Shared URL) di tab baru atau gunakan Chrome/Edge.'
          );
        }
        if (filename.endsWith('.html')) {
          const fullCheck = new TextDecoder('utf-8').decode(buffer);
          if (!fullCheck.includes('<div id="root"></div>')) {
            throw new Error(
              'Berkas offline belum siap atau terblokir cookie pratinjau. Buka langsung lewat tab baru untuk mengunduh.'
            );
          }
        } else if (filename.endsWith('.json')) {
          JSON.parse(new TextDecoder('utf-8').decode(buffer));
        } else if (filename.endsWith('.js') && /^\s*<!doctype|^\s*<html/i.test(previewText)) {
          throw new Error(`Berkas ${filename} tidak valid (terima halaman HTML).`);
        }
      } else if (!contentType.includes('image/png')) {
        throw new Error('Berkas ikon PNG tidak tersedia atau terhalang cookie pratinjau.');
      }

      const downloadBlob = new Blob([buffer], { type: 'application/octet-stream' });
      const objectUrl = URL.createObjectURL(downloadBlob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 2500);
      onNotify('success', successText);
    } catch (err: any) {
      onNotify('error', err?.message || `Gagal mengunduh ${filename}.`);
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleDownloadPortableHtml = () =>
    triggerDownload(
      './FairGrade-Offline.html',
      'FairGrade-Offline.html',
      'FairGrade-Offline.html berhasil diunduh. Kirim file ini atau klik dua kali di Windows/macOS untuk membuka tanpa internet.'
    );

  const handleCopyAppLink = async () => {
    try {
      const shareUrl = `${window.location.origin}${window.location.pathname}`;
      await navigator.clipboard.writeText(shareUrl);
      onNotify('success', 'Tautan aplikasi berhasil disalin. Silakan tempel dan kirim ke klien Anda.');
    } catch {
      onNotify('error', 'Gagal menyalin otomatis. Salin tautan langsung dari bilah alamat browser.');
    }
  };

  const handleExportBackup = () => {
    const json = exportBackupJson();
    const blob = new Blob([json], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateTag = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `Cadangan_FairGrade_${dateTag}.json`;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2500);
    onNotify('success', 'Cadangan seluruh sesi kelas (.json) berhasil diunduh.');
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const { importedCount } = importBackupJson(text);
      onDataRestored();
      onNotify('success', `${importedCount} sesi kelas berhasil dipulihkan dari cadangan.`);
    } catch (err: any) {
      onNotify('error', err?.message || 'Gagal membaca file cadangan JSON.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="offline-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[90vh] overflow-y-auto shadow-lg">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
          <div>
            <h3 id="offline-modal-title" className="font-display text-base font-bold text-slate-900">
              Instal & Pakai Offline (3 Langkah Simpel)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Aman tanpa peringatan antivirus — cukup instal dari browser dalam 10 detik.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panduan instalasi"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Status / One-Click Install CTA */}
          {isFileProtocol ? (
            <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50 flex items-center gap-3 text-xs sm:text-sm text-emerald-900">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>
                Anda sedang menjalankan <strong>FairGrade Versi Offline</strong> langsung dari perangkat Anda.
              </span>
            </div>
          ) : isInstalled ? (
            <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50 flex items-center gap-3 text-xs sm:text-sm text-emerald-900">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>
                <strong>FairGrade sudah terpasang!</strong> Aplikasi siap dibuka dari Desktop, Start Menu, atau Layar Utama kapan saja tanpa internet.
              </span>
            </div>
          ) : isInstallable ? (
            <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="font-display text-sm font-bold text-slate-900">
                  Siap Dipasang ke Perangkat Anda
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  Berjalan di jendela sendiri dan tetap aktif 100% tanpa internet.
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const ok = await install();
                  if (ok) {
                    onNotify('success', 'FairGrade berhasil dipasang dan siap digunakan offline.');
                    onClose();
                  }
                }}
                className="min-h-[42px] px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Instal Sekarang</span>
              </button>
            </div>
          ) : null}

          {/* Super Simple 3-Step Client Guide */}
          <div className="space-y-3">
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-blue-700 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                1
              </span>
              <div>
                <p className="text-sm font-semibold text-slate-900">Buka Tautan Saat Online</p>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                  Buka link aplikasi FairGrade ini di browser <strong>Google Chrome</strong> atau <strong>Microsoft Edge</strong> (Windows/Android), atau <strong>Safari</strong> (Mac/iPhone).
                </p>
              </div>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-blue-700 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                2
              </span>
              <div className="space-y-1.5">
                <p className="text-sm font-semibold text-slate-900">Klik Tombol Instal</p>
                {platform === 'ios' ? (
                  <p className="text-xs text-slate-600 leading-relaxed flex items-start gap-1.5">
                    <Smartphone className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                    <span>
                      Di Safari iPhone/iPad: tekan ikon <strong>Bagikan (Share)</strong> di bawah layar, lalu pilih <strong>Tambah ke Layar Utama (Add to Home Screen)</strong>.
                    </span>
                  </p>
                ) : (
                  <p className="text-xs text-slate-600 leading-relaxed flex items-start gap-1.5">
                    <Laptop className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                    <span>
                      Klik tombol <strong>Instal Aplikasi</strong> di pojok kanan atas aplikasi ini, atau klik ikon <strong>Instal (layar + panah bawah)</strong> di ujung kanan bilah alamat browser. Di Safari Mac: pilih <strong>File → Tambahkan ke Dock</strong>.
                    </span>
                  </p>
                )}
              </div>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                3
              </span>
              <div>
                <p className="text-sm font-semibold text-slate-900">Selesai — Jalan 100% Offline</p>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                  Ikon <strong>FairGrade</strong> langsung muncul di Desktop / Start Menu / Layar Utama. Aplikasi berjalan 100% tanpa internet, dan seluruh data kelas serta profil guru tersimpan aman di perangkat Anda.
                </p>
              </div>
            </div>
          </div>

          {!isFileProtocol && (
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900">Bagikan Langsung ke Klien</p>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Kirim link aplikasi atau unduh 1 file siap pakai tanpa internet.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyAppLink}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-blue-700" />
                  <span>Salin Link Aplikasi</span>
                </button>
                <button
                  type="button"
                  disabled={downloadingKey === 'FairGrade-Offline.html'}
                  onClick={handleDownloadPortableHtml}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-medium text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  <MonitorDown className="w-3.5 h-3.5 text-emerald-700" />
                  <span>
                    {downloadingKey === 'FairGrade-Offline.html'
                      ? 'Menyiapkan...'
                      : 'Unduh File Offline'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Collapsible Advanced Options (GitHub Pages Bundle, Portable HTML & Manual JSON Backup) */}
          <details className="rounded-xl border border-slate-200 bg-white group">
            <summary className="px-4 py-3 text-xs font-semibold text-slate-700 cursor-pointer flex items-center justify-between list-none select-none hover:bg-slate-50 rounded-xl">
              <span>Opsi Lanjutan (File GitHub Pages, HTML Offline & Cadangan JSON)</span>
              <ChevronDown className="w-4 h-4 text-slate-400 transition-transform group-open:rotate-180" />
            </summary>

            <div className="px-4 pb-4 pt-3 border-t border-slate-100 space-y-4">
              {!isFileProtocol && (
                <>
                  <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/80 space-y-2.5">
                    <div>
                      <p className="text-xs font-semibold text-slate-900">
                        Paket Siap Upload GitHub Pages (Path Relatif ./)
                      </p>
                      <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                        Simpan 4 file berikut ke satu folder lalu unggah ke repositori GitHub Pages Anda. Langsung siap jalan 100% offline tanpa konfigurasi apa pun.
                      </p>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(
                        [
                          { file: 'index.html', url: './github-pages/index.html' },
                          { file: 'manifest.json', url: './github-pages/manifest.json' },
                          { file: 'sw.js', url: './github-pages/sw.js' },
                          { file: 'icon.png', url: './github-pages/icon.png' },
                        ] as const
                      ).map((item) => (
                        <button
                          key={item.file}
                          type="button"
                          disabled={downloadingKey === item.file}
                          onClick={() =>
                            triggerDownload(
                              item.url,
                              item.file,
                              `${item.file} berhasil diunduh ke folder Unduhan Anda.`
                            )
                          }
                          className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                        >
                          <Download className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                          <span className="font-mono">{item.file}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <p className="text-xs text-slate-600 flex-1">
                      Butuh file mandiri untuk disimpan di flashdisk? Unduh <span className="font-mono">FairGrade-Offline.html</span>.
                    </p>
                    <button
                      type="button"
                      disabled={downloadingKey === 'FairGrade-Offline.html'}
                      onClick={handleDownloadPortableHtml}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      <MonitorDown className="w-3.5 h-3.5 text-blue-700" />
                      <span>
                        {downloadingKey === 'FairGrade-Offline.html'
                          ? 'Menyiapkan...'
                          : 'Unduh File Offline (.html)'}
                      </span>
                    </button>
                  </div>
                </>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleExportBackup}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-blue-700" />
                  <span>Ekspor Cadangan (.json)</span>
                </button>

                <input
                  ref={backupInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportBackup}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => backupInputRef.current?.click()}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Pulihkan dari File (.json)</span>
                </button>
              </div>
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
