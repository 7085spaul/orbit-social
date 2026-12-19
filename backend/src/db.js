import { MongoClient } from 'mongodb';

export async function connectDatabase() {
  const client = new MongoClient(process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017', {
    serverSelectionTimeoutMS: 10000,
    promoteBuffers: true,
  });
  try {
    await client.connect();
    const db = client.db(process.env.MONGODB_DB ?? 'orbit_social');
    const users = db.collection('users');
    const posts = db.collection('posts');
    await Promise.all([
      users.createIndex({ email: 1 }, { unique: true }),
      users.createIndex({ username: 1 }, { unique: true }),
      posts.createIndex({ createdAt: -1, _id: -1 }),
    ]);
    return { client, users, posts };
  } catch (error) {
    await client.close();
    throw error;
  }
}

