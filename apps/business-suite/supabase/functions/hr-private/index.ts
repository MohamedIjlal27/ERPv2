import { hrPrivate } from '../_shared/handlers.ts';
import { serve } from '../_shared/serve.ts';
serve(async (req, d) => hrPrivate(await req.json(), d));
