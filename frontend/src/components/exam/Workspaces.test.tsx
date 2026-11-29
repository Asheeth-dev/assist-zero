import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CodeView, DataChart, MathPreview } from './Workspaces'

describe('MathPreview', () => {
  it('renders KaTeX with MathML for screen readers and shows unparsed lines verbatim', () => {
    const { container } = render(<MathPreview lines={[
      { source: 'n over 2', latex: '\\frac{n}{2}', spoken: 'n over 2', error: null },
      { source: 'x plus', latex: null, spoken: null, error: 'Could not format as math.' },
    ]} />)
    expect(container.querySelector('math')).not.toBeNull()
    expect(screen.getByText(/“x plus”/)).toBeInTheDocument()
  })
})

describe('CodeView', () => {
  it('shows numbered lines and keeps the code text exact', () => {
    render(<CodeView code={'def f(x):\n    return x'} />)
    expect(screen.getByLabelText('Highlighted code view').textContent).toBe('1def f(x):2    return x')
  })
})

describe('DataChart', () => {
  it('pairs the SVG description with a keyboard-focusable data table', () => {
    render(<DataChart qid="Q4" description="Four bars." chart={{ kind: 'bar', title: 'Waiting time', x_label: 'Algorithm', y_label: 'ms', y_max: 20,
      series: [{ label: 'FCFS', value: 17.4 }, { label: 'SJF', value: 6.2 }] }} />)
    expect(screen.getByRole('img', { name: /Waiting time/ })).toBeInTheDocument()
    const table = screen.getByRole('table')
    expect(table).toHaveAttribute('tabindex', '0')
    expect(within(table).getByRole('rowheader', { name: 'SJF' })).toBeInTheDocument()
  })
})
