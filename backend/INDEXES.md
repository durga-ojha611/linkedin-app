# MongoDB Indexes — LinkedIn Clone

> **Why this document matters**: Wrong or missing indexes are the #1 cause of
> performance degradation at scale. Every query in our controllers has a
> corresponding index here. Run these in **MongoDB Atlas** under
> `Database → Collections → Indexes`, or in the Mongo shell / Mongoose startup.

---

## How to Apply Indexes

### Option A — MongoDB Shell / Atlas UI
```js
db.<collectionName>.createIndex({ field: 1 }, { options })
```

### Option B — Mongoose (in each model file, already applied)
```js
schema.index({ field: 1 }, { options })
```

> Indexes marked **[APPLIED]** are already defined in the model files.
> Indexes marked **[MANUAL]** require running in Atlas or a migration script.

---

## 1. `users` Collection

| Index | Fields | Type | Options | Reason |
|-------|--------|------|---------|--------|
| Email lookup | `{ email: 1 }` | Single | `unique: true` | Auth — login query |
| Block list reverse lookup | `{ blockList: 1 }` | Single | — | "Who has blocked me?" query in `getBlockContext` |

```js
// [APPLIED] — in User.js
db.users.createIndex({ email: 1 }, { unique: true });
db.users.createIndex({ blockList: 1 });
```

---

## 2. `profiles` Collection

| Index | Fields | Type | Options | Reason |
|-------|--------|------|---------|--------|
| User lookup | `{ user: 1 }` | Single | `unique: true` | `Profile.findOne({ user })` — runs on every auth flow |
| Vanity URL | `{ vanityUrl: 1 }` | Single | `unique: true, sparse: true` | `getProfileByVanityUrl` — direct public URL lookup |
| Headline text search | `{ headline: "text" }` | Text | — | `searchController` — headline search |
| Skills search | `{ skills: 1 }` | Single | — | Future: filter by skill |

```js
// [APPLIED] — in Profile.js
db.profiles.createIndex({ user: 1 }, { unique: true });
db.profiles.createIndex({ vanityUrl: 1 }, { unique: true, sparse: true });
db.profiles.createIndex({ headline: "text" });
db.profiles.createIndex({ skills: 1 });
```

---

## 3. `posts` Collection

| Index | Fields | Type | Options | Reason |
|-------|--------|------|---------|--------|
| User + date | `{ user: 1, createdAt: -1 }` | Compound | — | "All posts by user X" sorted by newest |
| Global feed | `{ createdAt: -1 }` | Single | — | Main feed query (paginated, sorted by newest) |
| Original post | `{ originalPost: 1 }` | Single | — | "How many shares does post X have?" / find all reposts |
| Full-text search | `{ text: "text" }` | Text | — | `searchController` — post content search |

```js
// [APPLIED] — in Post.js
db.posts.createIndex({ user: 1, createdAt: -1 });
db.posts.createIndex({ createdAt: -1 });
db.posts.createIndex({ originalPost: 1 });
db.posts.createIndex({ text: "text" });
```

> ⚠️ **IMPORTANT**: MongoDB allows only **ONE text index per collection**.
> If you need to search multiple fields (e.g., `text` + `imageUrl` alt text),
> use a compound text index: `{ text: "text", "altText": "text" }`.

---

## 4. `comments` Collection

| Index | Fields | Type | Options | Reason |
|-------|--------|------|---------|--------|
| Post + parent + date | `{ post: 1, parentCommentId: 1, createdAt: 1 }` | Compound | — | Primary query: all top-level comments for a post (parentCommentId: null) |
| Replies to comment | `{ parentCommentId: 1, createdAt: 1 }` | Compound | — | Fetch all replies to a specific comment |
| User activity | `{ user: 1, createdAt: -1 }` | Compound | — | "All comments by user X" for audit/activity |

```js
// [APPLIED] — in Comment.js
db.comments.createIndex({ post: 1, parentCommentId: 1, createdAt: 1 });
db.comments.createIndex({ parentCommentId: 1, createdAt: 1 });
db.comments.createIndex({ user: 1, createdAt: -1 });
```

---

## 5. `connectionrequests` Collection

| Index | Fields | Type | Options | Reason |
|-------|--------|------|---------|--------|
| Sender + receiver | `{ sender: 1, receiver: 1 }` | Compound | `unique: true` | Prevents duplicate requests; duplicate-check query |
| Receiver + status | `{ receiver: 1, status: 1 }` | Compound | — | "All pending requests received by user X" |
| Sender + status | `{ sender: 1, status: 1 }` | Compound | — | "All requests sent by user X" |
| **PYMK — both parties** | `{ sender: 1, receiver: 1, status: 1 }` | Compound | — | Core PYMK aggregation: `$match { status: 'accepted', $or: [sender, receiver] $in connectedIds }` |

```js
// [APPLIED] — in ConnectionRequest.js
db.connectionrequests.createIndex({ sender: 1, receiver: 1 }, { unique: true });
db.connectionrequests.createIndex({ receiver: 1, status: 1 });
db.connectionrequests.createIndex({ sender: 1, status: 1 });

// [MANUAL] — Add this for PYMK aggregation performance
db.connectionrequests.createIndex({ sender: 1, receiver: 1, status: 1 });
```

> **PYMK Note**: The `getPYMK` aggregation pipeline does:
> ```
> $match { status: 'accepted', $or: [sender $in connectedIds, receiver $in connectedIds] }
> ```
> The compound index `{ sender: 1, receiver: 1, status: 1 }` combined with the
> existing `{ sender: 1, status: 1 }` and `{ receiver: 1, status: 1 }` indexes
> ensures MongoDB can use index intersection for this `$or` query efficiently.

---

## 6. `messages` Collection

| Index | Fields | Type | Options | Reason |
|-------|--------|------|---------|--------|
| Conversation A→B | `{ sender: 1, receiver: 1, createdAt: 1 }` | Compound | — | Fetch conversation thread between two users |
| Conversation B→A | `{ receiver: 1, sender: 1, createdAt: 1 }` | Compound | — | Reverse direction for bi-directional thread query |
| Unread count | `{ receiver: 1, isRead: 1 }` | Compound | — | Unread message badge count |

```js
// [APPLIED] — in Message.js
db.messages.createIndex({ sender: 1, receiver: 1, createdAt: 1 });
db.messages.createIndex({ receiver: 1, sender: 1, createdAt: 1 });
db.messages.createIndex({ receiver: 1, isRead: 1 });
```

---

## 7. `notifications` Collection

| Index | Fields | Type | Options | Reason |
|-------|--------|------|---------|--------|
| User + read + date | `{ userTo: 1, isRead: 1, createdAt: -1 }` | Compound | — | Primary: fetch notifications sorted by newest, filterable by read status |
| User + read (count) | `{ userTo: 1, isRead: 1 }` | Compound | — | Unread count badge query (`countDocuments({ userTo, isRead: false })`) |

```js
// [APPLIED] — in Notification.js
db.notifications.createIndex({ userTo: 1, isRead: 1, createdAt: -1 });
db.notifications.createIndex({ userTo: 1, isRead: 1 });
```

---

## Summary: Indexes by Status

### ✅ Already Applied in Model Files
All indexes listed above with `[APPLIED]` are already defined via
`schema.index()` in the respective model files. Mongoose creates them
automatically on server startup if they don't exist.

### 🔧 Manual Index to Apply in Atlas

```js
// Run in MongoDB Atlas → Shell, or in a migration script:
db.connectionrequests.createIndex(
  { sender: 1, receiver: 1, status: 1 },
  { name: "pymk_compound_idx" }
);
```

---

## Production Recommendations

1. **Use Atlas Search** (based on Lucene) instead of `$text` indexes for
   full-text search at scale — supports fuzzy matching, autocomplete, and
   ranked results. Drop-in replacement for the search controller.

2. **TTL Index on Notifications**: Auto-delete old notifications after 90 days:
   ```js
   db.notifications.createIndex(
     { createdAt: 1 },
     { expireAfterSeconds: 7776000 } // 90 days
   );
   ```

3. **TTL Index on Profile View History**: Prune old view entries automatically
   (currently done in code; moving to TTL is more efficient at scale):
   ```js
   // viewHistory is embedded — TTL doesn't apply to subdocuments.
   // The code-level pruning in trackProfileView is the correct approach here.
   ```

4. **Partial Indexes on ConnectionRequest**: For the "pending requests" query,
   a partial index filters only relevant documents:
   ```js
   db.connectionrequests.createIndex(
     { receiver: 1, createdAt: -1 },
     { partialFilterExpression: { status: "pending" }, name: "pending_requests_idx" }
   );
   ```

5. **Monitor with Atlas Performance Advisor**: Automatically detects missing
   indexes and slow queries — enable it under `Database → Performance Advisor`.
