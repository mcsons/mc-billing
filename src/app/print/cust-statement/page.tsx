'use client';

import React, { useEffect, useState, Suspense, useCallback } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Customer, Transaction } from '@/lib/data';
import { X, Printer, Share2, Loader2, Image as ImageIcon } from 'lucide-react';
import { sharePrintAreaAsImage, sharePendingImage } from '@/lib/share-image';
import { format } from 'date-fns';

interface PrintData {
    customer?: Customer;
    transactions: Transaction[];
    openingBalance: number;
    dateRange: { from?: string, to?: string };
}

function PrintPaymentsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const paper = searchParams.get('paper') || 'thermal';
  /** true while printing on 3-inch paper (Print 3'); otherwise the chosen paper. */
  const [print3, setPrint3] = useState(false);
  /** Share (Image) briefly shows the normal 4-inch print layout to copy it (e.g. from the A4 view). */
  const [imgLayout, setImgLayout] = useState(false);
  const [isSharingImg, setIsSharingImg] = useState(false);
  /** Picture finished after the share window was no longer allowed: show 'Share Image Now'. */
  const [imgReady, setImgReady] = useState(false);
  const layoutPaper = print3 ? 'thermal3' : imgLayout ? 'thermal' : paper;
  const [printData, setPrintData] = useState<PrintData | null>(null);
  /** Opened via the Share Image button on the Customer Statement page: show the share banner. */
  const autoShare = searchParams.get('share') !== null;
  const [shareError, setShareError] = useState<string | null>(null);

  useEffect(() => {
    const stored = sessionStorage.getItem('paymentsReportData');
    if (stored) {
      try {
        const parsedData = JSON.parse(stored, (key, value) => {
            if ((key === 'from' || key === 'to' || key === 'date') && value) {
                return new Date(value);
            }
            return value;
        });
        setPrintData(parsedData);
      } catch (error) {
        console.error('Failed to parse print data:', error);
        router.push('/dashboard/cust-statement');
      }
    } else {
      router.push('/dashboard/cust-statement');
    }
    return () => {
      sessionStorage.removeItem('paymentsReportData');
    };
  }, [router]);

  if (!printData) {
    return (
      <div className="flex justify-center items-center h-screen">
        <p>Loading print data...</p>
      </div>
    );
  }

  const {
    customer,
    transactions,
    openingBalance,
    dateRange,
  } = printData;

  const totalBilled = transactions.reduce((sum, t) => sum + (t.billedAmount || 0), 0);
  const totalReceived = transactions.reduce((sum, t) => sum + (t.receivedAmount || 0), 0);

  const prevBalance = openingBalance;
  const nettAmount = prevBalance + totalBilled;
  const finalBalance = nettAmount - totalReceived;

  // ─────────────────────────────────────────────────────────────
  //  Share (Image): the statement in the normal 4-inch print format, as a
  //  PNG, through the Windows / phone share dialog.
  // ─────────────────────────────────────────────────────────────
  const handleShareImage = async () => {
    setIsSharingImg(true);
    setShareError(null);
    const switchLayout = layoutPaper !== 'thermal';
    try {
      if (switchLayout) { setImgLayout(true); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }
      const printArea = document.getElementById('print-area');
      if (!printArea) return;
      const from = dateRange?.from ? format(new Date(dateRange.from), 'dd-MM-yyyy') : '';
      const result = await sharePrintAreaAsImage({
        printArea,
        rootClass: 'print-root rcpt four-inch',
        fileName: `MC_Statement_${(customer?.name_en || 'customer').replace(/[^\w-]+/g, '_')}${from ? '_' + from : ''}.png`,
        phone: customer?.phone,
        title: 'Customer Statement - M.C & SONS',
        afterCopy: () => setImgLayout(false),
      });
      if (result === 'downloaded') setShareError('Image downloaded! Attach it to the WhatsApp chat that just opened.');
      else if (result === 'needs-tap') setImgReady(true);
    } catch (err) {
      console.error('Share image failed:', err);
      setShareError('Could not create the image. Please try again.');
    } finally {
      setImgLayout(false);
      setIsSharingImg(false);
    }
  };

  return (
    <div>
        {/* ── Green share banner (opened via the Share Image button on the Statement page) ── */}
        {autoShare && (
          <div className="print:hidden bg-green-600 text-white px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Share2 className="h-6 w-6 shrink-0" />
              <p className="font-semibold text-sm leading-tight">Your statement is ready. Tap the button to share it as an image via WhatsApp.</p>
            </div>
            <Button
              onClick={handleShareImage}
              disabled={isSharingImg}
              className="w-full sm:w-auto bg-white text-green-700 hover:bg-green-50 font-bold text-sm px-6 shrink-0"
            >
              <Share2 className="mr-2 h-4 w-4" /> Share via WhatsApp
            </Button>
          </div>
        )}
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
        {shareError && (
          <div className="print:hidden bg-amber-50 border-b border-amber-200 px-4 py-2 text-amber-800 text-sm">
            {shareError}
          </div>
        )}
        <div className="p-4 print:hidden flex justify-between items-center">
          <Button variant="outline" onClick={() => window.close()} className="text-foreground">
            <X className="mr-2 h-4 w-4" />
            Close Preview
          </Button>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={handleShareImage}
              disabled={isSharingImg}
              className="border-green-500 text-green-700 hover:bg-green-50 dark:text-green-400 dark:hover:bg-green-950"
            >
              {isSharingImg
                ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Preparing...</>
                : <><ImageIcon className="mr-2 h-4 w-4" /> Share (Image)</>}
            </Button>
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
        <div className={`print-root ${layoutPaper === 'thermal' ? 'rcpt four-inch' : layoutPaper === 'thermal3' ? 'rcpt' : layoutPaper}`}>
          <div id="print-area">
            <header className="text-center">
              {(layoutPaper === 'thermal' || layoutPaper === 'thermal3') && <img src="/bill-logo.png" alt="M.C & Sons logo" className="bill-logo" />}
              <h1 className="header-title">M.C & SONS FISH COMPANY</h1>
              <p className="header-sub">
                No. 1, Fish Market, Palladam Road,<br />
                Tiruppur - 641604
              </p>
              <p className="header-sub header-phone">📞 9597833277, 9894089889</p>
            </header>
            <div className="hr-line"></div>
            <h2 className="text-lg font-semibold my-1 text-center">Customer Statement</h2>

            <div className="grid grid-cols-2 gap-4 mb-2 text-sm">
                <div>
                    <p className="font-semibold">Cust Name:</p>
                    <p className="cust-name">{customer?.name_ta || '-'}</p>
                </div>
                <div className="text-right">
                    {dateRange.from && (
                         <p className="bill-date"><span className="font-semibold">From:</span> <strong>{format(new Date(dateRange.from), 'dd-MM-yyyy')}</strong></p>
                    )}
                    {dateRange.to && (
                         <p className="bill-date"><span className="font-semibold">To:</span> <strong>{format(new Date(dateRange.to), 'dd-MM-yyyy')}</strong></p>
                    )}
                </div>
            </div>

            <Table className="print-table">
              <TableHeader>
                <TableRow>
                  <TableCell colSpan={3} className="p-0">
                    <div className="table-header-line"></div>
                  </TableCell>
                </TableRow>
                <TableRow>
                  <TableHead className="col-date">Date</TableHead>
                  <TableHead className="col-billed text-right">Billed (₹)</TableHead>
                  <TableHead className="col-received text-right">Received (₹)</TableHead>
                </TableRow>
                 <TableRow>
                  <TableCell colSpan={3} className="p-0">
                    <div className="table-header-line"></div>
                  </TableCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {transactions.length > 0 ? (
                  transactions.map((t, index) => (
                    <TableRow key={index}>
                      <TableCell className="col-date">{format(t.date, 'dd-MM-yyyy')}</TableCell>
                      <TableCell className="col-billed text-right">
                        {t.billedAmount ? t.billedAmount.toFixed(2) : '-'}
                      </TableCell>
                      <TableCell className="col-received text-right">
                        {t.receivedAmount ? t.receivedAmount.toFixed(2) : '-'}
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={3} className="text-center py-4">No transactions</TableCell>
                  </TableRow>
                )}
                 <TableRow>
                  <TableCell colSpan={3} className="p-0">
                    <div className="table-header-line"></div>
                  </TableCell>
                </TableRow>
                <TableRow>
                    <TableCell className="col-date font-bold">Total</TableCell>
                    <TableCell className="col-billed text-right font-bold">{totalBilled.toFixed(2)}</TableCell>
                    <TableCell className="col-received text-right font-bold">{totalReceived.toFixed(2)}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
            
            <div className="flex justify-end mt-2">
            <div className="w-full max-w-[300px] totals-section">
                    <table className="summary-table">
                        <tbody>
                            <tr>
                                <td className="summary-label">Prev Balance</td>
                                <td className="summary-colon">:</td>
                                <td className="summary-value font-mono">₹{prevBalance.toFixed(2)}</td>
                            </tr>
                            <tr>
                                <td className="summary-label">Bill Amount (+)</td>
                                <td className="summary-colon">:</td>
                                <td className="summary-value font-mono">₹{totalBilled.toFixed(2)}</td>
                            </tr>
                            <tr className="summary-divider-row">
                                <td className="summary-label">NETT Amount</td>
                                <td className="summary-colon">:</td>
                                <td className="summary-value font-mono">₹{nettAmount.toFixed(2)}</td>
                            </tr>
                            <tr>
                                <td className="summary-label">Received (-)</td>
                                <td className="summary-colon">:</td>
                                <td className="summary-value font-mono">₹{totalReceived.toFixed(2)}</td>
                            </tr>
                            <tr className="summary-divider-row summary-final-balance">
                                <td className="summary-label">Final Balance</td>
                                <td className="summary-colon">:</td>
                                <td className="summary-value font-mono">₹{finalBalance.toFixed(2)}</td>
                            </tr>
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
          .print-root.rcpt .col-billdate { width: 17%; font-size: 8pt !important; white-space: nowrap; }
          .print-root.rcpt .col-itemname {
            width: 32%; font-size: 8pt !important; white-space: normal !important;
            word-break: break-word; padding-right: 2px !important;
          }
          .print-root.rcpt .col-qty    { width: 21%; white-space: nowrap !important; text-align: right !important; }
          .print-root.rcpt .col-rate   { width: 13%; padding-left: 2px !important; }
          .print-root.rcpt .col-amount { width: 17%; padding-left: 2px !important; }
          .print-root.rcpt .col-rate,
          .print-root.rcpt .col-amount { white-space: normal !important; overflow-wrap: anywhere; font-size: 9pt !important; }
          /* Customer Statement columns */
          .print-root.rcpt .col-date     { width: 34%; white-space: nowrap; }
          .print-root.rcpt .col-billed   { width: 33%; }
          .print-root.rcpt .col-received { width: 33%; }

          /* ---- Totals (as the bill's summary) ---- */
          .print-root.rcpt .totals-section,
          .print-root.rcpt .totals-section span { font-size: 9pt !important; font-weight: 700 !important; }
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
            }

            .print-root.thermal #print-area {
                width: 106mm;
            }
            .print-root.a4 #print-area {
                width: 210mm;
                min-height: 297mm;
            }
        }
        
        /* ===============================
          GLOBAL PRINT
        ================================ */
        @media print {
          * {
            color: #000 !important;
            -webkit-font-smoothing: none;
            font-smoothing: none;
            text-rendering: optimizeSpeed;
          }
          body {
            margin: 0;
            padding: 0;
            background: white !important;
            print-color-adjust: exact;
          }
          
          #print-area {
              margin: 0;
              padding: 0;
          }

          .print\\:hidden {
            display: none !important;
          }
        }

        /* ===============================
          THERMAL (106mm)
        ================================ */
        @media print {
          .print-root.thermal #print-area {
            padding: 2mm 4mm 18mm 4mm;
          }
          .print-root.thermal {
            width: 106mm;
            max-width: 106mm;
            margin: 0 auto;
            font-family: Arial, 'Nirmala UI', Latha, 'Noto Sans Tamil', sans-serif !important;
          }

          h2.text-lg {
             font-size: 16px !important;
             line-height: 1.4;
             font-weight: 700;
          }

          .header-title {
            font-size: 22px !important;
            font-weight: 700;
            letter-spacing: 0.5px;
            line-height: 1.2;
            white-space: nowrap;
          }
          .header-sub {
            display: block;
            text-align: center;
            font-size: 13px !important;
            font-weight: 700;
            line-height: 1.3;
            margin-top: 2px;
          }
          .header-sub .city {
            display: block;
          }
          .header-phone {
            margin-top: 4px;
          }
          .hr-line {
            border-top: 2px solid #000;
            margin: 6px 0;
          }
          .table-header-line {
            border-top: 2px solid #000;
            margin: 0;
          }

          .cust-name {
            font-weight: 700;
            font-size: 15px;
          }

          .bill-no > strong,
          .bill-date > strong {
            font-weight: 700;
          }
          
          .text-lg {
             font-size: 16px !important;
             line-height: 1.4;
             font-weight: 700;
          }

          .print-table {
            width: 100%;
            border-collapse: collapse;
            table-layout: fixed;
          }

          .print-table tr,
          .print-table th,
          .print-table td {
            border: none;
          }

          .print-table thead th {
            font-weight: 800 !important;
            font-size: 14px !important;
            padding: 2px 4px;
            color: #000;
            vertical-align: middle;
          }

          .print-table tbody td {
            font-weight: 700 !important;
            font-size: 13px;
            padding: 2px 4px;
            vertical-align: top;
          }
          
          /* Opening Balance Custom Styles */
          .opening-value {
            text-align: center !important;
            font-size: 14.5px !important; /* 13px base + 1.5px */
            font-weight: 800 !important;
          }
          
          .col-date { width: 40%; text-align: left; }
          .col-billed { width: 30%; text-align: right; }
          .col-received { width: 30%; text-align: right; }

          .summary-table {
            width: 100%;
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
            border-top: 2px solid black;
            padding-top: 4px;
            margin-top: 2px;
          }

          .summary-final-balance td {
            font-size: 16px;
            font-weight: 800;
          }

          .print-footer {
            margin-top: 18px;
            text-align: left;
            font-size: 10px;
            font-weight: 800;
            font-style: italic;
          }
        }

        /* ===============================
          A4 PRINT
        ================================ */
        @media print {
          .print-root.a4 #print-area {
            padding: 15mm;
          }
          .print-root.a4 {
            width: 210mm;
            margin: 0 auto;
            font-family: Arial, sans-serif;
            font-size: 12px;
          }

          .print-root.a4 .print-table {
            width: 100%;
            border-collapse: collapse;
            table-layout: auto;
          }

          .print-root.a4 .print-table th,
          .print-root.a4 .print-table td {
            padding: 5px;
            border-bottom: 1px solid #eee;
          }
           .print-root.a4 .print-table th {
             font-weight: bold;
             text-align: left;
           }

          @page {
            /* A4 keeps its page size; the 4-inch receipt uses the roll width
               and no margins, the same as the bill. */
            ${layoutPaper === 'a4' ? 'size: A4; margin: 10mm;' : 'margin: 0;'}
          }
        }
      `}</style>
    </div>
  );
}


export default function PrintPaymentsPage() {
    return (
      <Suspense fallback={<div className="flex justify-center items-center h-screen">Loading Preview...</div>}>
        <PrintPaymentsContent />
      </Suspense>
    );
  }
