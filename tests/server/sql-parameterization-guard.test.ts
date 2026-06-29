import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * FP6 SQL-parameterization regression guard.
 *
 * We scan every `.prepare(` template-literal argument in packages/server/src/db/parsifal
 * and verify that no user input is string-interpolated into SQL. Bound values are always
 * passed as `?` placeholders and supplied via `.run()` / `.get()` / `.all()`.
 *
 * Allowed interpolation idioms (none of these can carry a bound value):
 * - /^[A-Z][A-Z0-9_]*$/ ............ imported table/column-name constants (e.g. SESSIONS_TABLE)
 * - /\.length$/ ..................... numeric counts used in ORDER BY / ELSE clauses
 * - /^quoteIdentifier\(/ ............ safely double-quotes a SQL identifier
 * - /\.sql$/ ........................ pre-built owner-filter fragment that only emits `?` placeholders
 * - /^placeholders$/ ................ string of `?` placeholders generated elsewhere
 * - /\.map\(\s*\(\)\s*=>\s*'\?'\s*\)/ inline generation of `?` placeholders
 * - /\.join\(', '\)$/ ............... joining column names or `?` placeholders with commas
 * - /\.join\(' AND '\)$/ ............ joining predicate fragments with AND
 * - /\?\s*'[^']*\?[^']*'\s*:/ ....... ternary SQL snippet with a parameterized branch
 * - /\?\s*''\s*:/ ................... ternary SQL snippet with an empty fallback branch
 * - /\?\s*'[^']*'\s*:\s*''/ ......... ternary with one parameterized branch and one empty branch
 * - /\?\s*''\s*:\s*'[^']*'/ ......... ternary with one empty branch and one parameterized branch
 * - /^orderSql$|^toolPredicate$|^profilePredicate$|^profileFilter$|^skillContentExpression$|^apiCallsExpr$|^whereClause$|^tableName$/
 *                                    known local SQL fragments built from non-user data
 */
const SAFE_IDIOMS = [
  /^[A-Z][A-Z0-9_]*$/,
  /\.length$/,
  /^quoteIdentifier\(/,
  /\.sql$/,
  /^placeholders$/,
  /\.map\(\s*\(\)\s*=>\s*'\?'\s*\)/,
  /\.join\(', '\)$/,
  /\?\s*'[^']*\?[^']*'\s*:/,
  /\?\s*''\s*:/,
  /\?\s*'[^']*'\s*:\s*''/,
  /\?\s*''\s*:\s*'[^']*'/,
  /^orderSql$|^toolPredicate$|^profilePredicate$|^profileFilter$|^skillContentExpression$|^apiCallsExpr$|^whereClause$|^tableName$/,
  /\.join\(' AND '\)$/,
]

function isSafeInterpolation(expression: string): boolean {
  const trimmed = expression.trim()
  return SAFE_IDIOMS.some((re) => re.test(trimmed))
}
function findTemplateLiteralAfterPrepare(source: string): Array<{ content: string; start: number }> {
  const results: Array<{ content: string; start: number }> = []
  const prepareRe = /\.prepare\s*\(\s*`/g
  let match: RegExpExecArray | null
  while ((match = prepareRe.exec(source)) !== null) {
    const start = match.index + match[0].length
    let i = start
    while (i < source.length) {
      if (source[i] === '\\') {
        i += 2
      } else if (source[i] === '`') {
        results.push({ content: source.slice(start, i), start })
        break
      } else {
        i++
      }
    }
  }
  return results
}

function extractInterpolations(templateContent: string): string[] {
  const expressions: string[] = []
  let i = 0
  while (i < templateContent.length) {
    if (templateContent[i] === '\\') {
      i += 2
      continue
    }
    if (templateContent[i] === '$' && templateContent[i + 1] === '{') {
      let depth = 1
      let j = i + 2
      while (j < templateContent.length && depth > 0) {
        if (templateContent[j] === '\\') {
          j += 2
        } else if (templateContent[j] === '{') {
          depth++
          j++
        } else if (templateContent[j] === '}') {
          depth--
          if (depth === 0) {
            expressions.push(templateContent.slice(i + 2, j))
            j++
            break
          }
          j++
        } else if (templateContent[j] === '`') {
          // Nested template literal: consume until its closing backtick.
          j++
          while (j < templateContent.length) {
            if (templateContent[j] === '\\') {
              j += 2
            } else if (templateContent[j] === '$' && templateContent[j + 1] === '{') {
              let nestedDepth = 1
              j += 2
              while (j < templateContent.length && nestedDepth > 0) {
                if (templateContent[j] === '\\') {
                  j += 2
                } else if (templateContent[j] === '{') {
                  nestedDepth++
                  j++
                } else if (templateContent[j] === '}') {
                  nestedDepth--
                  j++
                } else if (templateContent[j] === '`') {
                  // Recursively skip another nested template literal.
                  j++
                  while (j < templateContent.length && templateContent[j] !== '`') {
                    if (templateContent[j] === '\\') j += 2
                    else j++
                  }
                  j++
                } else {
                  j++
                }
              }
            } else if (templateContent[j] === '`') {
              j++
              break
            } else {
              j++
            }
          }
        } else {
          j++
        }
      }
      i = j
    } else {
      i++
    }
  }
  return expressions
}

function scanDirectory(dir: string): { violations: Violation[]; prepareSiteCount: number } {
  const violations: Violation[] = []
  let prepareSiteCount = 0
  const entries = readdirSync(dir)
  for (const entry of entries) {
    const fullPath = resolve(dir, entry)
    if (!statSync(fullPath).isFile() || !entry.endsWith('.ts')) continue
    const source = readFileSync(fullPath, 'utf-8')
    const templates = findTemplateLiteralAfterPrepare(source)
    prepareSiteCount += templates.length
    for (const { content } of templates) {
      const expressions = extractInterpolations(content)
      for (const expression of expressions) {
        if (!isSafeInterpolation(expression)) {
          violations.push({
            file: entry,
            fragment: content.slice(Math.max(0, content.indexOf(expression) - 20), content.indexOf(expression) + expression.length + 20),
            expression,
          })
        }
      }
    }
  }
  return { violations, prepareSiteCount }
}

describe('SQL parameterization guard', () => {
  it('flags a synthetic ${userInput} interpolation as a violation', () => {
    const synthetic = `
      db.prepare(\`SELECT * FROM users WHERE id = \${userInput}\`)
    `
    const templates = findTemplateLiteralAfterPrepare(synthetic)
    expect(templates.length).toBe(1)
    const expressions = extractInterpolations(templates[0].content)
    expect(expressions).toContain('userInput')
    const bad = expressions.filter((e) => !isSafeInterpolation(e))
    expect(bad.length).toBeGreaterThan(0)
    expect(bad[0]).toBe('userInput')
  })

  it('flags a synthetic member-access interpolation as a violation', () => {
    const synthetic = `
      db.prepare(\`SELECT * FROM users WHERE id = \${ctx.query.id}\`)
    `
    const templates = findTemplateLiteralAfterPrepare(synthetic)
    const expressions = extractInterpolations(templates[0].content)
    const bad = expressions.filter((e) => !isSafeInterpolation(e))
    expect(bad.length).toBeGreaterThan(0)
    expect(bad[0]).toBe('ctx.query.id')
  })

  it('produces zero violations in packages/server/src/db/parsifal', () => {
    const dbDir = resolve(process.cwd(), 'packages/server/src/db/parsifal')
    const { violations, prepareSiteCount } = scanDirectory(dbDir)
    if (violations.length > 0) {
      // eslint-disable-next-line no-console
      console.error('SQL parameterization violations:', violations)
    }
    expect(violations).toEqual([])
    expect(prepareSiteCount).toBeGreaterThan(0)
  })
})
