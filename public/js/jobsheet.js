// ================= PROJECT SHEET =================
// One job, everything: contract and draws, money in and out (with receipts), crew labor from hours, mileage,
// Rosie's daily goals, charts, and the profit it really made. Downloadable as a PDF (and the entries as CSV).

const SHEET_CHARTS = ['shCost', 'shTime', 'shHours'];
const shPct = (v) => (v == null ? '—' : `${(+v).toFixed(1)}%`);
const shHrs = (v) => `${+(+v || 0).toFixed(2)} hrs`;
const dateRange = (a, b) => (a ? `${fmtDate(a)}${b && b !== a ? ` – ${fmtDate(b)}` : ''}` : '—');
const COST_COLORS = ['#c9a24a', '#d95926', '#3987e5', '#199e70', '#8a6fd1', '#e0a43a', '#4fb3bf', '#b5577a', '#7c8a4a', '#9a9a9a'];

async function renderJobSheet(el, jobId) {
  el.innerHTML = '<p class="note"><span class="spinner"></span> Building the project sheet…</p>';
  let d;
  try { d = await api(`/api/jobs/${jobId}/sheet`); } catch (e) { state.jobSheet = null; fail(e); return state.pages.jobs(); }
  const t = d.totals; const j = d.job; const c = d.contract;
  const vera = agentInfo('jobs');
  const profitCls = t.true_profit >= 0 ? 'pos' : 'neg';
  const crewNote = t.crew_labor || t.crew_paid_here
    ? `Crew labor is counted from their hours on this job (${money(t.crew_labor)}).${t.crew_paid_here ? ` The ${money(t.crew_paid_here)} of crew pay tagged to this job is replaced by that, so it isn't counted twice.` : ' Crew pay you logged without this job tag is covered by that figure.'} Cash profit (ledger only): ${money(t.cash_profit)}.`
    : '';
  el.innerHTML = `
    <div class="sheet-top"><button class="btn sm ghost" id="shBack">← All jobs</button>
      <div class="row"><button class="btn" id="shCsv">Download entries (CSV)</button><button class="btn primary" id="shPdf">Download PDF</button></div></div>
    <div class="sheet-head">
      <div><div class="eyebrow">Project sheet</div><h2>${esc(j.name)}</h2>
        <div class="note">${esc(j.client || '')}${j.address ? ` · ${esc(j.address)}` : ''} · <span class="chip ${j.status === 'complete' ? 'paid' : 'open'}">${j.status}</span></div>
        <div class="note">${dateRange(j.start, j.end)} · ${t.work_days} work day${t.work_days === 1 ? '' : 's'} · ${shHrs(t.total_hours)} logged${d.estimate ? ` · estimate ${esc(d.estimate.est_no)} ${money0(d.estimate.total)}` : ''}</div></div>
    </div>
    <div class="kpis sheet-kpis">
      <div class="kpi"><div class="l">Contract</div><div class="v">${money0(c.total)}</div><div class="s">${c.change_orders ? `${money0(c.base)} + ${money0(c.change_orders)} extras` : `${c.draws.filter((x) => !x.extra).length} draws`}</div></div>
      <div class="kpi"><div class="l">Collected</div><div class="v">${money0(t.income)}</div><div class="s">${money0(c.owed)} owed${c.to_bill ? ` · ${money0(c.to_bill)} to bill` : ''}</div></div>
      <div class="kpi"><div class="l">Full cost</div><div class="v">${money0(t.true_cost)}</div><div class="s">${money0(t.other_costs)} materials & other · ${money0(t.crew_labor)} crew</div></div>
      <div class="kpi accent"><div class="l">Profit</div><div class="v ${profitCls}">${money0(t.true_profit)}</div><div class="s">${shPct(t.margin)} margin</div></div>
      <div class="kpi"><div class="l">Per hour (you)</div><div class="v">${t.per_owner_hour == null ? '—' : money0(t.per_owner_hour)}</div><div class="s">${shHrs(t.owner_hours)} of yours</div></div>
      <div class="kpi"><div class="l">Per labor hour</div><div class="v">${t.per_labor_hour == null ? '—' : money0(t.per_labor_hour)}</div><div class="s">${shHrs(t.total_hours)} all crew</div></div>
    </div>
    ${crewNote ? `<p class="note sheet-note">${esc(crewNote)}</p>` : ''}
    ${t.unpriced_hours ? `<div class="callout" style="margin:10px 0">${shHrs(t.unpriced_hours)} of crew time has no pay rate, so it isn't in the cost. Set rates in Crew & hours.</div>` : ''}
    ${t.unbilled_reimbursable ? `<div class="callout" style="margin:10px 0">${money(t.unbilled_reimbursable)} of reimbursable materials on this job hasn't been billed to the client yet.</div>` : ''}

    <div class="grid g2 sheet-charts">
      <div class="card"><h3>Where the money went</h3><div class="sheet-donut"><div class="chart-box sm"><canvas id="shCost"></canvas></div>
        <div class="list">${d.cost_breakdown.length ? d.cost_breakdown.map((x, i) => `<div class="li"><span><i class="dot" style="background:${COST_COLORS[i % COST_COLORS.length]}"></i>${esc(x.label)}</span><span class="num">${money(x.amount)} <span class="note">${t.true_cost ? Math.round((x.amount / t.true_cost) * 100) : 0}%</span></span></div>`).join('') : '<p class="note">No costs yet.</p>'}</div></div></div>
      <div class="card"><h3>Money in vs cost, over time</h3><div class="chart-box"><canvas id="shTime"></canvas></div>${legend([[cssVar('--income'), 'Money in (cumulative)'], [cssVar('--expense'), 'Full cost (cumulative)']])}</div>
    </div>

    <div class="card"><h3>Contract & draws</h3>${c.draws.length ? `<div class="table-wrap"><table><thead><tr><th>#</th><th>Draw</th><th>Invoice</th><th class="n">Amount</th><th>Status</th></tr></thead><tbody>
      ${c.draws.map((x) => `<tr><td>${x.n}</td><td>${esc(x.label)}</td><td class="mono">${esc(x.invoice_no || '—')}</td><td class="n">${money(x.amount)}${x.received != null && Math.abs(x.received - x.amount) > 0.004 ? `<div class="note">received ${money(x.received)}</div>` : ''}</td>
        <td>${x.status === 'paid' ? `<span class="chip paid">Paid</span> <span class="note">${x.paid_date ? fmtDate(x.paid_date) : ''}${x.check_no ? ` · Ck ${esc(x.check_no)}` : ''}</span>` : x.status === 'billed' ? `<span class="chip open">Billed</span> <span class="note">${x.issue_date ? fmtDate(x.issue_date) : ''}</span>` : '<span class="chip">Scheduled</span>'}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="note">This job has no draw schedule (it didn\'t come from an invoice).</p>'}</div>

    <div class="grid g2">
      <div class="card"><h3>Labor</h3>${d.labor.length ? `<div class="chart-box sm"><canvas id="shHours"></canvas></div><div class="table-wrap"><table><thead><tr><th>Who</th><th class="n">Hours</th><th class="n">Days</th><th class="n">Rate</th><th class="n">Cost</th></tr></thead><tbody>
        ${d.labor.map((p) => `<tr><td>${esc(p.owner ? 'You' : p.name)}<div class="note">${p.owner ? (p.est_made ? `owner · est. made ${money0(p.est_made)}` : 'owner') : p.role}</div></td><td class="n">${p.hours}</td><td class="n">${p.days}</td>
          <td class="n">${p.owner ? '—' : p.rate ? `${money(p.rate)}/${p.pay_basis === 'day' ? 'day' : 'hr'}` : '<span class="note">not set</span>'}</td>
          <td class="n">${p.owner ? '<span class="note">—</span>' : money(p.labor)}</td></tr>`).join('')}
        <tr class="tfoot"><td>Total</td><td class="n">${t.total_hours}</td><td class="n">${t.work_days}</td><td></td><td class="n">${money(t.crew_labor)}</td></tr></tbody></table></div>` : '<p class="note">No hours logged to this job.</p>'}</div>
      <div class="card"><h3>Daily production</h3>${d.daily.length ? `<p class="note">${t.goals_done} of ${t.goals} goals done across ${d.daily.length} day${d.daily.length === 1 ? '' : 's'}.</p><div class="sheet-days">
        ${d.daily.map((x) => `<div class="sheet-day"><div class="row" style="justify-content:space-between"><b>${fmtDate(x.date)}</b>${x.met ? `<span class="chip ${x.met === 'yes' ? 'paid' : x.met === 'partial' ? 'open' : 'overdue'}">${x.met === 'yes' ? 'met' : x.met}</span>` : ''}</div>
          <ul>${x.goals.map((g) => `<li class="${g.done ? 'done' : ''}"><span>${g.done ? '✓' : '○'}</span> ${esc(g.text)} <span class="note">${esc(g.worker === 'Me' ? 'you' : g.worker)}${g.est_value ? ` · ${money0(g.est_value)}` : ''}</span></li>`).join('')}</ul>
          ${x.outcome ? `<div class="note">${esc(x.outcome)}</div>` : ''}</div>`).join('')}</div>` : '<p class="note">No daily goals were tagged to this job. Tell Rosie the job when you plan the day and they\'ll show here.</p>'}</div>
    </div>

    <div class="card"><h3>Expenses (${d.expenses.length}) · ${money(t.expenses)}</h3><p class="note">${t.receipts} of ${t.expense_count} have a receipt attached.</p>
      ${d.expenses.length ? `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Paid to</th><th>Category</th><th>Note</th><th class="n">Amount</th><th></th></tr></thead><tbody>
        ${d.expenses.map((x) => `<tr><td>${fmtDate(x.date)}</td><td>${esc(x.party || '')}</td><td>${esc(x.category)}${x.crew_pay ? '<div class="note">crew pay – replaced by labor above</div>' : ''}</td><td>${esc(x.memo || '')}${x.billable ? `<div class="note">${x.billed ? 'reimbursable · billed' : 'reimbursable · not billed yet'}</div>` : ''}</td>
          <td class="n">${money(x.amount)}</td><td>${x.receipt ? `<a class="btn sm ghost" href="/api/attachments/${x.attachment_id}" target="_blank" rel="noopener" title="Receipt">📄</a>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="note">No expenses tagged to this job.</p>'}</div>

    <div class="grid g2">
      <div class="card"><h3>Money in (${d.income.length})</h3>${d.income.length ? `<div class="table-wrap"><table class="sheet-tight"><thead><tr><th>Date</th><th>From</th><th class="n">Amount</th></tr></thead><tbody>${d.income.map((x) => `<tr><td>${fmtDate(x.date)}</td><td>${esc(x.party || '')}<div class="note">${esc([x.invoice_no, x.check_no ? `Ck ${x.check_no}` : '', x.category !== 'Contract Revenue' ? x.category : ''].filter(Boolean).join(' · '))}</div></td><td class="n">${money(x.amount)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="note">No payments received yet.</p>'}</div>
      <div class="card"><h3>Mileage · ${t.miles} mi</h3>${d.mileage.length ? `<div class="table-wrap"><table class="sheet-tight"><thead><tr><th>Date</th><th>Purpose</th><th class="n">Miles</th></tr></thead><tbody>${d.mileage.map((m) => `<tr><td>${fmtDate(m.date)}</td><td>${esc(m.purpose || '')}</td><td class="n">${m.miles}</td></tr>`).join('')}</tbody></table></div>` : '<p class="note">No miles logged to this job.</p>'}${t.vehicle ? `<p class="note">Counted as ${money(t.vehicle)} at the IRS mileage rate.</p>` : ''}</div>
    </div>
    <details class="card"><summary><b>Every hours entry (${d.hours.length})</b></summary>${d.hours.length ? miniTable(['Date', 'Who', 'Hours', 'Cost', 'Note'], d.hours.map((h) => [fmtDate(h.date), h.worker === 'Me' ? 'You' : h.worker, h.hours, h.pay != null ? money(h.pay) : '', h.note || ''])) : ''}</details>
    <div class="row" style="margin-top:14px"><button class="btn" id="shAsk">Ask ${esc(vera.name)} about this job</button><button class="btn" id="shLedger">Open in ledger</button><button class="btn ghost" id="shEdit">Edit job details</button></div>`;

  // charts
  const th = chartTheme();
  if (d.cost_breakdown.length) makeChart('shCost', { type: 'doughnut', data: { labels: d.cost_breakdown.map((x) => x.label), datasets: [{ data: d.cost_breakdown.map((x) => x.amount), backgroundColor: d.cost_breakdown.map((_, i) => COST_COLORS[i % COST_COLORS.length]), borderWidth: 0 }] },
    options: { cutout: '62%', scales: { x: { display: false }, y: { display: false } }, plugins: { tooltip: { callbacks: { label: (x) => ` ${x.label}: ${money(x.parsed)}` } } } } });
  if (d.timeline.length) makeChart('shTime', { type: 'line', data: { labels: d.timeline.map((x) => fmtDate(x.date)), datasets: [
    { label: 'Money in', data: d.timeline.map((x) => x.money_in), borderColor: th.income, backgroundColor: th.income, stepped: true, pointRadius: 2, borderWidth: 2 },
    { label: 'Full cost', data: d.timeline.map((x) => x.cost), borderColor: th.expense, backgroundColor: th.expense, stepped: true, pointRadius: 2, borderWidth: 2 }] } });
  if (d.labor.length) makeChart('shHours', { type: 'bar', data: { labels: d.labor.map((p) => (p.owner ? 'You' : p.name)), datasets: [{ label: 'Hours', data: d.labor.map((p) => p.hours), ...barStyle(th.gold) }] },
    options: { indexAxis: 'y', scales: { x: { ticks: { callback: (v) => v } }, y: { ticks: { callback(v) { return this.getLabelForValue(v); } } } }, plugins: { tooltip: { callbacks: { label: (x) => ` ${x.parsed.x} hrs` } } } } });

  $('#shBack').addEventListener('click', () => { state.jobSheet = null; SHEET_CHARTS.forEach((k) => { if (state.charts[k]) { state.charts[k].destroy(); delete state.charts[k]; } }); state.pages.jobs(); });
  $('#shPdf').addEventListener('click', async (e) => { const b = e.target; b.disabled = true; b.textContent = 'Making PDF…'; try { await sheetPdf(d); } catch (err) { fail(err); } b.disabled = false; b.textContent = 'Download PDF'; });
  $('#shCsv').addEventListener('click', () => sheetCsv(d));
  $('#shAsk').addEventListener('click', () => Drawer.ask(`Look at the project sheet for ${j.name}: how did it do on profit, labor and cost versus the contract? What should I do differently next time?`));
  $('#shLedger').addEventListener('click', () => { state.ledgerFilter = { period: 'all', job_id: String(j.id) }; state.sub = 'ledger'; showTab('financials'); });
  $('#shEdit').addEventListener('click', async () => { const jobs = await api('/api/jobs'); const full = jobs.find((x) => x.id === j.id); if (full) jobModal(full); });
}

// ---------- CSV: every entry on the job, one file ----------
function sheetCsv(d) {
  const cell = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = [['Type', 'Date', 'Who / payee', 'Category', 'Description', 'Hours', 'Miles', 'Amount', 'Invoice', 'Check #', 'Receipt']];
  d.income.forEach((x) => rows.push(['Money in', x.date, x.party, x.category, x.memo, '', '', x.amount, x.invoice_no, x.check_no, '']));
  d.expenses.forEach((x) => rows.push(['Expense', x.date, x.party, x.category, x.memo, '', '', -x.amount, '', '', x.receipt ? 'yes' : 'no']));
  d.hours.forEach((h) => rows.push(['Hours', h.date, h.worker === 'Me' ? 'Owner' : h.worker, 'Labor', h.note, h.hours, '', h.pay != null ? -h.pay : '', '', '', '']));
  d.mileage.forEach((m) => rows.push(['Mileage', m.date, '', 'Vehicle', m.purpose, '', m.miles, '', '', '', '']));
  rows.sort((a, b) => (a[0] === 'Type' ? -1 : b[0] === 'Type' ? 1 : String(a[1]).localeCompare(String(b[1]))));
  const blob = new Blob([rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv' });
  saveBlob(blob, `${sheetFileName(d)}.csv`);
}
const sheetFileName = (d) => `Project sheet - ${d.job.name}`.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 120);
function saveBlob(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }

// ---------- PDF ----------
function loadScript(src) {
  return new Promise((ok, no) => { if (document.querySelector(`script[src="${src}"]`)) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Could not load the PDF maker')); document.head.appendChild(s); });
}
function imgData(src) {
  return new Promise((ok) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0); ok(c.toDataURL('image/png')); }; i.onerror = () => ok(null); i.src = src; });
}
// Charts drawn again off-screen in print colors (the on-screen ones follow the dark theme).
async function chartImage(config, w, h) {
  const c = document.createElement('canvas'); c.width = w * 2; c.height = h * 2; c.style.width = `${w}px`; c.style.height = `${h}px`;
  const box = document.createElement('div'); box.style.cssText = `position:fixed;left:-10000px;top:0;width:${w}px;height:${h}px`; box.appendChild(c); document.body.appendChild(box);
  const ink = '#2b2b2b'; const grid = '#e3ded3';
  const ch = new Chart(c, deepMerge({ options: { responsive: false, devicePixelRatio: 2, animation: false, plugins: { legend: { display: false } },
    scales: { x: { grid: { display: false }, ticks: { color: ink, font: { size: 11 } }, border: { color: grid } }, y: { grid: { color: grid }, ticks: { color: ink, font: { size: 11 } }, border: { display: false } } } } }, config));
  const url = c.toDataURL('image/png'); ch.destroy(); box.remove(); return url;
}

async function sheetPdf(d) {
  await loadScript('/vendor/jspdf.umd.min.js');
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const W = doc.internal.pageSize.getWidth(); const H = doc.internal.pageSize.getHeight(); const M = 40;
  const GOLD = [176, 138, 52]; const INK = [33, 33, 33]; const MUTED = [110, 106, 98]; const CREAM = [222, 214, 198]; const LINE = [214, 208, 196];
  const t = d.totals; const j = d.job; const c = d.contract;
  const m$ = (n) => `${n < 0 ? '-' : ''}$${Math.abs(+n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const m0 = (n) => `${n < 0 ? '-' : ''}$${Math.round(Math.abs(+n || 0)).toLocaleString('en-US')}`;
  const fd = (s) => (s ? new Date(`${s}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
  let y = 0;
  const footer = () => {
    const n = doc.internal.getNumberOfPages();
    for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...MUTED);
      doc.text(`LuxCraft Renovations · Project sheet · ${j.name}`, M, H - 22); doc.text(`Page ${i} of ${n} · generated ${fd(d.generated)}`, W - M, H - 22, { align: 'right' }); }
  };
  const need = (h) => { if (y + h > H - 50) { doc.addPage(); y = M; } };
  const heading = (txt) => { need(40); y += 8; doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...INK); doc.text(txt, M, y); doc.setDrawColor(...GOLD); doc.setLineWidth(1.2); doc.line(M, y + 5, M + 28, y + 5); y += 18; };
  const para = (txt, size = 9, color = MUTED) => { doc.setFont('helvetica', 'normal'); doc.setFontSize(size); doc.setTextColor(...color); const lines = doc.splitTextToSize(txt, W - 2 * M); need(lines.length * (size + 3)); doc.text(lines, M, y); y += lines.length * (size + 3) + 4; };
  // cols: [{ label, w (fraction), align }]
  const table = (cols, rows, { foot } = {}) => {
    const tw = W - 2 * M; const xs = []; let x = M; cols.forEach((col) => { xs.push(x); x += col.w * tw; });
    const drawHead = () => { doc.setFillColor(244, 240, 232); doc.rect(M, y - 10, tw, 16, 'F'); doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...MUTED);
      cols.forEach((col, i) => doc.text(col.label.toUpperCase(), col.align === 'right' ? xs[i] + col.w * tw - 4 : xs[i] + 4, y, { align: col.align === 'right' ? 'right' : 'left' })); y += 14; };
    need(40); drawHead();
    const all = foot ? [...rows, { foot: true, cells: foot }] : rows;
    for (const r of all) {
      const cells = r.foot ? r.cells : r;
      doc.setFont('helvetica', r.foot ? 'bold' : 'normal'); doc.setFontSize(8.5);
      const wrapped = cells.map((v, i) => doc.splitTextToSize(String(v ?? ''), cols[i].w * tw - 8));
      const h = Math.max(...wrapped.map((w) => w.length)) * 10.5 + 4;
      if (y + h > H - 50) { doc.addPage(); y = M + 10; drawHead(); doc.setFont('helvetica', r.foot ? 'bold' : 'normal'); doc.setFontSize(8.5); }
      doc.setTextColor(...INK);
      wrapped.forEach((lines, i) => doc.text(lines, cols[i].align === 'right' ? xs[i] + cols[i].w * tw - 4 : xs[i] + 4, y, { align: cols[i].align === 'right' ? 'right' : 'left' }));
      y += h - 4; doc.setDrawColor(...LINE); doc.setLineWidth(r.foot ? 0.9 : 0.4); doc.line(M, y - 6, M + tw, y - 6); y += 4;
    }
    y += 6;
  };

  // ---- header band ----
  doc.setFillColor(...CREAM); doc.rect(0, 0, W, 108, 'F');
  const logo = await imgData('/img/luxcraft-logo-sm.png');
  if (logo) doc.addImage(logo, 'PNG', M, 14, 82, 78);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...MUTED); doc.text('PROJECT SHEET', 140, 36);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(17); doc.setTextColor(...INK);
  const nameLines = doc.splitTextToSize(j.name, W - 140 - M); doc.text(nameLines.slice(0, 2), 140, 56);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...MUTED);
  doc.text(doc.splitTextToSize([j.client, j.address].filter(Boolean).join(' · '), W - 140 - M).slice(0, 1), 140, 56 + nameLines.slice(0, 2).length * 18);
  doc.text(`${j.start ? `${fd(j.start)} – ${fd(j.end)}` : ''} · ${t.work_days} work days · ${t.total_hours} hrs · status: ${j.status}`, 140, 70 + nameLines.slice(0, 2).length * 18);
  y = 132;

  // ---- KPI tiles ----
  const tiles = [['Contract', m0(c.total), c.change_orders ? `incl. ${m0(c.change_orders)} extras` : `${c.draws.filter((x) => !x.extra).length} draws`],
    ['Collected', m0(t.income), `${m0(c.owed)} owed${c.to_bill ? ` · ${m0(c.to_bill)} to bill` : ''}`],
    ['Full cost', m0(t.true_cost), `${m0(t.other_costs)} other · ${m0(t.crew_labor)} crew`],
    ['Profit', m0(t.true_profit), `${t.margin == null ? '—' : `${t.margin.toFixed(1)}%`} margin`],
    ['Per hour (you)', t.per_owner_hour == null ? '—' : m0(t.per_owner_hour), `${t.owner_hours} hrs yours`],
    ['Per labor hour', t.per_labor_hour == null ? '—' : m0(t.per_labor_hour), `${t.total_hours} hrs total`]];
  const tw = (W - 2 * M - 5 * 8) / 6;
  tiles.forEach(([l, v, s], i) => {
    const x = M + i * (tw + 8);
    doc.setDrawColor(...LINE); doc.setLineWidth(0.6); doc.roundedRect(x, y, tw, 58, 4, 4, 'S');
    if (l === 'Profit') { doc.setFillColor(...GOLD); doc.rect(x, y, 3, 58, 'F'); }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(...MUTED); doc.text(l.toUpperCase(), x + 8, y + 14);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(...(l === 'Profit' ? (t.true_profit >= 0 ? [25, 130, 90] : [190, 60, 40]) : INK)); doc.text(v, x + 8, y + 33);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(6.5); doc.setTextColor(...MUTED); doc.text(doc.splitTextToSize(s, tw - 12).slice(0, 2), x + 8, y + 44);
  });
  y += 76;
  if (t.crew_labor || t.crew_paid_here) para(`How profit is counted: income minus every cost of the job, with crew labor counted from their hours on this job (${m$(t.crew_labor)})${t.crew_paid_here ? ` in place of the ${m$(t.crew_paid_here)} of crew pay tagged to it` : ''}, and mileage at the IRS rate. Cash profit from the ledger alone: ${m$(t.cash_profit)} (${t.cash_margin == null ? '—' : `${t.cash_margin.toFixed(1)}%`}).`);
  if (t.unpriced_hours) para(`Note: ${t.unpriced_hours} crew hours have no pay rate and aren't in the cost.`, 9, [190, 60, 40]);

  // ---- charts ----
  const cw = (W - 2 * M - 16) / 2; const chh = 170;
  need(chh + 30);
  const donut = d.cost_breakdown.length ? await chartImage({ type: 'doughnut', data: { labels: d.cost_breakdown.map((x) => x.label), datasets: [{ data: d.cost_breakdown.map((x) => x.amount), backgroundColor: d.cost_breakdown.map((_, i) => COST_COLORS[i % COST_COLORS.length]), borderWidth: 0 }] },
    options: { cutout: '60%', scales: { x: { display: false }, y: { display: false } } } }, 170, 170) : null;
  const line = d.timeline.length ? await chartImage({ type: 'line', data: { labels: d.timeline.map((x) => fd(x.date).replace(/, \d{4}$/, '')), datasets: [
    { data: d.timeline.map((x) => x.money_in), borderColor: '#2a78d6', stepped: true, pointRadius: 2, borderWidth: 2 },
    { data: d.timeline.map((x) => x.cost), borderColor: '#d95926', stepped: true, pointRadius: 2, borderWidth: 2 }] }, options: { scales: { y: { ticks: { callback: (v) => m0(v) } } } } }, 330, 190) : null;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...INK);
  doc.text('Where the money went', M, y); doc.text('Money in vs cost, over time', M + cw + 16, y); y += 8;
  if (donut) {
    doc.addImage(donut, 'PNG', M, y, 100, 100);
    let ly = y + 8; doc.setFontSize(7.5); doc.setFont('helvetica', 'normal');
    d.cost_breakdown.slice(0, 9).forEach((x, i) => { const col = COST_COLORS[i % COST_COLORS.length]; doc.setFillColor(parseInt(col.slice(1, 3), 16), parseInt(col.slice(3, 5), 16), parseInt(col.slice(5, 7), 16)); doc.rect(M + 108, ly - 6, 6, 6, 'F');
      doc.setTextColor(...INK); doc.text(doc.splitTextToSize(x.label, 80)[0], M + 118, ly); doc.text(m0(x.amount), M + cw, ly, { align: 'right' }); ly += 11; });
  } else { doc.setFontSize(9); doc.setTextColor(...MUTED); doc.text('No costs yet.', M, y + 20); }
  if (line) {
    doc.addImage(line, 'PNG', M + cw + 16, y, cw, cw * 190 / 330);
    doc.setFontSize(7.5); doc.setFillColor(42, 120, 214); doc.rect(M + cw + 16, y + cw * 190 / 330 + 6, 8, 3, 'F'); doc.setTextColor(...INK); doc.text('Money in', M + cw + 28, y + cw * 190 / 330 + 9);
    doc.setFillColor(217, 89, 38); doc.rect(M + cw + 80, y + cw * 190 / 330 + 6, 8, 3, 'F'); doc.text('Full cost', M + cw + 92, y + cw * 190 / 330 + 9);
  }
  y += Math.max(118, cw * 190 / 330 + 22);

  // ---- tables ----
  heading('Contract & draws');
  if (c.draws.length) table([{ label: '#', w: 0.05 }, { label: 'Draw', w: 0.43 }, { label: 'Invoice', w: 0.12 }, { label: 'Amount', w: 0.14, align: 'right' }, { label: 'Status', w: 0.26 }],
    c.draws.map((x) => [x.n, x.label, x.invoice_no || '—', m$(x.amount), x.status === 'paid' ? `Paid ${fd(x.paid_date)}${x.check_no ? ` · Ck ${x.check_no}` : ''}` : x.status === 'billed' ? `Billed ${fd(x.issue_date)}, unpaid` : 'Not invoiced yet']),
    { foot: ['', 'Contract total', '', m$(c.total), `${m0(t.income)} collected`] });
  else para('No draw schedule (this job did not come from an invoice).');

  heading('Labor');
  if (d.labor.length) table([{ label: 'Who', w: 0.3 }, { label: 'Hours', w: 0.12, align: 'right' }, { label: 'Days', w: 0.1, align: 'right' }, { label: 'Rate', w: 0.18, align: 'right' }, { label: 'Cost', w: 0.3, align: 'right' }],
    d.labor.map((p) => [p.owner ? 'You (owner)' : `${p.name} (${p.role})`, p.hours, p.days, p.owner ? '—' : p.rate ? `${m$(p.rate)}/${p.pay_basis === 'day' ? 'day' : 'hr'}` : 'not set', p.owner ? (p.est_made ? `est. made ${m$(p.est_made)}` : 'profit is your pay') : m$(p.labor)]),
    { foot: ['Total', t.total_hours, t.work_days, '', m$(t.crew_labor)] });
  else para('No hours logged to this job.');

  heading(`Expenses · ${m$(t.expenses)} · ${t.receipts} of ${t.expense_count} with receipts`);
  if (d.expenses.length) table([{ label: 'Date', w: 0.13 }, { label: 'Paid to', w: 0.18 }, { label: 'Category', w: 0.2 }, { label: 'Note', w: 0.3 }, { label: 'Amount', w: 0.13, align: 'right' }, { label: 'Rcpt', w: 0.06 }],
    d.expenses.map((x) => [fd(x.date), x.party || '', x.category + (x.crew_pay ? ' (crew pay*)' : ''), [x.memo, x.billable ? (x.billed ? 'reimbursable, billed' : 'reimbursable, NOT billed') : ''].filter(Boolean).join(' · '), m$(x.amount), x.receipt ? 'yes' : '—']),
    { foot: ['', '', '', 'Total', m$(t.expenses), ''] });
  else para('No expenses tagged to this job.');
  if (d.expenses.some((x) => x.crew_pay)) para('* Crew pay tagged to this job is replaced in the profit by the labor they earned here (Labor table), so it isn\'t counted twice.', 8);

  heading(`Money in · ${m$(t.income)}`);
  if (d.income.length) table([{ label: 'Date', w: 0.15 }, { label: 'From', w: 0.35 }, { label: 'Invoice', w: 0.15 }, { label: 'Check #', w: 0.15 }, { label: 'Amount', w: 0.2, align: 'right' }],
    d.income.map((x) => [fd(x.date), x.party || '', x.invoice_no || '', x.check_no || '', m$(x.amount)]), { foot: ['', 'Total received', '', '', m$(t.income)] });
  else para('No payments received yet.');

  if (d.daily.length) {
    heading(`Daily production · ${t.goals_done} of ${t.goals} goals done`);
    table([{ label: 'Date', w: 0.13 }, { label: 'Goal', w: 0.5 }, { label: 'Who', w: 0.14 }, { label: 'Done', w: 0.1 }, { label: 'Day', w: 0.13 }],
      d.daily.flatMap((x) => x.goals.map((g, i) => [i ? '' : fd(x.date), g.text + (i === x.goals.length - 1 && x.outcome ? `\n${x.outcome}` : ''), g.worker === 'Me' ? 'You' : g.worker, g.done ? 'yes' : 'no', i ? '' : (x.met || '')])));
  }
  if (d.mileage.length) {
    heading(`Mileage · ${t.miles} mi${t.vehicle ? ` · ${m$(t.vehicle)}` : ''}`);
    table([{ label: 'Date', w: 0.2 }, { label: 'Purpose', w: 0.6 }, { label: 'Miles', w: 0.2, align: 'right' }], d.mileage.map((m) => [fd(m.date), m.purpose || '', m.miles]));
  }
  if (d.hours.length) {
    heading('Hours detail');
    table([{ label: 'Date', w: 0.15 }, { label: 'Who', w: 0.2 }, { label: 'Hours', w: 0.12, align: 'right' }, { label: 'Cost', w: 0.15, align: 'right' }, { label: 'Note', w: 0.38 }],
      d.hours.map((h) => [fd(h.date), h.worker === 'Me' ? 'You' : h.worker, h.hours, h.pay != null ? m$(h.pay) : '', h.note || '']));
  }
  footer();
  doc.save(`${sheetFileName(d)}.pdf`);
}
