import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { createSampleDataset, parseScoreInput, RawStudentRow, ThreeTierResult } from './threeTierEngine';

export interface BatchExportMeta {
  className: string;
  subjectName: string;
  academicTerm: string;
  teacherName?: string;
  schoolName?: string;
}

export interface DetectedScoreColumn {
  colIndex: number;
  label: string;
  rows: RawStudentRow[];
}

export interface ParsedSheetOption {
  sheetName: string;
  scoreColumns: DetectedScoreColumn[];
  defaultScoreColIndex: number;
  rows: RawStudentRow[];
  detectedClassName?: string;
  detectedSubjectName?: string;
}

export interface ParsedWorkbookResult {
  fileName: string;
  sheets: ParsedSheetOption[];
  defaultSheetName: string;
}

const FOOTER_STOP_WORDS = [
  'rata-rata',
  'rata rata',
  'rerata',
  'average',
  'jumlah',
  'total',
  'nilai tertinggi',
  'nilai terendah',
  'tertinggi',
  'terendah',
  'maksimum',
  'minimum',
  'kkm',
  'kktp',
  'tuntas',
  'belum tuntas',
  'persentase',
  'mengetahui',
  'kepala sekolah',
  'guru mata pelajaran',
  'wali kelas',
  'catatan',
  'keterangan',
];

function normalizeHeaderText(val: unknown): string {
  return String(val ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeHeaderLower(val: unknown): string {
  return normalizeHeaderText(val).toLowerCase();
}

function cleanScoreValue(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return '';
    return String(Math.round(raw * 100) / 100);
  }
  let s = String(raw).trim();
  if (!s) return '';

  // Handle percentage strings e.g. "85%" or "85,5%"
  if (s.endsWith('%')) {
    s = s.slice(0, -1).trim();
  }
  // Handle fraction out of 100 e.g. "85/100" or "85 / 100"
  const fracMatch = s.match(/^(-?\d+(?:[.,]\d+)?)\s*\/\s*100$/);
  if (fracMatch) {
    s = fracMatch[1];
  }
  return s.replace(',', '.');
}

function isFooterSummaryRow(cells: unknown[], nameText: string): boolean {
  const candidates = [
    normalizeHeaderLower(nameText),
    normalizeHeaderLower(cells[0]),
    normalizeHeaderLower(cells[1]),
  ].filter(Boolean);

  for (const text of candidates) {
    if (
      FOOTER_STOP_WORDS.some(
        (w) => text === w || text.startsWith(`${w} `) || text.startsWith(`${w}:`)
      )
    ) {
      return true;
    }
    if (/^nip\.?\s*\d*/i.test(text) && text.length < 30) {
      return true;
    }
  }
  return false;
}

function isNumberingSubheaderRow(cells: unknown[]): boolean {
  const nonEmpty = cells.map((c) => normalizeHeaderText(c)).filter(Boolean);
  if (nonEmpty.length < 2) return false;
  const sequentialHits = nonEmpty.filter((c) => /^\(?[1-9]\d?\)?$/.test(c));
  return sequentialHits.length >= Math.min(3, nonEmpty.length) && sequentialHits.length === nonEmpty.length;
}

function scoreColumnPriority(labelLower: string): number {
  if (!labelLower) return 10;
  if (/(nilai\s*awal|nilai\s*mentah|raw\s*score|initial\s*score|nilai\s*asli|nilai\s*murni)/.test(labelLower)) {
    return 100;
  }
  if (labelLower === 'nilai' || labelLower === 'score' || labelLower === 'skor') return 95;
  if (/(rata-rata|rata rata|rerata|average|avg)/.test(labelLower)) return 90;
  if (/(nilai\s*akhir|nilai\s*rapor|nilai\s*pengetahuan|nilai\s*sumatif|sumatif)/.test(labelLower)) return 85;
  if (/(nilai|skor|score|angka|poin|points|hasil)/.test(labelLower)) return 80;
  if (/(pts|uts|pas|uas|uh|ph|formatif|tugas|ujian|quiz|total)/.test(labelLower)) return 70;
  return 40;
}

function isNameHeader(h: string): boolean {
  if (!h) return false;
  if (/(nama\s*depan|first\s*name|nama\s*belakang|last\s*name|nama\s*orang\s*tua|nama\s*wali|nama\s*sekolah|nama\s*guru|nama\s*mapel|nama\s*kelas)/.test(h)) {
    return false;
  }
  return (
    h === 'nama' ||
    h === 'name' ||
    h === 'siswa' ||
    h === 'murid' ||
    /(nama\s*siswa|nama\s*lengkap|nama\s*peserta\s*didik|peserta\s*didik|nama\s*mahasiswa|nama\s*murid|student\s*name|full\s*name)/.test(
      h
    )
  );
}

function isFirstNameHeader(h: string): boolean {
  return /(nama\s*depan|first\s*name|given\s*name)/.test(h);
}

function isLastNameHeader(h: string): boolean {
  return /(nama\s*belakang|last\s*name|surname|family\s*name)/.test(h);
}

function nisHeaderPriority(h: string): number {
  if (!h) return 0;
  if (/(nisn|nis|no\.?\s*induk|nomor\s*induk|nim|nrp|id\s*siswa|student\s*id)/.test(h)) return 100;
  if (/^(id|kode)$/.test(h)) return 60;
  if (/^(no\.?|nomor|absen|no\.?\s*urut|urut|no\.?\s*absen)$/.test(h)) return 40;
  return 0;
}

function looksLikeScoreKeyword(h: string): boolean {
  return /(nilai|skor|score|rata-rata|rata rata|rerata|average|avg|angka|poin|points|hasil|total|pts|uts|pas|uas|uh|ph|sumatif|formatif|tugas|ujian|quiz|kd\s*\d)/.test(
    h
  );
}

function parseDelimitedTextToMatrix(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/);
  const nonEmptySample = lines.filter((l) => l.trim().length > 0).slice(0, 10);
  const sampleJoined = nonEmptySample.join('\n');

  const tabCount = (sampleJoined.match(/\t/g) || []).length;
  const semiCount = (sampleJoined.match(/;/g) || []).length;
  const commaCount = (sampleJoined.match(/,/g) || []).length;

  const delimiter = tabCount >= semiCount && tabCount >= commaCount && tabCount > 0
    ? '\t'
    : semiCount > commaCount
      ? ';'
      : ',';

  const matrix: string[][] = [];
  for (const line of lines) {
    if (!line.trim()) {
      matrix.push([]);
      continue;
    }
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    matrix.push(cells);
  }
  return matrix;
}

function buildMatrixFromSheet(sheet: XLSX.WorkSheet): unknown[][] {
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true });
  const rangeRef = sheet['!ref'];
  if (rangeRef) {
    const range = XLSX.utils.decode_range(rangeRef);
    // Preserve percentage-formatted cells like 0.85 -> "85%"
    for (let r = range.s.r; r <= range.e.r; r++) {
      for (let c = range.s.c; c <= range.e.c; c++) {
        const addr = XLSX.utils.encode_cell({ r, c });
        const cell = sheet[addr];
        if (cell && cell.t === 'n' && typeof cell.w === 'string' && cell.w.includes('%')) {
          if (!matrix[r]) matrix[r] = [];
          matrix[r][c] = cell.w;
        }
      }
    }
  }

  // Expand merged cells in the top 30 rows so multi-row/multi-col headers stay readable
  const merges = sheet['!merges'] || [];
  for (const merge of merges) {
    if (merge.s.r > 30) continue;
    const topLeft = matrix[merge.s.r]?.[merge.s.c];
    if (topLeft === undefined || String(topLeft).trim() === '') continue;
    for (let r = merge.s.r; r <= Math.min(merge.e.r, 30); r++) {
      if (!matrix[r]) matrix[r] = [];
      for (let c = merge.s.c; c <= merge.e.c; c++) {
        if (String(matrix[r][c] ?? '').trim() === '') {
          matrix[r][c] = topLeft;
        }
      }
    }
  }

  return matrix;
}

function extractMetadataHints(matrix: unknown[][], headerIdx: number): {
  detectedClassName?: string;
  detectedSubjectName?: string;
} {
  let detectedClassName: string | undefined;
  let detectedSubjectName: string | undefined;

  const limit = Math.min(headerIdx > 0 ? headerIdx : 12, matrix.length);
  for (let r = 0; r < limit; r++) {
    const row = matrix[r] || [];
    for (let c = 0; c < row.length; c++) {
      const text = normalizeHeaderText(row[c]);
      const lower = text.toLowerCase();
      if (!text) continue;

      const classMatch = text.match(/^(?:kelas|rombel)\s*[:=]\s*(.+)$/i);
      if (classMatch && classMatch[1].trim()) {
        detectedClassName = classMatch[1].trim();
      } else if (/^(?:kelas|rombel)\s*[:=]?$/i.test(lower) && row[c + 1]) {
        const nextVal = normalizeHeaderText(row[c + 1]).replace(/^:\s*/, '');
        if (nextVal) detectedClassName = nextVal;
      }

      const subjMatch = text.match(/^(?:mata\s*pelajaran|mapel|bidang\s*studi)\s*[:=]\s*(.+)$/i);
      if (subjMatch && subjMatch[1].trim()) {
        detectedSubjectName = subjMatch[1].trim();
      } else if (/^(?:mata\s*pelajaran|mapel)\s*[:=]?$/i.test(lower) && row[c + 1]) {
        const nextVal = normalizeHeaderText(row[c + 1]).replace(/^:\s*/, '');
        if (nextVal) detectedSubjectName = nextVal;
      }
    }
  }

  return { detectedClassName, detectedSubjectName };
}

function parseMatrixToSheetOption(sheetName: string, matrix: unknown[][]): ParsedSheetOption | null {
  if (!matrix || matrix.length === 0) return null;

  const maxCols = matrix.reduce((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), 0);
  if (maxCols < 2) return null;

  // Step 1: Scan top 30 rows for a structured header row (single-row or 2-row merged header)
  let headerRowIdx = -1;
  let dataStartIdx = 0;
  let nameCol = -1;
  let firstNameCol = -1;
  let lastNameCol = -1;
  let nisCol = -1;
  let headerLabels: string[] = [];

  const scanLimit = Math.min(30, matrix.length);
  for (let r = 0; r < scanLimit; r++) {
    const row = matrix[r] || [];
    const nextRow = matrix[r + 1] || [];

    const singleLower = Array.from({ length: maxCols }, (_, c) => normalizeHeaderLower(row[c]));
    const combinedLabels = Array.from({ length: maxCols }, (_, c) => {
      const top = normalizeHeaderText(row[c]);
      const sub = normalizeHeaderText(nextRow[c]);
      if (!top) return sub;
      if (!sub || sub.toLowerCase() === top.toLowerCase()) return top;
      return `${top} ${sub}`;
    });
    const combinedLower = combinedLabels.map((l) => l.toLowerCase());

    let candidateName = singleLower.findIndex((h) => isNameHeader(h));
    let candidateFirst = singleLower.findIndex((h) => isFirstNameHeader(h));
    let candidateLast = singleLower.findIndex((h) => isLastNameHeader(h));

    let useTwoRow = false;
    if (candidateName === -1 && candidateFirst === -1) {
      candidateName = combinedLower.findIndex((h) => isNameHeader(h));
      candidateFirst = combinedLower.findIndex((h) => isFirstNameHeader(h));
      candidateLast = combinedLower.findIndex((h) => isLastNameHeader(h));
      if (candidateName !== -1 || candidateFirst !== -1) {
        useTwoRow = true;
      }
    } else if (r + 1 < matrix.length) {
      // Check if next row looks like a sub-header (e.g. "Pengetahuan" / "Awal" / "(1)")
      const nextHasScoreSub = Array.from({ length: maxCols }, (_, c) => normalizeHeaderLower(nextRow[c])).some(
        (sub) =>
          looksLikeScoreKeyword(sub) ||
          /^(awal|akhir|murni|mentah|pengetahuan|keterampilan)$/.test(sub)
      );
      const nextNameCellEmpty =
        candidateName !== -1 &&
        (!normalizeHeaderText(nextRow[candidateName]) ||
          normalizeHeaderLower(nextRow[candidateName]) === normalizeHeaderLower(row[candidateName]));
      if (nextHasScoreSub && nextNameCellEmpty) {
        useTwoRow = true;
      }
    }

    if (candidateName !== -1 || (candidateFirst !== -1 && candidateLast !== -1)) {
      const activeLower = useTwoRow ? combinedLower : singleLower;
      const activeLabels = useTwoRow
        ? combinedLabels
        : Array.from({ length: maxCols }, (_, c) => normalizeHeaderText(row[c]));

      // Check best NIS column
      let bestNisCol = -1;
      let bestNisPrio = 0;
      activeLower.forEach((h, c) => {
        if (c === candidateName || c === candidateFirst || c === candidateLast) return;
        const prio = nisHeaderPriority(h);
        if (prio > bestNisPrio) {
          bestNisPrio = prio;
          bestNisCol = c;
        }
      });

      headerRowIdx = r;
      dataStartIdx = useTwoRow ? r + 2 : r + 1;
      nameCol = candidateName;
      firstNameCol = candidateFirst;
      lastNameCol = candidateLast;
      nisCol = bestNisCol;
      headerLabels = activeLabels;
      break;
    }
  }

  // Step 2: Build candidate score columns
  const candidateScoreCols: Array<{ colIndex: number; label: string; priority: number }> = [];

  if (headerRowIdx !== -1) {
    // Skip potential numbering row immediately after header
    if (dataStartIdx < matrix.length && isNumberingSubheaderRow(matrix[dataStartIdx] || [])) {
      dataStartIdx++;
    }

    const excluded = new Set([nameCol, firstNameCol, lastNameCol, nisCol].filter((x) => x >= 0));

    for (let c = 0; c < maxCols; c++) {
      if (excluded.has(c)) continue;
      const label = headerLabels[c] || `Kolom ${XLSX.utils.encode_col(c)}`;
      const lower = label.toLowerCase();

      // Count how many non-empty rows below header parse as 0..100 scores
      let nonEmpty = 0;
      let numericValid = 0;
      for (let r = dataStartIdx; r < Math.min(matrix.length, dataStartIdx + 40); r++) {
        const rawCell = matrix[r]?.[c];
        const txt = normalizeHeaderText(rawCell);
        if (!txt) continue;
        nonEmpty++;
        const cleaned = cleanScoreValue(rawCell);
        const num = parseScoreInput(cleaned);
        if (num !== null && num >= 0 && num <= 100) {
          numericValid++;
        }
      }

      const keywordMatched = looksLikeScoreKeyword(lower);
      const isMostlyScores = nonEmpty > 0 && numericValid / nonEmpty >= 0.55;

      // Avoid picking a "No" or "Absen" sequential column if another column matches
      const isIndexCol = /^(no\.?|nomor|absen|urut)$/.test(lower);
      const isGenderOrClassCol = /^(l\/p|jk|jenis\s*kelamin|kelamin|kelas|rombel|predikat|keterangan|status)$/.test(
        lower
      );

      if (!isIndexCol && !isGenderOrClassCol && (keywordMatched || isMostlyScores)) {
        candidateScoreCols.push({
          colIndex: c,
          label: headerLabels[c] || `Kolom ${XLSX.utils.encode_col(c)}`,
          priority: keywordMatched ? scoreColumnPriority(lower) : 35,
        });
      }
    }
  } else {
    // Step 3: Headerless heuristic detection!
    // Find first row with >= 2 non-empty cells that looks like student data
    let startGuess = 0;
    for (let r = 0; r < Math.min(20, matrix.length); r++) {
      const cells = (matrix[r] || []).map((c) => normalizeHeaderText(c)).filter(Boolean);
      if (cells.length >= 2) {
        const hasScoreLike = cells.some((c) => {
          const n = parseScoreInput(cleanScoreValue(c));
          return n !== null && n >= 0 && n <= 100;
        });
        const hasTextLike = cells.some((c) => /[a-zA-Z]{2,}/.test(c));
        if (hasScoreLike && hasTextLike) {
          startGuess = r;
          break;
        }
      }
    }
    dataStartIdx = startGuess;

    const sampleEnd = Math.min(matrix.length, dataStartIdx + 40);
    const colStats = Array.from({ length: maxCols }, (_, c) => {
      let nonEmpty = 0;
      let scoreCount = 0;
      let alphaCount = 0;
      let totalTextLen = 0;
      let sequentialHits = 0;
      let prevNum = 0;

      for (let r = dataStartIdx; r < sampleEnd; r++) {
        const raw = matrix[r]?.[c];
        const txt = normalizeHeaderText(raw);
        if (!txt) continue;
        nonEmpty++;
        totalTextLen += txt.length;
        const cleaned = cleanScoreValue(raw);
        const num = parseScoreInput(cleaned);
        if (num !== null && num >= 0 && num <= 100) {
          scoreCount++;
          if (Number.isInteger(num) && num === prevNum + 1) {
            sequentialHits++;
          }
          prevNum = num;
        }
        if (/[a-zA-Z]{2,}/.test(txt) && !/^(l|p|laki-laki|perempuan)$/i.test(txt)) {
          alphaCount++;
        }
      }

      return {
        col: c,
        nonEmpty,
        scoreRatio: nonEmpty > 0 ? scoreCount / nonEmpty : 0,
        alphaRatio: nonEmpty > 0 ? alphaCount / nonEmpty : 0,
        avgLen: nonEmpty > 0 ? totalTextLen / nonEmpty : 0,
        isSequentialIndex: nonEmpty >= 3 && sequentialHits >= nonEmpty - 2,
      };
    });

    // Pick name column: highest alphaRatio & longest average string
    const bestNameStat = [...colStats]
      .filter((s) => s.nonEmpty > 0 && s.alphaRatio >= 0.6)
      .sort((a, b) => b.alphaRatio * 10 + b.avgLen - (a.alphaRatio * 10 + a.avgLen))[0];

    if (!bestNameStat) return null;
    nameCol = bestNameStat.col;

    // Pick score columns: scoreRatio >= 0.55 and not purely sequential index (if non-sequential exists)
    const numericCols = colStats.filter(
      (s) => s.col !== nameCol && s.nonEmpty > 0 && s.scoreRatio >= 0.55
    );
    const nonSeqScores = numericCols.filter((s) => !s.isSequentialIndex);
    const chosenScoreCols = nonSeqScores.length > 0 ? nonSeqScores : numericCols;

    chosenScoreCols.forEach((s) => {
      candidateScoreCols.push({
        colIndex: s.col,
        label: `Kolom ${XLSX.utils.encode_col(s.col)}`,
        priority: 50,
      });
    });

    // Pick NIS column: remaining column (prefer non-sequential ID or longer numeric code)
    const scoreSet = new Set(chosenScoreCols.map((s) => s.col));
    const remaining = colStats.filter(
      (s) => s.col !== nameCol && !scoreSet.has(s.col) && s.nonEmpty > 0 && s.alphaRatio < 0.6
    );
    if (remaining.length > 0) {
      remaining.sort((a, b) => (a.isSequentialIndex ? 1 : 0) - (b.isSequentialIndex ? 1 : 0));
      nisCol = remaining[0].col;
    }
  }

  if (candidateScoreCols.length === 0) return null;

  candidateScoreCols.sort((a, b) => b.priority - a.priority || a.colIndex - b.colIndex);

  const extractForScoreCol = (targetScoreCol: number): RawStudentRow[] => {
    const rows: RawStudentRow[] = [];
    for (let r = dataStartIdx; r < matrix.length; r++) {
      const row = matrix[r];
      if (!row || row.every((cell) => normalizeHeaderText(cell) === '')) continue;

      let studentName = '';
      if (nameCol !== -1) {
        studentName = normalizeHeaderText(row[nameCol]);
      } else if (firstNameCol !== -1) {
        const first = normalizeHeaderText(row[firstNameCol]);
        const last = lastNameCol !== -1 ? normalizeHeaderText(row[lastNameCol]) : '';
        studentName = [first, last].filter(Boolean).join(' ');
      }

      if (isFooterSummaryRow(row, studentName)) {
        break;
      }

      const rawScore = cleanScoreValue(row[targetScoreCol]);
      // Skip rows that have neither name nor score (often decorative spacers)
      if (!studentName && !rawScore) continue;
      // Skip repeated header row inside sheet
      if (studentName && isNameHeader(studentName.toLowerCase())) continue;

      const rawNis = nisCol !== -1 ? normalizeHeaderText(row[nisCol]) : '';
      rows.push({
        id: `imp-${Date.now()}-${r}-${targetScoreCol}`,
        nis: rawNis || String(rows.length + 1),
        studentName,
        rawScore,
      });
    }
    return rows;
  };

  const scoreColumns: DetectedScoreColumn[] = [];
  for (const col of candidateScoreCols) {
    const extracted = extractForScoreCol(col.colIndex);
    if (extracted.length > 0) {
      scoreColumns.push({
        colIndex: col.colIndex,
        label: col.label,
        rows: extracted,
      });
    }
  }

  if (scoreColumns.length === 0) return null;

  const hints = extractMetadataHints(matrix, headerRowIdx);
  return {
    sheetName,
    scoreColumns,
    defaultScoreColIndex: scoreColumns[0].colIndex,
    rows: scoreColumns[0].rows,
    detectedClassName: hints.detectedClassName,
    detectedSubjectName: hints.detectedSubjectName,
  };
}

export async function parseSpreadsheetWorkbook(file: File): Promise<ParsedWorkbookResult> {
  const lowerName = file.name.toLowerCase();
  const sheets: ParsedSheetOption[] = [];

  if (lowerName.endsWith('.csv') || lowerName.endsWith('.tsv')) {
    const text = await file.text();
    const matrix = parseDelimitedTextToMatrix(text);
    const parsed = parseMatrixToSheetOption(file.name, matrix);
    if (parsed) {
      sheets.push(parsed);
    }
  } else {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
      throw new Error('File tidak memiliki lembar kerja yang terbaca.');
    }

    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet) continue;
      const matrix = buildMatrixFromSheet(sheet);
      const parsed = parseMatrixToSheetOption(sheetName, matrix);
      if (parsed) {
        sheets.push(parsed);
      }
    }
  }

  if (sheets.length === 0) {
    throw new Error(
      'Tidak ditemukan tabel nilai siswa yang dapat dikenali. Pastikan file memiliki kolom Nama dan kolom Nilai (angka 0–100).'
    );
  }

  // Pick the sheet with the most detected student rows as default
  const bestSheet = [...sheets].sort((a, b) => b.rows.length - a.rows.length)[0];

  return {
    fileName: file.name,
    sheets,
    defaultSheetName: bestSheet.sheetName,
  };
}

export async function parseSpreadsheetFile(file: File): Promise<RawStudentRow[]> {
  const workbookResult = await parseSpreadsheetWorkbook(file);
  const chosen =
    workbookResult.sheets.find((s) => s.sheetName === workbookResult.defaultSheetName) ||
    workbookResult.sheets[0];
  return chosen.rows;
}

export function downloadTemplateXlsx() {
  const samples = createSampleDataset();
  const rows = samples.map((s) => ({
    NIS: s.nis,
    'Nama Siswa': s.studentName,
    'Nilai Awal': Number(s.rawScore),
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [{ wch: 14 }, { wch: 28 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, ws, 'Template_Nilai');
  XLSX.writeFile(wb, 'Template_Nilai_FairGrade.xlsx');
}

export function buildResultsWorkbook(
  meta: BatchExportMeta,
  result: ThreeTierResult
): { workbook: XLSX.WorkBook; fileName: string } {
  const wb = XLSX.utils.book_new();

  const reportRows = result.validRows.map((row, idx) => ({
    No: idx + 1,
    NIS: row.nis,
    'Nama Siswa': row.studentName,
    'Nilai Awal': row.initialScore,
    'Nilai Akhir (e-Rapor)': row.finalScore,
    Selisih: row.diff > 0 ? `+${row.diff}` : String(row.diff),
    'Kategori Lapisan': row.tierLabel,
    'Keterangan Sistem': row.systemNote,
  }));

  const wsMain = XLSX.utils.json_to_sheet(reportRows);
  wsMain['!cols'] = [
    { wch: 6 },
    { wch: 14 },
    { wch: 28 },
    { wch: 12 },
    { wch: 20 },
    { wch: 10 },
    { wch: 24 },
    { wch: 44 },
  ];
  XLSX.utils.book_append_sheet(wb, wsMain, 'Hasil_Katrol_eRapor');

  const auditRows = [
    { Parameter: 'Kelas', Nilai: meta.className || '-' },
    { Parameter: 'Mata Pelajaran', Nilai: meta.subjectName || '-' },
    { Parameter: 'Semester / Tahun Ajaran', Nilai: meta.academicTerm || '-' },
    { Parameter: 'Guru / Wali Kelas', Nilai: meta.teacherName || '-' },
    { Parameter: 'Sekolah', Nilai: meta.schoolName || '-' },
    { Parameter: 'KKM / KKTP', Nilai: result.config.kkm },
    { Parameter: 'Plafon Rapor', Nilai: result.summary.effectivePlafonRapor },
    { Parameter: 'Plafon Maksimal Remedial (L3)', Nilai: result.config.plafonRemedial },
    { Parameter: 'Izinkan Nilai 100', Nilai: result.config.allow100 ? 'Ya' : 'Tidak' },
    { Parameter: 'Zona Lapisan 2 (Lulus Murni)', Nilai: `${result.summary.lantaiL2} – ${result.summary.atapL2}` },
    { Parameter: 'Jumlah Siswa', Nilai: result.summary.studentCount },
    { Parameter: 'Rata-rata Nilai Awal', Nilai: result.summary.avgInitial },
    { Parameter: 'Rata-rata Nilai Akhir', Nilai: result.summary.avgFinal },
    { Parameter: 'Persentase Ketuntasan Awal (%)', Nilai: `${result.summary.passRateInitial}%` },
    { Parameter: 'Persentase Ketuntasan Akhir (%)', Nilai: `${result.summary.passRateFinal}%` },
    { Parameter: 'Status Peringkat Aman', Nilai: result.summary.rankSafe ? 'TERJAGA (0 Inversi)' : 'Perlu Tinjauan' },
    { Parameter: 'Tanggal Ekspor', Nilai: new Date().toLocaleString('id-ID') },
  ];

  const wsAudit = XLSX.utils.json_to_sheet(auditRows);
  wsAudit['!cols'] = [{ wch: 32 }, { wch: 36 }];
  XLSX.utils.book_append_sheet(wb, wsAudit, 'Parameter_Audit');

  const safeClass = (meta.className || 'Kelas').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const safeSubject = (meta.subjectName || 'Mapel').replace(/[^a-zA-Z0-9_-]+/g, '_');
  return {
    workbook: wb,
    fileName: `FairGrade_${safeClass}_${safeSubject}.xlsx`,
  };
}

export function buildResultsXlsxArrayBuffer(
  meta: BatchExportMeta,
  result: ThreeTierResult
): { arrayBuffer: ArrayBuffer; fileName: string } {
  const { workbook, fileName } = buildResultsWorkbook(meta, result);
  const raw = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer | Uint8Array;
  const view = raw instanceof ArrayBuffer ? new Uint8Array(raw) : raw;
  const arrayBuffer = new ArrayBuffer(view.byteLength);
  new Uint8Array(arrayBuffer).set(view);
  return { arrayBuffer, fileName };
}

export function exportResultsXlsx(meta: BatchExportMeta, result: ThreeTierResult) {
  const { workbook, fileName } = buildResultsWorkbook(meta, result);
  XLSX.writeFile(workbook, fileName);
}

export function exportResultsPdf(meta: BatchExportMeta, result: ThreeTierResult) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text('LAPORAN PENYESUAIAN NILAI (SISTEM 3 LAPISAN)', 14, 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  const schoolSubtitle = meta.schoolName ? `${meta.schoolName} · ` : '';
  doc.text(`${schoolSubtitle}FairGrade — Arsip Transparansi & Kepatuhan Plafon Rapor`, 14, 24);

  // Metadata & Parameters box
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, 28, 182, 28, 2, 2, 'FD');

  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(`Kelas: ${meta.className || '-'}`, 18, 35);
  doc.text(`Mata Pelajaran: ${meta.subjectName || '-'}`, 18, 41);
  doc.text(`Periode: ${meta.academicTerm || '-'}`, 18, 47);
  doc.text(`Pengampu: ${meta.teacherName || '-'}`, 18, 53);

  doc.text(`KKM: ${result.config.kkm} | Plafon Remedial: ${result.config.plafonRemedial}`, 106, 35);
  doc.text(
    `Plafon Rapor: ${result.summary.effectivePlafonRapor} (${result.config.allow100 ? '100 Diizinkan' : 'Dibatasi'})`,
    106,
    41
  );
  doc.text(
    `Rata-rata: ${result.summary.avgInitial} -> ${result.summary.avgFinal} | Tuntas: ${result.summary.passRateInitial}% -> ${result.summary.passRateFinal}%`,
    106,
    47
  );
  doc.text(
    `Audit: ${result.summary.rankSafe ? 'Peringkat Aman (0 Kasus Tertukar)' : 'Perlu Pemeriksaan'}`,
    106,
    53
  );

  // Table
  const body = result.validRows.map((row, idx) => [
    String(idx + 1),
    row.nis,
    row.studentName,
    String(row.initialScore),
    row.tierLabel,
    String(row.finalScore),
    row.diff > 0 ? `+${row.diff}` : String(row.diff),
    row.systemNote,
  ]);

  autoTable(doc, {
    startY: 61,
    head: [['No', 'NIS', 'Nama Siswa', 'Awal', 'Lapisan', 'Akhir', 'Selisih', 'Keterangan Sistem']],
    body,
    styles: {
      fontSize: 8,
      cellPadding: 2.2,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 9 },
      1: { cellWidth: 18 },
      2: { cellWidth: 36 },
      3: { halign: 'right', cellWidth: 13 },
      4: { cellWidth: 28 },
      5: { halign: 'right', cellWidth: 13, fontStyle: 'bold' },
      6: { halign: 'right', cellWidth: 14 },
      7: { cellWidth: 51 },
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    margin: { left: 14, right: 14 },
  });

  const safeClass = (meta.className || 'Kelas').replace(/[^a-zA-Z0-9_-]+/g, '_');
  const safeSubject = (meta.subjectName || 'Mapel').replace(/[^a-zA-Z0-9_-]+/g, '_');
  doc.save(`Laporan_FairGrade_${safeClass}_${safeSubject}.pdf`);
}
