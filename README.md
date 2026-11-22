# Code Snippet Manager — Backend API ⚡

![Node.js](https://img.shields.io/badge/Node.js-18%2B-green?style=for-the-badge&logo=node.js)
![Express](https://img.shields.io/badge/Express-4.x-black?style=for-the-badge&logo=express)
![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose-47A248?style=for-the-badge&logo=mongodb)
![Vitest](https://img.shields.io/badge/Tested%20with-Vitest-6E9F18?style=for-the-badge&logo=vitest)
![License](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)

A high-performance, production-ready RESTful API backend powering the **Code Snippet Manager** platform. Engineered for speed, scalability, and security, with full-text search indexing, parallelized database queries, in-memory caching, atomic counters, and raw code streaming.

---

## 🚀 Key Performance & Architectural Highlights

- **Parallelized Database Queries (`Promise.all`)**: Replaced blocking sequential calls with concurrent query execution, cutting API latency by ~50%.
- **Weighted Full-Text Search**: MongoDB text indexes with custom weights (`title: 10, tags: 8, description: 5, code: 2`) alongside compound indexes for ultra-fast sorting on public snippets.
- **In-Memory TTL Tag Caching**: High-speed 5-minute memory cache for popular tags (`GET /api/snippets/tags`), with automatic cache invalidation on snippet mutations.
- **Unbounded Payload Weight Minimization**: Strips large arrays (e.g. `likes: [ObjectId]`) from listing endpoints, computing user-specific states via efficient `$in` lookups.
- **Atomic Counters**: Non-blocking atomic increments for view counts and fork counters (`$inc`).
- **Raw Code Streaming**: Plaintext stream endpoint (`GET /api/snippets/:id/raw`) optimized for CLI execution (`curl | node`), terminal automation, and student pipelines.
- **Enterprise Security**: Helmet headers, express rate limiting, cross-origin resource sharing (CORS), strict input allowlisting, and ReDoS-safe regex escaping.

---

## 📁 Project Structure

```
Code-Snippet-Manager-Backend/
├── middleware/
│   └── auth.js             # JWT authentication & optionalAuth middleware
├── models/
│   ├── Collection.js       # Curated snippet collections model
│   ├── Favorite.js         # User bookmarks & favorites model
│   ├── SearchLog.js        # Search query analytics & trending model
│   ├── Snippet.js          # Core snippet model with text & compound indexes
│   ├── SnippetVersion.js   # Git-like version history snapshots
│   └── User.js             # User accounts, auth & profiles
├── routes/
│   ├── authRoutes.js       # Register, login, profile stats, session check
│   ├── collectionRoutes.js # Collection CRUD, privacy guard & cascade delete
│   ├── favoriteRoutes.js   # Bookmark toggling & user favorites list
│   ├── searchRoutes.js     # Text search, filter aggregations & suggestions
│   ├── snippetRoutes.js    # Snippet CRUD, raw code, fork, likes & tags
│   └── versionRoutes.js    # Version history, diff retrieval & restore
├── tests/
│   ├── auth.test.js        # Authentication test suite
│   ├── collections.test.js # Collections & Privacy Guard test suite
│   ├── search.test.js      # Search & query parallelization test suite
│   ├── snippets.test.js    # Snippets CRUD & in-memory cache test suite
│   └── testHelper.js       # Zero-socket in-memory Express dispatcher
├── utils/
│   └── profanityFilter.js  # Content safety & text sanitization
├── server.js               # Express app initialization & server entry
└── vitest.config.js        # Vitest runner configuration
```

---

## 🛠️ Getting Started

### Prerequisites
- **Node.js** v18.0.0 or higher
- **MongoDB** v6.0+ (local instance or MongoDB Atlas cluster)
- **npm** or **pnpm**

### Installation

1. **Clone the repository and navigate to backend**:
   ```bash
   cd Code-Snippet-Manager-Backend
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Configure Environment Variables**:
   Create a `.env` file in the root directory:
   ```env
   PORT=5000
   NODE_ENV=development
   MONGODB_URI=mongodb://localhost:27017/code-snippet-manager
   JWT_SECRET=your_super_secret_jwt_key_here
   CLIENT_URL=http://localhost:5173
   ```

4. **Start the development server**:
   ```bash
   npm run dev
   ```
   The API will be live at `http://localhost:5000`.

---

## 📡 API Endpoints Reference

### 🔐 Authentication (`/api/auth`)
| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| `POST` | `/api/auth/register` | Register a new user | No |
| `POST` | `/api/auth/login` | Log in and receive JWT token | No |
| `GET` | `/api/auth/me` | Get current user profile & aggregate stats | Yes |
| `PUT` | `/api/auth/profile` | Update profile information | Yes |
| `POST` | `/api/auth/logout` | Clear auth cookies and end session | Yes |

### 📝 Code Snippets (`/api/snippets`)
| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| `GET` | `/api/snippets` | List snippets (paginated, sorted, filtered) | Optional |
| `GET` | `/api/snippets/my` | List snippets created by authenticated user | Yes |
| `GET` | `/api/snippets/tags` | Get popular tags (cached in-memory) | No |
| `GET` | `/api/snippets/:id` | Get snippet details (increments view count) | Optional |
| `GET` | `/api/snippets/:id/raw`| Stream plain code directly for CLI / cURL | Optional |
| `POST` | `/api/snippets` | Create a new code snippet | Yes |
| `PUT` | `/api/snippets/:id` | Update snippet & save version snapshot | Yes (Owner) |
| `DELETE` | `/api/snippets/:id` | Delete snippet (cascades favorites/collections)| Yes (Owner) |
| `POST` | `/api/snippets/:id/like`| Toggle like / bookmark | Yes |
| `POST` | `/api/snippets/:id/fork`| Fork a snippet into personal library | Yes |

### 🗂️ Curated Collections (`/api/collections`)
| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| `GET` | `/api/collections` | List public and owned collections | Optional |
| `GET` | `/api/collections/:id` | Get collection details and snippets | Optional |
| `POST` | `/api/collections` | Create new collection | Yes |
| `PUT` | `/api/collections/:id` | Update collection metadata (Privacy Guard) | Yes (Owner) |
| `DELETE` | `/api/collections/:id` | Delete collection | Yes (Owner) |
| `POST` | `/api/collections/:id/snippets` | Add snippet to collection | Yes (Owner) |
| `DELETE` | `/api/collections/:id/snippets/:snippetId` | Remove snippet from collection | Yes (Owner) |

### 🔍 Search & Suggestions (`/api/search`)
| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| `GET` | `/api/search` | Full-text weighted search with filters | Optional |
| `GET` | `/api/search/suggestions` | Fast autocomplete suggestions for Command Palette | Optional |
| `GET` | `/api/search/trending` | List top trending search terms | No |

### 📜 Version History (`/api/versions`)
| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| `GET` | `/api/versions/snippet/:snippetId` | Get version snapshots for a snippet | Optional |
| `POST` | `/api/versions/snippet/:snippetId/restore/:versionId` | Restore a past code version | Yes (Owner) |

---

## 🧪 Running Automated Tests

The backend utilizes **Vitest** with an in-memory HTTP dispatcher that bypasses network socket overhead, running full integration test suites in milliseconds:

```bash
# Run all backend test suites
npm test

# Run tests in watch mode
npx vitest

# Run a specific test suite
npx vitest tests/snippets.test.js
```

---

## 🛡️ Security Features
- **Field Whitelisting**: Blocks unauthorized field injection attacks.
- **Privacy Guard**: Prevents collections containing private snippets from being converted to public collections.
- **ReDoS Protection**: User input sanitization ensures regular expressions cannot be exploited for denial of service.
- **Safe ObjectIDs**: Validates all MongoDB ObjectIDs with `mongoose.Types.ObjectId.isValid()` before querying.
