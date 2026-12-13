#!/bin/sh
# PostgreSQL init hook, only on the fresh T05 volume. Separate database owners.
(
  set -eu
  export T05_CONTENT_PASSWORD="$(cat /run/secrets/luca_content_db)"
  export T05_IDENTITY_PASSWORD="$(cat /run/secrets/luca_identity_db)"
  psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres <<'SQL'
\getenv content_password T05_CONTENT_PASSWORD
\getenv identity_password T05_IDENTITY_PASSWORD
CREATE ROLE luca_content LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'content_password';
CREATE ROLE luca_identity LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'identity_password';
CREATE DATABASE luca_content_stage OWNER luca_content;
CREATE DATABASE luca_identity_stage OWNER luca_identity;
REVOKE ALL ON DATABASE luca_content_stage FROM PUBLIC;
REVOKE ALL ON DATABASE luca_identity_stage FROM PUBLIC;
GRANT CONNECT ON DATABASE luca_content_stage TO luca_content;
GRANT CONNECT ON DATABASE luca_identity_stage TO luca_identity;
SQL
)
