import type { createDatabase } from '../db/sql.js';
import { audit } from '../identity/repository.js';
import { decryptMail } from './crypto.js';
import type { LocalMailbox, MailMessage } from './local-mailbox.js';

// Local filesystem transport only. Do not hold this transaction over SMTP/HTTP.
export async function deliverLocalBatch(db: ReturnType<typeof createDatabase>, key: string, mailbox: LocalMailbox, limit = 25) {
  const counts = { deliveredLocal: 0, cancelled: 0, failed: 0 };
  for (let index = 0; index < limit; index++) {
    let claimedId: string | null = null;
    try {
      const outcome = await db.transaction(async sql => {
        const [row] = await sql.query<{ id: string; encrypted_payload: string; credential_id: string }>(`SELECT id, encrypted_payload, credential_id FROM mail_outbox
          WHERE status = 'pending' AND attempts < 3 AND available_at <= UTC_TIMESTAMP(3)
          ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`);
        if (!row) return null;
        claimedId = row.id;
        const [valid] = await sql.query<{ id: string }>(`SELECT t.id FROM email_access_tokens t JOIN users u ON u.id = t.user_id
          WHERE t.id = ? AND t.expires_at > UTC_TIMESTAMP(3) AND t.consumed_at IS NULL AND t.revoked_at IS NULL AND u.status = 'active'`, [row.credential_id]);
        if (!valid) {
          await sql.query("UPDATE mail_outbox SET status = 'cancelled' WHERE id = ?", [row.id]);
          return 'cancelled' as const;
        }
        const message = JSON.parse(decryptMail(key, row.id, row.encrypted_payload)) as MailMessage;
        await mailbox.write(row.id, message);
        await sql.query("UPDATE mail_outbox SET status = 'delivered_local', attempts = attempts + 1, delivered_at = UTC_TIMESTAMP(3), last_error_code = NULL WHERE id = ?", [row.id]);
        await audit(sql, null, 'mail.delivered_local', row.id);
        return 'deliveredLocal' as const;
      });
      if (!outcome) break;
      counts[outcome]++;
    } catch {
      if (!claimedId) throw new Error('Não foi possível consultar a fila local.');
      await db.sql.query(`UPDATE mail_outbox SET status = IF(attempts + 1 >= 3, 'failed', 'pending'), attempts = attempts + 1,
        available_at = DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 1 MINUTE), last_error_code = 'local_delivery_failed' WHERE id = ? AND status = 'pending'`, [claimedId]);
      counts.failed++;
    }
  }
  return counts;
}
