import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

const BCRYPT_ROUNDS = 12;

export async function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password, hash) {
  return bcrypt.compare(password, hash);
}

export function generateRandomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

export function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function signSessionJwt(payload, expiresInHours = env.sessionTtlHours) {
  return jwt.sign(payload, env.jwtSecret, { expiresIn: `${expiresInHours}h` });
}

export function verifySessionJwt(token) {
  return jwt.verify(token, env.jwtSecret);
}
