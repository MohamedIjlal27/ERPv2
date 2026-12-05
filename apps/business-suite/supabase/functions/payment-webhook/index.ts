// Called by the payment provider, not by the app, so it has no user sign-in (verify_jwt = false in config.toml); the signature is the authentication.
import { HttpError, paymentWebhook } from '../_shared/handlers.ts';
import { serve } from '../_shared/serve.ts';
serve(async (req, d) => {
  const body = await req.text(); const signature = req.headers.get('x-signature'); const ts = Number(req.headers.get('x-timestamp'));
  if (!signature) throw new HttpError(401, 'BAD_SIGNATURE');
  return { result: await paymentWebhook({ body, signature, ts }, d) };
});
