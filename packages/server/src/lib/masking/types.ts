export type MaskKind = 'company' | 'supplier' | 'person' | 'email' | 'code' | 'generic'

export interface MaskEntity {
  pseudonym: string
  real: string
  kind: MaskKind
}

export interface MaskMap {
  entities: MaskEntity[]
}
