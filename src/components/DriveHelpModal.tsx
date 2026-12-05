import React from 'react';
import { AlertCircle, CheckCircle2, ShieldAlert, X } from 'lucide-react';

interface DriveHelpModalProps {
  open: boolean;
  onClose: () => void;
}

export function DriveHelpModal({ open, onClose }: DriveHelpModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drive-help-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[90vh] overflow-y-auto shadow-lg">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />
            <div>
              <h3 id="drive-help-title" className="font-display text-base font-bold text-slate-900">
                Panduan Mengatasi Peringatan Verifikasi Google
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Langkah cepat bila muncul pesan “Google belum memverifikasi aplikasi ini” atau akses diblokir.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panduan verifikasi Google"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-sm text-slate-700 leading-relaxed">
          {/* Scenario 1: Unverified warning screen */}
          <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/70 space-y-2.5">
            <p className="font-display text-sm font-bold text-slate-900">
              1. Jika muncul layar “Google belum memverifikasi aplikasi ini”
            </p>
            <p className="text-xs text-slate-700">
              Ini normal untuk aplikasi baru sebelum proses peninjauan publik Google selesai. Untuk melanjutkan masuk dengan aman:
            </p>
            <ol className="list-decimal pl-5 space-y-1.5 text-xs text-slate-800">
              <li>
                Klik tulisan kecil <strong>Lanjutan</strong> (atau <strong>Advanced</strong>) di pojok kiri bawah layar peringatan Google.
              </li>
              <li>
                Klik <strong>Buka FairGrade (tidak aman)</strong> yang muncul di bagian bawah.
              </li>
              <li>
                Centang izin akses <strong>Google Drive</strong> lalu klik <strong>Lanjutkan</strong>. Aplikasi hanya mengakses folder dan file yang dibuat oleh FairGrade sendiri.
              </li>
            </ol>
          </div>

          {/* Scenario 2: Access blocked 403 for other clients */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
              <p className="font-display text-sm font-bold text-slate-900">
                2. Jika klien/guru lain terkena “Akses Diblokir (Error 403)”
              </p>
            </div>
            <p className="text-xs text-slate-600">
              Selama aplikasi berstatus <em>Testing</em> di Google Cloud, hanya email yang terdaftar yang diizinkan masuk:
            </p>
            <ol className="list-decimal pl-5 space-y-1.5 text-xs text-slate-700">
              <li>
                Buka <strong>Google Cloud Console</strong> → pilih proyek aplikasi ini → masuk ke <strong>Google Auth Platform → Audience</strong>.
              </li>
              <li>
                Pada bagian <strong>Test users</strong>, klik <strong>Add users</strong> dan masukkan alamat Gmail guru/klien (gratis hingga 100 pengguna tanpa menunggu verifikasi).
              </li>
              <li>
                Jika ingin terbuka untuk seluruh akun Google tanpa daftar manual, klik <strong>Publish App</strong> lalu lengkapi verifikasi domain hosting Anda di menu <strong>Verification Center</strong>.
              </li>
            </ol>
          </div>

          {/* Scenario 3: Offline guaranteed */}
          <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/70 flex items-start gap-2.5 text-xs text-emerald-950">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              <strong>Tetap 100% bisa dipakai tanpa login Google:</strong> Seluruh kalkulator katrol nilai, impor Excel, ekspor PDF/Excel, dan penyimpanan riwayat kelas berjalan otomatis di perangkat Anda meskipun tanpa akun Google.
            </span>
          </div>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium cursor-pointer"
          >
            Mengerti
          </button>
        </div>
      </div>
    </div>
  );
}
