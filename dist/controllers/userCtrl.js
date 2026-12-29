"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.login = exports.signup = void 0;
const client_1 = require("@prisma/client");
const crypto_1 = __importDefault(require("crypto"));
const prisma = new client_1.PrismaClient();
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const dotenv = __importStar(require("dotenv"));
const mailer_1 = require("../utils/mailer");
dotenv.config();
const JWT_SECRET = process.env.JWT_SECRET || "change_this_secret";
const FRONTEND_URL = process.env.FRONTEND_URL || "http:/myapp11.ddns.net";
const signup = async (req, res) => {
    const { name, email, password } = req.body;
    if (!name || !email || !password)
        return res.status(400).json({ message: "Missing fields" });
    try {
        const existing = await prisma.users.findUnique({ where: { email } });
        if (existing) {
            if (existing.isVerified)
                return res.status(400).json({ message: "User already exists" });
            // else fallthrough to resend verification
        }
        const passHash = await bcryptjs_1.default.hash(password, 10);
        const code = crypto_1.default.randomInt(100000, 999999).toString();
        const expires = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes
        const user = existing
            ? await prisma.users.update({
                where: { email },
                data: {
                    name,
                    password: passHash,
                    verificationCode: code,
                    verificationExpires: expires,
                    isVerified: false,
                },
            })
            : await prisma.users.create({
                data: {
                    name,
                    email,
                    password: passHash,
                    isVerified: false,
                    verificationCode: code,
                    verificationExpires: expires,
                },
            });
        const tempToken = jsonwebtoken_1.default.sign({ userId: user.id, purpose: "signup" }, JWT_SECRET, { expiresIn: "15m" });
        try {
            await (0, mailer_1.sendEmail)(email, "Your verification code", `
        <h1>Dear ${name},</h1>
        <p>Thank you for signing up. Please use the following code to verify your account:</p>
        <h2>${code}</h2>
        <p>This code will expire in 15 minutes.</p>
        <p>If you did not sign up, please ignore this email.</p>
        <br/>
        <p>Best regards,</p>
        <p>MyNotes Team</p>
      `);
        }
        catch (error) {
            if (!(error instanceof mailer_1.MailerServiceError)) {
                throw error;
            }
            const verifiedUser = await prisma.users.update({
                where: { id: user.id },
                data: {
                    isVerified: true,
                    verificationCode: null,
                    verificationExpires: null,
                },
            });
            const token = jsonwebtoken_1.default.sign({ userId: verifiedUser.id, name: verifiedUser.name }, JWT_SECRET, { expiresIn: "7d" });
            return res.status(200).json({
                requiresVerification: false,
                token,
                user: {
                    id: verifiedUser.id,
                    name: verifiedUser.name,
                    email: verifiedUser.email,
                },
                message: "Email verification was skipped because the mailer is unavailable.",
            });
        }
        return res
            .status(200)
            .json({ requiresVerification: true, tempToken, message: "Verification code sent to email" });
    }
    catch (err) {
        if (err instanceof mailer_1.MailerServiceError) {
            return res.status(err.statusCode).json({ message: err.message });
        }
        console.error(err);
        return res.status(500).json({ message: "Server error" });
    }
};
exports.signup = signup;
const login = async (req, res) => {
    const { name, password } = req.body;
    if (!name || !password)
        return res.status(400).json({ message: "Missing fields" });
    try {
        const user = await prisma.users.findFirst({ where: { name } });
        if (!user)
            return res.status(400).json({ message: "Invalid credentials" });
        const ok = await bcryptjs_1.default.compare(password, user.password);
        if (!ok)
            return res.status(400).json({ message: "Invalid credentials" });
        const loginCode = crypto_1.default.randomInt(100000, 999999).toString();
        const loginExpires = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes
        await prisma.users.update({
            where: { id: user.id },
            data: { loginCode, loginCodeExpires: loginExpires },
        });
        try {
            await (0, mailer_1.sendEmail)(user.email, "Your login code", `
      <h1>Dear ${user.name},</h1>
      <h2>You have requested to log in to your account. Please use the following code to complete your login</h2>
      <p>Your login code is:</p>
      <h2>${loginCode}</h2>
      <h3 style="color:red;">This code will expire in 10 minutes.</h3>
      <p>If you did not request this code, please ignore this email and change your password</p>
      <br/>
      <p>Best regards,</p>
      <p>MyNotes Team</p>
      `);
        }
        catch (error) {
            if (!(error instanceof mailer_1.MailerServiceError)) {
                throw error;
            }
            await prisma.users.update({
                where: { id: user.id },
                data: {
                    isVerified: true,
                    loginCode: null,
                    loginCodeExpires: null,
                },
            });
            const token = jsonwebtoken_1.default.sign({ userId: user.id, name: user.name }, JWT_SECRET, { expiresIn: "7d" });
            return res.json({
                requires2FA: false,
                token,
                user: { id: user.id, name: user.name, email: user.email },
                message: "Email verification was skipped because the mailer is unavailable.",
            });
        }
        const tempToken = jsonwebtoken_1.default.sign({ userId: user.id, purpose: "login" }, JWT_SECRET, { expiresIn: "10m" });
        return res.json({ requires2FA: true, tempToken, message: "Login code sent to your email" });
    }
    catch (err) {
        if (err instanceof mailer_1.MailerServiceError) {
            return res.status(err.statusCode).json({ message: err.message });
        }
        console.error(err);
        return res.status(500).json({ message: "Server error" });
    }
};
exports.login = login;
