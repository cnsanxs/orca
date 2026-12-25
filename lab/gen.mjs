import fs from 'node:fs'
const G = process.argv[2]
fs.mkdirSync(G, { recursive: true })
const w = 'compiling module src/main/daemon/session output handler resolved warning unused variable in function '
const roll = (n, l) => (w + w).slice(n % w.length, (n % w.length) + l)
const t24 = (n) => (n % 24) + 1
const K = {
  plain: (n) => `2026-12-23T01:02:03.${n % 10} [info] ${roll(n, 64)}${n}\r\n`,
  colour: (n) => `\x1b[32m✓\x1b[0m \x1b[1mtest ${n}\x1b[22m \x1b[38;5;${n % 256}m${roll(n, 34)}\x1b[39m \x1b[2m(${n % 90} ms)\x1b[0m\r\n`,
  redraw: (n) => `\x1b[${(n % 30) + 1};1H\x1b[38;2;${n % 256};120;90m${roll(n, 60)}\x1b[K`,
  unicode: (n) => `漢字テスト ${n} 😀 éàü 한국어 ─│┌ ${'─'.repeat(n % 40)}\r\n`,
  long: () => w,
  erase: (n) => `\x1b[${t24(n)};1H\x1b[2K progress ${n} of many steps`,
  ink: (n) => `\x1b[2K\x1b[1A\x1b[2K\x1b[1A\x1b[2K\x1b[G> step ${n}\r\n  reading files\r\n  done ${n}`,
  clear: (n) => `\x1b[H\x1b[2J` + `row ${n} text here\r\n`.repeat(20),
  menu: (n) => `\x1b[?25l\x1b[${t24(n)};3H│ \x1b[1;32mitem ${n}\x1b[0m\x1b[12G├──────┤\x1b[5C✓\x1b[K\x1b[?25h`,
  gitdiff: (n) => `\x1b[${n % 3 ? 32 : 31}m${n % 3 ? '+' : '-'}\x1b[m\x1b[${n % 3 ? 32 : 31}m${'\t'.repeat(1 + (n % 4))}if (value${n} !== null) {\x1b[m\r\n`,
  makelog: (n) => `make[2]:\tEntering directory\tsrc/lib${n % 40}\r\ngcc -O2 -c file${n}.c\t-o file${n}.o\r\n`,
  lines: (n) => `\x1b(0x\x1b(B ${roll(n, 24)} \x1b(0x\x1b(B ${n} \x1b(0tqqqqqqqqqqu\x1b(B\r\n`,
  tabs: (n) => `a\tb\tc${n}\td\r\n`
}
for (const k in K) {
  for (const [s, b] of k === 'plain' || k === 'colour' ? [['8m', 8e6], ['23m', 23e6]] : [['8m', 8e6]]) {
    const o = []
    for (let n = 0, z = 0; z < b; n++) {
      const x = K[k](n)
      o.push(x)
      z += Buffer.byteLength(x)
    }
    fs.writeFileSync(`${G}/${k}-${s}`, `${o.join('')}\x1b[0m\r\n`)
  }
}
