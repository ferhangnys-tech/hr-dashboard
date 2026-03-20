/* ====================================================
   VitrAKaro HR Dashboard — app.js
   ==================================================== */

const REFRESH_INTERVAL = 5 * 60 * 1000; // 5 dakika
let refreshTimer = null;
let countdownTimer = null;
let secondsLeft = REFRESH_INTERVAL / 1000;

// Chart instances (destroyed on each refresh)
const charts = {};

// Current data and sort/filter state
let allInterns = [];
let allBudget = [];
let sortCol = 'daysRemaining';
let sortDir = 'asc';

/* ===== Fetch & Orchestrate ===== */
async function fetchData() {
  resetCountdown();
  document.getElementById('btnRefresh').disabled = true;

  try {
    const res = await fetch('/api/data');
    const data = await res.json();

    if (!res.ok) {
      showError(data.error || 'Bilinmeyen hata');
      return;
    }

    hideError();
    allInterns = data.interns || [];
    allBudget = data.budget || [];

    document.getElementById('lastUpdated').textContent =
      new Date(data.lastUpdated).toLocaleString('tr-TR');

    renderKPIs(allInterns, allBudget);
    renderCharts(allInterns, allBudget);
    renderAlerts(allInterns);
    populateDeptFilter(allInterns);
    applyFilters();
    renderBudgetTable(allBudget);
  } catch (err) {
    showError('Sunucuya bağlanılamadı. server.js çalışıyor mu? (' + err.message + ')');
  } finally {
    document.getElementById('btnRefresh').disabled = false;
  }
}

function showError(msg) {
  const banner = document.getElementById('errorBanner');
  document.getElementById('errorMsg').textContent = msg;
  banner.classList.remove('hidden');
}

function hideError() {
  document.getElementById('errorBanner').classList.add('hidden');
}

/* ===== KPI Cards ===== */
function renderKPIs(interns, budget) {
  const activeKDS = interns.filter(i => i.type === 'KDS' && i.daysRemaining > 0).length;
  document.getElementById('kpiActiveKDS').textContent = activeKDS;

  const totalBudget = budget.reduce((s, b) => s + (b.budget || 0), 0);
  document.getElementById('kpiBudget').textContent = formatCurrency(totalBudget);

  const totalActual = budget.reduce((s, b) => s + (b.actual || 0), 0);
  const variance = totalActual - totalBudget;
  const varEl = document.getElementById('kpiVariance');
  varEl.textContent = formatCurrency(Math.abs(variance));
  varEl.className = 'kpi-value ' + (variance >= 0 ? 'kpi-value--red' : 'kpi-value--green');
  document.getElementById('kpiVarianceIcon').textContent = variance >= 0 ? '▲' : '▼';

  const ending90 = interns.filter(i => i.daysRemaining > 0 && i.daysRemaining <= 90).length;
  document.getElementById('kpi90Days').textContent = ending90;

  const over11 = interns.filter(i => i.exceeds11Months).length;
  document.getElementById('kpi11Months').textContent = over11;
}

/* ===== Charts ===== */
function renderCharts(interns, budget) {
  renderBudgetChart(budget);
  renderStatusChart(interns);
  renderHeadcountChart(interns);
}

function destroyChart(id) {
  if (charts[id]) { charts[id].destroy(); delete charts[id]; }
}

function renderBudgetChart(budget) {
  destroyChart('budget');
  const ctx = document.getElementById('chartBudget').getContext('2d');
  const depts = budget.map(b => b.department);
  charts.budget = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: depts,
      datasets: [
        {
          label: 'Bütçe',
          data: budget.map(b => b.budget),
          backgroundColor: 'rgba(57, 73, 171, 0.75)',
          borderColor: '#3949ab',
          borderWidth: 1.5,
          borderRadius: 4,
        },
        {
          label: 'Gerçekleşen',
          data: budget.map(b => b.actual),
          backgroundColor: 'rgba(46, 125, 50, 0.75)',
          borderColor: '#2e7d32',
          borderWidth: 1.5,
          borderRadius: 4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'bottom', labels: { font: { size: 11 } } },
        tooltip: { callbacks: { label: ctx => ' ' + formatCurrency(ctx.raw) } },
      },
      scales: {
        x: { ticks: { font: { size: 10 } } },
        y: {
          ticks: {
            font: { size: 10 },
            callback: v => formatCurrencyShort(v),
          },
        },
      },
    },
  });
}

function renderStatusChart(interns) {
  destroyChart('status');
  const counts = { aktif: 0, dikkat: 0, 'yaklaşıyor': 0, kritik: 0 };
  interns.forEach(i => { if (counts[i.status] !== undefined) counts[i.status]++; });

  const ctx = document.getElementById('chartStatus').getContext('2d');
  charts.status = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: ['Aktif', 'Dikkat', 'Yaklaşıyor', 'Kritik'],
      datasets: [{
        data: [counts.aktif, counts.dikkat, counts['yaklaşıyor'], counts.kritik],
        backgroundColor: ['#2e7d32', '#f57f17', '#e65100', '#c62828'],
        borderWidth: 2,
        borderColor: '#fff',
        hoverOffset: 6,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'bottom', labels: { font: { size: 11 }, padding: 12 } },
        tooltip: {
          callbacks: {
            label: ctx => ` ${ctx.label}: ${ctx.raw} stajyer`,
          },
        },
      },
      cutout: '62%',
    },
  });
}

function renderHeadcountChart(interns) {
  destroyChart('headcount');
  const deptMap = {};
  interns.forEach(i => {
    if (i.department) deptMap[i.department] = (deptMap[i.department] || 0) + 1;
  });
  const sorted = Object.entries(deptMap).sort((a, b) => b[1] - a[1]);
  const labels = sorted.map(e => e[0]);
  const values = sorted.map(e => e[1]);

  const ctx = document.getElementById('chartHeadcount').getContext('2d');
  charts.headcount = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'Stajyer Sayısı',
        data: values,
        backgroundColor: 'rgba(57, 73, 171, 0.75)',
        borderColor: '#3949ab',
        borderWidth: 1.5,
        borderRadius: 4,
      }],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
      },
      scales: {
        x: { ticks: { stepSize: 1, font: { size: 10 } } },
        y: { ticks: { font: { size: 10 } } },
      },
    },
  });
}

/* ===== Alerts ===== */
function renderAlerts(interns) {
  const container = document.getElementById('alertsContainer');
  const alerts = [];

  // Red: 11-month exceeded
  const over11 = interns.filter(i => i.exceeds11Months);
  over11.forEach(i => {
    alerts.push({
      type: 'red',
      icon: '🚨',
      title: `${i.name || 'Bilinmeyen'} — 11 Ay Sınırı Aşıldı`,
      detail: `${i.department || '—'} · ${i.totalDays} gün (${i.startDate} – ${i.endDate})`,
    });
  });

  // Orange: ending within 60 days
  const ending60 = interns.filter(i => !i.exceeds11Months && i.daysRemaining > 0 && i.daysRemaining <= 60);
  ending60.forEach(i => {
    alerts.push({
      type: 'orange',
      icon: '⚠️',
      title: `${i.name || 'Bilinmeyen'} — ${i.daysRemaining} gün kaldı`,
      detail: `${i.department || '—'} · Bitiş: ${i.endDate}`,
    });
  });

  // Yellow: duplicate names
  const nameCounts = {};
  interns.forEach(i => { if (i.name) nameCounts[i.name] = (nameCounts[i.name] || 0) + 1; });
  const duplicates = Object.entries(nameCounts).filter(([, c]) => c > 1);
  duplicates.forEach(([name, count]) => {
    alerts.push({
      type: 'yellow',
      icon: '⚡',
      title: `Mükerrer Kayıt: "${name}"`,
      detail: `${count} kez kayıtlı — lütfen kontrol edin`,
    });
  });

  if (alerts.length === 0) {
    container.innerHTML = '<p class="empty-state">Uyarı bulunmamaktadır.</p>';
    return;
  }

  container.innerHTML = alerts.map(a => `
    <div class="alert alert--${a.type}">
      <span class="alert-icon">${a.icon}</span>
      <div class="alert-text">
        <strong>${escHtml(a.title)}</strong>
        ${escHtml(a.detail)}
      </div>
    </div>
  `).join('');
}

/* ===== Intern Table ===== */
function populateDeptFilter(interns) {
  const select = document.getElementById('filterDept');
  const current = select.value;
  const depts = [...new Set(interns.map(i => i.department).filter(Boolean))].sort();
  select.innerHTML = '<option value="">Tümü</option>' +
    depts.map(d => `<option value="${escHtml(d)}">${escHtml(d)}</option>`).join('');
  if (depts.includes(current)) select.value = current;
}

function applyFilters() {
  const dept = document.getElementById('filterDept').value;
  const status = document.getElementById('filterStatus').value;

  let filtered = allInterns;
  if (dept) filtered = filtered.filter(i => i.department === dept);
  if (status) filtered = filtered.filter(i => i.status === status);

  // Sort
  filtered = [...filtered].sort((a, b) => {
    let va = a[sortCol], vb = b[sortCol];
    if (va === null || va === undefined) va = sortDir === 'asc' ? Infinity : -Infinity;
    if (vb === null || vb === undefined) vb = sortDir === 'asc' ? Infinity : -Infinity;
    if (typeof va === 'string') va = va.toLowerCase();
    if (typeof vb === 'string') vb = vb.toLowerCase();
    if (va < vb) return sortDir === 'asc' ? -1 : 1;
    if (va > vb) return sortDir === 'asc' ? 1 : -1;
    return 0;
  });

  document.getElementById('recordCount').textContent =
    `${filtered.length} kayıt gösteriliyor`;

  renderInternTable(filtered);
}

function sortTable(col) {
  if (sortCol === col) {
    sortDir = sortDir === 'asc' ? 'desc' : 'asc';
  } else {
    sortCol = col;
    sortDir = 'asc';
  }
  // Update header indicators
  document.querySelectorAll('#internTable th.sortable').forEach(th => {
    th.classList.remove('sort-asc', 'sort-desc');
    if (th.dataset.col === col) th.classList.add('sort-' + sortDir);
  });
  applyFilters();
}

function renderInternTable(interns) {
  const tbody = document.getElementById('internTableBody');
  if (!interns.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty-state">Kayıt bulunamadı.</td></tr>';
    return;
  }

  tbody.innerHTML = interns.map(i => {
    const daysClass = i.daysRemaining === null ? '' :
      i.daysRemaining <= 0 ? 'days--critical' :
      i.daysRemaining <= 60 ? 'days--critical' :
      i.daysRemaining <= 90 ? 'days--warning' :
      i.daysRemaining <= 180 ? 'days--caution' : 'days--ok';

    const daysText = i.daysRemaining === null ? '—' :
      i.daysRemaining <= 0 ? `Sona erdi (${Math.abs(i.daysRemaining)} gün önce)` :
      `${i.daysRemaining} gün`;

    const statusLabel = {
      aktif: 'Aktif',
      dikkat: 'Dikkat',
      'yaklaşıyor': 'Yaklaşıyor',
      kritik: 'Kritik',
    }[i.status] || i.status;

    return `<tr>
      <td>${escHtml(i.name || '—')}</td>
      <td>${escHtml(i.department || '—')}</td>
      <td>${escHtml(i.type || '—')}</td>
      <td>${formatDate(i.startDate)}</td>
      <td>${formatDate(i.endDate)}</td>
      <td class="${daysClass}">${daysText}</td>
      <td><span class="badge badge--${i.status}">${statusLabel}</span></td>
      <td class="${i.exceeds11Months ? 'flag-yes' : 'flag-no'}">${i.exceeds11Months ? '⚠ Evet' : '—'}</td>
    </tr>`;
  }).join('');
}

/* ===== Budget Table ===== */
function renderBudgetTable(budget) {
  const tbody = document.getElementById('budgetTableBody');
  if (!budget.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Bütçe verisi bulunamadı.</td></tr>';
    return;
  }

  // Totals row
  const totalBudget = budget.reduce((s, b) => s + b.budget, 0);
  const totalActual = budget.reduce((s, b) => s + b.actual, 0);
  const totalVariance = totalActual - totalBudget;

  tbody.innerHTML = budget.map(b => {
    const v = b.actual - b.budget;
    const vClass = v > 0 ? 'variance-pos' : v < 0 ? 'variance-neg' : 'variance-zero';
    const vPrefix = v > 0 ? '+' : '';
    return `<tr>
      <td>${escHtml(b.department)}</td>
      <td>${formatCurrency(b.budget)}</td>
      <td>${formatCurrency(b.actual)}</td>
      <td class="${vClass}">${vPrefix}${formatCurrency(v)}</td>
      <td>${escHtml(b.notes || '—')}</td>
    </tr>`;
  }).join('') + `<tr style="font-weight:700;background:#f0f2f8;">
    <td>TOPLAM</td>
    <td>${formatCurrency(totalBudget)}</td>
    <td>${formatCurrency(totalActual)}</td>
    <td class="${totalVariance > 0 ? 'variance-pos' : totalVariance < 0 ? 'variance-neg' : 'variance-zero'}">${totalVariance > 0 ? '+' : ''}${formatCurrency(totalVariance)}</td>
    <td></td>
  </tr>`;
}

/* ===== Countdown & Auto-refresh ===== */
function resetCountdown() {
  secondsLeft = REFRESH_INTERVAL / 1000;
  if (countdownTimer) clearInterval(countdownTimer);
  countdownTimer = setInterval(() => {
    secondsLeft--;
    const m = Math.floor(secondsLeft / 60);
    const s = String(secondsLeft % 60).padStart(2, '0');
    document.getElementById('countdown').textContent = `${m}:${s}`;
    if (secondsLeft <= 0) {
      clearInterval(countdownTimer);
      fetchData();
    }
  }, 1000);
}

/* ===== Helpers ===== */
function formatCurrency(val) {
  if (val === null || val === undefined || isNaN(val)) return '—';
  return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 }).format(val);
}

function formatCurrencyShort(val) {
  if (Math.abs(val) >= 1_000_000) return (val / 1_000_000).toFixed(1) + 'M ₺';
  if (Math.abs(val) >= 1_000) return (val / 1_000).toFixed(0) + 'K ₺';
  return val + ' ₺';
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
  try {
    return new Date(dateStr).toLocaleDateString('tr-TR');
  } catch {
    return dateStr;
  }
}

function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ===== Init ===== */
fetchData();
