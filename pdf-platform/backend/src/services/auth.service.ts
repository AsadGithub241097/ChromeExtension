import bcrypt from "bcryptjs";
import jwt, { type Secret, type SignOptions } from "jsonwebtoken";
import { env } from "../configs/env.js";
import { AppError } from "../utils/errors.js";
import { UserRepository } from "../repositories/index.js";
import type { UserDocument } from "../models/user.model.js";

const SALT_ROUNDS = 10;

export type JwtPayload = { sub: string; email: string };

export class AuthService {
  constructor(private readonly users = new UserRepository()) {}

  signToken(user: { id: string; email: string }) {
    const payload: JwtPayload = { sub: user.id, email: user.email };
    return jwt.sign(payload, env.JWT_SECRET as Secret, { expiresIn: env.JWT_EXPIRES } as SignOptions);
  }

  async register(email: string, password: string, name?: string) {
    const existing = await this.users.findByEmail(email);
    if (existing) throw new AppError("Email already registered", 409);
    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    const user = await this.users.create({ email, passwordHash, name: name ?? "" });
    return { token: this.signToken({ id: String(user._id), email: user.email }), user: this.toPublic(user) };
  }

  async login(email: string, password: string) {
    const user = await this.users.findByEmail(email);
    if (!user?.passwordHash) throw new AppError("Invalid credentials", 401);
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) throw new AppError("Invalid credentials", 401);
    return { token: this.signToken({ id: String(user._id), email: user.email }), user: this.toPublic(user) };
  }

  async upsertGoogleUser(profile: { id: string; email?: string; displayName?: string }) {
    const email = profile.email?.toLowerCase();
    if (!email) throw new AppError("Google account has no email", 400);
    let user = await this.users.findByGoogleId(profile.id);
    if (!user) user = await this.users.findByEmail(email);
    if (!user) {
      user = await this.users.create({
        email,
        googleId: profile.id,
        name: profile.displayName ?? "",
        passwordHash: null,
      });
    } else if (!user.googleId) {
      user.googleId = profile.id;
      await user.save();
    }
    return this.signToken({ id: String(user._id), email: user.email });
  }

  toPublic(user: UserDocument) {
    return {
      id: String(user._id),
      email: user.email,
      name: user.name,
    };
  }
}
