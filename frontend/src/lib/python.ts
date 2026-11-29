/** Minimal Python tokenizer for display-only syntax highlighting (no parsing, no execution, no fixes). */
export type TokType = 'kw' | 'builtin' | 'str' | 'num' | 'comment' | 'op' | 'text'
export interface Tok { type: TokType; text: string }

const KW = new Set(('False None True and as assert async await break class continue def del elif else except finally for '
  + 'from global if import in is lambda nonlocal not or pass raise return try while with yield').split(' '))
const BUILTIN = new Set('len range print int str float list dict set tuple min max abs sum sorted enumerate zip'.split(' '))
const RX = /(#.*$)|("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]\w*)|([-+*/%=<>!:,.()[\]{}]+)|(\s+|.)/g

export function tokenizeLine(line: string): Tok[] {
  const out: Tok[] = []
  for (const m of line.matchAll(RX)) {
    const [t, c, s, n, w, o] = m
    const type: TokType = c ? 'comment' : s ? 'str' : n ? 'num' : w ? (KW.has(w) ? 'kw' : BUILTIN.has(w) ? 'builtin' : 'text') : o ? 'op' : 'text'
    out.push({ type, text: t })
  }
  return out
}
