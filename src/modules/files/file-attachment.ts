export interface FileAttachmentTarget {
  resourceName: string;
  entityType: string;
  entityId: string;
}

export const RESOURCE_NAME_PATTERN = /^[A-Z][A-Z0-9_]{1,63}$/;
export const ENTITY_TYPE_PATTERN = /^[A-Z][A-Z0-9_]{1,63}$/;
