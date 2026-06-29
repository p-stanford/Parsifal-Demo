/**
 * Parsifal 路径检测工具 - 跨平台兼容
 *
 * Parsifal 数据目录在不同平台上的位置：
 * - Windows 原生安装: %LOCALAPPDATA%\parsifal when it exists
 * - Linux/macOS/WSL2: ~/.hermes
 * - 用户自定义: PARSIFAL_HOME 环境变量（兼容旧名 HERMES_HOME）
 */
import { existsSync } from 'fs'
import { basename, dirname, isAbsolute, relative, resolve, join } from 'path'
import { homedir } from 'os'

/**
 * 智能检测 Parsifal 数据目录
 *
 * 检测优先级：
 * 1. PARSIFAL_HOME 环境变量（用户自定义，兼容旧名 HERMES_HOME）
 * 2. Windows: existing %LOCALAPPDATA%\parsifal or %APPDATA%\parsifal
 * 3. 默认: ~/.hermes（Linux/macOS/WSL2）
 *
 * @returns Parsifal 数据目录的绝对路径
 */
export function detectParsifalHome(): string {
  // 1. 用户自定义的环境变量（最高优先级）
  const home = process.env.PARSIFAL_HOME ?? process.env.HERMES_HOME
  if (home) return resolve(home)

  const defaultHome = resolve(homedir(), '.hermes')

  // 2. Windows：优先使用存在的原生安装数据目录；不存在时回退到 ~/.hermes。
  if (process.platform === 'win32') {
    const candidates = [
      process.env.LOCALAPPDATA,
      process.env.APPDATA,
    ]
      .map(value => value?.trim())
      .filter((value): value is string => !!value)
      .map(value => resolve(value, 'hermes'))

    for (const candidate of candidates) {
      if (existsSync(candidate)) return candidate
    }
  }

  // 3. Linux/macOS：~/.hermes
  return defaultHome
}

/**
 * Detect the Parsifal root data directory.
 * `PARSIFAL_HOME`（兼容旧名 `HERMES_HOME`）may intentionally point at a profile directory when launching a
 * specific gateway (`<root>/profiles/<name>`). Web UI profile management needs
 * the root directory so it can read `active_profile` and enumerate profiles.
 */
export function detectParsifalRootHome(): string {
  const home = detectParsifalHome()
  const parent = dirname(home)
  if (basename(parent) === 'profiles') return dirname(parent)
  return home
}

/**
 * 获取 Parsifal CLI 二进制文件路径
 * @param customBin 自定义的 parsifal 二进制路径
 * @returns parsifal 命令名称或路径
 */
export function getParsifalBin(customBin?: string): string {
  if (customBin?.trim()) return customBin.trim()
  const bin = process.env.PARSIFAL_BIN ?? process.env.HERMES_BIN
  if (bin?.trim()) return bin.trim()
  return 'hermes'
}

function comparablePath(path: string): string {
  return process.platform === 'win32' ? path.toLowerCase() : path
}

export function isPathWithin(targetPath: string, basePath: string): boolean {
  const base = resolve(basePath)
  const target = resolve(targetPath)
  const rel = relative(comparablePath(base), comparablePath(target))
  return rel === '' || (!!rel && !rel.startsWith('..') && !isAbsolute(rel))
}

export function relativePathFromBase(targetPath: string, basePath: string): string | null {
  if (!isPathWithin(targetPath, basePath)) return null
  const rel = relative(resolve(basePath), resolve(targetPath))
  return rel.replace(/\\/g, '/')
}
