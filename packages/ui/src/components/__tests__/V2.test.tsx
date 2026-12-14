/**
 * @vitest-environment jsdom
 */
// Sunday Studio v2 components (2026-12-13). Self-contained so it also passes under the root `vitest run`.
import '../../test/setup';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Accordion } from '../Accordion';
import { Button, buttonClasses } from '../Button';
import { Carousel } from '../Carousel';
import { Dialog } from '../Dialog';
import { ImageFrame } from '../ImageFrame';
import { AnnouncementBar, Divider, FeatureBand, SectionHeader } from '../Layout';
import { Reveal } from '../Reveal';
import { SegmentedControl } from '../SegmentedControl';
import { Sheet } from '../Sheet';
import { SwatchGroup } from '../SwatchGroup';
import { Tabs } from '../Tabs';

beforeAll(() => {
  // jsdom lacks these; embla and motion's inView use them.
  class RO {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  class IO {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  }
  vi.stubGlobal('ResizeObserver', RO);
  vi.stubGlobal('IntersectionObserver', IO);
  if (!window.matchMedia)
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
});

describe('Button variants', () => {
  it('keeps v1 variants and adds outline, link, inverse', () => {
    for (const v of ['primary', 'secondary', 'ghost', 'danger', 'outline', 'link', 'inverse', 'outline-inverse'] as const) {
      expect(buttonClasses({ variant: v })).toBeTruthy();
    }
    expect(buttonClasses({ variant: 'inverse' })).toContain('ring-on-dusk');
    expect(buttonClasses({ variant: 'link' })).not.toContain('min-h-tap');
  });
  it('is busy and disabled while loading', () => {
    render(<Button loading>Pay</Button>);
    expect(screen.getByRole('button', { name: /pay/i })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: /pay/i })).toBeDisabled();
  });
});

describe('SectionHeader / FeatureBand / Divider / AnnouncementBar', () => {
  it('renders eyebrow, heading at the chosen level and action', () => {
    render(<SectionHeader eyebrow="The couples collection" title="Paint something together" as="h1" size="display-xl" action={<a href="/couples">View all</a>} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Paint something together' })).toHaveClass('text-display-xl');
    expect(screen.getByText('The couples collection')).toHaveClass('uppercase');
    expect(screen.getByRole('link', { name: 'View all' })).toBeInTheDocument();
  });
  it('marks dusk bands so text defaults to cream', () => {
    const { container } = render(<FeatureBand title="Make a custom outline" />);
    expect(container.querySelector('[data-surface="dusk"]')).not.toBeNull();
    expect(screen.getByRole('heading', { level: 2 })).toHaveClass('text-on-dusk');
  });
  it('ornament divider is a single separator', () => {
    render(<Divider variant="ornament" />);
    expect(screen.getAllByRole('separator')).toHaveLength(1);
  });
  it('announcement bar shows its message', () => {
    render(<AnnouncementBar>Free shipping over $60</AnnouncementBar>);
    expect(screen.getByText('Free shipping over $60')).toBeInTheDocument();
  });
});

describe('ImageFrame', () => {
  it('uses alt text and a caption figure', () => {
    render(<ImageFrame src="/hero.webp" alt="A couple painting at a kitchen table" caption="The Sunday kit" priority />);
    const img = screen.getByRole('img', { name: 'A couple painting at a kitchen table' });
    expect(img).toHaveAttribute('loading', 'eager');
    expect(screen.getByText('The Sunday kit').tagName).toBe('FIGCAPTION');
  });
  it('falls back gracefully when the image fails (STO-5)', async () => {
    render(<ImageFrame src="/x.webp" alt="Outline" />);
    screen.getByRole('img', { name: 'Outline' }).dispatchEvent(new Event('error'));
    expect(await screen.findByRole('img', { name: 'Image unavailable' })).toBeInTheDocument();
  });
});

describe('Sheet (Radix Dialog)', () => {
  function Harness({ withRef = false }: { withRef?: boolean }) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLButtonElement>(null);
    return (
      <>
        <button onClick={() => setOpen(true)}>Open filters</button>
        <Sheet open={open} onClose={() => setOpen(false)} title="Filters" description="Narrow the list" initialFocusRef={withRef ? ref : undefined} footer={<button ref={ref}>Show 42 designs</button>}>
          <button>Watercolour</button>
        </Sheet>
      </>
    );
  }
  it('opens as a labelled modal dialog, focuses the first body control, closes on Escape and restores focus', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open filters' }));
    const dialog = await screen.findByRole('dialog', { name: 'Filters' });
    expect(dialog).toHaveAccessibleDescription('Narrow the list');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Watercolour' })).toHaveFocus());
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Open filters' })).toHaveFocus();
  });
  it('honours initialFocusRef and the close button', async () => {
    const user = userEvent.setup();
    render(<Harness withRef />);
    await user.click(screen.getByRole('button', { name: 'Open filters' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Show 42 designs' })).toHaveFocus());
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

describe('Dialog', () => {
  it('alertdialog has no close button and shows actions', () => {
    render(<Dialog open onClose={() => {}} title="Remove this design?" role="alertdialog" footer={<button>Remove</button>} />);
    expect(screen.getByRole('alertdialog', { name: 'Remove this design?' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
  });
});

describe('Tabs', () => {
  it('switches panels with the keyboard', async () => {
    const user = userEvent.setup();
    render(
      <Tabs
        label="Design details"
        items={[
          { value: 'details', label: 'Details', content: <p>Printed on 300 gsm paper</p> },
          { value: 'kit', label: "What's in the kit", content: <p>Two brushes</p> },
        ]}
      />,
    );
    expect(screen.getByRole('tablist', { name: 'Design details' })).toBeInTheDocument();
    expect(screen.getByText('Printed on 300 gsm paper')).toBeVisible();
    await user.click(screen.getByRole('tab', { name: 'Details' }));
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: "What's in the kit" })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Two brushes')).toBeInTheDocument();
  });
});

describe('Accordion', () => {
  it('expands an item and exposes the heading level', async () => {
    const user = userEvent.setup();
    render(<Accordion headingLevel={3} items={[{ value: 'ship', title: 'How long is shipping?', content: 'Three to five days.' }]} />);
    const trigger = screen.getByRole('button', { name: 'How long is shipping?' });
    expect(trigger.closest('h3')).not.toBeNull();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Three to five days.')).toBeInTheDocument();
  });
});

describe('SegmentedControl', () => {
  it('is a labelled single-choice group that never empties', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SegmentedControl label="View" value="grid" onValueChange={onChange} options={[{ value: 'grid', label: 'Grid' }, { value: 'list', label: 'List' }]} />);
    expect(screen.getByRole('radiogroup', { name: 'View' })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Grid' }));
    expect(onChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole('radio', { name: 'List' }));
    expect(onChange).toHaveBeenCalledWith('list');
  });
});

describe('SwatchGroup (colours are named, PRD §17)', () => {
  it('names every swatch and reports the choice', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <SwatchGroup
        label="Palette"
        value="rose"
        onValueChange={onChange}
        swatches={[
          { value: 'rose', name: 'Dusty rose', hex: '#C97A7B' },
          { value: 'sage', name: 'Sage green', hex: '#7F9E84' },
        ]}
      />,
    );
    expect(screen.getByRole('radiogroup', { name: 'Palette' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Dusty rose' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Sage green')).toBeVisible();
    await user.click(screen.getByRole('radio', { name: 'Sage green' }));
    expect(onChange).toHaveBeenCalledWith('sage');
  });
});

describe('Carousel', () => {
  it('is a labelled carousel region with numbered slides', () => {
    render(
      <Carousel label="Featured couples designs">
        <div>One</div>
        <div>Two</div>
        <div>Three</div>
      </Carousel>,
    );
    expect(screen.getByRole('region', { name: 'Featured couples designs' })).toHaveAttribute('aria-roledescription', 'carousel');
    expect(screen.getByRole('group', { name: '2 of 3' })).toHaveTextContent('Two');
    expect(screen.getByRole('button', { name: 'Next slides' })).toBeInTheDocument();
  });
});

describe('Reveal', () => {
  it('renders content in the DOM immediately', () => {
    render(
      <Reveal trigger="mount">
        <h2>Gift a Sunday</h2>
      </Reveal>,
    );
    expect(screen.getByRole('heading', { name: 'Gift a Sunday' })).toBeInTheDocument();
  });
});
