/**
 * The audit log's `entity_id` is a uuid column, and the site settings are one
 * row whose id is 'default'. Both screens that save that row — Site settings
 * (`SiteSettings`) and Shop settings (`ShopSettings`) — file their history
 * under this fixed id, so the row has one history and the entity type tells
 * the two apart.
 *
 * Logging the row's own id made Postgres refuse the audit write after the
 * settings were saved: the request answered 500 about a save that had
 * happened (UI audit 2026-12-17, finding A). The value is the one Shop
 * settings has used since it was written, so its history is kept.
 */
export const SITE_SETTINGS_AUDIT_ID = '00000000-0000-4000-8000-000000005f00';
