import { formatCents } from '@bb/contracts';

/**
 * ORD-2 transactional emails (templates live in the repo). Plain text first, minimal HTML alongside.
 * Every value is escaped; no prices appear in anything a gift recipient could see (emails go to the buyer only,
 * EC-GRO-05). Intimate is out of the MVP, so there is no neutral-subject variant.
 */

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

type Data = Record<string, unknown>;
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const str = (d: Data, k: string) => String(d[k] ?? '');
const num = (d: Data, k: string) => Number(d[k] ?? 0);

function page(title: string, paragraphs: string[], button?: { label: string; url: string }, extra = ''): string {
  return `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#2b1f2e;max-width:560px;margin:auto">
<h1 style="font-size:22px">${esc(title)}</h1>
${paragraphs.map((p) => `<p>${esc(p)}</p>`).join('\n')}
${button ? `<p><a href="${esc(button.url)}" style="background:#b4436c;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">${esc(button.label)}</a></p>` : ''}
${extra}
<p style="color:#7a6a7d;font-size:12px">Brush and Blush</p></body></html>`;
}

interface Line {
  title: string;
  detail: string;
  totalCents: number;
}
interface FileLink {
  title: string;
  pdfUrl: string | null;
  pngUrl: string | null;
}

export const EMAIL_TEMPLATES: Record<string, (d: Data) => RenderedEmail> = {
  'order.confirmation': (d) => {
    const lines = (d.lines as Line[]) ?? [];
    const list = lines.map((l) => `- ${l.title} (${l.detail}): ${formatCents(l.totalCents)}`).join('\n');
    const text = [
      `Thanks for your order ${str(d, 'number')}.`,
      d.hasShipped ? "We're printing your kit now. You'll get a tracking link when it ships." : 'Your files will be ready in a moment.',
      '',
      list,
      '',
      `Subtotal ${formatCents(num(d, 'subtotalCents'))}`,
      num(d, 'discountCents') ? `Discount -${formatCents(num(d, 'discountCents'))}` : '',
      d.hasShipped ? `Shipping ${formatCents(num(d, 'shippingCents'))}` : '',
      `Tax ${formatCents(num(d, 'taxCents'))}`,
      `Total ${formatCents(num(d, 'totalCents'))}`,
      '',
      `View your order: ${str(d, 'orderUrl')}`,
    ]
      .filter((x) => x !== '')
      .join('\n');
    return {
      subject: `Your Brush and Blush order ${str(d, 'number')}`,
      text,
      html: page(`Thanks for your order ${str(d, 'number')}`, text.split('\n').filter(Boolean), { label: 'View your order', url: str(d, 'orderUrl') }),
    };
  },
  'order.files_ready': (d) => {
    const files = (d.files as FileLink[]) ?? [];
    const rows = files.map((f) => `${f.title}\n  PDF: ${f.pdfUrl ?? 'preparing'}${f.pngUrl ? `\n  PNG: ${f.pngUrl}` : ''}`).join('\n');
    const text = `Your files for order ${str(d, 'number')} are ready.\n\n${rows}\n\nLinks work for ${num(d, 'ttlHours')} hours. Need a new one? ${str(d, 'orderUrl')}\nPrint at actual size, no scaling. Home inkjet ink can run under watercolour.`;
    const extra = files
      .map((f) => `<p><strong>${esc(f.title)}</strong><br>${f.pdfUrl ? `<a href="${esc(f.pdfUrl)}">Download PDF</a>` : 'PDF preparing'}${f.pngUrl ? ` · <a href="${esc(f.pngUrl)}">PNG</a>` : ''}</p>`)
      .join('');
    return { subject: 'Your Brush and Blush files are ready', text, html: page('Your files are ready', [`Order ${str(d, 'number')}`], { label: 'Your order', url: str(d, 'orderUrl') }, extra) };
  },
  'order.shipped': (d) => {
    const text = `Order ${str(d, 'number')} is on its way${d.destinationName ? ` to ${str(d, 'destinationName')}` : ''}.\nCarrier: ${str(d, 'carrier')}\nTracking: ${str(d, 'trackingNumber')}\n${str(d, 'trackingUrl')}`;
    return { subject: `Your Brush and Blush order ${str(d, 'number')} has shipped`, text, html: page('Your order has shipped', text.split('\n'), d.trackingUrl ? { label: 'Track your parcel', url: str(d, 'trackingUrl') } : undefined) };
  },
  'order.delivered': (d) => {
    const text = `Order ${str(d, 'number')} was delivered. Enjoy your night in. If anything arrived damaged or missing, report it from your order: ${str(d, 'orderUrl')}`;
    return { subject: `Your Brush and Blush order ${str(d, 'number')} was delivered`, text, html: page('Delivered', [text], { label: 'Your order', url: str(d, 'orderUrl') }) };
  },
  'order.cancelled': (d) => {
    const text = `Order ${str(d, 'number')} is cancelled. We've refunded ${formatCents(num(d, 'refundCents'))} to your original payment method; banks take 5 to 10 days to show it.`;
    return { subject: `Your Brush and Blush order ${str(d, 'number')} is cancelled`, text, html: page('Order cancelled', [text]) };
  },
  'order.refunded': (d) => {
    const text = `We've refunded ${formatCents(num(d, 'refundCents'))} for order ${str(d, 'number')}. ${str(d, 'reason')}`;
    return { subject: `Refund for your Brush and Blush order ${str(d, 'number')}`, text, html: page('Refund issued', [text]) };
  },
  'order.problem_received': (d) => {
    const text = `We've got your report for order ${str(d, 'number')} and will reply within one business day with a reprint or a refund.`;
    return { subject: `We're on it: order ${str(d, 'number')}`, text, html: page('Thanks for telling us', [text]) };
  },
  'shipment.address_problem': (d) => {
    const text = `The carrier couldn't deliver part of order ${str(d, 'number')} to the address we have. Please check it here and we'll send it again: ${str(d, 'orderUrl')}. The rest of your order isn't affected.`;
    return { subject: `Please check an address for order ${str(d, 'number')}`, text, html: page('Please check the address', [text], { label: 'Fix the address', url: str(d, 'orderUrl') }) };
  },
  'events.enquiry_received': (d) => {
    const text = `Thanks ${str(d, 'name')}. We've got your event request for ${num(d, 'headCount')} people and will reply within one business day.`;
    return { subject: 'Your Brush and Blush event request', text, html: page('Thanks for your event request', [text]) };
  },
  'support.alert': (d) => {
    const text = `${str(d, 'title')}\n\n${str(d, 'detail')}`;
    return { subject: `[Brush and Blush support] ${str(d, 'title')}`, text, html: page(str(d, 'title'), [str(d, 'detail')]) };
  },
};

export function renderEmail(template: string, data: Data): RenderedEmail {
  const t = EMAIL_TEMPLATES[template];
  if (!t) throw new Error(`unknown email template ${template}`);
  return t(data);
}
