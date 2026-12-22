import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Input, Select } from '../components/Ui';

describe('form accessibility', () => {
  it('links the label to the input so it can be found by label', () => {
    render(<Input label="Email" type="email" defaultValue="" />);
    expect(screen.getByLabelText('Email')).toHaveAttribute('type', 'email');
  });
  it('links hints and errors with aria-describedby', () => {
    render(<Input label="Password" hint="At least 8 characters" error="Too short" />);
    const el = screen.getByLabelText('Password');
    expect(el).toHaveAttribute('aria-invalid', 'true');
    expect(el.getAttribute('aria-describedby').split(' ')).toHaveLength(2);
  });
  it('works for selects and gives each field a unique id', () => {
    render(<><Select label="Role" defaultValue="a"><option value="a">A</option></Select><Input label="Name" /></>);
    expect(screen.getByLabelText('Role').tagName).toBe('SELECT');
    expect(screen.getByLabelText('Role').id).not.toBe(screen.getByLabelText('Name').id);
  });
});
