# M-City login protection

For a public-facing NGINX server on the same machine as Node:

1. Include login-http.conf in the NGINX http block and login-location.conf in the site's HTTPS server block. Use absolute include paths. Keep the existing location / pointed at the app. The example assumes Node listens on port 3000.
2. Set TRUST_LOCAL_PROXY=1 in the Node service environment and restart Node. This binds Node to loopback. Only trusted processes should run on this host.
3. Run nginx -t, then reload NGINX after validation succeeds. The sample settings allow 30 requests per minute per client with a burst of 15. Adjust for the number of staff sharing a network.
4. In staging, verify a sign-in from the concierge network while a separate test network is rate limited. Confirm the response for the limited network is 429.

If a CDN, load balancer or managed proxy sits in front, confirm that NGINX sees the real client address before rollout. Configure trusted proxy addresses according to the host's documentation. These snippets assume NGINX receives the client connection directly.

For local development leave TRUST_LOCAL_PROXY unset. The app uses the connection address and ignores forwarded IP headers.
