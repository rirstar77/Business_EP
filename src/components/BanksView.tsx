import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Building2, Plus } from 'lucide-react';
import { apiRequest, formatBDT, formatShortDate, type ErpBootstrapPayload } from '../lib/api';
import { FormModal } from './ui/FormModal';

interface BanksViewProps {
  data: ErpBootstrapPayload;
  onRefresh: () => Promise<void>;
}

interface BankPreset {
  name: string;
  branches: { name: string; routing: string }[];
}

const BANK_PRESETS: BankPreset[] = [
  {
    name: 'Dutch-Bangla Bank PLC',
    branches: [
      { name: 'Motijheel Foreign Exchange Branch', routing: '090274308' },
      { name: 'Dhanmondi Branch', routing: '090261188' },
      { name: 'Uttara Branch', routing: '090264635' },
      { name: 'Gulshan Branch', routing: '090261729' },
    ],
  },
  {
    name: 'BRAC Bank PLC',
    branches: [
      { name: 'Gulshan Main Branch', routing: '060261724' },
      { name: 'Mirpur Branch', routing: '060262987' },
      { name: 'Motijheel Branch', routing: '060274303' },
      { name: 'Banani Branch', routing: '060260434' },
    ],
  },
  {
    name: 'City Bank PLC',
    branches: [
      { name: 'Gulshan Avenue Branch', routing: '225261720' },
      { name: 'Principal Office Branch', routing: '225275355' },
      { name: 'Dhanmondi Branch', routing: '225261189' },
      { name: 'Uttara Branch', routing: '225264636' },
    ],
  },
  {
    name: 'Islami Bank Bangladesh PLC',
    branches: [
      { name: 'Local Office Motijheel', routing: '125273884' },
      { name: 'Mirpur-1 Branch', routing: '125262988' },
      { name: 'Uttara Model Town Branch', routing: '125264631' },
      { name: 'Chawk Bazar Branch', routing: '125271451' },
    ],
  },
  {
    name: 'Mutual Trust Bank PLC (MTB)',
    branches: [
      { name: 'Corporate Head Office Branch', routing: '145261729' },
      { name: 'Banani Branch', routing: '145260438' },
      { name: 'Dhanmondi Branch', routing: '145261183' },
    ],
  },
  {
    name: 'Eastern Bank PLC (EBL)',
    branches: [
      { name: 'Principal Branch Motijheel', routing: '095275359' },
      { name: 'Gulshan Branch', routing: '095261725' },
      { name: 'Uttara Branch', routing: '095264638' },
    ],
  },
  {
    name: 'Prime Bank PLC',
    branches: [
      { name: 'Motijheel Branch', routing: '170274302' },
      { name: 'Banani Branch', routing: '170260432' },
      { name: 'Mirpur-10 Branch', routing: '170262983' },
    ],
  },
  {
    name: 'Pubali Bank PLC',
    branches: [
      { name: 'Principal Branch', routing: '175275351' },
      { name: 'Farmgate Branch', routing: '175261529' },
    ],
  },
  {
    name: 'Sonali Bank PLC',
    branches: [
      { name: 'Local Office Motijheel', routing: '200273889' },
      { name: 'Dhaka University Branch', routing: '200271936' },
    ],
  },
  {
    name: 'United Commercial Bank PLC (UCB)',
    branches: [
      { name: 'Corporate Branch Gulshan', routing: '245261722' },
      { name: 'Dhanmondi Branch', routing: '245261181' },
    ],
  },
  {
    name: 'Standard Chartered Bangladesh',
    branches: [
      { name: 'Gulshan Main Branch', routing: '215261726' },
      { name: 'Motijheel Branch', routing: '215274309' },
    ],
  },
];

const ACCOUNT_TYPES = [
  'Current Account',
  'Savings Account',
  'Merchant / Settlement Account',
  'Agent Banking Account',
] as const;

export function BanksView({ data, onRefresh }: BanksViewProps) {
  const [showAddBank, setShowAddBank] = useState(false);
  const [selectedBankPreset, setSelectedBankPreset] = useState<string>(BANK_PRESETS[0].name);
  const [customBankName, setCustomBankName] = useState('');
  const [selectedBranchPreset, setSelectedBranchPreset] = useState<string>(
    BANK_PRESETS[0].branches[0].name
  );
  const [customBranchName, setCustomBranchName] = useState('');
  const [routingNumber, setRoutingNumber] = useState(BANK_PRESETS[0].branches[0].routing);
  const [accountType, setAccountType] = useState<string>(ACCOUNT_TYPES[0]);
  const [currency, setCurrency] = useState<'BDT' | 'USD'>('BDT');
  const [status, setStatus] = useState<'active' | 'inactive'>('active');
  const [accountTitle, setAccountTitle] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [transferFeeFlat, setTransferFeeFlat] = useState('10');

  const [txnType, setTxnType] = useState<'deposit' | 'withdrawal' | 'transfer' | 'charge'>('deposit');
  const [bankAccountId, setBankAccountId] = useState(data.bankAccounts[0]?.id || '');
  const [targetBankAccountId, setTargetBankAccountId] = useState(data.bankAccounts[1]?.id || '');
  const [amount, setAmount] = useState('');
  const [bankCharge, setBankCharge] = useState('0');
  const [note, setNote] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const activePreset = useMemo(
    () => BANK_PRESETS.find((b) => b.name === selectedBankPreset) || null,
    [selectedBankPreset]
  );

  const totalBankBalance = data.bankAccounts.reduce((s, b) => s + b.currentBalance, 0);

  function handleBankSelectChange(value: string) {
    setSelectedBankPreset(value);
    const preset = BANK_PRESETS.find((b) => b.name === value);
    if (preset && preset.branches.length > 0) {
      setSelectedBranchPreset(preset.branches[0].name);
      setRoutingNumber(preset.branches[0].routing);
    } else {
      setSelectedBranchPreset('__custom__');
      setRoutingNumber('');
    }
  }

  function handleBranchSelectChange(value: string) {
    setSelectedBranchPreset(value);
    if (value === '__custom__') {
      return;
    }
    const found = activePreset?.branches.find((br) => br.name === value);
    if (found) {
      setRoutingNumber(found.routing);
    }
  }

  function openAddBankModal() {
    setError(null);
    setSelectedBankPreset(BANK_PRESETS[0].name);
    setCustomBankName('');
    setSelectedBranchPreset(BANK_PRESETS[0].branches[0].name);
    setCustomBranchName('');
    setRoutingNumber(BANK_PRESETS[0].branches[0].routing);
    setAccountType(ACCOUNT_TYPES[0]);
    setCurrency('BDT');
    setStatus('active');
    setAccountTitle('');
    setAccountNumber('');
    setOpeningBalance('0');
    setTransferFeeFlat('10');
    setShowAddBank(true);
  }

  async function handleCreateBank(e: React.FormEvent) {
    e.preventDefault();
    const resolvedBankName =
      selectedBankPreset === '__custom__' ? customBankName.trim() : selectedBankPreset;
    const resolvedBranchName =
      selectedBranchPreset === '__custom__' ? customBranchName.trim() : selectedBranchPreset;

    if (!resolvedBankName || !resolvedBranchName) {
      setError('Select or enter both Bank Name and Branch Name.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/erp/banks', {
        method: 'POST',
        body: {
          bankName: resolvedBankName,
          branchName: resolvedBranchName,
          accountType: `${accountType} (${currency})`,
          routingNumber: routingNumber.trim() || undefined,
          status,
          accountTitle: accountTitle.trim(),
          accountNumber: accountNumber.trim(),
          openingBalance: Number(openingBalance) || 0,
          transferFeeFlat: Number(transferFeeFlat) || 0,
        },
      });
      setShowAddBank(false);
      setNotice(`Registered ${resolvedBankName} (${accountType}) successfully.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add bank account.');
    } finally {
      setBusy(false);
    }
  }

  async function handleBankTxn(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/erp/banks/transaction', {
        method: 'POST',
        body: {
          type: txnType,
          bankAccountId,
          targetBankAccountId: txnType === 'transfer' ? targetBankAccountId : undefined,
          amount: Number(amount) || 0,
          bankCharge: Number(bankCharge) || 0,
          note,
        },
      });
      setAmount('');
      setBankCharge('0');
      setNote('');
      setNotice(`Posted bank ${txnType} with balanced double-entry journal voucher.`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bank transaction failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Bank Account Management
          </h1>
          <p className="text-xs text-slate-600">
            Register tenant bank accounts with bank/branch routing dropdowns, track deposits, withdrawals, transfers, and GL reconciliation.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddBankModal}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Register New Bank Account
        </button>
      </div>

      {notice && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-900">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Dropdown-Driven Register New Bank Account Modal */}
      <FormModal
        open={showAddBank}
        onClose={() => setShowAddBank(false)}
        title="Register New Bank Account"
        subtitle="Select your bank, branch routing, account type, currency, and opening balance."
        size="lg"
        onSubmit={handleCreateBank}
        submitLabel="Save Bank Account"
        submitting={busy}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
          <div>
            <label htmlFor="bnk-preset" className="block font-semibold text-slate-700 mb-1">
              Bank Name <span className="text-red-500">*</span>
            </label>
            <select
              id="bnk-preset"
              value={selectedBankPreset}
              onChange={(e) => handleBankSelectChange(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium text-slate-800"
            >
              {BANK_PRESETS.map((b) => (
                <option key={b.name} value={b.name}>
                  {b.name}
                </option>
              ))}
              <option value="__custom__">Other / Custom Bank...</option>
            </select>
            {selectedBankPreset === '__custom__' && (
              <input
                type="text"
                required
                value={customBankName}
                onChange={(e) => setCustomBankName(e.target.value)}
                placeholder="Enter custom bank name"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            )}
          </div>

          <div>
            <label htmlFor="bnk-type" className="block font-semibold text-slate-700 mb-1">
              Account Type <span className="text-red-500">*</span>
            </label>
            <select
              id="bnk-type"
              value={accountType}
              onChange={(e) => setAccountType(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium text-slate-800"
            >
              {ACCOUNT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="bnk-branch-sel" className="block font-semibold text-slate-700 mb-1">
              Branch Name <span className="text-red-500">*</span>
            </label>
            <select
              id="bnk-branch-sel"
              value={selectedBranchPreset}
              onChange={(e) => handleBranchSelectChange(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium text-slate-800"
            >
              {(activePreset?.branches || []).map((br) => (
                <option key={br.name} value={br.name}>
                  {br.name} ({br.routing})
                </option>
              ))}
              <option value="__custom__">Custom Branch...</option>
            </select>
            {selectedBranchPreset === '__custom__' && (
              <input
                type="text"
                required
                value={customBranchName}
                onChange={(e) => setCustomBranchName(e.target.value)}
                placeholder="e.g., Banani Bazar Branch"
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            )}
          </div>

          <div>
            <label htmlFor="bnk-routing" className="block font-semibold text-slate-700 mb-1">
              Routing Number
            </label>
            <input
              id="bnk-routing"
              type="text"
              value={routingNumber}
              onChange={(e) => setRoutingNumber(e.target.value)}
              placeholder="9-digit Bangladesh Bank routing no."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
            />
          </div>

          <div>
            <label htmlFor="bnk-title" className="block font-semibold text-slate-700 mb-1">
              Account Title <span className="text-red-500">*</span>
            </label>
            <input
              id="bnk-title"
              type="text"
              required
              value={accountTitle}
              onChange={(e) => setAccountTitle(e.target.value)}
              placeholder="e.g., Dhaka Telecom Operating A/C"
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />
          </div>

          <div>
            <label htmlFor="bnk-no" className="block font-semibold text-slate-700 mb-1">
              Account Number <span className="text-red-500">*</span>
            </label>
            <input
              id="bnk-no"
              type="text"
              required
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              placeholder="e.g., 105.110.0048291"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="bnk-curr" className="block font-semibold text-slate-700 mb-1">
                Currency
              </label>
              <select
                id="bnk-curr"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as 'BDT' | 'USD')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                <option value="BDT">BDT (৳)</option>
                <option value="USD">USD ($)</option>
              </select>
            </div>
            <div>
              <label htmlFor="bnk-status" className="block font-semibold text-slate-700 mb-1">
                Status
              </label>
              <select
                id="bnk-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as 'active' | 'inactive')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="bnk-open" className="block font-semibold text-slate-700 mb-1">
                Opening Balance
              </label>
              <input
                id="bnk-open"
                type="number"
                min="0"
                step="0.01"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label htmlFor="bnk-fee" className="block font-semibold text-slate-700 mb-1">
                Transfer Fee (৳)
              </label>
              <input
                id="bnk-fee"
                type="number"
                min="0"
                step="0.01"
                value={transferFeeFlat}
                onChange={(e) => setTransferFeeFlat(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </div>
          </div>
        </div>
      </FormModal>

      {/* Bank Accounts Grid + Total */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
              <Building2 className="h-4 w-4 text-teal-700" />
              Registered Bank Accounts ({data.bankAccounts.length})
            </h2>
            <span className="font-mono text-xs font-bold text-teal-800 tabular-nums">
              Total: {formatBDT(totalBankBalance)}
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {data.bankAccounts.map((bk) => (
              <div key={bk.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">{bk.bankName}</span>
                    {bk.accountType && (
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                        {bk.accountType}
                      </span>
                    )}
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                        bk.status === 'active'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {bk.status}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {bk.accountTitle} · {bk.branchName} · <span className="font-mono">{bk.accountNumber}</span>
                    {bk.routingNumber && (
                      <span className="ml-1.5 font-mono text-[11px] text-slate-400">
                        (Routing: {bk.routingNumber})
                      </span>
                    )}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                    {formatBDT(bk.currentBalance)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Transfer fee {formatBDT(bk.transferFeeFlat)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Post Bank Transaction Form */}
        <form
          onSubmit={handleBankTxn}
          className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 space-y-3.5 text-xs"
        >
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="h-4 w-4 text-teal-700" />
            <h2 className="font-display text-sm font-bold text-slate-900">Post Bank Operation</h2>
          </div>

          <div className="grid grid-cols-4 gap-1 rounded-lg bg-slate-100 p-1">
            {(['deposit', 'withdrawal', 'transfer', 'charge'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTxnType(t)}
                className={`rounded-md py-1.5 text-xs font-semibold capitalize cursor-pointer ${
                  txnType === t ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div>
            <label htmlFor="btxn-src" className="block font-medium text-slate-700">
              {txnType === 'transfer' ? 'Source Bank Account' : 'Bank Account'}
            </label>
            <select
              id="btxn-src"
              value={bankAccountId}
              onChange={(e) => setBankAccountId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
            >
              {data.bankAccounts.map((bk) => (
                <option key={bk.id} value={bk.id}>
                  {bk.bankName} ({formatBDT(bk.currentBalance)})
                </option>
              ))}
            </select>
          </div>

          {txnType === 'transfer' && (
            <div>
              <label htmlFor="btxn-dst" className="block font-medium text-slate-700">
                Destination Bank Account
              </label>
              <select
                id="btxn-dst"
                value={targetBankAccountId}
                onChange={(e) => setTargetBankAccountId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              >
                {data.bankAccounts.map((bk) => (
                  <option key={bk.id} value={bk.id}>
                    {bk.bankName} ({bk.accountNumber})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="btxn-amt" className="block font-medium text-slate-700">
                Amount (BDT)
              </label>
              <input
                id="btxn-amt"
                type="number"
                min="1"
                step="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label htmlFor="btxn-chg" className="block font-medium text-slate-700">
                Bank Charge (BDT)
              </label>
              <input
                id="btxn-chg"
                type="number"
                min="0"
                step="0.01"
                value={bankCharge}
                onChange={(e) => setBankCharge(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </div>
          </div>

          <div>
            <label htmlFor="btxn-note" className="block font-medium text-slate-700">
              Narration / Slip Reference
            </label>
            <input
              id="btxn-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g., Cash deposit slip #441"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-slate-900 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
          >
            Post {txnType.charAt(0).toUpperCase() + txnType.slice(1)} &amp; Journal Entry
          </button>
        </form>
      </div>

      {/* Statement / Ledger Reconciliation */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="font-display text-sm font-bold text-slate-900">
            Bank Statement &amp; Reconciliation Ledger
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <th className="px-5 py-2.5 font-medium">Date / Ref</th>
                <th className="px-4 py-2.5 font-medium">Bank Account</th>
                <th className="px-4 py-2.5 font-medium">Operation</th>
                <th className="px-4 py-2.5 font-medium">Note</th>
                <th className="px-4 py-2.5 font-medium text-right">Amount</th>
                <th className="px-5 py-2.5 font-medium text-right">Charge</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.bankTransactions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-400">
                    No bank movements posted yet. Use the form above to record a deposit, withdrawal, transfer, or bank charge.
                  </td>
                </tr>
              ) : (
                data.bankTransactions.map((tx) => {
                  const bk = data.bankAccounts.find((b) => b.id === tx.bankAccountId);
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50">
                      <td className="px-5 py-2.5 font-mono text-slate-700">
                        {formatShortDate(tx.createdAt)} · {tx.referenceNo}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        {bk?.bankName || 'Bank'}
                      </td>
                      <td className="px-4 py-2.5 capitalize text-slate-700">
                        {tx.type.replace('_', ' ')}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{tx.note}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                        {formatBDT(tx.amount)}
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono text-amber-800 tabular-nums">
                        {formatBDT(tx.bankCharge)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
