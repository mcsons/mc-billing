/**
 * Share a printed receipt/report (#print-area) as a PNG picture, in exactly the
 * normal print format, through the browser share dialog (Windows Share on
 * desktop, share sheet on phones). Falls back to download + WhatsApp.
 *
 * The receipt is copied off to one side (under the page, so it is not seen) at
 * its own size, without the 4-inch CSS zoom, and drawn by the browser itself
 * (foreignObject), so the picture looks the same as the print preview.
 */
export type ShareImageResult = 'shared' | 'downloaded' | 'cancelled' | 'needs-tap';

/**
 * The browser only opens the share dialog within a few seconds of a click.
 * Making a long report's picture can take longer, so the share is refused
 * (NotAllowedError). The finished picture is then kept here and shared by a
 * second click (sharePendingImage) instead of being downloaded.
 */
let pendingShare: ShareData | null = null;

export async function sharePendingImage(): Promise<ShareImageResult> {
  const data = pendingShare;
  if (!data) return 'cancelled';
  try {
    await navigator.share(data);
    pendingShare = null;
    return 'shared';
  } catch (err: any) {
    if (err?.name === 'AbortError') { pendingShare = null; return 'cancelled'; }
    throw err;
  }
}

export async function sharePrintAreaAsImage(opts: {
  printArea: HTMLElement;
  /** Classes of the print root that styles the receipt, e.g. 'print-root rcpt four-inch'. */
  rootClass: string;
  fileName: string;
  phone?: string;
  title?: string;
  text?: string;
  /** Called right after the copy is taken (e.g. to switch the page back to its own layout). */
  afterCopy?: () => void;
}): Promise<ShareImageResult> {
  const { printArea, rootClass, fileName, phone, title, text, afterCopy } = opts;

  const holder = document.createElement('div');
  holder.className = rootClass;
  holder.id = 'share-image-holder';
  holder.style.cssText =
    // Large bottom padding = spare room in case the picture lays out taller;
    // the empty space is trimmed off afterwards.
    'position:fixed;left:0;top:0;z-index:-1;zoom:1;--receipt-left:0mm;padding:0 3mm 60mm;' +
    'width:calc(var(--receipt-width) + 6mm);max-width:none;background:#ffffff;color:#000000;';
  holder.style.setProperty('margin', '0', 'important'); // beats the preview's centring margin
  const copy = printArea.cloneNode(true) as HTMLElement;
  // No scrollbars in the picture: table wrappers are overflow:auto.
  copy.querySelectorAll('.print-table').forEach((t) => {
    if (t.parentElement) t.parentElement.style.overflow = 'visible';
  });
  holder.appendChild(copy);
  document.body.appendChild(holder);
  afterCopy?.();

  try {
    // Images must be inline data for the browser-drawn copy: embed them.
    await Promise.all(Array.from(copy.querySelectorAll('img')).map(async (img) => {
      try {
        const blob = await (await fetch(img.src)).blob();
        img.src = await new Promise<string>((res) => {
          const r = new FileReader();
          r.onload = () => res(String(r.result));
          r.readAsDataURL(blob);
        });
        await img.decode().catch(() => {});
      } catch {
        img.remove();
      }
    }));

    const html2canvas = (await import('html2canvas')).default;
    const canvas = await html2canvas(holder, {
      scale: 3,
      foreignObjectRendering: true,
      backgroundColor: '#ffffff',
      logging: false,
      // In the copy html2canvas draws, show only the receipt.
      onclone: (doc) => {
        Array.from(doc.body.children).forEach((el) => {
          if ((el as HTMLElement).id !== 'share-image-holder') (el as HTMLElement).style.display = 'none';
        });
        const h = doc.getElementById('share-image-holder');
        if (!h) return;
        h.style.zIndex = '2147483647';
        // html2canvas fixes every element's height in px from this page's layout.
        // If the picture draws text (e.g. Tamil) a little taller, fixed heights make
        // the last rows run over the totals. Let heights follow the content instead.
        [h, ...Array.from(h.querySelectorAll<HTMLElement>('*'))].forEach((el) => {
          if (el.tagName === 'IMG') return;
          el.style.height = 'auto';
          el.style.blockSize = 'auto';
        });
      },
    });
    const blob: Blob | null = await new Promise((resolve) => trimBottom(canvas).toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Image could not be created');
    const file = new File([blob], fileName, { type: 'image/png' });

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title, text, files: [file] });
        return 'shared';
      } catch (err: any) {
        if (err?.name === 'AbortError') return 'cancelled'; // user closed the share dialog
        if (err?.name === 'NotAllowedError') { // click too long ago: ask for one more tap
          pendingShare = { title, text, files: [file] };
          return 'needs-tap';
        }
        console.warn('Web Share API failed, using fallback:', err);
      }
    }

    // Fallback: download the image + open WhatsApp
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    const digits = (phone || '').replace(/\D/g, '');
    setTimeout(() => {
      URL.revokeObjectURL(url);
      window.open(digits ? `https://wa.me/${digits}` : 'https://wa.me/', '_blank');
    }, 400);
    return 'downloaded';
  } finally {
    holder.remove();
  }
}

/** Cuts the empty white space off the bottom, leaving a small margin. */
function trimBottom(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const { width, height } = canvas;
  const data = ctx.getImageData(0, 0, width, height).data;
  let last = 0;
  for (let y = height - 1; y >= 0 && !last; y--) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245) { last = y; break; }
    }
  }
  const margin = Math.round(width * 0.06); // about 5mm on a 4-inch receipt
  const newH = Math.min(height, last + margin);
  if (!last || newH >= height) return canvas;
  const out = document.createElement('canvas');
  out.width = width;
  out.height = newH;
  out.getContext('2d')!.drawImage(canvas, 0, 0);
  return out;
}
