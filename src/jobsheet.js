// Project sheet: everything about one job in one place – contract and draws, money in, money out (with receipts),
// crew labor from logged hours, mileage, Rosie's daily goals, and the profit it really made.
//
// Two profit figures, because crew are usually paid in lump sums not tagged to a job:
//  - Cash profit: income − expenses tagged to the job (exactly what the ledger shows).
//  - True profit: income − (job expenses other than crew pay) − crew labor earned on this job from their hours.
//    Crew payments tagged to the job are replaced by the labor they earned here, so nothing counts twice.
const { q, getSettings } = require('./db');
const S = require('./services');

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);

async function jobSheet(jobId) {
  jobId = Number(jobId);
  const job = (await S.listJobs()).find((j) => j.id === jobId);
  if (!job) throw Object.assign(new Error('That job no longer exists'), { status: 404 });
  const settings = await getSettings();

  const [txs, time, miles, invoices, workers, logs, est] = await Promise.all([
    q(`SELECT t.*, c.sched_c FROM transactions t LEFT JOIN categories c ON c.name=t.category WHERE t.job_id=$1 ORDER BY t.date, t.id`, [jobId]),
    q(`SELECT * FROM time_entries WHERE job_id=$1 ORDER BY date, id`, [jobId]),
    q(`SELECT * FROM mileage WHERE job_id=$1 ORDER BY date, id`, [jobId]),
    S.listInvoices(),
    q(`SELECT * FROM workers`),
    q(`SELECT * FROM daily_logs WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(goals) g WHERE lower(trim(g->>'job_name'))=lower(trim($1))) ORDER BY date`, [job.name]),
    q(`SELECT est_no, total, status, est_date, items FROM estimates WHERE job_id=$1 ORDER BY (status='accepted') DESC, est_date DESC LIMIT 1`, [jobId]),
  ]);
  const crewNames = new Set(workers.rows.filter((w) => w.name !== 'Me').map((w) => w.name.trim().toLowerCase()));
  const wBy = Object.fromEntries(workers.rows.map((w) => [w.name, w]));

  // ---- money ----
  const tx = txs.rows.map((t) => ({ ...t, date: iso(t.date), amount: Number(t.amount), crew_pay: t.kind === 'expense' && crewNames.has(String(t.party || '').trim().toLowerCase()) }));
  const income = tx.filter((t) => t.kind === 'income' && !['Invoiced – Awaiting Payment', 'Owner Contribution'].includes(t.category));
  const expenses = tx.filter((t) => t.kind === 'expense' && !['Owner Draw', 'Estimated Tax Payment'].includes(t.category));
  const incomeTotal = r2(income.reduce((a, t) => a + t.amount, 0));
  const expenseTotal = r2(expenses.reduce((a, t) => a + t.amount, 0));
  const crewPaidHere = r2(expenses.filter((t) => t.crew_pay).reduce((a, t) => a + t.amount, 0));
  const byCat = {};
  for (const t of expenses.filter((x) => !x.crew_pay)) byCat[t.category] = r2((byCat[t.category] || 0) + t.amount);

  // ---- labor (hours × each person's rate; day rates split across that day's jobs by hours) ----
  const entries = time.rows.map((e) => ({ ...e, date: iso(e.date), hours: Number(e.hours), est_earned: e.est_earned == null ? null : Number(e.est_earned) }));
  const crewWorkers = [...new Set(entries.filter((e) => e.worker !== 'Me').map((e) => e.worker))];
  const dayTotals = {};
  if (crewWorkers.length) {
    const all = (await q(`SELECT worker, date, SUM(hours)::float AS h FROM time_entries WHERE worker = ANY($1) AND date = ANY($2::date[]) GROUP BY 1, 2`,
      [crewWorkers, [...new Set(entries.map((e) => e.date))]])).rows;
    for (const r of all) dayTotals[`${r.worker}|${iso(r.date)}`] = r.h;
  }
  const people = {};
  for (const e of entries) {
    const w = wBy[e.worker] || { name: e.worker, rate: null, pay_basis: 'hour' };
    const p = (people[e.worker] ||= { name: e.worker, owner: e.worker === 'Me', role: w.role || (e.worker === 'Me' ? 'owner' : 'helper'), rate: w.rate == null ? null : Number(w.rate),
      pay_basis: w.pay_basis || 'hour', hours: 0, days: new Set(), labor: 0, unpriced_hours: 0, est_made: 0 });
    p.hours += e.hours; p.days.add(e.date);
    if (p.owner) { p.est_made += e.est_earned || 0; continue; }
    let pay;
    if (e.est_earned != null) pay = e.est_earned;
    else if (p.rate == null) { pay = 0; p.unpriced_hours += e.hours; }
    else if (p.pay_basis === 'day') { const tot = dayTotals[`${e.worker}|${e.date}`] || e.hours; pay = p.rate * (tot ? e.hours / tot : 0); }
    else pay = p.rate * e.hours;
    e.pay = r2(pay); p.labor += pay;
  }
  const labor = Object.values(people).map((p) => ({ ...p, days: p.days.size, hours: r2(p.hours), labor: r2(p.labor), est_made: r2(p.est_made) }))
    .sort((a, b) => (a.owner ? -1 : b.owner ? 1 : b.hours - a.hours));
  const crewLabor = r2(labor.filter((p) => !p.owner).reduce((a, p) => a + p.labor, 0));
  const ownerHours = r2(labor.filter((p) => p.owner).reduce((a, p) => a + p.hours, 0));
  const crewHours = r2(labor.filter((p) => !p.owner).reduce((a, p) => a + p.hours, 0));

  // ---- mileage ----
  const mi = miles.rows.map((m) => ({ ...m, date: iso(m.date), miles: Number(m.miles) }));
  const milesTotal = r2(mi.reduce((a, m) => a + m.miles, 0));
  const vehicle = settings.vehicle_method === 'standard' ? r2(mi.reduce((a, m) => a + m.miles * S.mileageRateFor(m.date, settings), 0)) : 0;

  // ---- profit ----
  const otherCosts = r2(expenseTotal - crewPaidHere);
  const cashProfit = r2(incomeTotal - expenseTotal - vehicle);
  const trueCost = r2(otherCosts + crewLabor + vehicle);
  const trueProfit = r2(incomeTotal - trueCost);
  const costBreakdown = Object.entries(byCat).map(([k, v]) => ({ label: k, amount: v }));
  if (crewLabor) costBreakdown.push({ label: 'Crew labor (from hours)', amount: crewLabor });
  if (vehicle) costBreakdown.push({ label: 'Vehicle (mileage)', amount: vehicle });
  costBreakdown.sort((a, b) => b.amount - a.amount);

  // ---- timeline: cumulative money in vs full cost, day by day ----
  const ev = {};
  const add = (d, k, v) => { if (!d) return; (ev[d] ||= { in: 0, out: 0 })[k] += v; };
  income.forEach((t) => add(t.date, 'in', t.amount));
  expenses.filter((t) => !t.crew_pay).forEach((t) => add(t.date, 'out', t.amount));
  entries.filter((e) => e.pay).forEach((e) => add(e.date, 'out', e.pay));
  if (settings.vehicle_method === 'standard') mi.forEach((m) => add(m.date, 'out', m.miles * S.mileageRateFor(m.date, settings)));
  let ci = 0; let co = 0;
  const timeline = Object.keys(ev).sort().map((d) => { ci += ev[d].in; co += ev[d].out; return { date: d, money_in: r2(ci), cost: r2(co), profit: r2(ci - co) }; });

  // ---- daily production (Rosie's goals for this job) ----
  const lc = job.name.trim().toLowerCase();
  const daily = logs.rows.map((l) => {
    const goals = (l.goals || []).filter((g) => String(g.job_name || '').trim().toLowerCase() === lc);
    return { date: iso(l.date), met: l.met, outcome: l.outcome, goals: goals.map((g) => ({ text: g.text, worker: g.worker || 'Me', done: !!g.done, est_value: g.est_value ?? null })) };
  });
  const goalsAll = daily.flatMap((d) => d.goals);

  const myInvoices = invoices.filter((i) => i.job_id === jobId && i.counted && i.status !== 'void');
  const dates = [...tx.map((t) => t.date), ...entries.map((e) => e.date), ...mi.map((m) => m.date), ...myInvoices.map((i) => iso(i.issue_date))].filter(Boolean).sort();
  const days = new Set(entries.map((e) => e.date)).size;

  return {
    generated: S.todayISO(),
    job: { id: job.id, name: job.name, client: job.client, address: job.address, lot: job.lot, status: job.status, notes: job.notes, start: dates[0] || null, end: dates[dates.length - 1] || null },
    contract: { total: job.contract_total, base: job.contract_amount, change_orders: job.change_orders || 0, collected: job.collected, owed: job.owed, to_bill: job.to_bill,
      draws: (job.draws || []).map((d) => ({ n: d.n, label: d.label, amount: d.billed_amount ?? d.amount, status: d.status, invoice_no: d.invoice_no, issue_date: d.issue_date, paid_date: d.paid_date, check_no: d.check_no, received: d.received, extra: !!d.extra })) },
    estimate: est.rows[0] ? { est_no: est.rows[0].est_no, total: Number(est.rows[0].total), status: est.rows[0].status, date: iso(est.rows[0].est_date) } : null,
    totals: {
      income: incomeTotal, expenses: expenseTotal, other_costs: otherCosts, crew_paid_here: crewPaidHere, crew_labor: crewLabor, vehicle, miles: milesTotal,
      cash_profit: cashProfit, true_cost: trueCost, true_profit: trueProfit,
      margin: incomeTotal > 0 ? r2((trueProfit / incomeTotal) * 100) : null, cash_margin: incomeTotal > 0 ? r2((cashProfit / incomeTotal) * 100) : null,
      owner_hours: ownerHours, crew_hours: crewHours, total_hours: r2(ownerHours + crewHours), work_days: days,
      per_owner_hour: ownerHours > 0 ? r2(trueProfit / ownerHours) : null, per_labor_hour: ownerHours + crewHours > 0 ? r2(trueProfit / (ownerHours + crewHours)) : null,
      receipts: expenses.filter((t) => t.attachment_id).length, expense_count: expenses.length,
      unbilled_reimbursable: job.unbilled, goals: goalsAll.length, goals_done: goalsAll.filter((g) => g.done).length,
      unpriced_hours: r2(labor.reduce((a, p) => a + (p.unpriced_hours || 0), 0)),
    },
    invoices: myInvoices.map((i) => ({ invoice_no: i.invoice_no, issue_date: iso(i.issue_date), due_date: iso(i.due_date), amount: i.amount, balance: i.balance, status: i.status,
      payments: (i.payments || []).map((p) => ({ date: iso(p.date), amount: p.amount, check_no: p.check_no })) })),
    income: income.map(({ id, date, amount, category, party, invoice_no, check_no, method, memo }) => ({ id, date, amount, category, party, invoice_no, check_no, method, memo })),
    expenses: expenses.map(({ id, date, amount, category, party, memo, attachment_id, billable, billed, crew_pay, sales_tax }) => ({ id, date, amount, category, party, memo, receipt: !!attachment_id, attachment_id, billable, billed, crew_pay, sales_tax })),
    cost_breakdown: costBreakdown,
    labor,
    hours: entries.map(({ id, date, worker, hours, note, pay, est_earned }) => ({ id, date, worker, hours, note, pay: pay ?? null, est_earned })),
    mileage: mi.map(({ date, miles, purpose }) => ({ date, miles, purpose })),
    daily,
    timeline,
  };
}

module.exports = { jobSheet };
