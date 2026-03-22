const express = require('express');
const xlsx = require('xlsx');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

// Excel file path — override with EXCEL_PATH env var
const EXCEL_PATH = process.env.EXCEL_PATH ||
  'C:\\Users\\Lenovo\\Eczacıbaşı Topluluğu\\HRBP&OD - 2026\\VitrAKaro_StajyerTakip.xlsx';

const INTERN_SHEET = '📋 Stajyer Takip';
const BUDGET_SHEET = '💰 2026 Bütçe Takibi';

// Standard Turkish column name mapping for intern sheet
const INTERN_COL_MAP = {
  name: ['ad soyad', 'adsoyad', 'isim', 'ad', 'stajyer adı', 'stajyer'],
  department: ['departman', 'bölüm', 'birim', 'departament'],
  type: ['tür', 'tur', 'tip', 'staj türü', 'staj tipi', 'type'],
  startDate: ['başlangıç tarihi', 'başlangıç', 'baslangic tarihi', 'baslangic', 'giriş tarihi', 'başlama tarihi'],
  endDate: ['bitiş tarihi', 'bitiş', 'bitis tarihi', 'bitis', 'çıkış tarihi', 'ayrılış tarihi'],
  status: ['durum', 'status', 'aktiflik'],
};

// Standard Turkish column name mapping for budget sheet
const BUDGET_COL_MAP = {
  department: ['departman', 'bölüm', 'birim'],
  budget: ['bütçe', 'butce', 'planlanan', 'hedef'],
  actual: ['gerçekleşen', 'gerceklesen', 'fiili', 'harcanan', 'kullanılan'],
  variance: ['fark', 'sapma', 'bütçe farkı'],
  notes: ['notlar', 'not', 'açıklama', 'aciklama'],
};

function normalizeKey(str) {
  return str.toLowerCase().trim()
    .replace(/İ/g, 'i').replace(/I/g, 'ı')
    .replace(/Ş/g, 'ş').replace(/Ğ/g, 'ğ')
    .replace(/Ü/g, 'ü').replace(/Ö/g, 'ö')
    .replace(/Ç/g, 'ç');
}

function findColumnKey(headers, candidates) {
  const normalizedHeaders = headers.map(h => ({ original: h, normalized: normalizeKey(String(h)) }));
  for (const candidate of candidates) {
    const norm = normalizeKey(candidate);
    const found = normalizedHeaders.find(h => h.normalized === norm || h.normalized.includes(norm) || norm.includes(h.normalized));
    if (found) return found.original;
  }
  return null;
}

function buildFieldMap(headers, colMap) {
  const map = {};
  for (const [field, candidates] of Object.entries(colMap)) {
    const key = findColumnKey(headers, candidates);
    map[field] = key;
  }
  return map;
}

function excelDateToISO(val) {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString().split('T')[0];
  if (typeof val === 'number') {
    // Excel serial date
    const date = xlsx.SSF.parse_date_code(val);
    if (date) {
      const d = new Date(Date.UTC(date.y, date.m - 1, date.d));
      return d.toISOString().split('T')[0];
    }
  }
  if (typeof val === 'string') {
    // Try to parse common Turkish date formats: dd.mm.yyyy or yyyy-mm-dd
    const ddmmyyyy = val.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
    if (ddmmyyyy) {
      return `${ddmmyyyy[3]}-${ddmmyyyy[2].padStart(2,'0')}-${ddmmyyyy[1].padStart(2,'0')}`;
    }
    const iso = val.match(/^\d{4}-\d{2}-\d{2}/);
    if (iso) return iso[0];
  }
  return null;
}

function computeStatus(daysRemaining, exceeds11Months) {
  if (exceeds11Months || daysRemaining <= 0) return 'kritik';
  if (daysRemaining <= 60) return 'yaklaşıyor';
  if (daysRemaining <= 90) return 'dikkat';
  return 'aktif';
}

function parseInterns(sheet) {
  const rows = xlsx.utils.sheet_to_json(sheet, { defval: null });
  if (!rows.length) return [];

  const headers = Object.keys(rows[0]);
  const fieldMap = buildFieldMap(headers, INTERN_COL_MAP);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return rows
    .filter(row => {
      // Skip completely empty rows
      const vals = Object.values(row).filter(v => v !== null && v !== '');
      return vals.length > 0;
    })
    .map(row => {
      const startDateStr = excelDateToISO(fieldMap.startDate ? row[fieldMap.startDate] : null);
      const endDateStr = excelDateToISO(fieldMap.endDate ? row[fieldMap.endDate] : null);

      let daysRemaining = null;
      let totalDays = null;
      let exceeds11Months = false;

      if (endDateStr) {
        const end = new Date(endDateStr);
        daysRemaining = Math.round((end - today) / (1000 * 60 * 60 * 24));
      }
      if (startDateStr && endDateStr) {
        const start = new Date(startDateStr);
        const end = new Date(endDateStr);
        totalDays = Math.round((end - start) / (1000 * 60 * 60 * 24));
        exceeds11Months = totalDays > 334;
      }

      const rawStatus = fieldMap.status ? row[fieldMap.status] : null;
      const status = computeStatus(daysRemaining, exceeds11Months);

      return {
        name: fieldMap.name ? String(row[fieldMap.name] || '').trim() : '',
        department: fieldMap.department ? String(row[fieldMap.department] || '').trim() : '',
        type: fieldMap.type ? String(row[fieldMap.type] || '').trim() : '',
        startDate: startDateStr,
        endDate: endDateStr,
        daysRemaining,
        totalDays,
        exceeds11Months,
        rawStatus: rawStatus ? String(rawStatus).trim() : null,
        status,
      };
    })
    .filter(intern => intern.name || intern.department);
}

function parseBudget(sheet) {
  const rows = xlsx.utils.sheet_to_json(sheet, { defval: null });
  if (!rows.length) return [];

  const headers = Object.keys(rows[0]);
  const fieldMap = buildFieldMap(headers, BUDGET_COL_MAP);

  return rows
    .filter(row => {
      const vals = Object.values(row).filter(v => v !== null && v !== '');
      return vals.length > 0;
    })
    .map(row => ({
      department: fieldMap.department ? String(row[fieldMap.department] || '').trim() : '',
      budget: fieldMap.budget ? (parseFloat(row[fieldMap.budget]) || 0) : 0,
      actual: fieldMap.actual ? (parseFloat(row[fieldMap.actual]) || 0) : 0,
      variance: fieldMap.variance ? (parseFloat(row[fieldMap.variance]) || 0) : 0,
      notes: fieldMap.notes ? String(row[fieldMap.notes] || '').trim() : '',
    }))
    .filter(b => b.department);
}

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/data', (req, res) => {
  try {
    if (!fs.existsSync(EXCEL_PATH)) {
      return res.status(404).json({
        error: `Excel dosyası bulunamadı: ${EXCEL_PATH}`,
        hint: 'EXCEL_PATH ortam değişkenini ayarlayın veya dosyanın bu konumda olduğunu doğrulayın.'
      });
    }

    const workbook = xlsx.readFile(EXCEL_PATH, { cellDates: true });

    const internSheet = workbook.Sheets[INTERN_SHEET];
    const budgetSheet = workbook.Sheets[BUDGET_SHEET];

    if (!internSheet) {
      return res.status(404).json({
        error: `"${INTERN_SHEET}" sayfası bulunamadı.`,
        availableSheets: workbook.SheetNames
      });
    }

    const interns = parseInterns(internSheet);
    const budget = budgetSheet ? parseBudget(budgetSheet) : [];

    res.json({
      lastUpdated: new Date().toISOString(),
      interns,
      budget,
    });
  } catch (err) {
    console.error('Excel okuma hatası:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/headers', (req, res) => {
  try {
    if (!fs.existsSync(EXCEL_PATH)) {
      return res.status(404).json({ error: `Dosya bulunamadı: ${EXCEL_PATH}` });
    }
    const workbook = xlsx.readFile(EXCEL_PATH, { cellDates: true });
    const result = {};
    for (const name of workbook.SheetNames) {
      const sheet = workbook.Sheets[name];
      const rows = xlsx.utils.sheet_to_json(sheet, { defval: null });
      result[name] = rows.length ? Object.keys(rows[0]) : [];
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`VitrAKaro HR Dashboard — http://localhost:${PORT}`);
  console.log(`Excel dosyası: ${EXCEL_PATH}`);
  console.log(`Farklı bir dosya için: EXCEL_PATH="..." node server.js`);
});
