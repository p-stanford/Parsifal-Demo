// Fake headless engine for tests: prints diagnostic lines then a single JSON manifest line.
const args = process.argv.slice(2)
const ok = !args.includes('--fail')
const invoice = args.includes('--invoice') ? args[args.indexOf('--invoice') + 1] : undefined

console.log('Starting fake engine')
console.log(`args: ${args.join(' ')}`)
console.error('diagnostic stderr')

const manifest = {
  ok,
  month: '2024-01',
  outputDir: 'C:\\fake\\output',
  manifestPath: ok ? 'C:\\fake\\output\\manifest.json' : '',
  invoiceCount: invoice ? 1 : 0,
  includedRowCount: 42,
  creditRowCount: 3,
  warnings: [],
}

console.log(JSON.stringify(manifest))
process.exit(ok ? 0 : 1)
