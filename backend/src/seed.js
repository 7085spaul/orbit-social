import { connectDatabase } from './db.js';

const { client, posts } = await connectDatabase();
const examples = [
  { username: 'orbit_team', text: 'Welcome to Orbit! Share a small win from your week or tell us what you’re working on.' },
  { username: 'mira_builds', text: 'I finally finished my first weekend coding project. What’s one thing you wish you knew when you started building apps?' },
  { username: 'devnotes', text: 'Today I learned that a good loading state makes a bigger difference than I expected. What small detail has improved a project you’ve worked on?' },
];

try {
  for (const [index, example] of examples.entries()) {
    await posts.updateOne({ demoKey: example.username }, { $setOnInsert: {
      author: { id: 'demo-' + example.username, username: example.username },
      text: example.text, likes: [], comments: [], createdAt: new Date(Date.now() - (index + 1) * 3600_000),
    } }, { upsert: true });
  }
  console.log('Sample posts are ready.');
} finally { await client.close(); }

