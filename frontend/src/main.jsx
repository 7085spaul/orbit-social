import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowDown, ArrowRight, AudioLines, Camera, CirclePlus, Compass, Heart, LogOut, MessageCircle, Plus, Radio, Send, X } from 'lucide-react';
import './styles.css';

const apiBase = (import.meta.env.VITE_API_URL || 'http://localhost:4000').replace(/\/$/, '');
const sessionKey = 'orbit.session';
const imageFormats = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

async function request(path, { token, method = 'GET', body, signal } = {}) {
  const form = body instanceof FormData;
  let response;
  try {
    response = await fetch(apiBase + '/api' + path, {
      method, signal,
      headers: { ...(token && { Authorization: 'Bearer ' + token }), ...(body && !form && { 'Content-Type': 'application/json' }) },
      body: body && (form ? body : JSON.stringify(body)),
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('Could not reach Orbit. Check your connection and try again.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || 'Request failed. Please try again.'), { status: response.status });
  return data;
}

function readSession() {
  try { return JSON.parse(sessionStorage.getItem(sessionKey)); } catch { return null; }
}

function Avatar({ username }) {
  const hue = Array.from(username).reduce((value, letter) => (value * 31 + letter.charCodeAt(0)) % 360, 0);
  return <span className="avatar" style={{ '--hue': hue }} aria-hidden="true">{username.slice(0, 2).toUpperCase()}</span>;
}

function AuthDialog({ mode, onMode, onClose, onSuccess }) {
  const dialog = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { dialog.current.showModal(); }, []);
  const signup = mode === 'signup';

  async function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try { onSuccess(await request('/auth/' + mode, { method: 'POST', body })); }
    catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }

  return <dialog ref={dialog} aria-labelledby="auth-title" onCancel={onClose}>
    <div className="dialog-top">
      <div className="brand-mark"><AudioLines size={23} /></div>
      <button type="button" className="icon-button" aria-label="Close" onClick={onClose}><X size={22} /></button>
    </div>
    <h2 id="auth-title">{signup ? 'Create your account' : 'Welcome back'}</h2>
    <form className="auth-form" onSubmit={submit}>
      {signup && <label>Username<input name="username" autoComplete="username" required minLength={3} maxLength={24} pattern="[A-Za-z0-9_]+" /></label>}
      <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <label>Password<input name="password" type="password" autoComplete={signup ? 'new-password' : 'current-password'} required minLength={signup ? 8 : undefined} maxLength={128} /></label>
      <ErrorLine error={error} />
      <button className="primary" disabled={busy}>{busy ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}</button>
    </form>
    <p className="switch">{signup ? 'Already have an account?' : 'New to Orbit?'} <button disabled={busy} className="text-button" onClick={() => onMode(signup ? 'login' : 'signup')}>{signup ? 'Sign in' : 'Create an account'}</button></p>
  </dialog>;
}

function ErrorLine({ error }) {
  return error && <p className="error" role="alert">{error}</p>;
}

function Composer({ session, onPost, onAuth, onExpired, textarea }) {
  const [text, setText] = useState('');
  const [image, setImage] = useState(null);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef(null);

  useEffect(() => {
    if (!image) { setPreview(''); return; }
    const url = URL.createObjectURL(image);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  function choose(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    if (!imageFormats.includes(file.type) || file.size > 4 * 1024 * 1024) {
      setError('Choose a JPEG, PNG, WebP, or GIF up to 4 MB.');
      return;
    }
    setImage(file);
    setError('');
  }

  async function submit(event) {
    event.preventDefault();
    if (!session) return onAuth();
    const body = new FormData();
    body.set('text', text);
    if (image) body.set('image', image);
    setBusy(true);
    setError('');
    try {
      const post = await request('/posts', { token: session.token, method: 'POST', body });
      onPost(post);
      setText('');
      setImage(null);
    } catch (error) {
      if (error.status === 401) onExpired();
      setError(error.message);
    } finally { setBusy(false); }
  }

  return <form className="panel composer" id="compose" onSubmit={submit}>
    <div className="section-label"><CirclePlus size={18} /> <h2>Create a post</h2></div>
    <div className="compose-input">
      <Avatar username={session?.user.username ?? 'You'} />
      <textarea ref={textarea} value={text} maxLength={1000} disabled={busy} aria-label="Post text" placeholder="What’s on your mind?" onChange={event => setText(event.target.value)} />
    </div>
    {preview && <div className="attachment"><img src={preview} alt="Attachment preview" /><button type="button" className="icon-button" disabled={busy} aria-label="Remove image" onClick={() => setImage(null)}><X size={18} /></button></div>}
    <ErrorLine error={error} />
    <div className="compose-footer">
      <input ref={input} type="file" hidden accept={imageFormats.join(',')} onChange={choose} />
      <button type="button" className="secondary" disabled={busy} onClick={() => input.current.click()}><Camera size={18} /> <span>Photo</span></button>
      {text.length > 0 && <span className="char-count">{text.length}/1000</span>}
      <button className="primary" disabled={busy || (!!session && !text.trim() && !image)}>{busy ? 'Posting…' : 'Post'} <ArrowRight size={17} /></button>
    </div>
  </form>;
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function PostCard({ post, session, onUpdate, onAuth, onExpired }) {
  const [showComments, setShowComments] = useState(false);
  const [showLikes, setShowLikes] = useState(false);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingLike, setPendingLike] = useState(null);
  const [pendingComment, setPendingComment] = useState('');
  const [error, setError] = useState('');
  const savedLike = post.likes.some(user => user.id === session?.user.id);
  const liked = pendingLike ?? savedLike;
  const likeCount = post.likeCount + Number(liked) - Number(savedLike);
  const commentCount = post.commentCount + Number(Boolean(pendingComment));

  async function mutate(kind) {
    if (!session) return onAuth();
    const addingComment = kind === 'comments';
    setBusy(true);
    setError('');
    if (addingComment) setPendingComment(comment.trim());
    else setPendingLike(!liked);
    try {
      onUpdate(await request('/posts/' + post.id + '/' + kind, {
        token: session.token,
        method: addingComment ? 'POST' : 'PUT',
        body: addingComment ? { text: comment } : { liked: !liked },
      }));
      if (addingComment) setComment('');
    } catch (error) {
      if (error.status === 401) onExpired();
      setError(error.message);
    } finally {
      setBusy(false);
      setPendingLike(null);
      setPendingComment('');
    }
  }

  return <article className="panel post">
    <header className="post-header">
      <Avatar username={post.author.username} />
      <div><strong>@{post.author.username}</strong><time dateTime={post.createdAt}>{dateFormat.format(new Date(post.createdAt))}</time></div>
    </header>
    {post.text && <p className="post-text">{post.text}</p>}
    {post.imagePath && <img className="post-image" src={apiBase + post.imagePath} alt={post.imageAlt || 'Photo shared by @' + post.author.username} loading="lazy" />}
    <footer className="post-actions">
      <button className={'action' + (liked ? ' liked' : '')} type="button" aria-pressed={liked} aria-label={liked ? 'Unlike post' : 'Like post'} disabled={busy} onClick={() => mutate('like')}><Heart size={19} fill={liked ? 'currentColor' : 'none'} /><span>{liked ? 'Liked' : 'Like'}</span></button>
      <button className="action count" type="button" aria-expanded={showLikes} aria-label={likeCount + ' likes, see who liked this post'} onClick={() => setShowLikes(!showLikes)}>{likeCount}</button>
      <button className="action comment-action" type="button" aria-expanded={showComments} onClick={() => setShowComments(!showComments)}><MessageCircle size={19} /> {commentCount} {commentCount === 1 ? 'comment' : 'comments'}</button>
    </footer>
    {showLikes && <p className="people">{post.likes.length ? post.likes.map(user => '@' + user.username).join(', ') : 'No likes yet.'}</p>}
    {showComments && <section className="comments" aria-label="Comments">
      {!commentCount && <p className="muted">Be the first to comment.</p>}
      {post.comments.map(entry => <div className="comment" key={entry.id}>
        <Avatar username={entry.author.username} />
        <div><strong>@{entry.author.username}</strong><p>{entry.text}</p></div>
      </div>)}
      {pendingComment && <div className="comment muted"><p>{pendingComment} · Sending…</p></div>}
      {session ? <form className="comment-form" onSubmit={event => { event.preventDefault(); if (comment.trim() && !busy) mutate('comments'); }}>
        <input aria-label="Write a comment" placeholder="Write a comment…" maxLength={400} value={comment} disabled={busy} onChange={event => setComment(event.target.value)} />
        <button className="primary" aria-label="Send comment" disabled={busy || !comment.trim()}><Send size={17} /></button>
      </form> : <button type="button" className="secondary" onClick={onAuth}>Sign in to comment</button>}
    </section>}
    <ErrorLine error={error} />
  </article>;
}

function App() {
  const [session, setSession] = useState(readSession);
  const [mode, setMode] = useState(null);
  const [posts, setPosts] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [status, setStatus] = useState('initial');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const textarea = useRef(null);
  const feedPending = useRef(false);

  function saveSession(value) {
    if (value) sessionStorage.setItem(sessionKey, JSON.stringify(value));
    else sessionStorage.removeItem(sessionKey);
    setSession(value);
  }
  const onAuth = () => setMode('login');
  function onExpired() { saveSession(null); onAuth(); }

  useEffect(() => {
    if (!session?.token) return;
    const controller = new AbortController();
    request('/auth/me', { token: session.token, signal: controller.signal })
      .catch(error => { if (error.status === 401) saveSession(null); });
    return () => controller.abort();
  }, [session?.token]);

  async function load(next = null) {
    if (feedPending.current) return;
    feedPending.current = true;
    setStatus(next ? 'more' : 'initial');
    setError('');
    try {
      const data = await request('/posts' + (next ? '?cursor=' + encodeURIComponent(next) : ''));
      setPosts(previous => {
        const known = new Set(previous.map(post => post.id));
        return [...previous, ...data.posts.filter(post => !known.has(post.id))];
      });
      setCursor(data.nextCursor);
      setStatus('ready');
    } catch (error) {
      setError(error.message);
      setStatus('failed');
    } finally { feedPending.current = false; }
  }

  useEffect(() => { load(); }, []);
  function newPost() {
    document.getElementById('compose').scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    textarea.current?.focus({ preventScroll: true });
  }

  return <>
    <header className="topbar"><div className="top-inner">
      <a className="brand" href="#top"><span className="brand-mark"><AudioLines size={23} /></span> Orbit<span className="brand-social"> Social</span></a>
      <div className="account">
        {session ? <><Avatar username={session.user.username} /><span className="account-name">@{session.user.username}</span><button className="icon-button" title="Sign out" aria-label="Sign out" onClick={() => { saveSession(null); setNotice('Signed out.'); }}><LogOut size={19} /></button></>
          : <><button className="text-button" onClick={onAuth}>Sign in</button><button className="primary join" onClick={() => setMode('signup')}>Join Orbit <ArrowRight size={16} /></button></>}
      </div>
    </div></header>
    <main id="top" className="layout">
      <aside className="sidebar" aria-label="Navigation">
        <a className="nav-item current" href="#feed"><Compass size={20} /> Community feed</a>
        <button className="nav-item" onClick={newPost}><CirclePlus size={20} /> Create a post</button>
      </aside>
      <div className="content">
        <section className="intro"><div className="intro-icon"><Radio size={28} /></div><div><h1>Community feed</h1><p>Share an update, post a photo, or join the conversation.</p></div></section>
        <Composer session={session} textarea={textarea} onAuth={onAuth} onExpired={onExpired} onPost={post => { setPosts(previous => [post, ...previous.filter(item => item.id !== post.id)]); setNotice('Post published.'); }} />
        <span className="sr-only" role="status">{notice}</span>
        <section id="feed" aria-labelledby="feed-title">
          <div className="feed-title"><h2 id="feed-title">Latest posts</h2><span className="feed-note"><span /> Public feed</span></div>
          {posts.map(post => <PostCard key={post.id} post={post} session={session} onAuth={onAuth} onExpired={onExpired} onUpdate={next => setPosts(previous => previous.map(item => item.id === next.id ? next : item))} />)}
          {status === 'initial' && <p className="state panel" role="status">Loading posts…</p>}
          {status === 'ready' && !posts.length && <div className="state panel"><MessageCircle size={28} /><h3>No posts yet</h3><p>Start the conversation with the first post.</p><button className="secondary" onClick={newPost}>Write a post</button></div>}
          {error && <div className="state panel"><ErrorLine error={error} /><button className="secondary" onClick={() => load(cursor)}>Try again</button></div>}
          {cursor && status !== 'failed' && <button className="secondary load" disabled={status === 'more'} onClick={() => load(cursor)}>{status === 'more' ? 'Loading…' : 'Load more posts'} <ArrowDown size={17} /></button>}
        </section>
      </div>
      <aside className="guide panel"><div className="guide-icon"><MessageCircle size={21} /></div><h2>Join the conversation</h2><p>Anyone can read the feed. Sign in to share posts, like, and comment.</p>{!session && <button className="text-button" onClick={() => setMode('signup')}>Create an account <ArrowRight size={16} /></button>}</aside>
    </main>
    <button type="button" className="mobile-compose" aria-label="Jump to post composer" onClick={newPost}><Plus size={25} /></button>
    {mode && <AuthDialog key={mode} mode={mode} onMode={setMode} onClose={() => setMode(null)} onSuccess={data => { saveSession(data); setMode(null); setNotice('Signed in as @' + data.user.username + '.'); }} />}
  </>;
}

createRoot(document.getElementById('root')).render(<App />);

