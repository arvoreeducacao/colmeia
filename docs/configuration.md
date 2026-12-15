# Configuration

Every setting comes from an environment variable. Secrets never go in the repository.

| Variable | Required | Default | Meaning |
|---|---|---|---|
| `PORT` | no | `3000` | HTTP port |
| `DATABASE_URL` | no | none | PostgreSQL connection string |
| `TEST_DATABASE_URL` | no | none | PostgreSQL for tests; each test file creates and drops its own schema |
