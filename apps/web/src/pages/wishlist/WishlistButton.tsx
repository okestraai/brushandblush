import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Heart } from 'lucide-react';
import { IconButton } from '@bb/ui';
import { useWishlistStore } from './store';

/**
 * CAT-9 heart (design page and tiles). Signed-out visitors go to sign in and come back (interim until commerce ships
 * the sign-in sheet, ui-review 4.2). Status is announced in an sr-only live region (no layout shift).
 */
export function WishlistButton({ designId, title, size = 'md' }: { designId: string; title: string; size?: 'sm' | 'md' }) {
  const { ids, status, load, toggle } = useWishlistStore();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    void load();
  }, [load]);
  const saved = ids.has(designId);

  const onClick = async () => {
    setBusy(true);
    try {
      const ok = await toggle(designId);
      if (!ok) navigate(`/sign-in?next=${encodeURIComponent(location.pathname + location.search)}`);
      else setNote(saved ? 'Removed from your wishlist' : 'Saved to your wishlist');
    } catch {
      setNote('Couldn’t update your wishlist. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <IconButton
        label={saved ? `Remove ${title} from wishlist` : `Save ${title} to wishlist`}
        pressed={saved}
        size={size}
        disabled={busy || status === 'loading'}
        onClick={onClick}
        icon={<Heart aria-hidden className={`h-5 w-5 ${saved ? 'fill-current text-primary' : ''}`} />}
      />
      <span role="status" aria-live="polite" className="sr-only">
        {note}
      </span>
    </>
  );
}
