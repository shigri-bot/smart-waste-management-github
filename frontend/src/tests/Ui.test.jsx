import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Modal, StatusBadge, SimTag } from '../components/Ui';

describe('UI primitives', () => {
  it('labels simulated vs hardware readings', () => {
    const { rerender } = render(<SimTag simulated />);
    expect(screen.getByText('Simulated')).toBeInTheDocument();
    rerender(<SimTag simulated={false} />);
    expect(screen.getByText('Hardware')).toBeInTheDocument();
  });
  it('renders human status names', () => { render(<StatusBadge status="nearly_full" />); expect(screen.getByText('Nearly full')).toBeInTheDocument(); });
  it('modal closes on Escape and exposes dialog role', async () => {
    const onClose = vi.fn();
    render(<Modal open title="Edit bin" onClose={onClose}><button>ok</button></Modal>);
    expect(screen.getByRole('dialog', { name: 'Edit bin' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
});
