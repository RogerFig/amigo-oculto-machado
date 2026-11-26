import { createHash } from 'node:crypto';

export type Migration = { id: string; statements: readonly string[] };

// Append new migrations. Never edit statements of an already applied version.
export const migrations: readonly Migration[] = [{
  id: '001_identity_families_events',
  statements: [
    `CREATE TABLE users (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      display_name VARCHAR(120) NOT NULL,
      email VARCHAR(254) NOT NULL,
      status ENUM('active', 'suspended') NOT NULL DEFAULT 'active',
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      UNIQUE KEY users_email_unique (email)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    `CREATE TABLE global_roles (
      user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      role ENUM('platform_admin') NOT NULL,
      PRIMARY KEY (user_id, role),
      FOREIGN KEY (user_id) REFERENCES users(id)
    ) ENGINE=InnoDB`,
    `CREATE TABLE families (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      status ENUM('active', 'suspended') NOT NULL DEFAULT 'active',
      image_storage_key VARCHAR(255) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    `CREATE TABLE family_memberships (
      family_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      role ENUM('organizer', 'member') NOT NULL,
      status ENUM('active', 'revoked') NOT NULL DEFAULT 'active',
      PRIMARY KEY (family_id, user_id),
      KEY memberships_user (user_id),
      FOREIGN KEY (family_id) REFERENCES families(id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    ) ENGINE=InnoDB`,
    `CREATE TABLE events (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      family_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      name VARCHAR(120) NOT NULL,
      state ENUM('draft', 'registration_open', 'registration_closed', 'drawn', 'released', 'closed', 'cancelled') NOT NULL DEFAULT 'draft',
      exchange_at DATETIME(3) NULL,
      confirmation_deadline DATETIME(3) NULL,
      timezone VARCHAR(64) NOT NULL DEFAULT 'America/Sao_Paulo',
      currency CHAR(3) NOT NULL DEFAULT 'BRL',
      gift_min DECIMAL(10,2) NULL,
      gift_max DECIMAL(10,2) NULL,
      instructions TEXT NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      UNIQUE KEY events_family_id (family_id, id),
      FOREIGN KEY (family_id) REFERENCES families(id),
      CHECK (gift_min IS NULL OR gift_min >= 0),
      CHECK (gift_max IS NULL OR gift_max >= 0),
      CHECK (gift_min IS NULL OR gift_max IS NULL OR gift_min <= gift_max)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    `CREATE TABLE sessions (
      token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      expires_at DATETIME(3) NOT NULL,
      revoked_at DATETIME(3) NULL,
      created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      KEY sessions_user (user_id),
      KEY sessions_expiry (expires_at),
      FOREIGN KEY (user_id) REFERENCES users(id)
    ) ENGINE=InnoDB`,
  ],
}, {
  id: '002_password_invitations_audit',
  statements: [
    `CREATE TABLE password_credentials (
      user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      password_hash VARCHAR(255) CHARACTER SET ascii NOT NULL,
      created_at DATETIME(3) NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id)
    ) ENGINE=InnoDB`,
    `CREATE TABLE organizer_invitations (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      family_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      email VARCHAR(254) NOT NULL,
      created_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      expires_at DATETIME(3) NOT NULL,
      created_at DATETIME(3) NOT NULL,
      revoked_at DATETIME(3) NULL,
      accepted_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
      accepted_at DATETIME(3) NULL,
      UNIQUE KEY invitations_token (token_hash),
      KEY invitations_family (family_id),
      FOREIGN KEY (family_id) REFERENCES families(id),
      FOREIGN KEY (created_by) REFERENCES users(id),
      FOREIGN KEY (accepted_by) REFERENCES users(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    `CREATE TABLE audit_events (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      actor_user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      family_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
      action VARCHAR(64) CHARACTER SET ascii NOT NULL,
      target_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      occurred_at DATETIME(3) NOT NULL,
      KEY audit_family_time (family_id, occurred_at),
      FOREIGN KEY (actor_user_id) REFERENCES users(id),
      FOREIGN KEY (family_id) REFERENCES families(id)
    ) ENGINE=InnoDB`,
  ],
}, {
  id: '003_email_access_outbox',
  statements: [
    `ALTER TABLE audit_events MODIFY actor_user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL`,
    `CREATE TABLE email_access_tokens (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      purpose ENUM('login', 'reset_password') NOT NULL,
      expires_at DATETIME(3) NOT NULL,
      created_at DATETIME(3) NOT NULL,
      consumed_at DATETIME(3) NULL,
      revoked_at DATETIME(3) NULL,
      UNIQUE KEY email_access_hash (token_hash),
      KEY email_access_user_purpose (user_id, purpose, created_at),
      FOREIGN KEY (user_id) REFERENCES users(id)
    ) ENGINE=InnoDB`,
    `CREATE TABLE mail_outbox (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      credential_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      encrypted_payload MEDIUMTEXT CHARACTER SET ascii NOT NULL,
      status ENUM('pending', 'delivered_local', 'failed', 'cancelled') NOT NULL DEFAULT 'pending',
      attempts SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      available_at DATETIME(3) NOT NULL,
      created_at DATETIME(3) NOT NULL,
      delivered_at DATETIME(3) NULL,
      last_error_code VARCHAR(40) CHARACTER SET ascii NULL,
      UNIQUE KEY mail_credential (credential_id),
      KEY mail_pending (status, available_at),
      FOREIGN KEY (credential_id) REFERENCES email_access_tokens(id)
    ) ENGINE=InnoDB`,
  ],
}, {
  id: '004_google_identity_flows',
  statements: [
    `CREATE TABLE external_identities (
      provider ENUM('google') NOT NULL,
      subject VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      created_at DATETIME(3) NOT NULL,
      PRIMARY KEY (provider, subject),
      UNIQUE KEY identity_user_provider (user_id, provider),
      FOREIGN KEY (user_id) REFERENCES users(id)
    ) ENGINE=InnoDB`,
    `CREATE TABLE google_oauth_attempts (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      state_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      browser_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      intent ENUM('login', 'link', 'invitation') NOT NULL,
      user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
      session_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
      invitation_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
      encrypted_context MEDIUMTEXT CHARACTER SET ascii NOT NULL,
      created_at DATETIME(3) NOT NULL,
      expires_at DATETIME(3) NOT NULL,
      consumed_at DATETIME(3) NULL,
      UNIQUE KEY google_state (state_hash),
      KEY google_expiry (expires_at),
      FOREIGN KEY (user_id) REFERENCES users(id)
    ) ENGINE=InnoDB`,
  ],
}, {
  id: '005_event_management',
  statements: [
    'ALTER TABLE events ADD COLUMN version INT UNSIGNED NOT NULL DEFAULT 1',
    `CREATE TABLE family_people (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      family_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      name VARCHAR(120) NOT NULL,
      email VARCHAR(254) NULL,
      created_at DATETIME(3) NOT NULL,
      UNIQUE KEY family_person (family_id, id),
      FOREIGN KEY (family_id) REFERENCES families(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    `CREATE TABLE event_people (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      family_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      family_person_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
      name VARCHAR(120) NOT NULL,
      email VARCHAR(254) NULL,
      kind ENUM('person', 'dependent') NOT NULL,
      participating BOOLEAN NOT NULL,
      confirmation ENUM('pending', 'confirmed', 'declined') NOT NULL DEFAULT 'pending',
      own_access BOOLEAN NOT NULL,
      confirmed_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
      confirmed_at DATETIME(3) NULL,
      created_at DATETIME(3) NOT NULL,
      UNIQUE KEY event_person (family_id, event_id, id),
      UNIQUE KEY event_family_person (event_id, family_person_id),
      FOREIGN KEY (family_id, event_id) REFERENCES events(family_id, id),
      FOREIGN KEY (family_id, family_person_id) REFERENCES family_people(family_id, id),
      FOREIGN KEY (confirmed_by) REFERENCES users(id),
      CHECK (participating = 1 OR confirmation = 'pending'),
      CHECK (kind <> 'dependent' OR participating = 1)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    `CREATE TABLE event_guardians (
      family_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      dependent_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      guardian_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      granted_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      granted_at DATETIME(3) NOT NULL,
      PRIMARY KEY (event_id, dependent_id, guardian_id),
      FOREIGN KEY (family_id, event_id, dependent_id) REFERENCES event_people(family_id, event_id, id),
      FOREIGN KEY (family_id, event_id, guardian_id) REFERENCES event_people(family_id, event_id, id),
      FOREIGN KEY (granted_by) REFERENCES users(id),
      CHECK (dependent_id <> guardian_id)
    ) ENGINE=InnoDB`,
  ],
}, {
  id: '006_event_restrictions',
  statements: [
    `CREATE TABLE event_restrictions (
      family_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      giver_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      recipient_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      created_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      created_at DATETIME(3) NOT NULL,
      PRIMARY KEY (event_id, giver_id, recipient_id),
      FOREIGN KEY (family_id, event_id, giver_id) REFERENCES event_people(family_id, event_id, id),
      FOREIGN KEY (family_id, event_id, recipient_id) REFERENCES event_people(family_id, event_id, id),
      FOREIGN KEY (created_by) REFERENCES users(id),
      CHECK (giver_id <> recipient_id)
    ) ENGINE=InnoDB`,
  ],
}, {
  id: '007_private_event_draws',
  statements: [
    `CREATE TABLE event_draws (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      family_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      request_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      source_version INT UNSIGNED NOT NULL,
      participant_count SMALLINT UNSIGNED NOT NULL,
      rule_count SMALLINT UNSIGNED NOT NULL,
      declined_count SMALLINT UNSIGNED NOT NULL,
      created_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      created_at DATETIME(3) NOT NULL,
      UNIQUE KEY draw_event (event_id),
      UNIQUE KEY draw_request (request_id),
      UNIQUE KEY family_event_draw (family_id, event_id, id),
      FOREIGN KEY (family_id, event_id) REFERENCES events(family_id, id),
      FOREIGN KEY (created_by) REFERENCES users(id),
      CHECK (participant_count BETWEEN 2 AND 500)
    ) ENGINE=InnoDB`,
    `CREATE TABLE draw_entries (
      family_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      draw_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      participant_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      display_name VARCHAR(120) NOT NULL,
      PRIMARY KEY (draw_id, participant_id),
      UNIQUE KEY draw_entry_scope (family_id, event_id, draw_id, participant_id),
      FOREIGN KEY (family_id, event_id, draw_id) REFERENCES event_draws(family_id, event_id, id),
      FOREIGN KEY (family_id, event_id, participant_id) REFERENCES event_people(family_id, event_id, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    `CREATE TABLE draw_pairs (
      family_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      draw_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      giver_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      recipient_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      PRIMARY KEY (draw_id, giver_id),
      UNIQUE KEY draw_recipient (draw_id, recipient_id),
      FOREIGN KEY (family_id, event_id, draw_id, giver_id) REFERENCES draw_entries(family_id, event_id, draw_id, participant_id),
      FOREIGN KEY (family_id, event_id, draw_id, recipient_id) REFERENCES draw_entries(family_id, event_id, draw_id, participant_id),
      CHECK (giver_id <> recipient_id)
    ) ENGINE=InnoDB`,
  ],
}, {
  id: '008_released_individual_results',
  statements: [
    `CREATE TABLE result_releases (
      draw_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      family_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      source_version INT UNSIGNED NOT NULL,
      released_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      released_at DATETIME(3) NOT NULL,
      UNIQUE KEY release_event (event_id),
      FOREIGN KEY (family_id, event_id, draw_id) REFERENCES event_draws(family_id, event_id, id),
      FOREIGN KEY (released_by) REFERENCES users(id)
    ) ENGINE=InnoDB`,
    `CREATE TABLE result_grants (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      family_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      draw_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      participant_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      recipient_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      kind ENUM('self', 'guardian') NOT NULL,
      generation INT UNSIGNED NOT NULL DEFAULT 1,
      token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
      token_expires_at DATETIME(3) NULL,
      bound_user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
      granted_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      granted_at DATETIME(3) NOT NULL,
      revoked_at DATETIME(3) NULL,
      UNIQUE KEY grant_recipient (draw_id, participant_id, recipient_id),
      UNIQUE KEY grant_token (token_hash),
      KEY grant_bound_user (bound_user_id),
      FOREIGN KEY (family_id, event_id, draw_id, participant_id) REFERENCES draw_entries(family_id, event_id, draw_id, participant_id),
      FOREIGN KEY (family_id, event_id, recipient_id) REFERENCES event_people(family_id, event_id, id),
      FOREIGN KEY (bound_user_id) REFERENCES users(id),
      FOREIGN KEY (granted_by) REFERENCES users(id),
      CHECK ((kind = 'self' AND participant_id = recipient_id) OR (kind = 'guardian' AND participant_id <> recipient_id))
    ) ENGINE=InnoDB`,
    `CREATE TABLE result_views (
      id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      grant_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      generation INT UNSIGNED NOT NULL,
      channel ENUM('link', 'session') NOT NULL,
      viewer_user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
      first_revealed_at DATETIME(3) NOT NULL,
      UNIQUE KEY view_once (grant_id, generation, channel),
      FOREIGN KEY (grant_id) REFERENCES result_grants(id),
      FOREIGN KEY (viewer_user_id) REFERENCES users(id),
      CHECK ((channel = 'link' AND viewer_user_id IS NULL) OR (channel = 'session' AND viewer_user_id IS NOT NULL))
    ) ENGINE=InnoDB`,
  ],
}];

export function checksum(migration: Migration): string {
  return createHash('sha256').update(JSON.stringify(migration.statements)).digest('hex');
}
