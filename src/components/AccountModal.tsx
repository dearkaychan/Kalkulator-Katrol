import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { saveTeacherProfile, TeacherProfile } from '../lib/localStore';

interface AccountModalProps {
  open: boolean;
  profile: TeacherProfile;
  onProfileSaved: (updated: TeacherProfile) => void;
  onClose: () => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export function AccountModal({ open, profile, onProfileSaved, onClose, onNotify }: AccountModalProps) {
  const [fullName, setFullName] = useState(profile.fullName);
  const [role, setRole] = useState(profile.role);
  const [schoolName, setSchoolName] = useState(profile.schoolName);

  useEffect(() => {
    if (open) {
      setFullName(profile.fullName);
      setRole(profile.role);
      setSchoolName(profile.schoolName);
    }
  }, [open, profile]);

  if (!open) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const saved = saveTeacherProfile({ fullName, role, schoolName });
    onProfileSaved(saved);
    onNotify('success', 'Profil guru berhasil disimpan di perangkat.');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-lg">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 id="profile-modal-title" className="font-display text-base font-bold text-slate-900">
            Pengaturan Profil Guru
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan profil"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-4">
          <p className="text-xs text-slate-500">
            Informasi ini ditampilkan pada kop laporan Excel dan arsip PDF yang Anda ekspor.
          </p>

          <div>
            <label htmlFor="profileFullName" className="block text-xs font-medium text-slate-700 mb-1.5">
              Nama Guru / Pengampu
            </label>
            <input
              id="profileFullName"
              type="text"
              required
              minLength={2}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Misal: Budi Santoso, S.Pd."
              className="w-full min-h-[40px] px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label htmlFor="profileRole" className="block text-xs font-medium text-slate-700 mb-1.5">
              Jabatan / Peran
            </label>
            <select
              id="profileRole"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="w-full min-h-[40px] px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="Guru Mata Pelajaran">Guru Mata Pelajaran</option>
              <option value="Wali Kelas">Wali Kelas</option>
              <option value="Staf Kurikulum">Staf Kurikulum</option>
              <option value="Dosen">Dosen</option>
            </select>
          </div>

          <div>
            <label htmlFor="profileSchool" className="block text-xs font-medium text-slate-700 mb-1.5">
              Nama Sekolah / Instansi
            </label>
            <input
              id="profileSchool"
              type="text"
              value={schoolName}
              onChange={(e) => setSchoolName(e.target.value)}
              placeholder="Misal: SMA Negeri 1 Jakarta"
              className="w-full min-h-[40px] px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="min-h-[40px] px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold cursor-pointer"
            >
              Simpan Profil
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
