import { useCallback, useEffect, useRef, useState } from 'react';
import type { ConfigField, QuoteRequest, QuoteResponse } from '@bb/contracts';
import { commerceApi } from '../../lib/commerce';
import { quoteRequestFrom } from './builderLogic';

/**
 * One scene's live quote (CFG-1..6). Every change re-asks the server with the whole selection plus the patch; the
 * touched field wins and the server moves anything else (adjustments). Out-of-order answers are dropped.
 */
export function useSceneQuote(designId: string, initial: QuoteRequest | null) {
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const latest = useRef<QuoteResponse | null>(null);
  latest.current = quote;

  const ask = useCallback(
    async (patch: QuoteRequest, touched?: ConfigField) => {
      const mine = ++seq.current;
      setPending(true);
      setError(null);
      try {
        const q = await commerceApi.quote(designId, { ...quoteRequestFrom(latest.current?.selection ?? null, patch), touched });
        if (mine === seq.current) setQuote(q);
      } catch (e) {
        if (mine === seq.current) setError(e instanceof Error ? e.message : 'Something went wrong');
      } finally {
        if (mine === seq.current) setPending(false);
      }
    },
    [designId],
  );

  useEffect(() => {
    latest.current = null;
    setQuote(null);
    void ask(initial ?? {});
    // The initial request is read once per design.
  }, [designId]);

  return { quote, pending, error, ask };
}
