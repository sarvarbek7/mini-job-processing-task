# Job Processing Platform

A production-ready background job processing platform built with **NestJS**, **TypeScript**, **PostgreSQL**, **TypeORM**, **Redis**, and **BullMQ**.

## Features

- **JWT Authentication** with role-based authorization (ADMIN / USER)
- **Task Management** — create, list, cancel, reprocess tasks
- **Idempotency** — duplicate task prevention via `idempotency_key` (DB unique constraint)
- **Background Processing** — BullMQ workers with configurable concurrency
- **Retry with Exponential Backoff** — up to 3 attempts (2s → 4s → 8s)
- **Dead-Letter Queue** — permanently failed tasks moved to `tasks-dead-letter` queue
- **Rate Limiting** — per-task-type sliding window via Redis (e.g., email: 5/min, report: 2/min)
- **Scheduling** — delayed task execution via `scheduledAt`
- **Priority Queue** — high/normal/low mapped to BullMQ numeric priorities
- **Metrics** — aggregated task stats (ADMIN only)
- **Swagger/OpenAPI** — full API documentation at `/api`
- **Docker Compose** — PostgreSQL, Redis, and the app in containers

---

## Quick Start

### Prerequisites

- Node.js 20+
- Docker & Docker Compose (for infrastructure)

### 1. Clone & Install

```bash
git clone <repo-url>
cd mini-job-processing-task
npm install
```

### 2. Environment Setup

```bash
cp .env.example .env
# Edit .env with your settings (defaults work with Docker Compose)
```

### 3. Start Infrastructure

```bash
docker compose up -d postgres redis
```

### 4. Run Migrations

```bash
npm run migration:run
```

### 5. Seed Admin User

```bash
npm run seed:admin
# Creates: admin@example.com / admin123
```

### 6. Start the Application

```bash
npm run start:dev
```

The API is available at `http://localhost:3000`
Swagger UI at `http://localhost:3000/api`

### Full Docker Setup (Alternative)

```bash
docker compose up --build
```

---

## Architecture

```
src/
├── auth/              # Authentication (register, login, JWT strategy)
├── common/
│   ├── decorators/    # @Public(), @Roles(), @CurrentUser()
│   ├── dto/           # Shared DTOs (error, pagination)
│   ├── enums/         # Role, TaskStatus, TaskPriority
│   ├── filters/       # Global exception filter
│   └── guards/        # JwtAuthGuard, RolesGuard
├── config/            # Database, Redis, JWT, rate-limit configs
├── health/            # Health check endpoint
├── metrics/           # Aggregated task metrics (ADMIN)
├── mock/              # MockService (simulates 2-5s work, ~25% failure)
├── tasks/             # Task CRUD, BullMQ enqueue
├── users/             # User entity and service
├── worker/            # BullMQ processor (retries, rate limiting, DLQ)
├── migrations/        # TypeORM migrations
└── seeds/             # Admin seed script
```

### Request Flow

```
Client → AuthGuard → RolesGuard → Controller → Service → DB/Queue
                                                           ↓
                                              BullMQ Worker (async)
                                                           ↓
                                              MockService (simulated work)
```

---

## API Endpoints

| Method | Path | Auth | Role | Description |
|--------|------|------|------|-------------|
| POST | `/auth/register` | No | — | Register a new user |
| POST | `/auth/login` | No | — | Login, get JWT |
| POST | `/tasks` | Yes | Any | Create a task |
| GET | `/tasks` | Yes | Any | List tasks (filtered) |
| POST | `/tasks/:id/cancel` | Yes | Owner/ADMIN | Cancel a PENDING task |
| POST | `/tasks/:id/reprocess` | Yes | ADMIN | Reprocess a FAILED task |
| GET | `/metrics` | Yes | ADMIN | Task metrics |
| GET | `/health` | No | — | Health check |

---

## curl Examples

### Register

```bash
curl -X POST http://localhost:3000/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email": "user@test.com", "password": "pass123"}'
```

### Login

```bash
curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email": "admin@example.com", "password": "admin123"}'
```

### Create Task

```bash
curl -X POST http://localhost:3000/tasks \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{
    "type": "email",
    "priority": "high",
    "payload": {"to": "user@test.com", "subject": "Hello"},
    "idempotencyKey": "unique-key-001"
  }'
```

### Create Scheduled Task

```bash
curl -X POST http://localhost:3000/tasks \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{
    "type": "report",
    "priority": "normal",
    "payload": {"reportId": 42},
    "idempotencyKey": "report-42",
    "scheduledAt": "2025-12-01T10:00:00Z"
  }'
```

### List Tasks

```bash
curl "http://localhost:3000/tasks?status=PENDING&type=email&page=1&limit=10" \
  -H "Authorization: Bearer <TOKEN>"
```

### Cancel Task

```bash
curl -X POST http://localhost:3000/tasks/<TASK_ID>/cancel \
  -H "Authorization: Bearer <TOKEN>"
```

### Reprocess Failed Task (ADMIN)

```bash
curl -X POST http://localhost:3000/tasks/<TASK_ID>/reprocess \
  -H "Authorization: Bearer <TOKEN>"
```

### Metrics (ADMIN)

```bash
curl http://localhost:3000/metrics \
  -H "Authorization: Bearer <TOKEN>"
```

---

## Design Decisions & Tradeoffs

### Idempotency

- **Approach**: DB unique constraint on `idempotency_key` + application-level check
- **Behavior**: If a key already exists, the existing task is returned (HTTP 200 semantics, not 409)
- **Tradeoff**: Simpler than distributed locks; small race window between check and insert is caught by the DB constraint

### Concurrency / Double-Processing Prevention

- **Approach**: Atomic `UPDATE ... WHERE status IN ('PENDING', 'PROCESSING')` with affected-row check
- **Why**: No advisory locks or pessimistic locking needed — the conditional UPDATE is race-free
- **BullMQ concurrency**: Set to 5 — allows parallel processing while DB-level guards prevent duplicates

### Rate Limiting

- **Approach**: Redis sorted-set sliding window (per task type, globally)
- **Tradeoff**: Global limits protect downstream systems uniformly. Per-user limits would be fairer but add complexity.
- **Config**: `email` → 5/min, `report` → 2/min (configurable in `src/config/rate-limit.config.ts`)
- **Behavior**: When rate limit is exceeded, the task is reverted to PENDING and the job retries with backoff

### Retry & Backoff

- **Strategy**: Exponential backoff — base delay 2s → retries at 2s, 4s, 8s
- **Max attempts**: 3 (configurable per job)
- **On permanent failure**: Task marked FAILED, job moved to `tasks-dead-letter` queue

### Reprocessing

- **Behavior**: Attempt count is preserved (history matters), status reset to PENDING, re-enqueued
- **Only FAILED tasks** can be reprocessed

### Priority Mapping

BullMQ uses numeric priority where **lower = higher priority**:
- `high` → 1
- `normal` → 5
- `low` → 10

### Password Hashing

- **bcrypt** with 10 salt rounds (industry standard, good balance of security and performance)

---

## Running Tests

```bash
npm test
```

---

## Scripts

| Command | Description |
|---------|-------------|
| `npm run start:dev` | Start in watch mode |
| `npm run build` | Build for production |
| `npm run start:prod` | Start production build |
| `npm run migration:run` | Run TypeORM migrations |
| `npm run migration:revert` | Revert last migration |
| `npm run seed:admin` | Create admin user |
| `npm test` | Run unit tests |

---

## License

UNLICENSED
