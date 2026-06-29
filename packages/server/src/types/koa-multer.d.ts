declare module '@koa/multer' {
  import type { Middleware } from 'koa'
  import type { Multer, Options } from 'multer'

  function multer(options?: Options): Omit<Multer, 'single' | 'array' | 'fields' | 'none' | 'any'> & {
    single(fieldName: string): Middleware
    array(fieldName: string, maxCount?: number): Middleware
    fields(fields: ReadonlyArray<{ name: string; maxCount?: number }>): Middleware
    none(): Middleware
    any(): Middleware
  }

  namespace multer {
    const diskStorage: typeof import('multer').diskStorage
    const memoryStorage: typeof import('multer').memoryStorage
  }

  export = multer
}
