#!/usr/bin/env python3
"""
Cria (ou reseta) o usuário admin da plataforma mova.
Uso:  python3 scripts/create_admin.py
"""
import os
import subprocess
import sys

try:
    from argon2 import PasswordHasher
except ImportError:
    print("Instale argon2-cffi: pip install --break-system-packages argon2-cffi", file=sys.stderr)
    sys.exit(1)

ADMIN_EMAIL = "contato@yoursystem.dev.br"
ADMIN_NAME = "Admin"
ADMIN_PASSWORD = "Mova@2026"  # TROQUE no 1º login!

ph = PasswordHasher()
hash_ = ph.hash(ADMIN_PASSWORD)
print(f"hash gerado ({len(hash_)} chars)")

# psql via heredoc (evita que o bash interprete $ no hash como variável)
sql = f"""
INSERT INTO usuario (first_name, last_name, email, password, tipo, is_active, date_joined)
VALUES ('{ADMIN_NAME}', '', '{ADMIN_EMAIL}', '{hash_}', 'admin', TRUE, NOW())
ON CONFLICT (email) DO UPDATE SET
  password = EXCLUDED.password,
  tipo = 'admin',
  is_active = TRUE;
"""

env = os.environ.copy()
env["PGPASSWORD"] = "pilates"
result = subprocess.run(
    ["psql", "-h", "localhost", "-p", "5532", "-U", "pilates", "-d", "pilates"],
    input=sql, text=True, env=env, capture_output=True,
)
print("STDOUT:", result.stdout)
print("STDERR:", result.stderr)
print("rc:", result.returncode)
