'use client';
import React, { useState, useRef, useMemo, useEffect } from 'react';
import {
    Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Save, X, Pencil, Trash2, Printer, Share2, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useData } from '@/context/DataContext';
import { useToast } from '@/hooks/use-toast';
import { useAlertDialog } from '@/context/AlertDialogProvider';
import { Textarea } from '@/components/ui/textarea';
import { Separator } from '@/components/ui/separator';
import { Calendar } from '@/components/ui/calendar';
import { Calendar as CalendarIcon } from 'lucide-react';
import { format, isSameDay, startOfDay, endOfDay, startOfWeek, endOfWeek } from 'date-fns';
import {
    Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';
import { Payment } from '@/lib/data';
import ReactSelect from 'react-select';
import { useLoading } from '@/context/LoadingContext';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

// Indian number format helper
const formatINR = (n: number) =>
    n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function ReceivedPage() {
    const {
        customers, customerBalances, payments,
        addPayment, updatePayment, softDeletePayment,
        getCustomerLedger, currentUser, liveBillSummaries,
    } = useData();
    const { toast } = useToast();
    const showAlertDialog = useAlertDialog();
    const { setLoading } = useLoading();

    const [recordSelectedCustomerId, setRecordSelectedCustomerId] = useState('');
    const [amount, setAmount] = useState('');
    const [notes, setNotes] = useState('');
    const [paymentMode, setPaymentMode] = useState<string>('Cash');
    const [recordDate, setRecordDate] = useState<Date | undefined>(new Date());
    const [recordDateOpen, setRecordDateOpen] = useState(false);
    /** Paid Date: the date the payment is recorded on (default today). recordDate above
     *  is only the "balance up to" date used to work out the balance. */
    const [paidDate, setPaidDate] = useState<Date | undefined>(new Date());
    const [paidDateOpen, setPaidDateOpen] = useState(false);
    /** Description is filled in automatically until the user types their own. */
    const [notesEdited, setNotesEdited] = useState(false);
    // Extra payments (+ button): each has its own amount and mode, recorded as its own payment.
    const [extraPays, setExtraPays] = useState<{ key: number; amount: string; mode: string }[]>([]);
    const extraPayKey = useRef(0);

    // ── Edit modal ───────────────────────────────────────────────────────────
    const [editModalOpen, setEditModalOpen] = useState(false);
    const [editingTx, setEditingTx] = useState<Payment | null>(null);
    const [editAmount, setEditAmount] = useState('');
    const [editNotes, setEditNotes] = useState('');
    const [editPaymentMode, setEditPaymentMode] = useState<string>('Cash');
    const [editRecordDate, setEditRecordDate] = useState<Date | undefined>(new Date());
    const [editDateOpen, setEditDateOpen] = useState(false);
    const [isSaving, setIsSaving] = useState(false);

    // ── History filters ──────────────────────────────────────────────────────
    const [historyFilterCustomerId, setHistoryFilterCustomerId] = useState('');
    const [historyFilterFromDate, setHistoryFilterFromDate] = useState<Date | undefined>();
    const [historyFilterToDate, setHistoryFilterToDate] = useState<Date | undefined>();
    const [historyFromDateOpen, setHistoryFromDateOpen] = useState(false);
    const [historyToDateOpen, setHistoryToDateOpen] = useState(false);

    const isManager = currentUser?.role === 'MANAGER';

    // ── Shared ReactSelect config ────────────────────────────────────────────
    const filterOption = (option: any, input: string) => {
        if (!input) return true;
        const isNumeric = /^\d+$/.test(input);
        if (isNumeric) return option.value === input || option.value === String(parseInt(input, 10));
        return option.label.toLowerCase().startsWith(input.toLowerCase());
    };

    const rsStyles = {
        container: (b: any) => ({ ...b, width: '100%' }),
        control: (b: any, s: any) => ({ ...b, backgroundColor: 'hsl(var(--background))', borderColor: s.isFocused ? 'hsl(var(--ring))' : 'hsl(var(--input))', boxShadow: s.isFocused ? `0 0 0 1px hsl(var(--ring))` : 'none', '&:hover': { borderColor: 'hsl(var(--ring))' }, minHeight: '44px' }),
        menu: (b: any) => ({ ...b, backgroundColor: 'hsl(var(--card))', zIndex: 50 }),
        option: (b: any, s: any) => ({ ...b, backgroundColor: s.isSelected ? 'hsl(var(--accent))' : s.isFocused ? 'hsl(var(--muted))' : 'transparent', color: s.isSelected ? 'hsl(var(--accent-foreground))' : 'hsl(var(--foreground))', '&:active': { backgroundColor: 'hsl(var(--accent))' } }),
        singleValue: (b: any) => ({ ...b, color: 'hsl(var(--foreground))' }),
        input: (b: any) => ({ ...b, color: 'hsl(var(--foreground))' }),
        placeholder: (b: any) => ({ ...b, color: 'hsl(var(--muted-foreground))' }),
    };

    const custOptions = customers.map(c => ({ value: c.id, label: `${c.name_en} (${c.name_ta})` }));

    // ── Handlers ─────────────────────────────────────────────────────────────
    const recordSelectedCustomer = customers.find(c => c.id === recordSelectedCustomerId);
    const enteredTotal = (parseFloat(amount) || 0) + extraPays.reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);

    /**
     * Customer balance at the END of the given day (as in the C# Receipt Form:
     * pick an old date and the balance is the one on that date). Uses the ledger
     * already in memory, no extra reads. excludePaymentId leaves one payment out
     * (used when editing that payment).
     */
    const balanceAsOn = (customerId: string, day: Date, excludePaymentId?: string): number => {
        try {
            const { transactions, openingBalance } = getCustomerLedger(customerId, { from: day, to: day });
            let bal = transactions.length ? transactions[transactions.length - 1].balance : openingBalance;
            const own = excludePaymentId ? transactions.find((t) => t.paymentId === excludePaymentId) : undefined;
            if (own) bal += own.receivedAmount || 0;
            return Number(bal.toFixed(2));
        } catch {
            return customerBalances[customerId] || 0;
        }
    };
    /** Date of the customer's last bill on or before `day` (for "Last Bill Date" on the receipt). */
    const lastBillDateOn = (customerId: string, day: Date): string | undefined => {
        const end = new Date(day); end.setHours(23, 59, 59, 999);
        let best = 0;
        for (const b of liveBillSummaries || []) {
            if (b.customerId !== customerId || !(b.amount > 0) || !b.date) continue;
            const t = ((b.date as any)?.toDate ? (b.date as any).toDate() : new Date(b.date as any)).getTime();
            if (t <= end.getTime() && t > best) best = t;
        }
        return best ? new Date(best).toISOString() : undefined;
    };
    const recordDay = recordDate || new Date();
    const balanceOnDate = recordSelectedCustomerId ? balanceAsOn(recordSelectedCustomerId, recordDay) : 0;
    const closingBalance = balanceOnDate - enteredTotal;
    const isToday = isSameDay(recordDay, new Date());

    // Automatic description: "Bill amount received up to <balance date>". Left empty
    // (for the user to type) while both Balance Up To and Paid Date are today.
    const bothDatesToday = isToday && isSameDay(paidDate || new Date(), new Date());
    const autoNotes = bothDatesToday ? '' : `Bill amount received up to ${format(recordDay, 'dd-MM-yyyy')}`;
    useEffect(() => {
        if (!notesEdited) setNotes(recordSelectedCustomerId ? autoNotes : '');
    }, [autoNotes, notesEdited, recordSelectedCustomerId]);

    /** All payments in the form (first row + rows added with +). Blank extra rows are skipped; null = invalid. */
    const collectPayments = (): { amount: number; mode: string }[] | null => {
        const first = parseFloat(amount);
        if (!recordSelectedCustomerId || !first || isNaN(first)) return null;
        const list = [{ amount: first, mode: paymentMode }];
        for (const e of extraPays) {
            if (e.amount.trim() === '') continue;
            const v = parseFloat(e.amount);
            if (isNaN(v) || v <= 0) return null;
            list.push({ amount: v, mode: e.mode });
        }
        return list;
    };
    const resetRecordForm = () => {
        setRecordSelectedCustomerId(''); setAmount(''); setNotes(''); setNotesEdited(false); setPaymentMode('Cash'); setRecordDate(new Date()); setPaidDate(new Date()); setExtraPays([]);
    };

    const handleSubmitPayment = async () => {
        const list = collectPayments();
        if (!list) {
            toast({ variant: 'destructive', title: 'Invalid Payment', description: 'Please select a customer and enter valid amounts.' });
            return;
        }
        const paymentAmount = list.reduce((s, p) => s + p.amount, 0);

        setIsSaving(true);
        setLoading(true, 'Recording Payment...');

        try {
            // Each payment keeps its Balance / Closing Balance as on its date (like the C# transactions table).
            let running = balanceOnDate;
            for (const p of list) {
                const prevBalance = running;
                running = Number((running - p.amount).toFixed(2));
                await addPayment({ customerId: recordSelectedCustomerId, amount: p.amount, notes, paymentMode: p.mode, date: paidDate || new Date(), prevBalance, closingBalance: running });
            }
            toast({ title: 'Payment Recorded', description: `₹${formatINR(paymentAmount)} from ${recordSelectedCustomer?.name_en}${list.length > 1 ? ` (${list.length} payments)` : ''}.` });
            resetRecordForm();
        } catch (error) {
            toast({ variant: 'destructive', title: 'Error', description: 'Failed to record payment.' });
        } finally {
            setIsSaving(false);
            setLoading(false);
        }
    };

    const handleRecordAndPrint = async (share = false) => {
        const list = collectPayments();
        if (!list) {
            toast({ variant: 'destructive', title: 'Invalid Payment', description: 'Please select a customer and enter valid amounts.' });
            return;
        }
        const paymentAmount = list.reduce((s, p) => s + p.amount, 0);

        setIsSaving(true);
        setLoading(true, 'Recording & Preparing Print...');

        try {
            // Each payment keeps its Balance / Closing Balance as on its date (like the C# transactions table).
            let running = balanceOnDate;
            for (const p of list) {
                const prevBalance = running;
                running = Number((running - p.amount).toFixed(2));
                await addPayment({ customerId: recordSelectedCustomerId, amount: p.amount, notes, paymentMode: p.mode, date: paidDate || new Date(), prevBalance, closingBalance: running });
            }

            const printData = {
                customer: recordSelectedCustomer,
                receivedDate: (paidDate || new Date()).toISOString(),
                receivedCash: paymentAmount,
                paymentMode: list[0].mode,
                // One line per payment (amount + mode) on the receipt and the shared PDF.
                entries: list.map(p => ({ amount: p.amount, mode: p.mode })),
                prevBalance: balanceOnDate,
                finalBalance: balanceOnDate - paymentAmount,
                lastBillDate: lastBillDateOn(recordSelectedCustomerId, recordDay),
            };

            sessionStorage.setItem('paymentReceiptData', JSON.stringify(printData));
            window.open(`/print/payment-receipt?paper=thermal${share ? '&share=pdf' : ''}`, '_blank');

            toast({ title: 'Payment Recorded', description: `₹${formatINR(paymentAmount)} from ${recordSelectedCustomer?.name_en}${list.length > 1 ? ` (${list.length} payments)` : ''}.` });
            resetRecordForm();
        } catch (error) {
            toast({ variant: 'destructive', title: 'Error', description: 'Failed to record payment.' });
        } finally {
            setIsSaving(false);
            setLoading(false);
        }
    };

    /**
     * Receipt (print or share) for an already recorded payment. Balances are the
     * ones at the time of that payment, taken from the customer ledger's running
     * balance (no extra reads); falls back to the current balance if not found.
     */
    const openReceiptForPayment = (p: Payment, share: boolean) => {
        const pDate = p.date?.toDate ? p.date.toDate() : new Date(p.date);
        let finalBalance = customerBalances[p.customerId] || 0;
        let fromLedger = false;
        try {
            const { transactions } = getCustomerLedger(p.customerId, { from: new Date(2000, 0, 1), to: pDate });
            const tx = transactions.find((t) => t.paymentId === p.id);
            if (tx) { finalBalance = tx.balance; fromLedger = true; }
        } catch (e) {
            console.warn('Receipt: ledger lookup failed, using current balance', e);
        }
        // Ledger value found above is current; the saved balances are only a fallback.
        const saved = !fromLedger && typeof p.closingBalance === 'number';
        const printData = {
            customer: customers.find((c) => c.id === p.customerId),
            receivedDate: (isNaN(pDate.getTime()) ? new Date() : pDate).toISOString(),
            receivedCash: p.amount,
            paymentMode: p.paymentMode || 'Cash',
            prevBalance: saved ? (p.prevBalance ?? p.closingBalance! + p.amount) : finalBalance + p.amount,
            finalBalance: saved ? p.closingBalance! : finalBalance,
            lastBillDate: lastBillDateOn(p.customerId, isNaN(pDate.getTime()) ? new Date() : pDate),
        };
        sessionStorage.setItem('paymentReceiptData', JSON.stringify(printData));
        window.open(`/print/payment-receipt?paper=thermal${share ? '&share=pdf' : ''}`, '_blank');
    };

    const handleEditClick = (p: Payment) => {
        setLoading(true, 'Loading Payment...');
        setTimeout(() => {
            setEditingTx(p);
            setEditAmount(String(p.amount ?? ''));
            setEditNotes(p.notes || '');
            let modeToSet: string = p.paymentMode || 'Cash';
            if (modeToSet === 'Bank' || modeToSet === 'ACC') modeToSet = 'Bank Transfer';
            if (modeToSet === 'Bill Payment') modeToSet = 'Cash';
            setEditPaymentMode(modeToSet);
            const pDate = p.date?.toDate ? p.date.toDate() : new Date(p.date);
            setEditRecordDate(pDate);
            setEditModalOpen(true);
            setLoading(false);
        }, 300);
    };

    const handleEditSave = async () => {
        if (!editingTx?.id) return;
        const newAmt = parseFloat(editAmount);
        if (isNaN(newAmt) || newAmt <= 0) {
            toast({ variant: 'destructive', title: 'Invalid Amount', description: 'Amount must be greater than 0.' });
            return;
        }
        setIsSaving(true);
        try {
            const editDay = editRecordDate || new Date();
            const prevBalance = balanceAsOn(editingTx.customerId, editDay, editingTx.id);
            await updatePayment(editingTx.id, { amount: newAmt, notes: editNotes, paymentMode: editPaymentMode, date: editRecordDate, prevBalance, closingBalance: Number((prevBalance - newAmt).toFixed(2)) });
            toast({ title: 'Payment Updated' });
            setEditModalOpen(false);
        } catch {
            toast({ variant: 'destructive', title: 'Error', description: 'Failed to update payment.' });
        } finally {
            setIsSaving(false);
        }
    };

    // Delete
    // Balances (customer balance, ledger, history Balance / Closing columns) are all
    // worked out from the non-deleted payments, so they update by themselves.
    // Payments saved from a bill are deleted from that bill in Main Billing instead,
    // so the bill's Paid amount stays in step.
    const handleDeleteClick = (p: Payment) => {
        if (p.linkedBillId) {
            toast({ variant: 'destructive', title: 'Bill payment', description: `This payment was entered on bill ${p.linkedBillId}. Remove it from that bill in Main Billing.` });
            return;
        }
        const name = customers.find(c => c.id === p.customerId)?.name_en || p.customerId;
        showAlertDialog({
            title: 'Delete Payment Entry',
            description: `Delete ₹${formatINR(p.amount)} (${p.paymentMode || 'Cash'}) received from ${name}? The balance will be recalculated.`,
            onConfirm: async () => {
                try {
                    await softDeletePayment(p.id);
                    toast({ title: 'Payment Deleted', description: 'Entry removed and balances updated.' });
                } catch {
                    toast({ variant: 'destructive', title: 'Error', description: 'Failed to delete payment.' });
                }
            },
        });
    };

    const handleDateKeyDown = (e: React.KeyboardEvent, d: Date | undefined, set: (d: Date) => void) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault(); e.stopPropagation();
        const cur = d ? new Date(d) : new Date();
        e.key === 'ArrowUp' ? cur.setDate(cur.getDate() + 1) : cur.setDate(cur.getDate() - 1);
        set(new Date(cur));
    };

    // History section
    const historyPayments = useMemo(() => {
        let results = (payments || []).filter(p => !p.isDeleted);

        if (historyFilterCustomerId) {
            results = results.filter(p => p.customerId === historyFilterCustomerId);
        }

        const hasFrom = !!historyFilterFromDate;
        const hasTo = !!historyFilterToDate;

        if (hasFrom && hasTo) {
            // Case 1: Both dates — inclusive range
            const rangeStart = startOfDay(historyFilterFromDate!);
            const rangeEnd = endOfDay(historyFilterToDate!);
            results = results.filter(p => {
                if (!p.date) return false;
                const pDate = p.date?.toDate ? p.date.toDate() : new Date(p.date);
                return pDate >= rangeStart && pDate <= rangeEnd;
            });
        } else if (hasFrom && !hasTo) {
            // Case 2: Only From — treat as single day
            results = results.filter(p => {
                if (!p.date) return false;
                const pDate = p.date?.toDate ? p.date.toDate() : new Date(p.date);
                return isSameDay(pDate, historyFilterFromDate!);
            });
        } else if (!hasFrom && hasTo) {
            // Case 3: Only To — treat as single day
            results = results.filter(p => {
                if (!p.date) return false;
                const pDate = p.date?.toDate ? p.date.toDate() : new Date(p.date);
                return isSameDay(pDate, historyFilterToDate!);
            });
        } else if (!historyFilterCustomerId) {
            // Case 4: No date filter — show current week (default)
            const start = startOfWeek(new Date(), { weekStartsOn: 1 });
            const end = endOfWeek(new Date(), { weekStartsOn: 1 });
            results = results.filter(p => {
                if (!p.date) return false;
                const pDate = p.date?.toDate ? p.date.toDate() : new Date(p.date);
                return pDate >= start && pDate <= end;
            });
        }

        return results.sort((a, b) => {
            const da = a.date?.toDate ? a.date.toDate().getTime() : new Date(a.date).getTime();
            const db = b.date?.toDate ? b.date.toDate().getTime() : new Date(b.date).getTime();
            return db - da;
        });
    }, [payments, historyFilterCustomerId, historyFilterFromDate, historyFilterToDate]);

    /** Balance / Closing Balance of each listed payment as on its date. Worked out
     *  from the customer's ledger (one pass per customer), so a payment entered later
     *  with an older date also corrects the payments after it. The balances saved with
     *  the payment are used only if the ledger cannot give them. */
    const rowBalances = useMemo(() => {
        const out: Record<string, { prev: number; closing: number }> = {};
        const byCustomer: Record<string, Payment[]> = {};
        for (const p of historyPayments) (byCustomer[p.customerId] ||= []).push(p);
        for (const [cid, list] of Object.entries(byCustomer)) {
            try {
                const dates = list.map(p => (p.date?.toDate ? p.date.toDate() : new Date(p.date)).getTime()).filter(t => !isNaN(t));
                if (!dates.length) continue;
                const { transactions } = getCustomerLedger(cid, { from: new Date(Math.min(...dates)), to: new Date(Math.max(...dates)) });
                for (const t of transactions) {
                    if (t.paymentId) out[t.paymentId] = { prev: t.balance + (t.receivedAmount || 0), closing: t.balance };
                }
            } catch { /* fall back to the saved balances below */ }
            for (const p of list) {
                if (!out[p.id] && typeof p.closingBalance === 'number') {
                    out[p.id] = { prev: p.prevBalance ?? p.closingBalance + p.amount, closing: p.closingBalance };
                }
            }
        }
        return out;
    }, [historyPayments, getCustomerLedger]);

    // Total for filtered results (only when a date filter is active)
    const isDateFilterActive = !!historyFilterFromDate || !!historyFilterToDate;
    const historyTotal = useMemo(
        () => historyPayments.reduce((sum, p) => sum + (p.amount || 0), 0),
        [historyPayments]
    );

    const historyFilterCustomer = customers.find(c => c.id === historyFilterCustomerId);
    const hasNoFilter = !historyFilterCustomerId && !historyFilterFromDate && !historyFilterToDate;

    // ── Render ────────────────────────────────────────────────────────────────
    return (
        <div className="flex flex-col gap-6 md:gap-8 w-full max-w-full overflow-x-hidden lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start lg:gap-5">

            {/* ── Record Payment (left 30% on desktop) ── */}
            <Card className="lg:sticky lg:top-4">
                <CardHeader className="flex flex-col sm:flex-row lg:flex-col items-start justify-between gap-4">
                    <div className="space-y-1.5">
                        <CardTitle className="font-headline text-xl md:text-2xl">Receipt Form</CardTitle>
                        <CardDescription>Balance Up To: the balance is worked out up to this date. Paid Date: the date the payment is recorded on.</CardDescription>
                    </div>
                    <div className="flex w-full sm:w-auto lg:w-full gap-3">
                    <div className="grid gap-2 flex-1 sm:w-[180px] lg:w-auto lg:min-w-0">
                        <Label>Balance Up To</Label>
                        <Popover open={recordDateOpen} onOpenChange={setRecordDateOpen} modal={true}>
                            <PopoverTrigger asChild>
                                <Button variant="outline" className={cn('w-full justify-start text-left font-normal h-11', !recordDate && 'text-muted-foreground')}
                                    onFocus={() => { if (!recordDate) setRecordDate(new Date()); }}
                                    onKeyDown={e => handleDateKeyDown(e, recordDate, setRecordDate)}
                                    onDoubleClick={e => { e.preventDefault(); e.stopPropagation(); e.currentTarget.focus(); }}
                                >
                                    <CalendarIcon className="mr-2 h-4 w-4" />
                                    {recordDate ? format(recordDate, 'dd-MM-yyyy') : <span>Pick</span>}
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0" align="end">
                                <Calendar mode="single" selected={recordDate} onSelect={(d) => { if (d) setRecordDate(d); setRecordDateOpen(false); }} initialFocus />
                            </PopoverContent>
                        </Popover>
                    </div>
                    <div className="grid gap-2 flex-1 sm:w-[180px] lg:w-auto lg:min-w-0">
                        <Label>Paid Date</Label>
                        <Popover open={paidDateOpen} onOpenChange={setPaidDateOpen} modal={true}>
                            <PopoverTrigger asChild>
                                <Button variant="outline" className={cn('w-full justify-start text-left font-normal h-11', !paidDate && 'text-muted-foreground')}
                                    onFocus={() => { if (!paidDate) setPaidDate(new Date()); }}
                                    onKeyDown={e => handleDateKeyDown(e, paidDate, setPaidDate)}
                                    onDoubleClick={e => { e.preventDefault(); e.stopPropagation(); e.currentTarget.focus(); }}
                                >
                                    <CalendarIcon className="mr-2 h-4 w-4" />
                                    {paidDate ? format(paidDate, 'dd-MM-yyyy') : <span>Pick</span>}
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0" align="end">
                                <Calendar mode="single" selected={paidDate} onSelect={(d) => { if (d) setPaidDate(d); setPaidDateOpen(false); }} initialFocus />
                            </PopoverContent>
                        </Popover>
                    </div>
                    </div>
                </CardHeader>
                <CardContent className="p-4 md:p-6">
                  {/* C# Receipt Form layout: entry fields on the left, Description on the right. */}
                  <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_17rem] md:gap-6 lg:grid-cols-1 lg:gap-4">
                   <div className="space-y-5 min-w-0">
                    <div className="grid gap-2">
                        <Label>Customer</Label>
                        <ReactSelect instanceId="record-customer-select" placeholder="Search by name or id..." isClearable
                            options={custOptions}
                            value={recordSelectedCustomer ? { value: recordSelectedCustomer.id, label: `${recordSelectedCustomer.name_en} (${recordSelectedCustomer.name_ta})` } : null}
                            onChange={o => setRecordSelectedCustomerId(o ? o.value : '')}
                            styles={rsStyles} filterOption={filterOption} isDisabled={isManager} />
                    </div>
                    <div className="grid gap-2">
                        <Label>Balance <span className="text-muted-foreground font-normal">(up to {isToday ? 'today' : format(recordDay, 'dd-MM-yyyy')})</span></Label>
                        <div className="h-11 rounded-md border bg-muted px-3 flex items-center justify-end font-mono font-bold text-lg">
                            {recordSelectedCustomerId ? `₹${formatINR(balanceOnDate)}` : '-'}
                        </div>
                    </div>
                    {/* Payments: amount + mode per row; + adds another payment (e.g. part Cash, part UPI). */}
                    <div className="grid gap-2">
                        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,11rem)_2.75rem] lg:grid-cols-[minmax(0,1fr)_minmax(0,7.5rem)_2.75rem] gap-2">
                            <Label htmlFor="amount">Cash Received (₹)</Label>
                            <Label htmlFor="payment-mode">Mode of Payment</Label>
                            <span />
                        </div>
                        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,11rem)_2.75rem] lg:grid-cols-[minmax(0,1fr)_minmax(0,7.5rem)_2.75rem] gap-2">
                            <Input id="amount" type="number" placeholder="0.00" value={amount} onChange={e => setAmount(e.target.value)} disabled={!recordSelectedCustomerId || isManager} className="w-full h-11 text-base" />
                            <Select value={paymentMode} onValueChange={(v: any) => setPaymentMode(v)} disabled={!recordSelectedCustomerId || isManager}>
                                <SelectTrigger id="payment-mode" className="h-11 text-base"><SelectValue placeholder="Select Mode" /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="Cash">Cash</SelectItem>
                                    <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                                    <SelectItem value="UPI">UPI</SelectItem>
                                    <SelectItem value="LESS">LESS</SelectItem>
                                </SelectContent>
                            </Select>
                            <Button type="button" variant="outline" size="icon" className="h-11 w-11" title="Add another payment" aria-label="Add another payment"
                                disabled={!recordSelectedCustomerId || isManager}
                                onClick={() => setExtraPays(prev => [...prev, { key: ++extraPayKey.current, amount: '', mode: 'Cash' }])}>
                                <Plus className="h-5 w-5" />
                            </Button>
                        </div>
                        {extraPays.map((e, idx) => (
                            <div key={e.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,11rem)_2.75rem] lg:grid-cols-[minmax(0,1fr)_minmax(0,7.5rem)_2.75rem] gap-2">
                                <Input type="number" placeholder="0.00" value={e.amount} aria-label={`Payment ${idx + 2} amount`} autoFocus
                                    onChange={ev => setExtraPays(prev => prev.map(x => x.key === e.key ? { ...x, amount: ev.target.value } : x))}
                                    disabled={isManager} className="w-full h-11 text-base" />
                                <Select value={e.mode} onValueChange={(v: any) => setExtraPays(prev => prev.map(x => x.key === e.key ? { ...x, mode: v } : x))} disabled={isManager}>
                                    <SelectTrigger className="h-11 text-base" aria-label={`Payment ${idx + 2} mode`}><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="Cash">Cash</SelectItem>
                                        <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                                        <SelectItem value="UPI">UPI</SelectItem>
                                        <SelectItem value="LESS">LESS</SelectItem>
                                    </SelectContent>
                                </Select>
                                <Button type="button" variant="ghost" size="icon" className="h-11 w-11 text-red-500" title="Remove this payment" aria-label="Remove this payment"
                                    onClick={() => setExtraPays(prev => prev.filter(x => x.key !== e.key))}>
                                    <X className="h-5 w-5" />
                                </Button>
                            </div>
                        ))}
                        {extraPays.length > 0 && (
                            <p className="text-right font-semibold pr-14">Total: ₹{formatINR(enteredTotal)}</p>
                        )}
                    </div>
                    <div className="grid gap-2">
                        <Label>Closing Balance</Label>
                        <div className="h-11 rounded-md border bg-muted px-3 flex items-center justify-end font-mono font-bold text-lg text-primary">
                            {recordSelectedCustomerId ? `₹${formatINR(closingBalance)}` : '-'}
                        </div>
                    </div>
                   </div>
                   <div className="grid gap-2 content-start">
                        <Label htmlFor="notes">Description</Label>
                        <Textarea id="notes" placeholder="e.g., Cash payment" value={notes} onChange={e => { setNotes(e.target.value); setNotesEdited(true); }} disabled={!recordSelectedCustomerId || isManager} rows={1} className="w-full text-base min-h-[2.75rem] max-h-40 resize-none [field-sizing:content]" />
                   </div>
                  </div>
                </CardContent>
                <CardFooter className="p-4 md:p-6 pt-0">
                    <div className="flex w-full flex-wrap sm:flex-nowrap gap-3 lg:grid lg:grid-cols-2 lg:[&>button]:w-full lg:[&>button]:min-w-0 lg:[&>button]:px-2 lg:[&>button]:text-sm">
                        <Button size="lg" variant="outline" onClick={resetRecordForm} disabled={isSaving} className="h-12 text-base sm:w-28">
                            <X className="mr-2 h-4 w-4" /> Clear
                        </Button>
                        <Button size="lg" onClick={handleSubmitPayment} disabled={!recordSelectedCustomerId || !amount || isManager || isSaving} className="flex-1 h-12 text-base">
                            <Save className="mr-2 h-4 w-4" /> Record Payment
                        </Button>
                        <Button size="lg" variant="secondary" onClick={() => handleRecordAndPrint(false)} disabled={!recordSelectedCustomerId || !amount || isManager || isSaving} className="flex-1 h-12 text-base">
                            <Printer className="mr-2 h-4 w-4" /> Record & Print
                        </Button>
                        <Button size="lg" variant="outline" onClick={() => handleRecordAndPrint(true)} disabled={!recordSelectedCustomerId || !amount || isManager || isSaving} className="flex-1 h-12 text-base border-green-500 text-green-700 hover:bg-green-50 dark:text-green-400 dark:hover:bg-green-950">
                            <Share2 className="mr-2 h-4 w-4" /> Record & Share
                        </Button>
                    </div>
                </CardFooter>
            </Card>

            <Separator className="lg:hidden" />

            {/* ── Payment History ── */}
            <Card>
                <CardHeader>
                    <CardTitle className="font-headline text-2xl">Payment History</CardTitle>
                    <CardDescription>Browse all received entries.</CardDescription>
                    {hasNoFilter && (
                        <p className="text-xs text-muted-foreground mt-1">
                            Showing current week's payments (Mon–Sun)
                        </p>
                    )}
                </CardHeader>
                <CardContent>
                    <div className="mb-6 flex flex-col gap-4">
                        {/* Row 1: Customer filter */}
                        <div className="grid gap-2">
                            <Label>Customer</Label>
                            <ReactSelect instanceId="history-filter-customer"
                                options={custOptions}
                                value={historyFilterCustomer ? { value: historyFilterCustomer.id, label: `${historyFilterCustomer.name_en} (${historyFilterCustomer.name_ta})` } : null}
                                onChange={o => setHistoryFilterCustomerId(o ? o.value : '')}
                                isClearable placeholder="Filter by customer..." styles={rsStyles} filterOption={filterOption} />
                        </div>
                        {/* Row 2: From / To date pickers + Clear */}
                        <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
                            {/* From Date */}
                            <div className="grid flex-1 gap-2">
                                <Label htmlFor="hist-from-date">From Date</Label>
                                <Popover open={historyFromDateOpen} onOpenChange={setHistoryFromDateOpen}>
                                    <PopoverTrigger asChild>
                                        <Button
                                            id="hist-from-date"
                                            variant="outline"
                                            className={cn('w-full justify-start text-left font-normal select-none h-11', !historyFilterFromDate && 'text-muted-foreground')}
                                            onFocus={() => { if (!historyFilterFromDate) setHistoryFilterFromDate(new Date()); }}
                                            onKeyDown={e => handleDateKeyDown(e, historyFilterFromDate, setHistoryFilterFromDate)}
                                            onDoubleClick={e => { e.preventDefault(); e.stopPropagation(); e.currentTarget.focus(); }}
                                        >
                                            <CalendarIcon className="mr-2 h-4 w-4" />
                                            {historyFilterFromDate ? format(historyFilterFromDate, 'dd-MM-yyyy') : <span>Pick a date</span>}
                                        </Button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-auto p-0" align="start">
                                        <Calendar mode="single" selected={historyFilterFromDate}
                                            onSelect={d => { setHistoryFilterFromDate(d); setHistoryFromDateOpen(false); }}
                                            initialFocus />
                                    </PopoverContent>
                                </Popover>
                            </div>
                            {/* To Date */}
                            <div className="grid flex-1 gap-2">
                                <Label htmlFor="hist-to-date">To Date</Label>
                                <Popover open={historyToDateOpen} onOpenChange={setHistoryToDateOpen}>
                                    <PopoverTrigger asChild>
                                        <Button
                                            id="hist-to-date"
                                            variant="outline"
                                            className={cn('w-full justify-start text-left font-normal select-none h-11', !historyFilterToDate && 'text-muted-foreground')}
                                            onFocus={() => { if (!historyFilterToDate) setHistoryFilterToDate(new Date()); }}
                                            onKeyDown={e => handleDateKeyDown(e, historyFilterToDate, setHistoryFilterToDate)}
                                            onDoubleClick={e => { e.preventDefault(); e.stopPropagation(); e.currentTarget.focus(); }}
                                        >
                                            <CalendarIcon className="mr-2 h-4 w-4" />
                                            {historyFilterToDate ? format(historyFilterToDate, 'dd-MM-yyyy') : <span>Pick a date</span>}
                                        </Button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-auto p-0" align="start">
                                        <Calendar mode="single" selected={historyFilterToDate}
                                            onSelect={d => { setHistoryFilterToDate(d); setHistoryToDateOpen(false); }}
                                            initialFocus />
                                    </PopoverContent>
                                </Popover>
                            </div>
                            {/* Clear button */}
                            <Button variant="ghost" className="h-11 shrink-0" onClick={() => {
                                setHistoryFilterCustomerId('');
                                setHistoryFilterFromDate(undefined);
                                setHistoryFilterToDate(undefined);
                            }}>
                                <X className="mr-2 h-4 w-4" /> Clear
                            </Button>
                        </div>
                    </div>

                    {/* Desktop Table */}
                    <div className="payments-history-desktop overflow-x-auto rounded-md border">
                        <Table className="w-full min-w-[700px] lg:min-w-0 text-sm">
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Date</TableHead>
                                    <TableHead>Name</TableHead>
                                    <TableHead className="text-right">Balance</TableHead>
                                    <TableHead className="text-right">Cash Paid</TableHead>
                                    <TableHead>Mode</TableHead>
                                    <TableHead className="text-right">Closing Balance</TableHead>
                                    <TableHead>Description</TableHead>
                                    {!isManager && <TableHead className="w-10"><span className="sr-only">Delete</span></TableHead>}
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {historyPayments.length > 0 ? (
                                    historyPayments.map((p, i) => {
                                        const pDate = p.date?.toDate ? p.date.toDate() : new Date(p.date);
                                        const cust = customers.find(c => c.id === p.customerId);
                                        const bal = rowBalances[p.id];
                                        return (
                                            <TableRow key={i} className="cursor-pointer hover:bg-muted/50" onDoubleClick={() => handleEditClick(p)}>
                                                <TableCell className="whitespace-nowrap">{!isNaN(pDate.getTime()) ? format(pDate, 'dd-MM-yyyy') : '-'}</TableCell>
                                                <TableCell>{cust?.name_en || p.customerId}</TableCell>
                                                <TableCell className="text-right font-mono">{bal ? formatINR(bal.prev) : '-'}</TableCell>
                                                <TableCell className="text-right font-mono text-foreground font-bold text-base">₹{formatINR(p.amount)}</TableCell>
                                                <TableCell>
                                                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground">
                                                        {p.paymentMode || 'Cash'}
                                                    </span>
                                                </TableCell>
                                                <TableCell className="text-right font-mono font-bold">{bal ? formatINR(bal.closing) : '-'}</TableCell>
                                                <TableCell className="text-muted-foreground">{p.notes || '-'}</TableCell>
                                                {!isManager && (
                                                    <TableCell className="w-10 p-1 text-right">
                                                        <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive" title={p.linkedBillId ? `Entered on bill ${p.linkedBillId}` : 'Delete payment'} aria-label="Delete payment" onClick={(e) => { e.stopPropagation(); handleDeleteClick(p); }} onDoubleClick={(e) => e.stopPropagation()}>
                                                            <Trash2 className="h-4 w-4" />
                                                        </Button>
                                                    </TableCell>
                                                )}
                                            </TableRow>
                                        );
                                    })
                                ) : (
                                    <TableRow><TableCell colSpan={isManager ? 7 : 8} className="h-24 text-center">No payment entries found.</TableCell></TableRow>
                                )}
                            </TableBody>
                        </Table>
                    </div>

                    {/* Mobile Card List */}
                    <div className="payments-history-mobile space-y-3">
                        {historyPayments.length > 0 ? (
                            historyPayments.map((p, i) => {
                                const pDate = p.date?.toDate ? p.date.toDate() : new Date(p.date);
                                const cust = customers.find(c => c.id === p.customerId);
                                return (
                                    <div
                                        key={i}
                                        onDoubleClick={() => handleEditClick(p)}
                                        className="rounded-lg border p-3 shadow-sm bg-card text-card-foreground cursor-pointer active:opacity-70"
                                        style={{ minHeight: '80px', padding: '12px' }}
                                    >
                                        {/* Top Row: Customer + Date */}
                                        <div className="flex justify-between items-start">
                                            <div className="flex flex-col items-start gap-1.5">
                                                <span className="font-semibold text-sm">{cust?.name_en || p.customerId}</span>
                                                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground">{p.paymentMode || 'Cash'}</span>
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <span className="text-xs text-muted-foreground mt-0.5">
                                                    {!isNaN(pDate.getTime()) ? format(pDate, 'dd-MM-yyyy') : '-'}
                                                </span>
                                                {!isManager && (
                                                    <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:bg-destructive/10 hover:text-destructive" aria-label="Delete payment" onClick={(e) => { e.stopPropagation(); handleDeleteClick(p); }} onDoubleClick={(e) => e.stopPropagation()}>
                                                        <Trash2 className="h-4 w-4" />
                                                    </Button>
                                                )}
                                            </div>
                                        </div>
                                        {/* Notes - always visible */}
                                        <div className="mt-1 text-xs text-muted-foreground">{p.notes || '-'}</div>
                                        {/* Amount */}
                                        <div className="mt-2 flex justify-between text-sm">
                                            <span className="text-muted-foreground">Received:</span>
                                            <span className="font-mono font-bold text-base text-foreground">₹{formatINR(p.amount)}</span>
                                        </div>
                                        {rowBalances[p.id] && (
                                            <div className="mt-1 flex justify-between text-xs text-muted-foreground">
                                                <span>Balance ₹{formatINR(rowBalances[p.id].prev)}</span>
                                                <span>Closing ₹{formatINR(rowBalances[p.id].closing)}</span>
                                            </div>
                                        )}
                                    </div>
                                );
                            })
                        ) : (
                            <div className="h-24 flex items-center justify-center text-sm text-muted-foreground rounded-lg border">
                                No payment entries found.
                            </div>
                        )}
                    </div>

                    {/* ── Total Payments Received (shown only when a date filter is active) ── */}
                    {isDateFilterActive && historyPayments.length > 0 && (
                        <div className="mt-4 rounded-lg border-2 border-primary/20 bg-primary/5 px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                            <span className="font-bold text-sm text-muted-foreground tracking-wide uppercase">Total Payments Received</span>
                            <span className="font-mono font-extrabold text-xl text-primary">₹{formatINR(historyTotal)}</span>
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* ── Edit Modal ── */}
            <Dialog open={editModalOpen} onOpenChange={setEditModalOpen}>
                <DialogContent className="sm:max-w-[600px]">
                    <DialogHeader><DialogTitle>Edit Received Entry</DialogTitle></DialogHeader>
                    <div className="space-y-4 py-2">
                        <div className="grid grid-cols-2 gap-4">
                            <div className="grid gap-2">
                                <Label htmlFor="edit-amount">Amount (₹)</Label>
                                <Input id="edit-amount" type="number" value={editAmount} onChange={e => setEditAmount(e.target.value)} autoFocus onFocus={e => e.target.select()} />
                            </div>
                            <div className="grid gap-2">
                                <Label>Date</Label>
                                <Popover open={editDateOpen} onOpenChange={setEditDateOpen} modal={true}>
                                    <PopoverTrigger asChild>
                                        <Button variant="outline" className={cn('w-full justify-start text-left font-normal select-none h-10', !editRecordDate && 'text-muted-foreground')}
                                            onFocus={() => { if (!editRecordDate) setEditRecordDate(new Date()); }}
                                            onKeyDown={e => handleDateKeyDown(e, editRecordDate, setEditRecordDate)}
                                            onDoubleClick={e => { e.preventDefault(); e.stopPropagation(); e.currentTarget.focus(); }}
                                        >
                                            <CalendarIcon className="mr-2 h-4 w-4" />
                                            {editRecordDate ? format(editRecordDate, 'dd-MM-yyyy') : <span>Pick</span>}
                                        </Button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-auto p-0">
                                        <Calendar mode="single" selected={editRecordDate} onSelect={(d) => { if (d) setEditRecordDate(d); setEditDateOpen(false); }} initialFocus />
                                    </PopoverContent>
                                </Popover>
                            </div>
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="edit-payment-mode">Payment Mode</Label>
                            <Select value={editPaymentMode} onValueChange={(v: any) => setEditPaymentMode(v)}>
                                <SelectTrigger id="edit-payment-mode"><SelectValue placeholder="Select Mode" /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="Cash">Cash</SelectItem>
                                    <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                                    <SelectItem value="UPI">UPI</SelectItem>
                                    <SelectItem value="LESS">LESS</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="grid gap-2">
                            <Label htmlFor="edit-notes">Notes</Label>
                            <Textarea id="edit-notes" value={editNotes} onChange={e => setEditNotes(e.target.value)} placeholder="Optional note" />
                        </div>
                    </div>
                    <DialogFooter className="flex-wrap gap-2 sm:justify-between sm:space-x-0">
                        {/* Receipt for this saved payment (uses its saved values). */}
                        <div className="flex gap-2">
                            <Button variant="outline" onClick={() => editingTx && openReceiptForPayment(editingTx, false)} disabled={!editingTx || isSaving}>
                                <Printer className="mr-2 h-4 w-4" /> Print
                            </Button>
                            <Button variant="outline" onClick={() => editingTx && openReceiptForPayment(editingTx, true)} disabled={!editingTx || isSaving} className="border-green-500 text-green-700 hover:bg-green-50 dark:text-green-400 dark:hover:bg-green-950">
                                <Share2 className="mr-2 h-4 w-4" /> Share (PDF)
                            </Button>
                        </div>
                        <div className="flex gap-2 sm:justify-end">
                        <Button variant="ghost" onClick={() => setEditModalOpen(false)} disabled={isSaving}>Cancel</Button>
                        <Button onClick={handleEditSave} disabled={isSaving}>
                            <Save className="mr-2 h-4 w-4" />{isSaving ? 'Saving...' : 'Save Changes'}
                        </Button>
                        </div>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
