import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DictionaryPage } from './DictionaryPage'
import { ExamPage } from './ExamPage'

const respond = (status: number, detail: string) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ detail }), { status })))
const open = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/setup/:sid/dictionary" element={<DictionaryPage />} />
      <Route path="/exam/:sid" element={<ExamPage />} />
    </Routes>
  </MemoryRouter>)

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe.each(['/setup/abc/dictionary', '/exam/abc'])('%s when the session cannot load', (path) => {
  it('explains a lost session and links to a new exam', async () => {
    respond(401, 'This browser is not signed in to this exam session.')
    open(path)
    expect((await screen.findByRole('alert')).textContent).toMatch(/expired.*server restarted.*another browser/)
    expect(screen.getByRole('link', { name: 'Start a new exam' }).getAttribute('href')).toBe('/')
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull() // retrying cannot help
  })

  it('keeps Try again for other errors', async () => {
    respond(500, 'Server problem.')
    open(path)
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Start a new exam' })).toBeNull()
  })
})
