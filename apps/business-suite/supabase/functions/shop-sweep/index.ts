import { shopSweep } from '../_shared/handlers.ts';
import { serve } from '../_shared/serve.ts';
serve(async (req, d) => shopSweep({ cronSecret: req.headers.get('x-cron-secret') ?? undefined }, d));
