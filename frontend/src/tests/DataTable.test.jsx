import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DataTable from '../components/DataTable';

const columns = [{ key: 'name', label: 'Name' }, { key: 'level', label: 'Level' }];
const rows = Array.from({ length: 12 }, (_, i) => ({ id: i, name: `Bin ${String(i).padStart(2, '0')}`, level: i * 8 }));

describe('DataTable', () => {
  it('paginates', async () => {
    render(<DataTable columns={columns} rows={rows} pageSize={5} />);
    expect(screen.getAllByRole('row')).toHaveLength(6); // header + 5
    await userEvent.click(screen.getByText('Next'));
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();
  });
  it('sorts numerically, descending on second click', async () => {
    render(<DataTable columns={columns} rows={rows} pageSize={20} />);
    await userEvent.click(screen.getByRole('button', { name: /Level/ }));
    await userEvent.click(screen.getByRole('button', { name: /Level/ }));
    expect(screen.getAllByRole('row')[1]).toHaveTextContent('Bin 11');
  });
  it('shows an empty state', () => {
    render(<DataTable columns={columns} rows={[]} />);
    expect(screen.getByText('Nothing here yet')).toBeInTheDocument();
  });
});
