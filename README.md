# Code Snippet Manager Backend API

High-performance RESTful API service engineered for code snippet management, weighted full-text search indexing, in-memory caching, and real-time execution pipelines.

---

## Overview

The Code Snippet Manager backend is built with Node.js, Express, and MongoDB. It provides a robust, production-grade foundation for managing public and private code libraries, executing weighted multi-language searches, tracking Git-style version snapshots, managing curated collections, and serving code streams for terminal CLI usage.

---

## Architectural and Performance Features

### 1. Parallel Database Execution
All paginated collection and search queries utilize concurrent execution patterns (`Promise.all`) to execute document retrieval and count aggregations simultaneously, cutting database roundtrip latency by up to 50 percent compared to sequential execution.

### 2. Weighted Full-Text Search and Indexing
The MongoDB schema defines compound indexes and weighted text indexes across four core fields:
- Title (weight: 10)
- Tags (weight: 8)
- Description (weight: 5)
- Code content (weight: 2)

Queries with three or more characters utilize full-text search indexing with term relevance scoring. Shorter keyword queries automatically fall back to ReDoS-sanitized prefix regular expressions to ensure responsiveness without resource exhaustion.

### 3. In-Memory Tag Caching
Popular tag queries (`/api/snippets/tags`) are cached in-memory with a five-minute time-to-live (TTL). The cache is automatically invalidated when snippets are created, modified, or removed, eliminating repetitive aggregation pipeline overhead under high read traffic.

### 4. Unbounded Payload Optimization
Listing endpoints exclude large relational arrays such as user like identifiers (`select('-likes')`), reducing JSON payload sizes significantly. Individual user interaction states (`isLiked`) are determined using targeted identifier queries.

### 5. Atomic Metric Increments
Snippet view counts, like counters, and fork metrics use non-blocking atomic MongoDB updates (`$inc`), ensuring concurrent integrity without locking document rows.

### 6. Raw Plaintext Code Streaming
The `GET /api/snippets/:id/raw` endpoint delivers raw source code with standard `text/plain` headers, enabling terminal users to inspect, execute, or pipe code directly into shell interpreters (e.g., `curl -sL <url> | node`).

---

## System Architecture

```
Client Requests
      |
      v
Express Application
      |-- Security Middleware (Helmet, CORS, Rate Limiting)
      |-- Authentication Layer (JWT, Cookie Validation)
      |-- Input Validation (express-validator, Sanitization)
      |
      +---> Route Handlers
      |        |-- Auth Routes (/api/auth)
      |        |-- Snippet Routes (/api/snippets)
      |        |-- Collection Routes (/api/collections)
      |        |-- Search Routes (/api/search)
      |        +-- Version Routes (/api/versions)
      |
      +---> Data & Cache Layer
               |-- In-Memory Tag Cache (5m TTL)
               +-- MongoDB Collections (Text & Compound Indexes)
```

---

## API Reference

### Authentication Endpoints (`/api/auth`)

| Method | Endpoint | Description | Access |
|---|---|---|---|
| `POST` | `/api/auth/register` | Register a new account | Public |
| `POST` | `/api/auth/login` | Authenticate user and issue JWT | Public |
| `GET` | `/api/auth/me` | Fetch authenticated profile and aggregate metrics | Private |
| `PUT` | `/api/auth/profile` | Update profile information and biography | Private |
| `POST` | `/api/auth/logout` | Invalidate session cookies | Private |

### Snippet Endpoints (`/api/snippets`)

| Method | Endpoint | Description | Access |
|---|---|---|---|
| `GET` | `/api/snippets` | Paginated listing with language, tag, and sort filters | Public / Optional Auth |
| `GET` | `/api/snippets/my` | Retrieve snippets authored by current user | Private |
| `GET` | `/api/snippets/tags` | Retrieve popular tags (in-memory cached) | Public |
| `GET` | `/api/snippets/:id` | Fetch full snippet details and increment view count | Public / Optional Auth |
| `GET` | `/api/snippets/:id/raw` | Stream raw code as plaintext for CLI consumption | Public / Optional Auth |
| `POST` | `/api/snippets` | Create a new code snippet | Private |
| `PUT` | `/api/snippets/:id` | Update snippet and create version snapshot | Private (Author) |
| `DELETE` | `/api/snippets/:id` | Remove snippet and cascade associated references | Private (Author) |
| `POST` | `/api/snippets/:id/like` | Toggle like status on a snippet | Private |
| `POST` | `/api/snippets/:id/fork` | Fork snippet into authenticated user account | Private |

### Collection Endpoints (`/api/collections`)

| Method | Endpoint | Description | Access |
|---|---|---|---|
| `GET` | `/api/collections` | List public and owned collections | Public / Optional Auth |
| `GET` | `/api/collections/:id` | Fetch collection details and snippet references | Public / Optional Auth |
| `POST` | `/api/collections` | Create a new curated collection | Private |
| `PUT` | `/api/collections/:id` | Update metadata with Privacy Guard enforcement | Private (Owner) |
| `DELETE` | `/api/collections/:id` | Delete collection and decouple snippet links | Private (Owner) |
| `POST` | `/api/collections/:id/snippets` | Add a snippet to the collection | Private (Owner) |
| `DELETE` | `/api/collections/:id/snippets/:snippetId` | Remove a snippet from the collection | Private (Owner) |

### Search Endpoints (`/api/search`)

| Method | Endpoint | Description | Access |
|---|---|---|---|
| `GET` | `/api/search` | Execute weighted search across snippets or collections | Public / Optional Auth |
| `GET` | `/api/search/suggestions` | Retrieve fast autocomplete tokens for Command Palette | Public / Optional Auth |
| `GET` | `/api/search/trending` | Fetch trending query terms | Public |

### Version Endpoints (`/api/versions`)

| Method | Endpoint | Description | Access |
|---|---|---|---|
| `GET` | `/api/versions/snippet/:snippetId` | Retrieve snapshot history for a snippet | Public / Optional Auth |
| `POST` | `/api/versions/snippet/:snippetId/restore/:versionId` | Revert code to a previous snapshot | Private (Author) |

---

## Security and Integrity Policies

- **Input Allowlisting**: Prevents field-injection attacks by strictly filtering request payloads against defined model properties.
- **Privacy Guard**: Restricts collections containing private snippets from being published as public resources.
- **ReDoS Prevention**: Escapes dynamic regular expression parameters before query construction to safeguard against algorithmic denial of service.
- **Identifier Validation**: Verifies MongoDB ObjectId validity with `mongoose.Types.ObjectId.isValid` to prevent 500 cast errors.
- **Header Hardening**: Implements Helmet middleware with secure HTTP headers and content security controls.

---

## Directory Structure

```
Code-Snippet-Manager-Backend/
|-- middleware/
|   `-- auth.js             # Authentication and authorization guards
|-- models/
|   |-- Collection.js       # Curated collection data schema
|   |-- Favorite.js         # User bookmark associations
|   |-- SearchLog.js        # Search query analytics tracking
|   |-- Snippet.js          # Core snippet model with indexes
|   |-- SnippetVersion.js   # Immutable code revision records
|   `-- User.js             # User accounts and credentials
|-- routes/
|   |-- authRoutes.js       # User session and profile endpoints
|   |-- collectionRoutes.js # Collection management endpoints
|   |-- favoriteRoutes.js   # Bookmark endpoints
|   |-- searchRoutes.js     # Search and suggestion endpoints
|   |-- snippetRoutes.js    # Snippet management endpoints
|   `-- versionRoutes.js    # Revision history and restore endpoints
|-- tests/
|   |-- auth.test.js        # Authentication test suite
|   |-- collections.test.js # Collection logic test suite
|   |-- search.test.js      # Search query test suite
|   |-- snippets.test.js    # Snippet management test suite
|   `-- testHelper.js       # Zero-socket in-memory Express dispatcher
|-- utils/
|   `-- profanityFilter.js  # Content moderation utilities
|-- server.js               # Application bootstrap and middleware setup
`-- vitest.config.js        # Test runner configuration
```

---

## Getting Started

### Prerequisites
- Node.js 18.0.0 or higher
- MongoDB 6.0 or higher (local daemon or Atlas connection URI)
- npm or pnpm

### Installation

1. Navigate to the backend directory:
   ```bash
   cd Code-Snippet-Manager-Backend
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Configure environment variables in `.env`:
   ```env
   PORT=5000
   NODE_ENV=development
   MONGODB_URI=mongodb://localhost:27017/code-snippet-manager
   JWT_SECRET=your_jwt_private_key_here
   CLIENT_URL=http://localhost:5173
   ```

4. Start the development server:
   ```bash
   npm run dev
   ```

---

## Automated Testing

The backend includes a comprehensive Vitest test suite running against an in-memory Express mock dispatcher. This setup provides fast feedback without external socket overhead:

```bash
# Execute all test suites
npm test

# Run tests in watch mode
npx vitest

# Run a targeted test file
npx vitest tests/snippets.test.js
```
