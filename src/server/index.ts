import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { createServer, getServerPort } from '@devvit/web/server';
import { api } from './routes/api';
import { forms } from './routes/forms';
import { menu } from './routes/menu';
import { triggers } from './routes/triggers';
import { scheduler } from './routes/scheduler';
import { resolveSelection } from './lib/resolveCity';

const app = new Hono();
const internal = new Hono();

internal.post('/settings/cities', async (c) => {
  const { value } = await c.req.json<{ value?: string }>();
  if (!value?.trim()) return c.json({ success: true });
  const { cities, error } = await resolveSelection(value);
  return cities.length ? c.json({ success: true }) : c.json({ success: false, error: error ?? 'Enter a city name.' });
});

internal.route('/menu', menu);
internal.route('/form', forms);
internal.route('/triggers', triggers);
internal.route('/scheduler', scheduler);

app.route('/api', api);
app.route('/internal', internal);

serve({
  fetch: app.fetch,
  createServer,
  port: getServerPort(),
});
