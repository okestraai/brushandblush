import {
  CUSTOM_ROUTES,
  type CropCheckResponse,
  type CropRect,
  type CustomConfigDto,
  type CustomDesignDto,
  type CustomOrientation,
  type CustomRefusalCode,
  type CustomUploadDto,
  type DesignDetail,
  type DetailLevel,
  type MyCustomDto,
  type PickVariantResponse,
} from '@bb/contracts';
import { HttpError, http, refreshSession } from '../../lib/http';

/** Custom outlines client (flows/custom.md §16). Cookies carry the session; nothing here touches tokens. */
export const customApi = {
  /** Public. A failed fetch reads as "off" (custom.md §13: never show the upload on doubt). */
  config: () => http<CustomConfigDto>(CUSTOM_ROUTES.config).catch(() => null),
  upload: (id: string) => http<CustomUploadDto>(CUSTOM_ROUTES.upload(id)),
  cropCheck: (id: string, rect: CropRect, orientation: CustomOrientation) => http<CropCheckResponse>(CUSTOM_ROUTES.cropCheck(id), { method: 'POST', json: { rect, orientation } }),
  convert: (id: string, rect: CropRect, orientation: CustomOrientation, detailLevel: DetailLevel) =>
    http<CustomUploadDto>(CUSTOM_ROUTES.conversions(id), { method: 'POST', json: { rect, orientation, detailLevel } }),
  retry: (id: string, jobId: string) => http<CustomUploadDto>(CUSTOM_ROUTES.retry(id, jobId), { method: 'POST' }),
  pick: (id: string, jobId: string, variant: number) => http<PickVariantResponse>(CUSTOM_ROUTES.pick(id), { method: 'POST', json: { jobId, variant } }),
  deletePhoto: (id: string) => http<CustomUploadDto>(CUSTOM_ROUTES.upload(id), { method: 'DELETE' }),
  mine: () => http<MyCustomDto>(CUSTOM_ROUTES.mine),
  design: (id: string) => http<CustomDesignDto>(CUSTOM_ROUTES.design(id)),
  detail: (id: string) => http<DesignDetail>(CUSTOM_ROUTES.designDetail(id)),
  rename: (id: string, title: string) => http<CustomDesignDto>(CUSTOM_ROUTES.design(id), { method: 'PATCH', json: { title } }),
};

export interface UploadHandle {
  promise: Promise<CustomUploadDto>;
  cancel: () => void;
}

/** Multipart upload with progress (XHR: fetch has no upload progress). Retries once after a session refresh. */
export function uploadPhoto(file: File, consentVersion: string, onProgress: (pct: number) => void): UploadHandle {
  let xhr: XMLHttpRequest | null = null;
  let cancelled = false;
  const send = () =>
    new Promise<CustomUploadDto>((resolve, reject) => {
      xhr = new XMLHttpRequest();
      xhr.open('POST', CUSTOM_ROUTES.uploads);
      xhr.withCredentials = true;
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
      xhr.onerror = () => reject(new HttpError(0, 'network', 'The upload stopped. Check your connection and try again.'));
      xhr.onabort = () => reject(new HttpError(0, 'cancelled', 'Upload cancelled'));
      xhr.onload = () => {
        const body = (() => {
          try {
            return JSON.parse(xhr!.responseText);
          } catch {
            return null;
          }
        })();
        if (xhr!.status >= 200 && xhr!.status < 300) resolve(body as CustomUploadDto);
        else reject(new HttpError(xhr!.status, body?.code ?? 'error', body?.message ?? 'The upload stopped. Check your connection and try again.', body?.details));
      };
      const form = new FormData();
      form.append('consent', 'true');
      form.append('consentVersion', consentVersion);
      form.append('photo', file);
      xhr.send(form);
    });
  const promise = send().catch(async (e: unknown) => {
    if (!cancelled && e instanceof HttpError && e.status === 401 && (await refreshSession())) return send();
    throw e;
  });
  return {
    promise,
    cancel: () => {
      cancelled = true;
      xhr?.abort();
    },
  };
}

/** Refusal screens keyed by refusalCode (custom.md §6). The client never infers a reason. */
export const REFUSALS: Record<CustomRefusalCode, { title: string; body: string; actions: Array<'another' | 'tips' | 'rules' | 'contact'> }> = {
  too_small: { title: 'This photo is too small to print', body: 'It would come out blurry even at 5×7. Try the original photo rather than a screenshot or a copy from a chat app.', actions: ['another'] },
  no_subject: { title: "We couldn't get clean lines from this one", body: "We couldn't find a clear subject. Photos in good light with a clear subject work best.", actions: ['another', 'tips'] },
  blurry: { title: "We couldn't get clean lines from this one", body: 'It looks a little blurry. Photos in good light with a clear subject work best.', actions: ['another', 'tips'] },
  too_dark: { title: "We couldn't get clean lines from this one", body: "It's quite dark. Photos in good light with a clear subject work best.", actions: ['another', 'tips'] },
  screenshot: { title: "Screenshots don't convert well", body: 'Use the original photo from your camera roll instead.', actions: ['another'] },
  public_figure: { title: "We can't make this one", body: "Photos of famous people, logos, cartoon characters and other people's artwork can't be turned into outlines.", actions: ['another'] },
  logo_or_character: { title: "We can't make this one", body: "Photos of famous people, logos, cartoon characters and other people's artwork can't be turned into outlines.", actions: ['another'] },
  artwork: { title: "We can't make this one", body: "Photos of famous people, logos, cartoon characters and other people's artwork can't be turned into outlines.", actions: ['another'] },
  policy: { title: "We can't make this one", body: "This photo doesn't meet our photo rules, so we haven't converted it. We only make outlines from everyday, non-sexual photos.", actions: ['rules', 'another'] },
  generic: { title: "We couldn't process this photo", body: "We're not able to make an outline from it. If you think that's a mistake, contact us.", actions: ['contact'] },
  rate_limited: { title: "Let's pause for today", body: "You've tried several photos that we couldn't use. You can try again tomorrow, or contact us if you need help.", actions: ['contact'] },
};

export const STEPS = ['Photo', 'Check', 'Crop', 'Style', 'Pick'];

export const DETAIL_OPTIONS: Array<{ value: DetailLevel; title: string; description: string; meta: string }> = [
  { value: 'simple', title: 'Simple', description: 'Bold lines, big shapes. Relaxed, about an hour.', meta: 'About 40 areas to colour' },
  { value: 'medium', title: 'Medium', description: 'Balanced detail. A proper evening.', meta: 'About 90 areas' },
  { value: 'intricate', title: 'Intricate', description: 'Fine lines and texture. For patient hands.', meta: '180+ areas' },
];
