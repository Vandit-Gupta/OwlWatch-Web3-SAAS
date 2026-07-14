import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";

const JWT_PUBLIC_KEY = process.env.JWT_PUBLIC_KEY || '';

type AuthenticatedRequest = Request & { userId?: string };

/**
 * Auth middleware using Clerk JWT verification.
 * Extracts the `sub` claim from a verified JWT token.
 */
export function authMiddleware(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers["authorization"];
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Unauthorized: missing or invalid Authorization header" });
    return;
  }

  const token = authHeader.split(" ")[1];
  if (!token) {
    res.status(401).json({ error: "Unauthorized: empty token" });
    return;
  }

  if (!JWT_PUBLIC_KEY) {
    console.error("[authMiddleware] JWT_PUBLIC_KEY env var is not set");
    res.status(500).json({ error: "Server misconfiguration" });
    return;
  }

  try {
    const decoded = jwt.verify(token, JWT_PUBLIC_KEY, {
      algorithms: ['RS256'],
    }) as jwt.JwtPayload;

    if (!decoded?.sub) {
      res.status(401).json({ error: "Unauthorized: invalid token payload" });
      return;
    }

    req.userId = decoded.sub;
    next();
  } catch (err: any) {
    if (err.name === 'TokenExpiredError') {
      res.status(401).json({ error: "Token expired" });
      return;
    }
    res.status(401).json({ error: "Invalid token" });
    return;
  }
}
