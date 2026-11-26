import type { Sql } from '../db/sql.js';

export type Principal = { id: string; displayName: string; platformAdmin: boolean };
export type FamilySummary = { id: string; name: string; status: 'active' | 'suspended'; hasImage: boolean };
export type EventSummary = { id: string; name: string; state: string };

export interface AccessRepository {
  resolveSession(tokenHash: string): Promise<Principal | null>;
  listPlatformFamilies(): Promise<FamilySummary[]>;
  listOrganizerFamilies(userId: string): Promise<FamilySummary[]>;
  findOrganizerFamily(userId: string, familyId: string): Promise<FamilySummary | null>;
  listFamilyEvents(familyId: string): Promise<EventSummary[]>;
}

export function createAccessRepository(sql: Sql): AccessRepository {
  return {
    async resolveSession(tokenHash) {
      const [user] = await sql.query<{ id: string; display_name: string; platform_admin: number }>(`
        SELECT u.id, u.display_name,
          EXISTS(SELECT 1 FROM global_roles g WHERE g.user_id = u.id AND g.role = 'platform_admin') AS platform_admin
        FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.revoked_at IS NULL
          AND s.expires_at > UTC_TIMESTAMP(3) AND u.status = 'active'
        LIMIT 1`, [tokenHash]);
      return user ? { id: user.id, displayName: user.display_name, platformAdmin: Boolean(user.platform_admin) } : null;
    },
    async listPlatformFamilies() {
      const rows = await sql.query<{ id: string; name: string; status: FamilySummary['status']; has_image: number }>(`
        SELECT id, name, status, (image_storage_key IS NOT NULL) AS has_image
        FROM families ORDER BY name, id LIMIT 100`);
      return rows.map(row => ({ id: row.id, name: row.name, status: row.status, hasImage: Boolean(row.has_image) }));
    },
    async listOrganizerFamilies(userId) {
      const rows = await sql.query<{ id: string; name: string; status: FamilySummary['status']; has_image: number }>(`
        SELECT f.id, f.name, f.status, (f.image_storage_key IS NOT NULL) AS has_image
        FROM families f JOIN family_memberships m ON m.family_id = f.id
        WHERE m.user_id = ? AND m.role = 'organizer' AND m.status = 'active' AND f.status = 'active'
        ORDER BY f.name, f.id LIMIT 100`, [userId]);
      return rows.map(row => ({ id: row.id, name: row.name, status: row.status, hasImage: Boolean(row.has_image) }));
    },
    async findOrganizerFamily(userId, familyId) {
      const [row] = await sql.query<{ id: string; name: string; status: FamilySummary['status']; has_image: number }>(`
        SELECT f.id, f.name, f.status, (f.image_storage_key IS NOT NULL) AS has_image
        FROM families f JOIN family_memberships m ON m.family_id = f.id
        WHERE f.id = ? AND f.status = 'active' AND m.user_id = ?
          AND m.role = 'organizer' AND m.status = 'active' LIMIT 1`, [familyId, userId]);
      return row ? { id: row.id, name: row.name, status: row.status, hasImage: Boolean(row.has_image) } : null;
    },
    listFamilyEvents(familyId) {
      return sql.query<EventSummary>('SELECT id, name, state FROM events WHERE family_id = ? ORDER BY created_at DESC, id LIMIT 100', [familyId]);
    },
  };
}
