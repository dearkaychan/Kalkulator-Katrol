import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { auth, googleAuthProvider, WORKSPACE_SCOPES } from './firebase';

declare global {
  interface Window {
    FAIRGRADE_GOOGLE_CLIENT_ID?: string;
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: {
              access_token?: string;
              error?: string;
              error_description?: string;
            }) => void;
            error_callback?: (error: { type?: string; message?: string }) => void;
          }) => {
            requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
          };
          revoke?: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

export interface DriveAuthStatus {
  supported: boolean;
  connected: boolean;
  needsReauth: boolean;
  email: string | null;
  displayName: string | null;
}

export interface CloudBackupInfo {
  exists: boolean;
  fileId?: string;
  fileName: string;
  modifiedTime?: string;
}

const DRIVE_FOLDER_NAME = 'FairGrade - Katrol Nilai';
const BACKUP_FILE_NAME = 'FairGrade_Cloud_Backup.json';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const JSON_MIME = 'application/json';
const PLACEHOLDER_CLIENT_ID = 'MASUKKAN_CLIENT_ID_DISINI';

// Strictly in-memory token cache (never stored in localStorage or sessionStorage)
let cachedAccessToken: string | null = null;
let cachedFolderId: string | null = null;
let isSigningIn = false;
let currentUser: User | null = null;
let gisUserProfile: { email: string | null; displayName: string | null } | null = null;
let gisScriptPromise: Promise<void> | null = null;

const listeners = new Set<(status: DriveAuthStatus) => void>();

function getInjectedClientIdRaw(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return typeof window.FAIRGRADE_GOOGLE_CLIENT_ID === 'string'
    ? window.FAIRGRADE_GOOGLE_CLIENT_ID.trim()
    : undefined;
}

function hasConfiguredGisClientId(): boolean {
  const raw = getInjectedClientIdRaw();
  return Boolean(raw && raw !== PLACEHOLDER_CLIENT_ID);
}

function hasPlaceholderGisClientId(): boolean {
  const raw = getInjectedClientIdRaw();
  return raw !== undefined && (raw === '' || raw === PLACEHOLDER_CLIENT_ID);
}

function loadGisScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Lingkungan browser tidak tersedia.'));
  }
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisScriptPromise) return gisScriptPromise;

  gisScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src^="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          gisScriptPromise = null;
          reject(new Error('Gagal memuat skrip Login Google (periksa koneksi internet).'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisScriptPromise = null;
      reject(new Error('Gagal memuat skrip Google Identity Services.'));
    };
    document.head.appendChild(script);
  });

  return gisScriptPromise;
}

export function isDriveEnvironmentSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.protocol !== 'file:';
}

export function getDriveAuthStatus(): DriveAuthStatus {
  const supported = isDriveEnvironmentSupported();
  if (!supported) {
    return {
      supported: false,
      connected: false,
      needsReauth: false,
      email: null,
      displayName: null,
    };
  }
  const hasToken = Boolean(cachedAccessToken);

  if (hasConfiguredGisClientId() || hasPlaceholderGisClientId()) {
    return {
      supported: true,
      connected: hasToken,
      needsReauth: Boolean(gisUserProfile && !hasToken),
      email: gisUserProfile?.email ?? (hasToken ? 'Akun Google Terhubung' : null),
      displayName: gisUserProfile?.displayName ?? null,
    };
  }

  return {
    supported: true,
    connected: Boolean(currentUser && hasToken),
    needsReauth: Boolean(currentUser && !hasToken),
    email: currentUser?.email ?? null,
    displayName: currentUser?.displayName ?? null,
  };
}

function emitStatus() {
  const status = getDriveAuthStatus();
  listeners.forEach((cb) => cb(status));
}

let authUnsubscribe: (() => void) | null = null;

function ensureAuthListener() {
  if (authUnsubscribe || !isDriveEnvironmentSupported()) return;
  if (hasConfiguredGisClientId() || hasPlaceholderGisClientId()) return;

  authUnsubscribe = onAuthStateChanged(auth, (user) => {
    currentUser = user;
    if (!user) {
      cachedAccessToken = null;
      cachedFolderId = null;
    } else if (!cachedAccessToken && !isSigningIn) {
      cachedAccessToken = null;
    }
    emitStatus();
  });
}

export function subscribeDriveAuth(onChange: (status: DriveAuthStatus) => void): () => void {
  ensureAuthListener();
  listeners.add(onChange);
  onChange(getDriveAuthStatus());
  return () => {
    listeners.delete(onChange);
  };
}

export function getDriveAccessToken(): string | null {
  return cachedAccessToken;
}

async function connectViaGis(clientId: string): Promise<DriveAuthStatus> {
  await loadGisScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google Identity Services belum siap. Muat ulang halaman lalu coba lagi.');
  }

  const accessToken = await new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: WORKSPACE_SCOPES.join(' '),
      callback: (response) => {
        if (response.error) {
          const desc = String(response.error_description || response.error);
          if (/access_denied/i.test(desc)) {
            reject(
              new Error(
                'Akses ditolak Google (akun belum masuk daftar Test Users atau belum terverifikasi). Lihat Panduan Verifikasi Google.'
              )
            );
            return;
          }
          reject(new Error(desc));
          return;
        }
        if (!response.access_token) {
          reject(new Error('Token akses Google Drive tidak diterima. Silakan coba lagi.'));
          return;
        }
        resolve(response.access_token);
      },
      error_callback: (err) => {
        const type = String(err?.type || '');
        if (type === 'popup_closed') {
          reject(
            new Error(
              'Jendela login Google ditutup sebelum selesai. Jika tertahan di layar "Google belum memverifikasi", buka Panduan Verifikasi Google.'
            )
          );
          return;
        }
        if (type === 'popup_failed_to_open') {
          reject(new Error('Pop-up diblokir browser. Izinkan pop-up untuk menghubungkan Google Drive.'));
          return;
        }
        reject(new Error(err?.message || 'Gagal membuka jendela login Google.'));
      },
    });
    client.requestAccessToken({ prompt: 'select_account' });
  });

  cachedAccessToken = accessToken;
  cachedFolderId = null;

  try {
    const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (userRes.ok) {
      const info = await userRes.json();
      gisUserProfile = {
        email: typeof info.email === 'string' ? info.email : 'Akun Google Terhubung',
        displayName: typeof info.name === 'string' ? info.name : null,
      };
    } else {
      gisUserProfile = { email: 'Akun Google Terhubung', displayName: null };
    }
  } catch {
    gisUserProfile = { email: 'Akun Google Terhubung', displayName: null };
  }

  emitStatus();
  return getDriveAuthStatus();
}

export async function connectGoogleDrive(): Promise<DriveAuthStatus> {
  if (!isDriveEnvironmentSupported()) {
    throw new Error(
      'Sinkronisasi Google Drive hanya tersedia saat dijalankan lewat tautan web online, bukan mode file lokal.'
    );
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Koneksi internet diperlukan untuk menghubungkan dan menyinkronkan Google Drive.');
  }

  if (hasPlaceholderGisClientId()) {
    throw new Error(
      'GOOGLE_CLIENT_ID belum diisi. Buka file index.html dan ganti "MASUKKAN_CLIENT_ID_DISINI" dengan Client ID Web OAuth dari Google Cloud Console Anda.'
    );
  }

  if (hasConfiguredGisClientId()) {
    isSigningIn = true;
    try {
      return await connectViaGis(getInjectedClientIdRaw()!);
    } finally {
      isSigningIn = false;
    }
  }

  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, googleAuthProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Token akses Google Drive tidak diterima. Silakan coba lagi.');
    }
    currentUser = result.user;
    cachedAccessToken = credential.accessToken;
    cachedFolderId = null;
    emitStatus();
    return getDriveAuthStatus();
  } catch (err: any) {
    const code = String(err?.code || '');
    if (code === 'auth/popup-closed-by-user') {
      throw new Error(
        'Jendela login Google ditutup sebelum selesai. Jika tertahan di layar "Google belum memverifikasi", buka Panduan Verifikasi Google.'
      );
    }
    if (code === 'auth/popup-blocked') {
      throw new Error('Pop-up diblokir browser. Izinkan pop-up untuk menghubungkan Google Drive.');
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        'Domain website ini belum ditambahkan ke Authorized Domains di Firebase / Google Cloud. Lihat Panduan Verifikasi Google.'
      );
    }
    if (code.includes('access') || String(err?.message || '').toLowerCase().includes('access_denied')) {
      throw new Error(
        'Akses ditolak Google (akun belum masuk daftar Test Users atau belum terverifikasi). Lihat Panduan Verifikasi Google.'
      );
    }
    throw new Error(err?.message || 'Gagal menghubungkan akun Google Drive.');
  } finally {
    isSigningIn = false;
  }
}

export async function disconnectGoogleDrive(): Promise<void> {
  const tokenToRevoke = cachedAccessToken;
  cachedAccessToken = null;
  cachedFolderId = null;
  currentUser = null;
  gisUserProfile = null;

  if (tokenToRevoke && typeof window !== 'undefined' && window.google?.accounts?.oauth2?.revoke) {
    try {
      window.google.accounts.oauth2.revoke(tokenToRevoke, () => {});
    } catch {
      // Ignore revoke errors offline
    }
  }

  if (isDriveEnvironmentSupported() && !hasConfiguredGisClientId() && !hasPlaceholderGisClientId()) {
    try {
      await signOut(auth);
    } catch {
      // Ignore offline signOut failures; memory cache is already cleared
    }
  }
  emitStatus();
}

function assertOnlineAndToken(): string {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Koneksi internet diperlukan untuk mengakses Google Drive.');
  }
  if (!cachedAccessToken) {
    throw new Error('Google Drive belum terhubung atau sesi akses perlu disambungkan ulang.');
  }
  return cachedAccessToken;
}

async function driveFetch(url: string, init: RequestInit, token: string): Promise<Response> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Koneksi internet terputus. Sinkronisasi Google Drive dibatalkan.');
  }
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init.headers || {}),
      Authorization: `Bearer ${token}`,
    },
  });

  if (res.status === 401) {
    cachedAccessToken = null;
    cachedFolderId = null;
    emitStatus();
    throw new Error('Sesi akses Google Drive telah berakhir. Klik "Sambungkan Ulang" untuk melanjutkan.');
  }

  return res;
}

async function ensureFairGradeFolder(token: string): Promise<string> {
  if (cachedFolderId) return cachedFolderId;

  const query = encodeURIComponent(
    `name = '${DRIVE_FOLDER_NAME}' and mimeType = '${FOLDER_MIME}' and trashed = false`
  );
  const searchRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&pageSize=5`,
    { method: 'GET' },
    token
  );

  if (searchRes.ok) {
    const data = await searchRes.json();
    if (Array.isArray(data.files) && data.files.length > 0 && data.files[0]?.id) {
      cachedFolderId = data.files[0].id as string;
      return cachedFolderId;
    }
  }

  const createRes = await driveFetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: DRIVE_FOLDER_NAME,
        mimeType: FOLDER_MIME,
      }),
    },
    token
  );

  if (!createRes.ok) {
    const errBody = await createRes.text();
    throw new Error(`Gagal menyiapkan folder Google Drive (${createRes.status}): ${errBody.slice(0, 120)}`);
  }

  const folder = await createRes.json();
  cachedFolderId = folder.id as string;
  return cachedFolderId;
}

function buildMultipartBody(
  metadata: Record<string, unknown>,
  fileData: ArrayBuffer | string,
  mimeType: string
): { body: Blob; contentType: string } {
  const boundary = `fairgrade_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const delimiter = `--${boundary}\r\n`;
  const closeDelimiter = `\r\n--${boundary}--`;

  const metadataPart =
    `${delimiter}Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `${delimiter}Content-Type: ${mimeType}\r\n\r\n`;

  const body = new Blob([metadataPart, fileData, closeDelimiter], {
    type: `multipart/related; boundary=${boundary}`,
  });

  return {
    body,
    contentType: `multipart/related; boundary=${boundary}`,
  };
}

export async function uploadSessionExcelToDrive(options: {
  fileName: string;
  arrayBuffer: ArrayBuffer;
  existingFileId?: string | null;
  description?: string;
}): Promise<{ fileId: string; fileName: string; webViewLink?: string }> {
  const token = assertOnlineAndToken();

  if (options.existingFileId) {
    const metadata: Record<string, unknown> = {
      name: options.fileName,
      description: options.description || 'Hasil Katrol Nilai FairGrade (Sistem 3 Lapisan)',
    };
    const { body, contentType } = buildMultipartBody(metadata, options.arrayBuffer, XLSX_MIME);
    const patchRes = await driveFetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
        options.existingFileId
      )}?uploadType=multipart&fields=id,name,webViewLink`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': contentType },
        body,
      },
      token
    );

    if (patchRes.ok) {
      const updated = await patchRes.json();
      return {
        fileId: updated.id,
        fileName: updated.name,
        webViewLink: updated.webViewLink,
      };
    }

    if (patchRes.status !== 404) {
      const errText = await patchRes.text();
      throw new Error(`Gagal memperbarui file di Google Drive (${patchRes.status}): ${errText.slice(0, 120)}`);
    }
  }

  const folderId = await ensureFairGradeFolder(token);
  const metadata: Record<string, unknown> = {
    name: options.fileName,
    parents: [folderId],
    mimeType: XLSX_MIME,
    description: options.description || 'Hasil Katrol Nilai FairGrade (Sistem 3 Lapisan)',
  };
  const { body, contentType } = buildMultipartBody(metadata, options.arrayBuffer, XLSX_MIME);

  const uploadRes = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body,
    },
    token
  );

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`Gagal mengunggah ke Google Drive (${uploadRes.status}): ${errText.slice(0, 120)}`);
  }

  const created = await uploadRes.json();
  return {
    fileId: created.id,
    fileName: created.name,
    webViewLink: created.webViewLink,
  };
}

export async function findCloudBackupFile(): Promise<CloudBackupInfo> {
  const token = assertOnlineAndToken();
  const folderId = await ensureFairGradeFolder(token);

  const query = encodeURIComponent(
    `name = '${BACKUP_FILE_NAME}' and '${folderId}' in parents and trashed = false`
  );
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&pageSize=1`,
    { method: 'GET' },
    token
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gagal memeriksa cadangan Google Drive (${res.status}): ${errText.slice(0, 120)}`);
  }

  const data = await res.json();
  const file = Array.isArray(data.files) ? data.files[0] : null;
  if (!file?.id) {
    return { exists: false, fileName: BACKUP_FILE_NAME };
  }

  return {
    exists: true,
    fileId: file.id,
    fileName: file.name || BACKUP_FILE_NAME,
    modifiedTime: file.modifiedTime,
  };
}

export async function uploadCloudBackupJson(
  jsonText: string,
  existingFileId?: string
): Promise<CloudBackupInfo> {
  const token = assertOnlineAndToken();

  if (existingFileId) {
    const metadata: Record<string, unknown> = {
      name: BACKUP_FILE_NAME,
      description: 'Cadangan lengkap sesi kelas dan profil FairGrade',
    };
    const { body, contentType } = buildMultipartBody(metadata, jsonText, JSON_MIME);
    const patchRes = await driveFetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
        existingFileId
      )}?uploadType=multipart&fields=id,name,modifiedTime`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': contentType },
        body,
      },
      token
    );

    if (patchRes.ok) {
      const updated = await patchRes.json();
      return {
        exists: true,
        fileId: updated.id,
        fileName: updated.name,
        modifiedTime: updated.modifiedTime,
      };
    }

    if (patchRes.status !== 404) {
      const errText = await patchRes.text();
      throw new Error(`Gagal memperbarui cadangan di Google Drive (${patchRes.status}): ${errText.slice(0, 120)}`);
    }
  }

  const folderId = await ensureFairGradeFolder(token);
  const metadata: Record<string, unknown> = {
    name: BACKUP_FILE_NAME,
    parents: [folderId],
    mimeType: JSON_MIME,
    description: 'Cadangan lengkap sesi kelas dan profil FairGrade',
  };
  const { body, contentType } = buildMultipartBody(metadata, jsonText, JSON_MIME);
  const res = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime',
    {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body,
    },
    token
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gagal mengunggah cadangan ke Google Drive (${res.status}): ${errText.slice(0, 120)}`);
  }

  const created = await res.json();
  return {
    exists: true,
    fileId: created.id,
    fileName: created.name,
    modifiedTime: created.modifiedTime,
  };
}

export async function downloadCloudBackupJson(fileId: string): Promise<string> {
  const token = assertOnlineAndToken();
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    { method: 'GET' },
    token
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gagal mengunduh cadangan dari Google Drive (${res.status}): ${errText.slice(0, 120)}`);
  }

  return await res.text();
}
