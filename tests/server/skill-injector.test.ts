import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises'
import { existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const tempDirs: string[] = []
const originalParsifalHome = process.env.HERMES_HOME
const originalSkillsDir = process.env.HERMES_WEB_UI_SKILLS_DIR

async function tempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

async function readManifest(skillsDir: string) {
  return JSON.parse(await readFile(join(skillsDir, '.webui-managed-skills.json'), 'utf-8'))
}

afterEach(async () => {
  vi.resetModules()
  if (originalParsifalHome === undefined) delete process.env.HERMES_HOME
  else process.env.HERMES_HOME = originalParsifalHome
  if (originalSkillsDir === undefined) delete process.env.HERMES_WEB_UI_SKILLS_DIR
  else process.env.HERMES_WEB_UI_SKILLS_DIR = originalSkillsDir
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})

describe('ParsifalSkillInjector', () => {
  it('resolves source directories for override, production bundle, and development layouts', async () => {
    const root = await tempDir('parsifal-skill-injector-paths-')
    const override = join(root, 'override-skills')
    const distSkills = join(root, 'dist', 'skills')
    const devSkills = join(root, 'packages', 'skills')
    await mkdir(override, { recursive: true })
    await mkdir(distSkills, { recursive: true })
    await mkdir(devSkills, { recursive: true })

    const { ParsifalSkillInjector } = await import('../../packages/server/src/services/parsifal/skill-injector')

    expect(ParsifalSkillInjector.resolveSourceDir({ HERMES_WEB_UI_SKILLS_DIR: override } as any, join(root, 'dist', 'server'))).toBe(override)
    expect(ParsifalSkillInjector.resolveSourceDir({} as any, join(root, 'dist', 'server'))).toBe(distSkills)
    expect(ParsifalSkillInjector.resolveSourceDir({} as any, join(root, 'packages', 'server', 'src', 'services', 'hermes'))).toBe(devSkills)
  })

  it('injects missing skills but skips existing user-owned skills with the same name', async () => {
    const source = await tempDir('parsifal-skill-source-')
    const parsifalHome = await tempDir('parsifal-skill-home-')
    process.env.HERMES_HOME = parsifalHome

    await mkdir(join(source, 'new-skill'), { recursive: true })
    await writeFile(join(source, 'new-skill', 'SKILL.md'), '# New Skill\n', 'utf-8')
    await mkdir(join(source, 'existing-skill'), { recursive: true })
    await writeFile(join(source, 'existing-skill', 'SKILL.md'), '# Bundled Existing\n', 'utf-8')

    await mkdir(join(parsifalHome, 'skills', 'existing-skill'), { recursive: true })
    await writeFile(join(parsifalHome, 'skills', 'existing-skill', 'SKILL.md'), '# User Existing\n', 'utf-8')

    const { ParsifalSkillInjector } = await import('../../packages/server/src/services/parsifal/skill-injector')
    const result = await new ParsifalSkillInjector(source).injectMissingSkills()

    expect(result.injected).toEqual(['new-skill'])
    expect(result.updated).toEqual([])
    expect(result.skipped).toEqual(['existing-skill'])
    await expect(readFile(join(parsifalHome, 'skills', 'new-skill', 'SKILL.md'), 'utf-8')).resolves.toBe('# New Skill\n')
    await expect(readFile(join(parsifalHome, 'skills', 'existing-skill', 'SKILL.md'), 'utf-8')).resolves.toBe('# User Existing\n')
    await expect(readManifest(join(parsifalHome, 'skills'))).resolves.toMatchObject({ 'new-skill': { owner: 'parsifal-web-ui' } })
    expect(existsSync(join(parsifalHome, 'skills', 'new-skill', '.wui-managed.json'))).toBe(false)
    expect(existsSync(join(parsifalHome, 'skills', 'existing-skill', '.wui-managed.json'))).toBe(false)
  })

  it('updates existing Web UI-managed bundled copies', async () => {
    const sourceV1 = await tempDir('parsifal-skill-source-v1-')
    const sourceV2 = await tempDir('parsifal-skill-source-v2-')
    const parsifalHome = await tempDir('parsifal-skill-home-')
    process.env.HERMES_HOME = parsifalHome

    await mkdir(join(sourceV1, 'webui-skill'), { recursive: true })
    await writeFile(join(sourceV1, 'webui-skill', 'SKILL.md'), '# WebUI Skill v1\n', 'utf-8')
    await mkdir(join(sourceV2, 'webui-skill'), { recursive: true })
    await writeFile(join(sourceV2, 'webui-skill', 'SKILL.md'), '# WebUI Skill v2\n', 'utf-8')

    const { ParsifalSkillInjector } = await import('../../packages/server/src/services/parsifal/skill-injector')
    await new ParsifalSkillInjector(sourceV1).injectMissingSkills()
    const result = await new ParsifalSkillInjector(sourceV2).injectMissingSkills()

    expect(result.injected).toEqual([])
    expect(result.updated).toEqual(['webui-skill'])
    expect(result.skipped).toEqual([])
    await expect(readFile(join(parsifalHome, 'skills', 'webui-skill', 'SKILL.md'), 'utf-8')).resolves.toBe('# WebUI Skill v2\n')
    await expect(readManifest(join(parsifalHome, 'skills'))).resolves.toMatchObject({ 'webui-skill': { owner: 'parsifal-web-ui' } })
  })

  it('ignores common OS metadata files when deciding whether a managed copy can update', async () => {
    const sourceV1 = await tempDir('parsifal-skill-source-v1-')
    const sourceV2 = await tempDir('parsifal-skill-source-v2-')
    const parsifalHome = await tempDir('parsifal-skill-home-')
    process.env.HERMES_HOME = parsifalHome

    await mkdir(join(sourceV1, 'webui-skill'), { recursive: true })
    await writeFile(join(sourceV1, 'webui-skill', 'SKILL.md'), '# WebUI Skill v1\n', 'utf-8')
    await mkdir(join(sourceV2, 'webui-skill'), { recursive: true })
    await writeFile(join(sourceV2, 'webui-skill', 'SKILL.md'), '# WebUI Skill v2\n', 'utf-8')

    const { ParsifalSkillInjector } = await import('../../packages/server/src/services/parsifal/skill-injector')
    await new ParsifalSkillInjector(sourceV1).injectMissingSkills()
    await writeFile(join(parsifalHome, 'skills', 'webui-skill', '.DS_Store'), 'finder metadata', 'utf-8')
    const result = await new ParsifalSkillInjector(sourceV2).injectMissingSkills()

    expect(result.updated).toEqual(['webui-skill'])
    expect(result.skipped).toEqual([])
    await expect(readFile(join(parsifalHome, 'skills', 'webui-skill', 'SKILL.md'), 'utf-8')).resolves.toBe('# WebUI Skill v2\n')
  })

  it('adopts identical existing bundled copies without overwriting local files', async () => {
    const source = await tempDir('parsifal-skill-source-')
    const parsifalHome = await tempDir('parsifal-skill-home-')
    process.env.HERMES_HOME = parsifalHome

    await mkdir(join(source, 'webui-skill'), { recursive: true })
    await writeFile(join(source, 'webui-skill', 'SKILL.md'), '# WebUI Skill\n', 'utf-8')
    await mkdir(join(parsifalHome, 'skills', 'webui-skill'), { recursive: true })
    await writeFile(join(parsifalHome, 'skills', 'webui-skill', 'SKILL.md'), '# WebUI Skill\n', 'utf-8')

    const { ParsifalSkillInjector } = await import('../../packages/server/src/services/parsifal/skill-injector')
    const result = await new ParsifalSkillInjector(source).injectMissingSkills()

    expect(result.injected).toEqual([])
    expect(result.updated).toEqual(['webui-skill'])
    expect(result.skipped).toEqual([])
    await expect(readFile(join(parsifalHome, 'skills', 'webui-skill', 'SKILL.md'), 'utf-8')).resolves.toBe('# WebUI Skill\n')
    await expect(readManifest(join(parsifalHome, 'skills'))).resolves.toMatchObject({ 'webui-skill': { owner: 'parsifal-web-ui' } })
  })

  it('syncs bundled skills into default and named profiles without overwriting user-owned conflicts', async () => {
    const source = await tempDir('parsifal-skill-source-')
    const parsifalHome = await tempDir('parsifal-skill-home-')
    process.env.HERMES_HOME = parsifalHome

    await mkdir(join(source, 'webui-skill'), { recursive: true })
    await writeFile(join(source, 'webui-skill', 'SKILL.md'), '# WebUI Skill\n', 'utf-8')

    await mkdir(join(parsifalHome, 'skills', 'webui-skill'), { recursive: true })
    await writeFile(join(parsifalHome, 'skills', 'webui-skill', 'SKILL.md'), '# User WebUI Skill\n', 'utf-8')
    await mkdir(join(parsifalHome, 'skills', 'local-skill'), { recursive: true })
    await writeFile(join(parsifalHome, 'skills', 'local-skill', 'SKILL.md'), '# Local Skill\n', 'utf-8')

    await mkdir(join(parsifalHome, 'profiles', 'alpha', 'skills'), { recursive: true })
    await mkdir(join(parsifalHome, 'profiles', 'beta', 'skills', 'webui-skill'), { recursive: true })
    await writeFile(join(parsifalHome, 'profiles', 'beta', 'skills', 'webui-skill', 'SKILL.md'), '# Old Profile Skill\n', 'utf-8')
    await mkdir(join(parsifalHome, 'profiles', 'beta', 'skills', 'profile-local'), { recursive: true })
    await writeFile(join(parsifalHome, 'profiles', 'beta', 'skills', 'profile-local', 'SKILL.md'), '# Profile Local\n', 'utf-8')

    const { ParsifalSkillInjector } = await import('../../packages/server/src/services/parsifal/skill-injector')
    const result = await new ParsifalSkillInjector(source).injectMissingSkills()

    expect(result.targets.map(target => target.targetDir)).toEqual([
      join(parsifalHome, 'skills'),
      join(parsifalHome, 'profiles', 'alpha', 'skills'),
      join(parsifalHome, 'profiles', 'beta', 'skills'),
    ])
    expect(result.injected).toEqual(['webui-skill'])
    expect(result.updated).toEqual([])
    expect(result.skipped).toEqual(['webui-skill', 'webui-skill'])

    await expect(readFile(join(parsifalHome, 'skills', 'webui-skill', 'SKILL.md'), 'utf-8')).resolves.toBe('# User WebUI Skill\n')
    await expect(readFile(join(parsifalHome, 'profiles', 'alpha', 'skills', 'webui-skill', 'SKILL.md'), 'utf-8')).resolves.toBe('# WebUI Skill\n')
    await expect(readFile(join(parsifalHome, 'profiles', 'beta', 'skills', 'webui-skill', 'SKILL.md'), 'utf-8')).resolves.toBe('# Old Profile Skill\n')
    await expect(readFile(join(parsifalHome, 'skills', 'local-skill', 'SKILL.md'), 'utf-8')).resolves.toBe('# Local Skill\n')
    await expect(readFile(join(parsifalHome, 'profiles', 'beta', 'skills', 'profile-local', 'SKILL.md'), 'utf-8')).resolves.toBe('# Profile Local\n')
  })
})
