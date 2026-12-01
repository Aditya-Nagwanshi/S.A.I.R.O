import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AccessModal } from './AccessModal';

const baseProps = {
  error: '',
  pending: false,
  onSubmit: () => undefined,
  onClose: () => undefined,
};

describe('AccessModal', () => {
  it('renders nothing while closed', () => {
    render(<AccessModal open={false} {...baseProps} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('submits the entered access code', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<AccessModal open {...baseProps} onSubmit={onSubmit} />);

    const input = screen.getByLabelText(/^access code$/i);
    await user.type(input, 'delta-seven');
    await user.click(screen.getByRole('button', { name: /verify & connect/i }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0]).toBe('delta-seven');
  });

  it('keeps the submit button disabled until a code is entered', () => {
    render(<AccessModal open {...baseProps} />);
    expect(screen.getByRole('button', { name: /verify & connect/i })).toBeDisabled();
  });

  it('shows verification state and error copy', () => {
    render(
      <AccessModal
        open
        {...baseProps}
        pending
        error="That code was rejected."
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('That code was rejected.');
    expect(screen.getByRole('button', { name: /verifying clearance/i })).toBeDisabled();
  });

  it('closes on Escape', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<AccessModal open {...baseProps} onClose={onClose} />);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
});
