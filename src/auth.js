import { createRemoteJWKSet, jwtVerify } from "jose";

const clientUrl = process.env.CLIENT_URL;
const jwks = createRemoteJWKSet(new URL(`${clientUrl}/api/auth/jwks`));

export async function requireAuth(req, res, next) {
  const [type, token] = (req.headers.authorization || "").split(" ");
  if (type !== "Bearer" || !token) return res.status(401).json({ message: "Login required" });
  try {
    const { payload } = await jwtVerify(token, jwks, { issuer: clientUrl, audience: clientUrl });
    req.user = payload;
    next();
  } catch {
    res.status(401).json({ message: "Invalid or expired token" });
  }
}

export const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ message: "Access denied" });
