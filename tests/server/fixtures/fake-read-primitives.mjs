// Fake read/preview headless engine for tests.
// Detects --inspect / --preview / --analyze and returns a matching JSON stub.
const args = process.argv.slice(2)

function findArg(name) {
  const idx = args.indexOf(name)
  return idx >= 0 ? args[idx + 1] : undefined
}

function findFlag(name) {
  return args.includes(name)
}

function monthFromArgs() {
  return findArg('--month') || '2024-01'
}

function reportFromArgs() {
  return args[0] || 'C:\\fake\\report.xlsx'
}

if (findFlag('--inspect')) {
  console.log(JSON.stringify({
    ok: true,
    month: monthFromArgs(),
    tally: { includedRows: 10, includedFee: 1234.5, totalFee: 1500, statusCounts: {} },
    matched: 10,
    returned: 1,
    rows: [{ id: 1, supplierName: 'ACME', status: 'Duplicate', classification: 'Flagged' }],
    receivedArgs: args,
  }))
  process.exit(0)
}

if (findFlag('--preview')) {
  console.log(JSON.stringify({
    ok: true,
    month: monthFromArgs(),
    tally: { includedRows: 8, includedFee: 1000, totalFee: 1500, statusCounts: {} },
    excludedMatched: 2,
    byEntity: [{ entity: 'Excluded Co', rows: 2, fee: 500 }],
    receivedArgs: args,
  }))
  process.exit(0)
}

if (findFlag('--analyze')) {
  console.log(JSON.stringify({
    ok: true,
    flaggedRowCount: 7,
    supplierCount: 2,
    suppliers: [{ name: 'Supplier A', rowCount: 5 }, { name: 'Supplier B', rowCount: 2 }],
    returned: 2,
    rows: [{ rowIndex: 3, supplier: 'Supplier A', issue: 'late' }, { rowIndex: 9, supplier: 'Supplier B', issue: 'future' }],
    receivedArgs: args,
  }))
  process.exit(0)
}

console.log(JSON.stringify({ ok: false, error: 'Unknown mode', receivedArgs: args }))
process.exit(1)
