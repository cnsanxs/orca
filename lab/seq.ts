import { Terminal as T0 } from '@xterm/headless'
import { readFileSync } from 'node:fs'
import process from 'node:process'
const Terminal = T0 as any
const t24 = (n: number) => (n % 24) + 1
const C: Record<string, (n: number) => string> = {
  plain: (n) => `${n} the quick brown fox jumps over the lazy dog\r\n`,
  el0: (n) => `\x1b[${t24(n)};1H\x1b[K progress ${n} of many steps`,
  el2: (n) => `\x1b[${t24(n)};1H\x1b[2K progress ${n} of many steps`,
  el1: (n) => `\x1b[${t24(n)};30H\x1b[1K progress ${n} of many`,
  ink: (n) => `\x1b[2K\x1b[1A\x1b[2K\x1b[1A\x1b[2K\x1b[G> step ${n}\r\n  reading files\r\n  done ${n}`,
  crredraw: (n) => `\r progress ${n} of many steps`,
  crel2: (n) => `\r\x1b[2K progress ${n} of many steps`,
  crel0: (n) => `\r progress ${n} of many steps\x1b[K`,
  cuf: (n) => `\x1b[${t24(n)}H${n}\x1b[4Cword\x1b[3Cword\x1b[2C${n}`,
  cha: (n) => `\x1b[${t24(n)}H${n}\x1b[20Gword\x1b[40Gword`,
  cuu: (n) => `\x1b[3Aup ${n}\x1b[1B\rdown\x1b[2B\rmore ${n}`,
  ed2: (n) => `\x1b[H\x1b[2J` + `row ${n} text here\r\n`.repeat(20),
  ed0: (n) => `\x1b[H\x1b[J` + `row ${n} text here\r\n`.repeat(20),
  sync: (n) => `\x1b[?2026h\x1b[${t24(n)};1Hline ${n} updated\x1b[?2026l`,
  cursor: (n) => `\x1b[?25l\x1b[${t24(n)};1Hline ${n} updated\x1b[?25h`,
  underline: (n) => `\x1b[4munder ${n}\x1b[24m plain \x1b[4mlink\x1b[0m\r\n`,
  styled: (n) => `\x1b[1mbold\x1b[22m \x1b[9mstrike\x1b[29m \x1b[5mb\x1b[25m ${n}\r\n`,
  title: (n) => `\x1b]0;title ${n}\x07line ${n} of text\r\n`,
  link: (n) => `\x1b]8;;http://x/${n % 9}\x07link ${n}\x1b]8;;\x07 text after\r\n`,
  ech: (n) => `\x1b[${t24(n)};1H\x1b[20Xvalue ${n}`,
  dch: (n) => `\x1b[${t24(n)};3H\x1b[2P\x1b[2@v${n}`,
  region: (n) => `\x1b[3;20r\x1b[20;1H\nline ${n}\x1b[r`,
  il: (n) => `\x1b[5;1H\x1b[Lnew ${n}\x1b[9;1H\x1b[M`,
  acs: (n) => `\x1b(0lqqqqqqqqqqk\x1b(B ${n}\r\n`,
  tabs: (n) => `a\tb\tc${n}\td\r\n`,
  saverest: (n) => `\x1b7\x1b[${t24(n)};1Hstatus ${n}\x1b8x`,
  rep: (n) => `\x1b[${t24(n)};1H-\x1b[60b${n}`,
  newline: () => `\r\n`,
  emoji: (n) => `👨‍👩‍👧 ❤️ ok ${n} é\r\n`,
  box: (n) => `│ item ${n} ├──────┤ ✓ │\r\n`
}
const only = process.env.ONLY?.split(',')
const out: Record<string, number> = {}
for (const k of Object.keys(C)) {
  if (only && !only.includes(k)) continue
  let s = ''
  for (let n = 0; s.length < 1e6; n++) s += C[k](n)
  const t = new Terminal({ cols: 120, rows: 30, scrollback: 1000, allowProposedApi: true, logLevel: 'off' })
  t._core._inputHandler.enableGroundRun?.()
  const r: number[] = []
  for (let i = 0; i < 9; i++) {
    const c = process.cpuUsage().user
    for (let o = 0; o < s.length; o += 65536) t._core.writeSync(s.slice(o, o + 65536))
    if (i > 1) r.push((process.cpuUsage().user - c) / 1000)
  }
  r.sort((a, b) => a - b)
  out[k] = r[2]
  t.dispose()
}
console.log(JSON.stringify(out))
