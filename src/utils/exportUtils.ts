import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  AppDatabase,
  AttendanceStatus,
  JurusanSMK,
  NomorRombel,
  SchoolProfile,
  Student,
  StudentGradeRecord,
  Teacher,
  TingkatKelas,
  UserAccount,
} from '../types';

export function exportStudentsToXlsx(students: Student[]): void {
  const rows = students.map((s, idx) => ({
    No: idx + 1,
    'Nama Siswa': s.nama,
    'Jenis Kelamin': s.jenisKelamin,
    Kelas: s.kelas,
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data Siswa');
  XLSX.writeFile(wb, 'Data_Siswa_AroSMK.xlsx');
}

function parseKelasComponents(kelasStr: string): {
  tingkat: TingkatKelas;
  jurusan: JurusanSMK;
  rombel: NomorRombel;
  kelas: string;
} {
  const cleaned = (kelasStr || '').trim().toUpperCase();
  const parts = cleaned.split(/\s+/);
  const tingkat: TingkatKelas = parts[0] === 'XI' || parts[0] === 'XII' ? parts[0] : 'X';
  const jurusan: JurusanSMK =
    parts[1] === 'AKL' || parts[1] === 'MP' || parts[1] === 'PPLG' ? parts[1] : 'PPLG';
  const rombel: NomorRombel =
    parts[2] === '1' || parts[2] === '2' || parts[2] === '3' || parts[2] === '4' || parts[2] === '5'
      ? parts[2]
      : '1';
  return {
    tingkat,
    jurusan,
    rombel,
    kelas: `${tingkat} ${jurusan} ${rombel}`,
  };
}

export async function importStudentsFromXlsx(file: File): Promise<Student[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
  return raw
    .map((row, idx): Student | null => {
      const nama = String(row['Nama Siswa'] || row['nama'] || row['Nama'] || '').trim();
      if (!nama) return null;
      const jkRaw = String(row['Jenis Kelamin'] || row['JK'] || row['jenisKelamin'] || 'Laki-laki').trim();
      const jenisKelamin: 'Laki-laki' | 'Perempuan' =
        jkRaw.toLowerCase().startsWith('p') ? 'Perempuan' : 'Laki-laki';
      const kelasRaw = String(row['Kelas'] || row['kelas'] || 'X PPLG 1');
      const parsed = parseKelasComponents(kelasRaw);
      return {
        id: `std-imp-${Date.now()}-${idx}`,
        nama,
        jenisKelamin,
        ...parsed,
      };
    })
    .filter((item): item is Student => item !== null);
}

export function exportTeachersToXlsx(teachers: Teacher[]): void {
  const rows = teachers.map((t, idx) => ({
    No: idx + 1,
    'Nama Guru': t.nama,
    'Jenis Kelamin': t.jenisKelamin,
    'Guru Mata Pelajaran': t.mataPelajaran,
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data Guru');
  XLSX.writeFile(wb, 'Data_Guru_AroSMK.xlsx');
}

export async function importTeachersFromXlsx(file: File): Promise<Teacher[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
  return raw
    .map((row, idx): Teacher | null => {
      const nama = String(row['Nama Guru'] || row['nama'] || row['Nama'] || '').trim();
      if (!nama) return null;
      const jkRaw = String(row['Jenis Kelamin'] || row['JK'] || 'Laki-laki').trim();
      const jenisKelamin: 'Laki-laki' | 'Perempuan' =
        jkRaw.toLowerCase().startsWith('p') ? 'Perempuan' : 'Laki-laki';
      const mataPelajaran = String(
        row['Guru Mata Pelajaran'] || row['Mata Pelajaran'] || row['Mapel'] || 'Umum'
      ).trim();
      return {
        id: `tch-imp-${Date.now()}-${idx}`,
        nama,
        jenisKelamin,
        mataPelajaran,
      };
    })
    .filter((item): item is Teacher => item !== null);
}

export interface AttendanceRecapRow {
  no: number;
  studentName: string;
  H: number;
  S: number;
  I: number;
  A: number;
  selectedStatus: AttendanceStatus;
}

export function exportAttendancePdf(params: {
  profile: SchoolProfile;
  kelas: string;
  periodeLabel: string;
  waliKelasName: string;
  rows: AttendanceRecapRow[];
}): void {
  const { profile, kelas, periodeLabel, waliKelasName, rows } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text(profile.namaSekolah.toUpperCase(), 105, 16, { align: 'center' });

  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `${profile.alamatSekolah} · Telp: ${profile.telp} · NPSN: ${profile.npsn}`,
    105,
    22,
    { align: 'center' }
  );
  doc.line(14, 26, 196, 26);

  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text('REKAPITULASI ABSENSI SISWA', 105, 34, { align: 'center' });

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(`Kelas: ${kelas}`, 14, 42);
  doc.text(`Periode: ${periodeLabel}`, 14, 48);
  doc.text(`Wali Kelas: ${waliKelasName || '-'}`, 14, 54);

  autoTable(doc, {
    startY: 60,
    head: [['No', 'Nama Siswa', 'Hadir (H)', 'Sakit (S)', 'Ijin (I)', 'Alpha (A)', 'Keterangan']],
    body: rows.map((r) => [
      r.no,
      r.studentName,
      r.H,
      r.S,
      r.I,
      r.A,
      r.selectedStatus === 'H'
        ? 'Hadir'
        : r.selectedStatus === 'S'
        ? 'Sakit'
        : r.selectedStatus === 'I'
        ? 'Ijin'
        : 'Alpha',
    ]),
    styles: { fontSize: 9, cellPadding: 2.5 },
    headStyles: { fillColor: [15, 118, 110], textColor: 255 },
    columnStyles: {
      0: { halign: 'center', cellWidth: 12 },
      2: { halign: 'center', cellWidth: 20 },
      3: { halign: 'center', cellWidth: 20 },
      4: { halign: 'center', cellWidth: 20 },
      5: { halign: 'center', cellWidth: 20 },
      6: { halign: 'center', cellWidth: 26 },
    },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 140;
  const sigY = Math.min(finalY + 18, 255);

  doc.setFontSize(10);
  doc.text('Mengetahui,', 14, sigY);
  doc.text('Kepala Sekolah', 14, sigY + 5);
  doc.setFont('helvetica', 'bold');
  doc.text(profile.namaKepalaSekolah || '-', 14, sigY + 26);
  doc.setFont('helvetica', 'normal');
  doc.text(`NUPTK. ${profile.nuptk || '-'}`, 14, sigY + 31);

  doc.text('Wali Kelas,', 138, sigY + 5);
  doc.setFont('helvetica', 'bold');
  doc.text(waliKelasName || '-', 138, sigY + 26);

  doc.save(`Absensi_${kelas.replace(/\s+/g, '_')}.pdf`);
}

export function exportRaporPdf(params: {
  profile: SchoolProfile;
  student: Student;
  tahunPelajaran: string;
  semester: string;
  waliKelasName: string;
  subjectRows: Array<{
    no: number;
    mataPelajaran: string;
    guruNama: string;
    nilaiAkhir: number | string;
    capaianKompetensi: string;
  }>;
  attendanceSummary: { H: number; S: number; I: number; A: number };
}): void {
  const { profile, student, tahunPelajaran, semester, waliKelasName, subjectRows, attendanceSummary } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('LAPORAN HASIL BELAJAR (RAPOR) PESERTA DIDIK', 105, 16, { align: 'center' });
  doc.setFontSize(11);
  doc.text(profile.namaSekolah.toUpperCase(), 105, 22, { align: 'center' });
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`${profile.alamatSekolah} · Kode Pos ${profile.kodePos} · Telp ${profile.telp}`, 105, 27, {
    align: 'center',
  });
  doc.line(14, 31, 196, 31);

  doc.setFontSize(9.5);
  doc.text(`Nama Peserta Didik : ${student.nama}`, 14, 38);
  doc.text(`Jenis Kelamin      : ${student.jenisKelamin}`, 14, 44);
  doc.text(`Kelas / Kompetensi : ${student.kelas}`, 14, 50);

  doc.text(`Tahun Pelajaran : ${tahunPelajaran}`, 125, 38);
  doc.text(`Semester        : ${semester}`, 125, 44);
  doc.text(`Kurikulum       : ${profile.kurikulum}`, 125, 50);

  autoTable(doc, {
    startY: 56,
    head: [['No', 'Mata Pelajaran', 'Nilai Akhir', 'Capaian Kompetensi']],
    body: subjectRows.map((r) => [r.no, `${r.mataPelajaran}\n(${r.guruNama})`, r.nilaiAkhir, r.capaianKompetensi]),
    styles: { fontSize: 8.5, cellPadding: 2.8, valign: 'top' },
    headStyles: { fillColor: [15, 118, 110], textColor: 255 },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      1: { cellWidth: 48 },
      2: { halign: 'center', cellWidth: 22 },
      3: { cellWidth: 102 },
    },
  });

  const afterTableY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 130;
  autoTable(doc, {
    startY: afterTableY + 8,
    head: [['Ketidakhadiran', 'Jumlah Hari']],
    body: [
      ['Hadir (H)', `${attendanceSummary.H} hari`],
      ['Sakit (S)', `${attendanceSummary.S} hari`],
      ['Ijin (I)', `${attendanceSummary.I} hari`],
      ['Tanpa Keterangan (Alpha)', `${attendanceSummary.A} hari`],
    ],
    styles: { fontSize: 8.5, cellPadding: 2 },
    headStyles: { fillColor: [51, 65, 85], textColor: 255 },
    tableWidth: 85,
  });

  const sigBase =
    ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || afterTableY + 40) + 14;
  const sigY = Math.min(sigBase, 252);

  doc.setFontSize(9.5);
  doc.text('Mengetahui,', 14, sigY);
  doc.text('Kepala Sekolah', 14, sigY + 5);
  doc.setFont('helvetica', 'bold');
  doc.text(profile.namaKepalaSekolah || '-', 14, sigY + 25);
  doc.setFont('helvetica', 'normal');
  doc.text(`NUPTK. ${profile.nuptk || '-'}`, 14, sigY + 30);

  doc.text('Wali Kelas,', 136, sigY + 5);
  doc.setFont('helvetica', 'bold');
  doc.text(waliKelasName || '-', 136, sigY + 25);

  doc.save(`Rapor_${student.nama.replace(/\s+/g, '_')}_${student.kelas.replace(/\s+/g, '_')}.pdf`);
}

export function exportRaporToXlsx(params: {
  kelas: string;
  tahunPelajaran: string;
  semester: string;
  students: Student[];
  grades: StudentGradeRecord[];
  subjects: string[];
}): void {
  const { kelas, tahunPelajaran, semester, students, grades, subjects } = params;
  const rows = students.map((s, idx) => {
    const base: Record<string, string | number> = {
      No: idx + 1,
      'Nama Siswa': s.nama,
      Kelas: s.kelas,
      'Tahun Pelajaran': tahunPelajaran,
      Semester: semester,
    };
    subjects.forEach((subj) => {
      const rec = grades.find(
        (g) =>
          g.studentId === s.id &&
          g.kelas === kelas &&
          g.tahunPelajaran === tahunPelajaran &&
          g.semester === semester &&
          g.mataPelajaran === subj
      );
      base[`${subj} (Nilai Akhir)`] = rec?.nilaiAkhir ?? '-';
      base[`${subj} (Capaian)`] = rec?.capaianAkhir || '-';
    });
    return base;
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Rekap Rapor');
  XLSX.writeFile(wb, `Rekap_Rapor_${kelas.replace(/\s+/g, '_')}.xlsx`);
}

export function exportFullDatabaseXlsx(db: Omit<AppDatabase, 'users'>): void {
  const wb = XLSX.utils.book_new();
  const safeSheet = (name: string, data: unknown[]) => {
    const rows = data.length > 0 ? (data as Array<Record<string, unknown>>) : [{ Info: 'Kosong' }];
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, name);
  };

  safeSheet('SchoolProfile', [
    {
      namaSekolah: db.schoolProfile.namaSekolah,
      namaKepalaSekolah: db.schoolProfile.namaKepalaSekolah,
      nuptk: db.schoolProfile.nuptk,
      npsn: db.schoolProfile.npsn,
      akreditasi: db.schoolProfile.akreditasi,
      kurikulum: db.schoolProfile.kurikulum,
      kodePos: db.schoolProfile.kodePos,
      alamatSekolah: db.schoolProfile.alamatSekolah,
      telp: db.schoolProfile.telp,
    },
  ]);
  safeSheet('Students', db.students);
  safeSheet('Teachers', db.teachers);
  safeSheet('Subjects', db.subjects);
  safeSheet('ClassRooms', db.classRooms);
  safeSheet('SubjectTeachers', db.subjectTeachers);
  safeSheet('HomeroomTeachers', db.homeroomTeachers);
  safeSheet('Journals', db.journals);
  safeSheet('KKTP', db.kktpSettings);
  safeSheet('Grades', db.grades);
  safeSheet('Attendance', db.attendance);

  XLSX.writeFile(wb, 'Database_AroSMK_Spreadsheet.xlsx');
}

export type BackupDatabaseInput = Omit<AppDatabase, 'users'> & {
  users?: Array<Omit<UserAccount, 'password'>>;
};

export function triggerJsonBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportDatabaseToJson(db: BackupDatabaseInput): string {
  const now = new Date();
  const dateTag = now.toISOString().slice(0, 10);
  const filename = `Backup_Database_AroSMK_${dateTag}.json`;
  const payload = {
    backupMeta: {
      app: 'AroSMK - Aplikasi Rapor Online SMK',
      exportedAt: now.toISOString(),
      formatVersion: '1.0',
    },
    users: db.users ?? [],
    schoolProfile: db.schoolProfile,
    students: db.students,
    teachers: db.teachers,
    subjects: db.subjects,
    classRooms: db.classRooms,
    subjectTeachers: db.subjectTeachers,
    homeroomTeachers: db.homeroomTeachers,
    journals: db.journals,
    kktpSettings: db.kktpSettings,
    grades: db.grades,
    attendance: db.attendance,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  triggerJsonBlobDownload(blob, filename);
  return filename;
}
