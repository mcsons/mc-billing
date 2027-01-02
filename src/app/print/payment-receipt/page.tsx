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
import { Customer } from '@/lib/data';
import { X, Printer, Share2, Loader2 } from 'lucide-react';
import { format } from 'date-fns';

interface PrintData {
    customer?: Customer;
    receivedDate: string;
    receivedCash: number;
    prevBalance: number;
    finalBalance: number;
    paymentMode?: string;
    /** One entry per payment when several were recorded together (amount + mode). */
    entries?: { amount: number; mode: string }[];
    /** The customer's last bill date on or before the balance date. */
    lastBillDate?: string;
}

function PrintPaymentReceiptContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const paper = searchParams.get('paper') || 'thermal';
  const [printData, setPrintData] = useState<PrintData | null>(null);
  const [isSharing, setIsSharing] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  /** true while printing on 3-inch paper (Print 3'); otherwise the 4-inch layout. */
  const [print3, setPrint3] = useState(false);
  /** Opened via a "Share" button: show the share banner (sharing still needs a tap). */
  const autoShare = searchParams.get('share') === 'pdf' || searchParams.get('share') === 'image';
  /** Image made after the share window was no longer allowed: shown as 'Share Image Now'. */
  const [pendingFile, setPendingFile] = useState<File | null>(null);

  useEffect(() => {
    const stored = sessionStorage.getItem('paymentReceiptData');
    if (stored) {
      try {
        const parsedData = JSON.parse(stored);
        setPrintData(parsedData);
      } catch (error) {
        console.error('Failed to parse print data:', error);
        router.push('/dashboard/payments');
      }
    } else {
      router.push('/dashboard/payments');
    }
    return () => {
      sessionStorage.removeItem('paymentReceiptData');
    };
  }, [router]);

  // ─────────────────────────────────────────────────────────────
  //  Share (Image) — the same receipt layout the PDF used (the hidden,
  //  inline-styled #pdf-area-receipt), shared as a PNG picture through
  //  navigator.share() (Windows Share / phone share sheet), or downloaded
  //  + WhatsApp opened when sharing is not available.
  // ─────────────────────────────────────────────────────────────
  const handleShareImage = useCallback(async () => {
    const captureEl = document.getElementById('pdf-area-receipt');
    if (!captureEl || !printData) return;

    setIsSharing(true);
    setShareError(null);
    setPendingFile(null);

    try {
      const html2canvas = (await import('html2canvas')).default;

      const canvas = await html2canvas(captureEl, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        windowWidth: captureEl.scrollWidth,
        windowHeight: captureEl.scrollHeight,
      });

      const imgBlob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!imgBlob) throw new Error('Image could not be created');
      const d = new Date(printData.receivedDate);
      const dateStr = !isNaN(d.getTime()) ? format(d, 'dd-MM-yyyy') : format(new Date(), 'dd-MM-yyyy');
      const fileName = `MC_Received_${dateStr}.png`;
      const file = new File([imgBlob], fileName, { type: 'image/png' });
      const phone = (printData.customer?.phone || '').replace(/\D/g, '');
      const waUrl = phone ? `https://wa.me/${phone}` : 'https://wa.me/';

      let sharedViaWebShare = false;
      if (typeof navigator !== 'undefined' && navigator.share) {
        try {
          await navigator.share({ files: [file] });
          sharedViaWebShare = true;
        } catch (shareErr: any) {
          if (shareErr?.name === 'AbortError') return; // user closed the share sheet
          if (shareErr?.name === 'NotAllowedError') { setPendingFile(file); return; } // click too long ago: one more tap
          console.warn('Web Share API failed, using fallback:', shareErr);
        }
      }

      if (!sharedViaWebShare) {
        const url = URL.createObjectURL(imgBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => {
          URL.revokeObjectURL(url);
          window.open(waUrl, '_blank');
        }, 400);
        setShareError('Image downloaded! Attach it to the WhatsApp chat that just opened.');
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.error('Share image failed:', err);
        setShareError('Could not create the image. Please try again.');
      }
    } finally {
      setIsSharing(false);
    }
  }, [printData]);

  if (!printData) {
    return (
      <div className="flex justify-center items-center h-screen">
        <p>Loading print data...</p>
      </div>
    );
  }

  const {
    customer,
    receivedDate,
    receivedCash,
    prevBalance,
    finalBalance,
    paymentMode,
  } = printData;

  const bDate = new Date(receivedDate);
  const isValidDate = !isNaN(bDate.getTime());
  // Receipt lines: every payment recorded together, or the single payment.
  const rows = printData.entries?.length
    ? printData.entries
    : [{ amount: receivedCash, mode: paymentMode || 'Cash' }];
  const rowDate = isValidDate ? format(bDate, 'dd-MM-yy') : '-';
  const lbd = printData.lastBillDate ? new Date(printData.lastBillDate) : null;
  const lastBillDateText = lbd && !isNaN(lbd.getTime()) ? format(lbd, 'dd-MM-yyyy') : '-';

  return (
    <div>
        {/* ── Green share banner (opened via a Share button) ── */}
        {autoShare && (
          <div className="print:hidden bg-green-600 text-white px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Share2 className="h-6 w-6 shrink-0" />
              <div>
                <p className="font-semibold text-sm leading-tight">Your receipt is ready to share!</p>
                <p className="text-xs text-green-100 leading-tight mt-0.5">
                  Tap the button to send this receipt as an image via WhatsApp.
                </p>
              </div>
            </div>
            <Button
              onClick={handleShareImage}
              disabled={isSharing}
              className="w-full sm:w-auto bg-white text-green-700 hover:bg-green-50 font-bold text-sm px-6 shrink-0"
            >
              {isSharing
                ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Preparing image...</>
                : <><Share2 className="mr-2 h-4 w-4" /> Share via WhatsApp</>}
            </Button>
          </div>
        )}
        {pendingFile && (
          <div className="print:hidden bg-green-600 text-white px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3">
            <p className="font-semibold text-sm">The image is ready. Tap the button to open the share window.</p>
            <Button
              onClick={async () => {
                try { await navigator.share({ files: [pendingFile] }); setPendingFile(null); }
                catch (e: any) { if (e?.name === 'AbortError') setPendingFile(null); else setShareError('Could not open the share window. Please try again.'); }
              }}
              className="w-full sm:w-auto bg-white text-green-700 hover:bg-green-50 font-bold text-sm px-6 shrink-0"
            >
              <Share2 className="mr-2 h-4 w-4" /> Share Image Now
            </Button>
          </div>
        )}
        {shareError && (
          <div className="print:hidden bg-amber-50 border-b border-amber-200 px-4 py-2 text-amber-800 text-sm">
            {shareError}
          </div>
        )}
        <div className="p-4 print:hidden flex justify-between items-center gap-2">
          <Button variant="outline" onClick={() => window.close()} className="text-foreground">
            <X className="mr-2 h-4 w-4" />
            Close Preview
          </Button>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={handleShareImage}
              disabled={isSharing}
              className="border-green-500 text-green-700 hover:bg-green-50 dark:text-green-400 dark:hover:bg-green-950"
            >
              {isSharing
                ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Preparing...</>
                : <><Share2 className="mr-2 h-4 w-4" /> Share (Image)</>}
            </Button>
            {/* Print 3': the same receipt on 3-inch paper (only the page size differs). */}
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
        {/* 3-inch roll: no page margins (the printer's roll width governs). */}
        {print3 && <style>{'@media print { @page { size: auto; margin: 0; } }'}</style>}
        <div className={`print-root ${print3 ? 'three' : paper}`}>
          <div id="print-area">
            <header className="text-center">
              {(paper === 'thermal' || print3) && <img src="/bill-logo.png" alt="M.C & Sons logo" className="bill-logo" />}
              <h1 className="header-title">M.C & SONS FISH COMPANY</h1>
              <p className="header-sub">
                No. 1, Fish Market, Palladam Road,
                <span className="city">Tiruppur - 641604</span>
              </p>
              <p className="header-sub header-phone">📞 9894089889, 9597833277</p>
            </header>
            <div className="hr-line"></div>
            <h2 className="text-lg font-semibold my-1 text-center">Received Amount</h2>

            <div className="grid grid-cols-2 gap-4 mb-2 text-sm">
                <div>
                    <p className="font-semibold">Cust Name:</p>
                    <p className="cust-name">{customer?.name_ta || '-'}</p>
                </div>
                <div className="text-right">
                     <p className="bill-date">
                         <span className="font-semibold block">Last Bill Date:</span>
                         <strong>{lastBillDateText}</strong>
                     </p>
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
                  <TableHead className="col-date">வரவு தேதி</TableHead>
                  <TableHead className="col-mode">Mode</TableHead>
                  <TableHead className="col-received text-right">வரவு</TableHead>
                </TableRow>
                 <TableRow>
                  <TableCell colSpan={3} className="p-0">
                    <div className="table-header-line"></div>
                  </TableCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                 {rows.map((r, i) => (
                 <TableRow key={i}>
                    <TableCell className="col-date">{rowDate}</TableCell>
                    <TableCell className="col-mode">{r.mode || 'Cash'}</TableCell>
                    <TableCell className="col-received text-right">
                        {r.amount > 0 ? r.amount.toFixed(2) : '-'}
                    </TableCell>
                </TableRow>
                 ))}
              </TableBody>
            </Table>
            
            {/* Total of the received column, then the Tamil totals (as on the old receipt). */}
            <div className="rcv-total">{receivedCash.toFixed(2)}</div>
            <div className="totals-section">
                <table className="summary-table">
                    <tbody>
                        <tr>
                            <td className="summary-label">கடைசி பில் தொகை</td>
                            <td className="summary-value">{prevBalance.toFixed(2)}</td>
                        </tr>
                        <tr>
                            <td className="summary-label">மொத்த வரவு</td>
                            <td className="summary-value">{receivedCash.toFixed(2)}</td>
                        </tr>
                        <tr className="summary-divider-row summary-final-balance">
                            <td className="summary-label">மொத்த பாக்கி :</td>
                            <td className="summary-value">{finalBalance.toFixed(2)}</td>
                        </tr>
                    </tbody>
                </table>
            </div>

            <footer className="print-footer">Developed by MC & SONS</footer>
          </div>
        </div>

        {/* ── Hidden receipt for Share (Image) (inline styles — html2canvas compatible) ── */}
        <div
          id="pdf-area-receipt"
          aria-hidden="true"
          style={{
            position: 'fixed', left: '-9999px', top: 0, width: '420px', padding: '20px',
            background: '#ffffff', color: '#000000', fontFamily: "Arial, 'Nirmala UI', Latha, 'Noto Sans Tamil', sans-serif",
            fontSize: '14px', fontWeight: 700, boxSizing: 'border-box',
          }}
        >
          <div style={{ textAlign: 'center' }}>
            <img src="/bill-logo.png" alt="" style={{ width: '110px', height: 'auto', display: 'block', margin: '0 auto 6px' }} />
            <div style={{ fontSize: '19px', fontWeight: 700 }}>M.C &amp; SONS FISH COMPANY</div>
            <div style={{ fontSize: '13px', marginTop: '2px' }}>No. 1, Fish Market, Palladam Road,</div>
            <div style={{ fontSize: '13px' }}>Tiruppur - 641604</div>
            <div style={{ fontSize: '13px', marginTop: '2px' }}>9894089889, 9597833277</div>
          </div>
          <div style={{ borderTop: '1px solid #000', margin: '8px 0' }} />
          <div style={{ textAlign: 'center', fontSize: '16px', margin: '2px 0 8px' }}>Received Amount</div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '14px', marginBottom: '8px' }}>
            <div>Cust Name: {customer?.name_ta || customer?.name_en || '-'}</div>
            <div>Last Bill Date: {lastBillDateText}</div>
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
            <thead>
              <tr style={{ borderTop: '1px solid #000', borderBottom: '1px solid #000' }}>
                <th style={{ textAlign: 'left', padding: '4px 0' }}>வரவு தேதி</th>
                <th style={{ textAlign: 'left', padding: '4px 0' }}>Mode</th>
                <th style={{ textAlign: 'right', padding: '4px 0' }}>வரவு</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
              <tr key={i}>
                <td style={{ padding: '4px 0' }}>{rowDate}</td>
                <td style={{ padding: '4px 0' }}>{r.mode || 'Cash'}</td>
                <td style={{ padding: '4px 0', textAlign: 'right' }}>{r.amount.toFixed(2)}</td>
              </tr>
              ))}
            </tbody>
          </table>
          <div style={{ marginLeft: 'auto', width: '36%', borderTop: '1px solid #000', borderBottom: '1px solid #000', textAlign: 'right', padding: '3px 0', marginTop: '4px', fontSize: '15px' }}>{receivedCash.toFixed(2)}</div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '15px' }}>
            <tbody>
              <tr><td style={{ padding: '2px 0' }}>கடைசி பில் தொகை</td><td style={{ textAlign: 'right' }}>{prevBalance.toFixed(2)}</td></tr>
              <tr><td style={{ padding: '2px 0' }}>மொத்த வரவு</td><td style={{ textAlign: 'right' }}>{receivedCash.toFixed(2)}</td></tr>
              <tr style={{ borderTop: '1px solid #000' }}>
                <td style={{ padding: '4px 0', fontSize: '16px' }}>மொத்த பாக்கி :</td>
                <td style={{ textAlign: 'right', fontSize: '17px' }}>{finalBalance.toFixed(2)}</td>
              </tr>
            </tbody>
          </table>
          <div style={{ marginTop: '14px', fontSize: '10px', fontStyle: 'italic' }}>Developed by MC &amp; SONS</div>
        </div>
        <style jsx global>{`
        /* Received total under the table (all papers; borders 1px on 3-inch). */
        .rcv-total { margin: 2px 0 0 auto; width: 36%; border-top: 2px solid #000; border-bottom: 2px solid #000; text-align: right; padding: 2px 4px; font-weight: 800; font-size: 15px; box-sizing: border-box; }
        .totals-section .summary-table { width: 100%; }
        .totals-section { margin-top: 8px; }
        .totals-section .summary-value { text-align: right; }
        .print-root.three .rcv-total { border-width: 1px 0; padding: 1px 0; font-size: 10pt; }
        /* Logo on the 4-inch thermal print (same image and size as the 4-inch bill). */
        .print-root.thermal .bill-logo { display: block; width: 29mm; height: auto; margin: 0 auto 1.5mm; }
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
            font-family: 'Courier New', 'Lucida Console', monospace !important;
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
            font-size: 13px !important;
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
          
          .col-date { width: 36%; text-align: left; }
          .col-mode { width: 28%; text-align: left; }
          .col-received { width: 36%; text-align: right; }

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
          3-INCH (Print 3') — same receipt, 64mm wide, sizes as the 3-inch bill.
          Not inside @media print: the preview shows exactly what prints.
        ================================ */
        @media all {
          .print-root.three { width: 64mm; max-width: 64mm; margin: 0; padding: 0; font-weight: 700; }
          @media screen { .print-root.three { margin: 1rem auto; } }
          .print-root.three, .print-root.three * {
            font-family: Arial, 'Nirmala UI', Latha, 'Noto Sans Tamil', sans-serif !important;
            color: #000;
          }
          .print-root.three #print-area {
            width: 64mm; max-width: 64mm; box-sizing: border-box; padding: 3mm 0 8mm 0;
            margin: 0 !important; overflow: hidden; background: white;
          }
          .print-root.three p { margin: 0; }
          .print-root.three header { text-align: center; }
          .print-root.three .bill-logo { display: block; width: 24mm; height: auto; margin: 0 auto 1.5mm; }
          .print-root.three .header-title { font-size: 12.5pt !important; font-weight: 700; line-height: 1.25; white-space: normal; margin: 0; }
          .print-root.three .header-sub { display: block; text-align: center; font-size: 9pt !important; font-weight: 700; line-height: 1.3; margin: 1px 0 0; }
          .print-root.three .header-sub .city { display: block; }
          .print-root.three .header-phone { margin-top: 2px; }
          .print-root.three .hr-line { border-top: 1px solid #000; margin: 3px 0; }
          .print-root.three .table-header-line { border-top: 1px solid #000; margin: 0; }
          .print-root.three h2 { font-size: 10pt !important; font-weight: 700 !important; line-height: 1.3; margin: 2px 0 !important; text-align: center; }
          .print-root.three .grid { display: flex !important; justify-content: space-between; align-items: flex-start; gap: 2mm; margin: 0 0 2px !important; }
          .print-root.three .text-sm, .print-root.three .cust-name { font-size: 9pt !important; line-height: 1.35; font-weight: 700; }
          .print-root.three .print-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
          .print-root.three .print-table th, .print-root.three .print-table td { border: none; padding: 1px 0; height: auto; vertical-align: top; }
          .print-root.three .print-table thead th { font-size: 9pt !important; font-weight: 700 !important; white-space: normal; line-height: 1.2; color: #000; vertical-align: bottom; }
          .print-root.three .print-table tbody td { font-size: 9pt !important; font-weight: 700 !important; }
          .print-root.three .print-table tr { border: 0 !important; }
          .print-root.three .col-date { width: 34%; text-align: left; }
          .print-root.three .col-mode { width: 30%; text-align: left; overflow-wrap: anywhere; }
          .print-root.three .col-received { width: 36%; text-align: right; }
          .print-root.three .mt-2 { margin-top: 2px !important; }
          .print-root.three .totals-section { width: 100% !important; max-width: none !important; }
          .print-root.three .summary-table { width: 100%; border-collapse: collapse; font-size: 10pt !important; font-weight: 700; }
          .print-root.three .summary-table td { padding: 1px 1px; }
          .print-root.three .summary-label { text-align: left; white-space: nowrap; width: 1%; padding-right: 1.5mm !important; }
          .print-root.three .summary-colon { width: 4mm; text-align: center; }
          .print-root.three .summary-value { text-align: right; white-space: nowrap; font-size: 11pt !important; font-variant-numeric: tabular-nums; }
          .print-root.three .summary-divider-row td { border-top: 1px solid #000; padding-top: 2px; }
          .print-root.three .summary-final-balance td { font-size: 11pt !important; font-weight: 700; }
          .print-root.three .print-footer { margin-top: 10px; text-align: left; font-size: 8pt; font-weight: 700; font-style: italic; }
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
            size: A4;
            margin: 10mm;
          }
        }
      `}</style>
    </div>
  );
}


export default function PrintPaymentReceiptPage() {
    return (
      <Suspense fallback={<div className="flex justify-center items-center h-screen">Loading Preview...</div>}>
        <PrintPaymentReceiptContent />
      </Suspense>
    );
  }
