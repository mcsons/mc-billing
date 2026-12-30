'use client';

import React, { useEffect, useState, Suspense, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Customer, SalesReportData, BillItem } from '@/lib/data';
import { X, Printer, Share2, Loader2, Image as ImageIcon } from 'lucide-react';
import { sharePrintAreaAsImage, sharePendingImage } from '@/lib/share-image';
import { format } from 'date-fns';

type SalesReportPrintData = any;

function PrintPageContent() {
  const router = useRouter();
  const [printData, setPrintData] = useState<SalesReportPrintData | null>(null);
  /** Opened via the Share Image button on the Sales Report page: show the share banner. */
  const autoShare = useSearchParams().get('share') !== null;
  /** Share (Image) in progress: 'full', 'nobal' (Without Balance) or null. */
  const [sharingImg, setSharingImg] = useState<null | 'full' | 'nobal'>(null);
  /** Picture finished after the share window was no longer allowed: show 'Share Image Now'. */
  const [imgReady, setImgReady] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [printWithoutPrevBal, setPrintWithoutPrevBal] = useState(false);
  /** true while printing on 3-inch paper (Print 3'); otherwise the 4-inch layout. */
  const [print3, setPrint3] = useState(false);

  useEffect(() => {
    const rawData = sessionStorage.getItem('unifiedReportData');
    if (rawData) {
      try {
        const decodedData = JSON.parse(rawData, (key, value) => {
            if ((key === 'from' || key === 'to' || key === 'billDate') && value) {
                return new Date(value);
            }
            return value;
        });
        
        let normalizedData = decodedData;
        if (decodedData && decodedData.mode && decodedData.mode !== 'CUSTOMER') {
           const groups: Record<string, any[]> = {};
           decodedData.data.items.forEach((item: any) => {
              const dateStr = format(new Date(item.billDate), 'dd-MM-yy');
              if (!groups[dateStr]) groups[dateStr] = [];
              groups[dateStr].push({
                 ...item,
                 product: decodedData.mode === 'PRODUCT' ? item.customerName : item.product,
                 qty: item.qty,
                 uom: item.uom || '',
                 rate: item.rate,
                 amount: item.amount
              });
           });
           const itemsByDate = Object.keys(groups).map(date => ({
              date,
              items: groups[date]
           }));
           normalizedData.data.itemsByDate = itemsByDate;
           if (typeof decodedData.data.totalQty === 'number') {
              normalizedData.data.totalQty = { '': decodedData.data.totalQty };
           }
           normalizedData.data.previousBalance = 0;
           normalizedData.data.netAmount = decodedData.data.totalAmount;
        }
        setPrintData(normalizedData);

      } catch (error) {
        console.error('Failed to parse print data:', error);
        router.push('/dashboard/sales-report');
      }
    } else {
      router.push('/dashboard/sales-report');
    }

    return () => {
      sessionStorage.removeItem('unifiedReportData');
    };
  }, [router]);

  if (!printData) {
    return (
      <div className="flex justify-center items-center h-screen">
        <p>Loading report data...</p>
      </div>
    );
  }

  const mode = printData.mode || 'CUSTOMER';
  const data = printData.data || printData;
  const {
    customer,
    itemsByDate,
    totalQty,
    totalAmount,
    previousBalance,
    netAmount,
    dateRange,
  } = data;
  /** Payments received within the report's dates (customer report with balance only). */
  const receivedPayments: { date: string; mode: string; amount: number }[] = data.receivedPayments || [];
  const totalReceived: number = data.totalReceived || 0;
  const showReceived = mode === 'CUSTOMER' && !printWithoutPrevBal && receivedPayments.length > 0;
  const productName = data.productName;
  const customerName = data.customerName;

  const totalQtyString = Object.entries(totalQty || {})
    .map(([uom, qty]: [string, any]) => {
        const numericQty = Number(qty) || 0;
        // Apply unit-specific formatting: BOX as whole numbers, others with decimals
        if (uom.toUpperCase() === 'BOX') {
            return `${Math.round(numericQty)}${uom}`;
        }
        return `${numericQty.toFixed(2)}${uom}`;
    })
    .join(', ');

  // ─────────────────────────────────────────────────────────────
  //  Share (Image): the report in the normal 4-inch print format (with or
  //  without previous balance), as a PNG, through the same share dialog.
  // ─────────────────────────────────────────────────────────────
  const handleShareImage = async (withoutBalance: boolean = false) => {
    if (!printData) return;
    setSharingImg(withoutBalance ? 'nobal' : 'full');
    setShareError(null);
    try {
      if (withoutBalance) { setPrintWithoutPrevBal(true); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }
      const printArea = document.getElementById('print-area');
      if (!printArea) return;
      const from = dateRange?.from ? format(new Date(dateRange.from), 'dd-MM-yyyy') : '';
      const who = mode === 'PRODUCT' ? productName : (customer?.name_en || customerName || 'report');
      const result = await sharePrintAreaAsImage({
        printArea,
        rootClass: 'print-root rcpt four-inch',
        fileName: `MC_Report_${String(who || 'report').replace(/[^\w-]+/g, '_')}${from ? '_' + from : ''}.png`,
        phone: customer?.phone,
        title: 'Sales Report - M.C & SONS',
        afterCopy: () => { if (withoutBalance) setPrintWithoutPrevBal(false); },
      });
      if (result === 'downloaded') setShareError('Image downloaded! Attach it to the WhatsApp chat that just opened.');
      else if (result === 'needs-tap') setImgReady(true);
    } catch (err) {
      console.error('Share image failed:', err);
      setShareError('Could not create the image. Please try again.');
    } finally {
      if (withoutBalance) setPrintWithoutPrevBal(false);
      setSharingImg(null);
    }
  };


  return (
    <div>
        {imgReady && (
          <div className="print:hidden bg-green-600 text-white px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3">
            <p className="font-semibold text-sm">The image is ready. Tap the button to open the share window.</p>
            <Button
              onClick={async () => {
                try { await sharePendingImage(); } catch (e) { console.error(e); setShareError('Could not open the share window. Please try again.'); }
                setImgReady(false);
              }}
              className="w-full sm:w-auto bg-white text-green-700 hover:bg-green-50 font-bold text-sm px-6 shrink-0"
            >
              <ImageIcon className="mr-2 h-4 w-4" /> Share Image Now
            </Button>
          </div>
        )}
        {/* ── Green share banner (opened via the Share Image button on the Report page) ── */}
        {autoShare && (
          <div className="print:hidden bg-green-600 text-white px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Share2 className="h-6 w-6 shrink-0" />
              <p className="font-semibold text-sm leading-tight">Your report is ready. Tap the button to share it as an image via WhatsApp.</p>
            </div>
            <Button
              onClick={() => handleShareImage(false)}
              disabled={sharingImg !== null}
              className="w-full sm:w-auto bg-white text-green-700 hover:bg-green-50 font-bold text-sm px-6 shrink-0"
            >
              <Share2 className="mr-2 h-4 w-4" /> Share via WhatsApp
            </Button>
          </div>
        )}
        {shareError && (
          <div className="print:hidden bg-amber-50 border-b border-amber-200 px-4 py-2 text-amber-800 text-sm">
            {shareError}
          </div>
        )}
        <div className="flex justify-between items-center mb-4 p-4 print:hidden">
          <Button variant="outline" onClick={() => window.close()} className="text-foreground">
            <X className="mr-2 h-4 w-4" />
            Close Preview
          </Button>
          <div className="flex items-center gap-2">
            {mode === 'CUSTOMER' && (
              <Button
                variant="outline"
                onClick={() => handleShareImage(true)}
                disabled={sharingImg !== null}
                className="border-green-500 text-green-700 hover:bg-green-50 dark:text-green-400 dark:hover:bg-green-950"
              >
                {sharingImg === 'nobal'
                  ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Preparing...</>
                  : <><ImageIcon className="mr-2 h-4 w-4" /> Share Image (Without Balance)</>}
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => handleShareImage(false)}
              disabled={sharingImg !== null}
              className="border-green-500 text-green-700 hover:bg-green-50 dark:text-green-400 dark:hover:bg-green-950"
            >
              {sharingImg === 'full'
                ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Preparing...</>
                : <><ImageIcon className="mr-2 h-4 w-4" /> Share (Image)</>}
            </Button>
            {mode === 'CUSTOMER' && (
              <Button
                variant="outline"
                onClick={() => {
                  setPrintWithoutPrevBal(true);
                  setTimeout(() => {
                    window.print();
                    setTimeout(() => {
                      setPrintWithoutPrevBal(false);
                    }, 500);
                  }, 100);
                }}
                className="border-orange-500 text-orange-600 hover:bg-orange-50 dark:hover:bg-orange-950"
              >
                <Printer className="mr-2 h-4 w-4" />
                Print Without Prev Bal
              </Button>
            )}
            {/* Print 3' (No Prev Bal): the Without Prev Bal print on 3-inch paper. */}
            {mode === 'CUSTOMER' && (
              <Button
                variant="outline"
                className="border-blue-600 text-blue-600 font-semibold hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950"
                onClick={() => {
                  setPrint3(true);
                  setPrintWithoutPrevBal(true);
                  setTimeout(() => {
                    window.print();
                    setTimeout(() => { setPrint3(false); setPrintWithoutPrevBal(false); }, 500);
                  }, 100);
                }}
              >
                <Printer className="mr-2 h-4 w-4" />
                Print 3&apos; (No Prev Bal)
              </Button>
            )}
            {/* Print 3': the same report on 3-inch paper, using the Main Billing
                3-inch receipt settings (64mm, same fonts and sizes, same structure). */}
            <Button
              className="bg-blue-600 text-white font-semibold hover:bg-blue-500 focus-visible:ring-blue-400"
              onClick={() => {
                setPrint3(true);
                setTimeout(() => {
                  window.print();
                  setTimeout(() => setPrint3(false), 500);
                }, 100);
              }}
            >
              <Printer className="mr-2 h-4 w-4" />
              Print 3&apos;
            </Button>
            <Button onClick={() => window.print()}>
              <Printer className="mr-2 h-4 w-4" />
              Print
            </Button>
          </div>
        </div>
        <div className={`print-root rcpt${print3 ? '' : ' four-inch'}`}>
          <div id="print-area">
            <header className="text-center">
              <img src="/bill-logo.png" alt="M.C & Sons logo" className="bill-logo" />
              <h1 className="header-title">M.C & SONS FISH COMPANY</h1>
              <p className="header-sub">
                No. 1, Fish Market, Palladam Road,
                <span className="city">Tiruppur - 641604</span>
              </p>
              <p className="header-sub header-phone">📞 9894089889, 9597833277</p>
            </header>
            <div className="hr-line"></div>
            <h2 className="text-lg font-semibold mt-2 text-center">
      {mode === 'PRODUCT' ? 'Product Report' : mode === 'CUSTOMER_PRODUCT' ? 'Customer Product Report' : 'Sales Report'}
  </h2>

            {/* From and To on one line. */}
            <div className="date-range mb-1 text-sm" style={{ display: 'flex', justifyContent: 'space-between', gap: '2mm', whiteSpace: 'nowrap' }}>
                {dateRange.from && (
                     <p><span className="font-semibold">From:</span> <strong>{format(new Date(dateRange.from), 'dd-MM-yyyy')}</strong></p>
                )}
                {dateRange.to && (
                     <p><span className="font-semibold">To:</span> <strong>{format(new Date(dateRange.to), 'dd-MM-yyyy')}</strong></p>
                )}
            </div>
            
            <div className="text-sm">
                <p>
                  <span className="font-semibold">{mode === 'PRODUCT' ? 'Product Name:' : 'Customer Name:'}</span>{" "}
                  <strong className="cust-name-highlight">
                    {mode === 'PRODUCT' ? productName : mode === 'CUSTOMER_PRODUCT' ? `${customerName} | ${productName}` : (customer?.name_ta || customer?.name_en || '-')}
                  </strong>
                </p>
            </div>
            
            {/* Blank line for spacing */}
            <div className="py-1"></div>

            <Table className="print-table">
              {/* Column widths come from here (the first row is a full-width line). */}
              <colgroup>
                <col className="col-itemname" /><col className="col-qty" />
                <col className="col-rate" /><col className="col-amount" />
              </colgroup>
              <TableHeader>
                <TableRow>
                  <TableCell colSpan={4} className="p-0">
                    <div className="table-header-line"></div>
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableHead className="col-itemname">{mode === 'PRODUCT' ? 'Cust Name' : 'Items'}</TableHead>
                  <TableHead className="col-qty text-right">Qty</TableHead>
                  <TableHead className="col-rate text-right">Rate</TableHead>
                  <TableHead className="col-amount text-right">Amount</TableHead>
                </TableRow>
                 <TableRow>
                  <TableCell colSpan={4} className="p-0">
                    <div className="table-header-line"></div>
                  </TableCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {/* Each day: a bold, underlined "Date : ..." line, then that day's items
                    across the full width (no separate date column). */}
                {itemsByDate.map(({ date, items }: { date: string, items: any[] }) => (
                    <React.Fragment key={date}>
                        <TableRow className="date-row">
                            <TableCell colSpan={4}>
                                <span className="date-label">Date : {date}</span>
                            </TableCell>
                        </TableRow>
                        {items.map((item: any) => (
                            <TableRow key={`${date}-${item.id}`}>
                                <TableCell className="col-itemname">{item.product}</TableCell>
                                <TableCell className="col-qty">
                                  {item.product === 'Delivery' ? (
                                    <span className="qty-uom"><strong>-</strong></span>
                                  ) : (
                                    <span className="qty-uom">
                                      <strong>{item.qty.toFixed(1)}</strong>
                                      <span className="uom-text">{item.uom?.toUpperCase() === 'KGS' ? 'KG' : item.uom}</span>
                                    </span>
                                  )}
                                </TableCell>
                                <TableCell className="col-rate text-right">
                                    {item.product === 'Delivery' ? '-' : Math.round(item.rate)}
                                </TableCell>
                                <TableCell className="col-amount text-right">{Math.round(item.amount)}</TableCell>
                            </TableRow>
                        ))}
                    </React.Fragment>
                ))}
                 <TableRow>
                  <TableCell colSpan={4} className="p-0">
                    <div className="table-header-line"></div>
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
            
            <div className="totals-section mt-4 space-y-1">
                <div className="flex">
                    <span className="w-[40%] font-bold">Total ==&gt;</span>
                    <span className="w-[30%] text-center">{totalQtyString}</span>
                    <span className="w-[30%] text-right font-bold">
                        {!printWithoutPrevBal ? Math.round(totalAmount) : ''}
                    </span>
                </div>
                <div className="hr-line my-1"></div>
                <div className={`flex justify-end mt-1${showReceived ? ' has-received' : ''}`}>
                    {showReceived && (
                        <div className="received-box">
                            {receivedPayments.map((p, i) => (
                                <div key={i} className="rcv-line">
                                    <span className="rcv-date">{format(new Date(p.date), 'dd/MM')}</span> - {Math.round(p.amount)}
                                </div>
                            ))}
                            <div className="rcv-line rcv-total">{Math.round(totalReceived)}</div>
                        </div>
                    )}
                    <table className="summary-table">
                        <tbody>
                            {mode === 'CUSTOMER' ? (
                                !printWithoutPrevBal ? (
                                    <>
                                        <tr>
                                            <td className="summary-label">OLD BLS</td>
                                            <td className="summary-colon">:</td>
                                            <td className="summary-value font-mono">{Math.round(previousBalance)}</td>
                                        </tr>
                                        {totalReceived !== 0 && (
                                            <tr>
                                                <td className="summary-label">RECEIVED</td>
                                                <td className="summary-colon">:</td>
                                                <td className="summary-value font-mono">{Math.round(totalReceived)}</td>
                                            </tr>
                                        )}
                                        <tr className="summary-divider-row summary-final-balance">
                                            <td className="summary-label">NETT AMT</td>
                                            <td className="summary-colon">:</td>
                                            <td className="summary-value font-mono">{Math.round(netAmount)}</td>
                                        </tr>
                                    </>
                                ) : (
                                    <tr className="summary-final-balance">
                                        <td className="summary-label">NETT AMT</td>
                                        <td className="summary-colon">:</td>
                                        <td className="summary-value font-mono">{Math.round(totalAmount)}</td>
                                    </tr>
                                )
                            ) : (
                                <tr className="summary-final-balance">
                                    <td className="summary-label">NETT AMT</td>
                                    <td className="summary-colon">:</td>
                                    <td className="summary-value font-mono">{Math.round(totalAmount)}</td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            <footer className="print-footer">Developed by MC & SONS</footer>
          </div>
        </div>

        <style jsx global>{`
        /* ===============================
           4-INCH RECEIPT — the same styles as the Main Billing 4-inch print
           (print/bill, .thermal3.four-inch): Arial bold, same header, rules,
           column text sizes, totals and footer, 98mm wide starting 8mm in.
           Not inside @media print: the preview shows exactly what prints.
        ================================ */
        @media screen {
          .print-root.rcpt { margin: 1rem auto !important; }
        }
        @media all {
          .print-root.rcpt {
            --receipt-width: 64mm;
            --receipt-left: 0mm;
            width: var(--receipt-width);
            max-width: var(--receipt-width);
            margin: 0 0 0 var(--receipt-left);
            padding: 0;
            display: block;
            font-weight: 700;
          }
          .print-root.rcpt, .print-root.rcpt * {
            font-family: Arial, 'Nirmala UI', Latha, 'Noto Sans Tamil', sans-serif !important;
          }
          .print-root.rcpt #print-area {
            width: var(--receipt-width);
            max-width: var(--receipt-width);
            box-sizing: border-box;
            padding: 3mm 0 8mm 0;
            margin: 0 !important;
            overflow: hidden;
            background: white;
            color: black;
          }
          .print-root.rcpt p { margin: 0; }

          /* ---- Header (as the bill) ---- */
          .print-root.rcpt header { text-align: center !important; margin: 0 !important; }
          .print-root.rcpt .bill-logo { display: block; width: 24mm; height: auto; margin: 0 auto 1.5mm; }
          .print-root.rcpt .header-title {
            font-size: 12.5pt !important; font-weight: 700; letter-spacing: 0;
            line-height: 1.25; white-space: normal; margin: 0 !important;
          }
          .print-root.rcpt .header-sub {
            display: block; text-align: center; font-size: 9pt !important;
            font-weight: 700; line-height: 1.3; margin: 1px 0 0 !important;
          }
          .print-root.rcpt .header-sub .city { display: block; }
          .print-root.rcpt .header-phone { margin-top: 2px !important; }
          .print-root.rcpt .hr-line { border-top: 1px solid #000; margin: 3px 0 !important; }
          .print-root.rcpt .table-header-line { border-top: 1px solid #000; margin: 0; }

          /* ---- Report title and info lines (bill info-line size) ---- */
          .print-root.rcpt h2 {
            font-size: 10pt !important; font-weight: 700 !important;
            line-height: 1.3; margin: 2px 0 !important; text-align: center;
          }
          .print-root.rcpt .grid {
            display: flex !important; justify-content: space-between; align-items: flex-start;
            gap: 2mm; margin: 0 0 2px !important;
          }
          .print-root.rcpt .text-sm { font-size: 9pt !important; line-height: 1.35 !important; }
          .print-root.rcpt .font-semibold, .print-root.rcpt strong { font-weight: 700 !important; }
          .print-root.rcpt .py-1 { padding: 1px 0 !important; }
          .print-root.rcpt .cust-name,
          .print-root.rcpt .cust-name-highlight { font-size: 9pt !important; font-weight: 700 !important; }
          /* Sales 'Total ==>' row on one line, like the bill's Items/Total Qty row. */
          .print-root.rcpt .totals-section > .flex:first-child { white-space: nowrap; gap: 2mm; }
          .print-root.rcpt .totals-section > .flex:first-child > span:nth-child(1) { width: auto !important; flex: 0 0 auto; }
          .print-root.rcpt .totals-section > .flex:first-child > span:nth-child(2) { width: auto !important; flex: 1 1 auto; text-align: center; }
          .print-root.rcpt .totals-section > .flex:first-child > span:nth-child(3) { width: auto !important; flex: 0 0 auto; }

          /* ---- Items table (as the bill) ---- */
          .print-root.rcpt .print-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
          .print-root.rcpt .print-table > div,
          .print-root.rcpt .print-table { overflow: visible !important; }
          .print-root.rcpt .print-table th,
          .print-root.rcpt .print-table td {
            border: none; padding: 1px 0; vertical-align: top !important; overflow: hidden;
          }
          .print-root.rcpt .print-table thead th {
            font-weight: 700 !important; font-size: 9pt !important; height: auto !important;
            line-height: 1.25 !important; padding-top: 1px !important; padding-bottom: 1px !important;
            white-space: nowrap; color: inherit !important; vertical-align: bottom !important;
          }
          .print-root.rcpt .print-table tr { border: 0 !important; }
          .print-root.rcpt .print-table tbody td {
            font-weight: 700 !important; font-size: 9pt !important; line-height: 0.18in;
          }
          .print-root.rcpt .text-center { text-align: center !important; }
          .print-root.rcpt .text-left   { text-align: left !important; }
          .print-root.rcpt .text-right  { text-align: right !important; }
          .print-root.rcpt .uom-text { font-size: 7pt !important; margin-left: 2px; font-weight: 700; }

          /* Sales Report columns: Qty/Rate/Amt right-aligned like the bill; the
             item name gets the bill's smaller product size so long names fit. */
          /* No date column: the item name gets the width (whole words wrap,
             letters never split unless a single word is wider than the column). */
          .print-root.rcpt .col-itemname {
            width: 46%; font-size: 8pt !important; white-space: normal !important;
            word-break: normal !important; overflow-wrap: break-word; padding-right: 2px !important;
          }
          .print-root.rcpt .col-qty    { width: 20%; white-space: nowrap !important; text-align: right !important; }
          .print-root.rcpt .col-rate   { width: 13%; padding-left: 2px !important; }
          .print-root.rcpt .col-amount { width: 21%; padding-left: 2px !important; }
          /* 3-inch (Print 3'): same column widths as the 4-inch, so item names get
             the room the Qty/Rate/Amount columns don't need (135.0KG, 123456
             and the 'Amount' heading still fit); the total line may wrap on the narrow roll. */
          .print-root.rcpt:not(.four-inch) .totals-section > .flex:first-child { white-space: normal; }
          .print-root.rcpt:not(.four-inch) .totals-section > .flex:first-child > span:nth-child(2) { min-width: 0; }
          /* Day heading: bold, with a neat thin underline under the text only. */
          .print-root.rcpt .date-row td { padding: 4px 0 2px !important; }
          .print-root.rcpt .date-label {
            display: inline-block; font-size: 10.5pt !important; font-weight: 700 !important;
            border-bottom: 1px solid #000; padding: 0 3mm 1px 0; line-height: 1.25;
          }
          .print-root.rcpt .col-rate,
          .print-root.rcpt .col-amount { white-space: normal !important; overflow-wrap: anywhere; font-size: 9pt !important; }
          /* Column headings never break inside a word ("Amount" on one line). */
          .print-root.rcpt .print-table thead th.col-rate,
          .print-root.rcpt .print-table thead th.col-amount { white-space: nowrap !important; overflow-wrap: normal; overflow: visible; }
          /* Customer Statement columns */
          .print-root.rcpt .col-date     { width: 34%; white-space: nowrap; }
          .print-root.rcpt .col-billed   { width: 33%; }
          .print-root.rcpt .col-received { width: 33%; }

          /* ---- Totals (as the bill's summary) ---- */
          .print-root.rcpt .totals-section,
          .print-root.rcpt .totals-section span { font-size: 9pt !important; font-weight: 700 !important; }
          /* Received payments: small bordered box at the left, totals stay at the right. */
          .print-root.rcpt .has-received { justify-content: space-between !important; align-items: flex-start; gap: 1.5mm; }
          .print-root.rcpt .received-box {
            flex: 0 0 auto; border: 1px solid #000; padding: 0.5mm 1mm;  /* never squeezed under the totals */
            font-size: 8.5pt !important; font-weight: 700; line-height: 1.3;
          }
          .print-root.rcpt .received-box .rcv-line { white-space: nowrap; }
          .print-root.rcpt .totals-section .received-box span.rcv-date { font-size: 7.5pt !important; }
          /* Total of the received amounts, under a separator line. */
          .print-root.rcpt .received-box .rcv-total { border-top: 1px solid #000; margin-top: 0.5mm; padding-top: 0.3mm; text-align: right; }
          .print-root.rcpt .has-received .summary-table { flex: 0 1 auto; width: auto !important; min-width: 0; margin-left: auto; }
          .print-root.rcpt .has-received .summary-label,
          .print-root.rcpt .has-received .summary-colon { font-size: 8.5pt !important; }
          .print-root.rcpt .has-received .summary-colon { width: 2mm; }
          .print-root.rcpt .totals-section { width: 100% !important; max-width: none !important; margin-top: 2px !important; }
          .print-root.rcpt .summary-table {
            width: 100%; max-width: 100%; table-layout: auto; border-collapse: collapse;
            font-size: 10pt !important; font-weight: 700;
          }
          .print-root.rcpt .summary-table td { padding: 1px 1px; }
          .print-root.rcpt .summary-label { text-align: left; white-space: nowrap; width: 1%; padding-right: 1.5mm !important; font-size: 10pt !important; }
          .print-root.rcpt .summary-colon { width: 4mm; text-align: center; font-size: 10pt !important; }
          .print-root.rcpt .summary-value {
            text-align: right; white-space: nowrap; width: auto;
            font-size: 12pt !important; font-variant-numeric: tabular-nums;
          }
          .print-root.rcpt .summary-divider-row td { border-top: 1px solid #000; }
          .print-root.rcpt .summary-final-balance td { font-weight: 700; }

          .print-root.rcpt .print-footer {
            margin-top: 6mm; text-align: left; font-size: 6pt !important;
            font-weight: 700; font-style: italic; padding-bottom: 4mm;
          }

          /* 4-inch: same geometry as the 4-inch bill (81.7mm x 1.2 = 98mm wide,
             starting 6.67mm x 1.2 = 8mm in). */
          .print-root.rcpt.four-inch {
            --receipt-width: 81.7mm;
            --receipt-left: 6.67mm;
            zoom: 1.2;
          }
        }
        /* ===============================
          SCREEN PREVIEW STYLES
        ================================ */
        @media screen {
            #print-area {
                background: white;
                color: black;
                margin: 2rem auto;
                width: 106mm;
            }
        }

        /* --- Global Print Reset --- */
        @media print {
          * { 
            color: #000 !important; 
            -webkit-font-smoothing: antialiased;
            -moz-osx-font-smoothing: grayscale;
            text-rendering: optimizeLegibility;
            page-break-before: auto !important;
            page-break-after: auto !important;
          }
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            height: auto !important;
            min-height: 0 !important;
            background: white !important;
            overflow: visible !important;
          }
          #print-area { margin: 0; padding: 0; }
          .print\:hidden { display: none !important; }

          @page {
            /* No size: the printer's roll width governs (a '<width> auto' size
               is invalid CSS and voids the whole rule). Same as the bill. */
            margin: 0;
          }
          
          thead {
            display: table-row-group !important;
          }
          .print-root, #print-area {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
          table {
            page-break-inside: auto;
          }
          tr {
            page-break-inside: avoid;
            break-inside: avoid;
          }
        }

        /* ===============================
          THERMAL (106mm)
        ================================ */
        @media print {
          .print-root.thermal {
            width: 106mm;
            margin: 0 auto;
            display: block;
            font-family: Arial, 'Nirmala UI', Latha, 'Noto Sans Tamil', sans-serif !important;
          }

          .print-root.thermal #print-area {
             padding: 1.5cm 4mm 10mm 4mm;
             margin: 0 !important;
          }
          /* --- Base styles copied from Main Bill Print --- */
          .header-title { font-size: 22px !important; font-weight: 700; letter-spacing: 0.5px; line-height: 1.2; white-space: nowrap; }
          .header-sub { display: block; text-align: center; font-size: 13px !important; font-weight: 700; line-height: 1.3; margin-top: 2px; }
          .header-sub .city { display: block; }
          .header-phone { margin-top: 4px; }
          .hr-line { border-top: 2px solid #000; margin: 6px 0; }
          .table-header-line { border-top: 2px solid #000; margin: 0; }
          .qty-uom {
            display: inline-flex;
            justify-content: flex-end;
            align-items: center;
          }

          .uom-text {
            margin-left: 3px;
          }

          /* --- Customer Name Highlight --- */
          .cust-name-highlight {
            font-size: 16px !important;
            font-weight: bold !important;
          }

          /* --- Sales Report Table Layout --- */
          .print-table { 
            width: 100%; 
            border-collapse: collapse; 
            table-layout: fixed; 
          }
          .print-table tr, .print-table th, .print-table td { 
            border: none; 
            vertical-align: top;
          }
          
          .print-table thead th { 
            font-weight: 800 !important; 
            font-size: 14px !important; 
            padding: 2px 1px; 
            color: #000; 
            white-space: nowrap;
            text-align: left;
          }
          .print-table thead th.text-right { text-align: right; }
          .print-table thead th.text-center { text-align: center; }
          
          .print-table tbody td { 
            padding: 2px 1px; 
            font-size: 13px;
            font-weight: 700 !important;
          }
          .print-table td.col-qty,
          .print-table th.col-qty {
            text-align: right !important;
            padding-right: 4px;
          }
          
          /* --- Column Specific Styles (Adjusted for Alignment) --- */
          .col-billdate { 
            width: 12%; 
            white-space: nowrap;
          }
          .col-itemname { 
            width: 52%; 
            white-space: normal;
            font-size: 10px !important; 
            padding-right: 4px;
            word-break: keep-all;
          }
          .col-qty { 
            width: 12%; 
            white-space: nowrap;
            font-size: 14px !important;
          }
          .col-rate { 
            width: 10%; 
            text-align: right; 
            white-space: nowrap;
            font-size: 14px !important;
            font-family: "Courier New", monospace;
          }
          .col-amount { 
            width: 14%; 
            text-align: right; 
            white-space: nowrap;
            font-size: 14px !important;
            font-family: "Courier New", monospace;
          }

          /* --- Totals and Footer --- */
          .totals-section, .totals-section span { font-size: 15px !important; font-weight: 700 !important; }
          .totals-section .hr-line { margin: 2px 0; }
          
          .summary-table {
            width: 100%;
            max-width: 280px;
            border-collapse: collapse;
            font-size: 15px;
            font-weight: 700;
          }
          .summary-table td {
            padding: 1px 4px;
          }
          .summary-label {
            text-align: left;
            white-space: nowrap;
          }
          .summary-colon {
            width: 10px;
            text-align: center;
          }
          .summary-value {
            text-align: right;
            white-space: nowrap;
          }
          .summary-divider-row td {
            border-top: 1px solid black;
          }
          .summary-final-balance td {
            font-size: 16px !important;
            font-weight: 800 !important;
          }
          .print-footer { margin-top: 18px; text-align: left; font-size: 10px; font-weight: 800; font-style: italic; }
        }
      `}</style>
    </div>
  );
}

export default function PrintSalesReportPage() {
    return (
      <Suspense fallback={<div className="flex justify-center items-center h-screen">Loading Preview...</div>}>
        <PrintPageContent />
      </Suspense>
    );
  }
