import React, { useMemo, useState } from 'react';
import { ArrowRightLeft, CheckCircle2, Printer, Trash2 } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import type { CheckStatus, RemittanceStatus } from '../types/accounting';
import { formatMoney, roundMoney, scopeByBranch } from '../utils/rules';

type FinanceTab = 'remittances' | 'currencies' | 'checks' | 'vat';

const REMITTANCE_COMPANIES = [
  'بنك الكريمي',
  'شبكة النجم',
  'شبكة الامتياز',
  'الحزمي للصرافة',
  'سويد للصرافة',
  'محفظة جوالي',
  'محفظة فلوسك',
  'البنك الدولي التجاري',
  'بنك التضامن الإسلامي',
];

export function FinanceHubView() {
  const {
    state,
    currentUser,
    activeBranchId,
    todayIso,
    saveCurrency,
    deleteCurrency,
    saveRemittance,
    updateRemittanceStatus,
    deleteRemittance,
    saveCheck,
    updateCheckStatus,
    deleteCheck,
    updateSettings,
    pushToast,
  } = useStore();

  const [tab, setTab] = useState<FinanceTab>('remittances');
  const symbol = state.settings.currencySymbol;

  // Remittance form
  const [remNumber, setRemNumber] = useState('');
  const [remDate, setRemDate] = useState(todayIso);
  const [remDir, setRemDir] = useState<'in' | 'out'>('in');
  const [remCompany, setRemCompany] = useState(REMITTANCE_COMPANIES[0]);
  const [remSender, setRemSender] = useState('');
  const [remReceiver, setRemReceiver] = useState('');
  const [remPhone, setRemPhone] = useState('');
  const [remCurrency, setRemCurrency] = useState('YER');
  const [remAmount, setRemAmount] = useState('');
  const [remCommission, setRemCommission] = useState('0');
  const [remNotes, setRemNotes] = useState('');

  // Currency form & converter
  const [curCode, setCurCode] = useState('');
  const [curName, setCurName] = useState('');
  const [curSymbol, setCurSymbol] = useState('');
  const [curRate, setCurRate] = useState('');
  const [convAmount, setConvAmount] = useState('100');
  const [convFrom, setConvFrom] = useState('SAR');
  const [convTo, setConvTo] = useState('YER');

  // Check form
  const [chkNum, setChkNum] = useState('');
  const [chkDir, setChkDir] = useState<'in' | 'out'>('in');
  const [chkBank, setChkBank] = useState('البنك الدولي التجاري');
  const [chkParty, setChkParty] = useState('');
  const [chkIssue, setChkIssue] = useState(todayIso);
  const [chkDue, setChkDue] = useState(todayIso);
  const [chkAmount, setChkAmount] = useState('');
  const [chkNotes, setChkNotes] = useState('');

  // VAT filters
  const [vatFrom, setVatFrom] = useState('2026-01-01');
  const [vatTo, setVatTo] = useState(todayIso);
  const vatRate = state.settings.vatRate ?? 5;
  const [remSort, setRemSort] = useState<'date_desc' | 'amount_desc' | 'status'>('date_desc');
  const [chkSort, setChkSort] = useState<'due_asc' | 'amount_desc' | 'status'>('due_asc');

  const scopedRemittances = useMemo(() => {
    if (!currentUser) return [];
    const list = scopeByBranch(state.remittances, activeBranchId, currentUser.role, currentUser.branchId);
    return [...list].sort((a, b) => {
      if (remSort === 'amount_desc') return (b.localAmount || 0) - (a.localAmount || 0);
      if (remSort === 'status') return a.status.localeCompare(b.status);
      return (b.date || '').localeCompare(a.date || '');
    });
  }, [state.remittances, activeBranchId, currentUser, remSort]);

  const scopedChecks = useMemo(() => {
    if (!currentUser) return [];
    const list = scopeByBranch(state.checks, activeBranchId, currentUser.role, currentUser.branchId);
    return [...list].sort((a, b) => {
      if (chkSort === 'amount_desc') return (b.amount || 0) - (a.amount || 0);
      if (chkSort === 'status') return a.status.localeCompare(b.status);
      return (a.dueDate || '').localeCompare(b.dueDate || '');
    });
  }, [state.checks, activeBranchId, currentUser, chkSort]);

  const scopedInvoices = useMemo(
    () =>
      currentUser
        ? scopeByBranch(state.invoices, activeBranchId, currentUser.role, currentUser.branchId)
        : [],
    [state.invoices, activeBranchId, currentUser]
  );

  const vatSummary = useMemo(() => {
    const inPeriod = scopedInvoices.filter((i) => i.date >= vatFrom && i.date <= vatTo);
    const sales = inPeriod.filter((i) => i.type === 'sale').reduce((s, i) => s + i.netTotal, 0);
    const salesRet = inPeriod.filter((i) => i.type === 'sale_return').reduce((s, i) => s + i.netTotal, 0);
    const netSales = sales - salesRet;
    const purchases = inPeriod.filter((i) => i.type === 'purchase').reduce((s, i) => s + i.netTotal, 0);
    const purchasesRet = inPeriod.filter((i) => i.type === 'purchase_return').reduce((s, i) => s + i.netTotal, 0);
    const netPurchases = purchases - purchasesRet;
    const rate = Math.max(0, vatRate) / 100;
    const outputVat = roundMoney(netSales * rate);
    const inputVat = roundMoney(netPurchases * rate);
    const netVatDue = roundMoney(outputVat - inputVat);
    return { sales, salesRet, netSales, purchases, purchasesRet, netPurchases, outputVat, inputVat, netVatDue };
  }, [scopedInvoices, vatFrom, vatTo, vatRate]);

  const convertedResult = useMemo(() => {
    const amt = Number(convAmount) || 0;
    const fromCur = state.currencies.find((c) => c.code === convFrom);
    const toCur = state.currencies.find((c) => c.code === convTo);
    if (!fromCur || !toCur || toCur.rateToBase <= 0) return 0;
    const inBase = amt * fromCur.rateToBase;
    return roundMoney(inBase / toCur.rateToBase);
  }, [convAmount, convFrom, convTo, state.currencies]);

  if (!currentUser) return null;

  const selectedRemCur = state.currencies.find((c) => c.code === remCurrency);

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg overflow-x-auto w-fit max-w-full no-print">
        {[
          { id: 'remittances', label: `الحوالات المالية (${scopedRemittances.length})` },
          { id: 'currencies', label: `العملات وأسعار الصرف (${state.currencies.length})` },
          { id: 'checks', label: `الشيكات البنكية (${scopedChecks.length})` },
          { id: 'vat', label: 'الإقرار الضريبي (VAT)' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as FinanceTab)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === t.id
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 1. Remittances (الحوالات المالية) */}
      {tab === 'remittances' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = saveRemittance({
                transferNumber: remNumber || `RM-${todayIso.slice(0, 4)}-${Math.floor(10000 + Math.random() * 89999)}`,
                date: remDate,
                direction: remDir,
                company: remCompany,
                senderName: remSender,
                receiverName: remReceiver,
                phone: remPhone || undefined,
                currencyCode: remCurrency,
                amount: Number(remAmount) || 0,
                exchangeRate: selectedRemCur?.rateToBase ?? 1,
                commission: Number(remCommission) || 0,
                status: 'pending',
                notes: remNotes || undefined,
              });
              if (!res.ok && res.error) {
                pushToast('error', res.error);
                return;
              }
              setRemNumber('');
              setRemSender('');
              setRemReceiver('');
              setRemPhone('');
              setRemAmount('');
              setRemCommission('0');
              setRemNotes('');
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
          >
            <h2 className="text-sm font-display font-bold">تسجيل سند حوالة مالية</h2>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={remDir}
                onChange={(e) => setRemDir(e.target.value as 'in' | 'out')}
                className="h-9 px-2.5 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="in">حوالة واردة (قبض)</option>
                <option value="out">حوالة صادرة (صرف)</option>
              </select>
              <input
                type="date"
                value={remDate}
                onChange={(e) => setRemDate(e.target.value)}
                className="h-9 px-2.5 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <input
              type="text"
              value={remNumber}
              onChange={(e) => setRemNumber(e.target.value)}
              placeholder="رقم الحوالة (يُولّد تلقائياً إن تُرك فارغاً)"
              className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <select
              value={remCompany}
              onChange={(e) => setRemCompany(e.target.value)}
              className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              {REMITTANCE_COMPANIES.map((co) => (
                <option key={co} value={co}>
                  {co}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={remSender}
              onChange={(e) => setRemSender(e.target.value)}
              placeholder="اسم المرسل *"
              className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <input
              type="text"
              required
              value={remReceiver}
              onChange={(e) => setRemReceiver(e.target.value)}
              placeholder="اسم المستلم *"
              className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                step="any"
                min="0"
                required
                value={remAmount}
                onChange={(e) => setRemAmount(e.target.value)}
                placeholder="المبلغ *"
                className="col-span-2 h-9 px-3 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <select
                value={remCurrency}
                onChange={(e) => setRemCurrency(e.target.value)}
                className="h-9 px-2 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {state.currencies.map((c) => (
                  <option key={c.id} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </select>
            </div>
            {Number(remAmount) > 0 && selectedRemCur && (
              <div className="text-[11px] text-emerald-700 dark:text-emerald-400 num">
                المعادل المحلي:{' '}
                {formatMoney(roundMoney(Number(remAmount) * selectedRemCur.rateToBase), symbol)} (سعر
                الصرف: {selectedRemCur.rateToBase})
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min="0"
                step="any"
                value={remCommission}
                onChange={(e) => setRemCommission(e.target.value)}
                placeholder="العمولة"
                className="h-9 px-3 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <input
                type="text"
                value={remPhone}
                onChange={(e) => setRemPhone(e.target.value)}
                placeholder="رقم الهاتف"
                className="h-9 px-3 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <input
              type="text"
              value={remNotes}
              onChange={(e) => setRemNotes(e.target.value)}
              placeholder="البيان / الملاحظة"
              className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <button
              type="submit"
              className="w-full h-10 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
            >
              حفظ سند الحوالة
            </button>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                سجل الحوالات ({scopedRemittances.length})
              </span>
              <select
                aria-label="ترتيب الحوالات"
                value={remSort}
                onChange={(e) => setRemSort(e.target.value as typeof remSort)}
                className="h-8 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="date_desc">الأحدث تاريخاً</option>
                <option value="amount_desc">المبلغ: الأعلى أولاً</option>
                <option value="status">الحالة</option>
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-right py-2.5 px-4 font-medium">رقم الحوالة · الشبكة</th>
                  <th className="text-right py-2.5 px-4 font-medium">المرسل ← المستلم</th>
                  <th className="text-left py-2.5 px-4 font-medium">المبلغ</th>
                  <th className="text-left py-2.5 px-4 font-medium">بالمحلي</th>
                  <th className="text-right py-2.5 px-4 font-medium">الحالة</th>
                  <th className="text-center py-2.5 px-4 font-medium">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {scopedRemittances.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-mono font-semibold">{r.transferNumber}</div>
                      <div className="text-[11px] text-slate-500">
                        {r.company} · {r.date} · {r.direction === 'in' ? 'واردة' : 'صادرة'}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div>
                        {r.senderName} ← {r.receiverName}
                      </div>
                      {r.notes && <div className="text-[11px] text-slate-400">{r.notes}</div>}
                    </td>
                    <td className="py-3 px-4 text-left num whitespace-nowrap">
                      {r.amount.toLocaleString('en-US')} {r.currencyCode}
                    </td>
                    <td className="py-3 px-4 text-left num font-semibold whitespace-nowrap">
                      {formatMoney(r.localAmount, symbol)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <select
                        value={r.status}
                        onChange={(e) =>
                          updateRemittanceStatus(r.id, e.target.value as RemittanceStatus)
                        }
                        className="h-7 px-2 text-[11px] bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                      >
                        <option value="pending">قيد الانتظار</option>
                        <option value="received">مستلمة / مسلّمة</option>
                        <option value="cancelled">ملغية</option>
                      </select>
                    </td>
                    <td className="py-3 px-4 text-center">
                      <button
                        type="button"
                        aria-label={`حذف حوالة ${r.transferNumber}`}
                        onClick={() => deleteRemittance(r.id)}
                        className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        </div>
      )}

      {/* 2. Multi-Currency & Live Converter */}
      {tab === 'currencies' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-4 space-y-4">
            {/* Instant Converter */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs">
              <div className="flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4 text-brand-600" />
                <h2 className="text-sm font-display font-bold">محوّل العملات الفوري</h2>
              </div>
              <input
                type="number"
                step="any"
                value={convAmount}
                onChange={(e) => setConvAmount(e.target.value)}
                className="w-full h-9 px-3 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={convFrom}
                  onChange={(e) => setConvFrom(e.target.value)}
                  className="h-9 px-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {state.currencies.map((c) => (
                    <option key={c.id} value={c.code}>
                      {c.code} — {c.symbol}
                    </option>
                  ))}
                </select>
                <select
                  value={convTo}
                  onChange={(e) => setConvTo(e.target.value)}
                  className="h-9 px-2 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {state.currencies.map((c) => (
                    <option key={c.id} value={c.code}>
                      {c.code} — {c.symbol}
                    </option>
                  ))}
                </select>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-lg text-center">
                <div className="text-[11px] text-slate-500">القيمة المعادلة</div>
                <div className="text-xl font-bold num text-brand-700 dark:text-emerald-400 mt-0.5">
                  {convertedResult.toLocaleString('en-US')} {convTo}
                </div>
              </div>
            </div>

            {/* Add Currency */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const res = saveCurrency({
                  code: curCode,
                  name: curName,
                  symbol: curSymbol || curCode,
                  rateToBase: Number(curRate) || 0,
                  isBase: false,
                });
                if (!res.ok && res.error) {
                  pushToast('error', res.error);
                  return;
                }
                setCurCode('');
                setCurName('');
                setCurSymbol('');
                setCurRate('');
              }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
            >
              <h2 className="text-sm font-display font-bold">إضافة عملة جديدة</h2>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={curCode}
                  onChange={(e) => setCurCode(e.target.value)}
                  placeholder="الرمز (EUR)"
                  className="h-9 px-3 font-mono uppercase bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
                <input
                  type="text"
                  value={curSymbol}
                  onChange={(e) => setCurSymbol(e.target.value)}
                  placeholder="الإشارة (€)"
                  className="h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <input
                type="text"
                required
                value={curName}
                onChange={(e) => setCurName(e.target.value)}
                placeholder="اسم العملة (يورو أوروبي)"
                className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <input
                type="number"
                step="any"
                min="0"
                required
                value={curRate}
                onChange={(e) => setCurRate(e.target.value)}
                placeholder={`سعر الصرف مقابل ${symbol}`}
                className="w-full h-9 px-3 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <button
                type="submit"
                className="w-full h-9 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
              >
                حفظ العملة
              </button>
            </form>
          </div>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-right py-2.5 px-4 font-medium">الرمز</th>
                  <th className="text-right py-2.5 px-4 font-medium">اسم العملة</th>
                  <th className="text-right py-2.5 px-4 font-medium">الإشارة</th>
                  <th className="text-left py-2.5 px-4 font-medium">سعر الصرف ({symbol})</th>
                  <th className="text-right py-2.5 px-4 font-medium">آخر تحديث</th>
                  <th className="text-center py-2.5 px-4 font-medium">حذف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {state.currencies.map((c) => (
                  <tr key={c.id}>
                    <td className="py-3 px-4 font-mono font-bold">{c.code}</td>
                    <td className="py-3 px-4 font-medium">{c.name}</td>
                    <td className="py-3 px-4">{c.symbol}</td>
                    <td className="py-3 px-4 text-left num">
                      {c.isBase ? (
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          1.000 (أساسية)
                        </span>
                      ) : (
                        <input
                          type="number"
                          step="any"
                          defaultValue={c.rateToBase}
                          onBlur={(e) => {
                            const next = Number(e.target.value);
                            if (next > 0 && next !== c.rateToBase) {
                              saveCurrency({ ...c, rateToBase: next });
                            }
                          }}
                          className="w-28 h-8 px-2 text-left num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                        />
                      )}
                    </td>
                    <td className="py-3 px-4 num text-slate-500">{c.updatedAt}</td>
                    <td className="py-3 px-4 text-center">
                      {!c.isBase && (
                        <button
                          type="button"
                          onClick={() => deleteCurrency(c.id)}
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. Bank Checks */}
      {tab === 'checks' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = saveCheck({
                checkNumber: chkNum,
                direction: chkDir,
                bankName: chkBank,
                partyName: chkParty,
                issueDate: chkIssue,
                dueDate: chkDue,
                amount: Number(chkAmount) || 0,
                status: 'pending',
                notes: chkNotes || undefined,
              });
              if (!res.ok && res.error) {
                pushToast('error', res.error);
                return;
              }
              setChkNum('');
              setChkParty('');
              setChkAmount('');
              setChkNotes('');
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
          >
            <h2 className="text-sm font-display font-bold">إضافة شيك بنكي</h2>
            <select
              value={chkDir}
              onChange={(e) => setChkDir(e.target.value as 'in' | 'out')}
              className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              <option value="in">شيك وارد (تحصيل من عميل)</option>
              <option value="out">شيك صادر (دفع لمورد)</option>
            </select>
            <input
              type="text"
              required
              value={chkNum}
              onChange={(e) => setChkNum(e.target.value)}
              placeholder="رقم الشيك *"
              className="w-full h-9 px-3 font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <input
              type="text"
              required
              value={chkBank}
              onChange={(e) => setChkBank(e.target.value)}
              placeholder="اسم البنك *"
              className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <input
              type="text"
              required
              value={chkParty}
              onChange={(e) => setChkParty(e.target.value)}
              placeholder="اسم العميل أو المورد *"
              className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">تاريخ التحرير</label>
                <input
                  type="date"
                  value={chkIssue}
                  onChange={(e) => setChkIssue(e.target.value)}
                  className="w-full h-9 px-2 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-0.5">تاريخ الاستحقاق</label>
                <input
                  type="date"
                  value={chkDue}
                  onChange={(e) => setChkDue(e.target.value)}
                  className="w-full h-9 px-2 num bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
            </div>
            <input
              type="number"
              required
              min="0"
              step="any"
              value={chkAmount}
              onChange={(e) => setChkAmount(e.target.value)}
              placeholder={`المبلغ (${symbol}) *`}
              className="w-full h-9 px-3 num text-left bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <input
              type="text"
              value={chkNotes}
              onChange={(e) => setChkNotes(e.target.value)}
              placeholder="ملاحظات"
              className="w-full h-9 px-3 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <button
              type="submit"
              className="w-full h-10 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg cursor-pointer"
            >
              حفظ الشيك
            </button>
          </form>

          <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                سجل الشيكات ({scopedChecks.length})
              </span>
              <select
                aria-label="ترتيب الشيكات"
                value={chkSort}
                onChange={(e) => setChkSort(e.target.value as typeof chkSort)}
                className="h-8 px-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                <option value="due_asc">الأقرب استحقاقاً</option>
                <option value="amount_desc">المبلغ: الأعلى أولاً</option>
                <option value="status">الحالة</option>
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="text-right py-2.5 px-4 font-medium">رقم الشيك · البنك</th>
                  <th className="text-right py-2.5 px-4 font-medium">الجهة</th>
                  <th className="text-right py-2.5 px-4 font-medium">الاستحقاق</th>
                  <th className="text-left py-2.5 px-4 font-medium">المبلغ</th>
                  <th className="text-right py-2.5 px-4 font-medium">الحالة</th>
                  <th className="text-center py-2.5 px-4 font-medium">حذف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {scopedChecks.map((c) => (
                  <tr key={c.id}>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-mono font-semibold">{c.checkNumber}</div>
                      <div className="text-[11px] text-slate-500">
                        {c.bankName} · {c.direction === 'in' ? 'وارد' : 'صادر'}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium">{c.partyName}</div>
                      {c.notes && <div className="text-[11px] text-slate-400">{c.notes}</div>}
                    </td>
                    <td className="py-3 px-4 num whitespace-nowrap">{c.dueDate}</td>
                    <td className="py-3 px-4 text-left num font-semibold whitespace-nowrap">
                      {formatMoney(c.amount, symbol)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <select
                        value={c.status}
                        onChange={(e) => updateCheckStatus(c.id, e.target.value as CheckStatus)}
                        className="h-7 px-2 text-[11px] bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded"
                      >
                        <option value="pending">تحت التحصيل</option>
                        <option value="cleared">محصّل / مصروف</option>
                        <option value="bounced">مرتجع</option>
                      </select>
                    </td>
                    <td className="py-3 px-4 text-center">
                      <button
                        type="button"
                        onClick={() => deleteCheck(c.id)}
                        className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. VAT Tax Return (الإقرار الضريبي) */}
      {tab === 'vat' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-3xl space-y-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <h2 className="text-base font-display font-bold">تقرير الإقرار الضريبي (ضريبة القيمة المضافة)</h2>
              <p className="text-slate-500 mt-0.5">
                {state.settings.companyName} · الرقم الضريبي:{' '}
                <span className="font-mono">{state.settings.taxNumber}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 h-9 px-3 bg-brand-600 text-white font-semibold rounded-lg cursor-pointer no-print"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>طباعة الإقرار</span>
            </button>
          </div>

          <div className="flex flex-wrap items-end gap-3 no-print">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">من تاريخ</label>
              <input
                type="date"
                value={vatFrom}
                onChange={(e) => setVatFrom(e.target.value)}
                className="h-9 px-2.5 num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">إلى تاريخ</label>
              <input
                type="date"
                value={vatTo}
                onChange={(e) => setVatTo(e.target.value)}
                className="h-9 px-2.5 num bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">نسبة الضريبة (%)</label>
              <input
                type="number"
                min="0"
                max="50"
                step="0.5"
                value={vatRate}
                onChange={(e) => updateSettings({ vatRate: Math.max(0, Number(e.target.value) || 0) })}
                className="w-24 h-9 px-2.5 num text-left bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
            {[
              { label: 'إجمالي المبيعات الخاضعة للضريبة', val: vatSummary.sales },
              { label: 'مردودات المبيعات (-)', val: -vatSummary.salesRet },
              { label: 'صافي المبيعات', val: vatSummary.netSales, bold: true },
              { label: `ضريبة المبيعات المحصّلة (${vatRate}%)`, val: vatSummary.outputVat, accent: 'emerald' },
              { label: 'إجمالي المشتريات الخاضعة للضريبة', val: vatSummary.purchases },
              { label: 'مردودات المشتريات (-)', val: -vatSummary.purchasesRet },
              { label: `ضريبة المشتريات القابلة للاسترداد (${vatRate}%)`, val: vatSummary.inputVat, accent: 'amber' },
              {
                label: 'صافي الضريبة المستحقة للسداد / (الاسترداد)',
                val: vatSummary.netVatDue,
                bold: true,
                highlight: true,
              },
            ].map((row) => (
              <div
                key={row.label}
                className={`py-2.5 flex items-center justify-between ${row.bold ? 'font-bold' : ''}`}
              >
                <span>{row.label}</span>
                <span
                  className={`num ${
                    row.highlight
                      ? 'text-base text-brand-700 dark:text-emerald-400'
                      : row.accent === 'emerald'
                      ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                      : row.accent === 'amber'
                      ? 'text-amber-700 dark:text-amber-400 font-semibold'
                      : ''
                  }`}
                >
                  {formatMoney(row.val, symbol)}
                </span>
              </div>
            ))}
          </div>

          <div className="pt-3 flex items-center gap-2 text-[11px] text-slate-500">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>الأرقام محسوبة تلقائياً من واقع فواتير المبيعات والمشتريات ومردوداتها للفترة المحددة.</span>
          </div>
        </div>
      )}
    </div>
  );
}
