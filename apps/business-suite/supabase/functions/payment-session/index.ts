import { paymentSession } from '../_shared/handlers.ts';
import { serve } from '../_shared/serve.ts';
serve(async (req, d) => paymentSession(await req.json(), d));
