/**
 * @vitest-environment jsdom
 */
// Self-contained (environment + setup) so it also passes under the root `vitest run`.
import '../../test/setup';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { OptionCard, OptionGroup } from '../OptionCard';

function Sizes({ onBlocked = vi.fn(), onChange = vi.fn() }: { onBlocked?: (v: string) => void; onChange?: (v: string) => void }) {
  const [value, setValue] = useState<string | null>('8x10');
  return (
    <OptionGroup
      legend="Size"
      value={value}
      onChange={(v) => {
        setValue(v);
        onChange(v);
      }}
      layout="row"
    >
      <OptionCard value="5x7" title="5×7" disabled disabledReason="Canvas starts at 8×10" onDisabledClick={onBlocked} />
      <OptionCard value="8x10" title="8×10" price="$48" />
      <OptionCard value="11x14" title="11×14" price="$58" meta="Cold-press watercolour paper, 140 lb (300 gsm)" />
    </OptionGroup>
  );
}

describe('OptionGroup / OptionCard', () => {
  it('renders a labelled radio group with the selected value checked', () => {
    render(<Sizes />);
    expect(screen.getByRole('group', { name: 'Size' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /8×10/ })).toBeChecked();
    expect(screen.getAllByRole('radio')).toHaveLength(3);
  });

  it('keeps a disabled option visible with its reason as visible text and accessible description (CFG-2)', () => {
    render(<Sizes />);
    const radio = screen.getByRole('radio', { name: /5×7/ });
    expect(radio).toBeDisabled();
    expect(screen.getByText('Canvas starts at 8×10')).toBeVisible();
    expect(radio).toHaveAccessibleDescription('Canvas starts at 8×10');
  });

  it('describes enabled options with their meta, e.g. the paper you get (CFG-1)', () => {
    render(<Sizes />);
    expect(screen.getByRole('radio', { name: /11×14/ })).toHaveAccessibleDescription(
      'Cold-press watercolour paper, 140 lb (300 gsm)',
    );
  });

  it('selects an enabled option on click', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Sizes onChange={onChange} />);
    await user.click(screen.getByText('11×14'));
    expect(onChange).toHaveBeenCalledWith('11x14');
    expect(screen.getByRole('radio', { name: /11×14/ })).toBeChecked();
  });

  it('does not select a disabled option, and reports the tap via onDisabledClick', async () => {
    const user = userEvent.setup();
    const onBlocked = vi.fn();
    const onChange = vi.fn();
    render(<Sizes onBlocked={onBlocked} onChange={onChange} />);
    await user.click(screen.getByText('5×7'));
    expect(onBlocked).toHaveBeenCalledWith('5x7');
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: /8×10/ })).toBeChecked();
  });

  it('skips disabled options with the keyboard', async () => {
    const user = userEvent.setup();
    render(<Sizes />);
    await user.tab();
    expect(screen.getByRole('radio', { name: /8×10/ })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: /11×14/ })).toBeChecked();
    await user.keyboard('{ArrowRight}');
    // wraps past the disabled 5×7 back to 8×10
    expect(screen.getByRole('radio', { name: /5×7/ })).not.toBeChecked();
  });

  it('announces notes politely (auto-adjust messages)', () => {
    render(
      <OptionGroup legend="Medium" value="pencils" onChange={() => {}} note="Size changed to 8×10 — acrylic needs at least 8×10.">
        <OptionCard value="pencils" title="Coloured pencils" />
      </OptionGroup>,
    );
    const note = screen.getByText(/Size changed to 8×10/);
    expect(note.closest('[aria-live="polite"]')).not.toBeNull();
  });

  it('warns in development when a disabled option has no reason', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(
      <OptionGroup legend="X" value={null} onChange={() => {}}>
        <OptionCard value="a" title="A" disabled />
      </OptionGroup>,
    );
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('CFG-2'));
    warn.mockRestore();
  });
});
