/**
 * @vitest-environment jsdom
 */
// Self-contained (environment + setup) so it also passes under the root `vitest run`.
import '../../test/setup';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { AddressCard } from '../AddressCard';
import { FileDrop } from '../FileDrop';
import { ImageCompare } from '../ImageCompare';
import { ProgressBar } from '../ProgressBar';
import { QuantityStepper } from '../QuantityStepper';
import { StarRating } from '../StarRating';
import { Stepper } from '../Stepper';

function Copies({ onChange = vi.fn(), onExceedMax = vi.fn(), initial = 2 }: { onChange?: (n: number) => void; onExceedMax?: (n: number) => void; initial?: number }) {
  const [v, setV] = useState(initial);
  return (
    <QuantityStepper
      label="Copies"
      value={v}
      onChange={(n) => {
        setV(n);
        onChange(n);
      }}
      min={1}
      max={30}
      decrementLabel="Fewer copies"
      incrementLabel="More copies"
      maxReason="More than 30 copies? Tell us about your event."
      onExceedMax={onExceedMax}
    />
  );
}

describe('QuantityStepper (copies control, CFG-7)', () => {
  it('is a labelled number input with named −/+ buttons', async () => {
    const onChange = vi.fn();
    render(<Copies onChange={onChange} />);
    expect(screen.getByRole('spinbutton', { name: 'Copies' })).toHaveValue(2);
    await userEvent.click(screen.getByRole('button', { name: 'More copies' }));
    expect(onChange).toHaveBeenLastCalledWith(3);
    await userEvent.click(screen.getByRole('button', { name: 'Fewer copies' }));
    await userEvent.click(screen.getByRole('button', { name: 'Fewer copies' }));
    expect(onChange).toHaveBeenLastCalledWith(1);
    expect(screen.getByRole('button', { name: 'Fewer copies' })).toBeDisabled();
  });

  it('clamps typed values on blur, reports typing above max (events form) and explains the limit', async () => {
    const onExceedMax = vi.fn();
    render(<Copies onExceedMax={onExceedMax} />);
    const input = screen.getByRole('spinbutton', { name: 'Copies' });
    await userEvent.clear(input);
    await userEvent.type(input, '45');
    fireEvent.blur(input);
    expect(onExceedMax).toHaveBeenCalledWith(45);
    expect(input).toHaveValue(30);
    const plus = screen.getByRole('button', { name: 'More copies' });
    expect(plus).toBeDisabled();
    expect(plus).toHaveAccessibleDescription('More than 30 copies? Tell us about your event.');
  });

  it('restores the last valid value when the field is left empty', async () => {
    render(<Copies />);
    const input = screen.getByRole('spinbutton', { name: 'Copies' });
    await userEvent.clear(input);
    fireEvent.blur(input);
    expect(input).toHaveValue(2);
  });
});

describe('Stepper', () => {
  it('marks the current step and announces finished ones', () => {
    render(<Stepper label="Custom outline progress" steps={['Photo', 'Check', 'Crop', 'Style', 'Pick']} current={2} />);
    const nav = screen.getByRole('navigation', { name: 'Custom outline progress' });
    const items = nav.querySelectorAll('li');
    expect(items).toHaveLength(5);
    expect(items[2]).toHaveAttribute('aria-current', 'step');
    expect(items[0]).toHaveTextContent('Photo (done)');
    expect(items[3]).not.toHaveAttribute('aria-current');
  });
});

describe('ProgressBar (CUS-6)', () => {
  it('exposes determinate progress', () => {
    render(<ProgressBar label="Uploading" value={62.4} />);
    const bar = screen.getByRole('progressbar', { name: 'Uploading' });
    expect(bar).toHaveAttribute('aria-valuenow', '62');
    expect(bar).toHaveAttribute('aria-valuetext', '62%');
  });
  it('is indeterminate without a value and announces the status', () => {
    render(<ProgressBar label="Drawing your outline" status="Cleaning up lines…" />);
    const bar = screen.getByRole('progressbar', { name: 'Drawing your outline' });
    expect(bar).not.toHaveAttribute('aria-valuenow');
    expect(bar).toHaveAttribute('aria-valuetext', 'Cleaning up lines…');
  });
});

const photo = (name: string, type: string, bytes: number) => new File([new Uint8Array(bytes)], name, { type });

describe('FileDrop (CUS-1, CAT-10)', () => {
  const accept = ['image/jpeg', 'image/png', 'image/heic', 'image/heif', 'image/webp'];

  it('accepts a valid photo and passes it on', () => {
    const onFiles = vi.fn();
    render(<FileDrop label="Choose a photo" accept={accept} maxBytes={25 * 1024 * 1024} onFiles={onFiles} />);
    fireEvent.change(screen.getByTestId('file-input'), { target: { files: [photo('IMG_1.JPG', 'image/jpeg', 10)] } });
    expect(onFiles).toHaveBeenCalledWith([expect.objectContaining({ name: 'IMG_1.JPG' })]);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('accepts HEIC by extension when the browser reports no MIME type', () => {
    const onFiles = vi.fn();
    render(<FileDrop label="Choose a photo" accept={accept} maxBytes={1000} onFiles={onFiles} />);
    fireEvent.change(screen.getByTestId('file-input'), { target: { files: [photo('IMG_2.HEIC', '', 10)] } });
    expect(onFiles).toHaveBeenCalledTimes(1);
  });

  it('rejects wrong type, oversize and empty files with specific messages', () => {
    const onFiles = vi.fn();
    const onReject = vi.fn();
    render(<FileDrop label="Choose a photo" accept={accept} maxBytes={1024 * 1024} multiple maxFiles={4} onFiles={onFiles} onReject={onReject} />);
    fireEvent.change(screen.getByTestId('file-input'), {
      target: { files: [photo('a.gif', 'image/gif', 10), photo('big.jpg', 'image/jpeg', 2 * 1024 * 1024), photo('zero.png', 'image/png', 0)] },
    });
    expect(onFiles).not.toHaveBeenCalled();
    expect(onReject.mock.calls[0]![0].map((r: { reason: string }) => r.reason)).toEqual(['type', 'size', 'empty']);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent("a.gif: that file type won't work");
    expect(alert).toHaveTextContent('big.jpg is 2 MB. The limit is 1 MB.');
    expect(alert).toHaveTextContent("We couldn't read zero.png");
  });

  it('keeps only as many files as the limit allows (one photo for custom)', () => {
    const onFiles = vi.fn();
    render(<FileDrop label="Choose a photo" accept={accept} maxBytes={1000} onFiles={onFiles} />);
    fireEvent.change(screen.getByTestId('file-input'), { target: { files: [photo('1.jpg', 'image/jpeg', 5), photo('2.jpg', 'image/jpeg', 5)] } });
    expect(onFiles).toHaveBeenCalledWith([expect.objectContaining({ name: '1.jpg' })]);
    expect(screen.getByRole('alert')).toHaveTextContent("One photo at a time. We've kept the first one.");
  });

  it('counts photos already chosen against maxFiles (review photos, max 4)', () => {
    const onFiles = vi.fn();
    render(<FileDrop label="Add photos" accept={accept} maxBytes={1000} multiple maxFiles={4} currentCount={3} onFiles={onFiles} />);
    fireEvent.change(screen.getByTestId('file-input'), { target: { files: [photo('1.jpg', 'image/jpeg', 5), photo('2.jpg', 'image/jpeg', 5)] } });
    expect(onFiles).toHaveBeenCalledWith([expect.objectContaining({ name: '1.jpg' })]);
    expect(screen.getByRole('alert')).toHaveTextContent('Up to 4 photos.');
  });

  it('accepts dropped files', () => {
    const onFiles = vi.fn();
    render(<FileDrop label="Choose a photo" accept={accept} maxBytes={1000} onFiles={onFiles} />);
    fireEvent.drop(screen.getByRole('button', { name: /Choose a photo/ }), { dataTransfer: { files: [photo('d.png', 'image/png', 5)] } });
    expect(onFiles).toHaveBeenCalledTimes(1);
  });
});

describe('AddressCard (CFG-8)', () => {
  it('works as a radio card when selectable', async () => {
    const onSelect = vi.fn();
    render(
      <fieldset>
        <legend>Second address</legend>
        <AddressCard name="addr" value="a1" heading="Alex Kim" lines={['88 Larimer St', 'Denver, CO 80202']} onSelect={onSelect} />
        <AddressCard name="addr" value="a2" selected heading="Sam Rivera" lines={['12 Bayview Avenue']} onSelect={onSelect} />
      </fieldset>,
    );
    expect(screen.getByRole('radio', { name: /Sam Rivera/ })).toBeChecked();
    await userEvent.click(screen.getByText('Alex Kim'));
    expect(onSelect).toHaveBeenCalledWith('a1');
  });
  it('shows an edit action naming the address in static mode', async () => {
    const onEdit = vi.fn();
    render(<AddressCard heading="To Alex · Denver" lines={['88 Larimer St']} onEdit={onEdit} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit To Alex · Denver' }));
    expect(onEdit).toHaveBeenCalled();
  });
});

describe('StarRating (CAT-10)', () => {
  it('display mode has a text equivalent', () => {
    render(<StarRating value={4.6} />);
    expect(screen.getByRole('img', { name: '4.6 out of 5 stars' })).toBeInTheDocument();
  });
  it('input mode is a radio group with meaningful names', async () => {
    const onChange = vi.fn();
    function Wrap() {
      const [v, setV] = useState<number | null>(null);
      return (
        <StarRating
          value={v}
          onChange={(n) => {
            setV(n);
            onChange(n);
          }}
        />
      );
    }
    render(<Wrap />);
    expect(screen.getByRole('group', { name: 'Your rating' })).toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(5);
    await userEvent.click(screen.getByRole('radio', { name: '4 stars: Really liked it' }));
    expect(onChange).toHaveBeenCalledWith(4);
    expect(screen.getByRole('radio', { name: '4 stars: Really liked it' })).toBeChecked();
  });
  it('links an error to the group', () => {
    render(<StarRating value={null} onChange={() => {}} error="Choose a star rating." />);
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a star rating.');
    expect(screen.getByRole('group', { name: 'Your rating' })).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('ImageCompare (ADM-3 side-by-side zoom)', () => {
  const setup = () =>
    render(
      <ImageCompare
        label="Stego picnic"
        left={{ src: '/m.png', alt: 'Outline master', label: 'Master' }}
        right={{ src: '/c.png', alt: 'Coloured example', label: 'Coloured' }}
      />,
    );

  it('zooms both panes together with buttons and announces the level', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Zoom to 200%' }));
    expect(screen.getByText('Zoom 200%')).toBeInTheDocument();
    expect(screen.getByTestId('compare-left').style.transform).toContain('scale(2)');
    expect(screen.getByTestId('compare-right').style.transform).toBe(screen.getByTestId('compare-left').style.transform);
    await userEvent.click(screen.getByRole('button', { name: 'Fit to view' }));
    expect(screen.getByText('Zoom 100%')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zoom out' })).toBeDisabled();
  });

  it('supports keyboard zoom and pan when focused', () => {
    setup();
    const group = screen.getByRole('group', { name: /Stego picnic/ });
    fireEvent.keyDown(group, { key: '+' });
    expect(screen.getByText('Zoom 125%')).toBeInTheDocument();
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    expect(screen.getByTestId('compare-left').style.transform).toContain('translate(-40px, 0px)');
    fireEvent.keyDown(group, { key: '0' });
    expect(screen.getByText('Zoom 100%')).toBeInTheDocument();
  });
});

describe('DesignTile action slot (CAT-9 wishlist heart)', () => {
  it('renders the action outside the link', async () => {
    const { DesignTile } = await import('../DesignTile');
    const onClick = vi.fn();
    render(
      <DesignTile
        title="Sunset pier walk"
        href="/designs/sunset-pier-walk"
        imageAlt="Line drawing: Sunset pier walk"
        action={
          <button type="button" aria-pressed="false" onClick={onClick}>
            Save Sunset pier walk to wishlist
          </button>
        }
      />,
    );
    const button = screen.getByRole('button', { name: 'Save Sunset pier walk to wishlist' });
    expect(button.closest('a')).toBeNull();
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalled();
  });
});
