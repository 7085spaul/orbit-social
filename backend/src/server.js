import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import { fileTypeFromBuffer } from 'file-type';
import { randomBytes, scrypt as derive, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { ObjectId } from 'mongodb';
import { connectDatabase } from './db.js';

const secret = process.env.JWT_SECRET;
if (!secret || secret.length < 32 || secret.startsWith('replace-with-')) {
  throw new Error('Set JWT_SECRET to at least 32 random characters.');
}
const { client, users, posts } = await connectDatabase();
const app = express();
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: (process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173').split(',').map(origin => origin.trim()) }));
app.use(express.json({ limit: '24kb' }));

const authLimit = rateLimit({ windowMs: 15 * 60_000, limit: 30, skipSuccessfulRequests: true, message: { error: 'Too many sign-in attempts. Try again later.' } });
const writeLimit = rateLimit({ windowMs: 60_000, limit: 90, message: { error: 'Too many updates. Try again in a minute.' } });
const upload = multer({ limits: { fileSize: 4 * 1024 * 1024, files: 1, fields: 1, fieldSize: 12_000 } });
const scrypt = promisify(derive);
const missingUserSalt = randomBytes(16).toString('hex');
const clean = value => typeof value === 'string' ? value.trim() : '';
const validId = value => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
const publicUser = user => ({ id: user._id.toString(), username: user.username });
const postProjection = { projection: { image: 0 } };
const acceptedImages = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

function session(user) {
  return { user: publicUser(user), token: jwt.sign({}, secret, {
    algorithm: 'HS256', subject: user._id.toString(), issuer: 'orbit-social', expiresIn: '1d',
  }) };
}

async function requireUser(req, res, next) {
  let id;
  try {
    const token = req.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    id = jwt.verify(token, secret, { algorithms: ['HS256'], issuer: 'orbit-social' }).sub;
    if (!validId(id)) throw new Error('Invalid subject');
  } catch {
    return res.status(401).json({ error: 'Please sign in to continue.' });
  }
  const user = await users.findOne({ _id: new ObjectId(id) }, { projection: { username: 1 } });
  if (!user) return res.status(401).json({ error: 'Please sign in to continue.' });
  req.user = publicUser(user);
  next();
}

function present(post) {
  return {
    id: post._id.toString(),
    author: post.author,
    text: post.text,
    imagePath: post.imageMime ? '/api/posts/' + post._id + '/image' : null,
    imageAlt: post.imageAlt ?? '',
    createdAt: post.createdAt,
    likeCount: post.likes.length,
    commentCount: post.comments.length,
    likes: post.likes,
    comments: post.comments,
  };
}

app.get('/api/health', async (_req, res) => {
  await client.db().command({ ping: 1 });
  res.json({ status: 'ok' });
});

app.post('/api/auth/signup', authLimit, async (req, res) => {
  const username = clean(req.body?.username).toLowerCase();
  const email = clean(req.body?.email).toLowerCase();
  const password = req.body?.password;
  if (!/^[a-z0-9_]{3,24}$/.test(username)) return res.status(400).json({ error: 'Use 3–24 letters, digits, or underscores for your username.' });
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) return res.status(400).json({ error: 'Use a password with 8–128 characters.' });
  const salt = randomBytes(16).toString('hex');
  const hash = (await scrypt(password, salt, 64)).toString('hex');
  const user = { username, email, salt, hash, createdAt: new Date() };
  try {
    const { insertedId } = await users.insertOne(user);
    res.status(201).json(session({ ...user, _id: insertedId }));
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'That email or username is already registered.' });
    throw error;
  }
});

app.post('/api/auth/login', authLimit, async (req, res) => {
  const email = clean(req.body?.email).toLowerCase();
  const password = req.body?.password;
  if (!email || email.length > 254 || typeof password !== 'string' || password.length > 128) {
    return res.status(400).json({ error: 'Enter your email and password.' });
  }
  const user = await users.findOne({ email });
  const key = await scrypt(password, user?.salt ?? missingUserSalt, 64);
  if (!user || !timingSafeEqual(key, Buffer.from(user.hash, 'hex'))) {
    return res.status(401).json({ error: 'Email or password is incorrect.' });
  }
  res.json(session(user));
});

app.get('/api/auth/me', requireUser, (req, res) => res.json({ user: req.user }));

app.get('/api/posts', async (req, res) => {
  const pageSize = 8;
  const filter = {};
  if (req.query.cursor !== undefined) {
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor.split('_') : [];
    const [time, id] = cursor;
    const date = new Date(Number(time));
    if (cursor.length !== 2 || !/^\d+$/.test(time ?? '') || !validId(id) || Number.isNaN(date.valueOf())) {
      return res.status(400).json({ error: 'Invalid feed cursor.' });
    }
    filter.$or = [{ createdAt: { $lt: date } }, { createdAt: date, _id: { $lt: new ObjectId(id) } }];
  }
  const page = await posts.find(filter, postProjection).sort({ createdAt: -1, _id: -1 }).limit(pageSize + 1).toArray();
  const last = page[pageSize - 1];
  res.json({ posts: page.slice(0, pageSize).map(present), nextCursor: page.length > pageSize ? last.createdAt.valueOf() + '_' + last._id : null });
});

app.post('/api/posts', writeLimit, requireUser, upload.single('image'), async (req, res) => {
  const text = clean(req.body?.text);
  const image = req.file?.buffer;
  if (!text && !image) return res.status(400).json({ error: 'Write something or attach an image.' });
  if (text.length > 1000) return res.status(400).json({ error: 'Keep posts to 1,000 characters.' });
  const type = image ? await fileTypeFromBuffer(image).catch(() => null) : null;
  if (image && !acceptedImages.has(type?.mime)) return res.status(400).json({ error: 'Choose a JPEG, PNG, WebP, or GIF image.' });
  const post = { author: req.user, text, createdAt: new Date(), likes: [], comments: [] };
  if (image) Object.assign(post, { image, imageMime: type.mime });
  const { insertedId } = await posts.insertOne(post);
  res.status(201).json(present({ ...post, _id: insertedId }));
});

app.param('id', (req, res, next, id) => {
  if (!validId(id)) return res.status(404).json({ error: 'Post not found.' });
  req.postId = new ObjectId(id);
  next();
});

app.get('/api/posts/:id/image', async (req, res) => {
  const post = await posts.findOne({ _id: req.postId }, { projection: { image: 1, imageMime: 1 } });
  if (!post?.image) return res.status(404).json({ error: 'Image not found.' });
  res.type(post.imageMime).set('Cache-Control', 'public, max-age=86400').send(post.image);
});

app.put('/api/posts/:id/like', writeLimit, requireUser, async (req, res) => {
  if (typeof req.body?.liked !== 'boolean') return res.status(400).json({ error: 'Specify whether the post is liked.' });
  const update = req.body.liked
    ? { $addToSet: { likes: req.user } }
    : { $pull: { likes: { id: req.user.id } } };
  const post = await posts.findOneAndUpdate({ _id: req.postId }, update, { ...postProjection, returnDocument: 'after' });
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  res.json(present(post));
});

app.post('/api/posts/:id/comments', writeLimit, requireUser, async (req, res) => {
  const text = clean(req.body?.text);
  if (!text || text.length > 400) return res.status(400).json({ error: 'Write a comment of 1–400 characters.' });
  const comment = { id: new ObjectId().toString(), author: req.user, text, createdAt: new Date() };
  const post = await posts.findOneAndUpdate(
    { _id: req.postId, 'comments.499': { $exists: false } },
    { $push: { comments: comment } },
    { ...postProjection, returnDocument: 'after' },
  );
  if (post) return res.status(201).json(present(post));
  if (await posts.findOne({ _id: req.postId }, { projection: { _id: 1 } })) {
    return res.status(409).json({ error: 'This post has reached 500 comments.' });
  }
  res.status(404).json({ error: 'Post not found.' });
});

app.use((_req, res) => res.status(404).json({ error: 'Route not found.' }));
app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError || error.status === 413) {
    return res.status(error.code === 'LIMIT_FILE_SIZE' || error.status === 413 ? 413 : 400).json({ error: 'Attach one supported image up to 4 MB and keep text within the limit.' });
  }
  if (error.status === 400) return res.status(400).json({ error: 'Invalid request body.' });
  console.error(error.name, error.code ?? '');
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

const server = app.listen(Number(process.env.PORT ?? 4000), '0.0.0.0', () => console.log('Orbit API is listening.'));
function shutdown() {
  server.close(async () => { await client.close(); });
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);

