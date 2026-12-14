import { ImagePlus } from 'lucide-react';
import { useId, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { cn, focusRing } from '../utils/cn';

/**
 * FileDrop: choose or drop image files. Custom photo upload (one file, JPEG/PNG/HEIC/WebP, 25 MB, CUS-1) and
 * review photos (up to 4, JPEG/PNG/WebP, 8 MB, CAT-10).
 *
 * The whole area is one button that opens the OS picker (no `capture`, so phones offer library and camera).
 * Drag and drop works on desktop. Files are checked here for type, size and count so customers get an
 * instant, specific message; the server repeats every check and detects type from content (NFR-7).
 * Accepted files go to `onFiles`; rejected ones are listed under the area (role="alert") and passed to `onReject`.
 *
 * Spec: docs/design/flows/custom.md §4, flows/reviews-and-wishlists.md A2.
 */
export type FileRejectReason = 'type' | 'size' | 'count' | 'empty';
export interface FileRejection {
  file: File;
  reason: FileRejectReason;
  message: string;
}

export interface FileDropProps {
  label: ReactNode;
  hint?: ReactNode;
  /** Allowed MIME types. Matched by MIME or, when the browser reports none (common for HEIC), by extension. */
  accept: string[];
  /** Extensions used when the MIME type is empty, e.g. ['.heic', '.heif']. Derived from `accept` when omitted. */
  extensions?: string[];
  maxBytes: number;
  multiple?: boolean;
  /** With `multiple`: how many files in total (including `currentCount`). */
  maxFiles?: number;
  /** Files already chosen (for the count limit). */
  currentCount?: number;
  onFiles: (files: File[]) => void;
  onReject?: (rejections: FileRejection[]) => void;
  /** Override the default customer copy. */
  messages?: Partial<Record<FileRejectReason, (file: File, limit: number) => string>>;
  disabled?: boolean;
  className?: string;
}

const EXT_BY_MIME: Record<string, string[]> = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'image/heic': ['.heic'],
  'image/heif': ['.heif'],
};

const mb = (bytes: number) => Math.round((bytes / (1024 * 1024)) * 10) / 10;

const defaultMessages: Record<FileRejectReason, (file: File, limit: number) => string> = {
  type: (f) => `${f.name}: that file type won't work. Choose a photo in one of the formats listed.`,
  size: (f, limit) => `${f.name} is ${mb(f.size)} MB. The limit is ${mb(limit)} MB.`,
  count: (_f, limit) => (limit === 1 ? "One photo at a time. We've kept the first one." : `Up to ${limit} photos.`),
  empty: (f) => `We couldn't read ${f.name}. Try choosing it again.`,
};

export function FileDrop({
  label,
  hint,
  accept,
  extensions,
  maxBytes,
  multiple = false,
  maxFiles,
  currentCount = 0,
  onFiles,
  onReject,
  messages,
  disabled,
  className,
}: FileDropProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const [dragging, setDragging] = useState(false);
  const [errors, setErrors] = useState<FileRejection[]>([]);
  const exts = extensions ?? accept.flatMap((m) => EXT_BY_MIME[m] ?? []);
  const limit = multiple ? (maxFiles ?? Infinity) : 1;
  const msg = { ...defaultMessages, ...messages };

  const handle = (list: FileList | File[] | null) => {
    const files = Array.from(list ?? []);
    if (files.length === 0) return;
    const accepted: File[] = [];
    const rejected: FileRejection[] = [];
    const room = Math.max(0, limit - currentCount);
    for (const file of files) {
      const lower = file.name.toLowerCase();
      const typeOk = file.type ? accept.includes(file.type) : exts.some((e) => lower.endsWith(e));
      let reason: FileRejectReason | null = null;
      if (file.size === 0) reason = 'empty';
      else if (!typeOk) reason = 'type';
      else if (file.size > maxBytes) reason = 'size';
      else if (accepted.length >= room) reason = 'count';
      if (reason) rejected.push({ file, reason, message: msg[reason](file, reason === 'size' ? maxBytes : limit) });
      else accepted.push(file);
    }
    // One count message is enough, however many files overflowed.
    const shown = rejected.filter((r, i) => r.reason !== 'count' || rejected.findIndex((x) => x.reason === 'count') === i);
    setErrors(shown);
    if (rejected.length) onReject?.(rejected);
    if (accepted.length) onFiles(accepted);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!disabled) handle(e.dataTransfer.files);
  };

  return (
    <div className={className}>
      <button
        type="button"
        disabled={disabled}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          'flex min-h-[180px] w-full flex-col items-center justify-center gap-2 rounded-card border-[1.5px] border-dashed p-6 text-center',
          'transition-[border-color,background-color,box-shadow] duration-base ease-out disabled:cursor-not-allowed disabled:opacity-50',
          dragging ? 'border-primary bg-primary-soft/50 shadow-e2' : 'border-line-strong bg-surface hover:border-primary hover:bg-rose-50',
          focusRing,
        )}
      >
        <span aria-hidden className="mb-1 flex h-14 w-14 items-center justify-center rounded-full bg-primary-soft/70 text-primary">
          <ImagePlus className="h-6 w-6" strokeWidth={1.5} />
        </span>
        <span className="font-display text-h3 font-normal text-ink">{label}</span>
        {hint && (
          <span id={`${id}-hint`} className="text-small text-ink-muted">
            {hint}
          </span>
        )}
      </button>
      <input
        ref={inputRef}
        type="file"
        hidden
        tabIndex={-1}
        aria-hidden
        data-testid="file-input"
        accept={[...accept, ...exts].join(',')}
        multiple={multiple}
        onChange={(e) => {
          handle(e.target.files);
          e.target.value = '';
        }}
      />
      {errors.length > 0 && (
        <ul role="alert" className="mt-2 space-y-1 text-small text-danger">
          {errors.map((r, i) => (
            <li key={`${r.file.name}-${i}`}>{r.message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
