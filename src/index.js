/**
 * arcade-highscores — shared high-score API for jeffehobbs' arcade games.
 * Cloudflare Worker + D1 (SQLite).
 *
 * Routes:
 *   GET    /                      service info + game list
 *   GET    /health                liveness probe
 *   GET    /top/:game?limit=N     top N scores (default 10, max 50)
 *   POST   /score                 { game, initials, score } -> { ok, rank, total }
 *
 * Notes:
 *   - Scores are client-submitted, so they are inherently spoofable. The
 *     per-game score caps below are sanity limits, not real anti-cheat —
 *     the right level of protection for a friends-and-family leaderboard.
 *   - Adding a game: add it to GAMES here and to TITLES in public/highscores.js.
 */

const GAMES = {
  tetris: { title: 'TETRIS', max: 10_000_000 },
  '2048': { title: '2048', max: 10_000_000 },
  bejewel: { title: 'BEJEWEL', max: 10_000_000 },
  ark: { title: 'ARK', max: 10_000_000 },
  gala: { title: 'GALA', max: 10_000_000 },
  peg: { title: 'PEG', max: 10_000_000 },
  zum: { title: 'ZUM', max: 10_000_000 },
};

const INITIALS_RE = /^[A-Z0-9 ]{3}$/;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

async function handle(request, env) {
  const url = new URL(request.url);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  // ---- service info -------------------------------------------------
  if (url.pathname === '/' || url.pathname === '') {
    return json({
      service: 'arcade-highscores',
      games: Object.entries(GAMES).map(([id, g]) => ({ id, title: g.title, maxScore: g.max })),
    });
  }

  if (url.pathname === '/health') {
    return json({ ok: true });
  }

  // ---- top scores ---------------------------------------------------
  const topMatch = url.pathname.match(/^\/top\/([a-z0-9]+)\/?$/);
  if (request.method === 'GET' && topMatch) {
    const game = topMatch[1];
    if (!GAMES[game]) return json({ error: `unknown game '${game}'` }, 404);

    const limit = Math.min(50, Math.max(1, parseInt(url.searchParams.get('limit') ?? '10', 10) || 10));
    const { results } = await env.DB.prepare(
      'SELECT initials, score, created_at FROM scores WHERE game = ?1 ORDER BY score DESC, id ASC LIMIT ?2',
    )
      .bind(game, limit)
      .all();

    return json({
      game,
      scores: results.map((r, i) => ({ rank: i + 1, initials: r.initials, score: r.score, at: r.created_at })),
    });
  }

  // ---- submit a score ------------------------------------------------
  if (request.method === 'POST' && url.pathname === '/score') {
    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'body must be valid JSON' }, 400);
    }

    const game = body?.game;
    const initials = body?.initials;
    const score = body?.score;

    if (!GAMES[game]) return json({ error: `unknown game '${game}'` }, 400);
    if (typeof initials !== 'string' || !INITIALS_RE.test(initials)) {
      return json({ error: 'initials must be exactly 3 characters: A-Z, 0-9 or space' }, 400);
    }
    if (!Number.isInteger(score) || score < 0 || score > GAMES[game].max) {
      return json({ error: `score must be an integer between 0 and ${GAMES[game].max}` }, 400);
    }

    const insert = await env.DB.prepare('INSERT INTO scores (game, initials, score) VALUES (?1, ?2, ?3)')
      .bind(game, initials, score)
      .run();

    // Rank = number of strictly-better scores + 1, ties broken by insertion
    // order (lower id wins). last_row_id is the row we just inserted.
    const lastId = insert?.meta?.last_row_id;
    let rank;
    if (lastId != null) {
      const row = await env.DB.prepare(
        'SELECT COUNT(*) + 1 AS rank FROM scores WHERE game = ?1 AND (score > ?2 OR (score = ?2 AND id < ?3))',
      )
        .bind(game, score, lastId)
        .first();
      rank = row?.rank ?? 1;
    } else {
      const row = await env.DB.prepare('SELECT COUNT(*) + 1 AS rank FROM scores WHERE game = ?1 AND score > ?2')
        .bind(game, score)
        .first();
      rank = row?.rank ?? 1;
    }

    const total = await env.DB.prepare('SELECT COUNT(*) AS n FROM scores WHERE game = ?1').bind(game).first();

    return json({ ok: true, game, rank, total: total?.n ?? null });
  }

  return json({ error: 'not found' }, 404);
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch (err) {
      // Never let an unhandled error escape without CORS headers — the
      // browser would see it as an opaque network failure instead of a
      // clean, debuggable 500.
      return json({ error: 'internal error', detail: String((err && err.message) || err) }, 500);
    }
  },
};