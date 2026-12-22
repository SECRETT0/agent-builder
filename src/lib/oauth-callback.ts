/**
 * Where the browser returns after a sign-in. Fixed, because services where you register your
 * own app compare the address exactly.
 */
export const CALLBACK_PORT = 41733;
export const CALLBACK_URL = `http://localhost:${CALLBACK_PORT}/oauth/callback`;
