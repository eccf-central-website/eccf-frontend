export interface VaultCapabilities {
  canUpload: boolean
  canReview: boolean
  canPublish: boolean
  canDelete: boolean
  canTaxonomy: boolean
  canManageAll: boolean
}

export interface VaultSessionInfo {
  id: string
  name: string
}
