/**
 * @vitest-environment jsdom
 */
// Self-contained (environment + setup) so it also passes under the root `vitest run`.
import '../../test/setup';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DesignTile } from '../DesignTile';

describe('DesignTile', () => {
  it('renders a link with the title and descriptive alt text (CAT-4, NFR-3)', () => {
    render(
      <DesignTile
        title="Sunset pier walk"
        href="/designs/sunset-pier-walk"
        imageSrc="/p.webp"
        imageAlt="Outline of a couple walking on a pier at sunset"
        price={<span>From $9</span>}
      />,
    );
    const link = screen.getByRole('link', { name: /sunset pier walk/i });
    expect(link).toHaveAttribute('href', '/designs/sunset-pier-walk');
    expect(screen.getByRole('img', { name: 'Outline of a couple walking on a pier at sunset' })).toBeInTheDocument();
    expect(screen.getByText('From $9')).toBeInTheDocument();
  });

  it('uses a custom router link when renderLink is given', () => {
    render(
      <DesignTile
        title="Sunset pier walk"
        href="/designs/sunset-pier-walk"
        imageAlt="Outline"
        renderLink={(p) => (
          <a data-testid="router-link" href={p.href} className={p.className}>
            {p.children}
          </a>
        )}
      />,
    );
    expect(screen.getByTestId('router-link')).toHaveAttribute('href', '/designs/sunset-pier-walk');
  });

  it('shows a "Preview unavailable" placeholder when the image fails (STO-5)', async () => {
    render(<DesignTile title="Rocket ride" imageSrc="/broken.webp" imageAlt="Outline of a rocket" />);
    const img = screen.getByRole('img', { name: 'Outline of a rocket' });
    img.dispatchEvent(new Event('error'));
    expect(await screen.findByRole('img', { name: 'Preview unavailable' })).toBeInTheDocument();
  });

  describe('blur="discreet" (optional, post-MVP)', () => {
    const props = {
      title: 'Real title',
      neutralTitle: 'Art print, design 4821',
      href: '/d/4821',
      imageSrc: '/p.webp',
      imageAlt: 'Illustrated design',
    };

    it('hides the real title, blurs the image and is not a link until revealed', () => {
      render(<DesignTile {...props} blur="discreet" />);
      expect(screen.queryByText('Real title')).not.toBeInTheDocument();
      expect(screen.getByText('Art print, design 4821')).toBeInTheDocument();
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
      expect(screen.getByRole('img')).toHaveClass('blur-xl');
    });

    it('reveals on tap, moves focus to Hide, and can be hidden again', async () => {
      const user = userEvent.setup();
      const onReveal = vi.fn();
      render(<DesignTile {...props} blur="discreet" onReveal={onReveal} />);

      await user.click(screen.getByRole('button', { name: /tap to show/i }));
      expect(onReveal).toHaveBeenCalledOnce();
      expect(screen.getByText('Real title')).toBeInTheDocument();
      expect(screen.getByRole('img')).not.toHaveClass('blur-xl');
      expect(screen.getByRole('link')).toHaveAttribute('href', '/d/4821');
      const hide = screen.getByRole('button', { name: 'Hide Real title' });
      expect(hide).toHaveFocus();

      await user.click(hide);
      expect(screen.queryByText('Real title')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /tap to show/i })).toHaveFocus();
    });

    it('does not persist the reveal across mounts', async () => {
      const user = userEvent.setup();
      const { unmount } = render(<DesignTile {...props} blur="discreet" />);
      await user.click(screen.getByRole('button', { name: /tap to show/i }));
      unmount();
      render(<DesignTile {...props} blur="discreet" />);
      expect(screen.queryByText('Real title')).not.toBeInTheDocument();
    });
  });
});
