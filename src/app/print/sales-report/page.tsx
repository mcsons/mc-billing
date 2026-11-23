'use client';

import React, { useEffect, useState, Suspense, useCallback } from 'react';
import { useRouter } from 'next/navigation';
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
import { X, Printer, Share2, Loader2 } from 'lucide-react';
import { format } from 'date-fns';

type SalesReportPrintData = any;

function PrintPageContent() {
  const router = useRouter();
  const [printData, setPrintData] = useState<SalesReportPrintData | null>(null);
  const [isSharing, setIsSharing] = useState(false);
  const [isSharingNoBal, setIsSharingNoBal] = useState(false);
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
  const productName = data.productName;
  const customerName = data.customerName;

  const formatINR = (value: number) => {
    if (value == null || isNaN(value)) return '0.00';
    return new Intl.NumberFormat('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  };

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
  //  Share PDF — same html2canvas engine as Main Billing
  //  Dynamically builds one hidden 480px div per PDF page,
  //  captures each with html2canvas, stitches into jsPDF.
  //  Page 1 = full header; Page 2+ = table header only.
  //  Tamil fonts render via the browser's own engine (no font
  //  embedding needed, same as billing PDF).
  // ─────────────────────────────────────────────────────────────
  const handleSharePDF = async (withoutBalance: boolean = false) => {
    if (!printData) return;
    if (withoutBalance) setIsSharingNoBal(true); else setIsSharing(true);
    setShareError(null);

    // ── Constants ────────────────────────────────────────────────
    const PAGE_W     = 480;   // px — same as Main Billing pdf-area
    const PADDING    = 16;    // px inner padding
    const ROWS_P1    = 18;    // max data rows on page 1 (header takes space)
    const ROWS_PN    = 28;    // max data rows on subsequent pages

    const colStyle = (w: string, align = 'left') =>
      `width:${w};padding:4px 3px;border:1px solid #ddd;font-size:10px;text-align:${align};box-sizing:border-box;word-break:break-word;`;
    const thStyle  = (w: string, align = 'left') =>
      `width:${w};padding:5px 3px;text-align:${align};border:1px solid #ccc;font-weight:bold;box-sizing:border-box;`;

    const itemLabel = mode === 'PRODUCT' ? 'Cust Name' : 'Item';
    const fromFmt   = dateRange?.from ? format(new Date(dateRange.from), 'dd-MM-yyyy') : '';
    const toFmt     = dateRange?.to   ? format(new Date(dateRange.to),   'dd-MM-yyyy') : '';
    const nameValue = mode === 'PRODUCT'
      ? productName
      : mode === 'CUSTOMER_PRODUCT'
      ? `${customerName} | ${productName}`
      : (customer?.name_ta || customer?.name_en || '-');
    const nameKey   = mode === 'PRODUCT' ? 'Product' : 'Customer';
    const reportTitle = mode === 'PRODUCT' ? 'Product Report'
                      : mode === 'CUSTOMER_PRODUCT' ? 'Customer Product Report'
                      : withoutBalance ? 'Sales Report (Without Prev Bal)'
                      : 'Sales Report';

    // ── Flatten all rows ─────────────────────────────────────────
    const allRows: { date: string; item: any; isFirst: boolean }[] = [];
    for (const { date, items } of (itemsByDate || [])) {
      items.forEach((item: any, i: number) => {
        allRows.push({ date, item, isFirst: i === 0 });
      });
    }

    // ── Split rows into pages ────────────────────────────────────
    const pages: (typeof allRows)[] = [];
    let remaining = [...allRows];
    pages.push(remaining.splice(0, ROWS_P1));
    while (remaining.length > 0) pages.push(remaining.splice(0, ROWS_PN));

    // ── Build HTML string for the table header row ───────────────
    const tableHeaderHTML = `
      <thead>
        <tr style="background:#f0f0f0;">
          <th style="${thStyle('14%')}">Date</th>
          <th style="${thStyle('34%')}">${itemLabel}</th>
          <th style="${thStyle('16%','right')}">Qty</th>
          <th style="${thStyle('16%','right')}">Rate</th>
          <th style="${thStyle('20%','right')}">Amount</th>
        </tr>
      </thead>`;

    // ── Build HTML for a set of rows ─────────────────────────────
    const rowsHTML = (rows: typeof allRows) => rows.map(({ date, item, isFirst }, ri) => {
      const bg   = ri % 2 === 1 ? '#fafafa' : '#fff';
      const isDelivery = item.product === 'Delivery';
      const qtyTxt  = isDelivery ? '-' : `${Number(item.qty).toFixed(1)} ${item.uom || ''}`.trim();
      const rateTxt = isDelivery ? '-' : formatINR(item.rate);
      const amtTxt  = formatINR(item.amount);
      return `<tr style="background:${bg};">
        <td style="${colStyle('14%')} white-space:nowrap;">${isFirst ? date : ''}</td>
        <td style="${colStyle('34%')}">${item.product || ''}</td>
        <td style="${colStyle('16%','right')} white-space:nowrap;">${qtyTxt}</td>
        <td style="${colStyle('16%','right')} white-space:nowrap;">${rateTxt}</td>
        <td style="${colStyle('20%','right')} white-space:nowrap;font-weight:600;">${amtTxt}</td>
      </tr>`;
    }).join('');

    // ── Build the full HTML for each page ────────────────────────
    const pageHTMLs: string[] = pages.map((rows, pgIdx) => {
      const isFirst = pgIdx === 0;
      const isLast  = pgIdx === pages.length - 1;

      const header = isFirst ? `
        <div style="text-align:center;margin-bottom:8px;border-bottom:2px solid #333;padding-bottom:6px;">
          <div style="font-size:15px;font-weight:bold;margin:0 0 2px 0;">M.C &amp; SONS FISH COMPANY</div>
          <div style="font-size:10px;color:#444;margin:1px 0;">No. 1, Fish Market, Palladam Road, Tiruppur - 641604</div>
          <div style="font-size:10px;color:#444;margin:1px 0;">📞 9597833277, 9894089889</div>
          <div style="font-size:13px;font-weight:bold;margin-top:5px;">${reportTitle}</div>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:6px;">
          <div><strong>${nameKey}:</strong> ${nameValue}</div>
          <div style="text-align:right;">
            ${fromFmt ? `<div><strong>From:</strong> ${fromFmt}</div>` : ''}
            ${toFmt   ? `<div><strong>To:</strong> ${toFmt}</div>` : ''}
          </div>
        </div>
        <div style="border-top:1.5px solid #444;margin:5px 0 8px;"></div>` : '';

      const footer = isLast ? `
        <tr style="font-weight:bold;background:#f0f0f0;">
          <td colspan="2" style="${colStyle('50%')} border:1px solid #ccc;border-top:1.5px solid #444;">Total | ${totalQtyString}</td>
          <td colspan="3" style="${colStyle('50%','right')} border:1px solid #ccc;border-top:1.5px solid #444;">${formatINR(totalAmount)}</td>
        </tr>` : '';

      const summary = isLast ? `
        <table style="width:100%;border-collapse:collapse;font-size:12px;margin-top:10px;">
          <tbody>
            ${mode === 'CUSTOMER' && !withoutBalance
              ? `<tr><td style="padding:4px 6px;font-weight:600;border-bottom:1px solid #eee;">PREVIOUS BALANCE</td>
                     <td style="padding:4px 2px;text-align:center;color:#555;border-bottom:1px solid #eee;width:12px;">:</td>
                     <td style="padding:4px 6px;text-align:right;border-bottom:1px solid #eee;">₹${formatINR(previousBalance)}</td></tr>`
              : ''}
            <tr style="border-top:2px solid #333;">
              <td style="padding:6px;font-weight:bold;font-size:13px;">NETT AMT</td>
              <td style="padding:6px 2px;text-align:center;color:#555;">:</td>
              <td style="padding:6px;text-align:right;font-weight:bold;font-size:13px;">₹${formatINR(withoutBalance ? totalAmount : netAmount)}</td>
            </tr>
          </tbody>
        </table>
        <div style="margin-top:12px;font-size:9px;font-style:italic;color:#1a6db5;">Developed by MC &amp; SONS</div>` : '';

      return `
        <div style="width:${PAGE_W}px;padding:${PADDING}px;background:#fff;color:#000;font-family:Arial,sans-serif;font-size:12px;box-sizing:border-box;">
          ${header}
          <table style="width:100%;border-collapse:collapse;table-layout:fixed;font-size:11px;">
            ${tableHeaderHTML}
            <tbody>
              ${rowsHTML(rows)}
              ${footer}
            </tbody>
          </table>
          ${summary}
        </div>`;
    });

    try {
      const [html2canvasModule, jsPDFModule] = await Promise.all([
        import('html2canvas'),
        import('jspdf'),
      ]);
      const html2canvas = html2canvasModule.default;
      const { jsPDF } = jsPDFModule;

      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pdfW = pdf.internal.pageSize.getWidth();
      const pdfH = pdf.internal.pageSize.getHeight();

      // Render each page
      for (let pgIdx = 0; pgIdx < pageHTMLs.length; pgIdx++) {
        // Create a temporary hidden container
        const container = document.createElement('div');
        container.style.cssText = 'position:fixed;left:-9999px;top:0;';
        container.innerHTML = pageHTMLs[pgIdx];
        document.body.appendChild(container);

        const el = container.firstElementChild as HTMLElement;
        const canvas = await html2canvas(el, {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
          logging: false,
          windowWidth: PAGE_W,
          windowHeight: el.scrollHeight,
        });
        document.body.removeChild(container);

        const imgData = canvas.toDataURL('image/jpeg', 0.95);
        const imgH    = pdfW * (canvas.height / canvas.width);

        if (pgIdx > 0) pdf.addPage();
        pdf.addImage(imgData, 'JPEG', 0, 0, pdfW, Math.min(imgH, pdfH));
      }

      // Page numbers
      const totalPdfPages = (pdf as any).internal.getNumberOfPages();
      for (let p = 1; p <= totalPdfPages; p++) {
        pdf.setPage(p);
        pdf.setFontSize(7);
        pdf.setTextColor(150, 150, 150);
        pdf.text(`Page ${p} of ${totalPdfPages}`, pdfW - 5, pdfH - 4, { align: 'right' });
      }

      const pdfBlob = pdf.output('blob');
      let title    = 'Sales Report';
      let custName = customer?.name_en || 'Customer';
      if (mode === 'PRODUCT') { title = 'Product Report'; custName = productName; }
      else if (mode === 'CUSTOMER_PRODUCT') { title = 'Customer Product Report'; custName = customerName; }

      const fromStr = fromFmt;
      const toStr   = toFmt;
      const fileName = `MC_${title.replace(/\s+/g, '')}_${custName}_${fromStr}.pdf`;
      const file     = new File([pdfBlob], fileName, { type: 'application/pdf' });
      const phone    = (mode === 'CUSTOMER' && customer?.phone) ? customer.phone.replace(/\D/g, '') : '';
      const waMessage =
        `*M.C & SONS FISH COMPANY*\n*${title}*\n\n${nameKey}: ${custName}\nPeriod: ${fromStr} to ${toStr}\n\nPlease find the attached report PDF.\n\nThank you!`;
      const waUrl = phone
        ? `https://wa.me/${phone}?text=${encodeURIComponent(waMessage)}`
        : `https://wa.me/?text=${encodeURIComponent(waMessage)}`;

      let sharedViaWebShare = false;
      if (typeof navigator !== 'undefined' && navigator.share) {
        try {
          await navigator.share({
            title: `${title}: ${custName} - M.C & SONS`,
            text: `${title} From: ${fromStr}, To: ${toStr} by M.C & SONS FISH COMPANY`,
            files: [file],
          });
          sharedViaWebShare = true;
        } catch (shareErr: any) {
          if (shareErr?.name === 'AbortError') return;
          console.warn('Web Share API failed, using fallback:', shareErr);
        }
      }

      if (!sharedViaWebShare) {
        const url = URL.createObjectURL(pdfBlob);
        const a   = document.createElement('a');
        a.href    = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => {
          URL.revokeObjectURL(url);
          window.open(waUrl, '_blank');
        }, 400);
        setShareError('PDF downloaded! Attach it to the WhatsApp chat that just opened.');
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.error('Share PDF failed:', err);
        setShareError('Could not generate PDF. Please try printing instead.');
      }
    } finally {
      if (withoutBalance) setIsSharingNoBal(false); else setIsSharing(false);
    }
  };


  return (
    <div>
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
                onClick={() => handleSharePDF(true)}
                disabled={isSharingNoBal}
                className="border-green-500 text-green-700 hover:bg-green-50 dark:text-green-400 dark:hover:bg-green-950"
              >
                {isSharingNoBal
                  ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Preparing...</>
                  : <><Share2 className="mr-2 h-4 w-4" /> Share PDF (Without Balance)</>}
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => handleSharePDF(false)}
              disabled={isSharing}
              className="border-green-500 text-green-700 hover:bg-green-50 dark:text-green-400 dark:hover:bg-green-950"
            >
              {isSharing
                ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Preparing...</>
                : <><Share2 className="mr-2 h-4 w-4" /> Share (PDF)</>}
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

            <div className="grid grid-cols-2 gap-4 mb-1 text-sm">
                <div></div>
                <div className="text-right">
                    {dateRange.from && (
                         <p><span className="font-semibold">From:</span> <strong>{format(new Date(dateRange.from), 'dd-MM-yyyy')}</strong></p>
                    )}
                    {dateRange.to && (
                         <p><span className="font-semibold">To:</span> <strong>{format(new Date(dateRange.to), 'dd-MM-yyyy')}</strong></p>
                    )}
                </div>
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
                <div className="flex justify-end mt-1">
                    <table className="summary-table">
                        <tbody>
                            {mode === 'CUSTOMER' ? (
                                !printWithoutPrevBal ? (
                                    <>
                                        <tr>
                                            <td className="summary-label">PREVIOUS BALANCE</td>
                                            <td className="summary-colon">:</td>
                                            <td className="summary-value font-mono">{Math.round(previousBalance)}</td>
                                        </tr>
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

        {/* ── Hidden compact div for PDF capture (mobile-first) ── */}
        <div
          id="pdf-area-sales"
          style={{
            position: 'fixed',
            left: '-9999px',
            top: 0,
            width: '480px',
            padding: '16px',
            background: '#fff',
            color: '#000',
            fontFamily: 'Arial, sans-serif',
            fontSize: '12px',
            boxSizing: 'border-box',
          }}
        >
          <div style={{ textAlign: 'center', marginBottom: '8px', borderBottom: '2px solid #333', paddingBottom: '6px' }}>
            <div style={{ fontSize: '15px', fontWeight: 'bold', margin: '0 0 2px 0' }}>M.C &amp; SONS FISH COMPANY</div>
            <div style={{ fontSize: '10px', color: '#444', margin: '1px 0' }}>No. 1, Fish Market, Palladam Road, Tiruppur - 641604</div>
            <div style={{ fontSize: '10px', color: '#444', margin: '1px 0' }}>📞 9597833277, 9894089889</div>
            <div style={{ fontSize: '13px', fontWeight: 'bold', marginTop: '5px' }}>{mode === 'PRODUCT' ? 'Product Report' : mode === 'CUSTOMER_PRODUCT' ? 'Customer Product Report' : 'Sales Report'}</div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '6px' }}>
            <div><strong>{mode === 'PRODUCT' ? 'Product:' : 'Customer:'}</strong> {mode === 'PRODUCT' ? productName : mode === 'CUSTOMER_PRODUCT' ? `${customerName} | ${productName}` : (customer?.name_ta || customer?.name_en || '-')}</div>
            <div style={{ textAlign: 'right' }}>
              {dateRange.from && <div><strong>From:</strong> {format(new Date(dateRange.from), 'dd-MM-yyyy')}</div>}
              {dateRange.to && <div><strong>To:</strong> {format(new Date(dateRange.to), 'dd-MM-yyyy')}</div>}
            </div>
          </div>
          <div style={{ borderTop: '1.5px solid #444', margin: '5px 0 8px' }} />
          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontSize: '11px' }}>
            <thead>
              <tr style={{ background: '#f0f0f0' }}>
                <th style={{ width: '14%', padding: '5px 3px', textAlign: 'left', border: '1px solid #ccc', fontWeight: 'bold' }}>Date</th>
                <th style={{ width: '34%', padding: '5px 3px', textAlign: 'left', border: '1px solid #ccc', fontWeight: 'bold' }}>{mode === 'PRODUCT' ? 'Cust Name' : 'Item'}</th>
                <th style={{ width: '16%', padding: '5px 3px', textAlign: 'right', border: '1px solid #ccc', fontWeight: 'bold' }}>Qty</th>
                <th style={{ width: '16%', padding: '5px 3px', textAlign: 'right', border: '1px solid #ccc', fontWeight: 'bold' }}>Rate</th>
                <th style={{ width: '20%', padding: '5px 3px', textAlign: 'right', border: '1px solid #ccc', fontWeight: 'bold' }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {itemsByDate.map(({ date, items }: { date: string, items: any[] }) =>
                items.map((item: any, itemIndex: number) => (
                  <tr key={`${date}-${item.id}`} style={{ background: itemIndex % 2 === 1 ? '#fafafa' : '#fff' }}>
                    <td style={{ padding: '4px 3px', border: '1px solid #ddd', whiteSpace: 'nowrap', fontSize: '10px' }}>{itemIndex === 0 ? date : ''}</td>
                    <td style={{ padding: '4px 3px', border: '1px solid #ddd', wordBreak: 'break-word' }}>{item.product}</td>
                    <td style={{ padding: '4px 3px', border: '1px solid #ddd', textAlign: 'right', whiteSpace: 'nowrap' }}>{item.product === 'Delivery' ? '-' : `${item.qty.toFixed(1)} ${item.uom}`}</td>
                    <td style={{ padding: '4px 3px', border: '1px solid #ddd', textAlign: 'right', whiteSpace: 'nowrap' }}>{item.product === 'Delivery' ? '-' : formatINR(item.rate)}</td>
                    <td style={{ padding: '4px 3px', border: '1px solid #ddd', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>{formatINR(item.amount)}</td>
                  </tr>
                ))
              )}
              <tr style={{ fontWeight: 'bold', background: '#f0f0f0' }}>
                <td colSpan={2} style={{ padding: '5px 3px', border: '1px solid #ccc', borderTop: '1.5px solid #444' }}>Total &nbsp;|&nbsp; {totalQtyString}</td>
                <td colSpan={3} style={{ padding: '5px 3px', border: '1px solid #ccc', borderTop: '1.5px solid #444', textAlign: 'right' }}>{formatINR(totalAmount)}</td>
              </tr>
            </tbody>
          </table>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', marginTop: '10px' }}>
            <tbody>
              {mode === 'CUSTOMER' && (
                <tr><td style={{ padding: '4px 6px', fontWeight: 600, borderBottom: '1px solid #eee' }}>PREVIOUS BALANCE</td><td style={{ padding: '4px 2px', textAlign: 'center', color: '#555', borderBottom: '1px solid #eee', width: '12px' }}>:</td><td style={{ padding: '4px 6px', textAlign: 'right', whiteSpace: 'nowrap', borderBottom: '1px solid #eee' }}>₹{formatINR(previousBalance)}</td></tr>
              )}
              <tr style={{ borderTop: '2px solid #333' }}><td style={{ padding: '6px 6px', fontWeight: 'bold', fontSize: '13px' }}>NETT AMT</td><td style={{ padding: '6px 2px', textAlign: 'center', color: '#555' }}>:</td><td style={{ padding: '6px 6px', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 'bold', fontSize: '13px' }}>₹{formatINR(netAmount)}</td></tr>
            </tbody>
          </table>
          <div style={{ marginTop: '12px', fontSize: '9px', fontStyle: 'italic', color: '#1a6db5' }}>Developed by MC &amp; SONS</div>
        </div>


        {/* ── Hidden compact div for PDF capture (Without Balance) ── */}
        <div
          id="pdf-area-sales-no-bal"
          style={{ position: 'fixed', left: '-9999px', top: 0, width: '480px', padding: '16px', background: '#fff', color: '#000', fontFamily: 'Arial, sans-serif', fontSize: '12px', boxSizing: 'border-box' }}
        >
          <div style={{ textAlign: 'center', marginBottom: '8px', borderBottom: '2px solid #333', paddingBottom: '6px' }}>
            <div style={{ fontSize: '15px', fontWeight: 'bold', margin: '0 0 2px 0' }}>M.C &amp; SONS FISH COMPANY</div>
            <div style={{ fontSize: '10px', color: '#444', margin: '1px 0' }}>No. 1, Fish Market, Palladam Road, Tiruppur - 641604</div>
            <div style={{ fontSize: '10px', color: '#444', margin: '1px 0' }}>📞 9597833277, 9894089889</div>
            <div style={{ fontSize: '13px', fontWeight: 'bold', marginTop: '5px' }}>{mode === 'PRODUCT' ? 'Product Report' : mode === 'CUSTOMER_PRODUCT' ? 'Customer Product Report' : 'Sales Report'}</div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '6px' }}>
            <div><strong>{mode === 'PRODUCT' ? 'Product:' : 'Customer:'}</strong> {mode === 'PRODUCT' ? productName : mode === 'CUSTOMER_PRODUCT' ? `${customerName} | ${productName}` : (customer?.name_ta || customer?.name_en || '-')}</div>
            <div style={{ textAlign: 'right' }}>
              {dateRange.from && <div><strong>From:</strong> {format(new Date(dateRange.from), 'dd-MM-yyyy')}</div>}
              {dateRange.to && <div><strong>To:</strong> {format(new Date(dateRange.to), 'dd-MM-yyyy')}</div>}
            </div>
          </div>
          <div style={{ borderTop: '1.5px solid #444', margin: '5px 0 8px' }} />
          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontSize: '11px' }}>
            <thead>
              <tr style={{ background: '#f0f0f0' }}>
                <th style={{ width: '14%', padding: '5px 3px', textAlign: 'left', border: '1px solid #ccc', fontWeight: 'bold' }}>Date</th>
                <th style={{ width: '34%', padding: '5px 3px', textAlign: 'left', border: '1px solid #ccc', fontWeight: 'bold' }}>{mode === 'PRODUCT' ? 'Cust Name' : 'Item'}</th>
                <th style={{ width: '16%', padding: '5px 3px', textAlign: 'right', border: '1px solid #ccc', fontWeight: 'bold' }}>Qty</th>
                <th style={{ width: '16%', padding: '5px 3px', textAlign: 'right', border: '1px solid #ccc', fontWeight: 'bold' }}>Rate</th>
                <th style={{ width: '20%', padding: '5px 3px', textAlign: 'right', border: '1px solid #ccc', fontWeight: 'bold' }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {itemsByDate.map(({ date, items }: { date: string, items: any[] }) =>
                items.map((item: any, itemIndex: number) => (
                  <tr key={`nob-${date}-${item.id}`} style={{ background: itemIndex % 2 === 1 ? '#fafafa' : '#fff' }}>
                    <td style={{ padding: '4px 3px', border: '1px solid #ddd', whiteSpace: 'nowrap', fontSize: '10px' }}>{itemIndex === 0 ? date : ''}</td>
                    <td style={{ padding: '4px 3px', border: '1px solid #ddd', wordBreak: 'break-word' }}>{item.product}</td>
                    <td style={{ padding: '4px 3px', border: '1px solid #ddd', textAlign: 'right', whiteSpace: 'nowrap' }}>{item.product === 'Delivery' ? '-' : `${item.qty.toFixed(1)} ${item.uom}`}</td>
                    <td style={{ padding: '4px 3px', border: '1px solid #ddd', textAlign: 'right', whiteSpace: 'nowrap' }}>{item.product === 'Delivery' ? '-' : formatINR(item.rate)}</td>
                    <td style={{ padding: '4px 3px', border: '1px solid #ddd', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>{formatINR(item.amount)}</td>
                  </tr>
                ))
              )}
              <tr style={{ fontWeight: 'bold', background: '#f0f0f0' }}>
                <td colSpan={2} style={{ padding: '5px 3px', border: '1px solid #ccc', borderTop: '1.5px solid #444' }}>Total &nbsp;|&nbsp; {totalQtyString}</td>
                <td colSpan={3} style={{ padding: '5px 3px', border: '1px solid #ccc', borderTop: '1.5px solid #444', textAlign: 'right' }}>{formatINR(totalAmount)}</td>
              </tr>
            </tbody>
          </table>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', marginTop: '10px' }}>
            <tbody>
              <tr style={{ borderTop: '2px solid #333' }}><td style={{ padding: '6px 6px', fontWeight: 'bold', fontSize: '13px' }}>NETT AMT</td><td style={{ padding: '6px 2px', textAlign: 'center', color: '#555' }}>:</td><td style={{ padding: '6px 6px', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 'bold', fontSize: '13px' }}>₹{formatINR(totalAmount)}</td></tr>
            </tbody>
          </table>
          <div style={{ marginTop: '12px', fontSize: '9px', fontStyle: 'italic', color: '#1a6db5' }}>Developed by MC &amp; SONS</div>
          <div style={{ textAlign: 'center', marginBottom: '8px', borderBottom: '2px solid #333', paddingBottom: '6px' }}>
            <div style={{ fontSize: '15px', fontWeight: 'bold', margin: '0 0 2px 0' }}>M.C &amp; SONS FISH COMPANY</div>
            <div style={{ fontSize: '10px', color: '#444', margin: '1px 0' }}>No. 1, Fish Market, Palladam Road, Tiruppur - 641604</div>
            <div style={{ fontSize: '10px', color: '#444', margin: '1px 0' }}>📞 9597833277, 9894089889</div>
            <div style={{ fontSize: '13px', fontWeight: 'bold', marginTop: '5px' }}>{mode === 'PRODUCT' ? 'Product Report' : mode === 'CUSTOMER_PRODUCT' ? 'Customer Product Report' : 'Sales Report'}</div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '6px' }}>
            <div><strong>{mode === 'PRODUCT' ? 'Product:' : 'Customer:'}</strong> {mode === 'PRODUCT' ? productName : mode === 'CUSTOMER_PRODUCT' ? `${customerName} | ${productName}` : (customer?.name_ta || customer?.name_en || '-')}</div>
            <div style={{ textAlign: 'right' }}>
              {dateRange.from && <div><strong>From:</strong> {format(new Date(dateRange.from), 'dd-MM-yyyy')}</div>}
              {dateRange.to && <div><strong>To:</strong> {format(new Date(dateRange.to), 'dd-MM-yyyy')}</div>}
            </div>
          </div>
          <div style={{ borderTop: '1.5px solid #444', margin: '5px 0 8px' }} />
          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontSize: '11px' }}>
            <thead>
              <tr style={{ background: '#f0f0f0' }}>
                <th style={{ width: '14%', padding: '5px 3px', textAlign: 'left', border: '1px solid #ccc', fontWeight: 'bold' }}>Date</th>
                <th style={{ width: '34%', padding: '5px 3px', textAlign: 'left', border: '1px solid #ccc', fontWeight: 'bold' }}>{mode === 'PRODUCT' ? 'Cust Name' : 'Item'}</th>
                <th style={{ width: '16%', padding: '5px 3px', textAlign: 'right', border: '1px solid #ccc', fontWeight: 'bold' }}>Qty</th>
                <th style={{ width: '16%', padding: '5px 3px', textAlign: 'right', border: '1px solid #ccc', fontWeight: 'bold' }}>Rate</th>
                <th style={{ width: '20%', padding: '5px 3px', textAlign: 'right', border: '1px solid #ccc', fontWeight: 'bold' }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {itemsByDate.map(({ date, items }: { date: string, items: any[] }) =>
                items.map((item: any, itemIndex: number) => (
                  <tr key={`${date}-${item.id}`} style={{ background: itemIndex % 2 === 1 ? '#fafafa' : '#fff' }}>
                    <td style={{ padding: '4px 3px', border: '1px solid #ddd', whiteSpace: 'nowrap', fontSize: '10px' }}>{itemIndex === 0 ? date : ''}</td>
                    <td style={{ padding: '4px 3px', border: '1px solid #ddd', wordBreak: 'break-word' }}>{item.product}</td>
                    <td style={{ padding: '4px 3px', border: '1px solid #ddd', textAlign: 'right', whiteSpace: 'nowrap' }}>{item.product === 'Delivery' ? '-' : `${item.qty.toFixed(1)} ${item.uom}`}</td>
                    <td style={{ padding: '4px 3px', border: '1px solid #ddd', textAlign: 'right', whiteSpace: 'nowrap' }}>{item.product === 'Delivery' ? '-' : formatINR(item.rate)}</td>
                    <td style={{ padding: '4px 3px', border: '1px solid #ddd', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>{formatINR(item.amount)}</td>
                  </tr>
                ))
              )}
              <tr style={{ fontWeight: 'bold', background: '#f0f0f0' }}>
                <td colSpan={2} style={{ padding: '5px 3px', border: '1px solid #ccc', borderTop: '1.5px solid #444' }}>Total &nbsp;|&nbsp; {totalQtyString}</td>
                <td colSpan={3} style={{ padding: '5px 3px', border: '1px solid #ccc', borderTop: '1.5px solid #444', textAlign: 'right' }}></td>
              </tr>
            </tbody>
          </table>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', marginTop: '10px' }}>
            <tbody>
              <tr style={{ borderTop: '2px solid #333' }}><td style={{ padding: '6px 6px', fontWeight: 'bold', fontSize: '13px' }}>NETT AMT</td><td style={{ padding: '6px 2px', textAlign: 'center', color: '#555' }}>:</td><td style={{ padding: '6px 6px', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 'bold', fontSize: '13px' }}>₹{formatINR(totalAmount)}</td></tr>
            </tbody>
          </table>
          <div style={{ marginTop: '12px', fontSize: '9px', fontStyle: 'italic', color: '#1a6db5' }}>Developed by MC &amp; SONS</div>
        </div>
        <div
          id="pdf-area-sales-no-bal"
          style={{
            position: 'fixed',
            left: '-9999px',
            top: 0,
            width: '210mm',
            minHeight: '297mm',
            padding: '15mm',
            background: '#fff',
            color: '#000',
            fontFamily: 'Arial, sans-serif',
            fontSize: '12px',
            boxSizing: 'border-box',
          }}
        >
          <div style={{ width: '160mm', margin: '0 auto', padding: '15mm 0' }}>
          <header style={{ textAlign: 'center', marginBottom: '10px' }}>
            <h1 style={{ fontSize: '18px', fontWeight: 'bold', margin: '0 0 3px 0' }}>M.C &amp; SONS FISH COMPANY</h1>
            <p style={{ fontSize: '11px', margin: '2px 0' }}>No. 1, Fish Market, Palladam Road,</p>
            <p style={{ fontSize: '11px', margin: '2px 0' }}>Tiruppur - 641604</p>
            <p style={{ fontSize: '11px', margin: '4px 0 0 0' }}>📞 9597833277, 9894089889</p>
          </header>
          <h2 style={{ textAlign: 'center', fontSize: '15px', fontWeight: 'bold', margin: '6px 0' }}>{mode === 'PRODUCT' ? 'Product Report' : mode === 'CUSTOMER_PRODUCT' ? 'Customer Product Report' : 'Sales Report'}</h2>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '8px' }}>
            <div>
              <p style={{ margin: '2px 0' }}><strong>{mode === 'PRODUCT' ? 'Product:' : 'Customer:'}</strong> {mode === 'PRODUCT' ? productName : mode === 'CUSTOMER_PRODUCT' ? `${customerName} | ${productName}` : (customer?.name_ta || customer?.name_en || '-')}</p>
            </div>
            <div style={{ textAlign: 'right' }}>
              {dateRange.from && <p style={{ margin: '2px 0' }}><strong>From:</strong> {format(new Date(dateRange.from), 'dd-MM-yyyy')}</p>}
              {dateRange.to && <p style={{ margin: '2px 0' }}><strong>To:</strong> {format(new Date(dateRange.to), 'dd-MM-yyyy')}</p>}
            </div>
          </div>
          <div style={{ borderTop: '1.5px solid #444', margin: '6px 0 10px' }} />
          <table style={{ width: '100%', borderCollapse: 'collapse', border: '1.5px solid #444', fontSize: '11px', tableLayout: 'fixed' }}>
            <thead>
              <tr>
                <th style={{ border: '1px solid #bbb', padding: '5px 6px', background: '#f4f4f4', fontWeight: 'bold', textAlign: 'left', width: '12%' }}>Date</th>
                <th style={{ border: '1px solid #bbb', padding: '5px 6px', background: '#f4f4f4', fontWeight: 'bold', textAlign: 'left', width: '38%' }}>{mode === 'PRODUCT' ? 'Cust Name' : 'Item'}</th>
                <th style={{ border: '1px solid #bbb', padding: '5px 6px', background: '#f4f4f4', fontWeight: 'bold', textAlign: 'right', width: '15%' }}>Qty</th>
                <th style={{ border: '1px solid #bbb', padding: '5px 6px', background: '#f4f4f4', fontWeight: 'bold', textAlign: 'right', width: '15%' }}>Rate</th>
                <th style={{ border: '1px solid #bbb', padding: '5px 6px', background: '#f4f4f4', fontWeight: 'bold', textAlign: 'right', width: '20%' }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {itemsByDate.map(({ date, items }: { date: string, items: any[] }) =>
                items.map((item: any, itemIndex: number) => (
                  <tr key={`${date}-${item.id}`} style={{ background: itemIndex % 2 === 1 ? '#fafafa' : '#fff' }}>
                    <td style={{ border: '1px solid #bbb', padding: '4px 6px', whiteSpace: 'nowrap' }}>{itemIndex === 0 ? date : ''}</td>
                    <td style={{ border: '1px solid #bbb', padding: '4px 6px' }}>{item.product}</td>
                    <td style={{ border: '1px solid #bbb', padding: '4px 6px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {item.product === 'Delivery' ? '-' : `${item.qty.toFixed(1)} ${item.uom}`}
                    </td>
                    <td style={{ border: '1px solid #bbb', padding: '4px 6px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {item.product === 'Delivery' ? '-' : formatINR(item.rate)}
                    </td>
                    <td style={{ border: '1px solid #bbb', padding: '4px 6px', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap' }}>{formatINR(item.amount)}</td>
                  </tr>
                ))
              )}
              <tr style={{ fontWeight: 'bold', background: '#f0f0f0' }}>
                <td colSpan={2} style={{ border: '1px solid #bbb', padding: '5px 6px' }}>Total</td>
                <td style={{ border: '1px solid #bbb', padding: '5px 6px', textAlign: 'right' }}>{totalQtyString}</td>
                <td style={{ border: '1px solid #bbb', padding: '5px 6px' }}></td>
                <td style={{ border: '1px solid #bbb', padding: '5px 6px', textAlign: 'right' }}></td>
              </tr>
            </tbody>
          </table>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '14px' }}>
            <table style={{ borderCollapse: 'collapse', fontSize: '12px', minWidth: '260px' }}>
              <tbody>
                {[
                  { label: 'NETT AMT', value: formatINR(totalAmount), bold: true },
                ].map(({ label, value, bold }) => (
                  <tr key={label}>
                    <td style={{ padding: '4px 8px', fontWeight: bold ? 'bold' : 600, textAlign: 'left', whiteSpace: 'nowrap', borderBottom: bold ? '1.5px solid #333' : '1px solid #e0e0e0', borderTop: bold ? '1.5px solid #333' : undefined }}>{label}</td>
                    <td style={{ padding: '4px 8px', textAlign: 'center', width: '18px', color: '#555', borderBottom: bold ? '1.5px solid #333' : '1px solid #e0e0e0', borderTop: bold ? '1.5px solid #333' : undefined }}>:</td>
                    <td style={{ padding: '4px 8px', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: bold ? 'bold' : undefined, fontSize: bold ? '13px' : undefined, borderBottom: bold ? '1.5px solid #333' : '1px solid #e0e0e0', borderTop: bold ? '1.5px solid #333' : undefined }}>₹{value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <footer style={{ marginTop: '28px', fontSize: '9px', fontStyle: 'italic', color: '#1a6db5', textAlign: 'left' }}>Developed by MC &amp; SONS</footer>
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
            width: 47%; font-size: 8pt !important; white-space: normal !important;
            word-break: normal !important; overflow-wrap: break-word; padding-right: 2px !important;
          }
          .print-root.rcpt .col-qty    { width: 20%; white-space: nowrap !important; text-align: right !important; }
          .print-root.rcpt .col-rate   { width: 14%; padding-left: 2px !important; }
          .print-root.rcpt .col-amount { width: 19%; padding-left: 2px !important; }
          /* 3-inch (Print 3'): the Main Billing 3-inch column widths, and the
             total line may wrap so nothing is squeezed on the narrow roll. */
          .print-root.rcpt:not(.four-inch) .col-itemname { width: 41.07%; }
          .print-root.rcpt:not(.four-inch) .col-qty      { width: 21.43%; }
          .print-root.rcpt:not(.four-inch) .col-rate     { width: 16.07%; }
          .print-root.rcpt:not(.four-inch) .col-amount   { width: 21.43%; }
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
