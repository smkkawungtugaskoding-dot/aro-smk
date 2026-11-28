import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardPaste,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { AppDatabase, SchoolProfile } from '../types';
import { exportFullDatabaseXlsx } from '../utils/exportUtils';

const GAS_URL_STORAGE_KEY = 'arosmk_gas_webapp_url';

function isValidGasUrlClient(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'script.google.com' ||
        parsed.hostname.endsWith('.googleusercontent.com'))
    );
  } catch {
    return false;
  }
}

async function persistGasUrlConfig(url: string): Promise<{
  ok: boolean;
  state?: Omit<AppDatabase, 'users'>;
  error?: string;
}> {
  const cleaned = url.trim();
  try {
    localStorage.setItem(GAS_URL_STORAGE_KEY, cleaned);
  } catch {
    // ignore localStorage failure
  }
  const res = await fetch('/api/spreadsheet/config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ gasWebAppUrl: cleaned }),
  });
  const data = await res.json();
  if (!res.ok) {
    return { ok: false, error: data.error || 'Gagal menyimpan URL Web App.' };
  }
  return { ok: true, state: data.state };
}

async function pushAllToSpreadsheet(url: string): Promise<{
  ok: boolean;
  state?: Omit<AppDatabase, 'users'>;
  lastSyncAt?: string;
  spreadsheetUrl?: string | null;
  error?: string;
}> {
  const res = await fetch('/api/spreadsheet/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ gasWebAppUrl: url.trim(), direction: 'push' }),
  });
  const data = await res.json();
  if (!res.ok) {
    return { ok: false, error: data.error || 'Gagal menyinkronkan ke Spreadsheet.' };
  }
  return {
    ok: true,
    state: data.state,
    lastSyncAt: data.lastSyncAt,
    spreadsheetUrl: data.spreadsheetUrl,
  };
}

/* =========================================================
   1. TOMBOL DOWNLOAD APLIKASI (HP / PWA)
   ========================================================= */
interface DownloadAppButtonProps {
  variant?: 'primary' | 'subtle' | 'sidebar';
  schoolProfile?: SchoolProfile;
  onSyncCompleted?: (nextState: Omit<AppDatabase, 'users'>) => void;
  onToast?: (msg: string, type?: 'success' | 'error') => void;
}

export function DownloadAppButton({
  variant = 'primary',
  schoolProfile,
  onSyncCompleted,
  onToast,
}: DownloadAppButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedGasUrl, setCopiedGasUrl] = useState(false);
  const [autoSyncStatus, setAutoSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle');
  const [autoSyncMessage, setAutoSyncMessage] = useState('');
  const [inlineGasUrl, setInlineGasUrl] = useState('');

  const storedLocalUrl =
    typeof window !== 'undefined' ? localStorage.getItem(GAS_URL_STORAGE_KEY) || '' : '';
  const activeGasUrl = (schoolProfile?.gasWebAppUrl || storedLocalUrl || '').trim();

  useEffect(() => {
    setInlineGasUrl(activeGasUrl);
  }, [activeGasUrl]);

  if (isInstalled) {
    return null;
  }

  const runAutoSyncForDownload = async (targetGasUrl: string) => {
    if (!targetGasUrl || !isValidGasUrlClient(targetGasUrl)) return false;
    setAutoSyncStatus('syncing');
    setAutoSyncMessage('Menyimpan seluruh database ke Google Spreadsheet...');
    const result = await pushAllToSpreadsheet(targetGasUrl);
    if (result.ok) {
      if (result.state && onSyncCompleted) {
        onSyncCompleted(result.state);
      }
      setAutoSyncStatus('synced');
      setAutoSyncMessage(
        `Seluruh database otomatis tersimpan di Spreadsheet (${result.lastSyncAt || 'baru saja'}) & siap digunakan semua orang.`
      );
      return true;
    }
    setAutoSyncStatus('error');
    setAutoSyncMessage(result.error || 'Gagal sinkron otomatis ke Spreadsheet.');
    return false;
  };

  const handleClick = async () => {
    const syncPromise = activeGasUrl ? runAutoSyncForDownload(activeGasUrl) : Promise.resolve(false);

    if (isInstallable) {
      const accepted = await install();
      const synced = await syncPromise;
      if (accepted) {
        onToast?.(
          synced
            ? 'Aplikasi AroSMK terpasang & seluruh database otomatis tersimpan di Spreadsheet.'
            : 'Aplikasi AroSMK berhasil dipasang di perangkat Anda.',
          'success'
        );
      }
      return;
    }

    setShowGuide(true);
    const synced = await syncPromise;
    if (synced) {
      onToast?.('Semua database otomatis tersimpan di Spreadsheet untuk semua pengguna.', 'success');
    }
  };

  const handleInlineUrlSaveAndSync = async (rawValue: string) => {
    setInlineGasUrl(rawValue);
    const trimmed = rawValue.trim();
    if (!isValidGasUrlClient(trimmed)) return;
    setAutoSyncStatus('syncing');
    setAutoSyncMessage('Menyimpan URL otomatis & menyinkronkan database...');
    const saved = await persistGasUrlConfig(trimmed);
    if (saved.ok && saved.state && onSyncCompleted) {
      onSyncCompleted(saved.state);
    }
    await runAutoSyncForDownload(trimmed);
  };

  const appUrl = typeof window !== 'undefined' ? window.location.origin : '';

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopiedUrl(true);
      onToast?.('Tautan aplikasi disalin. Bagikan ke guru & admin untuk dipasang di HP.', 'success');
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      onToast?.('Gagal menyalin tautan.', 'error');
    }
  };

  const handleCopyGasUrl = async () => {
    if (!activeGasUrl) return;
    try {
      await navigator.clipboard.writeText(activeGasUrl);
      setCopiedGasUrl(true);
      onToast?.('Tautan Web App Spreadsheet berhasil disalin untuk dibagikan.', 'success');
      setTimeout(() => setCopiedGasUrl(false), 2000);
    } catch {
      onToast?.('Gagal menyalin tautan Web App.', 'error');
    }
  };

  const handleShareApp = async () => {
    if (typeof navigator !== 'undefined' && 'share' in navigator) {
      try {
        await navigator.share({
          title: schoolProfile?.namaSekolah
            ? `AroSMK - ${schoolProfile.namaSekolah}`
            : 'AroSMK - Aplikasi Rapor Online SMK',
          text: 'Akses Aplikasi Rapor Online SMK (AroSMK) di HP:',
          url: appUrl,
        });
        return;
      } catch {
        // user cancelled share
      }
    }
    await handleCopyUrl();
  };

  const btnClass =
    variant === 'sidebar'
      ? 'w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold text-teal-800 bg-teal-50/80 hover:bg-teal-100/80 transition-colors whitespace-nowrap'
      : variant === 'subtle'
      ? 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0'
      : 'w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl border border-teal-200 bg-teal-50/70 hover:bg-teal-100/80 text-teal-900 font-semibold text-sm transition-colors cursor-pointer';

  return (
    <>
      <button type="button" onClick={handleClick} className={btnClass}>
        <Smartphone className="w-4 h-4 shrink-0 text-teal-700" />
        <span>Download App</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Pasang Aplikasi AroSMK di HP (Untuk Semua Orang)
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Semua data otomatis tersimpan terpusat di database & Google Spreadsheet sehingga bisa digunakan bersama oleh Admin dan seluruh Guru.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Status Penyimpanan Database Spreadsheet Otomatis */}
            <div
              className={`rounded-xl border p-3.5 text-xs space-y-2 ${
                activeGasUrl
                  ? autoSyncStatus === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : 'bg-emerald-50/80 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50/70 border-amber-200 text-amber-900'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold">
                  {autoSyncStatus === 'syncing' ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {activeGasUrl
                      ? 'Database Spreadsheet Terhubung Otomatis'
                      : 'Database Aplikasi Terpusat Aktif'}
                  </span>
                </div>
                {schoolProfile?.spreadsheetUrl && (
                  <a
                    href={schoolProfile.spreadsheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold underline shrink-0"
                  >
                    <span>Buka Sheet</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              {activeGasUrl ? (
                <p>
                  {autoSyncMessage ||
                    `Seluruh data otomatis tersimpan di Google Spreadsheet${
                      schoolProfile?.lastSyncAt ? ` (Terakhir: ${schoolProfile.lastSyncAt})` : ''
                    }.`}
                </p>
              ) : (
                <div className="space-y-2">
                  <p>
                    Tempel URL Web App Google Apps Script agar setiap pemasangan & perubahan data otomatis tersimpan ke Google Spreadsheet Anda:
                  </p>
                  <input
                    type="url"
                    value={inlineGasUrl}
                    onChange={(e) => handleInlineUrlSaveAndSync(e.target.value)}
                    onPaste={(e) => {
                      const pasted = e.clipboardData.getData('text');
                      if (pasted) {
                        e.preventDefault();
                        void handleInlineUrlSaveAndSync(pasted);
                      }
                    }}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    className="w-full h-9 px-3 rounded-lg border border-amber-300 bg-white text-xs font-mono-tabular text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600/25"
                  />
                </div>
              )}
            </div>

            {isIOS ? (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-700 space-y-2">
                <p className="font-bold text-slate-900">Cara Pasang di iPhone / iPad (Safari):</p>
                <ol className="list-decimal list-inside space-y-1">
                  <li>Buka tautan aplikasi di browser <strong>Safari</strong>.</li>
                  <li>Ketuk tombol <strong>Share</strong> (ikon panah ke atas) di bilah bawah.</li>
                  <li>Pilih <strong>Add to Home Screen</strong> (Tambahkan ke Layar Utama).</li>
                </ol>
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-700 space-y-2">
                <p className="font-bold text-slate-900">Cara Pasang di HP Android (Chrome):</p>
                <ol className="list-decimal list-inside space-y-1">
                  <li>Buka tautan aplikasi AroSMK di browser <strong>Google Chrome</strong> pada HP Anda.</li>
                  <li>Ketuk menu titik tiga (<strong>⋮</strong>) di pojok kanan atas Chrome.</li>
                  <li>Pilih <strong>Install aplikasi</strong> atau <strong>Tambahkan ke layar utama</strong>.</li>
                </ol>
              </div>
            )}

            {/* Tautan Aplikasi Bersama */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-600">
                Tautan Aplikasi Mobile AroSMK (Bisa Digunakan Semua Orang)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={appUrl}
                  className="flex-1 h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono-tabular text-slate-700"
                />
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="h-9 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                >
                  {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedUrl ? 'Disalin' : 'Salin'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleShareApp}
                  className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Bagikan</span>
                </button>
              </div>
            </div>

            {activeGasUrl && (
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-600">
                  Tautan Web App Spreadsheet (Akses Langsung Semua Pengguna)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={activeGasUrl}
                    className="flex-1 h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono-tabular text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={handleCopyGasUrl}
                    className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    {copiedGasUrl ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedGasUrl ? 'Disalin' : 'Salin'}</span>
                  </button>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold"
            >
              Tutup
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/* =========================================================
   2. PANEL TOMBOL CODE.GS, INDEX.HTML & SINKRONISASI SPREADSHEET
   ========================================================= */
interface SpreadsheetIntegrationBarProps {
  db: Omit<AppDatabase, 'users'>;
  onSyncCompleted: (nextState: Omit<AppDatabase, 'users'>) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export function SpreadsheetIntegrationBar({
  db,
  onSyncCompleted,
  onToast,
}: SpreadsheetIntegrationBarProps) {
  const [previewFile, setPreviewFile] = useState<'Code.gs' | 'Index.html' | null>(null);
  const [previewContent, setPreviewContent] = useState('');
  const [loadingFile, setLoadingFile] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const [showSyncModal, setShowSyncModal] = useState(false);
  const [gasUrl, setGasUrl] = useState(db.schoolProfile.gasWebAppUrl || '');
  const [autoSaveState, setAutoSaveState] = useState<'idle' | 'saving' | 'saved' | 'invalid'>('idle');
  const [syncing, setSyncing] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const serverUrl = db.schoolProfile.gasWebAppUrl || '';
    if (serverUrl) {
      setGasUrl(serverUrl);
      setAutoSaveState('saved');
      try {
        localStorage.setItem(GAS_URL_STORAGE_KEY, serverUrl);
      } catch {
        // ignore
      }
    }
  }, [db.schoolProfile.gasWebAppUrl]);

  const openCodePreview = async (filename: 'Code.gs' | 'Index.html') => {
    setPreviewFile(filename);
    setLoadingFile(true);
    setCopiedCode(false);
    try {
      const res = await fetch(`/api/gas-files/${filename}?raw=1`);
      if (res.ok) {
        setPreviewContent(await res.text());
      } else {
        setPreviewContent('Gagal memuat isi file.');
      }
    } catch {
      setPreviewContent('Gagal memuat isi file.');
    } finally {
      setLoadingFile(false);
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(previewContent);
      setCopiedCode(true);
      onToast(`Kode ${previewFile} berhasil disalin ke clipboard.`, 'success');
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      onToast('Gagal menyalin kode.', 'error');
    }
  };

  const handleSync = useCallback(
    async (direction: 'push' | 'pull', overrideUrl?: string) => {
      const trimmed = (overrideUrl ?? gasUrl).trim();
      if (!trimmed) {
        onToast('Masukkan URL Web App Google Apps Script terlebih dahulu.', 'error');
        return;
      }
      setSyncing(true);
      try {
        const res = await fetch('/api/spreadsheet/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ gasWebAppUrl: trimmed, direction }),
        });
        const data = await res.json();
        if (!res.ok) {
          onToast(data.error || 'Gagal melakukan sinkronisasi.', 'error');
          return;
        }
        if (data.state) {
          onSyncCompleted(data.state);
        }
        setAutoSaveState('saved');
        onToast(
          direction === 'push'
            ? `URL tersimpan & seluruh data tersinkronisasi ke Google Spreadsheet (${data.lastSyncAt}).`
            : `Berhasil menarik data terbaru dari Google Spreadsheet (${data.lastSyncAt}).`,
          'success'
        );
      } catch {
        onToast('Terjadi kesalahan jaringan saat sinkronisasi Spreadsheet.', 'error');
      } finally {
        setSyncing(false);
      }
    },
    [gasUrl, onSyncCompleted, onToast]
  );

  const autoSaveAndOptionallySync = useCallback(
    async (nextUrl: string, triggerImmediatePush: boolean) => {
      const trimmed = nextUrl.trim();
      if (!trimmed) {
        setAutoSaveState('saving');
        const cleared = await persistGasUrlConfig('');
        if (cleared.ok && cleared.state) {
          onSyncCompleted(cleared.state);
        }
        setAutoSaveState('idle');
        return;
      }

      if (!isValidGasUrlClient(trimmed)) {
        setAutoSaveState('invalid');
        return;
      }

      setAutoSaveState('saving');
      const saved = await persistGasUrlConfig(trimmed);
      if (!saved.ok) {
        setAutoSaveState('invalid');
        onToast(saved.error || 'URL Web App tidak valid.', 'error');
        return;
      }
      if (saved.state) {
        onSyncCompleted(saved.state);
      }
      setAutoSaveState('saved');

      if (triggerImmediatePush) {
        await handleSync('push', trimmed);
      }
    },
    [handleSync, onSyncCompleted, onToast]
  );

  const handleUrlInputChange = (value: string) => {
    setGasUrl(value);
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }
    const trimmed = value.trim();
    if (!trimmed) {
      debounceRef.current = setTimeout(() => {
        void autoSaveAndOptionallySync('', false);
      }, 300);
      return;
    }
    if (!isValidGasUrlClient(trimmed)) {
      setAutoSaveState('invalid');
      return;
    }
    setAutoSaveState('saving');
    debounceRef.current = setTimeout(() => {
      void autoSaveAndOptionallySync(trimmed, false);
    }, 350);
  };

  const handleUrlPaste = (pastedText: string) => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }
    const cleaned = pastedText.trim();
    setGasUrl(cleaned);
    if (isValidGasUrlClient(cleaned)) {
      void autoSaveAndOptionallySync(cleaned, true);
    } else if (cleaned) {
      setAutoSaveState('invalid');
    }
  };

  const handlePasteFromClipboardButton = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        onToast('Clipboard kosong. Salin URL Web App terlebih dahulu.', 'error');
        return;
      }
      handleUrlPaste(text);
    } catch {
      onToast('Izin baca clipboard ditolak browser. Tempel langsung dengan Ctrl+V / tahan lama.', 'error');
    }
  };

  return (
    <>
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Integrasi Google Spreadsheet & Aplikasi Mobile
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Unduh/salin file <strong>Code.gs</strong> & <strong>Index.html</strong>, sinkronkan
              database ke Google Spreadsheet, atau pasang aplikasi di HP.
              {db.schoolProfile.gasWebAppUrl && (
                <span className="ml-1 font-medium text-emerald-700">
                  · URL Web App tertancap otomatis
                </span>
              )}
              {db.schoolProfile.lastSyncAt && (
                <span className="ml-1 font-medium text-teal-800">
                  · Sinkron terakhir: {db.schoolProfile.lastSyncAt}
                </span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openCodePreview('Code.gs')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Code2 className="w-4 h-4 text-teal-700" />
              <span>Code.gs</span>
            </button>

            <button
              type="button"
              onClick={() => openCodePreview('Index.html')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileCode2 className="w-4 h-4 text-sky-700" />
              <span>Index.html</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const current = db.schoolProfile.gasWebAppUrl || '';
                setGasUrl(current);
                setAutoSaveState(current && isValidGasUrlClient(current) ? 'saved' : 'idle');
                setShowSyncModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Sinkronisasi Spreadsheet</span>
            </button>

            <DownloadAppButton
              variant="subtle"
              schoolProfile={db.schoolProfile}
              onSyncCompleted={onSyncCompleted}
              onToast={onToast}
            />
          </div>
        </div>
      </div>

      {/* Modal Preview & Download Code.gs / Index.html */}
      {previewFile && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-4xl w-full max-h-[88vh] flex flex-col shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  File Integrasi Google Apps Script: {previewFile}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Salin atau unduh file ini ke project Google Apps Script di Google Spreadsheet Anda.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCode ? 'Tersalin' : 'Salin Kode'}</span>
                </button>
                <a
                  href={`/api/gas-files/${previewFile}`}
                  download={previewFile}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download {previewFile}</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewFile(null)}
                  className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-4 bg-slate-950 text-slate-100">
              {loadingFile ? (
                <p className="text-xs text-slate-400">Memuat kode...</p>
              ) : (
                <pre className="text-xs font-mono-tabular whitespace-pre-wrap break-words leading-relaxed">
                  {previewContent}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Sinkronisasi Spreadsheet */}
      {showSyncModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-6 shadow-xl space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Sinkronisasi Database Spreadsheet
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Tempel URL Web App Google Apps Script sekali — URL langsung tertancap, tersimpan otomatis, dan menyinkronkan perubahan data secara otomatis.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSyncModal(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-700 space-y-1">
              <p className="font-semibold text-slate-900">Panduan Singkat Integrasi:</p>
              <ol className="list-decimal list-inside space-y-0.5">
                <li>Buka Google Sheets baru → menu <strong>Ekstensi</strong> → <strong>Apps Script</strong>.</li>
                <li>Tempelkan isi file <strong>Code.gs</strong> dan buat file HTML bernama <strong>Index</strong> berisi <strong>Index.html</strong>.</li>
                <li>Klik <strong>Deploy → New deployment → Web app</strong> (Akses: <em>Anyone</em>), lalu salin & tempel URL Web App di bawah ini.</li>
              </ol>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  URL Web App Google Apps Script
                </label>
                {db.schoolProfile.spreadsheetUrl && (
                  <a
                    href={db.schoolProfile.spreadsheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline"
                  >
                    <span>Buka Google Spreadsheet</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="url"
                  value={gasUrl}
                  onChange={(e) => handleUrlInputChange(e.target.value)}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData('text');
                    if (pasted) {
                      e.preventDefault();
                      handleUrlPaste(pasted);
                    }
                  }}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="flex-1 h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono-tabular focus:outline-none focus:ring-2 focus:ring-teal-600/25 focus:border-teal-600"
                />
                <button
                  type="button"
                  onClick={handlePasteFromClipboardButton}
                  className="h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 shrink-0"
                >
                  <ClipboardPaste className="w-3.5 h-3.5 text-teal-700" />
                  <span>Tempel</span>
                </button>
              </div>

              {autoSaveState === 'saving' && (
                <p className="mt-1.5 text-xs text-teal-700 inline-flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Menyimpan URL otomatis ke server...</span>
                </p>
              )}
              {autoSaveState === 'saved' && (
                <p className="mt-1.5 text-xs text-emerald-700 inline-flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>URL Web App tertancap dan tersimpan otomatis di database.</span>
                </p>
              )}
              {autoSaveState === 'invalid' && (
                <p className="mt-1.5 text-xs text-amber-700">
                  Masukkan URL Web App Google Apps Script yang valid (awalan https://script.google.com/...).
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={syncing}
                onClick={() => handleSync('push')}
                className="h-10 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>Kirim ke Spreadsheet</span>
              </button>
              <button
                type="button"
                disabled={syncing}
                onClick={() => handleSync('pull')}
                className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Tarik dari Spreadsheet</span>
              </button>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500">Atau unduh cadangan workbook multi-sheet:</span>
              <button
                type="button"
                onClick={() => {
                  exportFullDatabaseXlsx(db);
                  onToast('Workbook lengkap Database_AroSMK_Spreadsheet.xlsx berhasil diunduh.', 'success');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shrink-0"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                <span>Export XLSX Lengkap</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
